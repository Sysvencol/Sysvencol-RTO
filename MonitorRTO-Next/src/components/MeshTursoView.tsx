import { useEffect, useState } from "react";
import {
  Cloud,
  Cpu,
  Eye,
  EyeOff,
  HardDrive,
  Lock,
  Network,
  Palette,
  RefreshCw,
  Server,
  Share2,
  Trash2,
  Unlock,
} from "lucide-react";
import {
  deleteClientProfile,
  forgetKnownClient,
  getMeshStatus,
  saveClientProfile,
  syncTursoNow,
} from "../api";
import type {
  AppSettings,
  ClientTelemetry,
  MeshStatus,
  MonitorSnapshot,
} from "../types";
import { ClientProfileModal } from "./ClientProfileModal";

interface MeshTursoViewProps {
  settings: AppSettings;
  snapshot: MonitorSnapshot;
  onSnapshotUpdate: (snap: MonitorSnapshot) => void;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onToast: (msg: string) => void;
}

export function MeshTursoView({
  settings,
  snapshot,
  onSnapshotUpdate,
  onSaveSettings,
  onToast,
}: MeshTursoViewProps) {
  const [mesh, setMesh] = useState<MeshStatus | null>(null);
  const [editingClient, setEditingClient] = useState<ClientTelemetry | null>(null);
  const [meshPort, setMeshPort] = useState(String(settings.meshPort || 7878));
  const [meshToken, setMeshToken] = useState(settings.meshToken || "");

  const [tursoEnabled, setTursoEnabled] = useState(settings.tursoEnabled);
  const [tursoUrl, setTursoUrl] = useState(settings.tursoUrl || "");
  const [tursoToken, setTursoToken] = useState(settings.tursoAuthToken || "");

  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function refreshMesh() {
    try {
      const st = await getMeshStatus();
      setMesh(st);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void refreshMesh();
    const timer = window.setInterval(() => void refreshMesh(), 3000);
    return () => window.clearInterval(timer);
  }, []);

  async function handleSaveMesh(e: React.FormEvent) {
    e.preventDefault();
    const next: AppSettings = {
      ...settings,
      meshPort: Math.max(1024, Math.min(65535, Number(meshPort) || 7878)),
      meshToken: meshToken.trim(),
    };
    await onSaveSettings(next);
    onToast("Configuración de Red LAN (Tela de Araña) guardada");
  }

  async function handleSaveAndSyncTurso(e: React.FormEvent) {
    e.preventDefault();
    setSyncing(true);
    setSyncResult(null);
    try {
      const next: AppSettings = {
        ...settings,
        tursoEnabled,
        tursoUrl: tursoUrl.trim(),
        tursoAuthToken: tursoToken.trim(),
      };
      await onSaveSettings(next);
      if (tursoUrl.trim() && tursoToken.trim()) {
        const msg = await syncTursoNow();
        setSyncResult({ ok: true, text: msg });
        onToast(msg);
      } else {
        setSyncResult({ ok: true, text: "Configuración de Turso guardada." });
      }
    } catch (err) {
      setSyncResult({ ok: false, text: String(err) });
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Spiderweb LAN Mesh Section */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-blue-100 bg-blue-50 text-blue-600">
              <Share2 className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-black italic text-slate-900">
                Red LAN "Tela de Araña" (PC Monitor ↔ Clientes Multi-Segmento)
              </h2>
              <p className="text-[11px] font-medium text-slate-500">
                Escucha en todas las tarjetas de red (<code className="font-mono">0.0.0.0:{mesh?.listeningPort ?? settings.meshPort}</code>). Los clientes puente reenvían datos entre segmentos automáticamente.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void refreshMesh()}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Actualizar
          </button>
        </div>

        {/* Local IPs for Client Setup */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs">
          <span className="font-bold text-slate-600">IPs de esta PC Monitor:</span>
          {(mesh?.localIps ?? []).length === 0 ? (
            <span className="font-mono text-slate-400">Detectando...</span>
          ) : (
            mesh?.localIps.map((ip) => (
              <span
                key={ip}
                className="rounded-lg border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-bold text-blue-700"
              >
                {ip}:{mesh.listeningPort}
              </span>
            ))
          )}
        </div>

        {/* Mesh Port & Token form */}
        <form onSubmit={handleSaveMesh} className="flex flex-wrap items-end gap-2.5">
          <div className="w-28">
            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Puerto LAN
            </label>
            <input
              type="number"
              value={meshPort}
              onChange={(e) => setMeshPort(e.target.value)}
              className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs font-semibold"
            />
          </div>
          <div className="flex-1 min-w-[200px]">
            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Token del Taladro (Clave para conectar Clientes)
            </label>
            <input
              type="text"
              value={meshToken}
              onChange={(e) => setMeshToken(e.target.value)}
              className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs font-semibold"
            />
          </div>
          <button
            type="submit"
            className="h-9 rounded-xl bg-slate-900 px-4 text-[11px] font-bold text-white hover:bg-slate-800 cursor-pointer"
          >
            Guardar Token
          </button>
        </form>

        {/* Connected & Known Client Nodes */}
        <div>
          {(() => {
            const allClients =
              mesh?.knownClients && mesh.knownClients.length > 0
                ? mesh.knownClients
                : mesh?.connectedClients ?? [];
            const onlineClients = allClients.filter((c) => c.isOnline !== false);
            const offlineClients = allClients.filter((c) => c.isOnline === false);

            const formatSeen = (iso: string) => {
              if (!iso) return "—";
              const d = new Date(iso);
              if (Number.isNaN(d.getTime())) return iso;
              const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
              if (diffSec < 60) return `hace ${diffSec}s`;
              if (diffSec < 3600) return `hace ${Math.floor(diffSec / 60)}m`;
              if (diffSec < 86400) return `hace ${Math.floor(diffSec / 3600)}h`;
              return d.toLocaleString("es-VE");
            };

            return (
              <>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                    PCs Cliente LAN —{" "}
                    <span className="text-emerald-600">{onlineClients.length} en línea</span>
                    {offlineClients.length > 0 && (
                      <span className="text-slate-400"> · {offlineClients.length} desconectado(s)</span>
                    )}
                  </h3>
                </div>

                {allClients.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">
                    Ningún cliente conectado todavía. Ejecuta{" "}
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-600">
                      MonitorRTO-Cliente.exe
                    </code>{" "}
                    en las otras PCs y apunta a cualquiera de las IPs arriba.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    {allClients.map((c) => {
                      const isOnline = c.isOnline !== false;
                      const profile = snapshot.clientProfiles?.[c.nodeId] ?? null;
                      const displayName = profile?.displayName?.trim() || c.hostname;

                      const sendRemoteCommand = async (patch: {
                        remoteOpen?: boolean | null;
                        remoteLocked?: boolean | null;
                      }) => {
                        const nextProfile = {
                          nodeId: c.nodeId,
                          displayName,
                          deviceIds: profile?.deviceIds ?? [],
                          customTemplate: profile?.customTemplate ?? null,
                          presetWidth: profile?.presetWidth ?? null,
                          presetHeight: profile?.presetHeight ?? null,
                          remoteOpen: patch.remoteOpen !== undefined ? patch.remoteOpen : (profile?.remoteOpen ?? null),
                          remoteLocked: patch.remoteLocked !== undefined ? patch.remoteLocked : (profile?.remoteLocked ?? null),
                          commandSeq: (profile?.commandSeq ?? 0) + 1,
                        };
                        const snap = await saveClientProfile(nextProfile);
                        onSnapshotUpdate(snap);
                        onToast(`Comando enviado a ${displayName}`);
                      };

                      const handleForget = async () => {
                        if (!window.confirm(`¿Quitar ${displayName} de la lista del Monitor y la nube?`)) return;
                        const nextMesh = await forgetKnownClient(c.nodeId);
                        setMesh(nextMesh);
                        onToast(`${displayName} eliminado de la lista`);
                      };

                      return (
                      <div
                        key={c.nodeId}
                        className={`flex flex-col gap-2.5 rounded-xl border p-3.5 ${
                          isOnline
                            ? "border-slate-200/80 bg-slate-50/70"
                            : "border-slate-200/70 bg-slate-100/60 opacity-80"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Server
                              className={`h-4 w-4 shrink-0 ${
                                isOnline ? "text-emerald-600" : "text-slate-400"
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-xs font-black text-slate-900">
                                  {displayName}
                                </span>
                                <span
                                  className={`rounded-full border px-1.5 py-0.5 text-[9px] font-black uppercase ${
                                    isOnline
                                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                      : "border-slate-300 bg-white text-slate-500"
                                  }`}
                                >
                                  {isOnline ? "Online" : `Offline · ${formatSeen(c.lastSeenAt)}`}
                                </span>
                                {c.isRelay && (
                                  <span className="rounded-full border border-purple-200 bg-purple-50 px-1.5 py-0.5 text-[9px] font-black uppercase text-purple-700">
                                    Puente
                                  </span>
                                )}
                              </div>
                              <div className="font-mono text-[9px] text-slate-400">
                                {displayName !== c.hostname ? `${c.hostname} · ` : ""}
                                {c.nodeId}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {isOnline ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void sendRemoteCommand({ remoteOpen: !c.widgetOpen })}
                                  title={c.widgetOpen ? "Ocultar Widget en esta PC" : "Mostrar Widget en esta PC"}
                                  className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-all active:scale-95 cursor-pointer ${
                                    c.widgetOpen
                                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                      : "border-slate-200 bg-white text-slate-400 hover:text-slate-700"
                                  }`}
                                >
                                  {c.widgetOpen ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void sendRemoteCommand({ remoteLocked: !c.widgetLocked })}
                                  title={c.widgetLocked ? "Desbloquear Widget remotamente" : "Fijar Widget remotamente"}
                                  className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-all active:scale-95 cursor-pointer ${
                                    c.widgetLocked
                                      ? "border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100"
                                      : "border-slate-200 bg-white text-slate-500 hover:text-slate-800"
                                  }`}
                                >
                                  {c.widgetLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingClient(c)}
                                  title="Configurar nombre, equipos, plantilla y tamaño"
                                  className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[10px] font-bold transition-all active:scale-95 cursor-pointer ${
                                    profile
                                      ? "border-purple-300 bg-purple-50 text-purple-700 hover:bg-purple-100"
                                      : "border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:text-blue-600"
                                  }`}
                                >
                                  <Palette className="h-3 w-3" />
                                  Config
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handleForget()}
                                title="Quitar cliente desconectado del Monitor y Turso"
                                className="inline-flex h-7 items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 text-[10px] font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" />
                                Quitar
                              </button>
                            )}
                          </div>
                        </div>

                  {/* Live Widget State Pills */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[9px] font-black uppercase">
                    <span
                      className={`rounded-full border px-2 py-0.5 ${
                        c.widgetOpen
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-slate-200 bg-slate-100 text-slate-500"
                      }`}
                    >
                      Widget: {c.widgetOpen ? "Abierto" : "Oculto"}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 ${
                        c.widgetLocked
                          ? "border-amber-200 bg-amber-50 text-amber-700"
                          : "border-slate-200 bg-white text-slate-500"
                      }`}
                    >
                      {c.widgetLocked ? "Fijado" : "Libre"}
                    </span>
                    {c.widgetWidth > 0 && (
                      <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono text-slate-600">
                        {c.widgetWidth}×{c.widgetHeight}
                      </span>
                    )}
                    <span className="ml-auto font-mono text-slate-500">
                      {c.hops === 0 ? "Directo" : `${c.hops} salto(s)`}
                    </span>
                  </div>

                  {/* CPU / RAM / Disk */}
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Cpu className="h-3 w-3 text-blue-500" />
                      CPU {c.cpuPct.toFixed(0)}%
                    </span>
                    <span>·</span>
                    <span>RAM {c.ramPct.toFixed(0)}%</span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1">
                      <HardDrive className="h-3 w-3 text-slate-400" />
                      Disco {c.diskPct.toFixed(0)}%
                    </span>
                  </div>

                  {/* Connected / Probed Devices visible from this Client */}
                  {c.localDevices && c.localDevices.length > 0 && (
                    <div className="space-y-1 border-t border-slate-200/70 pt-2">
                      <div className="text-[9px] font-black uppercase tracking-wider text-slate-400">
                        Equipos vistos desde {displayName}:
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {c.localDevices.map((ld) => {
                          const devObj = snapshot.devices.find((d) => d.device.id === ld.deviceId);
                          const label = devObj?.device.name ?? ld.deviceId;
                          return (
                            <span
                              key={ld.deviceId}
                              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                                ld.ok
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                  : "border-rose-200 bg-rose-50 text-rose-700"
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  ld.ok ? "bg-emerald-500" : "bg-rose-500"
                                }`}
                              />
                              <span className="font-sans">{label}</span>
                              {ld.ok && ld.latencyMs !== null && (
                                <span>{ld.latencyMs.toFixed(0)}ms</span>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                    <span className="truncate font-mono">{c.ips.join(", ")}</span>
                    <span className="inline-flex items-center gap-1 truncate font-semibold text-blue-700">
                      <Network className="h-3 w-3 shrink-0" />
                      {c.route.join(" → ")}
                    </span>
                  </div>
                    </div>
                      );
                    })}
                  </div>
                )}
              </>
            );
          })()}
        </div>
      </div>

      {/* Turso Cloud Sync Section */}
      <form
        onSubmit={handleSaveAndSyncTurso}
        className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-100 bg-cyan-50 text-cyan-700">
              <Cloud className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-black italic text-slate-900">
                Sincronización en la Nube (Turso libSQL)
              </h2>
              <p className="text-[11px] font-medium text-slate-500">
                Envía el estado de todos los taladros, clientes y caídas a Turso cada 15s cuando hay internet (siempre funciona offline en SQLite local).
              </p>
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
            <input
              type="checkbox"
              checked={tursoEnabled}
              onChange={(e) => setTursoEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            Activar Sync
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Turso Database URL
            </label>
            <input
              type="text"
              value={tursoUrl}
              onChange={(e) => setTursoUrl(e.target.value)}
              placeholder="libsql://sysvencol-rto-org.turso.io"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs font-semibold text-slate-800 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Turso Auth Token
            </label>
            <input
              type="password"
              value={tursoToken}
              onChange={(e) => setTursoToken(e.target.value)}
              placeholder="eyJhbGciOi..."
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs font-semibold text-slate-800 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {syncResult && (
          <div
            className={`rounded-xl border px-3.5 py-2 text-xs font-semibold ${
              syncResult.ok
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-rose-200 bg-rose-50 text-rose-700"
            }`}
          >
            {syncResult.text}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={syncing}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-5 text-[11px] font-bold text-white shadow-md shadow-blue-500/20 hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            <Cloud className="h-4 w-4" />
            {syncing ? "Sincronizando..." : "Guardar y Sincronizar Ahora"}
          </button>
        </div>
      </form>

      {editingClient && (
        <ClientProfileModal
          client={editingClient}
          existingProfile={snapshot.clientProfiles?.[editingClient.nodeId] ?? null}
          defaultTemplate={snapshot.widgetTemplate}
          allDevices={snapshot.devices}
          savedPresets={settings.savedWidgetPresets ?? []}
          onSavePresets={async (nextPresets) => {
            await onSaveSettings({ ...settings, savedWidgetPresets: nextPresets });
            onToast("Plantillas guardadas actualizadas");
          }}
          onClose={() => setEditingClient(null)}
          onSave={async (profile) => {
            const snap = await saveClientProfile(profile);
            onSnapshotUpdate(snap);
            onToast(`Widget de ${editingClient.hostname} actualizado en vivo`);
          }}
          onReset={async (nodeId) => {
            const snap = await deleteClientProfile(nodeId);
            onSnapshotUpdate(snap);
            onToast(`${editingClient.hostname} volvió a la plantilla general`);
          }}
        />
      )}
    </div>
  );
}
