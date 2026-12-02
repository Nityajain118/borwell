import React, { useState } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { customersApi, jobsApi, billingApi, paymentsApi } from '@/lib/api'
import { formatCurrency, formatDate, formatDepth } from '@/lib/format'
import LoadingSpinner from '@/components/LoadingSpinner'
import CustomerLedgerTab from '@/components/CustomerLedgerTab'
import { JobStatusBadge, InvoiceStatusBadge } from '@/components/StatusBadge'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  ArrowLeft, Phone, MapPin, User,
  Wrench, FileText, CreditCard, BookOpen
} from 'lucide-react'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

export default function CustomerDetailPage() {
  const { lang } = useLang()
  const { id } = useParams()
  const navigate = useNavigate()

  const { data: customer, isLoading } = useQuery({
    queryKey: ['customer-summary', id],
    queryFn: () => customersApi.getSummaryById(id).then(r => r.data),
  })

  const { data: jobs = [] } = useQuery({
    queryKey: ['customer-jobs', id],
    queryFn: () => jobsApi.getByCustomer(id).then(r => r.data || []),
  })

  const { data: invoices = [] } = useQuery({
    queryKey: ['customer-invoices', id],
    queryFn: () => billingApi.getByCustomer(id).then(r => r.data || []),
  })

  const { data: payments = [] } = useQuery({
    queryKey: ['customer-payments', id],
    queryFn: () => paymentsApi.getByCustomer(id).then(r => r.data || []),
  })

  if (isLoading) return <LoadingSpinner />
  if (!customer) return <div className="text-center py-16 text-muted-foreground">Customer not found</div>

  return (
    <div className="space-y-6 min-w-0 max-w-full">
      {/* Back */}
      <Button variant="ghost" onClick={() => navigate(-1)} className="gap-2">
        <ArrowLeft className="h-4 w-4" /> Back
      </Button>

      {/* Profile Card */}
      <Card>
        <CardContent className="p-6">
          <div className="flex flex-col sm:flex-row sm:items-start gap-4">
            <div className="flex items-center justify-center w-14 h-14 bg-primary/10 rounded-full shrink-0">
              <User className="h-7 w-7 text-primary" />
            </div>
            <div className="flex-1 min-w-0">
              <h1 className="text-2xl font-bold">{customer.name}</h1>
              <div className="flex flex-wrap gap-4 mt-2">
                <span className="flex items-center gap-1 text-sm"><Phone className="h-4 w-4 text-muted-foreground" />{customer.mobile}</span>
                {(customer.village || customer.address || customer.city) && (
                  <span className="flex items-center gap-1 text-sm"><MapPin className="h-4 w-4 text-muted-foreground" />{customer.village || customer.address || customer.city}</span>
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Financial Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card><CardContent className="p-4 text-center">
          <p className="text-xs text-muted-foreground">Total Jobs</p>
          <p className="text-2xl font-bold">{customer.job_count || customer.total_jobs || jobs.length}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4 text-center">
          <p className="text-xs text-muted-foreground">Total Billed</p>
          <p className="text-2xl font-bold text-blue-600">{formatCurrency(customer.total_billed)}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4 text-center">
          <p className="text-xs text-muted-foreground">Total Paid</p>
          <p className="text-2xl font-bold text-green-600">{formatCurrency(customer.total_paid)}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4 text-center">
          <p className="text-xs text-muted-foreground">Outstanding</p>
          <p className={`text-2xl font-bold ${Number(customer.outstanding) > 0 ? 'text-red-600' : 'text-green-600'}`}>
            {formatCurrency(customer.outstanding)}
          </p>
        </CardContent></Card>
      </div>

      {/* Tabs */}
      <Tabs defaultValue="jobs">
        <TabsList className="w-full sm:w-auto flex flex-wrap h-auto gap-1 p-1">
          <TabsTrigger value="jobs" className="flex-1 sm:flex-none gap-1 min-w-fit">
            <Wrench className="h-4 w-4" />Jobs ({jobs.length})
          </TabsTrigger>
          <TabsTrigger value="invoices" className="flex-1 sm:flex-none gap-1 min-w-fit">
            <FileText className="h-4 w-4" />Invoices ({invoices.length})
          </TabsTrigger>
          <TabsTrigger value="payments" className="flex-1 sm:flex-none gap-1 min-w-fit">
            <CreditCard className="h-4 w-4" />Payments ({payments.length})
          </TabsTrigger>
          <TabsTrigger value="ledger" className="flex-1 sm:flex-none gap-1 min-w-fit">
            <BookOpen className="h-4 w-4" />
            <span>{t('ledger', lang)}</span>
          </TabsTrigger>
        </TabsList>

        {/* ── Jobs ── */}
        <TabsContent value="jobs" className="mt-4 space-y-3">
          {jobs.length === 0 ? <p className="text-muted-foreground text-center py-8">No jobs yet</p> : jobs.map(job => (
            <Link key={job.id} to={`/jobs/${job.id}`}>
              <Card className="hover:bg-muted/30 transition-colors cursor-pointer">
                <CardContent className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="font-semibold">{job.job_number}</p>
                    <p className="text-sm text-muted-foreground">{job.vehicles?.name} · {formatDate(job.job_date)}</p>
                    {(job.total_depth_ft || job.depth_feet) > 0 && <p className="text-sm">⬇ {formatDepth(job.total_depth_ft || job.depth_feet)}</p>}
                    {(job.village || job.location) && <p className="text-xs text-muted-foreground">{[job.village, job.location].filter(Boolean).join(' · ')}</p>}
                  </div>
                  <JobStatusBadge status={job.status} />
                </CardContent>
              </Card>
            </Link>
          ))}
        </TabsContent>

        {/* ── Invoices ── */}
        <TabsContent value="invoices" className="mt-4 space-y-3">
          {invoices.length === 0 ? <p className="text-muted-foreground text-center py-8">No invoices yet</p> : invoices.map(inv => (
            <Link key={inv.id} to={`/billing/${inv.id}`}>
              <Card className="hover:bg-muted/30 transition-colors cursor-pointer">
                <CardContent className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="font-semibold">{inv.invoice_number}</p>
                    <p className="text-sm text-muted-foreground">{formatDate(inv.invoice_date)}</p>
                    <p className="text-sm">Total: {formatCurrency(inv.final_amount)} · Paid: {formatCurrency(inv.amount_paid)}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <InvoiceStatusBadge status={inv.status} />
                    {inv.outstanding > 0 && <p className="text-xs text-red-600 mt-1">Due: {formatCurrency(inv.outstanding)}</p>}
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </TabsContent>

        {/* ── Payments ── */}
        <TabsContent value="payments" className="mt-4 space-y-3">
          {payments.length === 0 ? <p className="text-muted-foreground text-center py-8">No payments recorded</p> : payments.map(p => (
            <Card key={p.id}>
              <CardContent className="p-4 flex items-center justify-between gap-4">
                <div>
                  <p className="font-semibold text-green-600">{formatCurrency(p.amount)}</p>
                  <p className="text-sm text-muted-foreground">{formatDate(p.payment_date)} · {p.invoices?.invoice_number}</p>
                  {p.notes && <p className="text-xs text-muted-foreground">{p.notes}</p>}
                </div>
                <Badge variant="outline" className="capitalize">{p.payment_mode}</Badge>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        {/* ── Ledger ── */}
        <TabsContent value="ledger" className="mt-4">
          <CustomerLedgerTab customerId={id} customer={customer} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
