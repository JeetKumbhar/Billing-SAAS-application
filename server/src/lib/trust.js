import mongoose from 'mongoose'

// The app runs Mongoose with sanitizeFilter=true, which wraps any {$operator: ...} object in $eq so that user input
// can never inject operators. Our own query builders legitimately use $in/$gte/$regex, built only from values that
// Zod has already validated (and escapeRegex for text). trustFilter marks exactly those operator objects as trusted.
// Never pass raw request data through this function: build the filter from validated fields first.
const isPlain = (v) => v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype

export function trustFilter(filter) {
  const walk = (node) => {
    if (Array.isArray(node)) return node.map(walk)
    if (!isPlain(node)) return node
    for (const [key, value] of Object.entries(node)) {
      if (key === '$or' || key === '$and' || key === '$nor') node[key] = walk(value)
      else if (isPlain(value) && Object.keys(value).some((k) => k.startsWith('$'))) node[key] = mongoose.trusted(value)
    }
    return node
  }
  return walk(filter)
}
