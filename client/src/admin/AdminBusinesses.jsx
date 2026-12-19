import { useState } from 'react'
import { Link } from 'react-router'
import { LuPlus } from 'react-icons/lu'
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
import { BUSINESS_TONE } from './AdminDashboard.jsx'
import BusinessForm from './BusinessForm.jsx'
import StatusModal from './StatusModal.jsx'
import { adminStore, useAdminData } from './data/adminStore.js'
import { ACTION_LABELS, BUSINESS_STATUSES, SORTS, changeBusinessStatus, createBusiness, editBusiness, filterBusinesses, selectBusinessRows, statusAction } from './data/businesses.js'

const NO_FILTERS = { search: '', status: '', planId: '', sort: 'newest' }

export default function AdminBusinesses() {
  const data = useAdminData()
  const showToast = useToast()
  const [filters, setFilters] = useState(NO_FILTERS)
  const [page, setPage] = useState(1)
  const [dialog, setDialog] = useState(null) // { type: 'create' } | { type: 'edit', id } | { type: 'status', id, action }
  const rows = filterBusinesses(selectBusinessRows(data), filters)
  const result = paginate(rows, page)
  const target = dialog?.id && data.businesses.find((b) => b.id === dialog.id)
  const bind = (key) => ({ value: filters[key], onChange: (e) => { setFilters({ ...filters, [key]: e.target.value }); setPage(1) } })
  const close = () => setDialog(null)

  const apply = (result, message) => {
    if (result.errors) return result.errors
    adminStore.update(() => result.data)
    showToast(message, 'success')
    close()
  }
  const create = (form) => apply(createBusiness(adminStore.getData(), form), `Demo business ${form.name.trim()} created`)
  const edit = (form) => apply(editBusiness(adminStore.getData(), dialog.id, form), 'Business updated')
  const changeStatus = (reason) => apply(changeBusinessStatus(adminStore.getData(), dialog.id, dialog.action, reason), { activate: 'Business activated', suspend: 'Business suspended', reactivate: 'Business reactivated' }[dialog.action])

  const columns = [
    { key: 'id', header: 'Business ID' },
    { key: 'name', header: 'Business Name', render: (b) => <Link className="font-semibold text-brand-600" to={`/admin/businesses/${b.id}`}>{b.name}</Link> },
    { key: 'type', header: 'Type' },
    { key: 'ownerName', header: 'Primary Owner' },
    { key: 'email', header: 'Email', render: (b) => b.email || '-' },
    { key: 'phone', header: 'Phone' },
    { key: 'planName', header: 'Plan' },
    { key: 'registeredOn', header: 'Registered', render: (b) => formatDate(b.registeredOn) },
    { key: 'expiryDate', header: 'Expiry', render: (b) => (b.expiryDate ? formatDate(b.expiryDate) : '-') },
    { key: 'status', header: 'Status', render: (b) => <Badge tone={BUSINESS_TONE[b.status]}>{b.status}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      render: (b) => {
        const action = statusAction(b.status)
        return (
          <span className="flex gap-1">
            <Button size="sm" variant="secondary" aria-label={`Edit ${b.name}`} onClick={() => setDialog({ type: 'edit', id: b.id })}>Edit</Button>
            <Button size="sm" variant={action === 'suspend' ? 'danger' : 'primary'} aria-label={`${ACTION_LABELS[action]} ${b.name}`} onClick={() => setDialog({ type: 'status', id: b.id, action })}>{ACTION_LABELS[action]}</Button>
          </span>
        )
      },
    },
  ]

  return (
    <>
      <PageHeader title="Businesses" subtitle="Manage all businesses on the platform (demo data)" actions={<Button onClick={() => setDialog({ type: 'create' })}><LuPlus aria-hidden />Create Business</Button>} />
      <Card>
        <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Search" type="search" placeholder="Business, owner, email or phone" {...bind('search')} />
          <Field as="select" label="Status" {...bind('status')}><option value="">All statuses</option>{BUSINESS_STATUSES.map((s) => <option key={s}>{s}</option>)}</Field>
          <Field as="select" label="Plan" {...bind('planId')}><option value="">All plans</option>{data.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Field>
          <Field as="select" label="Sort by" {...bind('sort')}>{Object.entries(SORTS).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}</Field>
        </div>
        <div className="mb-3 flex items-center justify-between text-sm">
          <p role="status"><strong>{rows.length}</strong> {rows.length === 1 ? 'business' : 'businesses'}</p>
          <Button variant="ghost" size="sm" onClick={() => { setFilters(NO_FILTERS); setPage(1) }}>Clear filters</Button>
        </div>
        {result.total ? (
          <>
            <Table columns={columns} rows={result.rows} caption="Businesses" />
            <Pagination {...result} onChange={setPage} />
          </>
        ) : (
          <EmptyState title="No businesses found" message="Change the search or filters, or create a business." />
        )}
      </Card>

      <Modal open={dialog?.type === 'create'} title="Create Business" onClose={close}>
        {dialog?.type === 'create' && <BusinessForm onSubmit={create} onCancel={close} />}
      </Modal>
      <Modal open={dialog?.type === 'edit'} title="Edit Business" onClose={close}>
        {dialog?.type === 'edit' && target && <BusinessForm business={target} onSubmit={edit} onCancel={close} />}
      </Modal>
      <Modal open={dialog?.type === 'status'} title={dialog?.action ? `${ACTION_LABELS[dialog.action]} business` : ''} onClose={close}>
        {dialog?.type === 'status' && target && <StatusModal business={target} action={dialog.action} label={ACTION_LABELS[dialog.action]} onConfirm={changeStatus} onCancel={close} />}
      </Modal>
    </>
  )
}
