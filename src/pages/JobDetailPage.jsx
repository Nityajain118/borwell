import React, { useState } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { jobsApi, billingApi, vehiclesApi, driversApi } from '@/lib/api'
import { calcSlabLineAmount, calcDrillingAmount, parseSlabs, validateSlabs } from '@/lib/drilling'
import { formatDate, formatDepth, formatCurrency } from '@/lib/format'
import LoadingSpinner from '@/components/LoadingSpinner'
import { JobStatusBadge, InvoiceStatusBadge, BillingStatusBadge } from '@/components/StatusBadge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  ArrowLeft, Edit2, Truck, User, MapPin, Calendar,
  Ruler, Droplets, FileText, Package, Plus, CheckCircle2,
  AlertCircle, ChevronRight, Send, Wrench, Trash2
} from 'lucide-react'
import { toast } from 'sonner'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

// Lifecycle status stages
const STATUS_STAGES = [
  { value: 'pending',           label: 'Pending',           desc: 'Borewell request registered, work not yet started.' },
  { value: 'vehicle_assigned',  label: 'Vehicle Assigned',  desc: 'Vehicle has been assigned to this borewell.' },
  { value: 'dispatched',        label: 'Dispatched',         desc: 'Vehicle has been sent to the drilling site.' },
  { value: 'in_progress',       label: 'In Progress',        desc: 'Drilling work has started.' },
  { value: 'completed',         label: 'Completed',          desc: 'Drilling work is finished.' },
  { value: 'invoice_generated', label: 'Invoice Generated',  desc: 'Invoice has been created and sent to customer.' },
  { value: 'partially_paid',    label: 'Partially Paid',     desc: 'Customer has made partial payment.' },
  { value: 'fully_paid',        label: 'Fully Paid',         desc: 'Customer has paid the full amount.' },
  { value: 'cancelled',         label: 'Cancelled',          desc: 'Job has been cancelled.' },
]

// ─── Vehicle Assignment Dialog ────────────────────────────────
function AssignVehicleDialog({ open, onClose, job, vehicles, drivers, onSave, loading }) {
  const { lang } = useLang()
  const [form, setForm] = useState({
    vehicle_id: job?.vehicle_id || '',
    driver_id:  job?.driver_id  || '',
  })
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const vehicleDrivers = drivers.filter(d => !form.vehicle_id || d.vehicle_id === form.vehicle_id)

  function handleSubmit(e) {
    e.preventDefault()
    if (!form.vehicle_id) { toast.error('Please select a vehicle'); return }
    onSave({ vehicle_id: form.vehicle_id, driver_id: form.driver_id || null, status: 'vehicle_assigned' })
  }

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle>{t('assign_vehicle', lang)}</DialogTitle></DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <Label>{t('vehicle', lang)} *</Label>
            <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.vehicle_id} onChange={e => set('vehicle_id', e.target.value)} required>
              <option value="">{t('select_vehicle', lang)}</option>
              {vehicles.map(v => <option key={v.id} value={v.id}>{v.name} ({v.reg_number})</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label>{t('driver', lang)} <span className="text-muted-foreground text-xs">({t('optional', lang)})</span></Label>
            <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.driver_id} onChange={e => set('driver_id', e.target.value)}>
              <option value="">{t('select_driver', lang)}</option>
              {vehicleDrivers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>{t('cancel', lang)}</Button>
            <Button type="submit" disabled={loading}>{loading ? t('saving', lang) : t('assign_vehicle', lang)}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ─── Slab calculation helper ──────────────────────────────────
// (Centralized in src/lib/drilling.js — imported above)

const DEFAULT_MATERIALS = [
  { name: 'Depth',      qty: '', unit: 'ft',  rate: '', amount: '' }, // always auto-synced from Rate & Charges
  { name: 'Recutting',  qty: '', unit: 'ft',  rate: '', amount: '' },
  { name: 'Flushing',   qty: '', unit: 'ft',  rate: '', amount: '' },
  { name: 'Welding',    qty: '', unit: 'nos', rate: '', amount: '' },
  { name: 'Filter',     qty: '', unit: 'nos', rate: '', amount: '' },
  { name: 'PVC 8"',     qty: '', unit: 'ft',  rate: '', amount: '' },
  { name: 'PVC 9"',     qty: '', unit: 'ft',  rate: '', amount: '' },
  { name: 'MS 8/9"',    qty: '', unit: 'ft',  rate: '', amount: '' },
  { name: 'MS 6"',      qty: '', unit: 'ft',  rate: '', amount: '' },
  { name: 'MS 6.5"',    qty: '', unit: 'ft',  rate: '', amount: '' },
  { name: 'Casing',     qty: '', unit: 'ft',  rate: '', amount: '' },
  { name: 'Additional', qty: '', unit: 'nos', rate: '', amount: '' },
]

// ─── Helpers for Depth row (auto-synced with Rate & Charges) ──
function isDepthRow(item) {
  const n = (item.name || '').toLowerCase().trim()
  return n === 'depth' || n.startsWith('drill')
}

// Ensure Depth row is always at index 0; add it if missing.
function normalizeLineItems(savedItems) {
  if (!savedItems || savedItems.length === 0) return DEFAULT_MATERIALS.map(m => ({ ...m }))
  const depthIdx = savedItems.findIndex(it => isDepthRow(it))
  if (depthIdx === -1) {
    // No depth row — prepend a blank one
    return [{ name: 'Depth', qty: '', unit: 'ft', rate: '', amount: '' }, ...savedItems]
  }
  if (depthIdx === 0) return [...savedItems]
  // Move depth row to front
  const result = [...savedItems]
  const [depthRow] = result.splice(depthIdx, 1)
  return [depthRow, ...result]
}

// ─── Drilling Details Modal (tabbed) ─────────────────────────
function DrillDetailsModal({ open, onClose, job, onSave, loading, markComplete }) {
  const { lang } = useLang()
  // Tab 1: Drilling Info
  const [drillingStartDate, setDrillingStartDate] = useState(job?.drilling_start_date || '')
  const [completionDate, setCompletionDate] = useState(job?.completion_date || new Date().toISOString().split('T')[0])
  const [totalDepth, setTotalDepth] = useState(job?.total_depth_ft || '')
  const [waterDepth, setWaterDepth] = useState(job?.water_depth_ft || '')
  const [casingDepth, setCasingDepth] = useState(job?.casing_depth_ft || '')
  const [notes, setNotes] = useState(job?.notes || '')

  // Tab 2: Rate & Charges
  const [rateMode, setRateMode] = useState(job?.drilling_rate_mode || 'single')
  const [singleRate, setSingleRate] = useState(job?.drilling_rate || '')
  const [manualAmount, setManualAmount] = useState(job?.drilling_amount || '')
  const [slabs, setSlabs] = useState(() => parseSlabs(job?.rate_slabs))

  // Tab 3: Materials
  const [lineItems, setLineItems] = useState(() => {
    try { return normalizeLineItems(job?.materials ? JSON.parse(job.materials) : null) }
    catch { return DEFAULT_MATERIALS.map(m => ({ ...m })) }
  })
  const [discount, setDiscount] = useState(job?.discount || '')

  // Derived calculations
  const depth = parseFloat(totalDepth) || 0
  const drillingAmount = calcDrillingAmount({
    rateMode,
    depth,
    singleRate,
    slabs,
    manualAmount,
  })
  const slabErrors = rateMode === 'slabs' ? validateSlabs(slabs) : []

  // Depth row is always valued at drillingAmount (from Rate & Charges) — never qty×rate.
  // All other material rows use qty×rate.
  const materialsSubtotal = lineItems
    .filter(item => !isDepthRow(item))
    .reduce((s, item) => s + (parseFloat(item.qty) || 0) * (parseFloat(item.rate) || 0), 0)
  const grandTotal = drillingAmount + materialsSubtotal - (parseFloat(discount) || 0)

  // Slab helpers
  function updateSlab(idx, key, val) {
    setSlabs(prev => prev.map((s, i) => i === idx ? { ...s, [key]: val } : s))
  }
  function addSlab() { setSlabs(prev => [...prev, { from: '', to: '', rate: '' }]) }
  function removeSlab(idx) { setSlabs(prev => prev.filter((_, i) => i !== idx)) }

  // Material helpers
  function updateItem(idx, key, val) {
    setLineItems(prev => prev.map((item, i) => i === idx ? { ...item, [key]: val } : item))
  }
  function addItem() { setLineItems(prev => [...prev, { name: '', qty: '', unit: '', rate: '' }]) }
  function removeItem(idx) { setLineItems(prev => prev.filter((_, i) => i !== idx)) }

  function handleSave() {
    if (markComplete && !totalDepth) { toast.error('Total depth is required to mark as completed'); return }

    // Always sync the Depth row with Rate & Charges before saving so the
    // persisted JSON stays consistent (BillingPage re-derives drilling from
    // job.drilling_amount / rate_slabs, but keeping materials in sync avoids
    // confusion when the job is viewed later).
    const normalizedItems = lineItems.map(item => {
      if (!isDepthRow(item)) return item
      if (rateMode === 'single') {
        return { ...item, name: 'Depth', qty: String(depth || ''), unit: 'ft', rate: String(parseFloat(singleRate) || ''), amount: String(drillingAmount) }
      }
      if (rateMode === 'slabs') {
        // Store effective average rate for reference; actual breakdown lives in rate_slabs
        const effectiveRate = depth > 0 ? drillingAmount / depth : 0
        return { ...item, name: 'Depth', qty: String(depth || ''), unit: 'ft', rate: String(Number(effectiveRate.toFixed(4))), amount: String(drillingAmount) }
      }
      // manual mode
      return { ...item, name: 'Depth', qty: '1', unit: 'job', rate: String(drillingAmount), amount: String(drillingAmount) }
    })

    onSave({
      drilling_start_date: drillingStartDate || null,
      completion_date:     completionDate || null,
      total_depth_ft:      totalDepth  ? parseFloat(totalDepth)  : null,
      water_depth_ft:      waterDepth  ? parseFloat(waterDepth)  : null,
      casing_depth_ft:     casingDepth ? parseFloat(casingDepth) : null,
      notes,
      drilling_rate_mode:  rateMode,
      drilling_rate:       parseFloat(singleRate) || null,
      drilling_amount:     drillingAmount || null,
      rate_slabs:          JSON.stringify(slabs),
      materials:           JSON.stringify(normalizedItems),
      discount:            parseFloat(discount) || 0,
      ...(markComplete ? { status: 'completed' } : {}),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{markComplete ? t('complete_borewell_enter_details', lang) : t('update_drilling_details', lang)}</DialogTitle>
        </DialogHeader>

        {markComplete && (
          <div className="rounded-md bg-green-50 border border-green-200 px-3 py-2 text-sm text-green-700">
            Enter the final drilling measurements before marking as Completed.
          </div>
        )}

        <div className="flex-1 overflow-y-auto">
          <Tabs defaultValue="drilling" className="w-full">
            <TabsList className="w-full mb-4">
              <TabsTrigger value="drilling" className="flex-1">{t('drilling_info', lang)}</TabsTrigger>
              <TabsTrigger value="rates" className="flex-1">{t('rate_charges', lang)}</TabsTrigger>
              <TabsTrigger value="materials" className="flex-1">{t('materials', lang)}</TabsTrigger>
            </TabsList>

            {/* ── Tab 1: Drilling Info ── */}
            <TabsContent value="drilling" className="space-y-4 px-1">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <Label>{t('drilling_start_date', lang)}</Label>
                  <Input type="date" value={drillingStartDate} onChange={e => setDrillingStartDate(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>{t('completion_date', lang)}</Label>
                  <Input type="date" value={completionDate} onChange={e => setCompletionDate(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>Total Drilling Depth (ft) {markComplete && <span className="text-red-500">*</span>}</Label>
                  <Input type="number" step="0.01" value={totalDepth} onChange={e => setTotalDepth(e.target.value)} placeholder="e.g. 300" />
                </div>
                <div className="space-y-1">
                  <Label>{t('water_found_depth', lang)}</Label>
                  <Input type="number" step="0.01" value={waterDepth} onChange={e => setWaterDepth(e.target.value)} placeholder="Depth" />
                </div>
                <div className="space-y-1">
                  <Label>{t('casing_depth', lang)}</Label>
                  <Input type="number" step="0.01" value={casingDepth} onChange={e => setCasingDepth(e.target.value)} />
                </div>
              </div>
              <div className="space-y-1">
                <Label>Notes</Label>
                <Textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3} />
              </div>
            </TabsContent>

            {/* ── Tab 2: Rate & Charges ── */}
            <TabsContent value="rates" className="space-y-4 px-1">
              <div className="space-y-1">
                <Label>{t('rate_mode', lang)}</Label>
                <div className="flex gap-2">
                  {[['single', t('single_rate', lang)], ['slabs', t('multiple_slabs', lang)], ['manual', t('manual_amount', lang)]].map(([val, label]) => (
                    <button key={val} type="button"
                      onClick={() => setRateMode(val)}
                      className={`flex-1 px-3 py-2 rounded-md border text-sm font-medium transition-colors ${rateMode === val ? 'border-primary bg-primary/10 text-primary' : 'border-input bg-background hover:bg-muted'}`}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {rateMode === 'single' && (
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <Label>{t('total_depth', lang)} (ft)</Label>
                    <Input type="number" step="0.01" value={totalDepth} onChange={e => setTotalDepth(e.target.value)} placeholder="From Drilling Info tab" />
                  </div>
                  <div className="space-y-1">
                    <Label>{t('rate_per_ft', lang)} (₹)</Label>
                    <Input type="number" step="0.01" value={singleRate} onChange={e => setSingleRate(e.target.value)} placeholder="e.g. 150" />
                  </div>
                </div>
              )}

              {rateMode === 'slabs' && (
                <div className="space-y-3">
                  {/* Depth input directly in Rate & Charges tab */}
                  <div className="flex items-center gap-3 rounded-md bg-muted/50 border px-3 py-2">
                    <span className="text-sm font-medium whitespace-nowrap">Drilling Depth (ft):</span>
                    <Input
                      type="number"
                      step="0.01"
                      value={totalDepth}
                      onChange={e => setTotalDepth(e.target.value)}
                      placeholder="Enter total depth"
                      className="h-8 w-36"
                    />
                    {depth <= 0 && (
                      <span className="text-xs text-amber-600">⚠ Enter depth to see slab amounts</span>
                    )}
                  </div>

                  {/* Validation errors */}
                  {slabErrors.length > 0 && (
                    <div className="rounded-md bg-red-50 border border-red-200 px-3 py-2 space-y-0.5">
                      {slabErrors.map((err, i) => (
                        <p key={i} className="text-xs text-red-600">⚠ {err}</p>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-4 gap-2 text-xs font-medium text-muted-foreground px-1">
                    <span>{t('from_ft', lang)}</span><span>{t('to_ft', lang)}</span><span>{t('rate_ft', lang)} (₹)</span><span>{t('amount', lang)} (₹)</span>
                  </div>
                  {slabs.map((slab, idx) => {
                    const from = parseFloat(slab.from) ?? 0
                    const to   = parseFloat(slab.to)   ?? 0
                    const rate = parseFloat(slab.rate) ?? 0
                    // Use centralized slab line calculator
                    const amt = calcSlabLineAmount(from, to, rate, depth > 0 ? depth : to)
                    const isPartial = depth > 0 && depth > from && depth < to
                    return (
                      <div key={idx} className="grid grid-cols-4 gap-2 items-center">
                        <Input type="number" step="0.01" value={slab.from} onChange={e => updateSlab(idx, 'from', e.target.value)} placeholder="0" />
                        <Input type="number" step="0.01" value={slab.to} onChange={e => updateSlab(idx, 'to', e.target.value)} placeholder="100" />
                        <Input type="number" step="0.01" value={slab.rate} onChange={e => updateSlab(idx, 'rate', e.target.value)} placeholder="150" />
                        <div className="flex items-center gap-1">
                          <span className={`text-sm font-medium flex-1 ${isPartial ? 'text-amber-600' : ''}`}>
                            ₹{amt.toFixed(2)}
                            {isPartial && <span className="text-xs ml-1">(partial)</span>}
                          </span>
                          {slabs.length > 1 && (
                            <button type="button" onClick={() => removeSlab(idx)} className="text-red-500 hover:text-red-700">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                  <Button type="button" variant="outline" size="sm" onClick={addSlab}>
                    <Plus className="h-4 w-4 mr-1" />{t('add_slab', lang)}
                  </Button>
                </div>
              )}

              {rateMode === 'manual' && (
                <div className="space-y-1">
                  <Label>{t('custom_drilling_amount', lang)} (₹)</Label>
                  <Input type="number" step="0.01" value={manualAmount} onChange={e => setManualAmount(e.target.value)} placeholder="Enter total amount" />
                </div>
              )}

              <div className="rounded-lg bg-blue-50 border border-blue-200 px-4 py-3 flex items-center justify-between">
                <span className="text-sm font-medium text-blue-700">{t('drilling_amount', lang)}</span>
                <span className="text-lg font-bold text-blue-800">₹{drillingAmount.toFixed(2)}</span>
              </div>
            </TabsContent>

            {/* ── Tab 3: Materials ── */}
            <TabsContent value="materials" className="space-y-4 px-1">
              {/* Info banner */}
              <div className="rounded-md bg-blue-50 border border-blue-200 px-3 py-2 text-xs text-blue-700">
                💡 <strong>Depth</strong> is auto-calculated from Rate &amp; Charges tab ({rateMode === 'slabs' ? 'Multiple Slabs' : rateMode === 'manual' ? 'Manual Amount' : 'Single Rate'}).
                Enter quantities and rates for pipes, services and other materials below.
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b">
                      <th className="text-left pb-2 font-medium text-muted-foreground">{t('item_name', lang)}</th>
                      <th className="text-left pb-2 font-medium text-muted-foreground w-20">{t('qty_ft', lang)}</th>
                      <th className="text-left pb-2 font-medium text-muted-foreground w-20">{t('unit', lang)}</th>
                      <th className="text-left pb-2 font-medium text-muted-foreground w-24">{t('rate', lang)} (₹)</th>
                      <th className="text-left pb-2 font-medium text-muted-foreground w-24">{t('amount', lang)} (₹)</th>
                      <th className="w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="space-y-1">
                    {lineItems.map((item, idx) => {
                      const isDepth = isDepthRow(item)
                      // Depth row is ALWAYS drillingAmount — never qty×rate
                      const amt = isDepth
                        ? drillingAmount
                        : (parseFloat(item.qty) || 0) * (parseFloat(item.rate) || 0)
                      return (
                        <tr key={idx} className={`border-b border-muted/50 ${isDepth ? 'bg-blue-50/50 dark:bg-blue-900/10' : ''}`}>
                          <td className="py-1 pr-2">
                            {isDepth
                              ? <span className="text-sm font-semibold pl-2 text-blue-700 flex items-center gap-1">
                                  Depth <span className="text-xs font-normal text-blue-500">(auto)</span>
                                </span>
                              : <Input value={item.name} onChange={e => updateItem(idx, 'name', e.target.value)} placeholder="Item name" className="h-8" />
                            }
                          </td>
                          <td className="py-1 pr-2">
                            {isDepth
                              ? <span className="text-sm pl-2 text-muted-foreground">{totalDepth || '—'}</span>
                              : <Input type="number" step="0.01" value={item.qty} onChange={e => updateItem(idx, 'qty', e.target.value)} placeholder="0" className="h-8" />
                            }
                          </td>
                          <td className="py-1 pr-2">
                            {isDepth
                              ? <span className="text-sm pl-2 text-muted-foreground">ft</span>
                              : <Input value={item.unit} onChange={e => updateItem(idx, 'unit', e.target.value)} placeholder="ft" className="h-8" />
                            }
                          </td>
                          <td className="py-1 pr-2">
                            {isDepth
                              ? <span className="text-xs pl-2 text-blue-500 italic">↑ Rate &amp; Charges</span>
                              : <Input type="number" step="0.01" value={item.rate} onChange={e => updateItem(idx, 'rate', e.target.value)} placeholder="0" className="h-8" />
                            }
                          </td>
                          <td className="py-1 pr-2">
                            <span className={`font-medium ${isDepth ? 'text-blue-700' : ''}`}>₹{amt.toFixed(2)}</span>
                          </td>
                          <td className="py-1">
                            {!isDepth && (
                              <button type="button" onClick={() => removeItem(idx)} className="text-red-400 hover:text-red-600">
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <Button type="button" variant="outline" size="sm" onClick={addItem}>
                <Plus className="h-4 w-4 mr-1" />{t('add_row', lang)}
              </Button>

              <div className="flex items-center gap-4 justify-end">
                <div className="flex items-center gap-2">
                  <Label className="whitespace-nowrap">{t('discount', lang)} (₹)</Label>
                  <Input type="number" step="0.01" value={discount} onChange={e => setDiscount(e.target.value)} placeholder="0" className="w-32" />
                </div>
              </div>

              <div className="rounded-lg bg-green-50 border border-green-200 px-4 py-3 flex items-center justify-between">
                <span className="text-sm font-medium text-green-700">{t('grand_total', lang)}</span>
                <span className="text-lg font-bold text-green-800">₹{grandTotal.toFixed(2)}</span>
              </div>
            </TabsContent>
          </Tabs>
        </div>

        <DialogFooter className="mt-4 border-t pt-4">
          <Button type="button" variant="outline" onClick={onClose} disabled={loading}>Cancel</Button>
          <Button type="button" onClick={handleSave} disabled={loading} className={markComplete ? 'bg-green-600 hover:bg-green-700' : ''}>
            {loading ? 'Saving...' : markComplete ? '✓ Mark Completed' : 'Save Details'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Status Update Dialog ─────────────────────────────────────
function StatusDialog({ open, onClose, job, onSave, loading }) {
  const { lang } = useLang()
  const [newStatus, setNewStatus] = useState(job?.status || 'pending')
  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle>{t('update_job_status', lang)}</DialogTitle></DialogHeader>
        <div className="space-y-2 py-2">
          {STATUS_STAGES.map(s => (
            <button key={s.value} type="button" onClick={() => setNewStatus(s.value)}
              className={`w-full text-left px-4 py-3 rounded-lg border-2 transition-colors ${newStatus === s.value ? 'border-primary bg-primary/10' : 'border-transparent bg-muted/30 hover:bg-muted'}`}>
              <p className="font-medium text-sm">{s.label}</p>
              <p className="text-xs text-muted-foreground">{s.desc}</p>
            </button>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t('cancel', lang)}</Button>
          <Button onClick={() => onSave({ status: newStatus })} disabled={loading}>{t('update', lang)}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Main Page ─────────────────────────────────────────────────
export default function JobDetailPage() {
  const { lang } = useLang()
  const { id }   = useParams()
  const navigate = useNavigate()
  const qc       = useQueryClient()

  const [showAssignVehicle, setShowAssignVehicle]   = useState(false)
  const [showDrillDetails, setShowDrillDetails]     = useState(false)
  const [showMarkComplete, setShowMarkComplete]     = useState(false)
  const [showStatusDialog, setShowStatusDialog]     = useState(false)

  const { data: job, isLoading } = useQuery({
    queryKey: ['job', id],
    queryFn: () => jobsApi.getById(id).then(r => r.data),
  })

  const { data: invoices = [] } = useQuery({
    queryKey: ['job-invoices', id],
    queryFn: () => billingApi.getByJob(id).then(r => r.data || []),
  })

  const { data: vehicles = [] } = useQuery({ queryKey: ['vehicles-list'], queryFn: () => vehiclesApi.getAll().then(r => r.data || []) })
  const { data: drivers  = [] } = useQuery({ queryKey: ['drivers-list'],  queryFn: () => driversApi.getAll().then(r => r.data || []) })

  const updateJob = useMutation({
    mutationFn: (data) => jobsApi.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['job', id] })
      qc.invalidateQueries({ queryKey: ['jobs'] })
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] })
      qc.invalidateQueries({ queryKey: ['vehicles-summary'] })
      toast.success('Job updated successfully')
      setShowAssignVehicle(false)
      setShowDrillDetails(false)
      setShowMarkComplete(false)
      setShowStatusDialog(false)
    },
    onError: (e) => toast.error(e.message || 'Update failed'),
  })

  if (isLoading) return <LoadingSpinner />
  if (!job) return <div className="text-center py-16 text-muted-foreground">Job not found</div>

  // Any status at or beyond "completed" in the lifecycle
  const BILLED_STATUSES = ['completed', 'invoice_generated', 'partially_paid', 'fully_paid']
  const isCompleted       = BILLED_STATUSES.includes(job.status)
  const isPending         = job.status === 'pending'
  const isVehicleAssigned = ['vehicle_assigned', 'dispatched', 'in_progress', ...BILLED_STATUSES].includes(job.status)
  const canDispatch       = job.status === 'vehicle_assigned'
  const canStart          = job.status === 'dispatched'
  const canComplete       = job.status === 'in_progress'

  // Show {t('create_invoice', lang)} when job is completed (any post-completion status) AND either:
  //   a) No invoice exists yet, OR
  //   b) All existing invoices are ₹0 (created before measurements were entered)
  const hasInvoice        = invoices.length > 0
  const hasRealInvoice    = invoices.some(inv => Number(inv.final_amount) > 0)
  const canCreateBill     = isCompleted && !hasRealInvoice
  const isRegenerate      = hasInvoice && !hasRealInvoice  // ₹0 invoice exists → show "Regenerate"

  // Status progress bar
  const statusOrder = ['pending', 'vehicle_assigned', 'dispatched', 'in_progress', 'completed', 'invoice_generated', 'fully_paid']
  const currentIdx  = statusOrder.indexOf(job.status) >= 0 ? statusOrder.indexOf(job.status) : (job.status === 'partially_paid' ? 5 : -1)

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3 flex-wrap">
        <Button variant="ghost" onClick={() => navigate(-1)} className="gap-2"><ArrowLeft className="h-4 w-4" />{t('back', lang)}</Button>
        <div className="flex-1" />
        <JobStatusBadge status={job.status} />
        <Button variant="outline" size="sm" onClick={() => setShowStatusDialog(true)}>
          <Edit2 className="h-4 w-4 mr-1" />Update Status
        </Button>
      </div>

      {/* Progress indicator */}
      {job.status !== 'cancelled' && (
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {statusOrder.map((s, i) => (
            <React.Fragment key={s}>
              <div className={`flex items-center gap-1 shrink-0 ${i <= currentIdx ? 'text-primary' : 'text-muted-foreground/40'}`}>
                <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${i < currentIdx ? 'bg-primary text-primary-foreground' : i === currentIdx ? 'bg-primary/20 text-primary border-2 border-primary' : 'bg-muted'}`}>
                  {i < currentIdx ? '✓' : i + 1}
                </div>
                <span className="text-xs whitespace-nowrap">{STATUS_STAGES.find(ss => ss.value === s)?.label}</span>
              </div>
              {i < statusOrder.length - 1 && <div className={`h-0.5 flex-1 min-w-4 ${i < currentIdx ? 'bg-primary' : 'bg-muted'}`} />}
            </React.Fragment>
          ))}
        </div>
      )}

      {/* Quick Actions Banner */}
      <div className="flex flex-wrap gap-2">
        {isPending && !job.vehicle_id && (
          <div className="w-full rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 flex items-center gap-3">
            <AlertCircle className="h-5 w-5 text-orange-500 shrink-0" />
            <p className="text-sm text-orange-700 flex-1">No vehicle assigned yet.</p>
            <Button size="sm" onClick={() => setShowAssignVehicle(true)} className="bg-orange-600 hover:bg-orange-700 shrink-0">Assign Vehicle</Button>
          </div>
        )}
        {canCreateBill && (
          <div className="w-full rounded-lg border border-green-200 bg-green-50 px-4 py-3 flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 text-green-500 shrink-0" />
            <p className="text-sm text-green-700 flex-1">
              {isRegenerate
                ? <><strong>Measurements updated!</strong> Generate the invoice with the updated depth &amp; rate.</>
                : <><strong>Drilling completed!</strong> Generate the invoice for this customer.</>
              }
            </p>
            <Button size="sm" asChild className="bg-green-600 hover:bg-green-700 shrink-0">
              <Link to={`/billing?job=${job.id}&customer=${job.customer_id}`}>
                <FileText className="h-4 w-4 mr-1" />{isRegenerate ? 'Generate Invoice' : 'Create Invoice'}
              </Link>
            </Button>
          </div>
        )}
      </div>

      {/* Main Info */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            Job {job.job_number}
            {hasInvoice
              ? <BillingStatusBadge hasinvoice={true} />
              : isCompleted && <BillingStatusBadge hasinvoice={false} />}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-muted-foreground shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Customer</p>
                <Link to={`/customers/${job.customer_id}`} className="font-semibold hover:text-primary">{job.customers?.name}</Link>
                <p className="text-sm text-muted-foreground">{job.customers?.mobile}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Truck className="h-4 w-4 text-muted-foreground shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Vehicle</p>
                {job.vehicles
                  ? <><Link to={`/vehicles/${job.vehicle_id}`} className="font-medium hover:text-primary">{job.vehicles.name}</Link><p className="text-sm text-muted-foreground">{job.vehicles.reg_number}</p></>
                  : <span className="text-sm text-orange-600 font-medium">Not Assigned</span>
                }
              </div>
            </div>
            {job.drivers && (
              <div className="flex items-center gap-2">
                <User className="h-4 w-4 text-muted-foreground shrink-0" />
                <div>
                  <p className="text-xs text-muted-foreground">Driver</p>
                  <p className="font-medium">{job.drivers.name}</p>
                  <p className="text-sm text-muted-foreground">{job.drivers.mobile}</p>
                </div>
              </div>
            )}
          </div>
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-muted-foreground shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Booking Date</p>
                <p className="font-medium">{formatDate(job.job_date)}</p>
              </div>
            </div>
            {(job.location || job.village) && (
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-muted-foreground shrink-0" />
                <div>
                  <p className="text-xs text-muted-foreground">Site Location</p>
                  <p className="font-medium">{[job.location, job.village].filter(Boolean).join(', ')}</p>
                </div>
              </div>
            )}
            <div className="flex items-center gap-2">
              <Ruler className="h-4 w-4 text-muted-foreground shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Borewell Depth</p>
                <p className="text-xl font-bold text-blue-600">{job.total_depth_ft ? formatDepth(job.total_depth_ft) : 'Not recorded yet'}</p>
              </div>
            </div>
            {job.water_depth_ft > 0 && (
              <div className="flex items-center gap-2">
                <Droplets className="h-4 w-4 text-muted-foreground shrink-0" />
                <div>
                  <p className="text-xs text-muted-foreground">Water Found At</p>
                  <p className="font-medium">{formatDepth(job.water_depth_ft)}</p>
                </div>
              </div>
            )}
            {job.casing_depth_ft > 0 && (
              <div>
                <p className="text-xs text-muted-foreground">Casing Depth</p>
                <p className="font-medium">{formatDepth(job.casing_depth_ft)}</p>
              </div>
            )}
          </div>
        </CardContent>

        {/* Action Buttons */}
        <div className="px-6 pb-4 flex gap-2 flex-wrap border-t pt-3">
          {/* Vehicle assignment / change */}
          <Button variant="outline" size="sm" onClick={() => setShowAssignVehicle(true)}>
            <Truck className="h-4 w-4 mr-1" />{job.vehicle_id ? 'Change Vehicle' : 'Assign Vehicle'}
          </Button>

          {/* Dispatch */}
          {canDispatch && (
            <Button variant="outline" size="sm" onClick={() => updateJob.mutate({ status: 'dispatched' })} disabled={updateJob.isPending}>
              <Send className="h-4 w-4 mr-1" />Mark as Dispatched
            </Button>
          )}

          {/* Start drilling */}
          {canStart && (
            <Button variant="outline" size="sm" onClick={() => updateJob.mutate({ status: 'in_progress' })} disabled={updateJob.isPending}>
              <Wrench className="h-4 w-4 mr-1" />Mark In Progress
            </Button>
          )}

          {/* Update drilling measurements */}
          <Button variant="outline" size="sm" onClick={() => setShowDrillDetails(true)}>
            <Edit2 className="h-4 w-4 mr-1" />Update Measurements
          </Button>

          {/* Mark complete */}
          {canComplete && (
            <Button size="sm" onClick={() => setShowMarkComplete(true)} className="bg-green-600 hover:bg-green-700">
              <CheckCircle2 className="h-4 w-4 mr-1" />Mark as Completed
            </Button>
          )}

          {/* Create bill (also here as secondary) */}
          {canCreateBill && (
            <Button size="sm" asChild className={isRegenerate ? 'bg-blue-600 hover:bg-blue-700' : ''}>
              <Link to={`/billing?job=${job.id}&customer=${job.customer_id}`}>
                <FileText className="h-4 w-4 mr-1" />{isRegenerate ? 'Generate Invoice' : 'Create Invoice'}
              </Link>
            </Button>
          )}
        </div>
      </Card>

      {/* Pipe Usage */}
      {job.job_pipe_usage?.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><Package className="h-4 w-4" />Pipe Usage</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {job.job_pipe_usage.map(p => (
              <div key={p.id} className="flex items-center justify-between p-3 rounded-lg bg-muted/30">
                <div><p className="font-medium">{p.pipe_types?.name}</p><p className="text-sm text-muted-foreground">{p.pipe_types?.size}</p></div>
                <div className="text-right text-sm">
                  <p>Used: <span className="font-semibold">{p.quantity_used}</span></p>
                  <p className="text-muted-foreground">Returned: {p.quantity_returned}</p>
                  {p.quantity_damaged > 0 && <p className="text-red-600">Damaged: {p.quantity_damaged}</p>}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Invoice Section */}
      {hasInvoice && (
        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><FileText className="h-4 w-4" />Invoice</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {invoices.map(inv => (
              <Link key={inv.id} to={`/billing/${inv.id}`}>
                <div className="flex items-center justify-between p-3 rounded-lg bg-muted/30 hover:bg-muted/50 cursor-pointer">
                  <div>
                    <p className="font-semibold">{inv.invoice_number}</p>
                    <p className="text-sm text-muted-foreground">{formatDate(inv.invoice_date)}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold">{formatCurrency(inv.final_amount)}</p>
                    <InvoiceStatusBadge status={inv.status} />
                  </div>
                </div>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Notes */}
      {job.notes && (
        <Card><CardContent className="p-4"><p className="text-sm font-medium text-muted-foreground mb-1">Notes</p><p className="text-sm">{job.notes}</p></CardContent></Card>
      )}

      {/* Dialogs */}
      <AssignVehicleDialog
        open={showAssignVehicle}
        onClose={() => setShowAssignVehicle(false)}
        job={job}
        vehicles={vehicles}
        drivers={drivers}
        onSave={(data) => updateJob.mutate(data)}
        loading={updateJob.isPending}
      />

      <DrillDetailsModal
        open={showDrillDetails}
        onClose={() => setShowDrillDetails(false)}
        job={job}
        onSave={(data) => updateJob.mutate(data)}
        loading={updateJob.isPending}
        markComplete={false}
      />

      <DrillDetailsModal
        open={showMarkComplete}
        onClose={() => setShowMarkComplete(false)}
        job={job}
        onSave={(data) => updateJob.mutate(data)}
        loading={updateJob.isPending}
        markComplete={true}
      />

      <StatusDialog
        open={showStatusDialog}
        onClose={() => setShowStatusDialog(false)}
        job={job}
        onSave={(data) => updateJob.mutate(data)}
        loading={updateJob.isPending}
      />
    </div>
  )
}
