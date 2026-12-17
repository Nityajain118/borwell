import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { vehiclesApi, driversApi } from '@/lib/api'
import { formatCurrency, formatFeet } from '@/lib/format'
import PageHeader from '@/components/PageHeader'
import LoadingSpinner from '@/components/LoadingSpinner'
import EmptyState from '@/components/EmptyState'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Truck, Plus, Edit2, ChevronRight, User } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

function VehicleForm({ vehicle, onSave, onCancel, loading }) {
  const [form, setForm] = useState({
    reg_number: vehicle?.reg_number || '',
    name: vehicle?.name || '',
    make_model: vehicle?.make_model || '',
    year: vehicle?.year || '',
    notes: vehicle?.notes || '',
  })
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const handleSubmit = (e) => {
    e.preventDefault()
    if (!form.reg_number.trim() || !form.name.trim()) { toast.error('Registration number and name are required'); return }
    onSave({ ...form, year: form.year ? parseInt(form.year) : null })
  }
  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1"><Label>Registration Number *</Label><Input value={form.reg_number} onChange={e => set('reg_number', e.target.value)} placeholder="TN33 AB 1234" required /></div>
        <div className="space-y-1"><Label>Vehicle Name *</Label><Input value={form.name} onChange={e => set('name', e.target.value)} placeholder="Rig 1" required /></div>
        <div className="space-y-1"><Label>Make / Model</Label><Input value={form.make_model} onChange={e => set('make_model', e.target.value)} placeholder="Atlas Copco T45" /></div>
        <div className="space-y-1"><Label>Year</Label><Input type="number" value={form.year} onChange={e => set('year', e.target.value)} placeholder="2020" /></div>
      </div>
      <div className="space-y-1"><Label>Notes</Label><Textarea value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Any notes about this vehicle" rows={2} /></div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>Cancel</Button>
        <Button type="submit" disabled={loading}>{loading ? 'Saving...' : vehicle ? 'Update Vehicle' : 'Add Vehicle'}</Button>
      </DialogFooter>
    </form>
  )
}

function DriverForm({ driver, vehicles, onSave, onCancel, loading }) {
  const [form, setForm] = useState({
    name: driver?.name || '',
    mobile: driver?.mobile || '',
    license_no: driver?.license_no || '',
    vehicle_id: driver?.vehicle_id || '',
  })
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const handleSubmit = (e) => {
    e.preventDefault()
    if (!form.name.trim() || !form.mobile.trim()) { toast.error('Name and mobile required'); return }
    onSave({ ...form, vehicle_id: form.vehicle_id || null })
  }
  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1"><Label>Driver Name *</Label><Input value={form.name} onChange={e => set('name', e.target.value)} placeholder="Driver name" required /></div>
        <div className="space-y-1"><Label>Mobile *</Label><Input value={form.mobile} onChange={e => set('mobile', e.target.value)} placeholder="10-digit mobile" required /></div>
        <div className="space-y-1"><Label>License Number</Label><Input value={form.license_no} onChange={e => set('license_no', e.target.value)} placeholder="DL number" /></div>
        <div className="space-y-1">
          <Label>Assigned Vehicle</Label>
          <select value={form.vehicle_id} onChange={e => set('vehicle_id', e.target.value)} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
            <option value="">None</option>
            {vehicles.map(v => <option key={v.id} value={v.id}>{v.name} ({v.reg_number})</option>)}
          </select>
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>Cancel</Button>
        <Button type="submit" disabled={loading}>{loading ? 'Saving...' : driver ? 'Update Driver' : 'Add Driver'}</Button>
      </DialogFooter>
    </form>
  )
}

export default function VehiclesPage() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { lang } = useLang()
  const [showVehicleForm, setShowVehicleForm] = useState(false)
  const [showDriverForm, setShowDriverForm] = useState(false)
  const [editingVehicle, setEditingVehicle] = useState(null)
  const [editingDriver, setEditingDriver] = useState(null)

  const { data: vehicles = [], isLoading: vLoading } = useQuery({
    queryKey: ['vehicles-summary'],
    queryFn: () => vehiclesApi.getSummary().then(r => r.data || []),
  })

  const { data: drivers = [], isLoading: dLoading } = useQuery({
    queryKey: ['drivers'],
    queryFn: () => driversApi.getAll().then(r => r.data || []),
  })

  const createVehicle = useMutation({
    mutationFn: (data) => vehiclesApi.create(data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['vehicles-summary'] }); qc.invalidateQueries({ queryKey: ['dashboard-summary'] }); toast.success('Vehicle added'); setShowVehicleForm(false) },
    onError: (e) => toast.error(e.message || 'Failed to add vehicle'),
  })

  const updateVehicle = useMutation({
    mutationFn: ({ id, data }) => vehiclesApi.update(id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['vehicles-summary'] }); qc.invalidateQueries({ queryKey: ['dashboard-summary'] }); toast.success('Vehicle updated'); setShowVehicleForm(false); setEditingVehicle(null) },
    onError: (e) => toast.error(e.message || 'Failed to update vehicle'),
  })

  const createDriver = useMutation({
    mutationFn: (data) => driversApi.create(data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['drivers'] }); toast.success('Driver added'); setShowDriverForm(false) },
    onError: (e) => toast.error(e.message || 'Failed to add driver'),
  })

  const updateDriver = useMutation({
    mutationFn: ({ id, data }) => driversApi.update(id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['drivers'] }); toast.success('Driver updated'); setShowDriverForm(false); setEditingDriver(null) },
    onError: (e) => toast.error(e.message || 'Failed to update driver'),
  })

  if (vLoading || dLoading) return <LoadingSpinner />

  return (
    <div>
      <PageHeader title={`${t('vehicles', lang)} & ${t('driver', lang)}`} description={`${vehicles.length} ${t('vehicles', lang).toLowerCase()}, ${drivers.length} ${lang === 'hi' ? 'चालक' : lang === 'hl' ? 'drivers' : 'drivers'}`} />

      <Tabs defaultValue="vehicles">
        <TabsList className="mb-6">
          <TabsTrigger value="vehicles">{t('vehicles', lang)} ({vehicles.length})</TabsTrigger>
          <TabsTrigger value="drivers">{t('driver', lang)} ({drivers.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="vehicles">
          <div className="flex justify-end mb-4">
            <Button onClick={() => { setEditingVehicle(null); setShowVehicleForm(true) }}><Plus className="mr-2 h-4 w-4" />{t('add_vehicle', lang)}</Button>
          </div>
          {vehicles.length === 0 ? (
            <EmptyState icon={Truck} title={t('no_vehicles', lang)} description={t('get_started', lang)} action={() => setShowVehicleForm(true)} actionLabel={t('add_vehicle', lang)} />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {vehicles.map(v => (
                <Card
                  key={v.id}
                  role="link"
                  tabIndex={0}
                  onClick={() => navigate(`/vehicles/${v.id}`)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      navigate(`/vehicles/${v.id}`)
                    }
                  }}
                  className="cursor-pointer hover:shadow-md hover:border-primary/40 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <CardContent className="p-5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-blue-50 rounded-lg"><Truck className="h-6 w-6 text-blue-600" /></div>
                        <div>
                          <p className="font-semibold text-lg">{v.name}</p>
                          <p className="text-sm text-muted-foreground">{v.reg_number}</p>
                        </div>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Edit ${v.name}`}
                          onClick={e => {
                            e.stopPropagation()
                            setEditingVehicle(v)
                            setShowVehicleForm(true)
                          }}
                        >
                          <Edit2 className="h-4 w-4" />
                        </Button>
                        <Link
                          to={`/vehicles/${v.id}`}
                          aria-label={`View ${v.name} details`}
                          onClick={e => e.stopPropagation()}
                        >
                          <Button variant="ghost" size="icon"><ChevronRight className="h-4 w-4" /></Button>
                        </Link>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4 text-center tabular-nums">
                      <div className="p-2 bg-muted/50 rounded"><p className="text-xs text-muted-foreground">{t('total_jobs_label', lang)}</p><p className="font-semibold">{v.total_jobs || 0}</p></div>
                      <div className="p-2 bg-muted/50 rounded"><p className="text-xs text-muted-foreground">Total Feet</p><p className="font-semibold text-blue-600 dark:text-blue-400 text-xs sm:text-sm">{formatFeet(v.total_drilling_feet)}</p></div>
                      <div className="p-2 bg-muted/50 rounded"><p className="text-xs text-muted-foreground">{t('total_income', lang)}</p><p className="font-semibold text-green-600 text-xs">{formatCurrency(v.total_income)}</p></div>
                      <div className="p-2 bg-muted/50 rounded"><p className="text-xs text-muted-foreground">{t('total_fuel', lang)}</p><p className="font-semibold text-orange-600 text-xs">{formatCurrency(v.total_fuel_expense)}</p></div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="drivers">
          <div className="flex justify-end mb-4">
            <Button onClick={() => { setEditingDriver(null); setShowDriverForm(true) }}><Plus className="mr-2 h-4 w-4" />Add Driver</Button>
          </div>
          {drivers.length === 0 ? (
            <EmptyState icon={User} title="No drivers added" description="Add drivers and assign them to vehicles" action={() => setShowDriverForm(true)} actionLabel="Add Driver" />
          ) : (
            <div className="grid gap-3">
              {drivers.map(d => (
                <div key={d.id} className="flex items-center gap-4 p-4 rounded-lg border bg-card">
                  <div className="p-2 bg-purple-50 rounded-lg"><User className="h-5 w-5 text-purple-600" /></div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold">{d.name}</p>
                    <p className="text-sm text-muted-foreground">{d.mobile}{d.license_no ? ` · ${d.license_no}` : ''}</p>
                    {d.vehicles && <p className="text-xs text-muted-foreground">Assigned: {d.vehicles.name} ({d.vehicles.reg_number})</p>}
                  </div>
                  <Button variant="ghost" size="icon" onClick={() => { setEditingDriver(d); setShowDriverForm(true) }}><Edit2 className="h-4 w-4" /></Button>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={showVehicleForm} onOpenChange={v => { setShowVehicleForm(v); if (!v) setEditingVehicle(null) }}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{editingVehicle ? t('edit_vehicle', lang) : t('add_vehicle', lang)}</DialogTitle></DialogHeader>
          <VehicleForm vehicle={editingVehicle} onSave={d => editingVehicle ? updateVehicle.mutate({ id: editingVehicle.id, data: d }) : createVehicle.mutate(d)} onCancel={() => { setShowVehicleForm(false); setEditingVehicle(null) }} loading={createVehicle.isPending || updateVehicle.isPending} />
        </DialogContent>
      </Dialog>

      <Dialog open={showDriverForm} onOpenChange={v => { setShowDriverForm(v); if (!v) setEditingDriver(null) }}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{editingDriver ? 'Edit Driver' : 'Add Driver'}</DialogTitle></DialogHeader>
          <DriverForm driver={editingDriver} vehicles={vehicles} onSave={d => editingDriver ? updateDriver.mutate({ id: editingDriver.id, data: d }) : createDriver.mutate(d)} onCancel={() => { setShowDriverForm(false); setEditingDriver(null) }} loading={createDriver.isPending || updateDriver.isPending} />
        </DialogContent>
      </Dialog>
    </div>
  )
}
