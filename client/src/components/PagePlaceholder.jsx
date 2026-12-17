import Card from './Card.jsx'
import PageHeader from './PageHeader.jsx'
import { EmptyState } from './states.jsx'

// Temporary body for screens that a later phase builds.
export default function PagePlaceholder({ title, subtitle, phase }) {
  return (
    <>
      <PageHeader title={title} subtitle={subtitle} />
      <Card>
        <EmptyState title="Nothing here yet" message={`This screen is built in Phase ${phase}.`} />
      </Card>
    </>
  )
}
