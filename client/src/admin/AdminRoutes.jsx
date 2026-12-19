import { Navigate, Route } from 'react-router'
import AdminOwners from './AdminOwners.jsx'
import AdminSubscriptions from './AdminSubscriptions.jsx'
import AdminActivity from './AdminActivity.jsx'
import AdminSettings from './AdminSettings.jsx'
import AdminLayout from './AdminLayout.jsx'
import AdminBusinesses from './AdminBusinesses.jsx'
import AdminBusinessDetails from './AdminBusinessDetails.jsx'
import AdminDashboard from './AdminDashboard.jsx'
import AdminLogin from './AdminLogin.jsx'
import AdminPlaceholder from './AdminPlaceholder.jsx'
import NotFound from '../pages/NotFound.jsx'

const page = (title, subtitle, step) => <AdminPlaceholder title={title} subtitle={subtitle} step={step} />

// Returned as an array so App can place these routes beside the business routes.
export const adminRoutes = [
  <Route key="login" path="admin/login" element={<AdminLogin />} />,
  <Route key="admin" path="admin" element={<AdminLayout />}>
    <Route index element={<Navigate to="dashboard" replace />} />
    <Route path="dashboard" element={<AdminDashboard />} />
    <Route path="businesses" element={<AdminBusinesses />} />
    <Route path="businesses/:id" element={<AdminBusinessDetails />} />
    <Route path="owners" element={<AdminOwners />} />
    <Route path="subscriptions" element={<AdminSubscriptions />} />
    <Route path="activity" element={<AdminActivity />} />
    <Route path="settings" element={<AdminSettings />} />
    <Route path="*" element={<NotFound />} />
  </Route>,
]
