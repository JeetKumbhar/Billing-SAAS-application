import { useState } from 'react'
import { LuPlus, LuStar } from 'react-icons/lu'
import Button from '../../components/Button.jsx'
import Field from '../../components/Field.jsx'
import { EmptyState } from '../../components/states.jsx'
import { useDemoData } from '../../data/store.js'
import { formatINR } from '../../lib/money.js'
import { STATUS_TONE, formatQty, stockOf, stockStatus } from '../inventory/inventory.js'
import Badge from '../../components/Badge.jsx'
import ProductImage from '../products/ProductImage.jsx'
import { WINDOW_DAYS, frequentlySold, sellableProducts } from './frequentlySold.js'

function ProductGrid({ products, onAdd }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
      {products.map((product) => (
        <li key={product.id} className="flex flex-col rounded-lg border border-slate-200 p-3">
          <div className="mb-2"><ProductImage product={product} size="card" /></div>
          <p className="text-sm font-semibold">{product.name}</p>
          <p className="text-sm text-slate-500">{formatINR(product.ratePaise)} / {product.unit}</p>
          <p className="mb-2 mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-600">
            {stockStatus(product) === 'Out of stock' ? <Badge tone="red">Out of stock</Badge> : (
              <>
                <span>{stockStatus(product) === 'Low stock' ? `Only ${formatQty(stockOf(product))} ${product.unit} left` : `${formatQty(stockOf(product))} ${product.unit} in stock`}</span>
                {stockStatus(product) === 'Low stock' && <Badge tone={STATUS_TONE['Low stock']}>Low stock</Badge>}
              </>
            )}
          </p>
          <Button size="sm" className="mt-auto" aria-label={`Add ${product.name}`} disabled={stockStatus(product) === 'Out of stock'} onClick={() => onAdd(product)}>
            <LuPlus aria-hidden />Add
          </Button>
        </li>
      ))}
    </ul>
  )
}

export default function Catalogue({ onAdd }) {
  const data = useDemoData()
  const [tab, setTab] = useState('')
  const [search, setSearch] = useState('')
  const products = sellableProducts(data)
  const categories = data.categories.filter((c) => c.active)
  const current = categories.some((c) => c.id === tab) ? tab : ''
  const term = search.trim().toLowerCase()

  const frequent = current || term ? [] : frequentlySold(data)
  const frequentIds = new Set(frequent.map((p) => p.id))
  const listed = products
    .filter((p) => !current || p.categoryId === current)
    .filter((p) => !term || p.name.toLowerCase().includes(term))
    .filter((p) => !frequentIds.has(p.id))

  const tabs = [{ id: '', name: 'All Products', count: products.length }, ...categories.map((c) => ({ ...c, count: products.filter((p) => p.categoryId === c.id).length }))]

  return (
    <div>
      <div role="tablist" aria-label="Product categories" className="mb-3 flex gap-2 overflow-x-auto pb-1">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={current === t.id} onClick={() => setTab(t.id)}
            className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold ${current === t.id ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-700'}`}>
            {t.name} ({t.count})
          </button>
        ))}
      </div>
      <Field label="Search products" type="search" className="mb-3" value={search} onChange={(e) => setSearch(e.target.value)} />
      {frequent.length > 0 && (
        <section className="mb-4">
          <h3 className="mb-2 flex items-center gap-2 font-semibold"><LuStar className="text-amber-500" aria-hidden />Frequently Sold</h3>
          <p className="mb-2 text-xs text-slate-500">From demo bills of the last {WINDOW_DAYS} days</p>
          <ProductGrid products={frequent} onAdd={onAdd} />
          {listed.length > 0 && <h3 className="mt-4 font-semibold">Other products</h3>}
        </section>
      )}
      {listed.length > 0 && <ProductGrid products={listed} onAdd={onAdd} />}
      {!listed.length && !frequent.length && <EmptyState title="No products found" message="Try another category or search." />}
    </div>
  )
}
