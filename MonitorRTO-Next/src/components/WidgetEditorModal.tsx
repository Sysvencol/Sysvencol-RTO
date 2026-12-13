import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, BookmarkPlus, GripVertical, Palette, RotateCcw, Trash2, X } from "lucide-react";
import {
  DEFAULT_WIDGET_TEMPLATE,
  type LiveDeviceState,
  type SavedWidgetPreset,
  type WidgetTemplate,
} from "../types";
import { DeviceIllustration } from "./DeviceIllustration";
import { WidgetTileGrid } from "./WidgetView";

interface WidgetEditorModalProps {
  initial: WidgetTemplate;
  widgetWidth: number;
  widgetHeight: number;
  sampleDevices: LiveDeviceState[];
  savedPresets?: SavedWidgetPreset[];
  onSavePresets?: (next: SavedWidgetPreset[]) => Promise<void>;
  onClose: () => void;
  onSave: (template: WidgetTemplate, width: number, height: number) => Promise<void>;
}

const SIZE_PRESETS = [
  { label: "Ultra Compacta", w: 720, h: 56 },
  { label: "Barra Compacta", w: 840, h: 76 },
  { label: "Barra Mediana", w: 920, h: 118 },
  { label: "Cuadrícula 2×4", w: 520, h: 158 },
  { label: "Vertical", w: 190, h: 420 },
];

const THEMES = [
  { id: "sysvencol-dark", label: "Sysvencol Oscuro", desc: "Pizarra oscura + acento azul", bg: "#0f172a" },
  { id: "sysvencol-light", label: "Sysvencol Claro", desc: "Fondo #fcfdfe + tarjetas blancas", bg: "#fcfdfe" },
  { id: "solid", label: "Sólido v5.7", desc: "Bloques de color completo", bg: "#0a0f1a" },
  { id: "minimal", label: "Minimalista", desc: "Limpio y translúcido", bg: "#0a0f1a" },
];

export function WidgetEditorModal({
  initial,
  widgetWidth,
  widgetHeight,
  sampleDevices,
  savedPresets = [],
  onSavePresets,
  onClose,
  onSave,
}: WidgetEditorModalProps) {
  const [tpl, setTpl] = useState<WidgetTemplate>({
    ...DEFAULT_WIDGET_TEMPLATE,
    ...initial,
    alwaysShowIcon: initial.alwaysShowIcon ?? true,
    deviceOrder: initial.deviceOrder ?? [],
    ipDisplayMode: initial.ipDisplayMode ?? "device",
    deviceIpOverrides: { ...(initial.deviceIpOverrides ?? {}) },
  });
  const [presetW, setPresetW] = useState(Math.round(widgetWidth || 760));
  const [presetH, setPresetH] = useState(Math.round(widgetHeight || 148));
  const [saving, setSaving] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [newPresetName, setNewPresetName] = useState("");
  const [savingPreset, setSavingPreset] = useState(false);

  async function handleSaveAsPreset() {
    if (!onSavePresets) return;
    const label = newPresetName.trim();
    if (!label) return;
    setSavingPreset(true);
    try {
      const preset: SavedWidgetPreset = {
        id: `preset-${Date.now().toString(36)}`,
        name: label,
        template: {
          ...tpl,
          deviceIpOverrides: { ...(tpl.deviceIpOverrides ?? {}) },
          deviceOrder: [...(tpl.deviceOrder ?? [])],
        },
        width: presetW,
        height: presetH,
        deviceIds: [],
      };
      await onSavePresets([...savedPresets, preset]);
      setNewPresetName("");
    } finally {
      setSavingPreset(false);
    }
  }

  function applySavedPreset(p: SavedWidgetPreset) {
    setTpl({
      ...DEFAULT_WIDGET_TEMPLATE,
      ...p.template,
      alwaysShowIcon: p.template.alwaysShowIcon ?? true,
      deviceOrder: [...(p.template.deviceOrder ?? [])],
      deviceIpOverrides: { ...(p.template.deviceIpOverrides ?? {}) },
    });
    setPresetW(p.width || 760);
    setPresetH(p.height || 148);
  }

  async function handleDeletePreset(id: string) {
    if (!onSavePresets) return;
    await onSavePresets(savedPresets.filter((p) => p.id !== id));
  }

  function setDeviceIpOverride(deviceId: string, val: string) {
    setTpl((prev) => {
      const next = { ...(prev.deviceIpOverrides ?? {}) };
      if (!val) delete next[deviceId];
      else next[deviceId] = val;
      return { ...prev, deviceIpOverrides: next };
    });
  }

  // Full ordered list of rig devices according to tpl.deviceOrder
  const orderedAllDevices = useMemo(() => {
    const order = tpl.deviceOrder ?? [];
    if (order.length === 0) return sampleDevices;
    const rank = new Map(order.map((id, idx) => [id, idx]));
    return [...sampleDevices].sort((a, b) => {
      const ra = rank.has(a.device.id) ? rank.get(a.device.id)! : 10000 + a.device.sortOrder;
      const rb = rank.has(b.device.id) ? rank.get(b.device.id)! : 10000 + b.device.sortOrder;
      return ra - rb;
    });
  }, [sampleDevices, tpl.deviceOrder]);

  const previewDevices = orderedAllDevices.slice(0, 8);

  function moveDeviceOrder(index: number, delta: -1 | 1) {
    const ids = orderedAllDevices.map((d) => d.device.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    const next = [...ids];
    [next[index], next[target]] = [next[target], next[index]];
    setTpl((prev) => ({ ...prev, deviceOrder: next }));
  }

  function handleDropDevice(targetId: string) {
    if (!dragId || dragId === targetId) return;
    const ids = orderedAllDevices.map((d) => d.device.id);
    const fromIdx = ids.indexOf(dragId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...ids];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setTpl((prev) => ({ ...prev, deviceOrder: next }));
    setDragId(null);
  }

  async function handleSave() {
    setSaving(true);
    try {
      await onSave(tpl, presetW, presetH);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  const toggles: { key: keyof WidgetTemplate; label: string }[] = [
    { key: "alwaysShowIcon", label: "Siempre mostrar ícono" },
    { key: "showIcon", label: "Ícono del equipo" },
    { key: "showName", label: "Nombre del equipo" },
    { key: "showIp", label: "Dirección IP" },
    { key: "showLatency", label: "Latencia (ms) / Estado" },
    { key: "showBadge", label: "Badge personalizado" },
    { key: "showStatusBar", label: "Barra superior de color" },
    { key: "showSla", label: "Disponibilidad (SLA %)" },
    { key: "showClientTelemetry", label: "CPU / RAM (PCs Cliente)" },
  ];

  function handleToggleChange(key: keyof WidgetTemplate, checked: boolean) {
    setTpl((prev) => {
      if (key === "alwaysShowIcon") {
        return {
          ...prev,
          alwaysShowIcon: checked,
          showIcon: checked ? true : prev.showIcon,
        };
      }
      if (key === "showIcon" && !checked) {
        return {
          ...prev,
          showIcon: false,
          alwaysShowIcon: false,
        };
      }
      return { ...prev, [key]: checked };
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Palette className="h-5 w-5 text-blue-400" />
            <div>
              <p className="text-[9px] font-black uppercase tracking-widest text-blue-300">
                Sincronizado con todos los Clientes del Taladro
              </p>
              <h2 className="text-base font-black italic">
                Editor Visual de Plantilla del Widget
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

        {/* Live Preview Strip */}
        <div className="border-b border-slate-200 bg-slate-100 p-4">
          <div className="mb-1.5 flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-slate-500">
            <span>Vista Previa en Vivo</span>
            <span>{previewDevices.length} equipos de muestra</span>
          </div>
          <div
            className="h-36 w-full overflow-hidden rounded-xl border border-slate-800 p-2 shadow-inner"
            style={{ backgroundColor: tpl.bgColor, opacity: tpl.opacity }}
          >
            <WidgetTileGrid
              devices={previewDevices}
              template={tpl}
              width={680}
              height={128}
            />
          </div>
        </div>

        {/* Controls */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Saved Reusable Presets */}
          {onSavePresets && (
            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-indigo-800">
                  Plantillas Guardadas (Reutilizables en Monitor y Clientes)
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newPresetName}
                    onChange={(e) => setNewPresetName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleSaveAsPreset();
                      }
                    }}
                    placeholder="Nombre (ej. Direccional 5.x)"
                    className="h-8 w-44 rounded-lg border border-indigo-200 bg-white px-2.5 text-[11px] font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={savingPreset || !newPresetName.trim()}
                    onClick={() => void handleSaveAsPreset()}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 text-[11px] font-bold text-white hover:bg-indigo-700 disabled:opacity-40 cursor-pointer"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" />
                    Guardar
                  </button>
                </div>
              </div>
              {savedPresets.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  Aún no tienes plantillas guardadas. Configura el widget a tu gusto y guárdalo aquí para aplicarlo en 1 clic a cualquier otro equipo.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {savedPresets.map((p) => (
                    <div
                      key={p.id}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white pl-2.5 pr-1 py-1 text-[11px] font-bold text-slate-800 shadow-2xs"
                    >
                      <button
                        type="button"
                        onClick={() => applySavedPreset(p)}
                        title={`Aplicar "${p.name}" (${p.width}×${p.height})`}
                        className="hover:text-indigo-700 cursor-pointer"
                      >
                        {p.name}{" "}
                        <span className="font-mono text-[9.5px] text-slate-400">
                          {p.width}×{p.height}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeletePreset(p.id)}
                        title="Eliminar plantilla guardada"
                        className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Theme Picker */}
          <div>
            <label className="mb-2 block text-[10px] font-black uppercase tracking-wider text-slate-500">
              Tamaño Preconfigurado del Widget
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {SIZE_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setPresetW(p.w);
                    setPresetH(p.h);
                  }}
                  className={`rounded-xl border px-3 py-1.5 text-[11px] font-bold cursor-pointer ${
                    presetW === p.w && presetH === p.h
                      ? "border-blue-600 bg-blue-50 text-blue-700"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {p.label}{" "}
                  <span className="font-mono text-[10px] opacity-70">
                    {p.w}×{p.h}
                  </span>
                </button>
              ))}
              <div className="ml-auto flex items-center gap-1.5 font-mono text-xs">
                <input
                  type="number"
                  min={140}
                  max={2400}
                  value={presetW}
                  onChange={(e) => setPresetW(Number(e.target.value) || 760)}
                  className="h-8 w-16 rounded-lg border border-slate-200 bg-slate-50 px-2 text-center text-xs font-bold"
                />
                <span className="text-slate-400">×</span>
                <input
                  type="number"
                  min={50}
                  max={1400}
                  value={presetH}
                  onChange={(e) => setPresetH(Number(e.target.value) || 148)}
                  className="h-8 w-16 rounded-lg border border-slate-200 bg-slate-50 px-2 text-center text-xs font-bold"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="mb-2 block text-[10px] font-black uppercase tracking-wider text-slate-500">
              Estilo Visual (Formato Sysvencol Claro / Oscuro)
            </label>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {THEMES.map((t) => {
                const isActive =
                  tpl.theme === t.id || (t.id === "sysvencol-dark" && tpl.theme === "dark");
                return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTpl({ ...tpl, theme: t.id, bgColor: t.bg })}
                  className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                    isActive
                      ? "border-blue-600 bg-blue-50/70 ring-1 ring-blue-600/20"
                      : "border-slate-200 bg-slate-50 hover:bg-slate-100"
                  }`}
                >
                  <div className="text-xs font-black text-slate-900">{t.label}</div>
                  <div className="text-[10px] text-slate-500">{t.desc}</div>
                </button>
                );
              })}
            </div>
          </div>

          {/* Visible Fields */}
          <div>
            <label className="mb-2 block text-[10px] font-black uppercase tracking-wider text-slate-500">
              Elementos Visibles en cada Tarjeta
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {toggles.map((item) => {
                const checked = Boolean(tpl[item.key]);
                return (
                  <label
                    key={item.key}
                    className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-[11px] font-bold transition-colors ${
                      checked
                        ? "border-blue-200 bg-blue-50/60 text-blue-900"
                        : "border-slate-200 bg-white text-slate-500"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => handleToggleChange(item.key, e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                    />
                    <span className="truncate">{item.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Multi-IP Display Mode for Widget */}
          <div>
            <label className="mb-2 block text-[10px] font-black uppercase tracking-wider text-slate-500">
              Visualización de IPs (Equipos con Múltiples IPs)
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { id: "device", label: "Según cada equipo", desc: "Respeta lo elegido en cada PC" },
                { id: "primary", label: "Solo IP Principal", desc: "Muestra únicamente la 1ra IP" },
                { id: "all", label: "Mostrar TODAS", desc: "Ej: 192.168.4.247 · .5.101" },
                { id: "active", label: "Solo IP Activa", desc: "La IP que esté respondiendo" },
              ].map((m) => {
                const active = (tpl.ipDisplayMode || "device") === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setTpl((prev) => ({ ...prev, ipDisplayMode: m.id }))}
                    className={`rounded-xl border p-2.5 text-left transition-all cursor-pointer ${
                      active
                        ? "border-blue-600 bg-blue-50/70 ring-1 ring-blue-600/20"
                        : "border-slate-200 bg-slate-50 hover:bg-slate-100"
                    }`}
                  >
                    <div className="text-[11px] font-black text-slate-900">{m.label}</div>
                    <div className="text-[9.5px] text-slate-500">{m.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Device Order & Per-Device IP Selection in Widget */}
          {orderedAllDevices.length > 0 && (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                  Orden y Selección de IP por Equipo (Arrastra o usa ↑ / ↓)
                </label>
                {(tpl.deviceOrder?.length ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => setTpl((prev) => ({ ...prev, deviceOrder: [] }))}
                    className="text-[10px] font-bold text-blue-600 hover:underline cursor-pointer"
                  >
                    Restablecer orden original
                  </button>
                )}
              </div>
              <div className="max-h-60 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
                {orderedAllDevices.map((item, idx) => {
                  const allIps = [item.device.host, ...(item.device.extraHosts ?? [])].filter(Boolean);
                  const currentOverride = tpl.deviceIpOverrides?.[item.device.id] ?? "";
                  return (
                  <div
                    key={item.device.id}
                    draggable
                    onDragStart={() => setDragId(item.device.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => handleDropDevice(item.device.id)}
                    className={`flex items-center justify-between gap-2 rounded-xl border bg-white px-2.5 py-1.5 transition-colors cursor-grab active:cursor-grabbing ${
                      dragId === item.device.id
                        ? "border-blue-400 bg-blue-50/50"
                        : "border-slate-200/80 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-100 font-mono text-[10px] font-black text-slate-600">
                        {idx + 1}
                      </span>
                      <DeviceIllustration
                        kind={item.device.icon}
                        nameHint={item.device.name}
                        status={item.state}
                        className="h-5 w-5 shrink-0"
                      />
                      <span className="truncate text-xs font-bold text-slate-800">
                        {item.device.name}
                      </span>
                      {allIps.length <= 1 && (
                        <span className="hidden truncate font-mono text-[10px] text-slate-400 sm:inline">
                          {item.device.host}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {allIps.length > 1 && (
                        <select
                          value={currentOverride}
                          onChange={(e) => setDeviceIpOverride(item.device.id, e.target.value)}
                          onMouseDown={(e) => e.stopPropagation()}
                          title="Elegir qué IP mostrar para este equipo en el Widget"
                          className="h-6 rounded-lg border border-blue-200 bg-blue-50/70 px-1.5 font-mono text-[10px] font-bold text-blue-900 focus:border-blue-500 focus:outline-none cursor-pointer"
                        >
                          <option value="">Auto ({allIps.length} IPs)</option>
                          <option value="all">Todas las IPs</option>
                          <option value="active">IP Activa</option>
                          {allIps.map((ip) => (
                            <option key={ip} value={`ip:${ip}`}>
                              Solo {ip}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveDeviceOrder(idx, -1)}
                        title="Subir"
                        className="flex h-6 w-6 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === orderedAllDevices.length - 1}
                        onClick={() => moveDeviceOrder(idx, 1)}
                        title="Bajar"
                        className="flex h-6 w-6 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Colors */}
          <div>
            <label className="mb-2 block text-[10px] font-black uppercase tracking-wider text-slate-500">
              Colores de Estado y Fondo
            </label>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { key: "colorOnline" as const, label: "En Línea" },
                { key: "colorDegraded" as const, label: "Latencia Alta" },
                { key: "colorOffline" as const, label: "Caído" },
                { key: "bgColor" as const, label: "Fondo Widget" },
              ].map((c) => (
                <label
                  key={c.key}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-bold text-slate-700"
                >
                  <span>{c.label}</span>
                  <input
                    type="color"
                    value={tpl[c.key]}
                    onChange={(e) => setTpl({ ...tpl, [c.key]: e.target.value })}
                    className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Sliders */}
          <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-100 bg-slate-50 p-3.5 sm:grid-cols-4">
            <div>
              <div className="mb-1 flex justify-between text-[10px] font-bold text-slate-600">
                <span>Tamaño Texto</span>
                <span className="font-mono">{Math.round(tpl.fontScale * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.8}
                max={1.4}
                step={0.05}
                value={tpl.fontScale}
                onChange={(e) => setTpl({ ...tpl, fontScale: Number(e.target.value) })}
                className="w-full accent-blue-600"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-[10px] font-bold text-slate-600">
                <span>Opacidad</span>
                <span className="font-mono">{Math.round(tpl.opacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.55}
                max={1.0}
                step={0.05}
                value={tpl.opacity}
                onChange={(e) => setTpl({ ...tpl, opacity: Number(e.target.value) })}
                className="w-full accent-blue-600"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-[10px] font-bold text-slate-600">
                <span>Bordes</span>
                <span className="font-mono">{tpl.borderRadius}px</span>
              </div>
              <input
                type="range"
                min={4}
                max={20}
                step={2}
                value={tpl.borderRadius}
                onChange={(e) => setTpl({ ...tpl, borderRadius: Number(e.target.value) })}
                className="w-full accent-blue-600"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-[10px] font-bold text-slate-600">
                <span>Separación</span>
                <span className="font-mono">{tpl.gap}px</span>
              </div>
              <input
                type="range"
                min={2}
                max={14}
                step={2}
                value={tpl.gap}
                onChange={(e) => setTpl({ ...tpl, gap: Number(e.target.value) })}
                className="w-full accent-blue-600"
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-100 bg-white px-5 py-3.5">
          <button
            type="button"
            onClick={() => setTpl({ ...DEFAULT_WIDGET_TEMPLATE })}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-[11px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restablecer
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-xl border border-slate-200 px-4 text-[11px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="h-9 rounded-xl bg-blue-600 px-5 text-[11px] font-bold text-white shadow-md shadow-blue-500/20 hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
            >
              {saving ? "Sincronizando..." : "Guardar y Sincronizar"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
