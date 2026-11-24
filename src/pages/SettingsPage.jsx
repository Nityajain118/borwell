import React, { useState, useRef, useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/contexts/AuthContext'
import { useNavLayout } from '@/contexts/NavLayoutContext'
import { supabase } from '@/lib/supabase'
import { expensesApi } from '@/lib/api'
import {
  downloadBackupJSON, exportModuleCSV, validateBackup,
  restoreFromBackup, getLastBackupTime, getLastRestoreTime,
  buildBackupObject, CSV_MODULES,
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
  Download, Upload, FileJson, FileSpreadsheet, Clock,
  CheckCircle2, AlertTriangle, RefreshCw, Database,
  HardDrive, Info, ChevronDown, ChevronUp, Languages,
  Eye, EyeOff, Lock, Sun, Moon, BarChart3, Percent, TrendingUp,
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

// ─── Backup & Restore Tab ────────────────────────────────────────────────────
function BackupRestoreTab() {
  const fileRef = useRef(null)

  // Backup state
  const [backing,    setBacking]    = useState(false)
  const [lastBackup, setLastBackup] = useState(getLastBackupTime)

  // CSV export state
  const [csvModule,     setCsvModule]     = useState('customers')
  const [exportingCSV,  setExportingCSV]  = useState(false)

  // Restore state
  const [uploadedFile,   setUploadedFile]   = useState(null)
  const [uploadedBackup, setUploadedBackup] = useState(null)   // parsed object
  const [validation,     setValidation]     = useState(null)   // { valid, errors, warnings, meta }
  const [restoreDialog,  setRestoreDialog]  = useState(false)
  const [restoring,      setRestoring]      = useState(false)
  const [restoreResult,  setRestoreResult]  = useState(null)   // { success, restoredCounts, error }
  const [showDetails,    setShowDetails]    = useState(false)

  // ── Full JSON Backup ────────────────────────────────────────────────────
  function handleFullBackup() {
    setBacking(true)
    try {
      const filename = downloadBackupJSON()
      const now = new Date().toISOString()
      setLastBackup(now)
      toast.success(`Backup downloaded: ${filename}`)
    } catch (e) {
      toast.error('Backup failed: ' + e.message)
    } finally {
      setBacking(false)
    }
  }

  // ── CSV Export ──────────────────────────────────────────────────────────
  function handleCSVExport() {
    setExportingCSV(true)
    try {
      const count = exportModuleCSV(csvModule)
      toast.success(`Exported ${count} records to CSV`)
    } catch (e) {
      toast.error('CSV export failed: ' + e.message)
    } finally {
      setExportingCSV(false)
    }
  }

  // ── File Upload & Validation ────────────────────────────────────────────
  const handleFileChange = useCallback((e) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.name.endsWith('.json')) {
      toast.error('Please upload a .json backup file')
      return
    }
    setUploadedFile(file)
    setValidation(null)
    setRestoreResult(null)

    const reader = new FileReader()
    reader.onload = (evt) => {
      try {
        const obj = JSON.parse(evt.target.result)
        const val = validateBackup(obj)
        setUploadedBackup(obj)
        setValidation(val)
        if (val.valid) {
          toast.success('Backup file validated successfully')
        } else {
          toast.error('Invalid backup file — see errors below')
        }
      } catch {
        setValidation({ valid: false, errors: ['File is not valid JSON.'], warnings: [], meta: null })
        setUploadedBackup(null)
        toast.error('Could not parse file as JSON')
      }
    }
    reader.readAsText(file, 'utf-8')
    // Reset input so the same file can be re-selected
    e.target.value = ''
  }, [])

  // ── Restore ─────────────────────────────────────────────────────────────
  function handleRestoreConfirm() {
    if (!uploadedBackup) return
    setRestoring(true)
    setRestoreDialog(false)
    try {
      const result = restoreFromBackup(uploadedBackup)
      setRestoreResult(result)
      if (result.success) {
        toast.success('Data restored successfully! Please refresh the page to see updated data.')
      } else {
        toast.error('Restore failed — data was rolled back. No data was lost.')
      }
    } catch (e) {
      setRestoreResult({ success: false, error: e.message, restoredCounts: null })
      toast.error('Restore failed: ' + e.message)
    } finally {
      setRestoring(false)
    }
  }

  // ── Current data summary ─────────────────────────────────────────────────
  const currentCounts = (() => {
    try {
      return buildBackupObject()._meta.record_counts
    } catch { return {} }
  })()

  const csvModuleList = Object.entries(CSV_MODULES).map(([key, mod]) => ({ key, label: mod.label }))

  return (
    <div className="space-y-6 max-w-3xl">

      {/* ── Info Banner ──────────────────────────────────────────────── */}
      <div className="flex items-start gap-3 p-4 rounded-lg bg-blue-50 border border-blue-100">
        <Info className="h-5 w-5 text-blue-500 shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-medium text-blue-800">About Backup & Restore</p>
          <p className="text-xs text-blue-600 mt-0.5">
            Full JSON Backup exports all application data in a single file for complete restoration.
            CSV Export is for viewing data in Excel or Sheets.
            Restoring a backup replaces all current data — always backup first.
          </p>
        </div>
      </div>

      {/* ── 1. Full System Backup ─────────────────────────────────────── */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-primary/10">
              <HardDrive className="h-5 w-5 text-primary" />
            </div>
            <div>
              <CardTitle className="text-base">Full System Backup</CardTitle>
              <CardDescription>Download all application data as a single JSON file</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Current data summary */}
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
            {Object.entries(currentCounts).map(([key, count]) => (
              <div key={key} className="p-2 rounded-md bg-muted/40 text-center">
                <p className="text-lg font-bold text-foreground">{count}</p>
                <p className="text-xs text-muted-foreground capitalize leading-tight">
                  {key.replace(/_/g, ' ')}
                </p>
              </div>
            ))}
          </div>

          {/* Last backup info */}
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Clock className="h-4 w-4" />
            <span>Last backup: <span className="font-medium text-foreground">{fmtDateTime(lastBackup)}</span></span>
          </div>

          <div className="flex items-center gap-3 pt-1">
            <Button onClick={handleFullBackup} disabled={backing} className="gap-2">
              <Download className="h-4 w-4" />
              {backing ? 'Preparing...' : 'Download JSON Backup'}
            </Button>
            <span className="text-xs text-muted-foreground flex items-center gap-1">
              <FileJson className="h-3.5 w-3.5" /> .json · All {Object.values(currentCounts).reduce((a,b)=>a+b,0)} records
            </span>
          </div>
        </CardContent>
      </Card>

      {/* ── 2. CSV Export ─────────────────────────────────────────────── */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-green-500/10">
              <FileSpreadsheet className="h-5 w-5 text-green-600" />
            </div>
            <div>
              <CardTitle className="text-base">Export Data (CSV)</CardTitle>
              <CardDescription>Export individual modules to Excel / Google Sheets</CardDescription>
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
                    ? 'border-green-500 bg-green-50 text-green-700'
                    : 'border-border hover:bg-muted/50 text-foreground'
                )}
              >
                {csvModule === key && <CheckCircle2 className="h-3.5 w-3.5 inline mr-1 text-green-600" />}
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 pt-1">
            <Button
              variant="outline"
              onClick={handleCSVExport}
              disabled={exportingCSV}
              className="gap-2 border-green-500 text-green-700 hover:bg-green-50"
            >
              <Download className="h-4 w-4" />
              {exportingCSV ? 'Exporting...' : `Export ${CSV_MODULES[csvModule]?.label} CSV`}
            </Button>
            <span className="text-xs text-muted-foreground">Excel & Sheets compatible · UTF-8</span>
          </div>
        </CardContent>
      </Card>

      {/* ── 3. Restore Backup ─────────────────────────────────────────── */}
      <Card className="border-orange-200">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-orange-500/10">
              <Upload className="h-5 w-5 text-orange-600" />
            </div>
            <div>
              <CardTitle className="text-base">Restore Backup</CardTitle>
              <CardDescription>Upload a JSON backup file to restore all application data</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">

          {/* Warning */}
          <div className="flex items-start gap-2 p-3 rounded-lg bg-orange-50 border border-orange-100">
            <AlertTriangle className="h-4 w-4 text-orange-500 shrink-0 mt-0.5" />
            <p className="text-xs text-orange-700">
              <strong>Warning:</strong> Restoring a backup will replace all current customers, jobs, invoices,
              payments, vehicles, fuel, inventory, and expense records.
              Make sure to <strong>download a backup first</strong> if you want to keep existing data.
            </p>
          </div>

          {/* File upload */}
          <div>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
            />
            <Button
              variant="outline"
              onClick={() => fileRef.current?.click()}
              className="gap-2"
            >
              <Upload className="h-4 w-4" />
              {uploadedFile ? `📄 ${uploadedFile.name}` : 'Choose Backup File (.json)'}
            </Button>
          </div>

          {/* Validation result */}
          {validation && (
            <div className={cn(
              'rounded-lg border p-3 space-y-2',
              validation.valid ? 'border-green-200 bg-green-50' : 'border-red-200 bg-red-50'
            )}>
              <div className="flex items-center gap-2">
                {validation.valid
                  ? <CheckCircle2 className="h-4 w-4 text-green-600" />
                  : <AlertTriangle className="h-4 w-4 text-red-500" />}
                <p className={cn('text-sm font-medium', validation.valid ? 'text-green-700' : 'text-red-700')}>
                  {validation.valid ? 'Backup file is valid and ready to restore' : 'Invalid backup file'}
                </p>
              </div>

              {validation.errors.map((e, i) => (
                <p key={i} className="text-xs text-red-600 ml-6">✗ {e}</p>
              ))}
              {validation.warnings.map((w, i) => (
                <p key={i} className="text-xs text-orange-600 ml-6">⚠ {w}</p>
              ))}

              {/* Backup metadata */}
              {validation.meta && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowDetails(d => !d)}
                    className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground mt-1"
                  >
                    {showDetails ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                    {showDetails ? 'Hide' : 'Show'} backup details
                  </button>
                  {showDetails && (
                    <div className="mt-2 ml-6 space-y-1 text-xs text-muted-foreground">
                      <p>Created: <span className="font-medium text-foreground">{fmtDateTime(validation.meta.created_at)}</span></p>
                      <p>Backup version: <span className="font-medium text-foreground">{validation.meta.backup_version}</span></p>
                      <p>Schema version: <span className="font-medium text-foreground">{validation.meta.schema_version}</span></p>
                      {validation.meta.record_counts && (
                        <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 mt-1">
                          {Object.entries(validation.meta.record_counts).map(([k, v]) => (
                            <p key={k}>{k.replace(/_/g, ' ')}: <span className="font-medium text-foreground">{v}</span></p>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Restore button */}
          {validation?.valid && (
            <Button
              variant="destructive"
              onClick={() => setRestoreDialog(true)}
              disabled={restoring}
              className="gap-2"
            >
              <RefreshCw className={cn('h-4 w-4', restoring && 'animate-spin')} />
              {restoring ? 'Restoring...' : 'Restore This Backup'}
            </Button>
          )}

          {/* Restore result */}
          {restoreResult && (
            <div className={cn(
              'rounded-lg border p-3',
              restoreResult.success ? 'border-green-200 bg-green-50' : 'border-red-200 bg-red-50'
            )}>
              <div className="flex items-center gap-2">
                {restoreResult.success
                  ? <CheckCircle2 className="h-4 w-4 text-green-600" />
                  : <AlertTriangle className="h-4 w-4 text-red-500" />}
                <p className={cn('text-sm font-medium', restoreResult.success ? 'text-green-700' : 'text-red-700')}>
                  {restoreResult.success
                    ? '✓ Restore completed successfully. Refresh the page to see updated data.'
                    : '✗ Restore failed — all data was rolled back safely.'}
                </p>
              </div>
              {restoreResult.error && (
                <p className="text-xs text-red-600 mt-1 ml-6">{restoreResult.error}</p>
              )}
              {restoreResult.success && (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-2 ml-6 gap-1"
                  onClick={() => window.location.reload()}
                >
                  <RefreshCw className="h-3 w-3" /> Refresh Page
                </Button>
              )}
            </div>
          )}

          {/* Last restore info */}
          {getLastRestoreTime() && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Clock className="h-3.5 w-3.5" />
              Last restore: {fmtDateTime(getLastRestoreTime())}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

// ─── Restore Confirmation Dialog ─────────────────────────────────────────────
function RestoreConfirmDialog({ open, onConfirm, onCancel, meta }) {
  return (
    <Dialog open={open} onOpenChange={v => !v && onCancel()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-5 w-5" /> Confirm Restore
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <p>You are about to <strong>replace all current data</strong> with the contents of this backup:</p>
          {meta?.created_at && (
            <div className="p-3 rounded-lg bg-muted/50 text-xs space-y-1">
              <p>Backup date: <strong>{fmtDateTime(meta.created_at)}</strong></p>
              <p>Backup version: <strong>{meta.backup_version}</strong></p>
              {meta.record_counts && (
                <p>Records: <strong>{Object.values(meta.record_counts).reduce((a,b)=>a+b,0)} total</strong></p>
              )}
            </div>
          )}
          <p className="text-orange-700 font-medium">
            ⚠ This cannot be undone. Make sure you have downloaded a backup of the current data first.
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>Cancel</Button>
          <Button variant="destructive" onClick={onConfirm}>Yes, Restore Now</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── BackupRestoreTabWithDialog — wraps state for confirm dialog ─────────────
function BackupRestoreTabFull() {
  const [restoreDialog,  setRestoreDialog]  = useState(false)
  const [pendingBackup,  setPendingBackup]  = useState(null)
  const [restoring,      setRestoring]      = useState(false)
  const [restoreResult,  setRestoreResult]  = useState(null)

  // We pass setRestoreDialog up from child via callback pattern
  // For simplicity, the dialog lives here and child refs a callback
  const triggerRestore = useCallback((backupObj) => {
    setPendingBackup(backupObj)
    setRestoreDialog(true)
  }, [])

  function handleConfirm() {
    if (!pendingBackup) return
    setRestoring(true)
    setRestoreDialog(false)
    try {
      const result = restoreFromBackup(pendingBackup)
      setRestoreResult(result)
      if (result.success) {
        toast.success('Data restored successfully! Refresh the page to see updated data.')
      } else {
        toast.error('Restore failed — data was rolled back. No data was lost.')
      }
    } catch (e) {
      setRestoreResult({ success: false, error: e.message, restoredCounts: null })
      toast.error('Restore failed: ' + e.message)
    } finally {
      setRestoring(false)
      setPendingBackup(null)
    }
  }

  return (
    <>
      <BackupRestoreTabInner
        onRequestRestore={triggerRestore}
        restoring={restoring}
        externalRestoreResult={restoreResult}
      />
      <RestoreConfirmDialog
        open={restoreDialog}
        onConfirm={handleConfirm}
        onCancel={() => { setRestoreDialog(false); setPendingBackup(null) }}
        meta={pendingBackup?._meta || null}
      />
    </>
  )
}

// ─── Inner tab component that accepts onRequestRestore callback ──────────────
function BackupRestoreTabInner({ onRequestRestore, restoring, externalRestoreResult }) {
  const fileRef = useRef(null)

  const [backing,        setBacking]        = useState(false)
  const [lastBackup,     setLastBackup]     = useState(getLastBackupTime)
  const [csvModule,      setCsvModule]      = useState('customers')
  const [exportingCSV,   setExportingCSV]   = useState(false)
  const [uploadedFile,   setUploadedFile]   = useState(null)
  const [uploadedBackup, setUploadedBackup] = useState(null)
  const [validation,     setValidation]     = useState(null)
  const [showDetails,    setShowDetails]    = useState(false)

  function handleFullBackup() {
    setBacking(true)
    try {
      const filename = downloadBackupJSON()
      setLastBackup(new Date().toISOString())
      toast.success(`Backup downloaded: ${filename}`)
    } catch (e) {
      toast.error('Backup failed: ' + e.message)
    } finally {
      setBacking(false)
    }
  }

  function handleCSVExport() {
    setExportingCSV(true)
    try {
      const count = exportModuleCSV(csvModule)
      toast.success(`Exported ${count} records to CSV`)
    } catch (e) {
      toast.error('CSV export failed: ' + e.message)
    } finally {
      setExportingCSV(false)
    }
  }

  const handleFileChange = useCallback((e) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.name.endsWith('.json')) {
      toast.error('Please upload a .json backup file'); return
    }
    setUploadedFile(file)
    setValidation(null)
    const reader = new FileReader()
    reader.onload = (evt) => {
      try {
        const obj = JSON.parse(evt.target.result)
        const val = validateBackup(obj)
        setUploadedBackup(obj)
        setValidation(val)
        if (val.valid) toast.success('Backup file is valid ✓')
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

  const currentCounts = (() => {
    try { return buildBackupObject()._meta.record_counts } catch { return {} }
  })()
  const csvModuleList = Object.entries(CSV_MODULES).map(([key, mod]) => ({ key, label: mod.label }))

  return (
    <div className="space-y-6 max-w-3xl">

      {/* Info banner */}
      <div className="flex items-start gap-3 p-4 rounded-lg bg-blue-50 border border-blue-100">
        <Info className="h-5 w-5 text-blue-500 shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-medium text-blue-800">About Backup & Restore</p>
          <p className="text-xs text-blue-600 mt-0.5">
            <strong>JSON Backup</strong> — exports all data for complete restoration.
            <strong> CSV Export</strong> — for viewing in Excel / Sheets (read-only).
            <strong> Restore</strong> — replaces all current data with the backup. Always backup first.
          </p>
        </div>
      </div>

      {/* ── Card 1: Full Backup ───────────────────────────────────────── */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-primary/10 shrink-0">
              <HardDrive className="h-5 w-5 text-primary" />
            </div>
            <div>
              <CardTitle className="text-base">Full System Backup</CardTitle>
              <CardDescription>Download all data as a single .json backup file</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Record counts grid */}
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
            {Object.entries(currentCounts).map(([key, count]) => (
              <div key={key} className="p-2 rounded-md bg-muted/40 text-center">
                <p className="text-base font-bold">{count}</p>
                <p className="text-xs text-muted-foreground capitalize leading-tight mt-0.5">
                  {key.replace(/_/g, ' ')}
                </p>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Clock className="h-4 w-4" />
            Last backup: <span className="font-medium text-foreground ml-1">{fmtDateTime(lastBackup)}</span>
          </div>

          <Button onClick={handleFullBackup} disabled={backing} className="gap-2">
            <Download className="h-4 w-4" />
            {backing ? 'Preparing...' : 'Download JSON Backup'}
          </Button>
        </CardContent>
      </Card>

      {/* ── Card 2: CSV Export ────────────────────────────────────────── */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-green-500/10 shrink-0">
              <FileSpreadsheet className="h-5 w-5 text-green-600" />
            </div>
            <div>
              <CardTitle className="text-base">Export Data (CSV)</CardTitle>
              <CardDescription>Export any module to Excel-compatible CSV</CardDescription>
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
                    ? 'border-green-500 bg-green-50 text-green-700'
                    : 'border-border hover:bg-muted/50'
                )}
              >
                {csvModule === key && <CheckCircle2 className="h-3.5 w-3.5 inline mr-1 text-green-600" />}
                {label}
              </button>
            ))}
          </div>

          <Button
            variant="outline"
            onClick={handleCSVExport}
            disabled={exportingCSV}
            className="gap-2 border-green-500 text-green-700 hover:bg-green-50 hover:text-green-800"
          >
            <Download className="h-4 w-4" />
            {exportingCSV ? 'Exporting...' : `Export "${CSV_MODULES[csvModule]?.label}" CSV`}
          </Button>
        </CardContent>
      </Card>

      {/* ── Card 3: Restore ───────────────────────────────────────────── */}
      <Card className="border-orange-200">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-orange-500/10 shrink-0">
              <Database className="h-5 w-5 text-orange-600" />
            </div>
            <div>
              <CardTitle className="text-base">Restore from Backup</CardTitle>
              <CardDescription>Upload a .json backup to restore all application data</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">

          {/* Warning */}
          <div className="flex items-start gap-2 p-3 rounded-lg bg-orange-50 border border-orange-200">
            <AlertTriangle className="h-4 w-4 text-orange-500 shrink-0 mt-0.5" />
            <p className="text-xs text-orange-800">
              <strong>Caution:</strong> Restoring will replace ALL current customers, jobs, invoices, payments,
              vehicles, fuel, inventory, and expense data with the backup's contents.
              An automatic pre-restore safety snapshot is taken; if anything fails the data is rolled back.
            </p>
          </div>

          {/* Upload */}
          <input ref={fileRef} type="file" accept=".json,application/json" onChange={handleFileChange} className="hidden" />
          <Button variant="outline" onClick={() => fileRef.current?.click()} className="gap-2">
            <Upload className="h-4 w-4" />
            {uploadedFile ? `📄 ${uploadedFile.name}` : 'Choose Backup File (.json)'}
          </Button>

          {/* Validation */}
          {validation && (
            <div className={cn(
              'rounded-lg border p-3 space-y-1.5',
              validation.valid ? 'border-green-200 bg-green-50' : 'border-red-200 bg-red-50'
            )}>
              <div className="flex items-center gap-2">
                {validation.valid
                  ? <CheckCircle2 className="h-4 w-4 text-green-600 shrink-0" />
                  : <AlertTriangle className="h-4 w-4 text-red-500 shrink-0" />}
                <p className={cn('text-sm font-semibold', validation.valid ? 'text-green-700' : 'text-red-700')}>
                  {validation.valid ? 'Valid backup — ready to restore' : 'Invalid backup file'}
                </p>
              </div>
              {validation.errors.map((e, i) => <p key={i} className="text-xs text-red-600 ml-6">✗ {e}</p>)}
              {validation.warnings.map((w, i) => <p key={i} className="text-xs text-orange-600 ml-6">⚠ {w}</p>)}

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

          {/* Restore button */}
          {validation?.valid && (
            <Button
              variant="destructive"
              onClick={() => onRequestRestore(uploadedBackup)}
              disabled={restoring}
              className="gap-2"
            >
              <RefreshCw className={cn('h-4 w-4', restoring && 'animate-spin')} />
              {restoring ? 'Restoring...' : 'Restore This Backup'}
            </Button>
          )}

          {/* Result */}
          {externalRestoreResult && (
            <div className={cn(
              'rounded-lg border p-3',
              externalRestoreResult.success ? 'border-green-200 bg-green-50' : 'border-red-200 bg-red-50'
            )}>
              <div className="flex items-center gap-2">
                {externalRestoreResult.success
                  ? <CheckCircle2 className="h-4 w-4 text-green-600" />
                  : <AlertTriangle className="h-4 w-4 text-red-500" />}
                <p className={cn('text-sm font-medium', externalRestoreResult.success ? 'text-green-700' : 'text-red-700')}>
                  {externalRestoreResult.success
                    ? 'Restore completed! Refresh the page to see the restored data.'
                    : 'Restore failed — data was safely rolled back.'}
                </p>
              </div>
              {externalRestoreResult.error && (
                <p className="text-xs text-red-600 mt-1 ml-6">{externalRestoreResult.error}</p>
              )}
              {externalRestoreResult.success && (
                <Button size="sm" variant="outline" className="mt-2 ml-6 gap-1" onClick={() => window.location.reload()}>
                  <RefreshCw className="h-3 w-3" /> Refresh Page Now
                </Button>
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
    </div>
  )
}

// ─── Profit Margin Settings ───────────────────────────────────────────────────
function ProfitMarginTab() {
  const STORAGE_KEY = 'borwell_profit_margin'
  const [saved, setSaved] = useState(() => {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || { margin: 15 } } catch { return { margin: 15 } }
  })
  const [customValue, setCustomValue] = useState(saved.margin.toString())
  const [selected, setSelected] = useState(() => {
    const presets = [10, 15, 20]
    return presets.includes(saved.margin) ? saved.margin : 'custom'
  })

  function save(margin) {
    const val = { margin: Number(margin) }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(val))
    setSaved(val)
    toast.success(`Profit margin set to ${margin}%`)
  }

  function handlePreset(v) {
    setSelected(v)
    setCustomValue(v.toString())
    save(v)
  }

  function handleCustomSave() {
    const val = parseFloat(customValue)
    if (!val || val <= 0 || val > 100) { toast.error('Enter a valid percentage between 1 and 100'); return }
    save(val)
  }

  return (
    <div className="max-w-lg space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <BarChart3 className="h-5 w-5 text-primary" />
            Profit Margin Settings
          </CardTitle>
          <CardDescription>
            Configure your estimated profit margin. Used on the Dashboard to calculate Estimated Net Profit.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label className="text-sm font-medium">Select Profit Margin %</Label>
            <div className="grid grid-cols-3 gap-3">
              {[10, 15, 20].map(v => (
                <button
                  key={v}
                  type="button"
                  onClick={() => handlePreset(v)}
                  className={cn(
                    'flex flex-col items-center justify-center p-4 rounded-xl border-2 transition-all',
                    selected === v ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50'
                  )}
                >
                  <Percent className="h-5 w-5 mb-1 text-muted-foreground" />
                  <span className="text-xl font-bold">{v}%</span>
                  {selected === v && <span className="text-[10px] text-primary font-medium mt-1">✓ Active</span>}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label>Custom Percentage</Label>
            <div className="flex gap-2">
              <Input
                type="number"
                min="1" max="100" step="0.1"
                value={customValue}
                onChange={e => { setCustomValue(e.target.value); setSelected('custom') }}
                placeholder="e.g. 12.5"
                className="flex-1"
              />
              <span className="flex items-center px-3 text-muted-foreground font-medium">%</span>
              <Button onClick={handleCustomSave} variant="outline">Save</Button>
            </div>
          </div>

          {/* Current setting summary */}
          <div className="rounded-lg bg-muted/40 p-4 space-y-1">
            <p className="text-sm font-medium">Currently Configured: <span className="text-primary font-bold">{saved.margin}%</span></p>
            <p className="text-xs text-muted-foreground">
              Example: If Total Billed = ₹1,00,000 → Gross Profit = ₹{(100000 * saved.margin / 100).toLocaleString('en-IN')}
            </p>
            <p className="text-xs text-muted-foreground">
              Net Profit = Gross Profit − Total Business Expenses
            </p>
          </div>

          <div className="text-xs text-muted-foreground border border-dashed border-muted-foreground/30 rounded-lg p-3">
            ⚠️ <strong>Note:</strong> This is an <em>estimated</em> profit margin, not actual job-level profitability.
            It represents the assumed profit percentage on total revenue. Actual profit may vary based on real costs.
          </div>
        </CardContent>
      </Card>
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
  const [userForm, setUserForm] = useState({ email: '', password: '', full_name: '', role: 'staff', phone: '' })
  const setUf = (k, v) => setUserForm(f => ({ ...f, [k]: v }))

  // ── Change Password state ─────────────────────────────────────────────────
  const [pwForm, setPwForm] = useState({ newPw: '', confirmPw: '' })
  const [showNewPw, setShowNewPw]         = useState(false)
  const [showConfirmPw, setShowConfirmPw] = useState(false)
  const [pwLoading, setPwLoading]         = useState(false)

  const { data: categories = [] } = useQuery({ queryKey: ['expense-categories'], queryFn: () => expensesApi.getCategories().then(r => r.data || []) })
  const { data: users = [] }      = useQuery({ queryKey: ['users'], queryFn: () => supabase.from('user_profiles').select('*').then(r => r.data || []) })

  const addCategory = useMutation({
    mutationFn: () => supabase.from('expense_categories').insert({ name: categoryName }).select().single(),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['expense-categories'] }); toast.success('Category added'); setShowAddCategory(false); setCategoryName('') },
    onError: (e) => toast.error(e.message),
  })

  const addUser = useMutation({
    mutationFn: async ({ email, password, full_name, role, phone }) => {
      const { data, error } = await supabase.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name } })
      if (error) throw error
      await supabase.from('user_profiles').insert({ id: data.user.id, full_name, role, phone })
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['users'] }); toast.success('User created'); setShowAddUser(false); setUserForm({ email: '', password: '', full_name: '', role: 'staff', phone: '' }) },
    onError: (e) => toast.error(e.message || 'Failed to create user. Admin API may require service key.'),
  })

  const roleColors = { admin: 'default', manager: 'secondary', staff: 'outline' }

  async function handleChangePassword() {
    const { newPw, confirmPw } = pwForm
    if (!newPw || !confirmPw) { toast.error('Please fill in both password fields.'); return }
    if (newPw.length < 6) { toast.error('Password must be at least 6 characters.'); return }
    if (newPw !== confirmPw) { toast.error('Passwords do not match. Please re-enter.'); return }
    setPwLoading(true)
    try {
      await changePassword(newPw)
      toast.success('Password updated successfully!')
      setPwForm({ newPw: '', confirmPw: '' })
    } catch (err) {
      // Show a helpful, friendly message for demo mode
      if (err.message?.includes('DEMO_MODE')) {
        toast.info('Password change is disabled in Demo/Preview mode. Connect your Supabase project to enable this.', { duration: 5000 })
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
          <TabsTrigger value="profit"><BarChart3 className="h-4 w-4 mr-1" />Profit Margin</TabsTrigger>
          <TabsTrigger value="backup"><HardDrive className="h-4 w-4 mr-1" />{t('backup_restore', lang)}</TabsTrigger>
        </TabsList>

        {/* Profile tab */}
        <TabsContent value="profile">
          <div className="space-y-5 max-w-md">

            {/* ── Account Info Card ── */}
            <Card>
              <CardHeader><CardTitle>My Profile</CardTitle><CardDescription>Your account information</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                <div className="p-4 bg-muted/30 rounded-lg space-y-2">
                  <div><p className="text-xs text-muted-foreground">Full Name</p><p className="font-semibold">{profile?.full_name || 'N/A'}</p></div>
                  <div><p className="text-xs text-muted-foreground">Email</p><p className="font-medium">{user?.email}</p></div>
                  <div><p className="text-xs text-muted-foreground">Role</p><Badge variant={roleColors[profile?.role] || 'outline'} className="capitalize">{profile?.role}</Badge></div>
                  {profile?.phone && <div><p className="text-xs text-muted-foreground">Phone</p><p>{profile.phone}</p></div>}
                </div>
                <div className="p-4 bg-blue-50 rounded-lg">
                  <p className="text-sm text-blue-700 font-medium">Database: Supabase</p>
                  <p className="text-xs text-blue-600 mt-1">Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file to connect to your Supabase project.</p>
                </div>
              </CardContent>
            </Card>

            {/* ── Change Password Card ── */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Lock className="h-5 w-5 text-muted-foreground" />
                  Change Password
                </CardTitle>
                <CardDescription>Update your login password. Use at least 6 characters.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* New Password */}
                <div className="space-y-1">
                  <Label htmlFor="new-pw">New Password</Label>
                  <div className="relative">
                    <Input
                      id="new-pw"
                      type={showNewPw ? 'text' : 'password'}
                      placeholder="Enter new password"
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
                      {showNewPw
                        ? <EyeOff className="h-4 w-4" />
                        : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {/* Confirm Password */}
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
                      {showConfirmPw
                        ? <EyeOff className="h-4 w-4" />
                        : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {/* Strength hint */}
                {pwForm.newPw && pwForm.newPw.length < 6 && (
                  <p className="text-xs text-destructive">Password must be at least 6 characters.</p>
                )}
                {pwForm.newPw && pwForm.confirmPw && pwForm.newPw !== pwForm.confirmPw && (
                  <p className="text-xs text-destructive">Passwords do not match.</p>
                )}
                {pwForm.newPw && pwForm.confirmPw && pwForm.newPw === pwForm.confirmPw && pwForm.newPw.length >= 6 && (
                  <p className="text-xs text-green-600">✓ Passwords match</p>
                )}

                <Button
                  className="w-full"
                  onClick={handleChangePassword}
                  disabled={pwLoading}
                >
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
              <Button size="sm" onClick={() => setShowAddCategory(true)}><Plus className="h-4 w-4 mr-1" />Add</Button>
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
        {profile?.role === 'admin' && (
          <TabsContent value="users">
            <Card className="max-w-2xl">
              <CardHeader className="flex flex-row items-center justify-between">
                <div><CardTitle>System Users</CardTitle><CardDescription>Manage user accounts</CardDescription></div>
                <Button size="sm" onClick={() => setShowAddUser(true)}><Plus className="h-4 w-4 mr-1" />Add User</Button>
              </CardHeader>
              <CardContent className="space-y-3">
                {users.map(u => (
                  <div key={u.id} className="flex items-center justify-between p-3 rounded-lg border">
                    <div>
                      <p className="font-medium">{u.full_name}</p>
                      {u.phone && <p className="text-sm text-muted-foreground">{u.phone}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={roleColors[u.role] || 'outline'} className="capitalize">{u.role}</Badge>
                      {!u.is_active && <Badge variant="destructive">Inactive</Badge>}
                    </div>
                  </div>
                ))}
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
                {
                  value: 'light',
                  label: 'Light Mode',
                  desc: 'Clean, bright interface. Best for well-lit environments.',
                  icon: Sun,
                },
                {
                  value: 'dark',
                  label: 'Dark Mode',
                  desc: 'Premium dark theme. Easy on eyes in low-light conditions.',
                  icon: Moon,
                },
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

        {/* Profit Margin Settings tab */}
        <TabsContent value="profit">
          <ProfitMarginTab />
        </TabsContent>

        {/* Backup & Restore tab */}
        <TabsContent value="backup">
          <BackupRestoreTabFull />
        </TabsContent>
      </Tabs>

      {/* Add Category Dialog */}
      <Dialog open={showAddCategory} onOpenChange={setShowAddCategory}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Add Expense Category</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label>Category Name *</Label><Input value={categoryName} onChange={e => setCategoryName(e.target.value)} placeholder="e.g. Vehicle Repair" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAddCategory(false)}>Cancel</Button>
            <Button onClick={() => { if (!categoryName) { toast.error('Name required'); return } addCategory.mutate() }} disabled={addCategory.isPending}>Add</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add User Dialog */}
      <Dialog open={showAddUser} onOpenChange={setShowAddUser}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Add New User</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label>Full Name *</Label><Input value={userForm.full_name} onChange={e => setUf('full_name', e.target.value)} placeholder="User's full name" /></div>
            <div className="space-y-1"><Label>Email *</Label><Input type="email" value={userForm.email} onChange={e => setUf('email', e.target.value)} placeholder="user@example.com" /></div>
            <div className="space-y-1"><Label>Password *</Label><Input type="password" value={userForm.password} onChange={e => setUf('password', e.target.value)} placeholder="At least 8 characters" /></div>
            <div className="space-y-1"><Label>Phone</Label><Input value={userForm.phone} onChange={e => setUf('phone', e.target.value)} placeholder="Phone number" /></div>
            <div className="space-y-1">
              <Label>Role</Label>
              <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={userForm.role} onChange={e => setUf('role', e.target.value)}>
                <option value="staff">Staff</option>
                <option value="manager">Manager</option>
                <option value="admin">Admin</option>
              </select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAddUser(false)}>Cancel</Button>
            <Button onClick={() => { if (!userForm.full_name || !userForm.email || !userForm.password) { toast.error('All fields required'); return } addUser.mutate(userForm) }} disabled={addUser.isPending}>{addUser.isPending ? 'Creating...' : 'Create User'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
