import React, { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { paymentsApi, customersApi } from '@/lib/api'
import { formatCurrency, formatDate } from '@/lib/format'
import PageHeader from '@/components/PageHeader'
import SearchInput from '@/components/SearchInput'
import LoadingSpinner from '@/components/LoadingSpinner'
import EmptyState from '@/components/EmptyState'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { CreditCard } from 'lucide-react'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

export default function PaymentsPage() {
  const { lang } = useLang()
  const [search, setSearch] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [customerFilter, setCustomerFilter] = useState('')

  const { data: payments = [], isLoading } = useQuery({
    queryKey: ['payments', from, to, customerFilter],
    queryFn: () => paymentsApi.getAll({ from: from || undefined, to: to || undefined, customer_id: customerFilter || undefined }).then(r => r.data || []),
  })

  const { data: customers = [] } = useQuery({ queryKey: ['customers-list'], queryFn: () => customersApi.getAll().then(r => r.data || []) })

  const filtered = payments.filter(p =>
    p.customers?.name?.toLowerCase().includes(search.toLowerCase()) ||
    p.invoices?.invoice_number?.toLowerCase().includes(search.toLowerCase()) ||
    p.reference_no?.toLowerCase().includes(search.toLowerCase())
  )

  const totalReceived = filtered.reduce((s, p) => s + Number(p.amount || 0), 0)

  if (isLoading) return <LoadingSpinner />

  return (
    <div>
      <PageHeader title={t('payments', lang)} description={`${payments.length} ${lang === 'hi' ? 'भुगतान दर्ज' : lang === 'hl' ? 'payments darj' : 'payments recorded'}`} />

      <div className="p-4 bg-green-50 dark:bg-green-950/30 border border-green-200/60 dark:border-green-900/50 rounded-lg mb-6 flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-green-700 dark:text-green-400">{lang === 'hi' ? 'कुल प्राप्त (फ़िल्टर किया)' : lang === 'hl' ? 'Total Mila (Filtered)' : 'Total Received (filtered)'}</span>
        <span className="text-2xl font-bold text-green-700 dark:text-green-400">{formatCurrency(totalReceived)}</span>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4 flex-wrap min-w-0">
        <SearchInput value={search} onChange={setSearch} placeholder={t('search_payments', lang)} className="flex-1 min-w-0" />
        <select className="flex h-10 w-full sm:w-auto sm:max-w-[220px] max-w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm" value={customerFilter} onChange={e => setCustomerFilter(e.target.value)}>
          <option value="">{lang === 'hi' ? 'सभी ग्राहक' : lang === 'hl' ? 'Sab Grahak' : 'All Customers'}</option>
          {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input type="date" value={from} onChange={e => setFrom(e.target.value)} className="flex h-10 w-full sm:w-auto rounded-md border border-input bg-background px-3 py-2 text-sm" />
        <input type="date" value={to} onChange={e => setTo(e.target.value)} className="flex h-10 w-full sm:w-auto rounded-md border border-input bg-background px-3 py-2 text-sm" />
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={CreditCard} title={t('no_payments', lang)} description={lang === 'hi' ? 'चालान पृष्ठ से दर्ज भुगतान यहाँ दिखेगा' : lang === 'hl' ? 'Invoice page se darj bhugtan yahan dikhega' : 'Payments recorded from the invoice page will appear here'} />
      ) : (
        <div className="grid gap-3">
          {filtered.map(p => (
            <Card key={p.id}>
              <CardContent className="p-4 flex items-center justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-green-600">{formatCurrency(p.amount)}</span>
                    <Badge variant="outline">{p.payment_mode}</Badge>
                  </div>
                  <Link to={`/customers/${p.customer_id}`} className="font-medium hover:text-primary">{p.customers?.name}</Link>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
                    <span className="text-sm text-muted-foreground">{formatDate(p.payment_date)}</span>
                    <Link to={`/billing/${p.invoice_id}`} className="text-sm text-blue-600 hover:underline">{p.invoices?.invoice_number}</Link>
                    {p.reference_no && <span className="text-sm text-muted-foreground">Ref: {p.reference_no}</span>}
                  </div>
                  {p.notes && <p className="text-xs text-muted-foreground mt-1">{p.notes}</p>}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
