import type { LiveDeviceState } from "../types";
import { DeviceIllustration } from "./DeviceIllustration";

interface DeviceCardProps {
  item: LiveDeviceState;
  selected?: boolean;
  onSelect: (item: LiveDeviceState) => void;
}

/**
 * Monitor RTO v3.0 — Apple-Craft x Sysvencol Device Card.
 * Zero hidden hover-only actions: clicking the card selects it in the right Inspector.
 */
export function DeviceCard({ item, selected, onSelect }: DeviceCardProps) {
  const { device, state, latencyMs, uptimePct } = item;

  const isOffline = state === "offline";
  const isDegraded = state === "degraded";
  const isMaint = state === "maintenance";

  const statusPill = isMaint
    ? { label: "◆ Mant.", cls: "bg-sky-50 text-sky-700" }
    : isOffline
      ? { label: "● Caído", cls: "bg-rose-50 text-rose-700" }
      : isDegraded
        ? { label: "▲ Lento", cls: "bg-amber-50 text-amber-700" }
        : { label: "● En línea", cls: "bg-emerald-50 text-emerald-700" };

  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className={`group flex w-full flex-col justify-between gap-3 rounded-2xl border p-4 text-left transition-transform duration-150 active:scale-[0.99] cursor-pointer ${
        selected
          ? isOffline
            ? "border-2 border-blue-600 bg-rose-50/70 shadow-sm"
            : "border-2 border-blue-600 bg-white shadow-sm"
          : isOffline
            ? "border-rose-300 bg-rose-50/50 hover:border-rose-400"
            : isMaint
              ? "border-sky-200 bg-sky-50/40 hover:border-sky-300"
              : "border-slate-200/90 bg-white hover:border-slate-300 shadow-2xs"
      }`}
    >
      {/* Top: Status Pill (symbol + text) + Protocol + SLA */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusPill.cls}`}
          >
            {statusPill.label}
          </span>
          {item.activeProtocol && item.activeProtocol !== "ICMP" && !isOffline && !isMaint && (
            <span className="rounded-md bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-700">
              {item.activeProtocol}
            </span>
          )}
        </div>
        <span className="shrink-0 font-mono text-[11px] font-bold tabular-nums text-slate-500">
          {uptimePct.toFixed(1)}%
        </span>
      </div>

      {/* Middle: Fluency Hardware Illustration + Name + IP */}
      <div className="flex items-center gap-3 min-w-0">
        <DeviceIllustration
          kind={device.icon}
          nameHint={device.name}
          status={state}
          className="h-10 w-10 shrink-0"
        />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-semibold tracking-tight text-slate-900">
            {device.name}
          </div>
          <div className="flex flex-wrap items-center gap-1 font-mono text-[11.5px] text-slate-500">
            <span className="truncate">{item.activeHost || device.host}</span>
            {(device.extraHosts?.length ?? 0) > 0 && (
              <span
                title={[device.host, ...(device.extraHosts ?? [])].join(" · ")}
                className="rounded bg-slate-100 px-1.5 py-0.2 text-[10px] font-bold text-slate-600"
              >
                +{device.extraHosts!.length} IP{device.extraHosts!.length > 1 ? "s" : ""}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Footer: Tabular Latency + Inspector cue */}
      <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
        <span
          className={`font-mono text-sm font-bold tabular-nums ${
            isOffline
              ? "text-rose-700"
              : isMaint
                ? "text-sky-700"
                : "text-slate-900"
          }`}
        >
          {isMaint
            ? "Pausado"
            : isOffline
              ? "Sin resp."
              : latencyMs !== null
                ? `${latencyMs.toFixed(latencyMs < 10 ? 1 : 0)} ms`
                : "..."}
        </span>
        <span
          className={`text-[11px] font-semibold ${
            selected ? "text-blue-600" : "text-slate-400 group-hover:text-slate-600"
          }`}
        >
          {selected ? "Inspector abierto →" : "Ver detalle ›"}
        </span>
      </div>
    </button>
  );
}
