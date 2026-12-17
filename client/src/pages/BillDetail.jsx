import { useEffect } from 'react'
import { Link, useParams } from 'react-router'
import { LuPrinter } from 'react-icons/lu'
import Button from '../components/Button.jsx'
import { EmptyState } from '../components/states.jsx'
import { selectBills } from '../data/selectors.js'
import { useDemoData } from '../data/store.js'
import Invoice from '../features/invoice/Invoice.jsx'

export default function BillDetail() {
  const { billId } = useParams()
  const data = useDemoData()
  const bill = selectBills(data).find((b) => b.id === billId)
  const number = bill?.number

  // The browser uses the page title as the default PDF file name.
  useEffect(() => {
    if (!number) return
    const previous = document.title
    document.title = `Invoice ${number}`
    return () => { document.title = previous }
  }, [number])

  const back = <Link to="/bills" className="text-sm font-semibold text-brand-600">Back to Bills</Link>
  if (!bill) return <EmptyState title="Bill not found" action={back} />

  return (
    <>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="sr-only">Invoice {bill.number}</h1>
        {back}
        <span className="flex items-center gap-3">
          {bill.customer && <Link to={`/customers/${bill.customerId}`} className="text-sm font-semibold text-brand-600">Customer and payments</Link>}
          <Button onClick={() => window.print()}><LuPrinter aria-hidden />Print / Save as PDF</Button>
        </span>
      </div>
      <Invoice business={data.business} bill={bill} />
    </>
  )
}
