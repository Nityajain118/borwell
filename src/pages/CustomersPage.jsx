import React, { useState, useMemo, useRef, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { customersApi, ledgerApi, billingApi, paymentsApi } from '@/lib/api'
import { buildLedger } from '@/lib/ledger'
import { buildLedgerMessage, whatsappShare } from '@/lib/whatsapp'
import { formatCurrency } from '@/lib/format'
import PageHeader from '@/components/PageHeader'
import SearchInput from '@/components/SearchInput'
import LoadingSpinner from '@/components/LoadingSpinner'
import EmptyState from '@/components/EmptyState'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Users, Phone, MapPin, ChevronRight, Plus, Edit2, MessageCircle, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

// ─── Village Autocomplete Input ────────────────────────────
function VillageAutocomplete({ value, onChange, villages, lang }) {
  const [open, setOpen] = useState(false)
  const [inputVal, setInputVal] = useState(value || '')
  const ref = useRef(null)

  // Sync external value changes
  useEffect(() => { setInputVal(value || '') }, [value])

  // Close on outside click
  useEffect(() => {
    function handleClick(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  const filtered = useMemo(() => {
    if (!inputVal.trim()) return villages
    return villages.filter(v => v.toLowerCase().includes(inputVal.toLowerCase()))
  }, [inputVal, villages])

  function handleInput(e) {
    setInputVal(e.target.value)
    onChange(e.target.value)
    setOpen(true)
  }

  function handleSelect(v) {
    setInputVal(v)
    onChange(v)
    setOpen(false)
  }

  return (
    <div ref={ref} className="relative">
      <Input
        value={inputVal}
        onChange={handleInput}
        onFocus={() => setOpen(true)}
        placeholder={lang === 'hi' ? 'गाँव या क्षेत्र' : lang === 'hl' ? 'Gaon ya Area' : 'Village or area'}
        autoComplete="off"
      />
      {open && filtered.length > 0 && (
        <ul className="absolute z-50 w-full mt-1 bg-background border border-border rounded-md shadow-lg max-h-48 overflow-y-auto">
          {filtered.map(v => (
            <li
              key={v}
              onMouseDown={() => handleSelect(v)}
              className="px-3 py-2 text-sm cursor-pointer hover:bg-muted/50 capitalize"
            >
              {v}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ─── Customer Form ─────────────────────────────────────────
function CustomerForm({ customer, onSave, onCancel, loading, lang, villages }) {
  const [form, setForm] = useState({
    name:       customer?.name       || '',
    mobile:     customer?.mobile     || '',
    alt_mobile: customer?.alt_mobile || '',
    village:    customer?.village    || '',
    notes:      customer?.notes      || '',
  })

  function set(k, v) { setForm(f => ({ ...f, [k]: v })) }

  function handleSubmit(e) {
    e.preventDefault()
    if (!form.name.trim() || !form.mobile.trim()) {
      toast.error(t('mobile_required', lang))
      return
    }
    if (form.mobile.length < 10) {
      toast.error(t('invalid_mobile', lang))
      return
    }
    onSave(form)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1">
          <Label>{t('customer_name', lang)} *</Label>
          <Input value={form.name} onChange={e => set('name', e.target.value)} placeholder={lang === 'hi' ? 'पूरा नाम' : lang === 'hl' ? 'Poora Naam' : 'Full name'} required />
        </div>
        <div className="space-y-1">
          <Label>{t('mobile_number', lang)} *</Label>
          <Input value={form.mobile} onChange={e => set('mobile', e.target.value)} placeholder="10-digit mobile" maxLength={10} required />
        </div>
        <div className="space-y-1">
          <Label>{t('alt_mobile', lang)}</Label>
          <Input value={form.alt_mobile} onChange={e => set('alt_mobile', e.target.value)} placeholder={t('optional', lang)} maxLength={10} />
        </div>
        <div className="space-y-1">
          <Label>{t('village_area', lang)}</Label>
          <VillageAutocomplete
            value={form.village}
            onChange={v => set('village', v)}
            villages={villages}
            lang={lang}
          />
        </div>
      </div>
      <div className="space-y-1">
        <Label>{t('notes', lang)}</Label>
        <Textarea value={form.notes} onChange={e => set('notes', e.target.value)} placeholder={lang === 'hi' ? 'अतिरिक्त नोट्स' : lang === 'hl' ? 'Extra notes' : 'Any additional notes'} rows={2} />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>{t('cancel', lang)}</Button>
        <Button type="submit" disabled={loading}>{loading ? (lang === 'hi' ? 'सेव हो रहा है...' : lang === 'hl' ? 'Save ho raha hai...' : 'Saving...') : customer ? t('edit_customer', lang) : t('add_customer', lang)}</Button>
      </DialogFooter>
    </form>
  )
}

// ─── Main Page ─────────────────────────────────────────────
export default function CustomersPage() {
  const qc = useQueryClient()
  const { lang } = useLang()
  const [search, setSearch]           = useState('')
  const [villageFilter, setVillageFilter] = useState('all')
  const [showForm, setShowForm]       = useState(false)
  const [editingCustomer, setEditingCustomer] = useState(null)
  // Per-row WhatsApp loading state
  const [waLoading, setWaLoading]     = useState(null) // customer id

  const { data: customers = [], isLoading } = useQuery({
    queryKey: ['customers-summary'],
    queryFn: () => customersApi.getSummary().then(r => r.data || []),
  })

  const createMutation = useMutation({
    mutationFn: (data) => customersApi.create(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['customers-summary'] })
      qc.invalidateQueries({ queryKey: ['customers-list'] })
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] })
      toast.success(t('customer_saved', lang))
      setShowForm(false)
    },
    onError: (e) => toast.error(e.message || 'Failed to add customer'),
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => customersApi.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['customers-summary'] })
      qc.invalidateQueries({ queryKey: ['customers-list'] })
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] })
      toast.success(t('updated_success', lang))
      setShowForm(false)
      setEditingCustomer(null)
    },
    onError: (e) => toast.error(e.message || 'Failed to update customer'),
  })

  // Collect unique villages for filter + autocomplete
  const villages = useMemo(() => {
    const vs = [...new Set(customers.map(c => c.village).filter(Boolean))].sort()
    return vs
  }, [customers])

  const filtered = useMemo(() => customers.filter(c => {
    const matchSearch =
      c.name?.toLowerCase().includes(search.toLowerCase()) ||
      c.mobile?.includes(search) ||
      c.village?.toLowerCase().includes(search.toLowerCase())
    const matchVillage = villageFilter === 'all' || c.village === villageFilter
    return matchSearch && matchVillage
  }), [customers, search, villageFilter])

  // Group by village when no search/filter active
  const grouped = useMemo(() => {
    if (search || villageFilter !== 'all') return null
    const groups = {}
    filtered.forEach(c => {
      const key = c.village || 'Other'
      if (!groups[key]) groups[key] = []
      groups[key].push(c)
    })
    return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b))
  }, [filtered, search, villageFilter])

  function handleSave(form) {
    if (editingCustomer) {
      updateMutation.mutate({ id: editingCustomer.id, data: form })
    } else {
      createMutation.mutate(form)
    }
  }

  function openEdit(c) { setEditingCustomer(c); setShowForm(true) }
  function openAdd()   { setEditingCustomer(null); setShowForm(true) }

  // WhatsApp from customer list — fetches ledger data inline
  async function handleWhatsApp(e, c) {
    e.preventDefault()
    e.stopPropagation()
    if (!c.mobile) {
      toast.error('No mobile number saved for this customer.')
      return
    }
    setWaLoading(c.id)
    try {
      // Fetch ledger data
      const { data, error } = await ledgerApi.getCustomerLedgerData(c.id)
      if (error || !data) throw new Error('Failed to load ledger data')
      const { summary } = buildLedger(data.invoices || [], data.payments || [])
      const message = buildLedgerMessage(c, summary, [], lang)
      const ok = whatsappShare(c.mobile, message, (errMsg) => toast.error(errMsg))
      if (ok) toast.success('Opening WhatsApp...')
    } catch (err) {
      toast.error(err.message || 'Failed to generate WhatsApp message')
    } finally {
      setWaLoading(null)
    }
  }

  const totalOutstanding = customers.reduce((s, c) => s + Number(c.outstanding || 0), 0)
  const totalBilled      = customers.reduce((s, c) => s + Number(c.total_billed  || 0), 0)

  if (isLoading) return <LoadingSpinner />

  function CustomerRow({ c }) {
    const isWaLoading = waLoading === c.id
    return (
      <Link
        to={`/customers/${c.id}`}
        className="block group min-w-0"
      >
        <div className="flex items-center gap-3 p-4 rounded-lg border bg-card hover:bg-muted/40 dark:hover:bg-muted/20 active:bg-muted/60 transition-colors cursor-pointer min-w-0">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <span className="font-semibold group-hover:text-primary transition-colors truncate max-w-full">{c.name}</span>
              {Number(c.outstanding) > 0 && (
                <Badge variant="destructive" className="text-xs shrink-0">{formatCurrency(c.outstanding)} due</Badge>
              )}
            </div>
            <div className="flex items-center gap-x-4 gap-y-1 mt-1 flex-wrap">
              <span className="flex items-center gap-1 text-sm text-muted-foreground"><Phone className="h-3 w-3 shrink-0" />{c.mobile}</span>
              {c.village && <span className="flex items-center gap-1 text-sm text-muted-foreground break-words"><MapPin className="h-3 w-3 shrink-0" />{c.village}</span>}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-1 text-xs text-muted-foreground">
              <span>Jobs: {c.total_jobs || c.job_count || 0}</span>
              <span>Billed: {formatCurrency(c.total_billed)}</span>
              <span>Paid: {formatCurrency(c.total_paid)}</span>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {/* WhatsApp button */}
            <Button
              variant="ghost"
              size="icon"
              onClick={e => handleWhatsApp(e, c)}
              disabled={isWaLoading}
              className="h-8 w-8 text-green-600 hover:text-green-700 hover:bg-green-50 dark:hover:bg-green-950/30"
              title="Send WhatsApp"
            >
              {isWaLoading
                ? <Loader2 className="h-4 w-4 animate-spin" />
                : <MessageCircle className="h-4 w-4" />}
            </Button>
            {/* Edit button */}
            <Button
              variant="ghost"
              size="icon"
              onClick={e => { e.preventDefault(); e.stopPropagation(); openEdit(c) }}
              className="h-8 w-8"
              title="Edit customer"
            >
              <Edit2 className="h-4 w-4" />
            </Button>
            <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-primary transition-colors" />
          </div>
        </div>
      </Link>
    )
  }

  return (
    <div>
      <PageHeader
        title={t('customers', lang)}
        description={`${customers.length} ${lang === 'hi' ? 'कुल ग्राहक' : lang === 'hl' ? 'total grahak' : 'total customers'}`}
        action={openAdd}
        actionLabel={t('add_customer', lang)}
        actionIcon={Plus}
      />

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-6">
        <Card><CardContent className="p-4"><p className="text-sm text-muted-foreground">{t('total_customers', lang)}</p><p className="text-2xl font-bold">{customers.length}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-sm text-muted-foreground">{t('total_billed', lang)}</p><p className="text-2xl font-bold text-blue-600">{formatCurrency(totalBilled)}</p></CardContent></Card>
        <Card className="col-span-2 md:col-span-1"><CardContent className="p-4"><p className="text-sm text-muted-foreground">{t('outstanding', lang)}</p><p className="text-2xl font-bold text-red-600">{formatCurrency(totalOutstanding)}</p></CardContent></Card>
      </div>

      {/* Search + Village filter */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <SearchInput value={search} onChange={setSearch} placeholder={t('search_customers', lang)} className="flex-1" />
        {villages.length > 0 && (
          <select
            className="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm sm:w-48"
            value={villageFilter}
            onChange={e => setVillageFilter(e.target.value)}
          >
            <option value="all">{lang === 'hi' ? 'सभी गाँव' : lang === 'hl' ? 'Sab Gaon' : 'All Villages'}</option>
            {villages.map(v => <option key={v} value={v}>{v}</option>)}
          </select>
        )}
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={Users} title={t('no_customers', lang)} description={t('get_started', lang)} action={openAdd} actionLabel={t('add_customer', lang)} />
      ) : grouped ? (
        // Village-grouped view
        <div className="space-y-6">
          {grouped.map(([village, group]) => (
            <div key={village}>
              <div className="flex items-center gap-2 mb-2">
                <MapPin className="h-4 w-4 text-muted-foreground" />
                <h3 className="font-semibold text-sm text-muted-foreground uppercase tracking-wide">{village}</h3>
                <span className="text-xs text-muted-foreground">({group.length})</span>
              </div>
              <div className="grid gap-2">
                {group.map(c => <CustomerRow key={c.id} c={c} />)}
              </div>
            </div>
          ))}
        </div>
      ) : (
        // Flat list when searching/filtering
        <div className="grid gap-3">
          {filtered.map(c => <CustomerRow key={c.id} c={c} />)}
        </div>
      )}

      <Dialog open={showForm} onOpenChange={v => { setShowForm(v); if (!v) setEditingCustomer(null) }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingCustomer ? t('edit_customer', lang) : t('add_customer', lang)}</DialogTitle>
          </DialogHeader>
          <CustomerForm
            customer={editingCustomer}
            onSave={handleSave}
            onCancel={() => { setShowForm(false); setEditingCustomer(null) }}
            loading={createMutation.isPending || updateMutation.isPending}
            lang={lang}
            villages={villages}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}
