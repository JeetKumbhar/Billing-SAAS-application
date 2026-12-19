import { useState } from 'react'
import { Link } from 'react-router'
import Badge from '../components/Badge.jsx'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import Field from '../components/Field.jsx'
import Modal from '../components/Modal.jsx'
import PageHeader from '../components/PageHeader.jsx'
import Pagination from '../components/Pagination.jsx'
import Table from '../components/Table.jsx'
import { useToast } from '../components/toastContext.js'
import { EmptyState } from '../components/states.jsx'
import { paginate } from '../features/products/catalog.js'
import { formatDate } from '../lib/dates.js'
import { formatINR } from '../lib/money.js'
import { ExtendDialog, PlanDialog, StatusDialog } from './SubscriptionDialogs.jsx'
import { adminStore, useAdminData } from './data/adminStore.js'
import { SUB_STATUSES } from './data/adminSelectors.js'
import { SUB_ACTIONS, availableActions, changePlan, changeSubscriptionStatus, extendExpiry, filterSubscriptions, planCards, selectSubscriptionRows } from './data/subscriptions.js'

const SUB_TONE = { Active: 'green', Trial: 'blue', Expired: 'red', Suspended: 'amber' }
const NO_FILTERS = { search: '', status: '', planId: '' }

export default function AdminSubscriptions() {
  const data = useAdminData()
  const showToast = useToast()
  const [filters, setFilters] = useState(NO_FILTERS)
  const [page, setPage] = useState(1)
  const [dialog, setDialog] = useState(null) // { type: 'plan' | 'extend' | 'status', id, action }
  const rows = filterSubscriptions(selectSubscriptionRows(data), filters)
  const result = paginate(rows, page)
  const sub = dialog && selectSubscriptionRows(data).find((s) => s.id === dialog.id)
  const bind = (key) => ({ value: filters[key], onChange: (e) => { setFilters({ ...filters, [key]: e.target.value }); setPage(1) } })
  const close = () => setDialog(null)

  const apply = (outcome, message) => {
    if (outcome.errors) return outcome.errors
    adminStore.update(() => outcome.data)
    showToast(message, 'success')
    close()
  }
  const plan = (planId) => apply(changePlan(adminStore.getData(), dialog.id, planId), `Plan changed for ${sub.businessName}`)
  const extend = (months) => apply(extendExpiry(adminStore.getData(), dialog.id, months), `Expiry extended for ${sub.businessName}`)
  const status = (reason) => apply(changeSubscriptionStatus(adminStore.getData(), dialog.id, dialog.action, reason), `Subscription updated for ${sub.businessName}`)

  const columns = [
    { key: 'id', header: 'Subscription ID' },
    { key: 'businessName', header: 'Business', render: (s) => <Link className="font-semibold text-brand-600" to={`/admin/businesses/${s.businessId}`}>{s.businessName}</Link> },
    { key: 'ownerName', header: 'Owner' },
    { key: 'planName', header: 'Plan' },
    { key: 'startDate', header: 'Start', render: (s) => formatDate(s.startDate) },
    { key: 'expiryDate', header: 'Expiry', render: (s) => formatDate(s.expiryDate) },
    { key: 'daysLeft', header: 'Remaining', render: (s) => <span className={s.daysLeft <= 0 ? 'text-red-700' : s.daysLeft <= 14 ? 'text-amber-700' : ''}>{s.daysLeft > 0 ? `${s.daysLeft} days` : s.daysLeft === 0 ? 'Today' : `Expired ${-s.daysLeft}d ago`}</span> },
    { key: 'status', header: 'Subscription', render: (s) => <Badge tone={SUB_TONE[s.status]}>{s.status}</Badge> },
    { key: 'businessStatus', header: 'Business', render: (s) => <span className="text-slate-600">{s.businessStatus}</span> },
    {
      key: 'actions',
      header: 'Actions',
      render: (s) => (
        <span className="flex gap-1">
          <Button size="sm" variant="secondary" aria-label={`Change plan for ${s.businessName}`} onClick={() => setDialog({ type: 'plan', id: s.id })}>Plan</Button>
          <Button size="sm" variant="secondary" aria-label={`Extend expiry for ${s.businessName}`} onClick={() => setDialog({ type: 'extend', id: s.id })}>Extend</Button>
          {availableActions(s.status).map((key) => (
            <Button key={key} size="sm" variant={key === 'activate' ? 'primary' : 'danger'} aria-label={`${SUB_ACTIONS[key].label} subscription for ${s.businessName}`} onClick={() => setDialog({ type: 'status', id: s.id, action: key })}>{SUB_ACTIONS[key].label}</Button>
          ))}
        </span>
      ),
    },
  ]

  return (
    <>
      <PageHeader title="Subscriptions" subtitle="Plans and business subscriptions (demo data, no real payments)" />
      <div className="mb-4 grid gap-4 md:grid-cols-3" aria-label="Plans">
        {planCards(data).map((p) => (
          <Card key={p.id} title={p.name} actions={<span className="flex gap-1"><Badge tone={p.active ? 'green' : 'red'}>{p.active ? 'Active' : 'Inactive'}</Badge><Badge tone="slate">{p.businessCount} {p.businessCount === 1 ? 'business' : 'businesses'}</Badge></span>}>
            <p className="text-2xl font-bold">{formatINR(p.monthlyPaise)}<span className="text-sm font-normal text-slate-500"> / month</span></p>
            <p className="text-xs text-slate-500">or {formatINR(p.annualPaise)} per year</p>
            <ul className="mt-3 space-y-1 text-sm">
              <li>Up to <strong>{p.productLimit}</strong> products</li>
              <li><strong>{p.staffLimit}</strong> staff {p.staffLimit === 1 ? 'account' : 'accounts'}</li>
              <li><strong>{p.storageMb >= 1024 ? `${p.storageMb / 1024} GB` : `${p.storageMb} MB`}</strong> storage</li>
            </ul>
            <ul className="mt-3 list-disc space-y-0.5 pl-5 text-xs text-slate-600">{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
          </Card>
        ))}
      </div>
      <Card title="Business subscriptions">
        <div className="mb-3 grid gap-3 sm:grid-cols-3">
          <Field label="Search" type="search" placeholder="Business or subscription ID" {...bind('search')} />
          <Field as="select" label="Status" {...bind('status')}><option value="">All statuses</option>{SUB_STATUSES.map((s) => <option key={s}>{s}</option>)}</Field>
          <Field as="select" label="Plan" {...bind('planId')}><option value="">All plans</option>{data.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Field>
        </div>
        <div className="mb-3 flex items-center justify-between text-sm">
          <p role="status"><strong>{rows.length}</strong> {rows.length === 1 ? 'subscription' : 'subscriptions'}</p>
          <Button variant="ghost" size="sm" onClick={() => { setFilters(NO_FILTERS); setPage(1) }}>Clear filters</Button>
        </div>
        {result.total ? (
          <>
            <Table columns={columns} rows={result.rows} caption="Subscriptions" />
            <Pagination {...result} onChange={setPage} />
          </>
        ) : <EmptyState title="No subscriptions found" message="Change the search or filters." />}
        <p className="mt-3 text-xs text-slate-500">Subscription status and business status are independent. Sorted by expiry date, soonest first.</p>
      </Card>

      <Modal open={dialog?.type === 'plan'} title="Change plan" onClose={close}>{dialog?.type === 'plan' && sub && <PlanDialog data={data} sub={sub} onSubmit={plan} onCancel={close} />}</Modal>
      <Modal open={dialog?.type === 'extend'} title="Extend expiry" onClose={close}>{dialog?.type === 'extend' && sub && <ExtendDialog sub={sub} onSubmit={extend} onCancel={close} />}</Modal>
      <Modal open={dialog?.type === 'status'} title={dialog?.action ? `${SUB_ACTIONS[dialog.action].label} subscription` : ''} onClose={close}>{dialog?.type === 'status' && sub && <StatusDialog sub={sub} action={dialog.action} onSubmit={status} onCancel={close} />}</Modal>
    </>
  )
}
