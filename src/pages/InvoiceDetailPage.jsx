import React, { useRef, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { billingApi, paymentsApi, invalidateInvoiceRelatedQueries } from '@/lib/api'
import { formatCurrency, formatDate, formatDepth, todayLocalISO } from '@/lib/format'
import LoadingSpinner from '@/components/LoadingSpinner'
import ConfirmDialog from '@/components/ConfirmDialog'
import { InvoiceStatusBadge } from '@/components/StatusBadge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { ArrowLeft, Printer, CreditCard, Building2, User, Wrench, MessageCircle, Loader2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'
import { useReactToPrint } from 'react-to-print'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'
import { PrintBrandingHeader, PrintBrandingFooter } from '@/components/PrintBrandingHeader'
import { calcSlabLineAmount, parseSlabs } from '@/lib/drilling'
import { buildInvoiceMessage, whatsappShare } from '@/lib/whatsapp'

function PaymentForm({ invoice, onSave, onCancel, loading, lang }) {
  const balanceDue = Number(invoice.final_amount) - (invoice._totalPaid || 0)
  const [form, setForm] = useState({
    payment_date: todayLocalISO(),
    amount: balanceDue.toFixed(2),
    payment_mode: 'cash', reference_no: '', notes: '',
  })
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const handleSubmit = (e) => {
    e.preventDefault()
    const amt = parseFloat(form.amount)
    if (!amt || amt <= 0) { toast.error('Enter a valid amount'); return }
    if (amt > balanceDue + 0.01) { toast.error(`Amount exceeds balance due (${formatCurrency(balanceDue)})`); return }
    onSave({ ...form, amount: amt })
  }
  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="p-3 bg-green-50 rounded-lg text-center">
        <p className="text-sm text-muted-foreground">Balance Due</p>
        <p className="text-2xl font-bold text-green-700">{formatCurrency(balanceDue)}</p>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1"><Label>Payment Date</Label><Input type="date" value={form.payment_date} onChange={e => set('payment_date', e.target.value)} /></div>
        <div className="space-y-1"><Label>Amount (₹) *</Label><Input type="number" step="0.01" value={form.amount} onChange={e => set('amount', e.target.value)} required /></div>
      </div>
      <div className="space-y-1">
        <Label>Payment Mode</Label>
        <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.payment_mode} onChange={e => set('payment_mode', e.target.value)}>
          <option value="cash">Cash</option>
          <option value="upi">UPI</option>
          <option value="bank_transfer">Bank Transfer</option>
          <option value="cheque">Cheque</option>
          <option value="other">Other</option>
        </select>
      </div>
      <div className="space-y-1"><Label>Reference No.</Label><Input value={form.reference_no} onChange={e => set('reference_no', e.target.value)} placeholder="UPI ref / Cheque no" /></div>
      <div className="space-y-1"><Label>Notes</Label><Input value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Payment notes" /></div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>{t('cancel', lang || 'en')}</Button>
        <Button type="submit" disabled={loading}>{loading ? 'Recording...' : 'Record Payment'}</Button>
      </DialogFooter>
    </form>
  )
}

export default function InvoiceDetailPage() {
  const { lang } = useLang()
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { user, profile } = useAuth()
  const isAdmin = profile?.role === 'admin'
  const [showPayment, setShowPayment] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [waSending, setWaSending] = useState(false)
  const printRef = useRef()

  const { data: invoice, isLoading } = useQuery({
    queryKey: ['invoice', id],
    queryFn: () => billingApi.getById(id).then(r => r.data),
  })

  const { data: payments = [] } = useQuery({
    queryKey: ['invoice-payments', id],
    queryFn: () => paymentsApi.getAll({ invoice_id: id }).then(r => r.data || []),
  })

  const recordPayment = useMutation({
    mutationFn: (data) => paymentsApi.create({ ...data, invoice_id: id, customer_id: invoice.customer_id, created_by: user?.id }),
    onSuccess: () => { invalidateInvoiceRelatedQueries(qc); toast.success(t('payment_recorded', lang)); setShowPayment(false) },
    onError: (e) => toast.error(e.message || 'Failed to record payment'),
  })

  const deleteInvoice = useMutation({
    mutationFn: () => billingApi.delete(id),
    onSuccess: ({ data }) => {
      qc.removeQueries({ queryKey: ['invoice', id] })
      invalidateInvoiceRelatedQueries(qc)
      const extras = []
      if (data?.deleted_payments_count > 0) extras.push(`${data.deleted_payments_count} linked payment(s) removed`)
      if (data?.restored_pipes_count > 0) extras.push(`${data.restored_pipes_count} pipe item(s) restored to vehicle stock`)
      toast.success(`Invoice ${invoice?.invoice_number || ''} deleted${extras.length ? ` · ${extras.join(', ')}` : ''}`)
      setShowDeleteConfirm(false)
      navigate('/billing', { replace: true })
    },
    onError: (e) => toast.error(e.message || 'Failed to delete invoice'),
  })

  const handlePrint = useReactToPrint({ contentRef: printRef, documentTitle: `Invoice-${invoice?.invoice_number}` })

  async function handleWhatsApp() {
    setWaSending(true)
    try {
      // WhatsApp messages are always generated in Hindi independently of app UI language
      const message = buildInvoiceMessage(invoice, payments)
      const mobile = invoice.customers?.mobile
      const ok = whatsappShare(mobile, message, (errMsg) => toast.error(errMsg))
      if (ok) toast.success('Opening WhatsApp...')
    } finally {
      setWaSending(false)
    }
  }

  if (isLoading) return <LoadingSpinner />
  if (!invoice) return <div className="text-center py-16 text-muted-foreground">Invoice not found</div>

  const totalPaid = payments.reduce((s, p) => s + Number(p.amount || 0), 0)
  const balanceDue = Number(invoice.final_amount) - totalPaid

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 flex-wrap">
        <Button variant="ghost" onClick={() => navigate(-1)} className="gap-2"><ArrowLeft className="h-4 w-4" />Back</Button>
        <div className="flex-1" />
        <InvoiceStatusBadge status={invoice.status} />
        <Button
          variant="outline"
          onClick={handleWhatsApp}
          disabled={waSending}
          className="gap-2 text-green-700 border-green-300 hover:bg-green-50 dark:text-green-400 dark:border-green-700 dark:hover:bg-green-950/30"
        >
          {waSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />}
          WhatsApp
        </Button>
        <Button variant="outline" onClick={handlePrint}><Printer className="h-4 w-4 mr-2" />{t('print', lang)}</Button>
        {balanceDue > 0.01 && <Button onClick={() => setShowPayment(true)}><CreditCard className="h-4 w-4 mr-2" />{t('record_payment', lang)}</Button>}
        {isAdmin && (
          <Button
            variant="outline"
            onClick={() => setShowDeleteConfirm(true)}
            className="gap-1.5 text-red-600 border-red-300 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:border-red-800 dark:hover:bg-red-950/40"
          >
            <Trash2 className="h-4 w-4" />
            Delete
          </Button>
        )}
      </div>

      {/* Printable Invoice */}
      <div ref={printRef}>
        <Card>
          <CardContent className="p-6 sm:p-8">
            {/* Branding Header — print only */}
            <div className="hidden print:block mb-4">
              <PrintBrandingHeader />
            </div>
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-6">
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <Building2 className="h-6 w-6 text-primary" />
                  <h2 className="text-xl font-bold text-primary">Kushwaha Borwell</h2>
                </div>
                <p className="text-sm text-muted-foreground">Borewell Drilling & Groundwater Services</p>
              </div>
              <div className="text-left sm:text-right">
                <p className="text-2xl font-bold">INVOICE</p>
                <p className="text-muted-foreground font-mono">{invoice.invoice_number}</p>
                <p className="text-sm text-muted-foreground">Date: {formatDate(invoice.invoice_date)}</p>
              </div>
            </div>

            <Separator className="mb-6" />

            {/* Customer & Job */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-6">
              <div>
                <p className="text-xs uppercase font-semibold text-muted-foreground mb-2 flex items-center gap-1"><User className="h-3 w-3" />Bill To</p>
                <p className="font-semibold text-lg">{invoice.customers?.name}</p>
                <p className="text-sm text-muted-foreground">{invoice.customers?.mobile}</p>
                {invoice.customers?.village && <p className="text-sm text-muted-foreground">{invoice.customers.village}, {invoice.customers.district}</p>}
              </div>
              <div>
                <p className="text-xs uppercase font-semibold text-muted-foreground mb-2 flex items-center gap-1"><Wrench className="h-3 w-3" />Job Details</p>
                <p className="font-medium">{invoice.borewell_jobs?.job_number}</p>
                <p className="text-sm text-muted-foreground">Vehicle: {invoice.vehicles?.name} ({invoice.vehicles?.reg_number})</p>
                {invoice.borewell_jobs?.village && <p className="text-sm text-muted-foreground">Location: {invoice.borewell_jobs.village}</p>}
              </div>
            </div>

            {/* Line Items — responsive: table on print/desktop, cards on mobile */}
            {(() => {
              let lineItems = []
              try { lineItems = invoice.line_items ? JSON.parse(invoice.line_items) : [] } catch {}
              const hasLineItems = lineItems.length > 0
              const legacyRow = !hasLineItems ? [{
                name: 'Borewell Drilling',
                subtext: invoice.total_depth_ft > 0 ? `${invoice.total_depth_ft} feet × ₹${invoice.rate_per_foot} per foot` : null,
                qty: invoice.total_depth_ft || '—',
                unit: 'ft',
                rate: invoice.rate_per_foot || 0,
                amount: invoice.basic_amount,
              }] : []
              const rows = hasLineItems
                ? lineItems.map(it => ({ name: it.name, qty: it.qty, unit: it.unit, rate: Number(it.rate), amount: it.amount }))
                : legacyRow
              const extraCharges = invoice.invoice_charges || []
              const discount = Number(invoice.discount) || 0

              return (
                <div className="border rounded-lg overflow-hidden mb-6">
                  {/* Desktop/Print table — hidden on mobile screens */}
                  <table className="w-full text-sm hidden sm:table">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="p-3 text-left">Description</th>
                        <th className="p-3 text-right w-20">Qty</th>
                        <th className="p-3 text-left w-16">Unit</th>
                        <th className="p-3 text-right w-24">Rate (₹)</th>
                        <th className="p-3 text-right w-28">Amount (₹)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((it, i) => (
                        <tr key={i} className="border-t">
                          <td className="p-3 font-medium">
                            {it.name}
                            {it.subtext && <p className="text-muted-foreground text-xs">{it.subtext}</p>}
                          </td>
                          <td className="p-3 text-right">{it.qty}</td>
                          <td className="p-3">{it.unit}</td>
                          <td className="p-3 text-right">₹{Number(it.rate).toFixed(2)}</td>
                          <td className="p-3 text-right font-medium">{formatCurrency(it.amount)}</td>
                        </tr>
                      ))}
                      {extraCharges.map((charge, i) => (
                        <tr key={'c' + i} className="border-t">
                          <td className="p-3" colSpan={4}>{charge.description}</td>
                          <td className="p-3 text-right">{formatCurrency(charge.amount)}</td>
                        </tr>
                      ))}
                      {discount > 0 && (
                        <tr className="border-t">
                          <td className="p-3 text-red-600" colSpan={4}>Discount</td>
                          <td className="p-3 text-right text-red-600">− {formatCurrency(discount)}</td>
                        </tr>
                      )}
                      <tr className="border-t bg-primary/5">
                        <td className="p-3 font-bold text-base" colSpan={4}>Total Amount</td>
                        <td className="p-3 text-right font-bold text-base text-primary">{formatCurrency(invoice.final_amount)}</td>
                      </tr>
                    </tbody>
                  </table>

                  {/* Mobile card layout — shown only on small screens, hidden on desktop/print */}
                  <div className="sm:hidden">
                    {/* Mobile header row */}
                    <div className="grid grid-cols-4 gap-1 bg-muted/50 px-3 py-2 text-xs font-semibold text-muted-foreground">
                      <span className="col-span-2">Description</span>
                      <span className="text-right">Qty × Rate</span>
                      <span className="text-right">Amount</span>
                    </div>
                    {rows.map((it, i) => (
                      <div key={i} className="grid grid-cols-4 gap-1 border-t px-3 py-2 text-sm items-start">
                        <div className="col-span-2">
                          <p className="font-medium leading-tight">{it.name}</p>
                          {it.subtext && <p className="text-muted-foreground text-xs mt-0.5">{it.subtext}</p>}
                          <p className="text-muted-foreground text-xs mt-0.5">{it.unit}</p>
                        </div>
                        <div className="text-right text-xs text-muted-foreground pt-0.5">
                          {it.qty} × ₹{Number(it.rate).toFixed(0)}
                        </div>
                        <div className="text-right font-semibold">{formatCurrency(it.amount)}</div>
                      </div>
                    ))}
                    {extraCharges.map((charge, i) => (
                      <div key={'c' + i} className="grid grid-cols-4 gap-1 border-t px-3 py-2 text-sm">
                        <div className="col-span-3 font-medium">{charge.description}</div>
                        <div className="text-right font-semibold">{formatCurrency(charge.amount)}</div>
                      </div>
                    ))}
                    {discount > 0 && (
                      <div className="grid grid-cols-4 gap-1 border-t px-3 py-2 text-sm text-red-600">
                        <div className="col-span-3">Discount</div>
                        <div className="text-right">− {formatCurrency(discount)}</div>
                      </div>
                    )}
                    <div className="grid grid-cols-4 gap-1 border-t bg-primary/5 px-3 py-2 font-bold text-sm">
                      <div className="col-span-3">Total Amount</div>
                      <div className="text-right text-primary">{formatCurrency(invoice.final_amount)}</div>
                    </div>
                  </div>
                </div>
              )
            })()}

            {/* Payment Summary */}
            <div className="grid grid-cols-3 gap-4 p-4 bg-muted/30 rounded-lg">
              <div className="text-center"><p className="text-xs text-muted-foreground">Total Bill</p><p className="font-bold">{formatCurrency(invoice.final_amount)}</p></div>
              <div className="text-center"><p className="text-xs text-muted-foreground">Amount Paid</p><p className="font-bold text-green-600">{formatCurrency(totalPaid)}</p></div>
              <div className="text-center"><p className="text-xs text-muted-foreground">Balance Due</p><p className={`font-bold ${balanceDue > 0 ? 'text-red-600' : 'text-green-600'}`}>{formatCurrency(balanceDue)}</p></div>
            </div>

            {invoice.notes && <p className="mt-4 text-sm text-muted-foreground">Notes: {invoice.notes}</p>}

            <div className="mt-8 grid grid-cols-3 gap-4 text-center text-sm">
              <div><div className="border-t pt-2 mt-8">Authorized Signatory</div></div>
              <div><div className="border-t pt-2 mt-8">Customer Signature</div></div>
              <div><div className="border-t pt-2 mt-8">Driller</div></div>
            </div>

            <p className="mt-4 text-xs text-muted-foreground text-center">
              Thank you for choosing Kushwaha Borwell. All amounts in Indian Rupees (₹). Payment due within 30 days.
            </p>
            {/* Print footer */}
            <div className="hidden print:block">
              <PrintBrandingFooter />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Payment History */}
      {payments.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><CreditCard className="h-4 w-4" />Payment History</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {payments.map(p => (
              <div key={p.id} className="flex items-center justify-between p-3 rounded-lg bg-muted/30">
                <div>
                  <p className="font-medium text-green-600">{formatCurrency(p.amount)}</p>
                  <p className="text-sm text-muted-foreground">{formatDate(p.payment_date)}{p.reference_no ? ` · ${p.reference_no}` : ''}</p>
                  {p.notes && <p className="text-xs text-muted-foreground">{p.notes}</p>}
                </div>
                <Badge variant="outline">{p.payment_mode}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Dialog open={showPayment} onOpenChange={setShowPayment}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Record Payment — {invoice.invoice_number}</DialogTitle></DialogHeader>
          <PaymentForm
            invoice={{ ...invoice, _totalPaid: totalPaid }}
            onSave={d => recordPayment.mutate(d)}
            onCancel={() => setShowPayment(false)}
            loading={recordPayment.isPending}
            lang={lang}
          />
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={showDeleteConfirm}
        onOpenChange={setShowDeleteConfirm}
        title={`Delete ${invoice.invoice_number}?`}
        description={`Permanently delete invoice ${invoice.invoice_number} (${formatCurrency(invoice.final_amount)}) from Billing, Borewell Job, Customer Ledger, Vehicle Accounting, Dashboard, and Daily Ledger.${payments.length > 0 ? ` This will also delete ${payments.length} linked payment(s) totaling ${formatCurrency(totalPaid)}.` : ''} Any vehicle pipe stock automatically deducted for this invoice will be restored.`}
        confirmLabel="Delete Invoice"
        variant="destructive"
        loading={deleteInvoice.isPending}
        onConfirm={() => deleteInvoice.mutate()}
      />
    </div>
  )
}
