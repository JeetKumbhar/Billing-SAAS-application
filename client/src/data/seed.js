// Fictional demo data. Dates are relative to the day of seeding or reset.
import { billTotal } from '../lib/billing.js'
import { daysBefore } from '../lib/dates.js'
import { toPaise } from '../lib/money.js'
import { createSeedStock } from './seedStock.js'

const CATEGORY_NAMES = ['Cement', 'Steel', 'Sand', 'Aggregate', 'Bricks', 'Other']

// [name, category number, unit, rate in rupees]
const PRODUCTS = [
  ['UltraTech Cement', 1, 'Bag', 420], ['ACC Cement', 1, 'Bag', 410],
  ['Ambuja Cement', 1, 'Bag', 405], ['White Cement', 1, 'Bag', 850],
  ['TMT Bar 8mm', 2, 'Kg', 62], ['TMT Bar 10mm', 2, 'Kg', 61],
  ['TMT Bar 12mm', 2, 'Kg', 60], ['Binding Wire', 2, 'Kg', 85],
  ['River Sand', 3, 'Ton', 1150], ['M Sand', 3, 'Ton', 1200], ['Plaster Sand', 3, 'Ton', 1350],
  ['Gravel', 4, 'Ton', 1400], ['10mm Aggregate', 4, 'Ton', 1300],
  ['20mm Aggregate', 4, 'Ton', 1250], ['40mm Aggregate', 4, 'Ton', 1180],
  ['Red Bricks', 5, 'Pc', 7.5], ['Fly Ash Bricks', 5, 'Pc', 6.5],
  ['RCC Blocks', 5, 'Pc', 42], ['AAC Blocks', 5, 'Pc', 65],
  ['Wall Putty', 6, 'Bag', 780], ['Waterproofing Liquid', 6, 'Litre', 240],
  ['PVC Pipe 4 inch', 6, 'Metre', 210], ['Roofing Sheet', 6, 'Pc', 620], ['Tile Adhesive', 6, 'Bag', 390],
]

const CUSTOMERS = [
  ['Rahul Patil', '12 Sample Nagar'], ['Priya Sharma', '4 Demo Colony'],
  ['Rakesh Yadav', '27 Example Road'], ['Sneha Gupta', '8 Test Lane'],
  ['Amit Kumar', '15 Mock Street'], ['Vikash Singh', '31 Placeholder Chowk'],
]

// One entry per bill, oldest first: days before today.
const BILL_AGES = [
  165, 154, 141, 133, 120, 112, 101, 92, 84, 73, 66, 58, 49, 43, 36,
  29, 26, 24, 21, 19, 16, 14, 12, 10, 8, 6, 4, 3, 1, 0,
]
// Typical quantity for each unit.
// Demo GST values by category number: [HSN, rate]. Fictional demo configuration, not tax advice.
// Illustrative demo GST settings, defined here explicitly for a few products only: name -> [HSN/SAC, rate %].
// Every other product is deliberately "Not configured" and cannot be used on a GST invoice until the owner sets
// its rate. These are NOT tax advice: the real HSN/SAC and rate must come from a qualified tax professional.
export const ILLUSTRATIVE_GST = {
  'UltraTech Cement': ['2523', 18], 'ACC Cement': ['2523', 18], 'Ambuja Cement': ['2523', 18], 'White Cement': ['2523', 18],
  'TMT Bar 8mm': ['7214', 18], 'TMT Bar 10mm': ['7214', 18], 'TMT Bar 12mm': ['7214', 18],
  'River Sand': ['2505', 5], 'M Sand': ['2505', 5], 'Plaster Sand': ['2505', 5], 'Red Bricks': ['6904', 5], 'Fly Ash Bricks': ['6904', 5],
}
// Fictional customers with GST details: customer number -> [GSTIN, state code]. Others have none.
const CUSTOMER_GST = { 1: ['', '27'], 2: ['27ABCDE1234F1Z5', '27'], 3: ['29ABCDE1234F1Z3', '29'] }

const QTY = { Bag: 10, Kg: 100, Ton: 2, Pc: 500, Litre: 5, Metre: 20 }
const METHODS = ['Cash', 'UPI', 'Bank transfer']
const id = (prefix, n) => `${prefix}-${n}`

export function createSeed(today = new Date()) {
  const categories = CATEGORY_NAMES.map((name, i) => ({ id: id('cat', i + 1), name, active: true }))
  const products = PRODUCTS.map(([name, category, unit, rate], i) => ({
    id: id('prd', i + 1), name, categoryId: id('cat', category), unit,
    ratePaise: toPaise(rate), description: '', active: true,
    hsn: ILLUSTRATIVE_GST[name]?.[0] ?? '', gstRate: ILLUSTRATIVE_GST[name]?.[1] ?? null,
    image: { src: `/demo-products/${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.webp`, name: `${name} (demo image)` },
  }))
  const customers = CUSTOMERS.map(([name, address], i) => ({
    id: id('cus', i + 1), name, mobile: `+91 00000 0000${i + 1}`, address: `${address}, Sample City`,
    billingAddress: '', gstin: CUSTOMER_GST[i + 1]?.[0] ?? '', stateCode: CUSTOMER_GST[i + 1]?.[1] ?? '',
  }))

  const item = (productNumber, qty) => {
    const { id: productId, name, unit, ratePaise } = products[productNumber - 1]
    return { productId, name, unit, ratePaise, qty }
  }

  const bills = []
  const payments = []
  BILL_AGES.forEach((age, index) => {
    const number = index + 1
    // ST-0018 is the roadmap reference invoice: total 27,500, paid 15,000.
    const reference = number === 18
    const items = reference
      ? [item(1, 50), item(17, 1000)]
      : [0, 1, 2].slice(0, 1 + (index % 3)).map((line) => {
          // Cement, bricks and river sand recur so they rank as frequently sold.
          const productNumber = line === 0 ? [1, 16, 9][index % 3] : ((index * 5 + line * 7) % 24) + 1
          const qty = QTY[products[productNumber - 1].unit] * (1 + (index % 2))
          return item(productNumber, qty)
        })
    const bill = {
      id: id('bill', number),
      number: `ST-${String(number).padStart(4, '0')}`,
      date: daysBefore(today, age),
      customerId: reference ? 'cus-1' : id('cus', (index % 6) + 1),
      items,
    }
    bills.push(bill)

    const total = billTotal(items)
    let paid = total
    if (reference) paid = toPaise(15000)
    else if (number % 7 === 0) paid = 0
    else if (number % 4 === 0) paid = Math.round(total / 200) * 100
    if (paid > 0) {
      payments.push({
        id: id('pay', number), billId: bill.id, amountPaise: paid,
        date: bill.date, method: METHODS[index % 3], reference: '',
      })
    }
  })

  const users = [{ id: 'usr-1', name: 'Rohit Sharma', role: 'Owner' }]
  const stock = createSeedStock(products, bills, users, today)

  return {
    business: {
      name: 'Sarthak Traders', tagline: 'Retail Billing System',
      address: 'Shop No. 12, Main Market, Sample City', phone: '+91 00000 00000',
      autoInvoiceDemo: false,
      // Invoice header and footer details. Fictional demo values only: the bank details are masked.
      proprietor: 'Rohit Sharma (Demo)', invocation: '॥ श्री गणेशाय नमः ॥', invoiceTagline: 'BUILDING MATERIAL SUPPLIERS',
      pan: 'ABCDE1234F', bankName: 'Demo Bank (Sample Branch)', bankAccount: 'XXXXXXXX1234', bankIfsc: 'DEMO0001234',
      paymentTerms: 'Payment is due within 15 days of the bill date.',
      lateInterestClause: '15% interest will be charged if payment is not made within 15 days from the date of this bill.',
      logo: null, invoicePrefix: 'ST', notes: 'Thank you for your business!',
      // Fictional test GSTIN. GST invoicing starts switched off so existing bills stay non-GST.
      gst: { enabled: false, gstin: '27ABCDE1234F1Z5', legalName: 'Sarthak Traders (Demo)', address: 'Shop No. 12, Main Market, Sample City', stateCode: '27' },
    },
    users,
    categories,
    products: stock.products,
    stockMovements: stock.stockMovements,
    customers,
    bills,
    payments,
    reminders: [],
    messageEvents: [],
  }
}
