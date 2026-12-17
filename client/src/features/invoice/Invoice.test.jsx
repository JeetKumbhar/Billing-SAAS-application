import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { createSeed } from '../../data/seed.js'
import { selectBills } from '../../data/selectors.js'
import Invoice from './Invoice.jsx'

const data = createSeed(new Date(2026, 11, 17))

describe('invoice', () => {
  it('shows the ST-0018 reference figures', () => {
    const bill = selectBills(data).find((b) => b.number === 'ST-0018')
    const html = renderToStaticMarkup(<Invoice business={data.business} bill={bill} />)
    const parts = ['ST-0018', 'Rahul Patil', '₹27,500', '₹15,000', '₹12,500', 'Partially Paid']
    parts.forEach((part) => expect(html).toContain(part))
  })
})
