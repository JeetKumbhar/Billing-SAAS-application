import { LuInbox, LuLoaderCircle, LuTriangleAlert } from 'react-icons/lu'
import Button from './Button.jsx'

function State({ icon: Icon, title, message, children, spin, role }) {
  return (
    <div role={role} className="flex flex-col items-center gap-2 px-4 py-12 text-center">
      <Icon className={`size-8 text-slate-400 ${spin ? 'animate-spin' : ''}`} aria-hidden />
      <p className="font-semibold">{title}</p>
      {message && <p className="max-w-sm text-sm text-slate-500">{message}</p>}
      {children}
    </div>
  )
}

export function LoadingState({ title = 'Loading…' }) {
  return <State role="status" icon={LuLoaderCircle} title={title} spin />
}

export function EmptyState({ title, message, action }) {
  return <State icon={LuInbox} title={title} message={message}>{action}</State>
}

export function ErrorState({ title = 'Something went wrong', message, onRetry }) {
  return (
    <State role="alert" icon={LuTriangleAlert} title={title} message={message}>
      {onRetry && <Button variant="secondary" onClick={onRetry}>Try again</Button>}
    </State>
  )
}
