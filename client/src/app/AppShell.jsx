import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { LuMenu, LuRotateCcw, LuStore, LuX } from 'react-icons/lu'
import { NAV_ITEMS } from './navigation.js'
import { demoStore, useDemoData } from '../data/store.js'
import Badge from '../components/Badge.jsx'
import Button from '../components/Button.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import { useToast } from '../components/toastContext.js'
import ErrorBoundary from '../components/ErrorBoundary.jsx'

function Sidebar({ onNavigate }) {
  const { business } = useDemoData()
  return (
    <div className="flex h-full flex-col bg-navy-900 text-white">
      <div className="flex items-center gap-3 px-5 py-5">
        <span className="rounded-lg bg-brand-600 p-2"><LuStore className="size-5" aria-hidden /></span>
        <div>
          <p className="font-semibold leading-tight">{business.name}</p>
          <p className="text-xs text-slate-300">{business.tagline}</p>
        </div>
      </div>
      <nav aria-label="Main" className="flex-1 space-y-1 overflow-y-auto px-3">
        {NAV_ITEMS.map(({ path, label, icon: Icon }) => (
          <NavLink
            key={path}
            to={path}
            end={path === '/'}
            onClick={onNavigate}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                isActive ? 'bg-brand-600 text-white' : 'text-slate-300 hover:bg-navy-800 hover:text-white'
              }`
            }
          >
            <Icon className="size-5" aria-hidden />
            {label}
          </NavLink>
        ))}
      </nav>
      <p className="px-5 py-4 text-xs text-slate-400">Demo data only. Nothing is real.</p>
    </div>
  )
}

export default function AppShell() {
  const [open, setOpen] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const { pathname } = useLocation()
  const user = useDemoData().users[0]
  const initials = user.name.split(' ').map((part) => part[0]).join('')
  const showToast = useToast()

  const resetDemo = () => {
    demoStore.reset()
    setConfirmReset(false)
    showToast('Demo data restored', 'success')
  }

  useEffect(() => {
    if (!open) return
    const onKey = (event) => event.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <div className="min-h-screen lg:pl-60 print:min-h-0 print:pl-0">
      <aside className="no-print fixed inset-y-0 left-0 hidden w-60 lg:block">
        <Sidebar />
      </aside>

      {open && (
        <div className="no-print fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button className="absolute inset-0 bg-slate-900/50" aria-label="Close menu" onClick={() => setOpen(false)} />
          <div className="relative h-full w-64">
            <Sidebar onNavigate={() => setOpen(false)} />
            <button className="absolute right-3 top-3 rounded p-1 text-white" aria-label="Close menu" autoFocus onClick={() => setOpen(false)}>
              <LuX className="size-5" />
            </button>
          </div>
        </div>
      )}

      <header className="no-print sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
        <button className="rounded-lg p-2 hover:bg-slate-100 lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}>
          <LuMenu className="size-5" />
        </button>
        <Badge tone="amber">Demo Mode</Badge>
        <div className="ml-auto flex items-center gap-3">
          <Button variant="secondary" size="sm" aria-label="Reset demo data" onClick={() => setConfirmReset(true)}>
            <LuRotateCcw aria-hidden />
            <span className="hidden sm:inline">Reset Demo Data</span>
          </Button>
          <div className="hidden text-right sm:block">
            <p className="text-sm font-semibold leading-tight">{user.name}</p>
            <p className="text-xs text-slate-500">{user.role}</p>
          </div>
          <span className="grid size-9 place-items-center rounded-full bg-navy-900 text-xs font-semibold text-white">
            {initials}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-7xl p-4 sm:p-6 print:max-w-none print:p-0">
        <ErrorBoundary key={pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>

      <ConfirmDialog
        open={confirmReset}
        title="Reset demo data?"
        message="All changes made in this demo will be replaced with the original sample data."
        confirmLabel="Reset"
        danger
        onConfirm={resetDemo}
        onCancel={() => setConfirmReset(false)}
      />
    </div>
  )
}
