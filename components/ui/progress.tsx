import { cn } from "@/lib/utils";

export function Progress({
  value,
  max = 100,
  label,
  className,
}: {
  value: number;
  max?: number;
  label?: string;
  className?: string;
}) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn(
        "h-2.5 w-full overflow-hidden rounded-full bg-zinc-200",
        className
      )}
    >
      <div
        className="h-full rounded-full bg-emerald-600 transition-all duration-300"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
