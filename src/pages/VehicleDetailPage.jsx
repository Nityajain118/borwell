import React from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { vehiclesApi, jobsApi, fuelApi, expensesApi, inventoryApi, isIncomeMarkerExpense } from '@/lib/api'
import { formatCurrency, formatDate, formatDepth } from '@/lib/format'
import LoadingSpinner from '@/components/LoadingSpinner'
import { JobStatusBadge } from '@/components/StatusBadge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ArrowLeft, Truck, Wrench, Fuel, Package, Receipt, IndianRupee, Calculator } from 'lucide-react'
import VehicleAccountingTab from '@/components/VehicleAccountingTab'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

export default function VehicleDetailPage() {
  const { lang } = useLang()
  const { id } = useParams()
  const navigate = useNavigate()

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

  if (isLoading) return <LoadingSpinner />
  if (!summary) return <div className="text-center py-16 text-muted-foreground">Vehicle not found</div>

  const realExpenses = expenses.filter(e => !isIncomeMarkerExpense(e.description))
  const totalFuel = fuelEntries.reduce((s, f) => s + Number(f.total_amount || 0), 0)
  const totalExpenses = realExpenses.reduce((s, e) => s + Number(e.amount || 0), 0)

  return (
    <div className="space-y-6">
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

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card><CardContent className="p-4 text-center"><p className="text-xs text-muted-foreground">Total Jobs</p><p className="text-2xl font-bold">{summary.total_jobs || 0}</p></CardContent></Card>
        <Card><CardContent className="p-4 text-center"><p className="text-xs text-muted-foreground">Income</p><p className="text-xl font-bold text-green-600">{formatCurrency(summary.total_income)}</p></CardContent></Card>
        <Card><CardContent className="p-4 text-center"><p className="text-xs text-muted-foreground">Fuel</p><p className="text-xl font-bold text-orange-600">{formatCurrency(totalFuel)}</p></CardContent></Card>
        <Card><CardContent className="p-4 text-center"><p className="text-xs text-muted-foreground">Other Expenses</p><p className="text-xl font-bold text-red-600">{formatCurrency(totalExpenses)}</p></CardContent></Card>
      </div>

      <Tabs defaultValue="jobs">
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
          <div className="flex justify-between items-center p-4 bg-orange-50 dark:bg-orange-950/30 border border-orange-200/60 dark:border-orange-900/50 rounded-lg mb-2">
            <span className="font-medium">Total Fuel Cost</span>
            <span className="text-xl font-bold text-orange-600 dark:text-orange-400">{formatCurrency(totalFuel)}</span>
          </div>
          {fuelEntries.length === 0 ? <p className="text-center py-8 text-muted-foreground">No fuel entries</p> : fuelEntries.map(f => {
            const lrText = Number(f.quantity_litres) > 0
              ? (Number(f.rate_per_litre) > 0 ? `${f.quantity_litres}L @ ₹${f.rate_per_litre}/L` : `${f.quantity_litres}L`)
              : (Number(f.rate_per_litre) > 0 ? `@ ₹${f.rate_per_litre}/L` : null)
            return (
              <Card key={f.id}><CardContent className="p-4 flex items-center justify-between gap-4">
                <div>
                  <p className="font-semibold">{formatCurrency(f.total_amount)}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatDate(f.entry_date)}{lrText ? ` · ${lrText}` : ''}
                  </p>
                  {f.fuel_suppliers?.name && <p className="text-xs text-muted-foreground">Pump: {f.fuel_suppliers.name}</p>}
                  {f.notes && <p className="text-xs text-muted-foreground mt-0.5">{f.notes}</p>}
                </div>
                <Badge variant={f.payment_mode === 'credit' ? 'warning' : 'outline'} className="capitalize">
                  {f.payment_mode?.replace('_', ' ') || 'cash'}
                </Badge>
              </CardContent></Card>
            )
          })}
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
          <VehicleAccountingTab vehicleId={id} vehicleName={vehicle?.name} fuelEntries={fuelEntries} expenses={realExpenses} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
