"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, Radio } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Credenciales incorrectas.");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("No se pudo conectar con el servidor.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 p-4">
      <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl shadow-black/40">
        <div className="border-b border-slate-800 bg-gradient-to-r from-[#243F60] via-slate-900 to-slate-900 p-6 text-white">
          <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-blue-400/30 bg-blue-500/15 px-2.5 py-0.5">
            <Radio className="h-3 w-3 text-emerald-400 animate-pulse" />
            <span className="text-[9px] font-black uppercase tracking-widest text-blue-300">
              Sysvencol · RTO Cloud
            </span>
          </div>
          <h1 className="text-xl font-black italic tracking-tight">Monitor RTO</h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Acceso exclusivo para personal de Sysvencol, C.A.
          </p>
        </div>

        <div className="space-y-4 p-6">
          {/* Primary Microsoft 365 Entra ID SSO Button */}
          <a
            href="/api/auth/microsoft"
            className="flex h-11 w-full items-center justify-center gap-2.5 rounded-xl bg-white px-4 text-xs font-black text-slate-900 shadow-md transition-all hover:bg-slate-100 active:scale-95"
          >
            <svg className="h-4 w-4" viewBox="0 0 21 21" aria-hidden="true">
              <rect x="1" y="1" width="9" height="9" fill="#f25022" />
              <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
              <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
              <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
            </svg>
            <span>Entrar con Microsoft 365</span>
          </a>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-slate-800" />
            <span className="mx-3 shrink-0 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              o acceso local
            </span>
            <div className="flex-grow border-t border-slate-800" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {error && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-300">
                {error}
              </div>
            )}

            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Correo Corporativo
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="usuario@sysvencol.com"
                className="h-10 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 text-xs font-semibold text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Contraseña
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="h-10 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 text-xs font-semibold text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-xs font-bold text-white shadow-md shadow-blue-500/20 hover:bg-blue-500 disabled:opacity-50 transition-all active:scale-95 cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5" />
              {loading ? "Verificando..." : "Iniciar Sesión"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
