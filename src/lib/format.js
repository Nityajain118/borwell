export function formatCurrency(amount) {
  if (amount === null || amount === undefined) return '₹0'
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(amount))
}

export function formatDate(dateStr) {
  if (!dateStr) return '-'
  return new Date(dateStr).toLocaleDateString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric'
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
