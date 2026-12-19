import React, { useState, useRef, useEffect, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { billingApi, customersApi, vehiclesApi, jobsApi, inventoryApi, invalidateInvoiceRelatedQueries } from '@/lib/api'
import { formatCurrency, formatDate, formatDepth, todayLocalISO, toDateInputValue } from '@/lib/format'
import {
  buildInvoiceLineItemsFromJob,
  buildPersistedInvoiceLineItems,
  calcMaterialItemCostProfit,
} from '@/lib/drilling'
import { extractPipeDeductionsFromLineItems, formatPipeQty } from '@/lib/pipeInventory'
import PageHeader from '@/components/PageHeader'
import SearchInput from '@/components/SearchInput'
import LoadingSpinner from '@/components/LoadingSpinner'
import ConfirmDialog from '@/components/ConfirmDialog'
import EmptyState from '@/components/EmptyState'
import { InvoiceStatusBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Separator } from '@/components/ui/separator'
import { FileText, Plus, Trash2, ChevronRight, Package, AlertTriangle } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

// ─── Helpers ─────────────────────────────────────────────────
function parseMaterials(json) {
  try { return json ? JSON.parse(json) : [] } catch { return [] }
}

/** Returns only line items that have both qty>0 and rate>0 */
function validLineItems(items) {
  return (items || []).filter(it => (parseFloat(it.qty) || 0) > 0 && (parseFloat(it.rate) || 0) > 0)
}

/** Compute amount for a line item */
function lineAmt(it) {
  if (it._override_amount != null) return Number(it._override_amount)
  return (parseFloat(it.qty) || 0) * (parseFloat(it.rate) || 0)
}

// Uses shared buildInvoiceLineItemsFromJob from @/lib/drilling
const buildLineItemsFromJob = buildInvoiceLineItemsFromJob

// ─── Create Invoice Form ─────────────────────────────────────
function CreateInvoiceForm({ onSave, onCancel, loading, customers, vehicles, jobs, pipeTypes = [], defaultJobId, defaultCustomerId }) {
  const [form, setForm] = useState({
    customer_id: defaultCustomerId || '',
    job_id: defaultJobId || '',
    vehicle_id: '',
    invoice_date: todayLocalISO(),
    discount: '0',
    notes: '',
  })

  // Line items pulled from job.materials
  const [lineItems, setLineItems] = useState([])
  // Extra invoice-level charges (manually added)
  const [extraCharges, setExtraCharges] = useState([])
  // Per-pipe auto-deduction overrides: { [pipe_type_id]: { checked: boolean, qty: string } }
  const [pipeOverrides, setPipeOverrides] = useState({})

  const { data: vehicleStockRows = [] } = useQuery({
    queryKey: ['vehicle-pipe-stock', form.vehicle_id],
    queryFn: () => inventoryApi.getStockByVehicle(form.vehicle_id).then(r => r.data || []),
    enabled: Boolean(form.vehicle_id),
  })

  const pipeCandidates = useMemo(
    () => (form.vehicle_id ? extractPipeDeductionsFromLineItems(lineItems, pipeTypes, vehicleStockRows) : []),
    [form.vehicle_id, lineItems, pipeTypes, vehicleStockRows]
  )

  const resolvedPipeDeductions = useMemo(() => {
    return pipeCandidates.map(c => {
      const ov = pipeOverrides[c.pipe_type_id]
      const qtyStr = ov?.qty !== undefined ? ov.qty : String(c.billedQty)
      const qtyNum = parseFloat(qtyStr) || 0
      const canDeduct = qtyNum > 0 && qtyNum <= c.availableQty
      const checked = ov?.checked !== undefined ? (ov.checked && canDeduct) : c.sufficient
      return { ...c, qtyStr, qtyNum, canDeduct, checked }
    })
  }, [pipeCandidates, pipeOverrides])

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  // ── Sync line items whenever selected job changes ──────────
  const prefilledRef = useRef(false)

  function applyJob(job) {
    if (!job) return
    // Build merged, deduplicated line items using authoritative data sources
    const items = buildLineItemsFromJob(job)
    setLineItems(items)
    // Synchronize invoice_date with the job's Booking Date / Drilling Start Date
    const jobDate = toDateInputValue(job.job_date || job.drilling_start_date)
    setForm(f => ({
      ...f,
      customer_id:  f.customer_id || job.customer_id || '',
      job_id:       job.id,
      vehicle_id:   f.vehicle_id || job.vehicle_id || '',
      invoice_date: jobDate || f.invoice_date,
    }))
  }

  // Pre-fill from URL defaultJobId once jobs have loaded
  useEffect(() => {
    if (!defaultJobId || prefilledRef.current || jobs.length === 0) return
    const job = jobs.find(j => j.id === defaultJobId)
    if (job) {
      prefilledRef.current = true
      applyJob(job)
    }
  }, [jobs, defaultJobId]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Job selection handler ──────────────────────────────────
  function onJobSelect(jobId) {
    const job = jobs.find(j => j.id === jobId)
    applyJob(job || { id: jobId })
  }

  const customerJobs = jobs.filter(j => !form.customer_id || j.customer_id === form.customer_id)

  // ── Line item helpers ──────────────────────────────────────
  function updateItem(idx, key, val) {
    setLineItems(prev => prev.map((it, i) => i === idx ? { ...it, [key]: val } : it))
  }
  function addItem() {
    setLineItems(prev => [...prev, { name: '', qty: '', unit: '', rate: '', cost_rate: '' }])
  }
  function removeItem(idx) {
    setLineItems(prev => prev.filter((_, i) => i !== idx))
  }

  // ── Extra charge helpers ───────────────────────────────────
  function addCharge() { setExtraCharges(c => [...c, { description: '', amount: '' }]) }
  function updateCharge(i, k, v) { setExtraCharges(c => c.map((ch, idx) => idx === i ? { ...ch, [k]: v } : ch)) }
  function removeCharge(i) { setExtraCharges(c => c.filter((_, idx) => idx !== i)) }

  // ── Totals ─────────────────────────────────────────────────
  const lineItemsTotal  = lineItems.reduce((s, it) => s + lineAmt(it), 0)
  const extraTotal      = extraCharges.reduce((s, c) => s + (parseFloat(c.amount) || 0), 0)
  const discount        = parseFloat(form.discount) || 0
  const finalAmount     = lineItemsTotal + extraTotal - discount

  // ── Submit ─────────────────────────────────────────────────
  function handleSubmit(e) {
    e.preventDefault()
    if (!form.customer_id || !form.job_id) {
      toast.error('Customer and job are required')
      return
    }
    if (finalAmount <= 0) {
      toast.error('Final invoice amount must be greater than zero. Please add line items or charges.')
      return
    }

    const validExtra = extraCharges.filter(c => c.description && parseFloat(c.amount) > 0)

    // Build a snapshot of line items (with computed amounts & optional custom cost_rate)
    const lineItemsSnapshot = buildPersistedInvoiceLineItems(lineItems)
    const selectedJob = jobs.find(j => j.id === form.job_id)

    const pipeDeductions = resolvedPipeDeductions
      .filter(d => d.checked && d.canDeduct)
      .map(d => ({
        pipe_type_id:   d.pipe_type_id,
        pipe_type_name: d.pipe_type_name,
        quantity:       d.qtyNum,
      }))

    onSave({
      invoice: {
        ...form,
        discount,
        basic_amount: lineItemsTotal,
        additional_total: extraTotal,
        final_amount: finalAmount,
        total_depth_ft: selectedJob?.total_depth_ft ?? null,
        rate_per_foot: selectedJob?.drilling_rate_mode === 'single' ? (selectedJob?.drilling_rate ?? null) : null,
        // Preserve complete line items as JSON for historical accuracy
        line_items: JSON.stringify(lineItemsSnapshot),
      },
      charges: validExtra.map(c => ({ description: c.description, amount: parseFloat(c.amount) })),
      pipeDeductions,
    })
  }

  // ── Render ─────────────────────────────────────────────────
  return (
    <form onSubmit={handleSubmit} className="space-y-5">

      {/* Customer + Job */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1">
          <Label>Customer *</Label>
          <select
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={form.customer_id}
            onChange={e => { set('customer_id', e.target.value); set('job_id', ''); setLineItems([]) }}
            required
          >
            <option value="">Select customer</option>
            {customers.map(c => <option key={c.id} value={c.id}>{c.name} - {c.mobile}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label>Borewell Job *</Label>
          <select
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={form.job_id}
            onChange={e => onJobSelect(e.target.value)}
            required
          >
            <option value="">Select job</option>
            {customerJobs.map(j => (
              <option key={j.id} value={j.id}>{j.job_number} — {j.village || j.location || 'No location'}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label>Invoice Date</Label>
          <Input type="date" value={form.invoice_date} onChange={e => set('invoice_date', e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label>Vehicle</Label>
          <select
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={form.vehicle_id}
            onChange={e => set('vehicle_id', e.target.value)}
          >
            <option value="">Select vehicle</option>
            {vehicles.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </div>
      </div>

      {/* ── Material & Drilling Line Items (from job) ─────── */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <Label className="text-sm font-semibold">Drilling & Material Charges</Label>
          <Button type="button" variant="outline" size="sm" onClick={addItem}>
            <Plus className="h-3 w-3 mr-1" />Add Row
          </Button>
        </div>

        {lineItems.length === 0 && form.job_id && (
          <div className="text-sm text-muted-foreground bg-orange-50 border border-orange-200 rounded-md px-3 py-2 mb-2">
            No drilling/material records found for this job. Use "Update Measurements" on the job page to add them, or add rows manually below.
          </div>
        )}

        {/* Show source hint when drilling comes from Rate & Charges tab */}
        {lineItems.length > 0 && form.job_id && (() => {
          const selectedJob = jobs.find(j => j.id === form.job_id)
          const dAmt = parseFloat(selectedJob?.drilling_amount) || 0
          if (!dAmt) return null
          const mode = selectedJob?.drilling_rate_mode || 'single'
          let hint = ''
          if (mode === 'single') {
            hint = `${selectedJob?.total_depth_ft || 0} ft × ₹${selectedJob?.drilling_rate || 0}/ft`
          } else if (mode === 'slabs') {
            hint = `Multiple Slabs — slab-wise breakdown loaded`
          } else {
            hint = `Manual amount entered`
          }
          return (
            <div className="text-xs text-blue-700 bg-blue-50 border border-blue-200 rounded-md px-3 py-1.5 mb-2">
              ✓ Drilling charge of <strong>₹{dAmt.toLocaleString('en-IN')}</strong> loaded from Rate &amp; Charges tab ({hint}). Material rows from Materials tab included below.
            </div>
          )
        })()}

        {lineItems.length > 0 && (
          <div className="border rounded-lg overflow-x-auto mb-2">
            <table className="w-full text-sm min-w-[740px]">
              <thead className="bg-muted/50">
                <tr>
                  <th className="p-2 text-left font-medium">Item</th>
                  <th className="p-2 text-right font-medium w-20">Qty/Ft</th>
                  <th className="p-2 text-left font-medium w-16">Unit</th>
                  <th className="p-2 text-right font-medium w-24">Selling (₹)</th>
                  <th className="p-2 text-right font-medium text-amber-600 dark:text-amber-400 w-28">My Cost Rate (₹)</th>
                  <th className="p-2 text-right font-medium text-emerald-700 dark:text-emerald-400 min-w-[130px]">My Margin (₹)</th>
                  <th className="p-2 text-right font-medium min-w-[115px]">Amount (₹)</th>
                  <th className="w-8"></th>
                </tr>
              </thead>
              <tbody>
                {lineItems.map((it, idx) => {
                  const isDrilling = /^drill|^depth/i.test(String(it.name || '').trim())
                  const matCalc = isDrilling ? null : calcMaterialItemCostProfit(it)
                  const unitSuffix = it.unit ? `/${it.unit}` : ''
                  const isLoss = !isDrilling && matCalc?.hasCostRate && Number(matCalc.marginPerUnit) < 0
                  return (
                    <tr key={idx} className="border-t">
                      <td className="p-1 pr-2">
                        <Input value={it.name} onChange={e => updateItem(idx, 'name', e.target.value)} placeholder="Item name" className="h-8" />
                      </td>
                      <td className="p-1 pr-2">
                        <Input type="number" step="0.01" value={it.qty} onChange={e => updateItem(idx, 'qty', e.target.value)} placeholder="0" className="h-8 text-right" />
                      </td>
                      <td className="p-1 pr-2">
                        <Input value={it.unit} onChange={e => updateItem(idx, 'unit', e.target.value)} placeholder="ft" className="h-8" />
                      </td>
                      <td className="p-1 pr-2">
                        <Input type="number" step="0.01" value={it.rate} onChange={e => updateItem(idx, 'rate', e.target.value)} placeholder="0" className="h-8 text-right" />
                      </td>
                      <td className="p-1 pr-2">
                        {isDrilling ? (
                          <span className="block text-right text-xs text-muted-foreground pr-2">—</span>
                        ) : (
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={it.cost_rate ?? ''}
                            onChange={e => updateItem(idx, 'cost_rate', e.target.value)}
                            placeholder="Optional"
                            className="h-8 text-right border-amber-500/30"
                          />
                        )}
                      </td>
                      <td className="p-1 pr-2 text-right tabular-nums">
                        {isDrilling || !matCalc?.hasCostRate ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : (
                          <div>
                            <div className={`text-xs font-semibold leading-tight ${isLoss ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
                              {formatCurrency(matCalc.marginPerUnit)}{unitSuffix}{isLoss ? ' (Loss)' : ''}
                            </div>
                            {matCalc.hasCustomCost && (
                              <div className={`text-[10px] leading-tight ${Number(matCalc.totalMargin) >= 0 ? 'text-emerald-600/90 dark:text-emerald-400/90' : 'text-red-500'}`}>
                                Total: {formatCurrency(matCalc.totalMargin)}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="p-1 pr-2 text-right font-medium tabular-nums">
                        <div>{formatCurrency(lineAmt(it))}</div>
                        {matCalc?.hasCustomCost && (
                          <div className="text-[10px] leading-tight text-amber-600 dark:text-amber-400">
                            Cost: {formatCurrency(matCalc.actualCost)}
                          </div>
                        )}
                      </td>
                      <td className="p-1">
                        <button type="button" onClick={() => removeItem(idx)} className="text-red-400 hover:text-red-600">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Extra Invoice-Level Charges ───────────────────── */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <Label className="text-sm font-semibold">Additional Charges</Label>
          <Button type="button" variant="outline" size="sm" onClick={addCharge}>
            <Plus className="h-3 w-3 mr-1" />Add
          </Button>
        </div>
        {extraCharges.map((c, i) => (
          <div key={i} className="flex gap-2 mb-2">
            <Input value={c.description} onChange={e => updateCharge(i, 'description', e.target.value)} placeholder="Description (e.g. Transport)" className="flex-1" />
            <Input type="number" step="0.01" value={c.amount} onChange={e => updateCharge(i, 'amount', e.target.value)} placeholder="₹" className="w-28" />
            <Button type="button" variant="ghost" size="icon" onClick={() => removeCharge(i)}><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
      </div>

      {/* ── Discount ─────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1">
          <Label>Discount (₹)</Label>
          <Input type="number" step="0.01" value={form.discount} onChange={e => set('discount', e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label>Notes</Label>
          <Input value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Invoice notes" />
        </div>
      </div>

      {/* ── Vehicle Pipe Inventory Auto-Deduction Preview ─── */}
      {resolvedPipeDeductions.length > 0 && (
        <div className="p-3.5 rounded-lg border bg-muted/30 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs uppercase font-semibold text-foreground flex items-center gap-1.5">
              <Package className="h-3.5 w-3.5 text-primary" />
              Vehicle Pipe Inventory Deduction
            </p>
            <span className="text-[11px] text-muted-foreground">
              Auto-deducts from assigned vehicle stock on invoice save
            </span>
          </div>
          <div className="space-y-2">
            {resolvedPipeDeductions.map(item => {
              const afterQty = Math.max(0, Number((item.availableQty - item.qtyNum).toFixed(2)))
              return (
                <div key={item.pipe_type_id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background px-3 py-2 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer min-w-0">
                    <input
                      type="checkbox"
                      checked={item.checked}
                      disabled={!item.canDeduct}
                      onChange={e => setPipeOverrides(prev => ({
                        ...prev,
                        [item.pipe_type_id]: {
                          qty: prev[item.pipe_type_id]?.qty ?? item.qtyStr,
                          checked: e.target.checked,
                        },
                      }))}
                      className="h-4 w-4 rounded border-input accent-primary"
                    />
                    <div className="min-w-0">
                      <span className="font-semibold text-foreground">{item.pipe_type_name}</span>
                      <span className="text-muted-foreground ml-1.5">
                        (Available: <strong className="text-foreground">{formatPipeQty(item.availableQty)}</strong>)
                      </span>
                      {!item.canDeduct && (
                        <div className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1 mt-0.5">
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          Insufficient vehicle stock — invoice will still save without deducting
                        </div>
                      )}
                      {item.checked && item.canDeduct && (
                        <div className="text-[11px] text-green-600 dark:text-green-400 mt-0.5">
                          Remaining after billing: {formatPipeQty(afterQty)}
                        </div>
                      )}
                    </div>
                  </label>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-muted-foreground">Deduct:</span>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={item.qtyStr}
                      onChange={e => {
                        const nextStr = e.target.value
                        const nextNum = parseFloat(nextStr) || 0
                        setPipeOverrides(prev => ({
                          ...prev,
                          [item.pipe_type_id]: {
                            qty: nextStr,
                            checked: nextNum > 0 && nextNum <= item.availableQty,
                          },
                        }))
                      }}
                      className="h-7 w-20 text-xs text-right"
                      aria-label={`Deduct quantity for ${item.pipe_type_name}`}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ── Invoice Summary ───────────────────────────────── */}
      <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg space-y-1.5">
        <p className="text-xs uppercase font-semibold text-blue-700 mb-2">Invoice Summary</p>
        {lineItems.length > 0 && (
          <div className="flex justify-between text-sm">
            <span>Drilling &amp; Materials Subtotal</span>
            <span className="font-medium">{formatCurrency(lineItemsTotal)}</span>
          </div>
        )}
        {extraCharges.map((c, i) => c.description && (
          <div key={i} className="flex justify-between text-sm">
            <span>{c.description}</span>
            <span>{formatCurrency(parseFloat(c.amount) || 0)}</span>
          </div>
        ))}
        {discount > 0 && (
          <div className="flex justify-between text-sm text-red-600">
            <span>Discount</span>
            <span>− {formatCurrency(discount)}</span>
          </div>
        )}
        <Separator className="my-1" />
        <div className="flex justify-between font-bold text-base">
          <span>Final Invoice Amount</span>
          <span className="text-primary text-lg">{formatCurrency(finalAmount)}</span>
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>Cancel</Button>
        <Button type="submit" disabled={loading}>{loading ? 'Creating...' : 'Create Invoice'}</Button>
      </DialogFooter>
    </form>
  )
}

// ─── Main Page ───────────────────────────────────────────────
export default function BillingPage() {
  const qc = useQueryClient()
  const { user, profile } = useAuth()
  const isAdmin = profile?.role === 'admin'
  const { lang } = useLang()
  const [searchParams] = useSearchParams()
  const preJobId      = searchParams.get('job')      || ''
  const preCustomerId = searchParams.get('customer') || ''
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [showForm, setShowForm] = useState(!!preJobId)
  const [deletingInvoice, setDeletingInvoice] = useState(null)

  const { data: invoices = [], isLoading } = useQuery({
    queryKey: ['invoices', statusFilter],
    queryFn: () => billingApi.getAll(statusFilter !== 'all' ? { status: statusFilter } : {}).then(r => r.data || []),
  })
  const { data: customers = [] } = useQuery({ queryKey: ['customers-list'], queryFn: () => customersApi.getAll().then(r => r.data || []) })
  const { data: vehicles = [] }  = useQuery({ queryKey: ['vehicles-list'],  queryFn: () => vehiclesApi.getAll().then(r => r.data || []) })
  const { data: jobs = [] }      = useQuery({ queryKey: ['jobs-all'],       queryFn: () => jobsApi.getAll({}).then(r => r.data || []) })
  const { data: pipeTypes = [] } = useQuery({ queryKey: ['pipe-types'],     queryFn: () => inventoryApi.getPipeTypes().then(r => r.data || []) })

  const createInvoice = useMutation({
    mutationFn: async ({ invoice, charges, pipeDeductions = [] }) => {
      const created = await billingApi.create({ ...invoice, created_by: user?.id }, charges)
      const invObj = created?.data || created
      let pipeResult = { deducted: [], skipped: [], errors: [] }
      if (invoice.vehicle_id && invObj?.id && pipeDeductions.length > 0) {
        pipeResult = await inventoryApi.deductVehiclePipesForInvoice({
          vehicle_id:     invoice.vehicle_id,
          job_id:         invoice.job_id || null,
          invoice_id:     invObj.id,
          invoice_number: invObj.invoice_number || null,
          txn_date:       invoice.invoice_date,
          items:          pipeDeductions,
          user_id:        user?.id || null,
        })
      }
      return { invoice: invObj, pipeResult }
    },
    onSuccess: ({ pipeResult }) => {
      invalidateInvoiceRelatedQueries(qc)

      const deductedCount = pipeResult?.deducted?.length || 0
      const pipeErrors = pipeResult?.errors || []
      if (deductedCount > 0 && pipeErrors.length === 0) {
        toast.success(`Invoice created · Deducted ${deductedCount} pipe item(s) from vehicle inventory`)
      } else if (pipeErrors.length > 0) {
        toast.warning(`Invoice created, but pipe stock deduction had issues: ${pipeErrors.map(e => `${e.pipe_type_name}: ${e.message}`).join('; ')}`)
      } else {
        toast.success(lang === 'hi' ? 'बिल बन गया' : lang === 'hl' ? 'Invoice ban gayi' : 'Invoice created successfully')
      }
      setShowForm(false)
    },
    onError: (e) => toast.error(e.message || 'Failed to create invoice'),
  })

  const deleteInvoice = useMutation({
    mutationFn: (inv) => billingApi.delete(inv.id),
    onSuccess: ({ data }, inv) => {
      invalidateInvoiceRelatedQueries(qc)
      const extras = []
      if (data?.deleted_payments_count > 0) extras.push(`${data.deleted_payments_count} linked payment(s) removed`)
      if (data?.restored_pipes_count > 0) extras.push(`${data.restored_pipes_count} pipe item(s) restored`)
      toast.success(`Invoice ${inv?.invoice_number || ''} deleted${extras.length ? ` · ${extras.join(', ')}` : ''}`)
      setDeletingInvoice(null)
    },
    onError: (e) => toast.error(e.message || 'Failed to delete invoice'),
  })

  const filtered = invoices.filter(inv => {
    const q = search.toLowerCase()
    return (
      inv.customer_name?.toLowerCase().includes(q) ||
      inv.customer_village?.toLowerCase().includes(q) ||
      inv.invoice_number?.toLowerCase().includes(q)
    )
  })

  const totalBilled      = filtered.reduce((s, i) => s + Number(i.final_amount || 0), 0)
  const totalOutstanding = filtered.reduce((s, i) => s + Number(i.balance_due || 0), 0)

  if (isLoading) return <LoadingSpinner />

  return (
    <div>
      <PageHeader title={t('billing', lang)} description={`${invoices.length} ${lang === 'hi' ? 'चालान' : lang === 'hl' ? 'invoices' : 'invoices'}`} action={() => setShowForm(true)} actionLabel={t('create_invoice_btn', lang)} actionIcon={Plus} />

      <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-6">
        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">{t('total_invoices', lang)}</p><p className="text-2xl font-bold">{filtered.length}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">{t('total_billed_label', lang)}</p><p className="text-2xl font-bold text-blue-600">{formatCurrency(totalBilled)}</p></CardContent></Card>
        <Card className="col-span-2 md:col-span-1"><CardContent className="p-4"><p className="text-xs text-muted-foreground">{t('outstanding', lang)}</p><p className="text-2xl font-bold text-red-600">{formatCurrency(totalOutstanding)}</p></CardContent></Card>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <SearchInput value={search} onChange={setSearch} placeholder={t('search_billing', lang)} className="flex-1" />
        <select className="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm sm:w-44" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          <option value="all">{t('all_status', lang)}</option>
          <option value="unpaid">{t('unpaid', lang)}</option>
          <option value="partial">{t('partially_paid', lang)}</option>
          <option value="paid">{t('paid', lang)}</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={FileText} title={t('no_invoices', lang)} description={lang === 'hi' ? 'पूर्ण कार्य के लिए पहला बिल बनाएँ' : lang === 'hl' ? 'Poore kaam ke liye pehla bill banao' : 'Create the first invoice for a completed job'} action={() => setShowForm(true)} actionLabel={t('create_invoice_btn', lang)} />
      ) : (
        <div className="grid gap-3">
          {filtered.map(inv => {
            const customerName = inv.customer_name || inv.customers?.name || 'Unknown Customer'
            const village      = inv.customer_village || ''
            return (
              <Link key={inv.id} to={`/billing/${inv.id}`}>
                <Card className="hover:shadow-md transition-shadow cursor-pointer">
                  <CardContent className="p-4 flex items-center justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      {/* Primary: Customer Name + status badge */}
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-base">{customerName}</span>
                        <InvoiceStatusBadge status={inv.status} />
                      </div>
                      {/* Secondary: Village · (Invoice Number) */}
                      <p className="text-sm text-muted-foreground mt-0.5">
                        {village ? `${village} · ` : ''}<span className="font-mono">({inv.invoice_number})</span>
                      </p>
                      {/* Tertiary: Date, Vehicle, Depth */}
                      <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-1">
                        <span className="text-xs text-muted-foreground">{formatDate(inv.invoice_date)}</span>
                        {inv.vehicle_name && <span className="text-xs text-muted-foreground">{inv.vehicle_name}</span>}
                        {Number(inv.total_depth_ft) > 0 && <span className="text-xs text-blue-600">{formatDepth(inv.total_depth_ft)}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <p className="text-lg font-bold">{formatCurrency(inv.final_amount)}</p>
                        {Number(inv.balance_due) > 0 && <p className="text-xs text-red-600">{lang === 'hi' ? 'बकाया:' : lang === 'hl' ? 'Baaki:' : 'Due:'} {formatCurrency(inv.balance_due)}</p>}
                        <ChevronRight className="h-4 w-4 ml-auto text-muted-foreground mt-1" />
                      </div>
                      {isAdmin && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete ${inv.invoice_number}`}
                          title={`Delete ${inv.invoice_number}`}
                          className="h-8 w-8 text-muted-foreground hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                          onClick={(e) => {
                            e.preventDefault()
                            e.stopPropagation()
                            setDeletingInvoice(inv)
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </Link>
            )
          })}
        </div>
      )}

      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="w-[96vw] max-w-[96vw] sm:max-w-4xl lg:max-w-5xl xl:max-w-6xl max-h-[90vh] px-0">
          <DialogHeader><DialogTitle>{t('create_invoice', lang)}</DialogTitle></DialogHeader>
          <div className="max-h-[78vh] overflow-y-auto pr-1">
            <CreateInvoiceForm
              onSave={d => createInvoice.mutate(d)}
              onCancel={() => setShowForm(false)}
              loading={createInvoice.isPending}
              customers={customers} vehicles={vehicles} jobs={jobs} pipeTypes={pipeTypes}
              defaultJobId={preJobId}
              defaultCustomerId={preCustomerId}
            />
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deletingInvoice)}
        onOpenChange={(open) => { if (!open) setDeletingInvoice(null) }}
        title={`Delete ${deletingInvoice?.invoice_number || 'Invoice'}?`}
        description={`Permanently delete invoice ${deletingInvoice?.invoice_number || ''} (${formatCurrency(deletingInvoice?.final_amount || 0)}) from Billing, Borewell Job, Customer Ledger, Vehicle Accounting, Dashboard, and Daily Ledger. Any linked payments will also be removed and deducted vehicle pipe stock restored.`}
        confirmLabel="Delete Invoice"
        variant="destructive"
        loading={deleteInvoice.isPending}
        onConfirm={() => deletingInvoice && deleteInvoice.mutate(deletingInvoice)}
      />
    </div>
  )
}
