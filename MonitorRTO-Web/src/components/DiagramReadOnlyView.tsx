"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Cloud,
  Expand,
  Maximize2,
  Minimize2,
  Minus,
  Monitor,
  Moon,
  Network,
  Plus,
  Router,
  Server,
  Shield,
  Sun,
  Wifi,
} from "lucide-react";
import { formatRelativeTime, type DeviceRow } from "./types";

interface DiagramPos {
  x: number;
  y: number;
}

type BendMode = "vh" | "hv" | "lv" | "lh";
type CableKind = "internal" | "outdoor" | "fiber" | "wireless";

interface TrailerBox {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
}

interface InfraNode {
  id: string;
  name: string;
  kind?: string;
  x: number;
  y: number;
}

interface DiagramEdge {
  id: string;
  from: string;
  to: string;
  cable?: CableKind;
  bend?: BendMode;
  color?: string;
  label?: string;
  waypoints?: DiagramPos[];
}

interface DiagramReadOnlyViewProps {
  rigName: string;
  entry: { diagram: unknown; updatedAt: string } | null;
  devices: DeviceRow[];
}

const CABLE_STYLES: Record<
  CableKind,
  { dash?: string; width: number; color: string }
> = {
  internal: { width: 2.2, color: "#10b981" },
  outdoor: { width: 3.5, color: "#0284c7" },
  fiber: { width: 2.8, color: "#f59e0b" },
  wireless: { dash: "6 5", width: 2.2, color: "#a855f7" },
};

function computeEdgeGeometry(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  bend: BendMode,
  customWaypoints?: DiagramPos[]
): { pts: DiagramPos[]; d: string; midX: number; midY: number } {
  let inner: DiagramPos[];
  if (customWaypoints && customWaypoints.length > 0) {
    inner = customWaypoints;
  } else if (bend === "hv") {
    const mx = Math.round((ax + bx) / 2);
    inner = [
      { x: mx, y: ay },
      { x: mx, y: by },
    ];
  } else if (bend === "lh") {
    inner = [{ x: bx, y: ay }];
  } else if (bend === "lv") {
    inner = [{ x: ax, y: by }];
  } else {
    const my = Math.round((ay + by) / 2);
    inner = [
      { x: ax, y: my },
      { x: bx, y: my },
    ];
  }

  const pts: DiagramPos[] = [{ x: ax, y: ay }, ...inner, { x: bx, y: by }];
  const d = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
  const midIdx = Math.floor(pts.length / 2);
  const pPrev = pts[Math.max(0, midIdx - 1)];
  const pCurr = pts[midIdx];
  const midX = Math.round((pPrev.x + pCurr.x) / 2);
  const midY = Math.round((pPrev.y + pCurr.y) / 2);
  return { pts, d, midX, midY };
}

function NodeIcon({ kind, className }: { kind: string; className?: string }) {
  const k = kind.toLowerCase();
  if (k === "server") return <Server className={className} />;
  if (k === "router") return <Router className={className} />;
  if (k === "firewall") return <Shield className={className} />;
  if (k === "cloud" || k === "antenna") return <Wifi className={className} />;
  if (k === "switch") return <Network className={className} />;
  if (k === "monitor") return <Monitor className={className} />;
  return <Cloud className={className} />;
}

export function DiagramReadOnlyView({
  rigName,
  entry,
  devices,
}: DiagramReadOnlyViewProps) {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const parsed = useMemo(() => {
    if (!entry || !entry.diagram || typeof entry.diagram !== "object") {
      return null;
    }
    const raw = entry.diagram as Record<string, unknown>;
    const dataObj = (raw.data && typeof raw.data === "object"
      ? (raw.data as Record<string, unknown>)
      : raw) as Record<string, unknown>;

    const legacyPos = (raw.positions && typeof raw.positions === "object"
      ? (raw.positions as Record<string, DiagramPos>)
      : {}) as Record<string, DiagramPos>;
    const dataPos = (dataObj.positions && typeof dataObj.positions === "object"
      ? (dataObj.positions as Record<string, DiagramPos>)
      : {}) as Record<string, DiagramPos>;

    const positions: Record<string, DiagramPos> = { ...legacyPos, ...dataPos };
    const trailers = Array.isArray(dataObj.trailers) ? (dataObj.trailers as TrailerBox[]) : [];
    const infraNodes = Array.isArray(dataObj.infraNodes) ? (dataObj.infraNodes as InfraNode[]) : [];
    const edges = Array.isArray(dataObj.edges) ? (dataObj.edges as DiagramEdge[]) : [];
    const theme: "dark" | "light" = dataObj.theme === "light" ? "light" : "dark";

    return { positions, trailers, infraNodes, edges, theme };
  }, [entry]);

  const [theme, setTheme] = useState<"dark" | "light">(parsed?.theme ?? "dark");
  const [zoom, setZoom] = useState(0.8);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [panning, setPanning] = useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);

  const applyViewport = useCallback((nextZoom: number, nextPan: { x: number; y: number }) => {
    const clamped = Math.max(0.25, Math.min(2.5, Number(nextZoom.toFixed(2))));
    zoomRef.current = clamped;
    panRef.current = nextPan;
    setZoom(clamped);
    setPan(nextPan);
  }, []);

  const deviceMap = useMemo(() => new Map(devices.map((d) => [d.id, d])), [devices]);

  const getNodePos = useCallback(
    (id: string): DiagramPos => {
      if (!parsed) return { x: 80, y: 80 };
      if (parsed.positions[id]) return parsed.positions[id];
      const inf = parsed.infraNodes.find((n) => n.id === id);
      if (inf) return { x: inf.x, y: inf.y };
      if (id === "node-monitor-root") return { x: 420, y: 26 };
      return { x: 100, y: 120 };
    },
    [parsed]
  );

  const getNodeCenter = useCallback(
    (id: string): { cx: number; cy: number } => {
      const p = getNodePos(id);
      if (id === "node-monitor-root") return { cx: p.x + 95, cy: p.y + 26 };
      if (parsed?.infraNodes.some((n) => n.id === id)) return { cx: p.x + 76, cy: p.y + 24 };
      return { cx: p.x + 82, cy: p.y + 26 };
    },
    [getNodePos, parsed]
  );

  const handleFitView = useCallback(() => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || !parsed) {
      applyViewport(0.8, { x: 0, y: 0 });
      return;
    }
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;

    const ids = [
      ...(parsed.positions["node-monitor-root"] ? ["node-monitor-root"] : []),
      ...Object.keys(parsed.positions),
      ...parsed.infraNodes.map((n) => n.id),
    ];
    for (const id of ids) {
      const p = getNodePos(id);
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x + 190);
      maxY = Math.max(maxY, p.y + 80);
    }
    for (const tr of parsed.trailers) {
      minX = Math.min(minX, tr.x);
      minY = Math.min(minY, tr.y);
      maxX = Math.max(maxX, tr.x + tr.width);
      maxY = Math.max(maxY, tr.y + tr.height);
    }
    if (!Number.isFinite(minX)) {
      applyViewport(0.85, { x: 20, y: 20 });
      return;
    }
    const pad = 40;
    const contentW = Math.max(200, maxX - minX + pad * 2);
    const contentH = Math.max(150, maxY - minY + pad * 2);
    const nextZoom = Math.max(0.25, Math.min(1.25, Math.min(rect.width / contentW, rect.height / contentH)));
    const nextX = (rect.width - (maxX - minX) * nextZoom) / 2 - minX * nextZoom;
    const nextY = (rect.height - (maxY - minY) * nextZoom) / 2 - minY * nextZoom;
    applyViewport(nextZoom, { x: Math.round(nextX), y: Math.round(nextY) });
  }, [applyViewport, getNodePos, parsed]);

  useEffect(() => {
    if (!parsed) return;
    const t = window.setTimeout(() => handleFitView(), 60);
    return () => window.clearTimeout(t);
  }, [handleFitView, parsed]);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) >= 50) {
        const factor = e.deltaY < 0 ? 1.1 : 0.9;
        const curZ = zoomRef.current;
        const nextZ = Math.max(0.25, Math.min(2.5, curZ * factor));
        const ratio = nextZ / curZ;
        applyViewport(nextZ, {
          x: mx - (mx - panRef.current.x) * ratio,
          y: my - (my - panRef.current.y) * ratio,
        });
      } else {
        applyViewport(zoomRef.current, {
          x: panRef.current.x - e.deltaX,
          y: panRef.current.y - e.deltaY,
        });
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [applyViewport]);

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  }

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  if (!parsed) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center text-xs text-slate-500">
        <p className="font-bold text-slate-700">
          Sin diagrama sincronizado para {rigName}.
        </p>
        <p className="mt-1 text-[11px] text-slate-400">
          Abre o guarda el diagrama en <code>MonitorRTO.exe</code> (v2.1.0+) y espera un ciclo de sincronización con Turso.
        </p>
      </div>
    );
  }

  const isLight = theme === "light";

  function getEdgeFaultState(edge: DiagramEdge): "offline" | "degraded" | "ok" {
    const d1 = deviceMap.get(edge.from);
    const d2 = deviceMap.get(edge.to);
    if (d1?.state === "offline" || d2?.state === "offline") return "offline";
    if (d1?.state === "degraded" || d2?.state === "degraded") return "degraded";
    return "ok";
  }

  return (
    <div
      ref={containerRef}
      className={`flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs ${
        isFullscreen ? "h-screen rounded-none" : ""
      }`}
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5">
        <div>
          <h3 className="text-xs font-black text-slate-900">
            Diagrama de Red (Solo lectura) — {rigName}
          </h3>
          <p className="text-[11px] text-slate-500">
            Última sincronización: {formatRelativeTime(entry?.updatedAt)} · Arrastra para mover · Rueda para zoom
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
            title={isLight ? "Cambiar a modo oscuro" : "Cambiar a modo claro"}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {isLight ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5 text-amber-500" />}
            {isLight ? "Oscuro" : "Claro"}
          </button>
          <button
            type="button"
            onClick={handleFitView}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-[11px] font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            Ajustar
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            title="Pantalla completa"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Expand className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Infinite Pan & Zoom Canvas (matches desktop NetworkDiagramView) */}
      <div
        ref={canvasRef}
        onPointerDown={(e) => {
          if (e.button !== 0 && e.button !== 1) return;
          setPanning({
            startX: e.clientX,
            startY: e.clientY,
            origX: panRef.current.x,
            origY: panRef.current.y,
          });
          try {
            canvasRef.current?.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
        }}
        onPointerMove={(e) => {
          if (!panning) return;
          applyViewport(zoomRef.current, {
            x: panning.origX + (e.clientX - panning.startX),
            y: panning.origY + (e.clientY - panning.startY),
          });
        }}
        onPointerUp={() => setPanning(null)}
        onPointerCancel={() => setPanning(null)}
        className={`relative w-full overflow-hidden select-none touch-none ${
          isLight ? "bg-slate-50" : "bg-slate-950"
        } ${isFullscreen ? "flex-1 min-h-0" : "h-[600px]"} ${
          panning ? "cursor-grabbing" : "cursor-grab"
        }`}
        style={{
          backgroundImage: isLight
            ? "radial-gradient(rgba(100, 116, 139, 0.28) 1px, transparent 1px)"
            : "radial-gradient(rgba(148, 163, 184, 0.16) 1px, transparent 1px)",
          backgroundSize: `${20 * zoom}px ${20 * zoom}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
        }}
      >
        {/* Floating Zoom Controls */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className={`absolute bottom-3 left-3 z-30 flex items-center gap-1 rounded-xl border p-1 shadow-xl backdrop-blur-md ${
            isLight
              ? "border-slate-300 bg-white/95 text-slate-800"
              : "border-slate-700/80 bg-slate-900/95 text-white"
          }`}
        >
          <button
            type="button"
            onClick={() => applyViewport(zoomRef.current - 0.15, panRef.current)}
            className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-slate-500/20 cursor-pointer"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[44px] text-center font-mono text-[11px] font-bold">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => applyViewport(zoomRef.current + 0.15, panRef.current)}
            className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-slate-500/20 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Transformed World Layer */}
        <div
          className="relative origin-top-left"
          style={{
            width: 3000,
            height: 2000,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
        >
          {/* LAYER 1: Trailer Zones */}
          {parsed.trailers.map((tr) => {
            const insideDevs = devices.filter((d) => {
              const p = getNodePos(d.id);
              const cx = p.x + 82;
              const cy = p.y + 26;
              return cx >= tr.x && cx <= tr.x + tr.width && cy >= tr.y && cy <= tr.y + tr.height;
            });
            const anyOffline = insideDevs.some((d) => d.state === "offline");
            const allOffline = insideDevs.length > 0 && insideDevs.every((d) => d.state === "offline");
            const borderColor = allOffline
              ? "#f43f5e"
              : anyOffline
                ? "#f59e0b"
                : tr.color || "#38bdf8";

            return (
              <div
                key={tr.id}
                style={{
                  left: tr.x,
                  top: tr.y,
                  width: tr.width,
                  height: tr.height,
                  borderColor: `${borderColor}88`,
                  backgroundColor: allOffline
                    ? isLight
                      ? "rgba(225, 29, 72, 0.08)"
                      : "rgba(136, 19, 55, 0.16)"
                    : isLight
                      ? "rgba(255, 255, 255, 0.72)"
                      : "rgba(30, 41, 59, 0.35)",
                }}
                className="pointer-events-none absolute rounded-2xl border-2 border-dashed"
              >
                <div className="flex items-center gap-1.5 px-3 py-1.5">
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider ${
                      isLight ? "text-slate-900" : "text-white"
                    }`}
                    style={{ backgroundColor: isLight ? `${borderColor}28` : `${borderColor}40` }}
                  >
                    {tr.name}
                  </span>
                  {anyOffline && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-1.5 py-0.5 text-[9px] font-black text-white animate-pulse">
                      <AlertTriangle className="h-2.5 w-2.5" />
                      FALLO
                    </span>
                  )}
                </div>
              </div>
            );
          })}

          {/* LAYER 2: Orthogonal SVG Cables + Label Pills */}
          <svg
            className="pointer-events-none absolute inset-0 z-[15] h-full w-full overflow-visible"
            style={{ overflow: "visible" }}
          >
            {parsed.edges.map((edge) => {
              const a = getNodeCenter(edge.from);
              const b = getNodeCenter(edge.to);
              const { d, midX, midY } = computeEdgeGeometry(
                a.cx,
                a.cy,
                b.cx,
                b.cy,
                edge.bend || "vh",
                edge.waypoints
              );
              const fault = getEdgeFaultState(edge);
              const style = CABLE_STYLES[edge.cable || "internal"] || CABLE_STYLES.internal;
              const stroke =
                fault === "offline"
                  ? "#f43f5e"
                  : fault === "degraded"
                    ? "#f59e0b"
                    : edge.color || style.color;
              const badgeText =
                fault === "offline"
                  ? "⚠ FALLO"
                  : edge.label?.trim() || (edge.cable === "outdoor" ? "EXTERIOR" : "");

              return (
                <g key={edge.id}>
                  {edge.cable === "outdoor" && (
                    <path
                      d={d}
                      fill="none"
                      stroke={stroke}
                      strokeOpacity={0.22}
                      strokeWidth={style.width + 6}
                      strokeLinejoin="round"
                    />
                  )}
                  <path
                    d={d}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={style.width}
                    strokeDasharray={style.dash}
                    strokeLinejoin="round"
                    className={fault === "offline" ? "animate-pulse" : ""}
                  />
                  {badgeText && (() => {
                    const labelShort = badgeText.slice(0, 26);
                    const pillW = Math.max(66, Math.round(labelShort.length * 5.6 + 14));
                    return (
                      <g transform={`translate(${midX}, ${midY})`}>
                        <rect
                          x={-pillW / 2}
                          y={-9}
                          width={pillW}
                          height={18}
                          rx={5}
                          fill={fault === "offline" ? "#e11d48" : isLight ? "#ffffff" : "#0f172a"}
                          stroke={stroke}
                          strokeWidth={1.2}
                        />
                        <text
                          x={0}
                          y={3}
                          textAnchor="middle"
                          fill={fault === "offline" ? "#ffffff" : isLight ? "#0f172a" : "#ffffff"}
                          fontSize={8.5}
                          fontWeight={900}
                          fontFamily="monospace"
                        >
                          {labelShort}
                        </text>
                      </g>
                    );
                  })()}
                </g>
              );
            })}
          </svg>

          {/* LAYER 3: PC Monitor Root Node */}
          {parsed.positions["node-monitor-root"] && (() => {
            const p = getNodePos("node-monitor-root");
            return (
              <div
                style={{ left: p.x, top: p.y, width: 190 }}
                className={`absolute z-[30] flex items-center gap-2 rounded-2xl border border-blue-500/80 px-3 py-2 shadow-lg ${
                  isLight ? "bg-white text-slate-900" : "bg-slate-900 text-white"
                }`}
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-500/20 text-blue-400">
                  <Monitor className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[10px] font-black uppercase">PC MONITOR</div>
                  <div className={`truncate text-[9px] font-bold ${isLight ? "text-blue-600" : "text-blue-300"}`}>
                    {rigName}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* LAYER 4: Passive Infrastructure Nodes */}
          {parsed.infraNodes.map((inf) => (
            <div
              key={inf.id}
              style={{ left: inf.x, top: inf.y, width: 152 }}
              className={`absolute z-[30] flex items-center gap-2 rounded-xl border px-2.5 py-2 shadow-md ${
                isLight
                  ? "border-sky-300 bg-white text-slate-900"
                  : "border-cyan-500/70 bg-slate-900/95 text-white"
              }`}
            >
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400">
                <NodeIcon kind={inf.kind || "switch"} className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-[10px] font-black">{inf.name}</div>
                <div className={`text-[8.5px] font-bold uppercase ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                  {inf.kind || "infra"}
                </div>
              </div>
            </div>
          ))}

          {/* LAYER 5: Monitored Device Nodes */}
          {devices.map((dev) => {
            if (!parsed.positions[dev.id]) return null;
            const p = parsed.positions[dev.id];
            const isOff = dev.state === "offline";
            const isDeg = dev.state === "degraded";
            const isMaint = dev.state === "maintenance" || Boolean(dev.maintenanceUntil);
            const cardColor = isMaint
              ? isLight
                ? "border-sky-400 bg-sky-50 text-slate-900"
                : "border-sky-500 bg-sky-950/90 text-white"
              : isOff
                ? isLight
                  ? "border-rose-400 bg-rose-50 text-slate-900"
                  : "border-rose-500 bg-rose-950/95 text-white"
                : isDeg
                  ? isLight
                    ? "border-amber-400 bg-amber-50 text-slate-900"
                    : "border-amber-400 bg-amber-950/90 text-white"
                  : isLight
                    ? "border-emerald-300 bg-white text-slate-900"
                    : "border-emerald-500/70 bg-slate-900/95 text-white";

            return (
              <div
                key={dev.id}
                style={{ left: p.x, top: p.y, width: 164 }}
                className={`absolute z-[30] rounded-xl border px-2.5 py-2 shadow-md ${cardColor}`}
              >
                <div className="flex items-center gap-2">
                  <div
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                      isOff
                        ? "bg-rose-500/20 text-rose-400"
                        : isDeg
                          ? "bg-amber-500/20 text-amber-400"
                          : isMaint
                            ? "bg-sky-500/20 text-sky-400"
                            : "bg-emerald-500/15 text-emerald-400"
                    }`}
                  >
                    <NodeIcon kind={dev.icon} className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-[10px] font-black">{dev.name}</span>
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          isMaint
                            ? "bg-sky-400"
                            : isOff
                              ? "bg-rose-500 animate-pulse"
                              : isDeg
                                ? "bg-amber-400"
                                : "bg-emerald-500"
                        }`}
                      />
                    </div>
                    <div
                      className={`mt-0.5 flex items-center justify-between font-mono text-[9px] ${
                        isLight ? "text-slate-600" : "text-slate-300"
                      }`}
                    >
                      <span className="truncate">{dev.host}</span>
                      <span
                        className={
                          isOff
                            ? "font-black text-rose-500"
                            : isMaint
                              ? "font-black text-sky-500"
                              : "font-bold text-emerald-500"
                        }
                      >
                        {isMaint
                          ? "MANT"
                          : isOff
                            ? "OFF"
                            : dev.latencyMs !== null
                              ? `${dev.latencyMs.toFixed(0)}ms`
                              : "..."}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
