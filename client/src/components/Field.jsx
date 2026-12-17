import { useId } from 'react'

const CONTROL = 'w-full rounded-lg border bg-white px-3 py-2 text-sm disabled:bg-slate-100'

// Labelled form control. Use as="select" or as="textarea" for other control types.
export default function Field({ label, error, hint, as: Control = 'input', required, className = '', ...props }) {
  const id = useId()
  const note = error || hint
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
        {required && <span className="text-red-600" aria-hidden> *</span>}
      </label>
      <Control
        id={id}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? `${id}-note` : undefined}
        className={`${CONTROL} ${error ? 'border-red-500' : 'border-slate-300'}`}
        {...props}
      />
      {note && (
        <p id={`${id}-note`} className={`mt-1 text-xs ${error ? 'text-red-600' : 'text-slate-500'}`}>{note}</p>
      )}
    </div>
  )
}
