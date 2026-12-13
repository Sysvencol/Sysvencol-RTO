import { useEffect, useState } from "react";
import { Bell, Mail, Power, Send, X } from "lucide-react";
import {
  getAutostartStatus,
  saveSettings,
  setAutostartStatus,
  testDailyEmailAlert,
  testTelegramAlert,
} from "../api";
import type { AppSettings } from "../types";

interface AlertsConfigModalProps {
  settings: AppSettings;
  onClose: () => void;
  onSaved: (next: AppSettings) => void;
  onToast: (msg: string) => void;
}

export function AlertsConfigModal({
  settings,
  onClose,
  onSaved,
  onToast,
}: AlertsConfigModalProps) {
  const [tgEnabled, setTgEnabled] = useState(Boolean(settings.telegramEnabled));
  const [tgToken, setTgToken] = useState(settings.telegramBotToken || "");
  const [tgChat, setTgChat] = useState(settings.telegramChatId || "");

  const [emailEnabled, setEmailEnabled] = useState(Boolean(settings.dailyEmailEnabled));
  const [resendKey, setResendKey] = useState(settings.dailyEmailResendKey || "");
  const [emailFrom, setEmailFrom] = useState(
    settings.dailyEmailFrom || "Monitor RTO Sysvencol <rto@sysvencol.com>"
  );
  const [emailTo, setEmailTo] = useState(settings.dailyEmailTo || "");
  const [emailHour, setEmailHour] = useState(settings.dailyEmailHour ?? 7);

  const [autostart, setAutostart] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    void getAutostartStatus().then(setAutostart).catch(() => {});
  }, []);

  async function buildAndSave(): Promise<AppSettings> {
    const next: AppSettings = {
      ...settings,
      telegramEnabled: tgEnabled,
      telegramBotToken: tgToken.trim(),
      telegramChatId: tgChat.trim(),
      dailyEmailEnabled: emailEnabled,
      dailyEmailResendKey: resendKey.trim(),
      dailyEmailFrom: emailFrom.trim(),
      dailyEmailTo: emailTo.trim(),
      dailyEmailHour: Number(emailHour) || 7,
    };
    const saved = await saveSettings(next);
    onSaved(saved);
    return saved;
  }

  async function handleSave() {
    setBusy("save");
    try {
      await buildAndSave();
      onToast("Configuración de alertas guardada");
      onClose();
    } catch (err) {
      onToast(String(err));
    } finally {
      setBusy(null);
    }
  }

  async function handleTestTelegram() {
    setBusy("tg");
    try {
      await buildAndSave();
      const msg = await testTelegramAlert(tgToken, tgChat);
      onToast(msg);
    } catch (err) {
      onToast(String(err));
    } finally {
      setBusy(null);
    }
  }

  async function handleTestEmail() {
    setBusy("email");
    try {
      await buildAndSave();
      const msg = await testDailyEmailAlert();
      onToast(msg);
    } catch (err) {
      onToast(String(err));
    } finally {
      setBusy(null);
    }
  }

  async function handleToggleAutostart() {
    setBusy("auto");
    try {
      const next = await setAutostartStatus(!autostart);
      setAutostart(next);
      onToast(
        next
          ? "Arranque automático con Windows ACTIVADO"
          : "Arranque automático con Windows desactivado"
      );
    } catch (err) {
      onToast(String(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Bell className="h-5 w-5 text-sky-400" />
            <div>
              <p className="text-[9px] font-black uppercase tracking-widest text-blue-300">
                Notificaciones Automáticas (Solo PC Monitor)
              </p>
              <h2 className="text-base font-black italic">
                Alertas Telegram, Correo Diario & Arranque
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

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Telegram Real-Time Section */}
          <div className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/50 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Send className="h-4 w-4 text-sky-600" />
                <span className="text-xs font-black uppercase tracking-wider text-sky-900">
                  Telegram Bot — Alerta Inmediata (Caída y Recuperación)
                </span>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-sky-900">
                <input
                  type="checkbox"
                  checked={tgEnabled}
                  onChange={(e) => setTgEnabled(e.target.checked)}
                  className="h-4 w-4 rounded accent-sky-600"
                />
                Activo
              </label>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                  Bot Token (@BotFather)
                </label>
                <input
                  type="password"
                  value={tgToken}
                  onChange={(e) => setTgToken(e.target.value)}
                  placeholder="123456789:AAH..."
                  className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                  Chat ID / Grupo RTO
                </label>
                <input
                  type="text"
                  value={tgChat}
                  onChange={(e) => setTgChat(e.target.value)}
                  placeholder="-1001234567890"
                  className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-xs"
                />
              </div>
            </div>
            <button
              type="button"
              disabled={busy !== null || !tgToken.trim() || !tgChat.trim()}
              onClick={handleTestTelegram}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-[11px] font-bold text-white hover:bg-sky-700 disabled:opacity-40 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              {busy === "tg" ? "Enviando..." : "Enviar Prueba a Telegram"}
            </button>
          </div>

          {/* Daily Email 1x/day Section */}
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-blue-600" />
                <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                  Correo Electrónico — Resumen Diario (1 vez al día)
                </span>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-800">
                <input
                  type="checkbox"
                  checked={emailEnabled}
                  onChange={(e) => setEmailEnabled(e.target.checked)}
                  className="h-4 w-4 rounded accent-blue-600"
                />
                Activo
              </label>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                  Destinatarios (separados por coma)
                </label>
                <input
                  type="text"
                  value={emailTo}
                  onChange={(e) => setEmailTo(e.target.value)}
                  placeholder="aortiz@sysvencol.com, soporte@sysvencol.com"
                  className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                  Hora envío (0–23h)
                </label>
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={emailHour}
                  onChange={(e) => setEmailHour(Number(e.target.value))}
                  className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-xs font-bold"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                  Resend API Key (HTTPS 443)
                </label>
                <input
                  type="password"
                  value={resendKey}
                  onChange={(e) => setResendKey(e.target.value)}
                  placeholder="re_..."
                  className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                  Remitente (From)
                </label>
                <input
                  type="text"
                  value={emailFrom}
                  onChange={(e) => setEmailFrom(e.target.value)}
                  className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-xs"
                />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={busy !== null || !resendKey.trim() || !emailTo.trim()}
                onClick={handleTestEmail}
                className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-[11px] font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <Mail className="h-3.5 w-3.5 text-blue-600" />
                {busy === "email" ? "Enviando..." : "Enviar Correo de Prueba"}
              </button>
              {settings.dailyEmailLastSentDate && (
                <span className="font-mono text-[10px] text-slate-500">
                  Último envío: {settings.dailyEmailLastSentDate}
                </span>
              )}
            </div>
          </div>

          {/* Windows Autostart Toggle */}
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <Power className="h-4 w-4" />
              </div>
              <div>
                <div className="text-xs font-black text-slate-900">
                  Arranque Automático con Windows
                </div>
                <div className="text-[11px] text-slate-500">
                  Abre Monitor RTO automáticamente al encender la PC (sin permisos de admin).
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleToggleAutostart}
              className={`h-9 rounded-xl px-4 text-[11px] font-black transition-all active:scale-95 cursor-pointer ${
                autostart
                  ? "bg-emerald-600 text-white hover:bg-emerald-700"
                  : "border border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {autostart ? "Activado ✓" : "Activar"}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleSave}
            className="h-9 rounded-xl bg-blue-600 px-5 text-xs font-bold text-white shadow-md shadow-blue-500/20 hover:bg-blue-700 cursor-pointer"
          >
            {busy === "save" ? "Guardando..." : "Guardar Cambios"}
          </button>
        </div>
      </div>
    </div>
  );
}
