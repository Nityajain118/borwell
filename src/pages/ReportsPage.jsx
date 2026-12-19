import React, { useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { customersApi, billingApi, jobsApi, dashboardApi } from '@/lib/api'
import { buildOverallAccounting } from '@/lib/dashboardAccounting'
import {
    exportVehicleSummaryCSV,
    exportCustomerOutstandingCSV,
    exportPendingBillsCSV,
} from '@/lib/exportUtils'
import { formatCurrency, formatDate, todayLocalISO, startOfMonthLocalISO } from '@/lib/format'
import LoadingSpinner from '@/components/LoadingSpinner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { InvoiceStatusBadge } from '@/components/StatusBadge'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { Download } from 'lucide-react'
import { toast } from 'sonner'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

export default function ReportsPage() {
    const { lang } = useLang()
    const firstOfMonth = startOfMonthLocalISO()
    const todayStr = todayLocalISO()
    const [from, setFrom] = useState(firstOfMonth)
    const [to, setTo] = useState(todayStr)

    const { data: overallRaw, isLoading: acctLoading } = useQuery({
        queryKey: ['dashboard-summary', 'overall-accounting'],
        queryFn: async () => {
            const res = await dashboardApi.getOverallAccountingData()
            if (res?.error) throw res.error
            return res?.data || { vehicles: [], invoices: [], fuelEntries: [], expenses: [], payments: [], ownerPayments: [] }
        },
    })
    const { data: customers = [] } = useQuery({
        queryKey: ['customers-report'],
        queryFn: () => customersApi.getSummary().then(r => r.data || []),
    })
    const { data: invoiceSummaries = [] } = useQuery({
        queryKey: ['invoices-report'],
        queryFn: () => billingApi.getAll().then(r => r.data || []),
    })
    const { data: jobs = [] } = useQuery({
        queryKey: ['jobs-report', from, to],
        queryFn: () => jobsApi.getAll({ from: from || undefined, to: to || undefined }).then(r => r.data || []),
    })

    // Period-filtered business accounting — EVERY metric respects [from, to] consistently
    const periodAccounting = useMemo(
        () => buildOverallAccounting(overallRaw || {}, { from: from || null, to: to || null, sortOrder: 'asc' }),
        [overallRaw, from, to]
    )

    const { totals, vehicleSummary } = periodAccounting
    const periodLabel = from && to ? `${formatDate(from)} – ${formatDate(to)}` : from ? `From ${formatDate(from)}` : to ? `Up to ${formatDate(to)}` : 'All Time'

    // Live receivables (always reflect real unpaid balances)
    const liveCustomerOutstanding = customers.reduce((s, c) => s + Math.max(0, Number(c.outstanding || 0)), 0)
    const topOutstanding = [...customers]
        .filter(c => Number(c.outstanding) > 0)
        .sort((a, b) => Number(b.outstanding) - Number(a.outstanding))
    const pendingInvoices = invoiceSummaries.filter(i => i.status !== 'paid')
    const completedJobs = jobs.filter(j => j.status === 'completed')

    // Period-filtered Vehicle Income vs Fuel chart data
    const vehicleChartData = vehicleSummary.vehicleRows.map(v => ({
        name: v.vehicleName,
        income: v.jobRevenue,
        companyShare: v.companyShare,
        fuel: v.fuelExpense,
    }))

    if (acctLoading) return <LoadingSpinner />

    return (
        <div className="min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
                <div>
                    <h1 className="text-2xl font-bold">{t('reports', lang)}</h1>
                    <p className="text-muted-foreground">
                        {lang === 'hi' ? 'व्यवसाय प्रदर्शन और निर्यात योग्य वित्तीय रिपोर्ट' : lang === 'hl' ? 'Business performance aur exportable financial reports' : 'Date-filtered financial reports & Excel/CSV exports'}
                    </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    <label className="text-xs text-muted-foreground">{t('from_date', lang)}:</label>
                    <input type="date" aria-label="From date" value={from} onChange={e => setFrom(e.target.value)} className="flex h-9 rounded-md border border-input bg-background px-3 py-1 text-sm" />
                    <label className="text-xs text-muted-foreground">{t('to_date', lang)}:</label>
                    <input type="date" aria-label="To date" value={to} onChange={e => setTo(e.target.value)} className="flex h-9 rounded-md border border-input bg-background px-3 py-1 text-sm" />
                    {(from || to) && (
                        <Button type="button" variant="outline" size="sm" className="h-9 text-xs" onClick={() => { setFrom(''); setTo('') }}>
                            All Time
                        </Button>
                    )}
                </div>
            </div>

            {/* Period Summary Cards (all consistently filtered by [from, to]) */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
                <Card><CardContent className="p-4">
                    <p className="text-xs text-muted-foreground">Period Billing</p>
                    <p className="text-xl font-bold text-blue-600 tabular-nums">{formatCurrency(totals.totalJobRevenue)}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">Co. Share After Cost: {formatCurrency(totals.totalCompanyShare)}</p>
                </CardContent></Card>
                <Card><CardContent className="p-4">
                    <p className="text-xs text-muted-foreground">Period Collected</p>
                    <p className="text-xl font-bold text-green-600 tabular-nums">{formatCurrency(totals.totalPaymentsReceived)}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">{totals.paymentCount} payment(s)</p>
                </CardContent></Card>
                <Card><CardContent className="p-4">
                    <p className="text-xs text-muted-foreground">Period Expenses</p>
                    <p className="text-xl font-bold text-orange-600 tabular-nums">{formatCurrency(totals.totalExpenses)}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">Fuel {formatCurrency(totals.totalFuel)} · Labor {formatCurrency(totals.totalLaborExpenses)} · Cash {formatCurrency(totals.totalCashPayments)}</p>
                </CardContent></Card>
                <Card><CardContent className="p-4">
                    <p className="text-xs text-muted-foreground">Period Net Profit</p>
                    <p className={`text-xl font-bold tabular-nums ${totals.netProfit >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                        {formatCurrency(totals.netProfit)}
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">Job Revenue − Expenses</p>
                </CardContent></Card>
                <Card className="col-span-2 lg:col-span-1"><CardContent className="p-4">
                    <p className="text-xs text-muted-foreground">Live Outstanding</p>
                    <p className="text-xl font-bold text-red-600 tabular-nums">{formatCurrency(liveCustomerOutstanding)}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">All-time unpaid balance</p>
                </CardContent></Card>
            </div>

            <Tabs defaultValue="overview">
                <TabsList className="mb-4 flex-wrap h-auto gap-1">
                    <TabsTrigger value="overview">{lang === 'hi' ? 'अवलोकन' : lang === 'hl' ? 'Overview' : 'Overview'}</TabsTrigger>
                    <TabsTrigger value="vehicles">{lang === 'hi' ? 'वाहन रिपोर्ट' : lang === 'hl' ? 'Gaadi Report' : 'Vehicle Report'}</TabsTrigger>
                    <TabsTrigger value="customers">{lang === 'hi' ? 'ग्राहक बकाया' : lang === 'hl' ? 'Grahak Baaki' : `Customer Outstanding (${topOutstanding.length})`}</TabsTrigger>
                    <TabsTrigger value="pending">{lang === 'hi' ? 'बकाया बिल' : lang === 'hl' ? 'Baaki Bills' : `Pending Bills (${pendingInvoices.length})`}</TabsTrigger>
                </TabsList>

                <TabsContent value="overview">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">{t('total_customers', lang)}</p><p className="text-2xl font-bold">{customers.length}</p></CardContent></Card>
                        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Period Jobs</p><p className="text-2xl font-bold">{jobs.length}</p></CardContent></Card>
                        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Period Completed</p><p className="text-2xl font-bold text-green-600">{completedJobs.length}</p></CardContent></Card>
                        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Live Pending Bills</p><p className="text-2xl font-bold text-red-600">{pendingInvoices.length}</p></CardContent></Card>
                    </div>

                    {vehicleChartData.length > 0 && (
                        <Card className="overflow-hidden">
                            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                                <CardTitle className="text-base">Vehicle Revenue vs Fuel ({periodLabel})</CardTitle>
                            </CardHeader>
                            <CardContent>
                                <ResponsiveContainer width="100%" height={260}>
                                    <BarChart data={vehicleChartData} margin={{ top: 10, right: 20, left: 10, bottom: 10 }}>
                                        <CartesianGrid strokeDasharray="3 3" />
                                        <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                                        <YAxis tickFormatter={v => `₹${(v / 1000).toFixed(0)}k`} tick={{ fontSize: 11 }} />
                                        <Tooltip formatter={v => formatCurrency(v)} />
                                        <Bar dataKey="income" fill="#3b82f6" name="Job Revenue" radius={[4, 4, 0, 0]} />
                                        <Bar dataKey="companyShare" fill="#16a34a" name="Co. Share After Cost" radius={[4, 4, 0, 0]} />
                                        <Bar dataKey="fuel" fill="#f97316" name="Fuel" radius={[4, 4, 0, 0]} />
                                    </BarChart>
                                </ResponsiveContainer>
                            </CardContent>
                        </Card>
                    )}
                </TabsContent>

                <TabsContent value="vehicles">
                    <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm text-muted-foreground">Period: <strong className="text-foreground">{periodLabel}</strong></p>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="gap-1.5"
                                onClick={() => {
                                    const file = exportVehicleSummaryCSV(periodAccounting, { periodLabel })
                                    toast.success(`Exported ${file}`)
                                }}
                            >
                                <Download className="h-4 w-4" /> Export Vehicle Report CSV
                            </Button>
                        </div>
                        {vehicleSummary.vehicleRows.map(v => (
                            <Card key={v.vehicleId}>
                                <CardContent className="p-5">
                                    <div className="flex items-center justify-between gap-2 mb-3">
                                        <div>
                                            <p className="font-semibold text-lg">{v.vehicleName}</p>
                                            {v.vehicleReg && <p className="text-sm text-muted-foreground">{v.vehicleReg}</p>}
                                        </div>
                                        <Link to={`/vehicles/${v.vehicleId}`} className="text-sm text-primary hover:underline">View Accounting →</Link>
                                    </div>
                                    <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-center tabular-nums">
                                        <div className="p-3 bg-muted/30 rounded"><p className="text-xs text-muted-foreground">Jobs</p><p className="text-lg font-bold">{v.totalJobs}</p></div>
                                        <div className="p-3 bg-blue-500/10 rounded"><p className="text-xs text-muted-foreground">Job Revenue</p><p className="text-lg font-bold text-blue-600 dark:text-blue-400">{formatCurrency(v.jobRevenue)}</p></div>
                                        <div className="p-3 bg-green-500/10 rounded"><p className="text-xs text-muted-foreground">Co. Share After Cost</p><p className={`text-lg font-bold ${v.companyShare >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>{formatCurrency(v.companyShare)}</p></div>
                                        <div className="p-3 bg-orange-500/10 rounded"><p className="text-xs text-muted-foreground">Fuel ({v.fuelLitres} L)</p><p className="text-lg font-bold text-orange-600 dark:text-orange-400">{formatCurrency(v.fuelExpense)}</p></div>
                                        <div className="p-3 bg-muted/40 rounded"><p className="text-xs text-muted-foreground">Net Profit</p><p className={`text-lg font-bold ${v.netProfit >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>{formatCurrency(v.netProfit)}</p></div>
                                    </div>
                                </CardContent>
                            </Card>
                        ))}
                    </div>
                </TabsContent>

                <TabsContent value="customers">
                    <Card>
                        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                            <CardTitle className="text-base">Customer Outstanding Balances (Live)</CardTitle>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="gap-1.5"
                                disabled={topOutstanding.length === 0}
                                onClick={() => {
                                    const file = exportCustomerOutstandingCSV(topOutstanding)
                                    toast.success(`Exported ${file}`)
                                }}
                            >
                                <Download className="h-4 w-4" /> Export CSV
                            </Button>
                        </CardHeader>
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
                                                    <p className="text-sm text-muted-foreground">{c.mobile}{c.village ? ` · ${c.village}` : ''} · {c.total_jobs} jobs</p>
                                                </div>
                                                <div className="text-right tabular-nums">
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

                <TabsContent value="pending">
                    <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm text-muted-foreground">All currently unpaid or partially paid invoices</p>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="gap-1.5"
                                disabled={pendingInvoices.length === 0}
                                onClick={() => {
                                    const file = exportPendingBillsCSV(pendingInvoices)
                                    toast.success(`Exported ${file}`)
                                }}
                            >
                                <Download className="h-4 w-4" /> Export CSV
                            </Button>
                        </div>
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
                                        <div className="text-right shrink-0 tabular-nums">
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
