import { LuTrash2 } from 'react-icons/lu'
import Field from '../../components/Field.jsx'
import { lineTotal } from '../../lib/billing.js'
import { formatINR } from '../../lib/money.js'
import { qtyError } from './cart.js'

export default function CartLines({ lines, onQty, onRemove }) {
  if (!lines.length) return <p className="py-6 text-center text-sm text-slate-500">No products added yet.</p>
  return (
    <ul className="divide-y divide-slate-100">
      {lines.map((line) => {
        const error = qtyError(line)
        return (
          <li key={line.productId} className="py-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-medium">{line.name}</p>
                <p className="text-xs text-slate-500">{formatINR(line.ratePaise)} / {line.unit}</p>
              </div>
              <button type="button" aria-label={`Remove ${line.name}`} className="rounded p-1 text-red-600 hover:bg-red-50" onClick={() => onRemove(line.productId)}>
                <LuTrash2 />
              </button>
            </div>
            <div className="mt-1 flex items-end justify-between gap-2">
              <Field label={`Qty (${line.unit})`} inputMode="decimal" className="w-28" value={line.qty} error={error} onChange={(e) => onQty(line.productId, e.target.value)} />
              <p className="pb-2 text-sm font-semibold">{error ? '—' : formatINR(lineTotal({ ...line, qty: Number(line.qty) }))}</p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
