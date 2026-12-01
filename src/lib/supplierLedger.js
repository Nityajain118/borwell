// ─────────────────────────────────────────────────────────────────────────────
//  SUPPLIER (PETROL PUMP) LEDGER ENGINE
//  Mirror of customer ledger but from our perspective — we OWE the supplier.
//
//  ACCOUNTING RULE (Supplier / Petrol Pump Perspective):
//    DEBIT  (Dr) = Fuel purchased from them  → we owe them more
//    CREDIT (Cr) = Payment made to them       → reduces what we owe
//    Running Balance = cumulative (Dr - Cr)
//      > 0  → We still owe them (Amount Payable)
//      = 0  → Account settled
//      < 0  → We paid in excess (Advance with supplier)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build a supplier ledger from fuel entries (debits) and supplier payments (credits).
 *
 * @param {Array} fuelEntries      - fuel purchases from this supplier
 * @param {Array} supplierPayments - payments made to this supplier
 * @param {string|null} fromDate
 * @param {string|null} toDate
 */
function formatPayModeLabel(mode = 'cash') {
  const m = String(mode || 'cash').toLowerCase()
  if (m === 'upi') return 'UPI'
  if (m === 'bank_transfer') return 'Bank Transfer'
  if (m === 'cheque') return 'Cheque'
  if (m === 'cash') return 'Cash'
  if (m === 'other') return 'Other'
  return m
}

export function buildSupplierLedger(fuelEntries = [], supplierPayments = [], fromDate = null, toDate = null) {
  // 1. Fuel purchases → Debit entries (+ auto-paired Credit for immediate paid purchases)
  const debits = []
  const immediateCredits = []

  for (const e of fuelEntries) {
    const mode = (e.payment_mode || e.payment_type || 'cash').toLowerCase()
    const isCredit = mode === 'credit'
    const vehicleLabel = e.vehicles?.name || 'Vehicle'

    debits.push({
      id:           `dr_${e.id}`,
      date:         e.entry_date,
      type:         'debit',
      particulars:  `Fuel Purchase – ${vehicleLabel}`,
      reference:    e.id,
      vehicle:      e.vehicles?.name || null,
      reg_number:   e.vehicles?.reg_number || null,
      litres:       e.quantity_litres || e.litres || null,
      rate:         e.rate_per_litre || null,
      payment_mode: e.payment_mode || e.payment_type || null,
      notes:        e.notes || null,
      debit:        Number(e.total_amount),
      credit:       0,
      source_id:    e.id,
      source_type:  'fuel_entry',
      sort_order:   0,
    })

    // Paid immediately at the pump (cash / upi / bank_transfer / cheque / other):
    // Reflect immediate settlement in the supplier ledger from the SAME fuel_entries
    // record so supplier outstanding stays ₹0 without creating a second payment/debit row.
    if (!isCredit && Number(e.total_amount) > 0) {
      immediateCredits.push({
        id:           `cr_imm_${e.id}`,
        date:         e.entry_date,
        type:         'credit',
        particulars:  `Paid at Purchase (${formatPayModeLabel(mode)}) – ${vehicleLabel}`,
        reference:    e.id,
        vehicle:      e.vehicles?.name || null,
        reg_number:   e.vehicles?.reg_number || null,
        payment_mode: mode,
        debit:        0,
        credit:       Number(e.total_amount),
        source_id:    e.id,
        source_type:  'fuel_immediate_payment',
        sort_order:   1,
      })
    }
  }

  // 2. Supplier payments → Credit entries
  const credits = supplierPayments.map(p => ({
    id:           `cr_${p.id}`,
    date:         p.payment_date,
    type:         'credit',
    particulars:  p.notes || 'Payment Made',
    reference:    p.id,
    vehicle:      null,
    payment_mode: p.payment_mode,
    debit:        0,
    credit:       Number(p.amount),
    source_id:    p.id,
    source_type:  'payment',
    sort_order:   2,
  }))

  // 3. Merge + sort chronologically; same-date: keep each fuel Dr + immediate Cr paired, then supplier payments
  const all = [...debits, ...immediateCredits, ...credits].sort((a, b) => {
    const diff = new Date(a.date) - new Date(b.date)
    if (diff !== 0) return diff
    const aIsPay = a.source_type === 'payment' ? 1 : 0
    const bIsPay = b.source_type === 'payment' ? 1 : 0
    if (aIsPay !== bIsPay) return aIsPay - bIsPay
    if (!aIsPay && a.source_id !== b.source_id) {
      return String(a.source_id).localeCompare(String(b.source_id))
    }
    return (a.sort_order ?? 0) - (b.sort_order ?? 0)
  })

  // 4. Full running balance pass
  let bal = 0
  const withBalance = all.map(e => {
    bal += e.debit - e.credit
    return { ...e, running_balance: bal }
  })

  // 5. Opening balance (balance before fromDate)
  let openingBalance = 0
  if (fromDate) {
    const before = withBalance.filter(e => e.date < fromDate)
    openingBalance = before.length > 0 ? before[before.length - 1].running_balance : 0
  }

  // 6. Apply date filters
  let filtered = withBalance
  if (fromDate) filtered = filtered.filter(e => e.date >= fromDate)
  if (toDate)   filtered = filtered.filter(e => e.date <= toDate)

  // 7. Re-run balance from opening balance for display
  let runBal = openingBalance
  const entries = filtered.map(e => {
    runBal += e.debit - e.credit
    return { ...e, running_balance: runBal }
  })

  // 8. Summary
  const totalDebit  = entries.reduce((s, e) => s + e.debit,  0)
  const totalCredit = entries.reduce((s, e) => s + e.credit, 0)
  const closingBalance = entries.length > 0
    ? entries[entries.length - 1].running_balance
    : openingBalance

  return {
    entries,
    summary: {
      openingBalance,
      totalDebit,
      totalCredit,
      closingBalance,
      netPayable:    Math.max(0,  closingBalance),
      advanceBalance: Math.max(0, -closingBalance),
    },
  }
}

/**
 * Returns only the "active cycle" entries — those after the last settled (zero balance) point.
 * If no zero-balance point exists (no past settlement), returns all entries.
 * If the account is currently settled (last entry = 0), returns empty array.
 */
export function getActiveCycleEntries(allEntries = []) {
  if (!allEntries.length) return []
  // Find the last index where running_balance === 0 that is NOT the final entry
  let lastZeroIdx = -1
  for (let i = 0; i < allEntries.length - 1; i++) {
    if (allEntries[i].running_balance === 0) lastZeroIdx = i
  }
  if (lastZeroIdx === -1) return allEntries   // no settled cycle found → show all
  return allEntries.slice(lastZeroIdx + 1)    // entries after last settlement
}

export function filterSupplierLedger(entries, typeFilter = 'all', search = '') {
  let result = entries
  if (typeFilter === 'debit')  result = result.filter(e => e.type === 'debit')
  if (typeFilter === 'credit') result = result.filter(e => e.type === 'credit')
  if (search.trim()) {
    const q = search.toLowerCase()
    result = result.filter(e =>
      e.particulars?.toLowerCase().includes(q) ||
      e.vehicle?.toLowerCase().includes(q)     ||
      e.reference?.toLowerCase().includes(q)
    )
  }
  return result
}

