import { useState } from 'react'
import { Link } from 'react-router'
import { LuHistory, LuPlus, LuTags } from 'react-icons/lu'
import Badge from '../components/Badge.jsx'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import Field from '../components/Field.jsx'
import Modal from '../components/Modal.jsx'
import PageHeader from '../components/PageHeader.jsx'
import Pagination from '../components/Pagination.jsx'
import Table from '../components/Table.jsx'
import { EmptyState } from '../components/states.jsx'
import { useDemoData } from '../data/store.js'
import CategoryManager from '../features/products/CategoryManager.jsx'
import ProductImage from '../features/products/ProductImage.jsx'
import ProductForm from '../features/products/ProductForm.jsx'
import StockForm from '../features/inventory/StockForm.jsx'
import { STATUS_TONE, formatQty, stockOf, stockStatus, stockSummary } from '../features/inventory/inventory.js'
import { filterProducts, paginate } from '../features/products/catalog.js'
import { formatINR } from '../lib/money.js'

export default function Products() {
  const { products, categories } = useDemoData()
  const [filters, setFilters] = useState({ search: '', categoryId: '', status: '', stock: '' })
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState(null) // 'new', a product, or null
  const [managing, setManaging] = useState(false)
  const [stocking, setStocking] = useState(null)
  const summary = stockSummary(products)

  // A deleted category must not stay selected as a filter.
  const categoryId = categories.some((c) => c.id === filters.categoryId) ? filters.categoryId : ''
  const result = paginate(filterProducts(products, { ...filters, categoryId }).filter((p) => !filters.stock || stockStatus(p) === filters.stock), page)
  const bind = (key) => ({
    value: filters[key],
    onChange: (event) => { setFilters({ ...filters, [key]: event.target.value }); setPage(1) },
  })

  const columns = [
    { key: 'name', header: 'Product', render: (p) => <span className="flex items-center gap-3"><ProductImage product={p} /><span><span className="block">{p.name}</span><span className="block text-xs text-slate-500">{p.gstRate == null ? 'GST not configured' : `GST ${p.gstRate}%`}</span></span></span> },
    {
      key: 'category',
      header: 'Category',
      render: (product) => {
        const category = categories.find((c) => c.id === product.categoryId)
        return <>{category?.name} {category && !category.active && <Badge tone="amber">Inactive</Badge>}</>
      },
    },
    { key: 'unit', header: 'Unit' },
    { key: 'rate', header: 'Rate', align: 'right', render: (p) => formatINR(p.ratePaise) },
    {
      key: 'stock',
      header: 'Stock',
      render: (p) => <span className="flex items-center gap-2"><span>{formatQty(stockOf(p))} {p.unit}</span><Badge tone={STATUS_TONE[stockStatus(p)]}>{stockStatus(p)}</Badge></span>,
    },
    { key: 'status', header: 'Status', render: (p) => <Badge tone={p.active ? 'green' : 'slate'}>{p.active ? 'Active' : 'Inactive'}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (p) => (
        <span className="inline-flex gap-2">
          <Button variant="secondary" size="sm" aria-label={`Update stock for ${p.name}`} onClick={() => setStocking(p)}>Stock</Button>
          <Button variant="secondary" size="sm" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p)}>Edit</Button>
        </span>
      ),
    },
  ]

  return (
    <>
      <PageHeader
        title="Products"
        subtitle="Manage products and categories"
        actions={
          <div className="flex gap-2">
            <Link to="/products/stock-history" className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"><LuHistory aria-hidden />Stock History</Link>
            <Button variant="secondary" onClick={() => setManaging(true)}><LuTags aria-hidden />Manage Categories</Button>
            <Button onClick={() => setEditing('new')}><LuPlus aria-hidden />Add Product</Button>
          </div>
        }
      />
      <Card>
        {(summary.low > 0 || summary.out > 0) && (
          <p className="mb-3 text-sm text-slate-600">Stock alerts: <span className="font-semibold text-amber-700">{summary.low} low</span>, <span className="font-semibold text-red-700">{summary.out} out of stock</span></p>
        )}
        <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Search" type="search" placeholder="Product name" {...bind('search')} />
          <Field as="select" label="Category" {...bind('categoryId')} value={categoryId}>
            <option value="">All categories</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Field>
          <Field as="select" label="Status" {...bind('status')}>
            <option value="">All</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Field>
          <Field as="select" label="Stock" {...bind('stock')}>
            <option value="">All</option>
            <option>In stock</option>
            <option>Low stock</option>
            <option>Out of stock</option>
          </Field>
        </div>
        {result.total ? (
          <>
            <Table columns={columns} rows={result.rows} caption="Products" />
            <Pagination {...result} onChange={setPage} />
          </>
        ) : (
          <EmptyState title="No products found" message="Change the search or filters, or add a product." />
        )}
      </Card>

      <Modal open={editing !== null} title={editing === 'new' ? 'Add Product' : 'Edit Product'} onClose={() => setEditing(null)}>
        <ProductForm product={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      </Modal>
      <Modal open={stocking !== null} title="Update Stock" onClose={() => setStocking(null)}>
        {stocking && <StockForm product={products.find((p) => p.id === stocking.id) ?? stocking} onClose={() => setStocking(null)} />}
      </Modal>
      <Modal open={managing} title="Manage Categories" onClose={() => setManaging(false)}>
        <CategoryManager />
      </Modal>
    </>
  )
}
