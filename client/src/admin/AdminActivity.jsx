import { useState } from 'react'
import { useSearchParams } from 'react-router'
import Badge from '../components/Badge.jsx'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import Field from '../components/Field.jsx'
import PageHeader from '../components/PageHeader.jsx'
import Pagination from '../components/Pagination.jsx'
import Table from '../components/Table.jsx'
import { EmptyState } from '../components/states.jsx'
import { formatDate } from '../lib/dates.js'
import { activityActions, filterActivity, selectActivityRows } from './data/activityLog.js'
import { useAdminData } from './data/adminStore.js'

const PAGE_SIZE = 10
const NO_FILTERS = { search: '', action: '', businessId: '', ownerId: '', from: '', to: '' }

export default function AdminActivity() {
  const data = useAdminData()
  const [params] = useSearchParams()
  const [filters, setFilters] = useState({ ...NO_FILTERS, businessId: params.get('business') ?? '' })
  const [page, setPage] = useState(1)
  const rows = filterActivity(selectActivityRows(data), filters)
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const current = Math.min(page, pages)
  const shown = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)
  const bind = (key) => ({ value: filters[key], onChange: (e) => { setFilters({ ...filters, [key]: e.target.value }); setPage(1) } })

  const columns = [
    { key: 'id', header: 'ID' },
    { key: 'at', header: 'When', render: (a) => <span className="whitespace-nowrap">{formatDate(a.day)}, {new Date(a.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span> },
    { key: 'action', header: 'Action', render: (a) => <Badge tone="blue">{a.action}</Badge> },
    { key: 'description', header: 'Description', render: (a) => <span className="block min-w-64 whitespace-normal">{a.description}</span> },
    { key: 'businessName', header: 'Business' },
    { key: 'ownerName', header: 'Owner' },
    { key: 'actor', header: 'By' },
  ]

  return (
    <>
      <PageHeader title="Activity" subtitle="Everything done in the admin console (demo data)" />
      <Card>
        <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Search" type="search" placeholder="Description, action, business or owner" className="lg:col-span-3" {...bind('search')} />
          <Field as="select" label="Action" {...bind('action')}><option value="">All actions</option>{activityActions(data).map((a) => <option key={a}>{a}</option>)}</Field>
          <Field as="select" label="Business" {...bind('businessId')}><option value="">All businesses</option>{data.businesses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Field>
          <Field as="select" label="Owner" {...bind('ownerId')}><option value="">All owners</option>{[...data.owners].sort((a, b) => a.name.localeCompare(b.name)).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Field>
          <Field label="From date" type="date" {...bind('from')} />
          <Field label="To date" type="date" {...bind('to')} />
        </div>
        <div className="mb-3 flex items-center justify-between text-sm">
          <p role="status"><strong>{rows.length}</strong> {rows.length === 1 ? 'entry' : 'entries'}</p>
          <Button variant="ghost" size="sm" onClick={() => { setFilters(NO_FILTERS); setPage(1) }}>Clear filters</Button>
        </div>
        {rows.length ? (
          <>
            <Table columns={columns} rows={shown} caption="Admin activity" />
            <Pagination page={current} pages={pages} total={rows.length} onChange={setPage} />
          </>
        ) : <EmptyState title="No activity found" message="Change the search or filters." />}
        <p className="mt-3 text-xs text-slate-500">The activity log is append-only. Entries can be filtered but never edited or deleted. A demo reset is the only way to clear it.</p>
      </Card>
    </>
  )
}
