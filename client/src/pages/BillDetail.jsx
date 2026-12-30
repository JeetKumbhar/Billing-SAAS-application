import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { LuDownload, LuPrinter } from 'react-icons/lu'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import Table from '../components/Table.jsx'
import { EmptyState } from '../components/states.jsx'
import { selectBills } from '../data/selectors.js'
import { useToast } from '../components/toastContext.js'
import { useDemoData } from '../data/store.js'
import { eventsForBill } from '../features/messages/invoiceDelivery.js'
import Invoice from '../features/invoice/Invoice.jsx'
import { downloadInvoicePdf, invoicePdfName } from '../features/invoice/pdfFile.js'
import { formatDate } from '../lib/dates.js'
import { formatINR } from '../lib/money.js'

const PAYMENT_COLUMNS = [
  { key: 'date', header: 'Date', render: (p) => formatDate(p.date) },
  { key: 'method', header: 'Method' },
  { key: 'amount', header: 'Amount', align: 'right', render: (p) => formatINR(p.amountPaise) },
]

export default function BillDetail() {
  const { billId } = useParams()
  const data = useDemoData()
  const showToast = useToast()
  const bill = selectBills(data).find((b) => b.id === billId)
  const number = bill?.number
  const gstBill = (bill?.invoiceType ?? (bill?.gst ? 'GST' : 'NON_GST')) === 'GST'

  // The browser uses the page title as the default PDF file name.
  useEffect(() => {
    if (!number) return
    const previous = document.title
    document.title = `${gstBill ? 'Tax Invoice' : 'Invoice'} ${number}`
    return () => { document.title = previous }
  }, [number, gstBill])

  // Save PDF downloads a PDF file directly, named customer-name-date.
  const [saving, setSaving] = useState(false)
  const savePdf = async () => {
    const element = document.querySelector('.invoice')
    if (!element || saving) return
    setSaving(true)
    try {
      const fileName = invoicePdfName(bill.customer?.name, bill.date)
      await downloadInvoicePdf(element, fileName)
      showToast(`Saved ${fileName}`)
    } catch {
      showToast('Could not create the PDF. Use Print and choose "Save as PDF" instead.')
    } finally {
      setSaving(false)
    }
  }

  const back = <Link to="/bills" className="text-sm font-semibold text-brand-600">Back to Bills</Link>
  if (!bill) return <EmptyState title="Bill not found" action={back} />

  const payments = data.payments.filter((p) => p.billId === bill.id)

  return (
    <>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="sr-only">Invoice {bill.number}</h1>
        {back}
        <span className="flex items-center gap-3">
          {bill.customer && <Link to={`/customers/${bill.customerId}`} className="text-sm font-semibold text-brand-600">Customer and payments</Link>}
          <Button variant="secondary" onClick={() => window.print()}><LuPrinter aria-hidden />Print</Button>
          <Button onClick={savePdf} disabled={saving}><LuDownload aria-hidden />{saving ? 'Saving…' : 'Save PDF'}</Button>
        </span>
      </div>
      <Card className="no-print mx-auto mb-4 max-w-[210mm]">
        <p className="text-sm">
          <strong>{gstBill ? 'GST Invoice' : 'Non-GST Invoice'}</strong> · Total {formatINR(bill.totalPaise)} · Paid {formatINR(bill.paidPaise)} · Balance due {formatINR(bill.duePaise)} · {bill.status}
        </p>
        <p className="mt-1 text-xs text-slate-500">The printed invoice shows the saved bill only. Payments recorded later do not change it.</p>
      </Card>
      <Invoice business={data.business} bill={bill} />
      {eventsForBill(data, bill.id).length > 0 && (
        <Card title="Invoice delivery (demo)" className="no-print mx-auto mt-4 max-w-[210mm]">
          {eventsForBill(data, bill.id).map((e) => <p key={e.id} className="text-sm">{e.documentName} to {e.mobile}: <strong>{e.state}</strong> (simulated, no real message is created)</p>)}
        </Card>
      )}
      <Card title="Payment history" className="no-print mx-auto mt-4 max-w-[210mm]">
        {payments.length ? <Table columns={PAYMENT_COLUMNS} rows={payments} caption="Payment history" /> : <p className="text-sm text-slate-500">No payments recorded.</p>}
        {bill.duePaise > 0 && <Link to={`/payments?customer=${bill.customerId}`} className="mt-3 inline-block text-sm font-semibold text-brand-600">Go to Payments</Link>}
      </Card>
    </>
  )
}
