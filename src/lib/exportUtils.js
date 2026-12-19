// ─────────────────────────────────────────────────────────────────────────────
//  Excel-Compatible CSV Export Utility
//  • Prepends UTF-8 BOM (\uFEFF) so Microsoft Excel opens ₹ and Hindi text cleanly.
//  • Escapes commas, quotes, newlines, and guards against spreadsheet formula
//    injection (=, +, -, @, tab, CR) on non-numeric strings.
// ─────────────────────────────────────────────────────────────────────────────

import { todayLocalISO } from './format'

export function escapeCSVCell(val) {
  if (val === null || val === undefined) return ''
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : ''
  }
  let str = String(val)
  // Guard string cells against CSV formula injection (keep signed negative numbers intact)
  const isNumericStr = /^-?\d+(\.\d+)?$/.test(str.trim())
  if (!isNumericStr && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function buildCSVContent(rows = []) {
  return rows.map(row => row.map(escapeCSVCell).join(',')).join('\n')
}

export function downloadCSVFile(csvStr, filename) {
  const blob = new Blob(['\uFEFF' + csvStr], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

function fmtNumOrDash(v) {
  return v === null || v === undefined ? '—' : Number(v)
}

/**
 * Build CSV string for Dashboard -> Overall Accounting (Summary + Fuel + 14-col Ledger).
 */
export function buildOverallAccountingCSV(accounting, meta = {}) {
  const {
    totals = {},
    fuelSummary = {},
    rows = [],
    openingBalance = 0,
    hasOpeningBalance = false,
    closingBalance = 0,
  } = accounting || {}

  const period = meta.periodLabel || 'All Time'
  const sortOrder = meta.sortOrder === 'desc' ? 'Newest First' : 'Oldest First'
  const out = []

  out.push(['Kushwaha Borewell Management System — Overall Business Accounting'])
  out.push(['Period', period, 'Sort Order', sortOrder, 'Generated', todayLocalISO()])
  out.push([])

  // Section 1: Summary Metrics
  out.push(['SUMMARY METRICS'])
  out.push(['Total Job Revenue (INR)', 'Co. Share After Cost (INR)', 'Payments Received (INR)', 'Outstanding Amount (INR)', 'Total Fuel Expense (INR)', 'Labor & Wages (INR)', 'Total Cash / Owner Payments (INR)', hasOpeningBalance ? 'Closing Balance (INR)' : 'Net Profit (INR)'])
  out.push([
    totals.totalJobRevenue ?? 0,
    totals.totalCompanyShare ?? 0,
    totals.totalPaymentsReceived ?? 0,
    totals.outstandingAmount ?? 0,
    totals.totalFuel ?? 0,
    totals.totalLaborExpenses ?? 0,
    totals.totalCashPayments ?? 0,
    hasOpeningBalance ? closingBalance : (totals.netProfit ?? 0),
  ])
  out.push([])

  // Section 2: Fuel Accounting
  out.push(['OVERALL FUEL ACCOUNTING'])
  out.push(['Fuel Type', 'Entries', 'Total Quantity (L)', 'Total Amount (INR)'])
  out.push(['Diesel', fuelSummary.diesel?.entries ?? 0, fuelSummary.diesel?.litres ?? 0, fuelSummary.diesel?.amount ?? 0])
  out.push(['Petrol', fuelSummary.petrol?.entries ?? 0, fuelSummary.petrol?.litres ?? 0, fuelSummary.petrol?.amount ?? 0])
  if ((fuelSummary.unspecified?.entries ?? 0) > 0) {
    out.push(['Untagged / General Fuel', fuelSummary.unspecified.entries, fuelSummary.unspecified.litres, fuelSummary.unspecified.amount])
  }
  out.push(['Total', fuelSummary.total?.entries ?? 0, fuelSummary.total?.litres ?? 0, fuelSummary.total?.amount ?? 0])
  out.push([])

  // Section 3: 15-Column Consolidated Ledger (with dynamic S.No.)
  out.push(['CONSOLIDATED BUSINESS LEDGER'])
  out.push([
    'S.No.', 'Date', 'Vehicle', 'Particulars', 'Customer / Village', 'Invoice / Ref',
    'Job Amount', 'Only Commission', 'Material / Pipe Share', 'Co. Share After Cost', 'Owner Share',
    'Fuel Expense', 'Labor Expense', 'Cash', 'Balance',
  ])

  if (hasOpeningBalance && meta.sortOrder !== 'desc') {
    out.push(['—', meta.from || '', '', 'Opening Balance (B/F from prior period)', '', '', '', '', '', '', '', '', '', '', openingBalance])
  }

  rows.forEach((r, idx) => {
    const particulars = r.particularsSub ? `${r.particulars} (${r.particularsSub})` : r.particulars
    const party = r.partySub ? `${r.party} — ${r.partySub}` : r.party
    const dateWithTime = r.time ? `${r.date || ''} ${r.time}`.trim() : (r.date || '')
    const vehicleLabel = r.vehicleReg ? `${r.vehicleName || 'General'} (${r.vehicleReg})` : (r.vehicleName || 'General')
    out.push([
      idx + 1,
      dateWithTime,
      vehicleLabel,
      particulars || '',
      party || '—',
      r.reference || '—',
      fmtNumOrDash(r.jobAmount),
      fmtNumOrDash(r.svcComm),
      fmtNumOrDash(r.pipeShare),
      fmtNumOrDash(r.coShare),
      fmtNumOrDash(r.ownerShare),
      fmtNumOrDash(r.fuelExpense),
      fmtNumOrDash(r.laborExpense),
      fmtNumOrDash(r.cashPayment),
      r.balance ?? 0,
    ])
  })

  if (hasOpeningBalance && meta.sortOrder === 'desc') {
    out.push(['—', meta.from || '', '', 'Opening Balance (B/F from prior period)', '', '', '', '', '', '', '', '', '', '', openingBalance])
  }

  out.push([
    '', 'Total', '', '', '', '',
    totals.totalJobRevenue ?? 0,
    totals.totalServiceComm ?? 0,
    totals.totalPipeShare ?? 0,
    totals.totalCompanyShare ?? 0,
    totals.totalOwnerShare ?? 0,
    totals.totalFuel ?? 0,
    totals.totalLaborExpenses ?? 0,
    totals.totalCashPayments ?? 0,
    closingBalance,
  ])

  return buildCSVContent(out)
}

export function exportOverallAccountingCSV(accounting, meta = {}) {
  const csv = buildOverallAccountingCSV(accounting, meta)
  const filename = `kushwaha-overall-accounting-${todayLocalISO()}.csv`
  downloadCSVFile(csv, filename)
  return filename
}

/**
 * Build CSV string for Dashboard -> Vehicle-wise Financial Summary.
 */
export function buildVehicleSummaryCSV(accounting, meta = {}) {
  const { vehicleRows = [], generalRow = null, grandTotal = {} } = accounting?.vehicleSummary || {}
  const period = meta.periodLabel || 'All Time'
  const out = []

  out.push(['Kushwaha Borewell Management System — Vehicle-wise Financial Summary'])
  out.push(['Period', period, 'Generated', todayLocalISO()])
  out.push([])
  out.push([
    'Vehicle', 'Registration No.', 'Total Jobs', 'Job Revenue (INR)',
    'Co. Share After Cost (INR)', 'Fuel Expense (INR)', 'Fuel Qty (L)',
    'Labor Expense (INR)', 'Cash / Owner Payments (INR)', 'Net Profit (INR)',
  ])

  for (const v of vehicleRows) {
    out.push([
      v.vehicleName,
      v.vehicleReg || '',
      v.totalJobs,
      v.jobRevenue,
      v.companyShare,
      v.fuelExpense,
      v.fuelLitres,
      v.laborExpense,
      v.cashPayments ?? 0,
      v.netProfit,
    ])
  }

  if (generalRow) {
    out.push([
      'General / Business (No Vehicle)',
      '',
      generalRow.totalJobs,
      generalRow.jobRevenue,
      generalRow.companyShare,
      generalRow.fuelExpense,
      generalRow.fuelLitres,
      generalRow.laborExpense,
      generalRow.cashPayments ?? 0,
      generalRow.netProfit,
    ])
  }

  out.push([
    'Grand Total',
    '',
    grandTotal.totalJobs ?? 0,
    grandTotal.jobRevenue ?? 0,
    grandTotal.companyShare ?? 0,
    grandTotal.fuelExpense ?? 0,
    accounting?.totals?.totalLitres ?? 0,
    grandTotal.laborExpense ?? 0,
    grandTotal.cashPayments ?? 0,
    grandTotal.netProfit ?? 0,
  ])

  return buildCSVContent(out)
}

export function exportVehicleSummaryCSV(accounting, meta = {}) {
  const csv = buildVehicleSummaryCSV(accounting, meta)
  const filename = `kushwaha-vehicle-summary-${todayLocalISO()}.csv`
  downloadCSVFile(csv, filename)
  return filename
}

export function exportCustomerOutstandingCSV(customers = []) {
  const out = [
    ['Kushwaha Borewell — Customer Outstanding Balances', 'Generated', todayLocalISO()],
    [],
    ['Customer Name', 'Mobile', 'Village', 'Total Jobs', 'Total Billed (INR)', 'Total Paid (INR)', 'Outstanding (INR)'],
    ...customers.map(c => [
      c.name || '',
      c.mobile || '',
      c.village || '',
      Number(c.total_jobs || 0),
      Number(c.total_billed || 0),
      Number(c.total_paid || 0),
      Number(c.outstanding || 0),
    ]),
  ]
  const filename = `kushwaha-customer-outstanding-${todayLocalISO()}.csv`
  downloadCSVFile(buildCSVContent(out), filename)
  return filename
}

export function exportPendingBillsCSV(invoices = []) {
  const out = [
    ['Kushwaha Borewell — Pending Bills', 'Generated', todayLocalISO()],
    [],
    ['Invoice Number', 'Date', 'Customer', 'Vehicle', 'Final Amount (INR)', 'Balance Due (INR)', 'Status'],
    ...invoices.map(inv => [
      inv.invoice_number || '',
      inv.invoice_date || '',
      inv.customer_name || '',
      inv.vehicle_name || '',
      Number(inv.final_amount || 0),
      Number(inv.balance_due || 0),
      inv.status || '',
    ]),
  ]
  const filename = `kushwaha-pending-bills-${todayLocalISO()}.csv`
  downloadCSVFile(buildCSVContent(out), filename)
  return filename
}
