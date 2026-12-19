import { useState } from 'react'
import Button from '../components/Button.jsx'
import Field from '../components/Field.jsx'

const COPY = {
  activate: (n) => `Activate ${n}? The business and its owner will be able to use the workspace.`,
  suspend: (n) => `Suspend ${n}? Its data is kept, but the business is marked as suspended.`,
  reactivate: (n) => `Reactivate ${n}? The business returns to Active status.`,
}

// onConfirm(reason) returns an errors object, or nothing on success.
export default function StatusModal({ business, action, label, onConfirm, onCancel }) {
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState({})
  return (
    <div className="space-y-3">
      <p className="text-sm">{COPY[action](business.name)}</p>
      {action === 'suspend' && (
        <Field as="textarea" label="Reason for suspension" required rows={3} value={reason} error={errors.reason} onChange={(e) => { setReason(e.target.value); setErrors({}) }} />
      )}
      {errors.status && <p role="alert" className="text-sm text-red-600">{errors.status}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button variant={action === 'suspend' ? 'danger' : 'primary'} onClick={() => setErrors(onConfirm(reason) ?? {})}>{label}</Button>
      </div>
    </div>
  )
}
