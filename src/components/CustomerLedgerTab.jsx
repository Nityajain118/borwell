import React, { useState, useMemo, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useReactToPrint } from 'react-to-print'
import { PrintBrandingHeader, PrintBrandingFooter } from '@/components/PrintBrandingHeader'
import kushwahaLogo from '@/assets/kushwaha-logo.png'
import { ledgerApi, billingApi, paymentsApi } from '@/lib/api'
import { buildLedger, filterLedgerEntries } from '@/lib/ledger'
import { buildLedgerMessage, whatsappShare } from '@/lib/whatsapp'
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
  IndianRupee, ChevronDown, ChevronUp, CreditCard,
  MessageCircle, Loader2
} from 'lucide-react'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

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
          <p><strong>Address:</strong> {customer?.address || customer?.village || '—'}</p>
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
          <tr className="bg-gray-100">
            <th className="border border-gray-300 px-2 py-1.5 text-left">Date</th>
            <th className="border border-gray-300 px-2 py-1.5 text-left">Particulars</th>
            <th className="border border-gray-300 px-2 py-1.5 text-left">Reference</th>
            <th className="border border-gray-300 px-2 py-1.5 text-right">Debit (Dr)</th>
            <th className="border border-gray-300 px-2 py-1.5 text-right">Credit (Cr)</th>
            <th className="border border-gray-300 px-2 py-1.5 text-right">Balance</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry, i) => (
            <tr key={entry.id} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
              <td className="border border-gray-200 px-2 py-1">{formatDate(entry.date)}</td>
              <td className="border border-gray-200 px-2 py-1">
                <div>{entry.particulars}</div>
                {entry.job_ref && <div className="text-gray-400">{entry.job_ref}</div>}
                {entry.payment_mode && <div className="text-gray-400 capitalize">{entry.payment_mode}</div>}
              </td>
              <td className="border border-gray-200 px-2 py-1">{entry.reference}</td>
              <td className="border border-gray-200 px-2 py-1 text-right text-red-700">{entry.debit > 0 ? formatCurrency(entry.debit) : '—'}</td>
              <td className="border border-gray-200 px-2 py-1 text-right text-green-700">{entry.credit > 0 ? formatCurrency(entry.credit) : '—'}</td>
              <td className="border border-gray-200 px-2 py-1 text-right font-medium">
                <span className={entry.running_balance > 0 ? 'text-red-700' : entry.running_balance < 0 ? 'text-green-700' : ''}>
                  {formatCurrency(Math.abs(entry.running_balance))}
                  {entry.running_balance > 0 ? ' Dr' : entry.running_balance < 0 ? ' Cr' : ''}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-gray-100 font-semibold">
            <td colSpan={3} className="border border-gray-300 px-2 py-1.5 text-right">Total</td>
            <td className="border border-gray-300 px-2 py-1.5 text-right text-red-700">{formatCurrency(summary.totalDebit)}</td>
            <td className="border border-gray-300 px-2 py-1.5 text-right text-green-700">{formatCurrency(summary.totalCredit)}</td>
            <td className="border border-gray-300 px-2 py-1.5 text-right">
              <span className={summary.closingBalance > 0 ? 'text-red-700' : summary.closingBalance < 0 ? 'text-green-700' : ''}>
                {formatCurrency(Math.abs(summary.closingBalance))}
                {summary.closingBalance > 0 ? ' Dr' : summary.closingBalance < 0 ? ' Cr' : ''}
              </span>
            </td>
          </tr>
        </tfoot>
      </table>

      {/* Summary box */}
      <div className="border border-gray-300 rounded p-4 text-xs grid grid-cols-2 gap-2 mb-4">
        <div><strong>Total Billed (Dr):</strong> {formatCurrency(summary.totalDebit)}</div>
        <div><strong>Total Paid (Cr):</strong> {formatCurrency(summary.totalCredit)}</div>
        <div className={summary.netPayable > 0 ? 'text-red-700 font-bold' : ''}>
          <strong>Outstanding Balance:</strong> {formatCurrency(summary.netPayable)}
        </div>
        {summary.advanceBalance > 0 && (
          <div className="text-green-700 font-bold">
            <strong>Advance Balance:</strong> {formatCurrency(summary.advanceBalance)}
          </div>
        )}
      </div>

      <p className="text-xs text-gray-500 text-center">
        Generated by Kushwaha Borwell Management System · {formatDate(new Date().toISOString())}
      </p>
      <div className="hidden print:block">
        <PrintBrandingFooter />
      </div>
    </div>
  )
})

// ─── Main Component ────────────────────────────────────────
export default function CustomerLedgerTab({ customer }) {
  const qc = useQueryClient()
  const { user } = useAuth()
  const { lang } = useLang()
  const printRef = useRef()

  // Filters
  const [typeFilter, setTypeFilter] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate]   = useState('')
  const [showDateFilter, setShowDateFilter] = useState(false)

  // Payment dialog
  const [showPayment, setShowPayment] = useState(false)
  const [paymentType, setPaymentType] = useState('regular') // 'regular' | 'advance'
  const [paymentForm, setPaymentForm] = useState({
    invoice_id: '', payment_date: new Date().toISOString().split('T')[0],
    amount: '', payment_mode: 'cash', reference_no: '', notes: '',
  })

  // WhatsApp loading
  const [waSending, setWaSending] = useState(false)

  // ── Data Fetching ─────────────────────────────────────────
  const { data, isLoading, error } = useQuery({
    queryKey: ['customer-ledger', customer?.id],
    queryFn: () => ledgerApi.getCustomerLedgerData(customer.id),
    enabled: !!customer?.id,
  })

  const { data: invoicesData } = useQuery({
    queryKey: ['customer-invoices', customer?.id],
    queryFn: () => billingApi.getByCustomer(customer.id).then(r => r.data || []),
    enabled: !!customer?.id,
  })

  const unpaidInvoices = useMemo(() => {
    return (invoicesData || []).filter(inv => {
      const bal = Math.max(0, Number(inv.final_amount) - Number(inv.amount_paid || 0))
      return bal > 0.01
    })
  }, [invoicesData])

  const { entries: allEntries, summary } = useMemo(() => {
    if (!data?.data) return { entries: [], summary: { openingBalance: 0, totalDebit: 0, totalCredit: 0, closingBalance: 0, netPayable: 0, advanceBalance: 0, totalAdvancePaid: 0 } }
    return buildLedger(data.data.invoices || [], data.data.payments || [], fromDate || null, toDate || null)
  }, [data, fromDate, toDate])

  const displayEntries = useMemo(
    () => filterLedgerEntries(allEntries, typeFilter, searchQuery),
    [allEntries, typeFilter, searchQuery]
  )

  // ── Mutations ─────────────────────────────────────────────
  const recordPayment = useMutation({
    mutationFn: (pData) => paymentsApi.create({ ...pData, customer_id: customer.id, created_by: user?.id }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['customer-ledger', customer.id] })
      qc.invalidateQueries({ queryKey: ['customer-invoices', customer.id] })
      qc.invalidateQueries({ queryKey: ['customer-payments', customer.id] })
      qc.invalidateQueries({ queryKey: ['customer-summary', customer.id] })
      qc.invalidateQueries({ queryKey: ['customers-summary'] })
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] })
      toast.success('Payment recorded successfully')
      setShowPayment(false)
      setPaymentForm({ invoice_id: '', payment_date: new Date().toISOString().split('T')[0], amount: '', payment_mode: 'cash', reference_no: '', notes: '' })
      setPaymentType('regular')
    },
    onError: (e) => toast.error(e.message || 'Failed to record payment'),
  })

  // ── Payment Submit ────────────────────────────────────────
  function handlePaymentSubmit(e) {
    e.preventDefault()
    const amt = parseFloat(paymentForm.amount)
    if (!amt || amt <= 0) { toast.error('Enter a valid amount'); return }

    if (paymentType === 'regular') {
      if (!paymentForm.invoice_id) { toast.error('Select an invoice for regular payment'); return }
      const inv = unpaidInvoices.find(i => i.id === paymentForm.invoice_id)
      const bal = inv ? Math.max(0, Number(inv.final_amount) - Number(inv.amount_paid || 0)) : 0
      if (amt > bal + 0.01) { toast.error(`Amount exceeds balance due (${formatCurrency(bal)})`); return }
      recordPayment.mutate({ ...paymentForm, amount: amt, payment_type: 'regular' })
    } else {
      // Advance payment — no invoice required
      recordPayment.mutate({ ...paymentForm, invoice_id: null, amount: amt, payment_type: 'advance', notes: paymentForm.notes || 'Advance Payment' })
    }
  }

  // ── WhatsApp Sharing ──────────────────────────────────────
  async function handleWhatsApp() {
    setWaSending(true)
    try {
      const message = buildLedgerMessage(customer, summary, allEntries, lang)
      const ok = whatsappShare(customer?.mobile, message, (errMsg) => toast.error(errMsg))
      if (ok) toast.success('Opening WhatsApp...')
    } finally {
      setWaSending(false)
    }
  }

  // ── Print ─────────────────────────────────────────────────
  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `Statement_${customer?.name?.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}`,
  })

  // ── Computed ──────────────────────────────────────────────
  const selectedBalanceDue = useMemo(() => {
    if (!paymentForm.invoice_id) return null
    const inv = unpaidInvoices.find(i => i.id === paymentForm.invoice_id)
    return inv ? Math.max(0, Number(inv.final_amount) - Number(inv.amount_paid || 0)) : null
  }, [paymentForm.invoice_id, unpaidInvoices])

  if (isLoading) return <LoadingSpinner />
  if (error) return <p className="text-center text-red-500 py-8">Failed to load ledger data.</p>

  const hasData = allEntries.length > 0

  return (
    <div className="space-y-5">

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
            <p className="text-sm text-green-600 dark:text-green-400">{customer?.name} has paid <strong>{formatCurrency(summary.advanceBalance)}</strong> extra. Will be adjusted against future invoices.</p>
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
                  : 'bg-primary text-primary-foreground border-primary'
                  : 'bg-muted text-muted-foreground border-transparent hover:bg-muted/80'}`}
            >
              {t === 'all' ? 'All Transactions' : t === 'debit' ? 'Debit Only (Dr)' : 'Credit Only (Cr)'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleWhatsApp}
            disabled={waSending}
            className="gap-2 text-green-700 border-green-300 hover:bg-green-50 dark:text-green-400 dark:border-green-700 dark:hover:bg-green-950/30"
          >
            {waSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />}
            WhatsApp
          </Button>
          <Button
            size="sm"
            onClick={() => setShowPayment(true)}
            className="gap-2"
          >
            <CreditCard className="h-4 w-4" />
            Record Payment
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowDateFilter(v => !v)}
            className="gap-1"
          >
            <CalendarRange className="h-4 w-4" />
            Date Filter
            {showDateFilter ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </Button>
          <Button variant="outline" size="sm" onClick={handlePrint} className="gap-1">
            <Printer className="h-4 w-4" />
            Print / PDF
          </Button>
        </div>
      </div>

      {/* Date filter */}
      {showDateFilter && (
        <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/40 border flex-wrap">
          <div className="flex items-center gap-2">
            <Label className="text-xs whitespace-nowrap">From</Label>
            <Input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="h-8 text-xs w-36" />
          </div>
          <div className="flex items-center gap-2">
            <Label className="text-xs whitespace-nowrap">To</Label>
            <Input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="h-8 text-xs w-36" />
          </div>
          {(fromDate || toDate) && (
            <Button variant="ghost" size="sm" onClick={() => { setFromDate(''); setToDate('') }} className="text-xs h-8">
              Clear
            </Button>
          )}
        </div>
      )}

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
        <Input
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder="Search transactions..."
          className="pl-9"
        />
      </div>

      {/* ── Account Statement Table ─────────────────────── */}
      <Card>
        <CardHeader className="pb-0">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm flex items-center gap-2">
              <BookOpen className="h-4 w-4" />
              Account Statement
            </CardTitle>
            <span className="text-xs text-muted-foreground">{displayEntries.length} transactions</span>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {displayEntries.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <BookOpen className="h-8 w-8 mx-auto mb-2 opacity-30" />
              <p>{allEntries.length === 0 ? 'No transactions yet' : 'No transactions match the filter'}</p>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <div className="flex items-center justify-between px-4 py-2.5 bg-muted/60 border-b text-xs font-medium text-muted-foreground">
                  <span className="w-24">Date</span>
                  <span className="flex-1">Particulars</span>
                  <span className="w-32">Reference</span>
                  <span className="w-28 text-right">Debit (Dr)</span>
                  <span className="w-28 text-right">Credit (Cr)</span>
                  <span className="w-32 text-right">Balance</span>
                </div>
                {/* Opening balance row */}
                {summary.openingBalance !== 0 && (
                  <div className="flex items-center px-4 py-2 border-b bg-muted/30 text-xs text-muted-foreground">
                    <span className="w-24">—</span>
                    <span className="flex-1 font-medium">Opening Balance (B/F)</span>
                    <span className="w-32">—</span>
                    <span className="w-28" />
                    <span className="w-28" />
                    <span className={`w-32 text-right font-semibold ${summary.openingBalance > 0 ? 'text-red-600' : 'text-green-600'}`}>
                      {formatCurrency(Math.abs(summary.openingBalance))}
                      <span className="text-[10px] ml-1">{summary.openingBalance > 0 ? 'Dr' : 'Cr'}</span>
                    </span>
                  </div>
                )}
                <tbody className="block">
                  {displayEntries.map(entry => (
                    <tr key={entry.id} className="flex items-start border-b hover:bg-muted/20 transition-colors px-4 py-2.5 text-sm">
                      <td className="w-24 text-xs text-muted-foreground shrink-0">{formatDate(entry.date)}</td>
                      <td className="flex-1 min-w-0 pr-2">
                        <div className="flex items-center gap-2">
                          {entry.type === 'debit'
                            ? <ArrowUpRight className="h-3.5 w-3.5 text-red-500 shrink-0" />
                            : <ArrowDownLeft className="h-3.5 w-3.5 text-green-500 shrink-0" />}
                          <span className="font-medium truncate">{entry.particulars}</span>
                          {entry.is_advance && <Badge variant="outline" className="text-[9px] px-1 py-0 text-purple-600 border-purple-300">ADV</Badge>}
                        </div>
                        {entry.job_ref && <p className="text-xs text-muted-foreground ml-5">{entry.job_ref}</p>}
                        {entry.payment_mode && <p className="text-xs text-muted-foreground ml-5 capitalize">{entry.payment_mode}</p>}
                      </td>
                      <td className="w-32 text-xs text-muted-foreground font-mono">{entry.reference}</td>
                      <td className="w-28 text-right font-medium text-red-600">
                        {entry.debit > 0 ? formatCurrency(entry.debit) : <Minus className="h-3 w-3 text-muted-foreground ml-auto" />}
                      </td>
                      <td className="w-28 text-right font-medium text-green-600">
                        {entry.credit > 0 ? formatCurrency(entry.credit) : <Minus className="h-3 w-3 text-muted-foreground ml-auto" />}
                      </td>
                      <td className="w-32 text-right">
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
                  <tfoot className="block">
                    <tr className="flex border-t-2 bg-muted/40 font-semibold px-4 py-2.5 text-sm">
                      <td className="w-24" />
                      <td className="flex-1 font-bold">Total</td>
                      <td className="w-32" />
                      <td className="w-28 text-right text-red-600">{formatCurrency(summary.totalDebit)}</td>
                      <td className="w-28 text-right text-green-600">{formatCurrency(summary.totalCredit)}</td>
                      <td className="w-32 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <span className={summary.closingBalance > 0 ? 'text-red-600' : summary.closingBalance < 0 ? 'text-green-600' : ''}>
                            {formatCurrency(Math.abs(summary.closingBalance))}
                          </span>
                          {summary.closingBalance > 0 && <span className="text-[10px] font-bold text-red-500 bg-red-50 dark:bg-red-950/60 rounded px-1">Dr</span>}
                          {summary.closingBalance < 0 && <span className="text-[10px] font-bold text-green-600 bg-green-50 dark:bg-green-950/60 rounded px-1">Cr</span>}
                        </div>
                      </td>
                    </tr>
                  </tfoot>
                )}
              </div>

              {/* Mobile cards */}
              <div className="md:hidden divide-y">
                {displayEntries.map(entry => (
                  <div key={entry.id} className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {entry.type === 'debit'
                          ? <div className="shrink-0 w-7 h-7 rounded-full bg-red-100 dark:bg-red-950/40 flex items-center justify-center"><ArrowUpRight className="h-4 w-4 text-red-600" /></div>
                          : <div className="shrink-0 w-7 h-7 rounded-full bg-green-100 dark:bg-green-950/40 flex items-center justify-center"><ArrowDownLeft className="h-4 w-4 text-green-600" /></div>}
                        <div className="min-w-0">
                          <p className="font-medium text-sm truncate">{entry.particulars}</p>
                          <p className="text-xs text-muted-foreground">{formatDate(entry.date)}</p>
                          <p className="text-xs text-muted-foreground font-mono">{entry.reference}</p>
                          {entry.payment_mode && <p className="text-xs text-muted-foreground capitalize">{entry.payment_mode}</p>}
                          {entry.is_advance && <Badge variant="outline" className="text-[9px] px-1 py-0 text-purple-600 border-purple-300 mt-1">Advance</Badge>}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        {entry.debit > 0 && <p className="font-bold text-red-600">{formatCurrency(entry.debit)}</p>}
                        {entry.credit > 0 && <p className="font-bold text-green-600">{formatCurrency(entry.credit)}</p>}
                        <div className="flex items-center justify-end gap-1 mt-1">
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
            </>
          )}
        </CardContent>
      </Card>

      {/* Hidden printable area */}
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

            {/* Payment Type Selection */}
            <div className="space-y-1">
              <Label>Payment Type</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPaymentType('regular')}
                  className={`px-3 py-2 rounded-lg border text-sm font-medium transition-colors ${
                    paymentType === 'regular'
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'border-border hover:bg-muted/50'
                  }`}
                >
                  Regular Payment
                </button>
                <button
                  type="button"
                  onClick={() => { setPaymentType('advance'); setPaymentForm(f => ({ ...f, invoice_id: '', amount: '' })) }}
                  className={`px-3 py-2 rounded-lg border text-sm font-medium transition-colors ${
                    paymentType === 'advance'
                      ? 'bg-purple-600 text-white border-purple-600'
                      : 'border-border hover:bg-muted/50'
                  }`}
                >
                  Advance Payment
                </button>
              </div>
              {paymentType === 'advance' && (
                <p className="text-xs text-purple-600 dark:text-purple-400 mt-1">
                  Advance will be credited to customer account and adjusted against future invoices.
                </p>
              )}
            </div>

            {/* Invoice selector — only for regular payments */}
            {paymentType === 'regular' && (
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
                  required={paymentType === 'regular'}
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
            )}

            {/* Balance due indicator */}
            {paymentType === 'regular' && selectedBalanceDue !== null && (
              <div className="p-3 bg-green-50 dark:bg-green-950/40 rounded-lg text-center">
                <p className="text-xs text-muted-foreground">Balance Due on this Invoice</p>
                <p className="text-xl font-bold text-green-700 dark:text-green-400">{formatCurrency(selectedBalanceDue)}</p>
              </div>
            )}

            {/* Advance note */}
            {paymentType === 'advance' && summary.netPayable === 0 && (
              <div className="p-3 bg-blue-50 dark:bg-blue-950/40 rounded-lg text-center">
                <p className="text-xs text-blue-600 dark:text-blue-400">Recording advance before any invoice. Amount will be tracked as credit.</p>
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
                  max={paymentType === 'regular' && selectedBalanceDue != null ? selectedBalanceDue : undefined}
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
              <Input value={paymentForm.notes} onChange={e => setPaymentForm(f => ({ ...f, notes: e.target.value }))} placeholder={paymentType === 'advance' ? 'Advance payment notes' : 'Payment notes'} />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowPayment(false)} disabled={recordPayment.isPending}>Cancel</Button>
              <Button type="submit" disabled={recordPayment.isPending || (paymentType === 'regular' && unpaidInvoices.length === 0)}>
                {recordPayment.isPending ? 'Recording...' : 'Record Payment'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
