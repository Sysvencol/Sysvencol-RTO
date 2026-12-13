import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  ChevronDown,
  FileDown,
  FileText,
  GitBranch,
  LayoutGrid,
  Lock,
  Palette,
  PictureInPicture2,
  Plus,
  Radar,
  RefreshCw,
  Router,
  Search,
  Settings,
  Share2,
  Unlock,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  closeWidgetWindow,
  deleteDevice,
  deleteLocation,
  deleteRig,
  exportCsvReports,
  getDailySummary,
  getOutages,
  getSettings,
  getSnapshot,
  getWidgetStatus,
  importLegacyJson,
  isTauriEnv,
  listLocations,
  listRigs,
  openLogsFolder,
  openWidgetWindow,
  saveDevice,
  saveDiagramData,
  saveLocation,
  saveRig,
  saveSettings,
  saveWidgetTemplate,
  setActiveRig,
  setWidgetLocked,
  setWidgetSize,
  subscribeSnapshots,
  subscribeWidgetStatus,
  testWebhook,
  toggleMuteAlarm,
  triggerRefresh,
  updateOutageNote,
} from "./api";
import { AlertsConfigModal } from "./components/AlertsConfigModal";
import { DeviceCard } from "./components/DeviceCard";
import { DeviceInspectorPanel } from "./components/DeviceInspectorPanel";
import { DeviceModal } from "./components/DeviceModal";
import logoMonitorRto from "./assets/brand/logo-monitor-rto.png";
import { LogsView } from "./components/LogsView";
import { MeshTursoView } from "./components/MeshTursoView";
import { MikrotikView } from "./components/MikrotikView";
import { NetworkDiagramView } from "./components/NetworkDiagramView";
import { NetworkScannerModal } from "./components/NetworkScannerModal";
import { RigsModal } from "./components/RigsModal";
import { SettingsModal } from "./components/SettingsModal";
import { SysSelect } from "./components/SysSelect";
import { WidgetEditorModal } from "./components/WidgetEditorModal";
import {
  DEFAULT_WIDGET_TEMPLATE,
  type AppSettings,
  type DailySummaryRow,
  type Device,
  type LinkState,
  type LiveDeviceState,
  type Location,
  type MonitorSnapshot,
  type OutageRecord,
  type Rig,
  type WidgetStatus,
} from "./types";
import { generateExecutivePdfReport } from "./utils/reportPdf";
import { playAlarmBeep } from "./utils/sound";

type ViewMode = "live" | "diagram" | "mesh" | "mikrotik" | "logs";

const DEFAULT_SETTINGS: AppSettings = {
  alarmMuted: false,
  alarmRepeatSec: 15,
  defaultIntervalMs: 2000,
  defaultTimeoutMs: 1200,
  defaultOutageThresholdSec: 10,
  eventWindowSec: 30,
  webhookUrl: "",
  webhookEnabled: false,
  editPin: "",
  minimizeToTray: true,
  stationName: "RTO-STATION",
  activeRigId: "rig-t130",
  widgetLocked: false,
  widgetWidth: 760,
  widgetHeight: 148,
  widgetX: null,
  widgetY: null,
  widgetTemplate: DEFAULT_WIDGET_TEMPLATE,
  mikrotikHost: "192.168.4.1",
  mikrotikUser: "admin",
  mikrotikPassword: "",
  mikrotikUseHttps: false,
  meshPort: 7878,
  meshToken: "RTO-SYSVENCOL",
  clientPeers: ["192.168.4.236:7878"],
  clientRelayEnabled: true,
  tursoEnabled: false,
  tursoUrl: "",
  tursoAuthToken: "",
  diagramPositions: {},
  diagramData: null,
};

const EMPTY_SNAPSHOT: MonitorSnapshot = {
  rigId: "rig-t130",
  rigName: "Taladro T-130",
  locationName: "Petroindependencia",
  devices: [],
  onlineCount: 0,
  degradedCount: 0,
  offlineCount: 0,
  waitingCount: 0,
  maintenanceCount: 0,
  alarmActive: false,
  alarmMuted: false,
  stationName: "RTO-STATION",
  timestamp: "--:--:--",
  widgetTemplate: DEFAULT_WIDGET_TEMPLATE,
  meshClients: [],
  clientProfiles: {},
};

export function App() {
  const [snapshot, setSnapshot] = useState<MonitorSnapshot>(EMPTY_SNAPSHOT);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [widget, setWidget] = useState<WidgetStatus>({ open: false, locked: false });
  const [locations, setLocations] = useState<Location[]>([]);
  const [rigs, setRigs] = useState<Rig[]>([]);
  const [view, setView] = useState<ViewMode>("live");
  const [logsSubTab, setLogsSubTab] = useState<"outages" | "summary">("outages");

  // Filters
  const [search, setSearch] = useState("");
  const [groupFilter, setGroupFilter] = useState("ALL");
  const [stateFilter, setStateFilter] = useState<"ALL" | LinkState>("ALL");

  // Non-blocking right inspector selection (v3.0 Apple-Craft)
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);

  // Modals
  const [editingDevice, setEditingDevice] = useState<Device | null | undefined>(undefined);
  const [showSettings, setShowSettings] = useState(false);
  const [showWidgetEditor, setShowWidgetEditor] = useState(false);
  const [showRigsModal, setShowRigsModal] = useState(false);
  const [showAlertsModal, setShowAlertsModal] = useState(false);
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [pdfBusy, setPdfBusy] = useState<"weekly" | "monthly" | null>(null);

  // Logs
  const [outages, setOutages] = useState<OutageRecord[]>([]);
  const [summary, setSummary] = useState<DailySummaryRow[]>([]);

  // Toast
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const loadLogs = useCallback(async () => {
    if (!isTauriEnv()) return;
    try {
      const [o, s] = await Promise.all([getOutages(250), getDailySummary(250)]);
      setOutages(o);
      setSummary(s);
    } catch (err) {
      showToast(`Error cargando registros: ${String(err)}`);
    }
  }, [showToast]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    let unlistenSnap: (() => void) | null = null;
    let unlistenWidget: (() => void) | null = null;

    void getSnapshot().then(setSnapshot).catch(console.error);
    void getSettings().then(setSettings).catch(console.error);
    void getWidgetStatus().then(setWidget).catch(console.error);
    void listLocations().then(setLocations).catch(console.error);
    void listRigs().then(setRigs).catch(console.error);

    void subscribeSnapshots(setSnapshot).then((fn) => {
      unlistenSnap = fn;
    });
    void subscribeWidgetStatus(setWidget).then((fn) => {
      unlistenWidget = fn;
    });

    return () => {
      if (unlistenSnap) unlistenSnap();
      if (unlistenWidget) unlistenWidget();
    };
  }, []);

  useEffect(() => {
    if (view === "logs") {
      void loadLogs();
    }
  }, [view, loadLogs]);

  // Audible alarm loop (Monitor-only)
  useEffect(() => {
    if (!snapshot.alarmActive || snapshot.alarmMuted) return;
    playAlarmBeep();
    const repeatMs = Math.max(3, settings.alarmRepeatSec) * 1000;
    const timer = window.setInterval(playAlarmBeep, repeatMs);
    return () => window.clearInterval(timer);
  }, [snapshot.alarmActive, snapshot.alarmMuted, settings.alarmRepeatSec]);

  const groups = useMemo(() => {
    const set = new Set<string>();
    for (const item of snapshot.devices) {
      if (item.device.groupName) set.add(item.device.groupName);
    }
    return Array.from(set).sort();
  }, [snapshot.devices]);

  const groupOptions = useMemo(
    () => [
      { value: "ALL", label: "TODOS LOS GRUPOS" },
      ...groups.map((g) => ({ value: g, label: g.toUpperCase() })),
    ],
    [groups]
  );

  const filteredDevices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.devices.filter((item) => {
      if (groupFilter !== "ALL" && item.device.groupName !== groupFilter) return false;
      if (stateFilter !== "ALL" && item.state !== stateFilter) return false;
      if (q) {
        const hay = `${item.device.name} ${item.device.host} ${item.device.groupName} ${item.device.badge} ${item.activeProtocol || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot.devices, groupFilter, stateFilter, search]);

  const selectedDevice = useMemo(
    () => snapshot.devices.find((d) => d.device.id === selectedDeviceId) ?? null,
    [snapshot.devices, selectedDeviceId]
  );

  const kpiStats = useMemo(() => {
    const total = snapshot.devices.length;
    const avgSla =
      total > 0
        ? snapshot.devices.reduce((acc, d) => acc + d.uptimePct, 0) / total
        : 100;
    const lats = snapshot.devices
      .map((d) => d.latencyMs)
      .filter((v): v is number => v !== null);
    const avgLat =
      lats.length > 0 ? lats.reduce((a, b) => a + b, 0) / lats.length : null;
    return { avgSla, avgLat };
  }, [snapshot.devices]);

  const checkEditPin = useCallback((): boolean => {
    if (!settings.editPin.trim()) return true;
    const entered = window.prompt("Ingresa el PIN de edición:");
    if (entered === null) return false;
    if (entered !== settings.editPin) {
      showToast("PIN incorrecto.");
      return false;
    }
    return true;
  }, [settings.editPin, showToast]);

  async function handleToggleWidget() {
    if (!isTauriEnv()) return;
    try {
      const next = widget.open ? await closeWidgetWindow() : await openWidgetWindow();
      setWidget(next);
      showToast(next.open ? "Widget flotante abierto" : "Widget cerrado");
    } catch (err) {
      showToast(String(err));
    }
  }

  async function handleToggleWidgetLock() {
    if (!isTauriEnv()) return;
    try {
      const next = await setWidgetLocked(!widget.locked);
      setWidget(next);
      showToast(next.locked ? "Widget fijado en pantalla" : "Widget desbloqueado");
    } catch (err) {
      showToast(String(err));
    }
  }

  async function handleToggleMute() {
    if (!isTauriEnv()) return;
    const muted = await toggleMuteAlarm();
    setSettings((s) => ({ ...s, alarmMuted: muted }));
    showToast(muted ? "Alarma silenciada" : "Alarma activada");
  }

  async function handleRefresh() {
    if (!isTauriEnv()) return;
    const snap = await triggerRefresh();
    setSnapshot(snap);
    showToast("Sondeo inmediato ejecutado");
  }

  async function handleDeviceMute(item: LiveDeviceState) {
    if (!isTauriEnv()) return;
    const updated: Device = { ...item.device, muted: !item.device.muted };
    const snap = await saveDevice(updated);
    setSnapshot(snap);
  }

  const onlineTotal = snapshot.onlineCount + snapshot.degradedCount;
  const maintTotal = snapshot.maintenanceCount ?? 0;

  const navItems: { id: ViewMode; label: string; badge?: number; icon: typeof LayoutGrid }[] = [
    { id: "live", label: "Equipos en Vivo", badge: snapshot.devices.length, icon: LayoutGrid },
    { id: "diagram", label: "Diagrama de Red", icon: GitBranch },
    { id: "mesh", label: "Clientes LAN & Nube", badge: snapshot.meshClients.length, icon: Share2 },
    { id: "mikrotik", label: "Control MikroTik", icon: Router },
    { id: "logs", label: "Reportes & PDF", icon: FileText },
  ];

  return (
    <div className="flex min-h-screen w-full bg-[#f5f7fa] text-slate-900">
      {/* DESKTOP LEFT SIDEBAR (v3.0 Apple-Craft x Sysvencol — 232px, ALWAYS PINNED) */}
      <aside className="sticky top-0 hidden h-screen w-[232px] shrink-0 flex-col justify-between overflow-hidden bg-slate-900 px-4 py-4 text-white md:flex">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-0.5">
          {/* Rig & Location Switcher Card */}
          <button
            type="button"
            onClick={() => setShowRigsModal(true)}
            className="w-full rounded-xl border border-slate-700/80 bg-slate-800/80 p-3 text-left transition-colors hover:border-blue-500/60 hover:bg-slate-800 cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <img
                src={logoMonitorRto}
                alt="Monitor RTO"
                className="h-9 w-9 shrink-0 rounded-lg object-contain shadow-sm"
              />
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold uppercase tracking-widest text-blue-400">
                  SYSVENCOL RTO
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-1 text-sm font-bold text-white">
                  <span className="truncate">{snapshot.rigName}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                </div>
              </div>
            </div>
            <div className="mt-1.5 truncate text-[11px] font-medium text-slate-400">
              {snapshot.locationName}
            </div>
          </button>

          {/* 5 Primary Navigation Destinations */}
          <nav className="space-y-1">
            {navItems.map((ni) => {
              const Icon = ni.icon;
              const active = view === ni.id;
              return (
                <button
                  key={ni.id}
                  type="button"
                  onClick={() => setView(ni.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                    active
                      ? "bg-blue-600 font-semibold text-white shadow-sm"
                      : "font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{ni.label}</span>
                  </span>
                  {ni.badge !== undefined && ni.badge > 0 && (
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                        active ? "bg-white/20 text-white" : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {ni.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Quick Controls — ALWAYS PINNED & VISIBLE IN ALL MODULES */}
        <div className="shrink-0 space-y-2 border-t border-slate-800 pt-3">
          <button
            type="button"
            onClick={handleToggleWidget}
            className="flex w-full items-center justify-between rounded-xl border border-slate-700/80 bg-slate-800/70 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <PictureInPicture2 className="h-3.5 w-3.5 text-blue-400" />
              Widget Flotante
            </span>
            <span
              className={`font-mono text-[10px] font-bold ${
                widget.open ? "text-emerald-400" : "text-slate-400"
              }`}
            >
              {widget.open ? "ON" : "OFF"}
            </span>
          </button>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setShowWidgetEditor(true)}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-800/70 px-2.5 py-2 text-[11px] font-semibold text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <Palette className="h-3.5 w-3.5 text-purple-400" />
              Plantilla
            </button>
            <button
              type="button"
              onClick={handleToggleWidgetLock}
              disabled={!widget.open}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-800/70 px-2.5 py-2 text-[11px] font-semibold text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-40 cursor-pointer"
            >
              {widget.locked ? (
                <Lock className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <Unlock className="h-3.5 w-3.5 text-slate-400" />
              )}
              {widget.locked ? "Fijado" : "Fijar"}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowAlertsModal(true)}
            className="flex w-full items-center justify-between rounded-xl bg-slate-800/60 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Bell className="h-3.5 w-3.5 text-sky-400" />
              Alertas & Arranque
            </span>
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleToggleMute}
              title={snapshot.alarmMuted ? "Activar sirena" : "Silenciar sirena"}
              className={`flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl text-[11px] font-semibold cursor-pointer ${
                snapshot.alarmMuted
                  ? "bg-amber-500/20 text-amber-300"
                  : snapshot.alarmActive
                    ? "bg-rose-600 text-white animate-pulse"
                    : "bg-slate-800/60 text-slate-300 hover:bg-slate-800"
              }`}
            >
              {snapshot.alarmMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              {snapshot.alarmMuted ? "Silenc." : "Sirena"}
            </button>
            <button
              type="button"
              onClick={handleRefresh}
              title="Sondear ahora"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-800/60 text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              title="Configuración avanzada"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-800/60 text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <main className="flex min-w-0 flex-1 flex-col pb-20 md:pb-6">
        {/* Compact Mobile Top Header (md:hidden) */}
        <div className="flex items-center justify-between gap-2 bg-slate-900 px-4 py-3 text-white md:hidden">
          <button
            type="button"
            onClick={() => setShowRigsModal(true)}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <img
              src={logoMonitorRto}
              alt="Monitor RTO"
              className="h-8 w-8 shrink-0 rounded-lg object-contain"
            />
            <div>
              <div className="text-sm font-bold">{snapshot.rigName} ▾</div>
              <div className="text-[11px] text-slate-400">
                {snapshot.locationName} · {onlineTotal}/{snapshot.devices.length} en línea
              </div>
            </div>
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowAlertsModal(true)}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-800 text-sky-400"
            >
              <Bell className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (checkEditPin()) setEditingDevice(null);
              }}
              className="inline-flex h-9 items-center gap-1 rounded-xl bg-blue-600 px-3 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              Equipo
            </button>
          </div>
        </div>

        <div className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">
          {view === "live" ? (
            <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
              {/* Center Workspace */}
              <div className="min-w-0 flex-1 space-y-5">
                {/* Clean Top Bar (Only 2 clear actions) */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="text-[22px] font-bold tracking-tight text-slate-900">
                      Equipos en Vivo
                    </h1>
                    <p className="text-xs font-medium text-slate-500">
                      {onlineTotal} en línea · {snapshot.offlineCount} caído(s) · {maintTotal} en
                      mantenimiento · {snapshot.timestamp}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowScannerModal(true)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-transform active:scale-95 cursor-pointer"
                    >
                      <Radar className="h-3.5 w-3.5 text-blue-600" />
                      Escanear /24
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (checkEditPin()) setEditingDevice(null);
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white shadow-sm hover:bg-blue-700 transition-transform active:scale-95 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Nuevo Equipo
                    </button>
                  </div>
                </div>

                {/* 3 Serene KPI Cards */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-2xl border border-slate-200 bg-white p-4">
                    <div className="text-xs font-medium text-slate-500">Disponibilidad 24h</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-emerald-600">
                      {kpiStats.avgSla.toFixed(1)}%
                    </div>
                    <div className="text-[11px] text-slate-400">Objetivo SLA ≥ 99.0%</div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-4">
                    <div className="text-xs font-medium text-slate-500">Latencia Media</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-blue-600">
                      {kpiStats.avgLat !== null ? `${kpiStats.avgLat.toFixed(1)} ms` : "—"}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {snapshot.meshClients.length} cliente(s) LAN conectados
                    </div>
                  </div>
                  <div
                    className={`rounded-2xl border p-4 ${
                      snapshot.offlineCount > 0
                        ? "border-rose-300 bg-rose-50/50"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="text-xs font-medium text-slate-500">Incidentes Activos</div>
                    <div
                      className={`mt-1 font-mono text-2xl font-bold ${
                        snapshot.offlineCount > 0 ? "text-rose-600" : "text-slate-900"
                      }`}
                    >
                      {snapshot.offlineCount > 0
                        ? `${snapshot.offlineCount} Crítico`
                        : "0 Activos"}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {maintTotal > 0 ? `${maintTotal} en mantenimiento` : "Red estable"}
                    </div>
                  </div>
                </div>

                {/* Search + Apple Segmented Control */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Buscar equipo, IP, grupo o protocolo..."
                      className="h-10 w-full rounded-xl border border-slate-300/80 bg-white pr-4 pl-9 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                    />
                  </div>

                  {groups.length > 1 && (
                    <SysSelect
                      value={groupFilter}
                      onValueChange={setGroupFilter}
                      options={groupOptions}
                      className="min-w-[165px]"
                    />
                  )}

                  <div className="inline-flex items-center gap-1 rounded-xl bg-slate-200/75 p-1">
                    {(
                      [
                        { id: "ALL", label: "Todos" },
                        { id: "online", label: `OK (${onlineTotal})` },
                        { id: "offline", label: `Caídos (${snapshot.offlineCount})` },
                        { id: "maintenance", label: `Mant. (${maintTotal})` },
                      ] as const
                    ).map((seg) => (
                      <button
                        key={seg.id}
                        type="button"
                        onClick={() => setStateFilter(seg.id)}
                        className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                          stateFilter === seg.id
                            ? "bg-white text-slate-900 shadow-2xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {seg.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Device Grid */}
                {filteredDevices.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center text-xs font-medium text-slate-500">
                    No hay equipos que coincidan en <strong>{snapshot.rigName}</strong>.
                  </div>
                ) : (
                  <div
                    className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${
                      selectedDevice ? "lg:grid-cols-2 2xl:grid-cols-3" : "lg:grid-cols-3"
                    }`}
                  >
                    {filteredDevices.map((item) => (
                      <DeviceCard
                        key={item.device.id}
                        item={item}
                        selected={selectedDeviceId === item.device.id}
                        onSelect={(d) =>
                          setSelectedDeviceId((prev) =>
                            prev === d.device.id ? null : d.device.id
                          )
                        }
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* NON-BLOCKING RIGHT INSPECTOR PANEL (v3.0 Apple-Craft) */}
              {selectedDevice && (
                <DeviceInspectorPanel
                  item={selectedDevice}
                  onClose={() => setSelectedDeviceId(null)}
                  onEdit={(d) => {
                    if (checkEditPin()) setEditingDevice(d.device);
                  }}
                  onToggleMute={handleDeviceMute}
                  onSnapshotUpdate={setSnapshot}
                  onToast={showToast}
                />
              )}
            </div>
          ) : view === "diagram" ? (
            <NetworkDiagramView
              snapshot={snapshot}
              initialData={settings.diagramData}
              legacyPositions={settings.diagramPositions || {}}
              onSaveData={async (d) => {
                await saveDiagramData(d);
                setSettings((s) => ({ ...s, diagramData: d }));
              }}
              onEditDevice={(d) => {
                if (checkEditPin()) setEditingDevice(d.device);
              }}
            />
          ) : view === "mesh" ? (
            <MeshTursoView
              settings={settings}
              snapshot={snapshot}
              onSnapshotUpdate={setSnapshot}
              onSaveSettings={async (next) => {
                const saved = await saveSettings(next);
                setSettings(saved);
              }}
              onToast={showToast}
            />
          ) : view === "mikrotik" ? (
            <MikrotikView
              settings={settings}
              onSaveSettings={async (next) => {
                const saved = await saveSettings(next);
                setSettings(saved);
              }}
              onToast={showToast}
            />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-[22px] font-bold tracking-tight text-slate-900">
                    Reportes Ejecutivos & Bitácora
                  </h1>
                  <p className="text-xs text-slate-500">
                    Exporta informes PDF Sysvencol (semanal/mensual) o revisa el historial de caídas.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={pdfBusy !== null}
                    onClick={async () => {
                      setPdfBusy("weekly");
                      try {
                        const path = await generateExecutivePdfReport(snapshot, "weekly");
                        showToast(`PDF Semanal guardado: ${path}`);
                      } catch (err) {
                        showToast(String(err));
                      } finally {
                        setPdfBusy(null);
                      }
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    {pdfBusy === "weekly" ? "Generando..." : "PDF Semanal"}
                  </button>
                  <button
                    type="button"
                    disabled={pdfBusy !== null}
                    onClick={async () => {
                      setPdfBusy("monthly");
                      try {
                        const path = await generateExecutivePdfReport(snapshot, "monthly");
                        showToast(`PDF Mensual guardado: ${path}`);
                      } catch (err) {
                        showToast(String(err));
                      } finally {
                        setPdfBusy(null);
                      }
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <FileDown className="h-3.5 w-3.5 text-emerald-400" />
                    {pdfBusy === "monthly" ? "Generando..." : "PDF Mensual"}
                  </button>
                </div>
              </div>

              <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
                <button
                  type="button"
                  onClick={() => setLogsSubTab("outages")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    logsSubTab === "outages"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  Caídas
                </button>
                <button
                  type="button"
                  onClick={() => setLogsSubTab("summary")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    logsSubTab === "summary"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  Resumen Diario
                </button>
              </div>

              <LogsView
                mode={logsSubTab}
                outages={outages}
                summary={summary}
                onRefresh={() => void loadLogs()}
                onExportCsv={async () => {
                  const [caidasPath] = await exportCsvReports();
                  showToast(`CSV exportado en ${caidasPath}`);
                }}
                onOpenFolder={async () => {
                  await openLogsFolder();
                }}
                onUpdateNote={async (id, note) => {
                  await updateOutageNote(id, note);
                  await loadLogs();
                  showToast("Nota guardada");
                }}
              />
            </div>
          )}
        </div>
      </main>

      {/* MOBILE / COMPACT BOTTOM TAB BAR WITH ICONS (md:hidden — Figma v3.0) */}
      <nav className="fixed right-0 bottom-0 left-0 z-40 flex items-center justify-around border-t border-slate-200 bg-white/95 px-2 py-2 backdrop-blur-md md:hidden">
        {(
          [
            { id: "live", label: "Equipos", icon: LayoutGrid },
            { id: "diagram", label: "Diagrama", icon: GitBranch },
            { id: "mikrotik", label: "MikroTik", icon: Router },
            { id: "logs", label: "Reportes", icon: FileText },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = view === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setView(tab.id)}
              className={`flex min-w-[68px] flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-[10.5px] font-semibold cursor-pointer ${
                active ? "bg-blue-50 text-blue-600" : "text-slate-500"
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals */}
      {editingDevice !== undefined && (
        <DeviceModal
          initial={editingDevice}
          activeRigId={snapshot.rigId}
          nextSortOrder={snapshot.devices.length}
          existingGroups={groups}
          existingHosts={snapshot.devices.map((d) => d.device.host)}
          meshClients={snapshot.meshClients}
          onClose={() => setEditingDevice(undefined)}
          onSave={async (dev) => {
            const snap = await saveDevice(dev);
            setSnapshot(snap);
            showToast(`"${dev.name}" guardado`);
          }}
          onDelete={async (id) => {
            const snap = await deleteDevice(id);
            setSnapshot(snap);
            if (selectedDeviceId === id) setSelectedDeviceId(null);
            showToast("Equipo eliminado");
          }}
          onImportLegacy={async (text) => {
            const count = await importLegacyJson(text);
            const snap = await getSnapshot();
            setSnapshot(snap);
            showToast(`${count} equipos importados`);
            return count;
          }}
        />
      )}

      {showWidgetEditor && (
        <WidgetEditorModal
          initial={settings.widgetTemplate || DEFAULT_WIDGET_TEMPLATE}
          widgetWidth={settings.widgetWidth}
          widgetHeight={settings.widgetHeight}
          sampleDevices={snapshot.devices}
          savedPresets={settings.savedWidgetPresets ?? []}
          onSavePresets={async (nextPresets) => {
            const updated: AppSettings = { ...settings, savedWidgetPresets: nextPresets };
            const saved = await saveSettings(updated);
            setSettings(saved);
            showToast("Plantillas guardadas actualizadas");
          }}
          onClose={() => setShowWidgetEditor(false)}
          onSave={async (tpl, w, h) => {
            await setWidgetSize(w, h);
            const snap = await saveWidgetTemplate(tpl);
            setSnapshot(snap);
            setSettings((s) => ({
              ...s,
              widgetTemplate: tpl,
              widgetWidth: w,
              widgetHeight: h,
            }));
            showToast("Plantilla y tamaño del Widget sincronizados");
          }}
        />
      )}

      {showRigsModal && (
        <RigsModal
          locations={locations}
          rigs={rigs}
          activeRigId={snapshot.rigId}
          onClose={() => setShowRigsModal(false)}
          onSaveLocation={async (loc) => {
            const list = await saveLocation(loc);
            setLocations(list);
            const snap = await getSnapshot();
            setSnapshot(snap);
            showToast(`Ubicación "${loc.name}" guardada`);
          }}
          onDeleteLocation={async (id) => {
            const list = await deleteLocation(id);
            setLocations(list);
          }}
          onSaveRig={async (rig) => {
            const list = await saveRig(rig);
            setRigs(list);
            const snap = await getSnapshot();
            setSnapshot(snap);
            showToast(`"${rig.name}" guardado`);
          }}
          onDeleteRig={async (id) => {
            const list = await deleteRig(id);
            setRigs(list);
          }}
          onSelectRig={async (rigId) => {
            const snap = await setActiveRig(rigId);
            setSnapshot(snap);
            setSelectedDeviceId(null);
            setSettings((s) => ({ ...s, activeRigId: rigId }));
            showToast(`Cambiado a ${snap.rigName}`);
          }}
        />
      )}

      {showSettings && (
        <SettingsModal
          settings={settings}
          onClose={() => setShowSettings(false)}
          onSave={async (next) => {
            const saved = await saveSettings(next);
            setSettings(saved);
            showToast("Configuración guardada");
          }}
          onTestWebhook={testWebhook}
        />
      )}

      {showAlertsModal && (
        <AlertsConfigModal
          settings={settings}
          onClose={() => setShowAlertsModal(false)}
          onSaved={setSettings}
          onToast={showToast}
        />
      )}

      {showScannerModal && (
        <NetworkScannerModal
          rigId={snapshot.rigId}
          defaultSubnet={rigs.find((r) => r.id === snapshot.rigId)?.subnet || "192.168.4.0/24"}
          existingCount={snapshot.devices.length}
          onClose={() => setShowScannerModal(false)}
          onAdded={setSnapshot}
          onToast={showToast}
        />
      )}

      {toast && (
        <div className="fixed right-4 bottom-20 z-50 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-bold text-white shadow-xl md:bottom-4">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
