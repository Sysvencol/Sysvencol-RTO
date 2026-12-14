"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2, Users, X } from "lucide-react";
import { ConfirmDeleteModal } from "./ConfirmDeleteModal";

interface WebUser {
  id: string;
  email: string;
  name: string;
  role: string;
  createdAt: string;
}

export function UsersModal({ onClose }: { onClose: () => void }) {
  const [users, setUsers] = useState<WebUser[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"viewer" | "operator" | "admin">("viewer");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmUser, setConfirmUser] = useState<WebUser | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadUsers() {
    const res = await fetch("/api/users");
    if (res.ok) {
      const data = await res.json();
      setUsers(data.users ?? []);
    }
  }

  useEffect(() => {
    void loadUsers();
  }, []);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password, role }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Error creando usuario");
        return;
      }
      setName("");
      setEmail("");
      setPassword("");
      await loadUsers();
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!confirmUser) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/users?id=${encodeURIComponent(confirmUser.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const d = await res.json();
        setError(d.error || "Error eliminando usuario");
        return;
      }
      setConfirmUser(null);
      await loadUsers();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2">
            <Users className="h-4.5 w-4.5 text-blue-400" />
            <h2 className="text-sm font-black italic">Usuarios Sysvencol RTO</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleAdd} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nombre completo"
              className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
            />
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="correo@sysvencol.com"
              className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
            />
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Contraseña (mín. 6)"
              className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
            />
            <div className="flex gap-2">
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as "viewer" | "operator" | "admin")}
                className="h-10 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-[11px] font-bold uppercase text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <option value="viewer">Rol: Viewer (Lectura)</option>
                <option value="operator">Rol: Operator (Control)</option>
                <option value="admin">Rol: Admin (Total)</option>
              </select>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl bg-blue-600 px-4 text-[11px] font-bold text-white hover:bg-blue-700 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Crear
              </button>
            </div>
          </form>

          <div className="space-y-2">
            {users.map((u) => (
              <div
                key={u.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <span>{u.name}</span>
                    <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[9px] font-black uppercase text-slate-700">
                      {u.role}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">{u.email}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmUser(u)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
      {confirmUser && (
        <ConfirmDeleteModal
          title="Eliminar Usuario Web"
          targetName={`${confirmUser.name} (${confirmUser.email})`}
          description="El usuario perderá acceso inmediato al portal Monitor RTO Web."
          loading={deleting}
          onCancel={() => setConfirmUser(null)}
          onConfirm={handleConfirmDelete}
        />
      )}
    </div>
  );
}
