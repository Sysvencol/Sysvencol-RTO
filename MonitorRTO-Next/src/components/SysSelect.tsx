import * as Select from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";

export interface SelectOption {
  value: string;
  label: string;
}

interface SysSelectProps {
  value: string;
  onValueChange: (val: string) => void;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
}

export function SysSelect({
  value,
  onValueChange,
  options,
  placeholder = "Seleccionar...",
  className = "min-w-[170px]",
}: SysSelectProps) {
  return (
    <div className={`shrink-0 ${className}`}>
      <Select.Root value={value} onValueChange={onValueChange}>
        <Select.Trigger className="flex h-10 w-full shrink-0 items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 text-[10px] font-bold uppercase tracking-wider text-slate-700 transition-all hover:border-slate-300 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer">
          <Select.Value placeholder={placeholder} />
          <Select.Icon>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content
            position="popper"
            sideOffset={6}
            className="z-50 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xl shadow-slate-950/15 ring-1 ring-slate-950/5"
          >
            <Select.Viewport>
              {options.map((opt) => (
                <Select.Item
                  key={opt.value}
                  value={opt.value}
                  className="relative flex cursor-pointer select-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-[11px] font-bold text-slate-700 outline-none transition-colors data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700"
                >
                  <Select.ItemText>{opt.label}</Select.ItemText>
                  <Select.ItemIndicator>
                    <Check className="h-3.5 w-3.5 text-blue-600" />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}
