import { HDR } from './harness.js'

// A business with a subscription, an owner and three staff roles, each already signed in.
export async function tenantOf(h, key, { plan, sub } = {}) {
  const business = h.make.business({ slug: key, name: `Tenant ${key.toUpperCase()}` })
  const subscription = h.make.subscription(business, { ...(plan ? { plan: h.make.plan({ code: `plan-${key}`, ...plan }) } : {}), ...sub })
  const mk = (suffix, role, permissions = {}) => {
    const user = h.make.user({ email: `${suffix}-${key}@demo.invalid` })
    return { user, membership: h.make.membership(user, business, { role, isPrimaryOwner: role === 'OWNER', permissions }), email: user.email }
  }
  const owner = mk('owner', 'OWNER')
  business.primaryOwnerMembershipId = owner.membership.id
  const people = { owner, manage: mk('manage', 'STAFF', { 'products.manage': true }), tax: mk('tax', 'STAFF', { 'products.manage': true, 'tax.manage': true }), viewer: mk('viewer', 'STAFF') }
  const agents = {}
  for (const [name, who] of Object.entries(people)) {
    agents[name] = h.agent()
    const r = await h.login(agents[name], who.email)
    if (r.status !== 200) throw new Error(`login failed for ${who.email}: ${JSON.stringify(r.body)}`)
  }
  const call = (agent, method, url, body) => agent[method](`/api/v1${url}`).set(HDR).send(body ?? {})
  return { key, business, subscription, people, agents, owner: agents.owner, call }
}
