// ─────────────────────────────────────────────────────────────────────────────
//  Backup & Restore Engine  –  Borwell Drilling Management System
//  Works in DEMO_MODE (in-memory store) and Supabase mode.
//  All data comes directly from the live `store` object in mockData.js.
// ─────────────────────────────────────────────────────────────────────────────

import { store, mockDrivers, mockExpenseCategories } from './mockData'

const APP_NAME    = 'Borwell Drilling Management System'
const BACKUP_VERSION = '1.0'
const SCHEMA_VERSION = '2024.11'

// ─── BACKUP ──────────────────────────────────────────────────────────────────

/**
 * Build a complete JSON backup of the live in-memory store.
 * Returns a plain JS object (not yet serialised).
 */
export function buildBackupObject() {
  const now = new Date().toISOString()
  return {
    _meta: {
      app:            APP_NAME,
      backup_version: BACKUP_VERSION,
      schema_version: SCHEMA_VERSION,
      created_at:     now,
      record_counts: {
        customers:         store.customers.length,
        vehicles:          store.vehicles.length,
        drivers:           mockDrivers.length,
        fuel_suppliers:    store.fuelSuppliers.length,
        fuel_entries:      store.fuelEntries.length,
        supplier_payments: store.supplierPayments.length,
        jobs:              store.jobs.length,
        invoices:          store.invoices.length,
        payments:          store.payments.length,
        expenses:          store.expenses.length,
        pipe_categories:   store.pipeCategories.length,
        pipe_types:        store.pipeTypes.length,
        stock_master:      store.stockMaster.length,
        vehicle_stock:     store.vehicleStock.length,
        pipe_transactions: store.pipeTransactions.length,
        expense_categories: mockExpenseCategories.length,
      },
    },
    customers:          JSON.parse(JSON.stringify(store.customers)),
    vehicles:           JSON.parse(JSON.stringify(store.vehicles)),
    drivers:            JSON.parse(JSON.stringify(mockDrivers)),
    fuel_suppliers:     JSON.parse(JSON.stringify(store.fuelSuppliers)),
    fuel_entries:       JSON.parse(JSON.stringify(store.fuelEntries)),
    supplier_payments:  JSON.parse(JSON.stringify(store.supplierPayments)),
    jobs:               JSON.parse(JSON.stringify(store.jobs)),
    invoices:           JSON.parse(JSON.stringify(store.invoices)),
    payments:           JSON.parse(JSON.stringify(store.payments)),
    expenses:           JSON.parse(JSON.stringify(store.expenses)),
    expense_categories: JSON.parse(JSON.stringify(mockExpenseCategories)),
    pipe_categories:    JSON.parse(JSON.stringify(store.pipeCategories)),
    pipe_types:         JSON.parse(JSON.stringify(store.pipeTypes)),
    stock_master:       JSON.parse(JSON.stringify(store.stockMaster)),
    vehicle_stock:      JSON.parse(JSON.stringify(store.vehicleStock)),
    pipe_transactions:  JSON.parse(JSON.stringify(store.pipeTransactions)),
  }
}

/**
 * Trigger a browser download of the backup JSON file.
 * Returns the filename used.
 */
export function downloadBackupJSON() {
  const backup   = buildBackupObject()
  const json     = JSON.stringify(backup, null, 2)
  const blob     = new Blob([json], { type: 'application/json;charset=utf-8' })
  const url      = URL.createObjectURL(blob)
  const dateStr  = new Date().toISOString().slice(0, 10)
  const filename = `borwell-backup-${dateStr}.json`

  const a  = document.createElement('a')
  a.href   = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)

  // Persist last-backup timestamp in localStorage
  localStorage.setItem('borwell_last_backup', new Date().toISOString())

  return filename
}

export function getLastBackupTime() {
  return localStorage.getItem('borwell_last_backup') || null
}

// ─── CSV EXPORT ───────────────────────────────────────────────────────────────

/**
 * Convert an array of objects to a properly-escaped CSV string.
 * Handles commas, double-quotes, newlines, and UTF-8.
 */
function toCSV(rows, columns) {
  if (!rows || rows.length === 0) return columns.map(c => c.label).join(',') + '\n'

  const escape = (val) => {
    if (val === null || val === undefined) return ''
    const str = String(val)
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return '"' + str.replace(/"/g, '""') + '"'
    }
    return str
  }

  const header = columns.map(c => escape(c.label)).join(',')
  const body   = rows.map(row =>
    columns.map(c => escape(typeof c.get === 'function' ? c.get(row) : row[c.key])).join(',')
  )
  return [header, ...body].join('\n')
}

function triggerCSVDownload(csvStr, filename) {
  // BOM for Excel UTF-8 compatibility
  const bom  = '\uFEFF'
  const blob = new Blob([bom + csvStr], { type: 'text/csv;charset=utf-8' })
  const url  = URL.createObjectURL(blob)
  const a    = document.createElement('a')
  a.href     = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

const CSV_MODULES = {
  customers: {
    label:   'Customers',
    getData: () => store.customers,
    columns: [
      { label: 'ID',         key: 'id' },
      { label: 'Name',       key: 'name' },
      { label: 'Mobile',     key: 'mobile' },
      { label: 'Alt Mobile', key: 'alt_mobile' },
      { label: 'Village',    key: 'village' },
      { label: 'Notes',      key: 'notes' },
      { label: 'Active',     get: r => r.is_active ? 'Yes' : 'No' },
      { label: 'Created At', key: 'created_at' },
    ],
  },
  vehicles: {
    label:   'Vehicles',
    getData: () => store.vehicles,
    columns: [
      { label: 'ID',           key: 'id' },
      { label: 'Name',         key: 'name' },
      { label: 'Reg Number',   key: 'reg_number' },
      { label: 'Make',         key: 'make' },
      { label: 'Model',        key: 'model' },
      { label: 'Year',         key: 'year' },
      { label: 'Active',       get: r => r.is_active ? 'Yes' : 'No' },
    ],
  },
  jobs: {
    label:   'Borewell Jobs',
    getData: () => store.jobs,
    columns: [
      { label: 'Job Number',      key: 'job_number' },
      { label: 'Customer',        get: r => r.customers?.name || r.customer_id },
      { label: 'Vehicle',         get: r => r.vehicles?.name || r.vehicle_id || '' },
      { label: 'Job Date',        key: 'job_date' },
      { label: 'Location',        key: 'location' },
      { label: 'Village',         key: 'village' },
      { label: 'Total Depth (ft)',key: 'total_depth_ft' },
      { label: 'Water Depth (ft)',key: 'water_depth_ft' },
      { label: 'Casing Depth (ft)',key: 'casing_depth_ft' },
      { label: 'Status',          key: 'status' },
      { label: 'Notes',           key: 'notes' },
      { label: 'Created At',      key: 'created_at' },
    ],
  },
  fuel: {
    label:   'Fuel Records',
    getData: () => store.fuelEntries,
    columns: [
      { label: 'ID',              key: 'id' },
      { label: 'Vehicle',         get: r => r.vehicles?.name || r.vehicle_id },
      { label: 'Supplier',        get: r => r.fuel_suppliers?.name || r.supplier_id || '' },
      { label: 'Date',            key: 'entry_date' },
      { label: 'Litres',          key: 'quantity_litres' },
      { label: 'Rate/Litre (₹)',  key: 'rate_per_litre' },
      { label: 'Total Amount (₹)',key: 'total_amount' },
      { label: 'Payment Type',    key: 'payment_type' },
      { label: 'Amount Paid (₹)', key: 'amount_paid' },
      { label: 'Notes',           key: 'notes' },
    ],
  },
  fuel_suppliers: {
    label:   'Fuel Suppliers',
    getData: () => store.fuelSuppliers,
    columns: [
      { label: 'ID',      key: 'id' },
      { label: 'Name',    key: 'name' },
      { label: 'Contact', key: 'contact' },
      { label: 'Address', key: 'address' },
      { label: 'Active',  get: r => r.is_active ? 'Yes' : 'No' },
    ],
  },
  inventory: {
    label:   'Pipe Inventory',
    getData: () => store.stockMaster,
    columns: [
      { label: 'Pipe Type',  get: r => r.pipe_types?.name || r.pipe_type_id },
      { label: 'Size',       get: r => r.pipe_types?.size || '' },
      { label: 'Unit',       get: r => r.pipe_types?.unit || '' },
      { label: 'Category',   get: r => r.pipe_types?.pipe_categories?.name || '' },
      { label: 'Total Stock',key: 'total_stock' },
    ],
  },
  billing: {
    label:   'Billing / Invoices',
    getData: () => store.invoices,
    columns: [
      { label: 'Invoice Number', key: 'invoice_number' },
      { label: 'Customer',       get: r => r.customers?.name || r.customer_id },
      { label: 'Job Number',     get: r => r.borewell_jobs?.job_number || r.job_id || '' },
      { label: 'Invoice Date',   key: 'invoice_date' },
      { label: 'Depth (ft)',     key: 'depth_feet' },
      { label: 'Rate/ft (₹)',    key: 'rate_per_foot' },
      { label: 'Basic Amount (₹)', key: 'basic_amount' },
      { label: 'Extra Charges (₹)', key: 'additional_charges' },
      { label: 'Discount (₹)',   key: 'discount' },
      { label: 'Final Amount (₹)', key: 'final_amount' },
      { label: 'Amount Paid (₹)', key: 'amount_paid' },
      { label: 'Outstanding (₹)', key: 'outstanding' },
      { label: 'Status',         key: 'status' },
    ],
  },
  payments: {
    label:   'Payments',
    getData: () => store.payments,
    columns: [
      { label: 'ID',            key: 'id' },
      { label: 'Customer',      get: r => r.customers?.name || r.customer_id },
      { label: 'Invoice',       get: r => r.invoices?.invoice_number || r.invoice_id || '' },
      { label: 'Payment Date',  key: 'payment_date' },
      { label: 'Amount (₹)',    key: 'amount' },
      { label: 'Payment Mode',  key: 'payment_mode' },
      { label: 'Notes',         key: 'notes' },
    ],
  },
  expenses: {
    label:   'Expenses',
    getData: () => store.expenses,
    columns: [
      { label: 'ID',          key: 'id' },
      { label: 'Vehicle',     get: r => r.vehicles?.name || r.vehicle_id || 'General' },
      { label: 'Category',    get: r => r.expense_categories?.name || r.category_id || '' },
      { label: 'Date',        key: 'expense_date' },
      { label: 'Amount (₹)',  key: 'amount' },
      { label: 'Description', key: 'description' },
    ],
  },
}

export { CSV_MODULES }

export function exportModuleCSV(moduleKey) {
  const mod = CSV_MODULES[moduleKey]
  if (!mod) throw new Error(`Unknown export module: ${moduleKey}`)
  const rows = mod.getData()
  const csv  = toCSV(rows, mod.columns)
  const dateStr = new Date().toISOString().slice(0, 10)
  triggerCSVDownload(csv, `borwell-${moduleKey}-${dateStr}.csv`)
  return rows.length
}

// ─── RESTORE ─────────────────────────────────────────────────────────────────

/**
 * Validate an uploaded backup object.
 * Returns { valid: boolean, errors: string[], warnings: string[], meta: object }
 */
export function validateBackup(obj) {
  const errors   = []
  const warnings = []

  if (!obj || typeof obj !== 'object') {
    return { valid: false, errors: ['File is not a valid JSON object.'], warnings: [], meta: null }
  }

  const meta = obj._meta
  if (!meta) {
    errors.push('Missing backup metadata (_meta). This does not appear to be a Borwell backup file.')
  } else {
    if (meta.app !== APP_NAME) {
      errors.push(`Backup is from a different application: "${meta.app}". Expected: "${APP_NAME}".`)
    }
    if (!meta.backup_version) {
      warnings.push('Backup version is missing; proceeding with caution.')
    }
    if (meta.backup_version && meta.backup_version !== BACKUP_VERSION) {
      warnings.push(`Backup version ${meta.backup_version} differs from current ${BACKUP_VERSION}. Some fields may differ.`)
    }
  }

  // Check required top-level arrays
  const required = ['customers', 'vehicles', 'jobs', 'invoices', 'payments', 'expenses',
                    'fuel_entries', 'fuel_suppliers', 'supplier_payments',
                    'pipe_categories', 'pipe_types', 'stock_master', 'vehicle_stock', 'pipe_transactions']
  for (const key of required) {
    if (!Array.isArray(obj[key])) {
      errors.push(`Missing or invalid data section: "${key}".`)
    }
  }

  return {
    valid:    errors.length === 0,
    errors,
    warnings,
    meta:     meta || null,
  }
}

/**
 * Restore a validated backup object into the live store.
 * This is atomic: either all collections are replaced or none are.
 * Returns { success, restoredCounts, error }
 */
export function restoreFromBackup(backupObj) {
  // --- Phase 1: Validate ---
  const { valid, errors } = validateBackup(backupObj)
  if (!valid) {
    return { success: false, restoredCounts: null, error: errors.join(' ') }
  }

  // --- Phase 2: Snapshot current state (rollback point) ---
  const snapshot = {
    customers:         [...store.customers],
    vehicles:          [...store.vehicles],
    fuelSuppliers:     [...store.fuelSuppliers],
    fuelEntries:       [...store.fuelEntries],
    supplierPayments:  [...store.supplierPayments],
    jobs:              [...store.jobs],
    invoices:          [...store.invoices],
    payments:          [...store.payments],
    expenses:          [...store.expenses],
    pipeCategories:    [...store.pipeCategories],
    pipeTypes:         [...store.pipeTypes],
    stockMaster:       [...store.stockMaster],
    vehicleStock:      [...store.vehicleStock],
    pipeTransactions:  [...store.pipeTransactions],
  }

  try {
    // --- Phase 3: Restore in dependency order ---
    // Clear + repopulate each array in-place so all existing references stay valid

    function replaceArray(storeArr, newData) {
      storeArr.splice(0, storeArr.length, ...newData)
    }

    // 1. Independent lookup tables first
    replaceArray(store.customers,        backupObj.customers        || [])
    replaceArray(store.vehicles,         backupObj.vehicles         || [])
    replaceArray(store.fuelSuppliers,    backupObj.fuel_suppliers   || [])
    replaceArray(store.pipeCategories,   backupObj.pipe_categories  || [])
    replaceArray(store.pipeTypes,        backupObj.pipe_types       || [])

    // 2. Dependent tables
    replaceArray(store.jobs,             backupObj.jobs             || [])
    replaceArray(store.fuelEntries,      backupObj.fuel_entries     || [])
    replaceArray(store.supplierPayments, backupObj.supplier_payments|| [])
    replaceArray(store.invoices,         backupObj.invoices         || [])
    replaceArray(store.payments,         backupObj.payments         || [])
    replaceArray(store.expenses,         backupObj.expenses         || [])
    replaceArray(store.stockMaster,      backupObj.stock_master     || [])
    replaceArray(store.vehicleStock,     backupObj.vehicle_stock    || [])
    replaceArray(store.pipeTransactions, backupObj.pipe_transactions|| [])

    const restoredCounts = {}
    for (const [k, v] of Object.entries(backupObj._meta?.record_counts || {})) {
      restoredCounts[k] = v
    }

    // Update last-backup timestamp
    localStorage.setItem('borwell_last_backup', backupObj._meta?.created_at || new Date().toISOString())
    localStorage.setItem('borwell_last_restore', new Date().toISOString())

    return { success: true, restoredCounts, error: null }

  } catch (e) {
    // --- Phase 4: Rollback on error ---
    try {
      function replaceArray(storeArr, newData) {
        storeArr.splice(0, storeArr.length, ...newData)
      }
      replaceArray(store.customers,        snapshot.customers)
      replaceArray(store.vehicles,         snapshot.vehicles)
      replaceArray(store.fuelSuppliers,    snapshot.fuelSuppliers)
      replaceArray(store.fuelEntries,      snapshot.fuelEntries)
      replaceArray(store.supplierPayments, snapshot.supplierPayments)
      replaceArray(store.jobs,             snapshot.jobs)
      replaceArray(store.invoices,         snapshot.invoices)
      replaceArray(store.payments,         snapshot.payments)
      replaceArray(store.expenses,         snapshot.expenses)
      replaceArray(store.pipeCategories,   snapshot.pipeCategories)
      replaceArray(store.pipeTypes,        snapshot.pipeTypes)
      replaceArray(store.stockMaster,      snapshot.stockMaster)
      replaceArray(store.vehicleStock,     snapshot.vehicleStock)
      replaceArray(store.pipeTransactions, snapshot.pipeTransactions)
    } catch (_) { /* rollback best-effort */ }

    return { success: false, restoredCounts: null, error: `Restore failed and was rolled back: ${e.message}` }
  }
}

export function getLastRestoreTime() {
  return localStorage.getItem('borwell_last_restore') || null
}
