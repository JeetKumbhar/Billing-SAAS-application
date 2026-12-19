import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { LuArrowLeft } from 'react-icons/lu'
import Badge from '../components/Badge.jsx'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import Modal from '../components/Modal.jsx'
import PageHeader from '../components/PageHeader.jsx'
import { useToast } from '../components/toastContext.js'
import { EmptyState } from '../components/states.jsx'
import { formatDate } from '../lib/dates.js'
import { formatINR } from '../lib/money.js'
import { BUSINESS_TONE } from './AdminDashboard.jsx'
import BusinessForm from './BusinessForm.jsx'
import { adminStore, useAdminData } from './data/adminStore.js'
import { timeAgo } from './data/adminSelectors.js'
import { selectBusinessDetails } from './data/businessDetails.js'
import { editBusiness } from './data/businesses.js'

const SUB_TONE = { Active: 'green', Trial: 'blue', Expired: 'red', Suspended: 'amber' }
const BAR = { ok: 'bg-brand-600', near: 'bg-amber-500', over: 'bg-red-600' }

const Item = ({ label, children }) => (
  <div>
    <dt className="text-xs text-slate-500">{label}</dt>
    <dd className="wrap-break-word font-medium">{children || '-'}</dd>
  </div>
)

function Meter({ label, used, limit, percent, state, unit }) {
  return (
    <li>
      <div className="mb-1 flex justify-between text-sm">
        <span>{label}</span>
        <span className={state === 'ok' ? 'text-slate-600' : state === 'near' ? 'font-semibold text-amber-700' : 'font-semibold text-red-700'}>
          {used}{unit} of {limit}{unit} ({percent}%){state === 'over' ? ' - over limit' : ''}
        </span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
        <div role="progressbar" aria-label={`${label} usage`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className={`h-full rounded-full ${BAR[state]}`} style={{ width: `${percent}%` }} />
      </div>
    </li>
  )
}

export default function AdminBusinessDetails() {
  const { id } = useParams()
  const data = useAdminData()
  const showToast = useToast()
  const [editing, setEditing] = useState(false)
  const details = selectBusinessDetails(data, id)

  if (!details) {
    return (
      <>
        <PageHeader title="Business not found" />
        <EmptyState title="No such business" message="It may have been removed in a demo reset." action={<Link className="font-semibold text-brand-600" to="/admin/businesses">Back to Businesses</Link>} />
      </>
    )
  }
  const { business, owner, subscription, plan, meters, counts, remaining, activity } = details

  const save = (form) => {
    const result = editBusiness(adminStore.getData(), id, form)
    if (result.errors) return result.errors
    adminStore.update(() => result.data)
    showToast('Business updated', 'success')
    setEditing(false)
  }

  return (
    <>
      <Link to="/admin/businesses" className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-brand-600"><LuArrowLeft aria-hidden />Back to Businesses</Link>
      <PageHeader
        title={business.name}
        subtitle={`${business.id} - ${business.type}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setEditing(true)}>Edit Business</Button>
            <Link to="/admin/subscriptions" className="inline-flex items-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">Manage Subscription</Link>
          </div>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Business profile" actions={<Badge tone={BUSINESS_TONE[business.status]}>{business.status}</Badge>}>
          <dl className="grid gap-3 sm:grid-cols-2">
            <Item label="Business ID">{business.id}</Item>
            <Item label="Type">{business.type}</Item>
            <Item label="Phone">{business.phone}</Item>
            <Item label="Email">{business.email}</Item>
            <Item label="Address">{business.address}</Item>
            <Item label="Registered on">{formatDate(business.registeredOn)}</Item>
          </dl>
        </Card>
        <Card title="Primary owner" actions={owner && <Badge tone={owner.status === 'Active' ? 'green' : 'red'}>{owner.status}</Badge>}>
          {owner ? (
            <dl className="grid gap-3 sm:grid-cols-2">
              <Item label="Name">{owner.name}</Item>
              <Item label="Owner ID">{owner.id}</Item>
              <Item label="Mobile">{owner.mobile}</Item>
              <Item label="Email">{owner.email}</Item>
            </dl>
          ) : <p className="text-sm text-slate-500">No owner on record.</p>}
        </Card>
        <Card title="Subscription" actions={subscription && <Badge tone={SUB_TONE[subscription.status]}>{subscription.status}</Badge>}>
          {subscription && plan ? (
            <dl className="grid gap-3 sm:grid-cols-2">
              <Item label="Plan">{plan.name}</Item>
              <Item label="Subscription ID">{subscription.id}</Item>
              <Item label="Price">{formatINR(plan.monthlyPaise)} per month</Item>
              <Item label="Started">{formatDate(subscription.startDate)}</Item>
              <Item label="Expires">{formatDate(subscription.expiryDate)}</Item>
              <Item label="Remaining"><span className={remaining.days <= 0 ? 'text-red-700' : remaining.days <= 14 ? 'text-amber-700' : ''}>{remaining.label}</span></Item>
            </dl>
          ) : <p className="text-sm text-slate-500">No subscription on record.</p>}
          <p className="mt-3 text-xs text-slate-500">Business status and subscription status are separate.</p>
        </Card>
        <Card title="Usage against plan limits">
          {meters.length ? (
            <>
              <ul className="space-y-3">{meters.map(({ key, ...m }) => <Meter key={key} {...m} />)}</ul>
              <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-slate-100 pt-3">
                {counts.map((c) => <Item key={c.key} label={c.label}>{c.value}</Item>)}
              </dl>
            </>
          ) : <p className="text-sm text-slate-500">No usage data yet.</p>}
          <p className="mt-3 text-xs text-slate-500">High-level counts only. Customer names, invoices and payment details are not shown to the SaaS admin.</p>
        </Card>
      </div>
      <Card title="Activity for this business" className="mt-4" actions={<Link to={`/admin/activity?business=${business.id}`} className="text-sm font-semibold text-brand-600">View in Activity</Link>}>
        {activity.length ? (
          <ul className="divide-y divide-slate-100">
            {activity.map((a) => (
              <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm">
                <span><strong>{a.action}.</strong> {a.description}</span>
                <span className="text-xs text-slate-500" title={new Date(a.at).toLocaleString()}>{timeAgo(a.at)} by {a.actor}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-slate-500">No activity yet.</p>}
      </Card>
      <Modal open={editing} title="Edit Business" onClose={() => setEditing(false)}>
        {editing && <BusinessForm business={business} onSubmit={save} onCancel={() => setEditing(false)} />}
      </Modal>
    </>
  )
}
