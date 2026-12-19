import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import ProductImage from './ProductImage.jsx'

const html = (product, size) => renderToStaticMarkup(<ProductImage product={product} size={size} />)

describe('ProductImage', () => {
  it('shows the bundled image with the product name as alt text', () => {
    const out = html({ name: 'Ultratech Cement', image: { src: '/demo/cement.webp' } })
    expect(out).toContain('src="/demo/cement.webp"')
    expect(out).toContain('alt="Ultratech Cement"')
    expect(out).toContain('loading="lazy"')
  })

  it('shows a placeholder, not an image, when the product has none', () => {
    const out = html({ name: 'TMT Bar', image: null })
    expect(out).not.toContain('<img')
    expect(out).toContain('aria-hidden')
  })

  it('has no click behaviour and uses the right size', () => {
    const out = html({ name: 'Sand', image: { src: '/demo/sand.webp' } }, 'card')
    expect(out).not.toContain('onclick')
    expect(out).not.toContain('<button')
    expect(out).toContain('h-24')
    expect(html({ name: 'Sand', image: null })).toContain('size-10')
  })
})
