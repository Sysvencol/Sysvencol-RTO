import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Box,
  Cable,
  CornerDownRight,
  Download,
  Expand,
  FileJson,
  Hand,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  MousePointer2,
  Network,
  Plus,
  Redo2,
  RotateCcw,
  Router,
  Sun,
  Trash2,
  Undo2,
  Upload,
  Wifi,
} from "lucide-react";
import { saveExportedFile } from "../api";
import type {
  BendMode,
  CableKind,
  DiagramCustomEdge,
  DiagramData,
  DiagramInfraNode,
  DiagramPos,
  DiagramTrailer,
  LiveDeviceState,
  MonitorSnapshot,
} from "../types";
import { DeviceIllustration } from "./DeviceIllustration";

interface NetworkDiagramViewProps {
  snapshot: MonitorSnapshot;
  initialData: DiagramData | null;
  legacyPositions: Record<string, DiagramPos>;
  onSaveData: (data: DiagramData) => Promise<void>;
  onEditDevice: (item: LiveDeviceState) => void;
}

const CABLE_STYLES: Record<
  CableKind,
  { label: string; short: string; dash?: string; width: number; color: string }
> = {
  internal: { label: "UTP Interno", short: "UTP", width: 2.2, color: "#10b981" },
  outdoor: { label: "Cable Exterior", short: "EXTERIOR", width: 3.5, color: "#0284c7" },
  fiber: { label: "Fibra Óptica", short: "FIBRA", width: 2.8, color: "#f59e0b" },
  wireless: { label: "Enlace Radio", short: "RADIO", dash: "6 5", width: 2.2, color: "#a855f7" },
};

const BEND_CYCLE: BendMode[] = ["vh", "hv", "lv", "lh"];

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

function subnetOf(host: string): string {
  const parts = host.trim().split(".");
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.0/24`;
  return "Otros";
}

function normalizeInitialData(
  initialData: DiagramData | null,
  legacyPositions: Record<string, DiagramPos>
): DiagramData {
  if (initialData) {
    return {
      positions: initialData.positions || {},
      trailers: initialData.trailers || [],
      infraNodes: initialData.infraNodes || [],
      edges: initialData.edges || [],
      theme: initialData.theme || "dark",
    };
  }
  return {
    positions: legacyPositions || {},
    trailers: [],
    infraNodes: [],
    edges: [],
    theme: "dark",
  };
}

export function NetworkDiagramView({
  snapshot,
  initialData,
  legacyPositions,
  onSaveData,
  onEditDevice,
}: NetworkDiagramViewProps) {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [data, setData] = useState<DiagramData>(() =>
    normalizeInitialData(initialData, legacyPositions)
  );
  const dataRef = useRef<DiagramData>(data);
  const updateData = useCallback(
    (updater: DiagramData | ((prev: DiagramData) => DiagramData)) => {
      setData((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        dataRef.current = next;
        return next;
      });
    },
    []
  );
  const dragMovedRef = useRef(false);
  const clickedDeviceRef = useRef<LiveDeviceState | null>(null);

  const captureCanvasPointer = useCallback((pointerId: number) => {
    try {
      canvasRef.current?.setPointerCapture(pointerId);
    } catch {
      // ignore if pointer already released
    }
  }, []);

  // Interactive modes
  const [toolMode, setToolMode] = useState<"select" | "pan">("select");
  const [spacePanning, setSpacePanning] = useState(false);
  const spacePanningRef = useRef(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [connectMode, setConnectMode] = useState(false);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [activeCable, setActiveCable] = useState<CableKind>("internal");
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const showNotice = useCallback((ok: boolean, text: string) => {
    setStatusNotice({ ok, text });
    window.setTimeout(() => {
      setStatusNotice((prev) => (prev?.text === text ? null : prev));
    }, 6000);
  }, []);

  // Excalidraw-style infinite viewport (pan + zoom + fullscreen)
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const panRef = useRef(pan);
  const zoomRef = useRef(zoom);
  const activeTouchPointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; zoom: number; midX: number; midY: number; panX: number; panY: number } | null>(null);

  const applyViewport = useCallback((nextZoom: number, nextPan: { x: number; y: number }) => {
    const clampedZoom = Math.max(0.25, Math.min(3.0, nextZoom));
    zoomRef.current = clampedZoom;
    panRef.current = nextPan;
    setZoom(clampedZoom);
    setPan(nextPan);
  }, []);

  const toggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => {
      const next = !prev;
      if (next) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // Undo / Redo history stack (up to 40 steps)
  const [past, setPast] = useState<DiagramData[]>([]);
  const [future, setFuture] = useState<DiagramData[]>([]);
  const dragBeforeRef = useRef<DiagramData | null>(null);

  const [dragState, setDragState] = useState<{
    kind: "pan" | "marquee" | "multi" | "node" | "trailer" | "trailer-resize" | "waypoint";
    id: string;
    wpIndex?: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW?: number;
    origH?: number;
    multiOrigins?: {
      nodes: Record<string, DiagramPos>;
      trailers: Record<string, DiagramPos>;
      edgeWaypoints: Record<string, DiagramPos[]>;
    };
    marqueeBaseSelection?: string[];
    moved: boolean;
  } | null>(null);

  const persistWithHistory = useCallback(
    (next: DiagramData, prevOverride?: DiagramData) => {
      const snapshotPrev = prevOverride ?? dataRef.current;
      setPast((p) => [...p.slice(-39), snapshotPrev]);
      setFuture([]);
      updateData(next);
      void onSaveData(next);
    },
    [onSaveData, updateData]
  );

  const handleUndo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const previous = p[p.length - 1];
      setFuture((f) => [dataRef.current, ...f.slice(0, 39)]);
      updateData(previous);
      void onSaveData(previous);
      return p.slice(0, -1);
    });
  }, [onSaveData, updateData]);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setPast((p) => [...p.slice(-39), dataRef.current]);
      updateData(next);
      void onSaveData(next);
      return f.slice(1);
    });
  }, [onSaveData, updateData]);

  function persist(next: DiagramData) {
    persistWithHistory(next);
  }

  // Compute default auto-layout positions for monitor & devices
  const defaultPositions = useMemo(() => {
    const map: Record<string, DiagramPos> = {};
    const canvasW = 980;
    map["node-monitor-root"] = { x: canvasW / 2 - 92, y: 26 };

    const bySubnet = new Map<string, LiveDeviceState[]>();
    for (const item of snapshot.devices) {
      const sub = subnetOf(item.device.host);
      const list = bySubnet.get(sub) ?? [];
      list.push(item);
      bySubnet.set(sub, list);
    }

    const subnets = Array.from(bySubnet.entries());
    const colW = Math.max(240, canvasW / Math.max(1, subnets.length));
    subnets.forEach(([, items], sIdx) => {
      const centerX = sIdx * colW + colW / 2;
      const cols = items.length > 3 ? 2 : 1;
      items.forEach((item, dIdx) => {
        const col = dIdx % cols;
        const row = Math.floor(dIdx / cols);
        const dx = cols === 2 ? (col === 0 ? -92 : 92) : 0;
        map[item.device.id] = {
          x: Math.max(16, centerX + dx - 76),
          y: 168 + row * 94,
        };
      });
    });

    return map;
  }, [snapshot.devices]);

  function getNodePos(id: string): DiagramPos {
    const infra = data.infraNodes.find((n) => n.id === id);
    if (infra) return { x: infra.x, y: infra.y };
    return data.positions[id] ?? defaultPositions[id] ?? { x: 80, y: 120 };
  }

  // Compute live state per device ID
  const deviceMap = useMemo(() => {
    const m = new Map<string, LiveDeviceState>();
    for (const d of snapshot.devices) m.set(d.device.id, d);
    return m;
  }, [snapshot.devices]);

  // If user has custom edges, render those; otherwise auto-connect Monitor -> devices with 90Â° orthogonal lines!
  const effectiveEdges: (DiagramCustomEdge & { isAuto?: boolean })[] = useMemo(() => {
    if (data.edges.length > 0) return data.edges;
    return snapshot.devices.map((d) => ({
      id: `auto-${d.device.id}`,
      from: "node-monitor-root",
      to: d.device.id,
      cable: d.probedVia ? "outdoor" : "internal",
      bend: "vh",
      isAuto: true,
    }));
  }, [data.edges, snapshot.devices]);

  // Infer health of passive infra nodes (Switches/Routers/Antennas) from connected devices!
  const infraHealth = useMemo(() => {
    const map = new Map<string, "online" | "degraded" | "offline" | "idle">();
    for (const infra of data.infraNodes) {
      const connectedDevIds = effectiveEdges
        .filter((e) => e.from === infra.id || e.to === infra.id)
        .map((e) => (e.from === infra.id ? e.to : e.from))
        .filter((id) => deviceMap.has(id));

      if (connectedDevIds.length === 0) {
        map.set(infra.id, "idle");
      } else {
        const states = connectedDevIds.map((id) => deviceMap.get(id)!.state);
        if (states.every((s) => s === "offline")) map.set(infra.id, "offline");
        else if (states.some((s) => s === "offline" || s === "degraded")) map.set(infra.id, "degraded");
        else map.set(infra.id, "online");
      }
    }
    return map;
  }, [data.infraNodes, effectiveEdges, deviceMap]);

  function getNodeCenter(id: string): { cx: number; cy: number } {
    const p = getNodePos(id);
    if (id === "node-monitor-root") return { cx: p.x + 92, cy: p.y + 30 };
    if (data.infraNodes.some((n) => n.id === id)) return { cx: p.x + 70, cy: p.y + 26 };
    return { cx: p.x + 76, cy: p.y + 30 };
  }

  function getEdgeFaultState(edge: DiagramCustomEdge): "online" | "degraded" | "offline" {
    const devA = deviceMap.get(edge.from);
    const devB = deviceMap.get(edge.to);
    const infA = infraHealth.get(edge.from);
    const infB = infraHealth.get(edge.to);
    if (devA?.state === "offline" || devB?.state === "offline" || infA === "offline" || infB === "offline") {
      return "offline";
    }
    if (devA?.state === "degraded" || devB?.state === "degraded" || infA === "degraded" || infB === "degraded") {
      return "degraded";
    }
    return "online";
  }

  // Add Trailer zone
  function handleAddTrailer() {
    const name = window.prompt("Nombre del Trailer / Caseta:", `Trailer ${data.trailers.length + 1}`);
    if (!name?.trim()) return;
    const newTrailer: DiagramTrailer = {
      id: `tr-${Date.now().toString(36)}`,
      name: name.trim(),
      x: 40 + (data.trailers.length % 3) * 290,
      y: 120 + Math.floor(data.trailers.length / 3) * 200,
      width: 260,
      height: 190,
      color: "#38bdf8",
    };
    persist({ ...data, trailers: [...data.trailers, newTrailer] });
  }

  // Add Infrastructure Node (Switch, Router, Antenna, Patch Panel)
  function handleAddInfra(kind: DiagramInfraNode["kind"]) {
    const defaultLabel =
      kind === "switch"
        ? `Switch ${data.infraNodes.length + 1}`
        : kind === "router"
          ? "MikroTik Router"
          : kind === "antenna"
            ? "Antena / Radio"
            : "Caja Empalme";
    const name = window.prompt("Nombre del elemento:", defaultLabel);
    if (!name?.trim()) return;
    const node: DiagramInfraNode = {
      id: `inf-${Date.now().toString(36)}`,
      name: name.trim(),
      kind,
      x: 400 + (data.infraNodes.length % 4) * 40,
      y: 110 + (data.infraNodes.length % 3) * 40,
    };
    persist({ ...data, infraNodes: [...data.infraNodes, node] });
  }

  function handleNodeClickForConnect(nodeId: string) {
    if (!connectMode) return false;
    if (!connectFrom) {
      setConnectFrom(nodeId);
      return true;
    }
    if (connectFrom === nodeId) {
      setConnectFrom(null);
      return true;
    }
    // Create new 90-degree orthogonal cable!
    const edge: DiagramCustomEdge = {
      id: `edge-${Date.now().toString(36)}`,
      from: connectFrom,
      to: nodeId,
      cable: activeCable,
      bend: "vh",
      label: activeCable === "outdoor" ? "EXTERIOR" : "",
    };
    persist({ ...data, edges: [...data.edges, edge] });
    setConnectFrom(null);
    setSelectedEdgeId(edge.id);
    return true;
  }

  // Non-passive native wheel listener for Trackpad Pinch-to-Zoom, 2-Finger Pan, and Mouse Wheel Zoom
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const rect = el.getBoundingClientRect();
      const curZoom = zoomRef.current;
      const curPan = panRef.current;

      // 1) Trackpad pinch-to-zoom in Chromium/WebView2 ALWAYS sets ctrlKey = true (or metaKey)
      const isPinchOrCtrlZoom = e.ctrlKey || e.metaKey;

      // 2) Physical notched mouse wheel on Windows sends deltaMode !== 0 OR exact multiples of 100/120 with deltaX === 0
      const absY = Math.abs(e.deltaY);
      const isNotchedMouseWheel =
        !isPinchOrCtrlZoom &&
        e.deltaX === 0 &&
        (e.deltaMode !== 0 ||
          (Number.isInteger(e.deltaY) &&
            absY >= 100 &&
            (absY % 100 === 0 || absY % 120 === 0)));

      if (isPinchOrCtrlZoom || isNotchedMouseWheel) {
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        // Normalize deltaY for both smooth trackpad pinch (small values) and notched wheel (100/120)
        let zoomFactor: number;
        if (isPinchOrCtrlZoom) {
          const normalizedDelta =
            e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 100 : e.deltaY;
          const clamped = Math.max(-50, Math.min(50, normalizedDelta));
          zoomFactor = Math.exp(-clamped * 0.015);
        } else {
          zoomFactor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        }

        const nextZoom = Math.max(0.25, Math.min(3.0, curZoom * zoomFactor));
        const ratio = nextZoom / curZoom;
        const nextPan = {
          x: mouseX - (mouseX - curPan.x) * ratio,
          y: mouseY - (mouseY - curPan.y) * ratio,
        };
        applyViewport(nextZoom, nextPan);
      } else {
        // Trackpad 2-finger smooth pan (horizontal + vertical)
        const mult = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
        applyViewport(curZoom, {
          x: curPan.x - e.deltaX * mult,
          y: curPan.y - e.deltaY * mult,
        });
      }
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [applyViewport]);

  const handleZoomBy = useCallback(
    (delta: number) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      const cx = rect ? rect.width / 2 : 480;
      const cy = rect ? rect.height / 2 : 280;
      const curZoom = zoomRef.current;
      const curPan = panRef.current;
      const nextZoom = Math.max(0.25, Math.min(3.0, Number((curZoom + delta).toFixed(2))));
      const ratio = nextZoom / curZoom;
      applyViewport(nextZoom, {
        x: cx - (cx - curPan.x) * ratio,
        y: cy - (cy - curPan.y) * ratio,
      });
    },
    [applyViewport]
  );

  function handleFitView() {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) {
      applyViewport(1, { x: 0, y: 0 });
      return;
    }
    const allIds = [
      "node-monitor-root",
      ...snapshot.devices.map((d) => d.device.id),
      ...data.infraNodes.map((n) => n.id),
    ];
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const id of allIds) {
      const p = getNodePos(id);
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x + 190);
      maxY = Math.max(maxY, p.y + 80);
    }
    for (const tr of data.trailers) {
      minX = Math.min(minX, tr.x);
      minY = Math.min(minY, tr.y);
      maxX = Math.max(maxX, tr.x + tr.width);
      maxY = Math.max(maxY, tr.y + tr.height);
    }
    if (!Number.isFinite(minX)) {
      applyViewport(1, { x: 0, y: 0 });
      return;
    }
    const pad = 40;
    const contentW = Math.max(200, maxX - minX + pad * 2);
    const contentH = Math.max(150, maxY - minY + pad * 2);
    const nextZoom = Math.max(
      0.25,
      Math.min(1.4, Math.min(rect.width / contentW, rect.height / contentH))
    );
    const nextX = (rect.width - (maxX - minX) * nextZoom) / 2 - minX * nextZoom;
    const nextY = (rect.height - (maxY - minY) * nextZoom) / 2 - minY * nextZoom;
    applyViewport(Number(nextZoom.toFixed(2)), {
      x: Math.round(nextX),
      y: Math.round(nextY),
    });
  }

  // Auto-fit diagram cleanly on first mount so the full camp layout is centered immediately
  const didInitialFitRef = useRef(false);
  useEffect(() => {
    if (didInitialFitRef.current) return;
    const t = window.setTimeout(() => {
      if (canvasRef.current && !didInitialFitRef.current) {
        didInitialFitRef.current = true;
        handleFitView();
      }
    }, 60);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function clientToWorld(clientX: number, clientY: number): DiagramPos {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - panRef.current.x) / zoomRef.current,
      y: (clientY - rect.top - panRef.current.y) / zoomRef.current,
    };
  }

  // Drag, Marquee Box-Selection & Touch-Pinch handlers (zoom-compensated + 10px snap)
  function startCanvasPan(e: React.PointerEvent) {
    if (e.pointerType === "touch") {
      activeTouchPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchPointers.current.size === 2) {
        const pts = Array.from(activeTouchPointers.current.values());
        const rect = canvasRef.current?.getBoundingClientRect();
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) / 2 - (rect?.left ?? 0);
        const midY = (pts[0].y + pts[1].y) / 2 - (rect?.top ?? 0);
        pinchStartRef.current = {
          dist: Math.max(10, dist),
          zoom: zoomRef.current,
          midX,
          midY,
          panX: panRef.current.x,
          panY: panRef.current.y,
        };
        setDragState(null);
        setMarquee(null);
        return;
      }
    }
    if (e.button !== 0 && e.button !== 1) return;
    setSelectedEdgeId(null);

    const shouldPan = e.button === 1 || toolMode === "pan" || spacePanningRef.current;
    dragMovedRef.current = false;
    clickedDeviceRef.current = null;
    if (shouldPan) {
      setDragState({
        kind: "pan",
        id: "canvas",
        startX: e.clientX,
        startY: e.clientY,
        origX: panRef.current.x,
        origY: panRef.current.y,
        moved: false,
      });
      captureCanvasPointer(e.pointerId);
      return;
    }

    // Marquee square selection (Excalidraw-style)
    const wp = clientToWorld(e.clientX, e.clientY);
    const baseSel = e.shiftKey ? [...selectedIds] : [];
    if (!e.shiftKey) {
      setSelectedIds([]);
    }
    setMarquee({ x1: wp.x, y1: wp.y, x2: wp.x, y2: wp.y });
    setDragState({
      kind: "marquee",
      id: "marquee",
      startX: e.clientX,
      startY: e.clientY,
      origX: wp.x,
      origY: wp.y,
      marqueeBaseSelection: baseSel,
      moved: false,
    });
    captureCanvasPointer(e.pointerId);
  }

  function startDrag(
    e: React.PointerEvent,
    kind: "node" | "trailer" | "trailer-resize",
    id: string,
    origX: number,
    origY: number,
    origW?: number,
    origH?: number,
    deviceItem?: LiveDeviceState
  ) {
    if (e.button !== 0) return;
    if (toolMode === "pan" || spacePanningRef.current) return;
    e.stopPropagation();
    if (kind === "node" && connectMode) {
      handleNodeClickForConnect(id);
      return;
    }

    // Shift+Click toggles selection of this node/trailer
    if (kind !== "trailer-resize" && e.shiftKey) {
      setSelectedIds((prev) =>
        prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
      );
      return;
    }

    dragMovedRef.current = false;
    clickedDeviceRef.current = deviceItem ?? null;

    // If dragging an item that is part of a multi-selection, move ALL selected items together!
    if (kind !== "trailer-resize" && selectedIds.includes(id) && selectedIds.length > 1) {
      const selSet = new Set(selectedIds);
      const nodes: Record<string, DiagramPos> = {};
      const trailers: Record<string, DiagramPos> = {};
      const edgeWaypoints: Record<string, DiagramPos[]> = {};
      const curData = dataRef.current;

      for (const sid of selectedIds) {
        const tr = curData.trailers.find((t) => t.id === sid);
        if (tr) {
          trailers[sid] = { x: tr.x, y: tr.y };
        } else {
          const pos = getNodePos(sid);
          nodes[sid] = { x: pos.x, y: pos.y };
        }
      }
      for (const ed of curData.edges) {
        if (ed.waypoints && ed.waypoints.length > 0 && selSet.has(ed.from) && selSet.has(ed.to)) {
          edgeWaypoints[ed.id] = ed.waypoints.map((p) => ({ ...p }));
        }
      }

      dragBeforeRef.current = curData;
      setDragState({
        kind: "multi",
        id,
        startX: e.clientX,
        startY: e.clientY,
        origX,
        origY,
        multiOrigins: { nodes, trailers, edgeWaypoints },
        moved: false,
      });
      captureCanvasPointer(e.pointerId);
      return;
    }

    if (kind !== "trailer-resize") {
      setSelectedIds([id]);
    }
    dragBeforeRef.current = dataRef.current;
    setDragState({
      kind,
      id,
      startX: e.clientX,
      startY: e.clientY,
      origX,
      origY,
      origW,
      origH,
      moved: false,
    });
    captureCanvasPointer(e.pointerId);
  }

  function snap10(v: number): number {
    return Math.round(v / 10) * 10;
  }

  function handlePointerMove(e: React.PointerEvent) {
    if (e.pointerType === "touch" && activeTouchPointers.current.has(e.pointerId)) {
      activeTouchPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchPointers.current.size === 2 && pinchStartRef.current) {
        const pts = Array.from(activeTouchPointers.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const p0 = pinchStartRef.current;
        const nextZoom = Math.max(0.25, Math.min(3.0, p0.zoom * (dist / p0.dist)));
        const ratio = nextZoom / p0.zoom;
        applyViewport(nextZoom, {
          x: p0.midX - (p0.midX - p0.panX) * ratio,
          y: p0.midY - (p0.midY - p0.panY) * ratio,
        });
        return;
      }
    }
    if (!dragState) return;
    const rawDx = e.clientX - dragState.startX;
    const rawDy = e.clientY - dragState.startY;
    if (Math.abs(rawDx) > 3 || Math.abs(rawDy) > 3) {
      dragMovedRef.current = true;
    }

    if (dragState.kind === "pan") {
      applyViewport(zoomRef.current, { x: dragState.origX + rawDx, y: dragState.origY + rawDy });
      return;
    }

    if (dragState.kind === "marquee") {
      const wp = clientToWorld(e.clientX, e.clientY);
      const x1 = dragState.origX;
      const y1 = dragState.origY;
      setMarquee({ x1, y1, x2: wp.x, y2: wp.y });

      const minX = Math.min(x1, wp.x);
      const maxX = Math.max(x1, wp.x);
      const minY = Math.min(y1, wp.y);
      const maxY = Math.max(y1, wp.y);

      const hits = new Set<string>(dragState.marqueeBaseSelection ?? []);
      const overlaps = (rx: number, ry: number, rw: number, rh: number) =>
        rx < maxX && rx + rw > minX && ry < maxY && ry + rh > minY;

      // PC Monitor root
      const mp = getNodePos("node-monitor-root");
      if (overlaps(mp.x, mp.y, 190, 56)) hits.add("node-monitor-root");

      // Devices
      for (const d of snapshot.devices) {
        const dp = getNodePos(d.device.id);
        if (overlaps(dp.x, dp.y, 164, 56)) hits.add(d.device.id);
      }

      // Infra nodes
      for (const inf of dataRef.current.infraNodes) {
        if (overlaps(inf.x, inf.y, 152, 52)) hits.add(inf.id);
      }

      // Trailers: select if marquee touches header bar OR fully wraps the trailer
      for (const tr of dataRef.current.trailers) {
        const touchesHeader = overlaps(tr.x, tr.y, tr.width, 34);
        const enclosesAll =
          minX <= tr.x && maxX >= tr.x + tr.width && minY <= tr.y && maxY >= tr.y + tr.height;
        if (touchesHeader || enclosesAll) hits.add(tr.id);
      }

      setSelectedIds(Array.from(hits));
      return;
    }

    const dx = rawDx / zoomRef.current;
    const dy = rawDy / zoomRef.current;

    if (dragState.kind === "multi" && dragState.multiOrigins) {
      const sdx = snap10(dx);
      const sdy = snap10(dy);
      const { nodes, trailers, edgeWaypoints } = dragState.multiOrigins;
      updateData((prev) => {
        const nextPositions = { ...prev.positions };
        const infraSet = new Set(prev.infraNodes.map((n) => n.id));
        for (const [nid, orig] of Object.entries(nodes)) {
          if (!infraSet.has(nid)) {
            nextPositions[nid] = { x: orig.x + sdx, y: orig.y + sdy };
          }
        }
        const nextInfra = prev.infraNodes.map((n) =>
          nodes[n.id] ? { ...n, x: nodes[n.id].x + sdx, y: nodes[n.id].y + sdy } : n
        );
        const nextTrailers = prev.trailers.map((t) =>
          trailers[t.id] ? { ...t, x: trailers[t.id].x + sdx, y: trailers[t.id].y + sdy } : t
        );
        const nextEdges = prev.edges.map((ed) =>
          edgeWaypoints[ed.id]
            ? {
                ...ed,
                waypoints: edgeWaypoints[ed.id].map((wp) => ({
                  x: wp.x + sdx,
                  y: wp.y + sdy,
                })),
              }
            : ed
        );
        return {
          ...prev,
          positions: nextPositions,
          infraNodes: nextInfra,
          trailers: nextTrailers,
          edges: nextEdges,
        };
      });
      return;
    }

    if (dragState.kind === "waypoint" && dragState.wpIndex !== undefined) {
      const nx = snap10(dragState.origX + dx);
      const ny = snap10(dragState.origY + dy);
      const wpIdx = dragState.wpIndex;
      updateData((prev) => ({
        ...prev,
        edges: prev.edges.map((ed) => {
          if (ed.id !== dragState.id) return ed;
          const nextWps = [...(ed.waypoints || [])];
          nextWps[wpIdx] = { x: nx, y: ny };
          return { ...ed, waypoints: nextWps };
        }),
      }));
    } else if (dragState.kind === "trailer") {
      const nx = snap10(dragState.origX + dx);
      const ny = snap10(dragState.origY + dy);
      updateData((prev) => ({
        ...prev,
        trailers: prev.trailers.map((t) =>
          t.id === dragState.id ? { ...t, x: nx, y: ny } : t
        ),
      }));
    } else if (dragState.kind === "trailer-resize") {
      const nw = Math.max(160, snap10((dragState.origW ?? 260) + dx));
      const nh = Math.max(120, snap10((dragState.origH ?? 190) + dy));
      updateData((prev) => ({
        ...prev,
        trailers: prev.trailers.map((t) =>
          t.id === dragState.id ? { ...t, width: nw, height: nh } : t
        ),
      }));
    } else {
      const nx = snap10(dragState.origX + dx);
      const ny = snap10(dragState.origY + dy);
      const isInfra = dataRef.current.infraNodes.some((n) => n.id === dragState.id);
      if (isInfra) {
        updateData((prev) => ({
          ...prev,
          infraNodes: prev.infraNodes.map((n) =>
            n.id === dragState.id ? { ...n, x: nx, y: ny } : n
          ),
        }));
      } else {
        updateData((prev) => ({
          ...prev,
          positions: { ...prev.positions, [dragState.id]: { x: nx, y: ny } },
        }));
      }
    }
  }

  function handlePointerUp(pointerId?: number) {
    if (pointerId !== undefined) {
      activeTouchPointers.current.delete(pointerId);
      if (activeTouchPointers.current.size < 2) {
        pinchStartRef.current = null;
      }
      try {
        if (canvasRef.current?.hasPointerCapture(pointerId)) {
          canvasRef.current.releasePointerCapture(pointerId);
        }
      } catch {
        // ignore
      }
    }
    if (!dragState) return;
    const kind = dragState.kind;
    const moved = dragMovedRef.current;
    const clickedDev = clickedDeviceRef.current;
    const before = dragBeforeRef.current;
    dragBeforeRef.current = null;
    dragMovedRef.current = false;
    clickedDeviceRef.current = null;
    setDragState(null);
    if (kind === "marquee") {
      setMarquee(null);
      return;
    }
    if (kind !== "pan" && moved) {
      if (before) {
        setPast((p) => [...p.slice(-39), before]);
        setFuture([]);
      }
      void onSaveData(dataRef.current);
    } else if (kind === "node" && clickedDev && !connectMode && selectedIds.length <= 1) {
      onEditDevice(clickedDev);
    }
  }

  const selectedEdge = data.edges.find((e) => e.id === selectedEdgeId) ?? null;

  const updateSelectedEdge = useCallback(
    (patch: Partial<DiagramCustomEdge>) => {
      if (!selectedEdge) return;
      const nextEdges = data.edges.map((e) =>
        e.id === selectedEdge.id ? { ...e, ...patch } : e
      );
      persistWithHistory({ ...data, edges: nextEdges });
    },
    [selectedEdge, data, persistWithHistory]
  );

  const deleteSelectedEdge = useCallback(() => {
    if (!selectedEdge) return;
    persistWithHistory({
      ...data,
      edges: data.edges.filter((e) => e.id !== selectedEdge.id),
    });
    setSelectedEdgeId(null);
  }, [selectedEdge, data, persistWithHistory]);

  // Global Keyboard Shortcuts (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z, R, Delete, Ctrl+0/+/-, Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && key === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((mod && key === "y") || (mod && e.shiftKey && key === "z")) {
        e.preventDefault();
        handleRedo();
      } else if (mod && key === "a") {
        e.preventDefault();
        setSelectedIds([
          "node-monitor-root",
          ...snapshot.devices.map((d) => d.device.id),
          ...data.infraNodes.map((n) => n.id),
          ...data.trailers.map((t) => t.id),
        ]);
      } else if (key === " " && !mod && !e.repeat) {
        e.preventDefault();
        spacePanningRef.current = true;
        setSpacePanning(true);
      } else if (key === "v" && !mod && !e.altKey) {
        setToolMode("select");
      } else if (key === "h" && !mod && !e.altKey) {
        setToolMode("pan");
      } else if (mod && (key === "=" || key === "+")) {
        e.preventDefault();
        handleZoomBy(0.15);
      } else if (mod && key === "-") {
        e.preventDefault();
        handleZoomBy(-0.15);
      } else if (mod && key === "0") {
        e.preventDefault();
        applyViewport(1, { x: 0, y: 0 });
      } else if (e.shiftKey && e.key === "!") {
        e.preventDefault();
        handleFitView();
      } else if (key === "f" && !mod && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        toggleFullscreen();
      } else if (key === "escape") {
        if (connectMode || selectedEdgeId || selectedIds.length > 0) {
          setConnectMode(false);
          setConnectFrom(null);
          setSelectedEdgeId(null);
          setSelectedIds([]);
        } else if (isFullscreen) {
          toggleFullscreen();
        }
      } else if ((key === "delete" || key === "backspace") && selectedEdge) {
        e.preventDefault();
        deleteSelectedEdge();
      } else if (key === "r" && !mod && selectedEdge) {
        e.preventDefault();
        const idx = BEND_CYCLE.indexOf(selectedEdge.bend);
        updateSelectedEdge({ bend: BEND_CYCLE[(idx + 1) % BEND_CYCLE.length] });
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === " ") {
        spacePanningRef.current = false;
        setSpacePanning(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [
    handleUndo,
    handleRedo,
    handleZoomBy,
    applyViewport,
    toggleFullscreen,
    isFullscreen,
    connectMode,
    selectedEdgeId,
    selectedEdge,
    selectedIds,
    snapshot.devices,
    data.infraNodes,
    data.trailers,
    deleteSelectedEdge,
    updateSelectedEdge,
  ]);

  const isLight = data.theme === "light";

  function pointToSegmentDist(p: DiagramPos, a: DiagramPos, b: DiagramPos): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  }

  function handleEdgePointerDown(
    e: React.PointerEvent,
    edge: DiagramCustomEdge & { isAuto?: boolean },
    pts: DiagramPos[],
    innerPts: DiagramPos[],
    allowDirectBend: boolean
  ) {
    if (e.button !== 0) return;
    if (toolMode === "pan" || spacePanningRef.current) return;
    e.stopPropagation();

    // First click selects/promotes the cable cleanly (never stolen by canvas marquee!)
    if (selectedEdgeId !== edge.id || edge.isAuto) {
      setSelectedIds([]);
      selectOrPromoteEdge(edge);
      return;
    }

    // If cable is ALREADY selected and user presses directly on the line, insert & drag a bend point right under cursor!
    if (allowDirectBend && pts.length >= 2) {
      const wp = clientToWorld(e.clientX, e.clientY);
      let bestSeg = 0;
      let bestDist = Infinity;
      for (let i = 0; i < pts.length - 1; i++) {
        const d = pointToSegmentDist(wp, pts[i], pts[i + 1]);
        if (d < bestDist) {
          bestDist = d;
          bestSeg = i;
        }
      }
      insertWaypointAt(e, edge, bestSeg, wp, innerPts);
    }
  }

  function selectOrPromoteEdge(edge: DiagramCustomEdge & { isAuto?: boolean }) {
    if (!edge.isAuto) {
      setSelectedEdgeId(edge.id);
      return;
    }
    const promoted: DiagramCustomEdge[] = effectiveEdges.map((e) => ({
      id: e.isAuto ? `edge-${e.from}-${e.to}` : e.id,
      from: e.from,
      to: e.to,
      cable: e.cable,
      bend: e.bend,
      label: e.label,
      waypoints: e.waypoints,
    }));
    const targetId = `edge-${edge.from}-${edge.to}`;
    persist({ ...data, edges: promoted });
    setSelectedEdgeId(targetId);
  }

  function startWaypointDrag(
    e: React.PointerEvent,
    edge: DiagramCustomEdge,
    wpIndex: number,
    initialInnerPts: DiagramPos[]
  ) {
    if (e.button !== 0) return;
    e.stopPropagation();
    dragBeforeRef.current = dataRef.current;
    dragMovedRef.current = false;
    clickedDeviceRef.current = null;
    if (!edge.waypoints || edge.waypoints.length === 0) {
      updateData((prev) => ({
        ...prev,
        edges: prev.edges.map((ed) =>
          ed.id === edge.id ? { ...ed, waypoints: initialInnerPts.map((p) => ({ ...p })) } : ed
        ),
      }));
    }
    const orig = initialInnerPts[wpIndex];
    setDragState({
      kind: "waypoint",
      id: edge.id,
      wpIndex,
      startX: e.clientX,
      startY: e.clientY,
      origX: orig.x,
      origY: orig.y,
      moved: false,
    });
    captureCanvasPointer(e.pointerId);
  }

  function insertWaypointAt(
    e: React.PointerEvent,
    edge: DiagramCustomEdge,
    insertIndex: number,
    point: DiagramPos,
    initialInnerPts: DiagramPos[]
  ) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const base =
      edge.waypoints && edge.waypoints.length > 0
        ? edge.waypoints.map((p) => ({ ...p }))
        : initialInnerPts.map((p) => ({ ...p }));
    const snapped = { x: snap10(point.x), y: snap10(point.y) };
    base.splice(insertIndex, 0, snapped);
    dragBeforeRef.current = dataRef.current;
    dragMovedRef.current = true;
    clickedDeviceRef.current = null;
    updateData((prev) => ({
      ...prev,
      edges: prev.edges.map((ed) => (ed.id === edge.id ? { ...ed, waypoints: base } : ed)),
    }));
    setDragState({
      kind: "waypoint",
      id: edge.id,
      wpIndex: insertIndex,
      startX: e.clientX,
      startY: e.clientY,
      origX: snapped.x,
      origY: snapped.y,
      moved: true,
    });
    captureCanvasPointer(e.pointerId);
  }

  function removeWaypointAt(edge: DiagramCustomEdge, wpIndex: number) {
    if (!edge.waypoints || edge.waypoints.length === 0) return;
    const nextWps = edge.waypoints.filter((_, i) => i !== wpIndex);
    persist({
      ...data,
      edges: data.edges.map((ed) => (ed.id === edge.id ? { ...ed, waypoints: nextWps } : ed)),
    });
  }

  async function handleExportJson() {
    const payload = {
      version: 1,
      rigName: snapshot.rigName,
      exportedAt: new Date().toISOString(),
      ...dataRef.current,
    };
    const json = JSON.stringify(payload, null, 2);
    const bytes = new TextEncoder().encode(json);
    const stamp = new Date().toISOString().slice(0, 10);
    const slug = snapshot.rigName.replace(/[^a-zA-Z0-9_-]+/g, "_");
    const filename = `Diagrama_${slug}_${stamp}.json`;
    try {
      const savedPath = await saveExportedFile(filename, bytes);
      showNotice(true, `Diagrama exportado en: ${savedPath}`);
    } catch (err) {
      // Fallback browser download if not inside Tauri
      try {
        const blob = new Blob([json], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
        showNotice(true, `Diagrama descargado: ${filename}`);
      } catch {
        showNotice(false, `Error exportando diagrama: ${String(err)}`);
      }
    }
  }

  function handleImportJson(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as DiagramData;
        if (!parsed || typeof parsed !== "object") {
          showNotice(false, "Archivo JSON de diagrama inválido.");
          return;
        }
        const next: DiagramData = {
          positions: parsed.positions || {},
          trailers: Array.isArray(parsed.trailers) ? parsed.trailers : [],
          infraNodes: Array.isArray(parsed.infraNodes) ? parsed.infraNodes : [],
          edges: Array.isArray(parsed.edges) ? parsed.edges : [],
          theme: parsed.theme === "light" || parsed.theme === "dark" ? parsed.theme : dataRef.current.theme,
        };
        setSelectedEdgeId(null);
        setSelectedIds([]);
        persist(next);
        window.setTimeout(() => handleFitView(), 80);
        showNotice(
          true,
          `Diagrama importado (${next.trailers.length} tráilers · ${next.infraNodes.length} switches/antenas · ${next.edges.length} cables)`
        );
      } catch {
        showNotice(false, "No se pudo leer el JSON del diagrama. Verifica que sea un respaldo válido.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  async function handleExportPng() {
    // Render crisp 2x PNG of the entire diagram (Trailers, 90Â° Cables, Infra, Devices)
    const allIds = [
      "node-monitor-root",
      ...snapshot.devices.map((d) => d.device.id),
      ...data.infraNodes.map((n) => n.id),
    ];
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const id of allIds) {
      const p = getNodePos(id);
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x + 200);
      maxY = Math.max(maxY, p.y + 80);
    }
    for (const tr of data.trailers) {
      minX = Math.min(minX, tr.x);
      minY = Math.min(minY, tr.y);
      maxX = Math.max(maxX, tr.x + tr.width);
      maxY = Math.max(maxY, tr.y + tr.height);
    }
    if (!Number.isFinite(minX)) return;

    const pad = 48;
    const w = Math.max(700, Math.round(maxX - minX + pad * 2));
    const h = Math.max(460, Math.round(maxY - minY + pad * 2 + 44));
    const scale = 2;
    const c = document.createElement("canvas");
    c.width = w * scale;
    c.height = h * scale;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.scale(scale, scale);

    // Canvas background (Light or Dark theme)
    ctx.fillStyle = isLight ? "#f8fafc" : "#020617";
    ctx.fillRect(0, 0, w, h);

    // Title strip
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, w, 40);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold italic 14px Inter, Segoe UI, sans-serif";
    ctx.fillText(`SYSVENCOL RTO — Diagrama de Red: ${snapshot.rigName} (${snapshot.locationName})`, 16, 25);

    const ox = pad - minX;
    const oy = pad + 40 - minY;

    // Trailers
    for (const tr of data.trailers) {
      ctx.save();
      ctx.strokeStyle = tr.color || "#0284c7";
      ctx.fillStyle = isLight ? "rgba(2, 132, 199, 0.06)" : "rgba(56, 189, 248, 0.08)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.roundRect(tr.x + ox, tr.y + oy, tr.width, tr.height, 14);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = tr.color || "#0284c7";
      ctx.font = "bold 10px Inter, Segoe UI, sans-serif";
      ctx.fillText(tr.name.toUpperCase(), tr.x + ox + 12, tr.y + oy + 18);
      ctx.restore();
    }

    // Custom / 90° Orthogonal Cables
    for (const edge of effectiveEdges) {
      const a = getNodeCenter(edge.from);
      const b = getNodeCenter(edge.to);
      const { pts } = computeEdgeGeometry(a.cx, a.cy, b.cx, b.cy, edge.bend || "vh", edge.waypoints);
      const fault = getEdgeFaultState(edge);
      const st = CABLE_STYLES[edge.cable];
      const stroke =
        fault === "offline"
          ? "#e11d48"
          : fault === "degraded"
            ? "#f59e0b"
            : edge.color || st.color;

      ctx.save();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = st.width;
      if (fault === "offline" || st.dash) ctx.setLineDash([7, 5]);
      ctx.beginPath();
      pts.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x + ox, pt.y + oy);
        else ctx.lineTo(pt.x + ox, pt.y + oy);
      });
      ctx.stroke();
      ctx.restore();
    }

    // Helper to draw a node box
    const drawBox = (x: number, y: number, bw: number, bh: number, title: string, sub: string, border: string, bg: string) => {
      ctx.save();
      ctx.fillStyle = bg;
      ctx.strokeStyle = border;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(x + ox, y + oy, bw, bh, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 11px Inter, Segoe UI, sans-serif";
      ctx.fillText(title.slice(0, 24), x + ox + 10, y + oy + 22);
      ctx.fillStyle = "#94a3b8";
      ctx.font = "10px Consolas, monospace";
      ctx.fillText(sub.slice(0, 26), x + ox + 10, y + oy + 38);
      ctx.restore();
    };

    const rootPos = getNodePos("node-monitor-root");
    drawBox(rootPos.x, rootPos.y, 184, 54, snapshot.stationName, "PC MONITOR HUB", "#3b82f6", "#0f172a");

    for (const inf of data.infraNodes) {
      const hState = infraHealth.get(inf.id);
      const border = hState === "offline" ? "#e11d48" : hState === "degraded" ? "#f59e0b" : "#38bdf8";
      const bg = hState === "offline" ? "#450a14" : "#0f172a";
      drawBox(inf.x, inf.y, 148, 50, inf.name, hState === "offline" ? "SIN ENLACE" : inf.kind.toUpperCase(), border, bg);
    }

    for (const d of snapshot.devices) {
      const p = getNodePos(d.device.id);
      const border =
        d.state === "offline" ? "#e11d48" : d.state === "degraded" ? "#f59e0b" : d.state === "maintenance" ? "#38bdf8" : "#10b981";
      const bg = d.state === "offline" ? "#450a14" : "#0f172a";
      const sub =
        d.state === "offline"
          ? `${d.device.host} Â· CAÃDO`
          : d.state === "maintenance"
            ? `${d.device.host} Â· MANT.`
            : `${d.device.host} Â· ${d.latencyMs !== null ? `${d.latencyMs.toFixed(0)}ms` : "..."}`;
      drawBox(p.x, p.y, 160, 54, d.device.name, sub, border, bg);
    }

    const blob: Blob | null = await new Promise((resolve) => c.toBlob(resolve, "image/png"));
    if (!blob) return;
    const buf = new Uint8Array(await blob.arrayBuffer());
    const stamp = new Date().toISOString().slice(0, 10);
    const slug = snapshot.rigName.replace(/[^a-zA-Z0-9_-]+/g, "_");
    try {
      const savedPath = await saveExportedFile(`Diagrama_${slug}_${stamp}.png`, buf);
      showNotice(true, `Imagen PNG 2x exportada en: ${savedPath}`);
    } catch (err) {
      showNotice(false, `Error exportando PNG: ${String(err)}`);
    }
  }

  return (
    <div
      className={
        isFullscreen
          ? "fixed inset-0 z-50 flex flex-col gap-2.5 bg-slate-950 p-3"
          : "space-y-3"
      }
    >
      {/* Minimalist CAD Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Excalidraw-style Select vs Pan tool toggle */}
          <div className="flex items-center rounded-xl border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setToolMode("select")}
              title="Seleccionar / Cuadro de selección múltiple (V)"
              className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-bold transition-colors cursor-pointer ${
                toolMode === "select"
                  ? "bg-white text-blue-700 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <MousePointer2 className="h-3.5 w-3.5" />
              Seleccionar
            </button>
            <button
              type="button"
              onClick={() => setToolMode("pan")}
              title="Mover lienzo (H o mantener Espacio)"
              className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-bold transition-colors cursor-pointer ${
                toolMode === "pan"
                  ? "bg-white text-blue-700 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Hand className="h-3.5 w-3.5" />
              Mano
            </button>
          </div>

          {selectedIds.length > 1 && (
            <div className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-2.5 text-[11px] font-bold text-blue-700">
              <span>{selectedIds.length} seleccionados</span>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="rounded px-1 text-[10px] text-blue-600 hover:bg-blue-100 cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          <div className="mx-0.5 h-5 w-px bg-slate-200" />

          <button
            type="button"
            onClick={handleAddTrailer}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-bold text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
          >
            <Box className="h-3.5 w-3.5 text-cyan-600" />
            + Trailer
          </button>
          <button
            type="button"
            onClick={() => handleAddInfra("switch")}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-bold text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
          >
            <Network className="h-3.5 w-3.5 text-blue-600" />
            + Switch
          </button>
          <button
            type="button"
            onClick={() => handleAddInfra("router")}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-bold text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
          >
            <Router className="h-3.5 w-3.5 text-emerald-600" />
            + Router
          </button>
          <button
            type="button"
            onClick={() => handleAddInfra("antenna")}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-bold text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
          >
            <Wifi className="h-3.5 w-3.5 text-purple-600" />
            + Antena
          </button>

          <div className="mx-1 h-5 w-px bg-slate-200" />

          <button
            type="button"
            onClick={() => {
              setConnectMode((v) => !v);
              setConnectFrom(null);
            }}
            className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-3 text-[11px] font-bold transition-all cursor-pointer ${
              connectMode
                ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            }`}
          >
            <Cable className="h-3.5 w-3.5" />
            {connectMode
              ? connectFrom
                ? "Elige destino..."
                : "Elige origen..."
              : "Conectar (90°)"}
          </button>

          {connectMode && (
            <div className="flex items-center gap-1">
              {(["internal", "outdoor", "fiber", "wireless"] as CableKind[]).map((ck) => (
                <button
                  key={ck}
                  type="button"
                  onClick={() => setActiveCable(ck)}
                  className={`h-7 rounded-lg border px-2 text-[10px] font-bold cursor-pointer ${
                    activeCable === ck
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-600"
                  }`}
                >
                  {CABLE_STYLES[ck].label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={past.length === 0}
            onClick={handleUndo}
            title="Deshacer (Ctrl+Z)"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={future.length === 0}
            onClick={handleRedo}
            title="Rehacer (Ctrl+Y)"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => persist({ ...data, theme: isLight ? "dark" : "light" })}
            title={isLight ? "Cambiar diagrama a Modo Oscuro" : "Cambiar diagrama a Modo Claro"}
            className="inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            {isLight ? <Moon className="h-3.5 w-3.5 text-indigo-600" /> : <Sun className="h-3.5 w-3.5 text-amber-500" />}
            {isLight ? "Oscuro" : "Claro"}
          </button>
          <button
            type="button"
            onClick={() => void handleExportPng()}
            title="Exportar Diagrama como imagen PNG (2x)"
            className="inline-flex h-8 items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            PNG
          </button>
          <button
            type="button"
            onClick={() => void handleExportJson()}
            title="Exportar respaldo completo del diagrama en JSON (tráilers, switches, cables y posiciones)"
            className="inline-flex h-8 items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-2.5 text-[11px] font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
          >
            <FileJson className="h-3.5 w-3.5" />
            Exportar
          </button>
          <label
            title="Importar diagrama desde archivo JSON"
            className="inline-flex h-8 items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            Importar
            <input type="file" accept=".json,application/json" onChange={handleImportJson} className="hidden" />
          </label>
          <button
            type="button"
            onClick={() => {
              setSelectedEdgeId(null);
              persist({ ...data, positions: {} });
            }}
            title="Restablecer posiciones de equipos"
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Auto
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? "Salir de pantalla completa (F / Esc)" : "Pantalla completa (F)"}
            className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-bold transition-colors cursor-pointer ${
              isFullscreen
                ? "border-blue-600 bg-blue-600 text-white hover:bg-blue-700"
                : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            }`}
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" />
                Salir
              </>
            ) : (
              <>
                <Expand className="h-3.5 w-3.5" />
                Pantalla completa
              </>
            )}
          </button>
        </div>
      </div>

      {/* Export / Import Status Toast Banner */}
      {statusNotice && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
            statusNotice.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          <span className="truncate">{statusNotice.text}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold opacity-70 hover:opacity-100 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Selected Edge Quick Editor Bar */}
      {selectedEdge && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-black uppercase text-blue-800">
              Cable seleccionado:
            </span>
            <button
              type="button"
              onClick={() => {
                const idx = BEND_CYCLE.indexOf(selectedEdge.bend);
                const nextBend = BEND_CYCLE[(idx + 1) % BEND_CYCLE.length];
                updateSelectedEdge({ bend: nextBend, waypoints: [] });
              }}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-blue-600 px-2.5 text-[10px] font-bold text-white hover:bg-blue-700 cursor-pointer"
            >
              <CornerDownRight className="h-3 w-3" />
              Girar 90° ({selectedEdge.bend.toUpperCase()})
            </button>

            {selectedEdge.waypoints && selectedEdge.waypoints.length > 0 && (
              <button
                type="button"
                onClick={() => updateSelectedEdge({ waypoints: [] })}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-blue-300 bg-white px-2 text-[10px] font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                Reiniciar ruta
              </button>
            )}

            {(["internal", "outdoor", "fiber", "wireless"] as CableKind[]).map((ck) => (
              <button
                key={ck}
                type="button"
                onClick={() => updateSelectedEdge({ cable: ck })}
                className={`h-7 rounded-lg border px-2 text-[10px] font-bold cursor-pointer ${
                  selectedEdge.cable === ck
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white text-slate-600"
                }`}
              >
                {CABLE_STYLES[ck].label}
              </button>
            ))}

            <input
              type="text"
              value={selectedEdge.label || ""}
              onChange={(e) => updateSelectedEdge({ label: e.target.value })}
              placeholder="Etiqueta (ej. Exterior 40m)"
              className="h-7 w-36 rounded-lg border border-blue-200 bg-white px-2 text-[10px] font-semibold"
            />
            <span className="hidden text-[10px] font-medium text-blue-700 md:inline">
              Arrastra los puntos azules o pulsa + para doblar el cable a medida (doble clic borra nodo)
            </span>
          </div>

          <button
            type="button"
            onClick={deleteSelectedEdge}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-[10px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
            Quitar cable
          </button>
        </div>
      )}

      {/* Interactive Excalidraw-style Infinite Pan & Zoom Canvas (Light & Dark Modes) */}
      <div
        ref={canvasRef}
        onPointerDown={startCanvasPan}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => handlePointerUp(e.pointerId)}
        onPointerCancel={(e) => handlePointerUp(e.pointerId)}
        className={`relative w-full overflow-hidden rounded-2xl border shadow-inner select-none touch-none ${
          isLight
            ? "border-slate-300 bg-slate-50"
            : "border-slate-200/90 bg-slate-950"
        } ${isFullscreen ? "flex-1 min-h-0" : "h-[560px]"} ${
          dragState?.kind === "pan"
            ? "cursor-grabbing"
            : toolMode === "pan" || spacePanning
              ? "cursor-grab"
              : "cursor-crosshair"
        }`}
        style={{
          backgroundImage: isLight
            ? "radial-gradient(rgba(100, 116, 139, 0.28) 1px, transparent 1px)"
            : "radial-gradient(rgba(148, 163, 184, 0.16) 1px, transparent 1px)",
          backgroundSize: `${20 * zoom}px ${20 * zoom}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
        }}
      >
        {/* Floating Zoom, Fit & Fullscreen Controls */}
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
            onClick={() => handleZoomBy(-0.15)}
            title="Alejar (Ctrl+-)"
            className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer ${
              isLight ? "text-slate-600 hover:bg-slate-100" : "text-slate-300 hover:bg-slate-800 hover:text-white"
            }`}
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => applyViewport(1, { x: 0, y: 0 })}
            title="Restablecer Zoom 100% (Ctrl+0)"
            className={`h-7 min-w-[48px] rounded-lg px-1.5 font-mono text-[11px] font-bold cursor-pointer ${
              isLight ? "text-slate-800 hover:bg-slate-100" : "text-slate-200 hover:bg-slate-800"
            }`}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => handleZoomBy(0.15)}
            title="Acercar (Ctrl++)"
            className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer ${
              isLight ? "text-slate-600 hover:bg-slate-100" : "text-slate-300 hover:bg-slate-800 hover:text-white"
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <div className={`mx-0.5 h-4 w-px ${isLight ? "bg-slate-200" : "bg-slate-700"}`} />
          <button
            type="button"
            onClick={handleFitView}
            title="Encuadrar todo el diagrama (Shift+1)"
            className={`flex h-7 items-center gap-1 rounded-lg px-2 text-[10px] font-bold cursor-pointer ${
              isLight ? "text-blue-700 hover:bg-blue-50" : "text-blue-300 hover:bg-slate-800"
            }`}
          >
            <Maximize2 className="h-3 w-3" />
            Ajustar
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? "Salir de pantalla completa (F)" : "Pantalla completa (F)"}
            className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer ${
              isLight ? "text-slate-600 hover:bg-slate-100" : "text-slate-300 hover:bg-slate-800 hover:text-white"
            }`}
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5 text-blue-500" />
            ) : (
              <Expand className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {/* Hint pill bottom-right */}
        <div
          className={`pointer-events-none absolute right-3 bottom-3 z-20 hidden rounded-lg border px-2.5 py-1 text-[10px] font-semibold sm:block ${
            isLight
              ? "border-slate-200 bg-white/90 text-slate-600"
              : "border-slate-800 bg-slate-900/80 text-slate-400"
          }`}
        >
          Arrastra en vacío para seleccionar varios · Espacio/2 dedos mover · Pellizco Zoom · Clic en cable para doblar · Ctrl+Z/Y
        </div>

        {/* Transformed Infinite World Layer */}
        <div
          className="relative origin-top-left"
          style={{
            width: 3000,
            height: 2000,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
        >
          {/* LAYER 1: Trailer Zones (back layer) */}
          {data.trailers.map((tr) => {
            // Detect if any devices physically inside this trailer are offline
            const insideDevs = snapshot.devices.filter((d) => {
              const p = getNodePos(d.device.id);
              const cx = p.x + 76;
              const cy = p.y + 30;
              return cx >= tr.x && cx <= tr.x + tr.width && cy >= tr.y && cy <= tr.y + tr.height;
            });
            const anyOffline = insideDevs.some((d) => d.state === "offline");
            const allOffline = insideDevs.length > 0 && insideDevs.every((d) => d.state === "offline");

            const borderColor = allOffline
              ? "#f43f5e"
              : anyOffline
                ? "#f59e0b"
                : tr.color || "#38bdf8";

            const isTrSelected = selectedIds.includes(tr.id);

            return (
              <div
                key={tr.id}
                style={{
                  left: tr.x,
                  top: tr.y,
                  width: tr.width,
                  height: tr.height,
                  borderColor: isTrSelected ? "#3b82f6" : `${borderColor}88`,
                  backgroundColor: allOffline
                    ? isLight
                      ? "rgba(225, 29, 72, 0.08)"
                      : "rgba(136, 19, 55, 0.16)"
                    : isLight
                      ? "rgba(255, 255, 255, 0.72)"
                      : "rgba(30, 41, 59, 0.35)",
                }}
                className={`group pointer-events-none absolute rounded-2xl border-2 border-dashed ${
                  isTrSelected ? "ring-2 ring-blue-500/80" : ""
                }`}
              >
                {/* Top Header Drag Bar (z-25 above cables so trailers are ALWAYS movable) */}
                <div
                  onPointerDown={(e) => startDrag(e, "trailer", tr.id, tr.x, tr.y)}
                  title="Arrastra para mover el Tráiler (o selecciona con cuadro)"
                  className="pointer-events-auto relative z-[25] flex cursor-grab items-center justify-between gap-2 px-3 py-1.5 active:cursor-grabbing"
                >
                  <div className="flex items-center gap-1.5">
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
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      persist({
                        ...data,
                        trailers: data.trailers.filter((t) => t.id !== tr.id),
                      });
                    }}
                    title="Eliminar Trailer"
                    className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-slate-400 hover:bg-rose-600 hover:text-white cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>

                {/* Invisible edge grab rails on Left, Right, Bottom borders so dragging any border moves the Trailer */}
                <div
                  onPointerDown={(e) => startDrag(e, "trailer", tr.id, tr.x, tr.y)}
                  className="pointer-events-auto absolute top-8 bottom-4 left-[-4px] z-[25] w-3 cursor-grab active:cursor-grabbing"
                />
                <div
                  onPointerDown={(e) => startDrag(e, "trailer", tr.id, tr.x, tr.y)}
                  className="pointer-events-auto absolute top-8 right-[-4px] bottom-5 z-[25] w-3 cursor-grab active:cursor-grabbing"
                />
                <div
                  onPointerDown={(e) => startDrag(e, "trailer", tr.id, tr.x, tr.y)}
                  className="pointer-events-auto absolute right-5 bottom-[-4px] left-3 z-[25] h-3 cursor-grab active:cursor-grabbing"
                />

                {/* Resize handle bottom-right (z-26, generous 20x20px hit area) */}
                <div
                  onPointerDown={(e) =>
                    startDrag(e, "trailer-resize", tr.id, tr.x, tr.y, tr.width, tr.height)
                  }
                  title="Arrastra para redimensionar Tráiler"
                  className="pointer-events-auto absolute right-0 bottom-0 z-[26] flex h-5 w-5 cursor-nwse-resize items-end justify-end p-1"
                >
                  <div className="h-3 w-3 rounded-br-md border-r-2 border-b-2 border-slate-400/80" />
                </div>
              </div>
            );
          })}

          {/* LAYER 2: Editable Custom / 90-Degree Orthogonal SVG Connections (overflow-visible so cables NEVER clip!) */}
          <svg
            className="absolute inset-0 z-[15] h-full w-full pointer-events-none overflow-visible"
            style={{ overflow: "visible" }}
          >
            {effectiveEdges.map((edge) => {
              const a = getNodeCenter(edge.from);
              const b = getNodeCenter(edge.to);
              const { pts, d, midX, midY } = computeEdgeGeometry(
                a.cx,
                a.cy,
                b.cx,
                b.cy,
                edge.bend || "vh",
                edge.waypoints
              );
              const innerPts = pts.slice(1, -1);
              const fault = getEdgeFaultState(edge);
              const style = CABLE_STYLES[edge.cable] || CABLE_STYLES.internal;
              const stroke =
                fault === "offline"
                  ? "#f43f5e"
                  : fault === "degraded"
                    ? "#f59e0b"
                    : edge.color || style.color;
              const isSelected = selectedEdgeId === edge.id;
              const badgeText =
                fault === "offline"
                  ? "⚠ FALLO"
                  : edge.label?.trim() || (edge.cable === "outdoor" ? "EXTERIOR" : "");

              return (
                <g key={edge.id} className="pointer-events-auto">
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={20}
                    className={isSelected ? "cursor-crosshair" : "cursor-pointer"}
                    onPointerDown={(e) => handleEdgePointerDown(e, edge, pts, innerPts, true)}
                  />
                  {(edge.cable === "outdoor" || isSelected) && (
                    <path
                      d={d}
                      fill="none"
                      stroke={isSelected ? "#2563eb" : stroke}
                      strokeOpacity={isSelected ? 0.42 : 0.22}
                      strokeWidth={style.width + 6}
                      strokeLinejoin="round"
                      className="pointer-events-none"
                    />
                  )}
                  <path
                    d={d}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={style.width}
                    strokeDasharray={style.dash}
                    strokeLinejoin="round"
                    className={`pointer-events-none ${fault === "offline" ? "animate-pulse" : ""}`}
                  />

                  {badgeText && (() => {
                    const labelShort = badgeText.slice(0, 26);
                    const pillW = Math.max(66, Math.round(labelShort.length * 5.6 + 14));
                    return (
                      <g
                        transform={`translate(${midX}, ${midY})`}
                        className="cursor-pointer"
                        onPointerDown={(e) => handleEdgePointerDown(e, edge, pts, innerPts, false)}
                      >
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

          {/* LAYER 3: PC Monitor Root Node (z-30 always above cables & trailers) */}
          {(() => {
            const p = getNodePos("node-monitor-root");
            const isFrom = connectFrom === "node-monitor-root";
            const isSel = selectedIds.includes("node-monitor-root");
            return (
              <div
                onPointerDown={(e) => startDrag(e, "node", "node-monitor-root", p.x, p.y)}
                style={{ left: p.x, top: p.y, width: 190 }}
                className={`absolute z-[30] flex cursor-grab items-center gap-2 rounded-2xl border px-3 py-2 shadow-lg active:cursor-grabbing ${
                  isLight ? "bg-white text-slate-900" : "bg-slate-900 text-white"
                } ${
                  isFrom
                    ? "border-amber-400 ring-2 ring-amber-400"
                    : isSel
                      ? "border-blue-500 ring-2 ring-blue-500"
                      : "border-blue-500/80"
                }`}
              >
                <DeviceIllustration kind="monitor" status="online" className="h-9 w-9 shrink-0" />
                <div className="min-w-0">
                  <div className="truncate text-[10px] font-black uppercase">
                    PC MONITOR
                  </div>
                  <div className={`truncate text-[9px] font-bold ${isLight ? "text-blue-600" : "text-blue-300"}`}>
                    {snapshot.rigName}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* LAYER 4: Passive Infrastructure Nodes */}
          {data.infraNodes.map((inf) => {
            const health = infraHealth.get(inf.id) ?? "idle";
            const isFrom = connectFrom === inf.id;
            const isSel = selectedIds.includes(inf.id);
            const style =
              health === "offline"
                ? isLight
                  ? "border-rose-400 bg-rose-50 text-slate-900"
                  : "border-rose-500 bg-rose-950/95 text-white"
                : health === "degraded"
                  ? isLight
                    ? "border-amber-400 bg-amber-50 text-slate-900"
                    : "border-amber-400 bg-amber-950/90 text-white"
                  : isLight
                    ? "border-sky-300 bg-white text-slate-900"
                    : "border-cyan-500/70 bg-slate-900/95 text-white";

            return (
              <div
                key={inf.id}
                onPointerDown={(e) => startDrag(e, "node", inf.id, inf.x, inf.y)}
                style={{ left: inf.x, top: inf.y, width: 152 }}
                className={`group absolute z-[30] cursor-grab rounded-xl border px-2.5 py-2 shadow-md active:cursor-grabbing ${style} ${
                  isFrom ? "ring-2 ring-amber-400" : isSel ? "ring-2 ring-blue-500" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <DeviceIllustration
                      kind={inf.kind === "antenna" ? "Cloud" : inf.kind}
                      status={health}
                      className="h-7 w-7 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-[10px] font-black">{inf.name}</div>
                      <div className={`text-[8.5px] font-bold uppercase ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                        {health === "offline" ? (
                          <span className="text-rose-500 animate-pulse">SIN ENLACE</span>
                        ) : (
                          inf.kind
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      persist({
                        ...data,
                        infraNodes: data.infraNodes.filter((n) => n.id !== inf.id),
                        edges: data.edges.filter((ed) => ed.from !== inf.id && ed.to !== inf.id),
                      });
                    }}
                    className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-slate-400 hover:bg-rose-600 hover:text-white cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}

          {/* LAYER 5: Monitored Device Nodes */}
          {snapshot.devices.map((item) => {
            const p = getNodePos(item.device.id);
            const isOff = item.state === "offline";
            const isDeg = item.state === "degraded";
            const isMaint = item.state === "maintenance";
            const isFrom = connectFrom === item.device.id;
            const isSel = selectedIds.includes(item.device.id);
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
                key={item.device.id}
                onPointerDown={(e) =>
                  startDrag(e, "node", item.device.id, p.x, p.y, undefined, undefined, item)
                }
                style={{ left: p.x, top: p.y, width: 164 }}
                className={`absolute z-[30] cursor-grab rounded-xl border px-2.5 py-2 shadow-md transition-shadow hover:ring-2 hover:ring-blue-400/50 active:cursor-grabbing ${cardColor} ${
                  isFrom ? "ring-2 ring-amber-400" : isSel ? "ring-2 ring-blue-500" : ""
                }`}
              >
                <div className="flex items-center gap-2">
                  <DeviceIllustration
                    kind={item.device.icon}
                    nameHint={item.device.name}
                    status={item.state}
                    className="h-8 w-8 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-[10px] font-black">{item.device.name}</span>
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
                    <div className={`mt-0.5 flex items-center justify-between font-mono text-[9px] ${isLight ? "text-slate-600" : "text-slate-300"}`}>
                      <span className="truncate">{item.device.host}</span>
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
                            : item.latencyMs !== null
                              ? `${item.latencyMs.toFixed(0)}ms`
                              : "..."}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          {/* LAYER 5.5: Selected Cable Handles & + Bend Inserters (z-45 ALWAYS above nodes & trailers!) */}
          {selectedEdge && (() => {
            const a = getNodeCenter(selectedEdge.from);
            const b = getNodeCenter(selectedEdge.to);
            const { pts } = computeEdgeGeometry(
              a.cx,
              a.cy,
              b.cx,
              b.cy,
              selectedEdge.bend || "vh",
              selectedEdge.waypoints
            );
            const innerPts = pts.slice(1, -1);
            return (
              <svg
                className="absolute inset-0 z-[45] h-full w-full pointer-events-none overflow-visible"
                style={{ overflow: "visible" }}
              >
                <g className="pointer-events-auto">
                  {pts.slice(0, -1).map((p0, segIdx) => {
                    const p1 = pts[segIdx + 1];
                    const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
                    if (dist < 32) return null;
                    const mx = Math.round((p0.x + p1.x) / 2);
                    const my = Math.round((p0.y + p1.y) / 2);
                    return (
                      <g
                        key={`add-${segIdx}`}
                        transform={`translate(${mx}, ${my})`}
                        className="cursor-pointer"
                        onPointerDown={(e) =>
                          insertWaypointAt(e, selectedEdge, segIdx, { x: mx, y: my }, innerPts)
                        }
                      >
                        <circle r={8} fill="#ffffff" stroke="#2563eb" strokeWidth={2} />
                        <text
                          x={0}
                          y={3.8}
                          textAnchor="middle"
                          fill="#2563eb"
                          fontSize={12}
                          fontWeight={900}
                        >
                          +
                        </text>
                      </g>
                    );
                  })}

                  {innerPts.map((wp, wpIdx) => (
                    <circle
                      key={`wp-${wpIdx}`}
                      cx={wp.x}
                      cy={wp.y}
                      r={8}
                      fill="#2563eb"
                      stroke="#ffffff"
                      strokeWidth={2.5}
                      className="cursor-move"
                      onPointerDown={(e) => startWaypointDrag(e, selectedEdge, wpIdx, innerPts)}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        removeWaypointAt(selectedEdge, wpIdx);
                      }}
                    />
                  ))}
                </g>
              </svg>
            );
          })()}

          {/* LAYER 6: Excalidraw-style Marquee Box Selection Overlay */}
          {marquee && (
            <div
              className="pointer-events-none absolute z-[50] rounded-md border-2 border-blue-500 bg-blue-500/15"
              style={{
                left: Math.min(marquee.x1, marquee.x2),
                top: Math.min(marquee.y1, marquee.y2),
                width: Math.abs(marquee.x2 - marquee.x1),
                height: Math.abs(marquee.y2 - marquee.y1),
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
