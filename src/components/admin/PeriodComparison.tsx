export default function PeriodComparison({ current, previous, label, favourableIncrease = false, notStarted = false }: {
  current: number; previous: number | null; label: string; favourableIncrease?: boolean; notStarted?: boolean;
}) {
  if (notStarted) return <span className="text-xs text-cocoa/65">Period not started</span>;
  if (previous === null) return <span className="text-xs text-cocoa/65">Comparison unavailable</span>;
  if (previous === 0) return <span className="text-xs text-cocoa/65">vs {label}: N/A (previous total is zero)</span>;
  const percent = (current - previous) / Math.abs(previous) * 100;
  const rounded = Math.round(Math.abs(percent) * 10) / 10;
  const direction = rounded === 0 ? 0 : Math.sign(percent);
  const color = !favourableIncrease || direction === 0 ? 'text-cocoa'
    : direction > 0 ? 'text-green-700' : 'text-red-800';
  return <span className="inline-flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
    <span className={`rounded-md bg-cocoa/5 px-2 py-0.5 text-sm font-bold ${color}`}>
      {direction > 0 ? '↑ +' : direction < 0 ? '↓ −' : 'No change · '}{rounded.toFixed(1)}%
    </span>
    <span className="text-xs text-cocoa/75"> vs {label}</span>
  </span>;
}
