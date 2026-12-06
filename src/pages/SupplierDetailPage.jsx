import React, { useState, useMemo, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useReactToPrint } from 'react-to-print'
import { PrintBrandingHeader, PrintBrandingFooter } from '@/components/PrintBrandingHeader'
import kushwahaLogo from '@/assets/kushwaha-logo.png'
import { fuelApi } from '@/lib/api'
import { buildSupplierLedger, filterSupplierLedger, getActiveCycleEntries } from '@/lib/supplierLedger'
import { formatCurrency, formatDate, todayLocalISO } from '@/lib/format'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import LoadingSpinner from '@/components/LoadingSpinner'
import { useAuth } from '@/contexts/AuthContext'
import { toast } from 'sonner'
import {
  ArrowLeft, Store, Phone, MapPin, BookOpen,
  Fuel, CreditCard, TrendingUp, TrendingDown,
  Wallet, AlertCircle, CheckCircle2, IndianRupee,
  Printer, CalendarRange, Search, ChevronDown,
  ChevronUp, ArrowUpRight, ArrowDownLeft, Minus,
  Droplets, Plus, Eye, EyeOff, ArrowRight,
  ToggleLeft, ToggleRight, Layers
} from 'lucide-react'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'
import { formatLitresRate, formatFuelModeLabel, invalidateFuelRelated } from '@/components/FuelQuickFields'

// ─── Summary card ──────────────────────────────────────────
function SCard({ label, value, icon: Icon, iconColor = '', color = 'text-foreground', bg = 'bg-muted/40', note }) {
  return (
    <div className={`rounded-xl border p-4 ${bg} space-y-1`}>
      <div className="flex items-center gap-2 text-xs text-muted-foreground font-medium uppercase tracking-wide">
        <Icon className={`h-3.5 w-3.5 shrink-0 ${iconColor}`} />{label}
      </div>
      <p className={`text-xl font-bold tabular-nums ${color}`}>{formatCurrency(value)}</p>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  )
}

// ─── Transaction Entry Dialog (Feature 1) ───────────────────
function TransactionEntryDialog({ supplier, open, onClose, onSaveCredit, onSaveDebit, loading }) {
  const today = todayLocalISO()
  const [step, setStep] = useState('choose') // 'choose' | 'debit' | 'credit'
  const [creditForm, setCreditForm] = useState({ payment_date: today, amount: '', payment_mode: 'cash', notes: '' })
  const [debitForm, setDebitForm] = useState({ entry_date: today, amount: '', description: '', vehicle_name: '', notes: '' })

  function resetAndClose() {
    setStep('choose')
    setCreditForm({ payment_date: today, amount: '', payment_mode: 'cash', notes: '' })
    setDebitForm({ entry_date: today, amount: '', description: '', vehicle_name: '', notes: '' })
    onClose()
  }

  function handleCreditSubmit(e) {
    e.preventDefault()
    if (!creditForm.amount || isNaN(parseFloat(creditForm.amount))) { toast.error('Enter a valid amount'); return }
    onSaveCredit({ ...creditForm, amount: parseFloat(creditForm.amount), supplier_id: supplier?.id })
    setStep('choose')
    setCreditForm({ payment_date: today, amount: '', payment_mode: 'cash', notes: '' })
  }

  function handleDebitSubmit(e) {
    e.preventDefault()
    if (!debitForm.amount || isNaN(parseFloat(debitForm.amount))) { toast.error('Enter a valid amount'); return }
    onSaveDebit({ ...debitForm, amount: parseFloat(debitForm.amount), supplier_id: supplier?.id })
    setStep('choose')
    setDebitForm({ entry_date: today, amount: '', description: '', vehicle_name: '', notes: '' })
  }

  const setC = (k, v) => setCreditForm(f => ({ ...f, [k]: v }))
  const setD = (k, v) => setDebitForm(f => ({ ...f, [k]: v }))

  return (
    <Dialog open={open} onOpenChange={resetAndClose}>
      <DialogContent className="max-w-sm">
        {step === 'choose' && (
          <>
            <DialogHeader>
              <DialogTitle>Record Entry — {supplier?.name}</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground mb-2">Select the type of transaction to record:</p>
            <div className="grid grid-cols-2 gap-3">
              {/* Debit option */}
              <button
                onClick={() => setStep('debit')}
                className="flex flex-col items-center gap-2 rounded-xl border-2 border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-4 text-center hover:border-red-400 hover:bg-red-100 dark:hover:border-red-600 dark:hover:bg-red-950/50 transition-colors"
              >
                <div className="rounded-full bg-red-100 dark:bg-red-900/50 p-2">
                  <ArrowUpRight className="h-5 w-5 text-red-600 dark:text-red-400" />
                </div>
                <div>
                  <p className="font-semibold text-red-700 dark:text-red-300 text-sm">Debit Entry</p>
                  <p className="text-[11px] text-red-500 dark:text-red-400 mt-0.5">Dr</p>
                </div>
                <p className="text-[11px] text-muted-foreground leading-tight">Fuel purchase / amount owed to supplier</p>
              </button>
              {/* Credit option */}
              <button
                onClick={() => setStep('credit')}
                className="flex flex-col items-center gap-2 rounded-xl border-2 border-green-200 bg-green-50 dark:border-green-900/60 dark:bg-green-950/30 p-4 text-center hover:border-green-400 hover:bg-green-100 dark:hover:border-green-600 dark:hover:bg-green-950/50 transition-colors"
              >
                <div className="rounded-full bg-green-100 dark:bg-green-900/50 p-2">
                  <ArrowDownLeft className="h-5 w-5 text-green-600 dark:text-green-400" />
                </div>
                <div>
                  <p className="font-semibold text-green-700 dark:text-green-300 text-sm">Credit Entry</p>
                  <p className="text-[11px] text-green-500 dark:text-green-400 mt-0.5">Cr</p>
                </div>
                <p className="text-[11px] text-muted-foreground leading-tight">Payment made to supplier</p>
              </button>
            </div>
            <DialogFooter className="mt-2">
              <Button variant="outline" onClick={resetAndClose}>Cancel</Button>
            </DialogFooter>
          </>
        )}

        {step === 'debit' && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <span className="text-red-600 text-xs font-bold bg-red-50 border border-red-200 rounded px-1.5 py-0.5">Dr</span>
                Debit Entry — {supplier?.name}
              </DialogTitle>
            </DialogHeader>
            <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-700 mb-1">
              A Debit entry records a fuel purchase or additional amount owed to this supplier. It <strong>increases</strong> the outstanding balance.
            </div>
            <form onSubmit={handleDebitSubmit} className="space-y-3">
              <div className="space-y-1"><Label className="text-xs">Entry Date</Label>
                <Input type="date" value={debitForm.entry_date} onChange={e => setD('entry_date', e.target.value)} />
              </div>
              <div className="space-y-1"><Label className="text-xs">Amount (₹) *</Label>
                <Input type="number" step="0.01" value={debitForm.amount} onChange={e => setD('amount', e.target.value)} placeholder="Amount" required />
              </div>
              <div className="space-y-1"><Label className="text-xs">Description *</Label>
                <Input value={debitForm.description} onChange={e => setD('description', e.target.value)} placeholder="e.g. Fuel Purchase, Extra charges..." required />
              </div>
              <div className="space-y-1"><Label className="text-xs">Vehicle (optional)</Label>
                <Input value={debitForm.vehicle_name} onChange={e => setD('vehicle_name', e.target.value)} placeholder="Vehicle name" />
              </div>
              <div className="space-y-1"><Label className="text-xs">Notes</Label>
                <Input value={debitForm.notes} onChange={e => setD('notes', e.target.value)} placeholder="Additional notes..." />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setStep('choose')} disabled={loading}>Back</Button>
                <Button type="submit" disabled={loading} className="bg-red-600 hover:bg-red-700">
                  {loading ? 'Saving...' : 'Add Debit (Dr)'}
                </Button>
              </DialogFooter>
            </form>
          </>
        )}

        {step === 'credit' && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <span className="text-green-600 text-xs font-bold bg-green-50 border border-green-200 rounded px-1.5 py-0.5">Cr</span>
                Credit Entry — {supplier?.name}
              </DialogTitle>
            </DialogHeader>
            {supplier && (
              <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-center mb-1">
                <p className="text-xs text-muted-foreground">Outstanding Balance</p>
                <p className="text-2xl font-bold text-red-600">{formatCurrency(supplier.netPayable ?? supplier.outstanding ?? 0)}</p>
              </div>
            )}
            <form onSubmit={handleCreditSubmit} className="space-y-3">
              <div className="space-y-1"><Label className="text-xs">Payment Date</Label>
                <Input type="date" value={creditForm.payment_date} onChange={e => setC('payment_date', e.target.value)} />
              </div>
              <div className="space-y-1"><Label className="text-xs">Amount (₹) *</Label>
                <Input type="number" step="0.01" value={creditForm.amount} onChange={e => setC('amount', e.target.value)} placeholder="Amount paid" required />
              </div>
              <div className="space-y-1"><Label className="text-xs">Payment Mode</Label>
                <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  value={creditForm.payment_mode} onChange={e => setC('payment_mode', e.target.value)}>
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cheque">Cheque</option>
                </select>
              </div>
              <div className="space-y-1"><Label className="text-xs">Notes / Reference</Label>
                <Input value={creditForm.notes} onChange={e => setC('notes', e.target.value)} placeholder="Transaction ID, cheque no..." />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setStep('choose')} disabled={loading}>Back</Button>
                <Button type="submit" disabled={loading} className="bg-green-600 hover:bg-green-700">
                  {loading ? 'Saving...' : 'Record Payment (Cr)'}
                </Button>
              </DialogFooter>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

// ─── Printable Statement ────────────────────────────────────
const PrintableStatement = React.forwardRef(function PrintableStatement(
  { supplier, entries, summary, fromDate, toDate }, ref
) {
  return (
    <div ref={ref} style={{ padding: '2rem', fontFamily: 'sans-serif', fontSize: '13px', color: '#111' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', borderBottom: '2px solid #1a1a2e', paddingBottom: '14px', marginBottom: '20px' }}>
        <img src={kushwahaLogo} alt="Kushwaha Borwell" style={{ height: '56px', width: '56px', objectFit: 'contain', borderRadius: '6px', flexShrink: 0 }} />
        <div>
          <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#1a1a2e', lineHeight: 1.2 }}>Kushwaha Borwell</div>
          <div style={{ fontSize: '12px', color: '#555', marginTop: '2px' }}>कुशवाह बोरवेल | Borewell Drilling Services</div>
        </div>
      </div>
      <h2 style={{ fontSize: '1.1rem', fontWeight: 600, marginBottom: '1rem' }}>Supplier Account Statement</h2>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1.5rem' }}>
        <div>
          <p><strong>Supplier:</strong> {supplier?.name}</p>
          <p><strong>Contact:</strong> {supplier?.contact || '—'}</p>
          <p><strong>Address:</strong> {supplier?.address || '—'}</p>
        </div>
        <div style={{ textAlign: 'right' }}>
          <p><strong>Statement Period:</strong></p>
          <p>{fromDate ? formatDate(fromDate) : 'All time'} – {toDate ? formatDate(toDate) : 'Till date'}</p>
          <p style={{ marginTop: '0.5rem' }}><strong>Print Date:</strong> {formatDate(new Date().toISOString())}</p>
        </div>
      </div>

      {summary.openingBalance !== 0 && (
        <div style={{ display: 'flex', justifyContent: 'space-between', background: '#f5f5f5', border: '1px solid #ccc', borderRadius: '4px', padding: '8px 12px', marginBottom: '12px', fontWeight: 600 }}>
          <span>Opening Balance (B/F)</span>
          <span style={{ color: summary.openingBalance > 0 ? '#c00' : '#060' }}>
            {formatCurrency(Math.abs(summary.openingBalance))} {summary.openingBalance > 0 ? 'Dr' : 'Cr'}
          </span>
        </div>
      )}

      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', marginBottom: '1.5rem' }}>
        <thead>
          <tr style={{ background: '#f0f0f0' }}>
            {['Date', 'Particulars', 'Vehicle', 'Debit (Dr)', 'Credit (Cr)', 'Balance'].map(h => (
              <th key={h} style={{ border: '1px solid #ccc', padding: '6px 8px', textAlign: h.includes('Dr') || h.includes('Cr') || h === 'Balance' ? 'right' : 'left' }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entries.map((e, i) => (
            <tr key={e.id} style={{ background: i % 2 === 0 ? '#fff' : '#fafafa' }}>
              <td style={{ border: '1px solid #ddd', padding: '5px 8px' }}>{formatDate(e.date)}</td>
              <td style={{ border: '1px solid #ddd', padding: '5px 8px' }}>
                {e.particulars}
                {e.litres > 0 && <span style={{ color: '#666' }}> ({e.litres}L{e.rate > 0 ? ` @ ₹${e.rate}/L` : ''})</span>}
              </td>
              <td style={{ border: '1px solid #ddd', padding: '5px 8px' }}>{e.vehicle || (e.payment_mode ? `Via ${e.payment_mode}` : '—')}</td>
              <td style={{ border: '1px solid #ddd', padding: '5px 8px', textAlign: 'right' }}>{e.debit > 0 ? formatCurrency(e.debit) : '—'}</td>
              <td style={{ border: '1px solid #ddd', padding: '5px 8px', textAlign: 'right' }}>{e.credit > 0 ? formatCurrency(e.credit) : '—'}</td>
              <td style={{ border: '1px solid #ddd', padding: '5px 8px', textAlign: 'right', fontWeight: 600, color: e.running_balance > 0 ? '#c00' : e.running_balance < 0 ? '#060' : '#333' }}>
                {formatCurrency(Math.abs(e.running_balance))} {e.running_balance > 0 ? 'Dr' : e.running_balance < 0 ? 'Cr' : ''}
              </td>
            </tr>
          ))}
          {!entries.length && (
            <tr><td colSpan={6} style={{ textAlign: 'center', padding: '1rem', color: '#666' }}>No transactions</td></tr>
          )}
        </tbody>
        <tfoot>
          <tr style={{ background: '#f0f0f0', fontWeight: 'bold' }}>
            <td colSpan={3} style={{ border: '1px solid #ccc', padding: '6px 8px' }}>Total</td>
            <td style={{ border: '1px solid #ccc', padding: '6px 8px', textAlign: 'right', color: '#c00' }}>{formatCurrency(summary.totalDebit)}</td>
            <td style={{ border: '1px solid #ccc', padding: '6px 8px', textAlign: 'right', color: '#060' }}>{formatCurrency(summary.totalCredit)}</td>
            <td style={{ border: '1px solid #ccc', padding: '6px 8px', textAlign: 'right', color: summary.closingBalance > 0 ? '#c00' : '#060' }}>
              {formatCurrency(Math.abs(summary.closingBalance))} {summary.closingBalance > 0 ? 'Dr' : summary.closingBalance < 0 ? 'Cr' : ''}
            </td>
          </tr>
        </tfoot>
      </table>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem', borderTop: '2px solid #222', paddingTop: '1rem' }}>
        <div style={{ lineHeight: '1.8' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Opening Balance:</span><span>{formatCurrency(summary.openingBalance)}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Total Debit (Dr):</span><span style={{ color: '#c00' }}>{formatCurrency(summary.totalDebit)}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Total Credit (Cr):</span><span style={{ color: '#060' }}>{formatCurrency(summary.totalCredit)}</span></div>
        </div>
        <div style={{ textAlign: 'right' }}>
          {summary.netPayable > 0 ? (
            <div style={{ border: '2px solid #c00', borderRadius: '8px', padding: '12px', display: 'inline-block' }}>
              <p style={{ fontSize: '11px', color: '#666', margin: 0 }}>Amount Payable to Supplier</p>
              <p style={{ fontSize: '1.6rem', fontWeight: 'bold', color: '#c00', margin: 0 }}>{formatCurrency(summary.netPayable)}</p>
            </div>
          ) : summary.advanceBalance > 0 ? (
            <div style={{ border: '2px solid #060', borderRadius: '8px', padding: '12px', display: 'inline-block' }}>
              <p style={{ fontSize: '11px', color: '#666', margin: 0 }}>Advance with Supplier</p>
              <p style={{ fontSize: '1.6rem', fontWeight: 'bold', color: '#060', margin: 0 }}>{formatCurrency(summary.advanceBalance)}</p>
            </div>
          ) : (
            <div style={{ border: '2px solid #666', borderRadius: '8px', padding: '12px', display: 'inline-block' }}>
              <p style={{ fontSize: '1rem', fontWeight: 'bold', color: '#333' }}>Account Settled ✓</p>
            </div>
          )}
        </div>
      </div>
      <p style={{ textAlign: 'center', color: '#999', fontSize: '11px', marginTop: '2rem' }}>
        Kushwaha Borwell — Borewell Drilling Management System | कुशवाह बोरवेल
      </p>
    </div>
  )
})

// ─── Shared Ledger Row (desktop) ────────────────────────────
function LedgerRow({ entry }) {
  return (
    <tr className="hover:bg-muted/20 transition-colors">
      <td className="px-4 py-3 text-muted-foreground text-xs">{formatDate(entry.date)}</td>
      <td className="px-4 py-3">
        <div className="flex items-start gap-2">
          <div className={`mt-0.5 rounded-full p-1 shrink-0 ${entry.type === 'debit' ? 'bg-red-100' : 'bg-green-100'}`}>
            {entry.type === 'debit'
              ? <ArrowUpRight className="h-3 w-3 text-red-600" />
              : <ArrowDownLeft className="h-3 w-3 text-green-600" />}
          </div>
          <div>
            <p className="font-medium leading-tight">{entry.particulars}</p>
            {entry.litres > 0 && (
              <p className="text-xs text-muted-foreground">
                <Droplets className="inline h-3 w-3 text-blue-400 mr-0.5" />
                {entry.litres}L{entry.rate > 0 ? ` @ ₹${entry.rate}/L` : ''}
              </p>
            )}
            {entry.payment_mode && (
              <Badge variant="outline" className="text-[10px] h-4 px-1.5 py-0 mt-0.5 capitalize">{entry.payment_mode}</Badge>
            )}
          </div>
        </div>
      </td>
      <td className="px-4 py-3 text-sm text-muted-foreground">{entry.vehicle || '—'}</td>
      <td className="px-4 py-3 text-right font-semibold text-red-600">
        {entry.debit > 0 ? formatCurrency(entry.debit) : <span className="text-muted-foreground/40">—</span>}
      </td>
      <td className="px-4 py-3 text-right font-semibold text-green-600">
        {entry.credit > 0 ? formatCurrency(entry.credit) : <span className="text-muted-foreground/40">—</span>}
      </td>
      <td className="px-4 py-3 text-right">
        <div className="flex items-center justify-end gap-1">
          <span className={`font-bold ${entry.running_balance > 0 ? 'text-red-600' : entry.running_balance < 0 ? 'text-green-600' : 'text-muted-foreground'}`}>
            {formatCurrency(Math.abs(entry.running_balance))}
          </span>
          {entry.running_balance > 0 && <span className="text-[10px] font-bold text-red-500 bg-red-50 rounded px-1">Dr</span>}
          {entry.running_balance < 0 && <span className="text-[10px] font-bold text-green-600 bg-green-50 rounded px-1">Cr</span>}
          {entry.running_balance === 0 && <Minus className="h-3 w-3 text-muted-foreground" />}
        </div>
      </td>
    </tr>
  )
}

// ─── Main Page ─────────────────────────────────────────────
export default function SupplierDetailPage() {
  const { lang } = useLang()
  const { supplierId } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { user } = useAuth()
  const printRef = useRef(null)

  // Feature 1: dialog state
  const [showEntry, setShowEntry] = useState(false)
  // Feature 2: active/all toggle
  const [ledgerMode, setLedgerMode] = useState('active') // 'active' | 'all'
  // Feature 3: preview / full ledger
  const [showFullLedger, setShowFullLedger] = useState(false)
  // Filter state (only used in full ledger view)
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [showFilters, setShowFilters] = useState(false)

  const { data: supplier, isLoading: supLoading } = useQuery({
    queryKey: ['supplier', supplierId],
    queryFn: () => fuelApi.getSupplierById(supplierId).then(r => r.data),
  })

  const { data: ledgerRaw, isLoading: ledgerLoading } = useQuery({
    queryKey: ['supplier-ledger', supplierId],
    queryFn: () => fuelApi.getSupplierLedgerData(supplierId).then(r => r.data),
    enabled: !!supplierId,
  })

  // Build full ledger (all time, unfiltered) for Feature 2 & 3
  const { entries: allEntries, summary } = useMemo(() => {
    if (!ledgerRaw) return { entries: [], summary: { openingBalance: 0, totalDebit: 0, totalCredit: 0, closingBalance: 0, netPayable: 0, advanceBalance: 0 } }
    return buildSupplierLedger(ledgerRaw.entries, ledgerRaw.payments, fromDate || null, toDate || null)
  }, [ledgerRaw, fromDate, toDate])

  // Feature 2: active cycle entries
  const activeCycleEntries = useMemo(() => {
    // Build from full (no date filter) for cycle detection
    if (!ledgerRaw) return []
    const { entries: fullEntries } = buildSupplierLedger(ledgerRaw.entries, ledgerRaw.payments)
    return getActiveCycleEntries(fullEntries)
  }, [ledgerRaw])

  // Choose which base set to show in ledger tab
  const baseEntries = useMemo(() => {
    if (ledgerMode === 'active') return activeCycleEntries
    return allEntries
  }, [ledgerMode, activeCycleEntries, allEntries])

  // Apply type/search filter
  const displayEntries = useMemo(
    () => filterSupplierLedger(baseEntries, typeFilter, search),
    [baseEntries, typeFilter, search]
  )

  // Feature 3: latest 5 for preview (from full all-time, newest first)
  const latestFive = useMemo(() => {
    if (!ledgerRaw) return []
    const { entries: fullEntries } = buildSupplierLedger(ledgerRaw.entries, ledgerRaw.payments)
    return [...fullEntries].slice(-5).reverse()
  }, [ledgerRaw])

  // ── Mutations ──
  const recordCredit = useMutation({
    mutationFn: (data) => fuelApi.createSupplierPayment({ ...data, created_by: user?.id }),
    onSuccess: () => {
      invalidateFuelRelated(qc)
      toast.success('Payment (Credit) recorded successfully')
      setShowEntry(false)
    },
    onError: (e) => toast.error(e.message || 'Failed to record payment'),
  })

  const recordDebit = useMutation({
    mutationFn: (data) => fuelApi.createEntry({
      supplier_id: data.supplier_id,
      vehicle_id: null,
      entry_date: data.entry_date,
      total_amount: data.amount,
      quantity_litres: 0,
      rate_per_litre: 0,
      payment_type: 'credit',
      notes: [data.description, data.vehicle_name ? `Vehicle: ${data.vehicle_name}` : '', data.notes].filter(Boolean).join(' | '),
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['supplier-ledger', supplierId] })
      qc.invalidateQueries({ queryKey: ['supplier', supplierId] })
      qc.invalidateQueries({ queryKey: ['fuel-suppliers'] })
      toast.success('Debit entry recorded successfully')
      setShowEntry(false)
    },
    onError: (e) => toast.error(e.message || 'Failed to record debit entry'),
  })

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `Supplier_Statement_${supplier?.name?.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}`,
  })

  // Summary for the active-cycle mode (recompute from activeCycleEntries)
  const activeSummary = useMemo(() => {
    if (!activeCycleEntries.length) return { totalDebit: 0, totalCredit: 0, closingBalance: 0 }
    const td = activeCycleEntries.reduce((s, e) => s + e.debit, 0)
    const tc = activeCycleEntries.reduce((s, e) => s + e.credit, 0)
    return { totalDebit: td, totalCredit: tc, closingBalance: activeCycleEntries[activeCycleEntries.length - 1].running_balance }
  }, [activeCycleEntries])

  const shownSummary = ledgerMode === 'active' ? activeSummary : summary

  if (supLoading || ledgerLoading) return <LoadingSpinner />
  if (!supplier) return <div className="text-center py-16 text-muted-foreground">Supplier not found</div>

  const fuelEntries = ledgerRaw?.entries || []
  const payments = ledgerRaw?.payments || []
  const isMutating = recordCredit.isPending || recordDebit.isPending

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3 flex-wrap">
        <Button variant="ghost" onClick={() => navigate(-1)} className="gap-2">
          <ArrowLeft className="h-4 w-4" /> Back
        </Button>
        <div className="flex-1" />
        <Button onClick={() => setShowEntry(true)} className="gap-2">
          <Plus className="h-4 w-4" /> Record Entry
        </Button>
      </div>

      {/* Supplier Profile */}
      <Card>
        <CardContent className="p-6">
          <div className="flex items-start gap-4">
            <div className="p-3 bg-orange-100 rounded-xl shrink-0">
              <Store className="h-7 w-7 text-orange-600" />
            </div>
            <div className="flex-1 min-w-0">
              <h1 className="text-2xl font-bold">{supplier.name}</h1>
              <div className="flex flex-wrap gap-4 mt-2">
                {supplier.contact && (
                  <span className="flex items-center gap-1 text-sm text-muted-foreground">
                    <Phone className="h-4 w-4" />{supplier.contact}
                  </span>
                )}
                {supplier.address && (
                  <span className="flex items-center gap-1 text-sm text-muted-foreground">
                    <MapPin className="h-4 w-4" />{supplier.address}
                  </span>
                )}
              </div>
            </div>
            <div className="shrink-0">
              {summary.netPayable > 0
                ? <Badge className="bg-red-100 text-red-700 border-red-200">Outstanding</Badge>
                : summary.advanceBalance > 0
                  ? <Badge className="bg-blue-100 text-blue-700 border-blue-200">Advance Paid</Badge>
                  : <Badge className="bg-green-100 text-green-700 border-green-200">Settled</Badge>}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <SCard label="Opening Bal." value={Math.abs(summary.openingBalance)} icon={Wallet}
          note={summary.openingBalance === 0 ? 'Nil' : summary.openingBalance > 0 ? 'B/F Due' : 'B/F Advance'} />
        <SCard label="Total Debit" value={summary.totalDebit} icon={TrendingUp}
          iconColor="text-red-500 dark:text-red-400"
          color="text-red-600 dark:text-red-400"
          bg="bg-red-50/70 border-red-200 dark:bg-red-950/35 dark:border-red-900/60"
          note="Total purchased" />
        <SCard label="Total Credit" value={summary.totalCredit} icon={TrendingDown}
          iconColor="text-green-600 dark:text-green-400"
          color="text-green-600 dark:text-green-400"
          bg="bg-green-50/70 border-green-200 dark:bg-green-950/35 dark:border-green-900/60"
          note="Total paid" />
        <SCard label="Closing Bal." value={Math.abs(summary.closingBalance)} icon={IndianRupee}
          color={summary.closingBalance > 0 ? 'text-red-600 dark:text-red-400' : summary.closingBalance < 0 ? 'text-green-600 dark:text-green-400' : ''}
          note={summary.closingBalance > 0 ? 'Outstanding' : summary.closingBalance < 0 ? 'Advance' : 'Settled'} />
        <SCard label="Net Payable" value={summary.netPayable} icon={AlertCircle}
          iconColor={summary.netPayable > 0 ? 'text-red-500 dark:text-red-400' : ''}
          color={summary.netPayable > 0 ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'}
          bg={summary.netPayable > 0 ? 'bg-red-50 border-red-200 dark:bg-red-950/40 dark:border-red-900/60' : 'bg-muted/40'}
          note={summary.netPayable > 0 ? 'Pay to supplier' : 'Nil'} />
        <SCard label="Advance" value={summary.advanceBalance} icon={CheckCircle2}
          iconColor={summary.advanceBalance > 0 ? 'text-blue-500 dark:text-blue-400' : ''}
          color={summary.advanceBalance > 0 ? 'text-blue-600 dark:text-blue-400' : 'text-muted-foreground'}
          bg={summary.advanceBalance > 0 ? 'bg-blue-50 border-blue-200 dark:bg-blue-950/40 dark:border-blue-900/60' : 'bg-muted/40'}
          note={summary.advanceBalance > 0 ? 'Advance with supplier' : 'Nil'} />
      </div>

      {/* Status Banners */}
      {summary.netPayable > 0 && (
        <div className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3">
          <AlertCircle className="h-5 w-5 text-red-500 shrink-0" />
          <div className="flex-1">
            <p className="font-semibold text-red-700">Amount Payable to {supplier.name}</p>
            <p className="text-sm text-red-600">Outstanding balance of <strong>{formatCurrency(summary.netPayable)}</strong> needs to be paid.</p>
          </div>
          <Button size="sm" onClick={() => setShowEntry(true)} className="shrink-0 bg-red-600 hover:bg-red-700">
            Record Payment
          </Button>
        </div>
      )}
      {summary.advanceBalance > 0 && (
        <div className="flex items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3">
          <CheckCircle2 className="h-5 w-5 text-blue-500 shrink-0" />
          <p className="text-blue-700 font-medium">Advance of <strong>{formatCurrency(summary.advanceBalance)}</strong> paid to this supplier — will be adjusted against future purchases.</p>
        </div>
      )}
      {allEntries.length > 0 && summary.closingBalance === 0 && (
        <div className="flex items-center gap-3 rounded-lg border border-green-200 bg-green-50 px-4 py-3">
          <CheckCircle2 className="h-5 w-5 text-green-500 shrink-0" />
          <p className="text-green-700 font-semibold">Account Settled — No outstanding balance.</p>
        </div>
      )}

      {/* Tabs */}
      <Tabs defaultValue="ledger">
        <TabsList className="w-full sm:w-auto flex flex-wrap h-auto gap-1 p-1">
          <TabsTrigger value="ledger" className="flex-1 sm:flex-none gap-1">
            <BookOpen className="h-4 w-4" />Ledger
          </TabsTrigger>
          <TabsTrigger value="entries" className="flex-1 sm:flex-none gap-1">
            <Fuel className="h-4 w-4" />Fuel Entries ({fuelEntries.length})
          </TabsTrigger>
          <TabsTrigger value="payments" className="flex-1 sm:flex-none gap-1">
            <CreditCard className="h-4 w-4" />Payments ({payments.length})
          </TabsTrigger>
        </TabsList>

        {/* ── Ledger Tab ── */}
        <TabsContent value="ledger" className="mt-4 space-y-4">

          {/* ── FEATURE 3: Preview (default) ── */}
          {!showFullLedger && (
            <Card>
              <CardHeader className="pb-3 flex-row items-center justify-between">
                <CardTitle className="text-base flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-primary" />Recent Transactions
                </CardTitle>
                <span className="text-xs text-muted-foreground">Latest 5 entries</span>
              </CardHeader>
              <CardContent className="p-0">
                {/* Desktop */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/30">
                        <th className="text-left px-4 py-3 font-medium text-muted-foreground w-28">Date</th>
                        <th className="text-left px-4 py-3 font-medium text-muted-foreground">Particulars</th>
                        <th className="text-left px-4 py-3 font-medium text-muted-foreground w-32">Vehicle</th>
                        <th className="text-right px-4 py-3 font-medium text-muted-foreground w-32">Debit (Dr)</th>
                        <th className="text-right px-4 py-3 font-medium text-muted-foreground w-32">Credit (Cr)</th>
                        <th className="text-right px-4 py-3 font-medium text-muted-foreground w-36">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {latestFive.length === 0 && (
                        <tr><td colSpan={6} className="text-center py-10 text-muted-foreground">No transactions yet</td></tr>
                      )}
                      {latestFive.map(entry => <LedgerRow key={entry.id} entry={entry} />)}
                    </tbody>
                  </table>
                </div>
                {/* Mobile */}
                <div className="md:hidden divide-y">
                  {latestFive.length === 0 && <p className="text-center py-10 text-muted-foreground">No transactions yet</p>}
                  {latestFive.map(entry => (
                    <div key={entry.id} className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 flex-1">
                          <div className={`mt-0.5 rounded-full p-1.5 shrink-0 ${entry.type === 'debit' ? 'bg-red-100' : 'bg-green-100'}`}>
                            {entry.type === 'debit' ? <ArrowUpRight className="h-3.5 w-3.5 text-red-600" /> : <ArrowDownLeft className="h-3.5 w-3.5 text-green-600" />}
                          </div>
                          <div>
                            <p className="font-medium text-sm">{entry.particulars}</p>
                            <p className="text-xs text-muted-foreground">{formatDate(entry.date)}{entry.vehicle ? ` · ${entry.vehicle}` : ''}</p>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          {entry.debit > 0 && <p className="font-bold text-red-600 text-sm">{formatCurrency(entry.debit)} Dr</p>}
                          {entry.credit > 0 && <p className="font-bold text-green-600 text-sm">{formatCurrency(entry.credit)} Cr</p>}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                {/* View Full Ledger button */}
                <div className="border-t px-4 py-3 flex justify-center">
                  <Button variant="outline" onClick={() => setShowFullLedger(true)} className="gap-2 w-full sm:w-auto">
                    <Layers className="h-4 w-4" />View Full Ledger
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* ── FEATURE 3: Full Ledger ── */}
          {showFullLedger && (
            <>
              {/* Back to summary */}
              <div className="flex items-center justify-between flex-wrap gap-2">
                <Button variant="ghost" size="sm" onClick={() => setShowFullLedger(false)} className="gap-1 text-muted-foreground">
                  <ArrowLeft className="h-4 w-4" />Back to Summary
                </Button>
                {/* FEATURE 2: Active / All toggle */}
                <div className="flex items-center gap-1 bg-muted rounded-full p-1">
                  <button
                    onClick={() => setLedgerMode('active')}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${ledgerMode === 'active'
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                      }`}
                  >
                    Active Ledger
                  </button>
                  <button
                    onClick={() => setLedgerMode('all')}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${ledgerMode === 'all'
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                      }`}
                  >
                    All Entries
                  </button>
                </div>
              </div>

              {/* Active ledger settled message */}
              {ledgerMode === 'active' && activeCycleEntries.length === 0 && (
                <div className="rounded-lg border border-green-200 bg-green-50 p-6 text-center">
                  <CheckCircle2 className="h-8 w-8 text-green-500 mx-auto mb-2" />
                  <p className="font-semibold text-green-700">Account is fully settled.</p>
                  <p className="text-sm text-green-600 mt-1">No pending transactions in the current cycle.</p>
                  <Button variant="outline" size="sm" className="mt-3" onClick={() => setLedgerMode('all')}>
                    View All Entries
                  </Button>
                </div>
              )}

              {/* Toolbar */}
              {(ledgerMode === 'all' || activeCycleEntries.length > 0) && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    {['all', 'debit', 'credit'].map(t => (
                      <button key={t} onClick={() => setTypeFilter(t)}
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold capitalize transition-colors border
                          ${typeFilter === t
                            ? t === 'debit' ? 'bg-red-100 text-red-700 border-red-200'
                              : t === 'credit' ? 'bg-green-100 text-green-700 border-green-200'
                                : 'bg-primary text-primary-foreground border-primary'
                            : 'bg-muted text-muted-foreground border-transparent hover:bg-muted/80'}`}>
                        {t === 'all' ? 'All' : t === 'debit' ? 'Purchases (Dr)' : 'Payments (Cr)'}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => setShowFilters(p => !p)} className="gap-1">
                      <CalendarRange className="h-4 w-4" />Filter
                      {showFilters ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                    </Button>
                    <Button variant="outline" size="sm" onClick={handlePrint} className="gap-1">
                      <Printer className="h-4 w-4" />Print / PDF
                    </Button>
                  </div>
                </div>
              )}

              {/* Date filter */}
              {showFilters && (
                <Card><CardContent className="p-4">
                  <div className="flex flex-wrap gap-4 items-end">
                    <div className="space-y-1"><Label className="text-xs">From Date</Label>
                      <Input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="w-40" /></div>
                    <div className="space-y-1"><Label className="text-xs">To Date</Label>
                      <Input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="w-40" /></div>
                    <div className="flex-1 space-y-1 min-w-48"><Label className="text-xs">Search</Label>
                      <div className="relative">
                        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input className="pl-8" placeholder="Vehicle, reference..." value={search} onChange={e => setSearch(e.target.value)} />
                      </div>
                    </div>
                    <Button variant="ghost" size="sm"
                      onClick={() => { setFromDate(''); setToDate(''); setSearch(''); setTypeFilter('all') }}>
                      Clear All
                    </Button>
                  </div>
                </CardContent></Card>
              )}

              {/* Full Ledger Table */}
              {(ledgerMode === 'all' || activeCycleEntries.length > 0) && (
                <Card>
                  <CardHeader className="pb-3 flex-row items-center justify-between">
                    <CardTitle className="text-base flex items-center gap-2">
                      <BookOpen className="h-4 w-4 text-primary" />Account Statement
                      {ledgerMode === 'active' && (
                        <Badge variant="outline" className="text-[10px] ml-1 text-orange-600 border-orange-200 bg-orange-50">Current Cycle</Badge>
                      )}
                    </CardTitle>
                    <span className="text-xs text-muted-foreground">{displayEntries.length} transactions</span>
                  </CardHeader>
                  <CardContent className="p-0">
                    {/* Opening balance row */}
                    {(fromDate || summary.openingBalance !== 0) && ledgerMode === 'all' && (
                      <div className="flex items-center justify-between px-4 py-2.5 bg-muted/60 border-b text-xs font-medium text-muted-foreground">
                        <span>Opening Balance {fromDate ? `as on ${formatDate(fromDate)}` : ''}</span>
                        <span className={summary.openingBalance > 0 ? 'text-red-600 font-bold' : summary.openingBalance < 0 ? 'text-green-600 font-bold' : ''}>
                          {summary.openingBalance === 0 ? 'Nil'
                            : `${formatCurrency(Math.abs(summary.openingBalance))} ${summary.openingBalance > 0 ? 'Dr' : 'Cr'}`}
                        </span>
                      </div>
                    )}

                    {/* Desktop table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b bg-muted/30">
                            <th className="text-left px-4 py-3 font-medium text-muted-foreground w-28">Date</th>
                            <th className="text-left px-4 py-3 font-medium text-muted-foreground">Particulars</th>
                            <th className="text-left px-4 py-3 font-medium text-muted-foreground w-32">Vehicle</th>
                            <th className="text-right px-4 py-3 font-medium text-muted-foreground w-32">Debit (Dr)</th>
                            <th className="text-right px-4 py-3 font-medium text-muted-foreground w-32">Credit (Cr)</th>
                            <th className="text-right px-4 py-3 font-medium text-muted-foreground w-36">Balance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {displayEntries.length === 0 && (
                            <tr><td colSpan={6} className="text-center py-12 text-muted-foreground">No transactions found</td></tr>
                          )}
                          {displayEntries.map(entry => <LedgerRow key={entry.id} entry={entry} />)}
                        </tbody>
                        {displayEntries.length > 0 && (
                          <tfoot>
                            <tr className="border-t-2 bg-muted/40 font-semibold">
                              <td colSpan={3} className="px-4 py-3 text-sm">Total</td>
                              <td className="px-4 py-3 text-right text-red-600">{formatCurrency(shownSummary.totalDebit)}</td>
                              <td className="px-4 py-3 text-right text-green-600">{formatCurrency(shownSummary.totalCredit)}</td>
                              <td className="px-4 py-3 text-right">
                                <div className="flex items-center justify-end gap-1">
                                  <span className={`font-bold ${shownSummary.closingBalance > 0 ? 'text-red-600' : shownSummary.closingBalance < 0 ? 'text-green-600' : ''}`}>
                                    {formatCurrency(Math.abs(shownSummary.closingBalance))}
                                  </span>
                                  {shownSummary.closingBalance > 0 && <span className="text-[10px] font-bold text-red-500 bg-red-50 rounded px-1">Dr</span>}
                                  {shownSummary.closingBalance < 0 && <span className="text-[10px] font-bold text-green-600 bg-green-50 rounded px-1">Cr</span>}
                                </div>
                              </td>
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    </div>

                    {/* Mobile cards */}
                    <div className="md:hidden divide-y">
                      {displayEntries.length === 0 && <p className="text-center py-10 text-muted-foreground">No transactions</p>}
                      {displayEntries.map(entry => (
                        <div key={entry.id} className="p-4 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 flex-1">
                              <div className={`mt-0.5 rounded-full p-1.5 shrink-0 ${entry.type === 'debit' ? 'bg-red-100' : 'bg-green-100'}`}>
                                {entry.type === 'debit' ? <ArrowUpRight className="h-3.5 w-3.5 text-red-600" /> : <ArrowDownLeft className="h-3.5 w-3.5 text-green-600" />}
                              </div>
                              <div>
                                <p className="font-medium text-sm">{entry.particulars}</p>
                                <p className="text-xs text-muted-foreground">{formatDate(entry.date)}{entry.vehicle ? ` · ${entry.vehicle}` : ''}</p>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              {entry.debit > 0 && <p className="font-bold text-red-600 text-sm">{formatCurrency(entry.debit)} Dr</p>}
                              {entry.credit > 0 && <p className="font-bold text-green-600 text-sm">{formatCurrency(entry.credit)} Cr</p>}
                            </div>
                          </div>
                          <div className="flex items-center justify-between ml-8">
                            <span className="text-xs text-muted-foreground">{entry.litres ? `${entry.litres}L @ ₹${entry.rate}` : entry.payment_mode || ''}</span>
                            <span className={`text-xs font-bold ${entry.running_balance > 0 ? 'text-red-600' : entry.running_balance < 0 ? 'text-green-600' : ''}`}>
                              Bal: {formatCurrency(Math.abs(entry.running_balance))}{entry.running_balance > 0 ? ' Dr' : entry.running_balance < 0 ? ' Cr' : ''}
                            </span>
                          </div>
                        </div>
                      ))}
                      {displayEntries.length > 0 && (
                        <div className="p-4 bg-muted/40 flex justify-between font-semibold">
                          <div className="text-sm space-y-0.5">
                            <p className="text-red-600">Dr: {formatCurrency(shownSummary.totalDebit)}</p>
                            <p className="text-green-600">Cr: {formatCurrency(shownSummary.totalCredit)}</p>
                          </div>
                          <div className="text-right">
                            <p className="text-xs text-muted-foreground">Closing Balance</p>
                            <p className={`font-bold ${shownSummary.closingBalance > 0 ? 'text-red-600' : shownSummary.closingBalance < 0 ? 'text-green-600' : ''}`}>
                              {formatCurrency(Math.abs(shownSummary.closingBalance))}{shownSummary.closingBalance > 0 ? ' Dr' : shownSummary.closingBalance < 0 ? ' Cr' : ''}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </TabsContent>

        {/* ── Fuel Entries Tab ── */}
        <TabsContent value="entries" className="mt-4 space-y-3">
          {fuelEntries.length === 0 ? (
            <p className="text-center text-muted-foreground py-8">No fuel entries from this supplier</p>
          ) : fuelEntries.map(e => {
            const lrText = formatLitresRate(e.quantity_litres || e.litres, e.rate_per_litre)
            const mode = e.payment_mode || e.payment_type || 'cash'
            return (
              <Card key={e.id}>
                <CardContent className="p-4 flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">{e.vehicles?.name || 'Vehicle'}</span>
                      <Badge variant={mode === 'credit' ? 'warning' : 'outline'} className="text-xs">
                        {formatFuelModeLabel(mode)}
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground mt-0.5">{formatDate(e.entry_date)}</p>
                    {lrText && (
                      <p className="text-sm"><Droplets className="inline h-3 w-3 text-blue-400 mr-1" />
                        {lrText}
                      </p>
                    )}
                    {e.notes && <p className="text-xs text-muted-foreground">{e.notes}</p>}
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-lg font-bold text-orange-600">{formatCurrency(e.total_amount)}</p>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </TabsContent>

        {/* ── Payments Tab ── */}
        <TabsContent value="payments" className="mt-4 space-y-3">
          {payments.length === 0 ? (
            <p className="text-center text-muted-foreground py-8">No payments recorded</p>
          ) : payments.map(p => (
            <Card key={p.id}>
              <CardContent className="p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-green-600">{formatCurrency(p.amount)}</p>
                  <p className="text-sm text-muted-foreground">{formatDate(p.payment_date)}</p>
                  {p.notes && <p className="text-xs text-muted-foreground">{p.notes}</p>}
                </div>
                <Badge variant="outline" className="capitalize shrink-0">{p.payment_mode?.replace('_', ' ')}</Badge>
              </CardContent>
            </Card>
          ))}
        </TabsContent>
      </Tabs>

      {/* Hidden print area */}
      <div style={{ display: 'none' }}>
        <PrintableStatement ref={printRef} supplier={supplier} entries={displayEntries} summary={summary} fromDate={fromDate} toDate={toDate} />
      </div>

      {/* Transaction Entry Dialog */}
      <TransactionEntryDialog
        supplier={{ ...supplier, netPayable: summary.netPayable }}
        open={showEntry}
        onClose={() => setShowEntry(false)}
        onSaveCredit={(data) => recordCredit.mutate(data)}
        onSaveDebit={(data) => recordDebit.mutate(data)}
        loading={isMutating}
      />
    </div>
  )
}
