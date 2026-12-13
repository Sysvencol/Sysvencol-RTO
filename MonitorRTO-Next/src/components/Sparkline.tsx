interface SparklineProps {
  history: (number | null)[];
  warnMs: number;
  height?: number;
}

export function Sparkline({ history, warnMs, height = 28 }: SparklineProps) {
  const slots = 36;
  const padded: (number | null | undefined)[] = [
    ...Array(Math.max(0, slots - history.length)).fill(undefined),
    ...history.slice(-slots),
  ];

  const valid = history.filter((v): v is number => v !== null);
  const maxVal = Math.max(warnMs, ...valid, 10);

  return (
    <div
      className="flex w-full items-end gap-[2px] overflow-hidden rounded-lg bg-slate-950/[0.03] px-1.5 py-1"
      style={{ height }}
      title="Últimos 36 pings"
    >
      {padded.map((sample, idx) => {
        if (sample === undefined) {
          return (
            <div
              key={idx}
              className="flex-1 rounded-xs bg-slate-200/60"
              style={{ height: "18%" }}
            />
          );
        }
        if (sample === null) {
          return (
            <div
              key={idx}
              className="flex-1 rounded-xs bg-rose-500"
              style={{ height: "100%" }}
              title="Sin respuesta"
            />
          );
        }
        const pct = Math.max(18, Math.min(100, (sample / maxVal) * 100));
        const color =
          sample >= warnMs ? "bg-amber-400" : "bg-emerald-500/85";
        return (
          <div
            key={idx}
            className={`flex-1 rounded-xs transition-all duration-150 ${color}`}
            style={{ height: `${pct}%` }}
            title={`${sample.toFixed(1)} ms`}
          />
        );
      })}
    </div>
  );
}
