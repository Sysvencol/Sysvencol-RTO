export type ProbeKind = "auto" | "icmp" | "https" | "http" | "ssh" | "tcp";

export type DeviceIcon = "Workstation" | "Server" | "Router" | "Firewall" | "Cloud";

export type LinkState = "waiting" | "online" | "degraded" | "offline" | "maintenance";

export interface LatencySample {
  ts: number;
  latencyMs: number | null;
  ok: boolean;
}

export interface ScannedHost {
  ip: string;
  latencyMs: number;
  mac: string | null;
  vendor: string | null;
  hostname: string | null;
  alreadyMonitored: boolean;
}

export interface Location {
  id: string;
  name: string;
  description: string;
}

export interface Rig {
  id: string;
  locationId: string;
  name: string;
  rigType: "taladro" | "sede" | string;
  subnet: string;
  lanToken: string;
}

export interface WidgetTemplate {
  theme: "dark" | "solid" | "minimal" | string;
  showIcon: boolean;
  alwaysShowIcon?: boolean;
  showName: boolean;
  showIp: boolean;
  showLatency: boolean;
  showSla: boolean;
  showBadge: boolean;
  showStatusBar: boolean;
  showClientTelemetry: boolean;
  deviceOrder?: string[];
  ipDisplayMode?: "device" | "primary" | "all" | "active" | string;
  deviceIpOverrides?: Record<string, string>;
  fontScale: number;
  borderRadius: number;
  gap: number;
  opacity: number;
  bgColor: string;
  colorOnline: string;
  colorDegraded: string;
  colorOffline: string;
}

export const DEFAULT_WIDGET_TEMPLATE: WidgetTemplate = {
  theme: "sysvencol-dark",
  showIcon: true,
  alwaysShowIcon: true,
  showName: true,
  showIp: true,
  showLatency: true,
  showSla: false,
  showBadge: true,
  showStatusBar: true,
  showClientTelemetry: true,
  deviceOrder: [],
  ipDisplayMode: "device",
  deviceIpOverrides: {},
  fontScale: 1.0,
  borderRadius: 14,
  gap: 8,
  opacity: 0.98,
  bgColor: "#0f172a",
  colorOnline: "#059669",
  colorDegraded: "#facc15",
  colorOffline: "#dc2626",
};

export interface IpProbeStatus {
  host: string;
  ok: boolean;
  latencyMs: number | null;
  protocol: string | null;
}

export interface Device {
  id: string;
  rigId: string;
  name: string;
  host: string;
  extraHosts?: string[];
  widgetIpMode?: "primary" | "all" | "active" | string;
  icon: DeviceIcon;
  groupName: string;
  badge: string;
  badgeColor: string;
  probeKind: ProbeKind;
  probePort: number | null;
  intervalMs: number;
  timeoutMs: number;
  outageThresholdSec: number;
  latencyWarnMs: number;
  enabled: boolean;
  muted: boolean;
  sortOrder: number;
  maintenanceUntil?: string | null;
  maintenanceReason?: string;
}

export interface PeerProbeResult {
  deviceId: string;
  ok: boolean;
  latencyMs: number | null;
  error: string | null;
}

export interface ClientTelemetry {
  nodeId: string;
  hostname: string;
  ips: string[];
  cpuPct: number;
  ramPct: number;
  diskPct: number;
  uptimeSec: number;
  isRelay: boolean;
  hops: number;
  route: string[];
  lastSeenAt: string;
  widgetOpen: boolean;
  widgetLocked: boolean;
  widgetWidth: number;
  widgetHeight: number;
  localDevices: PeerProbeResult[];
  isOnline?: boolean;
}

export interface SavedWidgetPreset {
  id: string;
  name: string;
  template: WidgetTemplate;
  width: number;
  height: number;
  deviceIds?: string[];
}

export interface ClientProfile {
  nodeId: string;
  displayName: string;
  deviceIds: string[];
  customTemplate: WidgetTemplate | null;
  presetWidth: number | null;
  presetHeight: number | null;
  remoteOpen: boolean | null;
  remoteLocked: boolean | null;
  commandSeq: number;
}

export interface DiagramPos {
  x: number;
  y: number;
}

export interface DiagramTrailer {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

export interface DiagramInfraNode {
  id: string;
  name: string;
  kind: "switch" | "router" | "antenna" | "patch";
  x: number;
  y: number;
}

export type CableKind = "internal" | "outdoor" | "fiber" | "wireless";
export type BendMode = "hv" | "vh" | "lh" | "lv";

export interface DiagramCustomEdge {
  id: string;
  from: string;
  to: string;
  cable: CableKind;
  bend: BendMode;
  label?: string;
  /** Optional exact hex color override (e.g. Yellow #eab308, Celeste #0284c7, Green #16a34a) */
  color?: string;
  /** Custom user-dragged waypoints for exact real-world cable routing */
  waypoints?: DiagramPos[];
}

export interface DiagramData {
  positions: Record<string, DiagramPos>;
  trailers: DiagramTrailer[];
  infraNodes: DiagramInfraNode[];
  edges: DiagramCustomEdge[];
  theme?: "dark" | "light";
}

export interface LiveDeviceState {
  device: Device;
  state: LinkState;
  latencyMs: number | null;
  avgLatencyMs: number | null;
  maxLatencyMs: number | null;
  uptimePct: number;
  totalPings: number;
  okPings: number;
  fluctuations: number;
  outagesToday: number;
  consecutiveFails: number;
  confirmedOutage: boolean;
  outageStartedAt: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  history: (number | null)[];
  clientTelemetry: ClientTelemetry | null;
  probedVia: string | null;
  activeProtocol?: string | null;
  activeHost?: string | null;
  ipStatuses?: IpProbeStatus[];
}

export interface MonitorSnapshot {
  rigId: string;
  rigName: string;
  locationName: string;
  devices: LiveDeviceState[];
  onlineCount: number;
  degradedCount: number;
  offlineCount: number;
  waitingCount: number;
  maintenanceCount?: number;
  alarmActive: boolean;
  alarmMuted: boolean;
  stationName: string;
  timestamp: string;
  widgetTemplate: WidgetTemplate;
  meshClients: ClientTelemetry[];
  clientProfiles: Record<string, ClientProfile>;
}

export interface OutageRecord {
  id: number;
  deviceId: string;
  deviceName: string;
  host: string;
  eventId: string;
  startedAt: string;
  endedAt: string | null;
  durationSec: number | null;
  status: "active" | "recovered" | "closed";
  station: string;
  notes: string;
}

export interface DailySummaryRow {
  day: string;
  deviceId: string;
  deviceName: string;
  host: string;
  station: string;
  availabilityPct: number;
  recoveredOutages: number;
  closedOutages: number;
  fluctuations: number;
  avgLatencyMs: number;
  maxLatencyMs: number;
  totalPings: number;
  monitorStarts: number;
}

export interface AppSettings {
  alarmMuted: boolean;
  alarmRepeatSec: number;
  defaultIntervalMs: number;
  defaultTimeoutMs: number;
  defaultOutageThresholdSec: number;
  eventWindowSec: number;
  webhookUrl: string;
  webhookEnabled: boolean;
  editPin: string;
  minimizeToTray: boolean;
  stationName: string;
  activeRigId: string;
  widgetLocked: boolean;
  widgetWidth: number;
  widgetHeight: number;
  widgetX: number | null;
  widgetY: number | null;
  widgetTemplate: WidgetTemplate;
  mikrotikHost: string;
  mikrotikUser: string;
  mikrotikPassword: string;
  mikrotikUseHttps: boolean;
  meshPort: number;
  meshToken: string;
  clientPeers: string[];
  clientRelayEnabled: boolean;
  tursoEnabled: boolean;
  tursoUrl: string;
  tursoAuthToken: string;
  diagramPositions: Record<string, DiagramPos>;
  diagramData: DiagramData | null;
  telegramEnabled?: boolean;
  telegramBotToken?: string;
  telegramChatId?: string;
  dailyEmailEnabled?: boolean;
  dailyEmailResendKey?: string;
  dailyEmailFrom?: string;
  dailyEmailTo?: string;
  dailyEmailHour?: number;
  dailyEmailLastSentDate?: string;
  infisicalEnabled?: boolean;
  infisicalUrl?: string;
  infisicalProjectId?: string;
  infisicalEnvironment?: string;
  infisicalClientId?: string;
  infisicalClientSecret?: string;
  appUrl?: string;
  savedWidgetPresets?: SavedWidgetPreset[];
}

export interface InfisicalSyncReport {
  loadedKeys: string[];
  source: string;
  environment: string;
}

export interface WidgetStatus {
  open: boolean;
  locked: boolean;
}

export interface MeshStatus {
  mode: "monitor" | "client" | string;
  listeningPort: number;
  localIps: string[];
  connectedUpstream: string | null;
  connectedClients: ClientTelemetry[];
  knownClients?: ClientTelemetry[];
  relayEnabled: boolean;
}

export interface MikrotikRule {
  id: string;
  kind: "bridge_filter" | "firewall_filter";
  chain: string;
  action: string;
  comment: string;
  target: string;
  disabled: boolean;
  isMasterSwitch: boolean;
}

export interface MikrotikLease {
  id: string;
  address: string;
  macAddress: string;
  hostName: string;
  comment: string;
}

export interface MikrotikOverview {
  connected: boolean;
  routerHost: string;
  bridgeRules: MikrotikRule[];
  firewallRules: MikrotikRule[];
  leases: MikrotikLease[];
}

export interface CreateMikrotikRuleInput {
  mode: "internet_ip" | "bridge_mac";
  comment: string;
  target: string;
  startBlocked: boolean;
}

export interface UpdateMikrotikRuleInput {
  kind: "bridge_filter" | "firewall_filter";
  ruleId: string;
  comment: string;
  target: string;
  disabled: boolean;
}
