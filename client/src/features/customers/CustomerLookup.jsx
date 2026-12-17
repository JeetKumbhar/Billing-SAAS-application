import { useState } from 'react'
import Badge from '../../components/Badge.jsx'
import Button from '../../components/Button.jsx'
import Field from '../../components/Field.jsx'
import Modal from '../../components/Modal.jsx'
import { useDemoData } from '../../data/store.js'
import CustomerForm from './CustomerForm.jsx'
import { searchCustomers, validateCustomer } from './customers.js'

// value: null, { id } for a saved customer, or { draft } for one to be saved with the bill.
export default function CustomerLookup({ value, onChange }) {
  const { customers } = useDemoData()
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const selected = value?.draft ?? customers.find((c) => c.id === value?.id)
  const matches = search.trim() ? searchCustomers(customers, search) : []

  const createDraft = (form) => {
    const { customer, errors } = validateCustomer(customers, form)
    if (errors) return errors
    onChange({ draft: customer })
    setCreating(false)
    setSearch('')
  }

  if (selected) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 p-3">
        <div>
          <p className="font-semibold">
            {selected.name} {value.draft && <Badge tone="blue">New, saved with the bill</Badge>}
          </p>
          <p className="text-sm text-slate-500">{selected.mobile}{selected.address && ` · ${selected.address}`}</p>
        </div>
        <Button variant="secondary" size="sm" className="ml-auto" onClick={() => onChange(null)}>Change</Button>
      </div>
    )
  }

  // Digits typed in the search box prefill the mobile field, text prefills the name.
  const initial = /^\+?[\d\s-]+$/.test(search.trim()) ? { mobile: search.trim() } : { name: search.trim() }

  return (
    <div>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Find customer" type="search" placeholder="Name or mobile number" className="min-w-52 flex-1" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Button variant="secondary" onClick={() => setCreating(true)}>Create New Customer</Button>
      </div>
      {matches.length > 0 && (
        <ul aria-label="Matching customers" className="mt-2 max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
          {matches.map((customer) => (
            <li key={customer.id}>
              <button type="button" className="flex w-full flex-wrap justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-brand-50" onClick={() => { onChange({ id: customer.id }); setSearch('') }}>
                <span className="font-medium">{customer.name}</span>
                <span className="text-slate-500">{customer.mobile}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {search.trim() && !matches.length && <p role="status" className="mt-2 text-sm font-medium text-amber-800">No Customer Found</p>}
      <Modal open={creating} title="New Customer" onClose={() => setCreating(false)}>
        <CustomerForm initial={initial} submitLabel="Use for this bill" onSubmit={createDraft} onCancel={() => setCreating(false)} />
      </Modal>
    </div>
  )
}
