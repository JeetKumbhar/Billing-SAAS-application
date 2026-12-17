import { useState } from 'react'
import { Link } from 'react-router'
import { LuClock, LuFilePlus, LuIndianRupee, LuPackage, LuUsers, LuWallet } from 'react-icons/lu'
import Card from '../components/Card.jsx'
import Field from '../components/Field.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import Table from '../components/Table.jsx'
import { EmptyState } from '../components/states.jsx'
import { useDemoData } from '../data/store.js'
import { PERIODS, selectDashboard } from '../features/dashboard/summary.js'
import { formatDate } from '../lib/dates.js'
import { formatINR } from '../lib/money.js'

const SHORTCUTS = [
  { to: '/billing/new', label: 'Create New Bill', icon: LuFilePlus, primary: true },
  { to: '/products', label: 'Products', icon: LuPackage },
  { to: '/customers', label: 'Customers', icon: LuUsers },
  { to: '/payments', label: 'Payments', icon: LuWallet },
]

const COLUMNS = [
  { key: 'number', header: 'Bill No.', render: (bill) => <Link className="font-semibold text-brand-600" to={`/bills/${bill.id}`}>{bill.number}</Link> },
  { key: 'date', header: 'Date', render: (bill) => formatDate(bill.date) },
  { key: 'customer', header: 'Customer', render: (bill) => bill.customer?.name },
  { key: 'total', header: 'Total', align: 'right', render: (bill) => formatINR(bill.totalPaise) },
  { key: 'due', header: 'Due', align: 'right', render: (bill) => formatINR(bill.duePaise) },
  { key: 'status', header: 'Status', render: (bill) => <StatusBadge status={bill.status} /> },
]

function Stat({ icon: Icon, label, value, note, tone }) {
  return (
    <Card>
      <div className="flex items-center gap-3">
        <span className={`rounded-lg p-2.5 ${tone}`}><Icon className="size-5" aria-hidden /></span>
        <div>
          <p className="text-sm text-slate-500">{label}</p>
          <p className="text-xl font-bold">{value}</p>
          <p className="text-xs text-slate-500">{note}</p>
        </div>
      </div>
    </Card>
  )
}

export default function Dashboard() {
  const data = useDemoData()
  const [period, setPeriod] = useState('30d')
  const summary = selectDashboard(data, period)
  const periodLabel = PERIODS.find((option) => option.value === period).label

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="Demo figures from sample data"
        actions={
          <Field as="select" label="Period" value={period} onChange={(event) => setPeriod(event.target.value)} className="w-44">
            {PERIODS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </Field>
        }
      />

      <nav aria-label="Shortcuts" className="mb-4 flex flex-wrap gap-2">
        {SHORTCUTS.map(({ to, label, icon: Icon, primary }) => (
          <Link
            key={to}
            to={to}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold ${
              primary ? 'bg-brand-600 text-white hover:bg-brand-700' : 'border border-slate-300 bg-white hover:bg-slate-50'
            }`}
          >
            <Icon aria-hidden />
            {label}
          </Link>
        ))}
      </nav>

      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={LuIndianRupee} tone="bg-brand-100 text-brand-700" label="Total Sales" value={formatINR(summary.salesPaise)} note={`${summary.billCount} bills · ${periodLabel}`} />
        <Stat icon={LuWallet} tone="bg-green-100 text-green-800" label="Received" value={formatINR(summary.receivedPaise)} note={periodLabel} />
        <Stat icon={LuClock} tone="bg-amber-100 text-amber-800" label="Outstanding" value={formatINR(summary.outstandingPaise)} note={`${summary.customersWithDue} customers · as of today`} />
        <Stat icon={LuUsers} tone="bg-slate-100 text-slate-700" label="Customers" value={summary.customerCount} note="Total" />
      </div>

      <Card title="Recent Bills" actions={<Link to="/bills" className="text-sm font-semibold text-brand-600">View all</Link>}>
        {summary.recentBills.length ? (
          <Table columns={COLUMNS} rows={summary.recentBills} caption="Recent bills" />
        ) : (
          <EmptyState title="No bills in this period" message="Choose a longer period or create a new bill." />
        )}
      </Card>
    </>
  )
}
