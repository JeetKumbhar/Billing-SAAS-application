import { Route, Routes } from 'react-router'
import AppShell from './AppShell.jsx'
import { ToastProvider } from '../components/Toast.jsx'
import Dashboard from '../pages/Dashboard.jsx'
import Products from '../pages/Products.jsx'
import Customers from '../pages/Customers.jsx'
import CustomerDetail from '../pages/CustomerDetail.jsx'
import BillDetail from '../pages/BillDetail.jsx'
import Bills from '../pages/Bills.jsx'
import Payments from '../pages/Payments.jsx'
import Reports from '../pages/Reports.jsx'
import Settings from '../pages/Settings.jsx'
import NewBill from '../pages/NewBill.jsx'
import StockHistory from '../pages/StockHistory.jsx'
import NotFound from '../pages/NotFound.jsx'
import { adminRoutes } from '../admin/AdminRoutes.jsx'

export default function App() {
  return (
    <ToastProvider>
      <Routes>
        {adminRoutes}
        <Route element={<AppShell />}>
          <Route index element={<Dashboard />} />
          <Route path="products" element={<Products />} />
          <Route path="products/stock-history" element={<StockHistory />} />
          <Route path="customers" element={<Customers />} />
          <Route path="customers/:customerId" element={<CustomerDetail />} />
          <Route path="bills" element={<Bills />} />
          <Route path="billing/new" element={<NewBill />} />
          <Route path="bills/:billId" element={<BillDetail />} />
          <Route path="payments" element={<Payments />} />
          <Route path="reports" element={<Reports />} />
          <Route path="settings" element={<Settings />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </ToastProvider>
  )
}
