export interface LocationRow {
  id: string;
  name: string;
  description: string;
}

export interface RigRow {
  id: string;
  locationId: string;
  name: string;
  rigType: string;
  subnet: string;
  updatedAt: string;
}

export interface DeviceRow {
  id: string;
  rigId: string;
  name: string;
  host: string;
  extraHosts?: string[];
  probeKind?: string;
  probePort?: number | null;
  icon: string;
  groupName: string;
  badge: string;
  badgeColor: string;
  state: string;
  latencyMs: number | null;
  uptimePct: number;
  confirmedOutage: boolean;
  maintenanceUntil?: string | null;
  maintenanceReason?: string;
  updatedAt: string;
}

export interface ClientRow {
  nodeId: string;
  rigId: string;
  hostname: string;
  ips: string;
  cpuPct: number;
  ramPct: number;
  diskPct: number;
  hops: number;
  route: string;
  lastSeenAt: string;
  status?: string;
  isOnline?: boolean;
  isRelay?: boolean;
  widgetOpen?: boolean;
  widgetLocked?: boolean;
}

export interface MonitorNodeRow {
  rigId: string;
  nodeId: string;
  hostname: string;
  appVersion: string;
  alarmMuted: boolean;
  onlineCount: number;
  offlineCount: number;
  lastSyncAt: string;
  isOnline: boolean;
}

export interface OutageRow {
  id: string;
  rigId: string;
  deviceName: string;
  host: string;
  eventId: string;
  startedAt: string;
  endedAt: string | null;
  durationSec: number | null;
  status: string;
  station: string;
  notes: string;
}

export interface RemoteCommandRow {
  id: string;
  rigId: string;
  action: string;
  payloadJson: string;
  status: string;
  requestedBy: string;
  requestedAt: string;
  executedAt: string | null;
  resultMsg: string | null;
}

export interface OverviewPayload {
  tursoConfigured: boolean;
  syncedAt: string;
  locations: LocationRow[];
  rigs: RigRow[];
  devices: DeviceRow[];
  clients: ClientRow[];
  monitors: MonitorNodeRow[];
  diagrams: Record<string, { diagram: unknown; updatedAt: string }>;
  outages: OutageRow[];
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `hace ${diffSec}s`;
  if (diffSec < 3600) return `hace ${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `hace ${Math.floor(diffSec / 3600)}h`;
  return new Date(ts).toLocaleString("es-VE");
}

export function formatDuration(sec: number | null): string {
  if (sec === null) return "En curso";
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}
