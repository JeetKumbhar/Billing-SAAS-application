import { useState } from 'react'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import Field from '../components/Field.jsx'
import PageHeader from '../components/PageHeader.jsx'
import { useToast } from '../components/toastContext.js'
import { demoStore, useDemoData } from '../data/store.js'
import { MAX_LOGO_BYTES, saveSettings } from '../features/settings/settings.js'

export default function Settings() {
  const { business } = useDemoData()
  const showToast = useToast()
  const [form, setForm] = useState({ ...business })
  const [errors, setErrors] = useState({})
  const [logoError, setLogoError] = useState('')
  const bind = (key) => ({ value: form[key] ?? '', onChange: (e) => setForm({ ...form, [key]: e.target.value }) })

  const pickLogo = (event) => {
    const file = event.target.files[0]
    setLogoError('')
    if (!file) return
    if (!file.type.startsWith('image/')) return setLogoError('Choose an image file.')
    if (file.size > MAX_LOGO_BYTES) return setLogoError('Logo must be under 200 KB.')
    const reader = new FileReader()
    reader.onload = () => setForm((f) => ({ ...f, logo: reader.result }))
    reader.readAsDataURL(file)
  }

  const submit = (event) => {
    event.preventDefault()
    const result = saveSettings(demoStore.getData(), form)
    if (result.errors) return setErrors(result.errors)
    demoStore.update(() => result.data)
    setErrors({})
    showToast('Demo settings saved', 'success')
  }

  return (
    <>
      <PageHeader title="Settings" subtitle="Demo only: changes stay in this browser" />
      <form noValidate onSubmit={submit}>
        <Card title="Business profile" className="mb-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Business name" required error={errors.name} {...bind('name')} />
            <Field label="Phone" {...bind('phone')} />
            <Field label="Address" className="sm:col-span-2" {...bind('address')} />
            <div className="sm:col-span-2">
              <Field label="Logo (optional)" type="file" accept="image/*" error={logoError || undefined} onChange={pickLogo} />
              {form.logo && (
                <div className="mt-2 flex items-center gap-3">
                  <img src={form.logo} alt="Logo preview" className="size-16 rounded border border-slate-200 object-contain" />
                  <Button variant="secondary" size="sm" onClick={() => setForm({ ...form, logo: null })}>Remove logo</Button>
                </div>
              )}
            </div>
          </div>
        </Card>
        <Card title="Invoice preferences" className="mb-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Invoice prefix" required error={errors.invoicePrefix} hint="Used for new bills only. Existing invoice numbers do not change." {...bind('invoicePrefix')} />
            <Field as="textarea" label="Invoice note" rows={2} hint="Shown at the bottom of every invoice." {...bind('notes')} />
          </div>
        </Card>
        <div className="flex gap-2">
          <Button type="submit">Save settings</Button>
          <Button variant="secondary" onClick={() => { setForm({ ...business }); setErrors({}); setLogoError('') }}>Discard changes</Button>
        </div>
      </form>
    </>
  )
}
