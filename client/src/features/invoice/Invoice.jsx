import { billTaxBreakup, lineTax, lineTotal } from '../../lib/billing.js'
import { formatDate } from '../../lib/dates.js'
import { formatINR } from '../../lib/money.js'

// Standalone A4 document. bill comes from selectBills(); items are the saved snapshots.
// GST tax invoice (demo). Business and customer tax details come from the snapshot saved on the bill.
function GstInvoice({ business, bill }) {
  const { gst } = bill
  const tax = billTaxBreakup(bill.items, gst.supply)
  const intra = gst.supply === 'intra'
  const money = (value) => formatINR(value)
  const totals = [
    ['Taxable value', tax.taxable],
    ...(intra ? [['CGST', tax.cgst], ['SGST', tax.sgst]] : [['IGST', tax.igst]]),
    ['Grand Total', bill.totalPaise, true],
    ['Amount Paid', bill.paidPaise],
    ['Balance Due', bill.duePaise, true],
  ]
  return (
    <article className="invoice mx-auto max-w-[210mm] rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-900 shadow-sm sm:p-10">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-navy-900 pb-4">
        <div className="flex items-start gap-3">
          {business.logo && <img src={business.logo} alt="" className="size-16 object-contain" />}
          <div>
            <h2 className="text-2xl font-bold text-navy-900">{gst.businessLegalName || business.name}</h2>
            <p>{gst.businessAddress}</p>
            <p>{business.phone}</p>
            <p>GSTIN: <strong>{gst.businessGstin}</strong></p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold">TAX INVOICE</p>
          <p>No: <strong>{bill.number}</strong></p>
          <p>Date: {formatDate(bill.date)}</p>
          <p>Place of supply: {gst.placeOfSupplyState} ({gst.placeOfSupplyCode})</p>
        </div>
      </header>

      <section className="py-4">
        <h3 className="text-xs font-semibold uppercase text-slate-500">Billed to</h3>
        <p className="font-semibold">{bill.customer?.name}</p>
        <p>{bill.customer?.mobile}</p>
        {gst.customerBillingAddress && <p>{gst.customerBillingAddress}</p>}
        {gst.customerGstin ? <p>GSTIN: <strong>{gst.customerGstin}</strong></p> : <p className="text-slate-500">Customer GSTIN: not provided</p>}
      </section>

      <div className="overflow-x-auto">
        <table className="w-full min-w-160 border-collapse">
          <thead>
            <tr className="border-y border-slate-400 text-left">
              <th className="w-8 py-2 pr-2">#</th>
              <th className="py-2 pr-2">Item</th>
              <th className="py-2 pr-2">HSN/SAC</th>
              <th className="py-2 pr-2 text-right">Qty</th>
              <th className="py-2 pr-2">Unit</th>
              <th className="py-2 pr-2 text-right">Rate</th>
              <th className="py-2 pr-2 text-right">Taxable value</th>
              <th className="py-2 pr-2 text-right">GST %</th>
              <th className="py-2 text-right">Tax</th>
            </tr>
          </thead>
          <tbody>
            {bill.items.map((item, index) => (
              <tr key={index} className="break-inside-avoid border-b border-slate-200 align-top">
                <td className="py-2 pr-2">{index + 1}</td>
                <td className="py-2 pr-2 wrap-break-word">{item.name}</td>
                <td className="py-2 pr-2">{item.hsn || '—'}</td>
                <td className="py-2 pr-2 text-right">{item.qty}</td>
                <td className="py-2 pr-2">{item.unit}</td>
                <td className="py-2 pr-2 text-right whitespace-nowrap">{money(item.ratePaise)}</td>
                <td className="py-2 pr-2 text-right whitespace-nowrap">{money(lineTotal(item))}</td>
                <td className="py-2 pr-2 text-right">{item.gstRate ?? 0}%</td>
                <td className="py-2 text-right whitespace-nowrap">{money(lineTax(item))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 break-inside-avoid">
        <h3 className="mb-1 text-xs font-semibold uppercase text-slate-500">Tax summary</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[24rem] border-collapse text-xs">
            <thead>
              <tr className="border-y border-slate-300 text-left">
                <th className="py-1 pr-2">GST %</th>
                <th className="py-1 pr-2 text-right">Taxable value</th>
                {intra ? <><th className="py-1 pr-2 text-right">CGST</th><th className="py-1 text-right">SGST</th></> : <th className="py-1 text-right">IGST</th>}
              </tr>
            </thead>
            <tbody>
              {tax.byRate.map((row) => (
                <tr key={row.rate} className="border-b border-slate-100">
                  <td className="py-1 pr-2">{row.rate}%</td>
                  <td className="py-1 pr-2 text-right">{money(row.taxable)}</td>
                  {intra ? <><td className="py-1 pr-2 text-right">{money(row.cgst)}</td><td className="py-1 text-right">{money(row.sgst)}</td></> : <td className="py-1 text-right">{money(row.igst)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="ml-auto mt-3 w-64 space-y-1">
          {totals.map(([label, value, strong]) => (
            <div key={label} className={`flex justify-between ${strong ? 'border-t border-slate-400 pt-1 text-base font-bold' : ''}`}>
              <dt>{label}</dt>
              <dd>{money(value)}</dd>
            </div>
          ))}
          <div className="flex justify-between pt-1">
            <dt>Payment Status</dt>
            <dd className="font-bold">{bill.status}</dd>
          </div>
        </dl>
        {business.notes && <p className="mt-8 border-t border-slate-200 pt-3 text-center">{business.notes}</p>}
        <p className="mt-2 text-center text-xs text-slate-500">Demo GST invoice with fictional data. GST values are demo calculations: not validated with GSTN, and not an e-invoice or e-way bill.</p>
      </div>
    </article>
  )
}

export default function Invoice({ business, bill }) {
  if (bill.gst) return <GstInvoice business={business} bill={bill} />
  return <PlainInvoice business={business} bill={bill} />
}

function PlainInvoice({ business, bill }) {
  const totals = [
    ['Subtotal', bill.totalPaise],
    ['Grand Total', bill.totalPaise, true],
    ['Amount Paid', bill.paidPaise],
    ['Balance Due', bill.duePaise, true],
  ]
  return (
    <article className="invoice mx-auto max-w-[210mm] rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-900 shadow-sm sm:p-10">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-navy-900 pb-4">
        <div className="flex items-start gap-3">
          {business.logo && <img src={business.logo} alt="" className="size-16 object-contain" />}
          <div>
            <h2 className="text-2xl font-bold text-navy-900">{business.name}</h2>
            <p>{business.address}</p>
            <p>{business.phone}</p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold">INVOICE</p>
          <p>No: <strong>{bill.number}</strong></p>
          <p>Date: {formatDate(bill.date)}</p>
        </div>
      </header>

      <section className="py-4">
        <h3 className="text-xs font-semibold uppercase text-slate-500">Billed to</h3>
        <p className="font-semibold">{bill.customer?.name}</p>
        <p>{bill.customer?.mobile}</p>
        {bill.customer?.address && <p>{bill.customer.address}</p>}
      </section>

      <table className="w-full border-collapse">
        <thead>
          <tr className="border-y border-slate-400 text-left">
            <th className="w-8 py-2 pr-2">#</th>
            <th className="py-2 pr-2">Item</th>
            <th className="py-2 pr-2 text-right">Qty</th>
            <th className="py-2 pr-2">Unit</th>
            <th className="py-2 pr-2 text-right">Rate</th>
            <th className="py-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {bill.items.map((item, index) => (
            <tr key={index} className="break-inside-avoid border-b border-slate-200 align-top">
              <td className="py-2 pr-2">{index + 1}</td>
              <td className="py-2 pr-2 wrap-break-word">{item.name}</td>
              <td className="py-2 pr-2 text-right">{item.qty}</td>
              <td className="py-2 pr-2">{item.unit}</td>
              <td className="py-2 pr-2 text-right whitespace-nowrap">{formatINR(item.ratePaise)}</td>
              <td className="py-2 text-right whitespace-nowrap">{formatINR(lineTotal(item))}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-4 break-inside-avoid">
        <dl className="ml-auto w-64 space-y-1">
          {totals.map(([label, value, strong]) => (
            <div key={label} className={`flex justify-between ${strong ? 'border-t border-slate-400 pt-1 text-base font-bold' : ''}`}>
              <dt>{label}</dt>
              <dd>{formatINR(value)}</dd>
            </div>
          ))}
          <div className="flex justify-between pt-1">
            <dt>Payment Status</dt>
            <dd className="font-bold">{bill.status}</dd>
          </div>
        </dl>
        {business.notes && <p className="mt-8 border-t border-slate-200 pt-3 text-center">{business.notes}</p>}
        <p className="mt-2 text-center text-xs text-slate-500">Demo invoice with fictional data.</p>
      </div>
    </article>
  )
}
