import { useEffect, useMemo, useRef, useState } from "react";
import {
  ExternalLink,
  Pencil,
  Play,
  Route,
  Square,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from "lucide-react";
import {
  diagQuickProbe,
  diagTraceroute,
  getDeviceLatency24h,
  setDeviceMaintenance,
} from "../api";
import type { LatencySample, LiveDeviceState, MonitorSnapshot } from "../types";
import { DeviceIllustration } from "./DeviceIllustration";

interface DeviceInspectorPanelProps {
  item: LiveDeviceState;
  onClose: () => void;
  onEdit: (item: LiveDeviceState) => void;
  onToggleMute: (item: LiveDeviceState) => void;
  onSnapshotUpdate: (snap: MonitorSnapshot) => void;
  onToast: (msg: string) => void;
}

/**
 * Non-blocking macOS-style right Inspector Panel (Figma v3.0).
 * Keeps the entire rig visible while inspecting 24h latency, Maintenance, Ping & Traceroute.
 */
export function DeviceInspectorPanel({
  item,
  onClose,
  onEdit,
  onToggleMute,
  onSnapshotUpdate,
  onToast,
}: DeviceInspectorPanelProps) {
  const { device, state, latencyMs, uptimePct } = item;
  const [samples, setSamples] = useState<LatencySample[]>([]);
  const [pinging, setPinging] = useState(false);
  const [tracing, setTracing] = useState(false);
  const [portInput, setPortInput] = useState("8291");
  const [logLines, setLogLines] = useState<string[]>([
    `Listo para diagnosticar ${device.name} (${device.host}).`,
  ]);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setPinging(false);
    setLogLines([`Inspector activo para ${device.name} (${device.host}).`]);
    void getDeviceLatency24h(device.id)
      .then(setSamples)
      .catch(() => setSamples([]));
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [device.id, device.name, device.host]);

  const stats24h = useMemo(() => {
    const valid = samples.filter((s) => s.ok && s.latencyMs !== null).map((s) => s.latencyMs!);
    const total = samples.length;
    const loss = total > 0 ? ((total - valid.length) / total) * 100 : 0;
    if (valid.length === 0) return { min: null, avg: null, max: null, loss };
    return {
      min: Math.min(...valid),
      avg: valid.reduce((a, b) => a + b, 0) / valid.length,
      max: Math.max(...valid),
      loss,
    };
  }, [samples]);

  const svgPoints = useMemo(() => {
    const pts = samples.slice(-80);
    if (pts.length < 2) return "";
    const maxMs = Math.max(50, ...pts.map((p) => p.latencyMs ?? 0));
    return pts
      .map((p, idx) => {
        const x = (idx / (pts.length - 1)) * 280;
        const y = p.ok && p.latencyMs !== null ? 66 - (p.latencyMs / maxMs) * 56 : 68;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }, [samples]);

  function togglePing() {
    if (pinging) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      timerRef.current = null;
      setPinging(false);
      setLogLines((l) => [...l, "■ Ping detenido."]);
      return;
    }
    setPinging(true);
    const runOne = async () => {
      try {
        const r = await diagQuickProbe(device.host, null);
        const ts = new Date().toLocaleTimeString();
        setLogLines((l) => [
          ...l.slice(-24),
          r.ok
            ? `[${ts}] ${device.host}: ${(r.latencyMs ?? 1).toFixed(1)} ms`
            : `[${ts}] SIN RESPUESTA (${r.error || "Timeout"})`,
        ]);
      } catch (err) {
        setLogLines((l) => [...l.slice(-24), `Error: ${String(err)}`]);
      }
    };
    void runOne();
    timerRef.current = window.setInterval(() => void runOne(), 1200);
  }

  async function handleTraceroute() {
    setTracing(true);
    setLogLines((l) => [...l, `▶ Traceroute a ${device.host}...`]);
    try {
      const out = await diagTraceroute(device.host);
      setLogLines((l) => [...l.slice(-10), ...out.split(/\r?\n/).filter((x) => x.trim())]);
    } catch (err) {
      setLogLines((l) => [...l, `Error: ${String(err)}`]);
    } finally {
      setTracing(false);
    }
  }

  async function handleTestPort() {
    const port = Number(portInput);
    if (!port || port < 1 || port > 65535) return;
    setLogLines((l) => [...l, `▶ Probando TCP ${device.host}:${port}...`]);
    try {
      const r = await diagQuickProbe(device.host, port);
      setLogLines((l) => [
        ...l,
        r.ok
          ? `✅ Puerto ${port} ABIERTO (${(r.latencyMs ?? 1).toFixed(1)} ms)`
          : `❌ Puerto ${port} CERRADO (${r.error || "Timeout"})`,
      ]);
    } catch (err) {
      setLogLines((l) => [...l, `Error: ${String(err)}`]);
    }
  }

  async function handleMaintenance(minutes: number | null, manual: boolean) {
    try {
      const snap = await setDeviceMaintenance(
        device.id,
        minutes,
        manual,
        manual ? "Mantenimiento manual" : minutes ? `Ventana ${minutes} min` : ""
      );
      onSnapshotUpdate(snap);
      onToast(
        manual || minutes
          ? `${device.name} en Modo Mantenimiento`
          : `${device.name} salió de Mantenimiento`
      );
    } catch (err) {
      onToast(String(err));
    }
  }

  const isOff = state === "offline";
  const isDeg = state === "degraded";
  const isMaint = state === "maintenance";
  const badgeStyle = isMaint
    ? "bg-sky-50 text-sky-700 border-sky-200"
    : isOff
      ? "bg-rose-50 text-rose-700 border-rose-200"
      : isDeg
        ? "bg-amber-50 text-amber-700 border-amber-200"
        : "bg-emerald-50 text-emerald-700 border-emerald-200";
  const badgeLabel = isMaint
    ? "◆ EN MANTENIMIENTO"
    : isOff
      ? "● CAÍDA CONFIRMADA"
      : isDeg
        ? "▲ LATENCIA ALTA"
        : `● EN LÍNEA · ${latencyMs !== null ? `${latencyMs.toFixed(1)} ms` : "..."}`;

  return (
    <aside className="flex w-full shrink-0 flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm xl:w-[340px]">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <DeviceIllustration
            kind={device.icon}
            nameHint={device.name}
            status={state}
            className="h-11 w-11 shrink-0"
          />
          <div className="min-w-0">
            <span
              className={`inline-flex rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold ${badgeStyle}`}
            >
              {badgeLabel}
            </span>
            <h3 className="mt-1 truncate text-base font-bold tracking-tight text-slate-900">
              {device.name}
            </h3>
            <p className="truncate font-mono text-[11px] text-slate-500">
              {item.activeHost || device.host} · {device.groupName}
              {item.activeProtocol ? ` · ${item.activeProtocol}` : ""}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Cerrar inspector"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Multi-IP live breakdown if device has > 1 IP */}
      {((device.extraHosts?.length ?? 0) > 0 || (item.ipStatuses?.length ?? 0) > 1) && (
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-2.5 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <span>Interfaces / IPs del Equipo</span>
            <span className="font-mono text-[9.5px] text-blue-600">
              Widget:{" "}
              {device.widgetIpMode === "all"
                ? "Todas"
                : device.widgetIpMode === "active"
                  ? "Activa"
                  : device.widgetIpMode?.startsWith("ip:")
                    ? device.widgetIpMode.slice(3)
                    : "Principal"}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(item.ipStatuses && item.ipStatuses.length > 0
              ? item.ipStatuses
              : [device.host, ...(device.extraHosts ?? [])].map((h) => ({
                  host: h,
                  ok: state === "online" || state === "degraded",
                  latencyMs: null,
                  protocol: null,
                }))
            ).map((st) => (
              <span
                key={st.host}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-mono text-[10.5px] font-bold ${
                  st.ok
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-rose-200 bg-rose-50 text-rose-700"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    st.ok ? "bg-emerald-500" : "bg-rose-500"
                  }`}
                />
                {st.host}
                {st.ok && st.latencyMs !== null && (
                  <span className="opacity-75">{st.latencyMs.toFixed(0)}ms</span>
                )}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* 24h Latency Chart */}
      <div className="rounded-xl bg-slate-900 p-3.5 text-white">
        <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
          <span>Latencia 24h</span>
          <span className="font-mono text-emerald-400">SLA {uptimePct.toFixed(1)}%</span>
        </div>
        <div className="mt-1 font-mono text-[10.5px] text-slate-200">
          Mín {stats24h.min !== null ? `${stats24h.min.toFixed(0)}ms` : "—"} · Prom{" "}
          {stats24h.avg !== null ? `${stats24h.avg.toFixed(0)}ms` : "—"} · Pérdida{" "}
          {stats24h.loss.toFixed(1)}%
        </div>
        {svgPoints ? (
          <svg viewBox="0 0 280 72" className="mt-2 h-16 w-full">
            <polyline
              fill="none"
              stroke={isOff ? "#fb7185" : "#34d399"}
              strokeWidth="2.2"
              strokeLinejoin="round"
              points={svgPoints}
            />
          </svg>
        ) : (
          <div className="mt-2 flex h-14 items-center justify-center text-[11px] text-slate-400">
            Recopilando historial 24h...
          </div>
        )}
      </div>

      {/* 1-Click Maintenance */}
      <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50/70 p-3">
        <div className="flex items-center gap-1.5 text-xs font-bold text-sky-900">
          <Wrench className="h-3.5 w-3.5 text-sky-600" />
          Modo Mantenimiento
        </div>
        <p className="text-[11px] text-sky-800/80">
          Pausa sirena, Telegram y protege el % SLA.
        </p>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => void handleMaintenance(30, false)}
            className="h-7 rounded-lg border border-sky-200 bg-white px-2.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 cursor-pointer"
          >
            30 min
          </button>
          <button
            type="button"
            onClick={() => void handleMaintenance(120, false)}
            className="h-7 rounded-lg border border-sky-200 bg-white px-2.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 cursor-pointer"
          >
            2 horas
          </button>
          <button
            type="button"
            onClick={() => void handleMaintenance(null, true)}
            className="h-7 rounded-lg bg-sky-600 px-2.5 text-[11px] font-semibold text-white hover:bg-sky-700 cursor-pointer"
          >
            Manual
          </button>
          {isMaint && (
            <button
              type="button"
              onClick={() => void handleMaintenance(null, false)}
              className="h-7 rounded-lg bg-emerald-600 px-2.5 text-[11px] font-semibold text-white hover:bg-emerald-700 cursor-pointer"
            >
              Finalizar
            </button>
          )}
        </div>
      </div>

      {/* Quick Actions */}
      <div className="space-y-2">
        <div className="text-xs font-bold text-slate-800">Diagnóstico & Acciones</div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={togglePing}
            className={`inline-flex h-8 items-center gap-1 rounded-xl px-3 text-[11px] font-semibold text-white cursor-pointer ${
              pinging ? "bg-rose-600 hover:bg-rose-700" : "bg-blue-600 hover:bg-blue-700"
            }`}
          >
            {pinging ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            {pinging ? "Detener" : "Ping"}
          </button>
          <button
            type="button"
            disabled={tracing}
            onClick={handleTraceroute}
            className="inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
          >
            <Route className="h-3 w-3" />
            {tracing ? "..." : "Traceroute"}
          </button>
          <button
            type="button"
            onClick={() => onEdit(item)}
            className="inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
          >
            <Pencil className="h-3 w-3" />
            Editar
          </button>
          <button
            type="button"
            onClick={() => onToggleMute(item)}
            title={device.muted ? "Activar alarma" : "Silenciar equipo"}
            className={`flex h-8 w-8 items-center justify-center rounded-xl border cursor-pointer ${
              device.muted
                ? "border-amber-200 bg-amber-50 text-amber-700"
                : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
            }`}
          >
            {device.muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
          <a
            href={`http://${device.host}`}
            target="_blank"
            rel="noreferrer"
            title="Abrir interfaz web"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-blue-600 hover:bg-blue-50"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="number"
            value={portInput}
            onChange={(e) => setPortInput(e.target.value)}
            className="h-8 w-24 rounded-xl border border-slate-200 bg-slate-50 px-2.5 font-mono text-xs font-semibold"
            placeholder="8291"
          />
          <button
            type="button"
            onClick={handleTestPort}
            className="h-8 flex-1 rounded-xl border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Probar Puerto TCP
          </button>
        </div>
      </div>

      {/* Compact Live Console */}
      <div className="h-32 overflow-y-auto rounded-xl bg-slate-950 p-3 font-mono text-[10.5px] leading-relaxed text-emerald-400">
        {logLines.map((line, i) => (
          <div key={i} className="whitespace-pre-wrap">
            {line}
          </div>
        ))}
      </div>
    </aside>
  );
}
