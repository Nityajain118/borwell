export function formatCurrency(amount) {
  if (amount === null || amount === undefined) return '₹0'
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(amount))
}

// Normalize any stored date string (YYYY-MM-DD or ISO timestamp) to YYYY-MM-DD
// without applying UTC timezone shifts.
export function toDateInputValue(dateStr) {
  if (!dateStr) return ''
  const s = String(dateStr).trim()
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(s)
  if (match) return match[1]
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return ''
  return toLocalISO(d)
}

export function formatDate(dateStr) {
  if (!dateStr) return '-'
  const s = String(dateStr).trim()
  // Parse pure YYYY-MM-DD as a LOCAL calendar date (avoid JS UTC-midnight shift)
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  const d = ymd
    ? new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]))
    : new Date(s)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleDateString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric'
  })
}

// Format actual time (e.g. "02:15 pm") from a full ISO timestamp.
// Returns '' for date-only strings (YYYY-MM-DD) or missing values so time is never fabricated.
export function formatTime(timestampStr) {
  if (!timestampStr) return ''
  const s = String(timestampStr).trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return ''
  if (!/[T ]\d{2}:\d{2}/.test(s)) return ''
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
}

export function formatNumber(n) {
  if (n === null || n === undefined) return '0'
  return new Intl.NumberFormat('en-IN').format(Number(n))
}

// Local-calendar date helpers (YYYY-MM-DD).
// NOTE: never use `new Date().toISOString().split('T')[0]` for "today" —
// that is the UTC date and is yesterday's date in India between 00:00 and 05:30.
export function toLocalISO(date = new Date()) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}
export function todayLocalISO() { return toLocalISO(new Date()) }
export function startOfMonthLocalISO() {
  const d = new Date(); d.setDate(1); return toLocalISO(d)
}
export function startOfWeekLocalISO() {
  const d = new Date(); d.setDate(d.getDate() - d.getDay()); return toLocalISO(d)
}

export function formatDepth(ft) {
  if (!ft) return '-'
  return `${Number(ft).toFixed(0)} ft`
}

export function formatFeet(ft) {
  const n = Number(ft || 0)
  if (!Number.isFinite(n) || n <= 0) return '0 ft'
  const rounded = Number(n.toFixed(2))
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(rounded)
  return `${formatted} ft`
}
