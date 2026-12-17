import { STATUS } from '../lib/billing.js'
import Badge from './Badge.jsx'

const TONES = { [STATUS.PAID]: 'green', [STATUS.PARTIAL]: 'amber', [STATUS.DUE]: 'red' }

export default function StatusBadge({ status }) {
  return <Badge tone={TONES[status]}>{status}</Badge>
}
