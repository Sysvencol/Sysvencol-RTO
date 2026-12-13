import { useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutGrid,
  Lock,
  Move,
  Settings,
  Unlock,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import {
  closeWidgetWindow,
  getAppMode,
  getAutostartStatus,
  getLocalNodeId,
  getMeshStatus,
  getSettings,
  getSnapshot,
  getWidgetStatus,
  isTauriEnv,
  saveClientConnection,
  setAutostartStatus,
  setWidgetLocked,
  showMainWindow,
  startDraggingCurrentWindow,
  subscribeSnapshots,
  subscribeWidgetStatus,
} from "../api";
import {
  DEFAULT_WIDGET_TEMPLATE,
  type LiveDeviceState,
  type MeshStatus,
  type MonitorSnapshot,
  type WidgetTemplate,
} from "../types";
import { getBadgeWidgetClass } from "../utils/badges";
import { DeviceIllustration } from "./DeviceIllustration";
import logoMonitorRtoCliente from "../assets/brand/logo-monitor-rto-cliente.png";

/**
 * Returns true if a hex color is perceptually bright (needs dark text for WCAG AA/AAA contrast).
 */
function isBrightHex(hex: string): boolean {
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return false;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62;
}

/**
 * Resolves which IP(s) to display for a device inside the Widget based on
 * the WidgetTemplate global ipDisplayMode and the device's own widgetIpMode.
 */
function resolveWidgetIps(item: LiveDeviceState, template: WidgetTemplate): string[] {
  const { device } = item;
  const allIps: string[] = [];
  if (device.host?.trim()) allIps.push(device.host.trim());
  for (const ex of device.extraHosts ?? []) {
    const t = ex.trim();
    if (t && !allIps.includes(t)) allIps.push(t);
  }
  if (allIps.length === 0) return [""];

  const perDeviceOverride = template.deviceIpOverrides?.[device.id]?.trim();
  const globalMode = template.ipDisplayMode || "device";
  const effectiveMode =
    perDeviceOverride && perDeviceOverride.length > 0
      ? perDeviceOverride
      : globalMode === "device"
        ? device.widgetIpMode || "primary"
        : globalMode;

  if (effectiveMode === "all") return allIps;
  if (effectiveMode === "active") {
    return [item.activeHost?.trim() || allIps[0]];
  }
  if (effectiveMode.startsWith("ip:")) {
    const chosen = effectiveMode.slice(3).trim();
    if (chosen) return [chosen];
  }
  return [allIps[0]];
}

/**
 * Computes optimal (cols, rows) for `count` tiles inside `(width x height)`.
 */
export function computeOptimalGrid(count: number, width: number, height: number) {
  if (count <= 0) return { cols: 1, rows: 1, cellW: width, cellH: height };
  const targetRatio = 1.45;
  let bestCols = count;
  let bestScore = -1;

  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const cellW = width / cols;
    const cellH = height / rows;
    const scale = Math.min(cellW / (105 * targetRatio), cellH / 92);
    const emptySlots = cols * rows - count;
    const fillBonus = 1 - (emptySlots / (cols * rows)) * 0.1;
    const score = scale * fillBonus;
    if (score > bestScore) {
      bestScore = score;
      bestCols = cols;
    }
  }

  const rows = Math.ceil(count / bestCols);
  return {
    cols: bestCols,
    rows,
    cellW: width / bestCols,
    cellH: height / rows,
  };
}

interface WidgetTileGridProps {
  devices: LiveDeviceState[];
  template: WidgetTemplate;
  width: number;
  height: number;
}

export function WidgetTileGrid({
  devices,
  template,
  width,
  height,
}: WidgetTileGridProps) {
  // Apply custom widget device ordering from template (synced to all LAN Clients)
  const orderedDevices = useMemo(() => {
    const order = template.deviceOrder;
    if (!order || order.length === 0) return devices;
    const rank = new Map(order.map((id, idx) => [id, idx]));
    return [...devices].sort((a, b) => {
      const ra = rank.has(a.device.id) ? rank.get(a.device.id)! : 10000 + a.device.sortOrder;
      const rb = rank.has(b.device.id) ? rank.get(b.device.id)! : 10000 + b.device.sortOrder;
      return ra - rb;
    });
  }, [devices, template.deviceOrder]);

  const grid = useMemo(
    () => computeOptimalGrid(orderedDevices.length, width, height),
    [orderedDevices.length, width, height]
  );

  // Compute exact proportional scale from cell dimensions so text NEVER clips at any size
  const isUltraCompact = grid.cellH < 74;
  const isTightWidth = grid.cellW < 138;
  const heightRatio = grid.cellH / (isUltraCompact ? 58 : 92);
  const widthRatio = grid.cellW / (isUltraCompact ? 132 : 148);
  const autoScale = Math.max(0.78, Math.min(1.18, Math.min(widthRatio, heightRatio)));
  const fs = (template.fontScale || 1.0) * autoScale;

  const forceIconAlways = template.alwaysShowIcon !== false;
  const showIconNow = forceIconAlways || template.showIcon;

  const effectiveGap = isUltraCompact
    ? Math.min(template.gap, 4)
    : grid.cellH < 105
      ? Math.min(template.gap, 6)
      : template.gap;
  const effectiveRadius = isUltraCompact
    ? Math.min(template.borderRadius, 8)
    : template.borderRadius;

  if (orderedDevices.length === 0) {
    return (
      <div className="flex h-full w-full items-center justify-center rounded-xl border border-slate-800 bg-slate-900/90 text-xs font-semibold text-slate-400">
        Esperando datos de red...
      </div>
    );
  }

  return (
    <div
      className="grid h-full w-full"
      style={{
        gap: `${effectiveGap}px`,
        gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${grid.rows}, minmax(0, 1fr))`,
      }}
    >
      {orderedDevices.map((item) => {
        const { device, state, latencyMs, uptimePct, clientTelemetry } = item;
        const isMaint = state === "maintenance";
        const isOffline = state === "offline";
        const isDegraded =
          state === "degraded" ||
          (!isOffline &&
            !isMaint &&
            latencyMs !== null &&
            device.latencyWarnMs > 0 &&
            latencyMs >= device.latencyWarnMs);
        const isOnline = !isOffline && !isDegraded && !isMaint && state === "online";
        const hasBadge = template.showBadge && device.badge.trim().length > 0;

        // High-contrast traffic-light colors: Green (Online), Yellow (High Latency), Red (Offline)
        const onlineHex =
          template.colorOnline === "#10b981" ? "#059669" : template.colorOnline || "#059669";
        const degradedHex =
          template.colorDegraded === "#f59e0b" ? "#facc15" : template.colorDegraded || "#facc15";
        const offlineHex =
          template.colorOffline === "#e11d48" ? "#dc2626" : template.colorOffline || "#dc2626";

        const accentColor = isMaint
          ? "#0284c7"
          : isOffline
            ? offlineHex
            : isDegraded
              ? degradedHex
              : isOnline
                ? onlineHex
                : "#475569";

        const isSolid = template.theme === "solid";
        const isMinimal = template.theme === "minimal";
        const isLight = template.theme === "sysvencol-light";

        // Determine if text should be dark (high contrast on yellow / light cards) or crisp white
        const solidNeedsDarkText = isSolid && isBrightHex(accentColor);
        const useDarkText = isLight || solidNeedsDarkText || (!isSolid && isDegraded);

        const cardStyle: React.CSSProperties = isSolid
          ? {
              backgroundColor: accentColor,
              borderColor: solidNeedsDarkText
                ? "rgba(15, 23, 42, 0.28)"
                : "rgba(255, 255, 255, 0.30)",
              borderRadius: `${effectiveRadius}px`,
              color: solidNeedsDarkText ? "#0f172a" : "#ffffff",
              boxShadow: isOffline
                ? "0 0 0 1px rgba(254, 202, 202, 0.45), 0 3px 10px rgba(220, 38, 38, 0.38)"
                : "0 2px 6px rgba(2, 6, 23, 0.25)",
            }
          : isLight
            ? {
                backgroundColor: isMaint
                  ? "#e0f2fe"
                  : isOffline
                    ? "#fee2e2"
                    : isDegraded
                      ? "#fef08a"
                      : isOnline
                        ? "#dcfce7"
                        : "#f1f5f9",
                borderColor: isMaint
                  ? "#0284c7"
                  : isOffline
                    ? "#dc2626"
                    : isDegraded
                      ? "#ca8a04"
                      : isOnline
                        ? "#16a34a"
                        : "#94a3b8",
                borderWidth: "1.5px",
                borderRadius: `${effectiveRadius}px`,
                color: isOffline
                  ? "#7f1d1d"
                  : isDegraded
                    ? "#422006"
                    : isOnline
                      ? "#052e16"
                      : "#0f172a",
                boxShadow: isOffline
                  ? "0 2px 8px rgba(220, 38, 38, 0.20)"
                  : "0 1px 4px rgba(15, 23, 42, 0.08)",
              }
            : isMinimal
              ? {
                  backgroundColor: isMaint
                    ? "rgba(2, 132, 199, 0.90)"
                    : isOffline
                      ? "rgba(185, 28, 28, 0.92)"
                      : isDegraded
                        ? "rgba(250, 204, 21, 0.94)"
                        : isOnline
                          ? "rgba(5, 150, 105, 0.90)"
                          : "rgba(30, 41, 59, 0.88)",
                  borderColor: isOffline
                    ? "#fca5a5"
                    : isDegraded
                      ? "#a16207"
                      : isOnline
                        ? "#6ee7b7"
                        : "rgba(148, 163, 184, 0.35)",
                  borderRadius: `${effectiveRadius}px`,
                  color: isDegraded ? "#1c1917" : "#ffffff",
                }
              : {
                  // Sysvencol Oscuro (default): unmistakable green / yellow / red high-contrast fills!
                  background: isMaint
                    ? "linear-gradient(180deg, #0369a1 0%, #075985 100%)"
                    : isOffline
                      ? "linear-gradient(180deg, #dc2626 0%, #991b1b 100%)"
                      : isDegraded
                        ? "linear-gradient(180deg, #facc15 0%, #eab308 100%)"
                        : isOnline
                          ? "linear-gradient(180deg, #059669 0%, #047857 100%)"
                          : "linear-gradient(180deg, #334155 0%, #1e293b 100%)",
                  borderColor: isMaint
                    ? "#38bdf8"
                    : isOffline
                      ? "#fca5a5"
                      : isDegraded
                        ? "#fef08a"
                        : isOnline
                          ? "#6ee7b7"
                          : "#64748b",
                  borderRadius: `${effectiveRadius}px`,
                  color: isDegraded ? "#1c1917" : "#ffffff",
                  boxShadow: isOffline
                    ? "0 0 0 1px rgba(252, 165, 165, 0.4), 0 3px 10px rgba(220, 38, 38, 0.4)"
                    : "0 2px 8px rgba(2, 6, 23, 0.35)",
                };

        const titleColorClass = useDarkText
          ? isLight && isOffline
            ? "text-red-950"
            : isLight && isOnline
              ? "text-emerald-950"
              : "text-slate-950"
          : "text-white";
        const titleShadowStyle: React.CSSProperties = useDarkText
          ? {}
          : { textShadow: "0 1px 2px rgba(0, 0, 0, 0.32)" };
        const ipColorClass = useDarkText ? "text-slate-800/85" : "text-white/85";
        const slaColorClass = useDarkText ? "text-slate-900/85" : "text-white/90";
        const latencyPillStyle: React.CSSProperties = useDarkText
          ? {
              backgroundColor: isOffline
                ? "#dc2626"
                : isDegraded
                  ? "rgba(28, 25, 23, 0.14)"
                  : "rgba(5, 46, 22, 0.12)",
              color: isOffline ? "#ffffff" : isDegraded ? "#1c1917" : "#052e16",
            }
          : {
              backgroundColor: isOffline ? "rgba(0, 0, 0, 0.35)" : "rgba(0, 0, 0, 0.24)",
              color: "#ffffff",
            };
        const badgeClass = useDarkText
          ? "border-slate-900/20 bg-white/75 text-slate-900"
          : isSolid
            ? "border-white/35 bg-black/25 text-white"
            : getBadgeWidgetClass(device.badgeColor);

        const isLongName = device.name.length > 14;
        const nameShrink = isLongName ? 0.92 : 1.0;

        // Every row uses `shrink-0` and explicit pixel line-height so NO text (like IP) can EVER clip vertically!
        const roomy = grid.cellH >= 110 && grid.cellW >= 165;
        const iconBoxPx = roomy ? 34 : isUltraCompact ? Math.max(18, Math.min(22, Math.round(grid.cellH * 0.36))) : 26;
        const iconImgPx = Math.max(14, iconBoxPx - 4);
        const padClass = roomy
          ? "px-3 py-2 gap-1.5"
          : isUltraCompact
            ? "px-1.5 py-1 gap-0.5"
            : "px-2.5 py-1.5 gap-1";
        const namePx = Math.max(
          9.5,
          Math.round((roomy ? 14 : isUltraCompact ? 11 : 12.5) * fs * nameShrink)
        );
        const ipPx = Math.max(8.5, Math.round((roomy ? 11.5 : isUltraCompact ? 9.5 : 10.5) * fs));
        const latPx = Math.max(9, Math.round((roomy ? 13 : isUltraCompact ? 10 : 11.5) * fs));
        const metaPx = Math.max(8, Math.round((roomy ? 10 : isUltraCompact ? 8.5 : 9.5) * fs));

        // In ultra-compact height (<74px), merge IP + Latency + SLA on Row 2 so ALL info fits in ~46px with ZERO clipping!
        const useTwoRowCompact = isUltraCompact && !isTightWidth;
        const useTightThreeRow = isUltraCompact && isTightWidth;
        const displayIps = resolveWidgetIps(item, template);
        const displayIpText = displayIps.join(" · ");
        const allIpsTooltip = [device.host, ...(device.extraHosts ?? [])]
          .filter(Boolean)
          .join(" / ");

        return (
          <div
            key={device.id}
            style={cardStyle}
            title={`${device.name} (${allIpsTooltip})${hasBadge ? ` [${device.badge}]` : ""} — ${
              isOffline
                ? "CAÍDO"
                : isDegraded
                  ? `Latencia alta: ${latencyMs?.toFixed(0)} ms`
                  : latencyMs !== null
                    ? `${latencyMs.toFixed(1)} ms`
                    : "Esperando"
            }`}
            className="relative flex min-h-0 min-w-0 flex-col justify-between overflow-hidden border transition-colors duration-200"
          >
            {template.showStatusBar && !isSolid && (
              <div
                className={`h-[3px] w-full shrink-0 ${isOffline ? "animate-pulse" : ""}`}
                style={{
                  backgroundColor: isDegraded
                    ? "#ca8a04"
                    : isOffline
                      ? "#fecaca"
                      : isOnline
                        ? "#a7f3d0"
                        : accentColor,
                }}
              />
            )}

            <div className={`flex flex-1 flex-col justify-center min-h-0 ${padClass}`}>
              {/* Row 1: Framed Icon + Device Name + optional Badge */}
              {(showIconNow || template.showName || hasBadge) && (
                <div className="flex shrink-0 items-center justify-between gap-1 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {showIconNow && (
                      <div
                        className="flex shrink-0 items-center justify-center rounded-md bg-white/95 shadow-xs"
                        style={{ width: `${iconBoxPx}px`, height: `${iconBoxPx}px` }}
                      >
                        <DeviceIllustration
                          kind={device.icon}
                          nameHint={device.name}
                          status={state}
                          style={{ width: `${iconImgPx}px`, height: `${iconImgPx}px` }}
                        />
                      </div>
                    )}
                    {template.showName && (
                      <span
                        className={`${
                          isUltraCompact ? "truncate" : "line-clamp-2"
                        } min-w-0 font-extrabold tracking-tight ${titleColorClass}`}
                        style={{
                          ...titleShadowStyle,
                          fontSize: `${namePx}px`,
                          lineHeight: 1.12,
                        }}
                      >
                        {device.name}
                      </span>
                    )}
                  </div>

                  {hasBadge && (
                    <span
                      className={`shrink-0 max-w-[38%] truncate rounded border px-1 py-0.5 font-black uppercase leading-none ${badgeClass}`}
                      style={{ fontSize: `${metaPx}px` }}
                    >
                      {device.badge}
                    </span>
                  )}
                </div>
              )}

              {/* Ultra-Compact 2-Row Mode: IP + Latency + SLA cleanly on Row 2 */}
              {useTwoRowCompact ? (
                (template.showIp ||
                  template.showLatency ||
                  template.showSla ||
                  (template.showClientTelemetry && clientTelemetry)) && (
                  <div className="flex shrink-0 items-center justify-between gap-1.5 min-w-0">
                    {template.showIp && (
                      <span
                        className={`truncate font-mono font-bold ${ipColorClass}`}
                        style={{ fontSize: `${ipPx}px`, lineHeight: 1.15 }}
                      >
                        {displayIpText}
                      </span>
                    )}
                    <div className="flex shrink-0 items-center gap-1">
                      {template.showLatency && (
                        <span
                          className="inline-flex items-center rounded px-1.5 py-[2px] font-mono font-black tabular-nums leading-none"
                          style={{
                            ...latencyPillStyle,
                            fontSize: `${latPx}px`,
                          }}
                        >
                          {isOffline
                            ? "CAÍDO"
                            : latencyMs !== null
                              ? `${latencyMs.toFixed(latencyMs < 10 ? 1 : 0)}ms`
                              : "..."}
                        </span>
                      )}
                      {template.showClientTelemetry && clientTelemetry && (
                        <span
                          className={`rounded border px-1 py-[1px] font-mono font-bold leading-none ${
                            useDarkText
                              ? "border-slate-900/15 bg-white/70 text-slate-900"
                              : "border-white/25 bg-black/25 text-white"
                          }`}
                          style={{ fontSize: `${metaPx}px` }}
                        >
                          C:{Math.round(clientTelemetry.cpuPct)}%
                        </span>
                      )}
                      {template.showSla && (
                        <span
                          className={`font-mono font-extrabold tabular-nums leading-none ${slaColorClass}`}
                          style={{ fontSize: `${metaPx}px` }}
                        >
                          {uptimePct.toFixed(1)}%
                        </span>
                      )}
                    </div>
                  </div>
                )
              ) : (
                <>
                  {/* Row 2: IP Address (shrink-0 + explicit line-height so it NEVER clips!) */}
                  {template.showIp && (
                    <div
                      className={`shrink-0 truncate font-mono font-bold ${ipColorClass}`}
                      style={{
                        fontSize: `${useTightThreeRow ? Math.max(8, ipPx - 0.5) : ipPx}px`,
                        lineHeight: 1.2,
                      }}
                    >
                      {displayIpText}
                    </div>
                  )}

                  {/* Row 3: Latency pill + optional Client Telemetry & SLA % */}
                  {(template.showLatency ||
                    template.showSla ||
                    (template.showClientTelemetry && clientTelemetry)) && (
                    <div className="flex shrink-0 items-center justify-between gap-1 min-w-0">
                      {template.showLatency && (
                        <div className="shrink-0">
                          {isOffline ? (
                            <span
                              className="inline-flex items-center rounded px-1.5 py-[2px] font-mono font-black uppercase leading-none"
                              style={{
                                ...latencyPillStyle,
                                fontSize: `${latPx}px`,
                              }}
                            >
                              CAÍDO
                            </span>
                          ) : latencyMs !== null ? (
                            <span
                              className="inline-flex items-center rounded px-1.5 py-[2px] font-mono font-black tabular-nums leading-none"
                              style={{
                                ...latencyPillStyle,
                                fontSize: `${latPx}px`,
                              }}
                            >
                              {latencyMs.toFixed(latencyMs < 10 ? 1 : 0)} ms
                            </span>
                          ) : (
                            <span
                              className={`font-mono font-bold leading-none ${ipColorClass}`}
                              style={{ fontSize: `${latPx}px` }}
                            >
                              ...
                            </span>
                          )}
                        </div>
                      )}

                      <div className="flex shrink-0 items-center gap-1">
                        {template.showClientTelemetry && clientTelemetry && (
                          <span
                            className={`rounded border px-1 py-[1px] font-mono font-bold leading-none ${
                              useDarkText
                                ? "border-slate-900/15 bg-white/70 text-slate-900"
                                : "border-white/25 bg-black/25 text-white"
                            }`}
                            style={{ fontSize: `${metaPx}px` }}
                            title={`CPU ${clientTelemetry.cpuPct}% · RAM ${clientTelemetry.ramPct}% · Disco ${clientTelemetry.diskPct}%`}
                          >
                            C:{Math.round(clientTelemetry.cpuPct)}% R:{Math.round(clientTelemetry.ramPct)}%
                          </span>
                        )}
                        {template.showSla && (
                          <span
                            className={`font-mono font-extrabold tabular-nums leading-none ${slaColorClass}`}
                            style={{ fontSize: `${metaPx}px` }}
                          >
                            {uptimePct.toFixed(1)}%
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function WidgetView() {
  const [devices, setDevices] = useState<LiveDeviceState[]>([]);
  const [template, setTemplate] = useState<WidgetTemplate>(DEFAULT_WIDGET_TEMPLATE);
  const [locked, setLocked] = useState(false);
  const [appMode, setAppMode] = useState<string>("monitor");
  const [localNodeId, setLocalNodeId] = useState<string>("");
  const [meshStatus, setMeshStatus] = useState<MeshStatus | null>(null);
  const [showClientSetup, setShowClientSetup] = useState(false);

  const [peersText, setPeersText] = useState("");
  const [token, setToken] = useState("");
  const [relayEnabled, setRelayEnabled] = useState(true);
  const [clientAutostart, setClientAutostart] = useState(false);

  const [size, setSize] = useState({ width: 760, height: 148 });
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isTauriEnv()) return;
    let unlistenSnap: (() => void) | null = null;
    let unlistenWidget: (() => void) | null = null;
    let currentNodeId = "";
    let currentMode = "monitor";

    const applySnapshotForNode = (s: MonitorSnapshot) => {
      const profile =
        currentMode === "client" && currentNodeId && s.clientProfiles
          ? s.clientProfiles[currentNodeId]
          : undefined;
      if (profile) {
        setTemplate(profile.customTemplate || s.widgetTemplate || DEFAULT_WIDGET_TEMPLATE);
        if (profile.deviceIds && profile.deviceIds.length > 0) {
          const orderMap = new Map(profile.deviceIds.map((id, i) => [id, i]));
          const filtered = s.devices
            .filter((d) => orderMap.has(d.device.id))
            .sort((a, b) => (orderMap.get(a.device.id) ?? 0) - (orderMap.get(b.device.id) ?? 0));
          setDevices(filtered);
        } else {
          setDevices(s.devices);
        }
      } else {
        setDevices(s.devices);
        if (s.widgetTemplate) setTemplate(s.widgetTemplate);
      }
    };

    void Promise.all([getAppMode(), getLocalNodeId()])
      .then(([m, nid]) => {
        currentMode = m;
        currentNodeId = nid;
        setAppMode(m);
        setLocalNodeId(nid);
        return getSnapshot();
      })
      .then(applySnapshotForNode)
      .catch(console.error);

    void getSettings()
      .then((s) => {
        setTemplate(s.widgetTemplate || DEFAULT_WIDGET_TEMPLATE);
        setPeersText((s.clientPeers || []).join("\n"));
        setToken(s.meshToken || "");
        setRelayEnabled(s.clientRelayEnabled ?? true);
      })
      .catch(console.error);

    void getWidgetStatus().then((st) => setLocked(st.locked)).catch(console.error);
    void getAutostartStatus().then(setClientAutostart).catch(() => {});

    void subscribeSnapshots((s) => {
      applySnapshotForNode(s);
    }).then((fn) => {
      unlistenSnap = fn;
    });
    void subscribeWidgetStatus((st) => setLocked(st.locked)).then((fn) => {
      unlistenWidget = fn;
    });

    const meshTimer = window.setInterval(() => {
      void getMeshStatus().then(setMeshStatus).catch(() => {});
    }, 3000);

    return () => {
      if (unlistenSnap) unlistenSnap();
      if (unlistenWidget) unlistenWidget();
      window.clearInterval(meshTimer);
    };
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.round(entry.contentRect.width);
        const h = Math.round(entry.contentRect.height);
        if (w > 0 && h > 0) {
          setSize((prev) =>
            Math.abs(prev.width - w) >= 2 || Math.abs(prev.height - h) >= 2
              ? { width: w, height: h }
              : prev
          );
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  function handleMouseDown(e: React.MouseEvent) {
    if (locked || showClientSetup || e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button, input, textarea")) return;
    void startDraggingCurrentWindow();
  }

  async function handleSaveClientConfig(e: React.FormEvent) {
    e.preventDefault();
    const peers = peersText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    await saveClientConnection(peers, token, relayEnabled);
    setShowClientSetup(false);
  }

  const outerPad = size.height < 85 ? 4 : 6;
  const isLightTheme = template.theme === "sysvencol-light";
  const resolvedBg = isLightTheme
    ? template.bgColor === "#0a0f1a" || template.bgColor === "#0f172a"
      ? "#fcfdfe"
      : template.bgColor || "#fcfdfe"
    : template.bgColor || "#0f172a";

  return (
    <div
      ref={containerRef}
      onMouseDown={handleMouseDown}
      style={{
        backgroundColor: resolvedBg,
        opacity: template.opacity ?? 0.98,
        padding: `${outerPad}px`,
      }}
      className={`group relative box-border h-screen w-screen overflow-hidden select-none border ${
        isLightTheme ? "border-slate-200/90" : "border-slate-800/90"
      } ${locked ? "cursor-default" : "cursor-grab active:cursor-grabbing"}`}
    >
      {/* Floating micro-controls (only visible on hover) */}
      <div className="pointer-events-none absolute top-1.5 right-1.5 z-30 flex items-center gap-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
        {appMode === "monitor" && (
          <button
            type="button"
            onClick={() => void showMainWindow()}
            title="Abrir ventana principal del Monitor"
            className={`pointer-events-auto inline-flex h-6 items-center gap-1 rounded-lg border px-2 text-[10px] font-bold shadow-lg cursor-pointer ${
              isLightTheme
                ? "border-slate-200 bg-white/95 text-slate-700 hover:bg-blue-600 hover:text-white"
                : "border-white/15 bg-slate-950/90 text-slate-200 hover:bg-blue-600 hover:text-white"
            }`}
          >
            <LayoutGrid className="h-3 w-3 text-blue-500" />
            Monitor
          </button>
        )}

        {appMode === "client" && (
          <button
            type="button"
            onClick={() => setShowClientSetup((v) => !v)}
            title="Configurar conexión LAN (Tela de Araña)"
            className={`pointer-events-auto inline-flex h-6 items-center gap-1 rounded-lg border px-2 text-[10px] font-bold shadow-lg cursor-pointer ${
              isLightTheme
                ? "border-slate-200 bg-white/95 text-slate-700 hover:bg-blue-600 hover:text-white"
                : "border-white/15 bg-slate-950/90 text-slate-200 hover:bg-blue-600 hover:text-white"
            }`}
          >
            {meshStatus?.connectedUpstream ? (
              <Wifi className="h-3 w-3 text-emerald-500" />
            ) : (
              <WifiOff className="h-3 w-3 text-rose-500" />
            )}
            <Settings className="h-3 w-3" />
          </button>
        )}

        {!locked && (
          <span
            className={`pointer-events-none inline-flex h-6 items-center gap-1 rounded-lg border px-2 text-[10px] font-bold shadow-lg ${
              isLightTheme
                ? "border-slate-200 bg-white/95 text-slate-600"
                : "border-white/15 bg-slate-950/90 text-slate-200"
            }`}
          >
            <Move className="h-3 w-3 text-blue-500" />
          </span>
        )}

        <button
          type="button"
          onClick={() => void setWidgetLocked(!locked)}
          title={locked ? "Desbloquear widget" : "Fijar widget en pantalla"}
          className={`pointer-events-auto inline-flex h-6 items-center gap-1 rounded-lg border px-2 text-[10px] font-black uppercase tracking-wider shadow-lg transition-all active:scale-95 cursor-pointer ${
            locked
              ? "border-amber-400/60 bg-amber-400 text-slate-950 hover:bg-amber-300"
              : isLightTheme
                ? "border-slate-200 bg-white/95 text-slate-800 hover:bg-blue-600 hover:text-white"
                : "border-white/15 bg-slate-950/90 text-white hover:bg-blue-600"
          }`}
        >
          {locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
          {locked ? "Fijado" : "Fijar"}
        </button>

        {!locked && (
          <button
            type="button"
            onClick={() => void closeWidgetWindow()}
            title={appMode === "client" ? "Ocultar Widget a la bandeja" : "Cerrar Widget"}
            className={`pointer-events-auto flex h-6 w-6 items-center justify-center rounded-lg border shadow-lg cursor-pointer ${
              isLightTheme
                ? "border-slate-200 bg-white/95 text-slate-700 hover:bg-rose-600 hover:text-white"
                : "border-white/15 bg-slate-950/90 text-slate-200 hover:bg-rose-600 hover:text-white"
            }`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Client LAN Spiderweb Quick Setup Overlay */}
      {showClientSetup ? (
        <form
          onSubmit={handleSaveClientConfig}
          data-node={localNodeId}
          className="flex h-full w-full flex-col justify-between gap-2 overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 p-3 text-white"
        >
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-black">
              <img
                src={logoMonitorRtoCliente}
                alt="Monitor RTO Cliente"
                className="h-5 w-5 shrink-0 rounded object-contain"
              />
              Conexión Cliente LAN (Tela de Araña)
            </span>
            <button
              type="button"
              onClick={() => setShowClientSetup(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[9px] font-bold uppercase text-slate-400">
                IPs Monitor / Puentes (1 por línea)
              </label>
              <textarea
                rows={2}
                value={peersText}
                onChange={(e) => setPeersText(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-1.5 font-mono text-[10px] text-white"
              />
            </div>
            <div className="space-y-1.5">
              <div>
                <label className="block text-[9px] font-bold uppercase text-slate-400">
                  Token del Taladro
                </label>
                <input
                  type="text"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  className="mt-1 h-7 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 font-mono text-[10px] text-white"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-1.5 text-[10px] text-slate-300">
                <input
                  type="checkbox"
                  checked={relayEnabled}
                  onChange={(e) => setRelayEnabled(e.target.checked)}
                />
                Activar modo Puente/Relay
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 text-[10px] text-emerald-300">
                <input
                  type="checkbox"
                  checked={clientAutostart}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setClientAutostart(next);
                    void setAutostartStatus(next).catch(() => {});
                  }}
                />
                Iniciar con Windows
              </label>
            </div>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-mono text-[9px] text-slate-400">
              {meshStatus?.connectedUpstream
                ? `Conectado a ${meshStatus.connectedUpstream}`
                : "Buscando nodo vecino..."}
            </span>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-3 py-1 text-[10px] font-bold text-white hover:bg-blue-500 cursor-pointer"
            >
              Guardar y Conectar
            </button>
          </div>
        </form>
      ) : appMode === "client" && devices.length === 0 ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/95 px-3 text-center text-white">
          <div className="flex items-center gap-2 text-xs font-black">
            <WifiOff className="h-4 w-4 text-amber-400 animate-pulse" />
            <span>
              {meshStatus?.connectedUpstream
                ? `Conectado a ${meshStatus.connectedUpstream}`
                : "Sin conexión con la PC Monitor"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowClientSetup(true)}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-[10px] font-bold text-white hover:bg-blue-500 cursor-pointer"
          >
            <Settings className="h-3 w-3" />
            Configurar IP del Monitor
          </button>
        </div>
      ) : (
        <WidgetTileGrid
          devices={devices}
          template={template}
          width={Math.max(100, size.width - outerPad * 2)}
          height={Math.max(44, size.height - outerPad * 2)}
        />
      )}
    </div>
  );
}
