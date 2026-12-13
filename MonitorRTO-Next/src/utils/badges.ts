export const BADGE_COLOR_OPTIONS = [
  { value: "blue", label: "Azul (Sysvencol)" },
  { value: "cyan", label: "Cian (Local)" },
  { value: "amber", label: "Ámbar (Prioridad)" },
  { value: "purple", label: "Púrpura (Taladro / Campo)" },
  { value: "emerald", label: "Verde (Principal)" },
  { value: "rose", label: "Rojo (Crítico)" },
  { value: "slate", label: "Gris (Neutro)" },
];

export function getBadgeLightClass(color: string): string {
  switch (color) {
    case "cyan":
      return "bg-cyan-50 text-cyan-700 border-cyan-200";
    case "amber":
      return "bg-amber-50 text-amber-700 border-amber-200";
    case "purple":
      return "bg-purple-50 text-purple-700 border-purple-200";
    case "emerald":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "rose":
      return "bg-rose-50 text-rose-700 border-rose-200";
    case "slate":
      return "bg-slate-100 text-slate-700 border-slate-200";
    default:
      return "bg-blue-50 text-blue-700 border-blue-200";
  }
}

export function getBadgeWidgetClass(color: string): string {
  switch (color) {
    case "cyan":
      return "bg-cyan-500/25 text-cyan-200 border-cyan-400/50";
    case "amber":
      return "bg-amber-400/25 text-amber-200 border-amber-400/60";
    case "purple":
      return "bg-purple-500/30 text-purple-200 border-purple-400/50";
    case "emerald":
      return "bg-emerald-500/25 text-emerald-200 border-emerald-400/50";
    case "rose":
      return "bg-rose-500/30 text-rose-100 border-rose-400/60";
    case "slate":
      return "bg-slate-700/80 text-slate-200 border-slate-500/60";
    default:
      return "bg-blue-500/30 text-blue-100 border-blue-400/60";
  }
}
