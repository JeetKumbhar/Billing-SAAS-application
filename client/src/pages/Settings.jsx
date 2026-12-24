import { useState } from 'react'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import Field from '../components/Field.jsx'
import PageHeader from '../components/PageHeader.jsx'
import { useToast } from '../components/toastContext.js'
import { demoStore, useDemoData } from '../data/store.js'
import Modal from '../components/Modal.jsx'
import Invoice from '../features/invoice/Invoice.jsx'
import { STATES, gstPreviewBill } from '../features/gst/gst.js'
import { MAX_LOGO_BYTES, saveSettings } from '../features/settings/settings.js'

export default function Settings() {
  const data = useDemoData()
  const { business } = data
  const [previewing, setPreviewing] = useState(false)
  const showToast = useToast()
  const [form, setForm] = useState({ ...business })
  const [errors, setErrors] = useState({})
  const [logoError, setLogoError] = useState('')
  const gstBind = (key) => ({ value: form.gst?.[key] ?? '', onChange: (e) => setForm({ ...form, gst: { ...form.gst, [key]: e.target.value } }) })
  const gstErrors = errors.gst ?? {}
  const preview = gstPreviewBill(data)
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
        <Card title="Invoice header, bank and terms" className="mb-4">
          <p className="mb-3 text-sm text-slate-600">Printed on every invoice. Demo only: use fictional or masked values, never real bank details.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Proprietor name" {...bind('proprietor')} />
            <Field label="Invoice tagline" placeholder="e.g. BUILDING MATERIAL SUPPLIERS" {...bind('invoiceTagline')} />
            <Field label="Invoice greeting line (optional)" {...bind('invocation')} />
            <Field label="PAN" error={errors.pan} {...bind('pan')} />
            <Field label="Bank name" {...bind('bankName')} />
            <Field label="Account number (masked in demo)" error={errors.bankAccount} {...bind('bankAccount')} />
            <Field label="IFSC code" error={errors.bankIfsc} {...bind('bankIfsc')} />
            <Field as="textarea" label="Payment terms" rows={2} className="sm:col-span-2" {...bind('paymentTerms')} />
            <Field as="textarea" label="Late-payment interest clause" rows={2} className="sm:col-span-2" hint="Leave blank to leave it off the invoice." {...bind('lateInterestClause')} />
          </div>
        </Card>
        <Card title="Invoice preferences" className="mb-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Invoice prefix" required error={errors.invoicePrefix} hint="Used for new bills only. Existing invoice numbers do not change." {...bind('invoicePrefix')} />
            <Field as="textarea" label="Invoice note" rows={2} hint="Shown at the bottom of every invoice." {...bind('notes')} />
          </div>
        </Card>
        <Card title="Automatic invoice delivery (demo)" className="mb-4">
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={Boolean(form.autoInvoiceDemo)} onChange={(e) => setForm({ ...form, autoInvoiceDemo: e.target.checked })} />
            Queue an invoice PDF for the customer after each bill
          </label>
          <p className="mt-2 text-xs text-slate-600">Simulation only. A "Demo queued" entry is recorded with the document name. No PDF is created and no WhatsApp message is created. This is separate from payment reminders.</p>
        </Card>
        <Card title="GST invoicing (demo)" className="mb-4">
          <p className="mb-3 text-sm text-slate-600">Demo calculations with fictional values only. Not validated with GSTN, and not an e-invoice or e-way bill. Prices are treated as tax-exclusive and GST is added on top.</p>
          <label className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={Boolean(form.gst?.enabled)} onChange={(e) => setForm({ ...form, gst: { ...form.gst, enabled: e.target.checked } })} />
            Preselect GST invoice on new bills
          </label>
          <p className="mb-3 text-xs text-slate-500">{form.gst?.enabled ? 'GST Invoice is preselected on Create New Bill.' : 'You choose GST Invoice or Non-GST Invoice on each bill.'} Either type can be chosen on any bill, and existing bills never change.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="GSTIN (fictional test value)" error={gstErrors.gstin} hint="Format check only." {...gstBind('gstin')} />
            <Field label="Registered business name" error={gstErrors.legalName} {...gstBind('legalName')} />
            <Field label="Registered address" className="sm:col-span-2" error={gstErrors.address} {...gstBind('address')} />
            <Field as="select" label="State" error={gstErrors.stateCode} {...gstBind('stateCode')}>
              <option value="">Choose…</option>
              {STATES.map(([code, name]) => <option key={code} value={code}>{name} ({code})</option>)}
            </Field>
            <p className="self-end pb-2 text-xs text-slate-500">Invoice series: <strong>{form.invoicePrefix}</strong> (set under Invoice preferences)</p>
          </div>
          <Button variant="secondary" className="mt-3" disabled={!preview} onClick={() => setPreviewing(true)}>Preview sample GST invoice</Button>
          {!preview && <p className="mt-1 text-xs text-slate-500">Save a valid GSTIN to enable the preview.</p>}
        </Card>
        <div className="flex gap-2">
          <Button type="submit">Save settings</Button>
          <Button variant="secondary" onClick={() => { setForm({ ...business }); setErrors({}); setLogoError('') }}>Discard changes</Button>
        </div>
      </form>
      <Modal open={previewing} title="Sample GST invoice (demo)" onClose={() => setPreviewing(false)}>
        {preview && <Invoice business={data.business} bill={preview} />}
      </Modal>
    </>
  )
}
