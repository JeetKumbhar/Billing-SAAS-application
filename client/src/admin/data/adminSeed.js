// Fictional Admin demo data. Dates are relative to the day of seeding or reset.
import { daysBefore } from '../../lib/dates.js'

export const ACTOR = 'SaaS Admin'

const PLANS = [
  ['plan-starter', 'Starter', 49900, 499000, 50, 1, 100, ['Billing and invoices', 'Basic reports']],
  ['plan-growth', 'Growth', 99900, 999000, 200, 5, 500, ['Everything in Starter', 'Staff accounts', 'Payment tracking']],
  ['plan-professional', 'Professional', 199900, 1999000, 1000, 20, 2048, ['Everything in Growth', 'Priority support', 'Advanced reports']],
]

// [name, type, owner, email prefix, plan, days since registration, business status,
//  subscription status, expiry in days from today, usage: products, customers, bills, payments, staff, storage MB]
const BUSINESSES = [
  ['Sarthak Traders', 'Building Materials', 'Rahul Patil', 'sarthak', 3, 148, 'Active', 'Active', 120, [24, 6, 30, 26, 2, 95]],
  ['Shree Cement Co.', 'Building Materials', 'Priya Sharma', 'shreecement', 2, 133, 'Active', 'Active', 45, [88, 41, 212, 190, 3, 240]],
  ['Galaxy Hardware', 'Hardware', 'Rakesh Yadav', 'galaxyhw', 1, 118, 'Active', 'Expired', -12, [47, 63, 301, 280, 1, 96]],
  ['Om Traders', 'General Store', 'Sneha Gupta', 'omtraders', 2, 104, 'Suspended', 'Suspended', 60, [120, 75, 410, 388, 4, 310]],
  ['Vikash Stores', 'General Store', 'Amit Kumar', 'vikashstores', 1, 90, 'Active', 'Active', 9, [33, 29, 140, 131, 1, 58]],
  ['Patel Electricals', 'Electrical', 'Neha Patel', 'patelelec', 3, 76, 'Active', 'Active', 200, [310, 120, 520, 498, 9, 880]],
  ['Kiran Agro Supplies', 'Agri Inputs', 'Kiran Joshi', 'kiranagro', 2, 61, 'Active', 'Trial', 6, [41, 22, 64, 55, 2, 70]],
  ['Metro Paints', 'Paint Shop', 'Farhan Shaikh', 'metropaints', 1, 47, 'Active', 'Active', 82, [28, 35, 98, 90, 1, 44]],
  ['Deccan Tiles', 'Tiles and Sanitary', 'Meera Nair', 'deccantiles', 2, 33, 'Suspended', 'Active', 150, [76, 18, 52, 47, 2, 120]],
  ['Sai Pipes and Fittings', 'Plumbing', 'Suresh Kale', 'saipipes', 1, 21, 'Active', 'Expired', -3, [19, 12, 27, 22, 1, 30]],
  ['Lotus Stationers', 'Stationery', 'Anita Deshmukh', 'lotusstationers', 1, 9, 'Pending Activation', 'Trial', 21, [0, 0, 0, 0, 0, 2]],
  ['Bharat Steel Mart', 'Steel', 'Imran Qureshi', 'bharatsteel', 3, 3, 'Pending Activation', 'Trial', 11, [0, 0, 0, 0, 0, 1]],
]

// Extra recent events: [minutes ago, action, business number, description]
const EXTRA_EVENTS = [
  [95, 'Expiry extended', 2, 'Extended subscription expiry for Shree Cement Co. by 30 days'],
  [190, 'Plan changed', 6, 'Changed plan for Patel Electricals: Growth to Professional'],
  [300, 'Business suspended', 4, 'Suspended Om Traders. Reason: Payment overdue'],
  [1500, 'Owner edited', 5, 'Updated contact details for owner Amit Kumar'],
  [2900, 'Business edited', 1, 'Updated business details: Sarthak Traders'],
  [4300, 'Subscription marked expired', 3, 'Marked subscription expired for Galaxy Hardware'],
]

const stamp = (today, daysAgo, hour) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo, hour, 0).toISOString()
const num = (prefix, n, width = 4) => `${prefix}-${String(n).padStart(width, '0')}`

export function createAdminSeed(today = new Date()) {
  const plans = PLANS.map(([id, name, monthlyPaise, annualPaise, productLimit, staffLimit, storageMb, features]) => ({
    id, name, monthlyPaise, annualPaise, productLimit, staffLimit, storageMb, features, active: true,
  }))
  const businesses = []
  const owners = []
  const subscriptions = []
  const usage = []
  const events = []

  BUSINESSES.forEach(([name, type, owner, slug, plan, age, status, subStatus, expiry, use], index) => {
    const n = index + 1
    const businessId = num('BIZ', 1000 + n, 4)
    const ownerId = num('OWN', 1000 + n, 4)
    const registeredOn = daysBefore(today, age)
    businesses.push({
      id: businessId, name, type, ownerId, email: `${slug}@example.com`,
      phone: `+91 00000 1${String(n).padStart(4, '0')}`, address: `${n} Demo Road, Sample City`, registeredOn, status,
    })
    owners.push({
      id: ownerId, name: owner, email: `owner.${slug}@example.com`, mobile: `+91 00000 2${String(n).padStart(4, '0')}`,
      businessId, createdOn: registeredOn, status: name === 'Om Traders' ? 'Disabled' : 'Active',
    })
    subscriptions.push({
      id: num('SUB', n), businessId, planId: PLANS[plan - 1][0], startDate: registeredOn,
      expiryDate: daysBefore(today, -expiry), status: subStatus,
    })
    usage.push({ businessId, products: use[0], customers: use[1], bills: use[2], payments: use[3], staff: use[4], storageMb: use[5] })
    events.push({ at: stamp(today, age, 9), action: 'Business created', businessId, ownerId, description: `Created new business: ${name}` })
    events.push({ at: stamp(today, age, 10), action: 'Owner created', businessId, ownerId, description: `Created owner account: ${owner} for ${name}` })
  })

  EXTRA_EVENTS.forEach(([minutes, action, number, description]) => {
    const business = businesses[number - 1]
    events.push({ at: new Date(today.getTime() - minutes * 60000).toISOString(), action, businessId: business.id, ownerId: business.ownerId, description })
  })

  const activity = events
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((event, i) => ({ id: num('ACT', i + 1), actor: ACTOR, ...event }))

  return { plans, businesses, owners, subscriptions, usage, activity }
}
