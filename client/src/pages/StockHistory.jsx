import { useState } from 'react'
import { Link } from 'react-router'
import Badge from '../components/Badge.jsx'
import Card from '../components/Card.jsx'
import Field from '../components/Field.jsx'
import PageHeader from '../components/PageHeader.jsx'
import Pagination from '../components/Pagination.jsx'
import Table from '../components/Table.jsx'
import { EmptyState } from '../components/states.jsx'
import { useDemoData } from '../data/store.js'
import { MOVEMENT_TYPES, filterMovements, formatQty } from '../features/inventory/inventory.js'
import { paginate } from '../features/products/catalog.js'

const TONES = { 'Opening balance': 'slate', 'Stock in': 'green', Adjustment: 'amber', Sale: 'blue' }
const when = (iso) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export default function StockHistory() {
  const { products, stockMovements = [] } = useDemoData()
  const [filters, setFilters] = useState({ productId: '', type: '' })
  const [page, setPage] = useState(1)
  const bind = (key) => ({ value: filters[key], onChange: (event) => { setFilters({ ...filters, [key]: event.target.value }); setPage(1) } })
  const result = paginate(filterMovements(stockMovements, filters), page, 10)

  const columns = [
    { key: 'at', header: 'Date and time', render: (m) => when(m.at) },
    { key: 'productName', header: 'Product' },
    { key: 'type', header: 'Type', render: (m) => <Badge tone={TONES[m.type]}>{m.type}</Badge> },
    { key: 'change', header: 'Change', align: 'right', render: (m) => <span className={m.qtyDelta < 0 ? 'text-red-700' : 'text-green-700'}>{m.qtyDelta > 0 ? '+' : ''}{formatQty(m.qtyDelta)} {m.unit}</span> },
    { key: 'balance', header: 'Before → after', align: 'right', render: (m) => `${formatQty(m.before)} → ${formatQty(m.after)}` },
    { key: 'reference', header: 'Bill', render: (m) => (m.billId ? <Link className="font-semibold text-brand-600" to={`/bills/${m.billId}`}>{m.reference}</Link> : '—') },
    { key: 'reason', header: 'Reason' },
    { key: 'actor', header: 'By', render: (m) => (m.type === 'Sale' ? 'Billing' : m.actor) },
  ]

  return (
    <>
      <PageHeader title="Stock History" subtitle="Every opening balance, stock-in, adjustment and sale (demo data)" actions={<Link to="/products" className="text-sm font-semibold text-brand-600">Back to Products</Link>} />
      <Card>
        <div className="mb-3 grid gap-3 sm:grid-cols-2">
          <Field as="select" label="Product" {...bind('productId')}>
            <option value="">All products</option>
            {[...products].sort((a, b) => a.name.localeCompare(b.name)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Field>
          <Field as="select" label="Type" {...bind('type')}>
            <option value="">All types</option>
            {MOVEMENT_TYPES.map((t) => <option key={t}>{t}</option>)}
          </Field>
        </div>
        {result.total ? (
          <>
            <Table columns={columns} rows={result.rows} caption="Stock movements" />
            <Pagination {...result} onChange={setPage} />
          </>
        ) : (
          <EmptyState title="No stock movements" message="Change the filters." />
        )}
      </Card>
    </>
  )
}
