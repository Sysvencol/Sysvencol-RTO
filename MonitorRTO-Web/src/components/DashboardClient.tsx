"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Cloud,
  Cpu,
  HardDrive,
  History,
  LogOut,
  MapPin,
  Monitor,
  Network,
  Radio,
  RefreshCw,
  Router,
  Server,
  Shield,
  Users,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import { UsersModal } from "./UsersModal";

interface LocationRow {
  id: string;
  name: string;
  description: string;
}

interface RigRow {
  id: string;
  locationId: string;
  name: string;
  rigType: string;
  subnet: string;
  updatedAt: string;
}

interface DeviceRow {
  id: string;
  rigId: string;
  name: string;
  host: string;
  icon: string;
  groupName: string;
  badge: string;
  badgeColor: string;
  state: string;
  latencyMs: number | null;
  uptimePct: number;
  confirmedOutage: boolean;
  updatedAt: string;
}

interface ClientRow {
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
}

interface OutageRow {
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

interface OverviewPayload {
  tursoConfigured: boolean;
  syncedAt: string;
  locations: LocationRow[];
  rigs: RigRow[];
  devices: DeviceRow[];
  clients: ClientRow[];
  outages: OutageRow[];
}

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

function formatDuration(sec: number | null): string {
  if (sec === null) return "En curso";
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export function DashboardClient({ user }: { user: SessionUser }) {
  const router = useRouter();
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedLoc, setSelectedLoc] = useState<string>("ALL");
  const [selectedRig, setSelectedRig] = useState<string>("ALL");
  const [tab, setTab] = useState<"live" | "clients" | "outages">("live");
  const [showUsers, setShowUsers] = useState(false);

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

  useEffect(() => {
    void fetchOverview();
    const timer = window.setInterval(() => void fetchOverview(), 10_000);
    return () => window.clearInterval(timer);
  }, [fetchOverview]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const visibleRigs = useMemo(() => {
    if (!data) return [];
    return data.rigs.filter(
      (r) => selectedLoc === "ALL" || r.locationId === selectedLoc
    );
  }, [data, selectedLoc]);

  const activeRigIds = useMemo(() => {
    if (selectedRig !== "ALL") return new Set([selectedRig]);
    return new Set(visibleRigs.map((r) => r.id));
  }, [visibleRigs, selectedRig]);

  const filteredDevices = useMemo(() => {
    if (!data) return [];
    return data.devices.filter((d) => activeRigIds.has(d.rigId));
  }, [data, activeRigIds]);

  const filteredClients = useMemo(() => {
    if (!data) return [];
    return data.clients.filter((c) => activeRigIds.has(c.rigId));
  }, [data, activeRigIds]);

  const filteredOutages = useMemo(() => {
    if (!data) return [];
    return data.outages.filter((o) => activeRigIds.has(o.rigId));
  }, [data, activeRigIds]);

  const onlineCount = filteredDevices.filter(
    (d) => d.state === "online" || d.state === "degraded"
  ).length;
  const offlineCount = filteredDevices.filter((d) => d.state === "offline").length;

  return (
    <div className="min-h-screen bg-[#fcfdfe] p-3 sm:p-5">
      <div className="mx-auto max-w-7xl space-y-4">
        {/* Sysvencol Dark Slate Header */}
        <header className="relative flex flex-col justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-4 text-white shadow-md shadow-slate-950/10 sm:flex-row sm:items-center sm:p-5">
          <div className="pointer-events-none absolute top-0 right-0 h-full w-80 overflow-hidden rounded-2xl bg-gradient-to-l from-blue-600/20 via-[#243F60]/20 to-transparent" />

          <div className="relative z-10 space-y-0.5">
            <div className="mb-1 inline-flex items-center gap-1.5 rounded-full border border-blue-400/25 bg-blue-500/15 px-2.5 py-0.5">
              <Radio className="h-2.5 w-2.5 text-emerald-400 animate-pulse" />
              <span className="text-[9px] font-black uppercase tracking-widest text-blue-300">
                Sysvencol · RTO Cloud
              </span>
            </div>
            <h1 className="text-lg font-black italic tracking-tight">
              Monitor RTO Multi-Taladro
            </h1>
            <p className="text-[11px] font-medium text-slate-400">
              {user.name} ({user.role}) ·{" "}
              <span className="font-mono text-emerald-400">{onlineCount}</span>/
              {filteredDevices.length} en línea
              {offlineCount > 0 && (
                <strong className="ml-2 text-rose-400">· {offlineCount} caído(s)</strong>
              )}
            </p>
          </div>

          <div className="relative z-10 flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void fetchOverview()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 text-[11px] font-bold text-slate-200 hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Actualizar
            </button>

            {user.role === "admin" && (
              <button
                type="button"
                onClick={() => setShowUsers(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 text-[11px] font-bold text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                <Users className="h-3.5 w-3.5 text-blue-400" />
                Usuarios
              </button>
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

        {/* Demo Mode Banner if Turso not yet configured */}
        {data && !data.tursoConfigured && (
          <div className="flex items-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-800">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              <strong>Modo Vista Previa:</strong> Configura{" "}
              <code className="rounded bg-amber-100 px-1 font-mono">TURSO_DATABASE_URL</code> y{" "}
              <code className="rounded bg-amber-100 px-1 font-mono">TURSO_AUTH_TOKEN</code> en{" "}
              <code className="font-mono">.env.local</code> o Vercel para leer los datos en vivo de tus PCs Monitor.
            </span>
          </div>
        )}

        {/* Level 1 & Level 2 Selectors: Ubicación -> Taladro/Sede */}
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
              <button
                key={loc.id}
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
            ))}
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
              <button
                key={rig.id}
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
            ))}
          </div>
        </div>

        {/* View Tabs */}
        <div className="inline-flex items-center gap-1 rounded-2xl border border-slate-200/80 bg-white p-1 shadow-2xs">
          <button
            type="button"
            onClick={() => setTab("live")}
            className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-[11px] font-bold cursor-pointer ${
              tab === "live" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            Equipos ({filteredDevices.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("clients")}
            className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-[11px] font-bold cursor-pointer ${
              tab === "clients" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            <Network className="h-3.5 w-3.5" />
            Clientes LAN ({filteredClients.length})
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
        </div>

        {/* Content */}
        {tab === "live" ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredDevices.map((dev) => {
              const isOff = dev.state === "offline";
              const isDeg = dev.state === "degraded";
              const rigName = data?.rigs.find((r) => r.id === dev.rigId)?.name ?? "";
              return (
                <div
                  key={dev.id}
                  className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 shadow-2xs ${
                    isOff
                      ? "border-rose-300 bg-rose-50/50"
                      : isDeg
                        ? "border-amber-300 bg-amber-50/40"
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
                            : "bg-emerald-500"
                      }`}
                    />
                  </div>

                  <div className="flex items-baseline justify-between border-t border-slate-100 pt-2.5 font-mono tabular-nums">
                    {isOff ? (
                      <span className="text-xs font-black text-rose-600">Sin respuesta</span>
                    ) : dev.latencyMs !== null ? (
                      <span className="text-sm font-black text-slate-900">
                        {dev.latencyMs.toFixed(dev.latencyMs < 10 ? 1 : 0)}{" "}
                        <span className="text-[10px] font-bold text-slate-400">ms</span>
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                    <span className="text-[11px] font-bold text-slate-500">
                      SLA {dev.uptimePct.toFixed(1)}%
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : tab === "clients" ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {filteredClients.length === 0 ? (
              <div className="col-span-full rounded-2xl border border-dashed border-slate-300 bg-white py-12 text-center text-xs text-slate-400">
                Sin nodos Cliente LAN sincronizados en este taladro.
              </div>
            ) : (
              filteredClients.map((c) => (
                <div
                  key={c.nodeId}
                  className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-slate-900">{c.hostname}</span>
                    <span className="rounded-full bg-blue-50 px-2 py-0.5 font-mono text-[10px] font-bold text-blue-700">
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
                </div>
              ))
            )}
          </div>
        ) : (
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
        )}
      </div>

      {showUsers && <UsersModal onClose={() => setShowUsers(false)} />}
    </div>
  );
}
