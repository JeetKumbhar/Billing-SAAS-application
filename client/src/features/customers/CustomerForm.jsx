import { useState } from 'react'
import Button from '../../components/Button.jsx'
import Field from '../../components/Field.jsx'
import { STATES } from '../gst/gst.js'

// onSubmit returns an errors object, or nothing on success.
export default function CustomerForm({ initial, submitLabel = 'Save', onSubmit, onCancel }) {
  const [form, setForm] = useState({ name: '', mobile: '', address: '', billingAddress: '', gstin: '', stateCode: '', ...initial })
  const [errors, setErrors] = useState({})
  const bind = (key) => ({ value: form[key], onChange: (event) => setForm({ ...form, [key]: event.target.value }) })

  const submit = (event) => {
    event.preventDefault()
    setErrors(onSubmit(form) ?? {})
  }

  return (
    <form noValidate onSubmit={submit} className="space-y-3">
      <Field label="Name" required error={errors.name} {...bind('name')} />
      <Field label="Mobile" required type="tel" hint="Demo only: do not enter real customer details." error={errors.mobile} {...bind('mobile')} />
      <Field as="textarea" label="Address" rows={2} {...bind('address')} />
      <fieldset className="space-y-3 rounded-lg border border-slate-200 p-3">
        <legend className="px-1 text-sm font-semibold">GST details (optional, demo)</legend>
        <Field label="Customer GSTIN" placeholder="Fictional test value, e.g. 29ABCDE1234F1Z3" hint="Format check only. Not checked with GSTN." error={errors.gstin} {...bind('gstin')} />
        <Field as="textarea" label="Billing address" rows={2} hint="Leave blank to use the address above." {...bind('billingAddress')} />
        <Field as="select" label="State" error={errors.stateCode} {...bind('stateCode')}>
          <option value="">Not set</option>
          {STATES.map(([code, name]) => <option key={code} value={code}>{name} ({code})</option>)}
        </Field>
      </fieldset>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button type="submit">{submitLabel}</Button>
      </div>
    </form>
  )
}
