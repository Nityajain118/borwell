import React, { useState, useMemo, useCallback } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { vehiclesApi, jobsApi, fuelApi, expensesApi, inventoryApi, vehicleAccountingApi, isIncomeMarkerExpense, getCompanyShareAfterCost } from '@/lib/api'
import { formatCurrency, formatDate, formatDepth, formatFeet } from '@/lib/format'
import { sumCompletedDrillingFeet } from '@/lib/drilling'
import LoadingSpinner from '@/components/LoadingSpinner'
import { JobStatusBadge } from '@/components/StatusBadge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ArrowLeft, Truck, Wrench, Fuel, Package, Receipt, IndianRupee, Calculator } from 'lucide-react'
import VehicleAccountingTab from '@/components/VehicleAccountingTab'
import { formatFuelModeLabel } from '@/components/FuelQuickFields'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

// Sort fuel entries newest first (date desc, then created_at desc) without mutating input
export function sortVehicleFuelEntries(entries = []) {
  return [...entries].sort((a, b) => {
    const dateDiff = String(b?.entry_date || '').localeCompare(String(a?.entry_date || ''))
    if (dateDiff !== 0) return dateDiff
    return String(b?.created_at || '').localeCompare(String(a?.created_at || ''))
  })
}

export function formatFuelQty(qty) {
  const n = Number(qty)
  if (!Number.isFinite(n) || n <= 0) return null
  return `${Number(n.toFixed(2))} L`
}

export default function VehicleDetailPage() {
  const { lang } = useLang()
  const { id } = useParams()
  const navigate = useNavigate()
  const [activeTab, setActiveTab] = useState('accounting')
  const [acctSummary, setAcctSummary] = useState(null)

  const { data: summary, isLoading } = useQuery({
    queryKey: ['vehicle-summary', id],
    queryFn: () => vehiclesApi.getSummaryById(id).then(r => r.data),
  })

  const { data: vehicle } = useQuery({
    queryKey: ['vehicle', id],
    queryFn: () => vehiclesApi.getById(id).then(r => r.data),
  })

  const { data: jobs = [] } = useQuery({
    queryKey: ['vehicle-jobs', id],
    queryFn: () => jobsApi.getByVehicle(id).then(r => r.data || []),
  })

  const { data: fuelEntries = [] } = useQuery({
    queryKey: ['vehicle-fuel', id],
    queryFn: () => fuelApi.getEntries({ vehicle_id: id }).then(r => r.data || []),
  })

  const { data: pipeStock = [] } = useQuery({
    queryKey: ['vehicle-pipe-stock', id],
    queryFn: () => inventoryApi.getStockByVehicle(id).then(r => r.data || []),
  })

  const { data: expenses = [] } = useQuery({
    queryKey: ['vehicle-expenses', id],
    queryFn: () => expensesApi.getAll({ vehicle_id: id }).then(r => r.data || []),
  })

  // Reuse existing vehicleAccountingApi commission calculation for all-time Company Share (KB)
  const { data: allVehicleInvoices = [] } = useQuery({
    queryKey: ['vehicle-accounting', id, null, null],
    queryFn: () => vehicleAccountingApi.getInvoicesByVehicle(id, { from: null, to: null }).then(r => r.data || []),
  })

  const handleAcctSummary = useCallback((next) => {
    setAcctSummary(prev =>
      prev &&
      prev.jobCount === next.jobCount &&
      prev.totalInv === next.totalInv &&
      prev.totalFuel === next.totalFuel &&
      prev.totalCoShare === next.totalCoShare &&
      prev.from === next.from &&
      prev.to === next.to
        ? prev
        : next
    )
  }, [])

  const realExpenses = useMemo(
    () => expenses.filter(e => !isIncomeMarkerExpense(e.description)),
    [expenses]
  )

  if (isLoading) return <LoadingSpinner />
  if (!summary) return <div className="text-center py-16 text-muted-foreground">Vehicle not found</div>

  const sortedFuelEntries = sortVehicleFuelEntries(fuelEntries)
  const totalFuel = sortedFuelEntries.reduce((s, f) => s + Number(f.total_amount || 0), 0)
  const totalLitres = sortedFuelEntries.reduce((s, f) => {
    const q = Number(f.quantity_litres ?? f.litres ?? 0)
    return s + (Number.isFinite(q) && q > 0 ? q : 0)
  }, 0)
  const allTimeCompanyShare = Number(
    allVehicleInvoices.reduce((s, inv) => s + getCompanyShareAfterCost(inv), 0).toFixed(2)
  )
  const allTimeDrillingFeet = jobs.length > 0
    ? sumCompletedDrillingFeet(jobs, { vehicleId: id })
    : Number(summary.total_drilling_feet || 0)

  // When Accounting tab is active, reflect its active date filter across all top summary cards
  const useAcct = activeTab === 'accounting' && acctSummary !== null
  const topJobs         = useAcct ? acctSummary.jobCount     : (summary.total_jobs || 0)
  const topDrillingFeet = useAcct && (acctSummary.from || acctSummary.to)
    ? sumCompletedDrillingFeet(jobs, { vehicleId: id, from: acctSummary.from || null, to: acctSummary.to || null })
    : allTimeDrillingFeet
  const topIncome       = useAcct ? acctSummary.totalInv     : summary.total_income
  const topFuel         = useAcct ? acctSummary.totalFuel    : totalFuel
  const topCompanyShare = useAcct ? acctSummary.totalCoShare : allTimeCompanyShare

  return (
    <div className="space-y-6 min-w-0 max-w-full">
      <Button variant="ghost" onClick={() => navigate(-1)} className="gap-2"><ArrowLeft className="h-4 w-4" />Back</Button>

      <Card>
        <CardContent className="p-6">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-blue-50 dark:bg-blue-950/40 rounded-xl shrink-0"><Truck className="h-8 w-8 text-blue-600 dark:text-blue-400" /></div>
            <div>
              <h1 className="text-2xl font-bold">{summary.name}</h1>
              <p className="text-muted-foreground">{summary.reg_number}</p>
              {vehicle?.make_model && <p className="text-sm text-muted-foreground">{vehicle.make_model}{vehicle.year ? ` · ${vehicle.year}` : ''}</p>}
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4 tabular-nums">
        <Card><CardContent className="p-4 text-center"><p className="text-xs text-muted-foreground">Total Jobs</p><p className="text-2xl font-bold">{topJobs}</p></CardContent></Card>
        <Card><CardContent className="p-4 text-center"><p className="text-xs text-muted-foreground">Total Drilling Feet</p><p className="text-xl font-bold text-blue-600 dark:text-blue-400">{formatFeet(topDrillingFeet)}</p></CardContent></Card>
        <Card><CardContent className="p-4 text-center"><p className="text-xs text-muted-foreground">Income</p><p className="text-xl font-bold text-green-600">{formatCurrency(topIncome)}</p></CardContent></Card>
        <Card><CardContent className="p-4 text-center"><p className="text-xs text-muted-foreground">Fuel</p><p className="text-xl font-bold text-orange-600">{formatCurrency(topFuel)}</p></CardContent></Card>
        <Card className="col-span-2 sm:col-span-1"><CardContent className="p-4 text-center"><p className="text-xs text-muted-foreground">Co. Share After Cost (KB)</p><p className={`text-xl font-bold ${topCompanyShare >= 0 ? 'text-green-600' : 'text-red-500'}`}>{formatCurrency(topCompanyShare)}</p></CardContent></Card>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="w-full sm:w-auto flex-wrap h-auto gap-1">
          <TabsTrigger value="jobs"><Wrench className="h-4 w-4 mr-1" />Jobs ({jobs.length})</TabsTrigger>
          <TabsTrigger value="fuel"><Fuel className="h-4 w-4 mr-1" />Fuel ({fuelEntries.length})</TabsTrigger>
          <TabsTrigger value="pipes"><Package className="h-4 w-4 mr-1" />Pipes</TabsTrigger>
          <TabsTrigger value="expenses"><Receipt className="h-4 w-4 mr-1" />Expenses ({realExpenses.length})</TabsTrigger>
          <TabsTrigger value="accounting"><Calculator className="h-4 w-4 mr-1" />Accounting</TabsTrigger>
        </TabsList>

        <TabsContent value="jobs" className="mt-4 space-y-3">
          {jobs.length === 0 ? <p className="text-center py-8 text-muted-foreground">No jobs for this vehicle</p> : jobs.map(j => (
            <Link key={j.id} to={`/jobs/${j.id}`}>
              <Card className="hover:bg-muted/30 cursor-pointer transition-colors">
                <CardContent className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="font-semibold">{j.job_number}</p>
                    <p className="text-sm text-muted-foreground">{j.customers?.name} · {formatDate(j.job_date)}</p>
                    {j.total_depth_ft && <p className="text-sm">{formatDepth(j.total_depth_ft)}</p>}
                  </div>
                  <JobStatusBadge status={j.status} />
                </CardContent>
              </Card>
            </Link>
          ))}
        </TabsContent>

        <TabsContent value="fuel" className="mt-4 space-y-3">
          <div className="flex justify-between items-center p-4 bg-orange-50 dark:bg-orange-950/30 border border-orange-200/60 dark:border-orange-900/50 rounded-lg">
            <span className="font-medium">Total Fuel Cost</span>
            <span className="text-xl font-bold text-orange-600 dark:text-orange-400">{formatCurrency(totalFuel)}</span>
          </div>

          {sortedFuelEntries.length === 0 ? (
            <p className="text-center py-8 text-muted-foreground">No fuel entries</p>
          ) : (
            <div className="rounded-lg border overflow-x-auto bg-card">
              <table className="w-full text-sm min-w-[680px]">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="text-left p-3 font-medium whitespace-nowrap">Date</th>
                    <th className="text-left p-3 font-medium whitespace-nowrap">Vehicle</th>
                    <th className="text-left p-3 font-medium whitespace-nowrap">Petrol Pump / Supplier</th>
                    <th className="text-left p-3 font-medium">Fuel Details</th>
                    <th className="text-right p-3 font-medium whitespace-nowrap">Quantity</th>
                    <th className="text-right p-3 font-medium whitespace-nowrap">Rate</th>
                    <th className="text-right p-3 font-medium text-orange-600 dark:text-orange-400 whitespace-nowrap">Total Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedFuelEntries.map(f => {
                    const vehName = f.vehicles?.name || summary.name || '—'
                    const vehReg  = f.vehicles?.reg_number || summary.reg_number || ''
                    const pump    = f.fuel_suppliers?.name || '—'
                    const qtyTxt  = formatFuelQty(f.quantity_litres ?? f.litres)
                    const rateNum = Number(f.rate_per_litre)
                    const rateTxt = Number.isFinite(rateNum) && rateNum > 0 ? `${formatCurrency(rateNum)}/L` : '—'
                    const detailParts = [f.fuel_type, f.notes].map(v => String(v || '').trim()).filter(Boolean)
                    const modeLabel = f.payment_mode ? formatFuelModeLabel(f.payment_mode) : null

                    return (
                      <tr key={f.id} className="border-t hover:bg-muted/30 transition-colors">
                        <td className="p-3 text-muted-foreground whitespace-nowrap">{formatDate(f.entry_date)}</td>
                        <td className="p-3">
                          <div className="font-medium leading-tight">{vehName}</div>
                          {vehReg && <div className="text-xs text-muted-foreground">{vehReg}</div>}
                        </td>
                        <td className="p-3 text-muted-foreground">{pump}</td>
                        <td className="p-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {detailParts.length > 0 && (
                              <span className="text-foreground">{detailParts.join(' · ')}</span>
                            )}
                            {modeLabel && (
                              <Badge variant={f.payment_mode === 'credit' ? 'warning' : 'outline'} className="text-xs">
                                {modeLabel}
                              </Badge>
                            )}
                            {detailParts.length === 0 && !modeLabel && (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </div>
                        </td>
                        <td className="p-3 text-right whitespace-nowrap text-muted-foreground">{qtyTxt || '—'}</td>
                        <td className="p-3 text-right whitespace-nowrap text-muted-foreground">{rateTxt}</td>
                        <td className="p-3 text-right font-semibold text-orange-600 dark:text-orange-400 whitespace-nowrap">
                          {formatCurrency(f.total_amount)}
                        </td>
                      </tr>
                    )
                  })}
                  <tr className="border-t bg-muted/60 font-bold text-sm">
                    <td colSpan={4} className="p-3 text-right">Total</td>
                    <td className="p-3 text-right whitespace-nowrap">{formatFuelQty(totalLitres) || '—'}</td>
                    <td className="p-3 text-right text-muted-foreground">—</td>
                    <td className="p-3 text-right text-orange-600 dark:text-orange-400 whitespace-nowrap">
                      {formatCurrency(totalFuel)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="pipes" className="mt-4 space-y-3">
          {pipeStock.length === 0 ? <p className="text-center py-8 text-muted-foreground">No pipe stock assigned</p> : pipeStock.map(s => (
            <Card key={s.id}><CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="font-semibold">{s.pipe_types?.name}</p>
                <p className="text-sm text-muted-foreground">{s.pipe_types?.size} · {s.pipe_types?.unit}</p>
              </div>
              <div className="text-right">
                <p className="text-2xl font-bold">{s.current_qty}</p>
                <p className="text-xs text-muted-foreground">pieces</p>
              </div>
            </CardContent></Card>
          ))}
        </TabsContent>

        <TabsContent value="expenses" className="mt-4 space-y-3">
          {realExpenses.length === 0 ? <p className="text-center py-8 text-muted-foreground">No expenses recorded</p> : realExpenses.map(e => (
            <Card key={e.id}><CardContent className="p-4 flex items-center justify-between gap-4">
              <div>
                <p className="font-semibold">{formatCurrency(e.amount)}</p>
                <p className="text-sm text-muted-foreground">{formatDate(e.expense_date)} · {e.expense_categories?.name}</p>
                {e.description && <p className="text-xs text-muted-foreground">{e.description}</p>}
              </div>
              <Badge variant="outline">{e.payment_mode}</Badge>
            </CardContent></Card>
          ))}
        </TabsContent>

        <TabsContent value="accounting" className="mt-4">
          <VehicleAccountingTab
            vehicleId={id}
            vehicleName={vehicle?.name || summary?.name}
            vehicleReg={vehicle?.reg_number || summary?.reg_number}
            fuelEntries={fuelEntries}
            expenses={realExpenses}
            onSummaryChange={handleAcctSummary}
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}
