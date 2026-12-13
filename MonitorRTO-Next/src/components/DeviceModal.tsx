import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Plus, Sparkles, Trash2, Upload, X } from "lucide-react";
import type { ClientTelemetry, Device, DeviceIcon, ProbeKind } from "../types";
import { BADGE_COLOR_OPTIONS } from "../utils/badges";
import { DeviceIllustration } from "./DeviceIllustration";
import { SysSelect } from "./SysSelect";

interface DeviceModalProps {
  initial: Device | null;
  activeRigId: string;
  nextSortOrder: number;
  existingGroups: string[];
  existingHosts: string[];
  meshClients: ClientTelemetry[];
  onClose: () => void;
  onSave: (device: Device) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
  onImportLegacy: (jsonText: string) => Promise<number>;
}

const ICON_OPTIONS = [
  { value: "Workstation", label: "Workstation / PC" },
  { value: "Server", label: "Servidor / Box" },
  { value: "Router", label: "Router / Switch" },
  { value: "Firewall", label: "Firewall" },
  { value: "Cloud", label: "Nube / Internet" },
];

const PROBE_OPTIONS = [
  { value: "auto", label: "Automático (ICMP + HTTPS / HTTP / SSH / RDP / SMB)" },
  { value: "icmp", label: "ICMP Ping (con respaldo multi-protocolo)" },
  { value: "https", label: "HTTPS (Puerto 443 / Web Segura)" },
  { value: "http", label: "HTTP (Puerto 80 / Web / API)" },
  { value: "ssh", label: "SSH (Puerto 22 / Linux / MikroTik)" },
  { value: "tcp", label: "Puerto TCP personalizado (RDP, WinBox, Modbus...)" },
];

function inferGroupFromIp(ip: string, fallback: string): string {
  const t = ip.trim();
  if (t.startsWith("192.168.4.")) return "Local RTO (4.x)";
  if (t.startsWith("192.168.5.")) return "Sitio Remoto (5.x)";
  if (t.startsWith("10.193.") || t.startsWith("10.196.")) return "Red Corporativa (10.x)";
  if (t === "8.8.8.8" || t === "1.1.1.1") return "Internet";
  return fallback || "General";
}

function inferIconFromName(name: string): DeviceIcon {
  const upper = name.toUpperCase();
  if (upper.includes("SERVER") || upper.includes("BOX") || upper.includes("GEO")) return "Server";
  if (upper.includes("ROUTER") || upper.includes("GATEWAY") || upper.includes("SW") || upper.includes("MIKROTIK")) return "Router";
  if (upper.includes("FIREWALL") || upper.includes("FW")) return "Firewall";
  if (upper.includes("INTERNET") || upper.includes("CLOUD") || upper.includes("NUBE")) return "Cloud";
  return "Workstation";
}

export function DeviceModal({
  initial,
  activeRigId,
  nextSortOrder,
  existingGroups,
  existingHosts,
  meshClients,
  onClose,
  onSave,
  onDelete,
  onImportLegacy,
}: DeviceModalProps) {
  const isEdit = Boolean(initial);
  const [name, setName] = useState(initial?.name ?? "");
  const [host, setHost] = useState(initial?.host ?? "");
  const [extraHosts, setExtraHosts] = useState<string[]>(initial?.extraHosts ?? []);
  const [newExtraIp, setNewExtraIp] = useState("");
  const [widgetIpMode, setWidgetIpMode] = useState<string>(initial?.widgetIpMode ?? "primary");
  const [icon, setIcon] = useState<DeviceIcon>(initial?.icon ?? "Workstation");
  const [iconTouched, setIconTouched] = useState(isEdit);

  // Advanced fields (collapsed by default for ultra-fast entry!)
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [groupName, setGroupName] = useState(
    initial?.groupName ?? (existingGroups[0] || "")
  );
  const [badge, setBadge] = useState(initial?.badge ?? "");
  const [badgeColor, setBadgeColor] = useState(initial?.badgeColor ?? "blue");
  const [probeKind, setProbeKind] = useState<ProbeKind>(initial?.probeKind ?? "auto");
  const [probePort, setProbePort] = useState<string>(
    initial?.probePort ? String(initial.probePort) : "3389"
  );
  const [intervalMs, setIntervalMs] = useState<string>(
    String(initial?.intervalMs ?? 2000)
  );
  const [timeoutMs, setTimeoutMs] = useState<string>(
    String(initial?.timeoutMs ?? 1200)
  );
  const [outageThresholdSec, setOutageThresholdSec] = useState<string>(
    String(initial?.outageThresholdSec ?? 10)
  );
  const [latencyWarnMs, setLatencyWarnMs] = useState<string>(
    String(initial?.latencyWarnMs ?? 80)
  );
  const [muted, setMuted] = useState(initial?.muted ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importMsg, setImportMsg] = useState<string | null>(null);

  // Instant suggestions from connected LAN Clients not yet in the device list
  const suggestions = useMemo(() => {
    const known = new Set(existingHosts.map((h) => h.trim()));
    const list: { name: string; ip: string; icon: DeviceIcon }[] = [];
    for (const c of meshClients) {
      for (const ip of c.ips) {
        if (!known.has(ip)) {
          list.push({ name: c.hostname, ip, icon: inferIconFromName(c.hostname) });
        }
      }
    }
    return list.slice(0, 6);
  }, [meshClients, existingHosts]);

  function handleNameChange(val: string) {
    setName(val);
    if (!iconTouched) {
      setIcon(inferIconFromName(val));
    }
  }

  function handleAddExtraIps() {
    const candidates = newExtraIp
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s !== host.trim());
    if (candidates.length === 0) return;
    setExtraHosts((prev) => {
      const merged = [...prev];
      for (const ip of candidates) {
        if (!merged.includes(ip)) merged.push(ip);
      }
      return merged;
    });
    setNewExtraIp("");
  }

  function handleRemoveExtraIp(ip: string) {
    setExtraHosts((prev) => prev.filter((x) => x !== ip));
    if (widgetIpMode === `ip:${ip}`) {
      setWidgetIpMode("primary");
    }
  }

  const allConfiguredIps = useMemo(() => {
    const list: string[] = [];
    if (host.trim()) list.push(host.trim());
    for (const ex of extraHosts) {
      const t = ex.trim();
      if (t && !list.includes(t)) list.push(t);
    }
    return list;
  }, [host, extraHosts]);

  const widgetIpOptions = useMemo(() => {
    const opts = [
      {
        value: "primary",
        label: host.trim() ? `Solo IP Principal (${host.trim()})` : "Solo IP Principal",
      },
      { value: "all", label: "Mostrar TODAS las IPs del equipo" },
      { value: "active", label: "IP Activa (la que esté respondiendo)" },
    ];
    for (const ip of extraHosts) {
      if (ip.trim()) {
        opts.push({ value: `ip:${ip.trim()}`, label: `Solo IP: ${ip.trim()}` });
      }
    }
    return opts;
  }, [host, extraHosts]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !host.trim()) {
      setError("El nombre y la dirección IP son obligatorios.");
      return;
    }

    const parsedPort =
      probeKind === "icmp" || probeKind === "auto"
        ? null
        : Math.max(
            1,
            Math.min(
              65535,
              Number(probePort) ||
                (probeKind === "https"
                  ? 443
                  : probeKind === "http"
                    ? 80
                    : probeKind === "ssh"
                      ? 22
                      : 3389)
            )
          );

    const resolvedGroup = groupName.trim() || inferGroupFromIp(host, existingGroups[0] || "General");

    const device: Device = {
      id:
        initial?.id ??
        `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      rigId: initial?.rigId ?? activeRigId,
      name: name.trim(),
      host: host.trim(),
      extraHosts: extraHosts
        .map((x) => x.trim())
        .filter((x, i, arr) => x.length > 0 && x !== host.trim() && arr.indexOf(x) === i),
      widgetIpMode: widgetIpMode || "primary",
      icon,
      groupName: resolvedGroup,
      badge: badge.trim(),
      badgeColor,
      probeKind,
      probePort: parsedPort,
      intervalMs: Math.max(500, Number(intervalMs) || 2000),
      timeoutMs: Math.max(200, Number(timeoutMs) || 1200),
      outageThresholdSec: Math.max(2, Number(outageThresholdSec) || 10),
      latencyWarnMs: Math.max(5, Number(latencyWarnMs) || 80),
      enabled: initial?.enabled ?? true,
      muted,
      sortOrder: initial?.sortOrder ?? nextSortOrder,
    };

    try {
      setSaving(true);
      await onSave(device);
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleLegacyFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setImportMsg(null);
    try {
      const text = await file.text();
      const count = await onImportLegacy(text);
      setImportMsg(`Se importaron ${count} equipos desde ${file.name}.`);
      setTimeout(onClose, 900);
    } catch (err) {
      setError(String(err));
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-950/20">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-4 text-white">
          <div>
            <p className="text-[9px] font-black uppercase tracking-widest text-blue-300">
              Equipos RTO
            </p>
            <h2 className="text-base font-black italic tracking-tight">
              {isEdit ? `Editar: ${initial?.name}` : "Agregar Equipo"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-5">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}
          {importMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-700">
              {importMsg}
            </div>
          )}

          {/* 1-Click Autocomplete Suggestions from LAN Mesh */}
          {!isEdit && suggestions.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-blue-100 bg-blue-50/50 p-3">
              <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-blue-700">
                <Sparkles className="h-3 w-3" />
                <span>Detectados en la red (clic para autocompletar)</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {suggestions.map((s) => (
                  <button
                    key={`${s.name}-${s.ip}`}
                    type="button"
                    onClick={() => {
                      setName(s.name);
                      setHost(s.ip);
                      setIcon(s.icon);
                      setIconTouched(true);
                      setGroupName(inferGroupFromIp(s.ip, existingGroups[0] || "General"));
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700 hover:border-blue-400 hover:bg-blue-50 cursor-pointer"
                  >
                    <span>{s.name}</span>
                    <span className="font-mono text-blue-600">{s.ip}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* ONLY 3 Essential Fields */}
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Nombre del Equipo
              </label>
              <input
                type="text"
                autoFocus
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="Ej: (L) BOX 4"
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-800 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Tipo de Equipo (Imagen Ilustrativa)
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {ICON_OPTIONS.map((opt) => {
                  const active = icon === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setIcon(opt.value as DeviceIcon);
                        setIconTouched(true);
                      }}
                      className={`flex flex-col items-center gap-1 rounded-xl border p-2 text-center transition-all cursor-pointer ${
                        active
                          ? "border-blue-600 bg-blue-50 ring-1 ring-blue-600/20"
                          : "border-slate-200 bg-slate-50 hover:bg-slate-100"
                      }`}
                    >
                      <DeviceIllustration
                        kind={opt.value as DeviceIcon}
                        status="online"
                        className="h-8 w-8"
                      />
                      <span className="line-clamp-1 text-[9px] font-bold text-slate-700">
                        {opt.label.split(" / ")[0]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Dirección IP Principal / Host
              </label>
              <input
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="Ej: 192.168.4.247"
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 font-mono text-xs font-semibold text-slate-800 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>

            {/* Multi-IP: Extra IPs for the same equipment */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  IPs Adicionales del Equipo (Multi-IP)
                </label>
                <span className="font-mono text-[10px] font-semibold text-slate-400">
                  {allConfiguredIps.length} IP(s)
                </span>
              </div>

              {extraHosts.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {extraHosts.map((ip) => (
                    <span
                      key={ip}
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 font-mono text-[11px] font-bold text-blue-800"
                    >
                      {ip}
                      <button
                        type="button"
                        onClick={() => handleRemoveExtraIp(ip)}
                        className="rounded text-blue-500 hover:text-rose-600 cursor-pointer"
                        title="Quitar IP"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newExtraIp}
                  onChange={(e) => setNewExtraIp(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddExtraIps();
                    }
                  }}
                  placeholder="Agregar otra IP (ej. 192.168.5.101, 10.196.2.21)"
                  className="h-9 flex-1 rounded-xl border border-slate-200 bg-white px-3 font-mono text-xs font-semibold text-slate-800 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddExtraIps}
                  className="inline-flex h-9 items-center gap-1 rounded-xl bg-slate-900 px-3 text-[11px] font-bold text-white hover:bg-slate-800 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Agregar
                </button>
              </div>

              {extraHosts.length > 0 && (
                <div className="pt-1">
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    ¿Qué IP mostrar en el Widget?
                  </label>
                  <SysSelect
                    value={widgetIpMode}
                    onValueChange={setWidgetIpMode}
                    options={widgetIpOptions}
                    className="w-full"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Collapsible Opciones Avanzadas */}
          <div className="border-t border-slate-100 pt-2">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-600 hover:text-blue-700 cursor-pointer"
            >
              {showAdvanced ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              <span>Opciones avanzadas</span>
            </button>

            {showAdvanced && (
              <div className="mt-3 space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Grupo / Sitio
                    </label>
                    <input
                      type="text"
                      value={groupName}
                      onChange={(e) => setGroupName(e.target.value)}
                      placeholder="Auto por subred"
                      className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Badge (Opcional)
                    </label>
                    <input
                      type="text"
                      maxLength={18}
                      value={badge}
                      onChange={(e) => setBadge(e.target.value)}
                      placeholder="Vacío = oculto"
                      className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Color del Badge
                    </label>
                    <SysSelect
                      value={badgeColor}
                      onValueChange={setBadgeColor}
                      options={BADGE_COLOR_OPTIONS}
                      className="w-full"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Protocolo
                    </label>
                    <SysSelect
                      value={probeKind}
                      onValueChange={(v) => setProbeKind(v as ProbeKind)}
                      options={PROBE_OPTIONS}
                      className="w-full"
                    />
                  </div>
                </div>

                {probeKind !== "icmp" && (
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Puerto ({probeKind.toUpperCase()})
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={probePort}
                      onChange={(e) => setProbePort(e.target.value)}
                      className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-xs"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-[9px] font-bold uppercase text-slate-500">
                      Interv. (ms)
                    </label>
                    <input
                      type="number"
                      min={500}
                      step={500}
                      value={intervalMs}
                      onChange={(e) => setIntervalMs(e.target.value)}
                      className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[9px] font-bold uppercase text-slate-500">
                      Timeout
                    </label>
                    <input
                      type="number"
                      min={200}
                      step={200}
                      value={timeoutMs}
                      onChange={(e) => setTimeoutMs(e.target.value)}
                      className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[9px] font-bold uppercase text-slate-500">
                      Caída (s)
                    </label>
                    <input
                      type="number"
                      min={2}
                      value={outageThresholdSec}
                      onChange={(e) => setOutageThresholdSec(e.target.value)}
                      className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[9px] font-bold uppercase text-slate-500">
                      Alerta ms
                    </label>
                    <input
                      type="number"
                      min={5}
                      value={latencyWarnMs}
                      onChange={(e) => setLatencyWarnMs(e.target.value)}
                      className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={muted}
                      onChange={(e) => setMuted(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                    Silenciar alarma de este equipo
                  </label>

                  {!isEdit && (
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100">
                      <Upload className="h-3 w-3 text-blue-600" />
                      <span>Importar equipos.json (v5.7)</span>
                      <input
                        type="file"
                        accept=".json"
                        onChange={handleLegacyFile}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex items-center justify-between border-t border-slate-100 pt-3">
            {isEdit && initial && onDelete ? (
              <button
                type="button"
                onClick={async () => {
                  if (confirm(`¿Eliminar "${initial.name}" del monitoreo?`)) {
                    await onDelete(initial.id);
                    onClose();
                  }
                }}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 text-[11px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Eliminar
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-[11px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-10 rounded-xl bg-blue-600 px-5 text-[11px] font-bold text-white shadow-md shadow-blue-500/20 hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                {saving ? "Guardando..." : "Guardar"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
