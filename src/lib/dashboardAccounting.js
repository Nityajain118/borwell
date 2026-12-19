// ─────────────────────────────────────────────────────────────────────────────
//  DASHBOARD OVERALL ACCOUNTING & VEHICLE-WISE SUMMARY ENGINE
//  Single source of truth for multi-vehicle consolidated accounting:
//    - Combines ALL vehicles' Borewell Jobs, Fuel Entries, Labor & Wages,
//      and Vehicle Owner Payments (Cash) into one traditional chronological
//      ledger and one Vehicle-wise Summary table.
//
//  Accounting Rules (matching existing Dashboard Overview & Vehicle Accounting):
//    - Job Revenue (Billing)          = sum(invoice.final_amount)
//    - Co. Share After Cost (Income)  = Only Commission (Net) + Material / Pipe Share (Actual Margin)
//    - Owner Share                    = Vehicle Owner's 90% service share (NEVER company income)
//    - Payments Received              = Actual customer payments recorded in `payments`
//    - Outstanding                    = max(0, cumulative billing - cumulative payments)
//    - Outflow Buckets                = Fuel (fuel_entries) + Labor & Wages (expenses) + Cash (vehicle_owner_payments)
//                                       (unrelated other expenses are NOT treated as owner payments; zero double counting)
//    - Net Profit / Remaining         = Total Job Revenue - Fuel - Labor & Wages - Cash (Owner Payments)
//                                       (Co. Share After Cost is kept separate as agency profit)
//    - Running Balance                = Chronological (oldest -> newest) across full history,
//                                       with Opening Balance (B/F) for date-filtered views.
// ─────────────────────────────────────────────────────────────────────────────

import { isIncomeMarkerExpense, isDeletedExpense, getCompanyShareAfterCost } from './api'
import { detectFuelKind, stripFuelTypeTag, formatPaymentModeLabel } from './vehicleFullAccounting'
import { formatTime } from './format'

function round2(n) {
  return Number((Number(n || 0)).toFixed(2))
}

function fmtLitres(n) {
  const v = Number(n || 0)
  if (!Number.isFinite(v) || v <= 0) return null
  return `${Number(v.toFixed(2))} L`
}

function fmtMode(mode) {
  return formatPaymentModeLabel(mode)
}

/**
 * Categorize an expense row identically to Dashboard Overview (`dashboardApi.getSummary`):
 * categories containing labour/labor/wage go to Labor & Wages; all other real expenses go to Other.
 */
export function classifyExpenseBucket(expense) {
  const catName = String(expense?.expense_categories?.name || '').toLowerCase()
  if (catName.includes('labour') || catName.includes('labor') || catName.includes('wage')) {
    return 'labor'
  }
  return 'other'
}

function makeVehicleBucket(id, name, regNumber = null, isActive = true, isGeneral = false) {
  return {
    vehicleId:     id,
    vehicleName:   name,
    vehicleReg:    regNumber,
    isActive,
    isGeneral,
    txCount:       0,
    totalJobs:     0,
    jobRevenue:         0,
    serviceComm:        0,
    pipeShare:          0,
    companyShare:       0,
    grossCompanyShare:  0,
    actualMaterialCost: 0,
    materialProfit:     0,
    hasCustomMaterialCosts: false,
    ownerShare:         0,
    fuelExpense:   0,
    fuelLitres:    0,
    fuelEntries:   0,
    dieselLitres:  0,
    petrolLitres:  0,
    laborExpense:  0,
    cashPayments:  0,
    cashPaymentCount: 0,
    totalExpenses: 0,
    netProfit:     0,
  }
}

/**
 * Build both the consolidated Overall Accounting ledger and the Vehicle-wise Summary
 * from the exact same normalized dataset so all totals reconcile to the exact rupee.
 *
 * @param {Object} data    - { vehicles, invoices, fuelEntries, expenses, payments, ownerPayments }
 * @param {Object} options - { from: string|null, to: string|null, sortOrder: 'asc'|'desc' }
 */
export function buildOverallAccounting(data = {}, options = {}) {
  const {
    vehicles      = [],
    invoices      = [],
    fuelEntries   = [],
    expenses      = [],
    payments      = [],
    ownerPayments = [],
  } = data || {}

  const { from = null, to = null, sortOrder = 'asc' } = options || {}
  const isDateFiltered = Boolean(from || to)

  // Build canonical vehicle lookup map
  const vehicleMap = new Map()
  for (const v of (vehicles || [])) {
    if (!v || !v.id) continue
    vehicleMap.set(v.id, {
      id:         v.id,
      name:       v.name || 'Unnamed Vehicle',
      reg_number: v.reg_number || null,
      is_active:  v.is_active !== false,
    })
  }

  const resolveVehicle = (vehicleId, nestedVehicle) => {
    if (vehicleId && vehicleMap.has(vehicleId)) {
      return vehicleMap.get(vehicleId)
    }
    if (vehicleId && nestedVehicle?.name) {
      const rec = {
        id:         vehicleId,
        name:       nestedVehicle.name,
        reg_number: nestedVehicle.reg_number || null,
        is_active:  true,
      }
      vehicleMap.set(vehicleId, rec)
      return rec
    }
    return null
  }

  const rawRows = []
  const seenIds = new Set()

  // Track deduplicated invoices for customer receivable / billing reconciliation
  const dedupedInvoices = []

  // 1. Borewell Job Accounting records (across all vehicles)
  for (const inv of (invoices || [])) {
    if (!inv || !inv.id) continue
    const key = `job_${inv.id}`
    if (seenIds.has(key)) continue
    seenIds.add(key)

    const invDate = String(inv.invoice_date || '').slice(0, 10)
    const effectiveVehicleId = inv.vehicle_id || inv.borewell_jobs?.vehicle_id || null
    const veh = resolveVehicle(effectiveVehicleId, inv.vehicles)

    const jobAmount          = Number(inv.final_amount      || 0)
    const svcComm            = Number(inv.onlyCommission    ?? inv.serviceCommission ?? 0)
    const pipeShare          = Number(inv.materialPipeShare ?? inv.pipeShare ?? 0)
    const grossCoShare       = Number(inv.grossCompanyShare ?? inv.totalCompanyShare ?? 0)
    const actualMaterialCost = Number(inv.totalActualCost   ?? inv.actualMaterialCost ?? 0)
    const materialProfit     = Number(inv.materialProfit    || 0)
    const coShare            = getCompanyShareAfterCost(inv)
    const ownerShare         = Number(inv.vehicleOwnerShare || 0)

    dedupedInvoices.push({ id: inv.id, date: invDate, amount: jobAmount })

    rawRows.push({
      id:             key,
      date:           invDate,
      time:           '',
      created_at:     inv.created_at || '',
      sortWeight:     0,
      sourceType:     'job',
      vehicleId:      veh ? veh.id : null,
      vehicleName:    veh ? veh.name : 'General',
      vehicleReg:     veh ? veh.reg_number : null,
      particulars:    'Borewell Job',
      particularsSub: inv.borewell_jobs?.job_number || null,
      party:          inv.customers?.name || '—',
      partySub:       inv.customers?.village || null,
      reference:      inv.invoice_number || '—',
      isInvoiceRef:   Boolean(inv.invoice_number),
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
      laborExpense:   null,
      cashPayment:    null,
      delta:          jobAmount,
      fuelKind:       null,
      litres:         0,
      invoice:        inv,
    })
  }

  // 2. Fuel Accounting records (across all vehicles)
  for (const f of (fuelEntries || [])) {
    if (!f || !f.id) continue
    if (f.is_deleted === true) continue
    const key = `fuel_${f.id}`
    if (seenIds.has(key)) continue
    seenIds.add(key)

    const veh  = resolveVehicle(f.vehicle_id || null, f.vehicles)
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
      time:           '',
      created_at:     f.created_at || '',
      sortWeight:     1,
      sourceType:     'fuel',
      vehicleId:      veh ? veh.id : null,
      vehicleName:    veh ? veh.name : 'General',
      vehicleReg:     veh ? veh.reg_number : null,
      particulars,
      particularsSub: subParts.length > 0 ? subParts.join(' · ') : null,
      party:          f.fuel_suppliers?.name || '—',
      partySub:       f.fuel_suppliers?.name ? 'Petrol Pump' : null,
      reference:      fmtMode(f.payment_mode) || '—',
      isInvoiceRef:   false,
      jobAmount:      null,
      svcComm:        null,
      pipeShare:      null,
      coShare:        null,
      ownerShare:     null,
      fuelExpense:    amt,
      laborExpense:   null,
      cashPayment:    null,
      delta:          -amt,
      fuelKind:       kind,
      litres:         Number.isFinite(qty) && qty > 0 ? qty : 0,
    })
  }

  // 3. Labor & Wages Expenses ONLY (unrelated other expenses are NOT treated as vehicle owner payments)
  for (const e of (expenses || [])) {
    if (!e || !e.id) continue
    if (isDeletedExpense(e.description) || isIncomeMarkerExpense(e.description)) continue
    const bucket = classifyExpenseBucket(e)
    if (bucket !== 'labor') continue
    const key = `exp_${e.id}`
    if (seenIds.has(key)) continue
    seenIds.add(key)

    const veh     = resolveVehicle(e.vehicle_id || null, e.vehicles)
    const amt     = Number(e.amount || 0)
    const catName = e.expense_categories?.name ? String(e.expense_categories.name).trim() : null
    const desc    = e.description ? String(e.description).trim() : null

    rawRows.push({
      id:             key,
      date:           String(e.expense_date || '').slice(0, 10),
      time:           '',
      created_at:     e.created_at || '',
      sortWeight:     2,
      sourceType:     'labor',
      vehicleId:      veh ? veh.id : null,
      vehicleName:    veh ? veh.name : 'General',
      vehicleReg:     veh ? veh.reg_number : null,
      particulars:    catName || 'Labor & Wages',
      particularsSub: desc && desc !== catName ? desc : null,
      party:          '—',
      partySub:       null,
      reference:      fmtMode(e.payment_mode) || '—',
      isInvoiceRef:   false,
      jobAmount:      null,
      svcComm:        null,
      pipeShare:      null,
      coShare:        null,
      ownerShare:     null,
      fuelExpense:    null,
      laborExpense:   amt,
      cashPayment:    null,
      delta:          -amt,
      fuelKind:       null,
      litres:         0,
    })
  }

  // 4. Vehicle Owner Payments (Cash entries across ALL vehicles — historical + newly recorded)
  for (const p of (ownerPayments || [])) {
    if (!p || !p.id) continue
    if (!('payment_date' in p) && 'expense_date' in p) continue
    const key = `owner_pay_${p.id}`
    if (seenIds.has(key)) continue
    seenIds.add(key)

    const amt = Number(p.amount || 0)
    if (!Number.isFinite(amt) || amt <= 0) continue
    const veh      = resolveVehicle(p.vehicle_id || null, p.vehicles)
    const noteText = p.notes ? String(p.notes).trim() : ''

    rawRows.push({
      id:             key,
      date:           String(p.payment_date || '').slice(0, 10),
      time:           formatTime(p.created_at),
      created_at:     p.created_at || '',
      sortWeight:     3,
      sourceType:     'owner_payment',
      vehicleId:      veh ? veh.id : null,
      vehicleName:    veh ? veh.name : 'General',
      vehicleReg:     veh ? veh.reg_number : null,
      particulars:    'Owner Payment',
      particularsSub: 'Cash Entry',
      party:          noteText || '—',
      partySub:       null,
      reference:      fmtMode(p.payment_mode) || 'Cash',
      isInvoiceRef:   false,
      jobAmount:      null,
      svcComm:        null,
      pipeShare:      null,
      coShare:        null,
      ownerShare:     null,
      fuelExpense:    null,
      laborExpense:   null,
      cashPayment:    amt,
      delta:          -amt,
      fuelKind:       null,
      litres:         0,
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
    running = round2(running + r.delta)
    return { ...r, balance: running }
  })

  // Opening Balance (B/F) from transactions strictly BEFORE `from`
  let openingBalance = 0
  let hasOpeningBalance = false
  if (from) {
    const prior = allWithBalance.filter(r => r.date < from)
    if (prior.length > 0) {
      hasOpeningBalance = true
      openingBalance = prior[prior.length - 1].balance
    }
  }

  // Filter rows to selected date range [from, to]
  const periodChronological = allWithBalance.filter(r => {
    if (from && r.date < from) return false
    if (to   && r.date > to  ) return false
    return true
  })

  // Deduplicate customer payments and compute period payments + receivable outstanding
  const seenPay = new Set()
  const dedupedPayments = []
  for (const p of (payments || [])) {
    if (!p || !p.id) continue
    if (seenPay.has(p.id)) continue
    seenPay.add(p.id)
    dedupedPayments.push({
      id:     p.id,
      date:   String(p.payment_date || '').slice(0, 10),
      amount: Number(p.amount || 0),
    })
  }

  let totalPaymentsReceived = 0
  let paymentCount = 0
  let cumulativePaymentsUpToTo = 0
  for (const p of dedupedPayments) {
    if (!to || p.date <= to) cumulativePaymentsUpToTo += p.amount
    if ((!from || p.date >= from) && (!to || p.date <= to)) {
      totalPaymentsReceived += p.amount
      paymentCount++
    }
  }

  let cumulativeBillingUpToTo = 0
  for (const inv of dedupedInvoices) {
    if (!to || inv.date <= to) cumulativeBillingUpToTo += inv.amount
  }
  const outstandingAmount = Math.max(0, round2(cumulativeBillingUpToTo - cumulativePaymentsUpToTo))

  // Initialize vehicle-wise buckets for all active vehicles
  const vehicleBuckets = new Map()
  for (const v of vehicleMap.values()) {
    if (v.is_active) {
      vehicleBuckets.set(v.id, makeVehicleBucket(v.id, v.name, v.reg_number, true, false))
    }
  }
  const generalBucket = makeVehicleBucket(null, 'General / Business', 'No vehicle assigned', true, true)

  const getBucketForRow = (row) => {
    if (!row.vehicleId) return generalBucket
    if (!vehicleBuckets.has(row.vehicleId)) {
      const v = vehicleMap.get(row.vehicleId)
      vehicleBuckets.set(
        row.vehicleId,
        makeVehicleBucket(row.vehicleId, row.vehicleName, row.vehicleReg, v?.is_active ?? false, false)
      )
    }
    return vehicleBuckets.get(row.vehicleId)
  }

  // Aggregate period totals, Fuel Accounting breakdown, and Vehicle-wise Summary in one pass
  let jobCount                = 0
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
  let fuelEntryCount          = 0
  let totalLaborExpenses      = 0
  let laborEntryCount         = 0
  let totalCashPayments       = 0
  let cashPaymentCount        = 0

  const fuelBreakdown = {
    diesel:      { entries: 0, litres: 0, amount: 0 },
    petrol:      { entries: 0, litres: 0, amount: 0 },
    unspecified: { entries: 0, litres: 0, amount: 0 },
  }

  for (const r of periodChronological) {
    const vb = getBucketForRow(r)
    vb.txCount++

    if (r.sourceType === 'job') {
      jobCount++
      totalJobRevenue        += r.jobAmount
      totalServiceComm       += r.svcComm
      totalPipeShare         += r.pipeShare
      totalCompanyShare      += r.coShare
      totalGrossCompanyShare += Number(r.grossCoShare ?? r.coShare ?? 0)
      totalOwnerShare        += r.ownerShare

      vb.totalJobs++
      vb.jobRevenue        += r.jobAmount
      vb.serviceComm       += r.svcComm
      vb.pipeShare         += r.pipeShare
      vb.companyShare      += r.coShare
      vb.grossCompanyShare += Number(r.grossCoShare ?? r.coShare ?? 0)
      vb.ownerShare        += r.ownerShare

      if (r.hasCustomMaterialCosts) {
        hasCustomMaterialCosts = true
        totalActualMaterialCost += Number(r.actualMaterialCost || 0)
        totalMaterialProfit     += Number(r.materialProfit || 0)
        vb.hasCustomMaterialCosts = true
        vb.actualMaterialCost    += Number(r.actualMaterialCost || 0)
        vb.materialProfit        += Number(r.materialProfit || 0)
      }
    } else if (r.sourceType === 'fuel') {
      totalFuel += r.fuelExpense
      fuelEntryCount++

      const fb = fuelBreakdown[r.fuelKind] || fuelBreakdown.unspecified
      fb.entries++
      fb.litres += r.litres
      fb.amount += r.fuelExpense

      vb.fuelExpense += r.fuelExpense
      vb.fuelLitres  += r.litres
      vb.fuelEntries++
      if (r.fuelKind === 'diesel') vb.dieselLitres += r.litres
      else if (r.fuelKind === 'petrol') vb.petrolLitres += r.litres
    } else if (r.sourceType === 'labor') {
      totalLaborExpenses += r.laborExpense
      laborEntryCount++
      vb.laborExpense += r.laborExpense
    } else if (r.sourceType === 'owner_payment') {
      totalCashPayments += r.cashPayment
      cashPaymentCount++
      vb.cashPayments += r.cashPayment
      vb.cashPaymentCount++
    }
  }

  const finalizeBucket = (b) => {
    const jobRevenue    = round2(b.jobRevenue)
    const serviceComm   = round2(b.serviceComm)
    const pipeShare     = round2(b.pipeShare)
    const companyShare       = round2(b.companyShare)
    const grossCompanyShare  = round2(b.grossCompanyShare)
    const actualMaterialCost = round2(b.actualMaterialCost)
    const materialProfit     = round2(b.materialProfit)
    const ownerShare         = round2(b.ownerShare)
    const fuelExpense        = round2(b.fuelExpense)
    const fuelLitres         = round2(b.fuelLitres)
    const laborExpense       = round2(b.laborExpense)
    const cashPayments       = round2(b.cashPayments)
    const totalExpenses      = round2(fuelExpense + laborExpense + cashPayments)
    const netProfit          = round2(jobRevenue - totalExpenses)
    return {
      ...b,
      jobRevenue,
      serviceComm,
      pipeShare,
      companyShare,
      companyShareAfterCost: companyShare,
      grossCompanyShare,
      actualMaterialCost,
      materialProfit,
      ownerShare,
      fuelExpense,
      fuelLitres,
      dieselLitres: round2(b.dieselLitres),
      petrolLitres: round2(b.petrolLitres),
      laborExpense,
      cashPayments,
      cashPaymentCount: b.cashPaymentCount || 0,
      totalExpenses,
      netProfit,
    }
  }

  const vehicleRows = Array.from(vehicleBuckets.values())
    .map(finalizeBucket)
    .sort((a, b) => a.vehicleName.localeCompare(b.vehicleName))

  const generalRow = generalBucket.txCount > 0 ? finalizeBucket(generalBucket) : null

  const totalExpenses   = round2(totalFuel + totalLaborExpenses + totalCashPayments)
  const periodNetProfit = round2(totalJobRevenue - totalExpenses)
  const closingBalance  = round2(openingBalance + periodNetProfit)

  const totalLitres = round2(
    fuelBreakdown.diesel.litres +
    fuelBreakdown.petrol.litres +
    fuelBreakdown.unspecified.litres
  )

  const fuelByVehicle = [
    ...vehicleRows.filter(v => v.fuelEntries > 0),
    ...(generalRow && generalRow.fuelEntries > 0 ? [generalRow] : []),
  ]
    .map(v => ({
      vehicleId:    v.vehicleId,
      vehicleName:  v.vehicleName,
      vehicleReg:   v.vehicleReg,
      isGeneral:    v.isGeneral,
      entries:      v.fuelEntries,
      litres:       v.fuelLitres,
      dieselLitres: v.dieselLitres,
      petrolLitres: v.petrolLitres,
      amount:       v.fuelExpense,
    }))
    .sort((a, b) => b.amount - a.amount)

  const fuelSummary = {
    diesel: {
      entries: fuelBreakdown.diesel.entries,
      litres:  round2(fuelBreakdown.diesel.litres),
      amount:  round2(fuelBreakdown.diesel.amount),
    },
    petrol: {
      entries: fuelBreakdown.petrol.entries,
      litres:  round2(fuelBreakdown.petrol.litres),
      amount:  round2(fuelBreakdown.petrol.amount),
    },
    unspecified: {
      entries: fuelBreakdown.unspecified.entries,
      litres:  round2(fuelBreakdown.unspecified.litres),
      amount:  round2(fuelBreakdown.unspecified.amount),
    },
    total: {
      entries: fuelEntryCount,
      litres:  totalLitres,
      amount:  round2(totalFuel),
    },
    byVehicle: fuelByVehicle,
  }

  const totals = {
    jobCount,
    totalJobRevenue:            round2(totalJobRevenue),
    totalServiceComm:           round2(totalServiceComm),
    totalPipeShare:             round2(totalPipeShare),
    totalCompanyShare:          round2(totalCompanyShare),
    totalCompanyShareAfterCost: round2(totalCompanyShare),
    totalGrossCompanyShare:     round2(totalGrossCompanyShare),
    totalActualMaterialCost:    round2(totalActualMaterialCost),
    totalMaterialProfit:        round2(totalMaterialProfit),
    hasCustomMaterialCosts,
    totalOwnerShare:            round2(totalOwnerShare),
    totalPaymentsReceived:      round2(totalPaymentsReceived),
    paymentCount,
    outstandingAmount,
    totalFuel:                  round2(totalFuel),
    fuelEntryCount,
    totalLitres,
    totalLaborExpenses:         round2(totalLaborExpenses),
    laborEntryCount,
    totalCashPayments:          round2(totalCashPayments),
    cashPaymentCount,
    totalExpenses,
    netProfit:                  periodNetProfit,
    closingBalance,
  }

  const grandTotal = {
    totalJobs:          totals.jobCount,
    jobRevenue:         totals.totalJobRevenue,
    companyShare:       totals.totalCompanyShare,
    grossCompanyShare:  totals.totalGrossCompanyShare,
    actualMaterialCost: totals.totalActualMaterialCost,
    materialProfit:     totals.totalMaterialProfit,
    fuelExpense:        totals.totalFuel,
    laborExpense:       totals.totalLaborExpenses,
    cashPayments:       totals.totalCashPayments,
    cashPaymentCount:   totals.cashPaymentCount,
    totalExpenses:      totals.totalExpenses,
    netProfit:          totals.netProfit,
  }

  // Apply display sort order WITHOUT altering any chronological running balance
  const rows = sortOrder === 'desc'
    ? [...periodChronological].reverse()
    : periodChronological

  return {
    rows,
    openingBalance,
    hasOpeningBalance,
    closingBalance,
    isDateFiltered,
    totals,
    fuelSummary,
    vehicleSummary: {
      vehicleRows,
      generalRow,
      grandTotal,
    },
  }
}
