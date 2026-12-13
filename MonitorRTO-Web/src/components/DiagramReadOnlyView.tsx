"use client";

import { useState } from "react";
import { Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { formatRelativeTime, type DeviceRow } from "./types";

interface DiagramPos {
  x: number;
  y: number;
}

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
  color?: string;
  label?: string;
}

interface DiagramReadOnlyViewProps {
  rigName: string;
  entry: { diagram: unknown; updatedAt: string } | null;
  devices: DeviceRow[];
}

export function DiagramReadOnlyView({
  rigName,
  entry,
  devices,
}: DiagramReadOnlyViewProps) {
  const [zoom, setZoom] = useState(0.75);

  if (!entry || !entry.diagram || typeof entry.diagram !== "object") {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center text-xs text-slate-500">
        <p className="font-bold text-slate-700">
          Sin diagrama sincronizado para {rigName}.
        </p>
        <p className="mt-1 text-[11px] text-slate-400">
          Guarda o abre el diagrama en <code>MonitorRTO.exe</code> (v2.1.0+) y espera un ciclo de sincronización con Turso.
        </p>
      </div>
    );
  }

  const raw = entry.diagram as Record<string, unknown>;
  const dataObj = (raw.data && typeof raw.data === "object"
    ? (raw.data as Record<string, unknown>)
    : raw) as Record<string, unknown>;
  const positions = (raw.positions && typeof raw.positions === "object"
    ? (raw.positions as Record<string, DiagramPos>)
    : {}) as Record<string, DiagramPos>;

  const trailers = Array.isArray(dataObj.trailers) ? (dataObj.trailers as TrailerBox[]) : [];
  const infraNodes = Array.isArray(dataObj.infraNodes) ? (dataObj.infraNodes as InfraNode[]) : [];
  const edges = Array.isArray(dataObj.edges) ? (dataObj.edges as DiagramEdge[]) : [];

  const nodeCoords = new Map<string, { x: number; y: number }>();
  for (const inf of infraNodes) {
    nodeCoords.set(inf.id, { x: inf.x + 70, y: inf.y + 24 });
  }
  for (const [id, pos] of Object.entries(positions)) {
    if (pos && typeof pos.x === "number" && typeof pos.y === "number") {
      nodeCoords.set(id, { x: pos.x + 75, y: pos.y + 30 });
    }
  }

  const deviceMap = new Map(devices.map((d) => [d.id, d]));

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5">
        <div>
          <h3 className="text-xs font-black text-slate-900">
            Diagrama de Red (Solo lectura) — {rigName}
          </h3>
          <p className="text-[11px] text-slate-500">
            Última sincronización: {formatRelativeTime(entry.updatedAt)} · Estado de equipos en vivo
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.35, Number((z - 0.1).toFixed(2))))}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
            title="Alejar"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-12 text-center font-mono text-[11px] font-bold text-slate-600">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.1).toFixed(2))))}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
            title="Acercar"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(0.75)}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>
      </div>

      <div className="overflow-auto bg-slate-950 p-4" style={{ maxHeight: "70vh" }}>
        <div
          className="relative origin-top-left"
          style={{
            width: 1650,
            height: 1120,
            transform: `scale(${zoom})`,
          }}
        >
          {/* Trailers / Zones */}
          {trailers.map((tr) => (
            <div
              key={tr.id}
              className="absolute rounded-2xl border-2 border-dashed p-2.5"
              style={{
                left: tr.x,
                top: tr.y,
                width: tr.width,
                height: tr.height,
                borderColor: tr.color || "#3b82f6",
                backgroundColor: `${tr.color || "#3b82f6"}14`,
              }}
            >
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider"
                style={{ color: tr.color || "#93c5fd" }}
              >
                {tr.name}
              </span>
            </div>
          ))}

          {/* Orthogonal Edges SVG */}
          <svg
            width={1650}
            height={1120}
            className="pointer-events-none absolute inset-0"
          >
            {edges.map((e) => {
              const a = nodeCoords.get(e.from);
              const b = nodeCoords.get(e.to);
              if (!a || !b) return null;
              const midX = (a.x + b.x) / 2;
              const d = `M ${a.x} ${a.y} L ${midX} ${a.y} L ${midX} ${b.y} L ${b.x} ${b.y}`;
              return (
                <path
                  key={e.id}
                  d={d}
                  fill="none"
                  stroke={e.color || "#60a5fa"}
                  strokeWidth={2.5}
                  strokeOpacity={0.8}
                />
              );
            })}
          </svg>

          {/* Infrastructure Nodes */}
          {infraNodes.map((inf) => (
            <div
              key={inf.id}
              className="absolute flex min-w-[140px] flex-col rounded-xl border border-slate-700 bg-slate-900/95 px-2.5 py-1.5 text-white shadow"
              style={{ left: inf.x, top: inf.y }}
            >
              <span className="text-[9px] font-black uppercase tracking-wider text-cyan-400">
                {inf.kind || "infra"}
              </span>
              <span className="text-[11px] font-bold">{inf.name}</span>
            </div>
          ))}

          {/* Live Monitored Devices */}
          {Object.entries(positions).map(([id, pos]) => {
            const dev = deviceMap.get(id);
            if (!dev || !pos) return null;
            const isOff = dev.state === "offline";
            const isDeg = dev.state === "degraded";
            const isMaint = dev.state === "maintenance";
            const borderCls = isOff
              ? "border-rose-500 bg-rose-950/90"
              : isDeg
                ? "border-amber-400 bg-amber-950/90"
                : isMaint
                  ? "border-slate-500 bg-slate-800/90"
                  : "border-emerald-500 bg-slate-900/95";
            return (
              <div
                key={id}
                className={`absolute flex w-[155px] flex-col rounded-xl border-2 px-2.5 py-2 text-white shadow-lg ${borderCls}`}
                style={{ left: pos.x, top: pos.y }}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-[11px] font-black">{dev.name}</span>
                  <span
                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                      isOff
                        ? "bg-rose-500 animate-pulse"
                        : isDeg
                          ? "bg-amber-400"
                          : isMaint
                            ? "bg-slate-400"
                            : "bg-emerald-400"
                    }`}
                  />
                </div>
                <span className="truncate font-mono text-[10px] text-slate-300">
                  {dev.host}
                </span>
                <span className="mt-0.5 font-mono text-[10px] font-bold text-slate-200">
                  {isOff
                    ? "CAÍDO"
                    : isMaint
                      ? "MANTENIMIENTO"
                      : dev.latencyMs !== null
                        ? `${dev.latencyMs.toFixed(1)} ms`
                        : "OK"}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
