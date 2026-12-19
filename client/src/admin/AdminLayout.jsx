import { useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router'
import { LuLayers, LuLogOut, LuMenu, LuStore, LuX } from 'react-icons/lu'
import Badge from '../components/Badge.jsx'
import ErrorBoundary from '../components/ErrorBoundary.jsx'
import { ADMIN_ACTOR, ADMIN_NAV } from './adminNav.js'
import AdminNotifications from './AdminNotifications.jsx'
import { signOutAdminDemo, useAdminSession } from './adminSession.js'

function Sidebar({ onNavigate }) {
  return (
    <div className="flex h-full flex-col bg-navy-900 text-white">
      <div className="flex items-center gap-3 px-5 py-5">
        <span className="rounded-lg bg-brand-600 p-2"><LuLayers className="size-5" aria-hidden /></span>
        <div>
          <p className="font-semibold leading-tight">Retail Billing SaaS</p>
          <p className="text-xs text-slate-300">SaaS Admin Panel</p>
        </div>
      </div>
      <nav aria-label="Admin" className="flex-1 space-y-1 overflow-y-auto px-3">
        {ADMIN_NAV.map(({ path, label, icon: Icon }) => (
          <NavLink
            key={path}
            to={path}
            onClick={onNavigate}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${isActive ? 'bg-brand-600 text-white' : 'text-slate-300 hover:bg-navy-800 hover:text-white'}`
            }
          >
            <Icon className="size-5" aria-hidden />
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="space-y-3 px-4 py-4">
        <Link to="/" className="flex items-center gap-2 px-1 text-xs font-medium text-slate-300 hover:text-white"><LuStore aria-hidden />Business app demo</Link>
        <div className="rounded-xl border border-navy-800 bg-navy-800/60 p-3">
          <p className="text-sm font-semibold">Super Admin</p>
          <p className="mb-2 text-xs text-slate-300">Manage Platform (demo)</p>
          <button type="button" aria-label="Logout" className="flex w-full items-center justify-center gap-2 rounded-lg bg-navy-900 px-3 py-2 text-sm font-medium hover:bg-black/30" onClick={signOutAdminDemo}>
            <LuLogOut aria-hidden />Logout
          </button>
        </div>
        <p className="px-1 text-xs text-slate-400">Admin demo data only. Nothing is real.</p>
      </div>
    </div>
  )
}

export default function AdminLayout() {
  const signedIn = useAdminSession()
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()

  useEffect(() => {
    if (!open) return
    const onKey = (event) => event.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  if (!signedIn) return <Navigate to="/admin/login" replace />

  return (
    <div className="min-h-screen lg:pl-60">
      <aside className="fixed inset-y-0 left-0 hidden w-60 lg:block"><Sidebar /></aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Admin menu">
          <button className="absolute inset-0 bg-slate-900/50" aria-label="Close menu" onClick={() => setOpen(false)} />
          <div className="relative h-full w-64">
            <Sidebar onNavigate={() => setOpen(false)} />
            <button className="absolute right-3 top-3 rounded p-1 text-white" aria-label="Close menu" autoFocus onClick={() => setOpen(false)}><LuX className="size-5" /></button>
          </div>
        </div>
      )}

      <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
        <button className="rounded-lg p-2 hover:bg-slate-100 lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}><LuMenu className="size-5" /></button>
        <Badge tone="amber">Admin Demo</Badge>
        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          <AdminNotifications />
          <span className="grid size-9 place-items-center rounded-full bg-brand-600 text-xs font-semibold text-white">{ADMIN_ACTOR.initials}</span>
          <span className="hidden text-sm font-semibold sm:block">{ADMIN_ACTOR.name}</span>
        </div>
      </header>

      <main className="mx-auto max-w-7xl p-4 sm:p-6">
        <ErrorBoundary key={pathname}><Outlet /></ErrorBoundary>
      </main>
    </div>
  )
}
