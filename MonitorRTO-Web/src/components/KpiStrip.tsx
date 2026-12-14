"use client";

import type { ClientRow, DeviceRow } from "./types";

interface KpiStripProps {
  devices: DeviceRow[];
  clients: ClientRow[];
}

export function KpiStrip({ devices, clients }: KpiStripProps) {
  const total = devices.length;
  const online = devices.filter((d) => d.state === "online" || d.state === "degraded").length;
  const offlineDevices = devices.filter((d) => d.state === "offline");
  const offline = offlineDevices.length;
  const availPct = total > 0 ? ((online / total) * 100).toFixed(1) : "100.0";

  const latencies = devices
    .map((d) => d.latencyMs)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const avgLat =
    latencies.length > 0
      ? (latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(1)
      : "—";

  const onlineClients = clients.filter((c) => c.isOnline).length;
  const relays = clients.filter((c) => c.isOnline && c.isRelay).length;

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <div className="rounded-2xl border border-slate-200/80 bg-white px-4.5 py-4 shadow-2xs">
        <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">
          Equipos en Línea
        </div>
        <div className="mt-1 font-mono text-2xl font-bold text-slate-900">
          {online} <span className="text-slate-400">/ {total}</span>
        </div>
        <div className="mt-1 text-[11px] font-semibold text-emerald-600">
          {availPct}% disponibilidad global
        </div>
      </div>

      <div
        className={`rounded-2xl border px-4.5 py-4 shadow-2xs ${
          offline > 0 ? "border-rose-200 bg-rose-50/40" : "border-slate-200/80 bg-white"
        }`}
      >
        <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">
          Caídas Activas
        </div>
        <div
          className={`mt-1 font-mono text-2xl font-bold ${
            offline > 0 ? "text-rose-600" : "text-slate-900"
          }`}
        >
          {offline}
        </div>
        <div
          className={`mt-1 truncate text-[11px] font-semibold ${
            offline > 0 ? "text-rose-600" : "text-emerald-600"
          }`}
        >
          {offline > 0
            ? offlineDevices.map((d) => d.name).slice(0, 2).join(", ")
            : "Todos los enlaces operativos"}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white px-4.5 py-4 shadow-2xs">
        <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">
          Latencia Promedio
        </div>
        <div className="mt-1 font-mono text-2xl font-bold text-slate-900">
          {avgLat === "—" ? "—" : `${avgLat} ms`}
        </div>
        <div className="mt-1 text-[11px] font-semibold text-blue-600">
          {avgLat !== "—" && Number(avgLat) < 30 ? "Enlace LAN estable (< 30ms)" : "Monitoreo en tiempo real"}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white px-4.5 py-4 shadow-2xs">
        <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">
          Clientes LAN Mesh
        </div>
        <div className="mt-1 font-mono text-2xl font-bold text-slate-900">
          {onlineClients} <span className="text-slate-400">/ {clients.length}</span>
        </div>
        <div className="mt-1 text-[11px] font-semibold text-purple-600">
          {relays} puente(s) multi-segmento activo(s)
        </div>
      </div>
    </div>
  );
}
