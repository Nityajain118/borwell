// ─────────────────────────────────────────────────────────────────────────────
//  WHATSAPP SHARING UTILITY
//  Shared helper used by Invoice, Ledger and Customer List.
//  Strategy:
//    1. Build a professional text message.
//    2. Try Web Share API (native share sheet on Android/iOS) with text.
//    3. Fallback: open wa.me deep-link in a new tab.
//  NOTE: Actual FILE attachment via WhatsApp web is not possible from a browser
//  without the user manually sharing the downloaded PDF — we generate the PDF
//  via the browser's print dialog, which the user can save to Files and then
//  share.  The function below handles text-only WhatsApp sharing reliably on
//  all platforms, plus prompts the user to print/save the PDF.
// ─────────────────────────────────────────────────────────────────────────────

import { formatCurrency, formatDate } from './format'

/**
 * Clean a mobile number to 10 digits.
 * Returns null if invalid.
 */
function sanitizeMobile(mobile) {
  if (!mobile) return null
  const digits = String(mobile).replace(/\D/g, '')
  // Accept 10-digit or 12-digit (91xxxxxxxxxx)
  if (digits.length === 10) return '91' + digits
  if (digits.length === 12 && digits.startsWith('91')) return digits
  if (digits.length === 11 && digits.startsWith('0')) return '91' + digits.slice(1)
  return null
}

/**
 * Build a WhatsApp message for an invoice.
 */
export function buildInvoiceMessage(invoice, payments = [], lang = 'en') {
  const totalPaid = payments.reduce((s, p) => s + Number(p.amount || 0), 0)
  const balanceDue = Math.max(0, Number(invoice.final_amount) - totalPaid)
  const customerName = invoice.customers?.name || 'Customer'
  const invoiceNo = invoice.invoice_number || ''
  const date = formatDate(invoice.invoice_date)

  if (lang === 'hi') {
    return [
      `🔧 *कुशवाह बोरवेल*`,
      `────────────────────`,
      `नमस्ते ${customerName} जी,`,
      ``,
      `आपका *${invoiceNo}* तैयार है।`,
      `📅 दिनांक: ${date}`,
      `💰 कुल राशि: *${formatCurrency(invoice.final_amount)}*`,
      `✅ भुगतान किया: ${formatCurrency(totalPaid)}`,
      `🔴 शेष बकाया: *${formatCurrency(balanceDue)}*`,
      ``,
      balanceDue > 0
        ? `कृपया शीघ्र भुगतान करें। धन्यवाद! 🙏`
        : `आपका खाता पूरी तरह भुगतान हो गया है। धन्यवाद! 🙏`,
      ``,
      `📞 किसी भी जानकारी के लिए संपर्क करें।`,
    ].join('\n')
  }

  return [
    `🔧 *Kushwaha Borwell*`,
    `────────────────────`,
    `Dear ${customerName},`,
    ``,
    `Your invoice *${invoiceNo}* has been generated.`,
    `📅 Date: ${date}`,
    `💰 Total Amount: *${formatCurrency(invoice.final_amount)}*`,
    `✅ Amount Paid: ${formatCurrency(totalPaid)}`,
    `🔴 Balance Due: *${formatCurrency(balanceDue)}*`,
    ``,
    balanceDue > 0
      ? `Please make the payment at your earliest convenience. Thank you! 🙏`
      : `Your account is fully settled. Thank you for your payment! 🙏`,
    ``,
    `📞 Contact us for any queries.`,
  ].join('\n')
}

/**
 * Build a WhatsApp message for a customer ledger.
 */
export function buildLedgerMessage(customer, summary, entries = [], lang = 'en') {
  const name = customer?.name || 'Customer'
  const outstanding = summary?.netPayable || 0
  const advance = summary?.advanceBalance || 0
  const totalDebit = summary?.totalDebit || 0
  const totalCredit = summary?.totalCredit || 0

  if (lang === 'hi') {
    const lines = [
      `🏦 *कुशवाह बोरवेल — खाता विवरण*`,
      `────────────────────────────────`,
      `ग्राहक: *${name}*`,
      customer?.mobile ? `📞 मोबाइल: ${customer.mobile}` : '',
      ``,
      `📊 *खाता सारांश*`,
      `  💸 कुल बिल: ${formatCurrency(totalDebit)}`,
      `  ✅ कुल भुगतान: ${formatCurrency(totalCredit)}`,
      outstanding > 0 ? `  🔴 शेष बकाया: *${formatCurrency(outstanding)}*` : '',
      advance > 0 ? `  🟢 अग्रिम बैलेंस: *${formatCurrency(advance)}*` : '',
      outstanding === 0 && advance === 0 ? `  ✅ खाता पूर्ण भुगतान हो चुका है।` : '',
      ``,
    ]

    if (entries.length > 0) {
      lines.push(`📋 *लेनदेन विवरण (नवीनतम 5)*`)
      entries.slice(-5).forEach(e => {
        const type = e.type === 'debit' ? '🔴 Dr' : '🟢 Cr'
        const amt = e.type === 'debit' ? formatCurrency(e.debit) : formatCurrency(e.credit)
        lines.push(`  ${type} ${formatDate(e.date)} — ${amt}`)
        lines.push(`       ${e.particulars || ''}`)
      })
      lines.push(``)
    }

    if (outstanding > 0) {
      lines.push(`⚠️ कृपया *${formatCurrency(outstanding)}* का भुगतान करें।`)
    }
    lines.push(`धन्यवाद! 🙏`)
    return lines.filter(l => l !== '').join('\n')
  }

  const lines = [
    `🏦 *Kushwaha Borwell — Account Statement*`,
    `─────────────────────────────────────────`,
    `Customer: *${name}*`,
    customer?.mobile ? `📞 Mobile: ${customer.mobile}` : '',
    ``,
    `📊 *Account Summary*`,
    `  💸 Total Billed: ${formatCurrency(totalDebit)}`,
    `  ✅ Total Paid: ${formatCurrency(totalCredit)}`,
    outstanding > 0 ? `  🔴 Outstanding Balance: *${formatCurrency(outstanding)}*` : '',
    advance > 0 ? `  🟢 Advance Balance: *${formatCurrency(advance)}*` : '',
    outstanding === 0 && advance === 0 ? `  ✅ Account fully settled.` : '',
    ``,
  ]

  if (entries.length > 0) {
    lines.push(`📋 *Recent Transactions (last 5)*`)
    entries.slice(-5).forEach(e => {
      const type = e.type === 'debit' ? '🔴 Dr' : '🟢 Cr'
      const amt = e.type === 'debit' ? formatCurrency(e.debit) : formatCurrency(e.credit)
      lines.push(`  ${type} ${formatDate(e.date)} — ${amt}`)
      lines.push(`       ${e.particulars || ''}`)
    })
    lines.push(``)
  }

  if (outstanding > 0) {
    lines.push(`⚠️ Please clear the outstanding amount of *${formatCurrency(outstanding)}*.`)
  }
  lines.push(`Thank you! 🙏`)
  return lines.filter(l => l !== '').join('\n')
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
