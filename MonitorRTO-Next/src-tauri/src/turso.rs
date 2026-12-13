use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Value};

use crate::db::Database;
use crate::engine::MonitorEngine;
use crate::models::{
    AppSettings, ClientProfile, ClientTelemetry, Device, DeviceIcon, Location, MonitorSnapshot,
    ProbeKind, Rig, TombstoneRecord,
};

static CLOUD_MIGRATED: AtomicBool = AtomicBool::new(false);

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

async fn exec_pipeline(url: &str, token: &str, mut requests: Vec<Value>) -> Result<Value, String> {
    requests.push(json!({"type": "close"}));

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client
        .post(url)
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

    resp.json::<Value>()
        .await
        .map_err(|e| format!("Respuesta inválida de Turso: {e}"))
}

fn extract_rows(pipeline_resp: &Value, index: usize) -> Vec<Vec<Option<String>>> {
    let Some(rows) = pipeline_resp
        .get("results")
        .and_then(|r| r.get(index))
        .and_then(|r| r.get("response"))
        .and_then(|r| r.get("result"))
        .and_then(|r| r.get("rows"))
        .and_then(|r| r.as_array())
    else {
        return Vec::new();
    };

    rows.iter()
        .map(|row| {
            row.as_array()
                .map(|cells| {
                    cells
                        .iter()
                        .map(|cell| {
                            let t = cell.get("type").and_then(|v| v.as_str()).unwrap_or("null");
                            if t == "null" {
                                None
                            } else if let Some(s) = cell.get("value").and_then(|v| v.as_str()) {
                                Some(s.to_string())
                            } else if let Some(v) = cell.get("value") {
                                Some(v.to_string())
                            } else {
                                None
                            }
                        })
                        .collect()
                })
                .unwrap_or_default()
        })
        .collect()
}

fn schema_requests() -> Vec<Value> {
    let mut reqs = vec![
        stmt_req(
            "CREATE TABLE IF NOT EXISTS locations (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '')",
            vec![],
        ),
        stmt_req(
            "CREATE TABLE IF NOT EXISTS rigs (id TEXT PRIMARY KEY, location_id TEXT NOT NULL, name TEXT NOT NULL, rig_type TEXT NOT NULL, subnet TEXT NOT NULL, updated_at TEXT NOT NULL)",
            vec![],
        ),
        stmt_req(
            "CREATE TABLE IF NOT EXISTS live_devices (id TEXT PRIMARY KEY, rig_id TEXT NOT NULL, name TEXT NOT NULL, host TEXT NOT NULL, icon TEXT NOT NULL, group_name TEXT NOT NULL, badge TEXT NOT NULL, badge_color TEXT NOT NULL, state TEXT NOT NULL, latency_ms REAL, uptime_pct REAL NOT NULL, confirmed_outage INTEGER NOT NULL, updated_at TEXT NOT NULL, maintenance_until TEXT, maintenance_reason TEXT NOT NULL DEFAULT '', extra_hosts TEXT NOT NULL DEFAULT '[]', probe_kind TEXT NOT NULL DEFAULT 'auto', probe_port INTEGER)",
            vec![],
        ),
        stmt_req(
            "CREATE TABLE IF NOT EXISTS client_nodes (node_id TEXT PRIMARY KEY, rig_id TEXT NOT NULL, hostname TEXT NOT NULL, ips TEXT NOT NULL, cpu_pct REAL NOT NULL, ram_pct REAL NOT NULL, disk_pct REAL NOT NULL, hops INTEGER NOT NULL, route TEXT NOT NULL, last_seen_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'online', is_relay INTEGER NOT NULL DEFAULT 0, widget_open INTEGER NOT NULL DEFAULT 1, widget_locked INTEGER NOT NULL DEFAULT 0)",
            vec![],
        ),
        stmt_req(
            "CREATE TABLE IF NOT EXISTS outages (id TEXT PRIMARY KEY, rig_id TEXT NOT NULL, device_name TEXT NOT NULL, host TEXT NOT NULL, event_id TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT, duration_sec INTEGER, status TEXT NOT NULL, station TEXT NOT NULL, notes TEXT NOT NULL)",
            vec![],
        ),
        stmt_req(
            "CREATE TABLE IF NOT EXISTS deleted_entities (entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, deleted_at TEXT NOT NULL, PRIMARY KEY (entity_type, entity_id))",
            vec![],
        ),
        stmt_req(
            "CREATE TABLE IF NOT EXISTS monitor_nodes (rig_id TEXT PRIMARY KEY, node_id TEXT NOT NULL, hostname TEXT NOT NULL, app_version TEXT NOT NULL, alarm_muted INTEGER NOT NULL DEFAULT 0, online_count INTEGER NOT NULL DEFAULT 0, offline_count INTEGER NOT NULL DEFAULT 0, last_sync_at TEXT NOT NULL)",
            vec![],
        ),
        stmt_req(
            "CREATE TABLE IF NOT EXISTS rig_diagrams (rig_id TEXT PRIMARY KEY, diagram_json TEXT NOT NULL, updated_at TEXT NOT NULL)",
            vec![],
        ),
        stmt_req(
            "CREATE TABLE IF NOT EXISTS remote_commands (id TEXT PRIMARY KEY, rig_id TEXT NOT NULL, action TEXT NOT NULL, payload_json TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'pending', requested_by TEXT NOT NULL, requested_at TEXT NOT NULL, executed_at TEXT, result_msg TEXT)",
            vec![],
        ),
    ];

    if !CLOUD_MIGRATED.swap(true, Ordering::SeqCst) {
        for alter in [
            "ALTER TABLE live_devices ADD COLUMN maintenance_until TEXT",
            "ALTER TABLE live_devices ADD COLUMN maintenance_reason TEXT NOT NULL DEFAULT ''",
            "ALTER TABLE live_devices ADD COLUMN extra_hosts TEXT NOT NULL DEFAULT '[]'",
            "ALTER TABLE live_devices ADD COLUMN probe_kind TEXT NOT NULL DEFAULT 'auto'",
            "ALTER TABLE live_devices ADD COLUMN probe_port INTEGER",
            "ALTER TABLE client_nodes ADD COLUMN status TEXT NOT NULL DEFAULT 'online'",
            "ALTER TABLE client_nodes ADD COLUMN is_relay INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE client_nodes ADD COLUMN widget_open INTEGER NOT NULL DEFAULT 1",
            "ALTER TABLE client_nodes ADD COLUMN widget_locked INTEGER NOT NULL DEFAULT 0",
        ] {
            reqs.push(stmt_req(alter, vec![]));
        }
    }

    reqs
}

pub async fn sync_snapshot_to_turso(
    settings: &AppSettings,
    db: &Database,
    snapshot: &MonitorSnapshot,
    known_clients: &[ClientTelemetry],
) -> Result<String, String> {
    let url = normalize_turso_http_url(&settings.turso_url)?;
    let token = settings.turso_auth_token.trim();
    if token.is_empty() {
        return Err("Configura el Auth Token de Turso.".to_string());
    }

    // Phase A: Ensure schema + pull remote tombstones BEFORE pushing local state
    let mut pre_reqs = schema_requests();
    let tomb_idx = pre_reqs.len();
    pre_reqs.push(stmt_req(
        "SELECT entity_type, entity_id, deleted_at FROM deleted_entities",
        vec![],
    ));
    let pre_resp = exec_pipeline(&url, token, pre_reqs).await?;

    let remote_tombstones: Vec<TombstoneRecord> = extract_rows(&pre_resp, tomb_idx)
        .into_iter()
        .filter_map(|row| {
            let entity_type = row.first()?.clone()?;
            let entity_id = row.get(1)?.clone()?;
            let deleted_at = row.get(2)?.clone().unwrap_or_default();
            Some(TombstoneRecord {
                entity_type,
                entity_id,
                deleted_at,
            })
        })
        .collect();

    if !remote_tombstones.is_empty() {
        let _ = db.apply_remote_tombstones(&remote_tombstones);
    }

    // Re-read local entities AFTER applying remote tombstones so deleted entities are never revived
    let pending_tombstones = db.list_pending_tombstones().unwrap_or_default();
    let locations = db.list_locations().unwrap_or_default();
    let rigs = db.list_rigs().unwrap_or_default();
    let recent_outages = db.list_outages(50).unwrap_or_default();
    let now_iso = chrono::Utc::now().to_rfc3339();

    let mut requests: Vec<Value> = Vec::new();

    // Phase B: Push local tombstones and delete them in Turso
    for t in &pending_tombstones {
        requests.push(stmt_req(
            "INSERT INTO deleted_entities (entity_type, entity_id, deleted_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(entity_type, entity_id) DO UPDATE SET deleted_at = excluded.deleted_at",
            vec![json!(t.entity_type), json!(t.entity_id), json!(t.deleted_at)],
        ));
        match t.entity_type.as_str() {
            "location" => {
                requests.push(stmt_req(
                    "DELETE FROM live_devices WHERE rig_id IN (SELECT id FROM rigs WHERE location_id = ?1)",
                    vec![json!(t.entity_id)],
                ));
                requests.push(stmt_req(
                    "DELETE FROM rigs WHERE location_id = ?1",
                    vec![json!(t.entity_id)],
                ));
                requests.push(stmt_req(
                    "DELETE FROM locations WHERE id = ?1",
                    vec![json!(t.entity_id)],
                ));
            }
            "rig" => {
                requests.push(stmt_req(
                    "DELETE FROM live_devices WHERE rig_id = ?1",
                    vec![json!(t.entity_id)],
                ));
                requests.push(stmt_req(
                    "DELETE FROM client_nodes WHERE rig_id = ?1",
                    vec![json!(t.entity_id)],
                ));
                requests.push(stmt_req(
                    "DELETE FROM rig_diagrams WHERE rig_id = ?1",
                    vec![json!(t.entity_id)],
                ));
                requests.push(stmt_req(
                    "DELETE FROM monitor_nodes WHERE rig_id = ?1",
                    vec![json!(t.entity_id)],
                ));
                requests.push(stmt_req(
                    "DELETE FROM rigs WHERE id = ?1",
                    vec![json!(t.entity_id)],
                ));
            }
            "device" => {
                requests.push(stmt_req(
                    "DELETE FROM live_devices WHERE id = ?1",
                    vec![json!(t.entity_id)],
                ));
            }
            "client_node" => {
                requests.push(stmt_req(
                    "DELETE FROM client_nodes WHERE node_id = ?1",
                    vec![json!(t.entity_id)],
                ));
            }
            _ => {}
        }
    }

    // Phase C: Upsert current locations & rigs (clearing any old tombstone if re-created)
    for loc in &locations {
        requests.push(stmt_req(
            "DELETE FROM deleted_entities WHERE entity_type = 'location' AND entity_id = ?1",
            vec![json!(loc.id)],
        ));
        requests.push(stmt_req(
            "INSERT INTO locations (id, name, description) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET name=excluded.name, description=excluded.description",
            vec![json!(loc.id), json!(loc.name), json!(loc.description)],
        ));
    }

    for rig in &rigs {
        requests.push(stmt_req(
            "DELETE FROM deleted_entities WHERE entity_type = 'rig' AND entity_id = ?1",
            vec![json!(rig.id)],
        ));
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

    // Reconcile live_devices for the active rig so removed devices never linger
    if snapshot.devices.is_empty() {
        requests.push(stmt_req(
            "DELETE FROM live_devices WHERE rig_id = ?1",
            vec![json!(snapshot.rig_id)],
        ));
    } else {
        let placeholders: Vec<String> = (0..snapshot.devices.len())
            .map(|i| format!("?{}", i + 2))
            .collect();
        let mut args: Vec<Value> = vec![json!(snapshot.rig_id)];
        for item in &snapshot.devices {
            args.push(json!(item.device.id));
        }
        requests.push(stmt_req(
            &format!(
                "DELETE FROM live_devices WHERE rig_id = ?1 AND id NOT IN ({})",
                placeholders.join(",")
            ),
            args,
        ));
    }

    for item in &snapshot.devices {
        let d = &item.device;
        let state_str = format!("{:?}", item.state).to_lowercase();
        let extra_hosts_json = serde_json::to_string(&d.extra_hosts).unwrap_or_else(|_| "[]".to_string());
        requests.push(stmt_req(
            "INSERT INTO live_devices (id, rig_id, name, host, icon, group_name, badge, badge_color, state, latency_ms, uptime_pct, confirmed_outage, updated_at, maintenance_until, maintenance_reason, extra_hosts, probe_kind, probe_port)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
             ON CONFLICT(id) DO UPDATE SET rig_id=excluded.rig_id, name=excluded.name, host=excluded.host, icon=excluded.icon, group_name=excluded.group_name, badge=excluded.badge, badge_color=excluded.badge_color, state=excluded.state, latency_ms=excluded.latency_ms, uptime_pct=excluded.uptime_pct, confirmed_outage=excluded.confirmed_outage, updated_at=excluded.updated_at, maintenance_until=excluded.maintenance_until, maintenance_reason=excluded.maintenance_reason, extra_hosts=excluded.extra_hosts, probe_kind=excluded.probe_kind, probe_port=excluded.probe_port",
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
                match &d.maintenance_until {
                    Some(s) if !s.trim().is_empty() => json!(s),
                    _ => Value::Null,
                },
                json!(d.maintenance_reason),
                json!(extra_hosts_json),
                json!(d.probe_kind.as_str()),
                match d.probe_port {
                    Some(p) => json!(p as i64),
                    None => Value::Null,
                },
            ],
        ));
    }

    // Sync all known clients (online + offline) with explicit status
    let clients_to_sync: &[ClientTelemetry] = if known_clients.is_empty() {
        &snapshot.mesh_clients
    } else {
        known_clients
    };
    for c in clients_to_sync {
        let status_str = if c.is_online { "online" } else { "offline" };
        requests.push(stmt_req(
            "INSERT INTO client_nodes (node_id, rig_id, hostname, ips, cpu_pct, ram_pct, disk_pct, hops, route, last_seen_at, status, is_relay, widget_open, widget_locked)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
             ON CONFLICT(node_id) DO UPDATE SET rig_id=excluded.rig_id, hostname=excluded.hostname, ips=excluded.ips, cpu_pct=excluded.cpu_pct, ram_pct=excluded.ram_pct, disk_pct=excluded.disk_pct, hops=excluded.hops, route=excluded.route, last_seen_at=excluded.last_seen_at, status=excluded.status, is_relay=excluded.is_relay, widget_open=excluded.widget_open, widget_locked=excluded.widget_locked",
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
                json!(status_str),
                json!(c.is_relay),
                json!(c.widget_open),
                json!(c.widget_locked),
            ],
        ));
    }

    // Monitor heartbeat node
    requests.push(stmt_req(
        "INSERT INTO monitor_nodes (rig_id, node_id, hostname, app_version, alarm_muted, online_count, offline_count, last_sync_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(rig_id) DO UPDATE SET node_id=excluded.node_id, hostname=excluded.hostname, app_version=excluded.app_version, alarm_muted=excluded.alarm_muted, online_count=excluded.online_count, offline_count=excluded.offline_count, last_sync_at=excluded.last_sync_at",
        vec![
            json!(snapshot.rig_id),
            json!(settings.local_node_id),
            json!(settings.station_name),
            json!(env!("CARGO_PKG_VERSION")),
            json!(settings.alarm_muted),
            json!(snapshot.online_count as i64),
            json!(snapshot.offline_count as i64),
            json!(now_iso),
        ],
    ));

    // Sync network diagram JSON (positions + trailers/infraNodes/edges for read-only Web view)
    if settings.diagram_data.is_some() || !settings.diagram_positions.is_empty() {
        let bundle = json!({
            "positions": settings.diagram_positions,
            "data": settings.diagram_data,
        });
        if let Ok(diagram_str) = serde_json::to_string(&bundle) {
            requests.push(stmt_req(
                "INSERT INTO rig_diagrams (rig_id, diagram_json, updated_at) VALUES (?1, ?2, ?3)
                 ON CONFLICT(rig_id) DO UPDATE SET diagram_json=excluded.diagram_json, updated_at=excluded.updated_at",
                vec![json!(snapshot.rig_id), json!(diagram_str), json!(now_iso)],
            ));
        }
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

    exec_pipeline(&url, token, requests).await?;
    let _ = db.mark_tombstones_synced(&pending_tombstones);

    let online_clients = clients_to_sync.iter().filter(|c| c.is_online).count();
    Ok(format!(
        "Sincronizado con Turso ({} equipos, {} clientes online / {} conocidos)",
        snapshot.devices.len(),
        online_clients,
        clients_to_sync.len()
    ))
}

/// Polls pending remote commands queued from MonitorRTO-Web and executes them locally
pub async fn poll_and_execute_remote_commands(engine: &Arc<MonitorEngine>) -> Result<usize, String> {
    let settings = engine.settings.read().await.clone();
    if !settings.turso_enabled || settings.turso_url.trim().is_empty() || settings.turso_auth_token.trim().is_empty() {
        return Ok(0);
    }

    let url = normalize_turso_http_url(&settings.turso_url)?;
    let token = settings.turso_auth_token.trim().to_string();
    let rig_id = settings.active_rig_id.clone();

    let resp = exec_pipeline(
        &url,
        &token,
        vec![stmt_req(
            "SELECT id, rig_id, action, payload_json FROM remote_commands
             WHERE status = 'pending' AND (rig_id = ?1 OR rig_id = '*')
             ORDER BY requested_at ASC LIMIT 20",
            vec![json!(rig_id)],
        )],
    )
    .await?;

    let rows = extract_rows(&resp, 0);
    if rows.is_empty() {
        return Ok(0);
    }

    let mut ack_reqs: Vec<Value> = Vec::new();
    let mut executed = 0usize;

    for row in rows {
        let Some(cmd_id) = row.first().and_then(|v| v.clone()) else {
            continue;
        };
        let action = row.get(2).and_then(|v| v.clone()).unwrap_or_default();
        let payload_str = row.get(3).and_then(|v| v.clone()).unwrap_or_else(|| "{}".to_string());
        let payload: Value = serde_json::from_str(&payload_str).unwrap_or_else(|_| json!({}));

        let outcome = execute_single_command(engine, &action, &payload).await;
        let now_iso = chrono::Utc::now().to_rfc3339();
        let (status, msg) = match outcome {
            Ok(m) => ("done", m),
            Err(e) => ("error", e),
        };
        ack_reqs.push(stmt_req(
            "UPDATE remote_commands SET status = ?1, executed_at = ?2, result_msg = ?3 WHERE id = ?4",
            vec![json!(status), json!(now_iso), json!(msg), json!(cmd_id)],
        ));
        executed += 1;
    }

    if !ack_reqs.is_empty() {
        let _ = exec_pipeline(&url, &token, ack_reqs).await;
        // Push fresh state right after executing remote commands so Web sees changes fast
        let fresh_settings = engine.settings.read().await.clone();
        let snap = engine.snapshot().await;
        let known = engine.mesh.get_all_known_clients().await;
        let _ = sync_snapshot_to_turso(&fresh_settings, &engine.db, &snap, &known).await;
    }

    Ok(executed)
}

async fn execute_single_command(
    engine: &Arc<MonitorEngine>,
    action: &str,
    payload: &Value,
) -> Result<String, String> {
    match action {
        "set_alarm_muted" => {
            let muted = payload.get("muted").and_then(|v| v.as_bool()).unwrap_or(true);
            {
                let mut s = engine.settings.write().await;
                s.alarm_muted = muted;
                engine.db.save_settings(&s)?;
            }
            engine.emit_snapshot_now().await;
            Ok(if muted {
                "Alarma silenciada".to_string()
            } else {
                "Alarma activada".to_string()
            })
        }
        "set_maintenance" => {
            let device_id = payload
                .get("deviceId")
                .and_then(|v| v.as_str())
                .ok_or("Falta deviceId")?;
            let enabled = payload.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false);
            let reason = payload
                .get("reason")
                .and_then(|v| v.as_str())
                .unwrap_or("Mantenimiento remoto desde Web")
                .to_string();
            let until = if enabled {
                payload
                    .get("until")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .map(|s| s.to_string())
                    .or_else(|| Some("MANUAL".to_string()))
            } else {
                None
            };
            let mut dev = engine
                .db
                .get_device_by_id(device_id)?
                .ok_or_else(|| format!("Equipo no encontrado: {device_id}"))?;
            dev.maintenance_until = until;
            dev.maintenance_reason = if enabled { reason } else { String::new() };
            engine.db.upsert_device(&dev)?;
            engine.reload_devices().await?;
            Ok(format!(
                "Mantenimiento {} para {}",
                if enabled { "activado" } else { "desactivado" },
                dev.name
            ))
        }
        "force_sync" => {
            engine.reload_devices().await?;
            engine.emit_snapshot_now().await;
            Ok("Sincronización y recarga ejecutadas".to_string())
        }
        "client_widget_command" => {
            let node_id = payload
                .get("nodeId")
                .and_then(|v| v.as_str())
                .ok_or("Falta nodeId")?
                .to_string();
            let profiles = engine.db.list_client_profiles().unwrap_or_default();
            let existing = profiles.get(&node_id).cloned();
            let next = ClientProfile {
                node_id: node_id.clone(),
                display_name: payload
                    .get("displayName")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string())
                    .or_else(|| existing.as_ref().map(|p| p.display_name.clone()))
                    .unwrap_or_else(|| node_id.clone()),
                device_ids: existing.as_ref().map(|p| p.device_ids.clone()).unwrap_or_default(),
                custom_template: existing.as_ref().and_then(|p| p.custom_template.clone()),
                preset_width: existing.as_ref().and_then(|p| p.preset_width),
                preset_height: existing.as_ref().and_then(|p| p.preset_height),
                remote_open: payload
                    .get("remoteOpen")
                    .and_then(|v| v.as_bool())
                    .or_else(|| existing.as_ref().and_then(|p| p.remote_open)),
                remote_locked: payload
                    .get("remoteLocked")
                    .and_then(|v| v.as_bool())
                    .or_else(|| existing.as_ref().and_then(|p| p.remote_locked)),
                command_seq: existing.map(|p| p.command_seq).unwrap_or(0) + 1,
            };
            engine.db.upsert_client_profile(&next)?;
            engine.emit_snapshot_now().await;
            Ok(format!("Comando de widget enviado a {}", next.display_name))
        }
        "update_client_profile" => {
            let node_id = payload
                .get("nodeId")
                .and_then(|v| v.as_str())
                .ok_or("Falta nodeId")?
                .to_string();
            let profiles = engine.db.list_client_profiles().unwrap_or_default();
            let existing = profiles.get(&node_id).cloned();
            let device_ids = payload
                .get("deviceIds")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_str().map(|s| s.to_string()))
                        .collect()
                })
                .unwrap_or_else(|| existing.as_ref().map(|p| p.device_ids.clone()).unwrap_or_default());
            let next = ClientProfile {
                node_id: node_id.clone(),
                display_name: payload
                    .get("displayName")
                    .and_then(|v| v.as_str())
                    .unwrap_or(&node_id)
                    .to_string(),
                device_ids,
                custom_template: existing.as_ref().and_then(|p| p.custom_template.clone()),
                preset_width: payload
                    .get("presetWidth")
                    .and_then(|v| v.as_u64())
                    .map(|v| v as u32)
                    .or_else(|| existing.as_ref().and_then(|p| p.preset_width)),
                preset_height: payload
                    .get("presetHeight")
                    .and_then(|v| v.as_u64())
                    .map(|v| v as u32)
                    .or_else(|| existing.as_ref().and_then(|p| p.preset_height)),
                remote_open: existing.as_ref().and_then(|p| p.remote_open),
                remote_locked: existing.as_ref().and_then(|p| p.remote_locked),
                command_seq: existing.map(|p| p.command_seq).unwrap_or(0) + 1,
            };
            engine.db.upsert_client_profile(&next)?;
            engine.emit_snapshot_now().await;
            Ok(format!("Perfil actualizado para {}", next.display_name))
        }
        "forget_client" => {
            let node_id = payload
                .get("nodeId")
                .and_then(|v| v.as_str())
                .ok_or("Falta nodeId")?;
            engine.mesh.forget_client(node_id).await?;
            engine.emit_snapshot_now().await;
            Ok(format!("Cliente {node_id} eliminado"))
        }
        "upsert_location" => {
            let loc = Location {
                id: payload
                    .get("id")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| format!("loc-{}", chrono::Utc::now().timestamp_millis())),
                name: payload
                    .get("name")
                    .and_then(|v| v.as_str())
                    .ok_or("Falta nombre de ubicación")?
                    .trim()
                    .to_string(),
                description: payload
                    .get("description")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string(),
            };
            engine.db.upsert_location(&loc)?;
            engine.emit_snapshot_now().await;
            Ok(format!("Ubicación '{}' guardada", loc.name))
        }
        "delete_location" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("Falta id")?;
            engine.db.delete_location(id)?;
            engine.emit_snapshot_now().await;
            Ok(format!("Ubicación '{id}' eliminada"))
        }
        "upsert_rig" => {
            let rig = Rig {
                id: payload
                    .get("id")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| format!("rig-{}", chrono::Utc::now().timestamp_millis())),
                location_id: payload
                    .get("locationId")
                    .and_then(|v| v.as_str())
                    .ok_or("Falta locationId")?
                    .to_string(),
                name: payload
                    .get("name")
                    .and_then(|v| v.as_str())
                    .ok_or("Falta nombre de taladro")?
                    .trim()
                    .to_string(),
                rig_type: payload
                    .get("rigType")
                    .and_then(|v| v.as_str())
                    .unwrap_or("taladro")
                    .to_string(),
                subnet: payload
                    .get("subnet")
                    .and_then(|v| v.as_str())
                    .unwrap_or("192.168.4.0/24")
                    .to_string(),
                lan_token: payload
                    .get("lanToken")
                    .and_then(|v| v.as_str())
                    .unwrap_or("RTO-SYSVENCOL")
                    .to_string(),
            };
            engine.db.upsert_rig(&rig)?;
            engine.emit_snapshot_now().await;
            Ok(format!("Taladro '{}' guardado", rig.name))
        }
        "delete_rig" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("Falta id")?;
            engine.db.delete_rig(id)?;
            engine.emit_snapshot_now().await;
            Ok(format!("Taladro '{id}' eliminado"))
        }
        "upsert_device" => {
            let active_rig = engine.settings.read().await.active_rig_id.clone();
            let id = payload
                .get("id")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .map(|s| s.to_string())
                .unwrap_or_else(|| format!("dev-{}", chrono::Utc::now().timestamp_millis()));
            let existing = engine.db.get_device_by_id(&id).ok().flatten();
            let extra_hosts = payload
                .get("extraHosts")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                        .filter(|s| !s.is_empty())
                        .collect()
                })
                .unwrap_or_else(|| existing.as_ref().map(|d| d.extra_hosts.clone()).unwrap_or_default());
            let dev = Device {
                id: id.clone(),
                rig_id: payload
                    .get("rigId")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string())
                    .or_else(|| existing.as_ref().map(|d| d.rig_id.clone()))
                    .unwrap_or(active_rig),
                name: payload
                    .get("name")
                    .and_then(|v| v.as_str())
                    .ok_or("Falta nombre de equipo")?
                    .trim()
                    .to_string(),
                host: payload
                    .get("host")
                    .and_then(|v| v.as_str())
                    .ok_or("Falta host/IP")?
                    .trim()
                    .to_string(),
                extra_hosts,
                widget_ip_mode: payload
                    .get("widgetIpMode")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string())
                    .or_else(|| existing.as_ref().map(|d| d.widget_ip_mode.clone()))
                    .unwrap_or_else(|| "primary".to_string()),
                icon: payload
                    .get("icon")
                    .and_then(|v| v.as_str())
                    .map(DeviceIcon::from_str)
                    .or_else(|| existing.as_ref().map(|d| d.icon.clone()))
                    .unwrap_or(DeviceIcon::Workstation),
                group_name: payload
                    .get("groupName")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string())
                    .or_else(|| existing.as_ref().map(|d| d.group_name.clone()))
                    .unwrap_or_else(|| "General".to_string()),
                badge: payload
                    .get("badge")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string())
                    .or_else(|| existing.as_ref().map(|d| d.badge.clone()))
                    .unwrap_or_default(),
                badge_color: payload
                    .get("badgeColor")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string())
                    .or_else(|| existing.as_ref().map(|d| d.badge_color.clone()))
                    .unwrap_or_else(|| "blue".to_string()),
                probe_kind: payload
                    .get("probeKind")
                    .and_then(|v| v.as_str())
                    .map(ProbeKind::from_str)
                    .or_else(|| existing.as_ref().map(|d| d.probe_kind.clone()))
                    .unwrap_or(ProbeKind::Auto),
                probe_port: payload
                    .get("probePort")
                    .and_then(|v| v.as_u64())
                    .map(|p| p as u16)
                    .or_else(|| existing.as_ref().and_then(|d| d.probe_port)),
                interval_ms: existing.as_ref().map(|d| d.interval_ms).unwrap_or(2000),
                timeout_ms: existing.as_ref().map(|d| d.timeout_ms).unwrap_or(1200),
                outage_threshold_sec: existing.as_ref().map(|d| d.outage_threshold_sec).unwrap_or(10),
                latency_warn_ms: existing.as_ref().map(|d| d.latency_warn_ms).unwrap_or(80),
                enabled: payload
                    .get("enabled")
                    .and_then(|v| v.as_bool())
                    .or_else(|| existing.as_ref().map(|d| d.enabled))
                    .unwrap_or(true),
                muted: payload
                    .get("muted")
                    .and_then(|v| v.as_bool())
                    .or_else(|| existing.as_ref().map(|d| d.muted))
                    .unwrap_or(false),
                sort_order: existing.as_ref().map(|d| d.sort_order).unwrap_or(99),
                maintenance_until: existing.as_ref().and_then(|d| d.maintenance_until.clone()),
                maintenance_reason: existing
                    .as_ref()
                    .map(|d| d.maintenance_reason.clone())
                    .unwrap_or_default(),
            };
            engine.db.upsert_device(&dev)?;
            engine.reload_devices().await?;
            Ok(format!("Equipo '{}' guardado", dev.name))
        }
        "delete_device" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("Falta id")?;
            engine.db.delete_device(id)?;
            engine.reload_devices().await?;
            Ok(format!("Equipo '{id}' eliminado"))
        }
        "update_alert_settings" => {
            {
                let mut s = engine.settings.write().await;
                if let Some(v) = payload.get("telegramEnabled").and_then(|v| v.as_bool()) {
                    s.telegram_enabled = v;
                }
                if let Some(v) = payload.get("telegramChatId").and_then(|v| v.as_str()) {
                    s.telegram_chat_id = v.trim().to_string();
                }
                if let Some(v) = payload.get("telegramBotToken").and_then(|v| v.as_str()) {
                    if !v.trim().is_empty() {
                        s.telegram_bot_token = v.trim().to_string();
                    }
                }
                if let Some(v) = payload.get("dailyEmailEnabled").and_then(|v| v.as_bool()) {
                    s.daily_email_enabled = v;
                }
                if let Some(v) = payload.get("dailyEmailTo").and_then(|v| v.as_str()) {
                    s.daily_email_to = v.trim().to_string();
                }
                if let Some(v) = payload.get("dailyEmailFrom").and_then(|v| v.as_str()) {
                    if !v.trim().is_empty() {
                        s.daily_email_from = v.trim().to_string();
                    }
                }
                if let Some(v) = payload.get("dailyEmailHour").and_then(|v| v.as_u64()) {
                    s.daily_email_hour = (v as u8).min(23);
                }
                if let Some(v) = payload.get("dailyEmailResendKey").and_then(|v| v.as_str()) {
                    if !v.trim().is_empty() {
                        s.daily_email_resend_key = v.trim().to_string();
                    }
                }
                if let Some(v) = payload.get("webhookEnabled").and_then(|v| v.as_bool()) {
                    s.webhook_enabled = v;
                }
                if let Some(v) = payload.get("webhookUrl").and_then(|v| v.as_str()) {
                    s.webhook_url = v.trim().to_string();
                }
                engine.db.save_settings(&s)?;
            }
            engine.emit_snapshot_now().await;
            Ok("Configuración de alertas actualizada".to_string())
        }
        other => Err(format!("Acción remota desconocida: {other}")),
    }
}
