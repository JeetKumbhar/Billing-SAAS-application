import { useState } from 'react'
import { Link, useParams } from 'react-router'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import Modal from '../components/Modal.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import Table from '../components/Table.jsx'
import { useToast } from '../components/toastContext.js'
import { EmptyState } from '../components/states.jsx'
import { selectBills, selectCustomerSummaries } from '../data/selectors.js'
import { demoStore, useDemoData } from '../data/store.js'
import CustomerForm from '../features/customers/CustomerForm.jsx'
import { saveCustomer } from '../features/customers/customers.js'
import { formatDate } from '../lib/dates.js'
import { formatINR } from '../lib/money.js'

const BILL_COLUMNS = [
  { key: 'number', header: 'Bill No.', render: (b) => <Link className="font-semibold text-brand-600" to={`/bills/${b.id}`}>{b.number}</Link> },
  { key: 'date', header: 'Date', render: (b) => formatDate(b.date) },
  { key: 'total', header: 'Total', align: 'right', render: (b) => formatINR(b.totalPaise) },
  { key: 'due', header: 'Due', align: 'right', render: (b) => formatINR(b.duePaise) },
  { key: 'status', header: 'Status', render: (b) => <StatusBadge status={b.status} /> },
]

const PAYMENT_COLUMNS = [
  { key: 'date', header: 'Date', render: (p) => formatDate(p.date) },
  { key: 'billNumber', header: 'Bill No.' },
  { key: 'method', header: 'Method' },
  { key: 'amount', header: 'Amount', align: 'right', render: (p) => formatINR(p.amountPaise) },
]

export default function CustomerDetail() {
  const { customerId } = useParams()
  const data = useDemoData()
  const showToast = useToast()
  const [editing, setEditing] = useState(false)
  const customer = selectCustomerSummaries(data).find((c) => c.id === customerId)
  const back = <Link to="/customers" className="text-sm font-semibold text-brand-600">Back to Customers</Link>

  if (!customer) return <EmptyState title="Customer not found" action={back} />

  const byDate = (a, b) => b.date.localeCompare(a.date)
  const bills = selectBills(data).filter((b) => b.customerId === customerId).sort(byDate)
  const payments = data.payments
    .map((p) => ({ ...p, billNumber: bills.find((b) => b.id === p.billId)?.number }))
    .filter((p) => p.billNumber)
    .sort(byDate)

  const save = (form) => {
    const saved = saveCustomer(demoStore.getData(), { ...form, id: customerId })
    if (saved.errors) return saved.errors
    demoStore.update(() => saved.data)
    showToast('Customer updated', 'success')
    setEditing(false)
  }

  return (
    <>
      {back}
      <PageHeader title={customer.name} subtitle={`${customer.mobile}${customer.address ? ` · ${customer.address}` : ''}`} actions={<Button variant="secondary" onClick={() => setEditing(true)}>Edit</Button>} />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        {[['Total billed', customer.totalPaise], ['Paid', customer.paidPaise], ['Outstanding', customer.duePaise]].map(([label, value]) => (
          <Card key={label}>
            <p className="text-sm text-slate-500">{label}</p>
            <p className="text-xl font-bold">{formatINR(value)}</p>
          </Card>
        ))}
      </div>
      <Card title="Bills" className="mb-4">
        {bills.length ? <Table columns={BILL_COLUMNS} rows={bills} caption="Bills" /> : <EmptyState title="No bills yet" />}
      </Card>
      <Card title="Payments">
        {payments.length ? <Table columns={PAYMENT_COLUMNS} rows={payments} caption="Payments" /> : <EmptyState title="No payments yet" />}
      </Card>
      <Modal open={editing} title="Edit Customer" onClose={() => setEditing(false)}>
        <CustomerForm initial={{ name: customer.name, mobile: customer.mobile, address: customer.address, billingAddress: customer.billingAddress ?? '', gstin: customer.gstin ?? '', stateCode: customer.stateCode ?? '' }} onSubmit={save} onCancel={() => setEditing(false)} />
      </Modal>
    </>
  )
}
