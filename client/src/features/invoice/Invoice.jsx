import { billTaxBreakup, lineTotal } from '../../lib/billing.js'
import { formatDate } from '../../lib/dates.js'
import { formatINR } from '../../lib/money.js'
import { amountInWords } from '../../lib/words.js'
import { sellerSnapshot } from '../billing/cart.js'

// Printed A4 invoice in the style of a traditional supplier's bill: black and white, ruled boxes, the product
// table across the page and the tax totals at the bottom. One component serves GST and Non-GST invoices, and
// every business detail comes from the bill's saved seller snapshot (or the current business for older bills),
// so it works for any tenant. Items, rates and totals are the figures saved on the bill, never recalculated
// from current product settings. Payment status is left off on purpose, so the document does not change when
// later payments are recorded.
const BOX = 'border border-black'
// Column order follows the offline bill. GST % is added for GST invoices only, so a Non-GST invoice never
// suggests that tax was charged.
const columnsFor = (gstInvoice) => (gstInvoice
  ? [['Challan No.', 'w-[10%]'], ['Vehicle No.', 'w-[10%]'], ['HSN/SAC Code', 'w-[10%]'], ['Material Type', 'w-[22%]'], ['Size', 'w-[7%]'], ['Qty', 'w-[10%]'], ['Rate', 'w-[10%]'], ['GST %', 'w-[7%]'], ['Total', 'w-[14%]']]
  : [['Challan No.', 'w-[11%]'], ['Vehicle No.', 'w-[11%]'], ['HSN/SAC Code', 'w-[11%]'], ['Material Type', 'w-[26%]'], ['Size', 'w-[8%]'], ['Qty', 'w-[9%]'], ['Rate', 'w-[10%]'], ['Total', 'w-[14%]']])

function DetailLine({ label, value }) {
  return (
    <p className="flex min-h-7 items-end gap-2 break-words">
      <span className="shrink-0 font-bold">{label}</span>
      <span className="min-w-0 flex-1 border-b border-dotted border-black pb-0.5">{value || '\u00a0'}</span>
    </p>
  )
}

function TotalRow({ label, value, strong }) {
  return (
    <div className={`flex items-center justify-between gap-3 border-b border-black px-3 py-2 print:py-0.5 last:border-b-0 ${strong ? 'text-base font-bold' : ''}`}>
      <span>{label}</span>
      <span className="whitespace-nowrap">{value}</span>
    </div>
  )
}

export default function Invoice({ business, bill }) {
  const type = bill.invoiceType ?? (bill.gst ? 'GST' : 'NON_GST')
  const gstInvoice = type === 'GST' && Boolean(bill.gst)
  const seller = bill.seller ?? sellerSnapshot(business)
  const gst = bill.gst
  const tax = billTaxBreakup(bill.items, gst?.supply)
  const intra = gst?.supply === 'intra'
  const customerAddress = gstInvoice ? gst.customerBillingAddress : bill.customer?.billingAddress || bill.customer?.address
  const heading = gstInvoice ? 'Tax Invoice' : 'Invoice'
  const gstin = gstInvoice ? gst.businessGstin : ''

  return (
    <div className="invoice-wrap overflow-x-auto">
      <article className="invoice mx-auto min-w-[44rem] max-w-[210mm] border-2 border-black bg-white text-sm leading-snug text-black [box-decoration-break:clone]" aria-label={heading}>
        <header className="border-b-2 border-black">
          <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2 px-3 pt-2 font-bold">
            <p>{seller.proprietor && `Pro. ${seller.proprietor}`}</p>
            <div className="text-center">
              {seller.invocation && <p>{seller.invocation}</p>}
              <p className="underline">{heading}</p>
            </div>
            <p className="text-right">{seller.phone && `MOB: ${seller.phone}`}</p>
          </div>
          <div className="flex items-center justify-center gap-4 px-3 py-2">
            {business.logo ? <img src={business.logo} alt="" className="size-20 shrink-0 object-contain" /> : <div aria-hidden className="size-20 shrink-0 border border-dashed border-black" />}
            <div className="min-w-0 text-center">
              <h2 className="break-words text-4xl font-black uppercase tracking-wide">{seller.name}</h2>
              {seller.invoiceTagline && <p className="text-lg font-bold uppercase">{seller.invoiceTagline}</p>}
            </div>
          </div>
          <p className="bg-black px-3 py-1.5 text-center text-base font-bold text-white print:bg-black">{seller.address}</p>
        </header>

        <section className="grid grid-cols-[1.6fr_1fr] border-b-2 border-black">
          <div className="space-y-1 border-r-2 border-black p-3">
            <DetailLine label="Name :-" value={bill.customer?.name} />
            <DetailLine label="Add :-" value={customerAddress} />
            {gstInvoice && <DetailLine label="Party GST No. :-" value={gst.customerGstin} />}
          </div>
          <div className="space-y-1 p-3">
            <DetailLine label={`${heading} No.:`} value={bill.number} />
            <DetailLine label="Date:-" value={formatDate(bill.date)} />
            <DetailLine label="Transport Name-" value={bill.transportName} />
            <DetailLine label="Payment Due Date" value={bill.paymentDueDate && formatDate(bill.paymentDueDate)} />
            {gstInvoice && <DetailLine label="Place of Supply" value={`${gst.placeOfSupplyState} (${gst.placeOfSupplyCode})`} />}
          </div>
        </section>

        <table className="w-full table-fixed border-collapse">
          <thead className="table-header-group">
            <tr className="border-b-2 border-black text-center">
              {columnsFor(gstInvoice).map(([label, width]) => <th key={label} scope="col" className={`${width} ${BOX} px-1 py-2 font-bold`}>{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {bill.items.map((item, index) => (
              <tr key={index} className="break-inside-avoid align-top">
                <td className={`${BOX} break-words px-1.5 py-2`}>{item.challanNo || bill.challanNo}</td>
                <td className={`${BOX} break-words px-1.5 py-2`}>{item.vehicleNo || bill.vehicleNo}</td>
                <td className={`${BOX} break-words px-1.5 py-2`}>{gstInvoice ? item.hsn : ''}</td>
                <td className={`${BOX} break-words px-1.5 py-2`}>{item.name}</td>
                <td className={`${BOX} break-words px-1.5 py-2`}>{item.size}</td>
                <td className={`${BOX} px-1.5 py-2 text-right`}>{item.qty} {item.unit}</td>
                <td className={`${BOX} whitespace-nowrap px-1.5 py-2 text-right`}>{formatINR(item.ratePaise)}</td>
                {gstInvoice && <td className={`${BOX} px-1.5 py-2 text-right`}>{item.gstRate ?? 0}%</td>}
                <td className={`${BOX} whitespace-nowrap px-1.5 py-2 text-right`}>{formatINR(lineTotal(item))}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {gstInvoice && (
          <section className="break-inside-avoid border-t-2 border-black px-3 py-2" aria-label="Rate-wise tax summary">
            <p className="mb-1 text-xs font-bold uppercase">Rate-wise tax summary</p>
            <table className="w-full table-fixed border-collapse text-xs">
              <thead>
                <tr className="text-right">
                  <th className={`${BOX} px-1.5 py-1 text-left`}>GST %</th>
                  <th className={`${BOX} px-1.5 py-1`}>Taxable value</th>
                  {intra ? <><th className={`${BOX} px-1.5 py-1`}>CGST</th><th className={`${BOX} px-1.5 py-1`}>SGST</th></> : <th className={`${BOX} px-1.5 py-1`}>IGST</th>}
                  <th className={`${BOX} px-1.5 py-1`}>Total tax</th>
                </tr>
              </thead>
              <tbody>
                {tax.byRate.map((row) => (
                  <tr key={row.rate} className="text-right">
                    <td className={`${BOX} px-1.5 py-1 text-left`}>{row.rate}%</td>
                    <td className={`${BOX} px-1.5 py-1`}>{formatINR(row.taxable)}</td>
                    {intra ? <><td className={`${BOX} px-1.5 py-1`}>{formatINR(row.cgst)}</td><td className={`${BOX} px-1.5 py-1`}>{formatINR(row.sgst)}</td></> : <td className={`${BOX} px-1.5 py-1`}>{formatINR(row.igst)}</td>}
                    <td className={`${BOX} px-1.5 py-1`}>{formatINR(row.cgst + row.sgst + row.igst)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        <section className="grid grid-cols-[1.15fr_1fr] break-inside-avoid border-t-2 border-black">
          <div className="border-r border-black">
            {gstin && <p className="border-b border-black px-3 py-2 print:py-0.5">GST NO. <strong>{gstin}</strong></p>}
            {seller.pan && <p className="border-b border-black px-3 py-2 print:py-0.5">PAN NO. <strong>{seller.pan}</strong></p>}
            {gstInvoice && <p className="border-b border-black px-3 py-2 print:py-0.5">Reverse Charge: <strong>No</strong></p>}
            <p className="px-3 py-2 print:py-0.5">Total Amount (words):- <strong>{amountInWords(bill.totalPaise)}</strong></p>
          </div>
          <div>
            <TotalRow label="Basic Total Rs" value={formatINR(tax.taxable)} />
            {gstInvoice && tax.byRate.map((row) => (intra ? (
              <div key={row.rate}>
                <TotalRow label={`Add CGST @ ${row.rate / 2}%`} value={formatINR(row.cgst)} />
                <TotalRow label={`Add SGST @ ${row.rate / 2}%`} value={formatINR(row.sgst)} />
              </div>
            ) : <TotalRow key={row.rate} label={`Add IGST @ ${row.rate}%`} value={formatINR(row.igst)} />))}
            <TotalRow label="Grand Total Rs." value={formatINR(bill.totalPaise)} strong />
          </div>
        </section>

        <footer className="grid grid-cols-[1.6fr_1fr] break-inside-avoid border-t-2 border-black">
          <div className="space-y-0.5 border-r-2 border-black p-3 text-xs">
            <p className="text-sm font-bold">BANK DETAILS</p>
            {seller.bankName && <p><strong>Bank Name :-</strong> {seller.bankName}</p>}
            {seller.bankAccount && <p><strong>Account Number :-</strong> {seller.bankAccount}</p>}
            {seller.bankIfsc && <p><strong>Ifsc Code :-</strong> {seller.bankIfsc}</p>}
            {(seller.paymentTerms || seller.lateInterestClause) && (
              <p className="pt-1"><strong>Note :-</strong> {[seller.paymentTerms, seller.lateInterestClause].filter(Boolean).join(' ')}</p>
            )}
            {seller.notes && <p className="pt-1">{seller.notes}</p>}
          </div>
          <div className="flex min-h-20 flex-col justify-between p-3">
            <p className="text-base">For <strong className="uppercase">{seller.name}</strong></p>
            <p className="text-right font-bold">PROPRIETOR</p>
          </div>
        </footer>
        <p className="border-t border-black px-3 py-1 text-center text-[10px]">
          Demo invoice with fictional data.{gstInvoice ? ' GST values are demo calculations: not validated with GSTN, and not an e-invoice or e-way bill.' : ' No GST is charged on this invoice.'}
        </p>
      </article>
    </div>
  )
}
