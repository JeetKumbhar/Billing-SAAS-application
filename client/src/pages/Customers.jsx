import { useState } from 'react'
import { Link } from 'react-router'
import { LuPlus } from 'react-icons/lu'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import Field from '../components/Field.jsx'
import Modal from '../components/Modal.jsx'
import PageHeader from '../components/PageHeader.jsx'
import Pagination from '../components/Pagination.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import Table from '../components/Table.jsx'
import { useToast } from '../components/toastContext.js'
import { EmptyState } from '../components/states.jsx'
import { selectCustomerSummaries } from '../data/selectors.js'
import { demoStore, useDemoData } from '../data/store.js'
import CustomerForm from '../features/customers/CustomerForm.jsx'
import { saveCustomer, searchCustomers } from '../features/customers/customers.js'
import { paginate } from '../features/products/catalog.js'
import { formatINR } from '../lib/money.js'

// Payment actions deliberately live on the Payments page, not here.
const COLUMNS = [
  { key: 'name', header: 'Customer', render: (c) => <Link className="font-semibold text-brand-600" to={`/customers/${c.id}`}>{c.name}</Link> },
  { key: 'mobile', header: 'Mobile Number' },
  { key: 'billCount', header: 'Total Bills', align: 'right' },
  { key: 'total', header: 'Total Spent', align: 'right', render: (c) => formatINR(c.totalPaise) },
  { key: 'due', header: 'Outstanding', align: 'right', render: (c) => formatINR(c.duePaise) },
  { key: 'status', header: 'Status', render: (c) => (c.billCount ? <StatusBadge status={c.status} /> : 'No bills') },
]

export default function Customers() {
  const data = useDemoData()
  const showToast = useToast()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [adding, setAdding] = useState(false)
  const summaries = selectCustomerSummaries(data).sort((a, b) => a.name.localeCompare(b.name))
  const result = paginate(searchCustomers(summaries, search), page)

  const add = (form) => {
    const saved = saveCustomer(demoStore.getData(), form)
    if (saved.errors) return saved.errors
    demoStore.update(() => saved.data)
    showToast('Customer added', 'success')
    setAdding(false)
  }

  return (
    <>
      <PageHeader title="Customers" subtitle="Manage your customers" actions={<Button onClick={() => setAdding(true)}><LuPlus aria-hidden />Add Customer</Button>} />
      <Card>
        <Field label="Search" type="search" placeholder="Name or mobile number" className="mb-3 max-w-md" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
        {result.total ? (
          <>
            <Table columns={COLUMNS} rows={result.rows} caption="Customers" />
            <Pagination {...result} onChange={setPage} />
          </>
        ) : (
          <EmptyState title="No Customer Found" action={<Button onClick={() => setAdding(true)}>Create New Customer</Button>} />
        )}
      </Card>
      <Modal open={adding} title="Add Customer" onClose={() => setAdding(false)}>
        <CustomerForm onSubmit={add} onCancel={() => setAdding(false)} />
      </Modal>
    </>
  )
}
