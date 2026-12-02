import React, { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { customersApi, vehiclesApi, billingApi, paymentsApi, fuelApi, jobsApi } from '@/lib/api'
import { formatCurrency, formatDate, todayLocalISO, startOfMonthLocalISO } from '@/lib/format'
import LoadingSpinner from '@/components/LoadingSpinner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { InvoiceStatusBadge } from '@/components/StatusBadge'
import { Link } from 'react-router-dom'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

export default function ReportsPage() {
  const { lang } = useLang()
  const firstOfMonth = startOfMonthLocalISO()
  const todayStr = todayLocalISO()
  const [from, setFrom] = useState(firstOfMonth)
  const [to, setTo] = useState(todayStr)

  const { data: customers = [] } = useQuery({ queryKey: ['customers-report'], queryFn: () => customersApi.getSummary().then(r => r.data || []) })
  const { data: vehicles = [] } = useQuery({ queryKey: ['vehicles-report'], queryFn: () => vehiclesApi.getSummary().then(r => r.data || []) })
  const { data: invoices = [] } = useQuery({ queryKey: ['invoices-report'], queryFn: () => billingApi.getAll().then(r => r.data || []) })
  const { data: payments = [] } = useQuery({ queryKey: ['payments-report', from, to], queryFn: () => paymentsApi.getAll({ from, to }).then(r => r.data || []) })
  const { data: fuelEntries = [] } = useQuery({ queryKey: ['fuel-report', from, to], queryFn: () => fuelApi.getEntries({ from, to }).then(r => r.data || []) })
  const { data: jobs = [] } = useQuery({ queryKey: ['jobs-report'], queryFn: () => jobsApi.getAll().then(r => r.data || []) })

  const totalBilling = invoices.reduce((s, i) => s + Number(i.final_amount || 0), 0)
  const totalCollected = payments.reduce((s, p) => s + Number(p.amount || 0), 0)
  const totalFuel = fuelEntries.reduce((s, f) => s + Number(f.total_amount || 0), 0)
  const outstanding = customers.reduce((s, c) => s + Number(c.outstanding || 0), 0)

  const pendingInvoices = invoices.filter(i => i.status !== 'paid')
  const completedJobs = jobs.filter(j => j.status === 'completed')

  // Vehicle income chart data
  const vehicleChartData = vehicles.map(v => ({
    name: v.name,
    income: Number(v.total_income || 0),
    fuel: Number(v.total_fuel_expense || 0),
  }))

  // Customer outstanding (top 10)
  const topOutstanding = [...customers].sort((a, b) => Number(b.outstanding) - Number(a.outstanding)).filter(c => Number(c.outstanding) > 0).slice(0, 10)

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold">{t('reports', lang)}</h1>
          <p className="text-muted-foreground">{lang === 'hi' ? 'व्यवसाय प्रदर्शन और वित्तीय सारांश' : lang === 'hl' ? 'Business performance aur financial summary' : 'Business performance and financial summary'}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <label className="text-sm text-muted-foreground">{t('from_date', lang)}:</label>
          <input type="date" value={from} onChange={e => setFrom(e.target.value)} className="flex h-9 rounded-md border border-input bg-background px-3 py-1 text-sm" />
          <label className="text-sm text-muted-foreground">{t('to_date', lang)}:</label>
          <input type="date" value={to} onChange={e => setTo(e.target.value)} className="flex h-9 rounded-md border border-input bg-background px-3 py-1 text-sm" />
        </div>
      </div>

      {/* Top Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">{t('total_billing', lang)}</p><p className="text-xl font-bold text-blue-600">{formatCurrency(totalBilling)}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">{lang === 'hi' ? `जमा (${from} से ${to})` : lang === 'hl' ? `Jama (${from} se ${to})` : `Collected (${from} to ${to})`}</p><p className="text-xl font-bold text-green-600">{formatCurrency(totalCollected)}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">{t('outstanding', lang)}</p><p className="text-xl font-bold text-red-600">{formatCurrency(outstanding)}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">{t('fuel_expenses', lang)}</p><p className="text-xl font-bold text-orange-600">{formatCurrency(totalFuel)}</p></CardContent></Card>
      </div>

      <Tabs defaultValue="overview">
        <TabsList className="mb-4 flex-wrap h-auto gap-1">
          <TabsTrigger value="overview">{lang === 'hi' ? 'अवलोकन' : lang === 'hl' ? 'Overview' : 'Overview'}</TabsTrigger>
          <TabsTrigger value="customers">{lang === 'hi' ? 'ग्राहक बकाया' : lang === 'hl' ? 'Grahak Baaki' : 'Customer Outstanding'}</TabsTrigger>
          <TabsTrigger value="vehicles">{lang === 'hi' ? 'वाहन रिपोर्ट' : lang === 'hl' ? 'Gaadi Report' : 'Vehicle Report'}</TabsTrigger>
          <TabsTrigger value="pending">{lang === 'hi' ? 'बकाया बिल' : lang === 'hl' ? 'Baaki Bills' : 'Pending Bills'}</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
            <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">{t('total_customers', lang)}</p><p className="text-2xl font-bold">{customers.length}</p></CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">{t('total_jobs', lang)}</p><p className="text-2xl font-bold">{jobs.length}</p></CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">{t('completed_jobs', lang)}</p><p className="text-2xl font-bold text-green-600">{completedJobs.length}</p></CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">{lang === 'hi' ? 'बकाया बिल' : lang === 'hl' ? 'Baaki Bills' : 'Pending Bills'}</p><p className="text-2xl font-bold text-red-600">{pendingInvoices.length}</p></CardContent></Card>
          </div>

          {vehicleChartData.length > 0 && (
            <Card className="overflow-hidden">
              <CardHeader><CardTitle className="text-base">Vehicle Income vs Fuel</CardTitle></CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={vehicleChartData} margin={{ top: 10, right: 20, left: 10, bottom: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                    <YAxis tickFormatter={v => `₹${(v/1000).toFixed(0)}k`} tick={{ fontSize: 11 }} />
                    <Tooltip formatter={v => formatCurrency(v)} />
                    <Bar dataKey="income" fill="#3b82f6" name="Income" radius={[4,4,0,0]} />
                    <Bar dataKey="fuel" fill="#f97316" name="Fuel" radius={[4,4,0,0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="customers">
          <Card>
            <CardHeader><CardTitle className="text-base">Customer Outstanding Balances</CardTitle></CardHeader>
            <CardContent>
              {topOutstanding.length === 0 ? (
                <p className="text-center py-8 text-muted-foreground">No outstanding balances</p>
              ) : (
                <div className="space-y-3">
                  {topOutstanding.map(c => (
                    <Link key={c.id} to={`/customers/${c.id}`}>
                      <div className="flex items-center justify-between p-3 rounded-lg hover:bg-muted/50">
                        <div>
                          <p className="font-medium">{c.name}</p>
                          <p className="text-sm text-muted-foreground">{c.mobile} · {c.total_jobs} jobs</p>
                        </div>
                        <div className="text-right">
                          <p className="font-bold text-red-600">{formatCurrency(c.outstanding)}</p>
                          <p className="text-xs text-muted-foreground">of {formatCurrency(c.total_billed)}</p>
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="vehicles">
          <div className="space-y-4">
            {vehicles.map(v => (
              <Card key={v.id}>
                <CardContent className="p-5">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div>
                      <p className="font-semibold text-lg">{v.name}</p>
                      <p className="text-sm text-muted-foreground">{v.reg_number}</p>
                    </div>
                    <Link to={`/vehicles/${v.id}`} className="text-sm text-primary hover:underline">View Detail</Link>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-center">
                    <div className="p-3 bg-muted/30 rounded"><p className="text-xs text-muted-foreground">Jobs</p><p className="text-xl font-bold">{v.total_jobs || 0}</p></div>
                    <div className="p-3 bg-green-50 dark:bg-green-950/30 rounded"><p className="text-xs text-muted-foreground">Income</p><p className="text-xl font-bold text-green-600 dark:text-green-400">{formatCurrency(v.total_income)}</p></div>
                    <div className="p-3 bg-orange-50 dark:bg-orange-950/30 rounded"><p className="text-xs text-muted-foreground">Fuel</p><p className="text-xl font-bold text-orange-600 dark:text-orange-400">{formatCurrency(v.total_fuel_expense)}</p></div>
                    <div className="p-3 bg-red-50 dark:bg-red-950/30 rounded"><p className="text-xs text-muted-foreground">Other Exp.</p><p className="text-xl font-bold text-red-600 dark:text-red-400">{formatCurrency(v.total_other_expenses)}</p></div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="pending">
          <div className="space-y-3">
            {pendingInvoices.length === 0 ? (
              <p className="text-center py-8 text-muted-foreground">All invoices are paid</p>
            ) : pendingInvoices.map(inv => (
              <Link key={inv.id} to={`/billing/${inv.id}`}>
                <Card className="hover:bg-muted/30 cursor-pointer transition-colors">
                  <CardContent className="p-4 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold">{inv.customer_name}</p>
                      <p className="text-sm text-muted-foreground">{inv.invoice_number} · {formatDate(inv.invoice_date)}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-bold text-red-600">{formatCurrency(inv.balance_due)}</p>
                      <InvoiceStatusBadge status={inv.status} />
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}
