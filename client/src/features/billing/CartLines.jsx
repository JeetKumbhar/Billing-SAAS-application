import { LuTrash2 } from 'react-icons/lu'
import Field from '../../components/Field.jsx'
import { lineTotal } from '../../lib/billing.js'
import { formatINR } from '../../lib/money.js'
import { lineTax } from '../../lib/billing.js'
import { appliedRate, isOverridden, lineDetailError, qtyError, rateError } from './cart.js'

export default function CartLines({ lines, gstOn = false, shortages = {}, onQty, onRate, onResetRate, onField = () => {}, onRemove }) {
  if (!lines.length) return <p className="py-6 text-center text-sm text-slate-500">No products added yet.</p>
  return (
    <ul className="divide-y divide-slate-100">
      {lines.map((line) => {
        const qError = qtyError(line)
        const rError = rateError(line)
        const custom = isOverridden(line)
        const stockProblem = shortages[line.productId]
        return (
          <li key={line.productId} className="py-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-medium">{line.name}</p>
                <p className="text-xs text-slate-500">Saved rate {formatINR(line.defaultRatePaise)} / {line.unit}</p>
              </div>
              <button type="button" aria-label={`Remove ${line.name}`} className="rounded p-1 text-red-600 hover:bg-red-50" onClick={() => onRemove(line.productId)}>
                <LuTrash2 />
              </button>
            </div>
            <div className="mt-1 flex items-start gap-2">
              <Field label={`Qty (${line.unit})`} inputMode="decimal" className="w-24" value={line.qty} error={qError} onChange={(e) => onQty(line.productId, e.target.value)} />
              <Field label={`Rate (₹/${line.unit})`} inputMode="decimal" className="w-28" value={line.rate} error={rError} onChange={(e) => onRate(line.productId, e.target.value)} />
              <p className="ml-auto pt-8 text-sm font-semibold">{qError || rError ? '—' : formatINR(lineTotal({ ratePaise: appliedRate(line), qty: Number(line.qty) }))}</p>
            </div>
            <details className="mt-1">
              <summary className="cursor-pointer text-xs font-semibold text-brand-600">Challan, vehicle and size (optional)</summary>
              <div className="mt-1 grid grid-cols-3 gap-2">
                <Field label="Challan no." value={line.challanNo ?? ''} onChange={(e) => onField(line.productId, 'challanNo', e.target.value)} />
                <Field label="Vehicle no." value={line.vehicleNo ?? ''} onChange={(e) => onField(line.productId, 'vehicleNo', e.target.value)} />
                <Field label="Size" value={line.size ?? ''} onChange={(e) => onField(line.productId, 'size', e.target.value)} />
              </div>
              {lineDetailError(line) && <p role="alert" className="mt-1 text-xs text-red-600">{lineDetailError(line)}</p>}
            </details>
            {gstOn && (line.gstRate == null
              ? <p role="alert" className="mt-1 text-xs font-semibold text-red-600">GST rate not set for this product. Set it on the Products page, or choose Non-GST Invoice.</p>
              : <p className="mt-1 text-xs text-slate-500">GST {line.gstRate}%{qError || rError ? '' : ` · tax ${formatINR(lineTax({ ratePaise: appliedRate(line), qty: Number(line.qty), gstRate: line.gstRate }))}`}{line.hsn ? ` · HSN ${line.hsn}` : ' · HSN not set'}</p>)}
            {stockProblem && <p role="alert" className="mt-1 text-xs font-semibold text-red-600">{stockProblem} Reduce the quantity.</p>}
            {custom && (
              <p className="mt-1 flex items-center gap-2 text-xs">
                <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800">Custom rate for this bill</span>
                <button type="button" className="font-semibold text-brand-600 hover:underline" aria-label={`Reset ${line.name} rate to ${formatINR(line.defaultRatePaise)}`} onClick={() => onResetRate(line.productId)}>
                  Reset to {formatINR(line.defaultRatePaise)}
                </button>
              </p>
            )}
          </li>
        )
      })}
    </ul>
  )
}
