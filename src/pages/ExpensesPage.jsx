import React, { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { expensesApi, vehiclesApi, isIncomeMarkerExpense } from '@/lib/api'
import {
  formatCurrency, formatDate, todayLocalISO,
  startOfWeekLocalISO, startOfMonthLocalISO,
} from '@/lib/format'
import PageHeader from '@/components/PageHeader'
import SearchInput from '@/components/SearchInput'
import LoadingSpinner from '@/components/LoadingSpinner'
import EmptyState from '@/components/EmptyState'
import ConfirmDialog from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Receipt, Plus, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

const DATE_PRESETS = [
  ['today',  'Today'],
  ['week',   'This Week'],
  ['month',  'This Month'],
  ['all',    'All Time'],
  ['custom', 'Custom'],
]

function ExpenseForm({ initial = null, onSave, onCancel, loading, vehicles, categories }) {
  const isEdit = Boolean(initial?.id)
  const [form, setForm] = useState({
    vehicle_id:   initial?.vehicle_id   || '',
    category_id:  initial?.category_id  || '',
    expense_date: initial?.expense_date ? String(initial.expense_date).slice(0, 10) : todayLocalISO(),
    amount:       initial?.amount != null ? String(initial.amount) : '',
    description:  initial?.description  || '',
    payment_mode: initial?.payment_mode || 'cash',
  })
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const handleSubmit = (e) => {
    e.preventDefault()
    const amt = parseFloat(form.amount)
    if (!amt || amt <= 0) { toast.error('Amount must be greater than zero'); return }
    onSave({
      ...form,
      amount:      amt,
      vehicle_id:  form.vehicle_id  || null,
      category_id: form.category_id || null,
      description: form.description.trim() || null,
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1">
          <Label>Vehicle (optional)</Label>
          <select
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={form.vehicle_id}
            onChange={e => set('vehicle_id', e.target.value)}
          >
            <option value="">General / No vehicle</option>
            {vehicles.map(v => <option key={v.id} value={v.id}>{v.name} ({v.reg_number})</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label>Category</Label>
          <select
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={form.category_id}
            onChange={e => set('category_id', e.target.value)}
          >
            <option value="">Select category</option>
            {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label>Date *</Label>
          <Input type="date" value={form.expense_date} onChange={e => set('expense_date', e.target.value)} required />
        </div>
        <div className="space-y-1">
          <Label>Amount (₹) *</Label>
          <Input type="number" step="0.01" min="0.01" value={form.amount} onChange={e => set('amount', e.target.value)} placeholder="Amount" required />
        </div>
        <div className="space-y-1">
          <Label>Payment Mode</Label>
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
          <Label>Description</Label>
          <Input value={form.description} onChange={e => set('description', e.target.value)} placeholder="What was this expense for?" />
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>Cancel</Button>
        <Button type="submit" disabled={loading}>
          {loading ? 'Saving...' : isEdit ? 'Update Expense' : 'Add Expense'}
        </Button>
      </DialogFooter>
    </form>
  )
}

export default function ExpensesPage() {
  const qc = useQueryClient()
  const { user, profile } = useAuth()
  const canEditFinancial   = profile?.role === 'admin' || profile?.role === 'manager'
  const canDeleteFinancial = profile?.role === 'admin'
  const { lang } = useLang()

  const [showForm,      setShowForm]      = useState(false)
  const [editingExp,    setEditingExp]    = useState(null)
  const [deletingExp,   setDeletingExp]   = useState(null)
  const [search,        setSearch]        = useState('')
  const [vehicleFilter, setVehicleFilter] = useState('')
  const [datePreset,    setDatePreset]    = useState('all')
  const [customFrom,    setCustomFrom]    = useState(startOfMonthLocalISO())
  const [customTo,      setCustomTo]      = useState(todayLocalISO())

  const { from, to } = useMemo(() => {
    const td = todayLocalISO()
    if (datePreset === 'today')  return { from: td, to: td }
    if (datePreset === 'week')   return { from: startOfWeekLocalISO(), to: td }
    if (datePreset === 'month')  return { from: startOfMonthLocalISO(), to: td }
    if (datePreset === 'custom') return { from: customFrom || undefined, to: customTo || undefined }
    return { from: undefined, to: undefined }
  }, [datePreset, customFrom, customTo])

  const { data: expenses = [], isLoading } = useQuery({
    queryKey: ['expenses', vehicleFilter, from || '', to || ''],
    queryFn: () => expensesApi.getAll({
      vehicle_id: vehicleFilter || undefined,
      from,
      to,
    }).then(r => r.data || []),
  })
  const { data: vehicles = [] } = useQuery({ queryKey: ['vehicles-list'], queryFn: () => vehiclesApi.getAll().then(r => r.data || []) })
  const { data: categories = [] } = useQuery({ queryKey: ['expense-categories'], queryFn: () => expensesApi.getCategories().then(r => r.data || []) })

  function invalidateExpenseRelated() {
    qc.invalidateQueries({ queryKey: ['expenses'] })
    qc.invalidateQueries({ queryKey: ['vehicle-expenses'] })
    qc.invalidateQueries({ queryKey: ['vehicle-summary'] })
    qc.invalidateQueries({ queryKey: ['vehicles-summary'] })
    qc.invalidateQueries({ queryKey: ['daily-ledger'] })
    qc.invalidateQueries({ queryKey: ['dashboard-summary'] })
  }

  const createExpense = useMutation({
    mutationFn: (data) => expensesApi.create({ ...data, created_by: user?.id }),
    onSuccess: () => {
      invalidateExpenseRelated()
      toast.success(t('expense_added', lang))
      setShowForm(false)
    },
    onError: (e) => toast.error(e.message || 'Failed to add expense'),
  })

  const updateExpense = useMutation({
    mutationFn: ({ id, data }) => expensesApi.update(id, data),
    onSuccess: () => {
      invalidateExpenseRelated()
      toast.success('Expense updated')
      setEditingExp(null)
    },
    onError: (e) => toast.error(e.message || 'Failed to update expense'),
  })

  const deleteExpense = useMutation({
    mutationFn: (id) => expensesApi.delete(id),
    onSuccess: () => {
      invalidateExpenseRelated()
      toast.success('Expense deleted')
      setDeletingExp(null)
    },
    onError: (e) => toast.error(e.message || 'Failed to delete expense'),
  })

  const filtered = expenses.filter(e => {
    if (isIncomeMarkerExpense(e.description)) return false
    if (!search) return true
    const q = search.toLowerCase()
    return (
      e.description?.toLowerCase().includes(q) ||
      e.expense_categories?.name?.toLowerCase().includes(q) ||
      e.vehicles?.name?.toLowerCase().includes(q)
    )
  })

  const total = filtered.reduce((s, e) => s + Number(e.amount || 0), 0)

  if (isLoading) return <LoadingSpinner />

  return (
    <div className="min-w-0">
      <PageHeader
        title={t('expenses', lang)}
        description={lang === 'hi' ? 'सभी व्यावसायिक खर्च' : lang === 'hl' ? 'Sab business kharch' : 'Track all business expenses'}
        action={() => setShowForm(true)}
        actionLabel={t('add_expense', lang)}
        actionIcon={Plus}
      />

      <div className="p-4 bg-red-50 dark:bg-red-950/30 border border-red-200/60 dark:border-red-900/50 rounded-lg mb-4 flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-red-700 dark:text-red-400">
          {lang === 'hi' ? 'कुल खर्च (फ़िल्टर किया)' : lang === 'hl' ? 'Total Kharch (Filtered)' : 'Total Expenses (filtered)'}
        </span>
        <span className="text-2xl font-bold text-red-700 dark:text-red-400 tabular-nums">{formatCurrency(total)}</span>
      </div>

      {/* Date Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5 mb-3">
        {DATE_PRESETS.map(([key, label]) => (
          <Button
            key={key}
            type="button"
            size="sm"
            variant={datePreset === key ? 'default' : 'outline'}
            onClick={() => setDatePreset(key)}
            className="h-8 px-3 text-xs"
          >
            {label}
          </Button>
        ))}
        {datePreset === 'custom' && (
          <div className="flex flex-wrap items-center gap-1.5 ml-0 sm:ml-1">
            <Input type="date" aria-label="From date" value={customFrom} onChange={e => setCustomFrom(e.target.value)} className="h-8 w-36 text-xs" />
            <span className="text-xs text-muted-foreground">to</span>
            <Input type="date" aria-label="To date" value={customTo} onChange={e => setCustomTo(e.target.value)} className="h-8 w-36 text-xs" />
          </div>
        )}
      </div>

      {/* Search + Vehicle Filter */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <SearchInput value={search} onChange={setSearch} placeholder={t('search_expenses', lang)} className="flex-1" />
        <select
          className="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm sm:w-48"
          value={vehicleFilter}
          onChange={e => setVehicleFilter(e.target.value)}
        >
          <option value="">{lang === 'hi' ? 'सभी वाहन' : lang === 'hl' ? 'Sab Gaadiyan' : 'All Vehicles'}</option>
          {vehicles.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title={t('no_expenses', lang)}
          description={lang === 'hi' ? 'पहला खर्च जोड़ें' : lang === 'hl' ? 'Pehla kharch jodo' : 'Add your first expense'}
          action={() => setShowForm(true)}
          actionLabel={t('add_expense', lang)}
        />
      ) : (
        <div className="grid gap-3">
          {filtered.map(e => (
            <Card key={e.id}>
              <CardContent className="p-4 flex items-center justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-red-600 dark:text-red-400 tabular-nums">{formatCurrency(e.amount)}</span>
                    {e.expense_categories?.name && <Badge variant="outline">{e.expense_categories.name}</Badge>}
                    <Badge variant="outline" className="text-xs capitalize">{String(e.payment_mode || 'cash').replace('_', ' ')}</Badge>
                  </div>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {formatDate(e.expense_date)}{e.vehicles?.name ? ` · ${e.vehicles.name}` : ' · General'}
                  </p>
                  {e.description && <p className="text-sm mt-0.5">{e.description}</p>}
                </div>
                {(canEditFinancial || canDeleteFinancial) && (
                  <div className="flex items-center gap-1 shrink-0">
                    {canEditFinancial && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:text-primary"
                        onClick={() => setEditingExp(e)}
                        title="Edit expense"
                        aria-label="Edit expense"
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
                        onClick={() => setDeletingExp(e)}
                        title="Delete expense"
                        aria-label="Delete expense"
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

      {/* Add Expense Dialog */}
      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{t('add_expense', lang)}</DialogTitle></DialogHeader>
          <ExpenseForm
            onSave={d => createExpense.mutate(d)}
            onCancel={() => setShowForm(false)}
            loading={createExpense.isPending}
            vehicles={vehicles}
            categories={categories}
          />
        </DialogContent>
      </Dialog>

      {/* Edit Expense Dialog */}
      <Dialog open={Boolean(editingExp)} onOpenChange={v => !v && setEditingExp(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Edit Expense</DialogTitle></DialogHeader>
          {editingExp && (
            <ExpenseForm
              key={editingExp.id}
              initial={editingExp}
              onSave={d => updateExpense.mutate({ id: editingExp.id, data: d })}
              onCancel={() => setEditingExp(null)}
              loading={updateExpense.isPending}
              vehicles={vehicles}
              categories={categories}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deletingExp)}
        onOpenChange={v => !v && setDeletingExp(null)}
        title="Delete Expense?"
        description={
          deletingExp
            ? `Permanently delete ${formatCurrency(deletingExp.amount)} (${deletingExp.expense_categories?.name || 'Expense'}) on ${formatDate(deletingExp.expense_date)}? Dashboard and vehicle accounting will recalculate automatically.`
            : ''
        }
        confirmLabel="Delete"
        loading={deleteExpense.isPending}
        onConfirm={() => deletingExp && deleteExpense.mutate(deletingExp.id)}
      />
    </div>
  )
}
