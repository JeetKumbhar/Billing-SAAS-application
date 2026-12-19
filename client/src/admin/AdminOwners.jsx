import { useState } from 'react'
import { Link } from 'react-router'
import Badge from '../components/Badge.jsx'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import Field from '../components/Field.jsx'
import Modal from '../components/Modal.jsx'
import PageHeader from '../components/PageHeader.jsx'
import Pagination from '../components/Pagination.jsx'
import Table from '../components/Table.jsx'
import { useToast } from '../components/toastContext.js'
import { EmptyState } from '../components/states.jsx'
import { paginate } from '../features/products/catalog.js'
import { formatDate } from '../lib/dates.js'
import { OwnerDetails } from './OwnerForms.jsx'
import { OwnerEditForm, TransferForm } from './OwnerForms.jsx'
import { adminStore, useAdminData } from './data/adminStore.js'
import { OWNER_ROLES, OWNER_STATUSES, editOwner, filterOwners, selectOwnerRows, setOwnerStatus, transferOwnership } from './data/owners.js'

const NO_FILTERS = { search: '', status: '', role: '' }

export default function AdminOwners() {
  const data = useAdminData()
  const showToast = useToast()
  const [filters, setFilters] = useState(NO_FILTERS)
  const [page, setPage] = useState(1)
  const [dialog, setDialog] = useState(null) // { type: 'edit' | 'transfer' | 'status', id }
  const rows = filterOwners(selectOwnerRows(data), filters)
  const result = paginate(rows, page)
  const owner = dialog && data.owners.find((o) => o.id === dialog.id)
  const business = owner && data.businesses.find((b) => b.id === owner.businessId)
  const bind = (key) => ({ value: filters[key], onChange: (e) => { setFilters({ ...filters, [key]: e.target.value }); setPage(1) } })
  const close = () => setDialog(null)

  const apply = (outcome, message) => {
    if (outcome.errors) return outcome.errors
    adminStore.update(() => outcome.data)
    showToast(message, 'success')
    close()
  }
  const edit = (form) => apply(editOwner(adminStore.getData(), owner.id, form), 'Owner updated')
  const transfer = (form) => apply(transferOwnership(adminStore.getData(), owner.businessId, form), `Ownership of ${business.name} transferred`)
  const toggle = () => {
    const status = owner.status === 'Active' ? 'Disabled' : 'Active'
    const outcome = apply(setOwnerStatus(adminStore.getData(), owner.id, status), `Owner ${status === 'Active' ? 'enabled' : 'disabled'}`)
    if (outcome) { showToast(outcome.status, 'error'); close() }
  }

  const columns = [
    { key: 'id', header: 'Owner ID' },
    { key: 'name', header: 'Owner Name', render: (o) => <span className="font-semibold">{o.name}</span> },
    { key: 'email', header: 'Email' },
    { key: 'mobile', header: 'Mobile' },
    { key: 'businessName', header: 'Business', render: (o) => <Link className="text-brand-600" to={`/admin/businesses/${o.businessId}`}>{o.businessName}</Link> },
    { key: 'role', header: 'Role', render: (o) => <Badge tone={o.role === 'Primary' ? 'blue' : 'slate'}>{o.role}</Badge> },
    { key: 'status', header: 'Status', render: (o) => <Badge tone={o.status === 'Active' ? 'green' : 'red'}>{o.status}</Badge> },
    { key: 'createdOn', header: 'Created', render: (o) => formatDate(o.createdOn) },
    {
      key: 'actions',
      header: 'Actions',
      render: (o) => (
        <span className="flex gap-1">
          <Button size="sm" variant="ghost" aria-label={`View ${o.name}`} onClick={() => setDialog({ type: 'view', id: o.id })}>View</Button>
          <Button size="sm" variant="secondary" aria-label={`Edit ${o.name}`} onClick={() => setDialog({ type: 'edit', id: o.id })}>Edit</Button>
          {o.role === 'Primary' && <Button size="sm" variant="secondary" aria-label={`Transfer ownership of ${o.businessName}`} onClick={() => setDialog({ type: 'transfer', id: o.id })}>Transfer</Button>}
          <Button size="sm" variant={o.status === 'Active' ? 'danger' : 'primary'} aria-label={`${o.status === 'Active' ? 'Disable' : 'Enable'} ${o.name}`} onClick={() => setDialog({ type: 'status', id: o.id })}>{o.status === 'Active' ? 'Disable' : 'Enable'}</Button>
        </span>
      ),
    },
  ]

  return (
    <>
      <PageHeader title="Owners" subtitle="Business owners across the platform (demo data)" />
      <Card>
        <div className="mb-3 grid gap-3 sm:grid-cols-3">
          <Field label="Search" type="search" placeholder="Name, email, mobile or business" {...bind('search')} />
          <Field as="select" label="Status" {...bind('status')}><option value="">All statuses</option>{OWNER_STATUSES.map((s) => <option key={s}>{s}</option>)}</Field>
          <Field as="select" label="Role" {...bind('role')}><option value="">All roles</option>{OWNER_ROLES.map((s) => <option key={s}>{s}</option>)}</Field>
        </div>
        <div className="mb-3 flex items-center justify-between text-sm">
          <p role="status"><strong>{rows.length}</strong> {rows.length === 1 ? 'owner' : 'owners'}</p>
          <Button variant="ghost" size="sm" onClick={() => { setFilters(NO_FILTERS); setPage(1) }}>Clear filters</Button>
        </div>
        {result.total ? (
          <>
            <Table columns={columns} rows={result.rows} caption="Owners" />
            <Pagination {...result} onChange={setPage} />
          </>
        ) : <EmptyState title="No owners found" message="Change the search or filters." />}
        <p className="mt-3 text-xs text-slate-500">Each business has exactly one primary owner. New owners are added through Create Business or Transfer Ownership.</p>
      </Card>

      <Modal open={dialog?.type === 'view'} title="Owner details" onClose={close}>
        {dialog?.type === 'view' && owner && <OwnerDetails owner={owner} business={business} activity={data.activity.filter((a) => a.ownerId === owner.id).sort((a, b) => b.at.localeCompare(a.at))} primary={business?.ownerId === owner.id} onClose={close} />}
      </Modal>
      <Modal open={dialog?.type === 'edit'} title="Edit Owner" onClose={close}>
        {dialog?.type === 'edit' && owner && <OwnerEditForm owner={owner} onSubmit={edit} onCancel={close} />}
      </Modal>
      <Modal open={dialog?.type === 'transfer'} title="Transfer Ownership" onClose={close}>
        {dialog?.type === 'transfer' && owner && <TransferForm business={business} owners={data.owners} onSubmit={transfer} onCancel={close} />}
      </Modal>
      <ConfirmDialog
        open={dialog?.type === 'status' && Boolean(owner)}
        title={owner?.status === 'Active' ? 'Disable owner' : 'Enable owner'}
        message={owner ? (owner.status === 'Active' ? `Disable ${owner.name}? The owner account is marked disabled. Business data is not changed.` : `Enable ${owner.name}? The owner account becomes active again.`) : ''}
        confirmLabel={owner?.status === 'Active' ? 'Disable' : 'Enable'}
        danger={owner?.status === 'Active'}
        onConfirm={toggle}
        onCancel={close}
      />
    </>
  )
}
