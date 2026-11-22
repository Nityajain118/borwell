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
  TrendingUp, AlertCircle, Fuel, ArrowRight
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

  if (summaryLoading) return <LoadingSpinner />

  const stats = summary || {}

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

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <StatCard
          title={t('fuel_expenses', lang)}
          value={formatCurrency(stats.totalFuelExpense)}
          icon={Fuel}
          color="orange"
        />
      </div>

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
                      <p className="text-xs text-muted-foreground">{p.invoices?.invoice_number} · {formatDate(p.payment_date)}</p>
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
