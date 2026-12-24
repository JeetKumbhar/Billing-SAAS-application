import { useState } from 'react'
import Button from '../../components/Button.jsx'
import Field from '../../components/Field.jsx'
import { useToast } from '../../components/toastContext.js'
import { demoStore } from '../../data/store.js'
import { STOCK_ACTIONS, formatQty, quantityError, recordStockChange, round3, stockOf } from './inventory.js'

// Records stock received or a manual correction. A quantity and a reason are always required.
export default function StockForm({ product, onClose }) {
  const showToast = useToast()
  const [form, setForm] = useState({ kind: 'stock-in', qty: '', reason: '' })
  const [errors, setErrors] = useState({})
  const bind = (key) => ({ value: form[key], onChange: (event) => setForm({ ...form, [key]: event.target.value }) })

  const current = stockOf(product)
  const sign = STOCK_ACTIONS[form.kind].sign
  const resulting = quantityError(form.qty, product.unit) ? null : round3(current + sign * Number(form.qty))

  const submit = (event) => {
    event.preventDefault()
    const result = recordStockChange(demoStore.getData(), { productId: product.id, ...form })
    if (result.errors) return setErrors(result.errors)
    demoStore.update(() => result.data)
    showToast(`Stock updated for ${product.name}`, 'success')
    onClose()
  }

  return (
    <form noValidate onSubmit={submit} className="grid gap-3">
      <p className="text-sm"><span className="font-semibold">{product.name}</span>. On hand now: <span className="font-semibold">{formatQty(current)} {product.unit}</span></p>
      <Field as="select" label="What happened" {...bind('kind')}>
        {Object.entries(STOCK_ACTIONS).map(([kind, action]) => <option key={kind} value={kind}>{action.label}</option>)}
      </Field>
      <Field label={`Quantity (${product.unit})`} required inputMode="decimal" error={errors.qty} {...bind('qty')} />
      <Field label="Reason" required placeholder="e.g. Purchase received, damaged in storage" error={errors.reason} {...bind('reason')} />
      {resulting !== null && (
        <p className={`text-sm ${resulting < 0 ? 'text-red-600' : 'text-slate-600'}`}>Stock after this change: <span className="font-semibold">{formatQty(resulting)} {product.unit}</span></p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit">Save stock change</Button>
      </div>
    </form>
  )
}
