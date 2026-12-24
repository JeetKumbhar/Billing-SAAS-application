import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import Badge from '../components/Badge.jsx'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import Field from '../components/Field.jsx'
import Modal from '../components/Modal.jsx'
import PageHeader from '../components/PageHeader.jsx'
import Pagination from '../components/Pagination.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import Table from '../components/Table.jsx'
import { EmptyState } from '../components/states.jsx'
import { selectCustomerSummaries } from '../data/selectors.js'
import { useDemoData } from '../data/store.js'
import { searchCustomers } from '../features/customers/customers.js'
import ReminderModal from '../features/reminders/ReminderModal.jsx'
import RecordPaymentForm from '../features/payments/RecordPaymentForm.jsx'
import { paymentSummary } from '../features/payments/payments.js'
import { paginate } from '../features/products/catalog.js'
import { STATUS } from '../lib/billing.js'
import { formatDate } from '../lib/dates.js'
import { formatINR } from '../lib/money.js'

export default function Payments() {
  const data = useDemoData()
  const [params] = useSearchParams()
  const [filters, setFilters] = useState(() => ({ search: '', status: '', customerId: params.get('customer') ?? '' }))
  const [page, setPage] = useState(1)
  const [paying, setPaying] = useState(null)
  const [reminding, setReminding] = useState(null)
  const summary = paymentSummary(data)

  const all = selectCustomerSummaries(data).filter((c) => c.billCount > 0).sort((a, b) => b.duePaise - a.duePaise)
  const rows = searchCustomers(all, filters.search)
    .filter((c) => !filters.status || c.status === filters.status)
    .filter((c) => !filters.customerId || c.id === filters.customerId)
  const result = paginate(rows, page)
  const bind = (key) => ({
    value: filters[key],
    onChange: (event) => { setFilters({ ...filters, [key]: event.target.value }); setPage(1) },
  })

  const columns = [
    { key: 'name', header: 'Customer', render: (c) => <Link className="font-semibold text-brand-600" to={`/customers/${c.id}`}>{c.name}</Link> },
    { key: 'mobile', header: 'Mobile Number' },
    { key: 'billCount', header: 'Total Bills', align: 'right' },
    { key: 'total', header: 'Total Amount', align: 'right', render: (c) => formatINR(c.totalPaise) },
    { key: 'paid', header: 'Paid', align: 'right', render: (c) => formatINR(c.paidPaise) },
    { key: 'due', header: 'Due', align: 'right', render: (c) => formatINR(c.duePaise) },
    { key: 'status', header: 'Status', render: (c) => <StatusBadge status={c.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      render: (c) => (
        <span className="flex flex-col items-stretch gap-1">
          <Button size="sm" disabled={!c.duePaise} onClick={() => setPaying(c)}>Record Payment</Button>
          <Button size="sm" variant="secondary" disabled={!c.duePaise} onClick={() => setReminding(c)}>Payment Reminder</Button>
        </span>
      ),
    },
  ]

  const activity = [...data.reminders].reverse().slice(0, 10).map((r) => ({
    ...r,
    customer: data.customers.find((c) => c.id === r.customerId)?.name,
    bill: data.bills.find((b) => b.id === r.billId)?.number,
  }))
  const activityColumns = [
    { key: 'when', header: 'When', render: (r) => formatDate(r.createdAt.slice(0, 10)) },
    { key: 'customer', header: 'Customer' },
    { key: 'bill', header: 'Bill' },
    { key: 'amount', header: 'Due at the time', align: 'right', render: (r) => formatINR(r.amountPaise) },
    { key: 'state', header: 'State', render: (r) => `${r.state} (simulated)` },
  ]

  const invoiceEvents = [...(data.messageEvents ?? [])].reverse().slice(0, 10).map((e) => ({ ...e, customer: data.customers.find((c) => c.id === e.customerId)?.name }))
  const invoiceColumns = [
    { key: 'when', header: 'When', render: (e) => formatDate(e.createdAt.slice(0, 10)) },
    { key: 'customer', header: 'Customer' },
    { key: 'mobile', header: 'Mobile' },
    { key: 'doc', header: 'Document', render: (e) => <Link className="font-semibold text-brand-600" to={`/bills/${e.billId}`}>{e.documentName}</Link> },
    { key: 'state', header: 'State', render: (e) => <Badge tone="amber">{e.state}</Badge> },
  ]

  const cards = [
    ['Total Payments', formatINR(summary.collectedPaise)],
    ['Received This Month', formatINR(summary.monthPaise)],
    ['Outstanding', formatINR(summary.outstandingPaise)],
    ['Customers with Due', summary.customersWithDue],
  ]

  return (
    <>
      <PageHeader title="Payments" subtitle="Track collections and dues (demo figures)" />
      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(([label, value]) => (
          <Card key={label}>
            <p className="text-sm text-slate-500">{label}</p>
            <p className="text-xl font-bold">{value}</p>
          </Card>
        ))}
      </div>
      <Card>
        <div className="mb-3 grid gap-3 sm:grid-cols-3">
          <Field label="Search" type="search" placeholder="Name or mobile number" {...bind('search')} />
          <Field as="select" label="Status" {...bind('status')}>
            <option value="">All statuses</option>
            {Object.values(STATUS).map((s) => <option key={s}>{s}</option>)}
          </Field>
          <Field as="select" label="Customer" {...bind('customerId')}>
            <option value="">All customers</option>
            {all.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Field>
        </div>
        {result.total ? (
          <>
            <Table columns={columns} rows={result.rows} caption="Customer payments" />
            <Pagination {...result} onChange={setPage} />
          </>
        ) : (
          <EmptyState title="No customers found" message="Change the search or filters." />
        )}
      </Card>
      <Card title="Reminder activity (demo)" className="mt-4">
        {activity.length ? <Table columns={activityColumns} rows={activity} caption="Reminder activity" /> : <p className="text-sm text-slate-500">No reminders simulated yet. No real messages are ever sent in this demo.</p>}
      </Card>
      <Card title="Invoice delivery activity (demo)" className="mt-4">
        {invoiceEvents.length ? <Table columns={invoiceColumns} rows={invoiceEvents} caption="Invoice delivery activity" /> : <p className="text-sm text-slate-500">No invoice documents queued yet. Turn on automatic invoice delivery in Settings. Everything here is simulated.</p>}
      </Card>
      <Modal open={reminding !== null} title="Payment Reminder" onClose={() => setReminding(null)}>
        {reminding && <ReminderModal customer={reminding} onClose={() => setReminding(null)} />}
      </Modal>
      <Modal open={paying !== null} title="Record Payment" onClose={() => setPaying(null)}>
        {paying && <RecordPaymentForm customer={paying} onClose={() => setPaying(null)} />}
      </Modal>
    </>
  )
}
