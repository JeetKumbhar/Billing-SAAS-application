import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import App from './App.jsx'
import { NAV_ITEMS } from './navigation.js'
import { ADMIN_NAV } from '../admin/adminNav.js'
import { signInAdminDemo } from '../admin/adminSession.js'

const render = (path) =>
  renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )

describe('app routes', () => {
  it.each(NAV_ITEMS)('renders $label at $path', ({ path, label }) => {
    const html = render(path)
    expect(html).toContain(`>${label}</h1>`)
    expect(html).toContain('Demo Mode')
  })

  it('shows a not-found screen for unknown paths', () => {
    expect(render('/nope')).toContain('Page not found')
  })
})

describe('admin console routes', () => {
  it('shows the demo-only login screen', () => {
    const html = render('/admin/login')
    expect(html).toContain('SaaS Admin Console')
    expect(html).toContain('There is no real sign-in here')
  })

  it.each(ADMIN_NAV)('renders $label at $path once signed in', ({ path, label }) => {
    signInAdminDemo()
    const html = render(path)
    expect(html).toContain('Admin Demo')
    expect(html).toContain('aria-label="Notifications"')
    expect(html).toContain('<h1')
    expect(html).toContain(label)
  })

  it('does not show the business navigation inside the admin console', () => {
    signInAdminDemo()
    expect(render('/admin/businesses')).not.toContain('>Payments<')
  })
})
