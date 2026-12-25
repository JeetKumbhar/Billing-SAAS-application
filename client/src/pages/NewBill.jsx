import { useState } from 'react'
import { Link } from 'react-router'
import { LuChevronDown, LuChevronUp, LuCircleCheck } from 'react-icons/lu'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import Field from '../components/Field.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { useToast } from '../components/toastContext.js'
import { demoStore, useDemoData } from '../data/store.js'
import CartLines from '../features/billing/CartLines.jsx'
import Catalogue from '../features/billing/Catalogue.jsx'
import { addToCart, cartItems, cartTotal, parsePaid, resetLineRate, saveBill, setLineField, setLineRate } from '../features/billing/cart.js'
import { eventsForBill } from '../features/messages/invoiceDelivery.js'
import { STATES, billTaxBreakup, gstinError, stateName, supplyType } from '../features/gst/gst.js'
import { stockShortages } from '../features/inventory/inventory.js'
import CustomerLookup from '../features/customers/CustomerLookup.jsx'
import { paymentStatus } from '../lib/billing.js'
import { toISODate } from '../lib/dates.js'
import { formatINR } from '../lib/money.js'

const newRequestId = () => `req-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
// A business that defaults to GST invoices preselects that type. Otherwise the owner must choose one for each bill.
const blank = (data) => ({ requestId: newRequestId(), invoiceType: data.business.gst?.enabled ? 'GST' : '', transportName: '', challanNo: '', vehicleNo: '', paymentDueDate: '', placeOfSupply: '', customer: null, lines: [], date: toISODate(new Date()), paid: '', method: 'Cash' })

function Row({ label, value, strong }) {
  return (
    <div className={`flex justify-between ${strong ? 'text-base font-bold' : 'text-sm'}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  )
}

export default function NewBill() {
  // Held only on this screen, so leaving it discards the cart and any new customer.
  const [draft, setDraft] = useState(() => blank(demoStore.getData()))
  const [errors, setErrors] = useState({})
  const [saved, setSaved] = useState(null)
  const [open, setOpen] = useState(false)
  const [clearing, setClearing] = useState(false)
  const showToast = useToast()
  const data = useDemoData()
  const gstOn = draft.invoiceType === 'GST'
  const shortages = stockShortages(data, cartItems(draft.lines))
  const savedCustomer = draft.customer?.draft ?? data.customers.find((c) => c.id === draft.customer?.id)
  const posCode = draft.placeOfSupply || savedCustomer?.stateCode || data.business.gst?.stateCode || ''
  const supply = supplyType(data.business.gst?.stateCode, posCode)
  const taxes = billTaxBreakup(cartItems(draft.lines, gstOn), supply)

  const change = (changes) => { setDraft((d) => ({ ...d, ...changes })); setErrors({}) }
  const setLines = (update) => { setDraft((d) => ({ ...d, lines: update(d.lines) })); setErrors({}) }

  const total = cartTotal(draft.lines, gstOn)
  const paid = Math.min(parsePaid(draft.paid) ?? 0, total)

  const save = () => {
    const result = saveBill(demoStore.getData(), draft)
    if (result.errors) return setErrors(result.errors)
    demoStore.update(() => result.data)
    showToast(`Bill ${result.bill.number} saved`, 'success')
    setSaved(result.bill)
  }

  const startNew = () => { setDraft(blank(demoStore.getData())); setErrors({}); setSaved(null); setOpen(false) }

  const queued = saved ? eventsForBill(data, saved.id)[0] : null

  if (saved) {
    return (
      <Card className="mx-auto max-w-md text-center">
        <LuCircleCheck className="mx-auto mb-2 size-10 text-green-600" aria-hidden />
        <h1 className="text-xl font-bold">Bill {saved.number} saved</h1>
        <p className="mb-4 text-sm text-slate-500">Demo bill. No real payment was taken.</p>
        {queued && <p className="mb-4 rounded-lg bg-slate-50 p-2 text-sm">{queued.documentName} for {queued.mobile}: <strong>{queued.state}</strong>. Simulated only, no real message is created.</p>}
        <div className="flex justify-center gap-3">
          <Button onClick={startNew}>Create another bill</Button>
          <Link to={`/bills/${saved.id}`} className="self-center text-sm font-semibold text-brand-600">View invoice</Link>
        </div>
      </Card>
    )
  }

  return (
    <div className="pb-20 lg:pb-0">
      <PageHeader title="Create New Bill" subtitle="Select a customer and products" />
      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
          <div>
            <CustomerLookup value={draft.customer} onChange={(customer) => change({ customer })} />
            {errors.customer && <p role="alert" className="mt-1 text-xs text-red-600">{errors.customer}</p>}
          </div>
          <Field label="Bill date" type="date" max={toISODate(new Date())} value={draft.date} error={errors.date} onChange={(e) => change({ date: e.target.value })} />
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold text-brand-600">Transport, challan, vehicle and due date (optional)</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <Field label="Transport name" value={draft.transportName} error={errors.transportName} onChange={(e) => change({ transportName: e.target.value })} />
            <Field label="Challan number" value={draft.challanNo} onChange={(e) => change({ challanNo: e.target.value })} />
            <Field label="Vehicle number" value={draft.vehicleNo} onChange={(e) => change({ vehicleNo: e.target.value })} />
            <Field label="Payment due date" type="date" min={draft.date} value={draft.paymentDueDate} error={errors.paymentDueDate} onChange={(e) => change({ paymentDueDate: e.target.value })} />
          </div>
        </details>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1fr_22rem] lg:items-start">
        <Card title="Select Products" className="min-w-0">
          <Catalogue onAdd={(product) => setLines((lines) => addToCart(lines, product))} />
        </Card>

        <aside aria-label="Current bill" className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white p-3 shadow-2xl lg:static lg:rounded-xl lg:border lg:p-4 lg:shadow-sm">
          <button type="button" aria-expanded={open} className="flex w-full items-center justify-between font-semibold lg:hidden" onClick={() => setOpen(!open)}>
            <span className="flex items-center gap-2">{open ? <LuChevronDown /> : <LuChevronUp />}Current bill ({draft.lines.length})</span>
            <span>{formatINR(total)}</span>
          </button>
          <div className={`${open ? 'block' : 'hidden'} max-h-[65vh] overflow-y-auto pt-3 lg:block lg:max-h-none lg:pt-0`}>
            <h2 className="mb-1 hidden font-semibold lg:block">Current bill</h2>
            <fieldset className="mb-2">
              <legend className="mb-1 text-sm font-medium">Invoice type <span className="text-red-600" aria-hidden>*</span></legend>
              <div role="radiogroup" aria-label="Invoice type" className="grid grid-cols-2 gap-2">
                {[['GST', 'GST Invoice'], ['NON_GST', 'Non-GST Invoice']].map(([value, label]) => (
                  <button key={value} type="button" role="radio" aria-checked={draft.invoiceType === value} onClick={() => change({ invoiceType: value })}
                    className={`rounded-lg border px-2 py-2 text-sm font-semibold ${draft.invoiceType === value ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-700'}`}>
                    {label}
                  </button>
                ))}
              </div>
              {errors.invoiceType && <p role="alert" className="mt-1 text-xs text-red-600">{errors.invoiceType}</p>}
              {gstOn && gstinError(data.business.gst?.gstin) && <p className="mt-1 text-xs text-amber-700">Add a valid GSTIN in Settings before generating a GST invoice.</p>}
              {draft.invoiceType === 'NON_GST' && <p className="mt-1 text-xs text-slate-600">No GST is added. The invoice is headed INVOICE, not TAX INVOICE.</p>}
            </fieldset>
            {gstOn && (
              <div className="mb-2 rounded-lg bg-slate-50 p-2 text-xs">
                <Field as="select" label="Place of supply" value={draft.placeOfSupply} onChange={(e) => change({ placeOfSupply: e.target.value })}>
                  <option value="">Automatic: {stateName(posCode) || 'business state'}</option>
                  {STATES.map(([code, name]) => <option key={code} value={code}>{name} ({code})</option>)}
                </Field>
                <p className="mt-1 text-slate-600">{supply === 'intra' ? 'Same state: CGST + SGST' : 'Different state: IGST'}. Demo GST calculation, tax added on top of the rates.</p>
              </div>
            )}
            <CartLines
              gstOn={gstOn}
              lines={draft.lines}
              shortages={shortages}
              onQty={(id, qty) => setLines((lines) => lines.map((l) => (l.productId === id ? { ...l, qty } : l)))}
              onRate={(id, rate) => setLines((lines) => setLineRate(lines, id, rate))}
              onResetRate={(id) => setLines((lines) => resetLineRate(lines, id))}
              onField={(id, key, value) => setLines((lines) => setLineField(lines, id, key, value))}
              onRemove={(id) => setLines((lines) => lines.filter((l) => l.productId !== id))}
            />
            <div className="mt-2 space-y-1 border-t border-slate-200 pt-2">
              {gstOn ? (
                <>
                  <Row label="Taxable value" value={formatINR(taxes.taxable)} />
                  {supply === 'intra' ? (
                    <>
                      <Row label="CGST" value={formatINR(taxes.cgst)} />
                      <Row label="SGST" value={formatINR(taxes.sgst)} />
                    </>
                  ) : <Row label="IGST" value={formatINR(taxes.igst)} />}
                </>
              ) : <Row label="Subtotal" value={formatINR(total)} />}
              <Row label="Grand Total" value={formatINR(total)} strong />
            </div>
            <div className="mt-3 flex items-end gap-2">
              <Field label="Amount paid (₹)" inputMode="decimal" placeholder="0" className="flex-1" value={draft.paid} error={errors.paid} onChange={(e) => change({ paid: e.target.value })} />
              <Button variant="secondary" disabled={!total} onClick={() => change({ paid: String(total / 100) })}>Paid in full</Button>
            </div>
            {paid > 0 && (
              <Field as="select" label="Payment method" className="mt-2" value={draft.method} onChange={(e) => change({ method: e.target.value })}>
                <option>Cash</option>
                <option>UPI</option>
                <option>Bank transfer</option>
              </Field>
            )}
            <div className="mt-3 space-y-1">
              <Row label="Amount Paid" value={formatINR(paid)} />
              <Row label="Balance Due" value={formatINR(total - paid)} strong />
              {total > 0 && <Row label="Status" value={<StatusBadge status={paymentStatus(total, paid)} />} />}
            </div>
            {errors.lines && <p role="alert" className="mt-2 text-xs text-red-600">{errors.lines}</p>}
            {errors.customer && <p role="alert" className="mt-2 text-xs text-red-600 lg:hidden">{errors.customer}</p>}
            <div className="mt-3 flex gap-2">
              <Button className="flex-1" onClick={save}>Generate Bill</Button>
              <Button variant="secondary" disabled={!draft.lines.length} onClick={() => setClearing(true)}>Clear</Button>
            </div>
          </div>
        </aside>
      </div>

      <ConfirmDialog open={clearing} title="Clear cart?" message="All products will be removed from this bill." confirmLabel="Clear" danger
        onCancel={() => setClearing(false)} onConfirm={() => { change({ lines: [], paid: '' }); setClearing(false) }} />
    </div>
  )
}
