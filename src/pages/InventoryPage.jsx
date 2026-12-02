import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { inventoryApi, vehiclesApi } from '@/lib/api'
import PageHeader from '@/components/PageHeader'
import LoadingSpinner from '@/components/LoadingSpinner'
import EmptyState from '@/components/EmptyState'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { Package, Plus, ArrowRightLeft, History } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'
import { formatDate } from '@/lib/format'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

function AddStockForm({ pipeTypes, vehicles, userId, onSave, onCancel, loading }) {
  const [form, setForm] = useState({ pipe_type_id: '', vehicle_id: '', quantity: '', notes: '' })
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!form.pipe_type_id || !form.vehicle_id || !form.quantity) { toast.error('All fields required'); return }
    const qty = parseInt(form.quantity)
    if (qty <= 0) { toast.error('Quantity must be positive'); return }
    onSave({ pipe_type_id: form.pipe_type_id, vehicle_id: form.vehicle_id, quantity: qty, notes: form.notes, userId })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1">
        <Label>Pipe Type *</Label>
        <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.pipe_type_id} onChange={e => set('pipe_type_id', e.target.value)} required>
          <option value="">Select pipe type</option>
          {pipeTypes.map(p => <option key={p.id} value={p.id}>{p.name} ({p.size})</option>)}
        </select>
      </div>
      <div className="space-y-1">
        <Label>Add to Vehicle *</Label>
        <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.vehicle_id} onChange={e => set('vehicle_id', e.target.value)} required>
          <option value="">Select vehicle</option>
          {vehicles.map(v => <option key={v.id} value={v.id}>{v.name} ({v.reg_number})</option>)}
        </select>
      </div>
      <div className="space-y-1">
        <Label>Quantity (pieces) *</Label>
        <Input type="number" min="1" value={form.quantity} onChange={e => set('quantity', e.target.value)} placeholder="Number of pieces" required />
      </div>
      <div className="space-y-1">
        <Label>Notes</Label>
        <Input value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Purchase notes" />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>Cancel</Button>
        <Button type="submit" disabled={loading}>{loading ? 'Adding...' : 'Add Stock'}</Button>
      </DialogFooter>
    </form>
  )
}

function TransferForm({ pipeTypes, vehicles, userId, onSave, onCancel, loading, allVehicleStock = [] }) {
  const [form, setForm] = useState({ pipe_type_id: '', from_vehicle_id: '', to_vehicle_id: '', quantity: '', notes: '' })
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  // Show current stock for selected pipe+vehicle
  const stockEntry = allVehicleStock.find(
    s => s.pipe_type_id === form.pipe_type_id && (s.vehicle_id === form.from_vehicle_id || s.vehicles?.id === form.from_vehicle_id)
  )
  const stockData = stockEntry ? { current_qty: stockEntry.quantity ?? stockEntry.current_qty } : null

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!form.pipe_type_id || !form.from_vehicle_id || !form.to_vehicle_id || !form.quantity) { toast.error('All fields required'); return }
    if (form.from_vehicle_id === form.to_vehicle_id) { toast.error('Source and destination must be different'); return }
    const qty = parseInt(form.quantity)
    if (qty <= 0) { toast.error('Quantity must be positive'); return }
    onSave({ pipe_type_id: form.pipe_type_id, from_vehicle_id: form.from_vehicle_id, to_vehicle_id: form.to_vehicle_id, quantity: qty, notes: form.notes, userId })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1">
        <Label>Pipe Type *</Label>
        <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.pipe_type_id} onChange={e => set('pipe_type_id', e.target.value)} required>
          <option value="">Select pipe type</option>
          {pipeTypes.map(p => <option key={p.id} value={p.id}>{p.name} ({p.size})</option>)}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1">
          <Label>From Vehicle *</Label>
          <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.from_vehicle_id} onChange={e => set('from_vehicle_id', e.target.value)} required>
            <option value="">Select source</option>
            {vehicles.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
          {stockData && <p className="text-xs text-muted-foreground mt-1">Available: {stockData.current_qty} pieces</p>}
        </div>
        <div className="space-y-1">
          <Label>To Vehicle *</Label>
          <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.to_vehicle_id} onChange={e => set('to_vehicle_id', e.target.value)} required>
            <option value="">Select destination</option>
            {vehicles.filter(v => v.id !== form.from_vehicle_id).map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </div>
      </div>
      <div className="space-y-1">
        <Label>Quantity *</Label>
        <Input type="number" min="1" max={stockData?.current_qty || undefined} value={form.quantity} onChange={e => set('quantity', e.target.value)} placeholder="Number of pieces" required />
      </div>
      <div className="space-y-1">
        <Label>Notes</Label>
        <Input value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Reason for transfer" />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>Cancel</Button>
        <Button type="submit" disabled={loading}>{loading ? 'Transferring...' : 'Transfer Pipes'}</Button>
      </DialogFooter>
    </form>
  )
}

function AddPipeTypeForm({ categories, onSave, onCancel, loading }) {
  const [form, setForm] = useState({ category_id: '', name: '', size: '', length_per_piece: '', unit: 'piece', specifications: '' })
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const handleSubmit = (e) => {
    e.preventDefault()
    if (!form.category_id || !form.name) { toast.error('Category and name required'); return }
    onSave({ ...form, length_per_piece: form.length_per_piece ? parseFloat(form.length_per_piece) : null })
  }
  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1">
        <Label>Category *</Label>
        <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.category_id} onChange={e => set('category_id', e.target.value)} required>
          <option value="">Select category</option>
          {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1"><Label>Pipe Name *</Label><Input value={form.name} onChange={e => set('name', e.target.value)} placeholder="e.g. 6 inch MS Pipe 3m" required /></div>
        <div className="space-y-1"><Label>Size</Label><Input value={form.size} onChange={e => set('size', e.target.value)} placeholder="e.g. 6 inch" /></div>
        <div className="space-y-1"><Label>Length per Piece (m)</Label><Input type="number" step="0.01" value={form.length_per_piece} onChange={e => set('length_per_piece', e.target.value)} placeholder="e.g. 3" /></div>
        <div className="space-y-1"><Label>Unit</Label><Input value={form.unit} onChange={e => set('unit', e.target.value)} placeholder="piece" /></div>
      </div>
      <div className="space-y-1"><Label>Specifications</Label><Input value={form.specifications} onChange={e => set('specifications', e.target.value)} placeholder="Any specs" /></div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>Cancel</Button>
        <Button type="submit" disabled={loading}>{loading ? 'Saving...' : 'Add Pipe Type'}</Button>
      </DialogFooter>
    </form>
  )
}

export default function InventoryPage() {
  const { lang } = useLang()
  const qc = useQueryClient()
  const { user } = useAuth()
  const [showAddStock, setShowAddStock] = useState(false)
  const [showTransfer, setShowTransfer] = useState(false)
  const [showAddPipeType, setShowAddPipeType] = useState(false)
  const [vehicleFilter, setVehicleFilter] = useState('')

  const { data: pipeTypes = [], isLoading: ptLoading } = useQuery({ queryKey: ['pipe-types'], queryFn: () => inventoryApi.getPipeTypes().then(r => r.data || []) })
  const { data: categories = [] } = useQuery({ queryKey: ['pipe-categories'], queryFn: () => inventoryApi.getCategories().then(r => r.data || []) })
  const { data: vehicles = [] } = useQuery({ queryKey: ['vehicles-list'], queryFn: () => vehiclesApi.getAll().then(r => r.data || []) })
  const { data: allVehicleStock = [] } = useQuery({ queryKey: ['all-vehicle-stock'], queryFn: () => inventoryApi.getAllVehicleStock().then(r => r.data || []) })
  const { data: transactions = [] } = useQuery({ queryKey: ['pipe-transactions'], queryFn: () => inventoryApi.getTransactions().then(r => r.data || []) })

  const addStockMutation = useMutation({
    mutationFn: async ({ pipe_type_id, vehicle_id, quantity, notes, userId }) => {
      return inventoryApi.createStockEntry({ pipe_type_id, vehicle_id, quantity, notes, userId })
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['all-vehicle-stock'] }); qc.invalidateQueries({ queryKey: ['pipe-transactions'] }); toast.success('Stock added successfully'); setShowAddStock(false) },
    onError: (e) => toast.error(e.message || 'Failed to add stock'),
  })

  const transferMutation = useMutation({
    mutationFn: ({ pipe_type_id, from_vehicle_id, to_vehicle_id, quantity, notes, userId }) =>
      inventoryApi.transferPipes(from_vehicle_id, to_vehicle_id, pipe_type_id, quantity, userId, notes),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['all-vehicle-stock'] }); qc.invalidateQueries({ queryKey: ['pipe-transactions'] }); toast.success('Pipes transferred successfully'); setShowTransfer(false) },
    onError: (e) => toast.error(e.message || 'Transfer failed — check available stock'),
  })

  const addPipeTypeMutation = useMutation({
    mutationFn: (data) => inventoryApi.createPipeType(data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pipe-types'] }); toast.success('Pipe type added'); setShowAddPipeType(false) },
    onError: (e) => toast.error(e.message),
  })

  // Group stock by vehicle
  const stockByVehicle = vehicles.map(v => ({
    vehicle: v,
    stock: allVehicleStock.filter(s => s.vehicle_id === v.id),
  }))

  const filteredStock = vehicleFilter
    ? stockByVehicle.filter(g => g.vehicle.id === vehicleFilter)
    : stockByVehicle

  const txnTypeLabels = {
    purchase: { label: 'Purchase', color: 'success' },
    issue_to_job: { label: 'Issued to Job', color: 'destructive' },
    return_from_job: { label: 'Returned', color: 'success' },
    transfer_out: { label: 'Transfer Out', color: 'warning' },
    transfer_in: { label: 'Transfer In', color: 'default' },
    damaged: { label: 'Damaged', color: 'destructive' },
    adjustment: { label: 'Adjustment', color: 'outline' },
  }

  if (ptLoading) return <LoadingSpinner />

  return (
    <div>
      <PageHeader title={t('pipe_inventory', lang)} description={lang === 'hi' ? 'सभी वाहनों में पाइप स्टॉक ट्रैक करें' : lang === 'hl' ? 'Sab gaadion mein pipe stock track karo' : 'Track pipe stock across all vehicles'} />

      <div className="flex flex-wrap gap-2 mb-6">
        <Button onClick={() => setShowAddStock(true)}><Plus className="mr-2 h-4 w-4" />{t('add_stock', lang)}</Button>
        <Button variant="outline" onClick={() => setShowTransfer(true)}><ArrowRightLeft className="mr-2 h-4 w-4" />Transfer</Button>
        <Button variant="outline" onClick={() => setShowAddPipeType(true)}><Plus className="mr-2 h-4 w-4" />New Pipe Type</Button>
      </div>

      <Tabs defaultValue="stock">
        <TabsList className="mb-4 flex-wrap h-auto gap-1 max-w-full">
          <TabsTrigger value="stock"><Package className="h-4 w-4 mr-1" />Stock by Vehicle</TabsTrigger>
          <TabsTrigger value="types">Pipe Types</TabsTrigger>
          <TabsTrigger value="history"><History className="h-4 w-4 mr-1" />History</TabsTrigger>
        </TabsList>

        <TabsContent value="stock">
          <div className="mb-4">
            <select className="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm w-full sm:w-56" value={vehicleFilter} onChange={e => setVehicleFilter(e.target.value)}>
              <option value="">All Vehicles</option>
              {vehicles.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </div>

          {filteredStock.map(({ vehicle, stock }) => (
            <Card key={vehicle.id} className="mb-4">
              <CardHeader className="pb-2"><CardTitle className="text-base">{vehicle.name} <span className="text-sm font-normal text-muted-foreground">({vehicle.reg_number})</span></CardTitle></CardHeader>
              <CardContent>
                {stock.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-2">No stock assigned</p>
                ) : (
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    {stock.map(s => (
                      <div key={s.id} className="p-3 border rounded-lg">
                        <p className="font-medium text-sm">{s.pipe_types?.name}</p>
                        <p className="text-xs text-muted-foreground">{s.pipe_types?.size} · {s.pipe_types?.unit}</p>
                        <p className="text-2xl font-bold mt-1">{s.current_qty}</p>
                        <p className="text-xs text-muted-foreground">pieces</p>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="types">
          <div className="grid gap-3">
            {categories.map(cat => {
              const catPipes = pipeTypes.filter(p => p.category_id === cat.id)
              return (
                <Card key={cat.id}>
                  <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">{cat.name}</CardTitle></CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {catPipes.map(p => (
                        <div key={p.id} className="p-3 bg-muted/30 rounded-lg">
                          <p className="font-medium">{p.name}</p>
                          <p className="text-sm text-muted-foreground">{p.size}{p.length_per_piece ? ` · ${p.length_per_piece}m/piece` : ''} · {p.unit}</p>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </TabsContent>

        <TabsContent value="history">
          <div className="space-y-2">
            {transactions.length === 0 ? (
              <EmptyState icon={History} title={lang === 'hi' ? 'कोई लेनदेन नहीं' : lang === 'hl' ? 'Koi transactions nahi' : 'No transactions yet'} description="Stock movements will appear here" />
            ) : transactions.slice(0, 50).map(t => {
              const info = txnTypeLabels[t.txn_type] || { label: t.txn_type, color: 'outline' }
              return (
                <div key={t.id} className="flex items-center justify-between p-3 rounded-lg border bg-card">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant={info.color}>{info.label}</Badge>
                      <span className="text-sm font-medium">{t.pipe_types?.name}</span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">{formatDate(t.created_at)}{t.reference_note ? ` · ${t.reference_note}` : ''}</p>
                  </div>
                  <div className="text-right shrink-0 ml-2">
                    <span className={`text-lg font-bold ${t.quantity > 0 ? 'text-green-600' : 'text-red-600'}`}>
                      {t.quantity > 0 ? '+' : ''}{t.quantity}
                    </span>
                    <p className="text-xs text-muted-foreground">pieces</p>
                  </div>
                </div>
              )
            })}
          </div>
        </TabsContent>
      </Tabs>

      {/* Add Stock Dialog */}
      <Dialog open={showAddStock} onOpenChange={setShowAddStock}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Add Pipe Stock</DialogTitle></DialogHeader>
          <AddStockForm pipeTypes={pipeTypes} vehicles={vehicles} userId={user?.id} onSave={d => addStockMutation.mutate(d)} onCancel={() => setShowAddStock(false)} loading={addStockMutation.isPending} />
        </DialogContent>
      </Dialog>

      {/* Transfer Dialog */}
      <Dialog open={showTransfer} onOpenChange={setShowTransfer}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Transfer Pipes Between Vehicles</DialogTitle></DialogHeader>
          <TransferForm pipeTypes={pipeTypes} vehicles={vehicles} userId={user?.id} allVehicleStock={allVehicleStock} onSave={d => transferMutation.mutate(d)} onCancel={() => setShowTransfer(false)} loading={transferMutation.isPending} />
        </DialogContent>
      </Dialog>

      {/* Add Pipe Type Dialog */}
      <Dialog open={showAddPipeType} onOpenChange={setShowAddPipeType}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Add New Pipe Type</DialogTitle></DialogHeader>
          <AddPipeTypeForm categories={categories} onSave={d => addPipeTypeMutation.mutate(d)} onCancel={() => setShowAddPipeType(false)} loading={addPipeTypeMutation.isPending} />
        </DialogContent>
      </Dialog>
    </div>
  )
}
