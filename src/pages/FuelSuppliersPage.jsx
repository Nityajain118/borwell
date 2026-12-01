import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { fuelApi } from '@/lib/api'
import { formatCurrency } from '@/lib/format'
import LoadingSpinner from '@/components/LoadingSpinner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Plus, Store, ArrowLeft, ChevronRight } from 'lucide-react'
import { toast } from 'sonner'
// Use Link for declarative navigation — avoids pushing duplicate history entries
import { useNavigate, Link } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'

export default function FuelSuppliersPage() {
  const { lang } = useLang()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { user } = useAuth()
  const [showSupplierForm, setShowSupplierForm] = useState(false)
  const [supplierForm, setSupplierForm] = useState({ name: '', contact: '', address: '' })

  const { data: suppliers = [], isLoading } = useQuery({
    queryKey: ['fuel-suppliers'],
    queryFn: () => fuelApi.getSuppliers().then(r => r.data || []),
  })

  const createSupplier = useMutation({
    mutationFn: (data) => fuelApi.createSupplier(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['fuel-suppliers'] })
      toast.success('Supplier added')
      setShowSupplierForm(false)
      setSupplierForm({ name: '', contact: '', address: '' })
    },
    onError: (e) => toast.error(e.message),
  })

  if (isLoading) return <LoadingSpinner />

  const totalOutstanding = suppliers.reduce((s, sup) => s + Number(sup.outstanding || 0), 0)

  return (
    <div>
      {/* Header — Back uses explicit /fuel so refresh / direct access always works */}
      <div className="flex items-center gap-3 mb-6 flex-wrap">
        <Button variant="ghost" onClick={() => navigate('/fuel')} className="gap-2">
          <ArrowLeft className="h-4 w-4" />{t('back', lang)}
        </Button>
        <h1 className="text-2xl font-bold">{t('fuel_suppliers', lang)}</h1>
        <div className="flex-1" />
        <Button onClick={() => setShowSupplierForm(true)}>
          <Plus className="mr-2 h-4 w-4" />{t('add_supplier', lang)}
        </Button>
      </div>

      {/* Total outstanding banner */}
      {totalOutstanding > 0 && (
        <Card className="mb-6 border-red-200 bg-red-50">
          <CardContent className="p-4 flex items-center justify-between">
            <span className="font-medium text-red-700">{t('total_outstanding_suppliers', lang)}</span>
            <span className="text-2xl font-bold text-red-700">{formatCurrency(totalOutstanding)}</span>
          </CardContent>
        </Card>
      )}

      {/* Supplier cards — clicking anywhere opens the detail / ledger page */}
      <div className="grid gap-4 md:grid-cols-2">
        {suppliers.map(sup => {
          const debit   = Number(sup.totalDebit  ?? sup.total_purchases ?? sup.total_credit_purchases ?? 0)
          const credit  = Number(sup.totalCredit ?? sup.total_paid      ?? 0)
          const due     = Number(sup.outstanding ?? 0)
          const advance = Math.max(0, credit - debit)

          return (
            <Link key={sup.id} to={`/fuel/suppliers/${sup.id}`}>
              <Card className={`hover:shadow-md transition-shadow cursor-pointer ${due > 0 ? 'border-orange-200' : 'border-green-200'}`}>
                <CardContent className="p-5">
                  {/* Pump name row */}
                  <div className="flex items-start justify-between gap-2 mb-4">
                    <div className="flex items-center gap-3">
                      <div className={`p-2 rounded-lg shrink-0 ${due > 0 ? 'bg-orange-50' : 'bg-green-50'}`}>
                        <Store className={`h-5 w-5 ${due > 0 ? 'text-orange-600' : 'text-green-600'}`} />
                      </div>
                      <div>
                        <p className="font-semibold">{sup.name}</p>
                        {sup.contact && <p className="text-sm text-muted-foreground">{sup.contact}</p>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {due > 0
                        ? <Badge className="bg-red-100 text-red-700 border-red-200">{t('outstanding', lang)}</Badge>
                        : advance > 0
                        ? <Badge className="bg-blue-100 text-blue-700 border-blue-200">{t('advance', lang)}</Badge>
                        : <Badge className="bg-green-100 text-green-700 border-green-200">{t('settled', lang)} ✓</Badge>}
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    </div>
                  </div>

                  {/* Financial summary */}
                  <div className="grid grid-cols-3 gap-2 text-center text-sm">
                    <div className="p-2 bg-muted/40 rounded">
                      <p className="text-xs text-muted-foreground">{t('total_debit', lang)}</p>
                      <p className="font-semibold text-orange-600">{formatCurrency(debit)}</p>
                    </div>
                    <div className="p-2 bg-muted/40 rounded">
                      <p className="text-xs text-muted-foreground">{t('total_credit', lang)}</p>
                      <p className="font-semibold text-green-600">{formatCurrency(credit)}</p>
                    </div>
                    <div className={`p-2 rounded ${due > 0 ? 'bg-red-50' : 'bg-green-50'}`}>
                      <p className="text-xs text-muted-foreground">{due > 0 ? t('due', lang) : advance > 0 ? t('advance', lang) : t('balance', lang)}</p>
                      <p className={`font-bold ${due > 0 ? 'text-red-600' : 'text-green-600'}`}>
                        {formatCurrency(due > 0 ? due : advance)}
                      </p>
                    </div>
                  </div>

                  {/* Quick action — stopPropagation so it doesn't navigate to detail */}
                  {due > 0 && (
                    <Button
                      size="sm"
                      className="w-full mt-3"
                      onClick={e => {
                        e.preventDefault()   // prevent Link navigation
                        navigate(`/fuel/suppliers/${sup.id}`)
                      }}
                    >
                      {t('view_account_record_payment', lang)}
                    </Button>
                  )}
                </CardContent>
              </Card>
            </Link>
          )
        })}

        {suppliers.length === 0 && (
          <p className="col-span-full text-center text-muted-foreground py-8">
            {t('no_suppliers_yet', lang)}
          </p>
        )}
      </div>

      {/* Add Supplier Dialog */}
      <Dialog open={showSupplierForm} onOpenChange={setShowSupplierForm}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>{t('add_supplier', lang)}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1">
              <Label>{t('supplier_name', lang)} *</Label>
              <Input value={supplierForm.name} onChange={e => setSupplierForm(f => ({ ...f, name: e.target.value }))} placeholder={t('supplier_name_placeholder', lang)} />
            </div>
            <div className="space-y-1">
              <Label>{t('contact_number', lang)}</Label>
              <Input value={supplierForm.contact} onChange={e => setSupplierForm(f => ({ ...f, contact: e.target.value }))} placeholder={t('phone_number', lang)} />
            </div>
            <div className="space-y-1">
              <Label>{t('address', lang)}</Label>
              <Input value={supplierForm.address} onChange={e => setSupplierForm(f => ({ ...f, address: e.target.value }))} placeholder={t('address_location', lang)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowSupplierForm(false)}>{t('cancel', lang)}</Button>
            <Button
              onClick={() => {
                if (!supplierForm.name) { toast.error('Name required'); return }
                createSupplier.mutate(supplierForm)
              }}
              disabled={createSupplier.isPending}
            >
              {t('add_supplier', lang)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
