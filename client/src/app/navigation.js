import {
  LuChartColumn, LuFileText, LuLayoutDashboard, LuPackage,
  LuSettings, LuUsers, LuWallet,
} from 'react-icons/lu'

export const NAV_ITEMS = [
  { path: '/', label: 'Dashboard', icon: LuLayoutDashboard },
  { path: '/products', label: 'Products', icon: LuPackage },
  { path: '/customers', label: 'Customers', icon: LuUsers },
  { path: '/bills', label: 'Bills', icon: LuFileText },
  { path: '/payments', label: 'Payments', icon: LuWallet },
  { path: '/reports', label: 'Reports', icon: LuChartColumn },
  { path: '/settings', label: 'Settings', icon: LuSettings },
]
