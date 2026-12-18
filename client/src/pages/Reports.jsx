import { useState } from 'react'
import Card from '../components/Card.jsx'
import Field from '../components/Field.jsx'
import PageHeader from '../components/PageHeader.jsx'
import Table from '../components/Table.jsx'
import { useDemoData } from '../data/store.js'
import { PERIODS } from '../features/dashboard/summary.js'
import { selectReport } from '../features/reports/reports.js'
import { toISODate } from '../lib/dates.js'
import { formatINR } from '../lib/money.js'

const TABS = ['Sales', 'Payments', 'Customers']
const money = (key) => (row) => formatINR(row[key])
const BREAKDOWN = (header) => [
  { key: 'name', header },
  { key: 'paise', header: 'Amount', align: 'right', render: money('paise') },
]

export default function Reports() {
  const data = useDemoData()
  const [tab, setTab] = useState('Sales')
  const [period, setPeriod] = useState('30d')
  const [custom, setCustom] = useState({ from: '', to: toISODate(new Date()) })
  const today = new Date()
  const range = period === 'custom'
    ? custom
    : { from: PERIODS.find((p) => p.value === period).from(today), to: toISODate(today) }
  const invalid = range.from && range.to && range.from > range.to
  const report = selectReport(data, invalid ? { from: '9999', to: '' } : range)

  const stats = {
    Sales: [['Total Sales', report.salesPaise], ['Bills', report.billCount, true]],
    Payments: [['Received', report.receivedPaise], ['Outstanding now', report.outstandingPaise]],
    Customers: [['Billed', report.salesPaise], ['Outstanding now', report.outstandingPaise]],
  }[tab]

  const customerColumns = [
    { key: 'name', header: 'Customer' },
    { key: 'billCount', header: 'Bills', align: 'right' },
    { key: 'billed', header: 'Billed', align: 'right', render: money('billedPaise') },
    { key: 'received', header: 'Received', align: 'right', render: money('receivedPaise') },
    { key: 'due', header: 'Due now', align: 'right', render: money('duePaise') },
  ]

  return (
    <>
      <PageHeader title="Reports" subtitle="Business summaries from demo data" />
      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field as="select" label="Period" value={period} onChange={(e) => setPeriod(e.target.value)}>
            {PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            <option value="custom">Custom range</option>
          </Field>
          {period === 'custom' && (
            <>
              <Field label="From" type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
              <Field label="To" type="date" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} error={invalid ? 'To must not be before From.' : undefined} />
            </>
          )}
        </div>
      </Card>

      <div role="tablist" aria-label="Reports" className="mb-4 flex gap-2">
        {TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === t ? 'bg-brand-600 text-white' : 'bg-white text-slate-700'}`}>{t}</button>
        ))}
      </div>

      <div className="mb-4 grid gap-4 sm:grid-cols-2">
        {stats.map(([label, value, plain]) => (
          <Card key={label}><p className="text-sm text-slate-500">{label}</p><p className="text-xl font-bold">{plain ? value : formatINR(value)}</p></Card>
        ))}
      </div>

      {tab === 'Sales' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Sales by category"><Table columns={BREAKDOWN('Category')} rows={report.byCategory} rowKey="name" caption="Sales by category" /></Card>
          <Card title="Top products"><Table columns={BREAKDOWN('Product')} rows={report.byProduct} rowKey="name" caption="Top products" /></Card>
        </div>
      )}
      {tab === 'Payments' && <Card title="Received by method"><Table columns={BREAKDOWN('Method')} rows={report.byMethod} rowKey="name" caption="Received by method" /></Card>}
      {tab === 'Customers' && <Card title="By customer"><Table columns={customerColumns} rows={report.customers} caption="Customer report" /></Card>}
      <p className="mt-3 text-xs text-slate-500">Sales and payments follow the period. "Due now" and "Outstanding now" are today's balances on all bills.</p>
    </>
  )
}
