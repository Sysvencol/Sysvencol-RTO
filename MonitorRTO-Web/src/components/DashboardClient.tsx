"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  BellOff,
  ClipboardList,
  Cloud,
  Cpu,
  Eye,
  EyeOff,
  HardDrive,
  History,
  LayoutGrid,
  List,
  Lock,
  LogOut,
  Map as MapIcon,
  MapPin,
  Monitor,
  Network,
  Palette,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  Router,
  Search,
  Server,
  Settings,
  Shield,
  Trash2,
  Unlock,
  Users,
  Volume2,
  VolumeX,
  Wrench,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import { UsersModal } from "./UsersModal";
import { ConfirmDeleteModal } from "./ConfirmDeleteModal";
import { ReportsExport } from "./ReportsExport";
import { CommandsAuditTab } from "./CommandsAuditTab";
import { DiagramReadOnlyView } from "./DiagramReadOnlyView";
import {
  AlertsSettingsModal,
  ClientProfileWebModal,
  DeviceModal,
  LocationModal,
  RigModal,
} from "./ManageModals";
import {
  formatDuration,
  formatRelativeTime,
  type ClientRow,
  type DeviceRow,
  type LocationRow,
  type OverviewPayload,
  type RemoteCommandRow,
  type RigRow,
} from "./types";

function DeviceIcon({ icon }: { icon: string }) {
  switch (icon) {
    case "Server":
      return <Server className="h-4 w-4" />;
    case "Router":
      return <Router className="h-4 w-4" />;
    case "Firewall":
      return <Shield className="h-4 w-4" />;
    case "Cloud":
      return <Cloud className="h-4 w-4" />;
    default:
      return <Monitor className="h-4 w-4" />;
  }
}

function badgeClass(color: string): string {
  switch (color) {
    case "cyan":
      return "bg-cyan-50 text-cyan-700 border-cyan-200";
    case "amber":
      return "bg-amber-50 text-amber-700 border-amber-200";
    case "purple":
      return "bg-purple-50 text-purple-700 border-purple-200";
    case "emerald":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "rose":
      return "bg-rose-50 text-rose-700 border-rose-200";
    default:
      return "bg-blue-50 text-blue-700 border-blue-200";
  }
}

function playAlertBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
  } catch {
    // ignore audio restrictions
  }
}

export function DashboardClient({ user }: { user: SessionUser }) {
  const router = useRouter();
  const canOperate = user.role === "operator" || user.role === "admin";
  const isAdmin = user.role === "admin";

  const [data, setData] = useState<OverviewPayload | null>(null);
  const [commands, setCommands] = useState<RemoteCommandRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingCmds, setLoadingCmds] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  // Navigation & Filters
  const [selectedLoc, setSelectedLoc] = useState<string>("ALL");
  const [selectedRig, setSelectedRig] = useState<string>("ALL");
  const [tab, setTab] = useState<"live" | "clients" | "outages" | "diagram" | "audit">("live");
  const [searchQuery, setSearchQuery] = useState("");
  const [stateFilter, setStateFilter] = useState<"ALL" | "online" | "degraded" | "offline" | "maintenance">("ALL");
  const [groupFilter, setGroupFilter] = useState<string>("ALL");
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");

  // Browser alerts
  const [browserAlerts, setBrowserAlerts] = useState(false);
  const prevOfflineIdsRef = useRef<Set<string>>(new Set());
  const firstLoadRef = useRef(true);

  // Modals
  const [showUsers, setShowUsers] = useState(false);
  const [showAlertsModal, setShowAlertsModal] = useState(false);
  const [locModal, setLocModal] = useState<{ open: boolean; initial?: LocationRow | null }>({ open: false });
  const [rigModal, setRigModal] = useState<{ open: boolean; initial?: RigRow | null }>({ open: false });
  const [devModal, setDevModal] = useState<{ open: boolean; initial?: DeviceRow | null }>({ open: false });
  const [clientProfileModal, setClientProfileModal] = useState<ClientRow | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<{
    title: string;
    targetName: string;
    description: string;
    confirmLabel?: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [deletingAction, setDeletingAction] = useState(false);

  const showToast = useCallback((text: string, ok = true) => {
    setToast({ ok, text });
    window.setTimeout(() => setToast(null), 4000);
  }, []);

  const fetchOverview = useCallback(async () => {
    try {
      const res = await fetch("/api/overview", { cache: "no-store" });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (res.ok) {
        const json: OverviewPayload = await res.json();
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  }, [router]);

  const fetchCommands = useCallback(async () => {
    setLoadingCmds(true);
    try {
      const qs = selectedRig !== "ALL" ? `?rigId=${encodeURIComponent(selectedRig)}` : "";
      const res = await fetch(`/api/commands${qs}`, { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        setCommands(json.commands ?? []);
      }
    } finally {
      setLoadingCmds(false);
    }
  }, [selectedRig]);

  useEffect(() => {
    void fetchOverview();
    const timer = window.setInterval(() => void fetchOverview(), 8_000);
    return () => window.clearInterval(timer);
  }, [fetchOverview]);

  useEffect(() => {
    if (tab === "audit") {
      void fetchCommands();
      const t = window.setInterval(() => void fetchCommands(), 6_000);
      return () => window.clearInterval(t);
    }
  }, [tab, fetchCommands]);

  const sendCommand = useCallback(
    async (rigId: string, action: string, payload: Record<string, unknown>): Promise<boolean> => {
      try {
        const res = await fetch("/api/commands", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rigId, action, payload }),
        });
        const json = await res.json();
        if (!res.ok) {
          showToast(json.error || "Error enviando comando", false);
          return false;
        }
        showToast(json.message || "Comando encolado correctamente", true);
        void fetchOverview();
        if (tab === "audit") void fetchCommands();
        return true;
      } catch (err) {
        showToast(`Error de red: ${String(err)}`, false);
        return false;
      }
    },
    [fetchCommands, fetchOverview, showToast, tab]
  );

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const visibleRigs = useMemo(() => {
    if (!data) return [];
    return data.rigs.filter((r) => selectedLoc === "ALL" || r.locationId === selectedLoc);
  }, [data, selectedLoc]);

  const activeRigIds = useMemo(() => {
    if (selectedRig !== "ALL") return new Set([selectedRig]);
    return new Set(visibleRigs.map((r) => r.id));
  }, [visibleRigs, selectedRig]);

  const rigScopedDevices = useMemo(() => {
    if (!data) return [];
    return data.devices.filter((d) => activeRigIds.has(d.rigId));
  }, [data, activeRigIds]);

  const availableGroups = useMemo(() => {
    const set = new Set<string>();
    for (const d of rigScopedDevices) {
      if (d.groupName) set.add(d.groupName);
    }
    return Array.from(set).sort();
  }, [rigScopedDevices]);

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rigScopedDevices.filter((d) => {
      if (stateFilter !== "ALL" && d.state !== stateFilter) return false;
      if (groupFilter !== "ALL" && d.groupName !== groupFilter) return false;
      if (q) {
        const hay = `${d.name} ${d.host} ${d.groupName} ${d.badge} ${(d.extraHosts ?? []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rigScopedDevices, stateFilter, groupFilter, searchQuery]);

  const filteredClients = useMemo(() => {
    if (!data) return [];
    return data.clients
      .filter((c) => activeRigIds.has(c.rigId))
      .sort((a, b) => Number(Boolean(b.isOnline)) - Number(Boolean(a.isOnline)) || a.hostname.localeCompare(b.hostname));
  }, [data, activeRigIds]);

  const filteredOutages = useMemo(() => {
    if (!data) return [];
    return data.outages.filter((o) => activeRigIds.has(o.rigId));
  }, [data, activeRigIds]);

  const activeMonitors = useMemo(() => {
    if (!data?.monitors) return [];
    return data.monitors.filter((m) => activeRigIds.has(m.rigId));
  }, [data, activeRigIds]);

  const onlineCount = rigScopedDevices.filter((d) => d.state === "online" || d.state === "degraded").length;
  const offlineCount = rigScopedDevices.filter((d) => d.state === "offline").length;
  const onlineClientsCount = filteredClients.filter((c) => c.isOnline).length;

  // Browser tab badge + optional desktop notification/sound on newly offline devices
  useEffect(() => {
    document.title =
      offlineCount > 0 ? `🔴 (${offlineCount}) Monitor RTO — Sysvencol` : "Monitor RTO — Sysvencol";

    const currentOffline = new Set(
      rigScopedDevices.filter((d) => d.state === "offline").map((d) => d.id)
    );
    if (firstLoadRef.current) {
      firstLoadRef.current = false;
      prevOfflineIdsRef.current = currentOffline;
      return;
    }

    const newlyDown = rigScopedDevices.filter(
      (d) => d.state === "offline" && !prevOfflineIdsRef.current.has(d.id)
    );
    prevOfflineIdsRef.current = currentOffline;

    if (browserAlerts && newlyDown.length > 0) {
      playAlertBeep();
      if ("Notification" in window && Notification.permission === "granted") {
        const names = newlyDown.map((d) => `${d.name} (${d.host})`).join(", ");
        new Notification("Sysvencol RTO — Equipo Caído", { body: names });
      }
    }
  }, [rigScopedDevices, offlineCount, browserAlerts]);

  async function toggleBrowserAlerts() {
    if (!browserAlerts && "Notification" in window && Notification.permission === "default") {
      await Notification.requestPermission();
    }
    setBrowserAlerts((v) => !v);
  }

  const targetRigForCommand =
    selectedRig !== "ALL" ? selectedRig : visibleRigs[0]?.id ?? "*";
  const primaryMonitor = activeMonitors[0] ?? null;
  const diagramRigId = selectedRig !== "ALL" ? selectedRig : visibleRigs[0]?.id ?? "";
  const diagramRigName = data?.rigs.find((r) => r.id === diagramRigId)?.name ?? "Taladro";
  const scopeLabel =
    selectedRig !== "ALL"
      ? diagramRigName
      : selectedLoc !== "ALL"
        ? data?.locations.find((l) => l.id === selectedLoc)?.name ?? "Ubicación"
        : "Todas las ubicaciones";

  return (
    <div className="min-h-screen bg-[#fcfdfe] p-3 sm:p-5">
      <div className="mx-auto max-w-7xl space-y-4">
        {/* Sysvencol Dark Slate Header */}
        <header className="relative flex flex-col justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-4 text-white shadow-md shadow-slate-950/10 sm:flex-row sm:items-center sm:p-5">
          <div className="pointer-events-none absolute top-0 right-0 h-full w-80 overflow-hidden rounded-2xl bg-gradient-to-l from-blue-600/20 via-[#243F60]/20 to-transparent" />

          <div className="relative z-10 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-blue-400/25 bg-blue-500/15 px-2.5 py-0.5">
                <Radio className="h-2.5 w-2.5 text-emerald-400 animate-pulse" />
                <span className="text-[9px] font-black uppercase tracking-widest text-blue-300">
                  Sysvencol · RTO Cloud
                </span>
              </div>
              {primaryMonitor && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                    primaryMonitor.isOnline
                      ? "border-emerald-400/30 bg-emerald-500/15 text-emerald-300"
                      : "border-rose-400/30 bg-rose-500/15 text-rose-300"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      primaryMonitor.isOnline ? "bg-emerald-400" : "bg-rose-400"
                    }`}
                  />
                  Monitor {primaryMonitor.hostname} ({primaryMonitor.isOnline ? "Online" : "Offline"} ·{" "}
                  {formatRelativeTime(primaryMonitor.lastSyncAt)} · v{primaryMonitor.appVersion})
                </span>
              )}
            </div>

            <h1 className="text-lg font-black italic tracking-tight">
              Monitor RTO Multi-Taladro
            </h1>
            <p className="text-[11px] font-medium text-slate-400">
              {user.name} (<span className="uppercase">{user.role}</span>) ·{" "}
              <span className="font-mono text-emerald-400">{onlineCount}</span>/{rigScopedDevices.length} en línea
              {offlineCount > 0 && (
                <strong className="ml-2 text-rose-400">· {offlineCount} caído(s)</strong>
              )}
            </p>
          </div>

          <div className="relative z-10 flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void toggleBrowserAlerts()}
              title={browserAlerts ? "Desactivar alertas del navegador" : "Activar alertas sonoras/escritorio"}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[11px] font-bold cursor-pointer ${
                browserAlerts
                  ? "border-amber-400/40 bg-amber-500/20 text-amber-200"
                  : "border-slate-700 bg-slate-800/80 text-slate-300 hover:bg-slate-800"
              }`}
            >
              {browserAlerts ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
              Alertas Web
            </button>

            {canOperate && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    void sendCommand(targetRigForCommand, "set_alarm_muted", {
                      muted: !(primaryMonitor?.alarmMuted ?? false),
                    })
                  }
                  title="Silenciar o activar la alarma sonora del Monitor en campo"
                  className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[11px] font-bold cursor-pointer ${
                    primaryMonitor?.alarmMuted
                      ? "border-rose-400/40 bg-rose-500/20 text-rose-200"
                      : "border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-800"
                  }`}
                >
                  {primaryMonitor?.alarmMuted ? (
                    <VolumeX className="h-3.5 w-3.5" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                  )}
                  {primaryMonitor?.alarmMuted ? "Alarma Silenciada" : "Silenciar Alarma"}
                </button>
                <button
                  type="button"
                  onClick={() => void sendCommand(targetRigForCommand, "force_sync", {})}
                  title="Solicitar al Monitor refrescar equipos y sincronizar ahora"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 text-[11px] font-bold text-slate-200 hover:bg-slate-800 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 text-cyan-400 ${loading ? "animate-spin" : ""}`} />
                  Forzar Sync
                </button>
              </>
            )}

            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => setShowAlertsModal(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 text-[11px] font-bold text-slate-200 hover:bg-slate-800 cursor-pointer"
                >
                  <Settings className="h-3.5 w-3.5 text-amber-400" />
                  Alertas Monitor
                </button>
                <button
                  type="button"
                  onClick={() => setShowUsers(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 text-[11px] font-bold text-slate-200 hover:bg-slate-800 cursor-pointer"
                >
                  <Users className="h-3.5 w-3.5 text-blue-400" />
                  Usuarios
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 text-[11px] font-bold text-slate-300 hover:border-rose-500/50 hover:text-rose-300 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Salir
            </button>
          </div>
        </header>

        {/* Toast Notification */}
        {toast && (
          <div
            className={`rounded-2xl border px-4 py-2.5 text-xs font-bold shadow-sm ${
              toast.ok
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
          >
            {toast.text}
          </div>
        )}

        {/* Demo Mode Banner if Turso not yet configured */}
        {data && !data.tursoConfigured && (
          <div className="flex items-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-800">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              <strong>Modo Vista Previa:</strong> Configura{" "}
              <code className="rounded bg-amber-100 px-1 font-mono">TURSO_DATABASE_URL</code> y{" "}
              <code className="rounded bg-amber-100 px-1 font-mono">TURSO_AUTH_TOKEN</code> en Vercel para operar en vivo.
            </span>
          </div>
        )}

        {/* Level 1 & Level 2 Selectors: Ubicación -> Taladro/Sede + Admin CRUD */}
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-slate-400">
              <MapPin className="h-3.5 w-3.5 text-blue-600" />
              Ubicación:
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedLoc("ALL");
                setSelectedRig("ALL");
              }}
              className={`rounded-xl px-3 py-1.5 text-[11px] font-bold transition-all cursor-pointer ${
                selectedLoc === "ALL"
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              Todas
            </button>
            {(data?.locations ?? []).map((loc) => (
              <div key={loc.id} className="inline-flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedLoc(loc.id);
                    setSelectedRig("ALL");
                  }}
                  className={`rounded-xl px-3 py-1.5 text-[11px] font-bold transition-all cursor-pointer ${
                    selectedLoc === loc.id
                      ? "bg-blue-600 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {loc.name}
                </button>
                {isAdmin && selectedLoc === loc.id && (
                  <button
                    type="button"
                    title="Eliminar ubicación en la nube y en los Monitores"
                    onClick={() =>
                      setDeleteDialog({
                        title: "Eliminar Ubicación",
                        targetName: loc.name,
                        description:
                          "Esta acción eliminará la ubicación y propagará el borrado en Turso y en todos los Monitores conectados.",
                        onConfirm: async () => {
                          await sendCommand("*", "delete_location", { id: loc.id });
                          setSelectedLoc("ALL");
                          setSelectedRig("ALL");
                        },
                      })
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
            {isAdmin && (
              <button
                type="button"
                onClick={() => setLocModal({ open: true, initial: null })}
                className="inline-flex h-7 items-center gap-1 rounded-xl border border-dashed border-blue-300 bg-blue-50/50 px-2.5 text-[10px] font-bold text-blue-700 hover:bg-blue-50 cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                Ubicación
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedRig("ALL")}
              className={`rounded-xl border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                selectedRig === "ALL"
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              Todos los Taladros ({visibleRigs.length})
            </button>
            {visibleRigs.map((rig) => (
              <div key={rig.id} className="inline-flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedRig(rig.id)}
                  className={`rounded-xl border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                    selectedRig === rig.id
                      ? "border-blue-600 bg-blue-50 text-blue-700"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {rig.name}
                </button>
                {isAdmin && selectedRig === rig.id && (
                  <button
                    type="button"
                    title="Eliminar taladro"
                    onClick={() =>
                      setDeleteDialog({
                        title: "Eliminar Taladro / Sede",
                        targetName: rig.name,
                        description:
                          "Se eliminará el taladro/sede junto con sus equipos sincronizados en la nube y en los Monitores.",
                        onConfirm: async () => {
                          await sendCommand("*", "delete_rig", { id: rig.id });
                          setSelectedRig("ALL");
                        },
                      })
                    }
                    className="flex h-6 w-6 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
            {isAdmin && (
              <button
                type="button"
                onClick={() => setRigModal({ open: true, initial: null })}
                className="inline-flex h-7 items-center gap-1 rounded-xl border border-dashed border-emerald-300 bg-emerald-50/50 px-2.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-50 cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                Taladro
              </button>
            )}
          </div>
        </div>

        {/* View Tabs + Export Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-2xl border border-slate-200/80 bg-white p-1 shadow-2xs">
            <button
              type="button"
              onClick={() => setTab("live")}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-[11px] font-bold cursor-pointer ${
                tab === "live" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              Equipos ({rigScopedDevices.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("clients")}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-[11px] font-bold cursor-pointer ${
                tab === "clients" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              <Network className="h-3.5 w-3.5" />
              Clientes LAN ({onlineClientsCount}/{filteredClients.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("outages")}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-[11px] font-bold cursor-pointer ${
                tab === "outages" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              <History className="h-3.5 w-3.5" />
              Caídas ({filteredOutages.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("diagram")}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-[11px] font-bold cursor-pointer ${
                tab === "diagram" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" />
              Diagrama
            </button>
            <button
              type="button"
              onClick={() => setTab("audit")}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-[11px] font-bold cursor-pointer ${
                tab === "audit" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              Auditoría
            </button>
          </div>

          <ReportsExport
            scopeLabel={scopeLabel}
            rigs={data?.rigs ?? []}
            devices={filteredDevices}
            outages={filteredOutages}
          />
        </div>

        {/* Content */}
        {tab === "live" ? (
          <div className="space-y-3">
            {/* Search, State/Group Filters, View Mode & Add Device */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-2xs">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                <div className="relative flex-1 min-w-[180px] max-w-xs">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar equipo, IP, grupo..."
                    className="h-8 w-full rounded-xl border border-slate-200 bg-slate-50 pr-3 pl-8 text-xs font-semibold text-slate-800 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <select
                  value={stateFilter}
                  onChange={(e) =>
                    setStateFilter(
                      e.target.value as "ALL" | "online" | "degraded" | "offline" | "maintenance"
                    )
                  }
                  className="h-8 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-bold text-slate-700"
                >
                  <option value="ALL">Todos los estados</option>
                  <option value="online">Online</option>
                  <option value="degraded">Degradado</option>
                  <option value="offline">Caído</option>
                  <option value="maintenance">Mantenimiento</option>
                </select>

                <select
                  value={groupFilter}
                  onChange={(e) => setGroupFilter(e.target.value)}
                  className="h-8 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-bold text-slate-700"
                >
                  <option value="ALL">Todos los grupos</option>
                  {availableGroups.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode("cards")}
                    className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer ${
                      viewMode === "cards" ? "bg-slate-900 text-white" : "text-slate-500"
                    }`}
                    title="Vista Tarjetas"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("table")}
                    className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer ${
                      viewMode === "table" ? "bg-slate-900 text-white" : "text-slate-500"
                    }`}
                    title="Vista Tabla Compacta"
                  >
                    <List className="h-3.5 w-3.5" />
                  </button>
                </div>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setDevModal({ open: true, initial: null })}
                    className="inline-flex h-8 items-center gap-1 rounded-xl bg-blue-600 px-3 text-[11px] font-bold text-white hover:bg-blue-700 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Equipo
                  </button>
                )}
              </div>
            </div>

            {viewMode === "cards" ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {filteredDevices.map((dev) => {
                  const isOff = dev.state === "offline";
                  const isDeg = dev.state === "degraded";
                  const isMaint = dev.state === "maintenance" || Boolean(dev.maintenanceUntil);
                  const rigName = data?.rigs.find((r) => r.id === dev.rigId)?.name ?? "";
                  return (
                    <div
                      key={dev.id}
                      className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 shadow-2xs ${
                        isOff
                          ? "border-rose-300 bg-rose-50/50"
                          : isDeg
                            ? "border-amber-300 bg-amber-50/40"
                            : isMaint
                              ? "border-slate-300 bg-slate-100/70"
                              : "border-slate-200/80 bg-white"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-3">
                          <div
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                              isOff
                                ? "bg-rose-100 text-rose-700"
                                : isDeg
                                  ? "bg-amber-100 text-amber-700"
                                  : isMaint
                                    ? "bg-slate-200 text-slate-600"
                                    : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            <DeviceIcon icon={dev.icon} />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <h3 className="truncate text-xs font-black text-slate-900">
                                {dev.name}
                              </h3>
                              {dev.badge.trim() && (
                                <span
                                  className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-black uppercase ${badgeClass(
                                    dev.badgeColor
                                  )}`}
                                >
                                  {dev.badge}
                                </span>
                              )}
                            </div>
                            <p className="truncate font-mono text-[11px] text-slate-500">
                              {dev.host} · <span className="font-sans">{rigName}</span>
                            </p>
                          </div>
                        </div>

                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                            isOff
                              ? "bg-rose-500 animate-pulse"
                              : isDeg
                                ? "bg-amber-500"
                                : isMaint
                                  ? "bg-slate-400"
                                  : "bg-emerald-500"
                          }`}
                        />
                      </div>

                      <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 font-mono tabular-nums">
                        {isMaint ? (
                          <span className="text-[11px] font-black text-slate-600">Mantenimiento</span>
                        ) : isOff ? (
                          <span className="text-xs font-black text-rose-600">Sin respuesta</span>
                        ) : dev.latencyMs !== null ? (
                          <span className="text-sm font-black text-slate-900">
                            {dev.latencyMs.toFixed(dev.latencyMs < 10 ? 1 : 0)}{" "}
                            <span className="text-[10px] font-bold text-slate-400">ms</span>
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}

                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-bold text-slate-500">
                            SLA {dev.uptimePct.toFixed(1)}%
                          </span>
                          {canOperate && (
                            <button
                              type="button"
                              title={isMaint ? "Salir de mantenimiento" : "Poner en mantenimiento"}
                              onClick={() =>
                                void sendCommand(dev.rigId, "set_maintenance", {
                                  deviceId: dev.id,
                                  enabled: !isMaint,
                                  reason: "Mantenimiento desde Portal Web",
                                })
                              }
                              className={`flex h-6 w-6 items-center justify-center rounded-lg border cursor-pointer ${
                                isMaint
                                  ? "border-amber-300 bg-amber-100 text-amber-800"
                                  : "border-slate-200 bg-white text-slate-500 hover:text-slate-900"
                              }`}
                            >
                              <Wrench className="h-3 w-3" />
                            </button>
                          )}
                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                title="Editar equipo"
                                onClick={() => setDevModal({ open: true, initial: dev })}
                                className="flex h-6 w-6 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-blue-600 cursor-pointer"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                title="Eliminar equipo"
                                onClick={() =>
                                  setDeleteDialog({
                                    title: "Eliminar Equipo",
                                    targetName: `${dev.name} (${dev.host})`,
                                    description:
                                      "El equipo dejará de monitorearse y se eliminará tanto del portal web como del Monitor en campo.",
                                    onConfirm: async () => {
                                      await sendCommand(dev.rigId, "delete_device", { id: dev.id });
                                    },
                                  })
                                }
                                className="flex h-6 w-6 items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-500 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-500">
                        <th className="px-4 py-2.5">Equipo</th>
                        <th className="px-4 py-2.5">IP</th>
                        <th className="px-4 py-2.5">Grupo</th>
                        <th className="px-4 py-2.5">Estado</th>
                        <th className="px-4 py-2.5">Latencia</th>
                        <th className="px-4 py-2.5">SLA</th>
                        {canOperate && <th className="px-4 py-2.5 text-right">Acciones</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredDevices.map((dev) => {
                        const isMaint = dev.state === "maintenance" || Boolean(dev.maintenanceUntil);
                        return (
                          <tr key={dev.id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-2 font-bold text-slate-900">{dev.name}</td>
                            <td className="px-4 py-2 font-mono text-[11px] text-slate-600">{dev.host}</td>
                            <td className="px-4 py-2 text-slate-600">{dev.groupName}</td>
                            <td className="px-4 py-2">
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[9px] font-black uppercase ${
                                  dev.state === "offline"
                                    ? "border-rose-200 bg-rose-50 text-rose-700"
                                    : dev.state === "degraded"
                                      ? "border-amber-200 bg-amber-50 text-amber-700"
                                      : isMaint
                                        ? "border-slate-300 bg-slate-100 text-slate-600"
                                        : "border-emerald-200 bg-emerald-50 text-emerald-700"
                                }`}
                              >
                                {dev.state}
                              </span>
                            </td>
                            <td className="px-4 py-2 font-mono text-slate-700">
                              {dev.latencyMs !== null ? `${dev.latencyMs.toFixed(1)} ms` : "—"}
                            </td>
                            <td className="px-4 py-2 font-mono font-bold text-slate-600">
                              {dev.uptimePct.toFixed(1)}%
                            </td>
                            {canOperate && (
                              <td className="px-4 py-2 text-right">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void sendCommand(dev.rigId, "set_maintenance", {
                                        deviceId: dev.id,
                                        enabled: !isMaint,
                                      })
                                    }
                                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                                  >
                                    {isMaint ? "Fin Mant." : "Mant."}
                                  </button>
                                  {isAdmin && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => setDevModal({ open: true, initial: dev })}
                                        className="rounded-lg border border-slate-200 bg-white p-1 text-slate-600 hover:text-blue-600 cursor-pointer"
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setDeleteDialog({
                                            title: "Eliminar Equipo",
                                            targetName: `${dev.name} (${dev.host})`,
                                            description:
                                              "El equipo dejará de monitorearse y se eliminará tanto del portal web como del Monitor en campo.",
                                            onConfirm: async () => {
                                              await sendCommand(dev.rigId, "delete_device", { id: dev.id });
                                            },
                                          })
                                        }
                                        className="rounded-lg border border-rose-200 bg-white p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : tab === "clients" ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {filteredClients.length === 0 ? (
              <div className="col-span-full rounded-2xl border border-dashed border-slate-300 bg-white py-12 text-center text-xs text-slate-400">
                Sin nodos Cliente LAN sincronizados en este taladro.
              </div>
            ) : (
              filteredClients.map((c) => {
                const isOnline = Boolean(c.isOnline);
                return (
                  <div
                    key={c.nodeId}
                    className={`space-y-2.5 rounded-2xl border p-4 shadow-2xs ${
                      isOnline
                        ? "border-slate-200/80 bg-white"
                        : "border-slate-200/70 bg-slate-100/70 opacity-80"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-black text-slate-900">
                            {c.hostname}
                          </span>
                          <span
                            className={`rounded-full border px-1.5 py-0.5 text-[9px] font-black uppercase ${
                              isOnline
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border-slate-300 bg-white text-slate-500"
                            }`}
                          >
                            {isOnline ? "Online" : `Offline · ${formatRelativeTime(c.lastSeenAt)}`}
                          </span>
                          {c.isRelay && (
                            <span className="rounded-full border border-purple-200 bg-purple-50 px-1.5 py-0.5 text-[9px] font-black uppercase text-purple-700">
                              Puente
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[9px] text-slate-400">{c.nodeId}</div>
                      </div>
                      <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 font-mono text-[10px] font-bold text-blue-700">
                        {c.hops === 0 ? "Directo" : `${c.hops} salto(s)`}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 font-mono text-[11px] text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Cpu className="h-3.5 w-3.5 text-blue-500" />
                        CPU {c.cpuPct.toFixed(0)}%
                      </span>
                      <span>RAM {c.ramPct.toFixed(0)}%</span>
                      <span className="inline-flex items-center gap-1">
                        <HardDrive className="h-3.5 w-3.5 text-slate-400" />
                        Disco {c.diskPct.toFixed(0)}%
                      </span>
                    </div>

                    <div className="text-[10px] text-slate-500">
                      <div className="font-mono">{c.ips}</div>
                      <div className="mt-0.5 font-semibold text-blue-700">Ruta: {c.route}</div>
                    </div>

                    {canOperate && (
                      <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2">
                        {isOnline ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void sendCommand(c.rigId, "client_widget_command", {
                                  nodeId: c.nodeId,
                                  displayName: c.hostname,
                                  remoteOpen: !(c.widgetOpen ?? true),
                                })
                              }
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[10px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              {c.widgetOpen ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                              {c.widgetOpen ? "Ocultar Widget" : "Mostrar Widget"}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void sendCommand(c.rigId, "client_widget_command", {
                                  nodeId: c.nodeId,
                                  displayName: c.hostname,
                                  remoteLocked: !(c.widgetLocked ?? false),
                                })
                              }
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[10px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              {c.widgetLocked ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                              {c.widgetLocked ? "Desbloquear" : "Fijar"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setClientProfileModal(c)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-purple-200 bg-purple-50 px-2 text-[10px] font-bold text-purple-700 hover:bg-purple-100 cursor-pointer"
                            >
                              <Palette className="h-3 w-3" />
                              Perfil
                            </button>
                            <button
                              type="button"
                              title="Eliminar cliente de la nube"
                              onClick={() =>
                                setDeleteDialog({
                                  title: "Quitar Cliente LAN",
                                  targetName: `${c.hostname} (${c.nodeId})`,
                                  description:
                                    "Se eliminará este cliente de la lista en la nube y del historial local del Monitor.",
                                  confirmLabel: "Sí, quitar",
                                  onConfirm: async () => {
                                    await sendCommand(c.rigId, "forget_client", { nodeId: c.nodeId });
                                  },
                                })
                              }
                              className="ml-auto flex h-7 w-7 items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-500 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteDialog({
                                title: "Quitar Cliente Desconectado",
                                targetName: `${c.hostname} (${c.nodeId})`,
                                description:
                                  "Se eliminará este registro desconectado de la nube y del Monitor.",
                                confirmLabel: "Sí, quitar",
                                onConfirm: async () => {
                                  await sendCommand(c.rigId, "forget_client", { nodeId: c.nodeId });
                                },
                              })
                            }
                            className="inline-flex h-7 items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 text-[10px] font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                            Quitar de la lista
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        ) : tab === "outages" ? (
          <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-500">
                    <th className="px-4 py-3">Equipo / IP</th>
                    <th className="px-4 py-3">Inicio</th>
                    <th className="px-4 py-3">Duración</th>
                    <th className="px-4 py-3">Estado</th>
                    <th className="px-4 py-3">Observaciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOutages.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                        Sin caídas registradas.
                      </td>
                    </tr>
                  ) : (
                    filteredOutages.map((o) => (
                      <tr key={o.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5">
                          <div className="font-bold text-slate-900">{o.deviceName}</div>
                          <div className="font-mono text-[10px] text-slate-500">{o.host}</div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-slate-600">
                          {new Date(o.startedAt).toLocaleString("es-VE")}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono font-bold text-slate-800">
                          {formatDuration(o.durationSec)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[9px] font-black uppercase ${
                              o.status === "active"
                                ? "border-rose-200 bg-rose-50 text-rose-700"
                                : "border-emerald-200 bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {o.status}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-500">{o.notes || "—"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : tab === "diagram" ? (
          <DiagramReadOnlyView
            rigName={diagramRigName}
            entry={diagramRigId ? data?.diagrams?.[diagramRigId] ?? null : null}
            devices={data?.devices.filter((d) => d.rigId === diagramRigId) ?? []}
          />
        ) : (
          <CommandsAuditTab
            commands={commands}
            rigs={data?.rigs ?? []}
            loading={loadingCmds}
            onRefresh={() => void fetchCommands()}
          />
        )}
      </div>

      {showUsers && <UsersModal onClose={() => setShowUsers(false)} />}
      {showAlertsModal && (
        <AlertsSettingsModal
          rigs={data?.rigs ?? []}
          defaultRigId={selectedRig}
          onSend={sendCommand}
          onClose={() => setShowAlertsModal(false)}
        />
      )}
      {locModal.open && (
        <LocationModal
          rigId={targetRigForCommand}
          initial={locModal.initial}
          onSend={sendCommand}
          onClose={() => setLocModal({ open: false })}
        />
      )}
      {rigModal.open && (
        <RigModal
          targetRigId={targetRigForCommand}
          locations={data?.locations ?? []}
          initial={rigModal.initial}
          onSend={sendCommand}
          onClose={() => setRigModal({ open: false })}
        />
      )}
      {devModal.open && (
        <DeviceModal
          rigs={data?.rigs ?? []}
          defaultRigId={targetRigForCommand === "*" ? data?.rigs[0]?.id ?? "" : targetRigForCommand}
          initial={devModal.initial}
          onSend={sendCommand}
          onClose={() => setDevModal({ open: false })}
        />
      )}
      {clientProfileModal && (
        <ClientProfileWebModal
          client={clientProfileModal}
          devices={data?.devices ?? []}
          onSend={sendCommand}
          onClose={() => setClientProfileModal(null)}
        />
      )}
      {deleteDialog && (
        <ConfirmDeleteModal
          title={deleteDialog.title}
          targetName={deleteDialog.targetName}
          description={deleteDialog.description}
          confirmLabel={deleteDialog.confirmLabel}
          loading={deletingAction}
          onCancel={() => setDeleteDialog(null)}
          onConfirm={async () => {
            setDeletingAction(true);
            try {
              await deleteDialog.onConfirm();
              setDeleteDialog(null);
            } finally {
              setDeletingAction(false);
            }
          }}
        />
      )}
    </div>
  );
}
