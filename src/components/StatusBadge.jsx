import React from 'react'
import { Badge } from '@/components/ui/badge'
import { useLang } from '@/contexts/LangContext'
import { getJobStatusLabel, getInvoiceStatusLabel } from '@/lib/i18n'

const jobStatusVariants = {
  pending:            'warning',
  vehicle_assigned:   'secondary',
  dispatched:         'default',
  in_progress:        'default',
  completed:          'success',
  invoice_generated:  'success',
  partially_paid:     'warning',
  fully_paid:         'success',
  cancelled:          'destructive',
}

const invoiceStatusVariants = {
  unpaid:         'destructive',
  partially_paid: 'warning',
  partial:        'warning',
  paid:           'success',
}

export function JobStatusBadge({ status }) {
  const { lang } = useLang()
  const variant = jobStatusVariants[status] || 'outline'
  const label = getJobStatusLabel(status, lang)
  return <Badge variant={variant}>{label}</Badge>
}

export function InvoiceStatusBadge({ status }) {
  const { lang } = useLang()
  const variant = invoiceStatusVariants[status] || 'outline'
  const label = getInvoiceStatusLabel(status, lang)
  return <Badge variant={variant}>{label}</Badge>
}

export function BillingStatusBadge({ hasinvoice }) {
  const { lang } = useLang()
  if (hasinvoice) return <Badge variant="default">{getJobStatusLabel('invoice_generated', lang)}</Badge>
  return <Badge variant="outline">{lang === 'hi' ? 'बिल नहीं बना' : lang === 'hl' ? 'Bill Nahi Bana' : 'Not Billed'}</Badge>
}
