use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ProbeKind {
    Auto,
    Icmp,
    Https,
    Http,
    Ssh,
    Tcp,
}

impl ProbeKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            ProbeKind::Auto => "auto",
            ProbeKind::Icmp => "icmp",
            ProbeKind::Https => "https",
            ProbeKind::Http => "http",
            ProbeKind::Ssh => "ssh",
            ProbeKind::Tcp => "tcp",
        }
    }

    pub fn from_str(s: &str) -> Self {
        match s.to_lowercase().as_str() {
            "auto" => ProbeKind::Auto,
            "https" => ProbeKind::Https,
            "http" => ProbeKind::Http,
            "ssh" => ProbeKind::Ssh,
            "tcp" => ProbeKind::Tcp,
            _ => ProbeKind::Icmp,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum DeviceIcon {
    Workstation,
    Server,
    Router,
    Firewall,
    Cloud,
}

impl DeviceIcon {
    pub fn as_str(&self) -> &'static str {
        match self {
            DeviceIcon::Workstation => "Workstation",
            DeviceIcon::Server => "Server",
            DeviceIcon::Router => "Router",
            DeviceIcon::Firewall => "Firewall",
            DeviceIcon::Cloud => "Cloud",
        }
    }

    pub fn from_str(s: &str) -> Self {
        match s.trim().to_lowercase().as_str() {
            "server" | "servidor" => DeviceIcon::Server,
            "router" | "switch" => DeviceIcon::Router,
            "firewall" => DeviceIcon::Firewall,
            "cloud" | "nube" => DeviceIcon::Cloud,
            _ => DeviceIcon::Workstation,
        }
    }
}

/// Level 1: Ubicación / Campo (e.g. Petroindependencia, Maturín)
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Location {
    pub id: String,
    pub name: String,
    pub description: String,
}

/// Level 2: Taladro o Sede (e.g. Taladro T-130, Macolla 4, Oficina Principal)
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Rig {
    pub id: String,
    pub location_id: String,
    pub name: String,
    pub rig_type: String, // "taladro" | "sede"
    pub subnet: String,
    pub lan_token: String,
}

/// Full visual customization template for the floating Widget (synced to all LAN Clients)
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WidgetTemplate {
    pub theme: String, // "sysvencol-dark" | "sysvencol-light" | "solid" | "minimal"
    pub show_icon: bool,
    #[serde(default = "default_true")]
    pub always_show_icon: bool,
    pub show_name: bool,
    pub show_ip: bool,
    pub show_latency: bool,
    pub show_sla: bool,
    pub show_badge: bool,
    pub show_status_bar: bool,
    pub show_client_telemetry: bool,
    #[serde(default)]
    pub device_order: Vec<String>,
    #[serde(default = "default_widget_ip_display")]
    pub ip_display_mode: String, // "device" | "primary" | "all" | "active"
    /// Per-device IP override inside this widget template (deviceId -> "primary" | "all" | "active" | "ip:<addr>")
    #[serde(default)]
    pub device_ip_overrides: std::collections::HashMap<String, String>,
    pub font_scale: f64,    // 0.8 .. 1.4
    pub border_radius: u32, // 4 .. 20 px
    pub gap: u32,           // 2 .. 14 px
    pub opacity: f64,       // 0.55 .. 1.0
    pub bg_color: String,
    pub color_online: String,
    pub color_degraded: String,
    pub color_offline: String,
}

impl Default for WidgetTemplate {
    fn default() -> Self {
        Self {
            theme: "sysvencol-dark".to_string(),
            show_icon: true,
            always_show_icon: true,
            show_name: true,
            show_ip: true,
            show_latency: true,
            show_sla: false,
            show_badge: true,
            show_status_bar: true,
            show_client_telemetry: true,
            device_order: Vec::new(),
            ip_display_mode: default_widget_ip_display(),
            device_ip_overrides: std::collections::HashMap::new(),
            font_scale: 1.0,
            border_radius: 12,
            gap: 8,
            opacity: 0.96,
            bg_color: "#0f172a".to_string(),
            color_online: "#059669".to_string(),
            color_degraded: "#facc15".to_string(),
            color_offline: "#dc2626".to_string(),
        }
    }
}

/// Reusable saved widget preset (theme, fields, size, order, per-device IP choices)
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedWidgetPreset {
    pub id: String,
    pub name: String,
    pub template: WidgetTemplate,
    pub width: u32,
    pub height: u32,
    #[serde(default)]
    pub device_ids: Vec<String>,
}

/// Per-client widget customization & remote control managed from the PC Monitor
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientProfile {
    pub node_id: String,
    pub display_name: String,
    /// Empty = show all rig devices; non-empty = show only these device IDs
    pub device_ids: Vec<String>,
    /// None = inherit rig default template; Some = custom template for this client
    pub custom_template: Option<WidgetTemplate>,
    #[serde(default)]
    pub preset_width: Option<u32>,
    #[serde(default)]
    pub preset_height: Option<u32>,
    #[serde(default)]
    pub remote_open: Option<bool>,
    #[serde(default)]
    pub remote_locked: Option<bool>,
    #[serde(default)]
    pub command_seq: u64,
}

/// Saved node position in the Hybrid Network Diagram
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagramPos {
    pub x: f64,
    pub y: f64,
}

/// Probe result reported by a LAN Client PC for devices in its own subnet(s)
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeerProbeResult {
    pub device_id: String,
    pub ok: bool,
    pub latency_ms: Option<f64>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeerProbeBatch {
    pub reporter_node_id: String,
    pub reporter_hostname: String,
    pub results: Vec<PeerProbeResult>,
}

/// Level 3: Equipment inside a Rig
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub id: String,
    #[serde(default = "default_rig_id")]
    pub rig_id: String,
    pub name: String,
    pub host: String,
    #[serde(default)]
    pub extra_hosts: Vec<String>,
    #[serde(default = "default_widget_ip_mode")]
    pub widget_ip_mode: String, // "primary" | "all" | "active" | "ip:<addr>"
    pub icon: DeviceIcon,
    pub group_name: String,
    #[serde(default)]
    pub badge: String,
    #[serde(default = "default_badge_color")]
    pub badge_color: String,
    pub probe_kind: ProbeKind,
    pub probe_port: Option<u16>,
    pub interval_ms: u64,
    pub timeout_ms: u64,
    pub outage_threshold_sec: u64,
    pub latency_warn_ms: u64,
    pub enabled: bool,
    pub muted: bool,
    pub sort_order: i32,
    /// ISO-8601 timestamp or "MANUAL" when device is in Maintenance Mode
    #[serde(default)]
    pub maintenance_until: Option<String>,
    #[serde(default)]
    pub maintenance_reason: String,
}

impl Device {
    pub fn is_in_maintenance(&self) -> bool {
        let Some(ref until) = self.maintenance_until else {
            return false;
        };
        let trimmed = until.trim();
        if trimmed.is_empty() {
            return false;
        }
        if trimmed.eq_ignore_ascii_case("MANUAL") {
            return true;
        }
        if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(trimmed) {
            return dt.timestamp() > chrono::Utc::now().timestamp();
        }
        false
    }
}

fn default_rig_id() -> String {
    "rig-t130".to_string()
}

fn default_badge_color() -> String {
    "blue".to_string()
}

fn default_widget_ip_mode() -> String {
    "primary".to_string()
}

fn default_widget_ip_display() -> String {
    "device".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IpProbeStatus {
    pub host: String,
    pub ok: bool,
    pub latency_ms: Option<f64>,
    pub protocol: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum LinkState {
    Waiting,
    Online,
    Degraded,
    Offline,
    Maintenance,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LatencySample {
    pub ts: i64,
    pub latency_ms: Option<f64>,
    pub ok: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedHost {
    pub ip: String,
    pub latency_ms: f64,
    pub mac: Option<String>,
    pub vendor: Option<String>,
    pub hostname: Option<String>,
    pub already_monitored: bool,
}

/// Live telemetry reported by a LAN Client PC (directly or relayed through the mesh)
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientTelemetry {
    pub node_id: String,
    pub hostname: String,
    pub ips: Vec<String>,
    pub cpu_pct: f32,
    pub ram_pct: f32,
    pub disk_pct: f32,
    pub uptime_sec: u64,
    pub is_relay: bool,
    pub hops: u8,
    pub route: Vec<String>,
    pub last_seen_at: String,
    #[serde(default = "default_true")]
    pub widget_open: bool,
    #[serde(default)]
    pub widget_locked: bool,
    #[serde(default)]
    pub widget_width: u32,
    #[serde(default)]
    pub widget_height: u32,
    #[serde(default)]
    pub local_devices: Vec<PeerProbeResult>,
    #[serde(default = "default_true")]
    pub is_online: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveDeviceState {
    pub device: Device,
    pub state: LinkState,
    pub latency_ms: Option<f64>,
    pub avg_latency_ms: Option<f64>,
    pub max_latency_ms: Option<f64>,
    pub uptime_pct: f64,
    pub total_pings: u64,
    pub ok_pings: u64,
    pub fluctuations: u64,
    pub outages_today: u64,
    pub consecutive_fails: u32,
    pub confirmed_outage: bool,
    pub outage_started_at: Option<String>,
    pub last_checked_at: Option<String>,
    pub last_error: Option<String>,
    pub history: Vec<Option<f64>>,
    /// Matched client telemetry if this device is running the LAN Client app
    pub client_telemetry: Option<ClientTelemetry>,
    /// If probed via a remote Client PC in another subnet, stores that client's hostname
    pub probed_via: Option<String>,
    /// Protocol that confirmed connectivity (e.g. "ICMP", "HTTPS", "HTTP", "SSH", "RDP", "SMB", "WinBox")
    #[serde(default)]
    pub active_protocol: Option<String>,
    /// Which IP responded for multi-IP devices
    #[serde(default)]
    pub active_host: Option<String>,
    /// Individual probe status for every configured IP (primary + extra_hosts)
    #[serde(default)]
    pub ip_statuses: Vec<IpProbeStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutageRecord {
    pub id: i64,
    pub device_id: String,
    pub device_name: String,
    pub host: String,
    pub event_id: String,
    pub started_at: String,
    pub ended_at: Option<String>,
    pub duration_sec: Option<i64>,
    pub status: String,
    pub station: String,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailySummaryRow {
    pub day: String,
    pub device_id: String,
    pub device_name: String,
    pub host: String,
    pub station: String,
    pub availability_pct: f64,
    pub recovered_outages: u64,
    pub closed_outages: u64,
    pub fluctuations: u64,
    pub avg_latency_ms: f64,
    pub max_latency_ms: f64,
    pub total_pings: u64,
    pub monitor_starts: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub alarm_muted: bool,
    pub alarm_repeat_sec: u64,
    pub default_interval_ms: u64,
    pub default_timeout_ms: u64,
    pub default_outage_threshold_sec: u64,
    pub event_window_sec: u64,
    pub webhook_url: String,
    pub webhook_enabled: bool,
    pub edit_pin: String,
    pub minimize_to_tray: bool,
    pub station_name: String,
    #[serde(default = "default_rig_id")]
    pub active_rig_id: String,
    #[serde(default)]
    pub widget_locked: bool,
    #[serde(default = "default_widget_width")]
    pub widget_width: f64,
    #[serde(default = "default_widget_height")]
    pub widget_height: f64,
    #[serde(default)]
    pub widget_x: Option<f64>,
    #[serde(default)]
    pub widget_y: Option<f64>,
    #[serde(default)]
    pub widget_template: WidgetTemplate,
    // MikroTik RouterOS 7 REST API
    #[serde(default = "default_mikrotik_host")]
    pub mikrotik_host: String,
    #[serde(default = "default_mikrotik_user")]
    pub mikrotik_user: String,
    #[serde(default)]
    pub mikrotik_password: String,
    #[serde(default)]
    pub mikrotik_use_https: bool,
    // LAN Mesh ("Tela de Araña")
    #[serde(default = "default_mesh_port")]
    pub mesh_port: u16,
    #[serde(default = "default_mesh_token")]
    pub mesh_token: String,
    #[serde(default)]
    pub client_peers: Vec<String>,
    #[serde(default = "default_true")]
    pub client_relay_enabled: bool,
    // Turso Cloud Sync (PC Monitor -> Turso libSQL HTTP API)
    #[serde(default)]
    pub turso_enabled: bool,
    #[serde(default)]
    pub turso_url: String,
    #[serde(default)]
    pub turso_auth_token: String,
    // Saved custom positions & full schema for the Hybrid Network Diagram (trailers, switches, 90-deg cables)
    #[serde(default)]
    pub diagram_positions: std::collections::HashMap<String, DiagramPos>,
    #[serde(default)]
    pub diagram_data: Option<serde_json::Value>,
    // Telegram real-time alerts (Monitor-only)
    #[serde(default)]
    pub telegram_enabled: bool,
    #[serde(default)]
    pub telegram_bot_token: String,
    #[serde(default)]
    pub telegram_chat_id: String,
    // Daily Email summary (strictly 1x per day via Resend API, Monitor-only)
    #[serde(default)]
    pub daily_email_enabled: bool,
    #[serde(default)]
    pub daily_email_resend_key: String,
    #[serde(default = "default_email_from")]
    pub daily_email_from: String,
    #[serde(default)]
    pub daily_email_to: String,
    #[serde(default = "default_email_hour")]
    pub daily_email_hour: u8,
    #[serde(default)]
    pub daily_email_last_sent_date: String,
    // Infisical Secrets Manager (Universal Auth — zero hardcoded secrets)
    #[serde(default)]
    pub infisical_enabled: bool,
    #[serde(default = "default_infisical_url")]
    pub infisical_url: String,
    #[serde(default)]
    pub infisical_project_id: String,
    #[serde(default = "default_infisical_env")]
    pub infisical_environment: String,
    #[serde(default)]
    pub infisical_client_id: String,
    #[serde(default)]
    pub infisical_client_secret: String,
    #[serde(default)]
    pub app_url: String,
    #[serde(default)]
    pub saved_widget_presets: Vec<SavedWidgetPreset>,
    #[serde(default)]
    pub local_node_id: String,
}

fn default_infisical_url() -> String {
    std::env::var("INFISICAL_URL").unwrap_or_else(|_| "https://app.infisical.com".to_string())
}

fn default_infisical_env() -> String {
    std::env::var("INFISICAL_ENV").unwrap_or_else(|_| "prod".to_string())
}

fn default_email_from() -> String {
    std::env::var("DAILY_EMAIL_FROM").unwrap_or_default()
}

fn default_email_hour() -> u8 {
    7
}

fn default_mikrotik_host() -> String {
    std::env::var("MIKROTIK_HOST").unwrap_or_default()
}

fn default_mikrotik_user() -> String {
    std::env::var("MIKROTIK_USER").unwrap_or_default()
}

fn default_widget_width() -> f64 {
    760.0
}

fn default_widget_height() -> f64 {
    148.0
}

fn default_mesh_port() -> u16 {
    std::env::var("MESH_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(7878)
}

fn default_mesh_token() -> String {
    std::env::var("MESH_TOKEN").unwrap_or_default()
}

fn default_true() -> bool {
    true
}

impl Default for AppSettings {
    fn default() -> Self {
        let station = std::env::var("COMPUTERNAME")
            .or_else(|_| std::env::var("HOSTNAME"))
            .unwrap_or_else(|_| "RTO-STATION".to_string());
        let env_peers: Vec<String> = std::env::var("MESH_PEERS")
            .unwrap_or_default()
            .split(|c| c == ',' || c == ';' || c == '\n')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        Self {
            alarm_muted: false,
            alarm_repeat_sec: 15,
            default_interval_ms: 2000,
            default_timeout_ms: 1200,
            default_outage_threshold_sec: 10,
            event_window_sec: 30,
            webhook_url: std::env::var("WEBHOOK_URL").unwrap_or_default(),
            webhook_enabled: false,
            edit_pin: String::new(),
            minimize_to_tray: true,
            station_name: station,
            active_rig_id: default_rig_id(),
            widget_locked: false,
            widget_width: default_widget_width(),
            widget_height: default_widget_height(),
            widget_x: None,
            widget_y: None,
            widget_template: WidgetTemplate::default(),
            mikrotik_host: default_mikrotik_host(),
            mikrotik_user: default_mikrotik_user(),
            mikrotik_password: std::env::var("MIKROTIK_PASSWORD").unwrap_or_default(),
            mikrotik_use_https: false,
            mesh_port: default_mesh_port(),
            mesh_token: default_mesh_token(),
            client_peers: env_peers,
            client_relay_enabled: true,
            turso_enabled: false,
            turso_url: std::env::var("TURSO_DATABASE_URL").unwrap_or_default(),
            turso_auth_token: std::env::var("TURSO_AUTH_TOKEN").unwrap_or_default(),
            diagram_positions: std::collections::HashMap::new(),
            diagram_data: None,
            telegram_enabled: false,
            telegram_bot_token: std::env::var("TELEGRAM_BOT_TOKEN").unwrap_or_default(),
            telegram_chat_id: std::env::var("TELEGRAM_CHAT_ID").unwrap_or_default(),
            daily_email_enabled: false,
            daily_email_resend_key: std::env::var("RESEND_API_KEY").unwrap_or_default(),
            daily_email_from: default_email_from(),
            daily_email_to: std::env::var("DAILY_EMAIL_TO").unwrap_or_default(),
            daily_email_hour: default_email_hour(),
            daily_email_last_sent_date: String::new(),
            infisical_enabled: false,
            infisical_url: default_infisical_url(),
            infisical_project_id: std::env::var("INFISICAL_PROJECT_ID").unwrap_or_default(),
            infisical_environment: default_infisical_env(),
            infisical_client_id: std::env::var("INFISICAL_CLIENT_ID").unwrap_or_default(),
            infisical_client_secret: std::env::var("INFISICAL_CLIENT_SECRET").unwrap_or_default(),
            app_url: std::env::var("NEXT_PUBLIC_APP_URL")
                .or_else(|_| std::env::var("APP_URL"))
                .unwrap_or_default(),
            saved_widget_presets: Vec::new(),
            local_node_id: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WidgetStatus {
    pub open: bool,
    pub locked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeshStatus {
    pub mode: String, // "monitor" | "client"
    pub listening_port: u16,
    pub local_ips: Vec<String>,
    pub connected_upstream: Option<String>,
    pub connected_clients: Vec<ClientTelemetry>,
    #[serde(default)]
    pub known_clients: Vec<ClientTelemetry>,
    pub relay_enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TombstoneRecord {
    pub entity_type: String,
    pub entity_id: String,
    pub deleted_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorSnapshot {
    pub rig_id: String,
    pub rig_name: String,
    pub location_name: String,
    pub devices: Vec<LiveDeviceState>,
    pub online_count: usize,
    pub degraded_count: usize,
    pub offline_count: usize,
    pub waiting_count: usize,
    #[serde(default)]
    pub maintenance_count: usize,
    pub alarm_active: bool,
    pub alarm_muted: bool,
    pub station_name: String,
    pub timestamp: String,
    pub widget_template: WidgetTemplate,
    pub mesh_clients: Vec<ClientTelemetry>,
    pub client_profiles: std::collections::HashMap<String, ClientProfile>,
}
