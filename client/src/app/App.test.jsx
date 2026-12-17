import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import App from './App.jsx'
import { NAV_ITEMS } from './navigation.js'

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
