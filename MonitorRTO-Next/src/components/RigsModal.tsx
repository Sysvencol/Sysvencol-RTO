import { useState } from "react";
import { Building2, Check, MapPin, Pencil, Plus, Trash2, X } from "lucide-react";
import type { Location, Rig } from "../types";
import { SysSelect } from "./SysSelect";

interface RigsModalProps {
  locations: Location[];
  rigs: Rig[];
  activeRigId: string;
  onClose: () => void;
  onSaveLocation: (loc: Location) => Promise<void>;
  onDeleteLocation: (id: string) => Promise<void>;
  onSaveRig: (rig: Rig) => Promise<void>;
  onDeleteRig: (id: string) => Promise<void>;
  onSelectRig: (rigId: string) => Promise<void>;
}

export function RigsModal({
  locations,
  rigs,
  activeRigId,
  onClose,
  onSaveLocation,
  onDeleteLocation,
  onSaveRig,
  onDeleteRig,
  onSelectRig,
}: RigsModalProps) {
  const [editingLocId, setEditingLocId] = useState<string | null>(null);
  const [locName, setLocName] = useState("");
  const [locDesc, setLocDesc] = useState("");

  const [editingRigId, setEditingRigId] = useState<string | null>(null);
  const [rigName, setRigName] = useState("");
  const [rigLocationId, setRigLocationId] = useState(locations[0]?.id ?? "");
  const [rigType, setRigType] = useState<"taladro" | "sede">("taladro");
  const [rigSubnet, setRigSubnet] = useState("192.168.4.0/24");
  const [rigLanToken, setRigLanToken] = useState("");

  function startEditLocation(loc: Location) {
    setEditingLocId(loc.id);
    setLocName(loc.name);
    setLocDesc(loc.description || "");
  }

  function cancelEditLocation() {
    setEditingLocId(null);
    setLocName("");
    setLocDesc("");
  }

  async function handleSaveLocationSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!locName.trim()) return;
    await onSaveLocation({
      id: editingLocId ?? `loc-${Date.now().toString(36)}`,
      name: locName.trim(),
      description: locDesc.trim(),
    });
    cancelEditLocation();
  }

  function startEditRig(rig: Rig) {
    setEditingRigId(rig.id);
    setRigName(rig.name);
    setRigLocationId(rig.locationId || locations[0]?.id || "");
    setRigType(rig.rigType === "sede" ? "sede" : "taladro");
    setRigSubnet(rig.subnet || "192.168.4.0/24");
    setRigLanToken(rig.lanToken || "");
  }

  function cancelEditRig() {
    setEditingRigId(null);
    setRigName("");
    setRigLocationId(locations[0]?.id ?? "");
    setRigType("taladro");
    setRigSubnet("192.168.4.0/24");
    setRigLanToken("");
  }

  async function handleSaveRigSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!rigName.trim() || !rigLocationId) return;
    const token =
      rigLanToken.trim() ||
      `RTO-${rigName.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10)}`;
    await onSaveRig({
      id: editingRigId ?? `rig-${Date.now().toString(36)}`,
      locationId: rigLocationId,
      name: rigName.trim(),
      rigType,
      subnet: rigSubnet.trim() || "192.168.4.0/24",
      lanToken: token,
    });
    cancelEditRig();
  }

  const locationOptions = locations.map((l) => ({ value: l.id, label: l.name }));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-4 text-white">
          <div>
            <p className="text-[9px] font-black uppercase tracking-widest text-blue-300">
              Jerarquía Sysvencol RTO
            </p>
            <h2 className="text-base font-black italic">
              Ubicaciones, Taladros y Sedes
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

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Level 1: Locations */}
          <div
            className={`space-y-3 rounded-xl border p-4 transition-colors ${
              editingLocId
                ? "border-blue-400 bg-blue-50/40"
                : "border-slate-200/80 bg-slate-50/70"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-800">
                <MapPin className="h-4 w-4 text-blue-600" />
                <span>
                  1. Ubicaciones / Campos {editingLocId ? "· Editando" : ""}
                </span>
              </div>
              {editingLocId && (
                <button
                  type="button"
                  onClick={cancelEditLocation}
                  className="text-[11px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Cancelar edición
                </button>
              )}
            </div>

            <form onSubmit={handleSaveLocationSubmit} className="flex flex-wrap gap-2">
              <input
                type="text"
                value={locName}
                onChange={(e) => setLocName(e.target.value)}
                placeholder="Ej: Petroindependencia, Ciudad Ojeda..."
                className="h-9 flex-1 min-w-[160px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold"
              />
              <input
                type="text"
                value={locDesc}
                onChange={(e) => setLocDesc(e.target.value)}
                placeholder="Descripción (opcional)"
                className="h-9 flex-1 min-w-[140px] rounded-xl border border-slate-200 bg-white px-3 text-xs"
              />
              <button
                type="submit"
                className={`inline-flex h-9 items-center gap-1 rounded-xl px-3.5 text-[11px] font-bold text-white cursor-pointer ${
                  editingLocId
                    ? "bg-blue-600 hover:bg-blue-700"
                    : "bg-slate-900 hover:bg-slate-800"
                }`}
              >
                {editingLocId ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Guardar
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" />
                    Agregar
                  </>
                )}
              </button>
            </form>

            <div className="flex flex-wrap gap-2">
              {locations.map((loc) => {
                const isEditing = editingLocId === loc.id;
                return (
                  <div
                    key={loc.id}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold ${
                      isEditing
                        ? "border-blue-500 bg-blue-50 text-blue-800"
                        : "border-slate-200 bg-white text-slate-700"
                    }`}
                  >
                    <span>{loc.name}</span>
                    <button
                      type="button"
                      onClick={() => startEditLocation(loc)}
                      title="Editar ubicación"
                      className="text-slate-400 hover:text-blue-600 cursor-pointer"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    {locations.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isEditing) cancelEditLocation();
                          void onDeleteLocation(loc.id);
                        }}
                        title="Eliminar ubicación"
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Level 2: Rigs / Sites */}
          <div
            className={`space-y-3 rounded-xl border p-4 transition-colors ${
              editingRigId
                ? "border-blue-400 bg-blue-50/40"
                : "border-slate-200/80 bg-slate-50/70"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-800">
                <Building2 className="h-4 w-4 text-blue-600" />
                <span>
                  2. Taladros y Sedes {editingRigId ? "· Editando" : ""}
                </span>
              </div>
              {editingRigId && (
                <button
                  type="button"
                  onClick={cancelEditRig}
                  className="text-[11px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Cancelar edición
                </button>
              )}
            </div>

            <form onSubmit={handleSaveRigSubmit} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={rigName}
                onChange={(e) => setRigName(e.target.value)}
                placeholder="Nombre (Ej: Taladro T-130, Macolla 5)"
                className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold"
              />
              <SysSelect
                value={rigLocationId}
                onValueChange={setRigLocationId}
                options={locationOptions}
                placeholder="Ubicación"
                className="w-full"
              />
              <SysSelect
                value={rigType}
                onValueChange={(v) => setRigType(v as "taladro" | "sede")}
                options={[
                  { value: "taladro", label: "Tipo: Taladro (RTO)" },
                  { value: "sede", label: "Tipo: Oficina / Sede" },
                ]}
                className="w-full"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={rigSubnet}
                  onChange={(e) => setRigSubnet(e.target.value)}
                  placeholder="Subred (192.168.4.0/24)"
                  className="h-10 flex-1 rounded-xl border border-slate-200 bg-white px-3 font-mono text-xs"
                />
                <button
                  type="submit"
                  className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl bg-blue-600 px-4 text-[11px] font-bold text-white hover:bg-blue-700 cursor-pointer"
                >
                  {editingRigId ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      Guardar
                    </>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" />
                      Crear
                    </>
                  )}
                </button>
              </div>
            </form>

            <div className="space-y-2 pt-1">
              {rigs.map((rig) => {
                const loc = locations.find((l) => l.id === rig.locationId);
                const isActive = rig.id === activeRigId;
                const isEditing = editingRigId === rig.id;
                return (
                  <div
                    key={rig.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border p-3 ${
                      isEditing
                        ? "border-blue-500 bg-blue-50 ring-1 ring-blue-500/30"
                        : isActive
                          ? "border-blue-400 bg-blue-50/70"
                          : "border-slate-200 bg-white"
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-black text-slate-900">{rig.name}</span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-black uppercase text-slate-600">
                          {rig.rigType}
                        </span>
                        {isActive && (
                          <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[9px] font-black uppercase text-white">
                            Activo
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500">
                        {loc?.name ?? "Sin ubicación"} · {rig.subnet}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startEditRig(rig)}
                        title="Editar taladro / sede"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {!isActive && (
                        <button
                          type="button"
                          onClick={async () => {
                            await onSelectRig(rig.id);
                            onClose();
                          }}
                          className="h-8 rounded-lg bg-slate-900 px-3 text-[10px] font-bold text-white hover:bg-slate-800 cursor-pointer"
                        >
                          Monitorear
                        </button>
                      )}
                      {rigs.length > 1 && !isActive && (
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditing) cancelEditRig();
                            void onDeleteRig(rig.id);
                          }}
                          title="Eliminar taladro / sede"
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
