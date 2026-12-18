// ─────────────────────────────────────────────────────────────────────────────
//  WHATSAPP SHARING UTILITY (DEDICATED HINDI MESSAGE LANGUAGE)
//  Shared helper used by Invoice, Customer Ledger, Customer List, and Reports.
//
//  LANGUAGE POLICY (INDEPENDENT OF APP UI LANGUAGE):
//    - The application UI language (English / Hindi / Hinglish) stays completely
//      independent via LangContext & src/lib/i18n.js.
//    - ALL outgoing WhatsApp messages are ALWAYS generated in natural Hindi
//      (`WHATSAPP_MESSAGE_LANG = 'hi'`), regardless of the selected app language.
//    - Financial values (₹ amounts), calculations, customer names, vehicle names,
//      invoice numbers, and dates are NEVER altered or translated.
// ─────────────────────────────────────────────────────────────────────────────

import { formatCurrency, formatDate } from './format'

/**
 * Dedicated WhatsApp message language setting — always Hindi ('hi'),
 * strictly decoupled from the application's UI i18n language.
 */
export const WHATSAPP_MESSAGE_LANG = 'hi'

/**
 * Clean a mobile number to 10 digits (+91 prefix).
 * Returns null if invalid.
 */
function sanitizeMobile(mobile) {
  if (!mobile) return null
  const digits = String(mobile).replace(/\D/g, '')
  if (digits.length === 10) return '91' + digits
  if (digits.length === 12 && digits.startsWith('91')) return digits
  if (digits.length === 11 && digits.startsWith('0')) return '91' + digits.slice(1)
  return null
}

/**
 * Translate standard system-generated ledger descriptions into natural Hindi
 * for WhatsApp display while preserving custom notes & invoice numbers verbatim.
 */
function formatLedgerParticularsHindi(entry) {
  const raw = String(entry?.particulars || '').trim()
  const ref = entry?.reference && entry.reference !== '—' && entry.reference !== 'ADV'
    ? ` (${entry.reference})`
    : ''

  if (!raw) {
    return entry?.type === 'debit'
      ? `बिल जारी – बोरवेल ड्रिलिंग${ref}`
      : 'भुगतान प्राप्त'
  }

  const lower = raw.toLowerCase()
  if (lower === 'invoice raised – borewell drilling' || lower === 'invoice raised - borewell drilling') {
    return `बिल जारी – बोरवेल ड्रिलिंग${ref}`
  }
  if (lower === 'payment received') return `भुगतान प्राप्त${ref}`
  if (lower === 'advance payment') return 'अग्रिम भुगतान'
  return raw
}

/**
 * Build a WhatsApp message for a borewell invoice & billing summary.
 * Always generated in natural Hindi regardless of app UI language.
 */
export function buildInvoiceMessage(invoice, payments = []) {
  const totalPaid = (payments || []).reduce((s, p) => s + Number(p.amount || 0), 0)
  const balanceDue = Math.max(0, Number(invoice?.final_amount || 0) - totalPaid)
  const customerName = invoice?.customers?.name || 'ग्राहक'
  const invoiceNo = invoice?.invoice_number || ''
  const date = formatDate(invoice?.invoice_date)

  return [
    `🔧 *कुशवाह बोरवेल*`,
    `────────────────────`,
    `नमस्ते ${customerName} जी,`,
    ``,
    invoiceNo
      ? `आपका बिल *${invoiceNo}* तैयार हो गया है।`
      : `आपका बोरवेल बिल तैयार हो गया है।`,
    `📅 दिनांक: ${date}`,
    `💰 कुल बिल राशि: *${formatCurrency(invoice?.final_amount || 0)}*`,
    `✅ प्राप्त भुगतान: ${formatCurrency(totalPaid)}`,
    `🔴 शेष बकाया राशि: *${formatCurrency(balanceDue)}*`,
    ``,
    balanceDue > 0
      ? `कृपया शेष राशि का शीघ्र भुगतान करें। धन्यवाद! 🙏`
      : `आपका पूरा भुगतान प्राप्त हो चुका है। धन्यवाद! 🙏`,
    ``,
    `📞 किसी भी जानकारी के लिए संपर्क करें।`,
  ].join('\n')
}

/**
 * Build a WhatsApp message for a customer / dealer ledger & payment reminder.
 * Always generated in natural Hindi regardless of app UI language.
 */
export function buildLedgerMessage(customer, summary, entries = []) {
  const name = customer?.name || 'ग्राहक'
  const outstanding = Number(summary?.netPayable || 0)
  const advance = Number(summary?.advanceBalance || 0)
  const totalDebit = Number(summary?.totalDebit || 0)
  const totalCredit = Number(summary?.totalCredit || 0)

  const lines = [
    `🏦 *कुशवाह बोरवेल — खाता विवरण*`,
    `────────────────────────────────`,
    `ग्राहक: *${name}*`,
    customer?.mobile ? `📞 मोबाइल: ${customer.mobile}` : null,
    ``,
    `📊 *खाता सारांश*`,
    `  💸 कुल बिल राशि: ${formatCurrency(totalDebit)}`,
    `  ✅ कुल प्राप्त भुगतान: ${formatCurrency(totalCredit)}`,
    outstanding > 0 ? `  🔴 शेष बकाया राशि: *${formatCurrency(outstanding)}*` : null,
    advance > 0 ? `  🟢 अग्रिम शेष राशि: *${formatCurrency(advance)}*` : null,
    outstanding === 0 && advance === 0 ? `  ✅ आपका खाता पूर्ण रूप से चुकता हो चुका है।` : null,
    ``,
  ]

  if (entries.length > 0) {
    lines.push(`📋 *हालिया लेनदेन विवरण (अंतिम 5)*`)
    entries.slice(-5).forEach(e => {
      const typeLabel = e.type === 'debit' ? '🔴 बिल (Dr)' : '🟢 जमा (Cr)'
      const amt = e.type === 'debit' ? formatCurrency(e.debit) : formatCurrency(e.credit)
      const desc = formatLedgerParticularsHindi(e)
      lines.push(`  ${typeLabel} ${formatDate(e.date)} — ${amt}`)
      if (desc) lines.push(`     ${desc}`)
    })
    lines.push(``)
  }

  if (outstanding > 0) {
    lines.push(`⚠️ कृपया बकाया राशि *${formatCurrency(outstanding)}* का शीघ्र भुगतान करें।`)
  }
  lines.push(`धन्यवाद! 🙏`)

  return lines.filter(l => l !== null).join('\n')
}

/**
 * Translate known English accounting report titles / period labels / summary prefixes
 * into natural Hindi for WhatsApp sharing while keeping all ₹ values, dates,
 * vehicle names, registration numbers, and filenames completely intact.
 */
export function localizeAccountingTitleHindi(title = '') {
  const raw = String(title || '').trim()
  const upper = raw.toUpperCase()
  if (upper.includes('JOB ACCOUNTING') && upper.includes('ACCOUNT REPORT')) {
    return 'जॉब अकाउंटिंग — विस्तृत खाता रिपोर्ट'
  }
  if (upper.includes('JOB ACCOUNTING')) {
    return 'जॉब अकाउंटिंग रिपोर्ट'
  }
  if (upper.includes('FULL ACCOUNTING') && upper.includes('ACCOUNT REPORT')) {
    return 'पूर्ण अकाउंटिंग — विस्तृत खाता रिपोर्ट'
  }
  if (upper.includes('FULL ACCOUNTING')) {
    return 'पूर्ण अकाउंटिंग रिपोर्ट'
  }
  if (upper.includes('OVERALL') && upper.includes('ACCOUNTING')) {
    return 'समग्र व्यवसाय अकाउंटिंग रिपोर्ट'
  }
  if (upper.includes('VEHICLE') && upper.includes('SUMMARY')) {
    return 'वाहन-वार वित्तीय सारांश रिपोर्ट'
  }
  return raw || 'अकाउंटिंग रिपोर्ट'
}

export function localizePeriodLabelHindi(periodLabel = 'All Time') {
  const raw = String(periodLabel || 'All Time').trim()
  if (/^all time$/i.test(raw)) return 'सभी समय (All Time)'
  if (/^today\b/i.test(raw)) return raw.replace(/^today\b/i, 'आज')
  if (/^this week\b/i.test(raw)) return raw.replace(/^this week\b/i, 'इस सप्ताह')
  if (/^this month\b/i.test(raw)) return raw.replace(/^this month\b/i, 'इस माह')
  return raw
}

const SUMMARY_PREFIX_MAP = [
  [/^Total Jobs:/i, 'कुल कार्य:'],
  [/^Total Job Amount:/i, 'कुल कार्य राशि:'],
  [/^Total Job Revenue:/i, 'कुल कार्य आय:'],
  [/^Only Commission:/i, 'केवल कमीशन:'],
  [/^Service Commission:/i, 'केवल कमीशन:'],
  [/^Material \/ Pipe Share:/i, 'मटेरियल / पाइप हिस्सा:'],
  [/^Pipe Share:/i, 'मटेरियल / पाइप हिस्सा:'],
  [/^Co\. Share After Cost:/i, 'कंपनी हिस्सा (लागत बाद):'],
  [/^Company Share:/i, 'कंपनी हिस्सा (लागत बाद):'],
  [/^Owner Share:/i, 'वाहन मालिक हिस्सा:'],
  [/^Total Fuel Expense:/i, 'कुल ईंधन खर्च:'],
  [/^Fuel Expense:/i, 'ईंधन खर्च:'],
  [/^Labor Expenses?:/i, 'मजदूरी खर्च:'],
  [/^Labour Expenses?:/i, 'मजदूरी खर्च:'],
  [/^Other Expenses?:/i, 'अन्य खर्च:'],
  [/^Total Expenses?:/i, 'कुल खर्च:'],
  [/^Closing Balance:/i, 'अंतिम शेष राशि:'],
  [/^Net Profit \/ Remaining:/i, 'शुद्ध लाभ / शेष:'],
  [/^Net Profit:/i, 'शुद्ध लाभ / शेष:'],
  [/^Opening Balance:/i, 'प्रारंभिक शेष:'],
]

export function localizeSummaryLineHindi(line = '') {
  let out = String(line || '').trim()
  for (const [pattern, replacement] of SUMMARY_PREFIX_MAP) {
    if (pattern.test(out)) {
      out = out.replace(pattern, replacement)
      break
    }
  }
  return out
}

/**
 * Build a WhatsApp message for Vehicle / Job / Full Accounting, Fuel,
 * Expenses, and Settlement reports. Always generated in natural Hindi.
 */
export function buildAccountingReportWhatsAppMessage({
  reportTitle,
  vehicleName,
  vehicleReg,
  periodLabel,
  summaryLines = [],
  filename,
}) {
  const hindiTitle  = localizeAccountingTitleHindi(reportTitle)
  const hindiPeriod = localizePeriodLabelHindi(periodLabel)
  const hindiLines  = (summaryLines || [])
    .filter(Boolean)
    .map(localizeSummaryLineHindi)

  const lines = [
    `📊 *कुशवाह बोरवेल — ${hindiTitle}*`,
    `────────────────────`,
    `🚛 वाहन: *${vehicleName || '—'}*${vehicleReg ? ` (${vehicleReg})` : ''}`,
    `📅 अवधि: ${hindiPeriod}`,
    ``,
    ...hindiLines,
    ``,
    filename ? `📄 रिपोर्ट पीडीएफ: ${filename}` : null,
    `धन्यवाद! 🙏`,
  ]
  return lines.filter(l => l !== null).join('\n')
}

/**
 * Share a message via WhatsApp.
 * mobile: 10-digit string (optional — if null opens WhatsApp without pre-filled number)
 * message: string
 */
export async function shareViaWhatsApp(mobile, message) {
  const phone = sanitizeMobile(mobile)
  const encoded = encodeURIComponent(message)

  // Use wa.me deep-link (works everywhere)
  const url = phone
    ? `https://wa.me/${phone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`

  window.open(url, '_blank', 'noopener,noreferrer')
}

/**
 * Convenience wrapper: validate mobile, show error if invalid.
 * Returns true if sharing was initiated, false if mobile invalid.
 */
export function whatsappShare(mobile, message, onError) {
  const phone = sanitizeMobile(mobile)
  if (!phone) {
    if (onError) onError('Invalid or missing mobile number. Please update the customer profile.')
    return false
  }
  shareViaWhatsApp(mobile, message)
  return true
}
