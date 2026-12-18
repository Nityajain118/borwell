import React, { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { jobsApi, customersApi, vehiclesApi, driversApi, villagesApi } from '@/lib/api'
import { dedupeVillages, resolveCanonicalVillage } from '@/lib/villages'
import { formatDate, formatDepth, formatCurrency, todayLocalISO } from '@/lib/format'
import VillageAutocomplete from '@/components/VillageAutocomplete'
import JobMeasurementsEditor, {
  createInitialMeasurements,
  computeMeasurementTotals,
  hasAnyMeasurementInput,
  validateMeasurements,
  buildMeasurementsPayload,
} from '@/components/JobMeasurementsEditor'
import PageHeader from '@/components/PageHeader'
import SearchInput from '@/components/SearchInput'
import LoadingSpinner from '@/components/LoadingSpinner'
import EmptyState from '@/components/EmptyState'
import { JobStatusBadge, BillingStatusBadge, InvoiceStatusBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Wrench, Plus, ChevronRight, MapPin, Calendar, Truck, User, AlertCircle, Ruler } from 'lucide-react'
import { toast } from 'sonner'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

const STATUS_OPTIONS = [
  { value: 'all',               label: 'All Status'        },
  { value: 'pending',           label: 'Pending'           },
  { value: 'vehicle_assigned',  label: 'Vehicle Assigned'  },
  { value: 'dispatched',        label: 'Dispatched'        },
  { value: 'in_progress',       label: 'In Progress'       },
  { value: 'completed',         label: 'Completed'         },
  { value: 'invoice_generated', label: 'Invoice Generated' },
  { value: 'partially_paid',    label: 'Partially Paid'    },
  { value: 'fully_paid',        label: 'Fully Paid'        },
  { value: 'cancelled',         label: 'Cancelled'         },
]

const COMPLETED_STATUSES = ['completed', 'invoice_generated', 'partially_paid', 'fully_paid']

// ─── Add New Borewell Form ────────────────────────────────────
function AddBoewellForm({ onSave, onCancel, loading, customers, vehicles, drivers, villages = [], villagesLoading = false }) {
  const today = todayLocalISO()

  const [form, setForm] = useState({
    // Customer selection
    customer_id:    '',
    customer_name:  '',   // for new customer flow
    customer_mobile:'',
    customer_alt_mobile: '',
    customer_village:'',
    customer_notes: '',
    is_new_customer: false,

    // Job fields
    vehicle_id:     '',
    driver_id:      '',
    job_date:       today,
    location:       '',
    village:        '',
    status:         'pending',
    notes:          '',
  })

  const [measurements, setMeasurements] = useState(() => createInitialMeasurements(null, today))
  const [startDateTouched, setStartDateTouched] = useState(false)
  const [completionDateTouched, setCompletionDateTouched] = useState(false)

  const [customerSearch, setCustomerSearch] = useState('')
  const [showDropdown, setShowDropdown]     = useState(false)
  const [mobileExists, setMobileExists]     = useState(null) // existing customer if mobile matches

  const set = (k, v) => {
    setForm(f => ({ ...f, [k]: v }))
    if (k === 'job_date') {
      // Automatically sync Drilling Start Date & Completion Date to Booking Date
      // unless the user explicitly customized them — never overwrite with today's date.
      setMeasurements(m => ({
        ...m,
        ...(!startDateTouched ? { drillingStartDate: v } : {}),
        ...(!completionDateTouched ? { completionDate: v } : {}),
      }))
    }
  }

  function handleMeasurementsChange(next) {
    if (next.drillingStartDate !== measurements.drillingStartDate) {
      setStartDateTouched(true)
    }
    if (next.completionDate !== measurements.completionDate) {
      setCompletionDateTouched(true)
    }
    setMeasurements(next)
  }

  const showMeasurements = COMPLETED_STATUSES.includes(form.status)
  const { depth: measDepth, grandTotal: measTotal } = useMemo(
    () => computeMeasurementTotals(measurements),
    [measurements]
  )

  // Filter customers for dropdown
  const matchedCustomers = useMemo(() => {
    if (!customerSearch) return customers.slice(0, 8)
    const q = customerSearch.toLowerCase()
    return customers.filter(c =>
      c.name?.toLowerCase().includes(q) || c.mobile?.includes(q)
    ).slice(0, 8)
  }, [customers, customerSearch])

  function selectExistingCustomer(c) {
    setForm(f => ({
      ...f,
      customer_id:    c.id,
      customer_name:  c.name,
      customer_mobile: c.mobile,
      customer_village: c.village || '',
      is_new_customer: false,
    }))
    setCustomerSearch(c.name)
    setShowDropdown(false)
    setMobileExists(null)
  }

  function handleCustomerSearchChange(val) {
    setCustomerSearch(val)
    setShowDropdown(true)
    // If cleared, reset customer
    if (!val) {
      set('customer_id', '')
      set('is_new_customer', false)
      set('customer_name', '')
    }
  }

  function handleNewCustomer() {
    setForm(f => ({
      ...f,
      customer_id:     '',
      customer_name:   customerSearch,
      customer_mobile: '',
      customer_alt_mobile: '',
      customer_village: '',
      customer_notes:  '',
      is_new_customer: true,
    }))
    setShowDropdown(false)
  }

  function checkMobileDuplicate(mobile) {
    const found = customers.find(c => c.mobile === mobile)
    setMobileExists(found || null)
  }

  const vehicleDrivers = drivers.filter(d => !form.vehicle_id || d.vehicle_id === form.vehicle_id)

  async function handleSubmit(e) {
    e.preventDefault()

    // Validation
    if (!form.is_new_customer && !form.customer_id) {
      toast.error('Please select an existing customer or fill new customer details')
      return
    }
    if (form.is_new_customer) {
      if (!form.customer_name.trim()) { toast.error('Customer name is required'); return }
      if (!form.customer_mobile.trim() || form.customer_mobile.length < 10) { toast.error('Enter a valid 10-digit mobile number'); return }
      if (mobileExists) { toast.error('This mobile number already belongs to ' + mobileExists.name + '. Please select them from the list.'); return }
    }
    if (!form.job_date) { toast.error('Booking date is required'); return }

    let measurementFields = {
      total_depth_ft:      null,
      water_depth_ft:      null,
      casing_depth_ft:     null,
      drilling_start_date: null,
      completion_date:     null,
      drilling_rate_mode:  'single',
      drilling_rate:       null,
      drilling_amount:     null,
      rate_slabs:          null,
      materials:           null,
      discount:            0,
    }

    if (showMeasurements) {
      const mErr = validateMeasurements(measurements, { requireDepth: false })
      if (mErr) { toast.error(mErr); return }
      const effectiveStart      = measurements.drillingStartDate || form.job_date || null
      const effectiveCompletion = measurements.completionDate || form.job_date || null
      if (hasAnyMeasurementInput(measurements)) {
        measurementFields = buildMeasurementsPayload(
          {
            ...measurements,
            drillingStartDate: effectiveStart || '',
            completionDate:    effectiveCompletion || '',
          },
          { includeNotes: false }
        )
      } else {
        measurementFields.drilling_start_date = effectiveStart
        measurementFields.completion_date     = effectiveCompletion
      }
    }

    onSave({
      ...form,
      ...measurementFields,
      driver_id:  form.driver_id  || null,
      vehicle_id: form.vehicle_id || null,
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* ── Customer Selection ── */}
      <div className="rounded-lg border p-4 space-y-3 bg-muted/20">
        <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">Customer</p>
        <div className="relative">
          <Label>Customer Name *</Label>
          <Input
            value={customerSearch}
            onChange={e => handleCustomerSearchChange(e.target.value)}
            onFocus={() => setShowDropdown(true)}
            onBlur={() => setTimeout(() => setShowDropdown(false), 200)}
            placeholder="Search by name or mobile, or type a new customer name"
            autoComplete="off"
          />
          {showDropdown && customerSearch.length > 0 && (
            <div className="absolute z-50 w-full mt-1 bg-background border rounded-md shadow-lg max-h-56 overflow-y-auto">
              {matchedCustomers.length > 0 && matchedCustomers.map(c => (
                <button
                  key={c.id}
                  type="button"
                  className="w-full text-left px-3 py-2.5 hover:bg-muted/60 flex items-start gap-2"
                  onMouseDown={() => selectExistingCustomer(c)}
                >
                  <div>
                    <p className="font-medium text-sm">{c.name}</p>
                    <p className="text-xs text-muted-foreground">{c.mobile}{c.village ? ` · ${c.village}` : ''}</p>
                  </div>
                </button>
              ))}
              <button
                type="button"
                className="w-full text-left px-3 py-2.5 hover:bg-blue-50 border-t flex items-center gap-2 text-blue-600 font-medium text-sm"
                onMouseDown={handleNewCustomer}
              >
                <Plus className="h-4 w-4" />Register "{customerSearch}" as new customer
              </button>
            </div>
          )}
        </div>

        {/* Selected existing customer */}
        {form.customer_id && !form.is_new_customer && (
          <div className="rounded-md bg-green-50 border border-green-200 px-3 py-2 text-sm text-green-700 flex items-center gap-2">
            <User className="h-4 w-4 shrink-0" />
            <span><strong>{form.customer_name}</strong> · {form.customer_mobile}{form.customer_village ? ` · ${form.customer_village}` : ''}</span>
          </div>
        )}

        {/* New customer fields */}
        {form.is_new_customer && (
          <div className="space-y-3 mt-2">
            <div className="rounded-md bg-blue-50 border border-blue-200 px-3 py-2 text-xs text-blue-700 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              New customer will be automatically registered in the Customer section.
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Mobile Number *</Label>
                <Input
                  value={form.customer_mobile}
                  onChange={e => { set('customer_mobile', e.target.value); checkMobileDuplicate(e.target.value) }}
                  placeholder="10-digit mobile"
                  maxLength={10}
                />
                {mobileExists && (
                  <p className="text-xs text-red-600">⚠ Already registered as <strong>{mobileExists.name}</strong>.
                    <button type="button" className="ml-1 underline" onClick={() => selectExistingCustomer(mobileExists)}>Select them?</button>
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Alternative Mobile</Label>
                <Input value={form.customer_alt_mobile} onChange={e => set('customer_alt_mobile', e.target.value)} placeholder="Optional" maxLength={10} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Village / Area</Label>
                <VillageAutocomplete
                  value={form.customer_village}
                  onChange={v => set('customer_village', v)}
                  villages={villages}
                  isLoading={villagesLoading}
                  placeholder="Village or area"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Notes</Label>
                <Input value={form.customer_notes} onChange={e => set('customer_notes', e.target.value)} placeholder="Any notes" />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── Job Details ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1">
          <Label>Booking Date *</Label>
          <Input type="date" value={form.job_date} onChange={e => set('job_date', e.target.value)} required />
        </div>
        <div className="space-y-1">
          <Label>Job Status</Label>
          <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.status} onChange={e => set('status', e.target.value)}>
            {STATUS_OPTIONS.filter(s => s.value !== 'all').map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label>Location / Site Name</Label>
          <Input value={form.location} onChange={e => set('location', e.target.value)} placeholder="Site name or description" />
        </div>
        <div className="space-y-1">
          <Label>Site Village</Label>
          <VillageAutocomplete
            value={form.village}
            onChange={v => set('village', v)}
            villages={villages}
            isLoading={villagesLoading}
            placeholder="Village where drilling will happen"
          />
        </div>
        <div className="space-y-1">
          <Label>Vehicle <span className="text-muted-foreground text-xs">(Optional — assign later)</span></Label>
          <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.vehicle_id} onChange={e => set('vehicle_id', e.target.value)}>
            <option value="">— Assign vehicle later —</option>
            {vehicles.map(v => <option key={v.id} value={v.id}>{v.name} ({v.reg_number})</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label>Driver <span className="text-muted-foreground text-xs">(Optional)</span></Label>
          <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.driver_id} onChange={e => set('driver_id', e.target.value)}>
            <option value="">— Select driver later —</option>
            {vehicleDrivers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </div>
      </div>

      {/* ── Drilling Measurements (Quick Entry when Job Status is Completed) ── */}
      {showMeasurements && (
        <div className="rounded-lg border border-green-500/30 bg-green-500/[0.03] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Ruler className="h-4 w-4 text-green-600 dark:text-green-400" />
              <div>
                <p className="text-sm font-semibold leading-tight">Drilling Measurements &amp; Charges</p>
                <p className="text-xs text-muted-foreground">Enter depth, rate, and materials now so this job is immediately ready for billing.</p>
              </div>
            </div>
            {(measDepth > 0 || measTotal > 0) && (
              <div className="flex items-center gap-2 text-xs font-semibold">
                {measDepth > 0 && (
                  <span className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400">
                    {measDepth} ft
                  </span>
                )}
                {measTotal > 0 && (
                  <span className="px-2 py-0.5 rounded bg-green-500/10 text-green-600 dark:text-green-400">
                    {formatCurrency(measTotal)}
                  </span>
                )}
              </div>
            )}
          </div>
          <JobMeasurementsEditor
            value={measurements}
            onChange={handleMeasurementsChange}
            showNotes={false}
            requireDepth={false}
            defaultTab="rates"
          />
        </div>
      )}

      <div className="space-y-1">
        <Label>Notes</Label>
        <Textarea value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Additional notes about the borewell booking" rows={2} />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>Cancel</Button>
        <Button type="submit" disabled={loading}>{loading ? 'Saving...' : 'Add Borewell'}</Button>
      </DialogFooter>
    </form>
  )
}

// ─── Main Page ────────────────────────────────────────────────
export default function JobsPage() {
  const qc = useQueryClient()
  const { lang } = useLang()
  const [search, setSearch]           = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [showForm, setShowForm]       = useState(false)

  const { data: jobs = [], isLoading } = useQuery({
    queryKey: ['jobs', statusFilter],
    queryFn: () => jobsApi.getAll(statusFilter !== 'all' ? { status: statusFilter } : {}).then(r => r.data || []),
  })

  const { data: customers = [] } = useQuery({ queryKey: ['customers-list'], queryFn: () => customersApi.getAll().then(r => r.data || []) })
  const { data: vehicles  = [] } = useQuery({ queryKey: ['vehicles-list'],  queryFn: () => vehiclesApi.getAll().then(r => r.data || []) })
  const { data: drivers   = [] } = useQuery({ queryKey: ['drivers-list'],   queryFn: () => driversApi.getAll().then(r => r.data || []) })
  const { data: fetchedVillages = [], isLoading: villagesLoading } = useQuery({
    queryKey: ['villages-list'],
    queryFn: () => villagesApi.getAll().then(r => r.data || []),
    staleTime: 60_000,
  })

  // Canonical, case-insensitive deduplicated list of registered villages
  const registeredVillages = useMemo(
    () => dedupeVillages(fetchedVillages, customers, jobs),
    [fetchedVillages, customers, jobs]
  )

  const createJob = useMutation({
    mutationFn: async (data) => {
      const canonicalCustomerVillage = data.is_new_customer
        ? resolveCanonicalVillage(data.customer_village, registeredVillages).name
        : ''
      const canonicalSiteVillage = resolveCanonicalVillage(data.village, registeredVillages).name

      let customerId = data.customer_id
      // If new customer, create them first
      if (data.is_new_customer) {
        const res = await customersApi.create({
          name:       data.customer_name,
          mobile:     data.customer_mobile,
          alt_mobile: data.customer_alt_mobile,
          village:    canonicalCustomerVillage || null,
          notes:      data.customer_notes,
        })
        if (res.error) throw new Error(res.error.message)
        customerId = res.data.id
      }
      // Create the job (including optional completion measurements when status is Completed)
      const jobRes = await jobsApi.create({
        customer_id:         customerId,
        vehicle_id:          data.vehicle_id  || null,
        driver_id:           data.driver_id   || null,
        job_date:            data.job_date,
        location:            data.location,
        village:             canonicalSiteVillage || null,
        status:              data.status || 'pending',
        notes:               data.notes,
        total_depth_ft:      data.total_depth_ft      ?? null,
        water_depth_ft:      data.water_depth_ft      ?? null,
        casing_depth_ft:     data.casing_depth_ft     ?? null,
        drilling_start_date: data.drilling_start_date ?? null,
        completion_date:     data.completion_date     ?? null,
        drilling_rate_mode:  data.drilling_rate_mode  || 'single',
        drilling_rate:       data.drilling_rate       ?? null,
        drilling_amount:     data.drilling_amount     ?? null,
        rate_slabs:          data.rate_slabs          ?? null,
        materials:           data.materials           ?? null,
        discount:            data.discount            ?? 0,
      })

      // Auto-register any newly entered village(s) into the villages master table (deduped, non-blocking)
      const villagesToRegister = dedupeVillages([canonicalCustomerVillage, canonicalSiteVillage])
      if (villagesToRegister.length > 0) {
        await Promise.allSettled(
          villagesToRegister.map(v => villagesApi.ensureRegistered(v, registeredVillages))
        )
      }

      return jobRes
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['jobs'] })
      qc.invalidateQueries({ queryKey: ['jobs-all'] })
      qc.invalidateQueries({ queryKey: ['vehicle-jobs'] })
      qc.invalidateQueries({ queryKey: ['vehicle-summary'] })
      qc.invalidateQueries({ queryKey: ['vehicles-summary'] })
      qc.invalidateQueries({ queryKey: ['customers-summary'] })
      qc.invalidateQueries({ queryKey: ['customers-list'] })
      qc.invalidateQueries({ queryKey: ['villages-list'] })
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] })
      qc.invalidateQueries({ queryKey: ['dashboard-recent-jobs'] })
      toast.success(lang === 'hi' ? 'बोरवेल बुकिंग बन गई' : lang === 'hl' ? 'Borewell booking ban gayi' : 'Borewell booking created successfully')
      setShowForm(false)
    },
    onError: (e) => toast.error(e.message || 'Failed to create borewell booking'),
  })

  const filtered = useMemo(() => jobs.filter(j =>
    j.customers?.name?.toLowerCase().includes(search.toLowerCase()) ||
    j.customers?.mobile?.includes(search) ||
    j.job_number?.toLowerCase().includes(search.toLowerCase()) ||
    j.village?.toLowerCase().includes(search.toLowerCase()) ||
    j.vehicles?.name?.toLowerCase().includes(search.toLowerCase())
  ), [jobs, search])

  if (isLoading) return <LoadingSpinner />

  return (
    <div>
      <PageHeader title={t('borewell_jobs', lang)} description={`${jobs.length} ${lang === 'hi' ? 'कार्य' : lang === 'hl' ? 'kaam' : 'jobs'}`} action={() => setShowForm(true)} actionLabel={t('add_borewell', lang)} actionIcon={Plus} />

      <div className="flex flex-col sm:flex-row gap-3 mb-6">
        <SearchInput value={search} onChange={setSearch} placeholder={t('search_jobs', lang)} className="flex-1" />
        <select className="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm sm:w-52" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          {STATUS_OPTIONS.map(s => <option key={s.value} value={s.value}>{s.value === 'all' ? t('all_status', lang) : t(s.value, lang)}</option>)}
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={Wrench} title={t('no_jobs', lang)} description={lang === 'hi' ? 'पहली बोरवेल बुकिंग बनाएँ' : lang === 'hl' ? 'Pehli borewell booking banao' : 'Create the first borewell booking'} action={() => setShowForm(true)} actionLabel={t('add_borewell', lang)} />
      ) : (
        <div className="grid gap-3">
          {filtered.map(job => {
            const hasInvoice = job.invoice_count > 0 || job.has_invoice
            return (
              <Link key={job.id} to={`/jobs/${job.id}`}>
                <Card className="hover:shadow-md transition-shadow cursor-pointer">
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm">{job.job_number}</span>
                          <JobStatusBadge status={job.status} />
                          {hasInvoice
                            ? <BillingStatusBadge hasinvoice={true} />
                            : job.status === 'completed' && <BillingStatusBadge hasinvoice={false} />}
                        </div>
                        <p className="font-medium mt-1">{job.customers?.name}</p>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
                          <span className="text-sm text-muted-foreground flex items-center gap-1"><Calendar className="h-3 w-3" />{formatDate(job.job_date)}</span>
                          {job.village && <span className="text-sm text-muted-foreground flex items-center gap-1"><MapPin className="h-3 w-3" />{job.village}</span>}
                          {job.vehicles
                            ? <span className="text-sm text-muted-foreground flex items-center gap-1"><Truck className="h-3 w-3" />{job.vehicles.name}</span>
                            : <span className="text-xs text-orange-500 flex items-center gap-1"><Truck className="h-3 w-3" />{lang === 'hi' ? 'वाहन नहीं सौंपा' : lang === 'hl' ? 'Gaadi Assign Nahi' : 'No Vehicle Assigned'}</span>
                          }
                          {job.total_depth_ft ? <span className="text-sm font-medium text-blue-600">⬇ {formatDepth(job.total_depth_ft)}</span> : null}
                        </div>
                      </div>
                      <ChevronRight className="h-5 w-5 text-muted-foreground shrink-0 mt-1" />
                    </div>
                  </CardContent>
                </Card>
              </Link>
            )
          })}
        </div>
      )}

      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="w-[96vw] max-w-[96vw] sm:max-w-4xl lg:max-w-5xl xl:max-w-6xl max-h-[90vh] px-0">
          <DialogHeader><DialogTitle>{t('add_borewell', lang)}</DialogTitle></DialogHeader>
          <AddBoewellForm
            onSave={d => createJob.mutate(d)}
            onCancel={() => setShowForm(false)}
            loading={createJob.isPending}
            customers={customers}
            vehicles={vehicles}
            drivers={drivers}
            villages={registeredVillages}
            villagesLoading={villagesLoading && registeredVillages.length === 0}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}
