import { useEffect, useId, useRef } from 'react'
import { LuX } from 'react-icons/lu'

// Native <dialog> gives focus trapping and Escape-to-close.
export default function Modal({ open, title, onClose, children, footer }) {
  const ref = useRef(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose() }}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl p-0 shadow-xl backdrop:bg-slate-900/50"
    >
      {open && (
        <div className="p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
            <button type="button" aria-label="Close" className="rounded p-1 hover:bg-slate-100" onClick={onClose}>
              <LuX className="size-5" />
            </button>
          </div>
          {children}
          {footer && <div className="mt-5 flex justify-end gap-2">{footer}</div>}
        </div>
      )}
    </dialog>
  )
}
