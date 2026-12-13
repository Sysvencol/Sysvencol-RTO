"use client";

import { CheckCircle2, Clock, RefreshCw, XCircle } from "lucide-react";
import { formatRelativeTime, type RemoteCommandRow, type RigRow } from "./types";

interface CommandsAuditTabProps {
  commands: RemoteCommandRow[];
  rigs: RigRow[];
  loading: boolean;
  onRefresh: () => void;
}

const ACTION_LABELS: Record<string, string> = {
  set_alarm_muted: "Alarma Monitor",
  set_maintenance: "Modo Mantenimiento",
  force_sync: "Forzar Sincronización",
  client_widget_command: "Control Widget Cliente",
  update_client_profile: "Perfil Cliente",
  forget_client: "Quitar Cliente",
  upsert_location: "Guardar Ubicación",
  delete_location: "Eliminar Ubicación",
  upsert_rig: "Guardar Taladro",
  delete_rig: "Eliminar Taladro",
  upsert_device: "Guardar Equipo",
  delete_device: "Eliminar Equipo",
  update_alert_settings: "Configurar Alertas",
};

export function CommandsAuditTab({
  commands,
  rigs,
  loading,
  onRefresh,
}: CommandsAuditTabProps) {
  const rigMap = new Map(rigs.map((r) => [r.id, r.name]));

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs">
      <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-3">
        <div>
          <h3 className="text-xs font-black text-slate-900">
            Auditoría de Comandos Remotos (Web → Monitor)
          </h3>
          <p className="text-[11px] text-slate-500">
            Cada acción ejecutada desde el portal queda registrada con usuario, hora y respuesta del Monitor.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refrescar
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50/70 text-[10px] font-black uppercase tracking-wider text-slate-500">
              <th className="px-4 py-2.5">Estado</th>
              <th className="px-4 py-2.5">Acción</th>
              <th className="px-4 py-2.5">Taladro</th>
              <th className="px-4 py-2.5">Solicitado por</th>
              <th className="px-4 py-2.5">Fecha</th>
              <th className="px-4 py-2.5">Resultado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {commands.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                  Aún no hay comandos remotos registrados.
                </td>
              </tr>
            ) : (
              commands.map((cmd) => (
                <tr key={cmd.id} className="hover:bg-slate-50/70">
                  <td className="whitespace-nowrap px-4 py-2.5">
                    {cmd.status === "done" ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-black uppercase text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" />
                        Ejecutado
                      </span>
                    ) : cmd.status === "error" ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-black uppercase text-rose-700">
                        <XCircle className="h-3 w-3" />
                        Error
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-black uppercase text-amber-700">
                        <Clock className="h-3 w-3" />
                        Pendiente
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 font-bold text-slate-900">
                    {ACTION_LABELS[cmd.action] ?? cmd.action}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">
                    {cmd.rigId === "*" ? "Todos" : rigMap.get(cmd.rigId) ?? cmd.rigId}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{cmd.requestedBy}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-slate-500">
                    {formatRelativeTime(cmd.requestedAt)}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {cmd.resultMsg || (cmd.status === "pending" ? "Esperando polling del Monitor..." : "—")}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
