import { LuActivity, LuBuilding2, LuCreditCard, LuKeyRound, LuLayoutDashboard, LuSettings } from 'react-icons/lu'

export const ADMIN_ACTOR = { name: 'SaaS Admin', initials: 'SA' }

export const ADMIN_NAV = [
  { path: '/admin/dashboard', label: 'Dashboard', icon: LuLayoutDashboard },
  { path: '/admin/businesses', label: 'Businesses', icon: LuBuilding2 },
  { path: '/admin/owners', label: 'Owners', icon: LuKeyRound },
  { path: '/admin/subscriptions', label: 'Subscriptions', icon: LuCreditCard },
  { path: '/admin/activity', label: 'Activity', icon: LuActivity },
  { path: '/admin/settings', label: 'Settings', icon: LuSettings },
]
