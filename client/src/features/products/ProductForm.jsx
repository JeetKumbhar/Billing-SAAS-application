import { useState } from 'react'
import Button from '../../components/Button.jsx'
import Field from '../../components/Field.jsx'
import { useToast } from '../../components/toastContext.js'
import { demoStore, useDemoData } from '../../data/store.js'
import { UNITS, saveProduct } from './catalog.js'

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
  }))
  const bind = (key) => ({ value: form[key], onChange: (event) => setForm({ ...form, [key]: event.target.value }) })

  const submit = (event) => {
    event.preventDefault()
    const unit = form.unitChoice === OTHER ? form.customUnit : form.unitChoice
    const result = saveProduct(demoStore.getData(), { ...form, unit, id: product?.id })
    if (result.errors) return setErrors(result.errors)
    demoStore.update(() => result.data)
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
      <Field as="textarea" label="Description" rows={2} className="sm:col-span-2" {...bind('description')} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} />
        Active
      </label>
      <div className="flex justify-end gap-2 sm:col-span-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit">Save</Button>
      </div>
    </form>
  )
}
