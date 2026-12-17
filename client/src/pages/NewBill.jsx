import { useState } from 'react'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import { EmptyState } from '../components/states.jsx'
import CustomerLookup from '../features/customers/CustomerLookup.jsx'

export default function NewBill() {
  // Held only on this screen, so leaving it discards an unsaved new customer.
  const [customer, setCustomer] = useState(null)

  return (
    <>
      <PageHeader title="Create New Bill" subtitle="Select a customer and products" />
      <Card title="Customer" className="mb-4">
        <CustomerLookup value={customer} onChange={setCustomer} />
      </Card>
      <Card>
        <EmptyState title="Products and cart" message="Built in Phase 6." />
      </Card>
    </>
  )
}
