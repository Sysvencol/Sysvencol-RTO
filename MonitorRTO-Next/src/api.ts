import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  AppSettings,
  ClientProfile,
  CreateMikrotikRuleInput,
  DailySummaryRow,
  Device,
  DiagramData,
  DiagramPos,
  Location,
  MeshStatus,
  MikrotikOverview,
  MonitorSnapshot,
  OutageRecord,
  Rig,
  UpdateMikrotikRuleInput,
  WidgetStatus,
  WidgetTemplate,
} from "./types";

export function isTauriEnv(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function getSnapshot(): Promise<MonitorSnapshot> {
  return invoke<MonitorSnapshot>("get_snapshot");
}

export async function saveDevice(device: Device): Promise<MonitorSnapshot> {
  return invoke<MonitorSnapshot>("save_device", { device });
}

export async function deleteDevice(id: string): Promise<MonitorSnapshot> {
  return invoke<MonitorSnapshot>("delete_device", { id });
}

export async function reorderDevices(orderedIds: string[]): Promise<MonitorSnapshot> {
  return invoke<MonitorSnapshot>("reorder_devices", { orderedIds });
}

export async function importLegacyJson(jsonContent: string): Promise<number> {
  return invoke<number>("import_legacy_json", { jsonContent });
}

export async function triggerRefresh(): Promise<MonitorSnapshot> {
  return invoke<MonitorSnapshot>("trigger_refresh");
}

export async function getOutages(limit = 200): Promise<OutageRecord[]> {
  return invoke<OutageRecord[]>("get_outages", { limit });
}

export async function updateOutageNote(id: number, note: string): Promise<void> {
  return invoke<void>("update_outage_note", { id, note });
}

export async function getDailySummary(limit = 200): Promise<DailySummaryRow[]> {
  return invoke<DailySummaryRow[]>("get_daily_summary", { limit });
}

export async function exportCsvReports(): Promise<[string, string]> {
  return invoke<[string, string]>("export_csv_reports");
}

export async function openLogsFolder(): Promise<string> {
  return invoke<string>("open_logs_folder");
}

export async function getSettings(): Promise<AppSettings> {
  return invoke<AppSettings>("get_settings");
}

export async function saveSettings(settings: AppSettings): Promise<AppSettings> {
  return invoke<AppSettings>("save_settings", { settings });
}

export async function toggleMuteAlarm(): Promise<boolean> {
  return invoke<boolean>("toggle_mute_alarm");
}

export async function testWebhook(url: string): Promise<string> {
  return invoke<string>("test_webhook", { url });
}

export async function subscribeSnapshots(
  cb: (snapshot: MonitorSnapshot) => void
): Promise<UnlistenFn> {
  return listen<MonitorSnapshot>("monitor:snapshot", (event) => {
    cb(event.payload);
  });
}

export async function showMainWindow(): Promise<void> {
  return invoke<void>("show_main_window");
}

export async function getWidgetStatus(): Promise<WidgetStatus> {
  return invoke<WidgetStatus>("get_widget_status");
}

export async function openWidgetWindow(): Promise<WidgetStatus> {
  return invoke<WidgetStatus>("open_widget_window");
}

export async function closeWidgetWindow(): Promise<WidgetStatus> {
  return invoke<WidgetStatus>("close_widget_window");
}

export async function setWidgetLocked(locked: boolean): Promise<WidgetStatus> {
  return invoke<WidgetStatus>("set_widget_locked", { locked });
}

export async function setWidgetSize(width: number, height: number): Promise<void> {
  return invoke<void>("set_widget_size", { width, height });
}

export async function saveDiagramPositions(
  positions: Record<string, DiagramPos>
): Promise<void> {
  return invoke<void>("save_diagram_positions", { positions });
}

export async function saveDiagramData(data: DiagramData): Promise<void> {
  return invoke<void>("save_diagram_data", { data });
}

export async function subscribeWidgetStatus(
  cb: (status: WidgetStatus) => void
): Promise<UnlistenFn> {
  return listen<WidgetStatus>("widget:status", (event) => {
    cb(event.payload);
  });
}

export async function startDraggingCurrentWindow(): Promise<void> {
  if (!isTauriEnv()) return;
  await getCurrentWindow().startDragging();
}

// MikroTik
export async function mikrotikGetRules(): Promise<MikrotikOverview> {
  return invoke<MikrotikOverview>("mikrotik_get_rules");
}

export async function mikrotikSetRuleDisabled(
  kind: "bridge_filter" | "firewall_filter",
  ruleId: string,
  disabled: boolean
): Promise<MikrotikOverview> {
  return invoke<MikrotikOverview>("mikrotik_set_rule_disabled", { kind, ruleId, disabled });
}

export async function mikrotikCreateRule(
  input: CreateMikrotikRuleInput
): Promise<MikrotikOverview> {
  return invoke<MikrotikOverview>("mikrotik_create_rule", { input });
}

export async function mikrotikUpdateRule(
  input: UpdateMikrotikRuleInput
): Promise<MikrotikOverview> {
  return invoke<MikrotikOverview>("mikrotik_update_rule", { input });
}

export async function mikrotikDeleteRule(
  kind: "bridge_filter" | "firewall_filter",
  ruleId: string
): Promise<MikrotikOverview> {
  return invoke<MikrotikOverview>("mikrotik_delete_rule", { kind, ruleId });
}

// Locations & Rigs
export async function listLocations(): Promise<Location[]> {
  return invoke<Location[]>("list_locations");
}

export async function saveLocation(location: Location): Promise<Location[]> {
  return invoke<Location[]>("save_location", { location });
}

export async function deleteLocation(id: string): Promise<Location[]> {
  return invoke<Location[]>("delete_location", { id });
}

export async function listRigs(): Promise<Rig[]> {
  return invoke<Rig[]>("list_rigs");
}

export async function saveRig(rig: Rig): Promise<Rig[]> {
  return invoke<Rig[]>("save_rig", { rig });
}

export async function deleteRig(id: string): Promise<Rig[]> {
  return invoke<Rig[]>("delete_rig", { id });
}

export async function setActiveRig(rigId: string): Promise<MonitorSnapshot> {
  return invoke<MonitorSnapshot>("set_active_rig", { rigId });
}

// Widget Template
export async function saveWidgetTemplate(
  template: WidgetTemplate
): Promise<MonitorSnapshot> {
  return invoke<MonitorSnapshot>("save_widget_template", { template });
}

// Mesh & Client & Turso
export async function getAppMode(): Promise<string> {
  return invoke<string>("get_app_mode");
}

export async function getMeshStatus(): Promise<MeshStatus> {
  return invoke<MeshStatus>("get_mesh_status");
}

export async function saveClientConnection(
  peers: string[],
  token: string,
  relayEnabled: boolean
): Promise<AppSettings> {
  return invoke<AppSettings>("save_client_connection", {
    peers,
    token,
    relayEnabled,
  });
}

export async function getLocalNodeId(): Promise<string> {
  return invoke<string>("get_local_node_id");
}

export async function saveClientProfile(
  profile: ClientProfile
): Promise<MonitorSnapshot> {
  return invoke<MonitorSnapshot>("save_client_profile", { profile });
}

export async function deleteClientProfile(
  nodeId: string
): Promise<MonitorSnapshot> {
  return invoke<MonitorSnapshot>("delete_client_profile", { nodeId });
}

export async function forgetKnownClient(nodeId: string): Promise<MeshStatus> {
  return invoke<MeshStatus>("forget_known_client", { nodeId });
}

export async function syncTursoNow(): Promise<string> {
  return invoke<string>("sync_turso_now");
}

export async function syncInfisicalNow(): Promise<import("./types").InfisicalSyncReport> {
  return invoke<import("./types").InfisicalSyncReport>("sync_infisical_now");
}

export async function resetOperationalData(): Promise<MonitorSnapshot> {
  return invoke<MonitorSnapshot>("reset_operational_data");
}

// Maintenance, Diagnostics 24h, Scanner /24, Telegram/Email Alerts, Autostart, Export
export async function setDeviceMaintenance(
  deviceId: string,
  minutes: number | null,
  manual: boolean,
  reason = ""
): Promise<MonitorSnapshot> {
  return invoke<MonitorSnapshot>("set_device_maintenance", {
    deviceId,
    minutes,
    manual,
    reason,
  });
}

export async function getDeviceLatency24h(
  deviceId: string
): Promise<import("./types").LatencySample[]> {
  return invoke("get_device_latency_24h", { deviceId });
}

export async function scanNetworkSubnet(
  subnet: string
): Promise<import("./types").ScannedHost[]> {
  return invoke("scan_network_subnet", { subnet });
}

export async function diagQuickProbe(
  host: string,
  port?: number | null
): Promise<{ ok: boolean; latencyMs: number | null; error: string | null }> {
  return invoke("diag_quick_probe", { host, port: port ?? null });
}

export async function diagTraceroute(host: string): Promise<string> {
  return invoke<string>("diag_traceroute", { host });
}

export async function testTelegramAlert(
  botToken: string,
  chatId: string
): Promise<string> {
  return invoke<string>("test_telegram_alert", { botToken, chatId });
}

export async function testDailyEmailAlert(): Promise<string> {
  return invoke<string>("test_daily_email_alert");
}

export async function getAutostartStatus(): Promise<boolean> {
  return invoke<boolean>("get_autostart_status");
}

export async function setAutostartStatus(enabled: boolean): Promise<boolean> {
  return invoke<boolean>("set_autostart_status", { enabled });
}

export async function saveExportedFile(
  filename: string,
  bytes: Uint8Array
): Promise<string> {
  return invoke<string>("save_exported_file", {
    filename,
    bytes: Array.from(bytes),
  });
}
