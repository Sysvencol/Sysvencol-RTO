"use client";

import { useState } from "react";
import { Bell, MapPin, Monitor, Palette, Radio, X } from "lucide-react";
import type { ClientRow, DeviceRow, LocationRow, RigRow } from "./types";

export type SendCommandFn = (
  rigId: string,
  action: string,
  payload: Record<string, unknown>
) => Promise<boolean>;

interface LocationModalProps {
  rigId: string;
  initial?: LocationRow | null;
  onSend: SendCommandFn;
  onClose: () => void;
}

export function LocationModal({ rigId, initial, onSend, onClose }: LocationModalProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const ok = await onSend(rigId || "*", "upsert_location", {
      id: initial?.id,
      name: name.trim(),
      description: description.trim(),
    });
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <ModalShell title={initial ? "Editar Ubicación" : "Nueva Ubicación"} icon={<MapPin className="h-4 w-4 text-blue-400" />} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Nombre</label>
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej. PDVSA Petropiar — Macolla F2"
            className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
          />
        </div>
        <div>
          <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Descripción</label>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Campo / Sede"
            className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
          />
        </div>
        <ModalFooter saving={saving} onClose={onClose} />
      </form>
    </ModalShell>
  );
}

interface RigModalProps {
  targetRigId: string;
  locations: LocationRow[];
  initial?: RigRow | null;
  onSend: SendCommandFn;
  onClose: () => void;
}

export function RigModal({ targetRigId, locations, initial, onSend, onClose }: RigModalProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [locationId, setLocationId] = useState(initial?.locationId ?? locations[0]?.id ?? "");
  const [rigType, setRigType] = useState(initial?.rigType ?? "taladro");
  const [subnet, setSubnet] = useState(initial?.subnet ?? "192.168.4.0/24");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const ok = await onSend(targetRigId || "*", "upsert_rig", {
      id: initial?.id,
      locationId,
      name: name.trim(),
      rigType,
      subnet: subnet.trim(),
    });
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <ModalShell title={initial ? "Editar Taladro / Sede" : "Nuevo Taladro / Sede"} icon={<Radio className="h-4 w-4 text-emerald-400" />} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Ubicación</label>
          <select
            required
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
          >
            {locations.map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Nombre</label>
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej. Taladro EDV-842"
            className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
          />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Tipo</label>
            <select
              value={rigType}
              onChange={(e) => setRigType(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
            >
              <option value="taladro">Taladro</option>
              <option value="sede">Sede / Oficina</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Subred</label>
            <input
              value={subnet}
              onChange={(e) => setSubnet(e.target.value)}
              placeholder="192.168.4.0/24"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs font-semibold"
            />
          </div>
        </div>
        <ModalFooter saving={saving} onClose={onClose} />
      </form>
    </ModalShell>
  );
}

interface DeviceModalProps {
  rigs: RigRow[];
  defaultRigId: string;
  initial?: DeviceRow | null;
  onSend: SendCommandFn;
  onClose: () => void;
}

export function DeviceModal({ rigs, defaultRigId, initial, onSend, onClose }: DeviceModalProps) {
  const [rigId, setRigId] = useState(initial?.rigId ?? defaultRigId ?? rigs[0]?.id ?? "");
  const [name, setName] = useState(initial?.name ?? "");
  const [host, setHost] = useState(initial?.host ?? "");
  const [extraHostsStr, setExtraHostsStr] = useState((initial?.extraHosts ?? []).join(", "));
  const [groupName, setGroupName] = useState(initial?.groupName ?? "General");
  const [icon, setIcon] = useState(initial?.icon ?? "Workstation");
  const [badge, setBadge] = useState(initial?.badge ?? "");
  const [badgeColor, setBadgeColor] = useState(initial?.badgeColor ?? "blue");
  const [probeKind, setProbeKind] = useState(initial?.probeKind ?? "auto");
  const [probePort, setProbePort] = useState(initial?.probePort ? String(initial.probePort) : "");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const extraHosts = extraHostsStr
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const ok = await onSend(rigId, "upsert_device", {
      id: initial?.id,
      rigId,
      name: name.trim(),
      host: host.trim(),
      extraHosts,
      groupName: groupName.trim() || "General",
      icon,
      badge: badge.trim(),
      badgeColor,
      probeKind,
      probePort: probePort.trim() ? Number(probePort) : null,
    });
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <ModalShell title={initial ? `Editar ${initial.name}` : "Nuevo Equipo"} icon={<Monitor className="h-4 w-4 text-blue-400" />} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Taladro / Monitor</label>
            <select
              required
              value={rigId}
              onChange={(e) => setRigId(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
            >
              {rigs.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Grupo</label>
            <input
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Ej. Direccional SLB"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Nombre</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. BOX 4 (GO BOX)"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">IP Principal</label>
            <input
              required
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="192.168.4.232"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs font-semibold"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
            IPs Adicionales (separadas por coma)
          </label>
          <input
            value={extraHostsStr}
            onChange={(e) => setExtraHostsStr(e.target.value)}
            placeholder="192.168.5.100, 10.196.2.21"
            className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs font-semibold"
          />
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Icono</label>
            <select
              value={icon}
              onChange={(e) => setIcon(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold"
            >
              <option value="Workstation">Workstation</option>
              <option value="Server">Server</option>
              <option value="Router">Router</option>
              <option value="Firewall">Firewall</option>
              <option value="Cloud">Cloud</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Protocolo</label>
            <select
              value={probeKind}
              onChange={(e) => setProbeKind(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold"
            >
              <option value="auto">Auto</option>
              <option value="icmp">ICMP</option>
              <option value="tcp">TCP</option>
              <option value="http">HTTP</option>
              <option value="https">HTTPS</option>
              <option value="ssh">SSH</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Puerto (opc.)</label>
            <input
              type="number"
              value={probePort}
              onChange={(e) => setProbePort(e.target.value)}
              placeholder="Ej. 443"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 font-mono text-xs font-semibold"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Etiqueta (Badge)</label>
            <input
              value={badge}
              onChange={(e) => setBadge(e.target.value)}
              placeholder="Ej. PUENTE / SLB"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Color Badge</label>
            <select
              value={badgeColor}
              onChange={(e) => setBadgeColor(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
            >
              <option value="blue">Azul</option>
              <option value="cyan">Cyan</option>
              <option value="emerald">Verde</option>
              <option value="amber">Ámbar</option>
              <option value="purple">Púrpura</option>
              <option value="rose">Rojo</option>
            </select>
          </div>
        </div>

        <ModalFooter saving={saving} onClose={onClose} />
      </form>
    </ModalShell>
  );
}

interface ClientProfileWebModalProps {
  client: ClientRow;
  devices: DeviceRow[];
  onSend: SendCommandFn;
  onClose: () => void;
}

export function ClientProfileWebModal({
  client,
  devices,
  onSend,
  onClose,
}: ClientProfileWebModalProps) {
  const [displayName, setDisplayName] = useState(client.hostname);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const rigDevices = devices.filter((d) => d.rigId === client.rigId);

  function toggleDevice(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const ok = await onSend(client.rigId, "update_client_profile", {
      nodeId: client.nodeId,
      displayName: displayName.trim() || client.hostname,
      deviceIds: selectedIds,
    });
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <ModalShell title={`Perfil remoto — ${client.hostname}`} icon={<Palette className="h-4 w-4 text-purple-400" />} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Nombre visible</label>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
          />
        </div>
        <div>
          <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
            Equipos en Widget (vacío = todos los del taladro)
          </label>
          <div className="max-h-44 space-y-1 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2">
            {rigDevices.map((d) => (
              <label key={d.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs hover:bg-white">
                <input
                  type="checkbox"
                  checked={selectedIds.includes(d.id)}
                  onChange={() => toggleDevice(d.id)}
                  className="h-3.5 w-3.5 rounded border-slate-300"
                />
                <span className="font-bold text-slate-800">{d.name}</span>
                <span className="font-mono text-[10px] text-slate-400">{d.host}</span>
              </label>
            ))}
          </div>
        </div>
        <ModalFooter saving={saving} onClose={onClose} />
      </form>
    </ModalShell>
  );
}

interface AlertsSettingsModalProps {
  rigs: RigRow[];
  defaultRigId: string;
  onSend: SendCommandFn;
  onClose: () => void;
}

export function AlertsSettingsModal({
  rigs,
  defaultRigId,
  onSend,
  onClose,
}: AlertsSettingsModalProps) {
  const [rigId, setRigId] = useState(defaultRigId === "ALL" ? rigs[0]?.id ?? "*" : defaultRigId);
  const [telegramEnabled, setTelegramEnabled] = useState(true);
  const [telegramChatId, setTelegramChatId] = useState("");
  const [telegramBotToken, setTelegramBotToken] = useState("");
  const [dailyEmailEnabled, setDailyEmailEnabled] = useState(true);
  const [dailyEmailTo, setDailyEmailTo] = useState("");
  const [dailyEmailHour, setDailyEmailHour] = useState("7");
  const [dailyEmailResendKey, setDailyEmailResendKey] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const payload: Record<string, unknown> = {
      telegramEnabled,
      dailyEmailEnabled,
      dailyEmailHour: Number(dailyEmailHour) || 7,
    };
    if (telegramChatId.trim()) payload.telegramChatId = telegramChatId.trim();
    if (telegramBotToken.trim()) payload.telegramBotToken = telegramBotToken.trim();
    if (dailyEmailTo.trim()) payload.dailyEmailTo = dailyEmailTo.trim();
    if (dailyEmailResendKey.trim()) payload.dailyEmailResendKey = dailyEmailResendKey.trim();

    const ok = await onSend(rigId, "update_alert_settings", payload);
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <ModalShell title="Configurar Alertas Remotas del Monitor" icon={<Bell className="h-4 w-4 text-amber-400" />} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Monitor Destino</label>
          <select
            value={rigId}
            onChange={(e) => setRigId(e.target.value)}
            className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
          >
            <option value="*">Todos los Monitores</option>
            {rigs.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
          <label className="flex items-center gap-2 text-xs font-black text-slate-800">
            <input
              type="checkbox"
              checked={telegramEnabled}
              onChange={(e) => setTelegramEnabled(e.target.checked)}
            />
            Alertas Telegram
          </label>
          <input
            value={telegramChatId}
            onChange={(e) => setTelegramChatId(e.target.value)}
            placeholder="Chat ID (dejar vacío para conservar actual)"
            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs"
          />
          <input
            type="password"
            value={telegramBotToken}
            onChange={(e) => setTelegramBotToken(e.target.value)}
            placeholder="Bot Token (dejar vacío para conservar actual)"
            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs"
          />
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
          <label className="flex items-center gap-2 text-xs font-black text-slate-800">
            <input
              type="checkbox"
              checked={dailyEmailEnabled}
              onChange={(e) => setDailyEmailEnabled(e.target.checked)}
            />
            Resumen Diario por Correo (Resend)
          </label>
          <div className="grid grid-cols-3 gap-2">
            <input
              value={dailyEmailTo}
              onChange={(e) => setDailyEmailTo(e.target.value)}
              placeholder="destinos@sysvencol.com"
              className="col-span-2 h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
            />
            <input
              type="number"
              min={0}
              max={23}
              value={dailyEmailHour}
              onChange={(e) => setDailyEmailHour(e.target.value)}
              placeholder="Hora (0-23)"
              className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs"
            />
          </div>
          <input
            type="password"
            value={dailyEmailResendKey}
            onChange={(e) => setDailyEmailResendKey(e.target.value)}
            placeholder="Resend API Key (dejar vacío para conservar actual)"
            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs"
          />
        </div>

        <ModalFooter saving={saving} onClose={onClose} />
      </form>
    </ModalShell>
  );
}

function ModalShell({
  title,
  icon,
  onClose,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-3.5 text-white">
          <div className="flex items-center gap-2">
            {icon}
            <h2 className="text-sm font-black italic">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

function ModalFooter({ saving, onClose }: { saving: boolean; onClose: () => void }) {
  return (
    <div className="flex justify-end gap-2 pt-2">
      <button
        type="button"
        onClick={onClose}
        className="h-9 rounded-xl border border-slate-200 bg-white px-4 text-[11px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
      >
        Cancelar
      </button>
      <button
        type="submit"
        disabled={saving}
        className="h-9 rounded-xl bg-blue-600 px-4 text-[11px] font-bold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
      >
        {saving ? "Enviando..." : "Enviar al Monitor"}
      </button>
    </div>
  );
}
