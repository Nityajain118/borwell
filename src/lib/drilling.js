/**
 * Centralized drilling amount calculation utility.
 * Used by: JobDetailPage, BillingPage, InvoiceDetailPage, and any
 * other component that needs to calculate drilling charges.
 *
 * Supports three rate modes:
 *   'single'  — depth × rate_per_ft
 *   'slabs'   — progressive slab calculation (each slab applies only to
 *               the depth that falls within that slab's range)
 *   'manual'  — user-entered fixed amount
 */

/**
 * Calculate drilling amount for a single slab given the actual drilling depth.
 * Returns the amount ONLY for the portion of depth that falls in [from, to].
 *
 * @param {number} from       - Slab start depth (inclusive)
 * @param {number} to         - Slab end depth (exclusive upper bound)
 * @param {number} rate       - Rate per foot for this slab
 * @param {number} totalDepth - Actual final drilling depth
 * @returns {number} - Amount for this slab
 */
export function calcSlabLineAmount(from, to, rate, totalDepth) {
  if (totalDepth <= 0 || to <= from || rate <= 0) return 0
  const applicableFrom = Math.max(from, 0)
  const applicableTo   = Math.min(to, totalDepth)
  if (applicableTo <= applicableFrom) return 0
  return (applicableTo - applicableFrom) * rate
}

/**
 * Calculate total drilling amount from multiple slabs.
 * Progressive calculation — each slab only covers its depth range.
 *
 * @param {Array}  slabs      - Array of { from, to, rate } (string or number values)
 * @param {number} totalDepth - Actual final drilling depth in feet
 * @returns {number} - Total drilling amount
 */
export function calcSlabAmount(slabs, totalDepth) {
  if (!Array.isArray(slabs) || totalDepth <= 0) return 0
  let total = 0
  for (const slab of slabs) {
    const from = parseFloat(slab.from) ?? parseFloat(slab.from_ft) ?? 0
    const to   = parseFloat(slab.to)   ?? parseFloat(slab.to_ft)   ?? 0
    const rate = parseFloat(slab.rate) ?? parseFloat(slab.rate_ft) ?? 0
    total += calcSlabLineAmount(from, to, rate, totalDepth)
  }
  return total
}

/**
 * Calculate drilling amount based on the rate mode.
 * This is the single source of truth — use everywhere.
 *
 * @param {object} opts
 * @param {string} opts.rateMode      - 'single' | 'slabs' | 'manual'
 * @param {number} opts.depth         - Drilling depth in feet
 * @param {number} opts.singleRate    - Rate per foot (for 'single' mode)
 * @param {Array}  opts.slabs         - Slab array (for 'slabs' mode)
 * @param {number} opts.manualAmount  - Fixed amount (for 'manual' mode)
 * @returns {number} - Calculated drilling amount
 */
export function calcDrillingAmount({ rateMode, depth, singleRate, slabs, manualAmount }) {
  const d = parseFloat(depth) || 0
  switch (rateMode) {
    case 'single':
      return d * (parseFloat(singleRate) || 0)
    case 'slabs':
      return calcSlabAmount(slabs, d)
    case 'manual':
      return parseFloat(manualAmount) || 0
    default:
      return 0
  }
}

/**
 * Parse slabs from JSON string stored in job.rate_slabs.
 * Returns a valid array always.
 *
 * @param {string|null} raw
 * @returns {Array}
 */
export function parseSlabs(raw) {
  if (!raw) return [{ from: '0', to: '', rate: '' }]
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (Array.isArray(parsed) && parsed.length > 0) return parsed
    return [{ from: '0', to: '', rate: '' }]
  } catch {
    return [{ from: '0', to: '', rate: '' }]
  }
}

/**
 * Validate slabs — returns array of error messages.
 * Empty array means valid.
 *
 * @param {Array} slabs
 * @returns {string[]}
 */
export function validateSlabs(slabs) {
  const errors = []
  for (let i = 0; i < slabs.length; i++) {
    const from = parseFloat(slabs[i].from)
    const to   = parseFloat(slabs[i].to)
    const rate = parseFloat(slabs[i].rate)
    if (isNaN(from) || from < 0) errors.push(`Slab ${i + 1}: From ft must be a non-negative number`)
    if (isNaN(to)   || to < 0)  errors.push(`Slab ${i + 1}: To ft must be a non-negative number`)
    if (!isNaN(from) && !isNaN(to) && to <= from) errors.push(`Slab ${i + 1}: To ft must be greater than From ft`)
    if (isNaN(rate) || rate < 0) errors.push(`Slab ${i + 1}: Rate must be a non-negative number`)
  }
  // Check for overlapping ranges
  const sorted = slabs
    .map((s, i) => ({ from: parseFloat(s.from), to: parseFloat(s.to), i }))
    .filter(s => !isNaN(s.from) && !isNaN(s.to) && s.to > s.from)
    .sort((a, b) => a.from - b.from)
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].from < sorted[i - 1].to) {
      errors.push(`Slabs ${sorted[i - 1].i + 1} and ${sorted[i].i + 1} have overlapping ranges`)
    }
  }
  return errors
}
