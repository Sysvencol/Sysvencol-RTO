import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Globe,
  Pencil,
  Plus,
  RefreshCw,
  Router,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import {
  mikrotikCreateRule,
  mikrotikDeleteRule,
  mikrotikGetRules,
  mikrotikSetRuleDisabled,
  mikrotikUpdateRule,
} from "../api";
import type {
  AppSettings,
  MikrotikLease,
  MikrotikOverview,
  MikrotikRule,
} from "../types";
import { SysSelect } from "./SysSelect";

interface MikrotikViewProps {
  settings: AppSettings;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onToast: (msg: string) => void;
}

const KNOWN_PC_LABELS: Record<string, string> = {
  "192.168.4.246": "E - STEERING (SYS-842-PC-03)",
  "192.168.4.247": "E - PERFORM (SYS-842-PC-01)",
  "192.168.4.232": "GO BOX / BOX 4",
  "192.168.4.236": "PC - SYSVENCOL (SYS-842-PC-04)",
  "192.168.4.228": "PC - COMPANY (Command Center)",
  "192.168.4.1": "MikroTik hAP ax lite (GW)",
};

const EDV842_MIKROTIK_META = {
  model: "MikroTik hAP ax lite (L41G-2axD)",
  serial: "HKB0AN3PSCP",
  routerOs: "7.25.1",
  ssid: "SYSVENCOL - RTO",
  gateway: "192.168.4.1/24",
  backupDate: "2026-12-08",
};

export function MikrotikView({
  settings,
  onSaveSettings,
  onToast,
}: MikrotikViewProps) {
  const [host, setHost] = useState(settings.mikrotikHost || "192.168.4.1");
  const [user, setUser] = useState(settings.mikrotikUser || "admin");
  const [password, setPassword] = useState(settings.mikrotikPassword || "");
  const [useHttps, setUseHttps] = useState(settings.mikrotikUseHttps || false);

  const [overview, setOverview] = useState<MikrotikOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Quick Create Modal (Internet Block Only)
  const [showCreate, setShowCreate] = useState(false);
  const [selectedLeaseId, setSelectedLeaseId] = useState("MANUAL");
  const [newComment, setNewComment] = useState("");
  const [newTarget, setNewTarget] = useState("");
  const [startBlocked, setStartBlocked] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Quick Edit Modal
  const [editingRule, setEditingRule] = useState<MikrotikRule | null>(null);
  const [editComment, setEditComment] = useState("");
  const [editTarget, setEditTarget] = useState("");
  const [editDisabled, setEditDisabled] = useState(false);

  const leaseMap = useMemo(() => {
    const m = new Map<string, MikrotikLease>();
    for (const l of overview?.leases ?? []) m.set(l.id, l);
    return m;
  }, [overview?.leases]);

  const leaseOptions = useMemo(() => {
    const opts = [{ value: "MANUAL", label: "ESCRIBIR IP MANUALMENTE" }];
    for (const l of overview?.leases ?? []) {
      const label = l.comment || l.hostName || l.address;
      opts.push({ value: l.id, label: `${label} (${l.address})` });
    }
    return opts;
  }, [overview?.leases]);

  function resolvePcName(ip: string, fallback: string): string {
    const fromLease = overview?.leases.find((l) => l.address === ip);
    if (fromLease) {
      return fromLease.comment || fromLease.hostName || KNOWN_PC_LABELS[ip] || fallback;
    }
    return KNOWN_PC_LABELS[ip] || fallback || ip;
  }

  async function handleConnect(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const updated: AppSettings = {
        ...settings,
        mikrotikHost: host.trim() || "192.168.4.1",
        mikrotikUser: user.trim() || "admin",
        mikrotikPassword: password,
        mikrotikUseHttps: useHttps,
      };
      await onSaveSettings(updated);
      const data = await mikrotikGetRules();
      setOverview(data);
      onToast(`Conectado a MikroTik (${data.routerHost})`);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleToggleRule(rule: MikrotikRule) {
    const willBlock = rule.disabled;
    setError(null);
    setBusyRuleId(rule.id);
    try {
      const data = await mikrotikSetRuleDisabled("firewall_filter", rule.id, !rule.disabled);
      setOverview(data);
      onToast(willBlock ? "Internet bloqueado" : "Internet activado");
    } catch (err) {
      setError(String(err));
    } finally {
      setBusyRuleId(null);
    }
  }

  function handleSelectLease(leaseId: string) {
    setSelectedLeaseId(leaseId);
    if (leaseId === "MANUAL") return;
    const lease = leaseMap.get(leaseId);
    if (!lease) return;
    const pcLabel = lease.comment || lease.hostName || lease.address;
    setNewComment(`BLOQUEAR_${pcLabel}`);
    setNewTarget(lease.address);
  }

  function openCreateModal() {
    setSelectedLeaseId("MANUAL");
    setNewComment("");
    setNewTarget("");
    setStartBlocked(false);
    setShowCreate(true);
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!newTarget.trim()) {
      setError("Selecciona una PC o escribe su dirección IP.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const data = await mikrotikCreateRule({
        mode: "internet_ip",
        comment: newComment.trim(),
        target: newTarget.trim(),
        startBlocked,
      });
      setOverview(data);
      setShowCreate(false);
      onToast("Regla de bloqueo de Internet creada");
    } catch (err) {
      setError(String(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEditSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingRule) return;
    setSubmitting(true);
    setError(null);
    try {
      const data = await mikrotikUpdateRule({
        kind: "firewall_filter",
        ruleId: editingRule.id,
        comment: editComment.trim(),
        target: editTarget.trim(),
        disabled: editDisabled,
      });
      setOverview(data);
      setEditingRule(null);
      onToast("Regla actualizada");
    } catch (err) {
      setError(String(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteRule(rule: MikrotikRule) {
    if (!window.confirm(`¿Eliminar esta regla de bloqueo de Internet?\n${rule.comment || rule.target}`)) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const data = await mikrotikDeleteRule("firewall_filter", rule.id);
      setOverview(data);
      setEditingRule(null);
      onToast("Regla eliminada");
    } catch (err) {
      setError(String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Compact Connection Card */}
      <form
        onSubmit={handleConnect}
        className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-blue-100 bg-blue-50 text-blue-600">
              <Router className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-black italic text-slate-900">
                MikroTik — Control de Internet por PC
              </h2>
              <p className="text-[11px] font-medium text-slate-500">
                {EDV842_MIKROTIK_META.model} · S/N <code className="font-mono font-bold text-slate-700">{EDV842_MIKROTIK_META.serial}</code> · RouterOS {EDV842_MIKROTIK_META.routerOs} · Wi-Fi <code className="font-mono font-bold text-slate-700">{EDV842_MIKROTIK_META.ssid}</code>
              </p>
            </div>
          </div>

          {overview?.connected && (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-black uppercase text-emerald-700">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                {overview.routerHost}
              </span>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-[11px] font-bold text-white hover:bg-slate-800 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-blue-400" />
                Agregar PC
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-2.5">
          <div className="w-36 shrink-0">
            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              IP Router
            </label>
            <input
              type="text"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="192.168.4.1"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs font-semibold"
            />
          </div>

          <div className="w-32 shrink-0">
            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Usuario
            </label>
            <input
              type="text"
              value={user}
              onChange={(e) => setUser(e.target.value)}
              placeholder="admin"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
            />
          </div>

          <div className="flex-1 min-w-[150px]">
            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Contraseña
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
            />
          </div>

          <label className="flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-[11px] font-bold text-slate-600">
            <input
              type="checkbox"
              checked={useHttps}
              onChange={(e) => setUseHttps(e.target.checked)}
              className="h-3.5 w-3.5 rounded text-blue-600"
            />
            HTTPS
          </label>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-blue-600 px-4 text-[11px] font-bold text-white shadow-md shadow-blue-500/20 hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {loading ? "Conectando..." : overview ? "Actualizar" : "Conectar"}
          </button>
        </div>

        {error && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </form>

      {/* Internet Access Control List ONLY */}
      {overview && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-blue-600" />
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-900">
                Acceso a Internet por Equipo ({overview.firewallRules.length})
              </h3>
            </div>
          </div>

          {overview.firewallRules.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-400">
              No hay reglas configuradas. Pulsa <strong>+ Agregar PC</strong> para crear una.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {overview.firewallRules.map((rule) => {
                const isBlocking = !rule.disabled && rule.action === "drop";
                const pcName = resolvePcName(rule.target, rule.comment);
                return (
                  <div
                    key={rule.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border p-3 ${
                      isBlocking
                        ? "border-rose-200 bg-rose-50/60"
                        : "border-slate-100 bg-slate-50/70"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {isBlocking ? (
                          <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600" />
                        ) : (
                          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                        )}
                        <span className="truncate text-xs font-black text-slate-900">
                          {pcName}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] text-slate-500">
                        <span>{rule.target}</span>
                        <span>·</span>
                        <span className="truncate">{isBlocking ? "Sin Internet" : "Con Internet"}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRule(rule);
                          setEditComment(rule.comment);
                          setEditTarget(rule.target);
                          setEditDisabled(rule.disabled);
                        }}
                        title="Editar o eliminar"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-blue-300 hover:text-blue-600 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={busyRuleId === rule.id}
                        onClick={() => void handleToggleRule(rule)}
                        className={`h-8 rounded-lg px-3 text-[11px] font-bold transition-all active:scale-95 disabled:opacity-50 cursor-pointer ${
                          isBlocking
                            ? "bg-emerald-600 text-white hover:bg-emerald-700"
                            : "border border-rose-200 bg-white text-rose-700 hover:bg-rose-50"
                        }`}
                      >
                        {busyRuleId === rule.id
                          ? "..."
                          : isBlocking
                            ? "Activar Internet"
                            : "Bloquear Internet"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Quick Create Internet Rule Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-4 text-white">
              <h3 className="text-sm font-black italic">Agregar PC — Control de Internet</h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-4 p-5">
              {(overview?.leases.length ?? 0) > 0 && (
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Elegir PC conectada (DHCP)
                  </label>
                  <SysSelect
                    value={selectedLeaseId}
                    onValueChange={handleSelectLease}
                    options={leaseOptions}
                    className="w-full"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Nombre / Comentario
                </label>
                <input
                  type="text"
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  placeholder="Ej: BLOQUEAR_PC_COMPANY"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
                />
              </div>

              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  IP de la PC
                </label>
                <input
                  type="text"
                  value={newTarget}
                  onChange={(e) => setNewTarget(e.target.value)}
                  placeholder="192.168.4.228"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs font-semibold"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={startBlocked}
                  onChange={(e) => setStartBlocked(e.target.checked)}
                  className="h-4 w-4 rounded text-rose-600"
                />
                Bloquear Internet de inmediato al crear
              </label>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-[11px] font-bold text-slate-600 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-10 rounded-xl bg-blue-600 px-5 text-[11px] font-bold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? "Creando..." : "Crear"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Edit Rule Modal */}
      {editingRule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-4 text-white">
              <h3 className="text-sm font-black italic">Modificar Regla de Internet</h3>
              <button
                type="button"
                onClick={() => setEditingRule(null)}
                className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="space-y-4 p-5">
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Nombre / Comentario
                </label>
                <input
                  type="text"
                  value={editComment}
                  onChange={(e) => setEditComment(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
                />
              </div>

              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  IP de la PC
                </label>
                <input
                  type="text"
                  value={editTarget}
                  onChange={(e) => setEditTarget(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs font-semibold"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={!editDisabled}
                  onChange={(e) => setEditDisabled(!e.target.checked)}
                  className="h-4 w-4 rounded text-rose-600"
                />
                Bloqueo activo (sin Internet)
              </label>

              <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleDeleteRule(editingRule)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Eliminar
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingRule(null)}
                    className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-[11px] font-bold text-slate-600 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="h-10 rounded-xl bg-blue-600 px-5 text-[11px] font-bold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? "Guardando..." : "Guardar"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
