import { useState } from 'react'
import Button from '../components/Button.jsx'
import Field from '../components/Field.jsx'
import { formatDate } from '../lib/dates.js'
import { EXTENSIONS, SUB_ACTIONS, limitWarnings } from './data/subscriptions.js'

const Actions = ({ onCancel, label, variant }) => (
  <div className="flex justify-end gap-2">
    <Button variant="secondary" onClick={onCancel}>Cancel</Button>
    <Button type="submit" variant={variant}>{label}</Button>
  </div>
)

// Each onSubmit returns an errors object, or nothing on success.
export function PlanDialog({ data, sub, onSubmit, onCancel }) {
  const [planId, setPlanId] = useState(sub.planId)
  const [errors, setErrors] = useState({})
  const warnings = limitWarnings(data, sub.businessId, planId)
  return (
    <form noValidate className="space-y-3" onSubmit={(e) => { e.preventDefault(); setErrors(onSubmit(planId) ?? {}) }}>
      <p className="text-sm">Change the plan for <strong>{sub.businessName}</strong>. Currently on {sub.planName}. Expiry and status stay as they are.</p>
      <Field as="select" label="Plan" value={planId} error={errors.planId} onChange={(e) => { setPlanId(e.target.value); setErrors({}) }}>
        {data.plans.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </Field>
      {warnings.length > 0 && (
        <div role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">This business already uses more than the new plan allows:</p>
          <ul className="list-disc pl-5">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}
      <Actions onCancel={onCancel} label="Change Plan" />
    </form>
  )
}

export function ExtendDialog({ sub, onSubmit, onCancel }) {
  const [months, setMonths] = useState('3')
  const [errors, setErrors] = useState({})
  return (
    <form noValidate className="space-y-3" onSubmit={(e) => { e.preventDefault(); setErrors(onSubmit(months) ?? {}) }}>
      <p className="text-sm">Extend the subscription for <strong>{sub.businessName}</strong>. Current expiry: {formatDate(sub.expiryDate)}.{sub.daysLeft <= 0 && ' It has lapsed, so the extension counts from today.'}</p>
      <Field as="select" label="Extend by" value={months} error={errors.months} onChange={(e) => setMonths(e.target.value)}>
        {EXTENSIONS.map((m) => <option key={m} value={m}>{m} {m === 1 ? 'month' : 'months'}</option>)}
      </Field>
      {sub.status === 'Expired' && <p className="text-xs text-slate-500">The status stays Expired until you activate the subscription.</p>}
      <Actions onCancel={onCancel} label="Extend Expiry" />
    </form>
  )
}

export function StatusDialog({ sub, action, onSubmit, onCancel }) {
  const rule = SUB_ACTIONS[action]
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState({})
  return (
    <form noValidate className="space-y-3" onSubmit={(e) => { e.preventDefault(); setErrors(onSubmit(reason) ?? {}) }}>
      <p className="text-sm">{rule.label} the subscription for <strong>{sub.businessName}</strong>? The business status ({sub.businessStatus}) is not changed.</p>
      {action === 'suspend' && <Field as="textarea" label="Reason for suspension" required rows={3} value={reason} error={errors.reason} onChange={(e) => { setReason(e.target.value); setErrors({}) }} />}
      {errors.status && <p role="alert" className="text-sm text-red-600">{errors.status}</p>}
      <Actions onCancel={onCancel} label={rule.label} variant={action === 'activate' ? 'primary' : 'danger'} />
    </form>
  )
}
