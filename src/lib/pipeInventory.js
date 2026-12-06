// ─────────────────────────────────────────────────────────────────────────────
//  PIPE INVENTORY DOMAIN ENGINE
//  Single source of truth for pipe type rules, Godown & vehicle stock levels,
//  validation, and history filtering.
//
//  STRICT 3-LEVEL STOCK SEPARATION:
//    1. Godown Stock                  = pipe_stock_godown ONLY
//    2. Individual Vehicle Stock      = pipe_stock_vehicle per vehicle_id
//    3. All Vehicles Consolidated     = SUM(pipe_stock_vehicle) ONLY (excludes Godown)
//    4. Total Physical Inventory      = Godown Stock + All Vehicles Consolidated
// ─────────────────────────────────────────────────────────────────────────────

export const GODOWN_ID = '__godown__'

// Exact 5 predefined pipe types for Kushwaha Borewell
export const PREDEFINED_PIPE_TYPES = [
  { sort_order: 1, name: 'PVC 8"',   size: '8"',    category: 'PVC Pipe' },
  { sort_order: 2, name: 'PVC 9"',   size: '9"',    category: 'PVC Pipe' },
  { sort_order: 3, name: 'MS 8"/9"', size: '8"/9"', category: 'MS Pipe'  },
  { sort_order: 4, name: 'MS 6"',    size: '6"',    category: 'MS Pipe'  },
  { sort_order: 5, name: 'MS 6.5"',  size: '6.5"',  category: 'MS Pipe'  },
]

// Excluded non-pipe service items (must NEVER appear in active Pipe Inventory)
export const EXCLUDED_PIPE_NAMES = ['depth', 'recutting', 'flexing', 'welding', 'filter']

export function isGodownLocation(locationValue) {
  return locationValue === GODOWN_ID || locationValue === 'godown'
}

/**
 * Normalize pipe type names for case/quote-insensitive matching.
 */
export function normalizePipeName(name = '') {
  return String(name || '')
    .replace(/[”″“]/g, '"')
    .replace(/[’′‘]/g, "'")
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
}

const PREDEFINED_ORDER_MAP = new Map(
  PREDEFINED_PIPE_TYPES.map(p => [normalizePipeName(p.name), p.sort_order])
)

export function isPredefinedPipeType(name = '') {
  return PREDEFINED_ORDER_MAP.has(normalizePipeName(name))
}

export function isExcludedPipeType(name = '') {
  const n = normalizePipeName(name)
  if (!n) return false
  return EXCLUDED_PIPE_NAMES.includes(n)
}

/**
 * Filter & sort active selectable pipe types:
 * - Excludes Depth, Recutting, Flexing, Welding, Filter
 * - Excludes archived (is_active === false)
 * - Orders the 5 predefined types 1..5 first, then custom types alphabetically
 */
export function getActivePipeTypes(rawPipeTypes = []) {
  const seen = new Set()
  const active = []

  for (const pt of rawPipeTypes || []) {
    if (!pt || pt.is_active === false) continue
    if (isExcludedPipeType(pt.name)) continue
    const key = normalizePipeName(pt.name)
    if (seen.has(key)) continue
    seen.add(key)

    const predefOrder = PREDEFINED_ORDER_MAP.get(key)
    active.push({
      ...pt,
      is_predefined: Boolean(pt.is_predefined || predefOrder),
      sort_order: predefOrder ?? pt.sort_order ?? 100,
    })
  }

  return active.sort((a, b) => {
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order
    return String(a.name || '').localeCompare(String(b.name || ''))
  })
}

export function formatPipeQty(qty) {
  const n = Number(qty ?? 0)
  if (!Number.isFinite(n)) return '0'
  return Number(n.toFixed(2)).toString()
}

/**
 * Canonical key for matching invoice/job material names to active Pipe Inventory types.
 * Handles real-world variants such as `MS 8/9"` <-> `MS 8"/9"`, smart quotes, extra spaces,
 * and optional "pipe" suffix. Strictly rejects non-pipe service items.
 */
function canonicalPipeMatchKey(name = '') {
  const norm = normalizePipeName(name)
  if (!norm) return ''
  return norm
    .replace(/\bpipe(s)?\b/g, '')
    .replace(/["']/g, '')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, '')
}

const NON_PIPE_LINE_KEYWORDS = ['depth', 'drilling', 'recutting', 'flexing', 'flushing', 'welding', 'filter', 'additional', 'transport', 'labour', 'labor']

export function matchInvoiceLineToPipeType(lineName = '', rawPipeTypes = []) {
  const norm = normalizePipeName(lineName)
  if (!norm) return null
  if (isExcludedPipeType(norm)) return null
  if (NON_PIPE_LINE_KEYWORDS.some(k => norm === k || norm.startsWith(k + ' '))) return null

  const active = getActivePipeTypes(rawPipeTypes)
  const targetKey = canonicalPipeMatchKey(norm)
  if (!targetKey) return null

  for (const pt of active) {
    if (canonicalPipeMatchKey(pt.name) === targetKey) {
      return pt
    }
  }
  return null
}

/**
 * Extract deduplicated pipe deduction candidates from invoice line items,
 * annotated with the selected vehicle's current available stock.
 */
export function extractPipeDeductionsFromLineItems(lineItems = [], rawPipeTypes = [], vehicleStockRows = []) {
  const stockByType = new Map()
  for (const row of vehicleStockRows || []) {
    if (!row?.pipe_type_id) continue
    stockByType.set(row.pipe_type_id, Number(row.current_qty ?? row.quantity ?? 0))
  }

  const byPipeId = new Map()
  for (const item of lineItems || []) {
    const qty = parseFloat(item?.qty) || 0
    if (qty <= 0) continue
    const pt = matchInvoiceLineToPipeType(item?.name, rawPipeTypes)
    if (!pt) continue

    const existing = byPipeId.get(pt.id)
    if (existing) {
      existing.billedQty = Number((existing.billedQty + qty).toFixed(2))
    } else {
      const availableQty = stockByType.get(pt.id) ?? 0
      byPipeId.set(pt.id, {
        pipe_type_id:   pt.id,
        pipe_type_name: pt.name,
        billedQty:      Number(qty.toFixed(2)),
        unit:           item.unit || '',
        availableQty:   Number(availableQty.toFixed(2)),
      })
    }
  }

  return Array.from(byPipeId.values()).map(d => ({
    ...d,
    sufficient: d.availableQty >= d.billedQty && d.billedQty > 0,
  }))
}

export function getStockQty(row) {
  if (!row) return 0
  const n = Number(row.current_qty ?? row.quantity ?? 0)
  return Number.isFinite(n) ? n : 0
}

/**
 * Build Godown stock rows showing EVERY active pipe type (including 0-stock rows).
 */
export function buildGodownStockRows(activePipeTypes = [], godownStock = []) {
  const byPipe = new Map()
  for (const s of godownStock || []) {
    byPipe.set(s.pipe_type_id, getStockQty(s))
  }
  return activePipeTypes.map(pt => ({
    pipe_type_id: pt.id,
    pipe_type: pt,
    name: pt.name,
    qty: byPipe.get(pt.id) ?? 0,
  }))
}

/**
 * Build per-vehicle stock rows showing EVERY active pipe type (including 0-stock rows).
 */
export function buildVehicleStockRows(activePipeTypes = [], allVehicleStock = [], vehicleId) {
  const byPipe = new Map()
  for (const s of allVehicleStock || []) {
    if (s.vehicle_id === vehicleId) {
      byPipe.set(s.pipe_type_id, getStockQty(s))
    }
  }
  return activePipeTypes.map(pt => ({
    pipe_type_id: pt.id,
    pipe_type: pt,
    name: pt.name,
    qty: byPipe.get(pt.id) ?? 0,
  }))
}

/**
 * Build consolidated All-Vehicles stock summary (VEHICLES ONLY — NEVER includes Godown).
 * Also attaches `godownStock` and `totalPhysical = godownStock + totalStock` separately
 * so Pipe Types / summary strips can display all 3 levels cleanly without double-counting.
 */
export function buildConsolidatedStock(activePipeTypes = [], allVehicleStock = [], vehicles = [], godownStock = []) {
  const activeVehIds = new Set((vehicles || []).map(v => v.id))
  const vehNameMap = new Map((vehicles || []).map(v => [v.id, v]))
  const godownMap = new Map((godownStock || []).map(g => [g.pipe_type_id, getStockQty(g)]))

  return activePipeTypes.map(pt => {
    let vehiclesTotal = 0
    const breakdown = []

    for (const s of allVehicleStock || []) {
      if (s.pipe_type_id !== pt.id) continue
      if (activeVehIds.size > 0 && !activeVehIds.has(s.vehicle_id)) continue
      const qty = getStockQty(s)
      vehiclesTotal += qty
      if (qty > 0) {
        const v = vehNameMap.get(s.vehicle_id) || s.vehicles
        breakdown.push({
          vehicle_id: s.vehicle_id,
          vehicle_name: v?.name || 'Vehicle',
          reg_number: v?.reg_number || '',
          qty,
        })
      }
    }

    const totalStock = Number(vehiclesTotal.toFixed(2)) // Vehicles ONLY!
    const gStock = Number((godownMap.get(pt.id) ?? 0).toFixed(2))
    const totalPhysical = Number((gStock + totalStock).toFixed(2))

    return {
      pipe_type_id: pt.id,
      pipe_type: pt,
      name: pt.name,
      is_predefined: Boolean(pt.is_predefined),
      totalStock,           // All Vehicles Consolidated Stock (excludes Godown)
      godownStock: gStock,  // Godown Stock ONLY
      totalPhysical,        // Godown + All Vehicles
      vehiclesHolding: breakdown.length,
      breakdown,
    }
  })
}

/**
 * Get available stock for any location selector value (GODOWN_ID or vehicle UUID).
 */
export function getLocationAvailableQty(locationValue, pipeTypeId, godownStock = [], allVehicleStock = []) {
  if (!locationValue || !pipeTypeId) return 0
  if (isGodownLocation(locationValue)) {
    const row = (godownStock || []).find(g => g.pipe_type_id === pipeTypeId)
    return getStockQty(row)
  }
  const row = (allVehicleStock || []).find(s => s.vehicle_id === locationValue && s.pipe_type_id === pipeTypeId)
  return getStockQty(row)
}

/**
 * Format source / destination labels for History rows.
 * Works both WITH Migration 006 (`source_location`/`dest_location`) AND on
 * live Migration 005 tables where Godown is represented by NULL vehicle_id.
 */
export function isTxnGodownSource(tx) {
  if (tx?.source_location === 'godown') return true
  if (tx?.source_location === 'vehicle') return false
  if (tx?.source_vehicle_id) return false
  const t = tx?.txn_type || tx?.transaction_type || ''
  if (t === 'adjustment' && Number(tx?.quantity || 0) < 0) return true
  return t === 'transfer_out' || t === 'transfer_in' || t === 'stock_reduced' || t === 'damaged'
}

export function isTxnGodownDest(tx) {
  if (tx?.dest_location === 'godown') return true
  if (tx?.dest_location === 'vehicle') return false
  if (tx?.dest_vehicle_id) return false
  const t = tx?.txn_type || tx?.transaction_type || ''
  if (t === 'adjustment' && Number(tx?.quantity || 0) > 0) return true
  return t === 'transfer_out' || t === 'transfer_in' || t === 'stock_added' || t === 'purchase'
}

export function getTxnSourceLabel(tx) {
  if (isTxnGodownSource(tx)) return 'Godown'
  if (tx?.vehicles?.name) return tx.vehicles.name
  return '—'
}

export function getTxnDestLabel(tx) {
  if (isTxnGodownDest(tx)) return 'Godown'
  if (tx?.dest?.name) return tx.dest.name
  return '—'
}

// Unified transaction type metadata (covers new + legacy txn_type values)
export const TXN_TYPE_META = {
  stock_added:     { label: 'Stock Added',           group: 'stock_added',   color: 'success'     },
  purchase:        { label: 'Stock Added',           group: 'stock_added',   color: 'success'     },
  stock_reduced:   { label: 'Stock Reduced',         group: 'stock_reduced', color: 'destructive' },
  damaged:         { label: 'Stock Reduced',         group: 'stock_reduced', color: 'destructive' },
  transfer_in:     { label: 'Stock Transferred In',  group: 'transfer_in',   color: 'default'     },
  transfer_out:    { label: 'Stock Transferred Out', group: 'transfer_out',  color: 'warning'     },
  issue_to_job:    { label: 'Issued to Job',         group: 'stock_reduced', color: 'destructive' },
  return_from_job: { label: 'Returned from Job',     group: 'stock_added',   color: 'success'     },
  adjustment:      { label: 'Stock Adjustment',      group: 'adjustment',    color: 'outline'     },
}

export function getTxnMeta(txn) {
  const t = txn?.txn_type || txn?.transaction_type || ''
  if (t === 'adjustment') {
    return Number(txn?.quantity || 0) >= 0
      ? { label: 'Stock Added', group: 'stock_added', color: 'success' }
      : { label: 'Stock Reduced', group: 'stock_reduced', color: 'destructive' }
  }
  return TXN_TYPE_META[t] || { label: t || 'Movement', group: t, color: 'outline' }
}

export function getTxnDateISO(txn) {
  if (txn?.txn_date) return String(txn.txn_date).slice(0, 10)
  if (txn?.created_at) return String(txn.created_at).slice(0, 10)
  return ''
}

/**
 * Filter & sort pipe transactions newest first.
 * `vehicleId` accepts '' (all), GODOWN_ID (Godown movements), or a vehicle UUID.
 */
export function filterPipeTransactions(transactions = [], filters = {}) {
  const { vehicleId = '', pipeTypeId = '', txnType = '', from = '', to = '' } = filters || {}

  return [...(transactions || [])]
    .filter(t => {
      if (vehicleId) {
        if (isGodownLocation(vehicleId)) {
          if (!isTxnGodownSource(t) && !isTxnGodownDest(t)) return false
        } else {
          if (t.source_vehicle_id !== vehicleId && t.dest_vehicle_id !== vehicleId) return false
        }
      }
      if (pipeTypeId && t.pipe_type_id !== pipeTypeId) return false
      if (txnType) {
        const meta = getTxnMeta(t)
        if (meta.group !== txnType && t.txn_type !== txnType) return false
      }
      const d = getTxnDateISO(t)
      if (from && d && d < from) return false
      if (to && d && d > to) return false
      return true
    })
    .sort((a, b) => {
      const da = getTxnDateISO(a)
      const db = getTxnDateISO(b)
      if (db !== da) return db.localeCompare(da)
      return String(b.created_at || '').localeCompare(String(a.created_at || ''))
    })
}

/**
 * Validate Add Stock payload (supports Godown or Vehicle)
 */
export function validateAddStock({ location, vehicle_id, pipe_type_id, quantity, pipe_type_name }) {
  const loc = location ?? vehicle_id
  if (!loc) return 'Please select a stock location'
  if (!pipe_type_id) return 'Please select a pipe type'
  if (pipe_type_name && isExcludedPipeType(pipe_type_name)) return `"${pipe_type_name}" is not a valid pipe inventory type`
  const q = Number(quantity)
  if (!Number.isFinite(q) || q <= 0) return 'Quantity must be greater than zero'
  return null
}

/**
 * Validate +/- Stock Adjustment payload (supports Godown or Vehicle)
 */
export function validateStockAdjustment({ location, vehicle_id, pipe_type_id, mode, quantity, availableQty, reason }) {
  const loc = location ?? vehicle_id
  if (!loc) return 'Stock location is required'
  if (!pipe_type_id) return 'Pipe type is required'
  const q = Number(quantity)
  if (!Number.isFinite(q) || q <= 0) return 'Quantity must be greater than zero'
  if (mode === 'reduce') {
    if (!String(reason || '').trim()) return 'Please provide a reason for reducing stock'
    if (q > Number(availableQty || 0)) {
      return `Cannot reduce ${formatPipeQty(q)} — only ${formatPipeQty(availableQty)} available`
    }
  }
  return null
}

/**
 * Validate Transfer payload (supports Godown->Vehicle, Vehicle->Godown, Vehicle->Vehicle)
 */
export function validateTransfer({ from_location, to_location, from_vehicle_id, to_vehicle_id, pipe_type_id, quantity, availableQty, pipe_type_name }) {
  const fromVal = from_location ?? from_vehicle_id
  const toVal   = to_location   ?? to_vehicle_id
  if (!fromVal) return 'Please select source location'
  if (!toVal) return 'Please select destination location'
  if (fromVal === toVal) return 'Source and destination locations must be different'
  if (!pipe_type_id) return 'Please select a pipe type'
  if (pipe_type_name && isExcludedPipeType(pipe_type_name)) return `"${pipe_type_name}" is not a valid pipe inventory type`
  const q = Number(quantity)
  if (!Number.isFinite(q) || q <= 0) return 'Transfer quantity must be greater than zero'
  if (q > Number(availableQty || 0)) {
    return `Insufficient stock in source location. Available: ${formatPipeQty(availableQty)}`
  }
  return null
}

/**
 * Validate New Pipe Type creation
 */
export function validateNewPipeType({ name, category_id }, existingPipeTypes = []) {
  const cleanName = String(name || '').trim()
  if (!cleanName) return 'Pipe type name is required'
  if (isExcludedPipeType(cleanName)) {
    return `"${cleanName}" is a drilling service, not a pipe inventory type`
  }
  if (!category_id) return 'Please select a category'
  const norm = normalizePipeName(cleanName)
  if ((existingPipeTypes || []).some(p => p.is_active !== false && normalizePipeName(p.name) === norm)) {
    return `Pipe type "${cleanName}" already exists`
  }
  return null
}
