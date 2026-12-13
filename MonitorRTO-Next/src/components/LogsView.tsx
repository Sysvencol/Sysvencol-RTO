import { useState } from "react";
import { Download, FolderOpen, RefreshCw } from "lucide-react";
import type { DailySummaryRow, OutageRecord } from "../types";

interface LogsViewProps {
  mode: "outages" | "summary";
  outages: OutageRecord[];
  summary: DailySummaryRow[];
  onRefresh: () => void;
  onExportCsv: () => Promise<void>;
  onOpenFolder: () => Promise<void>;
  onUpdateNote: (id: number, note: string) => Promise<void>;
}

function formatIsoTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString("es-VE", { hour12: false });
}

function formatIsoDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("es-VE");
}

function formatDuration(sec: number | null): string {
  if (sec === null || sec === undefined) return "En curso";
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export function LogsView({
  mode,
  outages,
  summary,
  onRefresh,
  onExportCsv,
  onOpenFolder,
  onUpdateNote,
}: LogsViewProps) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draftNote, setDraftNote] = useState("");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
        <div>
          <h2 className="text-sm font-black italic text-slate-900">
            {mode === "outages"
              ? "Registro Histórico de Caídas e Incidentes"
              : "Resumen Diario de Disponibilidad y Latencia"}
          </h2>
          <p className="text-xs font-medium text-slate-500">
            {mode === "outages"
              ? "Cada caída confirmada se almacena en SQLite y se exporta en formato CSV compatible con v5.7."
              : "Disponibilidad SLA %, caídas recuperadas, fluctuaciones cortas y métricas de latencia por equipo."}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-[11px] font-bold text-slate-700 hover:bg-slate-100 transition-all active:scale-95 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Actualizar
          </button>
          <button
            type="button"
            onClick={onExportCsv}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 text-[11px] font-bold text-blue-700 hover:bg-blue-100 transition-all active:scale-95 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar CSV Mensual
          </button>
          <button
            type="button"
            onClick={onOpenFolder}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-slate-900 px-3 text-[11px] font-bold text-white hover:bg-slate-800 transition-all active:scale-95 cursor-pointer"
          >
            <FolderOpen className="h-3.5 w-3.5 text-blue-400" />
            Abrir Carpeta
          </button>
        </div>
      </div>

      {mode === "outages" ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3">Inicio / Fin</th>
                  <th className="px-4 py-3">Duración</th>
                  <th className="px-4 py-3">Equipo / IP</th>
                  <th className="px-4 py-3">Evento</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3">Observaciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {outages.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-10 text-center text-xs font-medium text-slate-400"
                    >
                      Sin caídas confirmadas registradas todavía.
                    </td>
                  </tr>
                ) : (
                  outages.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-slate-600">
                        {formatIsoDate(row.startedAt)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-slate-600">
                        {formatIsoTime(row.startedAt)} →{" "}
                        {row.status === "closed"
                          ? "Monitor cerrado"
                          : row.status === "active"
                            ? "En curso"
                            : formatIsoTime(row.endedAt)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] font-bold text-slate-800">
                        {formatDuration(row.durationSec)}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-bold text-slate-900">{row.deviceName}</div>
                        <div className="font-mono text-[10px] text-slate-500">{row.host}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[10px] text-slate-500">
                        {row.eventId}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[9px] font-black uppercase ${
                            row.status === "active"
                              ? "border-rose-200 bg-rose-50 text-rose-700"
                              : row.status === "recovered"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border-slate-200 bg-slate-100 text-slate-600"
                          }`}
                        >
                          {row.status === "active"
                            ? "Activa"
                            : row.status === "recovered"
                              ? "Recuperada"
                              : "Cierre"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        {editingId === row.id ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={draftNote}
                              onChange={(e) => setDraftNote(e.target.value)}
                              className="h-7 w-44 rounded-lg border border-blue-400 px-2 text-xs"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                await onUpdateNote(row.id, draftNote);
                                setEditingId(null);
                              }}
                              className="rounded-lg bg-blue-600 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              OK
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(row.id);
                              setDraftNote(row.notes || "");
                            }}
                            className="text-left text-xs text-slate-500 hover:text-blue-600 cursor-pointer"
                          >
                            {row.notes || "+ Agregar nota"}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3">Equipo / IP</th>
                  <th className="px-4 py-3 text-right">Disponibilidad</th>
                  <th className="px-4 py-3 text-right">Caídas Rec.</th>
                  <th className="px-4 py-3 text-right">Por Cierre</th>
                  <th className="px-4 py-3 text-right">Fluct. Cortas</th>
                  <th className="px-4 py-3 text-right">Prom / Máx (ms)</th>
                  <th className="px-4 py-3 text-right">Pings</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {summary.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-10 text-center text-xs font-medium text-slate-400"
                    >
                      Aún no hay estadísticas diarias acumuladas.
                    </td>
                  </tr>
                ) : (
                  summary.map((row) => (
                    <tr key={`${row.day}-${row.deviceId}`} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-slate-600">
                        {row.day}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-bold text-slate-900">{row.deviceName}</div>
                        <div className="font-mono text-[10px] text-slate-500">{row.host}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-black tabular-nums">
                        <span
                          className={
                            row.availabilityPct < 98
                              ? "text-rose-600"
                              : row.availabilityPct < 99.5
                                ? "text-amber-600"
                                : "text-emerald-700"
                          }
                        >
                          {row.availabilityPct.toFixed(1)}%
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-700">
                        {row.recoveredOutages}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-500">
                        {row.closedOutages}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-700">
                        {row.fluctuations}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-700">
                        {row.avgLatencyMs.toFixed(1)} / {row.maxLatencyMs.toFixed(0)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-500">
                        {row.totalPings.toLocaleString("es-VE")}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
