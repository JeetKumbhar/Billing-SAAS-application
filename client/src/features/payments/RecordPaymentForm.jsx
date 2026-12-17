import { useState } from 'react'
import Button from '../../components/Button.jsx'
import Field from '../../components/Field.jsx'
import { useToast } from '../../components/toastContext.js'
import { demoStore, useDemoData } from '../../data/store.js'
import { formatDate, toISODate } from '../../lib/dates.js'
import { formatINR } from '../../lib/money.js'
import { METHODS, openBills, recordPayment } from './payments.js'

export default function RecordPaymentForm({ customer, onClose }) {
  const data = useDemoData()
  const showToast = useToast()
  const bills = openBills(data, customer.id)
  const [errors, setErrors] = useState({})
  const [form, setForm] = useState(() => ({ billId: bills[0]?.id ?? '', amount: '', date: toISODate(new Date()), method: '', reference: '' }))
  const bill = bills.find((b) => b.id === form.billId)
  const bind = (key) => ({ value: form[key], onChange: (e) => { setForm({ ...form, [key]: e.target.value }); setErrors({}) } })

  const submit = (event) => {
    event.preventDefault()
    const result = recordPayment(demoStore.getData(), form)
    if (result.errors) return setErrors(result.errors)
    demoStore.update(() => result.data)
    showToast('Demo payment recorded', 'success')
    onClose()
  }

  return (
    <form noValidate onSubmit={submit} className="space-y-3">
      <p className="text-sm">{customer.name} · {customer.mobile}</p>
      <Field as="select" label="Bill" required error={errors.billId} {...bind('billId')}>
        {bills.map((b) => <option key={b.id} value={b.id}>{b.number} · {formatDate(b.date)} · due {formatINR(b.duePaise)}</option>)}
      </Field>
      <Field label="Amount (₹)" required inputMode="decimal" error={errors.amount} hint={bill && `Balance due ${formatINR(bill.duePaise)}`} {...bind('amount')} />
      <Field label="Payment date" required type="date" max={toISODate(new Date())} error={errors.date} {...bind('date')} />
      <Field as="select" label="Method (optional)" {...bind('method')}>
        <option value="">Not specified</option>
        {METHODS.map((m) => <option key={m}>{m}</option>)}
      </Field>
      <Field label="Reference (optional)" {...bind('reference')} />
      <p className="text-xs text-slate-500">Demo only. No money is collected.</p>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit">Record Payment</Button>
      </div>
    </form>
  )
}
