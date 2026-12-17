import { useCallback, useRef, useState } from 'react'
import { ToastContext } from './toastContext.js'

const TONES = { success: 'bg-green-700', error: 'bg-red-700', info: 'bg-navy-900' }

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const nextId = useRef(0)

  // showToast('Saved', 'success')
  const showToast = useCallback((message, tone = 'info') => {
    const id = ++nextId.current
    setToasts((current) => [...current, { id, message, tone }])
    setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 4000)
  }, [])

  return (
    <ToastContext.Provider value={showToast}>
      {children}
      <div aria-live="polite" className="no-print fixed bottom-4 right-4 z-50 flex flex-col gap-2">
        {toasts.map((toast) => (
          <div key={toast.id} className={`rounded-lg px-4 py-3 text-sm text-white shadow-lg ${TONES[toast.tone]}`}>
            {toast.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
