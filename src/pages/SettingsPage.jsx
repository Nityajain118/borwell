import React, { useState, useRef, useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/contexts/AuthContext'
import { useNavLayout } from '@/contexts/NavLayoutContext'
import { supabase } from '@/lib/supabase'
import { expensesApi } from '@/lib/api'
import {
  downloadBackupJSON, exportModuleCSV, validateBackup,
  restoreFromBackup, getLastBackupTime, getLastRestoreTime,
  fetchLiveRecordCounts, CSV_MODULES, MAX_BACKUP_FILE_BYTES,
} from '@/lib/backupRestore'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Plus, User, Settings, Shield, Smartphone, PanelLeft,
  Download, Upload, FileSpreadsheet, Clock,
  CheckCircle2, AlertTriangle, RefreshCw, Database,
  HardDrive, Info, ChevronDown, ChevronUp, Languages,
  Eye, EyeOff, Lock, Sun, Moon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { useLang } from '@/contexts/LangContext'
import { t } from '@/lib/i18n'
import { useTheme } from '@/contexts/ThemeContext'

// ─── Helpers ─────────────────────────────────────────────────────────────────
function fmtDateTime(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    })
  } catch { return iso }
}

// ─── Restore Confirmation Dialog ─────────────────────────────────────────────
function RestoreConfirmDialog({ open, onConfirm, onCancel, meta }) {
  return (
    <Dialog open={open} onOpenChange={v => !v && onCancel()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-orange-600 dark:text-orange-400">
            <AlertTriangle className="h-5 w-5" /> Confirm Safe Additive Restore
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <p>
            This will restore missing records from the backup file into your live Supabase database
            using non-destructive upsert (existing records with matching IDs are preserved).
          </p>
          {meta?.created_at && (
            <div className="p-3 rounded-lg bg-muted/50 text-xs space-y-1">
              <p>Backup date: <strong>{fmtDateTime(meta.created_at)}</strong></p>
              <p>Source: <strong>{meta.source || 'legacy'}</strong> (v{meta.backup_version})</p>
              {meta.record_counts && (
                <p>Records in file: <strong>{Object.values(meta.record_counts).reduce((a, b) => a + b, 0)}</strong></p>
              )}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Tip: Always download a fresh JSON backup of your current database before restoring.
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>Cancel</Button>
          <Button onClick={onConfirm}>Restore Missing Records</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Live Supabase Backup & Restore Tab ──────────────────────────────────────
function BackupRestoreTabFull({ isAdmin }) {
  const qc = useQueryClient()
  const fileRef = useRef(null)

  const [backing,        setBacking]        = useState(false)
  const [lastBackup,     setLastBackup]     = useState(getLastBackupTime)
  const [csvModule,      setCsvModule]      = useState('customers')
  const [exportingCSV,   setExportingCSV]   = useState(false)
  const [uploadedFile,   setUploadedFile]   = useState(null)
  const [uploadedBackup, setUploadedBackup] = useState(null)
  const [validation,     setValidation]     = useState(null)
  const [showDetails,    setShowDetails]    = useState(false)
  const [restoreDialog,  setRestoreDialog]  = useState(false)
  const [restoring,      setRestoring]      = useState(false)
  const [restoreResult,  setRestoreResult]  = useState(null)

  const { data: liveCounts = {}, isLoading: countsLoading, refetch: refetchCounts } = useQuery({
    queryKey: ['backup-live-counts'],
    queryFn: fetchLiveRecordCounts,
  })

  async function handleFullBackup() {
    setBacking(true)
    try {
      const { filename } = await downloadBackupJSON()
      setLastBackup(new Date().toISOString())
      toast.success(`Live Supabase backup downloaded: ${filename}`)
      refetchCounts()
    } catch (e) {
      toast.error('Backup failed: ' + (e.message || 'Unknown error'))
    } finally {
      setBacking(false)
    }
  }

  async function handleCSVExport() {
    setExportingCSV(true)
    try {
      const count = await exportModuleCSV(csvModule)
      toast.success(`Exported ${count} live ${CSV_MODULES[csvModule]?.label || ''} record(s) to CSV`)
    } catch (e) {
      toast.error('CSV export failed: ' + (e.message || 'Unknown error'))
    } finally {
      setExportingCSV(false)
    }
  }

  const handleFileChange = useCallback((e) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.json')) {
      toast.error('Please upload a .json backup file')
      e.target.value = ''
      return
    }
    if (file.size > MAX_BACKUP_FILE_BYTES) {
      toast.error('Backup file is too large (maximum 25 MB).')
      e.target.value = ''
      return
    }
    setUploadedFile(file)
    setValidation(null)
    setRestoreResult(null)
    const reader = new FileReader()
    reader.onload = async (evt) => {
      try {
        const obj = JSON.parse(evt.target.result)
        const val = await validateBackup(obj)
        setUploadedBackup(obj)
        setValidation(val)
        if (val.valid) toast.success('Backup file verified ✓')
        else toast.error('Invalid backup file — see errors below')
      } catch {
        setValidation({ valid: false, errors: ['File is not valid JSON.'], warnings: [], meta: null })
        setUploadedBackup(null)
        toast.error('Could not parse file as JSON')
      }
    }
    reader.readAsText(file, 'utf-8')
    e.target.value = ''
  }, [])

  async function handleConfirmRestore() {
    if (!uploadedBackup) return
    setRestoring(true)
    setRestoreDialog(false)
    try {
      const result = await restoreFromBackup(uploadedBackup)
      setRestoreResult(result)
      if (result.success) {
        qc.invalidateQueries()
        refetchCounts()
        toast.success('Backup restored safely into Supabase!')
      } else {
        toast.error(result.error || 'Restore failed')
      }
    } catch (e) {
      setRestoreResult({ success: false, error: e.message || 'Restore failed', restoredCounts: null })
      toast.error('Restore failed: ' + (e.message || 'Unknown error'))
    } finally {
      setRestoring(false)
    }
  }

  const csvModuleList = Object.entries(CSV_MODULES).map(([key, mod]) => ({ key, label: mod.label }))

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Info banner */}
      <div className="flex items-start gap-3 p-4 rounded-lg bg-blue-500/10 border border-blue-500/20">
        <Info className="h-5 w-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-medium text-blue-700 dark:text-blue-300">Live Supabase Backup &amp; Export</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            <strong>JSON Backup</strong> downloads all live Supabase business records with a SHA-256 checksum.{' '}
            <strong>CSV Export</strong> downloads live tables for Excel / Google Sheets.{' '}
            <strong>Safe Restore</strong> only inserts missing records and never wipes existing live rows.
          </p>
        </div>
      </div>

      {/* ── Card 1: Full Live Backup ─────────────────────────────────── */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-primary/10 shrink-0">
                <HardDrive className="h-5 w-5 text-primary" />
              </div>
              <div>
                <CardTitle className="text-base">Full Live Database Backup</CardTitle>
                <CardDescription>Download all live Supabase tables as a verified .json snapshot</CardDescription>
              </div>
            </div>
            <Button variant="ghost" size="icon" onClick={() => refetchCounts()} title="Refresh counts">
              <RefreshCw className={cn('h-4 w-4', countsLoading && 'animate-spin')} />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {countsLoading ? (
            <p className="text-xs text-muted-foreground py-3">Reading live table counts from Supabase…</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {Object.entries(liveCounts).map(([key, count]) => (
                <div key={key} className="p-2 rounded-md bg-muted/40 text-center">
                  <p className="text-base font-bold tabular-nums">{count}</p>
                  <p className="text-xs text-muted-foreground capitalize leading-tight mt-0.5">
                    {key.replace(/_/g, ' ')}
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Clock className="h-4 w-4" />
            Last backup: <span className="font-medium text-foreground ml-1">{fmtDateTime(lastBackup)}</span>
          </div>

          <Button onClick={handleFullBackup} disabled={backing} className="gap-2">
            <Download className="h-4 w-4" />
            {backing ? 'Exporting Live Database…' : 'Download Live JSON Backup'}
          </Button>
        </CardContent>
      </Card>

      {/* ── Card 2: Live CSV Export ──────────────────────────────────── */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-green-500/10 shrink-0">
              <FileSpreadsheet className="h-5 w-5 text-green-600 dark:text-green-400" />
            </div>
            <div>
              <CardTitle className="text-base">Export Live Data (Excel / CSV)</CardTitle>
              <CardDescription>Download any live module directly from Supabase as UTF-8 CSV</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {csvModuleList.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => setCsvModule(key)}
                className={cn(
                  'p-2.5 rounded-lg border-2 text-left text-sm font-medium transition-colors',
                  csvModule === key
                    ? 'border-green-500 bg-green-500/10 text-green-700 dark:text-green-400'
                    : 'border-border hover:bg-muted/50'
                )}
              >
                {csvModule === key && <CheckCircle2 className="h-3.5 w-3.5 inline mr-1 text-green-600 dark:text-green-400" />}
                {label}
              </button>
            ))}
          </div>

          <Button
            variant="outline"
            onClick={handleCSVExport}
            disabled={exportingCSV}
            className="gap-2 border-green-500/50 text-green-700 dark:text-green-400 hover:bg-green-500/10"
          >
            <Download className="h-4 w-4" />
            {exportingCSV ? 'Exporting…' : `Export "${CSV_MODULES[csvModule]?.label}" CSV`}
          </Button>
        </CardContent>
      </Card>

      {/* ── Card 3: Inspect & Safe Additive Restore ──────────────────── */}
      <Card className="border-orange-500/30">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-orange-500/10 shrink-0">
              <Database className="h-5 w-5 text-orange-600 dark:text-orange-400" />
            </div>
            <div>
              <CardTitle className="text-base">Inspect &amp; Restore Backup</CardTitle>
              <CardDescription>Verify a .json backup checksum and safely restore missing records</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-start gap-2 p-3 rounded-lg bg-orange-500/10 border border-orange-500/20">
            <AlertTriangle className="h-4 w-4 text-orange-500 shrink-0 mt-0.5" />
            <p className="text-xs text-muted-foreground">
              <strong className="text-foreground">Non-destructive mode:</strong> Restore inserts missing records in
              foreign-key order without deleting existing live data. Admin access is required to execute a restore.
            </p>
          </div>

          <input ref={fileRef} type="file" accept=".json,application/json" onChange={handleFileChange} className="hidden" />
          <Button variant="outline" onClick={() => fileRef.current?.click()} className="gap-2">
            <Upload className="h-4 w-4" />
            {uploadedFile ? uploadedFile.name : 'Choose Backup File (.json)'}
          </Button>

          {validation && (
            <div className={cn(
              'rounded-lg border p-3 space-y-1.5',
              validation.valid ? 'border-green-500/30 bg-green-500/10' : 'border-red-500/30 bg-red-500/10'
            )}>
              <div className="flex items-center gap-2">
                {validation.valid
                  ? <CheckCircle2 className="h-4 w-4 text-green-600 dark:text-green-400 shrink-0" />
                  : <AlertTriangle className="h-4 w-4 text-red-500 shrink-0" />}
                <p className={cn('text-sm font-semibold', validation.valid ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400')}>
                  {validation.valid ? 'Valid backup file (checksum verified)' : 'Invalid backup file'}
                </p>
              </div>
              {validation.errors.map((e, i) => <p key={i} className="text-xs text-red-600 dark:text-red-400 ml-6">✗ {e}</p>)}
              {validation.warnings.map((w, i) => <p key={i} className="text-xs text-orange-600 dark:text-orange-400 ml-6">⚠ {w}</p>)}

              {validation.meta && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowDetails(d => !d)}
                    className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground ml-6"
                  >
                    {showDetails ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                    {showDetails ? 'Hide details' : 'Show backup details'}
                  </button>
                  {showDetails && (
                    <div className="ml-6 text-xs text-muted-foreground space-y-0.5">
                      <p>Created: <strong className="text-foreground">{fmtDateTime(validation.meta.created_at)}</strong></p>
                      <p>Version: <strong className="text-foreground">{validation.meta.backup_version}</strong></p>
                      {validation.meta.record_counts && (
                        <div className="grid grid-cols-2 gap-x-6 mt-1">
                          {Object.entries(validation.meta.record_counts).map(([k, v]) => (
                            <p key={k}>{k.replace(/_/g, ' ')}: <strong className="text-foreground">{v}</strong></p>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {validation?.valid && (
            isAdmin ? (
              <Button
                variant="default"
                onClick={() => setRestoreDialog(true)}
                disabled={restoring}
                className="gap-2"
              >
                <RefreshCw className={cn('h-4 w-4', restoring && 'animate-spin')} />
                {restoring ? 'Restoring…' : 'Restore Missing Records'}
              </Button>
            ) : (
              <p className="text-xs text-muted-foreground">
                Only Admin users can execute a database restore.
              </p>
            )
          )}

          {restoreResult && (
            <div className={cn(
              'rounded-lg border p-3',
              restoreResult.success ? 'border-green-500/30 bg-green-500/10' : 'border-red-500/30 bg-red-500/10'
            )}>
              <div className="flex items-center gap-2">
                {restoreResult.success
                  ? <CheckCircle2 className="h-4 w-4 text-green-600 dark:text-green-400" />
                  : <AlertTriangle className="h-4 w-4 text-red-500" />}
                <p className={cn('text-sm font-medium', restoreResult.success ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400')}>
                  {restoreResult.success
                    ? 'Safe additive restore completed! All queries have been refreshed.'
                    : 'Restore encountered an error.'}
                </p>
              </div>
              {restoreResult.error && (
                <p className="text-xs text-red-600 dark:text-red-400 mt-1 ml-6">{restoreResult.error}</p>
              )}
            </div>
          )}

          {getLastRestoreTime() && (
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              Last restore: {fmtDateTime(getLastRestoreTime())}
            </p>
          )}
        </CardContent>
      </Card>

      <RestoreConfirmDialog
        open={restoreDialog}
        onConfirm={handleConfirmRestore}
        onCancel={() => setRestoreDialog(false)}
        meta={uploadedBackup?._meta || null}
      />
    </div>
  )
}

// ─── Main SettingsPage ───────────────────────────────────────────────────────
export default function SettingsPage() {
  const { user, profile, changePassword } = useAuth()
  const { layout, setLayout } = useNavLayout()
  const { lang, setLang } = useLang()
  const { theme, setTheme } = useTheme()
  const qc = useQueryClient()
  const [showAddCategory, setShowAddCategory] = useState(false)
  const [categoryName, setCategoryName]       = useState('')
  const [showAddUser, setShowAddUser]         = useState(false)

  const isAdmin          = profile?.role === 'admin'
  const isAdminOrManager = profile?.role === 'admin' || profile?.role === 'manager'

  // ── Change Password state (requires current password re-authentication) ───
  const [pwForm, setPwForm] = useState({ currentPw: '', newPw: '', confirmPw: '' })
  const [showCurrentPw, setShowCurrentPw] = useState(false)
  const [showNewPw, setShowNewPw]         = useState(false)
  const [showConfirmPw, setShowConfirmPw] = useState(false)
  const [pwLoading, setPwLoading]         = useState(false)

  const { data: categories = [] } = useQuery({ queryKey: ['expense-categories'], queryFn: () => expensesApi.getCategories().then(r => r.data || []) })
  const { data: users = [] }      = useQuery({
    queryKey: ['users'],
    queryFn: () => supabase.from('user_profiles').select('*').order('created_at', { ascending: true }).then(r => r.data || []),
    enabled: isAdmin,
  })

  const addCategory = useMutation({
    mutationFn: async () => {
      const clean = categoryName.trim().slice(0, 80)
      if (!clean) throw new Error('Category name is required')
      const { data, error } = await supabase.from('expense_categories').insert({ name: clean }).select().single()
      if (error) throw new Error('Could not add category. Check permissions or duplicate name.')
      return data
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['expense-categories'] }); toast.success('Category added'); setShowAddCategory(false); setCategoryName('') },
    onError: (e) => toast.error(e.message),
  })

  const updateUserProfile = useMutation({
    mutationFn: async ({ id, patch }) => {
      if (id === user?.id && (patch.is_active === false || (patch.role && patch.role !== 'admin'))) {
        throw new Error('You cannot demote or deactivate your own administrator account.')
      }
      const allowedPatch = {}
      if (patch.role && ['admin', 'manager', 'staff'].includes(patch.role)) allowedPatch.role = patch.role
      if (typeof patch.is_active === 'boolean') allowedPatch.is_active = patch.is_active
      const { error } = await supabase.from('user_profiles').update(allowedPatch).eq('id', id)
      if (error) throw new Error('Failed to update user permissions.')
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] })
      toast.success('User permissions updated')
    },
    onError: (e) => toast.error(e.message || 'Failed to update user'),
  })

  const roleColors = { admin: 'default', manager: 'secondary', staff: 'outline' }

  async function handleChangePassword() {
    const { currentPw, newPw, confirmPw } = pwForm
    if (!currentPw || !newPw || !confirmPw) { toast.error('Please fill in current and new password fields.'); return }
    if (newPw.length < 10) { toast.error('New password must be at least 10 characters.'); return }
    if (newPw !== confirmPw) { toast.error('Passwords do not match. Please re-enter.'); return }
    if (currentPw === newPw) { toast.error('New password must be different from current password.'); return }
    setPwLoading(true)
    try {
      await changePassword(currentPw, newPw)
      toast.success('Password updated successfully!')
      setPwForm({ currentPw: '', newPw: '', confirmPw: '' })
    } catch (err) {
      if (err.message?.includes('DEMO_MODE')) {
        toast.info('Password change is disabled in Demo/Preview mode.', { duration: 5000 })
      } else {
        toast.error(err.message || 'Failed to update password. Please try again.')
      }
    } finally {
      setPwLoading(false)
    }
  }

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">{t('settings', lang)}</h1>

      <Tabs defaultValue="profile">
        <TabsList className="mb-6 flex-wrap h-auto gap-1">
          <TabsTrigger value="profile"><User className="h-4 w-4 mr-1" />{t('my_profile', lang)}</TabsTrigger>
          <TabsTrigger value="categories"><Settings className="h-4 w-4 mr-1" />{t('categories', lang)}</TabsTrigger>
          {profile?.role === 'admin' && <TabsTrigger value="users"><Shield className="h-4 w-4 mr-1" />{t('users', lang)}</TabsTrigger>}
          <TabsTrigger value="navigation"><Smartphone className="h-4 w-4 mr-1" />{t('navigation', lang)}</TabsTrigger>
          <TabsTrigger value="language"><Languages className="h-4 w-4 mr-1" />{t('language', lang)}</TabsTrigger>
          <TabsTrigger value="appearance"><Sun className="h-4 w-4 mr-1" />Appearance</TabsTrigger>
          {isAdmin && <TabsTrigger value="backup"><HardDrive className="h-4 w-4 mr-1" />{t('backup_restore', lang)}</TabsTrigger>}
        </TabsList>

        {/* Profile tab */}
        <TabsContent value="profile">
          <div className="space-y-5 max-w-md">
            <Card>
              <CardHeader><CardTitle>My Profile</CardTitle><CardDescription>Your account information</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                <div className="p-4 bg-muted/30 rounded-lg space-y-2">
                  <div><p className="text-xs text-muted-foreground">Full Name</p><p className="font-semibold">{profile?.full_name || 'N/A'}</p></div>
                  <div><p className="text-xs text-muted-foreground">Email</p><p className="font-medium">{user?.email}</p></div>
                  <div><p className="text-xs text-muted-foreground">Role</p><Badge variant={roleColors[profile?.role] || 'outline'} className="capitalize">{profile?.role}</Badge></div>
                  {profile?.phone && <div><p className="text-xs text-muted-foreground">Phone</p><p>{profile.phone}</p></div>}
                </div>
                <div className="p-4 bg-blue-500/10 border border-blue-500/20 rounded-lg">
                  <p className="text-sm text-blue-700 dark:text-blue-300 font-medium">Database: Supabase</p>
                  <p className="text-xs text-muted-foreground mt-1">Connected to your live Supabase PostgreSQL project.</p>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Lock className="h-5 w-5 text-muted-foreground" />
                  Change Password
                </CardTitle>
                <CardDescription>Verify your current password and enter a strong new password (at least 10 characters).</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1">
                  <Label htmlFor="current-pw">Current Password</Label>
                  <div className="relative">
                    <Input
                      id="current-pw"
                      type={showCurrentPw ? 'text' : 'password'}
                      placeholder="Enter current password"
                      value={pwForm.currentPw}
                      onChange={e => setPwForm(f => ({ ...f, currentPw: e.target.value }))}
                      className="pr-10"
                      autoComplete="current-password"
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => setShowCurrentPw(v => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {showCurrentPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="new-pw">New Password</Label>
                  <div className="relative">
                    <Input
                      id="new-pw"
                      type={showNewPw ? 'text' : 'password'}
                      placeholder="At least 10 characters"
                      value={pwForm.newPw}
                      onChange={e => setPwForm(f => ({ ...f, newPw: e.target.value }))}
                      className="pr-10"
                      autoComplete="new-password"
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => setShowNewPw(v => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {showNewPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="confirm-pw">Confirm New Password</Label>
                  <div className="relative">
                    <Input
                      id="confirm-pw"
                      type={showConfirmPw ? 'text' : 'password'}
                      placeholder="Re-enter new password"
                      value={pwForm.confirmPw}
                      onChange={e => setPwForm(f => ({ ...f, confirmPw: e.target.value }))}
                      className="pr-10"
                      autoComplete="new-password"
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => setShowConfirmPw(v => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {showConfirmPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {pwForm.newPw && pwForm.newPw.length < 10 && (
                  <p className="text-xs text-destructive">Password must be at least 10 characters.</p>
                )}
                {pwForm.newPw && pwForm.confirmPw && pwForm.newPw !== pwForm.confirmPw && (
                  <p className="text-xs text-destructive">Passwords do not match.</p>
                )}
                {pwForm.newPw && pwForm.confirmPw && pwForm.newPw === pwForm.confirmPw && pwForm.newPw.length >= 10 && (
                  <p className="text-xs text-green-600">✓ Passwords match</p>
                )}

                <Button className="w-full" onClick={handleChangePassword} disabled={pwLoading}>
                  {pwLoading ? 'Updating Password...' : 'Update Password'}
                </Button>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Categories tab */}
        <TabsContent value="categories">
          <Card className="max-w-lg">
            <CardHeader className="flex flex-row items-center justify-between">
              <div><CardTitle>Expense Categories</CardTitle><CardDescription>Manage expense categories</CardDescription></div>
              {isAdminOrManager && <Button size="sm" onClick={() => setShowAddCategory(true)}><Plus className="h-4 w-4 mr-1" />Add</Button>}
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-2">
                {categories.map(c => (
                  <div key={c.id} className="p-3 bg-muted/30 rounded-lg text-sm font-medium">{c.name}</div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Users tab (admin only) */}
        {isAdmin && (
          <TabsContent value="users">
            <Card className="max-w-2xl">
              <CardHeader className="flex flex-row items-center justify-between gap-3">
                <div><CardTitle>System Users</CardTitle><CardDescription>Manage staff roles and active access</CardDescription></div>
                <Button size="sm" variant="outline" onClick={() => setShowAddUser(true)}><Plus className="h-4 w-4 mr-1" />Invite / Add Staff</Button>
              </CardHeader>
              <CardContent className="space-y-3">
                {users.map(u => {
                  const isSelf = u.id === user?.id
                  const active = u.is_active !== false
                  return (
                    <div key={u.id} className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg border">
                      <div>
                        <p className="font-medium">
                          {u.full_name}
                          {isSelf && <span className="text-xs text-muted-foreground ml-1.5">(You)</span>}
                        </p>
                        {u.phone && <p className="text-sm text-muted-foreground">{u.phone}</p>}
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={`Role for ${u.full_name}`}
                          disabled={isSelf || updateUserProfile.isPending}
                          value={u.role || 'staff'}
                          onChange={e => updateUserProfile.mutate({ id: u.id, patch: { role: e.target.value } })}
                          className="h-8 rounded-md border border-input bg-background px-2 text-xs capitalize"
                        >
                          <option value="staff">Staff</option>
                          <option value="manager">Manager</option>
                          <option value="admin">Admin</option>
                        </select>
                        <Badge variant={active ? (roleColors[u.role] || 'outline') : 'destructive'} className="capitalize">
                          {active ? 'Active' : 'Inactive'}
                        </Badge>
                        {!isSelf && (
                          <Button
                            type="button"
                            size="sm"
                            variant={active ? 'outline' : 'default'}
                            disabled={updateUserProfile.isPending}
                            onClick={() => updateUserProfile.mutate({ id: u.id, patch: { is_active: !active } })}
                            className="h-8 text-xs"
                          >
                            {active ? 'Deactivate' : 'Activate'}
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {/* Navigation tab */}
        <TabsContent value="navigation">
          <Card className="max-w-md">
            <CardHeader>
              <CardTitle>Navigation Layout</CardTitle>
              <CardDescription>Choose your preferred navigation style. Saved automatically and persists across sessions.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {[
                { value: 'sidebar', label: 'Sidebar Navigation', desc: 'Traditional side panel with all modules always visible. Best for desktop.', icon: PanelLeft },
                { value: 'bottom', label: 'Bottom Navigation', desc: 'Mobile-friendly bottom bar with 5 quick-access tabs. Use ☰ for other modules.', icon: Smartphone },
              ].map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => { setLayout(opt.value); toast.success(`Switched to ${opt.label}`) }}
                  className={cn(
                    'w-full text-left p-4 rounded-lg border-2 transition-colors',
                    layout === opt.value ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50'
                  )}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <opt.icon className={cn('h-5 w-5', layout === opt.value ? 'text-primary' : 'text-muted-foreground')} />
                      <p className="font-semibold text-sm">{opt.label}</p>
                    </div>
                    {layout === opt.value && <span className="text-primary text-xs font-medium">✓ Active</span>}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1 ml-7">{opt.desc}</p>
                </button>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Language tab */}
        <TabsContent value="language">
          <Card className="max-w-md">
            <CardHeader>
              <CardTitle>{t('language_pref', lang)}</CardTitle>
              <CardDescription>{t('language_desc', lang)}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {[
                { value: 'en', label: 'English', flag: '🇬🇧', desc: 'All text in English' },
                { value: 'hi', label: 'हिंदी (Hindi)', flag: '🇮🇳', desc: 'सभी टेक्स्ट हिंदी में' },
                { value: 'hl', label: 'Hinglish', flag: '🇮🇳', desc: 'Hindi in Roman letters' },
              ].map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => { setLang(opt.value); toast.success(`Language changed to ${opt.label}`) }}
                  className={cn(
                    'w-full text-left p-4 rounded-lg border-2 transition-colors',
                    lang === opt.value ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50'
                  )}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-xl">{opt.flag}</span>
                      <p className="font-semibold text-sm">{opt.label}</p>
                    </div>
                    {lang === opt.value && <span className="text-primary text-xs font-medium">✓ Active</span>}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1 ml-8">{opt.desc}</p>
                </button>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Appearance tab */}
        <TabsContent value="appearance">
          <Card className="max-w-md">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Sun className="h-5 w-5 text-muted-foreground" />
                Appearance &amp; Theme
              </CardTitle>
              <CardDescription>
                Choose Light or Dark Mode. Your selection is saved and persists across sessions.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {[
                { value: 'light', label: 'Light Mode', desc: 'Clean, bright interface. Best for well-lit environments.', icon: Sun },
                { value: 'dark',  label: 'Dark Mode',  desc: 'Premium dark theme. Easy on eyes in low-light conditions.', icon: Moon },
              ].map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => { setTheme(opt.value); toast.success(`Switched to ${opt.label}`) }}
                  className={cn(
                    'w-full text-left p-4 rounded-lg border-2 transition-colors',
                    theme === opt.value ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50'
                  )}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <opt.icon className={cn('h-5 w-5', theme === opt.value ? 'text-primary' : 'text-muted-foreground')} />
                      <p className="font-semibold text-sm">{opt.label}</p>
                    </div>
                    {theme === opt.value && <span className="text-primary text-xs font-medium">✓ Active</span>}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1 ml-7">{opt.desc}</p>
                </button>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Backup & Restore tab (strictly Admin only) */}
        {isAdmin && (
          <TabsContent value="backup">
            <BackupRestoreTabFull isAdmin={isAdmin} />
          </TabsContent>
        )}
      </Tabs>

      {/* Add Category Dialog */}
      <Dialog open={showAddCategory} onOpenChange={setShowAddCategory}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Add Expense Category</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label>Category Name *</Label><Input value={categoryName} onChange={e => setCategoryName(e.target.value)} placeholder="e.g. Vehicle Repair" maxLength={80} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAddCategory(false)}>Cancel</Button>
            <Button onClick={() => { if (!categoryName.trim()) { toast.error('Name required'); return } addCategory.mutate() }} disabled={addCategory.isPending}>Add</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Safe Admin Staff Provisioning Guide Dialog (never exposes service_role key in browser) */}
      <Dialog open={showAddUser} onOpenChange={setShowAddUser}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Invite or Add a Staff Account</DialogTitle></DialogHeader>
          <div className="space-y-3 text-sm text-muted-foreground">
            <p>
              For production security, user account creation is performed server-side in Supabase Auth so privileged
              service keys are never exposed in the browser.
            </p>
            <ol className="list-decimal list-inside space-y-1.5 text-foreground text-xs bg-muted/40 p-3 rounded-lg border">
              <li>Open <strong>Supabase Dashboard → Authentication → Users</strong>.</li>
              <li>Click <strong>Invite User</strong> or <strong>Add User → Create New User</strong>.</li>
              <li>Keep <em>Allow new users to sign up</em> turned <strong>OFF</strong> under Authentication → Providers.</li>
              <li>The user automatically receives a least-privilege <strong>Staff</strong> profile here, where you can promote them to <strong>Manager</strong> or <strong>Admin</strong> or deactivate them anytime.</li>
            </ol>
          </div>
          <DialogFooter>
            <Button onClick={() => setShowAddUser(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
