const COLORS = { Active: '#16a34a', Trial: '#f59e0b', Expired: '#dc2626', Suspended: '#7c3aed' }
export const statusColor = (status) => COLORS[status]

// rows: [{ label, count }]
export function BarChart({ rows, title }) {
  const max = Math.max(1, ...rows.map((r) => r.count))
  const width = 320, height = 170, base = 140, step = width / rows.length
  return (
    <svg role="img" aria-label={`${title}: ${rows.map((r) => `${r.label} ${r.count}`).join(', ')}`} viewBox={`0 0 ${width} ${height}`} className="h-auto w-full">
      <line x1="0" x2={width} y1={base} y2={base} stroke="#cbd5e1" />
      {rows.map((row, i) => {
        const h = (row.count / max) * 100
        const x = i * step + step / 2
        return (
          <g key={row.label}>
            <rect x={x - 16} y={base - h} width="32" height={h} rx="4" fill="#1263e0" />
            <text x={x} y={base - h - 6} textAnchor="middle" fontSize="12" fontWeight="600" fill="#334155">{row.count}</text>
            <text x={x} y={base + 18} textAnchor="middle" fontSize="12" fill="#64748b">{row.label}</text>
          </g>
        )
      })}
    </svg>
  )
}

// rows: [{ status, count }]
export function Donut({ rows, title }) {
  const total = rows.reduce((s, r) => s + r.count, 0)
  const r = 40, c = 2 * Math.PI * r
  let offset = 0
  return (
    <div className="flex flex-wrap items-center gap-4">
      <svg role="img" aria-label={`${title}: ${rows.map((x) => `${x.status} ${x.count}`).join(', ')}`} viewBox="0 0 100 100" className="size-36 shrink-0">
        <g transform="rotate(-90 50 50)">
        <circle cx="50" cy="50" r={r} fill="none" stroke="#e2e8f0" strokeWidth="14" />
        {total > 0 && rows.filter((x) => x.count).map((x) => {
          const len = (x.count / total) * c
          const circle = <circle key={x.status} cx="50" cy="50" r={r} fill="none" stroke={COLORS[x.status]} strokeWidth="14" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} />
          offset += len
          return circle
        })}
        </g>
        <text x="50" y="50" textAnchor="middle" dominantBaseline="central" fontSize="18" fontWeight="700" fill="#0f172a">{total}</text>
      </svg>
      <ul className="space-y-1 text-sm">
        {rows.map((x) => (
          <li key={x.status} className="flex items-center gap-2">
            <span className="size-3 rounded-full" style={{ background: COLORS[x.status] }} aria-hidden />
            <span className="font-medium">{x.status}</span>
            <span className="text-slate-500">{x.count}{total ? ` (${Math.round((x.count / total) * 100)}%)` : ''}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
