use std::collections::{HashMap, VecDeque};
use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::{DateTime, Local};
use tauri::{AppHandle, Emitter};
use tokio::sync::{Notify, RwLock};
use tokio::task::JoinHandle;

use crate::alerts;
use crate::db::Database;
use crate::mesh::MeshHub;
use crate::models::{
    AppSettings, ClientTelemetry, Device, IpProbeStatus, LinkState, LiveDeviceState, MonitorSnapshot,
};
use crate::probe::run_probe;
use crate::turso;

const MAX_HISTORY_SAMPLES: usize = 36;

struct DeviceRuntime {
    device: Device,
    state: LinkState,
    latency_ms: Option<f64>,
    total_pings: u64,
    ok_pings: u64,
    sum_ms: f64,
    max_ms: f64,
    fluctuations: u64,
    outages_today: u64,
    consecutive_fails: u32,
    first_fail_instant: Option<Instant>,
    first_fail_wall: Option<DateTime<Local>>,
    active_outage_id: Option<i64>,
    last_checked_at: Option<String>,
    last_error: Option<String>,
    probed_via: Option<String>,
    active_protocol: Option<String>,
    active_host: Option<String>,
    ip_statuses: Vec<IpProbeStatus>,
    history: VecDeque<Option<f64>>,
    day_key: String,
    last_sample_ts: i64,
}

impl DeviceRuntime {
    fn new(
        device: Device,
        today_stats: Option<(u64, u64, u64, u64, f64, f64)>,
        day_key: String,
    ) -> Self {
        let (pings, ok, fluct, outages, sum_ms, max_ms) =
            today_stats.unwrap_or((0, 0, 0, 0, 0.0, 0.0));
        Self {
            device,
            state: LinkState::Waiting,
            latency_ms: None,
            total_pings: pings,
            ok_pings: ok,
            sum_ms,
            max_ms,
            fluctuations: fluct,
            outages_today: outages,
            consecutive_fails: 0,
            first_fail_instant: None,
            first_fail_wall: None,
            active_outage_id: None,
            last_checked_at: None,
            last_error: None,
            probed_via: None,
            active_protocol: None,
            active_host: None,
            ip_statuses: Vec::new(),
            history: VecDeque::with_capacity(MAX_HISTORY_SAMPLES),
            day_key,
            last_sample_ts: 0,
        }
    }

    fn to_live_state(&self, matched_client: Option<ClientTelemetry>) -> LiveDeviceState {
        let avg_latency_ms = if self.ok_pings > 0 {
            Some(((self.sum_ms / self.ok_pings as f64) * 10.0).round() / 10.0)
        } else {
            None
        };
        let max_latency_ms = if self.max_ms > 0.0 {
            Some((self.max_ms * 10.0).round() / 10.0)
        } else {
            None
        };
        let uptime_pct = if self.total_pings > 0 {
            ((self.ok_pings as f64 / self.total_pings as f64) * 1000.0).round() / 10.0
        } else {
            100.0
        };

        LiveDeviceState {
            device: self.device.clone(),
            state: self.state.clone(),
            latency_ms: self.latency_ms,
            avg_latency_ms,
            max_latency_ms,
            uptime_pct,
            total_pings: self.total_pings,
            ok_pings: self.ok_pings,
            fluctuations: self.fluctuations,
            outages_today: self.outages_today,
            consecutive_fails: self.consecutive_fails,
            confirmed_outage: self.active_outage_id.is_some(),
            outage_started_at: self.first_fail_wall.map(|dt| dt.to_rfc3339()),
            last_checked_at: self.last_checked_at.clone(),
            last_error: self.last_error.clone(),
            history: self.history.iter().copied().collect(),
            client_telemetry: matched_client,
            probed_via: self.probed_via.clone(),
            active_protocol: self.active_protocol.clone(),
            active_host: self.active_host.clone(),
            ip_statuses: self.ip_statuses.clone(),
        }
    }
}

struct IncidentWindow {
    event_id: String,
    started_at: Instant,
}

pub struct MonitorEngine {
    pub db: Arc<Database>,
    pub settings: Arc<RwLock<AppSettings>>,
    pub mesh: Arc<MeshHub>,
    pub is_client_mode: bool,
    runtimes: RwLock<HashMap<String, DeviceRuntime>>,
    device_order: RwLock<Vec<String>>,
    incident_window: RwLock<Option<IncidentWindow>>,
    workers: RwLock<Vec<JoinHandle<()>>>,
    http_client: reqwest::Client,
    app_handle: RwLock<Option<AppHandle>>,
    reload_notify: Notify,
}

impl MonitorEngine {
    pub fn new(db: Arc<Database>, is_client_mode: bool) -> Result<Arc<Self>, String> {
        let mut settings = db.load_settings()?;
        // Apply OS environment variables and optional local .env file (never hardcoded)
        let _ = crate::infisical::apply_env_overrides(&mut settings);
        if !is_client_mode {
            let _ = db.close_all_active_outages();
            let _ = db.increment_monitor_starts(&settings.station_name);
        }

        if settings.local_node_id.trim().is_empty() {
            settings.local_node_id = MeshHub::generate_node_id(&settings.station_name);
            let _ = db.save_settings(&settings);
        }

        let mesh = MeshHub::new(
            is_client_mode,
            settings.station_name.clone(),
            Some(settings.local_node_id.clone()),
            Arc::clone(&db),
        );
        let http_client = reqwest::Client::builder()
            .user_agent("Sysvencol-MonitorRTO/2.0")
            .danger_accept_invalid_certs(true)
            .build()
            .map_err(|e| e.to_string())?;

        Ok(Arc::new(Self {
            db,
            settings: Arc::new(RwLock::new(settings)),
            mesh,
            is_client_mode,
            runtimes: RwLock::new(HashMap::new()),
            device_order: RwLock::new(Vec::new()),
            incident_window: RwLock::new(None),
            workers: RwLock::new(Vec::new()),
            http_client,
            app_handle: RwLock::new(None),
            reload_notify: Notify::new(),
        }))
    }

    pub async fn start(self: &Arc<Self>, app_handle: AppHandle) -> Result<(), String> {
        {
            let mut h = self.app_handle.write().await;
            *h = Some(app_handle.clone());
        }

        // Start UDP LAN Auto-Discovery (Monitor & Relays announce; Clients listen)
        self.mesh.start_udp_discovery(Arc::clone(&self.settings));

        // Start LAN Mesh Listener on 0.0.0.0:<mesh_port> (for Monitor Hub AND Client Relay!)
        let should_listen = !self.is_client_mode || self.settings.read().await.client_relay_enabled;
        if should_listen {
            self.mesh.start_listener(Arc::clone(&self.settings));
        }

        if self.is_client_mode {
            // Client mode: connect upstream, relay across subnets, and probe local /24 subnets for the Monitor!
            self.mesh
                .start_client_connector(Arc::clone(&self.settings), app_handle);
            self.mesh
                .start_client_subnet_prober(Arc::clone(&self.settings));
            return Ok(());
        }

        // Monitor mode: start Infisical startup sync if enabled/configured
        let engine_infisical = Arc::clone(self);
        tokio::spawn(async move {
            let current = engine_infisical.settings.read().await.clone();
            if current.infisical_enabled
                && !current.infisical_project_id.trim().is_empty()
                && !current.infisical_client_id.trim().is_empty()
                && !current.infisical_client_secret.trim().is_empty()
            {
                if let Ok(secrets) = crate::infisical::fetch_secrets_from_infisical(&current).await {
                    let mut s = engine_infisical.settings.write().await;
                    let _ = crate::infisical::apply_secret_map(&mut s, &secrets);
                    let _ = engine_infisical.db.save_settings(&s);
                }
            }
        });

        // Monitor mode: start probes for active rig
        self.reload_devices().await?;

        // 1Hz Snapshot broadcaster (local UI + System Tray + Spiderweb Mesh broadcast)
        let engine_ref = Arc::clone(self);
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_millis(1000));
            loop {
                interval.tick().await;
                let snapshot = engine_ref.snapshot().await;
                let token = engine_ref.settings.read().await.mesh_token.clone();
                engine_ref.mesh.broadcast_snapshot(&snapshot, &token).await;

                let handle_opt = engine_ref.app_handle.read().await.clone();
                if let Some(app) = handle_opt {
                    let _ = app.emit("monitor:snapshot", &snapshot);
                    if let Some(tray) = app.tray_by_id("main-tray") {
                        let tip = if snapshot.offline_count > 0 {
                            format!(
                                "Monitor RTO ({}) — {} caído(s) | {}/{} OK",
                                snapshot.rig_name,
                                snapshot.offline_count,
                                snapshot.online_count + snapshot.degraded_count,
                                snapshot.devices.len()
                            )
                        } else {
                            format!(
                                "Monitor RTO ({}) — Todos en línea ({}/{})",
                                snapshot.rig_name,
                                snapshot.online_count + snapshot.degraded_count,
                                snapshot.devices.len()
                            )
                        };
                        let _ = tray.set_tooltip(Some(tip));
                    }
                }
            }
        });

        // 15s Background Turso Cloud Sync loop (completely offline-safe)
        let engine_sync = Arc::clone(self);
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(15));
            loop {
                interval.tick().await;
                let settings = engine_sync.settings.read().await.clone();
                if !settings.turso_enabled || settings.turso_url.trim().is_empty() {
                    continue;
                }
                let snap = engine_sync.snapshot().await;
                let known = engine_sync.mesh.get_all_known_clients().await;
                let _ = turso::sync_snapshot_to_turso(&settings, &engine_sync.db, &snap, &known).await;
            }
        });

        // 6s Background Turso Remote Command Polling loop (Web -> Monitor control)
        let engine_cmd = Arc::clone(self);
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(6));
            loop {
                interval.tick().await;
                let _ = turso::poll_and_execute_remote_commands(&engine_cmd).await;
            }
        });

        // 60s Daily Email Scheduler (strictly 1x per day at configured local hour)
        let engine_mail = Arc::clone(self);
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(60));
            loop {
                interval.tick().await;
                let settings = engine_mail.settings.read().await.clone();
                if !settings.daily_email_enabled
                    || settings.daily_email_resend_key.trim().is_empty()
                    || settings.daily_email_to.trim().is_empty()
                {
                    continue;
                }
                let now = Local::now();
                let today_str = now.format("%Y-%m-%d").to_string();
                let cur_hour = now.format("%H").to_string().parse::<u8>().unwrap_or(0);
                if settings.daily_email_last_sent_date != today_str
                    && cur_hour >= settings.daily_email_hour
                {
                    let snap = engine_mail.snapshot().await;
                    if alerts::send_daily_email_summary(
                        &engine_mail.http_client,
                        &settings,
                        &engine_mail.db,
                        &snap,
                        false,
                    )
                    .await
                    .is_ok()
                    {
                        let mut s = engine_mail.settings.write().await;
                        s.daily_email_last_sent_date = today_str;
                        let copy = s.clone();
                        let _ = engine_mail.db.save_settings(&copy);
                    }
                }
            }
        });

        Ok(())
    }

    pub async fn reload_devices(self: &Arc<Self>) -> Result<(), String> {
        if self.is_client_mode {
            return Ok(());
        }

        {
            let mut workers = self.workers.write().await;
            for handle in workers.drain(..) {
                handle.abort();
            }
        }

        let active_rig_id = self.settings.read().await.active_rig_id.clone();
        let devices = self.db.list_devices_by_rig(&active_rig_id)?;
        let today_stats = self.db.load_today_stats().unwrap_or_default();
        let today_key = Local::now().format("%Y-%m-%d").to_string();

        {
            let mut runtimes = self.runtimes.write().await;
            let mut order = self.device_order.write().await;
            order.clear();

            let mut next_map = HashMap::new();
            for dev in &devices {
                order.push(dev.id.clone());
                if let Some(mut existing) = runtimes.remove(&dev.id) {
                    existing.device = dev.clone();
                    next_map.insert(dev.id.clone(), existing);
                } else {
                    let stats = today_stats.get(&dev.id).copied();
                    next_map.insert(
                        dev.id.clone(),
                        DeviceRuntime::new(dev.clone(), stats, today_key.clone()),
                    );
                }
            }
            *runtimes = next_map;
        }

        let mut new_workers = Vec::new();
        for (idx, dev) in devices.into_iter().enumerate() {
            if !dev.enabled {
                continue;
            }
            let engine = Arc::clone(self);
            let dev_id = dev.id.clone();
            let stagger = Duration::from_millis(((idx as u64) * 75) % 1000);
            let handle = tokio::spawn(async move {
                tokio::time::sleep(stagger).await;
                engine.device_probe_loop(dev_id).await;
            });
            new_workers.push(handle);
        }

        {
            let mut workers = self.workers.write().await;
            *workers = new_workers;
        }

        self.emit_snapshot_now().await;
        Ok(())
    }

    async fn device_probe_loop(self: Arc<Self>, device_id: String) {
        loop {
            let (dev, settings) = {
                let runtimes = self.runtimes.read().await;
                let Some(rt) = runtimes.get(&device_id) else {
                    break;
                };
                let s = self.settings.read().await.clone();
                (rt.device.clone(), s)
            };

            // Build deduplicated list of all IPs configured on this device (primary + extra_hosts)
            let mut all_hosts: Vec<String> = Vec::new();
            let primary = dev.host.trim().to_string();
            if !primary.is_empty() {
                all_hosts.push(primary.clone());
            }
            for extra in &dev.extra_hosts {
                let t = extra.trim().to_string();
                if !t.is_empty() && !all_hosts.contains(&t) {
                    all_hosts.push(t);
                }
            }

            // Probe all IPs in parallel so multi-IP devices check every interface simultaneously
            let mut set = tokio::task::JoinSet::new();
            for (idx, h) in all_hosts.iter().enumerate() {
                let kind = dev.probe_kind.clone();
                let host_owned = h.clone();
                let port = dev.probe_port;
                let timeout = dev.timeout_ms;
                let client = self.http_client.clone();
                set.spawn(async move {
                    let res = run_probe(&kind, &host_owned, port, timeout, &client).await;
                    (idx, host_owned, res)
                });
            }

            let mut results: Vec<(usize, String, crate::probe::ProbeOutcome)> = Vec::new();
            while let Some(Ok(item)) = set.join_next().await {
                results.push(item);
            }
            results.sort_by_key(|(idx, _, _)| *idx);

            let ip_statuses: Vec<IpProbeStatus> = results
                .iter()
                .map(|(_, h, o)| IpProbeStatus {
                    host: h.clone(),
                    ok: o.ok,
                    latency_ms: o.latency_ms,
                    protocol: o.protocol.clone(),
                })
                .collect();

            // Pick best outcome: prefer primary if OK, otherwise the first responding extra IP
            let mut active_host: Option<String> = None;
            let mut outcome = if let Some((_, h, best)) = results.iter().find(|(_, _, o)| o.ok) {
                active_host = Some(h.clone());
                best.clone()
            } else if let Some((_, _, first)) = results.first() {
                first.clone()
            } else {
                crate::probe::ProbeOutcome {
                    ok: false,
                    latency_ms: None,
                    error: Some("Sin IP configurada".to_string()),
                    protocol: None,
                }
            };

            // Multi-subnet spiderweb fallback: if Monitor cannot directly reach this host's subnet,
            // use fresh probe results reported by a Client PC in that subnet!
            let mut probed_via: Option<String> = None;
            if !outcome.ok {
                if let Some((peer_res, reporter)) = self.mesh.get_fresh_peer_probe(&dev.id).await {
                    if peer_res.ok {
                        outcome.ok = true;
                        outcome.latency_ms = peer_res.latency_ms;
                        outcome.error = None;
                        active_host = Some(dev.host.clone());
                        probed_via = Some(reporter);
                    }
                }
            }

            self.process_probe_outcome(&dev, &settings, outcome, probed_via, active_host, ip_statuses).await;

            let sleep_ms = dev.interval_ms.clamp(500, 60_000);
            tokio::select! {
                _ = tokio::time::sleep(Duration::from_millis(sleep_ms)) => {}
                _ = self.reload_notify.notified() => {}
            }
        }
    }

    async fn process_probe_outcome(
        &self,
        dev: &Device,
        settings: &AppSettings,
        outcome: crate::probe::ProbeOutcome,
        probed_via: Option<String>,
        active_host: Option<String>,
        ip_statuses: Vec<IpProbeStatus>,
    ) {
        let now_wall = Local::now();
        let now_inst = Instant::now();
        let today_key = now_wall.format("%Y-%m-%d").to_string();
        let in_maintenance = dev.is_in_maintenance();

        if !in_maintenance {
            let _ = self.db.record_ping_sample(
                &today_key,
                dev,
                &settings.station_name,
                outcome.ok,
                outcome.latency_ms,
            );
        }

        let mut webhook_message: Option<String> = None;
        let mut telegram_message: Option<String> = None;
        let mut record_24h_sample = false;

        {
            let mut runtimes = self.runtimes.write().await;
            let Some(rt) = runtimes.get_mut(&dev.id) else {
                return;
            };

            if rt.day_key != today_key {
                rt.day_key = today_key.clone();
                rt.total_pings = 0;
                rt.ok_pings = 0;
                rt.sum_ms = 0.0;
                rt.max_ms = 0.0;
                rt.fluctuations = 0;
                rt.outages_today = 0;
            }

            let now_ts = chrono::Utc::now().timestamp();
            if now_ts - rt.last_sample_ts >= 60 {
                rt.last_sample_ts = now_ts;
                record_24h_sample = true;
            }

            rt.last_checked_at = Some(now_wall.format("%H:%M:%S").to_string());
            rt.ip_statuses = ip_statuses;
            rt.active_host = active_host;

            if in_maintenance {
                // Maintenance mode: never trigger alarms, outages, Telegram, or penalize SLA!
                if let Some(oid) = rt.active_outage_id.take() {
                    let dur_sec = rt
                        .first_fail_wall
                        .map(|s| (now_wall.timestamp() - s.timestamp()).max(1))
                        .unwrap_or(1);
                    let _ = self.db.recover_outage(oid, &now_wall, dur_sec);
                }
                rt.consecutive_fails = 0;
                rt.first_fail_instant = None;
                rt.first_fail_wall = None;
                rt.latency_ms = outcome.latency_ms;
                rt.state = LinkState::Maintenance;
            } else {
                rt.total_pings += 1;

                if rt.history.len() >= MAX_HISTORY_SAMPLES {
                    rt.history.pop_front();
                }

                if outcome.ok {
                    let ms = outcome.latency_ms.unwrap_or(1.0);
                    rt.ok_pings += 1;
                    rt.sum_ms += ms;
                    if ms > rt.max_ms {
                        rt.max_ms = ms;
                    }
                    rt.latency_ms = Some(ms);
                    rt.last_error = None;
                    rt.probed_via = probed_via;
                    rt.active_protocol = outcome.protocol.clone();
                    rt.history.push_back(Some(ms));

                    if let Some(outage_id) = rt.active_outage_id.take() {
                        let dur_sec = rt
                            .first_fail_wall
                            .map(|s| (now_wall.timestamp() - s.timestamp()).max(1))
                            .unwrap_or(1);
                        let _ = self.db.recover_outage(outage_id, &now_wall, dur_sec);
                        let _ = self.db.increment_daily_counter(
                            &today_key,
                            dev,
                            &settings.station_name,
                            "recovered",
                        );
                        let dur_str = crate::db::format_duration(dur_sec);
                        webhook_message = Some(format!(
                            "✅ RECUPERADO: {} ({}) volvió en línea tras {} ({:.1} ms) [{}]",
                            dev.name, dev.host, dur_str, ms, settings.station_name
                        ));
                        if !dev.muted {
                            telegram_message = Some(format!(
                                "✅ <b>EQUIPO RECUPERADO</b>\n<b>Equipo:</b> {}\n<b>IP:</b> <code>{}</code>\n<b>Tiempo caído:</b> {}\n<b>Latencia:</b> {:.1} ms\n<b>Estación:</b> {}",
                                dev.name, dev.host, dur_str, ms, settings.station_name
                            ));
                        }
                    } else if rt.first_fail_instant.is_some() {
                        rt.fluctuations += 1;
                        let _ = self.db.increment_daily_counter(
                            &today_key,
                            dev,
                            &settings.station_name,
                            "fluctuations",
                        );
                    }

                    rt.consecutive_fails = 0;
                    rt.first_fail_instant = None;
                    rt.first_fail_wall = None;

                    rt.state = if ms >= dev.latency_warn_ms as f64 {
                        LinkState::Degraded
                    } else {
                        LinkState::Online
                    };
                } else {
                    rt.consecutive_fails += 1;
                    rt.latency_ms = None;
                    rt.last_error = outcome.error.clone();
                    rt.probed_via = None;
                    rt.active_protocol = None;
                    rt.state = LinkState::Offline;
                    rt.history.push_back(None);

                    if rt.first_fail_instant.is_none() {
                        rt.first_fail_instant = Some(now_inst);
                        rt.first_fail_wall = Some(now_wall);
                    }

                    if rt.active_outage_id.is_none() {
                        if let Some(first_inst) = rt.first_fail_instant {
                            if now_inst.duration_since(first_inst).as_secs() >= dev.outage_threshold_sec {
                                let event_id = self
                                    .resolve_event_id(now_inst, now_wall, settings.event_window_sec)
                                    .await;
                                let started_wall = rt.first_fail_wall.unwrap_or(now_wall);
                                if let Ok(oid) = self.db.open_outage(
                                    dev,
                                    &event_id,
                                    &started_wall,
                                    &settings.station_name,
                                ) {
                                    rt.active_outage_id = Some(oid);
                                    rt.outages_today += 1;
                                    webhook_message = Some(format!(
                                        "🔴 CAÍDA CONFIRMADA: {} ({}) sin respuesta — Evento {} [{}]",
                                        dev.name, dev.host, event_id, settings.station_name
                                    ));
                                    if !dev.muted {
                                        telegram_message = Some(format!(
                                            "🚨 <b>CAÍDA CONFIRMADA — SYSVENCOL RTO</b>\n<b>Equipo:</b> {}\n<b>IP:</b> <code>{}</code>\n<b>Hora:</b> {}\n<b>Evento:</b> {}\n<b>Estación:</b> {}",
                                            dev.name,
                                            dev.host,
                                            started_wall.format("%d/%m/%Y %H:%M:%S"),
                                            event_id,
                                            settings.station_name
                                        ));
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        if record_24h_sample {
            let _ = self.db.insert_latency_sample(
                &dev.id,
                chrono::Utc::now().timestamp(),
                outcome.latency_ms,
                outcome.ok,
            );
        }

        if let Some(text) = webhook_message {
            if settings.webhook_enabled && !settings.webhook_url.trim().is_empty() {
                let url = settings.webhook_url.trim().to_string();
                let client = self.http_client.clone();
                tokio::spawn(async move {
                    let payload = serde_json::json!({ "text": text, "content": text });
                    let _ = client
                        .post(&url)
                        .json(&payload)
                        .timeout(Duration::from_secs(5))
                        .send()
                        .await;
                });
            }
        }

        if let Some(tg_text) = telegram_message {
            if settings.telegram_enabled
                && !settings.telegram_bot_token.trim().is_empty()
                && !settings.telegram_chat_id.trim().is_empty()
            {
                let token = settings.telegram_bot_token.clone();
                let chat_id = settings.telegram_chat_id.clone();
                let client = self.http_client.clone();
                tokio::spawn(async move {
                    let _ = alerts::send_telegram_message(&client, &token, &chat_id, &tg_text).await;
                });
            }
        }
    }

    async fn resolve_event_id(
        &self,
        now_inst: Instant,
        now_wall: DateTime<Local>,
        window_sec: u64,
    ) -> String {
        let mut win = self.incident_window.write().await;
        if let Some(ref existing) = *win {
            if now_inst.duration_since(existing.started_at).as_secs() <= window_sec {
                return existing.event_id.clone();
            }
        }
        let event_id = format!("E-{}", now_wall.format("%Y%m%d-%H%M%S"));
        *win = Some(IncidentWindow {
            event_id: event_id.clone(),
            started_at: now_inst,
        });
        event_id
    }

    pub async fn snapshot(&self) -> MonitorSnapshot {
        if self.is_client_mode {
            if let Some(remote) = self.mesh.get_latest_snapshot().await {
                return remote;
            }
        }

        let order = self.device_order.read().await;
        let runtimes = self.runtimes.read().await;
        let settings = self.settings.read().await.clone();
        let mesh_clients = self.mesh.get_active_clients().await;

        let rigs = self.db.list_rigs().unwrap_or_default();
        let locations = self.db.list_locations().unwrap_or_default();
        let active_rig = rigs.iter().find(|r| r.id == settings.active_rig_id);
        let rig_name = active_rig
            .map(|r| r.name.clone())
            .unwrap_or_else(|| "Taladro".to_string());
        let location_name = active_rig
            .and_then(|r| locations.iter().find(|l| l.id == r.location_id))
            .map(|l| l.name.clone())
            .unwrap_or_else(|| "Sysvencol".to_string());

        let mut devices = Vec::with_capacity(order.len());
        let mut online_count = 0;
        let mut degraded_count = 0;
        let mut offline_count = 0;
        let mut waiting_count = 0;
        let mut maintenance_count = 0;
        let mut alarm_active = false;

        for id in order.iter() {
            if let Some(rt) = runtimes.get(id) {
                match rt.state {
                    LinkState::Online => online_count += 1,
                    LinkState::Degraded => degraded_count += 1,
                    LinkState::Offline => {
                        offline_count += 1;
                        if rt.active_outage_id.is_some() && !rt.device.muted && !rt.device.is_in_maintenance() {
                            alarm_active = true;
                        }
                    }
                    LinkState::Maintenance => maintenance_count += 1,
                    LinkState::Waiting => waiting_count += 1,
                }
                // Match live client telemetry by IP or hostname
                let matched = mesh_clients
                    .iter()
                    .find(|c| {
                        c.ips.iter().any(|ip| ip == &rt.device.host)
                            || c.hostname.eq_ignore_ascii_case(&rt.device.name)
                    })
                    .cloned();
                devices.push(rt.to_live_state(matched));
            }
        }

        let client_profiles = self.db.list_client_profiles().unwrap_or_default();

        MonitorSnapshot {
            rig_id: settings.active_rig_id.clone(),
            rig_name,
            location_name,
            devices,
            online_count,
            degraded_count,
            offline_count,
            waiting_count,
            maintenance_count,
            alarm_active: alarm_active && !settings.alarm_muted,
            alarm_muted: settings.alarm_muted,
            station_name: settings.station_name.clone(),
            timestamp: Local::now().format("%H:%M:%S").to_string(),
            widget_template: settings.widget_template.clone(),
            mesh_clients,
            client_profiles,
        }
    }

    pub async fn emit_snapshot_now(&self) {
        let snapshot = self.snapshot().await;
        let token = self.settings.read().await.mesh_token.clone();
        if !self.is_client_mode {
            self.mesh.broadcast_snapshot(&snapshot, &token).await;
        }
        if let Some(app) = self.app_handle.read().await.clone() {
            let _ = app.emit("monitor:snapshot", &snapshot);
        }
    }

    pub fn trigger_immediate_probes(&self) {
        self.reload_notify.notify_waiters();
    }

    pub async fn shutdown(&self) {
        let mut workers = self.workers.write().await;
        for h in workers.drain(..) {
            h.abort();
        }
        if !self.is_client_mode {
            let _ = self.db.close_all_active_outages();
            let _ = self.db.export_monthly_csvs();
        }
    }
}
