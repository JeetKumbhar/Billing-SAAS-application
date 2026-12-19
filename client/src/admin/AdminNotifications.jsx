import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { LuBell } from 'react-icons/lu'
import { selectNotifications } from './data/adminSelectors.js'
import { useAdminData } from './data/adminStore.js'

const DOT = { expired: 'bg-red-500', expiring: 'bg-amber-500', pending: 'bg-brand-600' }

export default function AdminNotifications() {
  const alerts = selectNotifications(useAdminData())
  const [open, setOpen] = useState(false)
  const box = useRef(null)

  useEffect(() => {
    if (!open) return
    const close = (event) => {
      if (event.type === 'keydown' ? event.key === 'Escape' : !box.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('keydown', close)
    document.addEventListener('mousedown', close)
    return () => {
      document.removeEventListener('keydown', close)
      document.removeEventListener('mousedown', close)
    }
  }, [open])

  return (
    <div ref={box} className="relative">
      <button type="button" aria-label={`Notifications${alerts.length ? `, ${alerts.length} alerts` : ''}`} aria-expanded={open} aria-haspopup="true" className="relative rounded-lg p-2 hover:bg-slate-100" onClick={() => setOpen(!open)}>
        <LuBell className="size-5" />
        {alerts.length > 0 && <span aria-hidden className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{alerts.length}</span>}
      </button>
      {open && (
        <div role="region" aria-label="Notifications" className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
          <p className="px-1 font-semibold">Notifications</p>
          {alerts.length ? (
            <ul className="mt-1 max-h-80 divide-y divide-slate-100 overflow-y-auto">
              {alerts.map((a) => (
                <li key={a.id}>
                  <Link to={a.to} onClick={() => setOpen(false)} className="flex gap-2 rounded-lg px-1 py-2 hover:bg-slate-50">
                    <span className={`mt-1.5 size-2 shrink-0 rounded-full ${DOT[a.kind]}`} aria-hidden />
                    <span><span className="block text-sm font-medium">{a.title}</span><span className="block text-xs text-slate-500">{a.text}</span></span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="mt-1 px-1 text-sm text-slate-500">No alerts right now.</p>}
          <Link to="/admin/activity" onClick={() => setOpen(false)} className="mt-2 block border-t border-slate-100 px-1 pt-2 text-sm font-semibold text-brand-600">View all activity</Link>
        </div>
      )}
    </div>
  )
}
