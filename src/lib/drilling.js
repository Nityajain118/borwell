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
 * Canonical Accounting Item Classifier (Single Source of Truth)
 *
 * - Service Accounting ("Only Commission" — 10% Commission / 90% Owner Share):
 *     STRICTLY Drilling (incl. Depth, Borewell Drilling/Service), Recutting, and Flushing.
 * - Material / Pipe Share (100% Company — Net Margin = Selling - Actual Cost):
 *     Welding, Filter, PVC 8", PVC 9", MS 8/9", MS 6", MS 6.5", MS Pipe, Casing,
 *     Joint, Additional, and ALL other material / pipe items.
 */
export function classifyAccountingItem(name = '') {
  const n = String(name || '').trim().toLowerCase()
  if (!n) return { bucket: 'material', serviceType: null }

  // Explicit material/pipe items always belong to Material / Pipe Share
  if (/(pvc|\bms\b|ms\s*pipe|casing|weld|welding|filter|joint|pipe)/i.test(n)) {
    return { bucket: 'material', serviceType: null }
  }

  if (/\brecut(ting)?\b|re-?cut/i.test(n)) {
    return { bucket: 'service', serviceType: 'recutting' }
  }
  if (/\bflush(ing)?\b/i.test(n)) {
    return { bucket: 'service', serviceType: 'flushing' }
  }
  if (/^(drilling|depth)(\s|$|[\d–\-:(])|\bborewell\s*(drilling|service)\b/i.test(n)) {
    return { bucket: 'service', serviceType: 'drilling' }
  }

  return { bucket: 'material', serviceType: null }
}

/**
 * Compute Customer Amount, Actual Material Cost, Margin per Unit, Total Material Margin (Profit),
 * and Gross Profit Margin (%) for a single material line item.
 */
export function calcMaterialItemCostProfit(item) {
  const hasQtyInput  = item?.qty  !== undefined && item?.qty  !== null && item?.qty  !== ''
  const hasRateInput = item?.rate !== undefined && item?.rate !== null && item?.rate !== ''
  const qty = parseFloat(item?.qty) || 0
  const sellingRate = parseFloat(item?.rate) || 0
  const rawAmt = (hasQtyInput || hasRateInput)
    ? qty * sellingRate
    : (item?.amount !== undefined && item?.amount !== null && item?.amount !== '' ? Number(item.amount) : 0)
  const customerAmount = Number.isFinite(rawAmt) ? round2(rawAmt) : 0
  const costRate = parseCostRate(item?.cost_rate)
  const hasCostRate = costRate !== null
  const marginPerUnit = hasCostRate ? round2(sellingRate - costRate) : null
  const hasCustomCost = hasCostRate && qty > 0

  if (!hasCustomCost) {
    return {
      qty,
      sellingRate,
      customerAmount,
      hasCostRate,
      hasCustomCost: false,
      costRate,
      marginPerUnit,
      actualCost: null,
      totalMargin: null,
      profit: null,
      marginPct: null,
    }
  }

  const actualCost = round2(qty * costRate)
  const totalMargin = round2(customerAmount - actualCost)
  const marginPct = customerAmount > 0 ? round2((totalMargin / customerAmount) * 100) : null

  return {
    qty,
    sellingRate,
    customerAmount,
    hasCostRate: true,
    hasCustomCost: true,
    costRate,
    marginPerUnit,
    actualCost,
    totalMargin,
    profit: totalMargin,
    marginPct,
  }
}

/**
 * Resolve invoice `line_items` with a safe read-only fallback to joined `borewell_jobs.materials`
 * for historical invoices created before `cost_rate` was persisted into `invoices.line_items`.
 * Never mutates stored records and never fabricates costs when absent in both sources.
 */
export function resolveInvoiceLineItemsWithCostFallback(invoice) {
  let lineItems = []
  try {
    const parsed = typeof invoice?.line_items === 'string'
      ? JSON.parse(invoice.line_items)
      : invoice?.line_items
    lineItems = Array.isArray(parsed) ? parsed : []
  } catch {
    lineItems = []
  }
  if (lineItems.length === 0) return []

  const rawJobMaterials = invoice?.borewell_jobs?.materials
  if (!rawJobMaterials) return lineItems

  let jobMats = []
  try {
    const parsed = typeof rawJobMaterials === 'string' ? JSON.parse(rawJobMaterials) : rawJobMaterials
    jobMats = Array.isArray(parsed) ? parsed : []
  } catch {
    jobMats = []
  }
  if (jobMats.length === 0) return lineItems

  const byName = new Map()
  for (const m of jobMats) {
    const nameKey = String(m?.name || '').trim().toLowerCase()
    if (!nameKey || nameKey === 'depth' || nameKey.startsWith('drill')) continue
    const cr = parseCostRate(m?.cost_rate)
    const mq = parseFloat(m?.qty) || 0
    if (cr === null || mq <= 0) continue
    if (!byName.has(nameKey)) byName.set(nameKey, [])
    byName.get(nameKey).push({ costRate: cr, qty: mq, rate: parseFloat(m?.rate) || 0 })
  }
  if (byName.size === 0) return lineItems

  return lineItems.map(it => {
    if (parseCostRate(it?.cost_rate) !== null) return it
    const nameKey = String(it?.name || '').trim().toLowerCase()
    if (!nameKey || nameKey === 'depth' || nameKey.startsWith('drill')) return it
    const candidates = byName.get(nameKey)
    if (!candidates || candidates.length === 0) return it
    let matched = null
    if (candidates.length === 1) {
      matched = candidates[0]
    } else {
      const iq = parseFloat(it?.qty) || 0
      const ir = parseFloat(it?.rate) || 0
      matched = candidates.find(c => Math.abs(c.qty - iq) < 0.01 && Math.abs(c.rate - ir) < 0.01) || null
    }
    if (!matched) return it
    return { ...it, cost_rate: matched.costRate }
  })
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

// ─── Canonical Completed Drilling Feet Engine ────────────────────────────────
// Authoritative statuses representing completed borewell drilling:
//   - 'completed', 'invoice_generated', 'partially_paid', 'fully_paid'
// Excluded statuses:
//   - 'pending', 'vehicle_assigned', 'dispatched', 'in_progress', 'cancelled'
export const COMPLETED_DRILLING_STATUSES = new Set([
  'completed',
  'invoice_generated',
  'partially_paid',
  'fully_paid',
])

export function isCompletedDrillingStatus(status) {
  return COMPLETED_DRILLING_STATUSES.has(String(status || '').trim().toLowerCase())
}

function parsePositiveNum(val) {
  if (val === null || val === undefined || val === '') return 0
  const n = Number(val)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/**
 * Extract completed drilling depth (in feet) for a single borewell job.
 * - Excludes pending, assigned, dispatched, in_progress, and cancelled jobs.
 * - Handles multi-borewell arrays (`job.borewells`) if present by summing their
 *   individual depths without double-counting `job.total_depth_ft`.
 * - Uses authoritative `job.total_depth_ft` (or legacy `job.depth_feet`) when present.
 * - Safely falls back to explicit drilling/depth `ft` rows in `job.materials`
 *   ONLY when `total_depth_ft` is absent/0 (never double-counting both).
 * - Guards against null, NaN, negative, or malformed values.
 */
export function getJobCompletedDrillingFeet(job) {
  if (!job || !isCompletedDrillingStatus(job.status)) return 0

  // 1. If a job record contains an explicit sub-borewells array, sum unique child depths
  if (Array.isArray(job.borewells) && job.borewells.length > 0) {
    let subTotal = 0
    for (const bw of job.borewells) {
      if (!bw) continue
      // Skip child entries explicitly marked cancelled/pending if status is present
      if (bw.status && !isCompletedDrillingStatus(bw.status)) continue
      subTotal += parsePositiveNum(bw.total_depth_ft ?? bw.depth_ft ?? bw.depth_feet ?? bw.depth)
    }
    if (subTotal > 0) return round2(subTotal)
  }

  // 2. Primary authoritative column on `borewell_jobs`
  const primaryDepth = parsePositiveNum(job.total_depth_ft ?? job.depth_feet)
  if (primaryDepth > 0) return round2(primaryDepth)

  // 3. Safe fallback: explicit drilling/depth ft rows in `job.materials` JSON
  if (job.materials) {
    let mats = []
    try {
      const parsed = typeof job.materials === 'string' ? JSON.parse(job.materials) : job.materials
      mats = Array.isArray(parsed) ? parsed : []
    } catch {
      mats = []
    }
    let matDepth = 0
    for (const m of mats) {
      if (!m) continue
      const name = String(m.name || '').trim().toLowerCase()
      if (!/^(drilling|depth)(\s|$|[\d–\-:(])/.test(name)) continue
      if (/(pipe|pvc|\bms\b|casing|filter|weld|flush|recut|manual|lump|extra|transport|motor|pump|cable)/i.test(name)) {
        continue
      }
      const unit = String(m.unit || '').trim().toLowerCase()
      if (unit && !['ft', 'ft.', 'feet', 'foot'].includes(unit)) continue
      matDepth += parsePositiveNum(m.qty)
    }
    if (matDepth > 0) return round2(matDepth)
  }

  return 0
}

/**
 * Resolve the canonical date (YYYY-MM-DD) for filtering a borewell job's drilling feet.
 */
export function getJobDrillingDate(job) {
  const raw = job?.job_date || job?.drilling_start_date || job?.completion_date || ''
  return String(raw).slice(0, 10)
}

/**
 * Sum completed drilling feet across a list of jobs (deduplicated by `job.id`),
 * optionally filtered by `{ vehicleId, from, to }`.
 */
export function sumCompletedDrillingFeet(jobs = [], options = {}) {
  const { vehicleId = null, from = null, to = null } = options || {}
  const seen = new Set()
  let total = 0

  for (const job of (jobs || [])) {
    if (!job) continue
    if (job.id) {
      if (seen.has(job.id)) continue
      seen.add(job.id)
    }
    if (vehicleId && job.vehicle_id !== vehicleId) continue
    if (from || to) {
      const d = getJobDrillingDate(job)
      if (!d) continue
      if (from && d < from) continue
      if (to && d > to) continue
    }
    total += getJobCompletedDrillingFeet(job)
  }

  return round2(total)
}

/**
 * Aggregate completed drilling feet per vehicle_id in a single O(N) pass
 * (deduplicated by `job.id`). Returns `{ byVehicle: Map<vehicleId, number>, total: number }`.
 */
export function summarizeDrillingFeetByVehicle(jobs = [], options = {}) {
  const { from = null, to = null } = options || {}
  const seen = new Set()
  const byVehicle = new Map()
  let total = 0

  for (const job of (jobs || [])) {
    if (!job) continue
    if (job.id) {
      if (seen.has(job.id)) continue
      seen.add(job.id)
    }
    if (from || to) {
      const d = getJobDrillingDate(job)
      if (!d) continue
      if (from && d < from) continue
      if (to && d > to) continue
    }
    const ft = getJobCompletedDrillingFeet(job)
    if (ft <= 0) continue
    total += ft
    if (job.vehicle_id) {
      byVehicle.set(job.vehicle_id, round2((byVehicle.get(job.vehicle_id) || 0) + ft))
    }
  }

  return { byVehicle, total: round2(total) }
}
