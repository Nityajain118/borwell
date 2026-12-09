import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { paymentsApi, customersApi, billingApi } from '@/lib/api'
import { formatCurrency, formatDate, todayLocalISO } from '@/lib/format'
import PageHeader from '@/components/PageHeader'
import SearchInput from '@/components/SearchInput'
import LoadingSpinner from '@/components/LoadingSpinner'
import EmptyState from '@/components/EmptyState'
import ConfirmDialog from '@/components/ConfirmDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { CreditCard, Plus, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

function PaymentForm({ initial = null, customers, onSave, onCancel, loading }) {
  const isEdit = Boolean(initial?.id)
  const [form, setForm] = useState({
    customer_id:  initial?.customer_id  || '',
    invoice_id:   initial?.invoice_id   || '',
    payment_date: initial?.payment_date ? String(initial.payment_date).slice(0, 10) : todayLocalISO(),
    amount:       initial?.amount != null ? String(initial.amount) : '',
    payment_mode: initial?.payment_mode || 'cash',
    reference_no: initial?.reference_no || '',
    notes:        initial?.notes        || '',
  })
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const { data: customerInvoices = [] } = useQuery({
    queryKey: ['payment-form-invoices', form.customer_id],
    queryFn: () => billingApi.getByCustomer(form.customer_id).then(r => r.data || []),
    enabled: Boolean(form.customer_id),
  })

  const selectableInvoices = customerInvoices.filter(
    inv => Number(inv.outstanding || 0) > 0 || inv.id === form.invoice_id
  )

  function handleCustomerChange(cid) {
    setForm(f => ({ ...f, customer_id: cid, invoice_id: '' }))
  }

  function handleInvoiceChange(invId) {
    const inv = customerInvoices.find(i => i.id === invId)
    setForm(f => ({
      ...f,
      invoice_id: invId,
      amount: !isEdit && inv && Number(inv.outstanding) > 0 ? String(inv.outstanding) : f.amount,
    }))
  }

  function handleSubmit(e) {
    e.preventDefault()
    if (!form.customer_id) { toast.error('Please select a customer'); return }
    const amt = parseFloat(form.amount)
    if (!amt || amt <= 0) { toast.error('Amount must be greater than zero'); return }
    onSave({
      customer_id:  form.customer_id,
      invoice_id:   form.invoice_id || null,
      payment_date: form.payment_date,
      amount:       amt,
      payment_mode: form.payment_mode,
      payment_type: form.invoice_id ? 'regular' : 'advance',
      reference_no: form.reference_no.trim() || null,
      notes:        form.notes.trim() || null,
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1 sm:col-span-2">
          <Label>Customer *</Label>
          <select
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={form.customer_id}
            onChange={e => handleCustomerChange(e.target.value)}
            disabled={isEdit}
            required
          >
            <option value="">Select customer</option>
            {customers.map(c => (
              <option key={c.id} value={c.id}>
                {c.name}{c.village ? ` (${c.village})` : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1 sm:col-span-2">
          <Label>Invoice (optional — leave blank for Advance / On-Account)</Label>
          <select
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={form.invoice_id}
            onChange={e => handleInvoiceChange(e.target.value)}
            disabled={!form.customer_id}
          >
            <option value="">Advance / General Account Payment</option>
            {selectableInvoices.map(inv => (
              <option key={inv.id} value={inv.id}>
                {inv.invoice_number} — Total {formatCurrency(inv.final_amount)} (Due {formatCurrency(inv.outstanding)})
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <Label>Amount (₹) *</Label>
          <Input type="number" step="0.01" min="0.01" value={form.amount} onChange={e => set('amount', e.target.value)} placeholder="Amount" required />
        </div>

        <div className="space-y-1">
          <Label>Date *</Label>
          <Input type="date" value={form.payment_date} onChange={e => set('payment_date', e.target.value)} required />
        </div>

        <div className="space-y-1">
          <Label>Payment Mode *</Label>
          <select
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={form.payment_mode}
            onChange={e => set('payment_mode', e.target.value)}
          >
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="bank_transfer">Bank Transfer</option>
            <option value="cheque">Cheque</option>
            <option value="other">Other</option>
          </select>
        </div>

        <div className="space-y-1">
          <Label>Reference No. (optional)</Label>
          <Input value={form.reference_no} onChange={e => set('reference_no', e.target.value)} placeholder="UTR / Cheque no." />
        </div>

        <div className="space-y-1 sm:col-span-2">
          <Label>Notes (optional)</Label>
          <Input value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Any remarks" />
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>Cancel</Button>
        <Button type="submit" disabled={loading}>
          {loading ? 'Saving...' : isEdit ? 'Update Payment' : 'Record Payment'}
        </Button>
      </DialogFooter>
    </form>
  )
}

export default function PaymentsPage() {
  const qc = useQueryClient()
  const { user, profile } = useAuth()
  const canEditFinancial   = profile?.role === 'admin' || profile?.role === 'manager'
  const canDeleteFinancial = profile?.role === 'admin'
  const { lang } = useLang()

  const [search,         setSearch]         = useState('')
  const [from,           setFrom]           = useState('')
  const [to,             setTo]             = useState('')
  const [customerFilter, setCustomerFilter] = useState('')
  const [showCreate,     setShowCreate]     = useState(false)
  const [editingPayment, setEditingPayment] = useState(null)
  const [deletingPayment, setDeletingPayment] = useState(null)

  const { data: payments = [], isLoading } = useQuery({
    queryKey: ['payments', from, to, customerFilter],
    queryFn: () => paymentsApi.getAll({ from: from || undefined, to: to || undefined, customer_id: customerFilter || undefined }).then(r => r.data || []),
  })

  const { data: customers = [] } = useQuery({
    queryKey: ['customers-list'],
    queryFn: () => customersApi.getAll().then(r => r.data || []),
  })

  function invalidatePaymentRelated() {
    const keys = [
      'payments',
      'invoices',
      'invoice',
      'invoice-payments',
      'customer-ledger',
      'customer-invoices',
      'customer-payments',
      'customer-summary',
      'customers-summary',
      'daily-ledger',
      'dashboard-pending',
      'dashboard-recent-payments',
      'dashboard-summary',
    ]
    for (const k of keys) qc.invalidateQueries({ queryKey: [k] })
  }

  const createPayment = useMutation({
    mutationFn: (data) => paymentsApi.create({ ...data, created_by: user?.id }),
    onSuccess: () => {
      invalidatePaymentRelated()
      toast.success(t('payment_recorded', lang))
      setShowCreate(false)
    },
    onError: (e) => toast.error(e.message || 'Failed to record payment'),
  })

  const updatePayment = useMutation({
    mutationFn: ({ id, data }) => paymentsApi.update(id, data),
    onSuccess: () => {
      invalidatePaymentRelated()
      toast.success('Payment updated')
      setEditingPayment(null)
    },
    onError: (e) => toast.error(e.message || 'Failed to update payment'),
  })

  const deletePayment = useMutation({
    mutationFn: (id) => paymentsApi.delete(id),
    onSuccess: () => {
      invalidatePaymentRelated()
      toast.success('Payment deleted')
      setDeletingPayment(null)
    },
    onError: (e) => toast.error(e.message || 'Failed to delete payment'),
  })

  const filtered = payments.filter(p => {
    if (!search) return true
    const q = search.toLowerCase()
    return (
      p.customers?.name?.toLowerCase().includes(q) ||
      p.invoices?.invoice_number?.toLowerCase().includes(q) ||
      p.reference_no?.toLowerCase().includes(q) ||
      p.notes?.toLowerCase().includes(q)
    )
  })

  const totalReceived = filtered.reduce((s, p) => s + Number(p.amount || 0), 0)

  if (isLoading) return <LoadingSpinner />

  return (
    <div className="min-w-0">
      <PageHeader
        title={t('payments', lang)}
        description={`${payments.length} ${lang === 'hi' ? 'भुगतान दर्ज' : lang === 'hl' ? 'payments darj' : 'payments recorded'}`}
        action={() => setShowCreate(true)}
        actionLabel={lang === 'hi' ? 'भुगतान दर्ज करें' : 'Record Payment'}
        actionIcon={Plus}
      />

      <div className="p-4 bg-green-50 dark:bg-green-950/30 border border-green-200/60 dark:border-green-900/50 rounded-lg mb-6 flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-green-700 dark:text-green-400">
          {lang === 'hi' ? 'कुल प्राप्त (फ़िल्टर किया)' : lang === 'hl' ? 'Total Mila (Filtered)' : 'Total Received (filtered)'}
        </span>
        <span className="text-2xl font-bold text-green-700 dark:text-green-400 tabular-nums">{formatCurrency(totalReceived)}</span>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4 flex-wrap min-w-0">
        <SearchInput value={search} onChange={setSearch} placeholder={t('search_payments', lang)} className="flex-1 min-w-0" />
        <select
          className="flex h-10 w-full sm:w-auto sm:max-w-[220px] max-w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm"
          value={customerFilter}
          onChange={e => setCustomerFilter(e.target.value)}
        >
          <option value="">{lang === 'hi' ? 'सभी ग्राहक' : lang === 'hl' ? 'Sab Grahak' : 'All Customers'}</option>
          {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input type="date" aria-label="From date" value={from} onChange={e => setFrom(e.target.value)} className="flex h-10 w-full sm:w-auto rounded-md border border-input bg-background px-3 py-2 text-sm" />
        <input type="date" aria-label="To date" value={to} onChange={e => setTo(e.target.value)} className="flex h-10 w-full sm:w-auto rounded-md border border-input bg-background px-3 py-2 text-sm" />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={CreditCard}
          title={t('no_payments', lang)}
          description={lang === 'hi' ? 'पहला ग्राहक भुगतान दर्ज करें' : 'Record your first customer payment'}
          action={() => setShowCreate(true)}
          actionLabel={lang === 'hi' ? 'भुगतान दर्ज करें' : 'Record Payment'}
        />
      ) : (
        <div className="grid gap-3">
          {filtered.map(p => (
            <Card key={p.id}>
              <CardContent className="p-4 flex items-center justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-green-600 dark:text-green-400 tabular-nums">{formatCurrency(p.amount)}</span>
                    <Badge variant="outline" className="capitalize">{String(p.payment_mode || 'cash').replace('_', ' ')}</Badge>
                    {!p.invoice_id && <Badge variant="secondary" className="text-xs">Advance</Badge>}
                  </div>
                  <Link to={`/customers/${p.customer_id}`} className="font-medium hover:text-primary block mt-0.5">
                    {p.customers?.name}
                  </Link>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
                    <span className="text-sm text-muted-foreground">{formatDate(p.payment_date)}</span>
                    {p.invoice_id && (
                      <Link to={`/billing/${p.invoice_id}`} className="text-sm text-blue-600 dark:text-blue-400 hover:underline">
                        {p.invoices?.invoice_number}
                      </Link>
                    )}
                    {p.reference_no && <span className="text-sm text-muted-foreground">Ref: {p.reference_no}</span>}
                  </div>
                  {p.notes && <p className="text-xs text-muted-foreground mt-1">{p.notes}</p>}
                </div>
                {(canEditFinancial || canDeleteFinancial) && (
                  <div className="flex items-center gap-1 shrink-0">
                    {canEditFinancial && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:text-primary"
                        onClick={() => setEditingPayment(p)}
                        title="Edit payment"
                        aria-label="Edit payment"
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                    )}
                    {canDeleteFinancial && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        onClick={() => setDeletingPayment(p)}
                        title="Delete payment"
                        aria-label="Delete payment"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Record Payment Dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Record Customer Payment</DialogTitle></DialogHeader>
          <PaymentForm
            customers={customers}
            onSave={d => createPayment.mutate(d)}
            onCancel={() => setShowCreate(false)}
            loading={createPayment.isPending}
          />
        </DialogContent>
      </Dialog>

      {/* Edit Payment Dialog */}
      <Dialog open={Boolean(editingPayment)} onOpenChange={v => !v && setEditingPayment(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Edit Payment</DialogTitle></DialogHeader>
          {editingPayment && (
            <PaymentForm
              key={editingPayment.id}
              initial={editingPayment}
              customers={customers}
              onSave={d => updatePayment.mutate({ id: editingPayment.id, data: d })}
              onCancel={() => setEditingPayment(null)}
              loading={updatePayment.isPending}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deletingPayment)}
        onOpenChange={v => !v && setDeletingPayment(null)}
        title="Delete Payment?"
        description={
          deletingPayment
            ? `Permanently delete ${formatCurrency(deletingPayment.amount)} received from ${deletingPayment.customers?.name || 'customer'} on ${formatDate(deletingPayment.payment_date)}? Invoice balance and customer outstanding will recalculate automatically.`
            : ''
        }
        confirmLabel="Delete"
        loading={deletePayment.isPending}
        onConfirm={() => deletingPayment && deletePayment.mutate(deletingPayment.id)}
      />
    </div>
  )
}
