use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::{DateTime, Local, NaiveDate};
use rusqlite::{params, Connection};

use crate::models::{
    AppSettings, ClientProfile, ClientTelemetry, DailySummaryRow, Device, DeviceIcon,
    LatencySample, Location, OutageRecord, ProbeKind, Rig, TombstoneRecord,
};

pub struct Database {
    conn: Mutex<Connection>,
    pub logs_dir: PathBuf,
}

impl Database {
    pub fn open(data_dir: PathBuf) -> Result<Self, String> {
        fs::create_dir_all(&data_dir).map_err(|e| format!("Error creando carpeta de datos: {e}"))?;
        let logs_dir = data_dir.join("registros");
        fs::create_dir_all(&logs_dir).map_err(|e| format!("Error creando carpeta registros: {e}"))?;

        let db_path = data_dir.join("monitor_rto.db");
        let conn = Connection::open(&db_path)
            .map_err(|e| format!("Error abriendo SQLite ({}): {e}", db_path.display()))?;

        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS locations (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS rigs (
                id TEXT PRIMARY KEY,
                location_id TEXT NOT NULL,
                name TEXT NOT NULL,
                rig_type TEXT NOT NULL DEFAULT 'taladro',
                subnet TEXT NOT NULL DEFAULT '192.168.4.0/24',
                lan_token TEXT NOT NULL DEFAULT 'RTO-SYSVENCOL'
            );

            CREATE TABLE IF NOT EXISTS devices (
                id TEXT PRIMARY KEY,
                rig_id TEXT NOT NULL DEFAULT 'rig-t130',
                name TEXT NOT NULL,
                host TEXT NOT NULL,
                icon TEXT NOT NULL DEFAULT 'Workstation',
                group_name TEXT NOT NULL DEFAULT 'General',
                badge TEXT NOT NULL DEFAULT '',
                badge_color TEXT NOT NULL DEFAULT 'blue',
                probe_kind TEXT NOT NULL DEFAULT 'icmp',
                probe_port INTEGER,
                interval_ms INTEGER NOT NULL DEFAULT 2000,
                timeout_ms INTEGER NOT NULL DEFAULT 1200,
                outage_threshold_sec INTEGER NOT NULL DEFAULT 10,
                latency_warn_ms INTEGER NOT NULL DEFAULT 100,
                enabled INTEGER NOT NULL DEFAULT 1,
                muted INTEGER NOT NULL DEFAULT 0,
                sort_order INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS outages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                device_id TEXT NOT NULL,
                device_name TEXT NOT NULL,
                host TEXT NOT NULL,
                event_id TEXT NOT NULL,
                started_at TEXT NOT NULL,
                ended_at TEXT,
                duration_sec INTEGER,
                status TEXT NOT NULL DEFAULT 'active',
                station TEXT NOT NULL,
                notes TEXT NOT NULL DEFAULT ''
            );
            CREATE INDEX IF NOT EXISTS idx_outages_started ON outages(started_at DESC);
            CREATE INDEX IF NOT EXISTS idx_outages_status ON outages(status);

            CREATE TABLE IF NOT EXISTS daily_stats (
                day TEXT NOT NULL,
                device_id TEXT NOT NULL,
                device_name TEXT NOT NULL,
                host TEXT NOT NULL,
                station TEXT NOT NULL,
                pings INTEGER NOT NULL DEFAULT 0,
                ok INTEGER NOT NULL DEFAULT 0,
                recovered INTEGER NOT NULL DEFAULT 0,
                closed_outages INTEGER NOT NULL DEFAULT 0,
                fluctuations INTEGER NOT NULL DEFAULT 0,
                sum_ms REAL NOT NULL DEFAULT 0.0,
                max_ms REAL NOT NULL DEFAULT 0.0,
                starts INTEGER NOT NULL DEFAULT 1,
                PRIMARY KEY (day, device_id)
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS client_profiles (
                node_id TEXT PRIMARY KEY,
                display_name TEXT NOT NULL DEFAULT '',
                device_ids_json TEXT NOT NULL DEFAULT '[]',
                custom_template_json TEXT
            );

            CREATE TABLE IF NOT EXISTS latency_samples (
                device_id TEXT NOT NULL,
                ts INTEGER NOT NULL,
                latency_ms REAL,
                ok INTEGER NOT NULL DEFAULT 1
            );
            CREATE INDEX IF NOT EXISTS idx_latency_dev_ts ON latency_samples(device_id, ts DESC);

            CREATE TABLE IF NOT EXISTS deleted_entities (
                entity_type TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                deleted_at TEXT NOT NULL,
                synced INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (entity_type, entity_id)
            );

            CREATE TABLE IF NOT EXISTS known_clients (
                node_id TEXT PRIMARY KEY,
                hostname TEXT NOT NULL,
                ips_json TEXT NOT NULL DEFAULT '[]',
                cpu_pct REAL NOT NULL DEFAULT 0.0,
                ram_pct REAL NOT NULL DEFAULT 0.0,
                disk_pct REAL NOT NULL DEFAULT 0.0,
                uptime_sec INTEGER NOT NULL DEFAULT 0,
                is_relay INTEGER NOT NULL DEFAULT 0,
                hops INTEGER NOT NULL DEFAULT 0,
                route_json TEXT NOT NULL DEFAULT '[]',
                last_seen_at TEXT NOT NULL,
                widget_open INTEGER NOT NULL DEFAULT 1,
                widget_locked INTEGER NOT NULL DEFAULT 0,
                widget_width INTEGER NOT NULL DEFAULT 0,
                widget_height INTEGER NOT NULL DEFAULT 0
            );
            ",
        )
        .map_err(|e| format!("Error inicializando esquema SQLite: {e}"))?;

        // Safe migrations for existing databases
        let _ = conn.execute("ALTER TABLE devices ADD COLUMN rig_id TEXT NOT NULL DEFAULT 'rig-t130'", []);
        let _ = conn.execute("ALTER TABLE devices ADD COLUMN badge TEXT NOT NULL DEFAULT ''", []);
        let _ = conn.execute("ALTER TABLE devices ADD COLUMN badge_color TEXT NOT NULL DEFAULT 'blue'", []);
        let _ = conn.execute("ALTER TABLE devices ADD COLUMN maintenance_until TEXT", []);
        let _ = conn.execute("ALTER TABLE devices ADD COLUMN maintenance_reason TEXT NOT NULL DEFAULT ''", []);
        let _ = conn.execute("ALTER TABLE devices ADD COLUMN extra_hosts_json TEXT NOT NULL DEFAULT '[]'", []);
        let _ = conn.execute("ALTER TABLE devices ADD COLUMN widget_ip_mode TEXT NOT NULL DEFAULT 'primary'", []);
        let _ = conn.execute("ALTER TABLE client_profiles ADD COLUMN extra_json TEXT NOT NULL DEFAULT '{}'", []);

        let db = Self {
            conn: Mutex::new(conn),
            logs_dir,
        };

        db.seed_defaults_if_empty()?;
        Ok(db)
    }

    fn seed_defaults_if_empty(&self) -> Result<(), String> {
        let loc_count: i64 = {
            let conn = self.conn.lock().map_err(|e| e.to_string())?;
            conn.query_row("SELECT COUNT(*) FROM locations", [], |r| r.get(0))
                .map_err(|e| e.to_string())?
        };
        if loc_count == 0 {
            self.upsert_location(&Location {
                id: "loc-petroind".to_string(),
                name: "PDVSA Petropiar — Macolla F2".to_string(),
                description: "Campamento Macolla F2 · Operaciones RTO".to_string(),
            })?;
            self.upsert_location(&Location {
                id: "loc-maturin".to_string(),
                name: "Maturín / San Remo".to_string(),
                description: "Sede Principal Sysvencol & Servidor RTO Petropiar".to_string(),
            })?;
            self.upsert_rig(&Rig {
                id: "rig-t130".to_string(),
                location_id: "loc-petroind".to_string(),
                name: "Taladro EDV-842 · Macolla F2".to_string(),
                rig_type: "taladro".to_string(),
                subnet: "192.168.4.0/24".to_string(),
                lan_token: "RTO-SYSVENCOL".to_string(),
            })?;
            self.upsert_rig(&Rig {
                id: "sede-maturin".to_string(),
                location_id: "loc-maturin".to_string(),
                name: "San Remo — PetroPiar".to_string(),
                rig_type: "sede".to_string(),
                subnet: "10.193.9.0/28".to_string(),
                lan_token: "RTO-SANREMO".to_string(),
            })?;
        }

        let count: i64 = {
            let conn = self.conn.lock().map_err(|e| e.to_string())?;
            conn.query_row("SELECT COUNT(*) FROM devices", [], |r| r.get(0))
                .map_err(|e| e.to_string())?
        };

        if count > 0 {
            return Ok(());
        }

        // Seed with the real As-Built Macolla F2 · Taladro EDV-842 Multi-IP topology
        let defaults: Vec<(&str, &str, &str, Vec<&str>, &str, DeviceIcon, &str, &str)> = vec![
            ("dev-mikrotik", "MikroTik hAP ax lite", "192.168.4.1", vec![], "primary", DeviceIcon::Router, "Tráiler Sysvencol", "GW · P1 WAN"),
            ("dev-pc-sysvencol", "PC Sysvencol (PC-04)", "192.168.4.236", vec!["192.168.5.103"], "all", DeviceIcon::Workstation, "Tráiler Sysvencol", "Rtr P3"),
            ("dev-geosysven", "GEOSYSVEN", "192.168.5.230", vec![], "primary", DeviceIcon::Server, "Tráiler Sysvencol", "SW-3 P3/P5"),
            ("dev-l-eperform", "E - PERFORM (PC-01)", "192.168.4.247", vec!["192.168.5.101", "10.196.2.21"], "all", DeviceIcon::Workstation, "Direccional SLB", "SW-1 P6 / SW-2 P2"),
            ("dev-l-esteering", "E - STEERING (PC-03)", "192.168.4.246", vec!["192.168.5.102", "10.196.2.22"], "all", DeviceIcon::Workstation, "Direccional SLB", "SW-1 P7 / SW-2 P3"),
            ("dev-l-box4", "BOX 4 (GO BOX)", "192.168.4.232", vec!["192.168.5.100"], "all", DeviceIcon::Server, "Direccional SLB", "SW-1 P5 · UE300"),
            ("dev-slb", "SLB", "192.168.5.99", vec![], "primary", DeviceIcon::Workstation, "Direccional SLB", "SW-1 P1/P2"),
            ("dev-pc-company", "PC Company Man", "192.168.4.228", vec![], "primary", DeviceIcon::Workstation, "Command Center", "SW-3 P2 · UE300"),
            ("dev-firewall-pdvsa", "Firewall PDVSA", "10.196.2.23", vec![], "primary", DeviceIcon::Firewall, "Command Center", "eth1 PDVSA / eth2 SVC"),
            ("dev-rto-sanremo", "Servidor RTO San Remo", "10.193.9.2", vec![], "primary", DeviceIcon::Server, "San Remo (PDVSA)", "Dell R6615"),
        ];

        for (idx, (id, name, host, extras, ip_mode, icon, group, badge)) in defaults.into_iter().enumerate() {
            let dev = Device {
                id: id.to_string(),
                rig_id: "rig-t130".to_string(),
                name: name.to_string(),
                host: host.to_string(),
                extra_hosts: extras.into_iter().map(|s| s.to_string()).collect(),
                widget_ip_mode: ip_mode.to_string(),
                icon,
                group_name: group.to_string(),
                badge: badge.to_string(),
                badge_color: "blue".to_string(),
                probe_kind: ProbeKind::Auto,
                probe_port: None,
                interval_ms: 2000,
                timeout_ms: 1200,
                outage_threshold_sec: 10,
                latency_warn_ms: 80,
                enabled: true,
                muted: false,
                sort_order: idx as i32,
                maintenance_until: None,
                maintenance_reason: String::new(),
            };
            self.upsert_device(&dev)?;
        }
        Ok(())
    }

    pub fn list_locations(&self) -> Result<Vec<Location>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT id, name, description FROM locations ORDER BY name ASC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(Location {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    description: r.get(2)?,
                })
            })
            .map_err(|e| e.to_string())?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    pub fn upsert_location(&self, loc: &Location) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO locations (id, name, description) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description",
            params![loc.id, loc.name, loc.description],
        )
        .map_err(|e| e.to_string())?;
        let _ = conn.execute(
            "DELETE FROM deleted_entities WHERE entity_type = 'location' AND entity_id = ?1",
            params![loc.id],
        );
        Ok(())
    }

    pub fn delete_location(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute("DELETE FROM locations WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO deleted_entities (entity_type, entity_id, deleted_at, synced)
             VALUES ('location', ?1, ?2, 0)
             ON CONFLICT(entity_type, entity_id) DO UPDATE SET deleted_at = excluded.deleted_at, synced = 0",
            params![id, now],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_rigs(&self) -> Result<Vec<Rig>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT id, location_id, name, rig_type, subnet, lan_token FROM rigs ORDER BY name ASC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(Rig {
                    id: r.get(0)?,
                    location_id: r.get(1)?,
                    name: r.get(2)?,
                    rig_type: r.get(3)?,
                    subnet: r.get(4)?,
                    lan_token: r.get(5)?,
                })
            })
            .map_err(|e| e.to_string())?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    pub fn upsert_rig(&self, rig: &Rig) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO rigs (id, location_id, name, rig_type, subnet, lan_token)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO UPDATE SET
                location_id = excluded.location_id,
                name = excluded.name,
                rig_type = excluded.rig_type,
                subnet = excluded.subnet,
                lan_token = excluded.lan_token",
            params![rig.id, rig.location_id, rig.name, rig.rig_type, rig.subnet, rig.lan_token],
        )
        .map_err(|e| e.to_string())?;
        let _ = conn.execute(
            "DELETE FROM deleted_entities WHERE entity_type = 'rig' AND entity_id = ?1",
            params![rig.id],
        );
        Ok(())
    }

    pub fn delete_rig(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute("DELETE FROM rigs WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO deleted_entities (entity_type, entity_id, deleted_at, synced)
             VALUES ('rig', ?1, ?2, 0)
             ON CONFLICT(entity_type, entity_id) DO UPDATE SET deleted_at = excluded.deleted_at, synced = 0",
            params![id, now],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_devices_by_rig(&self, rig_id: &str) -> Result<Vec<Device>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, rig_id, name, host, icon, group_name, badge, badge_color, probe_kind, probe_port,
                        interval_ms, timeout_ms, outage_threshold_sec, latency_warn_ms,
                        enabled, muted, sort_order, maintenance_until, maintenance_reason,
                        extra_hosts_json, widget_ip_mode
                 FROM devices WHERE rig_id = ?1 ORDER BY sort_order ASC, name ASC",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(params![rig_id], |row| {
                let icon_str: String = row.get(4)?;
                let kind_str: String = row.get(8)?;
                let port: Option<i64> = row.get(9)?;
                let extra_json: String = row.get::<_, Option<String>>(19)?.unwrap_or_else(|| "[]".to_string());
                let extra_hosts: Vec<String> = serde_json::from_str(&extra_json).unwrap_or_default();
                let widget_ip_mode: String = row
                    .get::<_, Option<String>>(20)?
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| "primary".to_string());
                Ok(Device {
                    id: row.get(0)?,
                    rig_id: row.get(1)?,
                    name: row.get(2)?,
                    host: row.get(3)?,
                    extra_hosts,
                    widget_ip_mode,
                    icon: DeviceIcon::from_str(&icon_str),
                    group_name: row.get(5)?,
                    badge: row.get(6)?,
                    badge_color: row.get(7)?,
                    probe_kind: ProbeKind::from_str(&kind_str),
                    probe_port: port.map(|p| p as u16),
                    interval_ms: row.get::<_, i64>(10)? as u64,
                    timeout_ms: row.get::<_, i64>(11)? as u64,
                    outage_threshold_sec: row.get::<_, i64>(12)? as u64,
                    latency_warn_ms: row.get::<_, i64>(13)? as u64,
                    enabled: row.get::<_, i64>(14)? != 0,
                    muted: row.get::<_, i64>(15)? != 0,
                    sort_order: row.get(16)?,
                    maintenance_until: row.get(17)?,
                    maintenance_reason: row.get::<_, Option<String>>(18)?.unwrap_or_default(),
                })
            })
            .map_err(|e| e.to_string())?;

        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn list_devices(&self) -> Result<Vec<Device>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, rig_id, name, host, icon, group_name, badge, badge_color, probe_kind, probe_port,
                        interval_ms, timeout_ms, outage_threshold_sec, latency_warn_ms,
                        enabled, muted, sort_order, maintenance_until, maintenance_reason,
                        extra_hosts_json, widget_ip_mode
                 FROM devices ORDER BY sort_order ASC, name ASC",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map([], |row| {
                let icon_str: String = row.get(4)?;
                let kind_str: String = row.get(8)?;
                let port: Option<i64> = row.get(9)?;
                let extra_json: String = row.get::<_, Option<String>>(19)?.unwrap_or_else(|| "[]".to_string());
                let extra_hosts: Vec<String> = serde_json::from_str(&extra_json).unwrap_or_default();
                let widget_ip_mode: String = row
                    .get::<_, Option<String>>(20)?
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| "primary".to_string());
                Ok(Device {
                    id: row.get(0)?,
                    rig_id: row.get(1)?,
                    name: row.get(2)?,
                    host: row.get(3)?,
                    extra_hosts,
                    widget_ip_mode,
                    icon: DeviceIcon::from_str(&icon_str),
                    group_name: row.get(5)?,
                    badge: row.get(6)?,
                    badge_color: row.get(7)?,
                    probe_kind: ProbeKind::from_str(&kind_str),
                    probe_port: port.map(|p| p as u16),
                    interval_ms: row.get::<_, i64>(10)? as u64,
                    timeout_ms: row.get::<_, i64>(11)? as u64,
                    outage_threshold_sec: row.get::<_, i64>(12)? as u64,
                    latency_warn_ms: row.get::<_, i64>(13)? as u64,
                    enabled: row.get::<_, i64>(14)? != 0,
                    muted: row.get::<_, i64>(15)? != 0,
                    sort_order: row.get(16)?,
                    maintenance_until: row.get(17)?,
                    maintenance_reason: row.get::<_, Option<String>>(18)?.unwrap_or_default(),
                })
            })
            .map_err(|e| e.to_string())?;

        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn upsert_device(&self, dev: &Device) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let extra_hosts_json = serde_json::to_string(&dev.extra_hosts).unwrap_or_else(|_| "[]".to_string());
        let widget_ip_mode = if dev.widget_ip_mode.trim().is_empty() {
            "primary"
        } else {
            dev.widget_ip_mode.trim()
        };
        conn.execute(
            "INSERT INTO devices (
                id, rig_id, name, host, icon, group_name, badge, badge_color, probe_kind, probe_port,
                interval_ms, timeout_ms, outage_threshold_sec, latency_warn_ms,
                enabled, muted, sort_order, maintenance_until, maintenance_reason,
                extra_hosts_json, widget_ip_mode
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21)
             ON CONFLICT(id) DO UPDATE SET
                rig_id = excluded.rig_id,
                name = excluded.name,
                host = excluded.host,
                icon = excluded.icon,
                group_name = excluded.group_name,
                badge = excluded.badge,
                badge_color = excluded.badge_color,
                probe_kind = excluded.probe_kind,
                probe_port = excluded.probe_port,
                interval_ms = excluded.interval_ms,
                timeout_ms = excluded.timeout_ms,
                outage_threshold_sec = excluded.outage_threshold_sec,
                latency_warn_ms = excluded.latency_warn_ms,
                enabled = excluded.enabled,
                muted = excluded.muted,
                sort_order = excluded.sort_order,
                maintenance_until = excluded.maintenance_until,
                maintenance_reason = excluded.maintenance_reason,
                extra_hosts_json = excluded.extra_hosts_json,
                widget_ip_mode = excluded.widget_ip_mode",
            params![
                dev.id,
                dev.rig_id,
                dev.name,
                dev.host,
                dev.icon.as_str(),
                dev.group_name,
                dev.badge,
                dev.badge_color,
                dev.probe_kind.as_str(),
                dev.probe_port.map(|p| p as i64),
                dev.interval_ms as i64,
                dev.timeout_ms as i64,
                dev.outage_threshold_sec as i64,
                dev.latency_warn_ms as i64,
                if dev.enabled { 1 } else { 0 },
                if dev.muted { 1 } else { 0 },
                dev.sort_order,
                dev.maintenance_until,
                dev.maintenance_reason,
                extra_hosts_json,
                widget_ip_mode,
            ],
        )
        .map_err(|e| format!("Error guardando equipo: {e}"))?;
        let _ = conn.execute(
            "DELETE FROM deleted_entities WHERE entity_type = 'device' AND entity_id = ?1",
            params![dev.id],
        );
        Ok(())
    }

    /// Clears all operational history (outages, daily stats, latency samples, client profiles)
    /// while preserving configured devices, rigs, locations, and settings.
    pub fn reset_operational_data(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute_batch(
            "DELETE FROM outages;
             DELETE FROM daily_stats;
             DELETE FROM latency_samples;
             DELETE FROM client_profiles;
             VACUUM;",
        )
        .map_err(|e| format!("Error limpiando datos operativos: {e}"))?;
        Ok(())
    }

    pub fn set_device_maintenance(
        &self,
        device_id: &str,
        until: Option<&str>,
        reason: &str,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE devices SET maintenance_until = ?1, maintenance_reason = ?2 WHERE id = ?3",
            params![until, reason, device_id],
        )
        .map_err(|e| format!("Error actualizando mantenimiento: {e}"))?;
        Ok(())
    }

    pub fn insert_latency_sample(
        &self,
        device_id: &str,
        ts: i64,
        latency_ms: Option<f64>,
        ok: bool,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO latency_samples (device_id, ts, latency_ms, ok) VALUES (?1, ?2, ?3, ?4)",
            params![device_id, ts, latency_ms, if ok { 1 } else { 0 }],
        )
        .map_err(|e| e.to_string())?;
        // Prune samples older than 24h periodically
        let cutoff = ts - 86_400;
        let _ = conn.execute(
            "DELETE FROM latency_samples WHERE ts < ?1",
            params![cutoff],
        );
        Ok(())
    }

    pub fn get_latency_samples_24h(&self, device_id: &str) -> Result<Vec<LatencySample>, String> {
        let cutoff = chrono::Utc::now().timestamp() - 86_400;
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT ts, latency_ms, ok FROM latency_samples
                 WHERE device_id = ?1 AND ts >= ?2
                 ORDER BY ts ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![device_id, cutoff], |r| {
                Ok(LatencySample {
                    ts: r.get(0)?,
                    latency_ms: r.get(1)?,
                    ok: r.get::<_, i64>(2)? != 0,
                })
            })
            .map_err(|e| e.to_string())?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    pub fn delete_device(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute("DELETE FROM devices WHERE id = ?1", params![id])
            .map_err(|e| format!("Error eliminando equipo: {e}"))?;
        let _ = conn.execute(
            "INSERT INTO deleted_entities (entity_type, entity_id, deleted_at, synced)
             VALUES ('device', ?1, ?2, 0)
             ON CONFLICT(entity_type, entity_id) DO UPDATE SET deleted_at = excluded.deleted_at, synced = 0",
            params![id, now],
        );
        Ok(())
    }

    pub fn get_device_by_id(&self, id: &str) -> Result<Option<Device>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, rig_id, name, host, icon, group_name, badge, badge_color, probe_kind, probe_port,
                        interval_ms, timeout_ms, outage_threshold_sec, latency_warn_ms,
                        enabled, muted, sort_order, maintenance_until, maintenance_reason,
                        extra_hosts_json, widget_ip_mode
                 FROM devices WHERE id = ?1 LIMIT 1",
            )
            .map_err(|e| e.to_string())?;
        let mut rows = stmt
            .query_map(params![id], |r| {
                let icon_str: String = r.get(4)?;
                let kind_str: String = r.get(8)?;
                let extra_json: String = r.get::<_, Option<String>>(19)?.unwrap_or_else(|| "[]".to_string());
                let extra_hosts: Vec<String> = serde_json::from_str(&extra_json).unwrap_or_default();
                let widget_ip_mode: String = r
                    .get::<_, Option<String>>(20)?
                    .unwrap_or_else(|| "primary".to_string());
                Ok(Device {
                    id: r.get(0)?,
                    rig_id: r.get(1)?,
                    name: r.get(2)?,
                    host: r.get(3)?,
                    extra_hosts,
                    widget_ip_mode,
                    icon: DeviceIcon::from_str(&icon_str),
                    group_name: r.get(5)?,
                    badge: r.get(6)?,
                    badge_color: r.get(7)?,
                    probe_kind: ProbeKind::from_str(&kind_str),
                    probe_port: r.get::<_, Option<i64>>(9)?.map(|v| v as u16),
                    interval_ms: r.get::<_, i64>(10)?.max(500) as u64,
                    timeout_ms: r.get::<_, i64>(11)?.max(300) as u64,
                    outage_threshold_sec: r.get::<_, i64>(12)?.max(2) as u64,
                    latency_warn_ms: r.get::<_, i64>(13)?.max(10) as u64,
                    enabled: r.get::<_, i64>(14)? != 0,
                    muted: r.get::<_, i64>(15)? != 0,
                    sort_order: r.get(16)?,
                    maintenance_until: r.get(17)?,
                    maintenance_reason: r.get::<_, Option<String>>(18)?.unwrap_or_default(),
                })
            })
            .map_err(|e| e.to_string())?;
        if let Some(res) = rows.next() {
            Ok(Some(res.map_err(|e| e.to_string())?))
        } else {
            Ok(None)
        }
    }

    pub fn reorder_devices(&self, ordered_ids: &[String]) -> Result<(), String> {
        let mut conn = self.conn.lock().map_err(|e| e.to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        for (idx, id) in ordered_ids.iter().enumerate() {
            tx.execute(
                "UPDATE devices SET sort_order = ?1 WHERE id = ?2",
                params![idx as i32, id],
            )
            .map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn load_settings(&self) -> Result<AppSettings, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let raw: Result<String, _> = conn.query_row(
            "SELECT value FROM settings WHERE key = 'app_settings'",
            [],
            |r| r.get(0),
        );
        match raw {
            Ok(json) => Ok(serde_json::from_str(&json).unwrap_or_default()),
            Err(_) => Ok(AppSettings::default()),
        }
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<(), String> {
        let json = serde_json::to_string(settings).map_err(|e| e.to_string())?;
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO settings (key, value) VALUES ('app_settings', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![json],
        )
        .map_err(|e| format!("Error guardando configuración: {e}"))?;
        Ok(())
    }

    pub fn list_client_profiles(&self) -> Result<std::collections::HashMap<String, ClientProfile>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT node_id, display_name, device_ids_json, custom_template_json, extra_json FROM client_profiles")
            .map_err(|e| e.to_string())?;
        let mut map = std::collections::HashMap::new();
        let rows = stmt
            .query_map([], |r| {
                let node_id: String = r.get(0)?;
                let display_name: String = r.get(1)?;
                let ids_json: String = r.get(2)?;
                let tpl_json: Option<String> = r.get(3)?;
                let extra_json: String = r.get::<_, Option<String>>(4)?.unwrap_or_else(|| "{}".to_string());
                let device_ids: Vec<String> = serde_json::from_str(&ids_json).unwrap_or_default();
                let custom_template = tpl_json.and_then(|s| serde_json::from_str(&s).ok());
                let extra: serde_json::Value = serde_json::from_str(&extra_json).unwrap_or_default();
                Ok(ClientProfile {
                    node_id,
                    display_name,
                    device_ids,
                    custom_template,
                    preset_width: extra.get("presetWidth").and_then(|v| v.as_u64()).map(|v| v as u32),
                    preset_height: extra.get("presetHeight").and_then(|v| v.as_u64()).map(|v| v as u32),
                    remote_open: extra.get("remoteOpen").and_then(|v| v.as_bool()),
                    remote_locked: extra.get("remoteLocked").and_then(|v| v.as_bool()),
                    command_seq: extra.get("commandSeq").and_then(|v| v.as_u64()).unwrap_or(0),
                })
            })
            .map_err(|e| e.to_string())?;

        for row in rows.flatten() {
            map.insert(row.node_id.clone(), row);
        }
        Ok(map)
    }

    pub fn upsert_client_profile(&self, profile: &ClientProfile) -> Result<(), String> {
        let ids_json = serde_json::to_string(&profile.device_ids).map_err(|e| e.to_string())?;
        let tpl_json = match &profile.custom_template {
            Some(t) => Some(serde_json::to_string(t).map_err(|e| e.to_string())?),
            None => None,
        };
        let extra_json = serde_json::json!({
            "presetWidth": profile.preset_width,
            "presetHeight": profile.preset_height,
            "remoteOpen": profile.remote_open,
            "remoteLocked": profile.remote_locked,
            "commandSeq": profile.command_seq,
        })
        .to_string();
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO client_profiles (node_id, display_name, device_ids_json, custom_template_json, extra_json)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(node_id) DO UPDATE SET
                display_name = excluded.display_name,
                device_ids_json = excluded.device_ids_json,
                custom_template_json = excluded.custom_template_json,
                extra_json = excluded.extra_json",
            params![profile.node_id, profile.display_name, ids_json, tpl_json, extra_json],
        )
        .map_err(|e| format!("Error guardando perfil del cliente: {e}"))?;
        Ok(())
    }

    pub fn delete_client_profile(&self, node_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute("DELETE FROM client_profiles WHERE node_id = ?1", params![node_id])
            .map_err(|e| e.to_string())?;
        let _ = conn.execute(
            "INSERT INTO deleted_entities (entity_type, entity_id, deleted_at, synced)
             VALUES ('client_profile', ?1, ?2, 0)
             ON CONFLICT(entity_type, entity_id) DO UPDATE SET deleted_at = excluded.deleted_at, synced = 0",
            params![node_id, now],
        );
        Ok(())
    }

    pub fn upsert_known_client(&self, c: &ClientTelemetry) -> Result<(), String> {
        let ips_json = serde_json::to_string(&c.ips).unwrap_or_else(|_| "[]".to_string());
        let route_json = serde_json::to_string(&c.route).unwrap_or_else(|_| "[]".to_string());
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO known_clients (
                node_id, hostname, ips_json, cpu_pct, ram_pct, disk_pct, uptime_sec,
                is_relay, hops, route_json, last_seen_at, widget_open, widget_locked,
                widget_width, widget_height
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
             ON CONFLICT(node_id) DO UPDATE SET
                hostname = excluded.hostname,
                ips_json = excluded.ips_json,
                cpu_pct = excluded.cpu_pct,
                ram_pct = excluded.ram_pct,
                disk_pct = excluded.disk_pct,
                uptime_sec = excluded.uptime_sec,
                is_relay = excluded.is_relay,
                hops = excluded.hops,
                route_json = excluded.route_json,
                last_seen_at = excluded.last_seen_at,
                widget_open = excluded.widget_open,
                widget_locked = excluded.widget_locked,
                widget_width = excluded.widget_width,
                widget_height = excluded.widget_height",
            params![
                c.node_id,
                c.hostname,
                ips_json,
                c.cpu_pct,
                c.ram_pct,
                c.disk_pct,
                c.uptime_sec as i64,
                if c.is_relay { 1i64 } else { 0i64 },
                c.hops as i64,
                route_json,
                c.last_seen_at,
                if c.widget_open { 1i64 } else { 0i64 },
                if c.widget_locked { 1i64 } else { 0i64 },
                c.widget_width as i64,
                c.widget_height as i64,
            ],
        )
        .map_err(|e| e.to_string())?;
        let _ = conn.execute(
            "DELETE FROM deleted_entities WHERE entity_type = 'client_node' AND entity_id = ?1",
            params![c.node_id],
        );
        Ok(())
    }

    pub fn list_known_clients(&self) -> Result<Vec<ClientTelemetry>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT node_id, hostname, ips_json, cpu_pct, ram_pct, disk_pct, uptime_sec,
                        is_relay, hops, route_json, last_seen_at, widget_open, widget_locked,
                        widget_width, widget_height
                 FROM known_clients ORDER BY hostname ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                let ips_json: String = r.get(2)?;
                let route_json: String = r.get(9)?;
                Ok(ClientTelemetry {
                    node_id: r.get(0)?,
                    hostname: r.get(1)?,
                    ips: serde_json::from_str(&ips_json).unwrap_or_default(),
                    cpu_pct: r.get(3)?,
                    ram_pct: r.get(4)?,
                    disk_pct: r.get(5)?,
                    uptime_sec: r.get::<_, i64>(6)?.max(0) as u64,
                    is_relay: r.get::<_, i64>(7)? != 0,
                    hops: r.get::<_, i64>(8)?.max(0) as u8,
                    route: serde_json::from_str(&route_json).unwrap_or_default(),
                    last_seen_at: r.get(10)?,
                    widget_open: r.get::<_, i64>(11)? != 0,
                    widget_locked: r.get::<_, i64>(12)? != 0,
                    widget_width: r.get::<_, i64>(13)?.max(0) as u32,
                    widget_height: r.get::<_, i64>(14)?.max(0) as u32,
                    local_devices: Vec::new(),
                    is_online: false,
                })
            })
            .map_err(|e| e.to_string())?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    pub fn delete_known_client(&self, node_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute("DELETE FROM known_clients WHERE node_id = ?1", params![node_id])
            .map_err(|e| e.to_string())?;
        let _ = conn.execute(
            "INSERT INTO deleted_entities (entity_type, entity_id, deleted_at, synced)
             VALUES ('client_node', ?1, ?2, 0)
             ON CONFLICT(entity_type, entity_id) DO UPDATE SET deleted_at = excluded.deleted_at, synced = 0",
            params![node_id, now],
        );
        Ok(())
    }

    pub fn list_pending_tombstones(&self) -> Result<Vec<TombstoneRecord>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT entity_type, entity_id, deleted_at FROM deleted_entities WHERE synced = 0")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(TombstoneRecord {
                    entity_type: r.get(0)?,
                    entity_id: r.get(1)?,
                    deleted_at: r.get(2)?,
                })
            })
            .map_err(|e| e.to_string())?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    pub fn mark_tombstones_synced(&self, items: &[TombstoneRecord]) -> Result<(), String> {
        if items.is_empty() {
            return Ok(());
        }
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        for item in items {
            let _ = conn.execute(
                "UPDATE deleted_entities SET synced = 1 WHERE entity_type = ?1 AND entity_id = ?2",
                params![item.entity_type, item.entity_id],
            );
        }
        Ok(())
    }

    pub fn apply_remote_tombstones(&self, items: &[TombstoneRecord]) -> Result<usize, String> {
        if items.is_empty() {
            return Ok(0);
        }
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut applied = 0usize;
        for item in items {
            let changed = match item.entity_type.as_str() {
                "location" => conn.execute("DELETE FROM locations WHERE id = ?1", params![item.entity_id]).unwrap_or(0),
                "rig" => conn.execute("DELETE FROM rigs WHERE id = ?1", params![item.entity_id]).unwrap_or(0),
                "device" => conn.execute("DELETE FROM devices WHERE id = ?1", params![item.entity_id]).unwrap_or(0),
                "client_profile" => conn.execute("DELETE FROM client_profiles WHERE node_id = ?1", params![item.entity_id]).unwrap_or(0),
                "client_node" => conn.execute("DELETE FROM known_clients WHERE node_id = ?1", params![item.entity_id]).unwrap_or(0),
                _ => 0,
            };
            if changed > 0 {
                applied += 1;
            }
            let _ = conn.execute(
                "INSERT INTO deleted_entities (entity_type, entity_id, deleted_at, synced)
                 VALUES (?1, ?2, ?3, 1)
                 ON CONFLICT(entity_type, entity_id) DO UPDATE SET deleted_at = excluded.deleted_at, synced = 1",
                params![item.entity_type, item.entity_id, item.deleted_at],
            );
        }
        Ok(applied)
    }

    pub fn increment_monitor_starts(&self, station: &str) -> Result<(), String> {
        let today = Local::now().format("%Y-%m-%d").to_string();
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE daily_stats SET starts = starts + 1, station = ?1 WHERE day = ?2",
            params![station, today],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn record_ping_sample(
        &self,
        day: &str,
        dev: &Device,
        station: &str,
        ok: bool,
        latency_ms: Option<f64>,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let ms = latency_ms.unwrap_or(0.0);
        let ok_inc = if ok { 1i64 } else { 0i64 };
        conn.execute(
            "INSERT INTO daily_stats (day, device_id, device_name, host, station, pings, ok, sum_ms, max_ms, starts)
             VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, ?7, ?8, 1)
             ON CONFLICT(day, device_id) DO UPDATE SET
                device_name = excluded.device_name,
                host = excluded.host,
                station = excluded.station,
                pings = daily_stats.pings + 1,
                ok = daily_stats.ok + excluded.ok,
                sum_ms = daily_stats.sum_ms + excluded.sum_ms,
                max_ms = MAX(daily_stats.max_ms, excluded.max_ms)",
            params![day, dev.id, dev.name, dev.host, station, ok_inc, ms, ms],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn increment_daily_counter(
        &self,
        day: &str,
        dev: &Device,
        station: &str,
        column: &str,
    ) -> Result<(), String> {
        let sql = match column {
            "recovered" => "UPDATE daily_stats SET recovered = recovered + 1 WHERE day = ?1 AND device_id = ?2",
            "closed_outages" => "UPDATE daily_stats SET closed_outages = closed_outages + 1 WHERE day = ?1 AND device_id = ?2",
            "fluctuations" => "UPDATE daily_stats SET fluctuations = fluctuations + 1 WHERE day = ?1 AND device_id = ?2",
            _ => return Ok(()),
        };
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let updated = conn.execute(sql, params![day, dev.id]).map_err(|e| e.to_string())?;
        if updated == 0 {
            conn.execute(
                "INSERT OR IGNORE INTO daily_stats (day, device_id, device_name, host, station, starts)
                 VALUES (?1, ?2, ?3, ?4, ?5, 1)",
                params![day, dev.id, dev.name, dev.host, station],
            )
            .map_err(|e| e.to_string())?;
            conn.execute(sql, params![day, dev.id]).map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn open_outage(
        &self,
        dev: &Device,
        event_id: &str,
        started_at: &DateTime<Local>,
        station: &str,
    ) -> Result<i64, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO outages (device_id, device_name, host, event_id, started_at, status, station, notes)
             VALUES (?1, ?2, ?3, ?4, ?5, 'active', ?6, '')",
            params![
                dev.id,
                dev.name,
                dev.host,
                event_id,
                started_at.to_rfc3339(),
                station
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(conn.last_insert_rowid())
    }

    pub fn recover_outage(
        &self,
        outage_id: i64,
        ended_at: &DateTime<Local>,
        duration_sec: i64,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE outages SET ended_at = ?1, duration_sec = ?2, status = 'recovered'
             WHERE id = ?3",
            params![ended_at.to_rfc3339(), duration_sec, outage_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn close_all_active_outages(&self) -> Result<usize, String> {
        let now = Local::now();
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT id, device_id, started_at FROM outages WHERE status = 'active'")
            .map_err(|e| e.to_string())?;

        let actives: Vec<(i64, String, String)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();

        drop(stmt);

        for (id, device_id, started_str) in &actives {
            let dur = DateTime::parse_from_rfc3339(started_str)
                .map(|dt| (now.timestamp() - dt.timestamp()).max(0))
                .unwrap_or(0);
            let day = DateTime::parse_from_rfc3339(started_str)
                .map(|dt| dt.format("%Y-%m-%d").to_string())
                .unwrap_or_else(|_| now.format("%Y-%m-%d").to_string());

            conn.execute(
                "UPDATE outages SET ended_at = ?1, duration_sec = ?2, status = 'closed' WHERE id = ?3",
                params![now.to_rfc3339(), dur, id],
            )
            .map_err(|e| e.to_string())?;

            let _ = conn.execute(
                "UPDATE daily_stats SET closed_outages = closed_outages + 1 WHERE day = ?1 AND device_id = ?2",
                params![day, device_id],
            );
        }

        Ok(actives.len())
    }

    pub fn update_outage_note(&self, id: i64, note: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE outages SET notes = ?1 WHERE id = ?2",
            params![note, id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_outages(&self, limit: i64) -> Result<Vec<OutageRecord>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, device_id, device_name, host, event_id, started_at, ended_at,
                        duration_sec, status, station, notes
                 FROM outages ORDER BY id DESC LIMIT ?1",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(params![limit], |r| {
                Ok(OutageRecord {
                    id: r.get(0)?,
                    device_id: r.get(1)?,
                    device_name: r.get(2)?,
                    host: r.get(3)?,
                    event_id: r.get(4)?,
                    started_at: r.get(5)?,
                    ended_at: r.get(6)?,
                    duration_sec: r.get(7)?,
                    status: r.get(8)?,
                    station: r.get(9)?,
                    notes: r.get(10)?,
                })
            })
            .map_err(|e| e.to_string())?;

        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn list_daily_summary(&self, days_limit: i64) -> Result<Vec<DailySummaryRow>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT day, device_id, device_name, host, station, pings, ok,
                        recovered, closed_outages, fluctuations, sum_ms, max_ms, starts
                 FROM daily_stats
                 ORDER BY day DESC, device_name ASC
                 LIMIT ?1",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(params![days_limit], |r| {
                let pings: i64 = r.get(5)?;
                let ok: i64 = r.get(6)?;
                let sum_ms: f64 = r.get(10)?;
                let max_ms: f64 = r.get(11)?;
                let avail = if pings > 0 {
                    ((ok as f64 / pings as f64) * 1000.0).round() / 10.0
                } else {
                    0.0
                };
                let avg = if ok > 0 {
                    ((sum_ms / ok as f64) * 10.0).round() / 10.0
                } else {
                    0.0
                };
                Ok(DailySummaryRow {
                    day: r.get(0)?,
                    device_id: r.get(1)?,
                    device_name: r.get(2)?,
                    host: r.get(3)?,
                    station: r.get(4)?,
                    availability_pct: avail,
                    recovered_outages: r.get::<_, i64>(7)? as u64,
                    closed_outages: r.get::<_, i64>(8)? as u64,
                    fluctuations: r.get::<_, i64>(9)? as u64,
                    avg_latency_ms: avg,
                    max_latency_ms: (max_ms * 10.0).round() / 10.0,
                    total_pings: pings as u64,
                    monitor_starts: r.get::<_, i64>(12)? as u64,
                })
            })
            .map_err(|e| e.to_string())?;

        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn load_today_stats(&self) -> Result<std::collections::HashMap<String, (u64, u64, u64, u64, f64, f64)>, String> {
        let today = Local::now().format("%Y-%m-%d").to_string();
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT device_id, pings, ok, fluctuations, recovered + closed_outages, sum_ms, max_ms
                 FROM daily_stats WHERE day = ?1",
            )
            .map_err(|e| e.to_string())?;

        let mut map = std::collections::HashMap::new();
        let rows = stmt
            .query_map(params![today], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)? as u64,
                    r.get::<_, i64>(2)? as u64,
                    r.get::<_, i64>(3)? as u64,
                    r.get::<_, i64>(4)? as u64,
                    r.get::<_, f64>(5)?,
                    r.get::<_, f64>(6)?,
                ))
            })
            .map_err(|e| e.to_string())?;

        for r in rows.flatten() {
            map.insert(r.0, (r.1, r.2, r.3, r.4, r.5, r.6));
        }
        Ok(map)
    }

    /// Exports v5.7-compatible monthly CSVs (UTF-8 BOM, semicolon delimiter)
    /// into `registros/caidas_YYYY-MM.csv` and `registros/resumen_YYYY-MM.csv`.
    pub fn export_monthly_csvs(&self) -> Result<(String, String), String> {
        let month_key = Local::now().format("%Y-%m").to_string();
        let caidas_path = self.logs_dir.join(format!("caidas_{month_key}.csv"));
        let resumen_path = self.logs_dir.join(format!("resumen_{month_key}.csv"));

        let outages = self.list_outages(5000)?;
        let mut caidas_csv = String::from("\u{FEFF}Fecha;Hora inicio;Hora fin;Duración;Equipo;IP;Evento;Estación;Observaciones\r\n");
        for o in outages.iter().rev() {
            let (fecha, h_ini) = match DateTime::parse_from_rfc3339(&o.started_at) {
                Ok(dt) => {
                    let local: DateTime<Local> = dt.into();
                    if local.format("%Y-%m").to_string() != month_key {
                        continue;
                    }
                    (
                        local.format("%d/%m/%Y").to_string(),
                        local.format("%H:%M:%S").to_string(),
                    )
                }
                Err(_) => continue,
            };

            let h_fin = if o.status == "closed" {
                "Monitor cerrado".to_string()
            } else if o.status == "active" {
                "En curso".to_string()
            } else if let Some(ref end_s) = o.ended_at {
                DateTime::parse_from_rfc3339(end_s)
                    .map(|dt| DateTime::<Local>::from(dt).format("%H:%M:%S").to_string())
                    .unwrap_or_default()
            } else {
                String::new()
            };

            let dur_txt = o.duration_sec.map(format_duration).unwrap_or_default();
            let clean_notes = o.notes.replace(';', ",").replace(['\r', '\n'], " ");
            caidas_csv.push_str(&format!(
                "{fecha};{h_ini};{h_fin};{dur_txt};{};{};{};{};{clean_notes}\r\n",
                o.device_name, o.host, o.event_id, o.station
            ));
        }
        write_atomic(&caidas_path, caidas_csv.as_bytes())?;

        let summaries = self.list_daily_summary(5000)?;
        let mut resumen_csv = String::from("\u{FEFF}Fecha;Equipo;IP;Disponibilidad %;Caídas recuperadas;Caídas por cierre;Fluctuaciones cortas;Latencia prom (ms);Latencia máx (ms);Pings;Arranques del monitor;Estación\r\n");
        for s in summaries.iter().rev() {
            if !s.day.starts_with(&month_key) {
                continue;
            }
            let fecha = NaiveDate::parse_from_str(&s.day, "%Y-%m-%d")
                .map(|d| d.format("%d/%m/%Y").to_string())
                .unwrap_or_else(|_| s.day.clone());
            let disp = format!("{:.1}", s.availability_pct).replace('.', ",");
            resumen_csv.push_str(&format!(
                "{fecha};{};{};{disp};{};{};{};{:.0};{:.0};{};{};{}\r\n",
                s.device_name,
                s.host,
                s.recovered_outages,
                s.closed_outages,
                s.fluctuations,
                s.avg_latency_ms,
                s.max_latency_ms,
                s.total_pings,
                s.monitor_starts,
                s.station
            ));
        }
        write_atomic(&resumen_path, resumen_csv.as_bytes())?;

        Ok((
            caidas_path.to_string_lossy().to_string(),
            resumen_path.to_string_lossy().to_string(),
        ))
    }

    pub fn import_legacy_equipos_json(&self, json_content: &str, rig_id: &str) -> Result<usize, String> {
        let raw: Vec<Vec<String>> = serde_json::from_str(json_content)
            .map_err(|e| format!("JSON inválido (se esperaba [[nombre, ip, tipo], ...]): {e}"))?;
        if raw.is_empty() {
            return Err("El archivo equipos.json está vacío.".to_string());
        }

        let existing = self.list_devices()?;
        let mut next_order = existing.len() as i32;
        let mut imported = 0usize;

        for row in raw {
            if row.len() < 2 {
                continue;
            }
            let name = row[0].trim().to_string();
            let host = row[1].trim().to_string();
            let icon = row
                .get(2)
                .map(|s| DeviceIcon::from_str(s))
                .unwrap_or(DeviceIcon::Workstation);

            if name.is_empty() || host.is_empty() {
                continue;
            }

            let group_name = if host.starts_with("192.168.4.") {
                "Local RTO (4.x)".to_string()
            } else if host.starts_with("192.168.5.") {
                "Sitio Remoto (5.x)".to_string()
            } else {
                "Importados v5.7".to_string()
            };

            let slug: String = format!("{name}-{host}")
                .to_lowercase()
                .chars()
                .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
                .collect();

            let dev = Device {
                id: format!("imp-{slug}"),
                rig_id: rig_id.to_string(),
                name,
                host,
                extra_hosts: Vec::new(),
                widget_ip_mode: "primary".to_string(),
                icon,
                group_name,
                badge: String::new(),
                badge_color: "blue".to_string(),
                probe_kind: ProbeKind::Icmp,
                probe_port: None,
                interval_ms: 2000,
                timeout_ms: 1200,
                outage_threshold_sec: 10,
                latency_warn_ms: 80,
                enabled: true,
                muted: false,
                sort_order: next_order,
                maintenance_until: None,
                maintenance_reason: String::new(),
            };
            self.upsert_device(&dev)?;
            next_order += 1;
            imported += 1;
        }

        Ok(imported)
    }
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let tmp = path.with_extension("csv.tmp");
    fs::write(&tmp, bytes).map_err(|e| format!("Error escribiendo CSV: {e}"))?;
    fs::rename(&tmp, path).map_err(|e| format!("Error guardando CSV: {e}"))?;
    Ok(())
}

pub fn format_duration(total_sec: i64) -> String {
    let s = total_sec.max(0);
    let h = s / 3600;
    let m = (s % 3600) / 60;
    let rem = s % 60;
    format!("{h}:{m:02}:{rem:02}")
}
