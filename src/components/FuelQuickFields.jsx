import React, { useState, useMemo, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { fuelApi, vehiclesApi } from '@/lib/api'
import { formatCurrency } from '@/lib/format'
import { detectFuelKind, stripFuelTypeTag } from '@/lib/vehicleFullAccounting'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Fuel, Search, X, Store, Truck } from 'lucide-react'
import { toast } from 'sonner'

export function makeRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

export const FUEL_PAYMENT_MODES = [
  { value: 'cash',          label: 'Cash (Paid Now)' },
  { value: 'upi',           label: 'UPI (Paid Now)' },
  { value: 'bank_transfer', label: 'Bank Transfer (Paid Now)' },
  { value: 'cheque',        label: 'Cheque (Paid Now)' },
  { value: 'credit',        label: 'Credit (Pay Later — Pump Due)' },
  { value: 'other',         label: 'Other (Paid Now)' },
]

export function invalidateFuelRelated(qc) {
  const keys = [
    'daily-ledger',
    'dashboard-summary',
    'fuel-entries',
    'fuel-suppliers',
    'fuel-suppliers-list',
    'supplier',
    'supplier-ledger',
    'vehicle-fuel',
    'vehicle-summary',
    'vehicles-summary',
    'vehicle-accounting',
    'fuel-report',
    'vehicles-report',
  ]
  for (const k of keys) {
    qc.invalidateQueries({ queryKey: [k] })
  }
}

export function formatFuelModeLabel(mode = 'cash') {
  const m = String(mode || 'cash').toLowerCase()
  if (m === 'upi') return 'UPI'
  if (m === 'bank_transfer') return 'Bank Transfer'
  if (m === 'cheque') return 'Cheque'
  if (m === 'credit') return 'Credit'
  if (m === 'other') return 'Other'
  return 'Cash'
}

export function formatLitresRate(qty, rate) {
  const q = Number(qty)
  const r = Number(rate)
  if (q > 0 && r > 0) return `${q}L @ ₹${r}/L`
  if (q > 0) return `${q}L`
  if (r > 0) return `@ ₹${r}/L`
  return null
}

/**
 * Inline searchable selector that expands cleanly inside document flow
 * (never overlaps sibling form fields or gets clipped by modal overflow).
 */
export function SearchablePicker({
  label,
  placeholder,
  items,
  selectedId,
  onSelect,
  filterFn,
  renderItem,
  renderSelected,
  error,
  icon: Icon,
  emptyText = 'No matching records found',
}) {
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)

  const selected = useMemo(
    () => items.find(it => it.id === selectedId) || null,
    [items, selectedId]
  )

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = q ? items.filter(it => filterFn(it, q)) : items
    return list.slice(0, 25)
  }, [items, search, filterFn])

  if (selected) {
    return (
      <div className="space-y-1">
        <Label>{label}</Label>
        <div className={`flex items-center justify-between gap-2 px-3 py-2 rounded-md border bg-muted/40 text-sm ${error ? 'border-red-500' : 'border-input'}`}>
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {Icon && <Icon className="h-4 w-4 text-muted-foreground shrink-0" />}
            <div className="min-w-0 flex-1">{renderSelected(selected)}</div>
          </div>
          <button
            type="button"
            onClick={() => { onSelect(''); setSearch(''); setOpen(true) }}
            className="text-muted-foreground hover:text-foreground p-0.5 rounded shrink-0"
            title="Clear selection"
            aria-label={`Clear ${label}`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {error && <p className="text-xs text-red-500">{error}</p>}
      </div>
    )
  }

  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <div className="relative">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
        <Input
          placeholder={placeholder}
          value={search}
          onChange={e => { setSearch(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 180)}
          className={`pl-8 ${error ? 'border-red-500' : ''}`}
          autoComplete="off"
        />
      </div>
      {error && <p className="text-xs text-red-500">{error}</p>}

      {open && (
        <div className="mt-1 border border-border rounded-md shadow-lg bg-popover max-h-48 overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="p-3 text-xs text-muted-foreground">{emptyText}</div>
          ) : filtered.map(it => (
            <button
              key={it.id}
              type="button"
              className="w-full text-left px-3 py-2 hover:bg-muted transition-colors border-b border-muted/40 last:border-0"
              onMouseDown={e => e.preventDefault()}
              onClick={() => {
                onSelect(it.id)
                setSearch('')
                setOpen(false)
              }}
            >
              {renderItem(it)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * Dynamic Fuel Expense fields shared between Quick Entry and Fuel Edit modal.
 */
export function FuelQuickFields({
  supplierId,
  onSupplierChange,
  vehicleId,
  onVehicleChange,
  fuelType,
  onFuelTypeChange,
  litres,
  onLitresChange,
  rate,
  onRateChange,
  amount,
  onAmountChange,
  payMode,
  fieldErrors = {},
  clearError,
  supplierRequired = true,
}) {
  const { data: suppliers = [] } = useQuery({
    queryKey: ['fuel-suppliers-list'],
    queryFn: () => fuelApi.getSuppliers().then(r => r.data || []),
  })

  const { data: vehicles = [] } = useQuery({
    queryKey: ['vehicles-list'],
    queryFn: () => vehiclesApi.getAll().then(r => r.data || []),
  })

  function handleQtyOrRateChange(nextQtyStr, nextRateStr) {
    const q = parseFloat(nextQtyStr)
    const r = parseFloat(nextRateStr)
    if (q > 0 && r > 0) {
      const calc = q * r
      onAmountChange(Number.isInteger(calc) ? String(calc) : calc.toFixed(2))
      clearError?.('amount')
    }
  }

  const selectedSupplier = suppliers.find(s => s.id === supplierId)

  return (
    <div className="space-y-4">
      <SearchablePicker
        label={supplierRequired ? 'Petrol Pump / Fuel Supplier *' : 'Petrol Pump / Fuel Supplier'}
        placeholder="Search petrol pump / supplier…"
        icon={Store}
        items={suppliers}
        selectedId={supplierId}
        onSelect={id => { onSupplierChange(id); clearError?.('supplier') }}
        error={fieldErrors.supplier}
        emptyText="No fuel suppliers found. Add one under Fuel → Suppliers."
        filterFn={(s, q) =>
          s.name?.toLowerCase().includes(q) || s.contact?.toLowerCase().includes(q)
        }
        renderSelected={s => {
          const due = Number(s.outstanding || 0)
          return (
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium truncate">{s.name}</span>
              <span className={`text-xs font-semibold shrink-0 ${due > 0 ? 'text-orange-500' : 'text-green-600'}`}>
                {due > 0 ? `${formatCurrency(due)} due` : 'Settled'}
              </span>
            </div>
          )
        }}
        renderItem={s => {
          const due = Number(s.outstanding || 0)
          return (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-sm leading-snug truncate">{s.name}</p>
                {s.contact && <p className="text-xs text-muted-foreground">{s.contact}</p>}
              </div>
              <span className={`text-xs font-semibold shrink-0 ${due > 0 ? 'text-orange-500' : due < 0 ? 'text-blue-500' : 'text-green-600'}`}>
                {due > 0 ? `${formatCurrency(due)} due` : due < 0 ? `Adv ${formatCurrency(Math.abs(due))}` : 'Settled'}
              </span>
            </div>
          )
        }}
      />

      <SearchablePicker
        label="Vehicle *"
        placeholder="Search vehicle by name or reg no…"
        icon={Truck}
        items={vehicles}
        selectedId={vehicleId}
        onSelect={id => { onVehicleChange(id); clearError?.('vehicle') }}
        error={fieldErrors.vehicle}
        emptyText="No active vehicles found."
        filterFn={(v, q) =>
          v.name?.toLowerCase().includes(q) || v.reg_number?.toLowerCase().includes(q)
        }
        renderSelected={v => (
          <span className="font-medium truncate block">
            {v.name}{v.reg_number ? ` (${v.reg_number})` : ''}
          </span>
        )}
        renderItem={v => (
          <div>
            <p className="font-semibold text-sm leading-snug">{v.name}</p>
            {v.reg_number && <p className="text-xs text-muted-foreground">{v.reg_number}</p>}
          </div>
        )}
      />

      {onFuelTypeChange && (
        <div className="space-y-1">
          <Label>Fuel Type *</Label>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Fuel type">
            {[
              { value: 'diesel', label: 'Diesel' },
              { value: 'petrol', label: 'Petrol' },
            ].map(opt => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={fuelType === opt.value}
                onClick={() => onFuelTypeChange(opt.value)}
                className={`py-2 px-3 rounded-md border text-sm font-medium transition-colors ${
                  fuelType === opt.value
                    ? 'border-orange-500 bg-orange-500/10 text-orange-600 dark:text-orange-400'
                    : 'border-input bg-background text-muted-foreground hover:bg-muted/50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label>Fuel Qty (Litres) <span className="text-xs text-muted-foreground">(optional)</span></Label>
          <Input
            type="number"
            step="0.01"
            min="0.01"
            placeholder="e.g. 50"
            value={litres}
            onChange={e => {
              const v = e.target.value
              onLitresChange(v)
              handleQtyOrRateChange(v, rate)
            }}
          />
        </div>
        <div className="space-y-1">
          <Label>Rate / Litre (₹) <span className="text-xs text-muted-foreground">(optional)</span></Label>
          <Input
            type="number"
            step="0.01"
            min="0.01"
            placeholder="e.g. 95.50"
            value={rate}
            onChange={e => {
              const v = e.target.value
              onRateChange(v)
              handleQtyOrRateChange(litres, v)
            }}
          />
        </div>
      </div>

      {selectedSupplier && payMode && Number(amount) > 0 && (
        <p className={`text-xs rounded-md px-2.5 py-1.5 border ${
          payMode === 'credit'
            ? 'bg-orange-500/10 border-orange-500/30 text-orange-600 dark:text-orange-400'
            : 'bg-green-500/10 border-green-500/30 text-green-700 dark:text-green-400'
        }`}>
          {payMode === 'credit'
            ? `Credit Purchase: Adds ${formatCurrency(amount)} to ${selectedSupplier.name} payable balance.`
            : `Paid via ${formatFuelModeLabel(payMode)}: Settles immediately — does NOT add to ${selectedSupplier.name} due.`}
        </p>
      )}
    </div>
  )
}

/**
 * Reusable modal to Edit an existing Fuel Entry (updates Daily Ledger, Supplier Ledger & Vehicle Expense atomically).
 */
export function FuelEditDialog({ entry, onClose, onSaved }) {
  const qc = useQueryClient()
  const detectedKind = detectFuelKind(entry)
  const [supplierId, setSupplierId] = useState(entry?.supplier_id || '')
  const [vehicleId, setVehicleId]   = useState(entry?.vehicle_id || '')
  const [fuelType, setFuelType]     = useState(detectedKind === 'petrol' ? 'petrol' : 'diesel')
  const [litres, setLitres]         = useState(entry?.quantity_litres ? String(entry.quantity_litres) : '')
  const [rate, setRate]             = useState(entry?.rate_per_litre ? String(entry.rate_per_litre) : '')
  const [amount, setAmount]         = useState(entry?.total_amount ? String(entry.total_amount) : '')
  const [date, setDate]             = useState(entry?.entry_date || '')
  const [payMode, setPayMode]       = useState(entry?.payment_mode || 'cash')
  const [notes, setNotes]           = useState(stripFuelTypeTag(entry?.notes || ''))
  const [saving, setSaving]         = useState(false)
  const [fieldErrors, setFieldErrors] = useState({})
  const submittingRef = useRef(false)

  const supplierRequired = Boolean(entry?.supplier_id) || payMode === 'credit'

  async function handleSubmit() {
    if (submittingRef.current || saving) return
    const errors = {}
    if (supplierRequired && !supplierId) errors.supplier = 'Select a petrol pump / supplier'
    if (!vehicleId) errors.vehicle = 'Select a vehicle'
    if (!amount || isNaN(Number(amount)) || Number(amount) <= 0) errors.amount = 'Enter a valid amount > 0'
    if (litres !== '' && (isNaN(Number(litres)) || Number(litres) <= 0)) errors.litres = 'Litres must be > 0'
    if (rate !== '' && (isNaN(Number(rate)) || Number(rate) <= 0)) errors.rate = 'Rate must be > 0'
    if (Object.keys(errors).length) { setFieldErrors(errors); return }

    submittingRef.current = true
    setSaving(true)
    try {
      const { error } = await fuelApi.updateEntrySafe(entry.id, {
        vehicle_id:       vehicleId,
        supplier_id:      supplierId || null,
        entry_date:       date,
        total_amount:     Number(amount),
        payment_mode:     payMode,
        fuel_type:        fuelType,
        quantity_litres:  litres === '' ? null : Number(litres),
        rate_per_litre:   rate === '' ? null : Number(rate),
        notes:            notes.trim() || null,
        require_supplier: supplierRequired,
      })
      if (error) throw new Error(error.message || 'Failed to update fuel entry')
      invalidateFuelRelated(qc)
      toast.success('Fuel entry updated across all views!')
      onSaved?.()
      onClose()
    } catch (e) {
      toast.error(e.message || 'Failed to update fuel entry')
    } finally {
      submittingRef.current = false
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-lg w-full">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Fuel className="h-5 w-5 text-orange-500" /> Edit Fuel Entry
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <FuelQuickFields
            supplierId={supplierId}
            onSupplierChange={setSupplierId}
            vehicleId={vehicleId}
            onVehicleChange={setVehicleId}
            fuelType={fuelType}
            onFuelTypeChange={setFuelType}
            litres={litres}
            onLitresChange={setLitres}
            rate={rate}
            onRateChange={setRate}
            amount={amount}
            onAmountChange={setAmount}
            payMode={payMode}
            fieldErrors={fieldErrors}
            clearError={k => setFieldErrors(f => ({ ...f, [k]: '' }))}
            supplierRequired={supplierRequired}
          />

          <div className="space-y-1">
            <Label>Amount (₹) *</Label>
            <div className="relative">
              <span className="absolute left-3 top-2.5 text-muted-foreground font-semibold">₹</span>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                className={`pl-7 ${fieldErrors.amount ? 'border-red-500' : ''}`}
                value={amount}
                onChange={e => { setAmount(e.target.value); setFieldErrors(f => ({ ...f, amount: '' })) }}
              />
            </div>
            {fieldErrors.amount && <p className="text-xs text-red-500">{fieldErrors.amount}</p>}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Date *</Label>
              <Input type="date" value={date} onChange={e => setDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Payment Mode *</Label>
              <select
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                value={payMode}
                onChange={e => setPayMode(e.target.value)}
              >
                {FUEL_PAYMENT_MODES.map(m => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <Label>Description / Notes (optional)</Label>
            <Input
              placeholder="Enter details…"
              value={notes}
              onChange={e => setNotes(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter className="flex gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={saving} className="bg-orange-600 hover:bg-orange-700 text-white">
            {saving ? 'Updating…' : 'Update Fuel Entry'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
