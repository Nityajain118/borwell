// ─────────────────────────────────────────────────────────────────────────────
//  Live Supabase Backup, CSV Export & Safe Additive Restore Engine
//  Kushwaha Borewell Management System
//
//  • Exports REAL live records from Supabase (never mockData).
//  • Computes a SHA-256 integrity checksum over the exported payload.
//  • Validates uploaded backup files (structure, version, table schemas, checksum).
//  • Restores strictly in foreign-key dependency order using non-destructive
//    `upsert(..., { onConflict: 'id', ignoreDuplicates: true })` so existing
//    production rows are NEVER wiped or overwritten.
// ─────────────────────────────────────────────────────────────────────────────

import { supabase } from './supabase'
import { todayLocalISO } from './format'

const APP_NAME       = 'Kushwaha Borewell Management System'
const BACKUP_VERSION = '2.0'
const SCHEMA_VERSION = '2026.12'
export const MAX_BACKUP_FILE_BYTES = 25 * 1024 * 1024 // 25 MB upload safety cap
const MAX_TOTAL_BACKUP_ROWS = 250_000

// Strict per-table column whitelists to prevent mass-assignment / prototype pollution on restore
const TABLE_ALLOWED_COLUMNS = {
  customers:              new Set(['id','name','mobile','alt_mobile','address','village','district','notes','is_active','created_at','updated_at']),
  vehicles:               new Set(['id','reg_number','name','make_model','year','is_active','notes','created_at','updated_at']),
  drivers:                new Set(['id','name','mobile','license_no','vehicle_id','is_active','created_at','updated_at']),
  fuel_suppliers:         new Set(['id','name','contact','address','is_active','created_at']),
  expense_categories:     new Set(['id','name','created_at']),
  pipe_categories:        new Set(['id','name','description','is_active','created_at']),
  pipe_types:             new Set(['id','category_id','name','size','length_per_piece','unit','specifications','sort_order','is_predefined','is_active','created_at']),
  pipe_stock_master:      new Set(['id','pipe_type_id','total_qty','updated_at']),
  pipe_stock_godown:      new Set(['id','pipe_type_id','current_qty','updated_at']),
  pipe_stock_vehicle:     new Set(['id','vehicle_id','pipe_type_id','current_qty','updated_at']),
  borewell_jobs:          new Set(['id','job_number','customer_id','vehicle_id','driver_id','job_date','location','village','district','status','total_depth_ft','water_found','water_depth_ft','casing_depth_ft','notes','drilling_start_date','completion_date','drilling_rate_mode','drilling_rate','drilling_amount','rate_slabs','materials','discount','created_by','created_at','updated_at']),
  job_pipe_usage:         new Set(['id','job_id','vehicle_id','pipe_type_id','quantity_used','quantity_returned','quantity_damaged','notes','created_at']),
  pipe_transactions:      new Set(['id','pipe_type_id','txn_type','quantity','unit','txn_date','source_location','source_vehicle_id','dest_location','dest_vehicle_id','job_id','reference_note','txn_ref','client_request_id','created_by','created_at']),
  invoices:               new Set(['id','invoice_number','job_id','customer_id','vehicle_id','invoice_date','total_depth_ft','rate_per_foot','basic_amount','additional_total','discount','final_amount','notes','line_items','status','created_by','created_at','updated_at']),
  invoice_charges:        new Set(['id','invoice_id','description','amount']),
  payments:               new Set(['id','invoice_id','customer_id','payment_date','amount','payment_mode','payment_type','reference_no','notes','created_by','created_at']),
  fuel_entries:           new Set(['id','vehicle_id','supplier_id','entry_date','quantity_litres','rate_per_litre','total_amount','payment_mode','amount_paid','fuel_type','notes','created_by','client_request_id','is_deleted','deleted_at','deleted_by','created_at','updated_at']),
  fuel_supplier_payments: new Set(['id','supplier_id','payment_date','amount','payment_mode','reference_no','notes','created_by','created_at']),
  expenses:               new Set(['id','vehicle_id','category_id','expense_date','amount','description','payment_mode','created_by','created_at','updated_at']),
  vehicle_owner_payments: new Set(['id','vehicle_id','amount','payment_date','payment_mode','notes','created_at']),
}

async function assertAdminAccess() {
  const { data: sessionData } = await supabase.auth.getSession()
  const uid = sessionData?.session?.user?.id
  if (!uid) {
    throw new Error('Authentication required for backup and restore operations.')
  }
  const { data: profile, error } = await supabase
    .from('user_profiles')
    .select('role, is_active')
    .eq('id', uid)
    .maybeSingle()
  if (error || !profile || profile.is_active === false || profile.role !== 'admin') {
    throw new Error('Administrator privileges are required for backup and restore operations.')
  }
}

// Tables in strict Foreign-Key parent -> child restore order
const BACKUP_TABLES = [
  { key: 'customers',              table: 'customers',              label: 'Customers',              optional: false },
  { key: 'vehicles',               table: 'vehicles',               label: 'Vehicles',               optional: false },
  { key: 'drivers',                table: 'drivers',                label: 'Drivers',                optional: false },
  { key: 'fuel_suppliers',         table: 'fuel_suppliers',         label: 'Fuel Suppliers',         optional: false },
  { key: 'expense_categories',     table: 'expense_categories',     label: 'Expense Categories',     optional: false },
  { key: 'pipe_categories',        table: 'pipe_categories',        label: 'Pipe Categories',        optional: false },
  { key: 'pipe_types',             table: 'pipe_types',             label: 'Pipe Types',             optional: false },
  { key: 'pipe_stock_master',      table: 'pipe_stock_master',      label: 'Godown / Master Stock',  optional: false },
  { key: 'pipe_stock_godown',      table: 'pipe_stock_godown',      label: 'Godown Stock (006)',     optional: true  },
  { key: 'pipe_stock_vehicle',     table: 'pipe_stock_vehicle',     label: 'Vehicle Pipe Stock',     optional: false },
  { key: 'borewell_jobs',          table: 'borewell_jobs',          label: 'Borewell Jobs',          optional: false },
  { key: 'job_pipe_usage',         table: 'job_pipe_usage',         label: 'Job Pipe Usage',         optional: false },
  { key: 'pipe_transactions',      table: 'pipe_transactions',      label: 'Pipe Transactions',      optional: false },
  { key: 'invoices',               table: 'invoices',               label: 'Invoices',               optional: false },
  { key: 'invoice_charges',        table: 'invoice_charges',        label: 'Invoice Charges',        optional: false },
  { key: 'payments',               table: 'payments',               label: 'Payments',               optional: false },
  { key: 'fuel_entries',           table: 'fuel_entries',           label: 'Fuel Entries',           optional: false },
  { key: 'fuel_supplier_payments', table: 'fuel_supplier_payments', label: 'Fuel Supplier Payments', optional: false },
  { key: 'expenses',               table: 'expenses',               label: 'Expenses',               optional: false },
  { key: 'vehicle_owner_payments', table: 'vehicle_owner_payments', label: 'Owner Settlements',      optional: true  },
]

function isMissingTableError(error) {
  if (!error) return false
  const msg = String(error.message || '')
  return error.code === '42P01' || error.code === 'PGRST205' || msg.includes('Could not find the table') || msg.includes('does not exist')
}

async function computeSha256(str) {
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    const buf = new TextEncoder().encode(str)
    const digest = await crypto.subtle.digest('SHA-256', buf)
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('')
  }
  // Simple fallback hash for non-WebCrypto runtimes
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return 'fnv1a-' + (h >>> 0).toString(16)
}

/**
 * Fetch exact live row counts for every backup table in Supabase.
 */
export async function fetchLiveRecordCounts() {
  await assertAdminAccess()
  const results = await Promise.all(
    BACKUP_TABLES.map(async (t) => {
      const { count, error } = await supabase
        .from(t.table)
        .select('id', { count: 'exact', head: true })
      if (error) {
        if (t.optional || isMissingTableError(error)) return [t.key, null]
        throw new Error(`Failed reading ${t.table}: ${error.message}`)
      }
      return [t.key, count ?? 0]
    })
  )
  const counts = {}
  for (const [k, c] of results) {
    if (c !== null) counts[k] = c
  }
  return counts
}

/**
 * Build a complete, checksummed JSON backup directly from live Supabase tables.
 */
export async function buildBackupObject() {
  await assertAdminAccess()
  const now = new Date().toISOString()
  const data = {}
  const record_counts = {}

  const fetched = await Promise.all(
    BACKUP_TABLES.map(async (t) => {
      const { data: rows, error } = await supabase.from(t.table).select('*')
      if (error) {
        if (t.optional || isMissingTableError(error)) {
          return { key: t.key, rows: null }
        }
        throw new Error(`Backup failed on "${t.table}": ${error.message}`)
      }
      return { key: t.key, rows: rows || [] }
    })
  )

  for (const item of fetched) {
    if (item.rows !== null) {
      data[item.key] = item.rows
      record_counts[item.key] = item.rows.length
    }
  }

  const checksum = await computeSha256(JSON.stringify(data))

  return {
    _meta: {
      app:            APP_NAME,
      source:         'supabase_live',
      backup_version: BACKUP_VERSION,
      schema_version: SCHEMA_VERSION,
      created_at:     now,
      checksum_sha256: checksum,
      record_counts,
    },
    ...data,
  }
}

/**
 * Trigger a browser download of the live Supabase JSON backup file.
 */
export async function downloadBackupJSON() {
  const backup   = await buildBackupObject()
  const json     = JSON.stringify(backup, null, 2)
  const blob     = new Blob([json], { type: 'application/json;charset=utf-8' })
  const url      = URL.createObjectURL(blob)
  const dateStr  = todayLocalISO()
  const filename = `kushwaha-borewell-backup-${dateStr}.json`

  const a    = document.createElement('a')
  a.href     = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)

  try { localStorage.setItem('borwell_last_backup', new Date().toISOString()) } catch {}
  return { filename, counts: backup._meta.record_counts }
}

export function getLastBackupTime() {
  try { return localStorage.getItem('borwell_last_backup') || null } catch { return null }
}

export function getLastRestoreTime() {
  try { return localStorage.getItem('borwell_last_restore') || null } catch { return null }
}

// ─── LIVE CSV EXPORT PER MODULE ──────────────────────────────────────────────

function escapeCSVCell(val) {
  if (val === null || val === undefined) return ''
  let str = String(val)
  // Guard against spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return '"' + str.replace(/"/g, '""') + '"'
  }
  return str
}

function toCSV(rows, columns) {
  const header = columns.map(c => escapeCSVCell(c.label)).join(',')
  const body   = (rows || []).map(row =>
    columns.map(c => escapeCSVCell(typeof c.get === 'function' ? c.get(row) : row[c.key])).join(',')
  )
  return [header, ...body].join('\n')
}

function triggerCSVDownload(csvStr, filename) {
  const blob = new Blob(['\uFEFF' + csvStr], { type: 'text/csv;charset=utf-8' })
  const url  = URL.createObjectURL(blob)
  const a    = document.createElement('a')
  a.href     = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export const CSV_MODULES = {
  customers: {
    label: 'Customers',
    fetch: () => supabase.from('customers').select('*').order('name'),
    columns: [
      { label: 'Name',       key: 'name' },
      { label: 'Mobile',     key: 'mobile' },
      { label: 'Alt Mobile', key: 'alt_mobile' },
      { label: 'Village',    key: 'village' },
      { label: 'District',   key: 'district' },
      { label: 'Active',     get: r => r.is_active ? 'Yes' : 'No' },
      { label: 'Notes',      key: 'notes' },
    ],
  },
  vehicles: {
    label: 'Vehicles',
    fetch: () => supabase.from('vehicles').select('*').order('name'),
    columns: [
      { label: 'Name',       key: 'name' },
      { label: 'Reg Number', key: 'reg_number' },
      { label: 'Make',       key: 'make' },
      { label: 'Model',      key: 'model' },
      { label: 'Year',       key: 'year' },
      { label: 'Active',     get: r => r.is_active ? 'Yes' : 'No' },
    ],
  },
  jobs: {
    label: 'Borewell Jobs',
    fetch: () => supabase.from('borewell_jobs').select('*, customers(name), vehicles(name)').order('job_date', { ascending: false }),
    columns: [
      { label: 'Job Number',   key: 'job_number' },
      { label: 'Date',         key: 'job_date' },
      { label: 'Customer',     get: r => r.customers?.name || '' },
      { label: 'Vehicle',      get: r => r.vehicles?.name || '' },
      { label: 'Village',      key: 'village' },
      { label: 'Depth (ft)',   key: 'total_depth_ft' },
      { label: 'Status',       key: 'status' },
      { label: 'Notes',        key: 'notes' },
    ],
  },
  invoices: {
    label: 'Invoices',
    fetch: () => supabase.from('invoices').select('*, customers(name), vehicles(name)').order('invoice_date', { ascending: false }),
    columns: [
      { label: 'Invoice Number', key: 'invoice_number' },
      { label: 'Date',           key: 'invoice_date' },
      { label: 'Customer',       get: r => r.customers?.name || '' },
      { label: 'Vehicle',        get: r => r.vehicles?.name || '' },
      { label: 'Basic Amount',   key: 'basic_amount' },
      { label: 'Additional',     key: 'additional_total' },
      { label: 'Discount',       key: 'discount' },
      { label: 'Final Amount',   key: 'final_amount' },
      { label: 'Status',         key: 'status' },
    ],
  },
  payments: {
    label: 'Payments',
    fetch: () => supabase.from('payments').select('*, customers(name), invoices(invoice_number)').order('payment_date', { ascending: false }),
    columns: [
      { label: 'Date',        key: 'payment_date' },
      { label: 'Customer',    get: r => r.customers?.name || '' },
      { label: 'Invoice',     get: r => r.invoices?.invoice_number || '' },
      { label: 'Amount (INR)',key: 'amount' },
      { label: 'Mode',        key: 'payment_mode' },
      { label: 'Reference',   key: 'reference_no' },
      { label: 'Notes',       key: 'notes' },
    ],
  },
  fuel: {
    label: 'Fuel Entries',
    fetch: () => supabase.from('fuel_entries').select('*, vehicles(name), fuel_suppliers(name)').order('entry_date', { ascending: false }),
    columns: [
      { label: 'Date',          key: 'entry_date' },
      { label: 'Vehicle',       get: r => r.vehicles?.name || '' },
      { label: 'Supplier',      get: r => r.fuel_suppliers?.name || '' },
      { label: 'Litres',        key: 'quantity_litres' },
      { label: 'Rate / L',      key: 'rate_per_litre' },
      { label: 'Total Amount',  key: 'total_amount' },
      { label: 'Mode',          key: 'payment_mode' },
      { label: 'Notes',         key: 'notes' },
    ],
  },
  expenses: {
    label: 'Expenses',
    fetch: async () => {
      const res = await supabase.from('expenses').select('*, vehicles(name), expense_categories(name)').order('expense_date', { ascending: false })
      if (res.error) return res
      return { ...res, data: (res.data || []).filter(e => !String(e.description || '').trim().toUpperCase().startsWith('[DELETED]')) }
    },
    columns: [
      { label: 'Date',         key: 'expense_date' },
      { label: 'Category',     get: r => r.expense_categories?.name || '' },
      { label: 'Vehicle',      get: r => r.vehicles?.name || 'General' },
      { label: 'Amount (INR)', key: 'amount' },
      { label: 'Mode',         key: 'payment_mode' },
      { label: 'Description',  key: 'description' },
    ],
  },
}

export async function exportModuleCSV(moduleKey) {
  await assertAdminAccess()
  const mod = CSV_MODULES[moduleKey]
  if (!mod) throw new Error(`Unknown export module: ${moduleKey}`)
  const { data, error } = await mod.fetch()
  if (error) throw new Error(error.message || `Failed exporting ${mod.label}`)
  const rows = data || []
  const csv  = toCSV(rows, mod.columns)
  const filename = `kushwaha-${moduleKey}-${todayLocalISO()}.csv`
  triggerCSVDownload(csv, filename)
  return rows.length
}

// ─── VALIDATION & SAFE ADDITIVE RESTORE ──────────────────────────────────────

const REQUIRED_BACKUP_KEYS = ['customers', 'vehicles', 'invoices', 'payments', 'fuel_entries', 'expenses']

/**
 * Validate a parsed JSON backup object (structure + SHA-256 checksum if present).
 */
export async function validateBackup(obj) {
  const errors   = []
  const warnings = []

  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { valid: false, errors: ['Backup file must be a JSON object.'], warnings, meta: null }
  }

  if (!obj._meta || typeof obj._meta !== 'object') {
    errors.push('Missing _meta header — not a valid Kushwaha Borewell backup.')
  } else if (obj._meta.source !== 'supabase_live') {
    warnings.push('Legacy demo-format backup detected (pre-v2.0). Verify records carefully before restoring.')
  }

  for (const key of REQUIRED_BACKUP_KEYS) {
    if (!Array.isArray(obj[key])) {
      errors.push(`Missing or invalid "${key}" array in backup file.`)
    }
  }

  let totalRows = 0
  for (const t of BACKUP_TABLES) {
    if (Array.isArray(obj[t.key])) totalRows += obj[t.key].length
  }
  if (totalRows > MAX_TOTAL_BACKUP_ROWS) {
    errors.push(`Backup exceeds maximum allowed row count (${MAX_TOTAL_BACKUP_ROWS}).`)
  }

  // Require integrity checksum on v2.0+ live backups (and verify whenever present)
  if (errors.length === 0) {
    const isLiveV2 = obj._meta?.source === 'supabase_live'
    const providedHash = obj._meta?.checksum_sha256
    if (isLiveV2 && (!providedHash || typeof providedHash !== 'string')) {
      errors.push('Missing SHA-256 integrity checksum on v2.0 backup file.')
    } else if (providedHash) {
      const payloadData = {}
      for (const t of BACKUP_TABLES) {
        if (Array.isArray(obj[t.key])) payloadData[t.key] = obj[t.key]
      }
      const actual = await computeSha256(JSON.stringify(payloadData))
      if (actual !== providedHash) {
        errors.push('Backup file checksum mismatch — file may be corrupted or modified.')
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    meta: obj._meta || null,
  }
}

/**
 * Non-destructive additive restore to Supabase in strict FK dependency order.
 * Inserts missing records using `ignoreDuplicates: true` (never wipes live rows).
 */
export async function restoreFromBackup(backupObj) {
  await assertAdminAccess()
  const check = await validateBackup(backupObj)
  if (!check.valid) {
    return { success: false, error: check.errors.join(' '), restoredCounts: null }
  }

  const restoredCounts = {}
  const skippedTables  = []

  for (const t of BACKUP_TABLES) {
    const rows = backupObj[t.key]
    if (!Array.isArray(rows) || rows.length === 0) {
      restoredCounts[t.key] = 0
      continue
    }

    const allowedSet = TABLE_ALLOWED_COLUMNS[t.table]

    // Strictly whitelist allowed columns & strip prototype/nested object keys
    const cleanRows = rows
      .filter(row => row && typeof row === 'object' && !Array.isArray(row))
      .map(row => {
        const out = Object.create(null)
        for (const [k, v] of Object.entries(row)) {
          if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue
          if (allowedSet && !allowedSet.has(k)) continue
          if (v !== null && typeof v === 'object' && !Array.isArray(v)) continue
          out[k] = v
        }
        return { ...out }
      })
      .filter(row => Object.keys(row).length > 0)

    // Batch in chunks of 200 for reliability
    for (let i = 0; i < cleanRows.length; i += 200) {
      const chunk = cleanRows.slice(i, i + 200)
      const { error } = await supabase
        .from(t.table)
        .upsert(chunk, { onConflict: 'id', ignoreDuplicates: true })

      if (error) {
        if (t.optional || isMissingTableError(error)) {
          skippedTables.push(t.table)
          break
        }
        return {
          success: false,
          error: `Restore stopped at "${t.label}": ${error.message}`,
          restoredCounts,
        }
      }
    }
    restoredCounts[t.key] = cleanRows.length
  }

  try { localStorage.setItem('borwell_last_restore', new Date().toISOString()) } catch {}
  return { success: true, error: null, restoredCounts, skippedTables }
}
