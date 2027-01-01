import { errors } from '../../lib/errors.js'

const qtyOk = (n) => Number.isSafeInteger(n) && n > 0

// The ONLY code that changes stock. Every change moves the product balance (atomic conditional $inc) and appends one
// StockMovement row, both in the caller's transaction (pass { session }). Phase 25 (bills) calls deductForBill and
// returnForBill inside its own bill transaction, so stock and bill are saved together or not at all.
//
// `scope` = { businessId, actorUserId, inventory }, where `inventory` is ctx.inventory ({ active, allowNegativeStock }).
export function createStockLedger({ products, stockMovements, clock }) {
  async function move(scope, m, opts) {
    const { productId, deltaMilli, type, refType, refId = null, opKey, reason = null, note = null, requestHash = null } = m
    if (!Number.isSafeInteger(deltaMilli) || deltaMilli === 0) throw new Error('A stock movement needs a non-zero whole-number change.')
    const guarded = deltaMilli < 0 && scope.inventory?.allowNegativeStock !== true
    const moved = await products.incStock(scope.businessId, productId, deltaMilli, guarded ? { minBeforeMilli: -deltaMilli } : {}, opts)
    if (!moved) {
      const product = await products.findById(scope.businessId, productId, opts)
      if (!product) throw errors.notFound('Product not found.')
      throw errors.insufficientStock(`Not enough stock for ${product.name}.`, { productId: String(productId), name: product.name, unit: product.unit, availableMilli: product.stock?.qtyMilli ?? 0, requestedMilli: -deltaMilli })
    }
    return stockMovements.create(
      scope.businessId,
      { productId, type, deltaMilli, beforeMilli: moved.beforeMilli, afterMilli: moved.afterMilli, unit: moved.unit, refType, refId, opKey, requestHash, reason, note, actorUserId: scope.actorUserId ?? null, at: new Date(clock.now()) },
      opts,
    )
  }

  return {
    move,

    // Sale: take stock for every bill line. No-op (returns []) when the business does not track stock.
    // lines: [{ productId, lineNo, qtyMilli }]. Re-running the same bill id is safe at the database (unique opKey).
    async deductForBill(scope, billId, lines, opts) {
      if (!scope.inventory?.active) return []
      for (const l of lines) if (!qtyOk(l.qtyMilli)) throw new Error('Each bill line needs a positive whole quantity in thousandths.')
      // A fixed order (product, then line) keeps two bills that share products from waiting on each other in opposite order.
      const ordered = [...lines].sort((a, b) => (String(a.productId) < String(b.productId) ? -1 : String(a.productId) > String(b.productId) ? 1 : a.lineNo - b.lineNo))
      const out = []
      for (const l of ordered) {
        out.push(await move(scope, { productId: l.productId, deltaMilli: -l.qtyMilli, type: 'SALE', refType: 'BILL', refId: String(billId), opKey: `bill:${billId}:${l.productId}:${l.lineNo}` }, opts))
      }
      return out
    },

    // Void: put back exactly what the bill's SALE rows took, as new VOID_RETURN rows. Based on what was actually recorded,
    // so it still works if inventory was switched off after the sale. Calling it twice returns nothing the second time.
    async returnForBill(scope, billId, opts) {
      const sales = await stockMovements.findByRef(scope.businessId, 'BILL', billId, 'SALE', opts)
      const out = []
      for (const sale of sales) {
        const opKey = `void:${sale.opKey}`
        if (await stockMovements.findByOpKey(scope.businessId, opKey, opts)) continue
        out.push(await move({ ...scope, inventory: { ...scope.inventory, allowNegativeStock: true } }, { productId: sale.productId, deltaMilli: -sale.deltaMilli, type: 'VOID_RETURN', refType: 'BILL', refId: String(billId), opKey, reason: 'Bill voided' }, opts))
      }
      return out
    },
  }
}

// Registered on deps.productGuards: a product that has ever had stock movements cannot be deleted (history must stay readable).
export const stockProductGuard = (stockMovements) => async (businessId, productId) =>
  (await stockMovements.countForProduct(businessId, productId)) > 0 ? 'This product has stock history and cannot be deleted. Deactivate it instead.' : null
