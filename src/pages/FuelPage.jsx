import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { fuelApi, vehiclesApi } from '@/lib/api'
import { formatCurrency, formatDate, todayLocalISO } from '@/lib/format'
import PageHeader from '@/components/PageHeader'
import SearchInput from '@/components/SearchInput'
import LoadingSpinner from '@/components/LoadingSpinner'
import EmptyState from '@/components/EmptyState'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Fuel, Plus, Droplets, Store, ChevronRight, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Link } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'
import ConfirmDialog from '@/components/ConfirmDialog'
import { FuelEditDialog, formatLitresRate, formatFuelModeLabel, invalidateFuelRelated, makeRequestId } from '@/components/FuelQuickFields'
import { detectFuelKind, stripFuelTypeTag } from '@/lib/vehicleFullAccounting'

function FuelEntryForm({ onSave, onCancel, loading, vehicles, suppliers }) {
  const today = todayLocalISO()
  const reqIdRef = React.useRef(makeRequestId())
  const [form, setForm] = useState({
    vehicle_id: '', supplier_id: '', entry_date: today, fuel_type: 'diesel',
    quantity_litres: '', rate_per_litre: '', payment_mode: 'cash', amount_paid: '', notes: '',
  })
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const qty = parseFloat(form.quantity_litres) || 0
  const rate = parseFloat(form.rate_per_litre) || 0
  const totalAmount = qty * rate

  const handleSubmit = (e) => {
    e.preventDefault()
    if (loading) return
    if (!form.vehicle_id || !form.quantity_litres || !form.rate_per_litre) {
      toast.error('Vehicle, quantity and rate are required'); return
    }
    if (qty <= 0 || rate <= 0) {
      toast.error('Quantity and rate must be greater than zero'); return
    }
    onSave({
      ...form,
      quantity_litres: qty,
      rate_per_litre: rate,
      total_amount: totalAmount,
      amount_paid: parseFloat(form.amount_paid) || (form.payment_mode === 'cash' ? totalAmount : 0),
      supplier_id: form.supplier_id || null,
      client_request_id: reqIdRef.current,
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1">
          <Label>Vehicle *</Label>
          <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.vehicle_id} onChange={e => set('vehicle_id', e.target.value)} required>
            <option value="">Select vehicle</option>
            {vehicles.map(v => <option key={v.id} value={v.id}>{v.name} ({v.reg_number})</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label>Fuel Supplier (Petrol Pump)</Label>
          <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.supplier_id} onChange={e => set('supplier_id', e.target.value)}>
            <option value="">Select supplier (optional)</option>
            {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label>Date *</Label>
          <Input type="date" value={form.entry_date} onChange={e => set('entry_date', e.target.value)} required />
        </div>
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
                aria-pressed={form.fuel_type === opt.value}
                onClick={() => set('fuel_type', opt.value)}
                className={`h-10 rounded-md border text-sm font-medium transition-colors ${
                  form.fuel_type === opt.value
                    ? 'border-orange-500 bg-orange-500/10 text-orange-600 dark:text-orange-400'
                    : 'border-input bg-background text-muted-foreground hover:bg-muted/50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1">
          <Label>Quantity (Litres) *</Label>
          <Input type="number" step="0.01" value={form.quantity_litres} onChange={e => set('quantity_litres', e.target.value)} placeholder="e.g. 50" required />
        </div>
        <div className="space-y-1">
          <Label>Rate per Litre (₹) *</Label>
          <Input type="number" step="0.01" value={form.rate_per_litre} onChange={e => set('rate_per_litre', e.target.value)} placeholder="e.g. 95.50" required />
        </div>
        <div className="space-y-1">
          <Label>Total Amount</Label>
          <div className="flex h-10 items-center px-3 rounded-md border bg-muted font-semibold text-primary">{formatCurrency(totalAmount)}</div>
        </div>
        <div className="space-y-1">
          <Label>Payment Mode *</Label>
          <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.payment_mode} onChange={e => set('payment_mode', e.target.value)}>
            <option value="cash">Cash (Paid Now)</option>
            <option value="credit">Credit (Pay Later)</option>
          </select>
        </div>
        {form.payment_mode === 'credit' && (
          <div className="space-y-1">
            <Label>Amount Paid Now (₹)</Label>
            <Input type="number" step="0.01" value={form.amount_paid} onChange={e => set('amount_paid', e.target.value)} placeholder="0 if full credit" />
          </div>
        )}
        <div className="space-y-1 sm:col-span-2">
          <Label>Notes</Label>
          <Input value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Any notes" />
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>Cancel</Button>
        <Button type="submit" disabled={loading}>{loading ? 'Saving...' : 'Add Fuel Entry'}</Button>
      </DialogFooter>
    </form>
  )
}

export default function FuelPage() {
  const { lang } = useLang()
  const qc = useQueryClient()
  const { user } = useAuth()
  const [showForm, setShowForm] = useState(false)
  const [vehicleFilter, setVehicleFilter] = useState('')
  const [search, setSearch] = useState('')
  const [editingEntry, setEditingEntry] = useState(null)
  const [deletingEntry, setDeletingEntry] = useState(null)
  const [deletingPending, setDeletingPending] = useState(false)

  const { data: entries = [], isLoading } = useQuery({
    queryKey: ['fuel-entries', vehicleFilter],
    queryFn: () => fuelApi.getEntries(vehicleFilter ? { vehicle_id: vehicleFilter } : {}).then(r => r.data || []),
  })
  const { data: vehicles = [] } = useQuery({ queryKey: ['vehicles-list'], queryFn: () => vehiclesApi.getAll().then(r => r.data || []) })
  const { data: suppliers = [] } = useQuery({ queryKey: ['fuel-suppliers-list'], queryFn: () => fuelApi.getSuppliers().then(r => r.data || []) })

  const createEntry = useMutation({
    mutationFn: (data) => fuelApi.createEntrySafe({
      ...data,
      require_supplier: Boolean(data.supplier_id) || data.payment_mode === 'credit',
      created_by: user?.id,
    }),
    onSuccess: (res) => {
      if (res?.error) {
        toast.error(res.error.message || 'Failed to add entry')
        return
      }
      invalidateFuelRelated(qc)
      toast.success(lang === 'hi' ? 'ईंधन प्रविष्टि जोड़ी गई' : lang === 'hl' ? 'Diesel entry add ho gayi' : 'Fuel entry added')
      setShowForm(false)
    },
    onError: (e) => toast.error(e.message || 'Failed to add entry'),
  })

  async function handleDeleteConfirm() {
    if (!deletingEntry?.id || deletingPending) return
    setDeletingPending(true)
    try {
      const { error } = await fuelApi.deleteEntrySafe(deletingEntry.id)
      if (error) throw new Error(error.message || 'Failed to delete entry')
      invalidateFuelRelated(qc)
      toast.success('Fuel entry deleted')
      setDeletingEntry(null)
    } catch (e) {
      toast.error(e.message || 'Failed to delete entry')
    } finally {
      setDeletingPending(false)
    }
  }

  const filtered = entries.filter(e =>
    (!search || e.vehicles?.name?.toLowerCase().includes(search.toLowerCase()) || e.fuel_suppliers?.name?.toLowerCase().includes(search.toLowerCase()))
  )
  const totalFuel = filtered.reduce((s, e) => s + Number(e.total_amount || 0), 0)
  const totalLitres = filtered.reduce((s, e) => s + Number(e.quantity_litres || e.litres || 0), 0)
  const totalCredit = filtered.filter(e => e.payment_mode === 'credit').reduce((s, e) => s + Number(e.total_amount || 0) - Number(e.amount_paid || 0), 0)

  if (isLoading) return <LoadingSpinner />

  return (
    <div>
      <PageHeader
        title={t('fuel_management', lang)}
        description="Track fuel purchases for all vehicles"
        action={() => setShowForm(true)}
        actionLabel={t('add_fuel_entry', lang)}
        actionIcon={Plus}
      />

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Total Entries</p><p className="text-2xl font-bold">{filtered.length}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Total Litres</p><p className="text-2xl font-bold">{totalLitres.toFixed(0)}L</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Total Cost</p><p className="text-2xl font-bold text-orange-600">{formatCurrency(totalFuel)}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Credit Due</p><p className="text-2xl font-bold text-red-600">{formatCurrency(totalCredit)}</p></CardContent></Card>
      </div>

      {/* ── Petrol Pump Overview ───────────────────────────────── */}
      <div className="mb-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Store className="h-4 w-4 text-orange-500 shrink-0" />Petrol Pump Overview
          </h2>
          <Button variant="outline" size="sm" asChild className="max-w-full h-auto py-1.5 whitespace-normal text-left">
            <Link to="/fuel/suppliers">Manage All Suppliers &amp; Outstanding →</Link>
          </Button>
        </div>

        {/* Consolidated bar */}
        {suppliers.length > 0 && (() => {
          const totPurchases = suppliers.reduce((s, sup) => s + Number(sup.totalDebit ?? sup.total_purchases ?? sup.total_credit_purchases ?? 0), 0)
          const totPaid = suppliers.reduce((s, sup) => s + Number(sup.totalCredit ?? sup.total_paid ?? 0), 0)
          const totDue = suppliers.reduce((s, sup) => s + Number(sup.outstanding ?? 0), 0)
          const dueCount = suppliers.filter(sup => Number(sup.outstanding) > 0).length
          return (
            <div className="rounded-xl border bg-orange-50/50 dark:bg-orange-950/20 border-orange-200 dark:border-orange-900/50 p-4 grid grid-cols-2 md:grid-cols-5 gap-3 text-center">
              <div><p className="text-xs text-muted-foreground">Total Pumps</p><p className="text-xl font-bold">{suppliers.length}</p></div>
              <div><p className="text-xs text-muted-foreground">Total Purchased</p><p className="text-xl font-bold text-orange-600">{formatCurrency(totPurchases)}</p></div>
              <div><p className="text-xs text-muted-foreground">Total Paid</p><p className="text-xl font-bold text-green-600">{formatCurrency(totPaid)}</p></div>
              <div><p className="text-xs text-muted-foreground">Total Outstanding</p>
                <p className={`text-xl font-bold ${totDue > 0 ? 'text-red-600' : 'text-green-600'}`}>{formatCurrency(totDue)}</p></div>
              <div><p className="text-xs text-muted-foreground">Status</p>
                <p className="text-sm font-semibold mt-1">
                  {dueCount > 0
                    ? <span className="text-red-600">{dueCount} Due · {suppliers.length - dueCount} Settled</span>
                    : <span className="text-green-600">All Settled ✓</span>}
                </p>
              </div>
            </div>
          )
        })()}

        {/* Per-pump clickable cards */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {suppliers.map(sup => {
            const debit = Number(sup.totalDebit ?? sup.total_purchases ?? sup.total_credit_purchases ?? 0)
            const credit = Number(sup.totalCredit ?? sup.total_paid ?? 0)
            const due = Number(sup.outstanding ?? 0)
            const advance = Math.max(0, credit - debit)
            return (
              <Link key={sup.id} to={`/fuel/suppliers/${sup.id}`}>
                <Card className={`hover:shadow-md transition-shadow cursor-pointer ${due > 0 ? 'border-orange-200' : 'border-green-200'}`}>
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <div className="flex items-center gap-2">
                        <div className={`p-2 rounded-lg shrink-0 ${due > 0 ? 'bg-orange-50' : 'bg-green-50'}`}>
                          <Store className={`h-5 w-5 ${due > 0 ? 'text-orange-600' : 'text-green-600'}`} />
                        </div>
                        <div>
                          <p className="font-semibold leading-tight">{sup.name}</p>
                          {sup.contact && <p className="text-xs text-muted-foreground">{sup.contact}</p>}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {due > 0
                          ? <Badge className="bg-red-100 text-red-700 border-red-200 text-xs">Outstanding</Badge>
                          : advance > 0
                            ? <Badge className="bg-blue-100 text-blue-700 border-blue-200 text-xs">Advance</Badge>
                            : <Badge className="bg-green-100 text-green-700 border-green-200 text-xs">Settled ✓</Badge>}
                        <ChevronRight className="h-4 w-4 text-muted-foreground" />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center text-xs">
                      <div className="rounded-lg bg-muted/50 p-2">
                        <p className="text-muted-foreground">Total Debit</p>
                        <p className="font-semibold text-orange-600 mt-0.5">{formatCurrency(debit)}</p>
                      </div>
                      <div className="rounded-lg bg-muted/50 p-2">
                        <p className="text-muted-foreground">Total Credit</p>
                        <p className="font-semibold text-green-600 mt-0.5">{formatCurrency(credit)}</p>
                      </div>
                      <div className={`rounded-lg p-2 ${due > 0 ? 'bg-red-50' : 'bg-green-50'}`}>
                        <p className="text-muted-foreground">{due > 0 ? 'Due' : advance > 0 ? 'Advance' : 'Settled'}</p>
                        <p className={`font-bold mt-0.5 ${due > 0 ? 'text-red-600' : 'text-green-600'}`}>
                          {formatCurrency(due > 0 ? due : advance)}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            )
          })}
          {suppliers.length === 0 && (
            <div className="col-span-full text-center py-6 text-muted-foreground text-sm">
              No suppliers added yet. <Link to="/fuel/suppliers" className="text-primary underline">Add a supplier</Link>
            </div>
          )}
        </div>
      </div>

      {/* Filters row */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <SearchInput value={search} onChange={setSearch} placeholder="Search by vehicle or supplier..." className="flex-1" />
        <select className="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm sm:w-48" value={vehicleFilter} onChange={e => setVehicleFilter(e.target.value)}>
          <option value="">All Vehicles</option>
          {vehicles.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={Fuel} title={t('no_fuel', lang)} description={lang === 'hi' ? 'पहली ईंधन खरीद दर्ज करें' : lang === 'hl' ? 'Pehli diesel kharidi record karo' : 'Record your first fuel purchase'} action={() => setShowForm(true)} actionLabel={t('add_fuel_entry', lang)} />
      ) : (
        <div className="grid gap-3">
          {filtered.map(entry => {
            const lrText = formatLitresRate(entry.quantity_litres, entry.rate_per_litre)
            const fuelKind = detectFuelKind(entry)
            const cleanNotes = stripFuelTypeTag(entry.notes)
            return (
              <Card key={entry.id}>
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold">{entry.vehicles?.name}</span>
                        {fuelKind !== 'unspecified' && (
                          <Badge variant="outline" className="text-xs border-orange-500/40 text-orange-600 dark:text-orange-400">
                            {fuelKind === 'petrol' ? 'Petrol' : 'Diesel'}
                          </Badge>
                        )}
                        <Badge variant={entry.payment_mode === 'credit' ? 'warning' : 'outline'}>
                          {formatFuelModeLabel(entry.payment_mode)}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
                        <span className="text-sm text-muted-foreground">{formatDate(entry.entry_date)}</span>
                        {lrText && (
                          <span className="text-sm"><Droplets className="inline h-3 w-3 text-blue-400" /> {lrText}</span>
                        )}
                        {entry.fuel_suppliers?.name && (
                          <Link to={`/fuel/suppliers/${entry.supplier_id}`} className="text-sm text-primary hover:underline" onClick={e => e.stopPropagation()}>
                            📍 {entry.fuel_suppliers.name}
                          </Link>
                        )}
                      </div>
                      {cleanNotes && <p className="text-xs text-muted-foreground mt-1">{cleanNotes}</p>}
                    </div>
                    <div className="text-right shrink-0 flex flex-col items-end gap-1">
                      <p className="text-lg font-bold text-orange-600">{formatCurrency(entry.total_amount)}</p>
                      {entry.payment_mode === 'credit' && Number(entry.amount_paid) < Number(entry.total_amount) && (
                        <p className="text-xs text-red-600">Due: {formatCurrency(Number(entry.total_amount) - Number(entry.amount_paid))}</p>
                      )}
                      <div className="flex items-center gap-1 mt-0.5">
                        <button
                          type="button"
                          onClick={() => setEditingEntry(entry)}
                          className="p-1 text-muted-foreground hover:text-primary rounded"
                          title="Edit fuel entry"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingEntry(entry)}
                          className="p-1 text-muted-foreground hover:text-red-500 rounded"
                          title="Delete fuel entry"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{t('add_fuel_entry', lang)}</DialogTitle></DialogHeader>
          <FuelEntryForm
            onSave={d => createEntry.mutate(d)}
            onCancel={() => setShowForm(false)}
            loading={createEntry.isPending}
            vehicles={vehicles}
            suppliers={suppliers.map(s => ({ id: s.id, name: s.name }))}
          />
        </DialogContent>
      </Dialog>

      {editingEntry && (
        <FuelEditDialog
          entry={editingEntry}
          onClose={() => setEditingEntry(null)}
        />
      )}

      <ConfirmDialog
        open={Boolean(deletingEntry)}
        onOpenChange={v => { if (!v && !deletingPending) setDeletingEntry(null) }}
        title="Delete Fuel Entry?"
        description={deletingEntry
          ? `Remove fuel entry of ${formatCurrency(deletingEntry.total_amount)} (${formatDate(deletingEntry.entry_date)})? This updates Daily Ledger, Supplier Ledger, and Vehicle Expense totals.`
          : ''}
        confirmLabel="Delete Fuel Entry"
        onConfirm={handleDeleteConfirm}
        loading={deletingPending}
      />
    </div>
  )
}
