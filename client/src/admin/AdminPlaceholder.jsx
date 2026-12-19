import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import { EmptyState } from '../components/states.jsx'

// Temporary body for Admin screens that a later step of Phase 12 builds.
export default function AdminPlaceholder({ title, subtitle, step }) {
  return (
    <>
      <PageHeader title={title} subtitle={subtitle} />
      <Card><EmptyState title="Nothing here yet" message={`This screen is built in step ${step}.`} /></Card>
    </>
  )
}
