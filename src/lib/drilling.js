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

// ─── Authoritative Depth × Rate Extraction & Formatting ──────────────────────
// Strictly reads actual saved depth and rate (single or slabs) from the job
// and/or invoice line_items snapshot.
// NEVER divides total invoice amount by depth and NEVER treats material, pipe,
// or additional charges as drilling depth/rate. Returns `available: false`
// ("N/A") whenever actual depth or per-ft rate is missing.

function fmtCleanNum(n) {
  const num = Number(n)
  if (!Number.isFinite(num)) return ''
  return String(Number(num.toFixed(2)))
}

function fmtIndianAmount(val, supportsRupee = true) {
  const num = Number(val || 0)
  const formatted = Math.round(num).toLocaleString('en-IN')
  return supportsRupee ? `₹${formatted}` : `Rs. ${formatted}`
}

function isDrillingLineItem(it) {
  if (!it) return false
  const name = String(it.name || '').trim().toLowerCase()
  if (!name) return false
  if (!/^(drilling|depth)(\s|$|[\d–\-:(])/.test(name)) return false
  if (/(pipe|pvc|\bms\b|casing|filter|weld|flush|recut|manual|lump|extra|transport|motor|pump|cable)/i.test(name)) {
    return false
  }
  const unit = String(it.unit || '').trim().toLowerCase()
  if (unit && !['ft', 'ft.', 'feet', 'foot'].includes(unit)) return false
  const qty = parseFloat(it.qty)
  const rate = parseFloat(it.rate)
  return Number.isFinite(qty) && qty > 0 && Number.isFinite(rate) && rate > 0
}

function parseInvoiceLineItems(raw) {
  if (!raw) return []
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function buildSlabsFromJob(job, fallbackDepth = 0) {
  const slabs = parseSlabs(job?.rate_slabs)
  const depth = parseFloat(job?.total_depth_ft) || parseFloat(fallbackDepth) || 0
  const out = []
  for (const slab of slabs) {
    const from = parseFloat(slab.from ?? slab.from_ft)
    const to   = parseFloat(slab.to ?? slab.to_ft)
    const rate = parseFloat(slab.rate ?? slab.rate_ft)
    if (!Number.isFinite(from) || !Number.isFinite(to) || !Number.isFinite(rate)) continue
    if (to <= from || rate <= 0) continue
    const effFrom = Math.max(from, 0)
    const effTo   = depth > 0 ? Math.min(to, depth) : to
    if (effTo <= effFrom) continue
    const covered = Number((effTo - effFrom).toFixed(2))
    const amount  = Number((covered * rate).toFixed(2))
    if (amount > 0) {
      out.push({ from: effFrom, to: effTo, qty: covered, rate, amount })
    }
  }
  return out
}

/**
 * Extract authentic drilling Depth × Rate details from an invoice (with joined
 * `borewell_jobs`). Never fabricates values or divides total invoice by depth.
 */
export function extractJobDepthRate(invoice) {
  if (!invoice) {
    return { available: false, mode: 'na', depth: null, rate: null, amount: null, slabs: [] }
  }

  const job = invoice.borewell_jobs || null
  const jobMode = String(job?.drilling_rate_mode || '').toLowerCase()
  const drillingRows = parseInvoiceLineItems(invoice.line_items).filter(isDrillingLineItem)

  // 1. Slab-rate jobs: prefer multi-row invoice snapshot if present, otherwise job.rate_slabs
  if (jobMode === 'slabs') {
    if (drillingRows.length >= 2) {
      const slabs = drillingRows.map(it => {
        const qty = Number(parseFloat(it.qty).toFixed(2))
        const rate = Number(parseFloat(it.rate).toFixed(2))
        return { qty, rate, amount: Number((qty * rate).toFixed(2)) }
      })
      const totalDepth = Number(slabs.reduce((s, x) => s + x.qty, 0).toFixed(2))
      const totalAmt   = Number(slabs.reduce((s, x) => s + x.amount, 0).toFixed(2))
      return { available: true, mode: 'slabs', depth: totalDepth, rate: null, amount: totalAmt, slabs }
    }
    const jobSlabs = buildSlabsFromJob(job, invoice.total_depth_ft)
    if (jobSlabs.length === 1) {
      const s = jobSlabs[0]
      return { available: true, mode: 'single', depth: s.qty, rate: s.rate, amount: s.amount, slabs: [s] }
    }
    if (jobSlabs.length >= 2) {
      const totalDepth = Number(jobSlabs.reduce((s, x) => s + x.qty, 0).toFixed(2))
      const totalAmt   = Number(jobSlabs.reduce((s, x) => s + x.amount, 0).toFixed(2))
      return { available: true, mode: 'slabs', depth: totalDepth, rate: null, amount: totalAmt, slabs: jobSlabs }
    }
  }

  // 2. Explicit drilling row(s) recorded on the invoice line_items snapshot
  if (drillingRows.length === 1) {
    const qty  = Number(parseFloat(drillingRows[0].qty).toFixed(2))
    const rate = Number(parseFloat(drillingRows[0].rate).toFixed(2))
    const amount = Number((qty * rate).toFixed(2))
    return { available: true, mode: 'single', depth: qty, rate, amount, slabs: [{ qty, rate, amount }] }
  }
  if (drillingRows.length >= 2) {
    const slabs = drillingRows.map(it => {
      const qty  = Number(parseFloat(it.qty).toFixed(2))
      const rate = Number(parseFloat(it.rate).toFixed(2))
      return { qty, rate, amount: Number((qty * rate).toFixed(2)) }
    })
    const totalDepth = Number(slabs.reduce((s, x) => s + x.qty, 0).toFixed(2))
    const totalAmt   = Number(slabs.reduce((s, x) => s + x.amount, 0).toFixed(2))
    return { available: true, mode: 'slabs', depth: totalDepth, rate: null, amount: totalAmt, slabs }
  }

  // 3. Job single-rate fields (when not manual lump-sum)
  if (jobMode !== 'manual') {
    const jDepth = parseFloat(job?.total_depth_ft)
    const jRate  = parseFloat(job?.drilling_rate)
    if (Number.isFinite(jDepth) && jDepth > 0 && Number.isFinite(jRate) && jRate > 0) {
      const depth  = Number(jDepth.toFixed(2))
      const rate   = Number(jRate.toFixed(2))
      const amount = Number((depth * rate).toFixed(2))
      return { available: true, mode: 'single', depth, rate, amount, slabs: [{ qty: depth, rate, amount }] }
    }
  }

  // 4. Legacy direct invoice columns (total_depth_ft & rate_per_foot)
  const iDepth = parseFloat(invoice.total_depth_ft)
  const iRate  = parseFloat(invoice.rate_per_foot)
  if (Number.isFinite(iDepth) && iDepth > 0 && Number.isFinite(iRate) && iRate > 0) {
    const depth  = Number(iDepth.toFixed(2))
    const rate   = Number(iRate.toFixed(2))
    const amount = Number((depth * rate).toFixed(2))
    return { available: true, mode: 'single', depth, rate, amount, slabs: [{ qty: depth, rate, amount }] }
  }

  // 5. Missing depth or per-ft rate -> display N/A (never fabricate)
  return { available: false, mode: 'na', depth: null, rate: null, amount: null, slabs: [] }
}

/**
 * Format an `extractJobDepthRate` object for UI, Excel, CSV, and PDF output.
 * Pass `null` for non-job rows (e.g. Fuel / Other Expense) to render '—'.
 */
export function formatDepthRateDisplay(info, { supportsRupee = true } = {}) {
  if (info === null || info === undefined) {
    return { primary: '—', secondary: null, singleLine: '—', multiLine: '—', isNA: false, isDash: true }
  }
  if (!info.available) {
    return { primary: 'N/A', secondary: null, singleLine: 'N/A', multiLine: 'N/A', isNA: true, isDash: false }
  }

  const rSym = supportsRupee ? '₹' : 'Rs.'

  if (info.mode === 'single') {
    const primary = `${fmtCleanNum(info.depth)} ft × ${rSym}${fmtCleanNum(info.rate)}/ft`
    const secondary = `= ${fmtIndianAmount(info.amount, supportsRupee)}`
    return {
      primary,
      secondary,
      singleLine: `${primary} (${secondary})`,
      multiLine: `${primary}\n${secondary}`,
      isNA: false,
      isDash: false,
    }
  }

  // Multiple slabs
  const slabText = info.slabs
    .map(s => `${fmtCleanNum(s.qty)}×${rSym}${fmtCleanNum(s.rate)}`)
    .join(' + ')
  const totalStr = fmtIndianAmount(info.amount, supportsRupee)
  const primary = `${fmtCleanNum(info.depth)} ft (Slabs)`
  const secondary = `${slabText} = ${totalStr}`
  return {
    primary,
    secondary,
    singleLine: `${fmtCleanNum(info.depth)} ft: ${slabText} (= ${totalStr})`,
    multiLine: `${primary}\n${slabText}\n= ${totalStr}`,
    isNA: false,
    isDash: false,
  }
}

// ─── Custom Material Cost Rate & Profit Margin Engine ────────────────────────
// Rules:
//   - Empty ('', null, undefined) cost_rate => NOT customized (preserve existing 100% margin/default behavior)
//   - Explicitly entered 0 ('0' or 0) => valid custom cost rate of ₹0 (actualCost = 0, profit = customerAmount, margin = 100%)
//   - Negative or NaN => ignored (treated as unset)

function round2(n) {
  return Number((Number(n) || 0).toFixed(2))
}

export function parseCostRate(raw) {
  if (raw === '' || raw === null || raw === undefined) return null
  const num = Number(raw)
  if (!Number.isFinite(num) || num < 0) return null
  return round2(num)
}

export function hasCustomCostRate(item) {
  return parseCostRate(item?.cost_rate) !== null
}

/**
 * Compute Customer Amount, Actual Material Cost, Material Profit, and Gross Profit Margin (%)
 * for a single material line item.
 */
export function calcMaterialItemCostProfit(item) {
  const qty = parseFloat(item?.qty) || 0
  const sellingRate = parseFloat(item?.rate) || 0
  const rawAmt = item?.amount !== undefined && item?.amount !== null && item?.amount !== ''
    ? Number(item.amount)
    : qty * sellingRate
  const customerAmount = Number.isFinite(rawAmt) ? round2(rawAmt) : 0
  const costRate = parseCostRate(item?.cost_rate)
  const hasCustomCost = costRate !== null && qty > 0

  if (!hasCustomCost) {
    return {
      qty,
      sellingRate,
      customerAmount,
      hasCustomCost: false,
      costRate: null,
      actualCost: null,
      profit: null,
      marginPct: null,
    }
  }

  const actualCost = round2(qty * costRate)
  const profit = round2(customerAmount - actualCost)
  const marginPct = customerAmount > 0 ? round2((profit / customerAmount) * 100) : 0

  return {
    qty,
    sellingRate,
    customerAmount,
    hasCustomCost: true,
    costRate,
    actualCost,
    profit,
    marginPct,
  }
}

/**
 * Summarize custom material costs & profits across an array of line items.
 * Only includes items where the user explicitly entered a `cost_rate`.
 */
export function summarizeMaterialCosts(items = []) {
  let customCostItemCount = 0
  let materialSellingAmt = 0
  let actualMaterialCost = 0

  for (const it of (items || [])) {
    const calc = calcMaterialItemCostProfit(it)
    if (!calc.hasCustomCost) continue
    customCostItemCount += 1
    materialSellingAmt += calc.customerAmount
    actualMaterialCost += calc.actualCost
  }

  materialSellingAmt = round2(materialSellingAmt)
  actualMaterialCost = round2(actualMaterialCost)
  const materialProfit = round2(materialSellingAmt - actualMaterialCost)
  const marginPct = customCostItemCount > 0 && materialSellingAmt > 0
    ? round2((materialProfit / materialSellingAmt) * 100)
    : null

  return {
    hasCustomCosts: customCostItemCount > 0,
    customCostItemCount,
    materialSellingAmt,
    actualMaterialCost,
    materialProfit,
    marginPct,
  }
}

/**
 * Single authoritative builder that converts a `borewell_jobs` record into
 * invoice `line_items` (Drilling rows from Rate & Charges + Material rows
 * from Materials tab, preserving optional `cost_rate` on every material row).
 *
 * Used by BOTH BillingPage (when creating an invoice) AND jobsApi.update
 * (when synchronizing edited job measurements into existing invoices).
 */
export function buildInvoiceLineItemsFromJob(job) {
  if (!job) return []

  const drillingAmt = parseFloat(job.drilling_amount) || 0
  const depth       = parseFloat(job.total_depth_ft)  || 0
  const ratePerFt   = parseFloat(job.drilling_rate)   || 0
  const rateMode    = job.drilling_rate_mode || 'single'

  let mats = []
  try {
    const parsed = typeof job.materials === 'string' ? JSON.parse(job.materials) : job.materials
    mats = Array.isArray(parsed) ? parsed : []
  } catch {
    mats = []
  }

  const results = []

  // A. Authoritative Drilling rows from Rate & Charges
  if (drillingAmt > 0) {
    if (rateMode === 'single' && depth > 0 && ratePerFt > 0) {
      results.push({
        name: 'Drilling',
        qty: String(depth),
        unit: 'ft',
        rate: String(ratePerFt),
        cost_rate: '',
      })
    } else if (rateMode === 'slabs') {
      const slabs = parseSlabs(job.rate_slabs)
      let hasSlabRows = false

      if (depth > 0) {
        slabs.forEach(slab => {
          const from = parseFloat(slab.from) || 0
          const to   = parseFloat(slab.to)   || 0
          const rate = parseFloat(slab.rate) || 0
          if (to <= from || rate <= 0) return
          const slabAmt = calcSlabLineAmount(from, to, rate, depth)
          if (slabAmt <= 0) return
          const covered = Math.min(to, depth) - Math.max(from, 0)
          results.push({
            name: `Drilling ${from}–${Math.min(to, depth)} ft`,
            qty: String(covered),
            unit: 'ft',
            rate: String(rate),
            cost_rate: '',
            _slab: true,
          })
          hasSlabRows = true
        })
      } else {
        slabs.forEach(slab => {
          const from = parseFloat(slab.from) || 0
          const to   = parseFloat(slab.to)   || 0
          const rate = parseFloat(slab.rate) || 0
          if (to <= from || rate <= 0) return
          const covered = to - Math.max(from, 0)
          const slabAmt = covered * rate
          if (slabAmt <= 0) return
          results.push({
            name: `Drilling ${from}–${to} ft`,
            qty: String(covered),
            unit: 'ft',
            rate: String(rate),
            cost_rate: '',
            _slab: true,
          })
          hasSlabRows = true
        })
      }

      if (!hasSlabRows) {
        results.push({ name: 'Drilling (Slabs)', qty: '1', unit: 'job', rate: String(drillingAmt), cost_rate: '' })
      }
    } else {
      results.push({ name: 'Drilling (Manual)', qty: '1', unit: 'job', rate: String(drillingAmt), cost_rate: '' })
    }
  }

  // B. Material rows from Materials tab (preserving optional custom cost_rate)
  mats.forEach(m => {
    const qty  = parseFloat(m.qty)  || 0
    const rate = parseFloat(m.rate) || 0
    if (qty <= 0 || rate <= 0) return

    const name = (m.name || '').toLowerCase().trim()
    if (drillingAmt > 0 && (name === 'drilling' || name === 'depth' || name.startsWith('drill'))) {
      return
    }

    const parsedCost = parseCostRate(m.cost_rate)
    results.push({
      ...m,
      cost_rate: parsedCost !== null ? String(parsedCost) : '',
    })
  })

  return results
}

/**
 * Normalize line items into the persisted JSON snapshot stored in `invoices.line_items`.
 */
export function buildPersistedInvoiceLineItems(items = []) {
  return (items || [])
    .filter(it => (parseFloat(it.qty) || 0) > 0 && (parseFloat(it.rate) || 0) > 0)
    .map(it => {
      const qty  = round2(parseFloat(it.qty) || 0)
      const rate = round2(parseFloat(it.rate) || 0)
      const costRate = parseCostRate(it.cost_rate)
      const row = {
        name: String(it.name || '').trim(),
        qty,
        unit: it.unit || '',
        rate,
        amount: round2(qty * rate),
      }
      if (costRate !== null) {
        row.cost_rate = costRate
      }
      return row
    })
}
