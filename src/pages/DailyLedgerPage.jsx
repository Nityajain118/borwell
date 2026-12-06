import React, { useState, useMemo, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { dailyLedgerApi, customersApi, expensesApi, fuelApi } from '@/lib/api'
import { formatCurrency, formatDate, todayLocalISO, startOfMonthLocalISO, startOfWeekLocalISO } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  TrendingUp, TrendingDown, IndianRupee, Plus, Search,
  ArrowUpRight, ArrowDownLeft, Users, Pencil, Trash2
} from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import LoadingSpinner from '@/components/LoadingSpinner'
import ConfirmDialog from '@/components/ConfirmDialog'
import {
  FuelQuickFields,
  FuelEditDialog,
  FUEL_PAYMENT_MODES,
  formatFuelModeLabel,
  invalidateFuelRelated,
  makeRequestId,
} from '@/components/FuelQuickFields'

// ── Allocate a payment across the customer's unpaid invoices (oldest-first) ──
// Returns array of { invoice_id, amount } allocations.
async function allocatePaymentToInvoices(customerId, totalAmount) {
  const { data: invoices, error } = await supabase
    .from('invoices')
    .select('id, final_amount, payments(amount)')
    .eq('customer_id', customerId)
    .neq('status', 'cancelled')
    .order('invoice_date', { ascending: true })

  if (error || !invoices || invoices.length === 0) {
    return [{ invoice_id: null, amount: totalAmount }]
  }

  const outstanding = invoices.map(inv => {
    const paid = (inv.payments || []).reduce((s, p) => s + Number(p.amount || 0), 0)
    return { id: inv.id, outstanding: Math.max(0, Number(inv.final_amount) - paid) }
  }).filter(x => x.outstanding > 0.01)

  if (outstanding.length === 0) return [{ invoice_id: null, amount: totalAmount }]

  const allocations = []
  let remaining = totalAmount
  for (const inv of outstanding) {
    if (remaining <= 0) break
    const apply = Math.min(remaining, inv.outstanding)
    allocations.push({ invoice_id: inv.id, amount: Number(apply.toFixed(2)) })
    remaining -= apply
  }
  if (remaining > 0.01) allocations.push({ invoice_id: null, amount: Number(remaining.toFixed(2)) })
  return allocations
}

// ── Sync invoice status after payment ─────────────────────────────────────────
async function syncInvoiceStatus(invoiceId) {
  if (!invoiceId) return
  const { data: inv } = await supabase
    .from('invoices').select('id, final_amount, payments(amount)').eq('id', invoiceId).single()
  if (!inv) return
  const totalPaid = (inv.payments || []).reduce((s, p) => s + Number(p.amount || 0), 0)
  const outstanding = Math.max(0, Number(inv.final_amount) - totalPaid)
  const newStatus = outstanding < 0.01 ? 'paid' : totalPaid > 0.01 ? 'partial' : 'unpaid'
  await supabase.from('invoices').update({ status: newStatus }).eq('id', invoiceId)
}

// ── Date helpers ──────────────────────────────────────────────────────────────
function todayISO() { return todayLocalISO() }
function startOfMonth() { return startOfMonthLocalISO() }
function startOfWeek() { return startOfWeekLocalISO() }

const CATEGORIES = [
  'All',
  'Customer Billing',
  'Payment Received',
  'Fuel Expense',
  'Fuel Supplier Payment',
  'Business Expense',
  'Other Income',
]

const PAYMENT_MODES = ['cash', 'upi', 'bank_transfer', 'cheque', 'other']

// ── Category color helper ─────────────────────────────────────────────────────
function categoryColor(cat) {
  if (cat === 'Payment Received' || cat === 'Other Income') return 'text-green-500'
  if (cat === 'Customer Billing') return 'text-blue-400'
  if (cat === 'Fuel Expense' || cat === 'Fuel Supplier Payment') return 'text-orange-400'
  return 'text-red-400'
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function DailyLedgerPage() {
  const qc = useQueryClient()

  const [datePreset, setDatePreset] = useState('today')
  const [customFrom, setCustomFrom] = useState(todayISO())
  const [customTo, setCustomTo]     = useState(todayISO())
  const [search, setSearch]         = useState('')
  const [catFilter, setCatFilter]   = useState('All')
  const [showEntry, setShowEntry]   = useState(false)
  const [editingFuel, setEditingFuel]     = useState(null)
  const [deletingFuel, setDeletingFuel]   = useState(null)
  const [deletingPending, setDeletingPending] = useState(false)

  function handleInvalidateAll() {
    invalidateFuelRelated(qc)
    qc.invalidateQueries({ queryKey: ['customers'] })
    qc.invalidateQueries({ queryKey: ['customers-summary'] })
    qc.invalidateQueries({ queryKey: ['payments'] })
    qc.invalidateQueries({ queryKey: ['expenses'] })
    qc.invalidateQueries({ queryKey: ['customer-ledger'] })
    qc.invalidateQueries({ queryKey: ['customer-invoices'] })
    qc.invalidateQueries({ queryKey: ['customer-payments'] })
    qc.invalidateQueries({ queryKey: ['customer-summary'] })
    qc.invalidateQueries({ queryKey: ['invoices'] })
  }

  async function confirmDeleteFuel() {
    if (!deletingFuel?.source_id || deletingPending) return
    setDeletingPending(true)
    try {
      const { error } = await fuelApi.deleteEntrySafe(deletingFuel.source_id)
      if (error) throw new Error(error.message || 'Failed to delete fuel entry')
      handleInvalidateAll()
      toast.success('Fuel entry deleted from all ledgers & totals')
      setDeletingFuel(null)
    } catch (e) {
      toast.error(e.message || 'Failed to delete fuel entry')
    } finally {
      setDeletingPending(false)
    }
  }

  const { from, to } = useMemo(() => {
    if (datePreset === 'today')  return { from: todayISO(), to: todayISO() }
    if (datePreset === 'week')   return { from: startOfWeek(), to: todayISO() }
    if (datePreset === 'month')  return { from: startOfMonth(), to: todayISO() }
    if (datePreset === 'all')    return { from: null, to: null }
    return { from: customFrom, to: customTo }
  }, [datePreset, customFrom, customTo])

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ['daily-ledger', from, to],
    queryFn: () => dailyLedgerApi.getAll({ from, to }).then(r => r.data || []),
    refetchInterval: 15000,
  })

  const filtered = useMemo(() => {
    let r = rows
    if (catFilter !== 'All') r = r.filter(x => x.category === catFilter)
    if (search.trim()) {
      const q = search.toLowerCase()
      r = r.filter(x =>
        x.description?.toLowerCase().includes(q) ||
        x.party?.toLowerCase().includes(q) ||
        x.category?.toLowerCase().includes(q)
      )
    }
    return r
  }, [rows, catFilter, search])

  const totalDebit  = useMemo(() => filtered.reduce((s, r) => s + (r.debit  || 0), 0), [filtered])
  const totalCredit = useMemo(() => filtered.reduce((s, r) => s + (r.credit || 0), 0), [filtered])
  const net         = totalDebit - totalCredit

  const customerSummary = useMemo(() => {
    const map = {}
    for (const r of rows) {
      if (!r.customer_id) continue
      if (!map[r.customer_id]) map[r.customer_id] = { name: r.party, billed: 0, paid: 0 }
      // Invoices = billed amount; Payments = paid amount
      if (r.source_type === 'invoice') map[r.customer_id].billed += r.credit || 0
      if (r.source_type === 'payment') map[r.customer_id].paid   += r.credit || 0
    }
    return Object.values(map).map(c => ({
      ...c,
      debit:  c.billed, // "Total Billed" shown in Debit column of Customer Summary
      credit: c.paid,   // "Total Paid"   shown in Credit column
    })).sort((a, b) => (b.billed - b.paid) - (a.billed - a.paid))
  }, [rows])

  return (
    <div className="space-y-5 pb-24">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <IndianRupee className="h-6 w-6 text-primary" />
            Daily Debit / Credit
          </h1>
          <p className="text-muted-foreground text-sm">Complete business accounting ledger</p>
        </div>
        <Button onClick={() => setShowEntry(true)} className="gap-2 bg-primary">
          <Plus className="h-4 w-4" /> Quick Entry
        </Button>
      </div>

      {/* Date Filter Bar */}
      <div className="flex flex-wrap gap-2 items-center">
        {['today','week','month','all','custom'].map(p => (
          <Button
            key={p}
            size="sm"
            variant={datePreset === p ? 'default' : 'outline'}
            onClick={() => setDatePreset(p)}
          >
            {p === 'today' ? 'Today' : p === 'week' ? 'This Week' : p === 'month' ? 'This Month' : p === 'all' ? 'All Time' : 'Custom'}
          </Button>
        ))}
        {datePreset === 'custom' && (
          <div className="flex gap-2 items-center">
            <Input type="date" className="w-36 h-8 text-sm" value={customFrom} onChange={e => setCustomFrom(e.target.value)} />
            <span className="text-muted-foreground text-sm">to</span>
            <Input type="date" className="w-36 h-8 text-sm" value={customTo}   onChange={e => setCustomTo(e.target.value)}   />
          </div>
        )}
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        <Card className="border-red-500/20 bg-red-500/5">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1">
              <TrendingDown className="h-4 w-4 text-red-400" /> Total Debit
            </div>
            <div className="text-xl font-bold text-red-400">{formatCurrency(totalDebit)}</div>
          </CardContent>
        </Card>
        <Card className="border-green-500/20 bg-green-500/5">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1">
              <TrendingUp className="h-4 w-4 text-green-500" /> Total Credit
            </div>
            <div className="text-xl font-bold text-green-500">{formatCurrency(totalCredit)}</div>
          </CardContent>
        </Card>
        <Card className={`col-span-2 md:col-span-1 border-primary/20 ${net > 0 ? 'bg-orange-500/5' : 'bg-green-500/5'}`}>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1">
              <IndianRupee className="h-4 w-4 text-primary" /> Net Balance
            </div>
            <div className={`text-xl font-bold ${net > 0 ? 'text-orange-400' : 'text-green-500'}`}>
              {net > 0 ? '-' : '+'}{formatCurrency(Math.abs(net))}
            </div>
            <div className="text-xs text-muted-foreground mt-1">
              {net > 0 ? 'Net expenditure exceeds income' : 'Net income surplus'}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <Tabs defaultValue="ledger">
        <TabsList className="mb-3 flex-wrap h-auto gap-1 max-w-full">
          <TabsTrigger value="ledger">Transaction Ledger</TabsTrigger>
          <TabsTrigger value="summary">Customer Summary</TabsTrigger>
        </TabsList>

        {/* ── LEDGER TAB ── */}
        <TabsContent value="ledger">
          <div className="flex flex-wrap gap-2 mb-3">
            <div className="relative flex-1 min-w-48">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search description, party…"
                className="pl-8 h-9"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>
            <select
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              value={catFilter}
              onChange={e => setCatFilter(e.target.value)}
            >
              {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          {isLoading ? <LoadingSpinner /> : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block rounded-lg border overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50">
                    <tr>
                      <th className="text-left p-3 font-medium">Date</th>
                      <th className="text-left p-3 font-medium">Description</th>
                      <th className="text-left p-3 font-medium">Party</th>
                      <th className="text-left p-3 font-medium">Category</th>
                      <th className="text-right p-3 font-medium text-red-400">Debit (₹)</th>
                      <th className="text-right p-3 font-medium text-green-400">Credit (₹)</th>
                      <th className="text-right p-3 font-medium w-20">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.length === 0 && (
                      <tr>
                        <td colSpan={7} className="text-center py-12 text-muted-foreground">
                          No transactions found for this period.
                        </td>
                      </tr>
                    )}
                    {filtered.map(row => (
                      <tr key={row.id} className="border-t hover:bg-muted/30 transition-colors">
                        <td className="p-3 text-muted-foreground whitespace-nowrap">{formatDate(row.date)}</td>
                        <td className="p-3 max-w-xs">{row.description}</td>
                        <td className="p-3 text-muted-foreground">{row.party}</td>
                        <td className="p-3">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Badge variant="outline" className={`text-xs ${categoryColor(row.category)}`}>
                              {row.category}
                            </Badge>
                            {row.source_type === 'fuel' && row.payment_mode && (
                              <Badge
                                variant="outline"
                                className={`text-[10px] px-1.5 py-0 ${
                                  row.payment_mode === 'credit'
                                    ? 'border-orange-500/40 text-orange-500 bg-orange-500/10'
                                    : 'text-muted-foreground'
                                }`}
                              >
                                {formatFuelModeLabel(row.payment_mode)}
                              </Badge>
                            )}
                          </div>
                        </td>
                        <td className="p-3 text-right font-semibold text-red-400">
                          {row.debit > 0 ? formatCurrency(row.debit) : '—'}
                        </td>
                        <td className="p-3 text-right font-semibold text-green-500">
                          {row.credit > 0 ? formatCurrency(row.credit) : '—'}
                        </td>
                        <td className="p-3 text-right whitespace-nowrap">
                          {row.source_type === 'fuel' && row._fuelEntry ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setEditingFuel(row._fuelEntry)}
                                className="p-1 text-muted-foreground hover:text-primary rounded"
                                title="Edit fuel entry"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingFuel(row)}
                                className="p-1 text-muted-foreground hover:text-red-500 rounded"
                                title="Delete fuel entry"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-muted-foreground/30">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {filtered.length > 0 && (
                      <tr className="border-t bg-muted/60 font-bold">
                        <td colSpan={4} className="p-3 text-right">Total</td>
                        <td className="p-3 text-right text-red-400">{formatCurrency(totalDebit)}</td>
                        <td className="p-3 text-right text-green-500">{formatCurrency(totalCredit)}</td>
                        <td></td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card List */}
              <div className="md:hidden space-y-2">
                {filtered.length === 0 && (
                  <div className="text-center py-12 text-muted-foreground">No transactions found.</div>
                )}
                {filtered.map(row => (
                  <div key={row.id} className="rounded-lg border p-3 space-y-1.5">
                    <div className="flex justify-between items-start">
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm truncate">{row.description}</p>
                        <p className="text-xs text-muted-foreground">{row.party} · {formatDate(row.date)}</p>
                      </div>
                      <div className="ml-3 text-right shrink-0">
                        {row.debit > 0 && (
                          <div className="font-bold text-red-400 flex items-center gap-1 justify-end">
                            <ArrowDownLeft className="h-3 w-3" />
                            {formatCurrency(row.debit)}
                          </div>
                        )}
                        {row.credit > 0 && (
                          <div className="font-bold text-green-500 flex items-center gap-1 justify-end">
                            <ArrowUpRight className="h-3 w-3" />
                            {formatCurrency(row.credit)}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Badge variant="outline" className={`text-xs ${categoryColor(row.category)}`}>
                          {row.category}
                        </Badge>
                        {row.source_type === 'fuel' && row.payment_mode && (
                          <Badge
                            variant="outline"
                            className={`text-[10px] px-1.5 py-0 ${
                              row.payment_mode === 'credit'
                                ? 'border-orange-500/40 text-orange-500 bg-orange-500/10'
                                : 'text-muted-foreground'
                            }`}
                          >
                            {formatFuelModeLabel(row.payment_mode)}
                          </Badge>
                        )}
                      </div>
                      {row.source_type === 'fuel' && row._fuelEntry && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setEditingFuel(row._fuelEntry)}
                            className="p-1 text-muted-foreground hover:text-primary rounded"
                            title="Edit fuel entry"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingFuel(row)}
                            className="p-1 text-muted-foreground hover:text-red-500 rounded"
                            title="Delete fuel entry"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {filtered.length > 0 && (
                  <div className="rounded-lg border bg-muted/60 p-3 flex justify-between font-bold">
                    <span className="text-red-400">{formatCurrency(totalDebit)}</span>
                    <span className="text-muted-foreground">|</span>
                    <span className="text-green-500">{formatCurrency(totalCredit)}</span>
                    <span className="text-muted-foreground">Net: <span className={net > 0 ? 'text-orange-400' : 'text-green-500'}>{formatCurrency(net)}</span></span>
                  </div>
                )}
              </div>
            </>
          )}
        </TabsContent>

        {/* ── CUSTOMER SUMMARY TAB ── */}
        <TabsContent value="summary">
          <div className="rounded-lg border overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr>
                  <th className="text-left p-3 font-medium">Customer</th>
                  <th className="text-right p-3 font-medium text-blue-400">Total Billed</th>
                  <th className="text-right p-3 font-medium text-green-400">Total Paid</th>
                  <th className="text-right p-3 font-medium">Outstanding</th>
                </tr>
              </thead>
              <tbody>
                {customerSummary.length === 0 && (
                  <tr>
                    <td colSpan={4} className="text-center py-12 text-muted-foreground">No customer transactions found.</td>
                  </tr>
                )}
                {customerSummary.map((c, i) => {
                  const outstanding = c.billed - c.paid
                  return (
                    <tr key={i} className="border-t hover:bg-muted/30">
                      <td className="p-3 font-medium">{c.name}</td>
                      <td className="p-3 text-right text-blue-400">{formatCurrency(c.billed)}</td>
                      <td className="p-3 text-right text-green-500">{formatCurrency(c.paid)}</td>
                      <td className={`p-3 text-right font-semibold ${outstanding > 0 ? 'text-orange-400' : 'text-green-500'}`}>
                        {formatCurrency(Math.abs(outstanding))}
                        {outstanding <= 0 && <span className="text-xs ml-1">(settled)</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </TabsContent>
      </Tabs>

      {/* Quick Entry Dialog */}
      {showEntry && (
        <QuickEntryDialog
          onClose={() => setShowEntry(false)}
          onSuccess={() => {
            setShowEntry(false)
            handleInvalidateAll()
          }}
        />
      )}

      {/* Fuel Edit Dialog */}
      {editingFuel && (
        <FuelEditDialog
          entry={editingFuel}
          onClose={() => setEditingFuel(null)}
          onSaved={handleInvalidateAll}
        />
      )}

      {/* Fuel Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deletingFuel)}
        onOpenChange={v => { if (!v && !deletingPending) setDeletingFuel(null) }}
        title="Delete Fuel Entry?"
        description={deletingFuel
          ? `Remove "${deletingFuel.description}" (${formatCurrency(deletingFuel.debit)})? This will safely remove it from Daily Ledger, Petrol Pump Ledger, Vehicle Fuel History, and all totals.`
          : ''}
        confirmLabel="Delete Fuel Entry"
        onConfirm={confirmDeleteFuel}
        loading={deletingPending}
      />
    </div>
  )
}

// ── Quick Entry Dialog ────────────────────────────────────────────────────────
function QuickEntryDialog({ onClose, onSuccess }) {
  const [step, setStep]           = useState('entry')
  const [entryType, setEntryType] = useState('debit')
  const [txnType, setTxnType]     = useState('expense')
  const [customerId, setCustomerId]   = useState('')
  const [customerSearch, setCustomerSearch] = useState('')
  const [showDropdown, setShowDropdown]     = useState(false)
  const [amount, setAmount]       = useState('')
  const [desc, setDesc]           = useState('')
  const [date, setDate]           = useState(todayISO())
  const [payMode, setPayMode]     = useState('cash')
  const [categoryId, setCategoryId] = useState('')
  const [saving, setSaving]       = useState(false)
  const [fieldErrors, setFieldErrors] = useState({})

  // Smart Fuel Expense fields (shown only when entryType==='debit' && txnType==='fuel_expense')
  const [supplierId, setSupplierId] = useState('')
  const [vehicleId, setVehicleId]   = useState('')
  const [fuelType, setFuelType]     = useState('diesel')
  const [fuelLitres, setFuelLitres] = useState('')
  const [fuelRate, setFuelRate]     = useState('')

  // Double-click + idempotency safeguards
  const submittingRef      = useRef(false)
  const clientRequestIdRef = useRef(makeRequestId())

  const isFuelQuick = entryType === 'debit' && txnType === 'fuel_expense'

  // New customer fields
  const [ncName,    setNcName]    = useState('')
  const [ncMobile,  setNcMobile]  = useState('')
  const [ncVillage, setNcVillage] = useState('')

  const { data: customers = [] } = useQuery({
    queryKey: ['customers'],
    queryFn: () => customersApi.getAll().then(r => r.data || []),
  })

  // Fetch customer summaries to get real outstanding balances
  const { data: customerSummaries = [] } = useQuery({
    queryKey: ['customers-summary'],
    queryFn: () => customersApi.getSummary().then(r => r.data || []),
  })

  // Build a map: customer_id → outstanding balance
  const outstandingMap = useMemo(() => {
    const map = {}
    for (const c of customerSummaries) {
      map[c.id] = Number(c.outstanding || 0)
    }
    return map
  }, [customerSummaries])

  const { data: expCats = [] } = useQuery({
    queryKey: ['expense-categories'],
    queryFn: () => expensesApi.getCategories().then(r => r.data || []),
  })

  const filteredCustomers = useMemo(() => {
    if (!customerSearch) return customers
    const q = customerSearch.toLowerCase()
    return customers.filter(c =>
      c.name?.toLowerCase().includes(q) || c.mobile?.includes(q) || c.village?.toLowerCase().includes(q)
    ).slice(0, 8)
  }, [customers, customerSearch])

  const selectedCustomer = customers.find(c => c.id === customerId)

  const txnTypes = entryType === 'credit'
    ? [
        { value: 'customer_payment', label: 'Customer Payment Received' },
        { value: 'other_income',     label: 'Other Income' },
      ]
    : [
        { value: 'expense',      label: 'Business Expense' },
        { value: 'fuel_expense', label: 'Fuel Expense' },
        { value: 'other_debit',  label: 'Other Debit / Outflow' },
      ]

  function handleEntryTypeChange(val) {
    setEntryType(val)
    setTxnType(val === 'credit' ? 'customer_payment' : 'expense')
    setCustomerId('')
    setCustomerSearch('')
    setSupplierId('')
    setVehicleId('')
    setFuelLitres('')
    setFuelRate('')
    setFieldErrors({})
    if (payMode === 'credit') setPayMode('cash')
  }

  function handleTxnTypeChange(nextTxnType) {
    setTxnType(nextTxnType)
    setFieldErrors({})
    if (nextTxnType !== 'fuel_expense' && payMode === 'credit') {
      setPayMode('cash')
    }
  }

  async function saveNewCustomer() {
    if (!ncName.trim()) { toast.error('Customer name is required'); return }
    setSaving(true)
    try {
      const { data, error } = await supabase.from('customers').insert({
        name: ncName.trim(),
        mobile: ncMobile.trim() || null,
        village: ncVillage.trim() || null,
        is_active: true,
      }).select().single()
      if (error) throw error
      setCustomerId(data.id)
      setCustomerSearch(data.name)
      setStep('entry')
      toast.success(`Customer "${data.name}" created!`)
    } catch (e) {
      toast.error(e.message || 'Failed to create customer')
    } finally {
      setSaving(false)
    }
  }

  async function handleSave() {
    if (submittingRef.current || saving) return

    const errors = {}
    if (!amount || isNaN(Number(amount)) || Number(amount) <= 0) errors.amount = 'Enter a valid amount'
    if (entryType === 'credit' && txnType === 'customer_payment' && !customerId) errors.customer = 'Select a customer'
    if (isFuelQuick) {
      if (!supplierId) errors.supplier = 'Select a petrol pump / fuel supplier'
      if (!vehicleId)  errors.vehicle  = 'Select a vehicle'
      if (fuelLitres !== '' && (isNaN(Number(fuelLitres)) || Number(fuelLitres) <= 0)) errors.amount = 'Litres must be greater than 0'
      if (fuelRate   !== '' && (isNaN(Number(fuelRate))   || Number(fuelRate)   <= 0)) errors.amount = 'Rate per litre must be greater than 0'
    }
    if (Object.keys(errors).length) { setFieldErrors(errors); return }

    submittingRef.current = true
    setSaving(true)
    try {
      // ── CREDIT: Customer Payment Received ──────────────────────────────────
      // Allocate to outstanding invoices (oldest first) instead of a plain advance.
      // This keeps Customer Ledger, Invoice Paid Amount, and Payments tab in sync.
      if (entryType === 'credit' && txnType === 'customer_payment' && customerId) {
        const totalAmt = Number(amount)

        // Determine allocations
        const allocations = await allocatePaymentToInvoices(customerId, totalAmt)

        // Insert one payment row per allocation
        const insertRows = allocations.map(alloc => ({
          customer_id:  customerId,
          invoice_id:   alloc.invoice_id,
          amount:       alloc.amount,
          payment_date: date,
          payment_mode: payMode,
          payment_type: alloc.invoice_id ? 'regular' : 'advance',
          notes:        desc.trim() || (alloc.invoice_id ? 'Payment received via Quick Entry' : 'Advance payment via Quick Entry'),
        }))

        const { error: insertErr } = await supabase.from('payments').insert(insertRows)
        if (insertErr) {
          // If invoice_id NOT NULL constraint still present, fall back to full advance
          if (insertErr.message?.includes('not-null') || insertErr.message?.includes('invoice_id')) {
            // invoice_id NOT NULL constraint still present — omit the column entirely (advance)
            const { error: advErr } = await supabase.from('payments').insert({
              customer_id:  customerId,
              amount:       totalAmt,
              payment_date: date,
              payment_mode: payMode,
              payment_type: 'advance',
              notes:        desc.trim() || 'Quick Entry – advance payment (run SQL migration for full invoice sync)',
            })
            if (advErr) throw advErr
            toast.warning('Payment saved as advance. Run the Supabase SQL migration to enable invoice auto-linking.')
          } else {
            throw insertErr
          }
        } else {
          // Sync invoice statuses for all allocated invoices
          await Promise.all(allocations.map(a => syncInvoiceStatus(a.invoice_id)))
          toast.success('Payment saved and invoice(s) updated!')
        }

        onSuccess()
        return
      }

      // ── All other entry types (including Smart Fuel Expense) ────────────────
      const { error } = await dailyLedgerApi.createQuickEntry({
        entry_type:        entryType,
        transaction_type:  txnType,
        customer_id:       customerId || null,
        amount:            Number(amount),
        description:       desc.trim() || null,
        date,
        payment_mode:      payMode,
        category_id:       categoryId || null,
        vehicle_id:        isFuelQuick ? vehicleId : null,
        supplier_id:       isFuelQuick ? supplierId : null,
        fuel_type:         isFuelQuick ? fuelType : null,
        quantity_litres:   isFuelQuick && fuelLitres !== '' ? Number(fuelLitres) : null,
        rate_per_litre:    isFuelQuick && fuelRate   !== '' ? Number(fuelRate)   : null,
        client_request_id: isFuelQuick ? clientRequestIdRef.current : null,
      })
      if (error) throw new Error(error.message || 'Failed to save entry')
      clientRequestIdRef.current = makeRequestId()
      toast.success(isFuelQuick
        ? 'Fuel expense saved & synced across Daily Ledger, Supplier & Vehicle!'
        : 'Entry saved successfully!')
      onSuccess()
    } catch (e) {
      toast.error(e.message || 'Failed to save entry')
    } finally {
      submittingRef.current = false
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-lg w-full overflow-hidden flex flex-col" style={{ maxHeight: '90vh' }}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {step === 'new_customer' ? (
              <><Users className="h-5 w-5" /> Add New Customer</>
            ) : (
              <><Plus className="h-5 w-5" /> Quick Entry</>
            )}
          </DialogTitle>
        </DialogHeader>

        {step === 'new_customer' ? (
          <div className="space-y-4 py-2 overflow-y-auto flex-1 pr-1">
            <p className="text-sm text-muted-foreground">
              Fill minimum details. Customer will be added to your Customer List automatically.
            </p>
            <div className="space-y-1">
              <Label>Customer Name *</Label>
              <Input value={ncName} onChange={e => setNcName(e.target.value)} placeholder="Full name" />
            </div>
            <div className="space-y-1">
              <Label>Mobile Number</Label>
              <Input value={ncMobile} onChange={e => setNcMobile(e.target.value)} placeholder="10-digit mobile" type="tel" />
            </div>
            <div className="space-y-1">
              <Label>Village / Area</Label>
              <Input value={ncVillage} onChange={e => setNcVillage(e.target.value)} placeholder="Village or locality" />
            </div>
            <DialogFooter className="flex gap-2 pt-2">
              <Button variant="outline" onClick={() => setStep('entry')}>Cancel</Button>
              <Button onClick={saveNewCustomer} disabled={saving}>
                {saving ? 'Saving…' : 'Create & Continue'}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4 py-2 overflow-y-auto flex-1 pr-1">
            {/* Entry Type Toggle */}
            <div className="space-y-1">
              <Label>Entry Type</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => handleEntryTypeChange('debit')}
                  className={`flex items-center justify-center gap-2 py-2.5 rounded-lg border-2 font-semibold text-sm transition-all ${
                    entryType === 'debit'
                      ? 'border-red-500 bg-red-500/10 text-red-400'
                      : 'border-muted hover:border-red-400 text-muted-foreground'
                  }`}
                >
                  <TrendingDown className="h-4 w-4" /> Debit (खर्च)
                </button>
                <button
                  onClick={() => handleEntryTypeChange('credit')}
                  className={`flex items-center justify-center gap-2 py-2.5 rounded-lg border-2 font-semibold text-sm transition-all ${
                    entryType === 'credit'
                      ? 'border-green-500 bg-green-500/10 text-green-500'
                      : 'border-muted hover:border-green-400 text-muted-foreground'
                  }`}
                >
                  <TrendingUp className="h-4 w-4" /> Credit (आमदनी)
                </button>
              </div>
            </div>

            {/* Transaction Type */}
            <div className="space-y-1">
              <Label>Transaction Type</Label>
              <select
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                value={txnType}
                onChange={e => handleTxnTypeChange(e.target.value)}
              >
                {txnTypes.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </div>

            {/* Customer */}
            {(entryType === 'credit' || txnType === 'customer_payment') && (
              <div className="space-y-1">
                <Label>Customer</Label>
                <div className="flex gap-2">
                  {/* Customer search input */}
                  <div className="flex-1">
                    <Input
                      placeholder={selectedCustomer ? selectedCustomer.name : 'Search customer…'}
                      value={selectedCustomer ? selectedCustomer.name : customerSearch}
                      onChange={e => {
                        setCustomerSearch(e.target.value)
                        setCustomerId('')
                        setShowDropdown(true)
                      }}
                      onFocus={() => setShowDropdown(true)}
                      onBlur={() => setTimeout(() => setShowDropdown(false), 200)}
                      className={fieldErrors.customer ? 'border-red-500' : ''}
                      autoComplete="off"
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    type="button"
                    onClick={() => { setStep('new_customer'); setShowDropdown(false) }}
                    title="Add new customer"
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
                {fieldErrors.customer && <p className="text-xs text-red-500">{fieldErrors.customer}</p>}

                {/* Selected customer info pill */}
                {selectedCustomer && outstandingMap[selectedCustomer.id] !== undefined && (
                  <div className="flex items-center gap-2 mt-1 px-2 py-1.5 rounded-md bg-muted/50 text-xs">
                    <span className="text-muted-foreground">{selectedCustomer.name}</span>
                    {(selectedCustomer.mobile || selectedCustomer.village) && (
                      <span className="text-muted-foreground">· {[selectedCustomer.mobile, selectedCustomer.village].filter(Boolean).join(' · ')}</span>
                    )}
                    <span className="ml-auto font-semibold">
                      Outstanding:{' '}
                      <span className={outstandingMap[selectedCustomer.id] > 0 ? 'text-orange-500' : 'text-green-600'}>
                        {formatCurrency(outstandingMap[selectedCustomer.id])}
                      </span>
                    </span>
                  </div>
                )}

                {/* ── Inline dropdown — pushes Amount field down, no overlap ── */}
                {showDropdown && customerSearch && !selectedCustomer && (
                  <div className="mt-1 border border-border rounded-md shadow-lg bg-popover max-h-56 overflow-y-auto">
                    {filteredCustomers.length === 0 ? (
                      <div className="p-3 text-sm text-muted-foreground">
                        No customer found — click <strong>+</strong> to add new
                      </div>
                    ) : filteredCustomers.map(c => {
                      const outstanding = outstandingMap[c.id] ?? null
                      return (
                        <button
                          key={c.id}
                          type="button"
                          className="w-full text-left px-3 py-2.5 hover:bg-muted transition-colors border-b border-muted/40 last:border-0"
                          onMouseDown={e => e.preventDefault()}
                          onClick={() => {
                            setCustomerId(c.id)
                            setCustomerSearch(c.name)
                            setShowDropdown(false)
                          }}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-sm leading-snug">{c.name}</p>
                              {(c.mobile || c.village) && (
                                <p className="text-xs text-muted-foreground mt-0.5">
                                  {[c.mobile, c.village].filter(Boolean).join(' · ')}
                                </p>
                              )}
                            </div>
                            {outstanding !== null && (
                              <span className={`text-xs font-semibold shrink-0 ${outstanding > 0 ? 'text-orange-500' : 'text-green-600'}`}>
                                {outstanding > 0 ? `₹${outstanding.toLocaleString('en-IN')} due` : '✓ Clear'}
                              </span>
                            )}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Smart Fuel Expense Dynamic Fields */}
            {isFuelQuick && (
              <FuelQuickFields
                supplierId={supplierId}
                onSupplierChange={setSupplierId}
                vehicleId={vehicleId}
                onVehicleChange={setVehicleId}
                fuelType={fuelType}
                onFuelTypeChange={setFuelType}
                litres={fuelLitres}
                onLitresChange={setFuelLitres}
                rate={fuelRate}
                onRateChange={setFuelRate}
                amount={amount}
                onAmountChange={setAmount}
                payMode={payMode}
                fieldErrors={fieldErrors}
                clearError={k => setFieldErrors(f => ({ ...f, [k]: '' }))}
                supplierRequired={true}
              />
            )}

            {/* Expense Category (Business Expense only — not shown for Fuel Expense) */}
            {txnType === 'expense' && expCats.length > 0 && (
              <div className="space-y-1">
                <Label>Category (optional)</Label>
                <select
                  className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                  value={categoryId}
                  onChange={e => setCategoryId(e.target.value)}
                >
                  <option value="">— Select Category —</option>
                  {expCats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            )}

            {/* Amount */}
            <div className="space-y-1">
              <Label>Amount (₹) *</Label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-muted-foreground font-semibold">₹</span>
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder="0"
                  className={`pl-7 ${fieldErrors.amount ? 'border-red-500' : ''}`}
                  value={amount}
                  onChange={e => { setAmount(e.target.value); setFieldErrors(f => ({ ...f, amount: '' })) }}
                />
              </div>
              {fieldErrors.amount && <p className="text-xs text-red-500">{fieldErrors.amount}</p>}
            </div>

            {/* Date */}
            <div className="space-y-1">
              <Label>Date</Label>
              <Input type="date" value={date} onChange={e => setDate(e.target.value)} />
            </div>

            {/* Payment Mode */}
            <div className="space-y-1">
              <Label>Payment Mode</Label>
              <select
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                value={payMode}
                onChange={e => setPayMode(e.target.value)}
              >
                {isFuelQuick
                  ? FUEL_PAYMENT_MODES.map(m => (
                      <option key={m.value} value={m.value}>{m.label}</option>
                    ))
                  : PAYMENT_MODES.map(m => (
                      <option key={m} value={m}>{m.charAt(0).toUpperCase() + m.slice(1).replace('_', ' ')}</option>
                    ))}
              </select>
            </div>

            {/* Description */}
            <div className="space-y-1">
              <Label>Description / Notes (optional)</Label>
              <Input
                placeholder="Enter details…"
                value={desc}
                onChange={e => setDesc(e.target.value)}
              />
            </div>

            <DialogFooter className="flex gap-2 pt-2">
              <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
              <Button
                onClick={handleSave}
                disabled={saving}
                className={entryType === 'credit' ? 'bg-green-600 hover:bg-green-700' : 'bg-red-600 hover:bg-red-700'}
              >
                {saving ? 'Saving…' : `Save ${entryType === 'credit' ? 'Credit' : 'Debit'} Entry`}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
