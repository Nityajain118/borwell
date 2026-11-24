// ─────────────────────────────────────────────────────────────────────────────
//  CUSTOMER LEDGER ENGINE
//  Builds a chronological debit-credit ledger from invoices + payments.
//  Single source of truth — never calculates differently from other modules.
//
//  ACCOUNTING RULE (Customer Perspective):
//    DEBIT  (Dr) = Invoice generated  → customer owes us money
//    CREDIT (Cr) = Payment received   → reduces what customer owes
//                  Advance Payment    → also credit (customer pre-paid)
//    Running Balance = cumulative (Dr - Cr)
//      > 0  → Customer still owes us (Amount Due)
//      = 0  → Account settled
//      < 0  → Customer paid extra (Advance / Excess)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build ledger entries from invoices and payments arrays.
 * Both arrays must already be filtered to a single customer.
 *
 * @param {Array} invoices   - customer's invoices
 * @param {Array} payments   - customer's payments (includes advance payments)
 * @param {string} [fromDate] - optional ISO date string filter start
 * @param {string} [toDate]   - optional ISO date string filter end
 * @returns {{ entries: LedgerEntry[], summary: LedgerSummary }}
 */
export function buildLedger(invoices = [], payments = [], fromDate = null, toDate = null) {
  // 1. Convert invoices → debit raw entries
  const debits = invoices
    .filter(inv => inv.final_amount > 0)
    .map(inv => ({
      id:          `dr_${inv.id}`,
      date:        inv.invoice_date,
      type:        'debit',
      particulars: `Invoice Raised – Borewell Drilling`,
      reference:   inv.invoice_number,
      job_ref:     inv.borewell_jobs?.job_number || null,
      location:    inv.borewell_jobs?.location   || null,
      debit:       Number(inv.final_amount),
      credit:      0,
      source_id:   inv.id,
      source_type: 'invoice',
    }))

  // 2. Convert payments → credit raw entries
  const credits = payments.map(p => {
    const isAdvance = p.payment_type === 'advance' || (!p.invoice_id && !p.invoices?.invoice_number)
    return {
      id:           `cr_${p.id}`,
      date:         p.payment_date,
      type:         'credit',
      particulars:  isAdvance
        ? (p.notes || 'Advance Payment')
        : (p.notes || 'Payment Received'),
      reference:    p.invoices?.invoice_number || (isAdvance ? 'ADV' : '—'),
      job_ref:      null,
      location:     null,
      debit:        0,
      credit:       Number(p.amount),
      payment_mode: p.payment_mode,
      payment_type: p.payment_type || (isAdvance ? 'advance' : 'regular'),
      source_id:    p.id,
      source_type:  'payment',
      is_advance:   isAdvance,
    }
  })

  // 3. Merge + sort chronologically (oldest first) for running balance
  const all = [...debits, ...credits].sort((a, b) => {
    const diff = new Date(a.date) - new Date(b.date)
    // Within same date: debits come before credits (invoice before payment)
    if (diff !== 0) return diff
    return a.type === 'debit' ? -1 : 1
  })

  // 4. Compute running balance on the FULL unfiltered set first
  let runningBalance = 0
  const withBalance = all.map(entry => {
    runningBalance += entry.debit - entry.credit
    return { ...entry, running_balance: runningBalance }
  })

  // 5. Determine opening balance (balance just BEFORE the date filter starts)
  let openingBalance = 0
  if (fromDate) {
    const beforeFilter = withBalance.filter(e => e.date < fromDate)
    openingBalance = beforeFilter.length > 0
      ? beforeFilter[beforeFilter.length - 1].running_balance
      : 0
  }

  // 6. Apply date filter to displayed entries
  let filtered = withBalance
  if (fromDate) filtered = filtered.filter(e => e.date >= fromDate)
  if (toDate)   filtered = filtered.filter(e => e.date <= toDate)

  // 7. Recompute running balance from opening balance for display
  let bal = openingBalance
  const entries = filtered.map(entry => {
    bal += entry.debit - entry.credit
    return { ...entry, running_balance: bal }
  })

  // 8. Summary — use full (unfiltered) balance for advance/outstanding
  const totalDebit  = entries.reduce((s, e) => s + e.debit,  0)
  const totalCredit = entries.reduce((s, e) => s + e.credit, 0)
  const closingBalance = entries.length > 0
    ? entries[entries.length - 1].running_balance
    : openingBalance

  // Advance balance = total advance payments not yet applied to any invoice
  // We track this by looking at all credits of type advance in the FULL set
  const totalAdvancePaid = credits
    .filter(c => c.is_advance)
    .reduce((s, c) => s + c.credit, 0)

  const summary = {
    openingBalance,
    totalDebit,
    totalCredit,
    closingBalance,                              // positive = due, negative = advance
    netPayable:  Math.max(0, closingBalance),
    advanceBalance: Math.max(0, -closingBalance),
    totalAdvancePaid,
  }

  return { entries, summary }
}

/**
 * Filter entries by type ('all' | 'debit' | 'credit') and search query.
 */
export function filterLedgerEntries(entries, typeFilter = 'all', searchQuery = '') {
  let result = entries
  if (typeFilter === 'debit')  result = result.filter(e => e.type === 'debit')
  if (typeFilter === 'credit') result = result.filter(e => e.type === 'credit')
  if (searchQuery.trim()) {
    const q = searchQuery.toLowerCase()
    result = result.filter(e =>
      e.particulars?.toLowerCase().includes(q) ||
      e.reference?.toLowerCase().includes(q)   ||
      e.job_ref?.toLowerCase().includes(q)      ||
      e.location?.toLowerCase().includes(q)
    )
  }
  return result
}
