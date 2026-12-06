import React, { useState, useMemo, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { inventoryApi, vehiclesApi } from '@/lib/api'
import {
  GODOWN_ID,
  isGodownLocation,
  getActivePipeTypes,
  buildGodownStockRows,
  buildVehicleStockRows,
  buildConsolidatedStock,
  getLocationAvailableQty,
  getTxnSourceLabel,
  getTxnDestLabel,
  filterPipeTransactions,
  formatPipeQty,
  getTxnMeta,
  getTxnDateISO,
  validateAddStock,
  validateStockAdjustment,
  validateTransfer,
  validateNewPipeType,
} from '@/lib/pipeInventory'
import { makeRequestId } from '@/components/FuelQuickFields'
import PageHeader from '@/components/PageHeader'
import LoadingSpinner from '@/components/LoadingSpinner'
import EmptyState from '@/components/EmptyState'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import {
  Package, Plus, Minus, ArrowRightLeft, History, Truck, Warehouse,
  ChevronDown, ChevronRight, Archive, X, AlertCircle
} from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'
import { formatDate, todayLocalISO } from '@/lib/format'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

// Targeted invalidation — refetches ONLY affected inventory queries (never pipe-types/categories)
function invalidatePipeQueries(qc, opts = {}) {
  const {
    touchedGodown = true,
    touchedVehicleIds = null, // null = all vehicles, [] = none, ['v1', ...] = specific vehicles
    includeMetadata = false,
  } = opts
  if (touchedGodown) {
    qc.invalidateQueries({ queryKey: ['godown-stock'] })
  }
  if (touchedVehicleIds === null) {
    qc.invalidateQueries({ queryKey: ['all-vehicle-stock'] })
    qc.invalidateQueries({ queryKey: ['vehicle-pipe-stock'] })
  } else if (Array.isArray(touchedVehicleIds) && touchedVehicleIds.length > 0) {
    qc.invalidateQueries({ queryKey: ['all-vehicle-stock'] })
    for (const vid of touchedVehicleIds) {
      qc.invalidateQueries({ queryKey: ['vehicle-pipe-stock', vid] })
    }
  }
  qc.invalidateQueries({ queryKey: ['pipe-transactions'] })
  if (includeMetadata) {
    qc.invalidateQueries({ queryKey: ['pipe-types'] })
    qc.invalidateQueries({ queryKey: ['pipe-categories'] })
  }
}

function patchGodownCache(qc, pipeTypeId, nextQty, pipeTypeObj = null) {
  const safeQty = Math.max(0, Number(Number(nextQty).toFixed(2)))
  qc.setQueryData(['godown-stock'], (old) => {
    const prevList = Array.isArray(old?.data) ? old.data : []
    const idx = prevList.findIndex(r => r.pipe_type_id === pipeTypeId)
    let nextList
    if (idx >= 0) {
      nextList = prevList.map((r, i) => (i === idx ? { ...r, current_qty: safeQty, total_qty: safeQty } : r))
    } else {
      nextList = [
        ...prevList,
        {
          id: `opt_godown_${pipeTypeId}`,
          pipe_type_id: pipeTypeId,
          current_qty: safeQty,
          total_qty: safeQty,
          pipe_types: pipeTypeObj ? { name: pipeTypeObj.name, size: pipeTypeObj.size } : null,
        },
      ]
    }
    return { ...(old || { error: null }), data: nextList }
  })
}

function patchVehicleStockCache(qc, vehicleId, pipeTypeId, nextQty, pipeTypeObj = null, vehicleObj = null) {
  const safeQty = Math.max(0, Number(Number(nextQty).toFixed(2)))
  qc.setQueryData(['all-vehicle-stock'], (old) => {
    const prevList = Array.isArray(old) ? old : []
    const idx = prevList.findIndex(r => r.vehicle_id === vehicleId && r.pipe_type_id === pipeTypeId)
    if (idx >= 0) {
      return prevList.map((r, i) => (i === idx ? { ...r, current_qty: safeQty } : r))
    }
    return [
      ...prevList,
      {
        id: `opt_veh_${vehicleId}_${pipeTypeId}`,
        vehicle_id: vehicleId,
        pipe_type_id: pipeTypeId,
        current_qty: safeQty,
        pipe_types: pipeTypeObj ? { name: pipeTypeObj.name, size: pipeTypeObj.size, unit: pipeTypeObj.unit } : null,
        vehicles: vehicleObj ? { name: vehicleObj.name, reg_number: vehicleObj.reg_number } : null,
      },
    ]
  })
  // Also keep individual vehicle detail cache synchronized if loaded
  qc.setQueryData(['vehicle-pipe-stock', vehicleId], (old) => {
    if (!Array.isArray(old)) return old
    const idx = old.findIndex(r => r.pipe_type_id === pipeTypeId)
    if (idx >= 0) return old.map((r, i) => (i === idx ? { ...r, current_qty: safeQty } : r))
    return [
      ...old,
      {
        id: `opt_veh_${vehicleId}_${pipeTypeId}`,
        vehicle_id: vehicleId,
        pipe_type_id: pipeTypeId,
        current_qty: safeQty,
        pipe_types: pipeTypeObj ? { name: pipeTypeObj.name, size: pipeTypeObj.size, unit: pipeTypeObj.unit } : null,
      },
    ]
  })
}

function prependConfirmedTransactions(qc, txRows = [], pipeTypes = [], vehicles = []) {
  if (!Array.isArray(txRows) || txRows.length === 0) return
  const ptMap = new Map((pipeTypes || []).map(p => [p.id, p]))
  const vMap  = new Map((vehicles  || []).map(v => [v.id, v]))
  const enriched = txRows.map(tx => ({
    ...tx,
    pipe_types: tx.pipe_types || (ptMap.get(tx.pipe_type_id) ? { name: ptMap.get(tx.pipe_type_id).name, size: ptMap.get(tx.pipe_type_id).size } : null),
    vehicles:   tx.vehicles   || (tx.source_vehicle_id && vMap.get(tx.source_vehicle_id) ? { name: vMap.get(tx.source_vehicle_id).name, reg_number: vMap.get(tx.source_vehicle_id).reg_number } : null),
    dest:       tx.dest       || (tx.dest_vehicle_id   && vMap.get(tx.dest_vehicle_id)   ? { name: vMap.get(tx.dest_vehicle_id).name,   reg_number: vMap.get(tx.dest_vehicle_id).reg_number }   : null),
  }))
  qc.setQueryData(['pipe-transactions'], (old) => {
    const prev = Array.isArray(old) ? old : []
    const existingIds = new Set(prev.map(r => r.id))
    const fresh = enriched.filter(r => r.id && !existingIds.has(r.id))
    return fresh.length ? [...fresh, ...prev] : prev
  })
}

// ── 1. Add Stock Form Modal (Godown + All Vehicles) ───────────────────────────
function AddStockForm({ pipeTypes, vehicles, userId, defaultLocation = GODOWN_ID, onSave, onCancel, loading }) {
  const [form, setForm] = useState({
    location:     defaultLocation || GODOWN_ID,
    pipe_type_id: pipeTypes[0]?.id || '',
    quantity:     '',
    txn_date:     todayLocalISO(),
    notes:        '',
  })
  const [error, setError] = useState('')
  const submittingRef = useRef(false)
  const reqIdRef = useRef(makeRequestId())

  const selectedPipe = pipeTypes.find(p => p.id === form.pipe_type_id) || null
  const set = (k, v) => { setError(''); reqIdRef.current = makeRequestId(); setForm(f => ({ ...f, [k]: v })) }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (loading || submittingRef.current) return
    const errMsg = validateAddStock({
      location:       form.location,
      pipe_type_id:   form.pipe_type_id,
      pipe_type_name: selectedPipe?.name,
      quantity:       form.quantity,
    })
    if (errMsg) { setError(errMsg); return }

    submittingRef.current = true
    try {
      await onSave({
        location:          form.location,
        pipe_type_id:      form.pipe_type_id,
        pipe_type_name:    selectedPipe?.name,
        quantity:          Number(form.quantity),
        txn_date:          form.txn_date || todayLocalISO(),
        notes:             form.notes,
        user_id:           userId,
        client_request_id: reqIdRef.current,
      })
    } catch (err) {
      setError(err?.message || 'Failed to add stock')
    } finally {
      submittingRef.current = false
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1">
        <Label>Select Stock Location *</Label>
        <select
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          value={form.location}
          onChange={e => set('location', e.target.value)}
          required
        >
          <option value={GODOWN_ID}>Godown</option>
          {vehicles.map(v => (
            <option key={v.id} value={v.id}>{v.name}{v.reg_number ? ` (${v.reg_number})` : ''}</option>
          ))}
        </select>
      </div>

      <div className="space-y-1">
        <Label>Pipe Type *</Label>
        <select
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          value={form.pipe_type_id}
          onChange={e => set('pipe_type_id', e.target.value)}
          required
        >
          <option value="">Select pipe type</option>
          {pipeTypes.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label>Quantity to Add *</Label>
          <Input
            type="number"
            step="0.01"
            min="0.01"
            value={form.quantity}
            onChange={e => set('quantity', e.target.value)}
            placeholder="Enter quantity"
            required
          />
        </div>
        <div className="space-y-1">
          <Label>Date *</Label>
          <Input type="date" value={form.txn_date} onChange={e => set('txn_date', e.target.value)} required />
        </div>
      </div>

      <div className="space-y-1">
        <Label>Notes (optional)</Label>
        <Input value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Purchase bill, supplier, or stock note" />
      </div>

      {error && (
        <div className="flex items-center gap-2 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-md px-3 py-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>Cancel</Button>
        <Button type="submit" disabled={loading || pipeTypes.length === 0}>
          {loading ? 'Adding...' : 'Add Stock'}
        </Button>
      </DialogFooter>
    </form>
  )
}

// ── 2. Quick Plus (+) / Minus (-) Stock Adjustment Modal (Godown or Vehicle) ─
function StockAdjustForm({ target, userId, onSave, onCancel, loading }) {
  const isReduce = target.mode === 'reduce'
  const available = Number(target.availableQty || 0)

  const [quantity, setQuantity] = useState('')
  const [txnDate, setTxnDate]   = useState(todayLocalISO())
  const [reason, setReason]     = useState('')
  const [error, setError]       = useState('')
  const submittingRef = useRef(false)
  const reqIdRef = useRef(makeRequestId())

  const qtyNum = Number(quantity)
  const previewQty = Number.isFinite(qtyNum) && qtyNum > 0
    ? Number((isReduce ? available - qtyNum : available + qtyNum).toFixed(2))
    : null

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (loading || submittingRef.current) return
    const errMsg = validateStockAdjustment({
      location:     target.locationId,
      pipe_type_id: target.pipeType.id,
      mode:         target.mode,
      quantity,
      availableQty: available,
      reason,
    })
    if (errMsg) { setError(errMsg); return }

    submittingRef.current = true
    try {
      await onSave({
        location:          target.locationId,
        pipe_type_id:      target.pipeType.id,
        pipe_type_name:    target.pipeType.name,
        delta:             isReduce ? -Math.abs(Number(quantity)) : Math.abs(Number(quantity)),
        reason,
        txn_date:          txnDate || todayLocalISO(),
        user_id:           userId,
        client_request_id: reqIdRef.current,
      })
    } catch (err) {
      setError(err?.message || 'Stock adjustment failed')
    } finally {
      submittingRef.current = false
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="rounded-lg border bg-muted/30 p-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <div>
          <p className="font-semibold">{target.pipeType.name}</p>
          <p className="text-xs text-muted-foreground">{target.locationLabel}</p>
        </div>
        <div className="text-right">
          <p className="text-xs text-muted-foreground">Available Stock</p>
          <p className="font-bold">{formatPipeQty(available)}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label>{isReduce ? 'Quantity to Reduce *' : 'Quantity to Add *'}</Label>
          <Input
            type="number"
            step="0.01"
            min="0.01"
            max={isReduce ? available : undefined}
            value={quantity}
            onChange={e => { setError(''); reqIdRef.current = makeRequestId(); setQuantity(e.target.value) }}
            placeholder="Enter quantity"
            autoFocus
            required
          />
        </div>
        <div className="space-y-1">
          <Label>Date *</Label>
          <Input type="date" value={txnDate} onChange={e => { reqIdRef.current = makeRequestId(); setTxnDate(e.target.value) }} required />
        </div>
      </div>

      <div className="space-y-1">
        <Label>{isReduce ? 'Reason for Reduction *' : 'Reason / Notes (optional)'}</Label>
        <Input
          value={reason}
          onChange={e => { setError(''); reqIdRef.current = makeRequestId(); setReason(e.target.value) }}
          placeholder={isReduce ? 'e.g. Used on borewell job, damaged, returned' : 'e.g. New purchase, extra stock received'}
          required={isReduce}
        />
      </div>

      {previewQty !== null && (
        <div className={`rounded-md border px-3 py-2 text-xs flex items-center justify-between ${
          previewQty < 0
            ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-400'
            : 'border-border bg-muted/20 text-muted-foreground'
        }`}>
          <span>Updated Balance ({target.locationLabel})</span>
          <span className="font-bold text-foreground">
            {formatPipeQty(available)} {isReduce ? '−' : '+'} {formatPipeQty(qtyNum)} = {formatPipeQty(previewQty)}
          </span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-md px-3 py-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>Cancel</Button>
        <Button type="submit" variant={isReduce ? 'destructive' : 'default'} disabled={loading}>
          {loading ? 'Saving...' : isReduce ? 'Reduce Stock' : 'Increase Stock'}
        </Button>
      </DialogFooter>
    </form>
  )
}

// ── 3. Multi-Location Transfer Modal (Godown <-> Vehicle & Vehicle <-> Vehicle)
function TransferForm({ pipeTypes, vehicles, userId, godownStock = [], allVehicleStock = [], onSave, onCancel, loading }) {
  const [form, setForm] = useState({
    from_location: GODOWN_ID,
    to_location:   vehicles[0]?.id || '',
    pipe_type_id:  pipeTypes[0]?.id || '',
    quantity:      '',
    txn_date:      todayLocalISO(),
    notes:         '',
  })
  const [error, setError] = useState('')
  const submittingRef = useRef(false)
  const reqIdRef = useRef(makeRequestId())

  const locationOptions = useMemo(() => [
    { id: GODOWN_ID, label: 'Godown' },
    ...vehicles.map(v => ({ id: v.id, label: `${v.name}${v.reg_number ? ` (${v.reg_number})` : ''}` })),
  ], [vehicles])

  const selectedPipe = pipeTypes.find(p => p.id === form.pipe_type_id) || null
  const fromOpt = locationOptions.find(o => o.id === form.from_location) || null
  const toOpt   = locationOptions.find(o => o.id === form.to_location)   || null

  const availableQty = getLocationAvailableQty(form.from_location, form.pipe_type_id, godownStock, allVehicleStock)
  const destQty      = getLocationAvailableQty(form.to_location,   form.pipe_type_id, godownStock, allVehicleStock)
  const qtyNum = Number(form.quantity)

  const fromIsGodown = isGodownLocation(form.from_location)
  const toIsGodown   = isGodownLocation(form.to_location)

  const set = (k, v) => {
    setError('')
    reqIdRef.current = makeRequestId()
    setForm(f => {
      const next = { ...f, [k]: v }
      if (k === 'from_location' && next.to_location === v) next.to_location = ''
      return next
    })
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (loading || submittingRef.current) return
    const errMsg = validateTransfer({
      from_location:  form.from_location,
      to_location:    form.to_location,
      pipe_type_id:   form.pipe_type_id,
      pipe_type_name: selectedPipe?.name,
      quantity:       form.quantity,
      availableQty,
    })
    if (errMsg) { setError(errMsg); return }

    submittingRef.current = true
    try {
      await onSave({
        pipe_type_id:      form.pipe_type_id,
        pipe_type_name:    selectedPipe?.name,
        from_location:     form.from_location,
        to_location:       form.to_location,
        quantity:          Number(form.quantity),
        txn_date:          form.txn_date || todayLocalISO(),
        notes:             form.notes,
        user_id:           userId,
        client_request_id: reqIdRef.current,
      })
    } catch (err) {
      setError(err?.message || 'Transfer failed — check available stock')
    } finally {
      submittingRef.current = false
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label>From Location *</Label>
          <select
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={form.from_location}
            onChange={e => set('from_location', e.target.value)}
            required
          >
            <option value="">Select source</option>
            {locationOptions.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label>To Location *</Label>
          <select
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={form.to_location}
            onChange={e => set('to_location', e.target.value)}
            required
          >
            <option value="">Select destination</option>
            {locationOptions.filter(o => o.id !== form.from_location).map(o => (
              <option key={o.id} value={o.id}>{o.label}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-1">
        <Label>Pipe Type *</Label>
        <select
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          value={form.pipe_type_id}
          onChange={e => set('pipe_type_id', e.target.value)}
          required
        >
          <option value="">Select pipe type</option>
          {pipeTypes.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {form.from_location && form.pipe_type_id && (
        <div className="rounded-lg border bg-muted/30 px-3 py-2 flex items-center justify-between text-xs">
          <span className="text-muted-foreground">Available Stock ({fromOpt?.label})</span>
          <span className={`font-bold text-sm ${availableQty > 0 ? 'text-foreground' : 'text-red-500'}`}>
            {formatPipeQty(availableQty)}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label>Transfer Quantity *</Label>
          <Input
            type="number"
            step="0.01"
            min="0.01"
            max={availableQty > 0 ? availableQty : undefined}
            value={form.quantity}
            onChange={e => set('quantity', e.target.value)}
            placeholder="Enter quantity"
            required
          />
        </div>
        <div className="space-y-1">
          <Label>Transfer Date *</Label>
          <Input type="date" value={form.txn_date} onChange={e => set('txn_date', e.target.value)} required />
        </div>
      </div>

      <div className="space-y-1">
        <Label>Notes (optional)</Label>
        <Input value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Reason for transfer" />
      </div>

      {fromOpt && toOpt && Number.isFinite(qtyNum) && qtyNum > 0 && qtyNum <= availableQty && (
        <div className="rounded-lg border bg-muted/20 p-3 space-y-1 text-xs">
          <div className="flex justify-between">
            <span className="text-muted-foreground">{fromOpt.label} (From)</span>
            <span className="font-medium">{formatPipeQty(availableQty)} → <strong>{formatPipeQty(availableQty - qtyNum)}</strong></span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">{toOpt.label} (To)</span>
            <span className="font-medium">{formatPipeQty(destQty)} → <strong>{formatPipeQty(destQty + qtyNum)}</strong></span>
          </div>
          {!fromIsGodown && !toIsGodown && (
            <div className="flex justify-between pt-1 border-t text-muted-foreground">
              <span>All Vehicles Consolidated Stock</span>
              <span className="font-medium text-green-600 dark:text-green-400">Unchanged</span>
            </div>
          )}
          <div className="flex justify-between pt-1 border-t text-muted-foreground">
            <span>Total Physical Inventory</span>
            <span className="font-medium text-green-600 dark:text-green-400">Unchanged</span>
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-md px-3 py-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>Cancel</Button>
        <Button type="submit" disabled={loading || vehicles.length < 1}>
          {loading ? 'Transferring...' : 'Transfer Pipes'}
        </Button>
      </DialogFooter>
    </form>
  )
}

// ── 4. Add New Pipe Type Modal ────────────────────────────────────────────────
function AddPipeTypeForm({ categories, existingPipeTypes, onSave, onCancel, loading }) {
  const [form, setForm] = useState({
    category_id:    categories[0]?.id || '',
    name:           '',
    size:           '',
    specifications: '',
  })
  const [error, setError] = useState('')
  const submittingRef = useRef(false)
  const set = (k, v) => { setError(''); setForm(f => ({ ...f, [k]: v })) }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (loading || submittingRef.current) return
    const errMsg = validateNewPipeType(form, existingPipeTypes)
    if (errMsg) { setError(errMsg); return }

    submittingRef.current = true
    try {
      await onSave({
        category_id:    form.category_id,
        name:           form.name.trim(),
        size:           form.size.trim() || null,
        specifications: form.specifications.trim() || null,
      })
    } finally {
      submittingRef.current = false
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1">
        <Label>Category *</Label>
        <select
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          value={form.category_id}
          onChange={e => set('category_id', e.target.value)}
          required
        >
          <option value="">Select category</option>
          {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label>Pipe Type Name *</Label>
          <Input value={form.name} onChange={e => set('name', e.target.value)} placeholder='e.g. PVC 10"' required />
        </div>
        <div className="space-y-1">
          <Label>Size (optional)</Label>
          <Input value={form.size} onChange={e => set('size', e.target.value)} placeholder='e.g. 10"' />
        </div>
      </div>
      <div className="space-y-1">
        <Label>Specifications (optional)</Label>
        <Input value={form.specifications} onChange={e => set('specifications', e.target.value)} placeholder="Wall thickness, grade, etc." />
      </div>

      {error && (
        <div className="flex items-center gap-2 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-md px-3 py-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>Cancel</Button>
        <Button type="submit" disabled={loading}>{loading ? 'Saving...' : 'Add Pipe Type'}</Button>
      </DialogFooter>
    </form>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function InventoryPage() {
  const { lang } = useLang()
  const qc = useQueryClient()
  const { user } = useAuth()

  const [activeTab, setActiveTab] = useState('stock')
  // Stock view mode: 'godown' | 'all_vehicles' | '<vehicle_uuid>'
  const [stockView, setStockView] = useState('godown')

  const [showAddStock, setShowAddStock] = useState(false)
  const [showTransfer, setShowTransfer] = useState(false)
  const [showAddPipeType, setShowAddPipeType] = useState(false)
  const [adjustTarget, setAdjustTarget] = useState(null) // { mode: 'add'|'reduce', locationId, locationLabel, pipeType, availableQty }
  const [expandedPipeId, setExpandedPipeId] = useState(null)

  // History tab filters
  const [histLocation, setHistLocation] = useState('')
  const [histPipeType, setHistPipeType] = useState('')
  const [histTxnType, setHistTxnType]   = useState('')
  const [histFrom, setHistFrom]         = useState('')
  const [histTo, setHistTo]             = useState('')

  const { data: rawPipeTypes = [], isLoading: ptLoading } = useQuery({
    queryKey: ['pipe-types'],
    queryFn: () => inventoryApi.getPipeTypes().then(r => r.data || []),
    staleTime: 60_000,
  })
  const { data: categories = [] } = useQuery({
    queryKey: ['pipe-categories'],
    queryFn: () => inventoryApi.getCategories().then(r => r.data || []),
    staleTime: 60_000,
  })
  const { data: vehicles = [] } = useQuery({
    queryKey: ['vehicles-list'],
    queryFn: () => vehiclesApi.getAll().then(r => r.data || []),
    staleTime: 60_000,
  })
  const { data: godownRes = { data: [] } } = useQuery({
    queryKey: ['godown-stock'],
    queryFn: () => inventoryApi.getGodownStock(),
    staleTime: 10_000,
  })
  const { data: allVehicleStock = [] } = useQuery({
    queryKey: ['all-vehicle-stock'],
    queryFn: () => inventoryApi.getAllVehicleStock().then(r => r.data || []),
    staleTime: 10_000,
  })
  const { data: transactions = [] } = useQuery({
    queryKey: ['pipe-transactions'],
    queryFn: () => inventoryApi.getTransactions().then(r => r.data || []),
    staleTime: 10_000,
  })

  const godownStock = godownRes?.data || []

  // Strictly filtered & ordered active pipe types
  const activePipeTypes = useMemo(() => getActivePipeTypes(rawPipeTypes), [rawPipeTypes])

  // 1. Godown stock rows & total
  const godownRows = useMemo(
    () => buildGodownStockRows(activePipeTypes, godownStock),
    [activePipeTypes, godownStock]
  )
  const godownTotal = useMemo(
    () => Number(godownRows.reduce((s, r) => s + r.qty, 0).toFixed(2)),
    [godownRows]
  )

  // 2. All Vehicles consolidated stock (VEHICLES ONLY — never includes Godown)
  const consolidatedRows = useMemo(
    () => buildConsolidatedStock(activePipeTypes, allVehicleStock, vehicles, godownStock),
    [activePipeTypes, allVehicleStock, vehicles, godownStock]
  )
  const allVehiclesTotal = useMemo(
    () => Number(consolidatedRows.reduce((s, r) => s + r.totalStock, 0).toFixed(2)),
    [consolidatedRows]
  )

  // 3. Total Physical Inventory = Godown Stock + All Vehicles Stock
  const totalPhysicalInventory = Number((godownTotal + allVehiclesTotal).toFixed(2))

  // Selected individual vehicle (when stockView is a vehicle UUID)
  const selectedVehicle = useMemo(
    () => (stockView !== 'godown' && stockView !== 'all_vehicles'
      ? vehicles.find(v => v.id === stockView) || null
      : null),
    [stockView, vehicles]
  )
  const selectedVehicleRows = useMemo(
    () => (selectedVehicle ? buildVehicleStockRows(activePipeTypes, allVehicleStock, selectedVehicle.id) : []),
    [selectedVehicle, activePipeTypes, allVehicleStock]
  )
  const selectedVehicleTotal = useMemo(
    () => Number(selectedVehicleRows.reduce((s, r) => s + r.qty, 0).toFixed(2)),
    [selectedVehicleRows]
  )

  // Default location for Add Stock modal matches current view
  const defaultAddLocation = selectedVehicle ? selectedVehicle.id : GODOWN_ID

  // Filtered & newest-first sorted transactions for History tab
  const filteredTransactions = useMemo(
    () => filterPipeTransactions(transactions, {
      vehicleId:  histLocation,
      pipeTypeId: histPipeType,
      txnType:    histTxnType,
      from:       histFrom,
      to:         histTo,
    }),
    [transactions, histLocation, histPipeType, histTxnType, histFrom, histTo]
  )

  const historyPipeOptions = useMemo(() => {
    const map = new Map()
    for (const p of activePipeTypes) map.set(p.id, p.name)
    for (const tx of transactions) {
      if (tx.pipe_type_id && !map.has(tx.pipe_type_id)) {
        map.set(tx.pipe_type_id, tx.pipe_types?.name || 'Archived Pipe')
      }
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }))
  }, [activePipeTypes, transactions])

  const hasHistoryFilters = Boolean(histLocation || histPipeType || histTxnType || histFrom || histTo)
  const clearHistoryFilters = () => {
    setHistLocation(''); setHistPipeType(''); setHistTxnType(''); setHistFrom(''); setHistTo('')
  }

  // ── Mutations ───────────────────────────────────────────────────────────────
  const seedPipeTypesMutation = useMutation({
    mutationFn: async () => {
      const res = await inventoryApi.seedPredefinedPipeTypes()
      if (res?.error) throw new Error(res.error.message || 'Failed to seed pipe types')
      return res.data
    },
    onSuccess: () => {
      invalidatePipeQueries(qc, { includeMetadata: true })
      toast.success('5 predefined pipe types seeded in database')
    },
    onError: (e) => toast.error(e.message || 'Failed to seed pipe types'),
  })

  const addStockMutation = useMutation({
    mutationFn: async (payload) => {
      const res = await inventoryApi.addStockSafe(payload)
      if (res?.error) throw new Error(res.error.message || 'Failed to add stock')
      return res.data
    },
    onMutate: async (vars) => {
      const isGodown = isGodownLocation(vars.location)
      const pt = activePipeTypes.find(p => p.id === vars.pipe_type_id) || null
      const veh = isGodown ? null : (vehicles.find(v => v.id === vars.location) || null)
      const ctx = {
        isGodown,
        vehicleId: isGodown ? null : vars.location,
        prevGodown: qc.getQueryData(['godown-stock']),
        prevAllVeh: qc.getQueryData(['all-vehicle-stock']),
        prevPerVeh: isGodown ? undefined : qc.getQueryData(['vehicle-pipe-stock', vars.location]),
      }
      if (isGodown) {
        await qc.cancelQueries({ queryKey: ['godown-stock'] })
        const cur = getLocationAvailableQty(GODOWN_ID, vars.pipe_type_id, ctx.prevGodown?.data || [], [])
        patchGodownCache(qc, vars.pipe_type_id, cur + Number(vars.quantity || 0), pt)
      } else {
        await qc.cancelQueries({ queryKey: ['all-vehicle-stock'] })
        const cur = getLocationAvailableQty(vars.location, vars.pipe_type_id, [], ctx.prevAllVeh || [])
        patchVehicleStockCache(qc, vars.location, vars.pipe_type_id, cur + Number(vars.quantity || 0), pt, veh)
      }
      return ctx
    },
    onError: (e, _vars, ctx) => {
      if (ctx) {
        if (ctx.isGodown) qc.setQueryData(['godown-stock'], ctx.prevGodown)
        else {
          qc.setQueryData(['all-vehicle-stock'], ctx.prevAllVeh)
          if (ctx.prevPerVeh !== undefined) qc.setQueryData(['vehicle-pipe-stock', ctx.vehicleId], ctx.prevPerVeh)
        }
      }
      toast.error(e.message || 'Failed to add stock')
    },
    onSuccess: (data, vars) => {
      const isGodown = isGodownLocation(vars.location)
      const pt = activePipeTypes.find(p => p.id === vars.pipe_type_id) || null
      const veh = isGodown ? null : (vehicles.find(v => v.id === vars.location) || null)
      if (data && typeof data.new_qty === 'number') {
        if (isGodown) patchGodownCache(qc, vars.pipe_type_id, data.new_qty, pt)
        else patchVehicleStockCache(qc, vars.location, vars.pipe_type_id, data.new_qty, pt, veh)
      }
      if (data?.transactions?.length) {
        prependConfirmedTransactions(qc, data.transactions, activePipeTypes, vehicles)
      }
      invalidatePipeQueries(qc, {
        touchedGodown: isGodown,
        touchedVehicleIds: isGodown ? [] : [vars.location],
      })
      toast.success(isGodown ? 'Stock added to Godown' : 'Stock added to vehicle')
      setShowAddStock(false)
    },
  })

  const adjustStockMutation = useMutation({
    mutationFn: async (payload) => {
      const res = await inventoryApi.adjustStockSafe(payload)
      if (res?.error) throw new Error(res.error.message || 'Stock adjustment failed')
      return res.data
    },
    onMutate: async (vars) => {
      const isGodown = isGodownLocation(vars.location)
      const pt = activePipeTypes.find(p => p.id === vars.pipe_type_id) || null
      const veh = isGodown ? null : (vehicles.find(v => v.id === vars.location) || null)
      const ctx = {
        isGodown,
        vehicleId: isGodown ? null : vars.location,
        prevGodown: qc.getQueryData(['godown-stock']),
        prevAllVeh: qc.getQueryData(['all-vehicle-stock']),
        prevPerVeh: isGodown ? undefined : qc.getQueryData(['vehicle-pipe-stock', vars.location]),
      }
      if (isGodown) {
        await qc.cancelQueries({ queryKey: ['godown-stock'] })
        const cur = getLocationAvailableQty(GODOWN_ID, vars.pipe_type_id, ctx.prevGodown?.data || [], [])
        patchGodownCache(qc, vars.pipe_type_id, cur + Number(vars.delta || 0), pt)
      } else {
        await qc.cancelQueries({ queryKey: ['all-vehicle-stock'] })
        const cur = getLocationAvailableQty(vars.location, vars.pipe_type_id, [], ctx.prevAllVeh || [])
        patchVehicleStockCache(qc, vars.location, vars.pipe_type_id, cur + Number(vars.delta || 0), pt, veh)
      }
      return ctx
    },
    onError: (e, _vars, ctx) => {
      if (ctx) {
        if (ctx.isGodown) qc.setQueryData(['godown-stock'], ctx.prevGodown)
        else {
          qc.setQueryData(['all-vehicle-stock'], ctx.prevAllVeh)
          if (ctx.prevPerVeh !== undefined) qc.setQueryData(['vehicle-pipe-stock', ctx.vehicleId], ctx.prevPerVeh)
        }
      }
      toast.error(e.message || 'Stock adjustment failed')
    },
    onSuccess: (data, vars) => {
      const isGodown = isGodownLocation(vars.location)
      const pt = activePipeTypes.find(p => p.id === vars.pipe_type_id) || null
      const veh = isGodown ? null : (vehicles.find(v => v.id === vars.location) || null)
      if (data && typeof data.new_qty === 'number') {
        if (isGodown) patchGodownCache(qc, vars.pipe_type_id, data.new_qty, pt)
        else patchVehicleStockCache(qc, vars.location, vars.pipe_type_id, data.new_qty, pt, veh)
      }
      if (data?.transactions?.length) {
        prependConfirmedTransactions(qc, data.transactions, activePipeTypes, vehicles)
      }
      invalidatePipeQueries(qc, {
        touchedGodown: isGodown,
        touchedVehicleIds: isGodown ? [] : [vars.location],
      })
      toast.success(vars.delta > 0 ? 'Stock increased successfully' : 'Stock reduced successfully')
      setAdjustTarget(null)
    },
  })

  const transferMutation = useMutation({
    mutationFn: async (payload) => {
      const res = await inventoryApi.transferPipesSafe(payload)
      if (res?.error) throw new Error(res.error.message || 'Transfer failed — check available stock')
      return res.data
    },
    onMutate: async (vars) => {
      const fromGodown = isGodownLocation(vars.from_location)
      const toGodown   = isGodownLocation(vars.to_location)
      const pt = activePipeTypes.find(p => p.id === vars.pipe_type_id) || null
      const fromVeh = fromGodown ? null : (vehicles.find(v => v.id === vars.from_location) || null)
      const toVeh   = toGodown   ? null : (vehicles.find(v => v.id === vars.to_location)   || null)
      const touchedVehIds = [fromGodown ? null : vars.from_location, toGodown ? null : vars.to_location].filter(Boolean)

      const ctx = {
        touchedGodown: fromGodown || toGodown,
        touchedVehIds,
        prevGodown: qc.getQueryData(['godown-stock']),
        prevAllVeh: qc.getQueryData(['all-vehicle-stock']),
        prevPerVeh: Object.fromEntries(touchedVehIds.map(id => [id, qc.getQueryData(['vehicle-pipe-stock', id])])),
      }

      if (ctx.touchedGodown) await qc.cancelQueries({ queryKey: ['godown-stock'] })
      if (touchedVehIds.length) await qc.cancelQueries({ queryKey: ['all-vehicle-stock'] })

      const qty = Number(vars.quantity || 0)
      const srcCur = getLocationAvailableQty(vars.from_location, vars.pipe_type_id, ctx.prevGodown?.data || [], ctx.prevAllVeh || [])
      const dstCur = getLocationAvailableQty(vars.to_location,   vars.pipe_type_id, ctx.prevGodown?.data || [], ctx.prevAllVeh || [])

      if (fromGodown) patchGodownCache(qc, vars.pipe_type_id, srcCur - qty, pt)
      else patchVehicleStockCache(qc, vars.from_location, vars.pipe_type_id, srcCur - qty, pt, fromVeh)

      if (toGodown) patchGodownCache(qc, vars.pipe_type_id, dstCur + qty, pt)
      else patchVehicleStockCache(qc, vars.to_location, vars.pipe_type_id, dstCur + qty, pt, toVeh)

      return ctx
    },
    onError: (e, _vars, ctx) => {
      if (ctx) {
        if (ctx.touchedGodown) qc.setQueryData(['godown-stock'], ctx.prevGodown)
        if (ctx.touchedVehIds.length) {
          qc.setQueryData(['all-vehicle-stock'], ctx.prevAllVeh)
          for (const id of ctx.touchedVehIds) {
            if (ctx.prevPerVeh[id] !== undefined) qc.setQueryData(['vehicle-pipe-stock', id], ctx.prevPerVeh[id])
          }
        }
      }
      toast.error(e.message || 'Transfer failed — check available stock')
    },
    onSuccess: (data, vars) => {
      const fromGodown = isGodownLocation(vars.from_location)
      const toGodown   = isGodownLocation(vars.to_location)
      const pt = activePipeTypes.find(p => p.id === vars.pipe_type_id) || null
      const fromVeh = fromGodown ? null : (vehicles.find(v => v.id === vars.from_location) || null)
      const toVeh   = toGodown   ? null : (vehicles.find(v => v.id === vars.to_location)   || null)

      if (data && typeof data.from_qty === 'number') {
        if (fromGodown) patchGodownCache(qc, vars.pipe_type_id, data.from_qty, pt)
        else patchVehicleStockCache(qc, vars.from_location, vars.pipe_type_id, data.from_qty, pt, fromVeh)
      }
      if (data && typeof data.to_qty === 'number') {
        if (toGodown) patchGodownCache(qc, vars.pipe_type_id, data.to_qty, pt)
        else patchVehicleStockCache(qc, vars.to_location, vars.pipe_type_id, data.to_qty, pt, toVeh)
      }
      if (data?.transactions?.length) {
        prependConfirmedTransactions(qc, data.transactions, activePipeTypes, vehicles)
      }
      invalidatePipeQueries(qc, {
        touchedGodown: fromGodown || toGodown,
        touchedVehicleIds: [fromGodown ? null : vars.from_location, toGodown ? null : vars.to_location].filter(Boolean),
      })
      toast.success('Pipes transferred successfully')
      setShowTransfer(false)
    },
  })

  const isSyncingStock = addStockMutation.isPending || adjustStockMutation.isPending || transferMutation.isPending

  const addPipeTypeMutation = useMutation({
    mutationFn: async (data) => {
      const res = await inventoryApi.createPipeType(data, rawPipeTypes)
      if (res?.error) throw new Error(res.error.message || 'Failed to add pipe type')
      return res.data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pipe-types'] })
      toast.success('Pipe type added')
      setShowAddPipeType(false)
    },
    onError: (e) => toast.error(e.message || 'Failed to add pipe type'),
  })

  const archivePipeTypeMutation = useMutation({
    mutationFn: async (pipeTypeId) => {
      const res = await inventoryApi.archivePipeTypeSafe(pipeTypeId)
      if (res?.error) throw new Error(res.error.message || 'Could not archive pipe type')
      return res.data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pipe-types'] })
      toast.success('Pipe type archived safely')
    },
    onError: (e) => toast.error(e.message || 'Could not archive pipe type'),
  })

  const openHistoryForPipe = (pipeTypeId) => {
    setHistLocation('')
    setHistTxnType('')
    setHistFrom('')
    setHistTo('')
    setHistPipeType(pipeTypeId)
    setActiveTab('history')
  }

  if (ptLoading) return <LoadingSpinner />

  return (
    <div className="min-w-0 max-w-full">
      <PageHeader
        title={t('pipe_inventory', lang)}
        description={lang === 'hi' ? 'गोदाम और वाहन-वार पाइप स्टॉक ट्रैक करें' : lang === 'hl' ? 'Godown aur gaadi-wise pipe stock track karo' : 'Track Godown and vehicle-wise pipe stock'}
      />

      {/* Top Actions */}
      <div className="flex flex-wrap gap-2 mb-5">
        <Button onClick={() => setShowAddStock(true)}>
          <Plus className="mr-2 h-4 w-4" />{t('add_stock', lang)}
        </Button>
        <Button variant="outline" onClick={() => setShowTransfer(true)} disabled={vehicles.length < 1}>
          <ArrowRightLeft className="mr-2 h-4 w-4" />Transfer
        </Button>
        <Button variant="outline" onClick={() => setShowAddPipeType(true)}>
          <Plus className="mr-2 h-4 w-4" />New Pipe Type
        </Button>
      </div>

      {/* Compact 3-Level Inventory Strip (Godown + All Vehicles = Total Physical) */}
      <div className="grid grid-cols-3 gap-3 mb-5">
        <Card>
          <CardContent className="p-3 sm:p-4">
            <div className="flex items-center justify-between gap-1">
              <p className="text-xs text-muted-foreground">Godown Stock</p>
              {isSyncingStock && <span className="text-[10px] text-amber-500 animate-pulse">Syncing…</span>}
            </div>
            <p className="text-xl sm:text-2xl font-bold mt-0.5">{formatPipeQty(godownTotal)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3 sm:p-4">
            <p className="text-xs text-muted-foreground">All Vehicles Stock</p>
            <p className="text-xl sm:text-2xl font-bold text-primary mt-0.5">{formatPipeQty(allVehiclesTotal)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3 sm:p-4">
            <p className="text-xs text-muted-foreground">Total Physical</p>
            <p className="text-xl sm:text-2xl font-bold text-green-600 dark:text-green-400 mt-0.5">{formatPipeQty(totalPhysicalInventory)}</p>
          </CardContent>
        </Card>
      </div>

      {activePipeTypes.length === 0 && (
        <div className="mb-5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 text-sm text-amber-800 dark:text-amber-300 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Database Setup Required (Migration 005)</p>
              <p className="text-xs mt-1">
                Run <code className="font-mono">supabase/migrations/005_pipe_inventory_system.sql</code> in Supabase SQL Editor to seed the 5 standard pipe types.
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={seedPipeTypesMutation.isPending}
            onClick={() => seedPipeTypesMutation.mutate()}
            className="shrink-0 bg-background"
          >
            {seedPipeTypesMutation.isPending ? 'Seeding...' : 'Seed 5 Pipe Types'}
          </Button>
        </div>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="mb-4 flex-wrap h-auto gap-1 max-w-full">
          <TabsTrigger value="stock"><Package className="h-4 w-4 mr-1" />Stock by Vehicle</TabsTrigger>
          <TabsTrigger value="types">Pipe Types ({activePipeTypes.length})</TabsTrigger>
          <TabsTrigger value="history"><History className="h-4 w-4 mr-1" />History</TabsTrigger>
        </TabsList>

        {/* ── TAB 1: GODOWN & VEHICLE-WISE STOCK ─────────────────────────── */}
        <TabsContent value="stock" className="space-y-4">
          {/* Two Main Views (Godown | All Vehicles) + Individual Vehicle Selector */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={stockView === 'godown' ? 'default' : 'outline'}
              onClick={() => setStockView('godown')}
              className="gap-1.5"
            >
              <Warehouse className="h-4 w-4" />
              Godown
            </Button>
            <Button
              type="button"
              size="sm"
              variant={stockView === 'all_vehicles' ? 'default' : 'outline'}
              onClick={() => setStockView('all_vehicles')}
              className="gap-1.5"
            >
              <Truck className="h-4 w-4" />
              All Vehicles
            </Button>

            <select
              aria-label="Select individual vehicle"
              className={`flex h-9 rounded-md border px-3 py-1 text-sm w-full sm:w-64 bg-background ${
                selectedVehicle ? 'border-primary ring-1 ring-primary' : 'border-input'
              }`}
              value={selectedVehicle ? selectedVehicle.id : ''}
              onChange={e => {
                const v = e.target.value
                setStockView(v || 'all_vehicles')
              }}
            >
              <option value="">Select Individual Vehicle…</option>
              {vehicles.map(v => (
                <option key={v.id} value={v.id}>{v.name}{v.reg_number ? ` (${v.reg_number})` : ''}</option>
              ))}
            </select>
          </div>

          {/* VIEW 1: GODOWN STOCK */}
          {stockView === 'godown' && (
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Warehouse className="h-4 w-4 text-primary shrink-0" />
                    <CardTitle className="text-base">Godown Stock</CardTitle>
                  </div>
                  <Badge variant={godownTotal > 0 ? 'secondary' : 'outline'}>
                    Total: {formatPipeQty(godownTotal)}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                {godownRows.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-2">No active pipe types configured.</p>
                ) : (
                  <div className="rounded-lg border overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50">
                        <tr>
                          <th className="text-left p-3 font-medium">Pipe Type</th>
                          <th className="text-right p-3 font-medium">Available Stock</th>
                          <th className="text-right p-3 font-medium">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {godownRows.map(row => (
                          <tr key={row.pipe_type_id} className="border-t hover:bg-muted/30 transition-colors">
                            <td className="p-3 font-medium">{row.name}</td>
                            <td className={`p-3 text-right font-semibold ${row.qty > 0 ? 'text-foreground' : 'text-muted-foreground'}`}>
                              {formatPipeQty(row.qty)}
                            </td>
                            <td className="p-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="outline"
                                  className="h-8 w-8 text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30"
                                  disabled={row.qty <= 0}
                                  title={row.qty <= 0 ? 'No stock available to reduce' : `Reduce ${row.name} in Godown`}
                                  aria-label={`Reduce ${row.name} in Godown`}
                                  onClick={() => setAdjustTarget({
                                    mode: 'reduce',
                                    locationId: GODOWN_ID,
                                    locationLabel: 'Godown',
                                    pipeType: row.pipe_type,
                                    availableQty: row.qty,
                                  })}
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="outline"
                                  className="h-8 w-8 text-green-600 hover:text-green-700 hover:bg-green-50 dark:hover:bg-green-950/30"
                                  title={`Add ${row.name} to Godown`}
                                  aria-label={`Increase ${row.name} in Godown`}
                                  onClick={() => setAdjustTarget({
                                    mode: 'add',
                                    locationId: GODOWN_ID,
                                    locationLabel: 'Godown',
                                    pipeType: row.pipe_type,
                                    availableQty: row.qty,
                                  })}
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                        <tr className="border-t bg-muted/60 font-bold text-sm">
                          <td className="p-3">Total (Godown)</td>
                          <td className="p-3 text-right">{formatPipeQty(godownTotal)}</td>
                          <td className="p-3"></td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* VIEW 2: ALL VEHICLES — CONSOLIDATED STOCK ONLY (NEVER INCLUDES GODOWN) */}
          {stockView === 'all_vehicles' && (
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Truck className="h-4 w-4 text-primary shrink-0" />
                    <CardTitle className="text-base">All Vehicles — Consolidated Stock</CardTitle>
                  </div>
                  <Badge variant="outline" className="font-semibold">
                    Total: {formatPipeQty(allVehiclesTotal)}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                {consolidatedRows.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-2">No active pipe types configured.</p>
                ) : (
                  <div className="rounded-lg border overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50">
                        <tr>
                          <th className="text-left p-3 font-medium">Pipe Type</th>
                          <th className="text-right p-3 font-medium">Available Stock</th>
                          <th className="text-right p-3 font-medium">Vehicles Holding</th>
                        </tr>
                      </thead>
                      <tbody>
                        {consolidatedRows.map(row => (
                          <tr key={row.pipe_type_id} className="border-t hover:bg-muted/30 transition-colors">
                            <td className="p-3 font-medium">{row.name}</td>
                            <td className={`p-3 text-right font-semibold ${row.totalStock > 0 ? 'text-foreground' : 'text-muted-foreground'}`}>
                              {formatPipeQty(row.totalStock)}
                            </td>
                            <td className="p-3 text-right text-muted-foreground">
                              {row.vehiclesHolding > 0 ? `${row.vehiclesHolding} vehicle${row.vehiclesHolding > 1 ? 's' : ''}` : '—'}
                            </td>
                          </tr>
                        ))}
                        <tr className="border-t bg-muted/60 font-bold text-sm">
                          <td className="p-3">Total (Vehicles Only)</td>
                          <td className="p-3 text-right">{formatPipeQty(allVehiclesTotal)}</td>
                          <td className="p-3 text-right text-muted-foreground">{vehicles.length} registered</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* VIEW 3: INDIVIDUAL VEHICLE STOCK TABLE (ONLY WHEN THAT VEHICLE IS SELECTED) */}
          {selectedVehicle && (
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Truck className="h-4 w-4 text-primary shrink-0" />
                    <CardTitle className="text-base truncate">
                      {selectedVehicle.name}
                      {selectedVehicle.reg_number && (
                        <span className="text-sm font-normal text-muted-foreground ml-1.5">({selectedVehicle.reg_number})</span>
                      )}
                    </CardTitle>
                  </div>
                  <Badge variant={selectedVehicleTotal > 0 ? 'secondary' : 'outline'}>
                    Total: {formatPipeQty(selectedVehicleTotal)}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                {selectedVehicleRows.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-2">No active pipe types configured.</p>
                ) : (
                  <div className="rounded-lg border overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50">
                        <tr>
                          <th className="text-left p-3 font-medium">Pipe Type</th>
                          <th className="text-right p-3 font-medium">Available Stock</th>
                          <th className="text-right p-3 font-medium">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedVehicleRows.map(row => (
                          <tr key={row.pipe_type_id} className="border-t hover:bg-muted/30 transition-colors">
                            <td className="p-3 font-medium">{row.name}</td>
                            <td className={`p-3 text-right font-semibold ${row.qty > 0 ? 'text-foreground' : 'text-muted-foreground'}`}>
                              {formatPipeQty(row.qty)}
                            </td>
                            <td className="p-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="outline"
                                  className="h-8 w-8 text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30"
                                  disabled={row.qty <= 0}
                                  title={row.qty <= 0 ? 'No stock available to reduce' : `Reduce ${row.name} stock`}
                                  aria-label={`Reduce ${row.name} on ${selectedVehicle.name}`}
                                  onClick={() => setAdjustTarget({
                                    mode: 'reduce',
                                    locationId: selectedVehicle.id,
                                    locationLabel: `${selectedVehicle.name}${selectedVehicle.reg_number ? ` (${selectedVehicle.reg_number})` : ''}`,
                                    pipeType: row.pipe_type,
                                    availableQty: row.qty,
                                  })}
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="outline"
                                  className="h-8 w-8 text-green-600 hover:text-green-700 hover:bg-green-50 dark:hover:bg-green-950/30"
                                  title={`Add ${row.name} stock`}
                                  aria-label={`Increase ${row.name} on ${selectedVehicle.name}`}
                                  onClick={() => setAdjustTarget({
                                    mode: 'add',
                                    locationId: selectedVehicle.id,
                                    locationLabel: `${selectedVehicle.name}${selectedVehicle.reg_number ? ` (${selectedVehicle.reg_number})` : ''}`,
                                    pipeType: row.pipe_type,
                                    availableQty: row.qty,
                                  })}
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                        <tr className="border-t bg-muted/60 font-bold text-sm">
                          <td className="p-3">Total ({selectedVehicle.name})</td>
                          <td className="p-3 text-right">{formatPipeQty(selectedVehicleTotal)}</td>
                          <td className="p-3"></td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* ── TAB 2: PIPE TYPES ──────────────────────────────────────────── */}
        <TabsContent value="types">
          {consolidatedRows.length === 0 ? (
            <EmptyState
              icon={Package}
              title="No active pipe types"
              description="Click 'Seed 5 Pipe Types' above or run Migration 005 in Supabase SQL Editor."
              action={() => seedPipeTypesMutation.mutate()}
              actionLabel={seedPipeTypesMutation.isPending ? 'Seeding...' : 'Seed 5 Pipe Types'}
            />
          ) : (
            <div className="rounded-lg border overflow-x-auto bg-card">
              <table className="w-full text-sm min-w-[640px]">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="text-left p-3 font-medium">Pipe Type</th>
                    <th className="text-right p-3 font-medium">Godown</th>
                    <th className="text-right p-3 font-medium">Vehicles</th>
                    <th className="text-right p-3 font-medium">Total Physical</th>
                    <th className="text-right p-3 font-medium">Vehicles Holding</th>
                    <th className="text-right p-3 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {consolidatedRows.map(row => {
                    const isOpen = expandedPipeId === row.pipe_type_id
                    return (
                      <React.Fragment key={row.pipe_type_id}>
                        <tr className="border-t hover:bg-muted/30 transition-colors">
                          <td className="p-3 font-medium">
                            <div className="flex items-center gap-2">
                              <span>{row.name}</span>
                              {!row.is_predefined && <Badge variant="outline" className="text-[10px]">Custom</Badge>}
                            </div>
                          </td>
                          <td className={`p-3 text-right ${row.godownStock > 0 ? 'font-medium text-foreground' : 'text-muted-foreground'}`}>
                            {formatPipeQty(row.godownStock)}
                          </td>
                          <td className={`p-3 text-right ${row.totalStock > 0 ? 'font-medium text-primary' : 'text-muted-foreground'}`}>
                            {formatPipeQty(row.totalStock)}
                          </td>
                          <td className={`p-3 text-right font-semibold ${row.totalPhysical > 0 ? 'text-foreground' : 'text-muted-foreground'}`}>
                            {formatPipeQty(row.totalPhysical)}
                          </td>
                          <td className="p-3 text-right text-muted-foreground">
                            {row.vehiclesHolding}
                          </td>
                          <td className="p-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-8 px-2 text-xs gap-1"
                                onClick={() => setExpandedPipeId(isOpen ? null : row.pipe_type_id)}
                              >
                                {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                                Locations
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-8 px-2 text-xs gap-1"
                                onClick={() => openHistoryForPipe(row.pipe_type_id)}
                              >
                                <History className="h-3.5 w-3.5" />
                                History
                              </Button>
                              {!row.is_predefined && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-8 px-2 text-xs text-muted-foreground hover:text-destructive gap-1"
                                  disabled={row.totalPhysical > 0 || archivePipeTypeMutation.isPending}
                                  title={row.totalPhysical > 0 ? 'Reduce stock to 0 across Godown & vehicles before archiving' : 'Archive custom pipe type safely'}
                                  onClick={() => archivePipeTypeMutation.mutate(row.pipe_type_id)}
                                >
                                  <Archive className="h-3.5 w-3.5" />
                                  Archive
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="border-t bg-muted/20">
                            <td colSpan={6} className="p-3">
                              {row.godownStock === 0 && row.breakdown.length === 0 ? (
                                <p className="text-xs text-muted-foreground">No stock currently held in Godown or any vehicle for {row.name}.</p>
                              ) : (
                                <div className="flex flex-wrap gap-2">
                                  {row.godownStock > 0 && (
                                    <div className="rounded-md border bg-card px-3 py-1.5 text-xs flex items-center gap-2">
                                      <Warehouse className="h-3.5 w-3.5 text-primary" />
                                      <span className="font-medium">Godown</span>
                                      <Badge variant="secondary">{formatPipeQty(row.godownStock)}</Badge>
                                    </div>
                                  )}
                                  {row.breakdown.map(b => (
                                    <div key={b.vehicle_id} className="rounded-md border bg-card px-3 py-1.5 text-xs flex items-center gap-2">
                                      <Truck className="h-3.5 w-3.5 text-muted-foreground" />
                                      <span className="font-medium">{b.vehicle_name}</span>
                                      <Badge variant="secondary">{formatPipeQty(b.qty)}</Badge>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>

        {/* ── TAB 3: HISTORY ─────────────────────────────────────────────── */}
        <TabsContent value="history" className="space-y-4">
          {/* Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            <select
              aria-label="Filter history by location"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              value={histLocation}
              onChange={e => setHistLocation(e.target.value)}
            >
              <option value="">All Locations</option>
              <option value={GODOWN_ID}>Godown</option>
              {vehicles.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>

            <select
              aria-label="Filter history by pipe type"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              value={histPipeType}
              onChange={e => setHistPipeType(e.target.value)}
            >
              <option value="">All Pipe Types</option>
              {historyPipeOptions.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>

            <select
              aria-label="Filter history by transaction type"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              value={histTxnType}
              onChange={e => setHistTxnType(e.target.value)}
            >
              <option value="">All Types</option>
              <option value="stock_added">Stock Added</option>
              <option value="stock_reduced">Stock Reduced</option>
              <option value="transfer_in">Stock Transferred In</option>
              <option value="transfer_out">Stock Transferred Out</option>
            </select>

            <Input
              type="date"
              aria-label="From date"
              className="h-9 text-sm"
              value={histFrom}
              onChange={e => setHistFrom(e.target.value)}
            />

            <Input
              type="date"
              aria-label="To date"
              className="h-9 text-sm"
              value={histTo}
              onChange={e => setHistTo(e.target.value)}
            />
          </div>

          {hasHistoryFilters && (
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Showing {filteredTransactions.length} matching transaction{filteredTransactions.length === 1 ? '' : 's'}</span>
              <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs gap-1" onClick={clearHistoryFilters}>
                <X className="h-3.5 w-3.5" /> Clear Filters
              </Button>
            </div>
          )}

          {filteredTransactions.length === 0 ? (
            <EmptyState
              icon={History}
              title={hasHistoryFilters ? 'No matching transactions' : (lang === 'hi' ? 'कोई लेनदेन नहीं' : lang === 'hl' ? 'Koi transactions nahi' : 'No transactions yet')}
              description={hasHistoryFilters ? 'Try adjusting or clearing your history filters.' : 'Stock additions, adjustments, and transfers will appear here.'}
            />
          ) : (
            <div className="rounded-lg border overflow-x-auto bg-card">
              <table className="w-full text-sm min-w-[720px]">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="text-left p-3 font-medium whitespace-nowrap">Date</th>
                    <th className="text-left p-3 font-medium whitespace-nowrap">Transaction Type</th>
                    <th className="text-left p-3 font-medium whitespace-nowrap">Pipe Type</th>
                    <th className="text-left p-3 font-medium whitespace-nowrap">From Location</th>
                    <th className="text-left p-3 font-medium whitespace-nowrap">To Location</th>
                    <th className="text-right p-3 font-medium whitespace-nowrap">Quantity</th>
                    <th className="text-left p-3 font-medium">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTransactions.map(tx => {
                    const meta = getTxnMeta(tx)
                    const qty = Number(tx.quantity || 0)
                    const dateVal = getTxnDateISO(tx)
                    const fromName = getTxnSourceLabel(tx)
                    const toName   = getTxnDestLabel(tx)

                    return (
                      <tr key={tx.id} className="border-t hover:bg-muted/30 transition-colors">
                        <td className="p-3 text-muted-foreground whitespace-nowrap">{formatDate(dateVal)}</td>
                        <td className="p-3 whitespace-nowrap">
                          <Badge variant={meta.color} className="text-xs">{meta.label}</Badge>
                        </td>
                        <td className="p-3 font-medium whitespace-nowrap">{tx.pipe_types?.name || '—'}</td>
                        <td className="p-3 text-muted-foreground whitespace-nowrap">{fromName}</td>
                        <td className="p-3 text-muted-foreground whitespace-nowrap">{toName}</td>
                        <td className={`p-3 text-right font-semibold whitespace-nowrap ${qty >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                          {qty > 0 ? `+${formatPipeQty(qty)}` : formatPipeQty(qty)}
                        </td>
                        <td className="p-3 text-muted-foreground max-w-[240px] truncate" title={tx.reference_note || ''}>
                          {tx.reference_note || '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Add Stock Dialog */}
      <Dialog open={showAddStock} onOpenChange={setShowAddStock}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Add Pipe Stock</DialogTitle></DialogHeader>
          {showAddStock && (
            <AddStockForm
              pipeTypes={activePipeTypes}
              vehicles={vehicles}
              userId={user?.id}
              defaultLocation={defaultAddLocation}
              onSave={d => addStockMutation.mutateAsync(d)}
              onCancel={() => setShowAddStock(false)}
              loading={addStockMutation.isPending}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Plus / Minus Adjustment Dialog */}
      <Dialog open={Boolean(adjustTarget)} onOpenChange={v => { if (!v) setAdjustTarget(null) }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {adjustTarget?.mode === 'reduce' ? 'Reduce Pipe Stock' : 'Increase Pipe Stock'}
            </DialogTitle>
          </DialogHeader>
          {adjustTarget && (
            <StockAdjustForm
              target={adjustTarget}
              userId={user?.id}
              onSave={d => adjustStockMutation.mutateAsync(d)}
              onCancel={() => setAdjustTarget(null)}
              loading={adjustStockMutation.isPending}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Transfer Dialog */}
      <Dialog open={showTransfer} onOpenChange={setShowTransfer}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Transfer Pipe Stock</DialogTitle></DialogHeader>
          {showTransfer && (
            <TransferForm
              pipeTypes={activePipeTypes}
              vehicles={vehicles}
              userId={user?.id}
              godownStock={godownStock}
              allVehicleStock={allVehicleStock}
              onSave={d => transferMutation.mutateAsync(d)}
              onCancel={() => setShowTransfer(false)}
              loading={transferMutation.isPending}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Add New Pipe Type Dialog */}
      <Dialog open={showAddPipeType} onOpenChange={setShowAddPipeType}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Add New Pipe Type</DialogTitle></DialogHeader>
          {showAddPipeType && (
            <AddPipeTypeForm
              categories={categories}
              existingPipeTypes={rawPipeTypes}
              onSave={d => addPipeTypeMutation.mutateAsync(d)}
              onCancel={() => setShowAddPipeType(false)}
              loading={addPipeTypeMutation.isPending}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
