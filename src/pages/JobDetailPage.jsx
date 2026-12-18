import React, { useState, useEffect } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { jobsApi, billingApi, vehiclesApi, driversApi, invalidateInvoiceRelatedQueries } from '@/lib/api'
import { formatDate, formatDepth, formatCurrency, todayLocalISO } from '@/lib/format'
import LoadingSpinner from '@/components/LoadingSpinner'
import ConfirmDialog from '@/components/ConfirmDialog'
import JobMeasurementsEditor, {
  createInitialMeasurements,
  validateMeasurements,
  buildMeasurementsPayload,
  isDepthRow,
} from '@/components/JobMeasurementsEditor'
import { calcMaterialItemCostProfit, summarizeMaterialCosts } from '@/lib/drilling'
import { JobStatusBadge, InvoiceStatusBadge, BillingStatusBadge } from '@/components/StatusBadge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import {
  ArrowLeft, Edit2, Truck, User, MapPin, Calendar,
  Ruler, Droplets, FileText, Package, Plus, CheckCircle2,
  AlertCircle, ChevronRight, Send, Wrench, Trash2
} from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

// Lifecycle status stages
const STATUS_STAGES = [
  { value: 'pending',           label: 'Pending',           desc: 'Borewell request registered, work not yet started.' },
  { value: 'vehicle_assigned',  label: 'Vehicle Assigned',  desc: 'Vehicle has been assigned to this borewell.' },
  { value: 'dispatched',        label: 'Dispatched',         desc: 'Vehicle has been sent to the drilling site.' },
  { value: 'in_progress',       label: 'In Progress',        desc: 'Drilling work has started.' },
  { value: 'completed',         label: 'Completed',          desc: 'Drilling work is finished.' },
  { value: 'invoice_generated', label: 'Invoice Generated',  desc: 'Invoice has been created and sent to customer.' },
  { value: 'partially_paid',    label: 'Partially Paid',     desc: 'Customer has made partial payment.' },
  { value: 'fully_paid',        label: 'Fully Paid',         desc: 'Customer has paid the full amount.' },
  { value: 'cancelled',         label: 'Cancelled',          desc: 'Job has been cancelled.' },
]

// ─── Vehicle Assignment Dialog ────────────────────────────────
function AssignVehicleDialog({ open, onClose, job, vehicles, drivers, onSave, loading }) {
  const { lang } = useLang()
  const [form, setForm] = useState({
    vehicle_id: job?.vehicle_id || '',
    driver_id:  job?.driver_id  || '',
  })
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const vehicleDrivers = drivers.filter(d => !form.vehicle_id || d.vehicle_id === form.vehicle_id)

  function handleSubmit(e) {
    e.preventDefault()
    if (!form.vehicle_id) { toast.error('Please select a vehicle'); return }
    onSave({ vehicle_id: form.vehicle_id, driver_id: form.driver_id || null, status: 'vehicle_assigned' })
  }

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle>{t('assign_vehicle', lang)}</DialogTitle></DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <Label>{t('vehicle', lang)} *</Label>
            <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.vehicle_id} onChange={e => set('vehicle_id', e.target.value)} required>
              <option value="">{t('select_vehicle', lang)}</option>
              {vehicles.map(v => <option key={v.id} value={v.id}>{v.name} ({v.reg_number})</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label>{t('driver', lang)} <span className="text-muted-foreground text-xs">({t('optional', lang)})</span></Label>
            <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.driver_id} onChange={e => set('driver_id', e.target.value)}>
              <option value="">{t('select_driver', lang)}</option>
              {vehicleDrivers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>{t('cancel', lang)}</Button>
            <Button type="submit" disabled={loading}>{loading ? t('saving', lang) : t('assign_vehicle', lang)}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ─── Drilling Details Modal (reuses shared JobMeasurementsEditor) ────────────
function DrillDetailsModal({ open, onClose, job, onSave, loading, markComplete }) {
  const { lang } = useLang()
  const [measurements, setMeasurements] = useState(() =>
    createInitialMeasurements(job, job?.job_date || null, { markComplete: Boolean(markComplete) })
  )

  useEffect(() => {
    if (open) {
      setMeasurements(
        createInitialMeasurements(job, job?.job_date || null, { markComplete: Boolean(markComplete) })
      )
    }
  }, [open, job, markComplete])

  function handleSave() {
    const errMsg = validateMeasurements(measurements, { requireDepth: Boolean(markComplete) })
    if (errMsg) { toast.error(errMsg); return }

    onSave({
      ...buildMeasurementsPayload(measurements, { includeNotes: true }),
      ...(markComplete ? { status: 'completed' } : {}),
    })
  }

  const rawTitle = markComplete ? t('complete_borewell_enter_details', lang) : t('update_drilling_details', lang)
  const modalTitle =
    rawTitle === 'complete_borewell_enter_details'
      ? 'Complete Borewell — Enter Measurements'
      : rawTitle === 'update_drilling_details'
        ? 'Update Drilling Measurements'
        : rawTitle

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="w-[96vw] max-w-[96vw] sm:max-w-4xl lg:max-w-5xl xl:max-w-6xl max-h-[90vh] px-0 flex flex-col">
        <DialogHeader>
          <DialogTitle>{modalTitle}</DialogTitle>
        </DialogHeader>

        {markComplete && (
          <div className="rounded-md bg-green-50 dark:bg-green-950/40 border border-green-200 dark:border-green-900 px-3 py-2 text-sm text-green-700 dark:text-green-300">
            Enter the final drilling measurements before marking as Completed.
          </div>
        )}

        <div className="flex-1 overflow-y-auto">
          <JobMeasurementsEditor
            value={measurements}
            onChange={setMeasurements}
            showNotes={true}
            requireDepth={Boolean(markComplete)}
            defaultTab="drilling"
          />
        </div>

        <DialogFooter className="mt-4 border-t pt-4">
          <Button type="button" variant="outline" onClick={onClose} disabled={loading}>Cancel</Button>
          <Button type="button" onClick={handleSave} disabled={loading} className={markComplete ? 'bg-green-600 hover:bg-green-700' : ''}>
            {loading ? 'Saving...' : markComplete ? '✓ Mark Completed' : 'Save Details'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Status Update Dialog ─────────────────────────────────────
function StatusDialog({ open, onClose, job, onSave, loading }) {
  const { lang } = useLang()
  const [newStatus, setNewStatus] = useState(job?.status || 'pending')
  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle>{t('update_job_status', lang)}</DialogTitle></DialogHeader>
        <div className="space-y-2 py-2">
          {STATUS_STAGES.map(s => (
            <button key={s.value} type="button" onClick={() => setNewStatus(s.value)}
              className={`w-full text-left px-4 py-3 rounded-lg border-2 transition-colors ${newStatus === s.value ? 'border-primary bg-primary/10' : 'border-transparent bg-muted/30 hover:bg-muted'}`}>
              <p className="font-medium text-sm">{s.label}</p>
              <p className="text-xs text-muted-foreground">{s.desc}</p>
            </button>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t('cancel', lang)}</Button>
          <Button onClick={() => onSave({ status: newStatus })} disabled={loading}>{t('update', lang)}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Main Page ─────────────────────────────────────────────────
export default function JobDetailPage() {
  const { lang } = useLang()
  const { profile } = useAuth()
  const isAdmin  = profile?.role === 'admin'
  const { id }   = useParams()
  const navigate = useNavigate()
  const qc       = useQueryClient()

  const [showAssignVehicle, setShowAssignVehicle]   = useState(false)
  const [showDrillDetails, setShowDrillDetails]     = useState(false)
  const [showMarkComplete, setShowMarkComplete]     = useState(false)
  const [showStatusDialog, setShowStatusDialog]     = useState(false)
  const [deletingInvoice, setDeletingInvoice]       = useState(null)

  const { data: job, isLoading } = useQuery({
    queryKey: ['job', id],
    queryFn: () => jobsApi.getById(id).then(r => r.data),
  })

  const { data: invoices = [] } = useQuery({
    queryKey: ['job-invoices', id],
    queryFn: () => billingApi.getByJob(id).then(r => r.data || []),
  })

  const { data: vehicles = [] } = useQuery({ queryKey: ['vehicles-list'], queryFn: () => vehiclesApi.getAll().then(r => r.data || []) })
  const { data: drivers  = [] } = useQuery({ queryKey: ['drivers-list'],  queryFn: () => driversApi.getAll().then(r => r.data || []) })

  const updateJob = useMutation({
    mutationFn: (data) => jobsApi.update(id, data),
    onSuccess: (res) => {
      invalidateInvoiceRelatedQueries(qc)
      if (res?.syncWarning) {
        toast.warning(res.syncWarning)
      } else if (res?.syncedInvoicesCount > 0) {
        toast.success(
          `Job & ${res.syncedInvoicesCount === 1 ? 'invoice' : `${res.syncedInvoicesCount} invoices`} updated across Accounting and Dashboard`
        )
      } else {
        toast.success('Job updated successfully')
      }
      setShowAssignVehicle(false)
      setShowDrillDetails(false)
      setShowMarkComplete(false)
      setShowStatusDialog(false)
    },
    onError: (e) => toast.error(e.message || 'Update failed'),
  })

  const deleteInvoice = useMutation({
    mutationFn: (inv) => billingApi.delete(inv.id),
    onSuccess: ({ data }, inv) => {
      invalidateInvoiceRelatedQueries(qc)
      const extras = []
      if (data?.deleted_payments_count > 0) extras.push(`${data.deleted_payments_count} linked payment(s) removed`)
      if (data?.restored_pipes_count > 0) extras.push(`${data.restored_pipes_count} pipe item(s) restored`)
      toast.success(`Invoice ${inv?.invoice_number || ''} deleted${extras.length ? ` · ${extras.join(', ')}` : ''}`)
      setDeletingInvoice(null)
    },
    onError: (e) => toast.error(e.message || 'Failed to delete invoice'),
  })

  if (isLoading) return <LoadingSpinner />
  if (!job) return <div className="text-center py-16 text-muted-foreground">Job not found</div>

  // Any status at or beyond "completed" in the lifecycle
  const BILLED_STATUSES = ['completed', 'invoice_generated', 'partially_paid', 'fully_paid']
  const isCompleted       = BILLED_STATUSES.includes(job.status)
  const isPending         = job.status === 'pending'
  const isVehicleAssigned = ['vehicle_assigned', 'dispatched', 'in_progress', ...BILLED_STATUSES].includes(job.status)
  const canDispatch       = job.status === 'vehicle_assigned'
  const canStart          = job.status === 'dispatched'
  const canComplete       = job.status === 'in_progress'

  // Show {t('create_invoice', lang)} when job is completed (any post-completion status) AND either:
  //   a) No invoice exists yet, OR
  //   b) All existing invoices are ₹0 (created before measurements were entered)
  const hasInvoice        = invoices.length > 0
  const hasRealInvoice    = invoices.some(inv => Number(inv.final_amount) > 0)
  const canCreateBill     = isCompleted && !hasRealInvoice
  const isRegenerate      = hasInvoice && !hasRealInvoice  // ₹0 invoice exists → show "Regenerate"

  // Status progress bar
  const statusOrder = ['pending', 'vehicle_assigned', 'dispatched', 'in_progress', 'completed', 'invoice_generated', 'fully_paid']
  const currentIdx  = statusOrder.indexOf(job.status) >= 0 ? statusOrder.indexOf(job.status) : (job.status === 'partially_paid' ? 5 : -1)

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3 flex-wrap">
        <Button variant="ghost" onClick={() => navigate(-1)} className="gap-2"><ArrowLeft className="h-4 w-4" />{t('back', lang)}</Button>
        <div className="flex-1" />
        <JobStatusBadge status={job.status} />
        <Button variant="outline" size="sm" onClick={() => setShowStatusDialog(true)}>
          <Edit2 className="h-4 w-4 mr-1" />Update Status
        </Button>
      </div>

      {/* Progress indicator */}
      {job.status !== 'cancelled' && (
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {statusOrder.map((s, i) => (
            <React.Fragment key={s}>
              <div className={`flex items-center gap-1 shrink-0 ${i <= currentIdx ? 'text-primary' : 'text-muted-foreground/40'}`}>
                <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${i < currentIdx ? 'bg-primary text-primary-foreground' : i === currentIdx ? 'bg-primary/20 text-primary border-2 border-primary' : 'bg-muted'}`}>
                  {i < currentIdx ? '✓' : i + 1}
                </div>
                <span className="text-xs whitespace-nowrap">{STATUS_STAGES.find(ss => ss.value === s)?.label}</span>
              </div>
              {i < statusOrder.length - 1 && <div className={`h-0.5 flex-1 min-w-4 ${i < currentIdx ? 'bg-primary' : 'bg-muted'}`} />}
            </React.Fragment>
          ))}
        </div>
      )}

      {/* Quick Actions Banner */}
      <div className="flex flex-wrap gap-2">
        {isPending && !job.vehicle_id && (
          <div className="w-full rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 flex items-center gap-3">
            <AlertCircle className="h-5 w-5 text-orange-500 shrink-0" />
            <p className="text-sm text-orange-700 flex-1">No vehicle assigned yet.</p>
            <Button size="sm" onClick={() => setShowAssignVehicle(true)} className="bg-orange-600 hover:bg-orange-700 shrink-0">Assign Vehicle</Button>
          </div>
        )}
        {canCreateBill && (
          <div className="w-full rounded-lg border border-green-200 bg-green-50 px-4 py-3 flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 text-green-500 shrink-0" />
            <p className="text-sm text-green-700 flex-1">
              {isRegenerate
                ? <><strong>Measurements updated!</strong> Generate the invoice with the updated depth &amp; rate.</>
                : <><strong>Drilling completed!</strong> Generate the invoice for this customer.</>
              }
            </p>
            <Button size="sm" asChild className="bg-green-600 hover:bg-green-700 shrink-0">
              <Link to={`/billing?job=${job.id}&customer=${job.customer_id}`}>
                <FileText className="h-4 w-4 mr-1" />{isRegenerate ? 'Generate Invoice' : 'Create Invoice'}
              </Link>
            </Button>
          </div>
        )}
      </div>

      {/* Main Info */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            Job {job.job_number}
            {hasInvoice
              ? <BillingStatusBadge hasinvoice={true} />
              : isCompleted && <BillingStatusBadge hasinvoice={false} />}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-muted-foreground shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Customer</p>
                <Link to={`/customers/${job.customer_id}`} className="font-semibold hover:text-primary">{job.customers?.name}</Link>
                <p className="text-sm text-muted-foreground">{job.customers?.mobile}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Truck className="h-4 w-4 text-muted-foreground shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Vehicle</p>
                {job.vehicles
                  ? <><Link to={`/vehicles/${job.vehicle_id}`} className="font-medium hover:text-primary">{job.vehicles.name}</Link><p className="text-sm text-muted-foreground">{job.vehicles.reg_number}</p></>
                  : <span className="text-sm text-orange-600 font-medium">Not Assigned</span>
                }
              </div>
            </div>
            {job.drivers && (
              <div className="flex items-center gap-2">
                <User className="h-4 w-4 text-muted-foreground shrink-0" />
                <div>
                  <p className="text-xs text-muted-foreground">Driver</p>
                  <p className="font-medium">{job.drivers.name}</p>
                  <p className="text-sm text-muted-foreground">{job.drivers.mobile}</p>
                </div>
              </div>
            )}
          </div>
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-muted-foreground shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Booking Date</p>
                <p className="font-medium">{formatDate(job.job_date)}</p>
              </div>
            </div>
            {(job.drilling_start_date || job.completion_date) && (
              <div className="grid grid-cols-2 gap-3 pl-6">
                {job.drilling_start_date && (
                  <div>
                    <p className="text-xs text-muted-foreground">Drilling Start Date</p>
                    <p className="text-sm font-medium">{formatDate(job.drilling_start_date)}</p>
                  </div>
                )}
                {job.completion_date && (
                  <div>
                    <p className="text-xs text-muted-foreground">Completion Date</p>
                    <p className="text-sm font-medium">{formatDate(job.completion_date)}</p>
                  </div>
                )}
              </div>
            )}
            {(job.location || job.village) && (
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-muted-foreground shrink-0" />
                <div>
                  <p className="text-xs text-muted-foreground">Site Location</p>
                  <p className="font-medium">{[job.location, job.village].filter(Boolean).join(', ')}</p>
                </div>
              </div>
            )}
            <div className="flex items-center gap-2">
              <Ruler className="h-4 w-4 text-muted-foreground shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Borewell Depth</p>
                <p className="text-xl font-bold text-blue-600">{job.total_depth_ft ? formatDepth(job.total_depth_ft) : 'Not recorded yet'}</p>
              </div>
            </div>
            {job.water_depth_ft > 0 && (
              <div className="flex items-center gap-2">
                <Droplets className="h-4 w-4 text-muted-foreground shrink-0" />
                <div>
                  <p className="text-xs text-muted-foreground">Water Found At</p>
                  <p className="font-medium">{formatDepth(job.water_depth_ft)}</p>
                </div>
              </div>
            )}
            {job.casing_depth_ft > 0 && (
              <div>
                <p className="text-xs text-muted-foreground">Casing Depth</p>
                <p className="font-medium">{formatDepth(job.casing_depth_ft)}</p>
              </div>
            )}
          </div>
        </CardContent>

        {/* Action Buttons */}
        <div className="px-6 pb-4 flex gap-2 flex-wrap border-t pt-3">
          {/* Vehicle assignment / change */}
          <Button variant="outline" size="sm" onClick={() => setShowAssignVehicle(true)}>
            <Truck className="h-4 w-4 mr-1" />{job.vehicle_id ? 'Change Vehicle' : 'Assign Vehicle'}
          </Button>

          {/* Dispatch */}
          {canDispatch && (
            <Button variant="outline" size="sm" onClick={() => updateJob.mutate({ status: 'dispatched' })} disabled={updateJob.isPending}>
              <Send className="h-4 w-4 mr-1" />Mark as Dispatched
            </Button>
          )}

          {/* Start drilling */}
          {canStart && (
            <Button variant="outline" size="sm" onClick={() => updateJob.mutate({ status: 'in_progress' })} disabled={updateJob.isPending}>
              <Wrench className="h-4 w-4 mr-1" />Mark In Progress
            </Button>
          )}

          {/* Update drilling measurements */}
          <Button variant="outline" size="sm" onClick={() => setShowDrillDetails(true)}>
            <Edit2 className="h-4 w-4 mr-1" />Update Measurements
          </Button>

          {/* Mark complete */}
          {canComplete && (
            <Button size="sm" onClick={() => setShowMarkComplete(true)} className="bg-green-600 hover:bg-green-700">
              <CheckCircle2 className="h-4 w-4 mr-1" />Mark as Completed
            </Button>
          )}

          {/* Create bill (also here as secondary) */}
          {canCreateBill && (
            <Button size="sm" asChild className={isRegenerate ? 'bg-blue-600 hover:bg-blue-700' : ''}>
              <Link to={`/billing?job=${job.id}&customer=${job.customer_id}`}>
                <FileText className="h-4 w-4 mr-1" />{isRegenerate ? 'Generate Invoice' : 'Create Invoice'}
              </Link>
            </Button>
          )}
        </div>
      </Card>

      {/* Materials & Margin Summary (Internal Job Details) */}
      {(() => {
        let parsedMats = []
        try { parsedMats = job.materials ? JSON.parse(job.materials) : [] } catch {}
        const activeMats = (Array.isArray(parsedMats) ? parsedMats : []).filter(
          it => !isDepthRow(it) && ((parseFloat(it?.qty) || 0) > 0 || (parseFloat(it?.rate) || 0) > 0)
        )
        if (activeMats.length === 0) return null
        const matSummary = summarizeMaterialCosts(activeMats)
        return (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Package className="h-4 w-4" />Materials &amp; Margin
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-2">
                {activeMats.map((it, i) => {
                  const matCalc = calcMaterialItemCostProfit(it)
                  const unitSuffix = it.unit ? `/${it.unit}` : ''
                  const isLoss = matCalc.hasCustomCost && Number(matCalc.marginPerUnit) < 0
                  return (
                    <div key={i} className="p-3 rounded-lg bg-muted/30 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <div className="min-w-0">
                          <span className="font-semibold">{it.name || 'Material'}</span>
                          <span className="text-muted-foreground ml-2 text-xs">
                            {matCalc.qty}{it.unit ? ` ${it.unit}` : ''} × {formatCurrency(matCalc.sellingRate)}{unitSuffix}
                          </span>
                        </div>
                        <span className="font-semibold tabular-nums shrink-0">{formatCurrency(matCalc.customerAmount)}</span>
                      </div>
                      {matCalc.hasCustomCost && (
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums pt-1 border-t border-border/40">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                            <span>My Cost Rate: <strong className="text-amber-600 dark:text-amber-400">{formatCurrency(matCalc.costRate)}{unitSuffix}</strong></span>
                            <span>·</span>
                            <span>Actual Cost: <strong className="text-amber-600 dark:text-amber-400">{formatCurrency(matCalc.actualCost)}</strong></span>
                            <span>·</span>
                            <span>
                              My Margin:{' '}
                              <strong className={isLoss ? 'text-red-500' : 'text-green-600 dark:text-green-400'}>
                                {formatCurrency(matCalc.marginPerUnit)}{unitSuffix}{isLoss ? ' (Loss)' : ''}
                              </strong>
                            </span>
                          </div>
                          <span className={Number(matCalc.totalMargin) >= 0 ? 'text-green-600 dark:text-green-400 font-semibold' : 'text-red-500 font-semibold'}>
                            Total Margin: {formatCurrency(matCalc.totalMargin)}{matCalc.marginPct !== null ? ` (${matCalc.marginPct}%)` : ''}
                          </span>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
              {matSummary.hasCustomCosts && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-md border border-amber-500/20 bg-amber-500/[0.05] p-3 text-xs tabular-nums">
                  <div>
                    <p className="text-muted-foreground">Material Selling</p>
                    <p className="font-semibold text-sm">{formatCurrency(matSummary.materialSellingAmt)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Actual Cost</p>
                    <p className="font-semibold text-sm text-amber-600 dark:text-amber-400">{formatCurrency(matSummary.actualMaterialCost)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Total Margin</p>
                    <p className={`font-bold text-sm ${matSummary.materialProfit >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                      {formatCurrency(matSummary.materialProfit)}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Margin %</p>
                    <p className={`font-bold text-sm ${(matSummary.marginPct ?? 0) >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                      {matSummary.marginPct !== null ? `${matSummary.marginPct}%` : '—'}
                    </p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )
      })()}

      {/* Pipe Usage */}
      {job.job_pipe_usage?.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><Package className="h-4 w-4" />Pipe Usage</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {job.job_pipe_usage.map(p => (
              <div key={p.id} className="flex items-center justify-between p-3 rounded-lg bg-muted/30">
                <div><p className="font-medium">{p.pipe_types?.name}</p><p className="text-sm text-muted-foreground">{p.pipe_types?.size}</p></div>
                <div className="text-right text-sm">
                  <p>Used: <span className="font-semibold">{p.quantity_used}</span></p>
                  <p className="text-muted-foreground">Returned: {p.quantity_returned}</p>
                  {p.quantity_damaged > 0 && <p className="text-red-600">Damaged: {p.quantity_damaged}</p>}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Invoice Section */}
      {hasInvoice && (
        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><FileText className="h-4 w-4" />Invoice</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {invoices.map(inv => (
              <div key={inv.id} className="flex items-center gap-2 rounded-lg bg-muted/30 hover:bg-muted/50 transition-colors pr-2">
                <Link to={`/billing/${inv.id}`} className="flex-1 flex items-center justify-between p-3 min-w-0">
                  <div>
                    <p className="font-semibold">{inv.invoice_number}</p>
                    <p className="text-sm text-muted-foreground">{formatDate(inv.invoice_date)}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold">{formatCurrency(inv.final_amount)}</p>
                    <InvoiceStatusBadge status={inv.status} />
                  </div>
                </Link>
                {isAdmin && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${inv.invoice_number}`}
                    title={`Delete ${inv.invoice_number}`}
                    className="h-8 w-8 shrink-0 text-muted-foreground hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                    onClick={() => setDeletingInvoice(inv)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Notes */}
      {job.notes && (
        <Card><CardContent className="p-4"><p className="text-sm font-medium text-muted-foreground mb-1">Notes</p><p className="text-sm">{job.notes}</p></CardContent></Card>
      )}

      {/* Dialogs */}
      <AssignVehicleDialog
        open={showAssignVehicle}
        onClose={() => setShowAssignVehicle(false)}
        job={job}
        vehicles={vehicles}
        drivers={drivers}
        onSave={(data) => updateJob.mutate(data)}
        loading={updateJob.isPending}
      />

      <DrillDetailsModal
        open={showDrillDetails}
        onClose={() => setShowDrillDetails(false)}
        job={job}
        onSave={(data) => updateJob.mutate(data)}
        loading={updateJob.isPending}
        markComplete={false}
      />

      <DrillDetailsModal
        open={showMarkComplete}
        onClose={() => setShowMarkComplete(false)}
        job={job}
        onSave={(data) => updateJob.mutate(data)}
        loading={updateJob.isPending}
        markComplete={true}
      />

      <StatusDialog
        open={showStatusDialog}
        onClose={() => setShowStatusDialog(false)}
        job={job}
        onSave={(data) => updateJob.mutate(data)}
        loading={updateJob.isPending}
      />

      <ConfirmDialog
        open={Boolean(deletingInvoice)}
        onOpenChange={(open) => { if (!open) setDeletingInvoice(null) }}
        title={`Delete ${deletingInvoice?.invoice_number || 'Invoice'}?`}
        description={`Permanently delete invoice ${deletingInvoice?.invoice_number || ''} (${formatCurrency(deletingInvoice?.final_amount || 0)}) from this Job, Billing, Customer Ledger, Vehicle Accounting, Dashboard, and Daily Ledger. Any linked payments will also be removed and deducted vehicle pipe stock restored.`}
        confirmLabel="Delete Invoice"
        variant="destructive"
        loading={deleteInvoice.isPending}
        onConfirm={() => deletingInvoice && deleteInvoice.mutate(deletingInvoice)}
      />
    </div>
  )
}
