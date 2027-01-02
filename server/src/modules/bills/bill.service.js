import { errors } from '../../lib/errors.js'
import { gstinError, stateName } from '../../lib/gst.js'
import { truncateIp } from '../../lib/identity.js'
import { hasPermission } from '../../lib/permissions.js'
import { localDate, startOfLocalMonth } from '../../lib/time.js'
import { ROUNDING_RULE, computeLine, paymentStatusOf, summarize } from '../../lib/tax.js'
import { amountInWords } from '../../lib/words.js'
import { createCustomerService } from '../customers/customer.service.js'
import { createStockLedger } from '../inventory/stock.ledger.js'
import { hashRequest } from '../inventory/inventory.queries.js'
import { assertWithinLimit } from '../subscriptions/entitlements.js'
import { flattenAddress } from './bill.queries.js'

const WHOLE_UNITS = ['bag', 'pc'] // the demo's rule: these units are sold in whole numbers only
const isDup = (err) => err?.code === 11000
const KEY_RX = /^[A-Za-z0-9_-]{8,64}$/

// What can happen to a bill once it is saved (decided for Phase 25; a tax professional should confirm before real use):
//   * A saved (FINAL) bill is immutable: items, rates, taxes, totals and the customer/seller snapshots never change.
//   * VOID is the only cancellation. It is allowed only while nothing has been paid (paid = 0). It puts stock back through new
//     compensating movements, keeps the invoice number, and keeps the bill visible and printable as VOID.
//   * There are no partial returns, credit notes or refunds in this phase. A paid bill must have its payments reversed first (Phase 26).
export function registerBillUsage({ usage, bills, clock, businesses }) {
  usage.register('maxBillsPerMonth', async (businessId) => {
    const b = await businesses.findById(businessId)
    return bills.countSince(businessId, startOfLocalMonth(clock.now(), b?.timezone ?? 'Asia/Kolkata'))
  })
}

export function createBillService(deps) {
  const { bills, products, categories, businesses, counters, stockMovements, audit, uow, clock } = deps
  const customerSvc = createCustomerService(deps)
  const ledger = createStockLedger({ products, stockMovements, clock })
  const now = () => clock.now()
  const record = (actor, entry, opts) =>
    audit.record({ at: new Date(now()), actorUserId: actor.userId, actorRole: actor.role, businessId: actor.businessId, outcome: 'SUCCESS', requestId: actor.requestId ?? null, ip: truncateIp(actor.ip), metadata: {}, ...entry }, opts)

  const view = (b) => ({
    id: b.id, number: b.number, date: b.date, status: b.status, invoiceType: b.invoiceType,
    customer: { id: b.customerId, name: b.customerSnapshot?.name, mobile: b.customerSnapshot?.mobile },
    itemCount: b.itemCount, subtotalPaise: b.subtotalPaise, taxTotalPaise: b.taxTotalPaise, totalPaise: b.totalPaise,
    paidPaise: b.paidPaise, duePaise: b.duePaise, paymentStatus: b.paymentStatus, createdAt: b.createdAt, version: b.version,
  })
  const detail = (b) => ({
    ...view(b),
    customerSnapshot: b.customerSnapshot, sellerSnapshot: b.sellerSnapshot, placeOfSupply: b.placeOfSupply, supplyType: b.supplyType,
    transportName: b.transportName, challanNo: b.challanNo, vehicleNo: b.vehicleNo, paymentDueDate: b.paymentDueDate,
    items: b.items, taxSummary: b.taxSummary, roundingRule: b.roundingRule,
    voidedAt: b.voidedAt, voidReason: b.voidReason,
  })

  // Problems with the chosen GST profile are explained in words the owner can act on.
  function gstProfile(business, actor) {
    if (actor.subscription?.features?.gst !== true) throw errors.featureLocked('gst')
    const g = business.gst ?? {}
    const problems = []
    if (g.enabled !== true) problems.push('GST invoicing is not switched on for this business')
    if (!g.gstin || gstinError(g.gstin)) problems.push('the business GSTIN is missing or not in the standard format')
    else if (g.stateCode !== g.gstin.slice(0, 2)) problems.push('the business state does not match its GSTIN')
    if (!g.legalName) problems.push('the registered business name is missing')
    if (problems.length) throw errors.validation({ invoiceType: `GST invoice is not available: ${problems.join('; ')}. The owner can complete the GST profile in Settings, or choose Non-GST Invoice.` })
    return g
  }

  const sellerSnapshot = (business, gst) => ({
    name: business.name, proprietor: business.proprietor ?? null, mobile: business.contact?.mobile ?? null, address: flattenAddress(business.address),
    invocation: business.invocation ?? null, tagline: business.tagline ?? null, pan: business.pan ?? null,
    bank: { bankName: business.bank?.bankName ?? null, accountMasked: business.bank?.accountMasked ?? null, ifsc: business.bank?.ifsc ?? null },
    paymentTerms: business.invoice?.paymentTerms ?? null, lateInterestClause: business.invoice?.lateInterestClause ?? null, notes: business.invoice?.notes ?? null,
    ...(gst ? { gstin: gst.gstin, legalName: gst.legalName, gstAddress: gst.address ?? null, stateCode: gst.stateCode } : {}),
  })

  // The server works every figure out from the saved product and the chosen quantity and rate. Returns the lines or throws every
  // problem at once, keyed like `items.2.qtyMilli`, so the screen can mark the right line.
  function priceLines({ body, prodById, catById, invoiceType, supplyType, actor }) {
    const problems = {}
    const lines = body.items.map((it, i) => {
      const at = (f) => `items.${i}.${f}`
      const p = prodById.get(it.productId)
      if (!p) { problems[at('productId')] = 'This product was not found in your business.'; return null }
      if (!p.active || catById.get(p.categoryId)?.active === false) { problems[at('productId')] = `${p.name} is no longer active. Remove it from the bill.`; return null }
      if (WHOLE_UNITS.includes(String(p.unit).toLowerCase()) && it.qtyMilli % 1000 !== 0) problems[at('qtyMilli')] = `${p.unit} must be a whole number.`
      const applied = it.appliedRatePaise ?? p.sellingRatePaise
      if (applied !== p.sellingRatePaise && !hasPermission(actor, 'bills.editRate')) problems[at('appliedRatePaise')] = 'You do not have permission to change the rate on a bill.'
      if (invoiceType === 'GST' && (p.gstRateBp === null || p.gstRateBp === undefined)) problems[at('gstRate')] = `GST rate not set for ${p.name}. Set it on the Products page, or choose Non-GST Invoice.`
      const gstRateBp = invoiceType === 'GST' ? p.gstRateBp ?? null : null
      const calc = computeLine({ appliedRatePaise: applied, qtyMilli: it.qtyMilli, gstRateBp, supplyType })
      if (calc.tooLarge) { problems[at('qtyMilli')] = 'This line amount is too large.'; return null }
      return { product: p, input: it, applied, gstRateBp, calc }
    })
    if (Object.keys(problems).length) {
      if (Object.keys(problems).some((k) => k.endsWith('appliedRatePaise')) && Object.keys(problems).every((k) => k.endsWith('appliedRatePaise'))) throw errors.forbidden(Object.values(problems)[0])
      throw errors.validation(problems)
    }
    return lines
  }

  async function createInTransaction(actor, body, key, hash, session) {
    const opts = { session }
    const again = await bills.findByIdempotencyKey(actor.businessId, key, opts)
    if (again) return { bill: again, replayed: true }

    const business = await businesses.findById(actor.businessId, opts)
    const tz = business.timezone ?? 'Asia/Kolkata'
    const today = localDate(now(), tz)
    const date = body.date ?? today
    if (date > today) throw errors.validation({ date: 'Choose today or an earlier date.' })
    if (body.paymentDueDate && body.paymentDueDate < date) throw errors.validation({ paymentDueDate: 'Choose a due date on or after the bill date.' })
    assertWithinLimit(actor.subscription, 'maxBillsPerMonth', await bills.countSince(actor.businessId, startOfLocalMonth(now(), tz)), 1)

    const gst = body.invoiceType === 'GST' ? gstProfile(business, actor) : null
    if (!gst && body.placeOfSupplyStateCode) throw errors.validation({ placeOfSupplyStateCode: 'Place of supply applies to GST invoices only.' })

    const { customer, snapshot } = await customerSvc.resolveForBill(actor, { customerId: body.customerId, draft: body.newCustomer }, opts)
    let placeOfSupply = null; let supplyType = null
    if (gst) {
      const code = body.placeOfSupplyStateCode ?? customer.stateCode ?? gst.stateCode
      placeOfSupply = { stateCode: code, stateName: stateName(code) }
      supplyType = code === gst.stateCode ? 'INTRA' : 'INTER'
    }

    const ids = [...new Set(body.items.map((i) => i.productId))]
    const found = await products.findManyByIds(actor.businessId, ids)
    const cats = await categories.findManyByIds(actor.businessId, found.map((p) => p.categoryId))
    const lines = priceLines({ body, prodById: new Map(found.map((p) => [p.id, p])), catById: new Map(cats.map((c) => [c.id, c])), invoiceType: body.invoiceType, supplyType, actor })
    const items = lines.map((l, i) => ({
      lineNo: i + 1, productId: l.product.id, nameSnapshot: l.product.name, unitSnapshot: l.product.unit,
      hsnSnapshot: gst ? l.product.hsn ?? null : null, gstRateBpSnapshot: l.gstRateBp,
      qtyMilli: l.input.qtyMilli, defaultRatePaise: l.product.sellingRatePaise, appliedRatePaise: l.applied,
      taxablePaise: l.calc.taxablePaise, cgstPaise: l.calc.cgstPaise, sgstPaise: l.calc.sgstPaise, igstPaise: l.calc.igstPaise, taxPaise: l.calc.taxPaise, lineTotalPaise: l.calc.lineTotalPaise,
      size: l.input.size ?? null, challanNo: l.input.challanNo ?? null, vehicleNo: l.input.vehicleNo ?? null,
    }))
    const totals = summarize(items.map((it) => ({ ...it, gstRateBp: it.gstRateBpSnapshot })), { gst: Boolean(gst) })
    if (totals.totalPaise > 10_000_000_000_000) throw errors.validation({ items: 'The bill total is too large.' })

    const series = business.invoice?.prefix || 'INV'
    const numberSeq = await counters.next(actor.businessId, `invoice:${series}`, opts) // inside this transaction: a failed bill gives the number back
    const bill = await bills.create(
      actor.businessId,
      {
        number: `${series}-${String(numberSeq).padStart(4, '0')}`, numberSeq, series, date, invoiceType: body.invoiceType,
        customerId: customer.id, customerSnapshot: snapshot, sellerSnapshot: sellerSnapshot(business, gst), placeOfSupply, supplyType,
        transportName: body.transportName ?? null, challanNo: body.challanNo ?? null, vehicleNo: body.vehicleNo ?? null, paymentDueDate: body.paymentDueDate ?? null,
        items, itemCount: items.length, taxSummary: totals.taxSummary, subtotalPaise: totals.subtotalPaise, taxTotalPaise: totals.taxTotalPaise, totalPaise: totals.totalPaise,
        roundingRule: ROUNDING_RULE, status: 'FINAL', paidPaise: 0, duePaise: totals.totalPaise, paymentStatus: paymentStatusOf(totals.totalPaise, 0),
        idempotencyKey: key, requestHash: hash, createdBy: actor.userId, version: 0,
      },
      opts,
    )
    // Stock is taken in the same transaction. If any line is short, the bill, its number, a new customer and all earlier lines are rolled back together.
    await ledger.deductForBill({ businessId: actor.businessId, actorUserId: actor.userId, inventory: actor.inventory }, bill.id, items.map((i) => ({ productId: i.productId, lineNo: i.lineNo, qtyMilli: i.qtyMilli })), opts)
    await record(actor, { action: 'bill.create', targetType: 'Bill', targetId: bill.id, metadata: { invoiceType: body.invoiceType, itemCount: items.length, newCustomer: Boolean(body.newCustomer) } }, opts)
    return { bill, replayed: false }
  }

  return {
    view, detail,

    async create(actor, body, key) {
      if (!KEY_RX.test(String(key ?? '').trim())) throw errors.validation({ 'Idempotency-Key': 'Idempotency-Key header is required (8 to 64 letters, digits, "-" or "_"; a UUID is ideal).' })
      const k = String(key).trim()
      const hash = hashRequest(body)
      const replay = (b) => {
        if (b.requestHash !== hash) throw errors.idempotencyMismatch()
        return { data: detail(b), replayed: true }
      }
      const existing = await bills.findByIdempotencyKey(actor.businessId, k)
      if (existing) return replay(existing)
      try {
        const out = await uow.run((session) => createInTransaction(actor, body, k, hash, session))
        return out.replayed ? replay(out.bill) : { data: detail(out.bill), replayed: false }
      } catch (err) {
        if (isDup(err)) {
          const winner = await bills.findByIdempotencyKey(actor.businessId, k) // two identical requests raced; the unique key picked one
          if (winner) return replay(winner)
        }
        throw err
      }
    },

    async list(actor, query) {
      const { items, total } = await bills.list(actor.businessId, query)
      return { data: items.map(view), meta: { page: query.page, pageSize: query.pageSize, total } }
    },

    async get(actor, id) {
      const b = await bills.findById(actor.businessId, id)
      if (!b) throw errors.notFound('Bill not found.')
      return detail(b)
    },

    // Everything the printed invoice needs, taken from the saved snapshots only. Nothing is recalculated and no current
    // product, customer or business data is read, so an old invoice always prints exactly as it was issued.
    async invoiceData(actor, id) {
      const b = await bills.findById(actor.businessId, id)
      if (!b) throw errors.notFound('Bill not found.')
      const gst = b.invoiceType === 'GST'
      return {
        id: b.id, number: b.number, date: b.date, status: b.status, invoiceType: b.invoiceType,
        voided: b.status === 'VOID' ? { at: b.voidedAt, reason: b.voidReason } : null,
        seller: b.sellerSnapshot, customer: b.customerSnapshot,
        placeOfSupply: b.placeOfSupply, supplyType: b.supplyType,
        transport: { transportName: b.transportName, challanNo: b.challanNo, vehicleNo: b.vehicleNo, paymentDueDate: b.paymentDueDate },
        items: b.items.map((i) => ({ ...i, gstPercent: gst && i.gstRateBpSnapshot !== null ? i.gstRateBpSnapshot / 100 : null })),
        taxSummary: gst ? b.taxSummary.map((t) => ({ ...t, ratePercent: t.rateBp / 100 })) : [],
        totals: { subtotalPaise: b.subtotalPaise, taxTotalPaise: b.taxTotalPaise, totalPaise: b.totalPaise, paidPaise: b.paidPaise, duePaise: b.duePaise },
        paymentStatus: b.paymentStatus, amountInWords: amountInWords(b.totalPaise), roundingRule: b.roundingRule,
      }
    },

    async void(actor, id, { reason }) {
      const current = await bills.findById(actor.businessId, id)
      if (!current) throw errors.notFound('Bill not found.')
      if (current.status === 'VOID') throw errors.conflict('This bill is already void.')
      if (current.paidPaise > 0) throw errors.conflict('This bill has payments. Reverse the payments first, then void the bill.')
      const out = await uow.run(async (session) => {
        const opts = { session }
        const b = await bills.markVoid(actor.businessId, id, { by: actor.userId, reason, at: new Date(now()) }, opts)
        if (!b) throw errors.conflict('This bill changed while you were voiding it (a payment may have been recorded). Refresh and try again.')
        // Stock goes back from what the bill actually took, even if stock tracking has since been switched off.
        await ledger.returnForBill({ businessId: actor.businessId, actorUserId: actor.userId, inventory: actor.inventory }, id, opts)
        await record(actor, { action: 'bill.void', targetType: 'Bill', targetId: id, metadata: { fields: ['reason'] } }, opts)
        return b
      })
      return detail(await bills.findById(actor.businessId, out.id))
    },
  }
}
