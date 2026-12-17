import { Link } from 'react-router'
import { EmptyState } from '../components/states.jsx'

export default function NotFound() {
  return (
    <EmptyState
      title="Page not found"
      message="Check the address, or go back to the dashboard."
      action={<Link to="/" className="text-sm font-semibold text-brand-600">Go to Dashboard</Link>}
    />
  )
}
