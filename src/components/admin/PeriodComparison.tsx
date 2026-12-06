export default function PeriodComparison({ current, previous, label, favourableIncrease = false, notStarted = false }: {
  current: number; previous: number | null; label: string; favourableIncrease?: boolean; notStarted?: boolean;
}) {
  if (notStarted) return <span className="text-xs text-cocoa/65">Period not started</span>;
  if (previous === null) return <span className="text-xs text-cocoa/65">Comparison unavailable</span>;
  if (previous === 0) return <span className="text-xs text-cocoa/65">vs {label}: N/A (previous total is zero)</span>;
  const percent = (current - previous) / Math.abs(previous) * 100;
  const rounded = Math.round(Math.abs(percent) * 10) / 10;
  const direction = rounded === 0 ? 0 : Math.sign(percent);
  const color = !favourableIncrease || direction === 0 ? 'text-cocoa/65'
    : direction > 0 ? 'text-green-700' : 'text-red-800';
  return <span className={`break-words text-xs font-semibold ${color}`}>
    {direction > 0 ? '↑ +' : direction < 0 ? '↓ −' : 'No change · '}{rounded.toFixed(1)}% vs {label}
  </span>;
}
