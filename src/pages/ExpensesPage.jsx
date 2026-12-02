import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { expensesApi, vehiclesApi, isIncomeMarkerExpense } from '@/lib/api'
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
import { Receipt, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

function ExpenseForm({ onSave, onCancel, loading, vehicles, categories }) {
  const [form, setForm] = useState({
    vehicle_id: '', category_id: '',
    expense_date: todayLocalISO(),
    amount: '', description: '', payment_mode: 'cash',
  })
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const handleSubmit = (e) => {
    e.preventDefault()
    if (!form.amount || parseFloat(form.amount) <= 0) { toast.error('Amount required'); return }
    onSave({ ...form, amount: parseFloat(form.amount), vehicle_id: form.vehicle_id || null, category_id: form.category_id || null })
  }
  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1">
          <Label>Vehicle (optional)</Label>
          <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.vehicle_id} onChange={e => set('vehicle_id', e.target.value)}>
            <option value="">General / No vehicle</option>
            {vehicles.map(v => <option key={v.id} value={v.id}>{v.name} ({v.reg_number})</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label>Category</Label>
          <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.category_id} onChange={e => set('category_id', e.target.value)}>
            <option value="">Select category</option>
            {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="space-y-1"><Label>Date *</Label><Input type="date" value={form.expense_date} onChange={e => set('expense_date', e.target.value)} required /></div>
        <div className="space-y-1"><Label>Amount (₹) *</Label><Input type="number" step="0.01" value={form.amount} onChange={e => set('amount', e.target.value)} placeholder="Amount" required /></div>
        <div className="space-y-1">
          <Label>Payment Mode</Label>
          <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.payment_mode} onChange={e => set('payment_mode', e.target.value)}>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="bank_transfer">Bank Transfer</option>
          </select>
        </div>
        <div className="space-y-1"><Label>Description</Label><Input value={form.description} onChange={e => set('description', e.target.value)} placeholder="What was this expense for?" /></div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>Cancel</Button>
        <Button type="submit" disabled={loading}>{loading ? 'Saving...' : 'Add Expense'}</Button>
      </DialogFooter>
    </form>
  )
}

export default function ExpensesPage() {
  const qc = useQueryClient()
  const { user } = useAuth()
  const { lang } = useLang()
  const [showForm, setShowForm] = useState(false)
  const [search, setSearch] = useState('')
  const [vehicleFilter, setVehicleFilter] = useState('')

  const { data: expenses = [], isLoading } = useQuery({
    queryKey: ['expenses', vehicleFilter],
    queryFn: () => expensesApi.getAll(vehicleFilter ? { vehicle_id: vehicleFilter } : {}).then(r => r.data || []),
  })
  const { data: vehicles = [] } = useQuery({ queryKey: ['vehicles-list'], queryFn: () => vehiclesApi.getAll().then(r => r.data || []) })
  const { data: categories = [] } = useQuery({ queryKey: ['expense-categories'], queryFn: () => expensesApi.getCategories().then(r => r.data || []) })

  const createExpense = useMutation({
    mutationFn: (data) => expensesApi.create({ ...data, created_by: user?.id }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['expenses'] }); qc.invalidateQueries({ queryKey: ['dashboard-summary'] }); toast.success(t('expense_added', lang)); setShowForm(false) },
    onError: (e) => toast.error(e.message || 'Failed to add expense'),
  })

  const filtered = expenses.filter(e =>
    !isIncomeMarkerExpense(e.description) && (
      e.description?.toLowerCase().includes(search.toLowerCase()) ||
      e.expense_categories?.name?.toLowerCase().includes(search.toLowerCase()) ||
      e.vehicles?.name?.toLowerCase().includes(search.toLowerCase())
    )
  )

  const total = filtered.reduce((s, e) => s + Number(e.amount || 0), 0)

  if (isLoading) return <LoadingSpinner />

  return (
    <div>
      <PageHeader title={t('expenses', lang)} description={lang === 'hi' ? 'सभी व्यावसायिक खर्च' : lang === 'hl' ? 'Sab business kharch' : 'Track all business expenses'} action={() => setShowForm(true)} actionLabel={t('add_expense', lang)} actionIcon={Plus} />

      <div className="p-4 bg-red-50 dark:bg-red-950/30 border border-red-200/60 dark:border-red-900/50 rounded-lg mb-6 flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-red-700 dark:text-red-400">{lang === 'hi' ? 'कुल खर्च (फ़िल्टर किया)' : lang === 'hl' ? 'Total Kharch (Filtered)' : 'Total Expenses (filtered)'}</span>
        <span className="text-2xl font-bold text-red-700 dark:text-red-400">{formatCurrency(total)}</span>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <SearchInput value={search} onChange={setSearch} placeholder={t('search_expenses', lang)} className="flex-1" />
        <select className="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm sm:w-48" value={vehicleFilter} onChange={e => setVehicleFilter(e.target.value)}>
          <option value="">{lang === 'hi' ? 'सभी वाहन' : lang === 'hl' ? 'Sab Gaadiyan' : 'All Vehicles'}</option>
          {vehicles.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={Receipt} title={t('no_expenses', lang)} description={lang === 'hi' ? 'पहला खर्च जोड़ें' : lang === 'hl' ? 'Pehla kharch jodo' : 'Add your first expense'} action={() => setShowForm(true)} actionLabel={t('add_expense', lang)} />
      ) : (
        <div className="grid gap-3">
          {filtered.map(e => (
            <Card key={e.id}>
              <CardContent className="p-4 flex items-center justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-red-600">{formatCurrency(e.amount)}</span>
                    {e.expense_categories?.name && <Badge variant="outline">{e.expense_categories.name}</Badge>}
                  </div>
                  <p className="text-sm text-muted-foreground">{formatDate(e.expense_date)}{e.vehicles?.name ? ` · ${e.vehicles.name}` : ' · General'}</p>
                  {e.description && <p className="text-sm">{e.description}</p>}
                </div>
                <Badge variant="outline">{e.payment_mode}</Badge>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{t('add_expense', lang)}</DialogTitle></DialogHeader>
          <ExpenseForm onSave={d => createExpense.mutate(d)} onCancel={() => setShowForm(false)} loading={createExpense.isPending} vehicles={vehicles} categories={categories} />
        </DialogContent>
      </Dialog>
    </div>
  )
}
