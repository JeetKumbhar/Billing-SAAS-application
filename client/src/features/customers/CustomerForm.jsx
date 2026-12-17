import { useState } from 'react'
import Button from '../../components/Button.jsx'
import Field from '../../components/Field.jsx'

// onSubmit returns an errors object, or nothing on success.
export default function CustomerForm({ initial, submitLabel = 'Save', onSubmit, onCancel }) {
  const [form, setForm] = useState({ name: '', mobile: '', address: '', ...initial })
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
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button type="submit">{submitLabel}</Button>
      </div>
    </form>
  )
}
