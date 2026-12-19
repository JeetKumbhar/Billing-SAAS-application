import { useState } from 'react'
import { LuCircleCheck, LuCircleX } from 'react-icons/lu'
import Badge from '../components/Badge.jsx'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import PageHeader from '../components/PageHeader.jsx'
import { useToast } from '../components/toastContext.js'
import { adminStore, useAdminData } from './data/adminStore.js'
import { checkConsistency } from './data/consistency.js'

export default function AdminSettings() {
  const data = useAdminData()
  const showToast = useToast()
  const [confirming, setConfirming] = useState(false)
  const checks = checkConsistency(data)
  const failing = checks.filter((c) => !c.ok).length
  const facts = [['Businesses', data.businesses.length], ['Owners', data.owners.length], ['Subscriptions', data.subscriptions.length], ['Plans', data.plans.length], ['Activity entries', data.activity.length]]

  const reset = () => {
    adminStore.reset()
    setConfirming(false)
    showToast('Admin demo data reset', 'success')
  }

  return (
    <>
      <PageHeader title="Settings" subtitle="Demo options for the SaaS Admin Panel" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Demo mode" actions={<Badge tone="amber">Demo Mode</Badge>}>
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
            <li>All businesses, owners and plans here are fictional.</li>
            <li>Data is stored only in this browser and is separate from the business app's demo data.</li>
            <li>There is no real sign-in, email, payment or WhatsApp sending in this demo.</li>
          </ul>
          <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-5">
            {facts.map(([label, value]) => (
              <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="text-lg font-bold">{value}</dd></div>
            ))}
          </dl>
        </Card>
        <Card title="Reset Admin Demo Data">
          <p className="text-sm text-slate-700">Restore the starting businesses, owners, subscriptions, usage and activity. Everything you changed in the admin console is lost.</p>
          <p className="mt-2 text-sm text-slate-700">This does not touch the business app's products, customers or bills. Use Reset Demo Data inside the business app for those.</p>
          <Button variant="danger" className="mt-4" onClick={() => setConfirming(true)}>Reset Admin Demo Data</Button>
        </Card>
        <Card title="Data checks" actions={<Badge tone={failing ? 'red' : 'green'}>{failing ? `${failing} failing` : 'All passing'}</Badge>} className="lg:col-span-2">
          <p className="mb-2 text-sm text-slate-600">These confirm that the dashboard, businesses, owners, subscriptions and activity all agree with each other.</p>
          <ul className="grid gap-1 sm:grid-cols-2">
            {checks.map((c) => (
              <li key={c.label} className="flex items-start gap-2 text-sm">
                {c.ok ? <LuCircleCheck className="mt-0.5 size-4 shrink-0 text-green-600" aria-label="Passing" /> : <LuCircleX className="mt-0.5 size-4 shrink-0 text-red-600" aria-label="Failing" />}
                {c.label}
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <ConfirmDialog open={confirming} title="Reset Admin Demo Data" message="Reset all admin demo data to the starting set? Changes you made to businesses, owners and subscriptions, and the activity log, will be lost. The business app's data is not affected." confirmLabel="Reset" danger onConfirm={reset} onCancel={() => setConfirming(false)} />
    </>
  )
}
