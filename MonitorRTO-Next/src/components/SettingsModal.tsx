import { useState } from "react";
import { Bell, Send, ShieldCheck, Volume2, X } from "lucide-react";
import type { AppSettings } from "../types";
import { playAlarmBeep } from "../utils/sound";

interface SettingsModalProps {
  settings: AppSettings;
  onClose: () => void;
  onSave: (next: AppSettings) => Promise<void>;
  onTestWebhook: (url: string) => Promise<string>;
}

export function SettingsModal({
  settings,
  onClose,
  onSave,
  onTestWebhook,
}: SettingsModalProps) {
  const [form, setForm] = useState<AppSettings>({ ...settings });
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(form);
      onClose();
    } catch (err) {
      setStatusMsg({ ok: false, text: String(err) });
    } finally {
      setSaving(false);
    }
  }

  async function handleTestWebhook() {
    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await onTestWebhook(form.webhookUrl);
      setStatusMsg({ ok: true, text: res });
    } catch (err) {
      setStatusMsg({ ok: false, text: String(err) });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-950/20">
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-4 text-white">
          <div>
            <p className="text-[9px] font-black uppercase tracking-widest text-blue-300">
              Preferencias del Sistema
            </p>
            <h2 className="text-base font-black italic tracking-tight">
              Configuración y Alertas
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4 p-5">
          {statusMsg && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                statusMsg.ok
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-rose-200 bg-rose-50 text-rose-700"
              }`}
            >
              {statusMsg.text}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Nombre de Estación
              </label>
              <input
                type="text"
                value={form.stationName}
                onChange={(e) => setForm({ ...form, stationName: e.target.value })}
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs font-semibold text-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Repetir Alarma (seg)
              </label>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min={3}
                  max={300}
                  value={form.alarmRepeatSec}
                  onChange={(e) =>
                    setForm({ ...form, alarmRepeatSec: Math.max(3, Number(e.target.value) || 15) })
                  }
                  className="h-10 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs font-semibold text-slate-800"
                />
                <button
                  type="button"
                  onClick={() => playAlarmBeep()}
                  title="Probar volumen de la alarma"
                  className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <Volume2 className="h-3.5 w-3.5 text-rose-600" />
                  Probar
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-100 bg-slate-50 p-3.5">
            <div className="flex items-center gap-2 text-xs font-black text-slate-800">
              <Bell className="h-4 w-4 text-blue-600" />
              <span>Webhook Externo (Microsoft Teams / Slack / Telegram)</span>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
              <input
                type="checkbox"
                checked={form.webhookEnabled}
                onChange={(e) => setForm({ ...form, webhookEnabled: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              Enviar alerta automática al confirmar caída o recuperación
            </label>
            <div className="flex gap-2">
              <input
                type="url"
                value={form.webhookUrl}
                onChange={(e) => setForm({ ...form, webhookUrl: e.target.value })}
                placeholder="https://..."
                className="h-10 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="button"
                disabled={testing || !form.webhookUrl.trim()}
                onClick={handleTestWebhook}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5 text-blue-600" />
                {testing ? "Enviando..." : "Probar"}
              </button>
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-100 bg-slate-50 p-3.5">
            <div className="flex items-center gap-2 text-xs font-black text-slate-800">
              <ShieldCheck className="h-4 w-4 text-blue-600" />
              <span>Seguridad y Bandeja del Sistema</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  PIN para Editar Equipos (Opcional)
                </label>
                <input
                  type="password"
                  value={form.editPin}
                  onChange={(e) => setForm({ ...form, editPin: e.target.value })}
                  placeholder="Vacío = sin clave"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-800"
                />
              </div>
              <div className="flex items-end pb-1.5">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={form.minimizeToTray}
                    onChange={(e) => setForm({ ...form, minimizeToTray: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  Al cerrar, minimizar a bandeja (24/7)
                </label>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4">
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
              className="h-10 rounded-xl bg-blue-600 px-5 text-[11px] font-bold text-white shadow-md shadow-blue-500/20 hover:bg-blue-700 cursor-pointer"
            >
              {saving ? "Guardando..." : "Guardar Configuración"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
