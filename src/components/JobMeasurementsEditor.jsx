import React from 'react'
import {
  calcSlabLineAmount,
  calcDrillingAmount,
  parseSlabs,
  validateSlabs,
  parseCostRate,
  calcMaterialItemCostProfit,
  summarizeMaterialCosts,
} from '@/lib/drilling'
import { formatCurrency, todayLocalISO, toDateInputValue } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Plus, Trash2 } from 'lucide-react'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

export const DEFAULT_MATERIALS = [
  { name: 'Depth',      qty: '', unit: 'ft',  rate: '', cost_rate: '', amount: '' }, // always auto-synced from Rate & Charges
  { name: 'Recutting',  qty: '', unit: 'ft',  rate: '', cost_rate: '', amount: '' },
  { name: 'Flushing',   qty: '', unit: 'ft',  rate: '', cost_rate: '', amount: '' },
  { name: 'Welding',    qty: '', unit: 'nos', rate: '', cost_rate: '', amount: '' },
  { name: 'Filter',     qty: '', unit: 'nos', rate: '', cost_rate: '', amount: '' },
  { name: 'PVC 8"',     qty: '', unit: 'ft',  rate: '', cost_rate: '', amount: '' },
  { name: 'PVC 9"',     qty: '', unit: 'ft',  rate: '', cost_rate: '', amount: '' },
  { name: 'MS 8/9"',    qty: '', unit: 'ft',  rate: '', cost_rate: '', amount: '' },
  { name: 'MS 6"',      qty: '', unit: 'ft',  rate: '', cost_rate: '', amount: '' },
  { name: 'MS 6.5"',    qty: '', unit: 'ft',  rate: '', cost_rate: '', amount: '' },
  { name: 'Casing',     qty: '', unit: 'ft',  rate: '', cost_rate: '', amount: '' },
  { name: 'Additional', qty: '', unit: 'nos', rate: '', cost_rate: '', amount: '' },
]

export function isDepthRow(item) {
  const n = (item?.name || '').toLowerCase().trim()
  return n === 'depth' || n.startsWith('drill')
}

export function normalizeLineItems(savedItems) {
  if (!savedItems || savedItems.length === 0) return DEFAULT_MATERIALS.map(m => ({ ...m }))
  const withCost = savedItems.map(it => ({
    ...it,
    cost_rate: it?.cost_rate !== undefined && it?.cost_rate !== null && it?.cost_rate !== '' ? String(it.cost_rate) : '',
    // Clear persisted amount on non-depth rows so live qty × sellingRate always drives calculations
    amount: isDepthRow(it) ? (it?.amount ?? '') : '',
  }))
  const depthIdx = withCost.findIndex(it => isDepthRow(it))
  if (depthIdx === -1) {
    return [{ name: 'Depth', qty: '', unit: 'ft', rate: '', cost_rate: '', amount: '' }, ...withCost]
  }
  if (depthIdx === 0) return withCost
  const result = [...withCost]
  const [depthRow] = result.splice(depthIdx, 1)
  return [depthRow, ...result]
}

export function createInitialMeasurements(job = null, defaultDate = null, options = {}) {
  const { markComplete = false } = options || {}
  let parsedMaterials = null
  try {
    parsedMaterials = job?.materials ? JSON.parse(job.materials) : null
  } catch {
    parsedMaterials = null
  }

  const savedStart      = toDateInputValue(job?.drilling_start_date)
  const savedCompletion = toDateInputValue(job?.completion_date)
  const savedJobDate    = toDateInputValue(job?.job_date)
  const fallbackDate    = toDateInputValue(defaultDate) || savedJobDate || todayLocalISO()

  // New borewell: default BOTH Drilling Start Date & Completion Date to Booking Date.
  // Marking an existing job Complete: keep saved dates if present, else default to Booking Date.
  // Editing an existing job: preserve saved DB dates strictly without silently injecting today's date.
  const drillingStartDate = !job
    ? fallbackDate
    : markComplete
      ? (savedStart || savedJobDate || fallbackDate)
      : savedStart

  const completionDate = !job
    ? fallbackDate
    : markComplete
      ? (savedCompletion || savedJobDate || fallbackDate)
      : savedCompletion

  return {
    drillingStartDate,
    completionDate,
    totalDepth:        job?.total_depth_ft ?? '',
    waterDepth:        job?.water_depth_ft ?? '',
    casingDepth:       job?.casing_depth_ft ?? '',
    notes:             job?.notes || '',
    rateMode:          job?.drilling_rate_mode || 'single',
    singleRate:        job?.drilling_rate ?? '',
    manualAmount:      job?.drilling_amount ?? '',
    slabs:             parseSlabs(job?.rate_slabs),
    lineItems:         normalizeLineItems(parsedMaterials),
    discount:          job?.discount ?? '',
  }
}

export function computeMeasurementTotals(m) {
  const depth = parseFloat(m?.totalDepth) || 0
  const drillingAmount = calcDrillingAmount({
    rateMode:     m?.rateMode || 'single',
    depth,
    singleRate:   m?.singleRate,
    slabs:        m?.slabs || [],
    manualAmount: m?.manualAmount,
  })
  const materialsSubtotal = (m?.lineItems || [])
    .filter(item => !isDepthRow(item))
    .reduce((s, item) => s + (parseFloat(item.qty) || 0) * (parseFloat(item.rate) || 0), 0)
  const grandTotal = drillingAmount + materialsSubtotal - (parseFloat(m?.discount) || 0)
  return { depth, drillingAmount, materialsSubtotal, grandTotal }
}

export function hasAnyMeasurementInput(m) {
  if (!m) return false
  if (parseFloat(m.totalDepth) > 0 || parseFloat(m.waterDepth) > 0 || parseFloat(m.casingDepth) > 0) return true
  if (parseFloat(m.singleRate) > 0 || parseFloat(m.manualAmount) > 0 || parseFloat(m.discount) > 0) return true
  if (m.rateMode === 'slabs' && (m.slabs || []).some(s => parseFloat(s.to) > 0 || parseFloat(s.rate) > 0)) return true
  if ((m.lineItems || []).some(it => !isDepthRow(it) && (parseFloat(it.qty) > 0 || parseFloat(it.rate) > 0))) return true
  return false
}

export function validateMeasurements(m, { requireDepth = false } = {}) {
  const depth = parseFloat(m?.totalDepth)
  if (requireDepth && (!Number.isFinite(depth) || depth <= 0)) {
    return 'Total depth is required to mark as completed'
  }
  if (m?.totalDepth !== '' && m?.totalDepth != null && (!Number.isFinite(depth) || depth <= 0)) {
    return 'Total drilling depth must be greater than zero'
  }
  if (m?.rateMode === 'single' && parseFloat(m?.singleRate) > 0 && (!Number.isFinite(depth) || depth <= 0)) {
    return 'Enter Total Drilling Depth (ft) when specifying Rate/Ft'
  }
  if (m?.rateMode === 'slabs') {
    const anySlabEntered = (m?.slabs || []).some(s => s.to !== '' || s.rate !== '')
    if (anySlabEntered) {
      const slabErrs = validateSlabs(m.slabs || [])
      if (slabErrs.length > 0) return slabErrs[0]
    }
  }
  for (const it of (m?.lineItems || [])) {
    if (isDepthRow(it)) continue
    if (it.cost_rate !== '' && it.cost_rate !== null && it.cost_rate !== undefined) {
      const c = Number(it.cost_rate)
      if (!Number.isFinite(c) || c < 0) {
        return `My Cost Rate for "${it.name || 'material'}" must be 0 or greater`
      }
    }
  }
  return null
}

/**
 * Build the exact `borewell_jobs` columns payload (100% compatible with
 * BillingPage, InvoiceDetailPage, and Depth × Rate extraction).
 */
export function buildMeasurementsPayload(m, { includeNotes = false } = {}) {
  const { depth, drillingAmount } = computeMeasurementTotals(m)
  const rateMode = m?.rateMode || 'single'

  const normalizedItems = (m?.lineItems || []).map(item => {
    if (!isDepthRow(item)) {
      const parsedCost = parseCostRate(item.cost_rate)
      const cleaned = {
        ...item,
        cost_rate: parsedCost !== null ? parsedCost : '',
      }
      return cleaned
    }
    if (rateMode === 'single') {
      return {
        ...item,
        name:   'Depth',
        qty:    String(depth || ''),
        unit:   'ft',
        rate:   String(parseFloat(m.singleRate) || ''),
        amount: String(drillingAmount),
      }
    }
    if (rateMode === 'slabs') {
      const effectiveRate = depth > 0 ? drillingAmount / depth : 0
      return {
        ...item,
        name:   'Depth',
        qty:    String(depth || ''),
        unit:   'ft',
        rate:   String(Number(effectiveRate.toFixed(4))),
        amount: String(drillingAmount),
      }
    }
    return {
      ...item,
      name:   'Depth',
      qty:    '1',
      unit:   'job',
      rate:   String(drillingAmount),
      amount: String(drillingAmount),
    }
  })

  const payload = {
    drilling_start_date: toDateInputValue(m.drillingStartDate) || null,
    completion_date:     toDateInputValue(m.completionDate) || null,
    total_depth_ft:      m.totalDepth !== '' && m.totalDepth != null ? parseFloat(m.totalDepth) : null,
    water_depth_ft:      m.waterDepth !== '' && m.waterDepth != null ? parseFloat(m.waterDepth) : null,
    casing_depth_ft:     m.casingDepth !== '' && m.casingDepth != null ? parseFloat(m.casingDepth) : null,
    drilling_rate_mode:  rateMode,
    drilling_rate:       rateMode === 'single' && parseFloat(m.singleRate) > 0 ? parseFloat(m.singleRate) : null,
    drilling_amount:     drillingAmount > 0 ? drillingAmount : null,
    rate_slabs:          JSON.stringify(m.slabs || []),
    materials:           JSON.stringify(normalizedItems),
    discount:            parseFloat(m.discount) || 0,
  }
  if (includeNotes) payload.notes = m.notes
  return payload
}

/**
 * Reusable 3-tab Borewell Drilling Measurements Editor
 * (Drilling Info | Rate & Charges | Materials).
 * Shared between Add New Borewell (when status = Completed) and JobDetailPage.
 */
export default function JobMeasurementsEditor({
  value,
  onChange,
  showNotes = false,
  requireDepth = false,
  defaultTab = 'drilling',
}) {
  const { lang } = useLang()
  const m = value
  const setField = (k, v) => onChange({ ...m, [k]: v })

  const { depth, drillingAmount, grandTotal } = computeMeasurementTotals(m)
  const materialCostSummary = summarizeMaterialCosts((m.lineItems || []).filter(it => !isDepthRow(it)))
  const anySlabEntered = m.rateMode === 'slabs' && (m.slabs || []).some(s => s.to !== '' || s.rate !== '')
  const slabErrors = anySlabEntered ? validateSlabs(m.slabs || []) : []

  function updateSlab(idx, key, val) {
    setField('slabs', (m.slabs || []).map((s, i) => (i === idx ? { ...s, [key]: val } : s)))
  }
  function addSlab() {
    setField('slabs', [...(m.slabs || []), { from: '', to: '', rate: '' }])
  }
  function removeSlab(idx) {
    setField('slabs', (m.slabs || []).filter((_, i) => i !== idx))
  }

  function updateItem(idx, key, val) {
    setField('lineItems', (m.lineItems || []).map((item, i) => {
      if (i !== idx) return item
      const next = { ...item, [key]: val }
      if (key === 'qty' || key === 'rate') next.amount = ''
      return next
    }))
  }
  function addItem() {
    setField('lineItems', [...(m.lineItems || []), { name: '', qty: '', unit: '', rate: '', cost_rate: '' }])
  }
  function removeItem(idx) {
    setField('lineItems', (m.lineItems || []).filter((_, i) => i !== idx))
  }

  const ratePerFtLabel = t('rate_per_ft', lang)
  const rateFtLabel    = t('rate_ft', lang)
  const amountLabel    = t('amount', lang)
  const discountLabel  = t('discount', lang)
  const addRowLabel    = String(t('add_row', lang)).replace(/^\+\s*/, '')

  return (
    <Tabs defaultValue={defaultTab} className="w-full">
      <TabsList className="w-full mb-4">
        <TabsTrigger value="drilling" className="flex-1">{t('drilling_info', lang)}</TabsTrigger>
        <TabsTrigger value="rates" className="flex-1">{t('rate_charges', lang)}</TabsTrigger>
        <TabsTrigger value="materials" className="flex-1">{t('materials', lang)}</TabsTrigger>
      </TabsList>

      {/* ── Tab 1: Drilling Info ── */}
      <TabsContent value="drilling" className="space-y-4 px-1">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <Label>{t('drilling_start_date', lang)}</Label>
            <Input type="date" value={m.drillingStartDate} onChange={e => setField('drillingStartDate', e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>{t('completion_date', lang)}</Label>
            <Input type="date" value={m.completionDate} onChange={e => setField('completionDate', e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Total Drilling Depth (ft) {requireDepth && <span className="text-red-500">*</span>}</Label>
            <Input type="number" step="0.01" value={m.totalDepth} onChange={e => setField('totalDepth', e.target.value)} placeholder="e.g. 300" />
          </div>
          <div className="space-y-1">
            <Label>{t('water_found_depth', lang)}</Label>
            <Input type="number" step="0.01" value={m.waterDepth} onChange={e => setField('waterDepth', e.target.value)} placeholder="Depth (ft)" />
          </div>
          <div className="space-y-1">
            <Label>{t('casing_depth', lang)}</Label>
            <Input type="number" step="0.01" value={m.casingDepth} onChange={e => setField('casingDepth', e.target.value)} placeholder="Depth (ft)" />
          </div>
        </div>
        {showNotes && (
          <div className="space-y-1">
            <Label>Notes</Label>
            <Textarea value={m.notes} onChange={e => setField('notes', e.target.value)} rows={3} />
          </div>
        )}
      </TabsContent>

      {/* ── Tab 2: Rate & Charges ── */}
      <TabsContent value="rates" className="space-y-4 px-1">
        <div className="space-y-1">
          <Label>{t('rate_mode', lang)}</Label>
          <div className="flex gap-2">
            {[['single', t('single_rate', lang)], ['slabs', t('multiple_slabs', lang)], ['manual', t('manual_amount', lang)]].map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setField('rateMode', val)}
                className={`flex-1 px-3 py-2 rounded-md border text-sm font-medium transition-colors ${m.rateMode === val ? 'border-primary bg-primary/10 text-primary' : 'border-input bg-background hover:bg-muted'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {m.rateMode === 'single' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label>{t('total_depth', lang)} (ft)</Label>
              <Input type="number" step="0.01" value={m.totalDepth} onChange={e => setField('totalDepth', e.target.value)} placeholder="e.g. 340" />
            </div>
            <div className="space-y-1">
              <Label>{ratePerFtLabel}</Label>
              <Input type="number" step="0.01" value={m.singleRate} onChange={e => setField('singleRate', e.target.value)} placeholder="e.g. 130" />
            </div>
          </div>
        )}

        {m.rateMode === 'slabs' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3 rounded-md bg-muted/50 border px-3 py-2">
              <span className="text-sm font-medium whitespace-nowrap">Drilling Depth (ft):</span>
              <Input
                type="number"
                step="0.01"
                value={m.totalDepth}
                onChange={e => setField('totalDepth', e.target.value)}
                placeholder="Enter total depth"
                className="h-8 w-36"
              />
              {depth <= 0 && (
                <span className="text-xs text-amber-600 dark:text-amber-400">⚠ Enter depth to see slab amounts</span>
              )}
            </div>

            {slabErrors.length > 0 && (
              <div className="rounded-md bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 px-3 py-2 space-y-0.5">
                {slabErrors.map((err, i) => (
                  <p key={i} className="text-xs text-red-600 dark:text-red-400">⚠ {err}</p>
                ))}
              </div>
            )}

            <div className="grid grid-cols-4 gap-2 text-xs font-medium text-muted-foreground px-1">
              <span>{t('from_ft', lang)}</span>
              <span>{t('to_ft', lang)}</span>
              <span>{rateFtLabel}</span>
              <span>{amountLabel}</span>
            </div>
            {(m.slabs || []).map((slab, idx) => {
              const from = parseFloat(slab.from) || 0
              const to   = parseFloat(slab.to) || 0
              const rate = parseFloat(slab.rate) || 0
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
                    {(m.slabs || []).length > 1 && (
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

        {m.rateMode === 'manual' && (
          <div className="space-y-1">
            <Label>{t('custom_drilling_amount', lang)} (₹)</Label>
            <Input type="number" step="0.01" value={m.manualAmount} onChange={e => setField('manualAmount', e.target.value)} placeholder="Enter total amount" />
          </div>
        )}

        <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 px-4 py-3 flex items-center justify-between">
          <span className="text-sm font-medium text-blue-700 dark:text-blue-300">{t('drilling_amount', lang)}</span>
          <span className="text-lg font-bold text-blue-800 dark:text-blue-200">₹{drillingAmount.toFixed(2)}</span>
        </div>
      </TabsContent>

      {/* ── Tab 3: Materials ── */}
      <TabsContent value="materials" className="space-y-4 px-1">
        <div className="rounded-md bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 px-3 py-2 text-xs text-blue-700 dark:text-blue-300">
          💡 <strong>Depth</strong> is auto-calculated from Rate &amp; Charges tab ({m.rateMode === 'slabs' ? 'Multiple Slabs' : m.rateMode === 'manual' ? 'Manual Amount' : 'Single Rate'}).
          Enter customer selling rates below, and optionally enter <strong>My Cost Rate (₹)</strong> to auto-calculate <strong>My Margin (₹)</strong> and actual material cost (leave blank for default 100% calculation; enter 0 for zero-cost items).
        </div>

        {/* Desktop / Tablet Table (no horizontal scroll on desktop) */}
        <div className="hidden md:block overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm border-collapse">
            <thead className="bg-muted/40">
              <tr className="border-b">
                <th className="text-left px-2.5 py-2 font-medium text-muted-foreground min-w-[145px]">{t('item_name', lang)}</th>
                <th className="text-left px-2 py-2 font-medium text-muted-foreground w-[84px]">{t('qty_ft', lang)}</th>
                <th className="text-left px-2 py-2 font-medium text-muted-foreground w-[70px]">{t('unit', lang)}</th>
                <th className="text-left px-2 py-2 font-medium text-muted-foreground w-[112px]">Selling Rate (₹)</th>
                <th className="text-left px-2 py-2 font-medium text-amber-600 dark:text-amber-400 w-[116px]">My Cost Rate (₹)</th>
                <th className="text-right px-2.5 py-2 font-medium text-emerald-700 dark:text-emerald-400 min-w-[140px]">My Margin (₹)</th>
                <th className="text-right px-2.5 py-2 font-medium text-muted-foreground min-w-[130px]">Customer Amt (₹)</th>
                <th className="w-9 px-1"></th>
              </tr>
            </thead>
            <tbody>
              {(m.lineItems || []).map((item, idx) => {
                const isDepth = isDepthRow(item)
                const matCalc = isDepth ? null : calcMaterialItemCostProfit(item)
                const amt = isDepth ? drillingAmount : matCalc.customerAmount
                const unitSuffix = item.unit ? `/${item.unit}` : ''
                const isLoss = !isDepth && matCalc?.hasCostRate && Number(matCalc.marginPerUnit) < 0
                return (
                  <tr key={idx} className={`border-b last:border-b-0 border-muted/60 ${isDepth ? 'bg-blue-50/50 dark:bg-blue-900/10' : ''}`}>
                    <td className="py-1.5 px-2.5">
                      {isDepth
                        ? <span className="text-sm font-semibold text-blue-700 dark:text-blue-400 flex items-center gap-1">
                            Depth <span className="text-xs font-normal text-blue-500">(auto)</span>
                          </span>
                        : <Input value={item.name} onChange={e => updateItem(idx, 'name', e.target.value)} placeholder="Item name" className="h-8" />
                      }
                    </td>
                    <td className="py-1.5 px-2">
                      {isDepth
                        ? <span className="text-sm pl-1 text-muted-foreground">{m.totalDepth || '—'}</span>
                        : <Input type="number" step="0.01" value={item.qty} onChange={e => updateItem(idx, 'qty', e.target.value)} placeholder="0" className="h-8" />
                      }
                    </td>
                    <td className="py-1.5 px-2">
                      {isDepth
                        ? <span className="text-sm pl-1 text-muted-foreground">ft</span>
                        : <Input value={item.unit} onChange={e => updateItem(idx, 'unit', e.target.value)} placeholder="ft" className="h-8" />
                      }
                    </td>
                    <td className="py-1.5 px-2">
                      {isDepth
                        ? <span className="text-xs text-blue-500 italic">↑ Rate &amp; Charges</span>
                        : <Input type="number" step="0.01" value={item.rate} onChange={e => updateItem(idx, 'rate', e.target.value)} placeholder="0" className="h-8" />
                      }
                    </td>
                    <td className="py-1.5 px-2">
                      {isDepth
                        ? <span className="text-xs pl-1 text-muted-foreground">—</span>
                        : <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.cost_rate ?? ''}
                            onChange={e => updateItem(idx, 'cost_rate', e.target.value)}
                            placeholder="Optional"
                            className="h-8 border-amber-500/30 focus-visible:ring-amber-500/40"
                          />
                      }
                    </td>
                    <td className="py-1.5 px-2.5 text-right tabular-nums">
                      {isDepth || !matCalc?.hasCostRate ? (
                        <span className="text-xs text-muted-foreground">—</span>
                      ) : (
                        <div className="inline-flex flex-col items-end rounded-md bg-muted/40 px-2 py-1 border border-border/50 min-w-[118px]">
                          <span className={`text-xs font-semibold leading-tight ${isLoss ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
                            {formatCurrency(matCalc.marginPerUnit)}{unitSuffix}
                            {isLoss && <span className="ml-1 text-[10px] font-bold uppercase">(Loss)</span>}
                          </span>
                          {matCalc.hasCustomCost ? (
                            <span className={`text-[10.5px] leading-tight mt-0.5 font-medium ${Number(matCalc.totalMargin) >= 0 ? 'text-emerald-600/90 dark:text-emerald-400/90' : 'text-red-500'}`}>
                              Total: {formatCurrency(matCalc.totalMargin)}
                            </span>
                          ) : (
                            <span className="text-[10px] text-muted-foreground leading-tight mt-0.5">
                              Enter qty for total
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-1.5 px-2.5 text-right">
                      <div className={`font-medium tabular-nums ${isDepth ? 'text-blue-700 dark:text-blue-400' : ''}`}>
                        {formatCurrency(amt)}
                      </div>
                      {!isDepth && matCalc?.hasCustomCost && (
                        <div className="text-[10.5px] leading-tight tabular-nums mt-0.5 text-muted-foreground">
                          Cost: <span className="text-amber-600 dark:text-amber-400 font-medium">{formatCurrency(matCalc.actualCost)}</span>
                          {matCalc.marginPct !== null && (
                            <span className={`ml-1 font-medium ${matCalc.marginPct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                              ({matCalc.marginPct}%)
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-1.5 px-1 text-center">
                      {!isDepth && (
                        <button type="button" onClick={() => removeItem(idx)} className="text-red-400 hover:text-red-600 p-1" aria-label={`Remove ${item.name || 'material row'}`}>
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

        {/* Mobile Vertical Cards (clean vertical scroll, zero horizontal clipping) */}
        <div className="md:hidden space-y-2.5">
          {(m.lineItems || []).map((item, idx) => {
            const isDepth = isDepthRow(item)
            const matCalc = isDepth ? null : calcMaterialItemCostProfit(item)
            const amt = isDepth ? drillingAmount : matCalc.customerAmount
            const unitSuffix = item.unit ? `/${item.unit}` : ''
            const isLoss = !isDepth && matCalc?.hasCostRate && Number(matCalc.marginPerUnit) < 0

            if (isDepth) {
              return (
                <div key={idx} className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/60 dark:bg-blue-950/30 p-3 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-blue-700 dark:text-blue-400">
                      Depth <span className="text-xs font-normal text-blue-500">(auto from Rate &amp; Charges)</span>
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">{m.totalDepth ? `${m.totalDepth} ft` : 'Depth not entered yet'}</p>
                  </div>
                  <p className="font-bold text-blue-700 dark:text-blue-400 tabular-nums">{formatCurrency(amt)}</p>
                </div>
              )
            }

            return (
              <div key={idx} className="rounded-lg border bg-card p-3 space-y-2.5">
                <div className="flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <Label className="text-[11px] text-muted-foreground">{t('item_name', lang)}</Label>
                    <Input value={item.name} onChange={e => updateItem(idx, 'name', e.target.value)} placeholder="Item name" className="h-8 mt-0.5" />
                  </div>
                  <button
                    type="button"
                    onClick={() => removeItem(idx)}
                    className="text-red-400 hover:text-red-600 p-1.5 mt-4 shrink-0"
                    aria-label={`Remove ${item.name || 'material row'}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-[11px] text-muted-foreground">{t('qty_ft', lang)}</Label>
                    <Input type="number" step="0.01" value={item.qty} onChange={e => updateItem(idx, 'qty', e.target.value)} placeholder="0" className="h-8 mt-0.5" />
                  </div>
                  <div>
                    <Label className="text-[11px] text-muted-foreground">{t('unit', lang)}</Label>
                    <Input value={item.unit} onChange={e => updateItem(idx, 'unit', e.target.value)} placeholder="ft" className="h-8 mt-0.5" />
                  </div>
                  <div>
                    <Label className="text-[11px] text-muted-foreground">Selling Rate (₹)</Label>
                    <Input type="number" step="0.01" value={item.rate} onChange={e => updateItem(idx, 'rate', e.target.value)} placeholder="0" className="h-8 mt-0.5" />
                  </div>
                  <div>
                    <Label className="text-[11px] text-amber-600 dark:text-amber-400">My Cost Rate (₹)</Label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={item.cost_rate ?? ''}
                      onChange={e => updateItem(idx, 'cost_rate', e.target.value)}
                      placeholder="Optional"
                      className="h-8 mt-0.5 border-amber-500/30 focus-visible:ring-amber-500/40"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t text-xs tabular-nums">
                  <div>
                    <span className="text-muted-foreground">My Margin: </span>
                    {!matCalc?.hasCostRate ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <span className={`font-semibold ${isLoss ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
                        {formatCurrency(matCalc.marginPerUnit)}{unitSuffix}
                        {isLoss ? ' (Loss)' : ''}
                        {matCalc.hasCustomCost ? ` · Total ${formatCurrency(matCalc.totalMargin)}` : ''}
                      </span>
                    )}
                  </div>
                  <div className="text-right">
                    <span className="text-muted-foreground">Amt: </span>
                    <span className="font-semibold">{formatCurrency(amt)}</span>
                    {matCalc?.hasCustomCost && (
                      <span className="text-[11px] text-amber-600 dark:text-amber-400 ml-1.5">
                        (Cost {formatCurrency(matCalc.actualCost)})
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        <Button type="button" variant="outline" size="sm" onClick={addItem}>
          <Plus className="h-4 w-4 mr-1" />{addRowLabel}
        </Button>

        <div className="flex items-center gap-4 justify-end">
          <div className="flex items-center gap-2">
            <Label className="whitespace-nowrap">{discountLabel}</Label>
            <Input type="number" step="0.01" value={m.discount} onChange={e => setField('discount', e.target.value)} placeholder="0" className="w-32" />
          </div>
        </div>

        <div className="rounded-lg bg-green-50 dark:bg-green-950/40 border border-green-200 dark:border-green-900 px-4 py-3 flex items-center justify-between">
          <span className="text-sm font-medium text-green-700 dark:text-green-300">{t('grand_total', lang)}</span>
          <span className="text-lg font-bold text-green-800 dark:text-green-200 tabular-nums">{formatCurrency(grandTotal)}</span>
        </div>

        {materialCostSummary.hasCustomCosts && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] px-4 py-3 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
              Material Cost &amp; Margin Summary ({materialCostSummary.customCostItemCount} {materialCostSummary.customCostItemCount === 1 ? 'item' : 'items'})
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
              <div>
                <p className="text-muted-foreground">Customer Selling</p>
                <p className="font-semibold text-sm">{formatCurrency(materialCostSummary.materialSellingAmt)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Actual Cost</p>
                <p className="font-semibold text-sm text-amber-600 dark:text-amber-400">{formatCurrency(materialCostSummary.actualMaterialCost)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Total Material Margin</p>
                <p className={`font-bold text-sm ${materialCostSummary.materialProfit >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                  {formatCurrency(materialCostSummary.materialProfit)}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Margin %</p>
                <p className={`font-bold text-sm ${(materialCostSummary.marginPct ?? 0) >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                  {materialCostSummary.marginPct !== null ? `${materialCostSummary.marginPct}%` : '—'}
                </p>
              </div>
            </div>
          </div>
        )}
      </TabsContent>
    </Tabs>
  )
}
