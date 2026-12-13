use std::collections::HashMap;
use std::net::{Ipv4Addr, SocketAddr, UdpSocket};
use std::sync::Arc;
use std::time::{Duration, Instant};

use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, LogicalSize, Manager};
use tokio::net::TcpListener;
use tokio::sync::{broadcast, Notify, RwLock};
use tokio_tungstenite::{accept_async, connect_async, tungstenite::Message};

use crate::db::Database;
use crate::models::{
    AppSettings, ClientTelemetry, MeshStatus, MonitorSnapshot, PeerProbeBatch, PeerProbeResult,
};
use crate::probe::run_probe;
use crate::telemetry::{collect_local_ips, collect_telemetry};

const MAX_MESH_HOPS: u8 = 5;
const DISCOVERY_UDP_PORT: u16 = 7879;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", content = "data")]
pub enum MeshPayload {
    Telemetry(ClientTelemetry),
    Snapshot(MonitorSnapshot),
    PeerProbes(PeerProbeBatch),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MeshEnvelope {
    pub msg_id: String,
    pub token: String,
    pub ttl: u8,
    pub payload: MeshPayload,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct DiscoveryBeacon {
    token: String,
    port: u16,
    hostname: String,
    is_monitor: bool,
    ips: Vec<String>,
}

pub struct MeshHub {
    pub is_client_mode: bool,
    pub node_id: String,
    pub legacy_node_id: String,
    pub hostname: String,
    db: Arc<Database>,
    downstream_tx: broadcast::Sender<String>,
    upstream_tx: broadcast::Sender<String>,
    clients: RwLock<HashMap<String, (ClientTelemetry, Instant)>>,
    /// Remote probe results reported by Client PCs in other subnets: device_id -> (result, reporter_hostname, ts)
    peer_probes: RwLock<HashMap<String, (PeerProbeResult, String, Instant)>>,
    seen_msgs: RwLock<HashMap<String, Instant>>,
    connected_upstream: RwLock<Option<String>>,
    latest_snapshot: RwLock<Option<MonitorSnapshot>>,
    /// Auto-discovered Monitor/Relay peers via UDP LAN beacons: "ip:port" -> (is_monitor, last_seen)
    discovered_peers: RwLock<HashMap<String, (bool, Instant)>>,
    /// Latest local subnet probe results collected by this Client PC (included in its telemetry!)
    own_local_probes: RwLock<Vec<PeerProbeResult>>,
    /// Tracks last applied remote command sequence from Monitor
    last_command_seq: RwLock<u64>,
    reconnect_notify: Notify,
}

impl MeshHub {
    pub fn generate_node_id(hostname: &str) -> String {
        let clean: String = hostname
            .to_lowercase()
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
            .collect();
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let pid = std::process::id() as u128;
        let suffix = ((nanos ^ (pid << 16)) & 0x00ff_ffff) as u32;
        format!("node-{clean}-{suffix:06x}")
    }

    pub fn new(
        is_client_mode: bool,
        hostname: String,
        persisted_node_id: Option<String>,
        db: Arc<Database>,
    ) -> Arc<Self> {
        let (downstream_tx, _) = broadcast::channel(64);
        let (upstream_tx, _) = broadcast::channel(64);
        let clean: String = hostname
            .to_lowercase()
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
            .collect();
        let legacy_node_id = format!("node-{clean}");
        let node_id = persisted_node_id
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| Self::generate_node_id(&hostname));
        Arc::new(Self {
            is_client_mode,
            node_id,
            legacy_node_id,
            hostname,
            db,
            downstream_tx,
            upstream_tx,
            clients: RwLock::new(HashMap::new()),
            peer_probes: RwLock::new(HashMap::new()),
            seen_msgs: RwLock::new(HashMap::new()),
            connected_upstream: RwLock::new(None),
            latest_snapshot: RwLock::new(None),
            discovered_peers: RwLock::new(HashMap::new()),
            own_local_probes: RwLock::new(Vec::new()),
            last_command_seq: RwLock::new(0),
            reconnect_notify: Notify::new(),
        })
    }

    pub fn trigger_reconnect(&self) {
        self.reconnect_notify.notify_waiters();
    }

    async fn mark_and_check_seen(&self, msg_id: &str) -> bool {
        let now = Instant::now();
        let mut seen = self.seen_msgs.write().await;
        if seen.len() > 800 {
            seen.retain(|_, ts| now.duration_since(*ts) < Duration::from_secs(25));
        }
        if seen.contains_key(msg_id) {
            return true;
        }
        seen.insert(msg_id.to_string(), now);
        false
    }

    pub async fn get_active_clients(&self) -> Vec<ClientTelemetry> {
        let now = Instant::now();
        let mut clients = self.clients.write().await;
        clients.retain(|_, (_, ts)| now.duration_since(*ts) < Duration::from_secs(35));
        let mut list: Vec<ClientTelemetry> = clients
            .values()
            .map(|(c, _)| {
                let mut item = c.clone();
                item.is_online = true;
                item
            })
            .collect();
        list.sort_by(|a, b| a.hostname.cmp(&b.hostname));
        list
    }

    pub async fn get_all_known_clients(&self) -> Vec<ClientTelemetry> {
        let active = self.get_active_clients().await;
        let mut by_id: HashMap<String, ClientTelemetry> = HashMap::new();
        for c in self.db.list_known_clients().unwrap_or_default() {
            let mut offline_c = c;
            offline_c.is_online = false;
            by_id.insert(offline_c.node_id.clone(), offline_c);
        }
        for c in active {
            by_id.insert(c.node_id.clone(), c);
        }
        let mut list: Vec<ClientTelemetry> = by_id.into_values().collect();
        list.sort_by(|a, b| {
            b.is_online
                .cmp(&a.is_online)
                .then_with(|| a.hostname.to_lowercase().cmp(&b.hostname.to_lowercase()))
        });
        list
    }

    pub async fn forget_client(&self, node_id: &str) -> Result<(), String> {
        {
            let mut clients = self.clients.write().await;
            clients.remove(node_id);
        }
        self.db.delete_known_client(node_id)
    }

    /// Returns a fresh (< 12s) probe result reported by a Client PC in another subnet
    pub async fn get_fresh_peer_probe(&self, device_id: &str) -> Option<(PeerProbeResult, String)> {
        let map = self.peer_probes.read().await;
        if let Some((res, reporter, ts)) = map.get(device_id) {
            if ts.elapsed() < Duration::from_secs(12) {
                return Some((res.clone(), reporter.clone()));
            }
        }
        None
    }

    pub async fn get_latest_snapshot(&self) -> Option<MonitorSnapshot> {
        self.latest_snapshot.read().await.clone()
    }

    pub async fn status(&self, settings: &AppSettings) -> MeshStatus {
        let active = self.get_active_clients().await;
        let known = self.get_all_known_clients().await;
        MeshStatus {
            mode: if self.is_client_mode {
                "client".to_string()
            } else {
                "monitor".to_string()
            },
            listening_port: settings.mesh_port,
            local_ips: collect_local_ips(),
            connected_upstream: self.connected_upstream.read().await.clone(),
            connected_clients: active,
            known_clients: known,
            relay_enabled: !self.is_client_mode || settings.client_relay_enabled,
        }
    }

    pub async fn broadcast_snapshot(&self, snapshot: &MonitorSnapshot, token: &str) {
        *self.latest_snapshot.write().await = Some(snapshot.clone());
        let env = MeshEnvelope {
            msg_id: format!("snap-{}", chrono::Utc::now().timestamp_millis()),
            token: token.to_string(),
            ttl: MAX_MESH_HOPS,
            payload: MeshPayload::Snapshot(snapshot.clone()),
        };
        if let Ok(json) = serde_json::to_string(&env) {
            let _ = self.downstream_tx.send(json);
        }
    }

    /// UDP LAN Discovery:
    /// - Monitor & connected Relay clients broadcast their presence every 3s on all local /24 subnets
    /// - Clients listen on UDP 7879 to auto-discover Monitors and Bridge Relays automatically
    pub fn start_udp_discovery(self: &Arc<Self>, settings_lock: Arc<RwLock<AppSettings>>) {
        // 1. Broadcaster task
        let hub_tx = Arc::clone(self);
        let settings_tx = Arc::clone(&settings_lock);
        tokio::spawn(async move {
            let mut ticker = tokio::time::interval(Duration::from_secs(3));
            loop {
                ticker.tick().await;
                let s = settings_tx.read().await.clone();
                let should_announce = if !hub_tx.is_client_mode {
                    true
                } else {
                    s.client_relay_enabled && hub_tx.connected_upstream.read().await.is_some()
                };
                if !should_announce {
                    continue;
                }

                let local_ips = collect_local_ips();
                let beacon = DiscoveryBeacon {
                    token: s.mesh_token.clone(),
                    port: s.mesh_port,
                    hostname: hub_tx.hostname.clone(),
                    is_monitor: !hub_tx.is_client_mode,
                    ips: local_ips.clone(),
                };
                let Ok(bytes) = serde_json::to_vec(&beacon) else {
                    continue;
                };

                let _ = tokio::task::spawn_blocking(move || {
                    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
                        let _ = sock.set_broadcast(true);
                        let _ = sock.send_to(&bytes, format!("255.255.255.255:{DISCOVERY_UDP_PORT}"));
                        // Also send directed /24 subnet broadcasts for multi-NIC Windows hosts
                        for ip_str in &local_ips {
                            if let Ok(ip) = ip_str.parse::<Ipv4Addr>() {
                                let oct = ip.octets();
                                let bcast = format!("{}.{}.{}.255:{DISCOVERY_UDP_PORT}", oct[0], oct[1], oct[2]);
                                let _ = sock.send_to(&bytes, bcast);
                            }
                        }
                    }
                })
                .await;
            }
        });

        // 2. Listener task (for Client mode to auto-discover Monitors & Relays)
        if self.is_client_mode {
            let hub_rx = Arc::clone(self);
            let settings_rx = Arc::clone(&settings_lock);
            tokio::spawn(async move {
                let Ok(sock) = tokio::net::UdpSocket::bind(format!("0.0.0.0:{DISCOVERY_UDP_PORT}")).await else {
                    return;
                };
                let mut buf = [0u8; 2048];
                loop {
                    let Ok((len, src_addr)) = sock.recv_from(&mut buf).await else {
                        continue;
                    };
                    let Ok(beacon) = serde_json::from_slice::<DiscoveryBeacon>(&buf[..len]) else {
                        continue;
                    };
                    if beacon.hostname.eq_ignore_ascii_case(&hub_rx.hostname) {
                        continue;
                    }
                    let expected_token = settings_rx.read().await.mesh_token.clone();
                    if !expected_token.is_empty() && beacon.token != expected_token {
                        continue;
                    }
                    let peer_str = format!("{}:{}", src_addr.ip(), beacon.port);
                    let mut map = hub_rx.discovered_peers.write().await;
                    map.insert(peer_str, (beacon.is_monitor, Instant::now()));
                }
            });
        }
    }

    /// Starts the LAN WebSocket listener on 0.0.0.0:<port> (bridges ALL network cards/subnets)
    pub fn start_listener(self: &Arc<Self>, settings_lock: Arc<RwLock<AppSettings>>) {
        let hub = Arc::clone(self);
        tokio::spawn(async move {
            let port = settings_lock.read().await.mesh_port;
            let addr = format!("0.0.0.0:{port}");
            let Ok(listener) = TcpListener::bind(&addr).await else {
                eprintln!("Mesh LAN: puerto {addr} ya en uso (modo cliente local)");
                return;
            };

            while let Ok((stream, _peer_addr)) = listener.accept().await {
                let hub_conn = Arc::clone(&hub);
                let settings_conn = Arc::clone(&settings_lock);
                tokio::spawn(async move {
                    let Ok(ws_stream) = accept_async(stream).await else {
                        return;
                    };
                    let (mut ws_tx, mut ws_rx) = ws_stream.split();
                    let mut down_rx = hub_conn.downstream_tx.subscribe();

                    // Push latest snapshot immediately on connect (< 5ms!)
                    if let Some(snap) = hub_conn.get_latest_snapshot().await {
                        let token = settings_conn.read().await.mesh_token.clone();
                        let env = MeshEnvelope {
                            msg_id: format!("init-{}", chrono::Utc::now().timestamp_millis()),
                            token,
                            ttl: MAX_MESH_HOPS,
                            payload: MeshPayload::Snapshot(snap),
                        };
                        if let Ok(txt) = serde_json::to_string(&env) {
                            let _ = ws_tx.send(Message::Text(txt.into())).await;
                        }
                    }

                    loop {
                        tokio::select! {
                            Ok(txt) = down_rx.recv() => {
                                if ws_tx.send(Message::Text(txt.into())).await.is_err() {
                                    break;
                                }
                            }
                            incoming = ws_rx.next() => {
                                match incoming {
                                    Some(Ok(Message::Text(text))) => {
                                        let expected_token = settings_conn.read().await.mesh_token.clone();
                                        if let Ok(mut env) = serde_json::from_str::<MeshEnvelope>(&text) {
                                            if !expected_token.is_empty() && env.token != expected_token {
                                                continue;
                                            }
                                            if env.ttl == 0 || hub_conn.mark_and_check_seen(&env.msg_id).await {
                                                continue;
                                            }
                                            match env.payload {
                                                MeshPayload::Telemetry(mut tel) => {
                                                    tel.is_online = true;
                                                    if hub_conn.is_client_mode {
                                                        tel.hops = tel.hops.saturating_add(1);
                                                        if !tel.route.contains(&hub_conn.hostname) {
                                                            tel.route.push(hub_conn.hostname.clone());
                                                        }
                                                        env.ttl = env.ttl.saturating_sub(1);
                                                        env.payload = MeshPayload::Telemetry(tel.clone());
                                                        if let Ok(fwd) = serde_json::to_string(&env) {
                                                            let _ = hub_conn.upstream_tx.send(fwd);
                                                        }
                                                    } else {
                                                        let _ = hub_conn.db.upsert_known_client(&tel);
                                                    }
                                                    let mut map = hub_conn.clients.write().await;
                                                    map.insert(tel.node_id.clone(), (tel, Instant::now()));
                                                }
                                                MeshPayload::PeerProbes(batch) => {
                                                    if hub_conn.is_client_mode {
                                                        // Relay remote subnet probe results upstream to Monitor!
                                                        env.ttl = env.ttl.saturating_sub(1);
                                                        env.payload = MeshPayload::PeerProbes(batch);
                                                        if let Ok(fwd) = serde_json::to_string(&env) {
                                                            let _ = hub_conn.upstream_tx.send(fwd);
                                                        }
                                                    } else {
                                                        // Monitor stores remote probe results
                                                        let now = Instant::now();
                                                        let mut pmap = hub_conn.peer_probes.write().await;
                                                        for r in batch.results {
                                                            pmap.insert(
                                                                r.device_id.clone(),
                                                                (r, batch.reporter_hostname.clone(), now),
                                                            );
                                                        }
                                                    }
                                                }
                                                MeshPayload::Snapshot(_) => {}
                                            }
                                        }
                                    }
                                    Some(Ok(Message::Close(_))) | None => break,
                                    _ => {}
                                }
                            }
                        }
                    }
                });
            }
        });
    }

    /// Client Distributed Multi-Subnet Prober:
    /// Automatically pings devices that belong to THIS client's local /24 subnets
    /// and sends results UP the spiderweb so the Monitor sees ALL subnets!
    pub fn start_client_subnet_prober(
        self: &Arc<Self>,
        settings_lock: Arc<RwLock<AppSettings>>,
    ) {
        let hub = Arc::clone(self);
        tokio::spawn(async move {
            let http_client = reqwest::Client::builder()
                .danger_accept_invalid_certs(true)
                .build()
                .unwrap_or_default();
            let mut ticker = tokio::time::interval(Duration::from_secs(3));

            loop {
                ticker.tick().await;
                if hub.connected_upstream.read().await.is_none() {
                    continue;
                }
                let Some(snap) = hub.get_latest_snapshot().await else {
                    continue;
                };

                let local_ips = collect_local_ips();
                let local_prefixes: Vec<String> = local_ips
                    .iter()
                    .filter_map(|ip| {
                        let parts: Vec<&str> = ip.split('.').collect();
                        if parts.len() == 4 {
                            Some(format!("{}.{}.{}.", parts[0], parts[1], parts[2]))
                        } else {
                            None
                        }
                    })
                    .collect();
                let has_corp_10 = local_ips.iter().any(|ip| ip.starts_with("10."));
                let has_corp_172 = local_ips.iter().any(|ip| ip.starts_with("172."));

                if local_prefixes.is_empty() {
                    continue;
                }

                // Track devices previously proven reachable by this Client PC so we keep probing them continuously
                let prev_ok_ids: std::collections::HashSet<String> = hub
                    .own_local_probes
                    .read()
                    .await
                    .iter()
                    .filter(|r| r.ok)
                    .map(|r| r.device_id.clone())
                    .collect();

                // Probe devices that:
                // 1) match any of our local /24 subnets (primary or extra IPs), OR
                // 2) share our routed corporate private /8 (e.g. 10.196.2.21 -> 10.193.9.2 PDVSA WAN!), OR
                // 3) are currently Offline/Waiting on the Monitor (auto-discovers routed VLANs/WANs!), OR
                // 4) were already confirmed reachable by this Client PC on the previous cycle!
                let targets: Vec<_> = snap
                    .devices
                    .into_iter()
                    .filter(|live| {
                        let dev = &live.device;
                        if !dev.enabled {
                            return false;
                        }
                        if prev_ok_ids.contains(&dev.id) {
                            return true;
                        }
                        if matches!(
                            live.state,
                            crate::models::LinkState::Offline | crate::models::LinkState::Waiting
                        ) {
                            return true;
                        }
                        let mut all_ips = vec![dev.host.trim()];
                        for ex in &dev.extra_hosts {
                            let t = ex.trim();
                            if !t.is_empty() {
                                all_ips.push(t);
                            }
                        }
                        all_ips.iter().any(|ip| {
                            local_prefixes.iter().any(|pref| ip.starts_with(pref))
                                || (has_corp_10 && ip.starts_with("10."))
                                || (has_corp_172 && ip.starts_with("172."))
                        })
                    })
                    .map(|d| d.device)
                    .collect();

                if targets.is_empty() {
                    continue;
                }

                let mut handles = Vec::new();
                for dev in targets {
                    let hc = http_client.clone();
                    handles.push(tokio::spawn(async move {
                        let mut hosts = vec![dev.host.trim().to_string()];
                        for ex in &dev.extra_hosts {
                            let t = ex.trim().to_string();
                            if !t.is_empty() && !hosts.contains(&t) {
                                hosts.push(t);
                            }
                        }
                        let mut best: Option<crate::probe::ProbeOutcome> = None;
                        for h in hosts {
                            let o = run_probe(
                                &dev.probe_kind,
                                &h,
                                dev.probe_port,
                                dev.timeout_ms.min(1500),
                                &hc,
                            )
                            .await;
                            if o.ok {
                                best = Some(o);
                                break;
                            }
                            if best.is_none() {
                                best = Some(o);
                            }
                        }
                        let outcome = best.unwrap_or(crate::probe::ProbeOutcome {
                            ok: false,
                            latency_ms: None,
                            error: Some("Sin respuesta".to_string()),
                            protocol: None,
                        });
                        PeerProbeResult {
                            device_id: dev.id,
                            ok: outcome.ok,
                            latency_ms: outcome.latency_ms,
                            error: outcome.error,
                        }
                    }));
                }

                let mut results = Vec::new();
                for h in handles {
                    if let Ok(r) = h.await {
                        results.push(r);
                    }
                }

                if !results.is_empty() {
                    *hub.own_local_probes.write().await = results.clone();
                    let token = settings_lock.read().await.mesh_token.clone();
                    let batch = PeerProbeBatch {
                        reporter_node_id: hub.node_id.clone(),
                        reporter_hostname: hub.hostname.clone(),
                        results,
                    };
                    let env = MeshEnvelope {
                        msg_id: format!(
                            "prb-{}-{}",
                            hub.node_id,
                            chrono::Utc::now().timestamp_millis()
                        ),
                        token,
                        ttl: MAX_MESH_HOPS,
                        payload: MeshPayload::PeerProbes(batch),
                    };
                    if let Ok(txt) = serde_json::to_string(&env) {
                        let _ = hub.upstream_tx.send(txt);
                    }
                }
            }
        });
    }

    /// Client/Relay upstream connector combining manual peers + UDP auto-discovered peers
    pub fn start_client_connector(
        self: &Arc<Self>,
        settings_lock: Arc<RwLock<AppSettings>>,
        app_handle: AppHandle,
    ) {
        let hub = Arc::clone(self);
        tokio::spawn(async move {
            let mut peer_idx = 0usize;
            loop {
                let (manual_peers, token, is_relay) = {
                    let s = settings_lock.read().await;
                    (
                        s.client_peers.clone(),
                        s.mesh_token.clone(),
                        s.client_relay_enabled,
                    )
                };

                // Build candidate peer list: discovered Monitors first, then manual peers, then discovered Relays
                let mut candidates: Vec<String> = Vec::new();
                {
                    let now = Instant::now();
                    let mut disc = hub.discovered_peers.write().await;
                    disc.retain(|_, (_, ts)| now.duration_since(*ts) < Duration::from_secs(15));
                    for (addr, (is_mon, _)) in disc.iter() {
                        if *is_mon && !candidates.contains(addr) {
                            candidates.push(addr.clone());
                        }
                    }
                    for p in &manual_peers {
                        let clean = p.trim().to_string();
                        if !clean.is_empty() && !candidates.contains(&clean) {
                            candidates.push(clean);
                        }
                    }
                    for (addr, (is_mon, _)) in disc.iter() {
                        if !*is_mon && !candidates.contains(addr) {
                            candidates.push(addr.clone());
                        }
                    }
                }

                if candidates.is_empty() {
                    *hub.connected_upstream.write().await = None;
                    tokio::select! {
                        _ = tokio::time::sleep(Duration::from_secs(2)) => {}
                        _ = hub.reconnect_notify.notified() => {}
                    }
                    continue;
                }

                let target_peer = candidates[peer_idx % candidates.len()].clone();
                peer_idx = peer_idx.wrapping_add(1);

                // Quick TCP pre-check (1.5s) to fail fast on unreachable subnets
                let host_port = target_peer
                    .trim_start_matches("ws://")
                    .trim_start_matches("wss://");
                if let Ok(addr) = host_port.parse::<SocketAddr>() {
                    if tokio::time::timeout(
                        Duration::from_millis(1200),
                        tokio::net::TcpStream::connect(addr),
                    )
                    .await
                    .is_err()
                    {
                        tokio::select! {
                            _ = tokio::time::sleep(Duration::from_millis(500)) => {}
                            _ = hub.reconnect_notify.notified() => {}
                        }
                        continue;
                    }
                }

                let ws_url = if target_peer.starts_with("ws://") || target_peer.starts_with("wss://") {
                    target_peer.clone()
                } else {
                    format!("ws://{target_peer}")
                };

                let connect_res =
                    tokio::time::timeout(Duration::from_secs(3), connect_async(&ws_url)).await;

                let Ok(Ok((ws_stream, _))) = connect_res else {
                    *hub.connected_upstream.write().await = None;
                    tokio::select! {
                        _ = tokio::time::sleep(Duration::from_secs(1)) => {}
                        _ = hub.reconnect_notify.notified() => {}
                    }
                    continue;
                };

                *hub.connected_upstream.write().await = Some(target_peer.clone());
                let (mut ws_tx, mut ws_rx) = ws_stream.split();
                let mut up_rx = hub.upstream_tx.subscribe();
                let mut heartbeat = tokio::time::interval(Duration::from_secs(3));

                loop {
                    tokio::select! {
                        _ = hub.reconnect_notify.notified() => {
                            // User changed peers/token -> reconnect immediately!
                            break;
                        }
                        _ = heartbeat.tick() => {
                            let mut tel = collect_telemetry(&hub.node_id, &hub.hostname, is_relay);
                            let s_now = settings_lock.read().await.clone();
                            tel.widget_locked = s_now.widget_locked;
                            tel.widget_width = s_now.widget_width.round() as u32;
                            tel.widget_height = s_now.widget_height.round() as u32;
                            tel.widget_open = app_handle
                                .get_webview_window("widget")
                                .and_then(|w| w.is_visible().ok())
                                .unwrap_or(false);
                            tel.local_devices = hub.own_local_probes.read().await.clone();

                            let env = MeshEnvelope {
                                msg_id: format!("tel-{}-{}", hub.node_id, chrono::Utc::now().timestamp_millis()),
                                token: token.clone(),
                                ttl: MAX_MESH_HOPS,
                                payload: MeshPayload::Telemetry(tel),
                            };
                            if let Ok(txt) = serde_json::to_string(&env) {
                                if ws_tx.send(Message::Text(txt.into())).await.is_err() {
                                    break;
                                }
                            }
                        }
                        Ok(fwd_txt) = up_rx.recv() => {
                            if ws_tx.send(Message::Text(fwd_txt.into())).await.is_err() {
                                break;
                            }
                        }
                        incoming = ws_rx.next() => {
                            match incoming {
                                Some(Ok(Message::Text(text))) => {
                                    if let Ok(mut env) = serde_json::from_str::<MeshEnvelope>(&text) {
                                        if !token.is_empty() && env.token != token {
                                            continue;
                                        }
                                        if env.ttl == 0 || hub.mark_and_check_seen(&env.msg_id).await {
                                            continue;
                                        }
                                        if let MeshPayload::Snapshot(snap) = env.payload.clone() {
                                            *hub.latest_snapshot.write().await = Some(snap.clone());
                                            let _ = app_handle.emit("monitor:snapshot", &snap);

                                            // Execute remote widget commands sent by PC Monitor for THIS client
                                            // (falls back to legacy hostname-only node_id for seamless upgrades)
                                            if let Some(prof) = snap
                                                .client_profiles
                                                .get(&hub.node_id)
                                                .or_else(|| snap.client_profiles.get(&hub.legacy_node_id))
                                            {
                                                let mut last_seq = hub.last_command_seq.write().await;
                                                if prof.command_seq > *last_seq {
                                                    *last_seq = prof.command_seq;
                                                    if let Some(win) = app_handle.get_webview_window("widget") {
                                                        // 1) Visibility (only change if actually different to avoid Win32 redraw jitter)
                                                        if let Some(open) = prof.remote_open {
                                                            let is_vis = win.is_visible().unwrap_or(false);
                                                            if open && !is_vis {
                                                                let _ = win.show();
                                                                let _ = win.unminimize();
                                                                let _ = win.set_always_on_top(true);
                                                            } else if !open && is_vis {
                                                                let _ = win.hide();
                                                            }
                                                        }

                                                        // 2) Size FIRST (temporarily unlock resizable so Win32 frameless window doesn't vibrate!)
                                                        let current_locked = settings_lock.read().await.widget_locked;
                                                        let target_locked = prof.remote_locked.unwrap_or(current_locked);
                                                        if let (Some(w), Some(h)) = (prof.preset_width, prof.preset_height) {
                                                            let wf = (w as f64).clamp(140.0, 2400.0);
                                                            let hf = (h as f64).clamp(50.0, 1400.0);
                                                            let scale = win.scale_factor().unwrap_or(1.0);
                                                            let (cur_w, cur_h) = win
                                                                .inner_size()
                                                                .map(|sz| (sz.width as f64 / scale, sz.height as f64 / scale))
                                                                .unwrap_or((0.0, 0.0));
                                                            if (cur_w - wf).abs() > 2.0 || (cur_h - hf).abs() > 2.0 {
                                                                if current_locked {
                                                                    let _ = win.set_resizable(true);
                                                                }
                                                                let _ = win.set_size(LogicalSize::new(wf, hf));
                                                                let mut s = settings_lock.write().await;
                                                                s.widget_width = wf;
                                                                s.widget_height = hf;
                                                            }
                                                        }

                                                        // 3) Lock state LAST (only toggle resizable when state actually changes)
                                                        if target_locked != current_locked {
                                                            let _ = win.set_resizable(!target_locked);
                                                            let mut s = settings_lock.write().await;
                                                            s.widget_locked = target_locked;
                                                            let _ = app_handle.emit(
                                                                "widget:status",
                                                                &crate::models::WidgetStatus {
                                                                    open: win.is_visible().unwrap_or(true),
                                                                    locked: target_locked,
                                                                },
                                                            );
                                                        } else if current_locked {
                                                            // Restore locked state if temporarily unlocked for resize
                                                            let _ = win.set_resizable(false);
                                                        }
                                                    }
                                                }
                                            }

                                            if is_relay && env.ttl > 1 {
                                                env.ttl -= 1;
                                                if let Ok(relay_txt) = serde_json::to_string(&env) {
                                                    let _ = hub.downstream_tx.send(relay_txt);
                                                }
                                            }
                                        }
                                    }
                                }
                                Some(Ok(Message::Close(_))) | None => break,
                                _ => {}
                            }
                        }
                    }
                }

                *hub.connected_upstream.write().await = None;
                tokio::time::sleep(Duration::from_millis(600)).await;
            }
        });
    }
}
