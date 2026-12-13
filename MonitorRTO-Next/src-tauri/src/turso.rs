use std::time::Duration;

use serde_json::{json, Value};

use crate::db::Database;
use crate::models::{AppSettings, MonitorSnapshot};

fn normalize_turso_http_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Configura la URL de Turso (ej. libsql://tu-db.turso.io).".to_string());
    }
    let http_base = if let Some(rest) = trimmed.strip_prefix("libsql://") {
        format!("https://{rest}")
    } else if trimmed.starts_with("https://") || trimmed.starts_with("http://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };
    Ok(format!("{http_base}/v2/pipeline"))
}

fn stmt_req(sql: &str, args: Vec<Value>) -> Value {
    let mapped_args: Vec<Value> = args
        .into_iter()
        .map(|v| match v {
            Value::Null => json!({"type": "null"}),
            Value::Number(n) => {
                if let Some(i) = n.as_i64() {
                    json!({"type": "integer", "value": i.to_string()})
                } else {
                    json!({"type": "float", "value": n.as_f64().unwrap_or(0.0)})
                }
            }
            Value::Bool(b) => json!({"type": "integer", "value": if b { "1" } else { "0" }}),
            Value::String(s) => json!({"type": "text", "value": s}),
            other => json!({"type": "text", "value": other.to_string()}),
        })
        .collect();

    json!({
        "type": "execute",
        "stmt": {
            "sql": sql,
            "args": mapped_args
        }
    })
}

pub async fn sync_snapshot_to_turso(
    settings: &AppSettings,
    db: &Database,
    snapshot: &MonitorSnapshot,
) -> Result<String, String> {
    let url = normalize_turso_http_url(&settings.turso_url)?;
    let token = settings.turso_auth_token.trim();
    if token.is_empty() {
        return Err("Configura el Auth Token de Turso.".to_string());
    }

    let locations = db.list_locations().unwrap_or_default();
    let rigs = db.list_rigs().unwrap_or_default();
    let recent_outages = db.list_outages(50).unwrap_or_default();

    let mut requests: Vec<Value> = vec![
        // Ensure cloud schema exists (idempotent)
        stmt_req(
            "CREATE TABLE IF NOT EXISTS locations (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '')",
            vec![],
        ),
        stmt_req(
            "CREATE TABLE IF NOT EXISTS rigs (id TEXT PRIMARY KEY, location_id TEXT NOT NULL, name TEXT NOT NULL, rig_type TEXT NOT NULL, subnet TEXT NOT NULL, updated_at TEXT NOT NULL)",
            vec![],
        ),
        stmt_req(
            "CREATE TABLE IF NOT EXISTS live_devices (id TEXT PRIMARY KEY, rig_id TEXT NOT NULL, name TEXT NOT NULL, host TEXT NOT NULL, icon TEXT NOT NULL, group_name TEXT NOT NULL, badge TEXT NOT NULL, badge_color TEXT NOT NULL, state TEXT NOT NULL, latency_ms REAL, uptime_pct REAL NOT NULL, confirmed_outage INTEGER NOT NULL, updated_at TEXT NOT NULL)",
            vec![],
        ),
        stmt_req(
            "CREATE TABLE IF NOT EXISTS client_nodes (node_id TEXT PRIMARY KEY, rig_id TEXT NOT NULL, hostname TEXT NOT NULL, ips TEXT NOT NULL, cpu_pct REAL NOT NULL, ram_pct REAL NOT NULL, disk_pct REAL NOT NULL, hops INTEGER NOT NULL, route TEXT NOT NULL, last_seen_at TEXT NOT NULL)",
            vec![],
        ),
        stmt_req(
            "CREATE TABLE IF NOT EXISTS outages (id TEXT PRIMARY KEY, rig_id TEXT NOT NULL, device_name TEXT NOT NULL, host TEXT NOT NULL, event_id TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT, duration_sec INTEGER, status TEXT NOT NULL, station TEXT NOT NULL, notes TEXT NOT NULL)",
            vec![],
        ),
    ];

    for loc in &locations {
        requests.push(stmt_req(
            "INSERT INTO locations (id, name, description) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET name=excluded.name, description=excluded.description",
            vec![json!(loc.id), json!(loc.name), json!(loc.description)],
        ));
    }

    let now_iso = chrono::Utc::now().to_rfc3339();
    for rig in &rigs {
        requests.push(stmt_req(
            "INSERT INTO rigs (id, location_id, name, rig_type, subnet, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO UPDATE SET location_id=excluded.location_id, name=excluded.name, rig_type=excluded.rig_type, subnet=excluded.subnet, updated_at=excluded.updated_at",
            vec![
                json!(rig.id),
                json!(rig.location_id),
                json!(rig.name),
                json!(rig.rig_type),
                json!(rig.subnet),
                json!(now_iso),
            ],
        ));
    }

    for item in &snapshot.devices {
        let d = &item.device;
        let state_str = format!("{:?}", item.state).to_lowercase();
        requests.push(stmt_req(
            "INSERT INTO live_devices (id, rig_id, name, host, icon, group_name, badge, badge_color, state, latency_ms, uptime_pct, confirmed_outage, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
             ON CONFLICT(id) DO UPDATE SET rig_id=excluded.rig_id, name=excluded.name, host=excluded.host, icon=excluded.icon, group_name=excluded.group_name, badge=excluded.badge, badge_color=excluded.badge_color, state=excluded.state, latency_ms=excluded.latency_ms, uptime_pct=excluded.uptime_pct, confirmed_outage=excluded.confirmed_outage, updated_at=excluded.updated_at",
            vec![
                json!(d.id),
                json!(d.rig_id),
                json!(d.name),
                json!(d.host),
                json!(d.icon.as_str()),
                json!(d.group_name),
                json!(d.badge),
                json!(d.badge_color),
                json!(state_str),
                match item.latency_ms {
                    Some(v) => json!(v),
                    None => Value::Null,
                },
                json!(item.uptime_pct),
                json!(item.confirmed_outage),
                json!(now_iso),
            ],
        ));
    }

    for c in &snapshot.mesh_clients {
        requests.push(stmt_req(
            "INSERT INTO client_nodes (node_id, rig_id, hostname, ips, cpu_pct, ram_pct, disk_pct, hops, route, last_seen_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(node_id) DO UPDATE SET rig_id=excluded.rig_id, hostname=excluded.hostname, ips=excluded.ips, cpu_pct=excluded.cpu_pct, ram_pct=excluded.ram_pct, disk_pct=excluded.disk_pct, hops=excluded.hops, route=excluded.route, last_seen_at=excluded.last_seen_at",
            vec![
                json!(c.node_id),
                json!(snapshot.rig_id),
                json!(c.hostname),
                json!(c.ips.join(", ")),
                json!(c.cpu_pct),
                json!(c.ram_pct),
                json!(c.disk_pct),
                json!(c.hops as i64),
                json!(c.route.join(" → ")),
                json!(c.last_seen_at),
            ],
        ));
    }

    for o in &recent_outages {
        let oid = format!("{}-{}", snapshot.rig_id, o.id);
        requests.push(stmt_req(
            "INSERT INTO outages (id, rig_id, device_name, host, event_id, started_at, ended_at, duration_sec, status, station, notes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
             ON CONFLICT(id) DO UPDATE SET ended_at=excluded.ended_at, duration_sec=excluded.duration_sec, status=excluded.status, notes=excluded.notes",
            vec![
                json!(oid),
                json!(snapshot.rig_id),
                json!(o.device_name),
                json!(o.host),
                json!(o.event_id),
                json!(o.started_at),
                match &o.ended_at {
                    Some(s) => json!(s),
                    None => Value::Null,
                },
                match o.duration_sec {
                    Some(d) => json!(d),
                    None => Value::Null,
                },
                json!(o.status),
                json!(o.station),
                json!(o.notes),
            ],
        ));
    }

    requests.push(json!({"type": "close"}));

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client
        .post(&url)
        .bearer_auth(token)
        .json(&json!({"requests": requests}))
        .send()
        .await
        .map_err(|e| format!("Sin conexión a Turso: {e}"))?;

    if !resp.status().is_success() {
        let code = resp.status().as_u16();
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("Turso respondió HTTP {code}: {text}"));
    }

    Ok(format!(
        "Sincronizado con Turso ({} equipos, {} clientes)",
        snapshot.devices.len(),
        snapshot.mesh_clients.len()
    ))
}
