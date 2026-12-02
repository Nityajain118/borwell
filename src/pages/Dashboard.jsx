import React from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { dashboardApi } from '@/lib/api'
import { formatCurrency, formatDate } from '@/lib/format'
import LoadingSpinner from '@/components/LoadingSpinner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { JobStatusBadge, InvoiceStatusBadge } from '@/components/StatusBadge'
import {
  Users, Truck, Wrench, CheckCircle2, IndianRupee,
  TrendingUp, AlertCircle, Fuel, ArrowRight, Receipt, TrendingDown
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

// Compact, consistent KPI tile used for every top-level number on the Dashboard.
const TONES = {
  blue:   'bg-blue-50 text-blue-600',
  green:  'bg-green-50 text-green-600',
  orange: 'bg-orange-50 text-orange-600',
  red:    'bg-red-50 text-red-600',
  purple: 'bg-purple-50 text-purple-600',
}
function Kpi({ title, value, icon: Icon, tone = 'blue', note, valueClass }) {
  return (
    <Card className="h-full">
      <CardContent className="p-4 h-full">
        <div className="flex items-start justify-between gap-3 h-full">
          <div className="min-w-0 space-y-1">
            <p className="text-xs sm:text-sm font-medium text-muted-foreground">{title}</p>
            <p className={cn('text-xl sm:text-2xl font-bold truncate', valueClass)}>{value}</p>
            {note && <p className="text-xs text-muted-foreground">{note}</p>}
          </div>
          {Icon && (
            <div className={cn('p-2.5 rounded-xl shrink-0', TONES[tone])}>
              <Icon className="h-5 w-5" />
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export default function Dashboard() {
  const { lang } = useLang()
  const hi = lang === 'hi'
  const { data: summary, isLoading: summaryLoading } = useQuery({
    queryKey: ['dashboard-summary'],
    queryFn: () => dashboardApi.getSummary().then(r => r.data || {}),
    refetchInterval: 30000,
  })

  const { data: recentJobs } = useQuery({
    queryKey: ['dashboard-recent-jobs'],
    queryFn: () => dashboardApi.getRecentJobs().then(r => r.data || []),
    refetchInterval: 30000,
  })

  const { data: recentPayments } = useQuery({
    queryKey: ['dashboard-recent-payments'],
    queryFn: () => dashboardApi.getRecentPayments().then(r => r.data || []),
    refetchInterval: 30000,
  })

  const { data: pendingInvoices } = useQuery({
    queryKey: ['dashboard-pending'],
    queryFn: () => dashboardApi.getPendingInvoices().then(r => r.data || []),
    refetchInterval: 30000,
  })

  if (summaryLoading) return <LoadingSpinner />

  const stats = summary || {}

  // Expense figures — same sources/formulas as before, only presented compactly.
  const fuelExpenses  = stats.totalFuelExpense  || 0
  const laborExpenses = stats.totalLaborExpense || 0
  const otherExpenses = stats.totalOtherExpense || 0
  const totalExpenses = fuelExpenses + laborExpenses + otherExpenses

  // "Active" = jobs that are not yet completed (pending, assigned, dispatched, in progress).
  const activeJobs = (stats.pendingJobs || 0) + (stats.vehicleAssignedJobs || 0)
    + (stats.dispatchedJobs || 0) + (stats.inProgressJobs || 0)

  const expenseRows = [
    { key: 'fuel',  label: hi ? 'ईंधन' : 'Fuel',                 value: fuelExpenses,  icon: Fuel,    bar: 'bg-orange-500', to: '/fuel' },
    { key: 'labor', label: hi ? 'मजदूरी/वेतन' : 'Labor & Wages',  value: laborExpenses, icon: Users,   bar: 'bg-blue-500',   to: '/expenses' },
    { key: 'other', label: hi ? 'अन्य खर्च' : 'Other',            value: otherExpenses, icon: Receipt, bar: 'bg-purple-500', to: '/expenses' },
  ]

  return (
    <div className="space-y-5 min-w-0">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t('dashboard', lang)}</h1>
          <p className="text-muted-foreground">{t('dashboard_subtitle', lang)}</p>
        </div>
        <Link to="/ledger" className="shrink-0">
          <Button className="gap-2 w-full sm:w-auto">
            <IndianRupee className="h-4 w-4" />
            {hi ? 'दैनिक डेबिट / क्रेडिट' : 'Daily Debit / Credit'}
          </Button>
        </Link>
      </div>

      {/* Operations KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Kpi title={t('total_customers', lang)} value={stats.totalCustomers || 0} icon={Users} tone="blue" />
        <Kpi title={t('total_vehicles', lang)} value={stats.totalVehicles || 0} icon={Truck} tone="purple" />
        <Kpi title={t('total_jobs', lang)} value={stats.totalJobs || 0} icon={Wrench} tone="orange"
          note={`${activeJobs} ${t('active', lang)}`} />
        <Kpi title={t('completed_jobs', lang)} value={stats.completedJobs || 0} icon={CheckCircle2} tone="green" />
      </div>

      {/* Money KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <Kpi title={t('total_billing', lang)} value={formatCurrency(stats.totalBilling)} icon={IndianRupee} tone="blue" />
        <Kpi title={t('payments_received', lang)} value={formatCurrency(stats.totalPayments)} icon={TrendingUp} tone="green" />
        <Kpi
          title={t('outstanding', lang)}
          value={formatCurrency(stats.totalOutstanding)}
          icon={AlertCircle}
          tone={stats.totalOutstanding > 0 ? 'red' : 'green'}
          note={hi ? 'ग्राहकों से बकाया' : 'Pending from customers'}
        />
      </div>

      {/* Compact expense summary */}
      <Card>
        <CardHeader className="pb-3 flex flex-row items-center justify-between gap-3">
          <CardTitle className="text-base flex items-center gap-2">
            <TrendingDown className="h-4 w-4 text-red-500" />
            {hi ? 'खर्च सारांश' : 'Expense Summary'}
          </CardTitle>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">{hi ? 'कुल खर्च' : 'Total Expenses'}</p>
            <p className="text-lg font-bold text-red-500">{formatCurrency(totalExpenses)}</p>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Proportion bar */}
          {totalExpenses > 0 && (
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
              {expenseRows.map(r => r.value > 0 && (
                <div key={r.key} className={r.bar} style={{ width: `${(r.value / totalExpenses) * 100}%` }} />
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {expenseRows.map(r => (
              <Link
                key={r.key}
                to={r.to}
                className="flex items-center justify-between gap-3 rounded-lg border p-3 hover:bg-muted/40 transition-colors min-w-0"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className={cn('h-2.5 w-2.5 rounded-full shrink-0', r.bar)} />
                  <r.icon className="h-4 w-4 text-muted-foreground shrink-0" />
                  <span className="text-sm text-muted-foreground truncate">{r.label}</span>
                </div>
                <span className="font-semibold shrink-0">{formatCurrency(r.value)}</span>
              </Link>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Bottom Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Recent Jobs */}
        <Card className="min-w-0">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-base">{t('recent_jobs', lang)}</CardTitle>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/jobs" className="flex items-center gap-1 text-xs">
                {t('view_all', lang)} <ArrowRight className="h-3 w-3" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {recentJobs?.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">No jobs yet</p>
            ) : (
              <div className="space-y-2">
                {recentJobs?.map(job => (
                  <Link key={job.id} to={`/jobs/${job.id}`}
                    className="flex items-center justify-between gap-2 p-3 rounded-lg hover:bg-muted/50 transition-colors">
                    <div className="min-w-0">
                      <p className="font-medium text-sm truncate">{job.customers?.name}</p>
                      <p className="text-xs text-muted-foreground truncate">{job.job_number} · {job.vehicles?.name}</p>
                      <p className="text-xs text-muted-foreground">{formatDate(job.job_date)}</p>
                    </div>
                    <JobStatusBadge status={job.status} />
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Pending Invoices */}
        <Card className="min-w-0">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-base">{t('pending_payments', lang)}</CardTitle>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/billing" className="flex items-center gap-1 text-xs">
                {t('view_all', lang)} <ArrowRight className="h-3 w-3" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {pendingInvoices?.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">No pending payments</p>
            ) : (
              <div className="space-y-2">
                {pendingInvoices?.slice(0, 5).map(inv => (
                  <Link key={inv.id} to={`/billing/${inv.id}`}
                    className="flex items-center justify-between gap-2 p-3 rounded-lg hover:bg-muted/50 transition-colors">
                    <div className="min-w-0">
                      <p className="font-medium text-sm truncate">{inv.customer_name}</p>
                      <p className="text-xs text-muted-foreground">{inv.invoice_number}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-semibold text-red-600">{formatCurrency(inv.balance_due)}</p>
                      <InvoiceStatusBadge status={inv.status} />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Recent Payments */}
        <Card className="lg:col-span-2 min-w-0">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-base">{t('payments_received', lang)}</CardTitle>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/payments" className="flex items-center gap-1 text-xs">
                {t('view_all', lang)} <ArrowRight className="h-3 w-3" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {recentPayments?.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">No payments recorded yet</p>
            ) : (
              <div className="space-y-2">
                {recentPayments?.map(p => (
                  <div key={p.id} className="flex items-center justify-between gap-2 p-3 rounded-lg hover:bg-muted/50">
                    <div className="min-w-0">
                      <p className="font-medium text-sm truncate">{p.customers?.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {p.invoices?.invoice_number || (p.payment_type === 'advance' ? 'Advance Payment' : '—')}
                        {' · '}{formatDate(p.payment_date)}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-semibold text-green-600">{formatCurrency(p.amount)}</p>
                      <Badge variant="outline" className="text-xs">{p.payment_mode}</Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
