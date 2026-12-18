// ─────────────────────────────────────────────────────────────────────────────
//  VEHICLE FULL ACCOUNTING — TRADITIONAL LEDGER ENGINE
//  Combines a single vehicle's:
//    1. Job Accounting invoices  -> Separate columns: Job Amount, Only Commission, Material / Pipe Share,
//                                   Co. Share After Cost (eligible net KB income after material cost),
//                                   Owner Share (pass-through)
//    2. Vehicle Fuel entries     -> Fuel Expense column (Diesel / Petrol / Fuel + litres + rate + pump)
//    3. Other Vehicle Expenses   -> Other Expense column (excluding income-marker rows)
//
//  Accounting Rules:
//    - Co. Share After Cost (separate metric) = Only Commission (Net) + Material / Pipe Share (Actual Margin)
//    - Job Revenue added to Running Balance   = Total Job Revenue (invoice.final_amount)
//    - Expenses deducted from Running Balance = Fuel Expense + Other Expense
//    - Running Balance is ALWAYS calculated chronologically (oldest -> newest) across
//      the full history first, so date-filtered views have an exact Opening Balance (B/F)
//      and exact historical per-row balances regardless of ascending/descending display order.
//    - Period Net Profit / Remaining = Total Job Revenue - Total Fuel Expense - Other Expenses
//    - Closing Balance               = Opening Balance + Period Net Profit
// ─────────────────────────────────────────────────────────────────────────────

import { isIncomeMarkerExpense, isDeletedExpense, getCompanyShareAfterCost } from './api'
import { extractJobDepthRate } from './drilling'

/**
 * Classify fuel entry into Diesel, Petrol, or unspecified Fuel based on actual
 * stored fields (`fuel_type` / `notes`). Never fabricates a type if absent.
 */
export function detectFuelKind(entry) {
  const haystack = `${entry?.fuel_type || ''} ${entry?.notes || ''}`.toLowerCase()
  if (/\bpetrol\b/.test(haystack)) return 'petrol'
  if (/\bdiesel\b/.test(haystack)) return 'diesel'
  return 'unspecified'
}

/**
 * Remove internal `[Diesel]` / `[Petrol]` prefix tag from fuel notes for clean display/editing.
 */
export function stripFuelTypeTag(notes) {
  if (!notes) return ''
  return String(notes).replace(/^\[(diesel|petrol)\]\s*/i, '').trim()
}

/**
 * Cleanly encode fuel type (`'diesel' | 'petrol'`) into notes without duplicating tags.
 * Works immediately on live Supabase without requiring a schema migration.
 */
export function encodeFuelTypeNotes(fuelType, rawNotes) {
  const clean = stripFuelTypeTag(rawNotes)
  const ft = String(fuelType || '').toLowerCase().trim()
  if (ft !== 'diesel' && ft !== 'petrol') return clean || null
  const label = ft === 'petrol' ? 'Petrol' : 'Diesel'
  return clean ? `[${label}] ${clean}` : `[${label}]`
}

function fmtLitres(n) {
  const v = Number(n || 0)
  if (!Number.isFinite(v) || v <= 0) return null
  return `${Number(v.toFixed(2))} L`
}

function fmtMode(mode) {
  if (!mode) return null
  const m = String(mode).toLowerCase()
  if (m === 'upi') return 'UPI'
  if (m === 'bank_transfer') return 'Bank'
  if (m === 'cheque') return 'Cheque'
  if (m === 'credit') return 'Credit'
  if (m === 'other') return 'Other'
  return 'Cash'
}

/**
 * Build the traditional chronological Full Accounting ledger for one vehicle.
 * Pass ALL-TIME arrays for the selected vehicle along with optional `{ from, to, sortOrder }`.
 *
 * @param {Array} allInvoices    - All-time enriched invoices for this vehicle
 * @param {Array} allFuelEntries - All-time fuel_entries for this vehicle
 * @param {Array} allExpenses    - All-time expenses for this vehicle
 * @param {Object} [options]     - { from: string|null, to: string|null, sortOrder: 'asc'|'desc' }
 */
export function buildVehicleFullAccounting(
  allInvoices = [],
  allFuelEntries = [],
  allExpenses = [],
  options = {}
) {
  const { from = null, to = null, sortOrder = 'asc' } = options || {}
  const rawRows = []
  const seenIds = new Set()

  // 1. Borewell Job Accounting records
  for (const inv of (allInvoices || [])) {
    if (!inv || !inv.id) continue
    const key = `job_${inv.id}`
    if (seenIds.has(key)) continue
    seenIds.add(key)

    const jobAmount          = Number(inv.final_amount       || 0)
    const svcComm            = Number(inv.onlyCommission     ?? inv.serviceCommission ?? 0)
    const pipeShare          = Number(inv.materialPipeShare  ?? inv.pipeShare ?? 0)
    const grossCoShare       = Number(inv.grossCompanyShare  ?? inv.totalCompanyShare ?? 0)
    const actualMaterialCost = Number(inv.totalActualCost    ?? inv.actualMaterialCost ?? 0)
    const materialProfit     = Number(inv.materialProfit     || 0)
    const coShare            = getCompanyShareAfterCost(inv)
    const ownerShare         = Number(inv.vehicleOwnerShare  || 0)

    rawRows.push({
      id:             key,
      date:           String(inv.invoice_date || '').slice(0, 10),
      created_at:     inv.created_at || '',
      sortWeight:     0, // Jobs before fuel/expenses on same date
      sourceType:     'job',
      particulars:    'Borewell Job',
      particularsSub: null,
      party:          inv.customers?.name || '—',
      partySub:       inv.customers?.village || null,
      reference:      inv.invoice_number || '—',
      isInvoiceRef:   Boolean(inv.invoice_number),
      depthRate:      extractJobDepthRate(inv),
      // Separate accounting columns (null = not applicable -> display '—')
      jobAmount,
      svcComm,
      pipeShare,
      coShare,
      grossCoShare,
      actualMaterialCost,
      materialProfit,
      hasCustomMaterialCosts: Boolean(inv.hasCustomMaterialCosts),
      ownerShare,
      fuelExpense:    null,
      otherExpense:   null,
      // Balance impact (Total Job Revenue; Fuel & Other Expenses deducted separately from Job Revenue, never from Co. Share After Cost)
      delta:          jobAmount,
      // Fuel meta
      fuelKind:       null,
      litres:         0,
      // Raw invoice reference for item-wise Account PDF breakdown (read-only)
      invoice:        inv,
    })
  }

  // 2. Fuel Accounting records (Diesel / Petrol / Fuel)
  for (const f of (allFuelEntries || [])) {
    if (!f || !f.id) continue
    const key = `fuel_${f.id}`
    if (seenIds.has(key)) continue
    seenIds.add(key)

    const amt  = Number(f.total_amount || 0)
    const qty  = Number(f.quantity_litres ?? f.litres ?? 0)
    const rate = Number(f.rate_per_litre || 0)
    const kind = detectFuelKind(f)

    const particulars = kind === 'diesel'
      ? 'Fuel – Diesel'
      : kind === 'petrol'
        ? 'Fuel – Petrol'
        : 'Fuel'

    const subParts = []
    const qtyTxt = fmtLitres(qty)
    if (qtyTxt && Number.isFinite(rate) && rate > 0) subParts.push(`${qtyTxt} @ ₹${Number(rate.toFixed(2))}/L`)
    else if (qtyTxt) subParts.push(qtyTxt)
    else if (Number.isFinite(rate) && rate > 0) subParts.push(`@ ₹${Number(rate.toFixed(2))}/L`)
    const cleanNote = stripFuelTypeTag(f.notes)
    if (cleanNote) subParts.push(cleanNote)

    rawRows.push({
      id:             key,
      date:           String(f.entry_date || '').slice(0, 10),
      created_at:     f.created_at || '',
      sortWeight:     1,
      sourceType:     'fuel',
      particulars,
      particularsSub: subParts.length > 0 ? subParts.join(' · ') : null,
      party:          f.fuel_suppliers?.name || '—',
      partySub:       f.fuel_suppliers?.name ? 'Petrol Pump' : null,
      reference:      fmtMode(f.payment_mode) || '—',
      isInvoiceRef:   false,
      depthRate:      null,
      jobAmount:      null,
      svcComm:        null,
      pipeShare:      null,
      coShare:        null,
      ownerShare:     null,
      fuelExpense:    amt,
      otherExpense:   null,
      delta:          -amt,
      fuelKind:       kind,
      litres:         Number.isFinite(qty) && qty > 0 ? qty : 0,
      invoice:        null,
    })
  }

  // 3. Other Vehicle Expenses (excluding income-marker rows)
  for (const e of (allExpenses || [])) {
    if (!e || !e.id) continue
    if (isDeletedExpense(e.description) || isIncomeMarkerExpense(e.description)) continue
    const key = `exp_${e.id}`
    if (seenIds.has(key)) continue
    seenIds.add(key)

    const amt = Number(e.amount || 0)
    const catName = e.expense_categories?.name ? String(e.expense_categories.name).trim() : null
    const desc    = e.description ? String(e.description).trim() : null

    rawRows.push({
      id:             key,
      date:           String(e.expense_date || '').slice(0, 10),
      created_at:     e.created_at || '',
      sortWeight:     2,
      sourceType:     'expense',
      particulars:    catName || 'Other Expense',
      particularsSub: desc && desc !== catName ? desc : null,
      party:          '—',
      partySub:       null,
      reference:      fmtMode(e.payment_mode) || '—',
      isInvoiceRef:   false,
      depthRate:      null,
      jobAmount:      null,
      svcComm:        null,
      pipeShare:      null,
      coShare:        null,
      ownerShare:     null,
      fuelExpense:    null,
      otherExpense:   amt,
      delta:          -amt,
      fuelKind:       null,
      litres:         0,
      invoice:        null,
    })
  }

  // Chronological pass (strictly oldest -> newest) across ALL history
  rawRows.sort((a, b) => {
    const d = a.date.localeCompare(b.date)
    if (d !== 0) return d
    if (a.sortWeight !== b.sortWeight) return a.sortWeight - b.sortWeight
    const c = String(a.created_at).localeCompare(String(b.created_at))
    if (c !== 0) return c
    return a.id.localeCompare(b.id)
  })

  let running = 0
  const allWithBalance = rawRows.map(r => {
    running = Number((running + r.delta).toFixed(2))
    return { ...r, balance: running }
  })

  // Opening balance from transactions strictly BEFORE `from`
  let openingBalance = 0
  let hasOpeningBalance = false
  if (from) {
    const prior = allWithBalance.filter(r => r.date < from)
    if (prior.length > 0) {
      hasOpeningBalance = true
      openingBalance = prior[prior.length - 1].balance
    }
  }

  // Filter rows to the selected date range [from, to]
  const periodChronological = allWithBalance.filter(r => {
    if (from && r.date < from) return false
    if (to && r.date > to) return false
    return true
  })

  // Period totals (strictly from rows inside [from, to])
  let totalJobRevenue         = 0
  let totalServiceComm        = 0
  let totalPipeShare          = 0
  let totalCompanyShare       = 0
  let totalGrossCompanyShare  = 0
  let totalActualMaterialCost = 0
  let totalMaterialProfit     = 0
  let hasCustomMaterialCosts  = false
  let totalOwnerShare         = 0
  let totalFuel               = 0
  let totalOtherExpenses      = 0
  let fuelEntryCount          = 0
  let dieselLitres            = 0
  let petrolLitres            = 0
  let unspecifiedLitres       = 0

  for (const r of periodChronological) {
    if (r.jobAmount    != null) totalJobRevenue    += r.jobAmount
    if (r.svcComm      != null) totalServiceComm   += r.svcComm
    if (r.pipeShare    != null) totalPipeShare     += r.pipeShare
    if (r.coShare      != null) totalCompanyShare  += r.coShare
    if (r.grossCoShare != null) totalGrossCompanyShare += r.grossCoShare
    if (r.hasCustomMaterialCosts) {
      hasCustomMaterialCosts = true
      totalActualMaterialCost += Number(r.actualMaterialCost || 0)
      totalMaterialProfit     += Number(r.materialProfit || 0)
    }
    if (r.ownerShare   != null) totalOwnerShare    += r.ownerShare
    if (r.fuelExpense  != null) {
      totalFuel += r.fuelExpense
      fuelEntryCount++
      if (r.fuelKind === 'diesel') dieselLitres += r.litres
      else if (r.fuelKind === 'petrol') petrolLitres += r.litres
      else unspecifiedLitres += r.litres
    }
    if (r.otherExpense != null) totalOtherExpenses += r.otherExpense
  }

  const totalExpenses   = Number((totalFuel + totalOtherExpenses).toFixed(2))
  const periodNetProfit = Number((totalJobRevenue - totalExpenses).toFixed(2))
  const closingBalance  = Number((openingBalance + periodNetProfit).toFixed(2))
  const totalLitres     = Number((dieselLitres + petrolLitres + unspecifiedLitres).toFixed(2))

  // Apply display sort order WITHOUT altering any historical running balance
  const rows = sortOrder === 'desc'
    ? [...periodChronological].reverse()
    : periodChronological

  return {
    rows,
    openingBalance,
    hasOpeningBalance,
    closingBalance,
    totals: {
      totalJobRevenue:         Number(totalJobRevenue.toFixed(2)),
      totalServiceComm:        Number(totalServiceComm.toFixed(2)),
      totalPipeShare:          Number(totalPipeShare.toFixed(2)),
      totalCompanyShare:       Number(totalCompanyShare.toFixed(2)),
      totalCompanyShareAfterCost: Number(totalCompanyShare.toFixed(2)),
      totalGrossCompanyShare:  Number(totalGrossCompanyShare.toFixed(2)),
      totalActualMaterialCost: Number(totalActualMaterialCost.toFixed(2)),
      totalMaterialProfit:     Number(totalMaterialProfit.toFixed(2)),
      hasCustomMaterialCosts,
      totalOwnerShare:         Number(totalOwnerShare.toFixed(2)),
      totalFuel:               Number(totalFuel.toFixed(2)),
      totalOtherExpenses:      Number(totalOtherExpenses.toFixed(2)),
      totalExpenses,
      netProfit:               periodNetProfit,
      closingBalance,
      fuelEntryCount,
      dieselLitres:            Number(dieselLitres.toFixed(2)),
      petrolLitres:            Number(petrolLitres.toFixed(2)),
      unspecifiedLitres:       Number(unspecifiedLitres.toFixed(2)),
      totalLitres,
    },
  }
}
