import React from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { dashboardApi } from '@/lib/api'
import { formatCurrency, formatDate } from '@/lib/format'
import StatCard from '@/components/StatCard'
import LoadingSpinner from '@/components/LoadingSpinner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { JobStatusBadge, InvoiceStatusBadge } from '@/components/StatusBadge'
import {
  Users, Truck, Wrench, CheckCircle2, IndianRupee,
  TrendingUp, AlertCircle, Fuel, ArrowRight, Receipt, BarChart3, TrendingDown
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

export default function Dashboard() {
  const { lang } = useLang()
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

  const { data: profitSettings } = useQuery({
    queryKey: ['profit-settings'],
    queryFn: () => {
      try {
        const saved = localStorage.getItem('borwell_profit_margin')
        return saved ? JSON.parse(saved) : { margin: 15 }
      } catch { return { margin: 15 } }
    },
    staleTime: Infinity,
  })

  if (summaryLoading) return <LoadingSpinner />

  const stats = summary || {}

  // Expense breakdown
  const fuelExpenses = stats.totalFuelExpense || 0
  const laborExpenses = stats.totalLaborExpense || 0
  const otherExpenses = stats.totalOtherExpense || 0
  const totalExpenses = fuelExpenses + laborExpenses + otherExpenses

  // Profit calculation
  const margin = profitSettings?.margin ?? 15
  const grossProfit = (stats.totalBilling || 0) * (margin / 100)
  const netProfit = grossProfit - totalExpenses

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold">{t('dashboard', lang)}</h1>
        <p className="text-muted-foreground">{t('dashboard_subtitle', lang)}</p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard title={t('total_customers', lang)} value={stats.totalCustomers || 0} icon={Users} color="blue" />
        <StatCard title={t('total_vehicles', lang)} value={stats.totalVehicles || 0} icon={Truck} color="purple" />
        <StatCard title={t('total_jobs', lang)} value={stats.totalJobs || 0} icon={Wrench} color="orange"
          subtitle={`${stats.pendingJobs || 0} ${t('active', lang)}`} />
        <StatCard title={t('completed_jobs', lang)} value={stats.completedJobs || 0} icon={CheckCircle2} color="green" />
      </div>

      {/* Financial Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatCard
          title={t('total_billing', lang)}
          value={formatCurrency(stats.totalBilling)}
          icon={IndianRupee}
          color="blue"
        />
        <StatCard
          title={t('payments_received', lang)}
          value={formatCurrency(stats.totalPayments)}
          icon={TrendingUp}
          color="green"
        />
        <StatCard
          title={t('outstanding', lang)}
          value={formatCurrency(stats.totalOutstanding)}
          icon={AlertCircle}
          color={stats.totalOutstanding > 0 ? 'red' : 'green'}
          subtitle={lang === 'hi' ? 'ग्राहकों से बकाया' : lang === 'hl' ? 'Grahak se baaki' : 'Total pending from customers'}
        />
      </div>

      {/* Quick Access — Daily Ledger */}
      <div className="flex gap-3 flex-wrap">
        <Link to="/ledger">
          <Button className="gap-2 bg-primary hover:bg-primary/90">
            <IndianRupee className="h-4 w-4" />
            {lang === 'hi' ? 'दैनिक डेबिट / क्रेडिट' : 'Daily Debit / Credit'}
          </Button>
        </Link>
      </div>

      {/* Expense Breakdown */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard
          title={lang === 'hi' ? 'ईंधन खर्च' : 'Fuel Expenses'}
          value={formatCurrency(fuelExpenses)}
          icon={Fuel}
          color="orange"
        />
        <StatCard
          title={lang === 'hi' ? 'मजदूरी/वेतन' : 'Labor & Wages'}
          value={formatCurrency(laborExpenses)}
          icon={Users}
          color="orange"
        />
        <StatCard
          title={lang === 'hi' ? 'अन्य खर्च' : 'Other Expenses'}
          value={formatCurrency(otherExpenses)}
          icon={Receipt}
          color="orange"
        />
        <StatCard
          title={lang === 'hi' ? 'कुल खर्च' : 'Total Expenses'}
          value={formatCurrency(totalExpenses)}
          icon={TrendingDown}
          color="red"
        />
      </div>

      {/* Profit Summary */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-primary" />
            {lang === 'hi' ? 'अनुमानित लाभ' : 'Estimated Net Profit'}
            <span className="text-xs font-normal text-muted-foreground ml-1">
              ({margin}% {lang === 'hi' ? 'मार्जिन' : 'margin configured'})
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="text-center p-3 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900">
              <p className="text-xs text-muted-foreground mb-1">{lang === 'hi' ? 'कुल राजस्व' : 'Total Revenue'}</p>
              <p className="font-bold text-blue-700 dark:text-blue-400">{formatCurrency(stats.totalBilling)}</p>
            </div>
            <div className="text-center p-3 rounded-lg bg-purple-50 dark:bg-purple-950/30 border border-purple-100 dark:border-purple-900">
              <p className="text-xs text-muted-foreground mb-1">{lang === 'hi' ? `अनुमानित सकल लाभ (${margin}%)` : `Gross Profit (${margin}%)`}</p>
              <p className="font-bold text-purple-700 dark:text-purple-400">{formatCurrency(grossProfit)}</p>
            </div>
            <div className="text-center p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-100 dark:border-red-900">
              <p className="text-xs text-muted-foreground mb-1">{lang === 'hi' ? 'कुल खर्च' : 'Total Expenses'}</p>
              <p className="font-bold text-red-700 dark:text-red-400">{formatCurrency(totalExpenses)}</p>
            </div>
            <div className={`text-center p-3 rounded-lg border ${netProfit >= 0 ? 'bg-green-50 dark:bg-green-950/30 border-green-100 dark:border-green-900' : 'bg-red-50 dark:bg-red-950/30 border-red-100 dark:border-red-900'}`}>
              <p className="text-xs text-muted-foreground mb-1">{lang === 'hi' ? 'अनुमानित शुद्ध लाभ' : 'Est. Net Profit'}</p>
              <p className={`font-bold ${netProfit >= 0 ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>{formatCurrency(netProfit)}</p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground mt-3 text-center">
            {lang === 'hi'
              ? '⚠️ यह अनुमानित लाभ है। वास्तविक लाभ सेटिंग में मार्जिन बदलें।'
              : '⚠️ This is an estimate based on the configured profit margin. Change margin in Settings → Profit Margin.'}
          </p>
        </CardContent>
      </Card>

      {/* Bottom Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Jobs */}
        <Card>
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
              <div className="space-y-3">
                {recentJobs?.map(job => (
                  <Link key={job.id} to={`/jobs/${job.id}`}
                    className="flex items-center justify-between p-3 rounded-lg hover:bg-muted/50 transition-colors">
                    <div className="min-w-0">
                      <p className="font-medium text-sm truncate">{job.customers?.name}</p>
                      <p className="text-xs text-muted-foreground">{job.job_number} · {job.vehicles?.name}</p>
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
        <Card>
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
              <div className="space-y-3">
                {pendingInvoices?.slice(0, 5).map(inv => (
                  <Link key={inv.id} to={`/billing/${inv.id}`}
                    className="flex items-center justify-between p-3 rounded-lg hover:bg-muted/50 transition-colors">
                    <div className="min-w-0">
                      <p className="font-medium text-sm truncate">{inv.customer_name}</p>
                      <p className="text-xs text-muted-foreground">{inv.invoice_number}</p>
                    </div>
                    <div className="text-right shrink-0 ml-2">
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
        <Card className="lg:col-span-2">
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
                  <div key={p.id} className="flex items-center justify-between p-3 rounded-lg hover:bg-muted/50">
                    <div className="min-w-0">
                      <p className="font-medium text-sm truncate">{p.customers?.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {p.invoices?.invoice_number || (p.payment_type === 'advance' ? 'Advance Payment' : '—')}
                        {' · '}{formatDate(p.payment_date)}
                      </p>
                    </div>
                    <div className="text-right shrink-0 ml-2">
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
