import { useState } from 'react'
import Button from '../components/Button.jsx'
import Field from '../components/Field.jsx'

// onSubmit(form) returns an errors object, or nothing on success.
export function OwnerEditForm({ owner, onSubmit, onCancel }) {
  const [form, setForm] = useState({ name: owner.name, email: owner.email, mobile: owner.mobile })
  const [errors, setErrors] = useState({})
  const bind = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) })
  return (
    <form noValidate className="space-y-3" onSubmit={(e) => { e.preventDefault(); setErrors(onSubmit(form) ?? {}) }}>
      <Field label="Owner name" required error={errors.name} {...bind('name')} />
      <Field label="Email" required type="email" error={errors.email} {...bind('email')} />
      <Field label="Mobile" required type="tel" error={errors.mobile} {...bind('mobile')} />
      <p className="text-xs text-slate-500">Demo only. No email or message is sent.</p>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button type="submit">Save changes</Button>
      </div>
    </form>
  )
}

export function TransferForm({ business, owners, onSubmit, onCancel }) {
  const candidates = owners.filter((o) => o.businessId === business.id && o.id !== business.ownerId && o.status === 'Active')
  const [form, setForm] = useState({ mode: candidates.length ? 'existing' : 'new', ownerId: candidates[0]?.id ?? '', name: '', email: '', mobile: '', reason: '', confirmed: false })
  const [errors, setErrors] = useState({})
  const bind = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) })
  return (
    <form noValidate className="space-y-3" onSubmit={(e) => { e.preventDefault(); setErrors(onSubmit(form) ?? {}) }}>
      <p className="text-sm">Choose who becomes the primary owner of <strong>{business.name}</strong>. The current primary owner stays on record as a secondary owner.</p>
      <Field as="select" label="New primary owner" value={form.mode === 'new' ? 'new' : form.ownerId} onChange={(e) => setForm(e.target.value === 'new' ? { ...form, mode: 'new' } : { ...form, mode: 'existing', ownerId: e.target.value })} error={errors.ownerId}>
        {candidates.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.email})</option>)}
        <option value="new">Add a new owner...</option>
      </Field>
      {form.mode === 'new' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="New owner name" required error={errors.name} {...bind('name')} />
          <Field label="New owner mobile" required type="tel" error={errors.mobile} {...bind('mobile')} />
          <Field label="New owner email" required type="email" className="sm:col-span-2" error={errors.email} {...bind('email')} />
        </div>
      )}
      <Field as="textarea" label="Reason for transfer" required rows={2} error={errors.reason} {...bind('reason')} />
      <div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5" checked={form.confirmed} onChange={(e) => setForm({ ...form, confirmed: e.target.checked })} />
          I confirm this ownership transfer. It will be recorded in the activity log.
        </label>
        {errors.confirmed && <p role="alert" className="mt-1 text-xs text-red-600">{errors.confirmed}</p>}
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button type="submit">Transfer Ownership</Button>
      </div>
    </form>
  )
}

export function OwnerDetails({ owner, business, activity, primary, onClose }) {
  const rows = [['Owner ID', owner.id], ['Name', owner.name], ['Email', owner.email], ['Mobile', owner.mobile], ['Business', business ? `${business.name} (${business.id})` : '-'], ['Role', primary ? 'Primary owner' : 'Secondary owner (former or additional)'], ['Account status', owner.status], ['Created', owner.createdOn]]
  return (
    <div className="space-y-3">
      <dl className="grid gap-3 sm:grid-cols-2">
        {rows.map(([label, value]) => <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="wrap-break-word font-medium">{value}</dd></div>)}
      </dl>
      <div>
        <h3 className="mb-1 text-sm font-semibold">Activity for this owner</h3>
        {activity.length ? <ul className="max-h-40 space-y-1 overflow-y-auto text-sm">{activity.map((a) => <li key={a.id}><strong>{a.action}.</strong> {a.description}</li>)}</ul> : <p className="text-sm text-slate-500">No activity yet.</p>}
      </div>
      <div className="flex justify-end"><Button variant="secondary" onClick={onClose}>Close</Button></div>
    </div>
  )
}
