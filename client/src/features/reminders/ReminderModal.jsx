import { useState } from 'react'
import Button from '../../components/Button.jsx'
import Field from '../../components/Field.jsx'
import { useToast } from '../../components/toastContext.js'
import { demoStore, useDemoData } from '../../data/store.js'
import { formatDate } from '../../lib/dates.js'
import { formatINR } from '../../lib/money.js'
import { openBills } from '../payments/payments.js'
import { STATES, logReminder, reminderText } from './reminders.js'

export default function ReminderModal({ customer, onClose }) {
  const data = useDemoData()
  const showToast = useToast()
  const bills = openBills(data, customer.id)
  const [billId, setBillId] = useState(() => [...bills].sort((a, b) => b.duePaise - a.duePaise)[0]?.id ?? '')
  const bill = bills.find((b) => b.id === billId)

  const log = (state) => {
    const result = logReminder(demoStore.getData(), { customerId: customer.id, billId: bill.id, state })
    if (result.errors) return showToast(result.errors.billId, 'error')
    demoStore.update(() => result.data)
    showToast(`${state}. No real WhatsApp message was sent.`, 'info')
    onClose()
  }

  if (!bill) return <p className="text-sm">This customer has nothing due.</p>

  return (
    <div className="space-y-3">
      <p className="text-sm"><strong>{customer.name}</strong> · {customer.mobile} · total due {formatINR(customer.duePaise)}</p>
      {bills.length > 1 && (
        <Field as="select" label="Bill" value={bill.id} onChange={(e) => setBillId(e.target.value)}>
          {bills.map((b) => <option key={b.id} value={b.id}>{b.number} · {formatDate(b.date)} · due {formatINR(b.duePaise)}</option>)}
        </Field>
      )}
      <div>
        <p className="mb-1 text-sm font-medium">Message preview</p>
        <p className="rounded-lg bg-green-50 p-3 text-sm">{reminderText(data.business, customer, bill)}</p>
      </div>
      <p role="note" className="rounded-lg bg-amber-50 p-3 text-sm font-medium text-amber-900">
        This is a demo preview. No WhatsApp message will be sent.
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>Close</Button>
        <Button variant="secondary" onClick={() => log(STATES.PREVIEWED)}>Log as previewed</Button>
        <Button onClick={() => log(STATES.QUEUED)}>Simulate reminder</Button>
      </div>
    </div>
  )
}
