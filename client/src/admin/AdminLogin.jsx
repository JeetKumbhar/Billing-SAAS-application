import { Link, Navigate } from 'react-router'
import { LuLayers } from 'react-icons/lu'
import Badge from '../components/Badge.jsx'
import Button from '../components/Button.jsx'
import { signInAdminDemo, useAdminSession } from './adminSession.js'

export default function AdminLogin() {
  const signedIn = useAdminSession()
  if (signedIn) return <Navigate to="/admin/dashboard" replace />

  return (
    <div className="grid min-h-screen place-items-center bg-slate-100 p-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <span className="mb-3 inline-block rounded-lg bg-brand-600 p-2 text-white"><LuLayers className="size-6" aria-hidden /></span>
        <h1 className="text-2xl font-bold">SaaS Admin Console</h1>
        <p className="mb-4 text-sm text-slate-500">Platform operator area, separate from business workspaces.</p>
        <p role="note" className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <Badge tone="amber">Demo only</Badge> There is no real sign-in here. No password is asked for or checked, and nothing is saved on a server.
        </p>
        <Button className="w-full" onClick={signInAdminDemo}>Enter Admin Console (demo)</Button>
        <Link to="/" className="mt-4 block text-center text-sm font-semibold text-brand-600">Go to the business app demo</Link>
      </div>
    </div>
  )
}
