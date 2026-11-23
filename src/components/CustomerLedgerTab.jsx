import React, { useState, useMemo, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useReactToPrint } from 'react-to-print'
import { PrintBrandingHeader, PrintBrandingFooter } from '@/components/PrintBrandingHeader'
import kushwahaLogo from '@/assets/kushwaha-logo.png'
import { ledgerApi, billingApi, paymentsApi } from '@/lib/api'
import { buildLedger, filterLedgerEntries } from '@/lib/ledger'
import { formatCurrency, formatDate } from '@/lib/format'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import LoadingSpinner from '@/components/LoadingSpinner'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'
import {
  BookOpen, TrendingUp, TrendingDown, Wallet,
  Printer, Search, CalendarRange, ArrowUpRight,
  ArrowDownLeft, Minus, AlertCircle, CheckCircle2,
  IndianRupee, ChevronDown, ChevronUp, CreditCard
} from 'lucide-react'

// ─── Summary card ──────────────────────────────────────────
function SummaryCard({ label, value, icon: Icon, color = 'text-foreground', bg = 'bg-muted/40', note }) {
  return (
    <div className={`rounded-xl border p-4 ${bg} space-y-1`}>
      <div className="flex items-center gap-2 text-xs text-muted-foreground font-medium uppercase tracking-wide">
        <Icon className="h-3.5 w-3.5" />{label}
      </div>
      <p className={`text-xl font-bold ${color}`}>{formatCurrency(value)}</p>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  )
}

// ─── Printable statement ───────────────────────────────────
const PrintableStatement = React.forwardRef(function PrintableStatement(
  { customer, entries, summary, fromDate, toDate }, ref
) {
  return (
    <div ref={ref} className="p-8 font-sans text-sm text-gray-900 print:block hidden">
      {/* Branded Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', borderBottom: '2px solid #1a1a2e', paddingBottom: '12px', marginBottom: '16px' }}>
        <img src={kushwahaLogo} alt="Kushwaha Borwell" style={{ height: '56px', width: '56px', objectFit: 'contain', borderRadius: '6px', flexShrink: 0 }} />
        <div>
          <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#1a1a2e' }}>Kushwaha Borwell</div>
          <div style={{ fontSize: '12px', color: '#555', marginTop: '2px' }}>कुशवाह बोरवेल | Borewell Drilling Services</div>
        </div>
      </div>
      <h2 className="text-lg font-semibold mb-4">Customer Account Statement</h2>

      {/* Customer + Period */}
      <div className="grid grid-cols-2 gap-4 mb-6 text-xs">
        <div>
          <p><strong>Customer:</strong> {customer?.name}</p>
          <p><strong>Mobile:</strong> {customer?.mobile}</p>
          <p><strong>Address:</strong> {customer?.address || customer?.city || '—'}</p>
        </div>
        <div className="text-right">
          <p><strong>Statement Period:</strong></p>
          <p>{fromDate ? formatDate(fromDate) : 'All time'} – {toDate ? formatDate(toDate) : 'Till date'}</p>
          <p className="mt-2"><strong>Print Date:</strong> {formatDate(new Date().toISOString())}</p>
        </div>
      </div>

      {/* Opening balance */}
      {summary.openingBalance !== 0 && (
        <div className="flex justify-between text-xs font-medium border border-gray-300 rounded px-3 py-2 mb-3 bg-gray-50">
          <span>Opening Balance (Carried Forward)</span>
          <span className={summary.openingBalance > 0 ? 'text-red-700' : 'text-green-700'}>
            {formatCurrency(Math.abs(summary.openingBalance))} {summary.openingBalance > 0 ? 'Dr' : 'Cr'}
          </span>
        </div>
      )}

      {/* Table */}
      <table className="w-full border-collapse text-xs mb-6">
        <thead>
          <tr className="bg-gray-100 border border-gray-300">
            <th className="border border-gray-300 px-2 py-2 text-left">Date</th>
            <th className="border border-gray-300 px-2 py-2 text-left">Particulars</th>
            <th className="border border-gray-300 px-2 py-2 text-left">Reference</th>
            <th className="border border-gray-300 px-2 py-2 text-right">Debit (Dr)</th>
            <th className="border border-gray-300 px-2 py-2 text-right">Credit (Cr)</th>
            <th className="border border-gray-300 px-2 py-2 text-right">Balance</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e, i) => (
            <tr key={e.id} className={i % 2 === 0 ? '' : 'bg-gray-50'}>
              <td className="border border-gray-200 px-2 py-1.5">{formatDate(e.date)}</td>
              <td className="border border-gray-200 px-2 py-1.5">
                {e.particulars}
                {e.location && <span className="text-gray-500"> · {e.location}</span>}
              </td>
              <td className="border border-gray-200 px-2 py-1.5 font-mono text-xs">{e.reference}</td>
              <td className="border border-gray-200 px-2 py-1.5 text-right font-medium">
                {e.debit > 0 ? formatCurrency(e.debit) : '—'}
              </td>
              <td className="border border-gray-200 px-2 py-1.5 text-right font-medium">
                {e.credit > 0 ? formatCurrency(e.credit) : '—'}
              </td>
              <td className={`border border-gray-200 px-2 py-1.5 text-right font-semibold ${e.running_balance > 0 ? 'text-red-700' : e.running_balance < 0 ? 'text-green-700' : ''}`}>
                {formatCurrency(Math.abs(e.running_balance))}
                {' '}{e.running_balance > 0 ? 'Dr' : e.running_balance < 0 ? 'Cr' : ''}
              </td>
            </tr>
          ))}
          {entries.length === 0 && (
            <tr><td colSpan={6} className="text-center py-4 text-gray-500">No transactions in this period</td></tr>
          )}
        </tbody>
        <tfoot>
          <tr className="bg-gray-100 font-bold">
            <td colSpan={3} className="border border-gray-300 px-2 py-2">Total</td>
            <td className="border border-gray-300 px-2 py-2 text-right">{formatCurrency(summary.totalDebit)}</td>
            <td className="border border-gray-300 px-2 py-2 text-right">{formatCurrency(summary.totalCredit)}</td>
            <td className="border border-gray-300 px-2 py-2 text-right">
              {formatCurrency(Math.abs(summary.closingBalance))}
              {' '}{summary.closingBalance > 0 ? 'Dr' : summary.closingBalance < 0 ? 'Cr' : ''}
            </td>
          </tr>
        </tfoot>
      </table>

      {/* Footer summary */}
      <div className="border-t-2 border-gray-800 pt-4 grid grid-cols-2 gap-6">
        <div className="space-y-1 text-xs">
          <div className="flex justify-between"><span>Opening Balance:</span><span>{formatCurrency(summary.openingBalance)}</span></div>
          <div className="flex justify-between"><span>Total Debit (Dr):</span><span className="text-red-700">{formatCurrency(summary.totalDebit)}</span></div>
          <div className="flex justify-between"><span>Total Credit (Cr):</span><span className="text-green-700">{formatCurrency(summary.totalCredit)}</span></div>
        </div>
        <div className="text-right">
          {summary.netPayable > 0 ? (
            <div className="border-2 border-red-400 rounded-lg p-3 inline-block">
              <p className="text-xs text-gray-600">Amount Due / Net Payable</p>
              <p className="text-2xl font-bold text-red-700">{formatCurrency(summary.netPayable)}</p>
            </div>
          ) : summary.advanceBalance > 0 ? (
            <div className="border-2 border-green-400 rounded-lg p-3 inline-block">
              <p className="text-xs text-gray-600">Customer Advance / Credit</p>
              <p className="text-2xl font-bold text-green-700">{formatCurrency(summary.advanceBalance)}</p>
            </div>
          ) : (
            <div className="border-2 border-gray-400 rounded-lg p-3 inline-block">
              <p className="text-xs text-gray-600">Account Status</p>
              <p className="text-xl font-bold text-gray-700">Settled ✓</p>
            </div>
          )}
        </div>
      </div>

      <p className="text-center text-xs text-gray-400 mt-8">
        Kushwaha Borwell — Borewell Drilling Management System | कुशवाह बोरवेल
      </p>
    </div>
  )
})

// ─── Main Ledger Tab ───────────────────────────────────────
export default function CustomerLedgerTab({ customerId, customer }) {
  const printRef = useRef(null)
  const qc = useQueryClient()
  const { user } = useAuth()

  // Filters
  const [fromDate, setFromDate]     = useState('')
  const [toDate, setToDate]         = useState('')
  const [typeFilter, setTypeFilter] = useState('all')   // 'all' | 'debit' | 'credit'
  const [search, setSearch]         = useState('')
  const [showFilters, setShowFilters] = useState(false)

  // Payment modal state
  const [showPayment, setShowPayment] = useState(false)
  const [paymentForm, setPaymentForm] = useState({
    invoice_id: '', payment_date: new Date().toISOString().split('T')[0],
    amount: '', payment_mode: 'cash', reference_no: '', notes: '',
  })

  // Fetch raw ledger data
  const { data: raw, isLoading, error } = useQuery({
    queryKey: ['customer-ledger', customerId],
    queryFn: () => ledgerApi.getCustomerLedgerData(customerId).then(r => r.data),
    enabled: !!customerId,
  })

  // Fetch unpaid/partial invoices for the payment modal dropdown
  const { data: unpaidInvoices = [] } = useQuery({
    queryKey: ['customer-invoices', customerId],
    queryFn: () => billingApi.getByCustomer(customerId).then(r => r.data || []),
    enabled: !!customerId && showPayment,
    select: (invoices) => invoices.filter(i => i.status !== 'paid'),
  })

  // Record payment mutation
  const recordPayment = useMutation({
    mutationFn: (data) => paymentsApi.create({ ...data, customer_id: customerId, created_by: user?.id }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['customer-ledger', customerId] })
      qc.invalidateQueries({ queryKey: ['customer-invoices', customerId] })
      qc.invalidateQueries({ queryKey: ['customer-payments', customerId] })
      qc.invalidateQueries({ queryKey: ['customer-summary', customerId] })
      qc.invalidateQueries({ queryKey: ['invoices'] })
      toast.success('Payment recorded successfully')
      setShowPayment(false)
      setPaymentForm({ invoice_id: '', payment_date: new Date().toISOString().split('T')[0], amount: '', payment_mode: 'cash', reference_no: '', notes: '' })
    },
    onError: (e) => toast.error(e.message || 'Failed to record payment'),
  })

  const handlePaymentSubmit = (e) => {
    e.preventDefault()
    const amt = parseFloat(paymentForm.amount)
    if (!paymentForm.invoice_id) { toast.error('Please select an invoice'); return }
    if (!amt || amt <= 0) { toast.error('Enter a valid amount'); return }
    recordPayment.mutate({ ...paymentForm, amount: amt })
  }

  // Compute balance due for selected invoice
  const selectedInvoice = unpaidInvoices.find(i => i.id === paymentForm.invoice_id)
  const selectedBalanceDue = selectedInvoice
    ? Number(selectedInvoice.final_amount) - Number(selectedInvoice.amount_paid || 0)
    : null

  // Build full ledger with date range
  const { entries: allEntries, summary } = useMemo(() => {
    if (!raw) return { entries: [], summary: { openingBalance: 0, totalDebit: 0, totalCredit: 0, closingBalance: 0, netPayable: 0, advanceBalance: 0 } }
    return buildLedger(raw.invoices, raw.payments, fromDate || null, toDate || null)
  }, [raw, fromDate, toDate])

  // Apply type + search filters (UI only, doesn't affect running balance)
  const displayEntries = useMemo(
    () => filterLedgerEntries(allEntries, typeFilter, search),
    [allEntries, typeFilter, search]
  )

  // Print handler
  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `Statement_${customer?.name?.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}`,
  })

  if (isLoading) return <LoadingSpinner />
  if (error)     return <p className="text-center text-red-500 py-8">Failed to load ledger data.</p>

  const hasData = allEntries.length > 0

  return (
    <div className="space-y-5">

      {/* ── Summary Cards ──────────────────────────────── */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <SummaryCard
          label="Opening Bal."
          value={Math.abs(summary.openingBalance)}
          icon={Wallet}
          note={summary.openingBalance > 0 ? 'B/F Due' : summary.openingBalance < 0 ? 'B/F Advance' : 'Nil'}
        />
        <SummaryCard
          label="Total Debit"
          value={summary.totalDebit}
          icon={TrendingUp}
          color="text-red-600"
          bg="bg-red-50/60 dark:bg-red-950/40 border-red-100 dark:border-red-900"
          note="Invoiced amount"
        />
        <SummaryCard
          label="Total Credit"
          value={summary.totalCredit}
          icon={TrendingDown}
          color="text-green-600"
          bg="bg-green-50/60 dark:bg-green-950/40 border-green-100 dark:border-green-900"
          note="Payments received"
        />
        <SummaryCard
          label="Closing Bal."
          value={Math.abs(summary.closingBalance)}
          icon={IndianRupee}
          color={summary.closingBalance > 0 ? 'text-red-600' : summary.closingBalance < 0 ? 'text-green-600' : 'text-gray-600'}
          note={summary.closingBalance > 0 ? 'Outstanding' : summary.closingBalance < 0 ? 'Advance' : 'Settled'}
        />
        <SummaryCard
          label="Net Payable"
          value={summary.netPayable}
          icon={AlertCircle}
          color={summary.netPayable > 0 ? 'text-red-600' : 'text-muted-foreground'}
          bg={summary.netPayable > 0 ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800' : 'bg-muted/40'}
          note={summary.netPayable > 0 ? 'Amount due' : 'Nil'}
        />
        <SummaryCard
          label="Advance"
          value={summary.advanceBalance}
          icon={CheckCircle2}
          color={summary.advanceBalance > 0 ? 'text-green-600' : 'text-muted-foreground'}
          bg={summary.advanceBalance > 0 ? 'bg-green-50 dark:bg-green-950/40 border-green-200 dark:border-green-800' : 'bg-muted/40'}
          note={summary.advanceBalance > 0 ? 'Credit with us' : 'Nil'}
        />
      </div>

      {/* ── Status Banner ──────────────────────────────── */}
      {summary.netPayable > 0 && (
        <div className="flex items-center gap-3 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30 px-4 py-3">
          <AlertCircle className="h-5 w-5 text-red-500 shrink-0" />
          <div className="flex-1">
            <p className="font-semibold text-red-700 dark:text-red-400">Amount Outstanding</p>
            <p className="text-sm text-red-600 dark:text-red-400">{customer?.name} has an outstanding balance of <strong>{formatCurrency(summary.netPayable)}</strong></p>
          </div>
          <span className="text-2xl font-bold text-red-700 dark:text-red-400">{formatCurrency(summary.netPayable)}</span>
        </div>
      )}
      {summary.advanceBalance > 0 && (
        <div className="flex items-center gap-3 rounded-lg border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950/30 px-4 py-3">
          <CheckCircle2 className="h-5 w-5 text-green-500 shrink-0" />
          <div className="flex-1">
            <p className="font-semibold text-green-700 dark:text-green-400">Customer has Advance Balance</p>
            <p className="text-sm text-green-600 dark:text-green-400">{customer?.name} has paid <strong>{formatCurrency(summary.advanceBalance)}</strong> extra. This will be adjusted against future bills.</p>
          </div>
          <span className="text-2xl font-bold text-green-700 dark:text-green-400">{formatCurrency(summary.advanceBalance)}</span>
        </div>
      )}
      {hasData && summary.closingBalance === 0 && (
        <div className="flex items-center gap-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/30 px-4 py-3">
          <CheckCircle2 className="h-5 w-5 text-gray-400 shrink-0" />
          <p className="font-semibold text-gray-600 dark:text-gray-300">Account Settled — No outstanding balance.</p>
        </div>
      )}

      {/* ── Toolbar ────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          {/* Type filter pills */}
          {['all', 'debit', 'credit'].map(t => (
            <button
              key={t}
              onClick={() => setTypeFilter(t)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold capitalize transition-colors border
                ${typeFilter === t
                  ? t === 'debit'  ? 'bg-red-100 text-red-700 border-red-200'
                  : t === 'credit' ? 'bg-green-100 text-green-700 border-green-200'
                  :                  'bg-primary text-primary-foreground border-primary'
                  : 'bg-muted text-muted-foreground border-transparent hover:bg-muted/80'}`}
            >
              {t === 'all' ? 'All Transactions' : t === 'debit' ? 'Debit Only (Dr)' : 'Credit Only (Cr)'}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {summary.netPayable > 0 && (
            <Button size="sm" onClick={() => setShowPayment(true)} className="gap-1">
              <CreditCard className="h-4 w-4" />
              Record Payment
            </Button>
          )}
          <Button
            variant="outline" size="sm"
            onClick={() => setShowFilters(p => !p)}
            className="gap-1"
          >
            <CalendarRange className="h-4 w-4" />
            Date Filter
            {showFilters ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </Button>
          <Button variant="outline" size="sm" onClick={handlePrint} className="gap-1">
            <Printer className="h-4 w-4" />
            Print / PDF
          </Button>
        </div>
      </div>

      {/* ── Date Filter Row ────────────────────────────── */}
      {showFilters && (
        <Card>
          <CardContent className="p-4">
            <div className="flex flex-wrap gap-4 items-end">
              <div className="space-y-1">
                <Label className="text-xs">From Date</Label>
                <Input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="w-40" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">To Date</Label>
                <Input type="date" value={toDate}   onChange={e => setToDate(e.target.value)}   className="w-40" />
              </div>
              <div className="flex-1 space-y-1 min-w-48">
                <Label className="text-xs">Search</Label>
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    className="pl-8"
                    placeholder="Reference, description..."
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                  />
                </div>
              </div>
              <Button
                variant="ghost" size="sm"
                onClick={() => { setFromDate(''); setToDate(''); setSearch(''); setTypeFilter('all') }}
              >
                Clear All
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Ledger Table ───────────────────────────────── */}
      <Card>
        <CardHeader className="pb-3 flex-row items-center justify-between">
          <CardTitle className="text-base flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-primary" />
            Account Statement
          </CardTitle>
          <span className="text-xs text-muted-foreground">{displayEntries.length} transactions</span>
        </CardHeader>
        <CardContent className="p-0">
          {/* Opening balance row */}
          {(fromDate || summary.openingBalance !== 0) && (
            <div className="flex items-center justify-between px-4 py-2.5 bg-muted/60 border-b text-xs font-medium text-muted-foreground">
              <span>Opening Balance {fromDate ? `as on ${formatDate(fromDate)}` : ''}</span>
              <span className={
                summary.openingBalance > 0 ? 'text-red-600 font-bold' :
                summary.openingBalance < 0 ? 'text-green-600 font-bold' : ''
              }>
                {summary.openingBalance === 0
                  ? 'Nil'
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
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground w-36">Reference</th>
                  <th className="text-right px-4 py-3 font-medium text-muted-foreground w-32">Debit (Dr)</th>
                  <th className="text-right px-4 py-3 font-medium text-muted-foreground w-32">Credit (Cr)</th>
                  <th className="text-right px-4 py-3 font-medium text-muted-foreground w-36">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {displayEntries.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-center py-12 text-muted-foreground">
                      No transactions found{search ? ' for this search' : ''}
                    </td>
                  </tr>
                )}
                {displayEntries.map(entry => (
                  <tr key={entry.id} className="hover:bg-muted/20 transition-colors">
                    <td className="px-4 py-3 text-muted-foreground text-xs">{formatDate(entry.date)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-start gap-2">
                        <div className={`mt-0.5 rounded-full p-1 shrink-0 ${entry.type === 'debit' ? 'bg-red-100' : 'bg-green-100'}`}>
                          {entry.type === 'debit'
                            ? <ArrowUpRight   className="h-3 w-3 text-red-600"   />
                            : <ArrowDownLeft  className="h-3 w-3 text-green-600" />}
                        </div>
                        <div>
                          <p className="font-medium leading-tight">{entry.particulars}</p>
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            {entry.location && <span className="text-xs text-muted-foreground">{entry.location}</span>}
                            {entry.job_ref  && <span className="text-xs text-primary/70 font-mono">{entry.job_ref}</span>}
                            {entry.payment_mode && (
                              <Badge variant="outline" className="text-[10px] h-4 px-1.5 py-0 capitalize">{entry.payment_mode}</Badge>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{entry.reference}</td>
                    <td className="px-4 py-3 text-right font-semibold text-red-600">
                      {entry.debit > 0 ? formatCurrency(entry.debit) : <span className="text-muted-foreground/40">—</span>}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-green-600">
                      {entry.credit > 0 ? formatCurrency(entry.credit) : <span className="text-muted-foreground/40">—</span>}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <span className={`font-bold ${
                          entry.running_balance > 0 ? 'text-red-600' :
                          entry.running_balance < 0 ? 'text-green-600' : 'text-muted-foreground'
                        }`}>
                          {formatCurrency(Math.abs(entry.running_balance))}
                        </span>
                        {entry.running_balance > 0 && <span className="text-[10px] font-bold text-red-500 bg-red-50 dark:bg-red-950/60 rounded px-1">Dr</span>}
                        {entry.running_balance < 0 && <span className="text-[10px] font-bold text-green-600 bg-green-50 dark:bg-green-950/60 rounded px-1">Cr</span>}
                        {entry.running_balance === 0 && <Minus className="h-3 w-3 text-muted-foreground" />}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              {displayEntries.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 bg-muted/40 font-semibold">
                    <td colSpan={3} className="px-4 py-3 text-sm">Total</td>
                    <td className="px-4 py-3 text-right text-red-600">{formatCurrency(summary.totalDebit)}</td>
                    <td className="px-4 py-3 text-right text-green-600">{formatCurrency(summary.totalCredit)}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <span className={`font-bold ${
                          summary.closingBalance > 0 ? 'text-red-600' :
                          summary.closingBalance < 0 ? 'text-green-600' : ''
                        }`}>
                          {formatCurrency(Math.abs(summary.closingBalance))}
                        </span>
                        {summary.closingBalance > 0 && <span className="text-[10px] font-bold text-red-500 bg-red-50 dark:bg-red-950/60 rounded px-1">Dr</span>}
                        {summary.closingBalance < 0 && <span className="text-[10px] font-bold text-green-600 bg-green-50 dark:bg-green-950/60 rounded px-1">Cr</span>}
                      </div>
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden divide-y">
            {displayEntries.length === 0 && (
              <p className="text-center py-10 text-muted-foreground">No transactions found</p>
            )}
            {displayEntries.map(entry => (
              <div key={entry.id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 flex-1">
                    <div className={`mt-0.5 rounded-full p-1.5 shrink-0 ${entry.type === 'debit' ? 'bg-red-100' : 'bg-green-100'}`}>
                      {entry.type === 'debit'
                        ? <ArrowUpRight  className="h-3.5 w-3.5 text-red-600"   />
                        : <ArrowDownLeft className="h-3.5 w-3.5 text-green-600" />}
                    </div>
                    <div>
                      <p className="font-medium text-sm">{entry.particulars}</p>
                      <p className="text-xs text-muted-foreground">{formatDate(entry.date)}</p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    {entry.debit > 0  && <p className="font-bold text-red-600 text-sm">{formatCurrency(entry.debit)} Dr</p>}
                    {entry.credit > 0 && <p className="font-bold text-green-600 text-sm">{formatCurrency(entry.credit)} Cr</p>}
                  </div>
                </div>
                <div className="flex items-center justify-between ml-8">
                  <span className="font-mono text-xs text-muted-foreground">{entry.reference}</span>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-muted-foreground">Bal:</span>
                    <span className={`text-xs font-bold ${
                      entry.running_balance > 0 ? 'text-red-600' :
                      entry.running_balance < 0 ? 'text-green-600' : 'text-muted-foreground'
                    }`}>
                      {formatCurrency(Math.abs(entry.running_balance))}
                      {entry.running_balance > 0 ? ' Dr' : entry.running_balance < 0 ? ' Cr' : ''}
                    </span>
                  </div>
                </div>
              </div>
            ))}

            {/* Mobile closing total */}
            {displayEntries.length > 0 && (
              <div className="p-4 bg-muted/40 flex items-center justify-between font-semibold">
                <div className="text-sm space-y-0.5">
                  <p className="text-red-600">Dr: {formatCurrency(summary.totalDebit)}</p>
                  <p className="text-green-600">Cr: {formatCurrency(summary.totalCredit)}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-muted-foreground">Closing Balance</p>
                  <p className={`font-bold ${summary.closingBalance > 0 ? 'text-red-600' : summary.closingBalance < 0 ? 'text-green-600' : ''}`}>
                    {formatCurrency(Math.abs(summary.closingBalance))}
                    {summary.closingBalance > 0 ? ' Dr' : summary.closingBalance < 0 ? ' Cr' : ''}
                  </p>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Hidden printable area */}
      <div className="hidden print:block">
        <PrintableStatement
          ref={printRef}
          customer={customer}
          entries={displayEntries}
          summary={summary}
          fromDate={fromDate}
          toDate={toDate}
        />
      </div>
      {/* Visible print wrapper (react-to-print needs it in DOM) */}
      <div style={{ display: 'none' }}>
        <PrintableStatement
          ref={printRef}
          customer={customer}
          entries={displayEntries}
          summary={summary}
          fromDate={fromDate}
          toDate={toDate}
        />
      </div>

      {/* ── Record Payment Dialog ────────────────────────── */}
      <Dialog open={showPayment} onOpenChange={setShowPayment}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CreditCard className="h-5 w-5" />
              Record Payment — {customer?.name}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handlePaymentSubmit} className="space-y-4">
            {/* Invoice selector */}
            <div className="space-y-1">
              <Label>Invoice *</Label>
              <select
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={paymentForm.invoice_id}
                onChange={e => {
                  const inv = unpaidInvoices.find(i => i.id === e.target.value)
                  const bal = inv ? Math.max(0, Number(inv.final_amount) - Number(inv.amount_paid || 0)) : ''
                  setPaymentForm(f => ({ ...f, invoice_id: e.target.value, amount: bal ? bal.toFixed(2) : '' }))
                }}
                required
              >
                <option value="">— Select invoice —</option>
                {unpaidInvoices.map(inv => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoice_number} — {formatCurrency(inv.final_amount)}
                    {inv.amount_paid > 0 ? ` (Paid: ${formatCurrency(inv.amount_paid)})` : ''}
                  </option>
                ))}
                {unpaidInvoices.length === 0 && (
                  <option disabled>No outstanding invoices</option>
                )}
              </select>
            </div>

            {/* Balance due indicator */}
            {selectedBalanceDue !== null && (
              <div className="p-3 bg-green-50 dark:bg-green-950/40 rounded-lg text-center">
                <p className="text-xs text-muted-foreground">Balance Due on this Invoice</p>
                <p className="text-xl font-bold text-green-700 dark:text-green-400">{formatCurrency(selectedBalanceDue)}</p>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <Label>Payment Date</Label>
                <Input type="date" value={paymentForm.payment_date} onChange={e => setPaymentForm(f => ({ ...f, payment_date: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label>Amount (₹) *</Label>
                <Input
                  type="number" step="0.01" value={paymentForm.amount}
                  onChange={e => setPaymentForm(f => ({ ...f, amount: e.target.value }))}
                  max={selectedBalanceDue ?? undefined}
                  required
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label>Payment Mode</Label>
              <select
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={paymentForm.payment_mode}
                onChange={e => setPaymentForm(f => ({ ...f, payment_mode: e.target.value }))}
              >
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cheque">Cheque</option>
                <option value="other">Other</option>
              </select>
            </div>

            <div className="space-y-1">
              <Label>Reference No.</Label>
              <Input value={paymentForm.reference_no} onChange={e => setPaymentForm(f => ({ ...f, reference_no: e.target.value }))} placeholder="UPI ref / Cheque no" />
            </div>
            <div className="space-y-1">
              <Label>Notes</Label>
              <Input value={paymentForm.notes} onChange={e => setPaymentForm(f => ({ ...f, notes: e.target.value }))} placeholder="Payment notes" />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowPayment(false)} disabled={recordPayment.isPending}>Cancel</Button>
              <Button type="submit" disabled={recordPayment.isPending || unpaidInvoices.length === 0}>
                {recordPayment.isPending ? 'Recording...' : 'Record Payment'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

