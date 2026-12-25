import { useState } from 'react'
import Button from '../../components/Button.jsx'
import Field from '../../components/Field.jsx'
import { useToast } from '../../components/toastContext.js'
import { demoStore, useDemoData } from '../../data/store.js'
import { GST_RATE_SUGGESTIONS } from '../gst/gst.js'
import { formatQty, stockOf } from '../inventory/inventory.js'
import { UNITS, saveProduct } from './catalog.js'
import { imageStore } from './imageStore.js'
import { imageMeta } from './productImage.js'
import ProductImageField from './ProductImageField.jsx'

const OTHER = 'Other'

export default function ProductForm({ product, onClose }) {
  const { categories } = useDemoData()
  const showToast = useToast()
  const [errors, setErrors] = useState({})
  const [form, setForm] = useState(() => ({
    name: product?.name ?? '',
    categoryId: product?.categoryId ?? '',
    unitChoice: !product ? UNITS[0] : UNITS.includes(product.unit) ? product.unit : OTHER,
    customUnit: product && !UNITS.includes(product.unit) ? product.unit : '',
    rate: product ? String(product.ratePaise / 100) : '',
    description: product?.description ?? '',
    active: product?.active ?? true,
    hsn: product?.hsn ?? '',
    gstRate: product?.gstRate == null ? '' : String(product.gstRate),
    stockQty: '0',
    lowStockThreshold: String(product?.lowStockThreshold ?? 0),
  }))
  const [imageChange, setImageChange] = useState(null) // { file } | { removed: true } | null
  const [saving, setSaving] = useState(false)
  const bind = (key) => ({ value: form[key], onChange: (event) => setForm({ ...form, [key]: event.target.value }) })

  const submit = async (event) => {
    event.preventDefault()
    if (saving) return
    const unit = form.unitChoice === OTHER ? form.customUnit : form.unitChoice
    const previous = product?.image ?? null
    const newKey = imageChange?.file ? `img-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}` : null
    const image = newKey ? imageMeta(imageChange.file, newKey) : imageChange?.removed ? null : previous
    const result = saveProduct(demoStore.getData(), { ...form, unit, id: product?.id, image })
    if (result.errors) return setErrors(result.errors)
    setSaving(true)
    try {
      if (newKey) await imageStore.put(newKey, imageChange.file)
      demoStore.update(() => result.data)
      // The old file is only discarded after the product points at the new one.
      if (previous?.key && previous.key !== image?.key) await imageStore.remove(previous.key)
    } finally {
      setSaving(false)
    }
    showToast(product ? 'Product updated' : 'Product added', 'success')
    onClose()
  }

  return (
    <form noValidate onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <Field label="Name" required className="sm:col-span-2" error={errors.name} {...bind('name')} />
      <Field as="select" label="Category" required error={errors.categoryId} {...bind('categoryId')}>
        <option value="">Choose…</option>
        {categories.filter((c) => c.active || c.id === product?.categoryId).map((c) => (
          <option key={c.id} value={c.id}>{c.name}{c.active ? '' : ' (inactive)'}</option>
        ))}
      </Field>
      <Field label="Selling rate (₹)" required inputMode="decimal" error={errors.rate} {...bind('rate')} />
      <Field as="select" label="Unit" required {...bind('unitChoice')}>
        {[...UNITS, OTHER].map((unit) => <option key={unit}>{unit}</option>)}
      </Field>
      {form.unitChoice === OTHER && <Field label="Custom unit" required error={errors.unit} {...bind('customUnit')} />}
      {product ? (
        <Field label="On-hand stock" readOnly value={`${formatQty(stockOf(product))} ${product.unit}`} hint="Change stock with Stock in or Adjust on the Products list." />
      ) : (
        <Field label={`Opening stock (${form.unitChoice === OTHER ? form.customUnit || 'unit' : form.unitChoice})`} inputMode="decimal" error={errors.stockQty} {...bind('stockQty')} />
      )}
      <Field label="Low-stock alert at" inputMode="decimal" error={errors.lowStockThreshold} hint="Shown as Low stock at or below this quantity." {...bind('lowStockThreshold')} />
      <Field label="HSN/SAC code (optional)" inputMode="numeric" placeholder="e.g. 2523" error={errors.hsn} {...bind('hsn')} />
      <Field label="GST Rate (%)" inputMode="decimal" list="gst-rate-suggestions" placeholder="Not configured" error={errors.gstRate}
        hint="Leave blank if not configured: the product then cannot be used on a GST invoice. Suggestions are only a convenience. Confirm the correct HSN/SAC and rate with your tax professional." {...bind('gstRate')} />
      <datalist id="gst-rate-suggestions">{GST_RATE_SUGGESTIONS.map((rate) => <option key={rate} value={rate} />)}</datalist>
      <Field as="textarea" label="Description" rows={2} className="sm:col-span-2" {...bind('description')} />
      <ProductImageField image={product?.image} value={imageChange} onChange={setImageChange} />
      {errors.image && <p role="alert" className="text-xs text-red-600 sm:col-span-2">{errors.image}</p>}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} />
        Active
      </label>
      <div className="flex justify-end gap-2 sm:col-span-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={saving}>Save</Button>
      </div>
    </form>
  )
}
