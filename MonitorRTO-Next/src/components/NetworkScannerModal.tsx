import { useState } from "react";
import { Check, Loader2, Plus, Radar, X } from "lucide-react";
import { saveDevice, scanNetworkSubnet } from "../api";
import type { Device, MonitorSnapshot, ScannedHost } from "../types";

interface NetworkScannerModalProps {
  rigId: string;
  defaultSubnet: string;
  existingCount: number;
  onClose: () => void;
  onAdded: (snap: MonitorSnapshot) => void;
  onToast: (msg: string) => void;
}

export function NetworkScannerModal({
  rigId,
  defaultSubnet,
  existingCount,
  onClose,
  onAdded,
  onToast,
}: NetworkScannerModalProps) {
  const [subnet, setSubnet] = useState(defaultSubnet || "192.168.4.0/24");
  const [scanning, setScanning] = useState(false);
  const [adding, setAdding] = useState(false);
  const [hosts, setHosts] = useState<ScannedHost[]>([]);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [customNames, setCustomNames] = useState<Record<string, string>>({});

  async function handleScan(e?: React.FormEvent) {
    e?.preventDefault();
    setScanning(true);
    try {
      const found = await scanNetworkSubnet(subnet);
      setHosts(found);
      const nextSel: Record<string, boolean> = {};
      const nextNames: Record<string, string> = {};
      for (const h of found) {
        if (!h.alreadyMonitored) {
          nextSel[h.ip] = false;
        }
        const suffix = h.ip.split(".").pop() || "1";
        nextNames[h.ip] = h.vendor ? `${h.vendor} .${suffix}` : `Equipo ${h.ip}`;
      }
      setSelected(nextSel);
      setCustomNames(nextNames);
      onToast(`Escaneo listo: ${found.length} host(s) activos en ${subnet}`);
    } catch (err) {
      onToast(String(err));
    } finally {
      setScanning(false);
    }
  }

  const selectedIps = Object.entries(selected)
    .filter(([, v]) => v)
    .map(([ip]) => ip);

  async function handleAddSelected() {
    if (selectedIps.length === 0) return;
    setAdding(true);
    try {
      let lastSnap: MonitorSnapshot | null = null;
      let order = existingCount;
      for (const ip of selectedIps) {
        const hostObj = hosts.find((h) => h.ip === ip);
        const name = (customNames[ip] || `Equipo ${ip}`).trim();
        const icon =
          hostObj?.vendor === "MikroTik" || hostObj?.vendor === "Ubiquiti" || hostObj?.vendor === "Cisco"
            ? "Router"
            : hostObj?.vendor === "Starlink / SpaceX"
              ? "Cloud"
              : "Workstation";
        const dev: Device = {
          id: `scan-${ip.replace(/\./g, "-")}-${Date.now().toString(36)}`,
          rigId,
          name,
          host: ip,
          icon,
          groupName: `Subred ${subnet.split("/")[0]}`,
          badge: hostObj?.vendor ? hostObj.vendor.split(" ")[0].toUpperCase() : "",
          badgeColor: "blue",
          probeKind: "icmp",
          probePort: null,
          intervalMs: 2000,
          timeoutMs: 1200,
          outageThresholdSec: 10,
          latencyWarnMs: 80,
          enabled: true,
          muted: false,
          sortOrder: order++,
        };
        lastSnap = await saveDevice(dev);
      }
      if (lastSnap) onAdded(lastSnap);
      onToast(`${selectedIps.length} equipo(s) agregado(s) al Monitor`);
      onClose();
    } catch (err) {
      onToast(String(err));
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Radar className="h-5 w-5 text-emerald-400" />
            <div>
              <p className="text-[9px] font-black uppercase tracking-widest text-emerald-300">
                Descubrimiento Rápido ICMP + Tabla ARP
              </p>
              <h2 className="text-base font-black italic">Escáner de Subred LAN (/24)</h2>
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

        <form onSubmit={handleScan} className="flex items-end gap-2.5 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex-1">
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
              Subred a escanear (ej. 192.168.4.0/24)
            </label>
            <input
              type="text"
              value={subnet}
              onChange={(e) => setSubnet(e.target.value)}
              className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-xs font-bold"
            />
          </div>
          <button
            type="submit"
            disabled={scanning}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radar className="h-3.5 w-3.5" />}
            {scanning ? "Escaneando..." : "Escanear /24"}
          </button>
        </form>

        <div className="flex-1 overflow-y-auto p-4">
          {hosts.length === 0 ? (
            <div className="py-12 text-center text-xs font-medium text-slate-400">
              {scanning
                ? "Barriendo las 254 IPs de la subred en paralelo..."
                : "Pulsa «Escanear /24» para detectar equipos activos en segundos."}
            </div>
          ) : (
            <div className="space-y-1.5">
              {hosts.map((h) => {
                const isSel = Boolean(selected[h.ip]);
                return (
                  <div
                    key={h.ip}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                      h.alreadyMonitored
                        ? "border-slate-100 bg-slate-50/70 opacity-65"
                        : isSel
                          ? "border-blue-400 bg-blue-50/60"
                          : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        disabled={h.alreadyMonitored}
                        checked={isSel}
                        onChange={(e) =>
                          setSelected((prev) => ({ ...prev, [h.ip]: e.target.checked }))
                        }
                        className="h-4 w-4 rounded accent-blue-600"
                      />
                      <span className="font-mono font-bold text-slate-900">{h.ip}</span>
                      {!h.alreadyMonitored ? (
                        <input
                          type="text"
                          value={customNames[h.ip] || ""}
                          onChange={(e) =>
                            setCustomNames((prev) => ({ ...prev, [h.ip]: e.target.value }))
                          }
                          className="h-7 w-44 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold"
                        />
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2 py-0.5 text-[9px] font-black uppercase text-slate-600">
                          <Check className="h-2.5 w-2.5" /> Ya monitoreado
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[10px] text-slate-500">
                      {h.vendor && (
                        <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 font-sans font-bold text-indigo-700">
                          {h.vendor}
                        </span>
                      )}
                      {h.mac && <span>{h.mac}</span>}
                      <span className="font-bold text-emerald-600">{h.latencyMs.toFixed(1)} ms</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3">
          <span className="text-[11px] font-semibold text-slate-500">
            {selectedIps.length} equipo(s) nuevo(s) seleccionado(s)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 cursor-pointer"
            >
              Cerrar
            </button>
            <button
              type="button"
              disabled={selectedIps.length === 0 || adding}
              onClick={handleAddSelected}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-40 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              {adding ? "Agregando..." : `Agregar ${selectedIps.length} al Monitor`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
