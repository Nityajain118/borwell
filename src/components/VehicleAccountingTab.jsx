import React, { useState, useMemo, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { vehicleAccountingApi, isIncomeMarkerExpense, getCompanyShareAfterCost } from '@/lib/api'
import { buildVehicleFullAccounting } from '@/lib/vehicleFullAccounting'
import {
  extractJobDepthRate,
  formatDepthRateDisplay,
  calcMaterialItemCostProfit,
  resolveInvoiceLineItemsWithCostFallback,
  classifyAccountingItem,
} from '@/lib/drilling'
import {
  downloadJobAccountingCSV,
  downloadJobAccountingExcel,
  generateJobAccountingPDF,
  generateJobAccountPDF,
  downloadFullAccountingCSV,
  downloadFullAccountingExcel,
  generateFullAccountingPDF,
  generateFullAccountPDF,
} from '@/lib/vehicleAccountingExport'
import AccountingExportMenu from '@/components/AccountingExportMenu'
import { formatCurrency, formatDate, todayLocalISO, startOfMonthLocalISO, startOfWeekLocalISO } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  TrendingUp, TrendingDown, Plus, Minus, ChevronDown, ChevronRight,
  Printer, CheckCircle2, IndianRupee, ArrowUp, ArrowDown, Fuel
} from 'lucide-react'
import { toast } from 'sonner'

function todayISO() { return todayLocalISO() }
function startOfMonth() { return startOfMonthLocalISO() }

// Canonical item classification lives in `@/lib/drilling` (`classifyAccountingItem`)
// Service (Only Commission): Drilling, Recutting, Flushing ONLY
// Material / Pipe Share: Welding, Filter, PVC, MS Pipe, Casing, Joint & all other materials

// ── Depth × Rate Display Cell ────────────────────────────────────────────────
function DepthRateCell({ info, compact = false }) {
  const dr = formatDepthRateDisplay(info)
  if (dr.isDash) return <span className="text-muted-foreground font-normal">—</span>
  if (dr.isNA) return <span className="text-muted-foreground">N/A</span>
  return (
    <div className="leading-tight">
      <div className={`font-medium text-foreground ${compact ? 'text-[11px] xl:text-xs whitespace-normal break-words' : 'text-xs xl:text-[13px] whitespace-nowrap'}`}>
        {dr.primary}
      </div>
      {dr.secondary && (
        <div className={`${compact ? 'text-[10px]' : 'text-[10.5px]'} text-muted-foreground leading-snug ${info?.mode === 'slabs' || compact ? 'whitespace-normal break-words' : 'whitespace-nowrap'}`}>
          {dr.secondary}
        </div>
      )}
    </div>
  )
}

// ── Summary Card ──────────────────────────────────────────────────────────────
function SCard({ label, value, color, big }) {
  const cls = { green:'text-green-500', red:'text-red-500', orange:'text-orange-400', blue:'text-blue-400', '': '' }
  return (
    <Card>
      <CardContent className="p-3">
        <p className="text-xs text-muted-foreground leading-tight mb-1">{label}</p>
        <p className={`font-bold ${big ? 'text-base' : 'text-sm'} ${cls[color] || ''}`}>{value}</p>
      </CardContent>
    </Card>
  )
}

// ── Item-wise Breakdown (Shared across Job Accounting, Full Accounting & Dashboard) ──
export function InvoiceBreakdown({ invoice, compact = false }) {
  const lineItems = resolveInvoiceLineItemsWithCostFallback(invoice)
  const extraCharges = invoice.invoice_charges || []
  const coShareAfterCost = getCompanyShareAfterCost(invoice)
  const grossCoShare = Number(invoice.grossCompanyShare ?? invoice.totalCompanyShare ?? 0)
  const onlyCommission = Number(invoice.onlyCommission ?? invoice.serviceCommission ?? 0)
  const grossServiceCommission = Number(invoice.grossServiceCommission ?? Number(((Number(invoice.serviceAmt || 0)) * 0.10).toFixed(2)))
  const serviceActualCost = Number(invoice.serviceActualCost || 0)
  const drillingAmt = Number(invoice.drillingAmt ?? invoice.serviceAmt ?? 0)
  const recuttingAmt = Number(invoice.recuttingAmt || 0)
  const flushingAmt = Number(invoice.flushingAmt || 0)
  const serviceAmt = Number(invoice.serviceAmt || 0)
  const materialSellingTotal = Number(invoice.materialSellingTotal ?? invoice.pipeAmt ?? 0)
  const materialActualCost = Number(invoice.materialActualCost || 0)
  const materialPipeShare = Number(invoice.materialPipeShare ?? invoice.pipeShare ?? 0)
  const materialPipeMarginPct = invoice.materialPipeMarginPct !== undefined
    ? invoice.materialPipeMarginPct
    : (materialSellingTotal > 0 ? Number(((materialPipeShare / materialSellingTotal) * 100).toFixed(2)) : null)
  const totalActualCost = Number(invoice.totalActualCost ?? invoice.actualMaterialCost ?? 0)

  const entityLabel = [invoice?.customers?.name, invoice?.customers?.village]
    .map(v => String(v || '').trim())
    .filter(Boolean)
    .join(' – ')

  // Partition line items + extra charges using canonical classifier
  const serviceItems = []
  const materialItems = []
  if (lineItems.length > 0) {
    for (const it of lineItems) {
      const cls = classifyAccountingItem(it.name)
      if (cls.bucket === 'service') serviceItems.push({ ...it, _cls: cls, _isExtra: false })
      else materialItems.push({ ...it, _cls: cls, _isExtra: false })
    }
  } else if (Number(invoice.basic_amount) > 0) {
    serviceItems.push({
      name: 'Drilling',
      qty: invoice.total_depth_ft > 0 ? invoice.total_depth_ft : null,
      unit: invoice.total_depth_ft > 0 ? 'ft' : '',
      rate: invoice.rate_per_foot || null,
      amount: Number(invoice.basic_amount),
      _cls: { bucket: 'service', serviceType: 'drilling' },
      _isExtra: false,
    })
  }
  for (const c of extraCharges) {
    const cls = classifyAccountingItem(c.description)
    const item = { name: c.description, amount: Number(c.amount || 0), _cls: cls, _isExtra: true }
    if (cls.bucket === 'service') serviceItems.push(item)
    else materialItems.push(item)
  }

  return (
    <div className={compact ? 'bg-muted/20 border-t px-2.5 py-2 space-y-1.5 w-full' : 'bg-muted/20 border-t px-3 py-3 space-y-3 w-full'}>
      <p className={compact ? 'text-[11px] font-semibold text-muted-foreground tracking-wide leading-tight break-words' : 'text-xs font-semibold text-muted-foreground tracking-wide break-words'}>
        <span className="uppercase">Item-wise Accounting Breakdown</span>
        {entityLabel && <span className="ml-1 text-foreground/90">({entityLabel})</span>}
      </p>

      {/* SECTION 1: ONLY COMMISSION (Service Accounting — Drilling, Recutting, Flushing) */}
      <div className={compact ? 'rounded-md border border-green-500/20 bg-green-500/[0.03] px-2.5 py-1.5 space-y-1.5' : 'rounded-md border border-green-500/20 bg-green-500/[0.03] p-2.5 space-y-2'}>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
          <span className={compact ? 'text-[10px] font-semibold uppercase tracking-wide text-green-700 dark:text-green-400 leading-tight' : 'text-[11px] font-semibold uppercase tracking-wide text-green-700 dark:text-green-400'}>
            1. Only Commission — Service Accounting (Drilling, Recutting, Flushing)
          </span>
          <span className={compact ? 'text-[10px] text-muted-foreground leading-tight' : 'text-[11px] text-muted-foreground'}>10% Company · 90% Owner</span>
        </div>

        {serviceItems.length === 0 ? (
          <p className={compact ? 'text-[11px] text-muted-foreground leading-snug' : 'text-xs text-muted-foreground'}>No service charges (Drilling / Recutting / Flushing) on this invoice.</p>
        ) : (
          <div className={compact ? 'space-y-0.5' : 'space-y-1'}>
            {serviceItems.map((it, i) => {
              const matCalc = it._isExtra ? { hasCustomCost: false } : calcMaterialItemCostProfit(it)
              const unitSuffix = it.unit ? `/${it.unit}` : ''
              return (
                <div key={`svc-${i}`} className={`${compact ? 'py-0.5' : 'py-1'} border-b border-border/30 last:border-b-0`}>
                  <div className={`flex justify-between ${compact ? 'text-[11px] leading-snug' : 'text-xs'} gap-2`}>
                    <div className="flex items-center gap-1.5 flex-1 min-w-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-green-500 inline-block shrink-0" />
                      <span className="truncate font-medium">{it.name}</span>
                      {it.qty && (
                        <span className="text-muted-foreground shrink-0">
                          {it.qty}{it.unit ? ` ${it.unit}` : ''}{it.rate ? ` × ${formatCurrency(it.rate)}${unitSuffix}` : ''}
                        </span>
                      )}
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <span className="font-semibold">{formatCurrency(it.amount)}</span>
                      <span className={`text-green-600 dark:text-green-400 ml-1 ${compact ? 'text-[10px]' : 'text-[11px]'}`}>10%</span>
                    </div>
                  </div>
                  {matCalc.hasCustomCost && (
                    <div className={`pl-3 mt-0.5 flex flex-wrap items-center justify-between gap-x-2.5 gap-y-0.5 ${compact ? 'text-[10px]' : 'text-[11px]'} text-muted-foreground tabular-nums`}>
                      <div className="flex flex-wrap items-center gap-x-2">
                        <span>My Cost Rate: <strong className="text-amber-600 dark:text-amber-400">{formatCurrency(matCalc.costRate)}{unitSuffix}</strong></span>
                        <span>·</span>
                        <span>Service Cost Deduction: <strong className="text-amber-600 dark:text-amber-400">{formatCurrency(matCalc.actualCost)}</strong></span>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* Drilling / Recutting / Flushing + Service Grand Total */}
        <div className={`grid grid-cols-2 sm:grid-cols-4 ${compact ? 'gap-1.5 pt-1.5 text-[11px] leading-tight' : 'gap-2 pt-2 text-xs'} border-t border-green-500/20 tabular-nums`}>
          <div>
            <p className={compact ? 'text-[10px] text-muted-foreground' : 'text-muted-foreground'}>Drilling</p>
            <p className="font-semibold">{formatCurrency(drillingAmt)}</p>
          </div>
          <div>
            <p className={compact ? 'text-[10px] text-muted-foreground' : 'text-muted-foreground'}>Recutting</p>
            <p className="font-semibold">{formatCurrency(recuttingAmt)}</p>
          </div>
          <div>
            <p className={compact ? 'text-[10px] text-muted-foreground' : 'text-muted-foreground'}>Flushing</p>
            <p className="font-semibold">{formatCurrency(flushingAmt)}</p>
          </div>
          <div>
            <p className={compact ? 'text-[10px] text-muted-foreground' : 'text-muted-foreground'}>Service Grand Total</p>
            <p className="font-bold text-foreground">{formatCurrency(serviceAmt)}</p>
          </div>
        </div>

        {/* 10% Commission - Service Cost = Only Commission (Net) */}
        <div className={`grid grid-cols-2 sm:grid-cols-3 ${compact ? 'gap-1.5 pt-1.5 text-[11px] leading-tight' : 'gap-2 pt-2 text-xs'} border-t border-green-500/15 tabular-nums`}>
          <div>
            <p className={compact ? 'text-[10px] text-muted-foreground' : 'text-muted-foreground'}>Commission (10%)</p>
            <p className="font-semibold text-green-600 dark:text-green-400">{formatCurrency(grossServiceCommission)}</p>
          </div>
          <div>
            <p className={compact ? 'text-[10px] text-muted-foreground' : 'text-muted-foreground'}>Service Cost / Deductions</p>
            <p className={`font-semibold ${serviceActualCost > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'}`}>
              {serviceActualCost > 0 ? `−${formatCurrency(serviceActualCost)}` : formatCurrency(0)}
            </p>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <p className={compact ? 'text-[10px] text-muted-foreground' : 'text-muted-foreground'}>Only Commission (Net)</p>
            <p className={`font-bold ${onlyCommission >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
              {formatCurrency(onlyCommission)}
            </p>
          </div>
        </div>
      </div>

      {/* SECTION 2: MATERIAL / PIPE SHARE (Welding, Filter, PVC, MS Pipe, Casing & All Materials) */}
      <div className={compact ? 'rounded-md border border-blue-500/20 bg-blue-500/[0.03] px-2.5 py-1.5 space-y-1.5' : 'rounded-md border border-blue-500/20 bg-blue-500/[0.03] p-2.5 space-y-2'}>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
          <span className={compact ? 'text-[10px] font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-400 leading-tight' : 'text-[11px] font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-400'}>
            2. Material / Pipe Share (Welding, Filter, PVC, MS Pipe &amp; Materials)
          </span>
          <span className={compact ? 'text-[10px] text-muted-foreground leading-tight' : 'text-[11px] text-muted-foreground'}>Actual Margin = Selling − Cost</span>
        </div>

        {materialItems.length === 0 ? (
          <p className={compact ? 'text-[11px] text-muted-foreground leading-snug' : 'text-xs text-muted-foreground'}>No material / pipe items on this invoice.</p>
        ) : (
          <div className={compact ? 'space-y-0.5' : 'space-y-1'}>
            {materialItems.map((it, i) => {
              const matCalc = it._isExtra ? null : calcMaterialItemCostProfit(it)
              const hasCustomCost = Boolean(matCalc?.hasCustomCost)
              const unitSuffix = it.unit ? `/${it.unit}` : ''
              const itemSelling = Number(it.amount || matCalc?.customerAmount || 0)
              const itemCost = hasCustomCost ? Number(matCalc.actualCost || 0) : 0
              const itemMargin = Number((itemSelling - itemCost).toFixed(2))
              const isLoss = itemMargin < 0 || (hasCustomCost && Number(matCalc.marginPerUnit) < 0)

              return (
                <div key={`mat-${i}`} className={`${compact ? 'py-0.5' : 'py-1'} border-b border-border/30 last:border-b-0`}>
                  <div className={`flex justify-between ${compact ? 'text-[11px] leading-snug' : 'text-xs'} gap-2`}>
                    <div className="flex items-center gap-1.5 flex-1 min-w-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-400 inline-block shrink-0" />
                      <span className="truncate font-medium">{it.name}</span>
                      {it.qty && (
                        <span className="text-muted-foreground shrink-0">
                          {it.qty}{it.unit ? ` ${it.unit}` : ''}{it.rate ? ` × ${formatCurrency(it.rate)}${unitSuffix}` : ''}
                        </span>
                      )}
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <span className="font-semibold">{formatCurrency(itemSelling)}</span>
                      <span className={`text-blue-500 ml-1 ${compact ? 'text-[10px]' : 'text-[11px]'}`}>Material</span>
                    </div>
                  </div>
                  <div className={`pl-3 ${compact ? 'mt-0.5 text-[10px] gap-x-2' : 'mt-1 text-[11px] gap-x-3'} flex flex-wrap items-center justify-between gap-y-0.5 text-muted-foreground tabular-nums`}>
                    {hasCustomCost ? (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>
                          Customer Rate: <strong className="text-foreground">{formatCurrency(matCalc.sellingRate)}{unitSuffix}</strong>
                        </span>
                        <span>·</span>
                        <span>
                          My Cost Rate: <strong className="text-amber-600 dark:text-amber-400">{formatCurrency(matCalc.costRate)}{unitSuffix}</strong>
                        </span>
                        <span>·</span>
                        <span>
                          Actual Cost: <strong className="text-amber-600 dark:text-amber-400">{formatCurrency(matCalc.actualCost)}</strong>
                        </span>
                        <span>·</span>
                        <span>
                          My Margin:{' '}
                          <strong className={isLoss ? 'text-red-500' : 'text-green-600 dark:text-green-400'}>
                            {formatCurrency(matCalc.marginPerUnit)}{unitSuffix}{isLoss ? ' (Loss)' : ''}
                          </strong>
                        </span>
                      </div>
                    ) : (
                      <span>No cost rate entered (default 100% margin)</span>
                    )}
                    <span className={itemMargin >= 0 ? 'text-blue-600 dark:text-blue-400 font-semibold' : 'text-red-500 font-semibold'}>
                      Material Margin: {formatCurrency(itemMargin)}
                      {hasCustomCost && matCalc.marginPct !== null ? ` (${matCalc.marginPct}%)` : itemSelling > 0 ? ' (100%)' : ''}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        <div className={`grid grid-cols-1 sm:grid-cols-3 ${compact ? 'gap-1.5 pt-1.5 text-[11px] leading-tight' : 'gap-2 pt-2 text-xs'} border-t border-blue-500/20 tabular-nums`}>
          <div>
            <p className={compact ? 'text-[10px] text-muted-foreground' : 'text-muted-foreground'}>Total Material Selling</p>
            <p className="font-semibold">{formatCurrency(materialSellingTotal)}</p>
          </div>
          <div>
            <p className={compact ? 'text-[10px] text-muted-foreground' : 'text-muted-foreground'}>Actual Material Cost</p>
            <p className={`font-semibold ${materialActualCost > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'}`}>
              {formatCurrency(materialActualCost)}
            </p>
          </div>
          <div>
            <p className={compact ? 'text-[10px] text-muted-foreground' : 'text-muted-foreground'}>Material / Pipe Share (Margin)</p>
            <p className={`font-bold ${materialPipeShare >= 0 ? 'text-blue-600 dark:text-blue-400' : 'text-red-500'}`}>
              {formatCurrency(materialPipeShare)}
              {materialPipeMarginPct !== null ? ` (${materialPipeMarginPct}%)` : ''}
            </p>
          </div>
        </div>
      </div>

      {/* SECTION 3: FINAL ACCOUNTING RECONCILIATION BAR */}
      <div className={`flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 ${compact ? 'text-[11px] pt-1.5' : 'text-xs pt-2'} font-bold border-t tabular-nums`}>
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span className={coShareAfterCost >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}>
            Co. Share After Cost: {formatCurrency(coShareAfterCost)}
          </span>
          <span className={`font-normal ${compact ? 'text-[10px]' : 'text-[11px]'} text-muted-foreground`}>
            (= Only Comm {formatCurrency(onlyCommission)} + Mat/Pipe {formatCurrency(materialPipeShare)}
            {totalActualCost > 0 ? ` · Gross ${formatCurrency(grossCoShare)} − Cost ${formatCurrency(totalActualCost)}` : ''})
          </span>
        </div>
        <span className="text-orange-500">
          Owner Share (90% Service): {formatCurrency(invoice.vehicleOwnerShare)}
        </span>
      </div>
    </div>
  )
}

// ── Owner Payment Dialog ──────────────────────────────────────────────────────
function OwnerPaymentDialog({ vehicleId, remainingPayable, onClose, onSuccess }) {
  const [amount, setAmount] = useState(remainingPayable > 0 ? remainingPayable.toFixed(2) : '')
  const [date,   setDate]   = useState(todayISO())
  const [mode,   setMode]   = useState('cash')
  const [notes,  setNotes]  = useState('')
  const [saving, setSaving] = useState(false)

  async function handleSave() {
    if (!amount || isNaN(Number(amount)) || Number(amount) <= 0) { toast.error('Enter a valid amount'); return }
    setSaving(true)
    try {
      const { error } = await vehicleAccountingApi.createOwnerPayment({
        vehicle_id: vehicleId, amount: Number(amount),
        payment_date: date, payment_mode: mode, notes: notes || null,
      })
      if (error) throw error
      onSuccess()
    } catch (e) { toast.error(e.message || 'Failed') } finally { setSaving(false) }
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><IndianRupee className="h-5 w-5" />Record Owner Payment</DialogTitle></DialogHeader>
        <div className="space-y-4 py-2">
          <div className="p-3 bg-orange-500/10 rounded-lg text-sm flex justify-between">
            <span className="text-muted-foreground">Remaining Payable</span>
            <span className="font-bold text-orange-500">{formatCurrency(remainingPayable)}</span>
          </div>
          <div className="space-y-1">
            <Label>Amount (₹) *</Label>
            <div className="relative"><span className="absolute left-3 top-2.5 text-muted-foreground">₹</span>
              <Input type="number" className="pl-7" value={amount} onChange={e => setAmount(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1"><Label>Payment Date</Label><Input type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
          <div className="space-y-1">
            <Label>Payment Mode</Label>
            <select className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm" value={mode} onChange={e => setMode(e.target.value)}>
              {['cash','upi','bank_transfer','cheque','other'].map(m => <option key={m} value={m}>{m.replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase())}</option>)}
            </select>
          </div>
          <div className="space-y-1"><Label>Notes (optional)</Label><Input value={notes} onChange={e => setNotes(e.target.value)} placeholder="Payment notes…" /></div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={handleSave} disabled={saving} className="bg-green-600 hover:bg-green-700">{saving ? 'Saving…' : 'Record Payment'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function VehicleAccountingTab({ vehicleId, vehicleName, vehicleReg = '', fuelEntries = [], expenses = [], onSummaryChange }) {
  const qc = useQueryClient()
  const [preset, setPreset]       = useState('all')
  const [customFrom, setCustomFrom] = useState(startOfMonth())
  const [customTo,   setCustomTo]   = useState(todayISO())
  const [expanded,   setExpanded]   = useState(null)
  const [expandedFull, setExpandedFull] = useState(null)
  const [showPayment, setShowPayment] = useState(false)
  const [showDetails, setShowDetails] = useState(false)
  const [fullSortOrder, setFullSortOrder] = useState('asc') // Traditional accounting default: Oldest First ↑

  const { from, to } = useMemo(() => {
    const today = todayISO()
    if (preset === 'today') return { from: today, to: today }
    if (preset === 'week')  return { from: startOfWeekLocalISO(), to: today }
    if (preset === 'month') return { from: startOfMonth(), to: today }
    if (preset === 'all')   return { from: null, to: null }
    return { from: customFrom, to: customTo }
  }, [preset, customFrom, customTo])

  const periodLabel = useMemo(() => {
    if (preset === 'today') return `Today (${formatDate(todayISO())})`
    if (preset === 'week')  return `This Week (${formatDate(from)} – ${formatDate(to)})`
    if (preset === 'month') return `This Month (${formatDate(from)} – ${formatDate(to)})`
    if (preset === 'custom') return `${from ? formatDate(from) : 'Start'} – ${to ? formatDate(to) : 'Today'}`
    return 'All Time'
  }, [preset, from, to])

  const { data: invoices = [], isLoading } = useQuery({
    queryKey: ['vehicle-accounting', vehicleId, from, to],
    queryFn: () => vehicleAccountingApi.getInvoicesByVehicle(vehicleId, { from, to }).then(r => r.data || []),
  })

  // Shared cached all-time invoices query (already fetched by VehicleDetailPage) for exact Opening Balance
  const { data: allTimeInvoices = [] } = useQuery({
    queryKey: ['vehicle-accounting', vehicleId, null, null],
    queryFn: () => vehicleAccountingApi.getInvoicesByVehicle(vehicleId, { from: null, to: null }).then(r => r.data || []),
  })

  const { data: ownerPayments = [] } = useQuery({
    queryKey: ['vehicle-owner-payments', vehicleId],
    queryFn: () => vehicleAccountingApi.getOwnerPayments(vehicleId).then(r => r.data || []),
  })

  // Date-filter expenses
  const filtFuel = useMemo(() => fuelEntries.filter(f => (!from || f.entry_date >= from) && (!to || f.entry_date <= to)), [fuelEntries, from, to])
  const filtExp  = useMemo(() => expenses.filter(e   => !isIncomeMarkerExpense(e.description) && (!from || e.expense_date >= from) && (!to || e.expense_date <= to)), [expenses, from, to])

  // Aggregate summary (uses canonical Only Commission + Material / Pipe Share = Co. Share After Cost)
  const summary = useMemo(() => {
    let totalInv=0, totalSvcAmt=0, totalSvcComm=0, totalPipeAmt=0, totalPipeShare=0
    let totalCoShare=0, totalGrossCoShare=0, totalOwner=0
    let totalMatSelling=0, totalMatCost=0, totalMatProfit=0, totalActualCost=0, hasCustomMaterialCosts=false
    for (const inv of invoices) {
      totalInv          += Number(inv.final_amount       || 0)
      totalSvcAmt       += Number(inv.serviceAmt         || 0)
      totalSvcComm      += Number(inv.onlyCommission ?? inv.serviceCommission ?? 0)
      totalPipeAmt      += Number(inv.materialSellingTotal ?? inv.pipeAmt ?? 0)
      totalPipeShare    += Number(inv.materialPipeShare ?? inv.pipeShare ?? 0)
      totalGrossCoShare += Number(inv.grossCompanyShare  ?? inv.totalCompanyShare ?? 0)
      totalCoShare      += getCompanyShareAfterCost(inv)
      totalOwner        += Number(inv.vehicleOwnerShare  || 0)
      totalActualCost   += Number(inv.totalActualCost ?? inv.actualMaterialCost ?? 0)
      totalMatSelling   += Number(inv.materialSellingTotal ?? inv.pipeAmt ?? 0)
      totalMatCost      += Number(inv.materialActualCost || 0)
      totalMatProfit    += Number(inv.materialPipeShare ?? inv.pipeShare ?? 0)
      if (inv.hasCustomMaterialCosts || Number(inv.totalActualCost || 0) > 0) {
        hasCustomMaterialCosts = true
      }
    }
    totalSvcComm       = Number(totalSvcComm.toFixed(2))
    totalPipeAmt       = Number(totalPipeAmt.toFixed(2))
    totalPipeShare     = Number(totalPipeShare.toFixed(2))
    totalCoShare       = Number(totalCoShare.toFixed(2))
    totalGrossCoShare  = Number(totalGrossCoShare.toFixed(2))
    totalOwner         = Number(totalOwner.toFixed(2))
    totalActualCost    = Number(totalActualCost.toFixed(2))
    const totalFuel    = filtFuel.reduce((s,f) => s+Number(f.total_amount||0),0)
    const totalOthExp  = filtExp.reduce((s,e) => s+Number(e.amount||0),0)
    const totalVehExp  = totalFuel + totalOthExp
    const netProfit    = Number((totalInv - totalVehExp).toFixed(2))
    const ownerPaid    = ownerPayments.reduce((s,p) => s+Number(p.amount||0),0)
    const remaining    = Math.max(0, totalOwner - ownerPaid)
    const matMarginPct = totalMatSelling > 0
      ? Number(((totalMatProfit / totalMatSelling) * 100).toFixed(2))
      : null
    return {
      jobCount: invoices.length, totalInv, totalSvcAmt, totalSvcComm, totalPipeAmt, totalPipeShare,
      totalCoShare, totalGrossCoShare, totalOwner, totalFuel, totalOthExp, totalVehExp, netProfit, ownerPaid, remaining,
      hasCustomMaterialCosts,
      totalActualCost,
      totalMatSelling: Number(totalMatSelling.toFixed(2)),
      totalMatCost:    Number(totalMatCost.toFixed(2)),
      totalMatProfit:  Number(totalMatProfit.toFixed(2)),
      matMarginPct,
    }
  }, [invoices, filtFuel, filtExp, ownerPayments])

  // Consolidated Traditional Full Accounting (Jobs + Fuel + Vehicle Owner Cash Payments)
  const fullAccounting = useMemo(() => {
    const sourceInvoices = (from || to) && allTimeInvoices.length > 0 ? allTimeInvoices : invoices
    return buildVehicleFullAccounting(sourceInvoices, fuelEntries, ownerPayments, {
      from,
      to,
      sortOrder: fullSortOrder,
    })
  }, [allTimeInvoices, invoices, fuelEntries, ownerPayments, from, to, fullSortOrder])

  // Sync active filtered accounting summary with the top summary cards
  useEffect(() => {
    onSummaryChange?.({
      jobCount: summary.jobCount,
      totalInv: summary.totalInv,
      totalFuel: summary.totalFuel,
      totalCoShare: summary.totalCoShare,
      from,
      to,
    })
  }, [summary.jobCount, summary.totalInv, summary.totalFuel, summary.totalCoShare, from, to, onSummaryChange])

  return (
    <div className="space-y-4 pb-16">
      {/* Collapsible Accounting Details Control (collapsed by default) */}
      <div className="rounded-lg border bg-card/60 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold leading-tight">Accounting Details</p>
            <p className="text-xs text-muted-foreground mt-0.5">View complete financial breakdown.</p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-expanded={showDetails}
            onClick={() => setShowDetails(v => !v)}
            className="gap-1.5 shrink-0"
          >
            {showDetails ? <Minus className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {showDetails ? 'Hide Details' : 'More Details'}
          </Button>
        </div>

        {showDetails && (
          <div className="space-y-4 mt-4 pt-4 border-t transition-all duration-200">
            {/* Existing Detailed KPI Cards (hidden by default) */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <SCard label="Total Jobs"              value={summary.jobCount}                       />
              <SCard label="Invoice Revenue"         value={formatCurrency(summary.totalInv)}       color="blue" />
              <SCard label="Only Commission"         value={formatCurrency(summary.totalSvcComm)}   color={summary.totalSvcComm>=0?'green':'red'} />
              <SCard label="Material / Pipe Share"   value={formatCurrency(summary.totalPipeShare)} color={summary.totalPipeShare>=0?'blue':'red'} />
              <SCard label="Co. Share After Cost"    value={formatCurrency(summary.totalCoShare)}   color={summary.totalCoShare>=0?'green':'red'} big />
              <SCard label="Vehicle Owner Share"     value={formatCurrency(summary.totalOwner)}     color="orange" big />
              <SCard label="Total Vehicle Expenses"  value={formatCurrency(summary.totalVehExp)}    color="red" />
              <SCard label="Net Vehicle Profit"      value={formatCurrency(summary.netProfit)}      color={summary.netProfit>=0?'green':'red'} big />
            </div>

            {/* Existing Owner Payment Summary / Settlement Bar (visible only when expanded) */}
            <Card className="border-primary/20 bg-muted/10">
              <CardContent className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap gap-6">
                    <div><p className="text-xs text-muted-foreground">Owner Share</p><p className="font-bold text-orange-500">{formatCurrency(summary.totalOwner)}</p></div>
                    <div><p className="text-xs text-muted-foreground">Already Paid</p><p className="font-bold text-green-500">{formatCurrency(summary.ownerPaid)}</p></div>
                    <div>
                      <p className="text-xs text-muted-foreground">Remaining</p>
                      <p className={`font-bold ${summary.remaining>0?'text-red-500':'text-green-500'}`}>{formatCurrency(summary.remaining)}</p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={()=>window.print()} className="gap-1.5"><Printer className="h-4 w-4"/>Print</Button>
                    <Button size="sm" onClick={()=>setShowPayment(true)} className="gap-1.5"><Plus className="h-4 w-4"/>Record Payment</Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </div>

      {/* Date Presets (always visible outside collapsible section) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2 items-center">
          {[['today','Today'],['week','This Week'],['month','This Month'],['all','All Time'],['custom','Custom']].map(([v,l]) => (
            <Button key={v} size="sm" variant={preset===v?'default':'outline'} onClick={()=>setPreset(v)}>{l}</Button>
          ))}
          {preset==='custom' && (
            <div className="flex gap-2 items-center flex-wrap">
              <Input type="date" className="w-32 h-8 text-xs" value={customFrom} onChange={e=>setCustomFrom(e.target.value)} />
              <span className="text-xs text-muted-foreground">to</span>
              <Input type="date" className="w-32 h-8 text-xs" value={customTo} onChange={e=>setCustomTo(e.target.value)} />
            </div>
          )}
        </div>
        {!showDetails && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={()=>window.print()} className="gap-1.5"><Printer className="h-4 w-4"/>Print</Button>
            <Button size="sm" onClick={()=>setShowPayment(true)} className="gap-1.5"><Plus className="h-4 w-4"/>Record Payment</Button>
          </div>
        )}
      </div>

      {/* Sub-tabs */}
      <Tabs defaultValue="jobs">
        <TabsList className="flex-wrap h-auto gap-1 max-w-full">
          <TabsTrigger value="jobs">Job Accounting ({invoices.length})</TabsTrigger>
          <TabsTrigger value="full">Full Accounting ({fullAccounting.rows.length})</TabsTrigger>
          <TabsTrigger value="settlement">Settlement</TabsTrigger>
          <TabsTrigger value="expenses">Expenses</TabsTrigger>
        </TabsList>

        {/* JOB ACCOUNTING */}
        <TabsContent value="jobs" className="mt-4 space-y-3">
          {/* Job Accounting Independent Export Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
              <span className="font-semibold text-foreground">Job Accounting</span>
              <span>Jobs: <strong className="text-foreground">{summary.jobCount}</strong></span>
              <span>Total: <strong className="text-foreground">{formatCurrency(summary.totalInv)}</strong></span>
              <span>Only Commission: <strong className={summary.totalSvcComm >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}>{formatCurrency(summary.totalSvcComm)}</strong></span>
              <span>Material / Pipe Share: <strong className={summary.totalPipeShare >= 0 ? 'text-blue-500' : 'text-red-500'}>{formatCurrency(summary.totalPipeShare)}</strong></span>
              <span>Co. Share After Cost: <strong className={summary.totalCoShare >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}>{formatCurrency(summary.totalCoShare)}</strong></span>
              <span>Owner Share: <strong className="text-orange-400">{formatCurrency(summary.totalOwner)}</strong></span>
              {summary.totalActualCost > 0 && (
                <span>Total Cost: <strong className="text-amber-600 dark:text-amber-400">{formatCurrency(summary.totalActualCost)}</strong></span>
              )}
            </div>
            <AccountingExportMenu
              reportType="job"
              disabled={isLoading || invoices.length === 0}
              buttonClassName="h-7 px-2.5 text-xs"
              onExportExcel={() => downloadJobAccountingExcel({
                invoices,
                summary,
                meta: { vehicleName, vehicleReg, periodLabel },
              })}
              onExportCSV={() => downloadJobAccountingCSV({
                invoices,
                summary,
                meta: { vehicleName, vehicleReg, periodLabel },
              })}
              onGeneratePDF={() => generateJobAccountingPDF({
                invoices,
                summary,
                meta: { vehicleName, vehicleReg, periodLabel },
              })}
              onGenerateAccountPDF={() => generateJobAccountPDF({
                invoices,
                summary,
                meta: { vehicleName, vehicleReg, periodLabel },
              })}
              shareMeta={{
                reportTitle: 'JOB ACCOUNTING REPORT',
                accountReportTitle: 'JOB ACCOUNTING — ACCOUNT REPORT',
                vehicleName,
                vehicleReg,
                periodLabel,
                summaryLines: [
                  `कुल कार्य: ${summary.jobCount}`,
                  `कुल कार्य राशि: ${formatCurrency(summary.totalInv)}`,
                  `केवल कमीशन: ${formatCurrency(summary.totalSvcComm)}`,
                  `मटेरियल / पाइप हिस्सा: ${formatCurrency(summary.totalPipeShare)}`,
                  `कंपनी हिस्सा (लागत बाद): ${formatCurrency(summary.totalCoShare)}`,
                  `वाहन मालिक हिस्सा: ${formatCurrency(summary.totalOwner)}`,
                ],
              }}
            />
          </div>

          {isLoading && <p className="text-center py-8 text-muted-foreground">Loading…</p>}
          {!isLoading && invoices.length === 0 && (
            <p className="text-center py-8 text-muted-foreground">No invoiced jobs found for this period.</p>
          )}
          {!isLoading && invoices.length > 0 && (
            <>
              {/* Desktop table with sticky header */}
              <div className="hidden md:block rounded-lg border overflow-auto max-h-[72vh] bg-card">
                <table className="w-full text-xs xl:text-[13px] border-collapse">
                  <thead className="sticky top-0 z-20 bg-muted/95 backdrop-blur-sm shadow-[0_1px_0_0_hsl(var(--border))]">
                    <tr>
                      <th className="text-center px-1.5 py-2.5 font-medium w-8 whitespace-nowrap">S.No.</th>
                      <th className="text-left px-1.5 xl:px-2 py-2.5 font-medium whitespace-nowrap">Date</th>
                      <th className="text-left px-1.5 xl:px-2 py-2.5 font-medium">Customer</th>
                      <th className="text-left px-1.5 xl:px-2 py-2.5 font-medium">Village</th>
                      <th className="text-left px-1.5 xl:px-2 py-2.5 font-medium whitespace-nowrap">Invoice</th>
                      <th className="text-left px-1.5 xl:px-2 py-2.5 font-medium whitespace-nowrap">Depth × Rate</th>
                      <th className="text-right px-1.5 xl:px-2 py-2.5 font-medium whitespace-nowrap">Total</th>
                      <th className="text-right px-1.5 xl:px-2 py-2.5 font-medium text-green-500 whitespace-nowrap">Only Commission</th>
                      <th className="text-right px-1.5 xl:px-2 py-2.5 font-medium text-blue-400 whitespace-nowrap">Material / Pipe Share</th>
                      <th className="text-right px-1.5 xl:px-2 py-2.5 font-medium text-green-600 dark:text-green-400 whitespace-nowrap">Co. Share After Cost</th>
                      <th className="text-right px-1.5 xl:px-2 py-2.5 font-medium text-orange-400 whitespace-nowrap">Owner Share</th>
                      <th className="px-1 py-2.5 w-6"></th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {invoices.map((inv, idx) => {
                      const invOnlyComm = Number(inv.onlyCommission ?? inv.serviceCommission ?? 0)
                      const invMatPipe  = Number(inv.materialPipeShare ?? inv.pipeShare ?? 0)
                      const invCoShareAfterCost = getCompanyShareAfterCost(inv)
                      return (
                      <React.Fragment key={inv.id}>
                        <tr className="border-t hover:bg-muted/30 cursor-pointer transition-colors"
                            onClick={()=>setExpanded(expanded===inv.id?null:inv.id)}>
                          <td className="px-1.5 py-2 text-center text-muted-foreground">{idx + 1}</td>
                          <td className="px-1.5 xl:px-2 py-2 text-muted-foreground whitespace-nowrap">{formatDate(inv.invoice_date)}</td>
                          <td className="px-1.5 xl:px-2 py-2 font-medium break-words max-w-[130px] leading-snug">{inv.customers?.name}</td>
                          <td className="px-1.5 xl:px-2 py-2 text-muted-foreground break-words max-w-[100px] leading-snug">{inv.customers?.village}</td>
                          <td className="px-1.5 xl:px-2 py-2 whitespace-nowrap"><Badge variant="outline" className="text-[11px] px-1.5 py-0 font-mono">{inv.invoice_number||'—'}</Badge></td>
                          <td className="px-1.5 xl:px-2 py-2 max-w-[155px]"><DepthRateCell info={extractJobDepthRate(inv)} /></td>
                          <td className="px-1.5 xl:px-2 py-2 text-right font-semibold whitespace-nowrap">{formatCurrency(inv.final_amount)}</td>
                          <td className={`px-1.5 xl:px-2 py-2 text-right whitespace-nowrap ${invOnlyComm >= 0 ? 'text-green-500' : 'text-red-500'}`}>{formatCurrency(invOnlyComm)}</td>
                          <td className={`px-1.5 xl:px-2 py-2 text-right whitespace-nowrap ${invMatPipe >= 0 ? 'text-blue-400' : 'text-red-500'}`}>{formatCurrency(invMatPipe)}</td>
                          <td className={`px-1.5 xl:px-2 py-2 text-right font-bold whitespace-nowrap ${invCoShareAfterCost >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>{formatCurrency(invCoShareAfterCost)}</td>
                          <td className="px-1.5 xl:px-2 py-2 text-right font-bold text-orange-400 whitespace-nowrap">{formatCurrency(inv.vehicleOwnerShare)}</td>
                          <td className="px-1 py-2 text-center">{expanded===inv.id?<ChevronDown className="h-3.5 w-3.5 inline"/>:<ChevronRight className="h-3.5 w-3.5 inline"/>}</td>
                        </tr>
                        {expanded===inv.id && (
                          <tr><td colSpan={12} className="p-0"><InvoiceBreakdown invoice={inv}/></td></tr>
                        )}
                      </React.Fragment>
                      )
                    })}
                    <tr className="border-t bg-muted/60 font-bold text-xs xl:text-[13px]">
                      <td colSpan={6} className="px-2 py-2.5 text-right">Total</td>
                      <td className="px-1.5 xl:px-2 py-2.5 text-right whitespace-nowrap">{formatCurrency(summary.totalInv)}</td>
                      <td className={`px-1.5 xl:px-2 py-2.5 text-right whitespace-nowrap ${summary.totalSvcComm >= 0 ? 'text-green-500' : 'text-red-500'}`}>{formatCurrency(summary.totalSvcComm)}</td>
                      <td className={`px-1.5 xl:px-2 py-2.5 text-right whitespace-nowrap ${summary.totalPipeShare >= 0 ? 'text-blue-400' : 'text-red-500'}`}>{formatCurrency(summary.totalPipeShare)}</td>
                      <td className={`px-1.5 xl:px-2 py-2.5 text-right whitespace-nowrap ${summary.totalCoShare >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>{formatCurrency(summary.totalCoShare)}</td>
                      <td className="px-1.5 xl:px-2 py-2.5 text-right text-orange-400 whitespace-nowrap">{formatCurrency(summary.totalOwner)}</td>
                      <td className="px-1"></td>
                    </tr>
                  </tbody>
                </table>
              </div>
              {/* Mobile cards */}
              <div className="md:hidden space-y-3">
                {invoices.map((inv, idx) => {
                  const dr = formatDepthRateDisplay(extractJobDepthRate(inv))
                  return (
                    <Card key={inv.id} className="cursor-pointer" onClick={()=>setExpanded(expanded===inv.id?null:inv.id)}>
                      <CardContent className="p-4 space-y-2">
                        <div className="flex justify-between items-start gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold flex items-center gap-1.5">
                              <span className="text-xs font-mono text-muted-foreground">#{idx + 1}</span>
                              <span className="truncate">{inv.customers?.name}</span>
                            </p>
                            <p className="text-xs text-muted-foreground">{inv.customers?.village} · {formatDate(inv.invoice_date)}</p>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              <Badge variant="outline" className="text-xs">{inv.invoice_number||'—'}</Badge>
                              <span className="text-xs text-muted-foreground">
                                {dr.isNA ? 'Depth × Rate: N/A' : `${dr.primary}${dr.secondary ? ` (${dr.secondary})` : ''}`}
                              </span>
                            </div>
                          </div>
                          <p className="font-bold shrink-0">{formatCurrency(inv.final_amount)}</p>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t tabular-nums">
                          <div>
                            <p className="text-muted-foreground">Only Commission</p>
                            <p className={`font-semibold ${Number(inv.onlyCommission ?? inv.serviceCommission ?? 0) >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                              {formatCurrency(inv.onlyCommission ?? inv.serviceCommission)}
                            </p>
                          </div>
                          <div>
                            <p className="text-muted-foreground">Material / Pipe Share</p>
                            <p className={`font-semibold ${Number(inv.materialPipeShare ?? inv.pipeShare ?? 0) >= 0 ? 'text-blue-400' : 'text-red-500'}`}>
                              {formatCurrency(inv.materialPipeShare ?? inv.pipeShare)}
                            </p>
                          </div>
                          <div>
                            <p className="text-muted-foreground">Co. Share After Cost</p>
                            <p className={`font-semibold ${getCompanyShareAfterCost(inv) >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                              {formatCurrency(getCompanyShareAfterCost(inv))}
                            </p>
                          </div>
                          <div><p className="text-muted-foreground">Owner Share</p><p className="font-semibold text-orange-400">{formatCurrency(inv.vehicleOwnerShare)}</p></div>
                        </div>
                        {expanded===inv.id && <InvoiceBreakdown invoice={inv}/>}
                      </CardContent>
                    </Card>
                  )
                })}
              </div>
            </>
          )}
        </TabsContent>

        {/* FULL ACCOUNTING — Traditional Columnar Ledger (Jobs + Fuel + Cash / Owner Payments) */}
        <TabsContent value="full" className="mt-4 space-y-4">
          {/* Minimal Financial Summary Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <Card>
              <CardContent className="p-3">
                <p className="text-xs text-muted-foreground leading-tight mb-1">Total Job Revenue</p>
                <p className="text-base font-bold text-blue-500">{formatCurrency(fullAccounting.totals.totalJobRevenue)}</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Owner Share: {formatCurrency(fullAccounting.totals.totalOwnerShare)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3">
                <p className="text-xs text-muted-foreground leading-tight mb-1">Co. Share After Cost</p>
                <p className={`text-base font-bold ${fullAccounting.totals.totalCompanyShare >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>{formatCurrency(fullAccounting.totals.totalCompanyShare)}</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Only Comm {formatCurrency(fullAccounting.totals.totalServiceComm)} + Mat/Pipe {formatCurrency(fullAccounting.totals.totalPipeShare)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3">
                <p className="text-xs text-muted-foreground leading-tight mb-1">Total Fuel Expense</p>
                <p className="text-base font-bold text-red-500">{formatCurrency(fullAccounting.totals.totalFuel)}</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {fullAccounting.totals.fuelEntryCount} {fullAccounting.totals.fuelEntryCount === 1 ? 'entry' : 'entries'}
                  {fullAccounting.totals.totalLitres > 0 ? ` · ${fullAccounting.totals.totalLitres} L` : ''}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3">
                <p className="text-xs text-muted-foreground leading-tight mb-1">Total Cash / Owner Payments</p>
                <p className="text-base font-bold text-purple-600 dark:text-purple-400">{formatCurrency(fullAccounting.totals.totalCashPayments)}</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {fullAccounting.totals.cashPaymentCount} {fullAccounting.totals.cashPaymentCount === 1 ? 'payment' : 'payments'} · Rem: {formatCurrency(summary.remaining)}
                </p>
              </CardContent>
            </Card>
            <Card className="col-span-2 sm:col-span-1">
              <CardContent className="p-3">
                <p className="text-xs text-muted-foreground leading-tight mb-1">
                  {fullAccounting.hasOpeningBalance ? 'Closing Balance' : 'Net Profit / Remaining'}
                </p>
                <p className={`text-base font-bold ${fullAccounting.closingBalance >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                  {formatCurrency(fullAccounting.closingBalance)}
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {fullAccounting.hasOpeningBalance
                    ? `B/F ${formatCurrency(fullAccounting.openingBalance)} · Period ${formatCurrency(fullAccounting.totals.netProfit)}`
                    : 'Total Job Revenue − Fuel & Cash'}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Compact Fuel Accounting Summary + Traditional Sort Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
              <span className="font-semibold text-foreground inline-flex items-center gap-1.5">
                <Fuel className="h-3.5 w-3.5 text-orange-500" />
                Fuel Accounting:
              </span>
              <span>
                Diesel: <strong className="text-foreground">{fullAccounting.totals.dieselLitres} L</strong>
              </span>
              <span>
                Petrol: <strong className="text-foreground">{fullAccounting.totals.petrolLitres} L</strong>
              </span>
              {fullAccounting.totals.unspecifiedLitres > 0 && (
                <span>
                  Untagged: <strong className="text-foreground">{fullAccounting.totals.unspecifiedLitres} L</strong>
                </span>
              )}
              <span>
                Entries: <strong className="text-foreground">{fullAccounting.totals.fuelEntryCount}</strong>
              </span>
              <span>
                Total: <strong className="text-red-500">{formatCurrency(fullAccounting.totals.totalFuel)}</strong>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center gap-1" role="group" aria-label="Sort accounting entries">
                <Button
                  type="button"
                  size="sm"
                  variant={fullSortOrder === 'asc' ? 'default' : 'outline'}
                  onClick={() => setFullSortOrder('asc')}
                  className="h-7 px-2.5 text-xs gap-1"
                  aria-pressed={fullSortOrder === 'asc'}
                >
                  Oldest First
                  <ArrowUp className="h-3 w-3" />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={fullSortOrder === 'desc' ? 'default' : 'outline'}
                  onClick={() => setFullSortOrder('desc')}
                  className="h-7 px-2.5 text-xs gap-1"
                  aria-pressed={fullSortOrder === 'desc'}
                >
                  Newest First
                  <ArrowDown className="h-3 w-3" />
                </Button>
              </div>
              <AccountingExportMenu
                reportType="full"
                disabled={isLoading || (fullAccounting.rows.length === 0 && !fullAccounting.hasOpeningBalance)}
                buttonClassName="h-7 px-2.5 text-xs"
                onExportExcel={() => downloadFullAccountingExcel({
                  fullAccounting,
                  meta: { vehicleName, vehicleReg, periodLabel, from, sortOrder: fullSortOrder },
                })}
                onExportCSV={() => downloadFullAccountingCSV({
                  fullAccounting,
                  meta: { vehicleName, vehicleReg, periodLabel, from, sortOrder: fullSortOrder },
                })}
                onGeneratePDF={() => generateFullAccountingPDF({
                  fullAccounting,
                  meta: { vehicleName, vehicleReg, periodLabel, from, sortOrder: fullSortOrder },
                })}
                onGenerateAccountPDF={() => generateFullAccountPDF({
                  fullAccounting,
                  meta: { vehicleName, vehicleReg, periodLabel, from, sortOrder: fullSortOrder },
                })}
                shareMeta={{
                  reportTitle: 'FULL ACCOUNTING REPORT',
                  accountReportTitle: 'FULL ACCOUNTING — ACCOUNT REPORT',
                  vehicleName,
                  vehicleReg,
                  periodLabel,
                  summaryLines: [
                    `कुल कार्य आय: ${formatCurrency(fullAccounting.totals.totalJobRevenue)}`,
                    `कंपनी हिस्सा (लागत बाद): ${formatCurrency(fullAccounting.totals.totalCompanyShare)}`,
                    `वाहन मालिक हिस्सा: ${formatCurrency(fullAccounting.totals.totalOwnerShare)}`,
                    `कुल ईंधन खर्च: ${formatCurrency(fullAccounting.totals.totalFuel)} (${fullAccounting.totals.totalLitres} L)`,
                    `कुल नकद / मालिक भुगतान (Cash): ${formatCurrency(fullAccounting.totals.totalCashPayments)} (${fullAccounting.totals.cashPaymentCount})`,
                    `${fullAccounting.hasOpeningBalance ? 'अंतिम शेष राशि' : 'शुद्ध लाभ / शेष'}: ${formatCurrency(fullAccounting.closingBalance)}`,
                  ],
                }}
              />
            </div>
          </div>

          {isLoading ? (
            <p className="text-center py-8 text-muted-foreground">Loading…</p>
          ) : fullAccounting.rows.length === 0 && !fullAccounting.hasOpeningBalance ? (
            <p className="text-center py-8 text-muted-foreground">No accounting transactions found for this period.</p>
          ) : (
            <div className="rounded-lg border overflow-auto max-h-[72vh] bg-card">
              <table className="w-full text-[11px] xl:text-xs min-w-[920px] lg:min-w-0 border-collapse">
                <thead className="sticky top-0 z-20 bg-muted/95 backdrop-blur-sm shadow-[0_1px_0_0_hsl(var(--border))]">
                  <tr>
                    <th className="text-center px-1 xl:px-1.5 py-2 font-medium whitespace-nowrap w-7">S.No.</th>
                    <th className="text-left px-1 xl:px-1.5 py-2 font-medium whitespace-nowrap">Date</th>
                    <th className="text-left px-1 xl:px-1.5 py-2 font-medium">Particulars</th>
                    <th className="text-left px-1 xl:px-1.5 py-2 font-medium">Customer / Village</th>
                    <th className="text-left px-1 xl:px-1.5 py-2 font-medium whitespace-nowrap">Invoice / Ref</th>
                    <th className="text-left px-1 xl:px-1.5 py-2 font-medium whitespace-nowrap">Depth × Rate</th>
                    <th className="text-right px-1 xl:px-1.5 py-2 font-medium whitespace-nowrap">Job Amt</th>
                    <th className="text-right px-1 xl:px-1.5 py-2 font-medium text-green-500 whitespace-nowrap">Only Commission</th>
                    <th className="text-right px-1 xl:px-1.5 py-2 font-medium text-blue-400 whitespace-nowrap">Material / Pipe Share</th>
                    <th className="text-right px-1 xl:px-1.5 py-2 font-medium text-green-600 dark:text-green-400 whitespace-nowrap">Co. Share After Cost</th>
                    <th className="text-right px-1 xl:px-1.5 py-2 font-medium text-orange-400 whitespace-nowrap">Owner Share</th>
                    <th className="text-right px-1 xl:px-1.5 py-2 font-medium text-red-500 whitespace-nowrap">Fuel Exp.</th>
                    <th className="text-right px-1 xl:px-1.5 py-2 font-medium text-purple-600 dark:text-purple-400 whitespace-nowrap">Cash</th>
                    <th className="text-right px-1 xl:px-1.5 py-2 font-medium whitespace-nowrap">Balance</th>
                    <th className="px-1 py-2 w-6"></th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {/* Opening Balance (B/F) at top when Oldest First ↑ */}
                  {fullAccounting.hasOpeningBalance && fullSortOrder === 'asc' && (
                    <tr className="border-t bg-muted/30 text-[11px] xl:text-xs">
                      <td className="px-1 xl:px-1.5 py-2 text-center text-muted-foreground">—</td>
                      <td className="px-1 xl:px-1.5 py-2 text-muted-foreground whitespace-nowrap">{from ? formatDate(from) : '—'}</td>
                      <td className="px-1 xl:px-1.5 py-2 font-semibold text-muted-foreground" colSpan={11}>
                        Opening Balance (B/F from prior period)
                      </td>
                      <td className={`px-1 xl:px-1.5 py-2 text-right font-bold whitespace-nowrap ${fullAccounting.openingBalance >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                        {formatCurrency(fullAccounting.openingBalance)}
                      </td>
                      <td className="px-1 py-2"></td>
                    </tr>
                  )}

                  {fullAccounting.rows.map((row, idx) => {
                    const isJobExpandable = row.sourceType === 'job' && Boolean(row.invoice)
                    const isRowExpanded = isJobExpandable && expandedFull === row.id
                    return (
                    <React.Fragment key={row.id}>
                      <tr
                        className={`border-t hover:bg-muted/30 transition-colors ${isJobExpandable ? 'cursor-pointer' : ''}`}
                        onClick={isJobExpandable ? () => setExpandedFull(isRowExpanded ? null : row.id) : undefined}
                      >
                        <td className="px-1 xl:px-1.5 py-2 text-center text-muted-foreground">{idx + 1}</td>
                        <td className="px-1 xl:px-1.5 py-2 text-muted-foreground whitespace-nowrap">
                          <div>{formatDate(row.date)}</div>
                          {row.time && (
                            <div className="text-[10px] text-muted-foreground/80 leading-tight">{row.time}</div>
                          )}
                        </td>
                        <td className="px-1 xl:px-1.5 py-2 max-w-[115px] break-words">
                          <div className={`font-medium leading-tight ${
                            row.sourceType === 'job'
                              ? 'text-foreground'
                              : row.sourceType === 'fuel'
                                ? 'text-orange-600 dark:text-orange-400'
                                : 'text-purple-600 dark:text-purple-400'
                          }`}>
                            {row.particulars}
                          </div>
                          {row.particularsSub && (
                            <div className="text-[10px] text-muted-foreground mt-0.5 leading-snug break-words">{row.particularsSub}</div>
                          )}
                        </td>
                        <td className="px-1 xl:px-1.5 py-2 max-w-[110px] break-words">
                          <div className="font-medium leading-tight">{row.party}</div>
                          {row.partySub && <div className="text-[10px] text-muted-foreground leading-snug">{row.partySub}</div>}
                        </td>
                        <td className="px-1 xl:px-1.5 py-2 whitespace-nowrap">
                          {row.reference !== '—' ? (
                            <Badge variant="outline" className="text-[10px] xl:text-[11px] px-1 py-0 font-mono">{row.reference}</Badge>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-1 xl:px-1.5 py-2 max-w-[125px]">
                          <DepthRateCell info={row.depthRate} compact />
                        </td>
                        <td className="px-1 xl:px-1.5 py-2 text-right font-semibold whitespace-nowrap">
                          {row.jobAmount != null ? formatCurrency(row.jobAmount) : <span className="text-muted-foreground font-normal">—</span>}
                        </td>
                        <td className={`px-1 xl:px-1.5 py-2 text-right whitespace-nowrap ${row.svcComm != null && row.svcComm < 0 ? 'text-red-500' : 'text-green-500'}`}>
                          {row.svcComm != null ? formatCurrency(row.svcComm) : <span className="text-muted-foreground">—</span>}
                        </td>
                        <td className={`px-1 xl:px-1.5 py-2 text-right whitespace-nowrap ${row.pipeShare != null && row.pipeShare < 0 ? 'text-red-500' : 'text-blue-400'}`}>
                          {row.pipeShare != null ? formatCurrency(row.pipeShare) : <span className="text-muted-foreground">—</span>}
                        </td>
                        <td className={`px-1 xl:px-1.5 py-2 text-right font-bold whitespace-nowrap ${row.coShare != null && row.coShare < 0 ? 'text-red-500' : 'text-green-600 dark:text-green-400'}`}>
                          {row.coShare != null ? formatCurrency(row.coShare) : <span className="text-muted-foreground font-normal">—</span>}
                        </td>
                        <td className="px-1 xl:px-1.5 py-2 text-right font-bold text-orange-400 whitespace-nowrap">
                          {row.ownerShare != null ? formatCurrency(row.ownerShare) : <span className="text-muted-foreground font-normal">—</span>}
                        </td>
                        <td className="px-1 xl:px-1.5 py-2 text-right font-semibold text-red-500 whitespace-nowrap">
                          {row.fuelExpense != null ? formatCurrency(row.fuelExpense) : <span className="text-muted-foreground font-normal">—</span>}
                        </td>
                        <td className="px-1 xl:px-1.5 py-2 text-right font-semibold text-purple-600 dark:text-purple-400 whitespace-nowrap">
                          {row.cashPayment != null ? formatCurrency(row.cashPayment) : <span className="text-muted-foreground font-normal">—</span>}
                        </td>
                        <td className={`px-1 xl:px-1.5 py-2 text-right font-bold whitespace-nowrap ${row.balance >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                          {formatCurrency(row.balance)}
                        </td>
                        <td className="px-1 py-2 text-center text-muted-foreground">
                          {isJobExpandable && (isRowExpanded ? <ChevronDown className="h-3.5 w-3.5 inline" /> : <ChevronRight className="h-3.5 w-3.5 inline" />)}
                        </td>
                      </tr>
                      {isRowExpanded && (
                        <tr>
                          <td colSpan={15} className="p-0">
                            <InvoiceBreakdown invoice={row.invoice} />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                    )
                  })}

                  {/* Opening Balance (B/F) below oldest row when Newest First ↓ */}
                  {fullAccounting.hasOpeningBalance && fullSortOrder === 'desc' && (
                    <tr className="border-t bg-muted/30 text-[11px] xl:text-xs">
                      <td className="px-1 xl:px-1.5 py-2 text-center text-muted-foreground">—</td>
                      <td className="px-1 xl:px-1.5 py-2 text-muted-foreground whitespace-nowrap">{from ? formatDate(from) : '—'}</td>
                      <td className="px-1 xl:px-1.5 py-2 font-semibold text-muted-foreground" colSpan={11}>
                        Opening Balance (B/F from prior period)
                      </td>
                      <td className={`px-1 xl:px-1.5 py-2 text-right font-bold whitespace-nowrap ${fullAccounting.openingBalance >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                        {formatCurrency(fullAccounting.openingBalance)}
                      </td>
                      <td className="px-1 py-2"></td>
                    </tr>
                  )}

                  {/* Total Row (ALWAYS pinned at bottom regardless of sort order) */}
                  <tr className="border-t bg-muted/60 font-bold text-[11px] xl:text-xs">
                    <td colSpan={6} className="px-1.5 py-2.5 text-right">Total</td>
                    <td className="px-1 xl:px-1.5 py-2.5 text-right whitespace-nowrap">{formatCurrency(fullAccounting.totals.totalJobRevenue)}</td>
                    <td className={`px-1 xl:px-1.5 py-2.5 text-right whitespace-nowrap ${fullAccounting.totals.totalServiceComm >= 0 ? 'text-green-500' : 'text-red-500'}`}>{formatCurrency(fullAccounting.totals.totalServiceComm)}</td>
                    <td className={`px-1 xl:px-1.5 py-2.5 text-right whitespace-nowrap ${fullAccounting.totals.totalPipeShare >= 0 ? 'text-blue-400' : 'text-red-500'}`}>{formatCurrency(fullAccounting.totals.totalPipeShare)}</td>
                    <td className={`px-1 xl:px-1.5 py-2.5 text-right whitespace-nowrap ${fullAccounting.totals.totalCompanyShare >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>{formatCurrency(fullAccounting.totals.totalCompanyShare)}</td>
                    <td className="px-1 xl:px-1.5 py-2.5 text-right text-orange-400 whitespace-nowrap">{formatCurrency(fullAccounting.totals.totalOwnerShare)}</td>
                    <td className="px-1 xl:px-1.5 py-2.5 text-right text-red-500 whitespace-nowrap">{formatCurrency(fullAccounting.totals.totalFuel)}</td>
                    <td className="px-1 xl:px-1.5 py-2.5 text-right text-purple-600 dark:text-purple-400 whitespace-nowrap">{formatCurrency(fullAccounting.totals.totalCashPayments)}</td>
                    <td className={`px-1 xl:px-1.5 py-2.5 text-right whitespace-nowrap ${fullAccounting.closingBalance >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                      {formatCurrency(fullAccounting.closingBalance)}
                    </td>
                    <td className="px-1"></td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>

        {/* SETTLEMENT */}
        <TabsContent value="settlement" className="mt-4">
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-3 mb-4">
              <Card className="border-orange-500/20 bg-orange-500/5"><CardContent className="p-3 text-center">
                <p className="text-xs text-muted-foreground">Owner Share</p>
                <p className="font-bold text-orange-500">{formatCurrency(summary.totalOwner)}</p>
              </CardContent></Card>
              <Card className="border-green-500/20 bg-green-500/5"><CardContent className="p-3 text-center">
                <p className="text-xs text-muted-foreground">Total Paid</p>
                <p className="font-bold text-green-500">{formatCurrency(summary.ownerPaid)}</p>
              </CardContent></Card>
              <Card className={summary.remaining>0?'border-red-500/20 bg-red-500/5':'border-green-500/20 bg-green-500/5'}><CardContent className="p-3 text-center">
                <p className="text-xs text-muted-foreground">Remaining</p>
                <p className={`font-bold ${summary.remaining>0?'text-red-500':'text-green-500'}`}>{formatCurrency(summary.remaining)}</p>
              </CardContent></Card>
            </div>
            {ownerPayments.length===0
              ? <p className="text-center py-8 text-muted-foreground">No payments recorded yet. Click "Record Payment" above.</p>
              : ownerPayments.map(p=>(
                <Card key={p.id}><CardContent className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="font-semibold text-green-600">{formatCurrency(p.amount)}</p>
                    <p className="text-xs text-muted-foreground">{formatDate(p.payment_date)} · {p.payment_mode?.replace(/_/g,' ')}</p>
                    {p.notes&&<p className="text-xs text-muted-foreground">{p.notes}</p>}
                  </div>
                  <CheckCircle2 className="h-5 w-5 text-green-500 shrink-0"/>
                </CardContent></Card>
              ))
            }
          </div>
        </TabsContent>

        {/* EXPENSES */}
        <TabsContent value="expenses" className="mt-4">
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Card className="border-orange-500/20 bg-orange-500/5"><CardContent className="p-3 text-center">
                <p className="text-xs text-muted-foreground">Fuel</p>
                <p className="font-bold text-orange-500">{formatCurrency(summary.totalFuel)}</p>
              </CardContent></Card>
              <Card className="border-red-500/20 bg-red-500/5"><CardContent className="p-3 text-center">
                <p className="text-xs text-muted-foreground">Other Expenses</p>
                <p className="font-bold text-red-500">{formatCurrency(summary.totalOthExp)}</p>
              </CardContent></Card>
            </div>
            <div className="rounded-lg border overflow-hidden">
              <div className="p-3 bg-muted/50 font-semibold text-sm">Fuel Entries</div>
              {filtFuel.length===0
                ? <p className="p-4 text-sm text-muted-foreground">No fuel entries for this period.</p>
                : filtFuel.map(f => {
                  const qty = Number(f.quantity_litres)
                  const rate = Number(f.rate_per_litre)
                  const lr = qty > 0 && rate > 0 ? `${qty}L @ ₹${rate}/L` : qty > 0 ? `${qty}L` : 'Fuel Purchase'
                  return (
                    <div key={f.id} className="p-3 border-t flex justify-between text-sm">
                      <div>
                        <p>{lr}{f.fuel_suppliers?.name ? ` · ${f.fuel_suppliers.name}` : ''}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatDate(f.entry_date)}{f.payment_mode ? ` · ${f.payment_mode.replace('_', ' ')}` : ''}{f.notes ? ` · ${f.notes}` : ''}
                        </p>
                      </div>
                      <p className="font-semibold text-orange-500">{formatCurrency(f.total_amount)}</p>
                    </div>
                  )
                })
              }
            </div>
            <div className="rounded-lg border overflow-hidden">
              <div className="p-3 bg-muted/50 font-semibold text-sm">Other Expenses</div>
              {filtExp.length===0
                ? <p className="p-4 text-sm text-muted-foreground">No expenses for this period.</p>
                : filtExp.map(e=>(
                  <div key={e.id} className="p-3 border-t flex justify-between text-sm">
                    <div>
                      <p>{e.description||e.expense_categories?.name||'Expense'}</p>
                      <p className="text-xs text-muted-foreground">{formatDate(e.expense_date)}</p>
                    </div>
                    <p className="font-semibold text-red-500">{formatCurrency(e.amount)}</p>
                  </div>
                ))
              }
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {showPayment && (
        <OwnerPaymentDialog
          vehicleId={vehicleId}
          remainingPayable={summary.remaining}
          onClose={()=>setShowPayment(false)}
          onSuccess={()=>{
            setShowPayment(false)
            qc.invalidateQueries({queryKey:['vehicle-owner-payments',vehicleId]})
            qc.invalidateQueries({queryKey:['dashboard-summary']})
            qc.invalidateQueries({queryKey:['vehicle-summary',vehicleId]})
            toast.success('Payment recorded!')
          }}
        />
      )}
    </div>
  )
}
