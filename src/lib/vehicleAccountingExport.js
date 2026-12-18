// ─────────────────────────────────────────────────────────────────────────────
//  VEHICLE ACCOUNTING EXPORT ENGINE — INDEPENDENT JOB & FULL ACCOUNTING REPORTS
//  Supports:
//    1. Genuine styled Excel (.xlsx) via lazy-loaded `exceljs`
//    2. RFC-4180 formula-safe UTF-8 BOM CSV (.csv)
//    3. Genuine vector, selectable-text A4 Landscape PDF (.pdf) via lazy-loaded
//       `jspdf` + `jspdf-autotable` + Noto Sans TTF (authentic ₹ Rupee glyph)
//    4. Native Web Share API PDF file sharing + honest WhatsApp fallback
//
//  STRICT SEPARATION:
//    - Job Accounting exports ONLY Job Accounting records & totals.
//    - Full Accounting exports ONLY Full Accounting ledger records & totals.
//    - Never recalculates accounting formulas; reuses existing computed values.
// ─────────────────────────────────────────────────────────────────────────────

import { formatCurrency, formatDate, todayLocalISO } from './format'
import { escapeCSVCell, buildCSVContent, downloadCSVFile } from './exportUtils'
import { extractJobDepthRate, formatDepthRateDisplay, calcMaterialItemCostProfit, resolveInvoiceLineItemsWithCostFallback, classifyAccountingItem } from './drilling'
import { getCompanyShareAfterCost } from './api'
import { buildAccountingReportWhatsAppMessage } from './whatsapp'
import kushwahaLogoUrl from '@/assets/kushwaha-logo.png'

const INR_EXCEL_FMT = '"₹"#,##,##0.00'
const NAVY_HEX      = '1E293B'
const SLATE_BG_HEX  = 'F1F5F9'
const TOTAL_BG_HEX  = 'E2E8F0'

// ── Shared helpers ───────────────────────────────────────────────────────────

function sanitizeFilenamePart(str = '') {
  return String(str || 'Vehicle')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'Vehicle'
}

export function buildExportFilename(prefix, vehicleName, ext) {
  const safeVeh = sanitizeFilenamePart(vehicleName)
  const dateStr = todayLocalISO()
  return `${prefix}_${safeVeh}_${dateStr}.${ext}`
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function isLabourCategoryName(name = '') {
  const s = String(name || '').toLowerCase()
  return s.includes('labour') || s.includes('labor') || s.includes('wage')
}

/**
 * Split existing Full Accounting expense row into Labour Expense vs Other Expenses
 * WITHOUT altering any existing total or running balance.
 */
function splitFullRowExpenses(row) {
  if (row.sourceType !== 'expense' || row.otherExpense == null) {
    return { labourExpense: null, otherExpense: null }
  }
  if (isLabourCategoryName(row.particulars)) {
    return { labourExpense: Number(row.otherExpense), otherExpense: null }
  }
  return { labourExpense: null, otherExpense: Number(row.otherExpense) }
}

function computeFullLabourOtherTotals(rows = []) {
  let totalLabour = 0
  let totalOtherOnly = 0
  for (const r of rows) {
    const { labourExpense, otherExpense } = splitFullRowExpenses(r)
    if (labourExpense != null) totalLabour += labourExpense
    if (otherExpense != null)  totalOtherOnly += otherExpense
  }
  return {
    totalLabour:    Number(totalLabour.toFixed(2)),
    totalOtherOnly: Number(totalOtherOnly.toFixed(2)),
  }
}

function formatINRText(val) {
  if (val === null || val === undefined) return '—'
  return formatCurrency(val)
}

// ── Cached PDF Assets (Noto Sans TTF for crisp ₹ glyph + Brand Logo) ─────────
let _cachedFontsPromise = null
let _cachedLogoPromise  = null

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer)
  const chunkSize = 0x8000
  const chunks = []
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)))
  }
  return btoa(chunks.join(''))
}

async function loadUnicodePdfFonts() {
  if (_cachedFontsPromise) return _cachedFontsPromise
  _cachedFontsPromise = (async () => {
    try {
      const [regRes, boldRes] = await Promise.all([
        fetch('/fonts/NotoSans-Regular.ttf'),
        fetch('/fonts/NotoSans-Bold.ttf'),
      ])
      if (!regRes.ok || !boldRes.ok) return null
      const [regBuf, boldBuf] = await Promise.all([regRes.arrayBuffer(), boldRes.arrayBuffer()])
      return {
        regular: arrayBufferToBase64(regBuf),
        bold:    arrayBufferToBase64(boldBuf),
      }
    } catch {
      return null
    }
  })()
  return _cachedFontsPromise
}

async function loadLogoDataUrl() {
  if (_cachedLogoPromise) return _cachedLogoPromise
  _cachedLogoPromise = (async () => {
    try {
      if (typeof kushwahaLogoUrl === 'string' && kushwahaLogoUrl.startsWith('data:image/')) {
        return kushwahaLogoUrl
      }
      const res = await fetch(kushwahaLogoUrl)
      if (!res.ok) return null
      const buf = await res.arrayBuffer()
      return `data:image/png;base64,${arrayBufferToBase64(buf)}`
    } catch {
      return null
    }
  })()
  return _cachedLogoPromise
}

function registerPdfFont(doc, fonts) {
  if (fonts?.regular && fonts?.bold) {
    doc.addFileToVFS('NotoSans-Regular.ttf', fonts.regular)
    doc.addFont('NotoSans-Regular.ttf', 'NotoSans', 'normal')
    doc.addFileToVFS('NotoSans-Bold.ttf', fonts.bold)
    doc.addFont('NotoSans-Bold.ttf', 'NotoSans', 'bold')
    doc.setFont('NotoSans', 'normal')
    return { fontFamily: 'NotoSans', supportsRupee: true }
  }
  doc.setFont('helvetica', 'normal')
  return { fontFamily: 'helvetica', supportsRupee: false }
}

function pdfCurrency(val, supportsRupee) {
  if (val === null || val === undefined) return '—'
  const formatted = formatCurrency(val)
  return supportsRupee ? formatted : formatted.replace(/₹/g, 'Rs. ')
}

function drawPdfHeader(doc, { title, reportType, vehicleName, vehicleReg, periodLabel, generatedDate, logoDataUrl, fontFamily, extraRight }) {
  const pageWidth = doc.internal.pageSize.getWidth()
  const margin = 12

  // Top navy banner bar
  doc.setFillColor(30, 41, 59)
  doc.rect(margin, 10, pageWidth - margin * 2, 22, 'F')

  // Logo inside banner (if loaded)
  let textLeft = margin + 4
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', margin + 3, 12.5, 17, 17)
      textLeft = margin + 23
    } catch {}
  }

  // Company & Title
  doc.setTextColor(255, 255, 255)
  doc.setFont(fontFamily, 'bold')
  doc.setFontSize(13)
  doc.text('KUSHWAHA BOREWELL MANAGEMENT SYSTEM', textLeft, 18.5)
  doc.setFont(fontFamily, 'normal')
  doc.setFontSize(9.5)
  doc.setTextColor(203, 213, 225)
  doc.text(title, textLeft, 26)

  // Right-side Report Badge + Generated date
  doc.setTextColor(255, 255, 255)
  doc.setFont(fontFamily, 'bold')
  doc.setFontSize(10)
  doc.text(reportType.toUpperCase(), pageWidth - margin - 4, 18.5, { align: 'right' })
  doc.setFont(fontFamily, 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(203, 213, 225)
  doc.text(`Generated: ${generatedDate}`, pageWidth - margin - 4, 26, { align: 'right' })

  // Metadata strip below banner
  const metaY = 35
  doc.setFillColor(248, 250, 252)
  doc.setDrawColor(226, 232, 240)
  doc.rect(margin, metaY, pageWidth - margin * 2, 11, 'FD')

  doc.setFontSize(8.5)
  doc.setTextColor(51, 65, 85)
  doc.setFont(fontFamily, 'bold')
  doc.text('Vehicle:', margin + 3, metaY + 7)
  doc.setFont(fontFamily, 'normal')
  doc.text(vehicleName || '—', margin + 18, metaY + 7)

  doc.setFont(fontFamily, 'bold')
  doc.text('Reg. No.:', margin + 78, metaY + 7)
  doc.setFont(fontFamily, 'normal')
  doc.text(vehicleReg || '—', margin + 95, metaY + 7)

  doc.setFont(fontFamily, 'bold')
  doc.text('Date Range:', margin + 145, metaY + 7)
  doc.setFont(fontFamily, 'normal')
  doc.text(periodLabel || 'All Time', margin + 167, metaY + 7)

  if (extraRight) {
    doc.setFont(fontFamily, 'normal')
    doc.setTextColor(71, 85, 105)
    doc.text(extraRight, pageWidth - margin - 3, metaY + 7, { align: 'right' })
  }

  return metaY + 14
}

function drawPdfSummaryBoxes(doc, boxes, startY, fontFamily) {
  const pageWidth = doc.internal.pageSize.getWidth()
  const margin = 12
  const gap = 3
  const usable = pageWidth - margin * 2
  const boxW = (usable - gap * (boxes.length - 1)) / boxes.length
  const boxH = 14

  boxes.forEach((b, idx) => {
    const x = margin + idx * (boxW + gap)
    doc.setFillColor(255, 255, 255)
    doc.setDrawColor(203, 213, 225)
    doc.roundedRect(x, startY, boxW, boxH, 1.5, 1.5, 'FD')

    doc.setFont(fontFamily, 'normal')
    doc.setFontSize(7.2)
    doc.setTextColor(100, 116, 139)
    doc.text(b.label, x + 2.5, startY + 4.8)

    doc.setFont(fontFamily, 'bold')
    doc.setFontSize(9.2)
    const [r, g, bl] = b.rgb || [15, 23, 42]
    doc.setTextColor(r, g, bl)
    doc.text(String(b.value), x + 2.5, startY + 11.2)
  })

  return startY + boxH + 4
}

function addPdfPageFooters(doc, reportLabel, vehicleName, fontFamily) {
  const totalPages = doc.internal.getNumberOfPages()
  const pageWidth  = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const margin = 12

  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i)
    doc.setDrawColor(226, 232, 240)
    doc.line(margin, pageHeight - 11, pageWidth - margin, pageHeight - 11)
    doc.setFont(fontFamily, 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(100, 116, 139)
    doc.text(
      `Kushwaha Borewell  |  ${reportLabel}  |  ${vehicleName || 'Vehicle'}`,
      margin,
      pageHeight - 6.5
    )
    doc.text(
      `Page ${i} of ${totalPages}`,
      pageWidth - margin,
      pageHeight - 6.5,
      { align: 'right' }
    )
  }
  return totalPages
}

// =============================================================================
//  A. JOB ACCOUNTING EXPORTS (STRICTLY JOB ACCOUNTING DATA ONLY)
// =============================================================================

export function buildJobAccountingCSV({ invoices = [], summary = {}, meta = {} }) {
  const { vehicleName = '', vehicleReg = '', periodLabel = 'All Time' } = meta
  const out = []

  out.push(['Kushwaha Borewell Management System — JOB ACCOUNTING REPORT'])
  out.push(['Vehicle', vehicleName, 'Reg. No.', vehicleReg || '—', 'Date Range', periodLabel, 'Generated', formatDate(todayLocalISO())])
  out.push([])
  out.push(['JOB ACCOUNTING SUMMARY'])
  out.push(['Total Jobs', 'Total Job Amount (INR)', 'Only Commission (INR)', 'Material / Pipe Share (INR)', 'Co. Share After Cost (INR)', 'Owner Share (INR)'])
  out.push([
    Number(summary.jobCount || invoices.length || 0),
    Number(summary.totalInv || 0),
    Number(summary.totalSvcComm || 0),
    Number(summary.totalPipeShare || 0),
    Number(summary.totalCoShare || 0),
    Number(summary.totalOwner || 0),
  ])
  out.push([])
  out.push([
    'S.No.',
    'Date',
    'Customer Name',
    'Village',
    'Invoice Number',
    'Depth × Rate',
    'Total Job Amount',
    'Only Commission',
    'Material / Pipe Share',
    'Co. Share After Cost',
    'Owner Share',
  ])

  invoices.forEach((inv, idx) => {
    const dr = formatDepthRateDisplay(extractJobDepthRate(inv))
    out.push([
      idx + 1,
      formatDate(inv.invoice_date),
      inv.customers?.name || '—',
      inv.customers?.village || '—',
      inv.invoice_number || '—',
      dr.singleLine,
      Number(inv.final_amount || 0),
      Number(inv.onlyCommission ?? inv.serviceCommission ?? 0),
      Number(inv.materialPipeShare ?? inv.pipeShare ?? 0),
      getCompanyShareAfterCost(inv),
      Number(inv.vehicleOwnerShare || 0),
    ])
  })

  out.push([
    '',
    'Total',
    `${invoices.length} job${invoices.length === 1 ? '' : 's'}`,
    '',
    '',
    '',
    Number(summary.totalInv || 0),
    Number(summary.totalSvcComm || 0),
    Number(summary.totalPipeShare || 0),
    Number(summary.totalCoShare || 0),
    Number(summary.totalOwner || 0),
  ])

  return buildCSVContent(out)
}

export function downloadJobAccountingCSV(params) {
  const csv = buildJobAccountingCSV(params)
  const filename = buildExportFilename('Job_Accounting', params?.meta?.vehicleName, 'csv')
  downloadCSVFile(csv, filename)
  return filename
}

export async function buildJobAccountingExcelBuffer({ invoices = [], summary = {}, meta = {} }) {
  const ExcelJS = (await import('exceljs')).default || (await import('exceljs'))
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Kushwaha Borewell Management System'
  wb.created = new Date()

  const ws = wb.addWorksheet('Job Accounting', {
    views: [{ state: 'frozen', ySplit: 6 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })

  const { vehicleName = '', vehicleReg = '', periodLabel = 'All Time' } = meta

  // Title Row
  ws.mergeCells('A1:K1')
  const titleCell = ws.getCell('A1')
  titleCell.value = 'KUSHWAHA BOREWELL — JOB ACCOUNTING REPORT'
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } }
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${NAVY_HEX}` } }
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }
  ws.getRow(1).height = 28

  // Metadata Row
  ws.mergeCells('A2:K2')
  const metaCell = ws.getCell('A2')
  metaCell.value = `Vehicle: ${vehicleName || '—'}   |   Reg. No.: ${vehicleReg || '—'}   |   Period: ${periodLabel}   |   Generated: ${formatDate(todayLocalISO())}`
  metaCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF334155' } }
  metaCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${SLATE_BG_HEX}` } }
  metaCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }
  ws.getRow(2).height = 20

  // Summary Strip Row
  ws.getRow(4).values = [
    '',
    `Total Jobs: ${summary.jobCount ?? invoices.length}`,
    '',
    '',
    '',
    'Summary Totals:',
    Number(summary.totalInv || 0),
    Number(summary.totalSvcComm || 0),
    Number(summary.totalPipeShare || 0),
    Number(summary.totalCoShare || 0),
    Number(summary.totalOwner || 0),
  ]
  const sumRow = ws.getRow(4)
  sumRow.font = { name: 'Calibri', size: 10, bold: true }
  sumRow.getCell(6).alignment = { horizontal: 'right' }
  for (let c = 7; c <= 11; c++) {
    sumRow.getCell(c).numFmt = INR_EXCEL_FMT
    sumRow.getCell(c).alignment = { horizontal: 'right' }
  }

  // Table Header Row (Row 6)
  const headers = [
    'S.No.',
    'Date',
    'Customer Name',
    'Village',
    'Invoice Number',
    'Depth × Rate',
    'Total Job Amount',
    'Only Commission',
    'Material / Pipe Share',
    'Co. Share After Cost',
    'Owner Share',
  ]
  const headerRow = ws.getRow(6)
  headerRow.values = headers
  headerRow.height = 24
  headerRow.eachCell((cell, colNumber) => {
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${NAVY_HEX}` } }
    cell.alignment = {
      vertical: 'middle',
      horizontal: colNumber === 1 ? 'center' : colNumber >= 7 ? 'right' : 'left',
    }
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    }
  })

  // Data Rows
  invoices.forEach((inv, idx) => {
    const dr = formatDepthRateDisplay(extractJobDepthRate(inv))
    const row = ws.addRow([
      idx + 1,
      formatDate(inv.invoice_date),
      inv.customers?.name || '—',
      inv.customers?.village || '—',
      inv.invoice_number || '—',
      dr.singleLine,
      Number(inv.final_amount || 0),
      Number(inv.onlyCommission ?? inv.serviceCommission ?? 0),
      Number(inv.materialPipeShare ?? inv.pipeShare ?? 0),
      getCompanyShareAfterCost(inv),
      Number(inv.vehicleOwnerShare || 0),
    ])
    row.height = 22
    row.eachCell((cell, colNumber) => {
      cell.font = { name: 'Calibri', size: 10 }
      if (idx % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } }
      }
      if (colNumber === 1) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' }
      } else if (colNumber === 6) {
        cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }
        if (dr.isNA) cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF94A3B8' } }
      } else if (colNumber >= 7) {
        cell.numFmt = INR_EXCEL_FMT
        cell.alignment = { vertical: 'middle', horizontal: 'right' }
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left' }
      }
      cell.border = {
        bottom: { style: 'hair', color: { argb: 'FFCBD5E1' } },
        left: { style: 'hair', color: { argb: 'FFE2E8F0' } },
        right: { style: 'hair', color: { argb: 'FFE2E8F0' } },
      }
    })
  })

  // Total Row
  const totalRow = ws.addRow([
    '',
    'Total',
    `${invoices.length} job${invoices.length === 1 ? '' : 's'}`,
    '',
    '',
    '',
    Number(summary.totalInv || 0),
    Number(summary.totalSvcComm || 0),
    Number(summary.totalPipeShare || 0),
    Number(summary.totalCoShare || 0),
    Number(summary.totalOwner || 0),
  ])
  totalRow.height = 23
  totalRow.eachCell((cell, colNumber) => {
    cell.font = { name: 'Calibri', size: 10.5, bold: true }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${TOTAL_BG_HEX}` } }
    cell.border = {
      top: { style: 'medium', color: { argb: `FF${NAVY_HEX}` } },
      bottom: { style: 'medium', color: { argb: `FF${NAVY_HEX}` } },
    }
    if (colNumber >= 7) {
      cell.numFmt = INR_EXCEL_FMT
      cell.alignment = { vertical: 'middle', horizontal: 'right' }
    } else {
      cell.alignment = { vertical: 'middle', horizontal: colNumber === 2 ? 'right' : 'left' }
    }
  })

  // Column widths
  const widths = [7, 13, 22, 16, 17, 28, 17, 17, 15, 16, 16]
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w })

  return await wb.xlsx.writeBuffer()
}

export async function downloadJobAccountingExcel(params) {
  const buf = await buildJobAccountingExcelBuffer(params)
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const filename = buildExportFilename('Job_Accounting', params?.meta?.vehicleName, 'xlsx')
  triggerBlobDownload(blob, filename)
  return filename
}

export async function generateJobAccountingPDF({ invoices = [], summary = {}, meta = {} }) {
  const [{ jsPDF }, autoTableMod, fonts, logoDataUrl] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    loadUnicodePdfFonts(),
    loadLogoDataUrl(),
  ])
  const autoTable = autoTableMod.default || autoTableMod

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const { fontFamily, supportsRupee } = registerPdfFont(doc, fonts)

  const { vehicleName = '', vehicleReg = '', periodLabel = 'All Time' } = meta
  const generatedDate = formatDate(todayLocalISO())
  const fmt = (v) => pdfCurrency(v, supportsRupee)

  let y = drawPdfHeader(doc, {
    title: 'JOB ACCOUNTING REPORT',
    reportType: 'Job Accounting',
    vehicleName,
    vehicleReg,
    periodLabel,
    generatedDate,
    logoDataUrl,
    fontFamily,
  })

  y = drawPdfSummaryBoxes(
    doc,
    [
      { label: 'Total Jobs',          value: String(summary.jobCount ?? invoices.length), rgb: [15, 23, 42] },
      { label: 'Total Job Amount',    value: fmt(summary.totalInv || 0),                  rgb: [37, 99, 235] },
      { label: 'Only Commission',      value: fmt(summary.totalSvcComm || 0),              rgb: Number(summary.totalSvcComm || 0) >= 0 ? [22, 163, 74] : [220, 38, 38] },
      { label: 'Material / Pipe Share', value: fmt(summary.totalPipeShare || 0),           rgb: Number(summary.totalPipeShare || 0) >= 0 ? [2, 132, 199] : [220, 38, 38] },
      { label: 'Co. Share After Cost', value: fmt(summary.totalCoShare || 0),             rgb: Number(summary.totalCoShare || 0) >= 0 ? [21, 128, 61] : [220, 38, 38] },
      { label: 'Owner Share',         value: fmt(summary.totalOwner || 0),                rgb: [234, 88, 12] },
    ],
    y,
    fontFamily
  )

  const head = [[
    'S.No.',
    'Date',
    'Customer Name',
    'Village',
    'Invoice Number',
    'Depth × Rate',
    'Total Job Amount',
    'Only Commission',
    'Material / Pipe Share',
    'Co. Share After Cost',
    'Owner Share',
  ]]

  const body = invoices.map((inv, idx) => {
    const dr = formatDepthRateDisplay(extractJobDepthRate(inv), { supportsRupee })
    return [
      idx + 1,
      formatDate(inv.invoice_date),
      inv.customers?.name || '—',
      inv.customers?.village || '—',
      inv.invoice_number || '—',
      dr.multiLine,
      fmt(inv.final_amount || 0),
      fmt(inv.onlyCommission ?? inv.serviceCommission ?? 0),
      fmt(inv.materialPipeShare ?? inv.pipeShare ?? 0),
      fmt(getCompanyShareAfterCost(inv)),
      fmt(inv.vehicleOwnerShare || 0),
    ]
  })

  const foot = [[
    '',
    'Total',
    `${invoices.length} job${invoices.length === 1 ? '' : 's'}`,
    '',
    '',
    '',
    fmt(summary.totalInv || 0),
    fmt(summary.totalSvcComm || 0),
    fmt(summary.totalPipeShare || 0),
    fmt(summary.totalCoShare || 0),
    fmt(summary.totalOwner || 0),
  ]]

  autoTable(doc, {
    startY: y,
    head,
    body,
    foot,
    showHead: 'everyPage',
    showFoot: 'lastPage',
    rowPageBreak: 'avoid',
    margin: { left: 12, right: 12, bottom: 16 },
    styles: {
      font: fontFamily,
      fontSize: 8.0,
      cellPadding: 2.2,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      overflow: 'linebreak',
      valign: 'top',
    },
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.0,
      valign: 'bottom',
    },
    footStyles: {
      fillColor: [226, 232, 240],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 8.2,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0:  { cellWidth: 11, halign: 'center' },
      1:  { cellWidth: 22 },
      2:  { cellWidth: 32 },
      3:  { cellWidth: 24 },
      4:  { cellWidth: 28 },
      5:  { cellWidth: 38 },
      6:  { cellWidth: 24, halign: 'right', fontStyle: 'bold' },
      7:  { cellWidth: 23, halign: 'right', textColor: [22, 163, 74] },
      8:  { cellWidth: 22, halign: 'right', textColor: [2, 132, 199] },
      9:  { cellWidth: 24, halign: 'right', fontStyle: 'bold', textColor: [21, 128, 61] },
      10: { cellWidth: 25, halign: 'right', fontStyle: 'bold', textColor: [234, 88, 12] },
    },
    didParseCell(data) {
      if (data.section === 'head' || data.section === 'foot') {
        if (data.column.index === 0) data.cell.styles.halign = 'center'
        else if (data.column.index >= 6) data.cell.styles.halign = 'right'
      }
    },
  })

  const pageCount = addPdfPageFooters(doc, 'Job Accounting Report', vehicleName, fontFamily)
  const filename  = buildExportFilename('Job_Accounting', vehicleName, 'pdf')
  const blob      = doc.output('blob')
  const file      = new File([blob], filename, { type: 'application/pdf' })
  const url       = URL.createObjectURL(blob)

  return { blob, file, filename, url, pageCount }
}

// =============================================================================
//  B. FULL ACCOUNTING EXPORTS (STRICTLY FULL ACCOUNTING DATA ONLY)
// =============================================================================

export function buildFullAccountingCSV({ fullAccounting = {}, meta = {} }) {
  const {
    rows = [],
    openingBalance = 0,
    hasOpeningBalance = false,
    closingBalance = 0,
    totals = {},
  } = fullAccounting
  const { vehicleName = '', vehicleReg = '', periodLabel = 'All Time', from = null, sortOrder = 'asc' } = meta
  const { totalLabour, totalOtherOnly } = computeFullLabourOtherTotals(rows)
  const out = []

  out.push(['Kushwaha Borewell Management System — FULL ACCOUNTING REPORT'])
  out.push([
    'Vehicle', vehicleName,
    'Reg. No.', vehicleReg || '—',
    'Date Range', periodLabel,
    'Sort Order', sortOrder === 'desc' ? 'Newest First' : 'Oldest First',
    'Generated', formatDate(todayLocalISO()),
  ])
  out.push([])
  out.push(['FULL ACCOUNTING SUMMARY'])
  out.push([
    'Total Job Revenue (INR)',
    'Co. Share After Cost (INR)',
    'Owner Share (INR)',
    'Total Fuel Expense (INR)',
    'Labour Expense (INR)',
    'Other Expenses (INR)',
    hasOpeningBalance ? 'Closing Balance (INR)' : 'Net Profit / Remaining (INR)',
  ])
  out.push([
    Number(totals.totalJobRevenue || 0),
    Number(totals.totalCompanyShare || 0),
    Number(totals.totalOwnerShare || 0),
    Number(totals.totalFuel || 0),
    totalLabour,
    totalOtherOnly,
    Number(closingBalance || 0),
  ])
  out.push([])
  out.push(['FUEL ACCOUNTING SUMMARY'])
  out.push(['Diesel (L)', 'Petrol (L)', 'Untagged (L)', 'Total Litres (L)', 'Fuel Entries', 'Total Fuel Expense (INR)'])
  out.push([
    Number(totals.dieselLitres || 0),
    Number(totals.petrolLitres || 0),
    Number(totals.unspecifiedLitres || 0),
    Number(totals.totalLitres || 0),
    Number(totals.fuelEntryCount || 0),
    Number(totals.totalFuel || 0),
  ])
  out.push([])

  out.push([
    'S.No.',
    'Date',
    'Particulars',
    'Customer / Village',
    'Invoice / Reference',
    'Depth × Rate',
    'Job Amount',
    'Only Commission',
    'Material / Pipe Share',
    'Co. Share After Cost',
    'Owner Share',
    'Fuel Expense',
    'Labour Expense',
    'Other Expenses',
    'Balance',
  ])

  if (hasOpeningBalance && sortOrder !== 'desc') {
    out.push(['—', from ? formatDate(from) : '—', 'Opening Balance (B/F from prior period)', '', '', '', '', '', '', '', '', '', '', '', Number(openingBalance || 0)])
  }

  rows.forEach((r, idx) => {
    const { labourExpense, otherExpense } = splitFullRowExpenses(r)
    const particulars = r.particularsSub ? `${r.particulars} (${r.particularsSub})` : r.particulars
    const party = r.partySub ? `${r.party} — ${r.partySub}` : (r.party || '—')
    const dr = formatDepthRateDisplay(r.depthRate)
    out.push([
      idx + 1,
      formatDate(r.date),
      particulars || '—',
      party,
      r.reference || '—',
      dr.singleLine,
      r.jobAmount    != null ? Number(r.jobAmount)    : '—',
      r.svcComm      != null ? Number(r.svcComm)      : '—',
      r.pipeShare    != null ? Number(r.pipeShare)    : '—',
      r.coShare      != null ? Number(r.coShare)      : '—',
      r.ownerShare   != null ? Number(r.ownerShare)   : '—',
      r.fuelExpense  != null ? Number(r.fuelExpense)  : '—',
      labourExpense  != null ? Number(labourExpense)  : '—',
      otherExpense   != null ? Number(otherExpense)   : '—',
      Number(r.balance || 0),
    ])
  })

  if (hasOpeningBalance && sortOrder === 'desc') {
    out.push(['—', from ? formatDate(from) : '—', 'Opening Balance (B/F from prior period)', '', '', '', '', '', '', '', '', '', '', '', Number(openingBalance || 0)])
  }

  out.push([
    '',
    'Total',
    `${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}`,
    '',
    '',
    '',
    Number(totals.totalJobRevenue || 0),
    Number(totals.totalServiceComm || 0),
    Number(totals.totalPipeShare || 0),
    Number(totals.totalCompanyShare || 0),
    Number(totals.totalOwnerShare || 0),
    Number(totals.totalFuel || 0),
    totalLabour,
    totalOtherOnly,
    Number(closingBalance || 0),
  ])

  return buildCSVContent(out)
}

export function downloadFullAccountingCSV(params) {
  const csv = buildFullAccountingCSV(params)
  const filename = buildExportFilename('Full_Accounting', params?.meta?.vehicleName, 'csv')
  downloadCSVFile(csv, filename)
  return filename
}

export async function buildFullAccountingExcelBuffer({ fullAccounting = {}, meta = {} }) {
  const ExcelJS = (await import('exceljs')).default || (await import('exceljs'))
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Kushwaha Borewell Management System'
  wb.created = new Date()

  const ws = wb.addWorksheet('Full Accounting', {
    views: [{ state: 'frozen', ySplit: 7 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })

  const {
    rows = [],
    openingBalance = 0,
    hasOpeningBalance = false,
    closingBalance = 0,
    totals = {},
  } = fullAccounting
  const { vehicleName = '', vehicleReg = '', periodLabel = 'All Time', from = null, sortOrder = 'asc' } = meta
  const { totalLabour, totalOtherOnly } = computeFullLabourOtherTotals(rows)

  // Title Row
  ws.mergeCells('A1:O1')
  const titleCell = ws.getCell('A1')
  titleCell.value = 'KUSHWAHA BOREWELL — FULL ACCOUNTING REPORT'
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } }
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${NAVY_HEX}` } }
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }
  ws.getRow(1).height = 28

  // Metadata Row
  ws.mergeCells('A2:O2')
  const metaCell = ws.getCell('A2')
  metaCell.value = `Vehicle: ${vehicleName || '—'}   |   Reg. No.: ${vehicleReg || '—'}   |   Period: ${periodLabel}   |   Sort: ${sortOrder === 'desc' ? 'Newest First' : 'Oldest First'}   |   Generated: ${formatDate(todayLocalISO())}`
  metaCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF334155' } }
  metaCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${SLATE_BG_HEX}` } }
  metaCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }
  ws.getRow(2).height = 20

  // Fuel Summary Strip Row (Row 4)
  ws.mergeCells('A4:O4')
  const fuelCell = ws.getCell('A4')
  const untaggedPart = Number(totals.unspecifiedLitres || 0) > 0 ? `   |   Untagged: ${totals.unspecifiedLitres} L` : ''
  fuelCell.value = `Fuel Accounting — Diesel: ${totals.dieselLitres || 0} L   |   Petrol: ${totals.petrolLitres || 0} L${untaggedPart}   |   Total Qty: ${totals.totalLitres || 0} L   |   Entries: ${totals.fuelEntryCount || 0}   |   Fuel Expense: ${formatINRText(totals.totalFuel || 0)}`
  fuelCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF9A3412' } }
  fuelCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF7ED' } }
  fuelCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }
  ws.getRow(4).height = 20

  // Ledger Header Row (Row 7)
  const headers = [
    'S.No.',
    'Date',
    'Particulars',
    'Customer / Village',
    'Invoice / Reference',
    'Depth × Rate',
    'Job Amount',
    'Only Commission',
    'Material / Pipe Share',
    'Co. Share After Cost',
    'Owner Share',
    'Fuel Expense',
    'Labour Expense',
    'Other Expenses',
    'Balance',
  ]
  const headerRow = ws.getRow(7)
  headerRow.values = headers
  headerRow.height = 24
  headerRow.eachCell((cell, colNumber) => {
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${NAVY_HEX}` } }
    cell.alignment = {
      vertical: 'middle',
      horizontal: colNumber === 1 ? 'center' : colNumber >= 7 ? 'right' : 'left',
    }
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    }
  })

  const addOpeningRow = () => {
    const r = ws.addRow([
      '—',
      from ? formatDate(from) : '—',
      'Opening Balance (B/F from prior period)',
      '', '', '', '', '', '', '', '', '', '', '',
      Number(openingBalance || 0),
    ])
    r.height = 20
    r.eachCell((cell, col) => {
      cell.font = { name: 'Calibri', size: 10, bold: true, italic: true }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${SLATE_BG_HEX}` } }
      if (col === 1) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' }
      } else if (col === 15) {
        cell.numFmt = INR_EXCEL_FMT
        cell.alignment = { vertical: 'middle', horizontal: 'right' }
      }
    })
  }

  if (hasOpeningBalance && sortOrder !== 'desc') addOpeningRow()

  rows.forEach((r, idx) => {
    const { labourExpense, otherExpense } = splitFullRowExpenses(r)
    const particulars = r.particularsSub ? `${r.particulars} (${r.particularsSub})` : r.particulars
    const party = r.partySub ? `${r.party} — ${r.partySub}` : (r.party || '—')
    const dr = formatDepthRateDisplay(r.depthRate)

    const row = ws.addRow([
      idx + 1,
      formatDate(r.date),
      particulars || '—',
      party,
      r.reference || '—',
      dr.singleLine,
      r.jobAmount    != null ? Number(r.jobAmount)    : null,
      r.svcComm      != null ? Number(r.svcComm)      : null,
      r.pipeShare    != null ? Number(r.pipeShare)    : null,
      r.coShare      != null ? Number(r.coShare)      : null,
      r.ownerShare   != null ? Number(r.ownerShare)   : null,
      r.fuelExpense  != null ? Number(r.fuelExpense)  : null,
      labourExpense  != null ? Number(labourExpense)  : null,
      otherExpense   != null ? Number(otherExpense)   : null,
      Number(r.balance || 0),
    ])
    row.height = 22
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = { name: 'Calibri', size: 10 }
      if (idx % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } }
      }
      if (colNumber === 1) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' }
      } else if (colNumber === 6) {
        cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }
        if (dr.isDash || dr.isNA) {
          cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF94A3B8' } }
        }
      } else if (colNumber >= 7) {
        if (cell.value === null || cell.value === undefined) {
          cell.value = '—'
          cell.alignment = { vertical: 'middle', horizontal: 'right' }
          cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF94A3B8' } }
        } else {
          cell.numFmt = INR_EXCEL_FMT
          cell.alignment = { vertical: 'middle', horizontal: 'right' }
        }
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left' }
      }
      cell.border = {
        bottom: { style: 'hair', color: { argb: 'FFCBD5E1' } },
        left: { style: 'hair', color: { argb: 'FFE2E8F0' } },
        right: { style: 'hair', color: { argb: 'FFE2E8F0' } },
      }
    })
  })

  if (hasOpeningBalance && sortOrder === 'desc') addOpeningRow()

  // Total Row (always pinned at bottom)
  const totalRow = ws.addRow([
    '',
    'Total',
    `${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}`,
    '',
    '',
    '',
    Number(totals.totalJobRevenue || 0),
    Number(totals.totalServiceComm || 0),
    Number(totals.totalPipeShare || 0),
    Number(totals.totalCompanyShare || 0),
    Number(totals.totalOwnerShare || 0),
    Number(totals.totalFuel || 0),
    totalLabour,
    totalOtherOnly,
    Number(closingBalance || 0),
  ])
  totalRow.height = 23
  totalRow.eachCell((cell, colNumber) => {
    cell.font = { name: 'Calibri', size: 10.5, bold: true }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${TOTAL_BG_HEX}` } }
    cell.border = {
      top: { style: 'medium', color: { argb: `FF${NAVY_HEX}` } },
      bottom: { style: 'medium', color: { argb: `FF${NAVY_HEX}` } },
    }
    if (colNumber >= 7) {
      cell.numFmt = INR_EXCEL_FMT
      cell.alignment = { vertical: 'middle', horizontal: 'right' }
    } else {
      cell.alignment = { vertical: 'middle', horizontal: colNumber === 2 ? 'right' : 'left' }
    }
  })

  const widths = [7, 13, 24, 20, 16, 26, 15, 15, 13, 15, 15, 14, 14, 14, 15]
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w })

  return await wb.xlsx.writeBuffer()
}

export async function downloadFullAccountingExcel(params) {
  const buf = await buildFullAccountingExcelBuffer(params)
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const filename = buildExportFilename('Full_Accounting', params?.meta?.vehicleName, 'xlsx')
  triggerBlobDownload(blob, filename)
  return filename
}

export async function generateFullAccountingPDF({ fullAccounting = {}, meta = {} }) {
  const [{ jsPDF }, autoTableMod, fonts, logoDataUrl] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    loadUnicodePdfFonts(),
    loadLogoDataUrl(),
  ])
  const autoTable = autoTableMod.default || autoTableMod

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const { fontFamily, supportsRupee } = registerPdfFont(doc, fonts)

  const {
    rows = [],
    openingBalance = 0,
    hasOpeningBalance = false,
    closingBalance = 0,
    totals = {},
  } = fullAccounting
  const { vehicleName = '', vehicleReg = '', periodLabel = 'All Time', from = null, sortOrder = 'asc' } = meta
  const { totalLabour, totalOtherOnly } = computeFullLabourOtherTotals(rows)
  const generatedDate = formatDate(todayLocalISO())
  const fmt = (v) => pdfCurrency(v, supportsRupee)

  let y = drawPdfHeader(doc, {
    title: 'FULL ACCOUNTING REPORT',
    reportType: 'Full Accounting',
    vehicleName,
    vehicleReg,
    periodLabel,
    generatedDate,
    logoDataUrl,
    fontFamily,
    extraRight: `Sort: ${sortOrder === 'desc' ? 'Newest First' : 'Oldest First'}`,
  })

  y = drawPdfSummaryBoxes(
    doc,
    [
      { label: 'Total Job Revenue',  value: fmt(totals.totalJobRevenue || 0),   rgb: [37, 99, 235] },
      { label: 'Co. Share After Cost', value: fmt(totals.totalCompanyShare || 0), rgb: Number(totals.totalCompanyShare || 0) >= 0 ? [21, 128, 61] : [220, 38, 38] },
      { label: 'Owner Share',        value: fmt(totals.totalOwnerShare || 0),   rgb: [234, 88, 12] },
      { label: 'Total Fuel Expense', value: fmt(totals.totalFuel || 0),         rgb: [220, 38, 38] },
      { label: 'Labour + Other Exp', value: fmt(Number((totalLabour + totalOtherOnly).toFixed(2))), rgb: [220, 38, 38] },
      {
        label: hasOpeningBalance ? 'Closing Balance' : 'Net Profit',
        value: fmt(closingBalance || 0),
        rgb: closingBalance >= 0 ? [21, 128, 61] : [220, 38, 38],
      },
    ],
    y,
    fontFamily
  )

  // Compact Fuel Accounting Strip
  const pageWidth = doc.internal.pageSize.getWidth()
  const margin = 12
  doc.setFillColor(255, 247, 237)
  doc.setDrawColor(254, 215, 170)
  doc.roundedRect(margin, y, pageWidth - margin * 2, 8.5, 1, 1, 'FD')
  doc.setFont(fontFamily, 'bold')
  doc.setFontSize(7.8)
  doc.setTextColor(154, 52, 18)
  const untaggedTxt = Number(totals.unspecifiedLitres || 0) > 0 ? `   |   Untagged: ${totals.unspecifiedLitres} L` : ''
  doc.text(
    `Fuel Accounting:   Diesel: ${totals.dieselLitres || 0} L   |   Petrol: ${totals.petrolLitres || 0} L${untaggedTxt}   |   Total Qty: ${totals.totalLitres || 0} L   |   Entries: ${totals.fuelEntryCount || 0}   |   Total Fuel: ${fmt(totals.totalFuel || 0)}`,
    margin + 3,
    y + 5.6
  )
  y += 11.5

  const head = [[
    'S.No.',
    'Date',
    'Particulars',
    'Customer / Village',
    'Invoice / Ref',
    'Depth × Rate',
    'Job Amount',
    'Only Commission',
    'Material / Pipe Share',
    'Co. Share After Cost',
    'Owner Share',
    'Fuel Exp.',
    'Labour Exp.',
    'Other Exp.',
    'Balance',
  ]]

  const body = []
  const makeOpeningRow = () => ([
    { content: '—', styles: { fillColor: [241, 245, 249], halign: 'center', textColor: [100, 116, 139] } },
    { content: from ? formatDate(from) : '—', styles: { fillColor: [241, 245, 249], fontStyle: 'bold' } },
    { content: 'Opening Balance (B/F from prior period)', colSpan: 12, styles: { fillColor: [241, 245, 249], fontStyle: 'bold', textColor: [71, 85, 105] } },
    { content: fmt(openingBalance || 0), styles: { fillColor: [241, 245, 249], fontStyle: 'bold', halign: 'right', textColor: openingBalance >= 0 ? [21, 128, 61] : [220, 38, 38] } },
  ])

  if (hasOpeningBalance && sortOrder !== 'desc') body.push(makeOpeningRow())

  rows.forEach((r, idx) => {
    const { labourExpense, otherExpense } = splitFullRowExpenses(r)
    const particulars = r.particularsSub ? `${r.particulars}\n${r.particularsSub}` : (r.particulars || '—')
    const party = r.partySub ? `${r.party}\n${r.partySub}` : (r.party || '—')
    const dr = formatDepthRateDisplay(r.depthRate, { supportsRupee })
    body.push([
      idx + 1,
      formatDate(r.date),
      particulars,
      party,
      r.reference || '—',
      dr.multiLine,
      r.jobAmount    != null ? fmt(r.jobAmount)    : '—',
      r.svcComm      != null ? fmt(r.svcComm)      : '—',
      r.pipeShare    != null ? fmt(r.pipeShare)    : '—',
      r.coShare      != null ? fmt(r.coShare)      : '—',
      r.ownerShare   != null ? fmt(r.ownerShare)   : '—',
      r.fuelExpense  != null ? fmt(r.fuelExpense)  : '—',
      labourExpense  != null ? fmt(labourExpense)  : '—',
      otherExpense   != null ? fmt(otherExpense)   : '—',
      {
        content: fmt(r.balance || 0),
        styles: { fontStyle: 'bold', textColor: (r.balance || 0) >= 0 ? [21, 128, 61] : [220, 38, 38] },
      },
    ])
  })

  if (hasOpeningBalance && sortOrder === 'desc') body.push(makeOpeningRow())

  const foot = [[
    '',
    'Total',
    `${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}`,
    '',
    '',
    '',
    fmt(totals.totalJobRevenue || 0),
    fmt(totals.totalServiceComm || 0),
    fmt(totals.totalPipeShare || 0),
    fmt(totals.totalCompanyShare || 0),
    fmt(totals.totalOwnerShare || 0),
    fmt(totals.totalFuel || 0),
    fmt(totalLabour),
    fmt(totalOtherOnly),
    fmt(closingBalance || 0),
  ]]

  autoTable(doc, {
    startY: y,
    head,
    body,
    foot,
    showHead: 'everyPage',
    showFoot: 'lastPage',
    rowPageBreak: 'avoid',
    margin: { left: 12, right: 12, bottom: 16 },
    styles: {
      font: fontFamily,
      fontSize: 6.7,
      cellPadding: 1.4,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      overflow: 'linebreak',
      valign: 'top',
    },
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 6.7,
      valign: 'bottom',
    },
    footStyles: {
      fillColor: [226, 232, 240],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 6.9,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0:  { cellWidth: 8, halign: 'center' },
      1:  { cellWidth: 16 },
      2:  { cellWidth: 25 },
      3:  { cellWidth: 22 },
      4:  { cellWidth: 18 },
      5:  { cellWidth: 28 },
      6:  { cellWidth: 18, halign: 'right', fontStyle: 'bold' },
      7:  { cellWidth: 16, halign: 'right', textColor: [22, 163, 74] },
      8:  { cellWidth: 16, halign: 'right', textColor: [2, 132, 199] },
      9:  { cellWidth: 17, halign: 'right', fontStyle: 'bold', textColor: [21, 128, 61] },
      10: { cellWidth: 18, halign: 'right', fontStyle: 'bold', textColor: [234, 88, 12] },
      11: { cellWidth: 17, halign: 'right', textColor: [220, 38, 38] },
      12: { cellWidth: 16, halign: 'right', textColor: [220, 38, 38] },
      13: { cellWidth: 16, halign: 'right', textColor: [220, 38, 38] },
      14: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
    },
    didParseCell(data) {
      if (data.section === 'head' || data.section === 'foot') {
        if (data.column.index === 0) data.cell.styles.halign = 'center'
        else if (data.column.index >= 6) data.cell.styles.halign = 'right'
      }
    },
  })

  const pageCount = addPdfPageFooters(doc, 'Full Accounting Report', vehicleName, fontFamily)
  const filename  = buildExportFilename('Full_Accounting', vehicleName, 'pdf')
  const blob      = doc.output('blob')
  const file      = new File([blob], filename, { type: 'application/pdf' })
  const url       = URL.createObjectURL(blob)

  return { blob, file, filename, url, pageCount }
}

// =============================================================================
//  B2. ACCOUNT PDF EXPORTS (DETAILED JOB-WISE ITEM BREAKDOWN REPORTS)
//      Completely separate from existing Normal PDF / Excel / CSV exports.
// =============================================================================

// Canonical item classification lives in `./drilling` (`classifyAccountingItem`)
function classifyBreakdownItem(name = '') {
  return classifyAccountingItem(name).bucket === 'material' ? 'material' : 'service'
}

export function formatBreakdownHeading(inv) {
  const name = String(inv?.customers?.name || '').trim()
  const village = String(inv?.customers?.village || '').trim()
  const parts = [name, village].filter(Boolean)
  return parts.length > 0
    ? `ITEM-WISE BREAKDOWN (${parts.join(' – ')})`
    : 'ITEM-WISE BREAKDOWN'
}

function formatQtyCell(qty, unit) {
  const num = Number(qty)
  if (qty === '' || qty === null || qty === undefined || !Number.isFinite(num) || num === 0) return '—'
  const cleanQty = Number.isInteger(num) ? String(num) : String(Number(num.toFixed(2)))
  return unit ? `${cleanQty} ${unit}` : cleanQty
}

function formatRateCell(rate, unit, supportsRupee) {
  const num = Number(rate)
  if (rate === '' || rate === null || rate === undefined || !Number.isFinite(num) || num === 0) return '—'
  const cleanRate = Number.isInteger(num) ? num.toLocaleString('en-IN') : Number(num.toFixed(2)).toLocaleString('en-IN')
  const sym = supportsRupee ? '₹' : 'Rs. '
  return `${sym}${cleanRate}${unit ? `/${unit}` : ''}`
}

function extractBreakdownRowsForPdf(inv, supportsRupee) {
  const fmt = (v) => pdfCurrency(v, supportsRupee)
  const sym = supportsRupee ? '₹' : 'Rs. '

  const lineItems = resolveInvoiceLineItemsWithCostFallback(inv)

  const extraCharges = Array.isArray(inv?.invoice_charges) ? inv.invoice_charges : []
  const rows = []

  // Legacy fallback when no line_items JSON was stored
  if (lineItems.length === 0 && Number(inv?.basic_amount) > 0) {
    const depth = Number(inv?.total_depth_ft || 0)
    const rate  = Number(inv?.rate_per_foot || 0)
    rows.push({
      item: 'Drilling / Service',
      shareType: 'Service (10%)',
      shareKind: 'service',
      qty: depth > 0 ? formatQtyCell(depth, 'ft') : '—',
      rate: rate > 0 ? formatRateCell(rate, 'ft', supportsRupee) : '—',
      amount: fmt(Number(inv.basic_amount)),
      hasCustomNote: false,
    })
  }

  for (const it of lineItems) {
    const amt = Number(it?.amount || 0)
    const qty = Number(it?.qty || 0)
    // Skip empty placeholder rows with zero qty & zero amount
    if (amt === 0 && qty === 0) continue

    const shareKind = classifyBreakdownItem(it?.name)
    const matCalc = calcMaterialItemCostProfit(it)
    let itemText = String(it?.name || 'Item').trim() || 'Item'
    if (matCalc.hasCustomCost) {
      const costUnit = it?.unit ? `/${it.unit}` : ''
      if (shareKind === 'service') {
        itemText += `\nMy Cost: ${fmt(matCalc.costRate)}${costUnit} · Service Cost Deduction: ${fmt(matCalc.actualCost)}`
      } else {
        const pctSuffix = matCalc.marginPct !== null ? ` (${matCalc.marginPct}%)` : ''
        itemText += `\nMy Cost: ${fmt(matCalc.costRate)}${costUnit} · My Margin: ${fmt(matCalc.marginPerUnit)}${costUnit} · Actual Cost: ${fmt(matCalc.actualCost)} · Total Margin: ${fmt(matCalc.totalMargin)}${pctSuffix}`
      }
    }

    rows.push({
      item: itemText,
      shareType: shareKind === 'material' ? 'Material / Pipe' : 'Service (10%)',
      shareKind,
      qty: formatQtyCell(it?.qty, it?.unit),
      rate: formatRateCell(it?.rate, it?.unit, supportsRupee),
      amount: fmt(amt),
      hasCustomNote: matCalc.hasCustomCost,
    })
  }

  for (const c of extraCharges) {
    const amt = Number(c?.amount || 0)
    if (amt === 0 && !c?.description) continue
    const shareKind = classifyBreakdownItem(c?.description)
    rows.push({
      item: String(c?.description || 'Additional Charge').trim(),
      shareType: shareKind === 'material' ? 'Material / Pipe' : 'Service (10%)',
      shareKind,
      qty: '—',
      rate: '—',
      amount: fmt(amt),
      hasCustomNote: false,
    })
  }

  const discount = Number(inv?.discount || 0)
  if (discount > 0) {
    rows.push({
      item: 'Discount',
      shareType: 'Deduction',
      shareKind: 'discount',
      qty: '—',
      rate: '—',
      amount: `-${fmt(discount)}`,
      hasCustomNote: false,
    })
  }

  return rows
}

function drawContinuationHeader(doc, { reportLabel, vehicleName, periodLabel, fontFamily }) {
  const pageWidth = doc.internal.pageSize.getWidth()
  const margin = 12
  doc.setFillColor(241, 245, 249)
  doc.setDrawColor(203, 213, 225)
  doc.rect(margin, 8, pageWidth - margin * 2, 7.5, 'FD')
  doc.setFont(fontFamily, 'bold')
  doc.setFontSize(7.5)
  doc.setTextColor(30, 41, 59)
  doc.text(`KUSHWAHA BOREWELL — ${reportLabel.toUpperCase()} (CONTINUED)`, margin + 2.5, 13)
  doc.setFont(fontFamily, 'normal')
  doc.setTextColor(71, 85, 105)
  doc.text(`${vehicleName || 'Vehicle'}  |  ${periodLabel || 'All Time'}`, pageWidth - margin - 2.5, 13, { align: 'right' })
  return 18
}

function renderJobWithBreakdownBlock(doc, autoTable, {
  serialNo,
  inv,
  fullRow = null,
  supportsRupee,
  fontFamily,
  startY,
  reportLabel,
  vehicleName,
  periodLabel,
}) {
  const pageWidth  = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const margin     = 12
  const usableW    = pageWidth - margin * 2
  const fmt        = (v) => pdfCurrency(v, supportsRupee)

  const breakdownRows = extractBreakdownRowsForPdf(inv, supportsRupee)
  const drillingAmt   = Number(inv?.drillingAmt ?? inv?.serviceAmt ?? 0)
  const recuttingAmt  = Number(inv?.recuttingAmt || 0)
  const flushingAmt   = Number(inv?.flushingAmt || 0)
  const onlyComm      = Number(inv?.onlyCommission ?? inv?.serviceCommission ?? 0)
  const matSelling    = Number(inv?.materialSellingTotal ?? inv?.pipeAmt ?? 0)
  const matActualCost = Number(inv?.materialActualCost || 0)
  const svcActualCost = Number(inv?.serviceActualCost || 0)
  const matPipeShare  = Number(inv?.materialPipeShare ?? inv?.pipeShare ?? 0)
  const totalCost     = Number(inv?.totalActualCost ?? inv?.actualMaterialCost ?? 0)
  const hasDetailStrip = totalCost > 0 || recuttingAmt > 0 || flushingAmt > 0 || matSelling > 0
  const headingText   = formatBreakdownHeading(inv)
  const dr            = formatDepthRateDisplay(fullRow ? fullRow.depthRate : extractJobDepthRate(inv))

  // Estimate block height to keep job header + item breakdown + financial summary together where possible
  const customNoteExtra = breakdownRows.reduce((s, r) => s + (r.hasCustomNote ? 3.8 : 0), 0)
  const estHeight = 14 + 5.5 + 6 + Math.max(1, breakdownRows.length) * 5.6 + customNoteExtra + (hasDetailStrip ? 16 : 9.5) + 4
  let y = startY
  if (y + estHeight > pageHeight - 16 && y > 36) {
    doc.addPage()
    y = drawContinuationHeader(doc, { reportLabel, vehicleName, periodLabel, fontFamily })
  }

  // 1. Main Job Row Table (mirrors existing Job Accounting / Full Accounting columns)
  const isFull = Boolean(fullRow)
  const mainHead = isFull
    ? [['S.No.', 'Date', 'Customer', 'Village', 'Invoice', 'Depth × Rate', 'Job Amt', 'Only Commission', 'Material / Pipe Share', 'Co. Share After Cost', 'Owner Share', 'Balance']]
    : [['S.No.', 'Date', 'Customer', 'Village', 'Invoice', 'Depth × Rate', 'Total Job', 'Only Commission', 'Material / Pipe Share', 'Co. Share After Cost', 'Owner Share']]

  const invCoShareAfterCost = getCompanyShareAfterCost(inv)
  const mainRow = isFull
    ? [[
        String(serialNo),
        formatDate(fullRow.date || inv?.invoice_date),
        inv?.customers?.name || fullRow.party || '—',
        inv?.customers?.village || fullRow.partySub || '—',
        inv?.invoice_number || fullRow.reference || '—',
        dr.multiLine,
        fmt(fullRow.jobAmount ?? inv?.final_amount ?? 0),
        fmt(fullRow.svcComm ?? onlyComm),
        fmt(fullRow.pipeShare ?? matPipeShare),
        fmt(fullRow.coShare ?? invCoShareAfterCost),
        fmt(fullRow.ownerShare ?? inv?.vehicleOwnerShare ?? 0),
        {
          content: fmt(fullRow.balance || 0),
          styles: { fontStyle: 'bold', textColor: (fullRow.balance || 0) >= 0 ? [21, 128, 61] : [220, 38, 38] },
        },
      ]]
    : [[
        String(serialNo),
        formatDate(inv?.invoice_date),
        inv?.customers?.name || '—',
        inv?.customers?.village || '—',
        inv?.invoice_number || '—',
        dr.multiLine,
        fmt(inv?.final_amount || 0),
        fmt(onlyComm),
        fmt(matPipeShare),
        fmt(invCoShareAfterCost),
        fmt(inv?.vehicleOwnerShare || 0),
      ]]

  const mainColStyles = isFull
    ? {
        0:  { cellWidth: 9, halign: 'center', fontStyle: 'bold' },
        1:  { cellWidth: 19 },
        2:  { cellWidth: 27, fontStyle: 'bold' },
        3:  { cellWidth: 21 },
        4:  { cellWidth: 22 },
        5:  { cellWidth: 37 },
        6:  { cellWidth: 23, halign: 'right', fontStyle: 'bold' },
        7:  { cellWidth: 21, halign: 'right', textColor: [22, 163, 74] },
        8:  { cellWidth: 21, halign: 'right', textColor: [2, 132, 199] },
        9:  { cellWidth: 23, halign: 'right', fontStyle: 'bold', textColor: [21, 128, 61] },
        10: { cellWidth: 24, halign: 'right', fontStyle: 'bold', textColor: [234, 88, 12] },
        11: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
      }
    : {
        0:  { cellWidth: 10, halign: 'center', fontStyle: 'bold' },
        1:  { cellWidth: 21 },
        2:  { cellWidth: 30, fontStyle: 'bold' },
        3:  { cellWidth: 24 },
        4:  { cellWidth: 24 },
        5:  { cellWidth: 42 },
        6:  { cellWidth: 25, halign: 'right', fontStyle: 'bold' },
        7:  { cellWidth: 23, halign: 'right', textColor: [22, 163, 74] },
        8:  { cellWidth: 23, halign: 'right', textColor: [2, 132, 199] },
        9:  { cellWidth: 25, halign: 'right', fontStyle: 'bold', textColor: [21, 128, 61] },
        10: { cellWidth: 26, halign: 'right', fontStyle: 'bold', textColor: [234, 88, 12] },
      }

  autoTable(doc, {
    startY: y,
    head: mainHead,
    body: mainRow,
    showHead: 'firstPage',
    rowPageBreak: 'avoid',
    margin: { top: 18, left: margin, right: margin, bottom: 16 },
    styles: {
      font: fontFamily,
      fontSize: 7.4,
      cellPadding: 1.6,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.22,
      overflow: 'linebreak',
      valign: 'top',
    },
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.1,
      cellPadding: 1.4,
    },
    bodyStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: mainColStyles,
    didParseCell(data) {
      if (data.section === 'head') {
        if (data.column.index === 0) data.cell.styles.halign = 'center'
        else if (data.column.index >= 6) data.cell.styles.halign = 'right'
      }
    },
  })

  y = (doc.lastAutoTable?.finalY || y + 12) + 1.5

  // 2. Item-wise Breakdown Sub-header + Bordered Table
  if (y + 12 > pageHeight - 16) {
    doc.addPage()
    y = drawContinuationHeader(doc, { reportLabel, vehicleName, periodLabel, fontFamily })
  }

  const indentLeft = margin + 4
  const subW = pageWidth - indentLeft - margin

  // Subtle accent bar on left + Heading text
  doc.setFillColor(241, 245, 249)
  doc.setDrawColor(203, 213, 225)
  doc.rect(indentLeft, y, subW, 5.4, 'FD')
  doc.setFillColor(37, 99, 235)
  doc.rect(indentLeft, y, 1.4, 5.4, 'F')

  doc.setFont(fontFamily, 'bold')
  doc.setFontSize(7.1)
  doc.setTextColor(30, 41, 59)
  doc.text(headingText, indentLeft + 3.2, y + 3.8)
  y += 5.4

  const breakdownBody = breakdownRows.length > 0
    ? breakdownRows.map(r => [
        r.item,
        {
          content: r.shareType,
          styles: {
            textColor: r.shareKind === 'material'
              ? [2, 132, 199]
              : r.shareKind === 'discount'
                ? [220, 38, 38]
                : [21, 128, 61],
            fontStyle: 'bold',
          },
        },
        r.qty,
        r.rate,
        {
          content: r.amount,
          styles: {
            fontStyle: 'bold',
            textColor: r.shareKind === 'discount' ? [220, 38, 38] : [15, 23, 42],
          },
        },
      ])
    : [['No item-wise breakdown recorded for this invoice', '—', '—', '—', fmt(inv?.final_amount || 0)]]

  autoTable(doc, {
    startY: y,
    head: [['Item / Material', 'Share Rule', 'Quantity', 'Rate', 'Amount']],
    body: breakdownBody,
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    margin: { top: 18, left: indentLeft, right: margin, bottom: 16 },
    styles: {
      font: fontFamily,
      fontSize: 7.1,
      cellPadding: 1.35,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      overflow: 'linebreak',
      valign: 'top',
    },
    headStyles: {
      fillColor: [226, 232, 240],
      textColor: [30, 41, 59],
      fontStyle: 'bold',
      fontSize: 6.9,
      cellPadding: 1.25,
    },
    alternateRowStyles: {
      fillColor: [252, 253, 255],
    },
    columnStyles: {
      0: { cellWidth: 115 },
      1: { cellWidth: 32, halign: 'center' },
      2: { cellWidth: 38, halign: 'right' },
      3: { cellWidth: 40, halign: 'right' },
      4: { cellWidth: 44, halign: 'right' },
    },
    didParseCell(data) {
      if (data.section === 'head') {
        if (data.column.index === 1) data.cell.styles.halign = 'center'
        else if (data.column.index >= 2) data.cell.styles.halign = 'right'
      }
    },
  })

  y = (doc.lastAutoTable?.finalY || y + 10)

  // 3. Job Financial Summary Strip immediately below breakdown
  const summaryH = hasDetailStrip ? 14.5 : 8.2
  if (y + summaryH > pageHeight - 16) {
    doc.addPage()
    y = drawContinuationHeader(doc, { reportLabel, vehicleName, periodLabel, fontFamily })
    doc.setFont(fontFamily, 'bold')
    doc.setFontSize(7.2)
    doc.setTextColor(71, 85, 105)
    doc.text(`Job #${serialNo} — ${inv?.customers?.name || '—'} (${inv?.invoice_number || '—'}) — Financial Summary`, indentLeft, y + 3)
    y += 4.5
  }

  doc.setFillColor(248, 250, 252)
  doc.setDrawColor(203, 213, 225)
  doc.rect(indentLeft, y, subW, summaryH, 'FD')

  const cols = [
    { label: 'Service Total',         val: fmt(inv?.serviceAmt || 0),        rgb: [15, 23, 42] },
    { label: 'Only Commission',       val: fmt(onlyComm),                    rgb: onlyComm >= 0 ? [22, 163, 74] : [220, 38, 38] },
    { label: 'Material Selling',      val: fmt(matSelling),                  rgb: [15, 23, 42] },
    { label: 'Material / Pipe Share', val: fmt(matPipeShare),                rgb: matPipeShare >= 0 ? [2, 132, 199] : [220, 38, 38] },
    { label: 'Co. Share After Cost',  val: fmt(invCoShareAfterCost),         rgb: invCoShareAfterCost >= 0 ? [21, 128, 61] : [220, 38, 38] },
    { label: 'Owner Share',           val: fmt(inv?.vehicleOwnerShare || 0), rgb: [234, 88, 12] },
  ]
  const colW = subW / cols.length
  cols.forEach((c, idx) => {
    const cx = indentLeft + idx * colW + 2.2
    doc.setFont(fontFamily, 'normal')
    doc.setFontSize(6.4)
    doc.setTextColor(100, 116, 139)
    doc.text(c.label, cx, y + 3.1)
    doc.setFont(fontFamily, 'bold')
    doc.setFontSize(7.5)
    doc.setTextColor(c.rgb[0], c.rgb[1], c.rgb[2])
    doc.text(c.val, cx, y + 6.9)
  })

  if (hasDetailStrip) {
    doc.setDrawColor(226, 232, 240)
    doc.line(indentLeft, y + 8.3, indentLeft + subW, y + 8.3)
    const matY = y + 12.6
    doc.setFont(fontFamily, 'normal')
    doc.setFontSize(6.6)
    doc.setTextColor(100, 116, 139)
    const detailParts = [
      `Drilling: ${fmt(drillingAmt)}`,
      `Recutting: ${fmt(recuttingAmt)}`,
      `Flushing: ${fmt(flushingAmt)}`,
      `Mat. Cost: ${fmt(matActualCost)}`,
    ]
    if (svcActualCost > 0) detailParts.push(`Svc Cost: ${fmt(svcActualCost)}`)
    if (totalCost > 0) detailParts.push(`Gross Co. Share: ${fmt(inv?.grossCompanyShare ?? inv?.totalCompanyShare ?? 0)}`)
    doc.text(detailParts.join('   |   '), indentLeft + 2.2, matY)
  }

  return y + summaryH + 4.5
}

/**
 * Job Accounting — Account PDF (Detailed Statement with Job-wise Item Breakdown).
 * Exports ALL filtered jobs for the selected date range (not only UI-expanded rows).
 */
export async function generateJobAccountPDF({ invoices = [], summary = {}, meta = {} }) {
  const { vehicleName = '', vehicleReg = '', periodLabel = 'All Time' } = meta
  const [{ jsPDF }, { default: autoTable }, fonts, logoDataUrl] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    loadUnicodePdfFonts(),
    loadLogoDataUrl(),
  ])

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const { fontFamily, supportsRupee } = registerPdfFont(doc, fonts)
  const fmt = (v) => pdfCurrency(v, supportsRupee)
  const generatedDate = formatDate(todayLocalISO())
  const reportLabel = 'Job Accounting — Account Report'

  let y = drawPdfHeader(doc, {
    title: 'JOB ACCOUNTING — DETAILED ACCOUNT REPORT (ITEM-WISE BREAKDOWN)',
    reportType: 'Account PDF',
    vehicleName,
    vehicleReg,
    periodLabel,
    generatedDate,
    logoDataUrl,
    fontFamily,
    extraRight: `Jobs: ${summary.jobCount || invoices.length}`,
  })

  y = drawPdfSummaryBoxes(doc, [
    { label: 'Total Jobs',         value: String(summary.jobCount || invoices.length), rgb: [15, 23, 42] },
    { label: 'Total Job Amount',   value: fmt(summary.totalInv || 0),                  rgb: [37, 99, 235] },
    { label: 'Only Commission',      value: fmt(summary.totalSvcComm || 0),              rgb: Number(summary.totalSvcComm || 0) >= 0 ? [22, 163, 74] : [220, 38, 38] },
    { label: 'Material / Pipe Share', value: fmt(summary.totalPipeShare || 0),           rgb: Number(summary.totalPipeShare || 0) >= 0 ? [2, 132, 199] : [220, 38, 38] },
    { label: 'Co. Share After Cost', value: fmt(summary.totalCoShare || 0),             rgb: Number(summary.totalCoShare || 0) >= 0 ? [21, 128, 61] : [220, 38, 38] },
    { label: 'Owner Share',        value: fmt(summary.totalOwner || 0),                rgb: [234, 88, 12] },
  ], y, fontFamily)

  for (let i = 0; i < invoices.length; i++) {
    y = renderJobWithBreakdownBlock(doc, autoTable, {
      serialNo: i + 1,
      inv: invoices[i],
      fullRow: null,
      supportsRupee,
      fontFamily,
      startY: y,
      reportLabel,
      vehicleName,
      periodLabel,
    })
  }

  // Final Overall Grand Total Summary Table
  const pageHeight = doc.internal.pageSize.getHeight()
  if (y + 20 > pageHeight - 16) {
    doc.addPage()
    y = drawContinuationHeader(doc, { reportLabel, vehicleName, periodLabel, fontFamily })
  }

  autoTable(doc, {
    startY: y,
    head: [['Grand Total Summary', 'Total Jobs', 'Total Job Amount', 'Only Commission', 'Material / Pipe Share', 'Co. Share After Cost', 'Owner Share']],
    body: [[
      `${vehicleName || 'Vehicle'} (${periodLabel})`,
      String(summary.jobCount || invoices.length),
      fmt(summary.totalInv || 0),
      fmt(summary.totalSvcComm || 0),
      fmt(summary.totalPipeShare || 0),
      fmt(summary.totalCoShare || 0),
      fmt(summary.totalOwner || 0),
    ]],
    margin: { left: 12, right: 12, bottom: 16 },
    styles: {
      font: fontFamily,
      fontSize: 8.2,
      cellPadding: 2.2,
      fontStyle: 'bold',
      textColor: [15, 23, 42],
      lineColor: [148, 163, 184],
      lineWidth: 0.25,
    },
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontSize: 7.5,
    },
    bodyStyles: {
      fillColor: [226, 232, 240],
    },
    columnStyles: {
      0: { cellWidth: 78 },
      1: { cellWidth: 23, halign: 'center' },
      2: { cellWidth: 36, halign: 'right' },
      3: { cellWidth: 34, halign: 'right', textColor: [22, 163, 74] },
      4: { cellWidth: 32, halign: 'right', textColor: [2, 132, 199] },
      5: { cellWidth: 35, halign: 'right', textColor: [21, 128, 61] },
      6: { cellWidth: 35, halign: 'right', textColor: [234, 88, 12] },
    },
    didParseCell(data) {
      if (data.section === 'head') {
        if (data.column.index === 1) data.cell.styles.halign = 'center'
        else if (data.column.index >= 2) data.cell.styles.halign = 'right'
      }
    },
  })

  const pageCount = addPdfPageFooters(doc, reportLabel, vehicleName, fontFamily)
  const filename  = buildExportFilename('Job_Account_Report', vehicleName, 'pdf')
  const blob      = doc.output('blob')
  const file      = new File([blob], filename, { type: 'application/pdf' })
  const url       = URL.createObjectURL(blob)

  return { blob, file, filename, url, pageCount }
}

/**
 * Full Accounting — Account PDF (Detailed Consolidated Statement with Job-wise Item Breakdown).
 * Combines ALL filtered Full Accounting entries (Jobs with Item-wise Breakdown + Fuel + Labour/Other Expenses)
 * preserving exact chronological Running Balance, Opening Balance B/F, Fuel Summary, and Grand Totals.
 */
export async function generateFullAccountPDF({ fullAccounting = {}, meta = {} }) {
  const { vehicleName = '', vehicleReg = '', periodLabel = 'All Time', from = null, sortOrder = 'asc' } = meta
  const rows = fullAccounting.rows || []
  const totals = fullAccounting.totals || {}
  const { openingBalance = 0, hasOpeningBalance = false, closingBalance = 0 } = fullAccounting
  const { totalLabour, totalOtherOnly } = computeFullLabourOtherTotals(rows)

  const [{ jsPDF }, { default: autoTable }, fonts, logoDataUrl] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    loadUnicodePdfFonts(),
    loadLogoDataUrl(),
  ])

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const { fontFamily, supportsRupee } = registerPdfFont(doc, fonts)
  const fmt = (v) => pdfCurrency(v, supportsRupee)
  const generatedDate = formatDate(todayLocalISO())
  const reportLabel = 'Full Accounting — Account Report'
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const margin = 12

  let y = drawPdfHeader(doc, {
    title: 'FULL ACCOUNTING — DETAILED ACCOUNT REPORT (ITEM-WISE BREAKDOWN)',
    reportType: 'Account PDF',
    vehicleName,
    vehicleReg,
    periodLabel,
    generatedDate,
    logoDataUrl,
    fontFamily,
    extraRight: `Order: ${sortOrder === 'desc' ? 'Newest First' : 'Oldest First'}`,
  })

  y = drawPdfSummaryBoxes(doc, [
    { label: 'Total Job Revenue',    value: fmt(totals.totalJobRevenue || 0),   rgb: [37, 99, 235] },
    { label: 'Co. Share After Cost', value: fmt(totals.totalCompanyShare || 0), rgb: Number(totals.totalCompanyShare || 0) >= 0 ? [21, 128, 61] : [220, 38, 38] },
    { label: 'Total Fuel Expense',   value: fmt(totals.totalFuel || 0),         rgb: [220, 38, 38] },
    { label: 'Labour Expense',       value: fmt(totalLabour),                   rgb: [220, 38, 38] },
    { label: 'Other Expenses',       value: fmt(totalOtherOnly),                rgb: [220, 38, 38] },
    {
      label: hasOpeningBalance ? 'Closing Balance' : 'Net Profit / Balance',
      value: fmt(closingBalance || 0),
      rgb: (closingBalance || 0) >= 0 ? [21, 128, 61] : [220, 38, 38],
    },
  ], y, fontFamily)

  // Compact Fuel Accounting strip
  doc.setFillColor(248, 250, 252)
  doc.setDrawColor(226, 232, 240)
  doc.rect(margin, y, pageWidth - margin * 2, 7.5, 'FD')
  doc.setFont(fontFamily, 'bold')
  doc.setFontSize(7.6)
  doc.setTextColor(30, 41, 59)
  doc.text('Fuel Accounting:', margin + 3, y + 5)
  doc.setFont(fontFamily, 'normal')
  doc.setTextColor(71, 85, 105)
  const fuelParts = [
    `Diesel: ${totals.dieselLitres || 0} L`,
    `Petrol: ${totals.petrolLitres || 0} L`,
  ]
  if (Number(totals.unspecifiedLitres || 0) > 0) fuelParts.push(`Untagged: ${totals.unspecifiedLitres} L`)
  fuelParts.push(`Entries: ${totals.fuelEntryCount || 0}`)
  fuelParts.push(`Total Litres: ${totals.totalLitres || 0} L`)
  fuelParts.push(`Total Fuel Expense: ${fmt(totals.totalFuel || 0)}`)
  doc.text(fuelParts.join('   |   '), margin + 31, y + 5)
  y += 10.5

  const drawOpeningBalanceStrip = () => {
    if (y + 10 > pageHeight - 16) {
      doc.addPage()
      y = drawContinuationHeader(doc, { reportLabel, vehicleName, periodLabel, fontFamily })
    }
    doc.setFillColor(241, 245, 249)
    doc.setDrawColor(203, 213, 225)
    doc.rect(margin, y, pageWidth - margin * 2, 7.2, 'FD')
    doc.setFont(fontFamily, 'bold')
    doc.setFontSize(7.5)
    doc.setTextColor(71, 85, 105)
    doc.text(`${from ? formatDate(from) : '—'}   |   Opening Balance (B/F from prior period)`, margin + 3, y + 4.8)
    doc.setTextColor(openingBalance >= 0 ? 21 : 220, openingBalance >= 0 ? 128 : 38, openingBalance >= 0 ? 61 : 38)
    doc.text(`Balance: ${fmt(openingBalance)}`, pageWidth - margin - 3, y + 4.8, { align: 'right' })
    y += 9.5
  }

  // Helper to flush consecutive non-job ledger rows (Fuel / Labour / Other Expenses) as one crisp bordered table
  let pendingNonJobRows = []
  const flushNonJobRows = () => {
    if (pendingNonJobRows.length === 0) return
    if (y + 16 > pageHeight - 16) {
      doc.addPage()
      y = drawContinuationHeader(doc, { reportLabel, vehicleName, periodLabel, fontFamily })
    }
    autoTable(doc, {
      startY: y,
      head: [['S.No.', 'Date', 'Particulars', 'Party / Pump', 'Ref / Mode', 'Fuel Expense', 'Labour Expense', 'Other Expense', 'Balance']],
      body: pendingNonJobRows.map(({ serialNo, row }) => {
        const { labourExpense, otherExpense } = splitFullRowExpenses(row)
        const partText = row.particularsSub ? `${row.particulars}\n${row.particularsSub}` : row.particulars
        const partyText = row.partySub ? `${row.party}\n${row.partySub}` : (row.party || '—')
        return [
          String(serialNo),
          formatDate(row.date),
          partText,
          partyText,
          row.reference || '—',
          row.fuelExpense != null ? fmt(row.fuelExpense) : '—',
          labourExpense != null ? fmt(labourExpense) : '—',
          otherExpense != null ? fmt(otherExpense) : '—',
          {
            content: fmt(row.balance || 0),
            styles: { fontStyle: 'bold', textColor: (row.balance || 0) >= 0 ? [21, 128, 61] : [220, 38, 38] },
          },
        ]
      }),
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      margin: { top: 18, left: margin, right: margin, bottom: 16 },
      styles: {
        font: fontFamily,
        fontSize: 7.2,
        cellPadding: 1.5,
        textColor: [15, 23, 42],
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
        overflow: 'linebreak',
        valign: 'top',
      },
      headStyles: {
        fillColor: [71, 85, 105],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 7.0,
      },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        0: { cellWidth: 10, halign: 'center' },
        1: { cellWidth: 22 },
        2: { cellWidth: 64 },
        3: { cellWidth: 38 },
        4: { cellWidth: 24 },
        5: { cellWidth: 28, halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold' },
        6: { cellWidth: 28, halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold' },
        7: { cellWidth: 28, halign: 'right', textColor: [220, 38, 38], fontStyle: 'bold' },
        8: { cellWidth: 31, halign: 'right', fontStyle: 'bold' },
      },
      didParseCell(data) {
        if (data.section === 'head') {
          if (data.column.index === 0) data.cell.styles.halign = 'center'
          else if (data.column.index >= 5) data.cell.styles.halign = 'right'
        }
      },
    })
    y = (doc.lastAutoTable?.finalY || y + 12) + 4
    pendingNonJobRows = []
  }

  if (hasOpeningBalance && sortOrder === 'asc') drawOpeningBalanceStrip()

  rows.forEach((row, idx) => {
    const serialNo = idx + 1
    if (row.sourceType === 'job') {
      flushNonJobRows()
      y = renderJobWithBreakdownBlock(doc, autoTable, {
        serialNo,
        inv: row.invoice || {
          invoice_date: row.date,
          invoice_number: row.reference,
          customers: { name: row.party, village: row.partySub },
          final_amount: row.jobAmount,
          serviceCommission: row.svcComm,
          pipeShare: row.pipeShare,
          totalCompanyShare: row.grossCoShare ?? row.coShare,
          netCompanyProfitAfterCost: row.coShare,
          companyShareAfterCost: row.coShare,
          vehicleOwnerShare: row.ownerShare,
        },
        fullRow: row,
        supportsRupee,
        fontFamily,
        startY: y,
        reportLabel,
        vehicleName,
        periodLabel,
      })
    } else {
      pendingNonJobRows.push({ serialNo, row })
    }
  })
  flushNonJobRows()

  if (hasOpeningBalance && sortOrder === 'desc') drawOpeningBalanceStrip()

  // Final Overall Grand Total Summary Table
  if (y + 22 > pageHeight - 16) {
    doc.addPage()
    y = drawContinuationHeader(doc, { reportLabel, vehicleName, periodLabel, fontFamily })
  }

  autoTable(doc, {
    startY: y,
    head: [['Grand Total', 'Entries', 'Job Revenue', 'Only Commission', 'Material / Pipe Share', 'Co. Share After Cost', 'Owner Share', 'Fuel Exp.', 'Labour Exp.', 'Other Exp.', hasOpeningBalance ? 'Closing Bal.' : 'Net Balance']],
    body: [[
      `${vehicleName || 'Vehicle'}`,
      String(rows.length),
      fmt(totals.totalJobRevenue || 0),
      fmt(totals.totalServiceComm || 0),
      fmt(totals.totalPipeShare || 0),
      fmt(totals.totalCompanyShare || 0),
      fmt(totals.totalOwnerShare || 0),
      fmt(totals.totalFuel || 0),
      fmt(totalLabour),
      fmt(totalOtherOnly),
      {
        content: fmt(closingBalance || 0),
        styles: { textColor: (closingBalance || 0) >= 0 ? [21, 128, 61] : [220, 38, 38] },
      },
    ]],
    margin: { left: margin, right: margin, bottom: 16 },
    styles: {
      font: fontFamily,
      fontSize: 7.3,
      cellPadding: 2.0,
      fontStyle: 'bold',
      textColor: [15, 23, 42],
      lineColor: [148, 163, 184],
      lineWidth: 0.25,
    },
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontSize: 6.8,
    },
    bodyStyles: {
      fillColor: [226, 232, 240],
    },
    columnStyles: {
      0:  { cellWidth: 33 },
      1:  { cellWidth: 14, halign: 'center' },
      2:  { cellWidth: 26, halign: 'right' },
      3:  { cellWidth: 24, halign: 'right', textColor: [22, 163, 74] },
      4:  { cellWidth: 24, halign: 'right', textColor: [2, 132, 199] },
      5:  { cellWidth: 26, halign: 'right', textColor: [21, 128, 61] },
      6:  { cellWidth: 26, halign: 'right', textColor: [234, 88, 12] },
      7:  { cellWidth: 24, halign: 'right', textColor: [220, 38, 38] },
      8:  { cellWidth: 24, halign: 'right', textColor: [220, 38, 38] },
      9:  { cellWidth: 24, halign: 'right', textColor: [220, 38, 38] },
      10: { cellWidth: 28, halign: 'right' },
    },
    didParseCell(data) {
      if (data.section === 'head') {
        if (data.column.index === 1) data.cell.styles.halign = 'center'
        else if (data.column.index >= 2) data.cell.styles.halign = 'right'
      }
    },
  })

  const pageCount = addPdfPageFooters(doc, reportLabel, vehicleName, fontFamily)
  const filename  = buildExportFilename('Full_Account_Report', vehicleName, 'pdf')
  const blob      = doc.output('blob')
  const file      = new File([blob], filename, { type: 'application/pdf' })
  const url       = URL.createObjectURL(blob)

  return { blob, file, filename, url, pageCount }
}

// =============================================================================
//  C. NATIVE WEB SHARE API + HONEST WHATSAPP FALLBACK
// =============================================================================

export function canNativeSharePdfFile(file) {
  if (typeof navigator === 'undefined' || !file) return false
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false
  try {
    return navigator.canShare({ files: [file] })
  } catch {
    return false
  }
}

export async function sharePdfNative({ file, title, text }) {
  if (!canNativeSharePdfFile(file)) {
    return { shared: false, reason: 'unsupported' }
  }
  try {
    await navigator.share({
      files: [file],
      title,
      text,
    })
    return { shared: true }
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { shared: false, reason: 'cancelled' }
    }
    throw err
  }
}

export function buildWhatsAppReportMessage({ reportTitle, vehicleName, vehicleReg, periodLabel, summaryLines = [], filename }) {
  return buildAccountingReportWhatsAppMessage({
    reportTitle,
    vehicleName,
    vehicleReg,
    periodLabel,
    summaryLines,
    filename,
  })
}

export function openWhatsAppWithReportMessage(message) {
  const url = `https://wa.me/?text=${encodeURIComponent(message)}`
  window.open(url, '_blank', 'noopener,noreferrer')
}

export function downloadGeneratedPdf(blob, filename) {
  triggerBlobDownload(blob, filename)
}
