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

export function formatDepth(ft) {
  if (!ft) return '-'
  return `${Number(ft).toFixed(0)} ft`
}
