import { Link } from 'react-router'
import { LuBadgeCheck, LuBuilding2, LuCircleAlert, LuClock, LuCreditCard, LuHourglass, LuKeyRound, LuCirclePause } from 'react-icons/lu'
import Badge from '../components/Badge.jsx'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import Table from '../components/Table.jsx'
import { EmptyState } from '../components/states.jsx'
import { formatDate } from '../lib/dates.js'
import { BarChart, Donut } from './AdminCharts.jsx'
import { selectAdminDashboard, timeAgo } from './data/adminSelectors.js'
import { useAdminData } from './data/adminStore.js'

export const BUSINESS_TONE = { Active: 'green', Suspended: 'red', 'Pending Activation': 'amber' }

const CARDS = [
  ['Total Businesses', 'totalBusinesses', LuBuilding2, 'bg-brand-100 text-brand-700'],
  ['Active Businesses', 'activeBusinesses', LuBadgeCheck, 'bg-green-100 text-green-800'],
  ['Suspended Businesses', 'suspendedBusinesses', LuCirclePause, 'bg-red-100 text-red-800'],
  ['Pending Activation', 'pendingBusinesses', LuHourglass, 'bg-amber-100 text-amber-800'],
  ['Total Owners', 'totalOwners', LuKeyRound, 'bg-violet-100 text-violet-800'],
  ['Active Subscriptions', 'activeSubscriptions', LuCreditCard, 'bg-green-100 text-green-800'],
  ['Trial Subscriptions', 'trialSubscriptions', LuClock, 'bg-amber-100 text-amber-800'],
  ['Expired Subscriptions', 'expiredSubscriptions', LuCircleAlert, 'bg-red-100 text-red-800'],
]

const COLUMNS = [
  { key: 'name', header: 'Business Name', render: (b) => <span className="font-semibold">{b.name}</span> },
  { key: 'ownerName', header: 'Owner' },
  { key: 'planName', header: 'Plan' },
  { key: 'status', header: 'Status', render: (b) => <Badge tone={BUSINESS_TONE[b.status]}>{b.status}</Badge> },
  { key: 'registeredOn', header: 'Registered', render: (b) => formatDate(b.registeredOn) },
  { key: 'view', header: 'Details', render: (b) => <Link className="font-semibold text-brand-600" to={`/admin/businesses/${b.id}`} aria-label={`View ${b.name}`}>View</Link> },
]

export default function AdminDashboard() {
  const data = useAdminData()
  const d = selectAdminDashboard(data)

  return (
    <>
      <PageHeader title="Dashboard" subtitle="Overview of your SaaS platform and all businesses (demo data)" />

      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {CARDS.map(([label, key, Icon, tone]) => (
          <Card key={key}>
            <div className="flex items-center gap-3">
              <span className={`rounded-lg p-2.5 ${tone}`}><Icon className="size-5" aria-hidden /></span>
              <div>
                <p className="text-2xl font-bold leading-tight">{d[key]}</p>
                <p className="text-sm text-slate-500">{label}</p>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title="Business Growth (last 6 months)"><BarChart rows={d.growth} title="New businesses per month" /></Card>
        <Card title="Subscription Overview"><Donut rows={d.distribution} title="Subscriptions by status" /></Card>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Card title="Recent Businesses" actions={<Link to="/admin/businesses" className="text-sm font-semibold text-brand-600">View all</Link>}>
          <Table columns={COLUMNS} rows={d.recentBusinesses} caption="Recent businesses" />
        </Card>
        <Card title="Recent Admin Activity" actions={<Link to="/admin/activity" className="text-sm font-semibold text-brand-600">View all</Link>}>
          {d.recentActivity.length ? (
            <ul className="divide-y divide-slate-100">
              {d.recentActivity.map((a) => (
                <li key={a.id} className="py-2">
                  <p className="text-sm font-medium">{a.description}</p>
                  <p className="text-xs text-slate-500">{a.action} · by {a.actor} · {timeAgo(a.at)}</p>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="No activity yet" />}
        </Card>
      </div>
    </>
  )
}
