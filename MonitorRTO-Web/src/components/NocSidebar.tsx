"use client";

import {
  ClipboardList,
  History,
  LogOut,
  Map as MapIcon,
  Network,
  Plus,
  Radio,
  RefreshCw,
  Settings,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import {
  formatRelativeTime,
  type LocationRow,
  type MonitorNodeRow,
  type RigRow,
} from "./types";

export type DashboardTab = "live" | "clients" | "diagram" | "outages" | "audit";

interface NocSidebarProps {
  user: SessionUser;
  canOperate: boolean;
  isAdmin: boolean;
  openMobile: boolean;
  onCloseMobile: () => void;
  locations: LocationRow[];
  visibleRigs: RigRow[];
  selectedLoc: string;
  selectedRig: string;
  onSelectLoc: (id: string) => void;
  onSelectRig: (id: string) => void;
  onAddLocation: () => void;
  onDeleteSelectedLocation: (loc: LocationRow) => void;
  onAddRig: () => void;
  onDeleteSelectedRig: (rig: RigRow) => void;
  tab: DashboardTab;
  onSelectTab: (tab: DashboardTab) => void;
  counts: {
    devices: number;
    onlineClients: number;
    totalClients: number;
    outages: number;
  };
  primaryMonitor: MonitorNodeRow | null;
  loading: boolean;
  onToggleAlarm: () => void;
  onForceSync: () => void;
  onOpenAlertsModal: () => void;
  onOpenUsersModal: () => void;
  onLogout: () => void;
}

export function NocSidebar({
  user,
  canOperate,
  isAdmin,
  openMobile,
  onCloseMobile,
  locations,
  visibleRigs,
  selectedLoc,
  selectedRig,
  onSelectLoc,
  onSelectRig,
  onAddLocation,
  onDeleteSelectedLocation,
  onAddRig,
  onDeleteSelectedRig,
  tab,
  onSelectTab,
  counts,
  primaryMonitor,
  loading,
  onToggleAlarm,
  onForceSync,
  onOpenAlertsModal,
  onOpenUsersModal,
  onLogout,
}: NocSidebarProps) {
  const initials = user.name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");

  const activeLocObj = locations.find((l) => l.id === selectedLoc) ?? null;
  const activeRigObj = visibleRigs.find((r) => r.id === selectedRig) ?? null;

  const navItems: Array<{
    key: DashboardTab;
    label: string;
    badge: string;
    icon: React.ReactNode;
  }> = [
    {
      key: "live",
      label: "Equipos en Vivo",
      badge: String(counts.devices),
      icon: <Radio className="h-4 w-4" />,
    },
    {
      key: "clients",
      label: "Clientes LAN",
      badge: `${counts.onlineClients}/${counts.totalClients}`,
      icon: <Network className="h-4 w-4" />,
    },
    {
      key: "diagram",
      label: "Diagrama de Red",
      badge: "LIVE",
      icon: <MapIcon className="h-4 w-4" />,
    },
    {
      key: "outages",
      label: "Caídas & SLA",
      badge: String(counts.outages),
      icon: <History className="h-4 w-4" />,
    },
    {
      key: "audit",
      label: "Auditoría Remota",
      badge: "LOG",
      icon: <ClipboardList className="h-4 w-4" />,
    },
  ];

  const content = (
    <aside className="flex h-full w-64 shrink-0 flex-col gap-5 border-r border-slate-800/80 bg-[#0b1120] px-4 py-5 text-slate-100">
      {/* Brand Lockup */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-lg shadow-blue-600/30">
            <Radio className="h-4.5 w-4.5" />
          </div>
          <div>
            <div className="text-sm font-black italic tracking-tight text-white">
              MONITOR RTO
            </div>
            <div className="font-mono text-[9px] font-bold uppercase tracking-widest text-blue-400">
              Sysvencol · Cloud NOC
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:text-white lg:hidden cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Location & Rig Hierarchical Switcher */}
      <div className="space-y-2.5 rounded-2xl border border-slate-800 bg-[#111c33] p-3">
        <div className="flex items-center justify-between">
          <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">
            Ubicación / Taladro
          </span>
          {isAdmin && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onAddLocation}
                title="Nueva ubicación"
                className="flex h-5 items-center gap-0.5 rounded-md bg-slate-800 px-1.5 text-[9px] font-bold text-blue-300 hover:bg-slate-700 cursor-pointer"
              >
                <Plus className="h-2.5 w-2.5" />
                Ub.
              </button>
              <button
                type="button"
                onClick={onAddRig}
                title="Nuevo taladro / sede"
                className="flex h-5 items-center gap-0.5 rounded-md bg-slate-800 px-1.5 text-[9px] font-bold text-emerald-300 hover:bg-slate-700 cursor-pointer"
              >
                <Plus className="h-2.5 w-2.5" />
                Tal.
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1">
          <select
            value={selectedLoc}
            onChange={(e) => onSelectLoc(e.target.value)}
            className="h-8 flex-1 min-w-0 rounded-lg border border-slate-700/80 bg-slate-900/90 px-2 text-[11px] font-semibold text-slate-200 focus:border-blue-500 focus:outline-none"
          >
            <option value="ALL">Todas las ubicaciones</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name}
              </option>
            ))}
          </select>
          {isAdmin && activeLocObj && (
            <button
              type="button"
              title={`Eliminar ubicación ${activeLocObj.name}`}
              onClick={() => onDeleteSelectedLocation(activeLocObj)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1">
          <select
            value={selectedRig}
            onChange={(e) => onSelectRig(e.target.value)}
            className="h-8 flex-1 min-w-0 rounded-lg border border-slate-700/80 bg-slate-800 px-2 text-[11px] font-bold text-white focus:border-blue-500 focus:outline-none"
          >
            <option value="ALL">Todos los taladros ({visibleRigs.length})</option>
            {visibleRigs.map((rig) => (
              <option key={rig.id} value={rig.id}>
                {rig.name}
              </option>
            ))}
          </select>
          {isAdmin && activeRigObj && (
            <button
              type="button"
              title={`Eliminar taladro ${activeRigObj.name}`}
              onClick={() => onDeleteSelectedRig(activeRigObj)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Navigation */}
      <nav className="space-y-1">
        <div className="px-2 pb-1 text-[9px] font-black uppercase tracking-wider text-slate-500">
          Operación en Vivo
        </div>
        {navItems.map((item) => {
          const isActive = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                onSelectTab(item.key);
                onCloseMobile();
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-bold transition-all cursor-pointer ${
                isActive
                  ? "bg-blue-600 text-white shadow-md shadow-blue-600/25"
                  : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                {item.icon}
                <span className="truncate">{item.label}</span>
              </span>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                  isActive ? "bg-blue-700 text-blue-100" : "bg-slate-800 text-slate-400"
                }`}
              >
                {item.badge}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Admin Shortcuts */}
      {isAdmin && (
        <div className="space-y-1">
          <div className="px-2 pb-1 text-[9px] font-black uppercase tracking-wider text-slate-500">
            Administración
          </div>
          <button
            type="button"
            onClick={() => {
              onOpenAlertsModal();
              onCloseMobile();
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-400 hover:bg-slate-800/70 hover:text-amber-300 cursor-pointer"
          >
            <Settings className="h-4 w-4 text-amber-400" />
            Alertas del Monitor
          </button>
          <button
            type="button"
            onClick={() => {
              onOpenUsersModal();
              onCloseMobile();
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-400 hover:bg-slate-800/70 hover:text-blue-300 cursor-pointer"
          >
            <Users className="h-4 w-4 text-blue-400" />
            Usuarios & Roles
          </button>
        </div>
      )}

      <div className="flex-1" />

      {/* Monitor Heartbeat & Quick Remote Controls */}
      {primaryMonitor && (
        <div className="space-y-2.5 rounded-2xl border border-slate-800 bg-slate-900/90 p-3">
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                primaryMonitor.isOnline ? "bg-emerald-400 animate-pulse" : "bg-rose-500"
              }`}
            />
            <span className="truncate font-mono text-[11px] font-bold text-slate-100">
              {primaryMonitor.hostname}
            </span>
          </div>
          <div
            className={`font-mono text-[10px] font-semibold ${
              primaryMonitor.isOnline ? "text-emerald-400" : "text-rose-400"
            }`}
          >
            {primaryMonitor.isOnline ? "Online" : "Offline"} ·{" "}
            {formatRelativeTime(primaryMonitor.lastSyncAt)} · v{primaryMonitor.appVersion}
          </div>

          {canOperate && (
            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={onToggleAlarm}
                className={`inline-flex h-8 items-center justify-center gap-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                  primaryMonitor.alarmMuted
                    ? "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                    : "bg-slate-800 text-slate-200 hover:bg-slate-700"
                }`}
              >
                {primaryMonitor.alarmMuted ? (
                  <VolumeX className="h-3 w-3" />
                ) : (
                  <Volume2 className="h-3 w-3 text-emerald-400" />
                )}
                {primaryMonitor.alarmMuted ? "Silenciada" : "Silenciar"}
              </button>
              <button
                type="button"
                onClick={onForceSync}
                className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-slate-800 text-[10px] font-bold text-sky-300 hover:bg-slate-700 cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
                Sync
              </button>
            </div>
          )}
        </div>
      )}

      {/* User Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-black text-white">
            {initials || "RT"}
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-bold text-slate-100">{user.name}</div>
            <div className="truncate font-mono text-[9px] font-bold uppercase text-blue-400">
              {user.role} · RTO Cloud
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          title="Cerrar sesión"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:border-rose-500/40 hover:text-rose-400 cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
        </button>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block lg:sticky lg:top-0 lg:h-screen">{content}</div>
      {openMobile && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="h-full">{content}</div>
          <div
            className="flex-1 bg-slate-950/60 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
        </div>
      )}
    </>
  );
}
