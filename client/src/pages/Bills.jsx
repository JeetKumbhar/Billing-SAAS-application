import { useState } from 'react'
import { Link } from 'react-router'
import { LuPlus } from 'react-icons/lu'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import Field from '../components/Field.jsx'
import PageHeader from '../components/PageHeader.jsx'
import Pagination from '../components/Pagination.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import Table from '../components/Table.jsx'
import { EmptyState } from '../components/states.jsx'
import { selectBills } from '../data/selectors.js'
import { useDemoData } from '../data/store.js'
import { filterBills } from '../features/bills/filterBills.js'
import { PERIODS } from '../features/dashboard/summary.js'
import { paginate } from '../features/products/catalog.js'
import { STATUS } from '../lib/billing.js'
import { formatDate } from '../lib/dates.js'
import { formatINR } from '../lib/money.js'

const LINK = 'font-semibold text-brand-600'
const NO_FILTERS = { search: '', status: '', customerId: '', period: 'all' }

const COLUMNS = [
  { key: 'number', header: 'Bill No.', render: (b) => <Link className={LINK} to={`/bills/${b.id}`}>{b.number}</Link> },
  { key: 'customer', header: 'Customer', render: (b) => <Link className="hover:underline" to={`/customers/${b.customerId}`}>{b.customer?.name}</Link> },
  { key: 'date', header: 'Date', render: (b) => formatDate(b.date) },
  { key: 'total', header: 'Total', align: 'right', render: (b) => formatINR(b.totalPaise) },
  { key: 'paid', header: 'Paid', align: 'right', render: (b) => formatINR(b.paidPaise) },
  { key: 'due', header: 'Due', align: 'right', render: (b) => formatINR(b.duePaise) },
  { key: 'status', header: 'Status', render: (b) => <StatusBadge status={b.status} /> },
  {
    key: 'actions',
    header: 'Actions',
    render: (b) => (
      <span className="flex gap-3">
        <Link className={LINK} to={`/bills/${b.id}`} aria-label={`View or print ${b.number}`}>View / Print</Link>
        {b.duePaise > 0 && <Link className={LINK} to={`/payments?customer=${b.customerId}`}>Payments</Link>}
      </span>
    ),
  },
]

export default function Bills() {
  const data = useDemoData()
  const [filters, setFilters] = useState(NO_FILTERS)
  const [page, setPage] = useState(1)
  const rows = filterBills(selectBills(data), filters)
  const result = paginate(rows, page)
  const sum = (key) => rows.reduce((total, row) => total + row[key], 0)
  const bind = (key) => ({
    value: filters[key],
    onChange: (event) => { setFilters({ ...filters, [key]: event.target.value }); setPage(1) },
  })

  return (
    <>
      <PageHeader
        title="Bills"
        subtitle="View and manage bills"
        actions={<Link to="/billing/new" className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"><LuPlus aria-hidden />Create New Bill</Link>}
      />
      <Card>
        <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Search" type="search" placeholder="Bill no., name or mobile" {...bind('search')} />
          <Field as="select" label="Period" {...bind('period')}>
            {PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </Field>
          <Field as="select" label="Customer" {...bind('customerId')}>
            <option value="">All customers</option>
            {data.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Field>
          <Field as="select" label="Status" {...bind('status')}>
            <option value="">All statuses</option>
            {Object.values(STATUS).map((s) => <option key={s}>{s}</option>)}
          </Field>
        </div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
          <p role="status">
            <strong>{rows.length}</strong> {rows.length === 1 ? 'bill' : 'bills'} · Total <strong>{formatINR(sum('totalPaise'))}</strong> · Due <strong>{formatINR(sum('duePaise'))}</strong>
          </p>
          <Button variant="ghost" size="sm" onClick={() => { setFilters(NO_FILTERS); setPage(1) }}>Clear filters</Button>
        </div>
        {result.total ? (
          <>
            <Table columns={COLUMNS} rows={result.rows} caption="Bills" />
            <Pagination {...result} onChange={setPage} />
          </>
        ) : (
          <EmptyState title="No bills found" message="Change the search or filters." />
        )}
      </Card>
    </>
  )
}
