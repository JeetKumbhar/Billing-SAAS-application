import { useEffect, useRef, useState } from 'react'
import { LuBell } from 'react-icons/lu'

// Bell and panel. Alert content is added with the Admin dashboard and activity steps.
export default function AdminNotifications() {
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
      <button type="button" aria-label="Notifications" aria-expanded={open} aria-haspopup="true" className="rounded-lg p-2 hover:bg-slate-100" onClick={() => setOpen(!open)}>
        <LuBell className="size-5" />
      </button>
      {open && (
        <div role="region" aria-label="Notifications" className="absolute right-0 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-4 shadow-xl">
          <p className="font-semibold">Notifications</p>
          <p className="mt-1 text-sm text-slate-500">No alerts yet. Subscription and activation alerts appear here in a later step (demo data).</p>
        </div>
      )}
    </div>
  )
}
