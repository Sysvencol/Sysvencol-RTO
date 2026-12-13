import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ExternalLink,
  Play,
  Route,
  Square,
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

interface DeviceDiagModalProps {
  item: LiveDeviceState;
  onClose: () => void;
  onSnapshotUpdate: (snap: MonitorSnapshot) => void;
  onToast: (msg: string) => void;
}

export function DeviceDiagModal({
  item,
  onClose,
  onSnapshotUpdate,
  onToast,
}: DeviceDiagModalProps) {
  const { device } = item;
  const [samples, setSamples] = useState<LatencySample[]>([]);
  const [pinging, setPinging] = useState(false);
  const [tracing, setTracing] = useState(false);
  const [portInput, setPortInput] = useState("8291");
  const [logLines, setLogLines] = useState<string[]>([
    `Listo para diagnosticar ${device.name} (${device.host}).`,
  ]);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    void getDeviceLatency24h(device.id)
      .then(setSamples)
      .catch(() => {});
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [device.id]);

  const stats24h = useMemo(() => {
    const valid = samples.filter((s) => s.ok && s.latencyMs !== null).map((s) => s.latencyMs!);
    const total = samples.length;
    const loss = total > 0 ? ((total - valid.length) / total) * 100 : 0;
    if (valid.length === 0) {
      return { min: null, avg: null, max: null, loss };
    }
    const min = Math.min(...valid);
    const max = Math.max(...valid);
    const avg = valid.reduce((a, b) => a + b, 0) / valid.length;
    return { min, avg, max, loss };
  }, [samples]);

  const svgPoints = useMemo(() => {
    const pts = samples.slice(-90);
    if (pts.length < 2) return "";
    const maxMs = Math.max(
      50,
      ...pts.map((p) => (p.latencyMs ?? 0))
    );
    return pts
      .map((p, idx) => {
        const x = (idx / (pts.length - 1)) * 580;
        const y = p.ok && p.latencyMs !== null ? 84 - (p.latencyMs / maxMs) * 74 : 86;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }, [samples]);

  function toggleContinuousPing() {
    if (pinging) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      timerRef.current = null;
      setPinging(false);
      setLogLines((l) => [...l, "■ Ping continuo detenido."]);
      return;
    }
    setPinging(true);
    setLogLines((l) => [...l, `▶ Iniciando ping continuo a ${device.host}...`]);
    const runOne = async () => {
      try {
        const r = await diagQuickProbe(device.host, null);
        const ts = new Date().toLocaleTimeString();
        setLogLines((l) => [
          ...l.slice(-40),
          r.ok
            ? `[${ts}] Respuesta de ${device.host}: tiempo=${(r.latencyMs ?? 1).toFixed(1)} ms`
            : `[${ts}] SIN RESPUESTA (${r.error || "Timeout"})`,
        ]);
      } catch (err) {
        setLogLines((l) => [...l.slice(-40), `Error: ${String(err)}`]);
      }
    };
    void runOne();
    timerRef.current = window.setInterval(() => void runOne(), 1200);
  }

  async function handleTestPort() {
    const port = Number(portInput);
    if (!port || port < 1 || port > 65535) return;
    setLogLines((l) => [...l, `▶ Probando puerto TCP ${device.host}:${port}...`]);
    try {
      const r = await diagQuickProbe(device.host, port);
      setLogLines((l) => [
        ...l,
        r.ok
          ? `✅ Puerto ${port} ABIERTO (${(r.latencyMs ?? 1).toFixed(1)} ms)`
          : `❌ Puerto ${port} CERRADO / Sin respuesta (${r.error || "Timeout"})`,
      ]);
    } catch (err) {
      setLogLines((l) => [...l, `Error: ${String(err)}`]);
    }
  }

  async function handleTraceroute() {
    setTracing(true);
    setLogLines((l) => [...l, `▶ Ejecutando Traceroute a ${device.host} (máx. 12 saltos)...`]);
    try {
      const out = await diagTraceroute(device.host);
      setLogLines((l) => [...l, ...out.split(/\r?\n/).filter((x) => x.trim())]);
    } catch (err) {
      setLogLines((l) => [...l, `Error traceroute: ${String(err)}`]);
    } finally {
      setTracing(false);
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
          ? `${device.name} puesto en Modo Mantenimiento`
          : `${device.name} salió de Modo Mantenimiento`
      );
    } catch (err) {
      onToast(String(err));
    }
  }

  const isMaint = item.state === "maintenance";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Activity className="h-5 w-5 text-amber-400" />
            <div>
              <p className="font-mono text-[10px] font-bold text-blue-300">
                {device.host} · {device.groupName}
              </p>
              <h2 className="text-base font-black italic">
                Diagnóstico Rápido — {device.name}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* 24h Latency Chart */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-white">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-slate-400">
              <span className="font-black uppercase text-slate-200">
                Latencia Histórica 24h ({samples.length} muestras)
              </span>
              <span>
                Mín: {stats24h.min !== null ? `${stats24h.min.toFixed(1)}ms` : "—"} · Prom:{" "}
                {stats24h.avg !== null ? `${stats24h.avg.toFixed(1)}ms` : "—"} · Máx:{" "}
                {stats24h.max !== null ? `${stats24h.max.toFixed(1)}ms` : "—"} · Pérdida:{" "}
                {stats24h.loss.toFixed(1)}%
              </span>
            </div>
            {svgPoints ? (
              <svg viewBox="0 0 580 90" className="h-24 w-full">
                <polyline
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                  points={svgPoints}
                />
              </svg>
            ) : (
              <div className="flex h-20 items-center justify-center text-xs text-slate-500">
                Recopilando muestras de 24h (1 muestra cada 60 segundos)...
              </div>
            )}
          </div>

          {/* Maintenance Quick Window */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/70 px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs font-black text-sky-900">
              <Wrench className="h-4 w-4 text-sky-600" />
              Modo Mantenimiento (sin sirena / sin Telegram / sin SLA):
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleMaintenance(30, false)}
                className="h-7 rounded-lg border border-sky-300 bg-white px-2.5 text-[10px] font-bold text-sky-800 hover:bg-sky-100 cursor-pointer"
              >
                30 min
              </button>
              <button
                type="button"
                onClick={() => void handleMaintenance(120, false)}
                className="h-7 rounded-lg border border-sky-300 bg-white px-2.5 text-[10px] font-bold text-sky-800 hover:bg-sky-100 cursor-pointer"
              >
                2 horas
              </button>
              <button
                type="button"
                onClick={() => void handleMaintenance(null, true)}
                className="h-7 rounded-lg border border-sky-300 bg-white px-2.5 text-[10px] font-bold text-sky-800 hover:bg-sky-100 cursor-pointer"
              >
                Manual
              </button>
              {isMaint && (
                <button
                  type="button"
                  onClick={() => void handleMaintenance(null, false)}
                  className="h-7 rounded-lg bg-emerald-600 px-2.5 text-[10px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  Finalizar Mant.
                </button>
              )}
            </div>
          </div>

          {/* Quick Diagnostic Tools */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleContinuousPing}
              className={`inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-[11px] font-bold text-white cursor-pointer ${
                pinging ? "bg-rose-600 hover:bg-rose-700" : "bg-blue-600 hover:bg-blue-700"
              }`}
            >
              {pinging ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              {pinging ? "Detener Ping" : "Ping Continuo"}
            </button>
            <button
              type="button"
              disabled={tracing}
              onClick={handleTraceroute}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-slate-900 px-3 text-[11px] font-bold text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <Route className="h-3.5 w-3.5" />
              {tracing ? "Trazando..." : "Traceroute"}
            </button>

            <div className="flex items-center gap-1">
              <input
                type="number"
                value={portInput}
                onChange={(e) => setPortInput(e.target.value)}
                className="h-8 w-20 rounded-xl border border-slate-200 bg-slate-50 px-2 font-mono text-xs font-bold"
                placeholder="8291"
              />
              <button
                type="button"
                onClick={handleTestPort}
                className="h-8 rounded-xl border border-slate-200 bg-slate-100 px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                Probar TCP
              </button>
            </div>

            <a
              href={`http://${device.host}`}
              target="_blank"
              rel="noreferrer"
              className="ml-auto inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-blue-700 hover:bg-blue-50"
            >
              <ExternalLink className="h-3 w-3" />
              Web
            </a>
          </div>

          {/* Live Terminal Output */}
          <div className="h-44 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-emerald-400">
            {logLines.map((line, i) => (
              <div key={i} className="whitespace-pre-wrap">
                {line}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
