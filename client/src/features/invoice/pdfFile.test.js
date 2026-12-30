import { describe, expect, it } from 'vitest'
import { invoicePdfName } from './pdfFile.js'

describe('invoice PDF file name', () => {
  it('uses customer name and bill date', () => {
    expect(invoicePdfName('Jeet Kumbhar', '2026-12-25')).toBe('Jeet-Kumbhar-2026-12-25.pdf')
  })
  it('removes unsafe characters', () => {
    expect(invoicePdfName('A/B: "Co." <x>', '2026-01-02')).toBe('A-B-Co-x-2026-01-02.pdf')
  })
  it('falls back for walk-in bills and missing dates', () => {
    expect(invoicePdfName(undefined, '2026-12-25')).toBe('Walk-in-customer-2026-12-25.pdf')
    expect(invoicePdfName('Rahul', undefined)).toBe('Rahul-invoice.pdf')
  })
})
