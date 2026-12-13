import { useState } from "react";
import { ArrowDown, ArrowUp, BookmarkPlus, Palette, RotateCcw, Trash2, X } from "lucide-react";
import {
  DEFAULT_WIDGET_TEMPLATE,
  type ClientProfile,
  type ClientTelemetry,
  type LiveDeviceState,
  type SavedWidgetPreset,
  type WidgetTemplate,
} from "../types";
import { WidgetTileGrid } from "./WidgetView";

interface ClientProfileModalProps {
  client: ClientTelemetry;
  existingProfile: ClientProfile | null;
  defaultTemplate: WidgetTemplate;
  allDevices: LiveDeviceState[];
  savedPresets?: SavedWidgetPreset[];
  onSavePresets?: (next: SavedWidgetPreset[]) => Promise<void>;
  onClose: () => void;
  onSave: (profile: ClientProfile) => Promise<void>;
  onReset: (nodeId: string) => Promise<void>;
}

const THEMES = [
  { id: "sysvencol-dark", label: "Sysvencol Oscuro", bg: "#0f172a" },
  { id: "sysvencol-light", label: "Sysvencol Claro", bg: "#fcfdfe" },
  { id: "solid", label: "Sólido v5.7", bg: "#0a0f1a" },
  { id: "minimal", label: "Minimalista", bg: "#0a0f1a" },
];

const CLIENT_SIZE_PRESETS = [
  { label: "Barra Compacta", w: 680, h: 92 },
  { label: "Barra Mediana", w: 820, h: 142 },
  { label: "Cuadrícula", w: 460, h: 260 },
  { label: "Vertical", w: 190, h: 460 },
];

export function ClientProfileModal({
  client,
  existingProfile,
  defaultTemplate,
  allDevices,
  savedPresets = [],
  onSavePresets,
  onClose,
  onSave,
  onReset,
}: ClientProfileModalProps) {
  const [displayName, setDisplayName] = useState(
    existingProfile?.displayName || client.hostname
  );
  const [presetW, setPresetW] = useState<string>(
    existingProfile?.presetWidth
      ? String(existingProfile.presetWidth)
      : client.widgetWidth
        ? String(client.widgetWidth)
        : "760"
  );
  const [presetH, setPresetH] = useState<string>(
    existingProfile?.presetHeight
      ? String(existingProfile.presetHeight)
      : client.widgetHeight
        ? String(client.widgetHeight)
        : "148"
  );
  const [applySize, setApplySize] = useState(false);
  const [useAllDevices, setUseAllDevices] = useState(
    !existingProfile || existingProfile.deviceIds.length === 0
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(
    existingProfile?.deviceIds ?? allDevices.map((d) => d.device.id)
  );
  const [useCustomTemplate, setUseCustomTemplate] = useState(
    Boolean(existingProfile?.customTemplate)
  );
  const [tpl, setTpl] = useState<WidgetTemplate>(
    existingProfile?.customTemplate
      ? {
          ...DEFAULT_WIDGET_TEMPLATE,
          ...existingProfile.customTemplate,
          alwaysShowIcon: existingProfile.customTemplate.alwaysShowIcon ?? true,
          deviceIpOverrides: { ...(existingProfile.customTemplate.deviceIpOverrides ?? {}) },
        }
      : {
          ...DEFAULT_WIDGET_TEMPLATE,
          ...defaultTemplate,
          alwaysShowIcon: defaultTemplate.alwaysShowIcon ?? true,
          deviceIpOverrides: { ...(defaultTemplate.deviceIpOverrides ?? {}) },
        }
  );
  const [saving, setSaving] = useState(false);
  const [newPresetName, setNewPresetName] = useState("");
  const [savingPreset, setSavingPreset] = useState(false);

  async function handleSaveAsPreset() {
    if (!onSavePresets || !newPresetName.trim()) return;
    setSavingPreset(true);
    try {
      const preset: SavedWidgetPreset = {
        id: `preset-${Date.now().toString(36)}`,
        name: newPresetName.trim(),
        template: {
          ...(useCustomTemplate ? tpl : defaultTemplate),
          deviceIpOverrides: { ...((useCustomTemplate ? tpl : defaultTemplate).deviceIpOverrides ?? {}) },
        },
        width: Math.max(120, Number(presetW) || 760),
        height: Math.max(42, Number(presetH) || 148),
        deviceIds: useAllDevices ? [] : [...selectedIds],
      };
      await onSavePresets([...savedPresets, preset]);
      setNewPresetName("");
    } finally {
      setSavingPreset(false);
    }
  }

  function applySavedPreset(p: SavedWidgetPreset) {
    setUseCustomTemplate(true);
    setTpl({
      ...DEFAULT_WIDGET_TEMPLATE,
      ...p.template,
      alwaysShowIcon: p.template.alwaysShowIcon ?? true,
      deviceIpOverrides: { ...(p.template.deviceIpOverrides ?? {}) },
    });
    setPresetW(String(p.width || 760));
    setPresetH(String(p.height || 148));
    setApplySize(true);
    if (p.deviceIds && p.deviceIds.length > 0) {
      setUseAllDevices(false);
      setSelectedIds([...p.deviceIds]);
    }
  }

  function setClientDeviceIpOverride(deviceId: string, val: string) {
    setUseCustomTemplate(true);
    setTpl((prev) => {
      const next = { ...(prev.deviceIpOverrides ?? {}) };
      if (!val) delete next[deviceId];
      else next[deviceId] = val;
      return { ...prev, deviceIpOverrides: next };
    });
  }

  const previewDevices = useAllDevices
    ? allDevices
    : selectedIds
        .map((id) => allDevices.find((d) => d.device.id === id))
        .filter((d): d is LiveDeviceState => Boolean(d));

  const effectiveTpl = useCustomTemplate ? tpl : defaultTemplate;

  function toggleDevice(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function moveSelected(id: string, delta: -1 | 1) {
    setSelectedIds((prev) => {
      const idx = prev.indexOf(id);
      const target = idx + delta;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  }

  async function handleSave() {
    setSaving(true);
    try {
      await onSave({
        nodeId: client.nodeId,
        displayName: displayName.trim() || client.hostname,
        deviceIds: useAllDevices ? [] : selectedIds,
        customTemplate: useCustomTemplate ? tpl : null,
        presetWidth: applySize ? Math.max(140, Number(presetW) || 760) : existingProfile?.presetWidth ?? null,
        presetHeight: applySize ? Math.max(50, Number(presetH) || 148) : existingProfile?.presetHeight ?? null,
        remoteOpen: existingProfile?.remoteOpen ?? null,
        remoteLocked: existingProfile?.remoteLocked ?? null,
        commandSeq: applySize ? (existingProfile?.commandSeq ?? 0) + 1 : existingProfile?.commandSeq ?? 0,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  const toggles: { key: keyof WidgetTemplate; label: string }[] = [
    { key: "alwaysShowIcon", label: "Siempre ícono" },
    { key: "showIcon", label: "Ícono" },
    { key: "showName", label: "Nombre" },
    { key: "showIp", label: "IP" },
    { key: "showLatency", label: "Latencia" },
    { key: "showBadge", label: "Badge" },
    { key: "showStatusBar", label: "Barra Color" },
    { key: "showSla", label: "SLA %" },
    { key: "showClientTelemetry", label: "CPU/RAM" },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Palette className="h-5 w-5 text-purple-400" />
            <div>
              <p className="text-[9px] font-black uppercase tracking-widest text-blue-300">
                Configuración Individual por PC Cliente
              </p>
              <h2 className="text-base font-black italic">
                Widget de {client.hostname}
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

        {/* Live Preview */}
        <div className="border-b border-slate-200 bg-slate-100 p-4">
          <div className="mb-1.5 flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-slate-500">
            <span>Vista Previa en {client.hostname}</span>
            <span>{previewDevices.length} equipo(s) visibles</span>
          </div>
          <div
            className="h-32 w-full overflow-hidden rounded-xl border border-slate-800 p-2"
            style={{ backgroundColor: effectiveTpl.bgColor, opacity: effectiveTpl.opacity }}
          >
            <WidgetTileGrid
              devices={previewDevices}
              template={effectiveTpl}
              width={680}
              height={116}
            />
          </div>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Saved Reusable Presets Bar */}
          {onSavePresets && (
            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-indigo-800">
                  Plantillas Guardadas (Aplicar o Guardar para otros Clientes)
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newPresetName}
                    onChange={(e) => setNewPresetName(e.target.value)}
                    placeholder="Guardar esta config como..."
                    className="h-7 w-44 rounded-lg border border-indigo-200 bg-white px-2 text-[11px] font-semibold"
                  />
                  <button
                    type="button"
                    disabled={savingPreset || !newPresetName.trim()}
                    onClick={() => void handleSaveAsPreset()}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 text-[10.5px] font-bold text-white hover:bg-indigo-700 disabled:opacity-40 cursor-pointer"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" />
                    Guardar
                  </button>
                </div>
              </div>
              {savedPresets.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {savedPresets.map((p) => (
                    <div
                      key={p.id}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white pl-2.5 pr-1 py-1 text-[11px] font-bold text-slate-800"
                    >
                      <button
                        type="button"
                        onClick={() => applySavedPreset(p)}
                        className="hover:text-indigo-700 cursor-pointer"
                      >
                        {p.name}{" "}
                        <span className="font-mono text-[9.5px] text-slate-400">
                          {p.width}×{p.height}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onSavePresets(savedPresets.filter((x) => x.id !== p.id))}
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

          {/* 0. Nombre personalizado + Tamaño del Widget */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[10px] font-black uppercase tracking-wider text-slate-500">
                Nombre Personalizado de esta PC
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={client.hostname}
                className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-900"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                  Tamaño Remoto del Widget
                </label>
                <label className="flex cursor-pointer items-center gap-1 text-[10px] font-bold text-blue-700">
                  <input
                    type="checkbox"
                    checked={applySize}
                    onChange={(e) => setApplySize(e.target.checked)}
                  />
                  Redimensionar
                </label>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={140}
                  max={2400}
                  value={presetW}
                  onChange={(e) => {
                    setPresetW(e.target.value);
                    setApplySize(true);
                  }}
                  className="h-9 w-20 rounded-xl border border-slate-200 bg-white px-2 text-center font-mono text-xs font-bold"
                />
                <span className="text-slate-400">×</span>
                <input
                  type="number"
                  min={50}
                  max={1400}
                  value={presetH}
                  onChange={(e) => {
                    setPresetH(e.target.value);
                    setApplySize(true);
                  }}
                  className="h-9 w-20 rounded-xl border border-slate-200 bg-white px-2 text-center font-mono text-xs font-bold"
                />
              </div>
            </div>

            <div className="sm:col-span-2 flex flex-wrap gap-1.5">
              {CLIENT_SIZE_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setPresetW(String(p.w));
                    setPresetH(String(p.h));
                    setApplySize(true);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700 hover:border-blue-400 hover:text-blue-700 cursor-pointer"
                >
                  {p.label} ({p.w}×{p.h})
                </button>
              ))}
            </div>
          </div>

          {/* 1. Equipos visibles para este cliente */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                1. Equipos que verá esta PC en su Widget
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
                <input
                  type="checkbox"
                  checked={useAllDevices}
                  onChange={(e) => setUseAllDevices(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                Mostrar todos los equipos del Monitor
              </label>
            </div>

            {!useAllDevices && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {allDevices.map((item) => {
                    const checked = selectedIds.includes(item.device.id);
                    const pos = selectedIds.indexOf(item.device.id);
                    const allIps = [item.device.host, ...(item.device.extraHosts ?? [])].filter(Boolean);
                    const curIpOv = effectiveTpl.deviceIpOverrides?.[item.device.id] ?? "";
                    return (
                      <div
                        key={item.device.id}
                        className={`flex flex-col gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-bold transition-colors ${
                          checked
                            ? "border-blue-300 bg-blue-50/70 text-blue-900"
                            : "border-slate-200 bg-white text-slate-500"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <label className="flex flex-1 cursor-pointer items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleDevice(item.device.id)}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                            />
                            <div className="min-w-0">
                              <div className="truncate text-[11px]">
                                {checked ? `${pos + 1}. ` : ""}
                                {item.device.name}
                              </div>
                              <div className="truncate font-mono text-[9px] text-slate-400">
                                {item.device.host}
                              </div>
                            </div>
                          </label>
                          {checked && (
                            <div className="flex flex-col gap-0.5 shrink-0">
                              <button
                                type="button"
                                disabled={pos <= 0}
                                onClick={() => moveSelected(item.device.id, -1)}
                                className="flex h-4 w-4 items-center justify-center rounded border border-blue-200 bg-white text-blue-700 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="h-2.5 w-2.5" />
                              </button>
                              <button
                                type="button"
                                disabled={pos >= selectedIds.length - 1}
                                onClick={() => moveSelected(item.device.id, 1)}
                                className="flex h-4 w-4 items-center justify-center rounded border border-blue-200 bg-white text-blue-700 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="h-2.5 w-2.5" />
                              </button>
                            </div>
                          )}
                        </div>
                        {checked && allIps.length > 1 && (
                          <select
                            value={curIpOv}
                            onChange={(e) => setClientDeviceIpOverride(item.device.id, e.target.value)}
                            className="h-6 w-full rounded-lg border border-blue-200 bg-white px-1.5 font-mono text-[9.5px] font-bold text-blue-900"
                          >
                            <option value="">IP Auto ({allIps.length} IPs)</option>
                            <option value="all">Mostrar TODAS</option>
                            <option value="active">IP Activa</option>
                            {allIps.map((ip) => (
                              <option key={ip} value={`ip:${ip}`}>
                                Solo {ip}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 2. Plantilla visual propia */}
          <div className="space-y-3 border-t border-slate-100 pt-4">
            <div className="flex items-center justify-between">
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                2. Plantilla Visual para esta PC
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
                <input
                  type="checkbox"
                  checked={useCustomTemplate}
                  onChange={(e) => setUseCustomTemplate(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-purple-600"
                />
                Usar plantilla personalizada (independiente del Monitor)
              </label>
            </div>

            {useCustomTemplate && (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {THEMES.map((t) => {
                    const isActive =
                      tpl.theme === t.id || (t.id === "sysvencol-dark" && tpl.theme === "dark");
                    return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTpl({ ...tpl, theme: t.id, bgColor: t.bg })}
                      className={`rounded-xl border px-3 py-2 text-xs font-black cursor-pointer ${
                        isActive
                          ? "border-blue-600 bg-blue-50 text-blue-800"
                          : "border-slate-200 bg-white text-slate-600"
                      }`}
                    >
                      {t.label}
                    </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {toggles.map((item) => {
                    const checked = Boolean(tpl[item.key]);
                    return (
                      <label
                        key={item.key}
                        className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold ${
                          checked
                            ? "border-blue-200 bg-blue-50 text-blue-900"
                            : "border-slate-200 bg-white text-slate-500"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const nextVal = e.target.checked;
                            setTpl((prev) => {
                              if (item.key === "alwaysShowIcon") {
                                return {
                                  ...prev,
                                  alwaysShowIcon: nextVal,
                                  showIcon: nextVal ? true : prev.showIcon,
                                };
                              }
                              if (item.key === "showIcon" && !nextVal) {
                                return { ...prev, showIcon: false, alwaysShowIcon: false };
                              }
                              return { ...prev, [item.key]: nextVal };
                            });
                          }}
                          className="h-3.5 w-3.5 rounded text-blue-600"
                        />
                        <span>{item.label}</span>
                      </label>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {[
                    { key: "colorOnline" as const, label: "Online" },
                    { key: "colorDegraded" as const, label: "Lento" },
                    { key: "colorOffline" as const, label: "Caído" },
                    { key: "bgColor" as const, label: "Fondo" },
                  ].map((c) => (
                    <label
                      key={c.key}
                      className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700"
                    >
                      <span>{c.label}</span>
                      <input
                        type="color"
                        value={tpl[c.key]}
                        onChange={(e) => setTpl({ ...tpl, [c.key]: e.target.value })}
                        className="h-5 w-7 cursor-pointer border-0 bg-transparent"
                      />
                    </label>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div>
                    <div className="flex justify-between text-[10px] font-bold text-slate-600">
                      <span>Texto</span>
                      <span>{Math.round(tpl.fontScale * 100)}%</span>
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
                    <div className="flex justify-between text-[10px] font-bold text-slate-600">
                      <span>Opacidad</span>
                      <span>{Math.round(tpl.opacity * 100)}%</span>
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
                  <div className="flex items-end justify-end">
                    <button
                      type="button"
                      onClick={() => setTpl({ ...DEFAULT_WIDGET_TEMPLATE })}
                      className="text-[10px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      Restablecer colores
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-100 bg-white px-5 py-3.5">
          {existingProfile ? (
            <button
              type="button"
              onClick={async () => {
                await onReset(client.nodeId);
                onClose();
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-[11px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Heredar del Monitor
            </button>
          ) : (
            <div />
          )}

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
              {saving ? "Aplicando..." : `Aplicar a ${client.hostname}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
