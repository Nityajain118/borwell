// ─────────────────────────────────────────────────────────────────────────────
//  Developer Super-Admin Panel
//  Hidden URL: /dev-9k4p  — Never link to this page inside the app.
//  Protected by a secret key gate (checked entirely on the frontend).
//  Purpose:
//    • View all client deployments
//    • Block / Unblock client access (stop app login if maintenance unpaid)
//    • Add / Edit / Delete client records
//    • Reset a client's password (via Supabase when connected)
//    • Track subscription expiry dates
// ─────────────────────────────────────────────────────────────────────────────

import React, { useState, useEffect } from 'react'
import {
  DEV_SECRET, loadClients, saveClients,
  addClient, updateClient, blockClient, unblockClient, deleteClient,
  isExpired, expiryLabel,
} from '@/lib/devAdmin'
import { supabase } from '@/lib/supabase'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import {
  Shield, Lock, Eye, EyeOff, Plus, Pencil, Trash2,
  UserCheck, UserX, KeyRound, LogOut, AlertTriangle, Users,
  RefreshCw, Calendar, Phone, Mail, Building2,
} from 'lucide-react'

// ── Secret Key Gate ──────────────────────────────────────────────────────────
function SecretGate({ onAuthenticated }) {
  const [key, setKey]       = useState('')
  const [show, setShow]     = useState(false)
  const [error, setError]   = useState('')
  const [shaking, setShake] = useState(false)

  function handleSubmit(e) {
    e.preventDefault()
    if (key === DEV_SECRET) {
      sessionStorage.setItem('bw_dev_auth', '1')
      onAuthenticated()
    } else {
      setError('Incorrect secret key. Access denied.')
      setShake(true)
      setTimeout(() => setShake(false), 600)
      setKey('')
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-950 p-4">
      <div className={`w-full max-w-sm transition-transform ${shaking ? 'animate-bounce' : ''}`}>
        <div className="text-center mb-8 space-y-2">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-red-600 rounded-2xl shadow-lg shadow-red-900/50">
            <Shield className="h-8 w-8 text-white" />
          </div>
          <h1 className="text-2xl font-bold text-white">Developer Panel</h1>
          <p className="text-gray-400 text-sm">Restricted access — authorized personnel only</p>
        </div>

        <Card className="bg-gray-900 border-gray-800">
          <CardContent className="pt-6">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label className="text-gray-300">Secret Key</Label>
                <div className="relative">
                  <Input
                    type={show ? 'text' : 'password'}
                    placeholder="Enter developer secret key"
                    value={key}
                    onChange={e => { setKey(e.target.value); setError('') }}
                    className="bg-gray-800 border-gray-700 text-white placeholder:text-gray-500 pr-10"
                    autoFocus
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => setShow(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-200"
                  >
                    {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {error && (
                  <p className="text-red-400 text-xs flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3" />{error}
                  </p>
                )}
              </div>
              <Button type="submit" className="w-full bg-red-600 hover:bg-red-700 text-white">
                <Lock className="h-4 w-4 mr-2" /> Unlock Panel
              </Button>
            </form>
          </CardContent>
        </Card>

        <p className="text-center text-gray-600 text-xs mt-6">
          🔒 This page does not appear anywhere in the application UI.
        </p>
      </div>
    </div>
  )
}

// ── Add / Edit Client Dialog ──────────────────────────────────────────────────
const EMPTY_FORM = { businessName: '', ownerName: '', email: '', phone: '', plan: 'Basic', subscriptionExpiry: '', notes: '' }

function ClientDialog({ open, onClose, existing, onSaved }) {
  const [form, setForm]     = useState(EMPTY_FORM)
  const [loading, setLoad]  = useState(false)
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  useEffect(() => {
    setForm(existing ? { ...EMPTY_FORM, ...existing } : EMPTY_FORM)
  }, [existing, open])

  async function handleSave() {
    if (!form.businessName || !form.ownerName || !form.email) {
      toast.error('Business Name, Owner Name and Email are required.')
      return
    }
    setLoad(true)
    try {
      if (existing) {
        updateClient(existing.id, form)
        toast.success('Client record updated.')
      } else {
        addClient(form)
        toast.success('Client added successfully.')
      }
      onSaved()
      onClose()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setLoad(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-md bg-gray-900 border-gray-800 text-white">
        <DialogHeader>
          <DialogTitle className="text-white">{existing ? 'Edit Client' : 'Add New Client'}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1 col-span-2">
              <Label className="text-gray-300">Business Name *</Label>
              <Input value={form.businessName} onChange={e => set('businessName', e.target.value)}
                placeholder="e.g. Sharma Drilling Services"
                className="bg-gray-800 border-gray-700 text-white placeholder:text-gray-500" />
            </div>
            <div className="space-y-1">
              <Label className="text-gray-300">Owner Name *</Label>
              <Input value={form.ownerName} onChange={e => set('ownerName', e.target.value)}
                placeholder="Owner's full name"
                className="bg-gray-800 border-gray-700 text-white placeholder:text-gray-500" />
            </div>
            <div className="space-y-1">
              <Label className="text-gray-300">Phone</Label>
              <Input value={form.phone} onChange={e => set('phone', e.target.value)}
                placeholder="Mobile number"
                className="bg-gray-800 border-gray-700 text-white placeholder:text-gray-500" />
            </div>
            <div className="space-y-1 col-span-2">
              <Label className="text-gray-300">Email *</Label>
              <Input type="email" value={form.email} onChange={e => set('email', e.target.value)}
                placeholder="owner@example.com"
                className="bg-gray-800 border-gray-700 text-white placeholder:text-gray-500" />
            </div>
            <div className="space-y-1">
              <Label className="text-gray-300">Plan</Label>
              <select value={form.plan} onChange={e => set('plan', e.target.value)}
                className="flex h-10 w-full rounded-md border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white">
                <option value="Basic">Basic</option>
                <option value="Standard">Standard</option>
                <option value="Premium">Premium</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-gray-300">Subscription Expiry</Label>
              <Input type="date" value={form.subscriptionExpiry} onChange={e => set('subscriptionExpiry', e.target.value)}
                className="bg-gray-800 border-gray-700 text-white" />
            </div>
            <div className="space-y-1 col-span-2">
              <Label className="text-gray-300">Notes</Label>
              <Input value={form.notes} onChange={e => set('notes', e.target.value)}
                placeholder="Any notes about this client"
                className="bg-gray-800 border-gray-700 text-white placeholder:text-gray-500" />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}
            className="border-gray-700 text-gray-300 hover:bg-gray-800">Cancel</Button>
          <Button onClick={handleSave} disabled={loading}
            className="bg-blue-600 hover:bg-blue-700 text-white">
            {loading ? 'Saving...' : existing ? 'Save Changes' : 'Add Client'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Reset Password Dialog ─────────────────────────────────────────────────────
function ResetPasswordDialog({ open, onClose, client }) {
  const [newPw, setNewPw]       = useState('')
  const [showPw, setShowPw]     = useState(false)
  const [loading, setLoading]   = useState(false)

  useEffect(() => { if (open) setNewPw('') }, [open])

  async function handleReset() {
    if (!newPw || newPw.length < 6) {
      toast.error('Password must be at least 6 characters.')
      return
    }
    setLoading(true)
    try {
      // Uses Supabase Admin API — requires service role key in production
      // In Demo Mode this will fail gracefully with a helpful message
      const { error } = await supabase.auth.admin.updateUserById(
        client.supabaseUserId || 'NOT_SET',
        { password: newPw }
      )
      if (error) throw error
      toast.success(`Password reset for ${client.ownerName}. New password: ${newPw}`)
      onClose()
    } catch (e) {
      // Show informative message for demo/non-service-role context
      if (e.message?.includes('NOT_SET') || e.message?.includes('service_role') || e.message?.includes('not allowed')) {
        toast.info(
          `In production: go to Supabase Dashboard → Auth → Users → find ${client.email} → Reset Password.\n\nOr store the Supabase User ID in this client record to enable direct API reset.`,
          { duration: 8000 }
        )
      } else {
        toast.error('Reset failed: ' + e.message)
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-sm bg-gray-900 border-gray-800 text-white">
        <DialogHeader>
          <DialogTitle className="text-white flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-yellow-400" />
            Reset Password
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-gray-400">
            Resetting password for <span className="text-white font-medium">{client?.ownerName}</span>
            {' '}(<span className="text-gray-300">{client?.email}</span>)
          </p>
          <div className="space-y-1">
            <Label className="text-gray-300">New Password</Label>
            <div className="relative">
              <Input
                type={showPw ? 'text' : 'password'}
                value={newPw}
                onChange={e => setNewPw(e.target.value)}
                placeholder="Min. 6 characters"
                className="bg-gray-800 border-gray-700 text-white placeholder:text-gray-500 pr-10"
              />
              <button type="button" tabIndex={-1} onClick={() => setShowPw(v => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-200">
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div className="rounded-lg bg-yellow-900/30 border border-yellow-700/50 p-3 text-xs text-yellow-300">
            <strong>Note:</strong> When Supabase service role key is configured in <code>.env</code>, this resets the password directly. Otherwise, go to Supabase Dashboard → Auth → Users to reset manually.
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}
            className="border-gray-700 text-gray-300 hover:bg-gray-800">Cancel</Button>
          <Button onClick={handleReset} disabled={loading}
            className="bg-yellow-600 hover:bg-yellow-700 text-white">
            {loading ? 'Resetting...' : 'Reset Password'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Main Developer Panel ──────────────────────────────────────────────────────
function DevPanel({ onLogout }) {
  const [clients, setClients]       = useState([])
  const [showAdd, setShowAdd]       = useState(false)
  const [editClient, setEditClient] = useState(null)
  const [resetClient, setResetClient] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [confirmBlock, setConfirmBlock]   = useState(null)   // { client, action: 'block'|'unblock' }

  function refresh() { setClients(loadClients()) }
  useEffect(() => { refresh() }, [])

  function handleBlock(client) { setConfirmBlock({ client, action: 'block' }) }
  function handleUnblock(client) { setConfirmBlock({ client, action: 'unblock' }) }

  function executeBlock() {
    const { client, action } = confirmBlock
    try {
      if (action === 'block') { blockClient(client.id); toast.success(`${client.ownerName} has been blocked.`) }
      else { unblockClient(client.id); toast.success(`${client.ownerName} has been unblocked.`) }
      refresh()
    } catch (e) { toast.error(e.message) }
    setConfirmBlock(null)
  }

  function handleDelete() {
    try {
      deleteClient(confirmDelete.id)
      toast.success('Client record deleted.')
      refresh()
    } catch (e) { toast.error(e.message) }
    setConfirmDelete(null)
  }

  const activeCount  = clients.filter(c => c.status === 'active').length
  const blockedCount = clients.filter(c => c.status === 'blocked').length
  const expiredCount = clients.filter(c => isExpired(c)).length

  return (
    <div className="min-h-screen bg-gray-950 text-white">

      {/* Top bar */}
      <div className="bg-gray-900 border-b border-gray-800 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center w-9 h-9 bg-red-600 rounded-lg">
            <Shield className="h-5 w-5 text-white" />
          </div>
          <div>
            <h1 className="font-bold text-lg leading-tight">Developer Control Panel</h1>
            <p className="text-xs text-gray-400">Borwell Management System — Restricted Access</p>
          </div>
        </div>
        <Button variant="ghost" onClick={onLogout}
          className="text-gray-400 hover:text-white hover:bg-gray-800 gap-2">
          <LogOut className="h-4 w-4" /> Sign Out
        </Button>
      </div>

      <div className="max-w-7xl mx-auto px-6 py-8 space-y-6">

        {/* Stats */}
        <div className="grid grid-cols-3 gap-4">
          {[
            { label: 'Total Clients',    value: clients.length, color: 'text-blue-400',   icon: Users },
            { label: 'Active',           value: activeCount,    color: 'text-green-400',  icon: UserCheck },
            { label: 'Blocked / Expired', value: blockedCount + expiredCount, color: 'text-red-400', icon: UserX },
          ].map(s => (
            <Card key={s.label} className="bg-gray-900 border-gray-800">
              <CardContent className="pt-5 pb-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs text-gray-500 uppercase tracking-wide">{s.label}</p>
                    <p className={`text-3xl font-bold mt-1 ${s.color}`}>{s.value}</p>
                  </div>
                  <s.icon className={`h-8 w-8 ${s.color} opacity-60`} />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Client List */}
        <Card className="bg-gray-900 border-gray-800">
          <CardHeader className="flex flex-row items-center justify-between pb-4">
            <div>
              <CardTitle className="text-white">Client Deployments</CardTitle>
              <CardDescription className="text-gray-400">Manage access and subscriptions for all deployed instances</CardDescription>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={refresh}
                className="border-gray-700 text-gray-300 hover:bg-gray-800 gap-1">
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </Button>
              <Button size="sm" onClick={() => setShowAdd(true)}
                className="bg-blue-600 hover:bg-blue-700 text-white gap-1">
                <Plus className="h-4 w-4" /> Add Client
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {clients.length === 0 ? (
              <p className="text-center text-gray-500 py-10">No clients added yet. Click "Add Client" to get started.</p>
            ) : (
              <div className="space-y-3">
                {clients.map(client => {
                  const expired = isExpired(client)
                  const blocked = client.status === 'blocked'
                  return (
                    <div key={client.id}
                      className={`rounded-lg border p-4 transition-colors ${
                        blocked ? 'border-red-800/60 bg-red-950/20' :
                        expired ? 'border-yellow-800/60 bg-yellow-950/20' :
                        'border-gray-800 bg-gray-800/40'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">

                        {/* Info */}
                        <div className="space-y-1 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Building2 className="h-4 w-4 text-gray-400 shrink-0" />
                            <span className="font-semibold text-white">{client.businessName}</span>
                            <Badge className={`text-xs px-2 py-0.5 ${
                              blocked ? 'bg-red-700/70 text-red-200' :
                              expired ? 'bg-yellow-700/70 text-yellow-200' :
                              'bg-green-700/70 text-green-200'
                            }`}>
                              {blocked ? '🔴 Blocked' : expired ? '⚠️ Expired' : '🟢 Active'}
                            </Badge>
                            <Badge className="bg-gray-700 text-gray-300 text-xs">{client.plan}</Badge>
                          </div>
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-400 pl-6">
                            <span className="flex items-center gap-1"><Users className="h-3 w-3" />{client.ownerName}</span>
                            <span className="flex items-center gap-1"><Mail className="h-3 w-3" />{client.email}</span>
                            {client.phone && <span className="flex items-center gap-1"><Phone className="h-3 w-3" />{client.phone}</span>}
                            {client.subscriptionExpiry && (
                              <span className={`flex items-center gap-1 ${expired ? 'text-yellow-400' : ''}`}>
                                <Calendar className="h-3 w-3" />Expires: {expiryLabel(client)}
                              </span>
                            )}
                          </div>
                          {client.notes && (
                            <p className="text-xs text-gray-500 pl-6">{client.notes}</p>
                          )}
                        </div>

                        {/* Actions */}
                        <div className="flex gap-2 flex-wrap shrink-0">
                          <Button size="sm" variant="outline"
                            onClick={() => setResetClient(client)}
                            className="border-yellow-700/60 text-yellow-400 hover:bg-yellow-900/30 gap-1 h-8 text-xs">
                            <KeyRound className="h-3.5 w-3.5" /> Reset Password
                          </Button>
                          <Button size="sm" variant="outline"
                            onClick={() => setEditClient(client)}
                            className="border-gray-700 text-gray-300 hover:bg-gray-800 gap-1 h-8 text-xs">
                            <Pencil className="h-3.5 w-3.5" /> Edit
                          </Button>
                          {blocked ? (
                            <Button size="sm"
                              onClick={() => handleUnblock(client)}
                              className="bg-green-700 hover:bg-green-600 text-white gap-1 h-8 text-xs">
                              <UserCheck className="h-3.5 w-3.5" /> Unblock
                            </Button>
                          ) : (
                            <Button size="sm"
                              onClick={() => handleBlock(client)}
                              className="bg-red-700 hover:bg-red-600 text-white gap-1 h-8 text-xs">
                              <UserX className="h-3.5 w-3.5" /> Block
                            </Button>
                          )}
                          <Button size="sm" variant="ghost"
                            onClick={() => setConfirmDelete(client)}
                            className="text-gray-500 hover:text-red-400 hover:bg-red-900/20 h-8 w-8 p-0">
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Instructions */}
        <Card className="bg-gray-900 border-gray-800">
          <CardHeader>
            <CardTitle className="text-white text-sm">How to Block / Restore Access</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-gray-400 space-y-2">
            <p>
              <span className="text-white font-medium">When you click "Block":</span> This record is marked as Blocked.
              To enforce the block in the actual login, also go to your{' '}
              <span className="text-blue-400">Supabase Dashboard → Authentication → Users</span>
              {' '}and click <span className="text-white">"Ban user"</span> next to the owner's email.
            </p>
            <p>
              <span className="text-white font-medium">When you click "Unblock":</span> Go back to Supabase → Unban the user.
              All their borewell jobs, billing, and customer data will be instantly accessible again — nothing is lost.
            </p>
            <p>
              <span className="text-white font-medium">Password Reset:</span> Use the "Reset Password" button here.
              When Supabase service role key is configured (<code className="text-green-400">VITE_SUPABASE_SERVICE_KEY</code> in .env),
              passwords are reset directly. Otherwise, use Supabase Dashboard → Users → Reset Password.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Dialogs */}
      <ClientDialog
        open={showAdd || !!editClient}
        onClose={() => { setShowAdd(false); setEditClient(null) }}
        existing={editClient}
        onSaved={refresh}
      />

      {resetClient && (
        <ResetPasswordDialog
          open={!!resetClient}
          onClose={() => setResetClient(null)}
          client={resetClient}
        />
      )}

      {/* Confirm Block / Unblock */}
      <Dialog open={!!confirmBlock} onOpenChange={() => setConfirmBlock(null)}>
        <DialogContent className="max-w-sm bg-gray-900 border-gray-800 text-white">
          <DialogHeader>
            <DialogTitle className="text-white flex items-center gap-2">
              {confirmBlock?.action === 'block'
                ? <><UserX className="h-5 w-5 text-red-400" /> Block Client Access</>
                : <><UserCheck className="h-5 w-5 text-green-400" /> Restore Client Access</>}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-gray-400">
            {confirmBlock?.action === 'block'
              ? <>Are you sure you want to <span className="text-red-400 font-medium">block</span> <span className="text-white">{confirmBlock?.client?.ownerName}</span>? They will not be able to access the app. All their data stays safe.</>
              : <>Restore access for <span className="text-white">{confirmBlock?.client?.ownerName}</span>? They will be able to log in and access all their data again.</>}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmBlock(null)}
              className="border-gray-700 text-gray-300 hover:bg-gray-800">Cancel</Button>
            <Button onClick={executeBlock}
              className={confirmBlock?.action === 'block'
                ? 'bg-red-600 hover:bg-red-700 text-white'
                : 'bg-green-600 hover:bg-green-700 text-white'}>
              {confirmBlock?.action === 'block' ? 'Yes, Block' : 'Yes, Restore'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm Delete */}
      <Dialog open={!!confirmDelete} onOpenChange={() => setConfirmDelete(null)}>
        <DialogContent className="max-w-sm bg-gray-900 border-gray-800 text-white">
          <DialogHeader>
            <DialogTitle className="text-white flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-red-400" /> Delete Client Record
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-gray-400">
            Permanently delete the record for <span className="text-white font-medium">{confirmDelete?.ownerName}</span>?
            This only deletes the record in this panel — their Supabase account and app data are unaffected.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(null)}
              className="border-gray-700 text-gray-300 hover:bg-gray-800">Cancel</Button>
            <Button onClick={handleDelete} className="bg-red-600 hover:bg-red-700 text-white">
              Delete Record
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ── Root Export ───────────────────────────────────────────────────────────────
export default function DevAdminPage() {
  const [authenticated, setAuthenticated] = useState(
    () => sessionStorage.getItem('bw_dev_auth') === '1'
  )

  function handleLogout() {
    sessionStorage.removeItem('bw_dev_auth')
    setAuthenticated(false)
  }

  if (!authenticated) {
    return <SecretGate onAuthenticated={() => setAuthenticated(true)} />
  }
  return <DevPanel onLogout={handleLogout} />
}
