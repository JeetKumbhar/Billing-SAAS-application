const TONES = {
  slate: 'bg-slate-100 text-slate-700',
  blue: 'bg-brand-100 text-brand-700',
  green: 'bg-green-100 text-green-800',
  amber: 'bg-amber-100 text-amber-800',
  red: 'bg-red-100 text-red-800',
}

export default function Badge({ tone = 'slate', children }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONES[tone]}`}>{children}</span>
  )
}
