import { supabase } from './supabase'
import { todayLocalISO, toDateInputValue } from './format'
import { store, mockDrivers } from './mockData'
import { isExcludedPipeType, isGodownLocation, validateNewPipeType, PREDEFINED_PIPE_TYPES, normalizePipeName } from './pipeInventory'
import {
  buildInvoiceLineItemsFromJob,
  buildPersistedInvoiceLineItems,
  calcMaterialItemCostProfit,
  classifyAccountingItem,
  summarizeMaterialCosts,
  resolveInvoiceLineItemsWithCostFallback,
  sumCompletedDrillingFeet,
  summarizeDrillingFeetByVehicle,
} from './drilling'
import { cleanVillageName, dedupeVillages, resolveCanonicalVillage } from './villages'

// Set to true when DEMO_MODE is active (matches AuthContext)
const DEMO_MODE = false

// Helper: simulate async Supabase-style response
const ok  = (data) => Promise.resolve({ data, error: null })
const err = (msg)  => Promise.resolve({ data: null, error: { message: msg } })

function filterByDate(arr, field, from, to) {
  return arr.filter(r => {
    if (from && r[field] < from) return false
    if (to   && r[field] > to  ) return false
    return true
  })
}

// Generate a padded job number
function nextJobNumber() {
  const nums = store.jobs
    .map(j => parseInt((j.job_number || '').replace(/\D/g, ''), 10))
    .filter(n => !isNaN(n))
  const max = nums.length ? Math.max(...nums) : 0
  return 'BW-2024-' + String(max + 1).padStart(4, '0')
}

// Quick Entry stores "Other Income" (and the legacy payment fallback) inside the
// `expenses` table with a text marker. Those rows are INCOME, never expenses.
export const INCOME_MARKERS = ['[OTHER INCOME]', '[CREDIT']
export function isIncomeMarkerExpense(description) {
  const d = String(description || '').trim().toUpperCase()
  return INCOME_MARKERS.some(m => d.startsWith(m))
}

// Soft-delete marker used automatically when Supabase RLS blocks hard DELETE on `expenses`.
export const DELETED_MARKER = '[DELETED]'
export function isDeletedExpense(description) {
  return String(description || '').trim().toUpperCase().startsWith(DELETED_MARKER)
}

// ── Security Input Validation & Mass-Assignment Whitelist Helpers ────────────
const SAFE_FILTER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/

export function isSafeFilterId(val) {
  return typeof val === 'string' && SAFE_FILTER_ID_RE.test(val)
}

function pickAllowedFields(source, allowedKeys) {
  const out = {}
  if (!source || typeof source !== 'object') return out
  for (const key of allowedKeys) {
    if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined) {
      out[key] = source[key]
    }
  }
  return out
}

// Prevent regular expense inputs from spoofing system accounting markers
export function sanitizeExpenseDescription(desc) {
  if (desc === null || desc === undefined) return null
  const cleaned = String(desc)
    .replace(/^\s*\[(DELETED|OTHER INCOME|CREDIT[^\]]*)\]\s*/gi, '')
    .trim()
  return cleaned || null
}

// ── Customers ─────────────────────────────────────────────
export const customersApi = {
  getAll: () => DEMO_MODE
    ? ok(store.customers.filter(c => c.is_active))
    : supabase.from('customers').select('*').eq('is_active', true).order('name'),

  getById: (id) => DEMO_MODE
    ? ok(store.customers.find(c => c.id === id) || null)
    : supabase.from('customers').select('*').eq('id', id).single(),

  getSummary: () => DEMO_MODE
    ? ok(store.getCustomerSummary())
    : supabase.from('vw_customer_summary').select('*').order('name'),

  getSummaryById: (id) => DEMO_MODE
    ? ok(store.getCustomerSummary().find(c => c.id === id) || null)
    : supabase.from('vw_customer_summary').select('*').eq('id', id).single(),

  create: (data) => {
    const safe = pickAllowedFields(data, ['name', 'mobile', 'alt_mobile', 'address', 'village', 'district', 'notes', 'is_active'])
    if (DEMO_MODE) {
      const rec = { ...safe, id: 'c_new_' + Date.now(), is_active: true, created_at: new Date().toISOString() }
      store.customers.push(rec)
      return ok(rec)
    }
    return supabase.from('customers').insert(safe).select().single()
  },

  update: (id, data) => {
    const safe = pickAllowedFields(data, ['name', 'mobile', 'alt_mobile', 'address', 'village', 'district', 'notes', 'is_active'])
    if (DEMO_MODE) {
      const idx = store.customers.findIndex(c => c.id === id)
      if (idx >= 0) Object.assign(store.customers[idx], safe)
      return ok(store.customers[idx] || { id, ...safe })
    }
    return supabase.from('customers').update(safe).eq('id', id).select().single()
  },

  deactivate: (id) => {
    if (DEMO_MODE) {
      const idx = store.customers.findIndex(c => c.id === id)
      if (idx >= 0) store.customers[idx].is_active = false
      return ok(null)
    }
    return supabase.from('customers').update({ is_active: false }).eq('id', id)
  },
}

// ── Villages (Master Table + Live Fallback to Customers & Borewell Jobs) ────
let _villagesTableAvailable = null

export const villagesApi = {
  /**
   * Fetch all registered villages across the dedicated `villages` master table
   * (if migrated) merged with existing `customers.village` and `borewell_jobs.village`.
   * Deduplicated case-insensitively and sorted alphabetically.
   */
  getAll: async () => {
    if (DEMO_MODE) {
      return ok(dedupeVillages(store.customers, store.jobs))
    }

    const queries = [
      supabase.from('customers').select('village').not('village', 'is', null),
      supabase.from('borewell_jobs').select('village').not('village', 'is', null),
    ]
    if (_villagesTableAvailable !== false) {
      queries.unshift(supabase.from('villages').select('name').order('name'))
    }

    const results = await Promise.all(queries)
    let masterRows = []
    let custRes, jobRes

    if (_villagesTableAvailable !== false) {
      const [masterRes, cRes, jRes] = results
      custRes = cRes
      jobRes = jRes
      if (masterRes.error) {
        if (isMissingTableError(masterRes.error, 'villages')) {
          _villagesTableAvailable = false
        }
      } else {
        _villagesTableAvailable = true
        masterRows = masterRes.data || []
      }
    } else {
      [custRes, jobRes] = results
    }

    const merged = dedupeVillages(
      masterRows,
      custRes?.data || [],
      jobRes?.data || []
    )
    return ok(merged)
  },

  /**
   * Ensure a village name is canonically registered without creating duplicates.
   * Reuses any existing case-insensitive match; inserts into `villages` master
   * table when available and handles concurrent duplicate conflicts safely.
   * Never throws or blocks borewell/customer saves.
   */
  ensureRegistered: async (rawName, knownVillages = []) => {
    const cleaned = cleanVillageName(rawName)
    if (!cleaned) return { data: null, error: null }

    const resolved = resolveCanonicalVillage(cleaned, knownVillages)
    if (DEMO_MODE) return ok(resolved.name)
    if (_villagesTableAvailable === false) return ok(resolved.name)

    try {
      const normalized = resolved.normalizedKey
      const { data: existing, error: selErr } = await supabase
        .from('villages')
        .select('name')
        .eq('normalized_name', normalized)
        .maybeSingle()

      if (selErr) {
        if (isMissingTableError(selErr, 'villages')) {
          _villagesTableAvailable = false
        }
        return ok(resolved.name)
      }

      _villagesTableAvailable = true
      if (existing?.name) {
        return ok(existing.name)
      }

      const { data: inserted, error: insErr } = await supabase
        .from('villages')
        .insert({ name: resolved.name, normalized_name: normalized })
        .select('name')
        .single()

      if (insErr) {
        // 23505 = concurrent insert of the exact same village by another user/device
        if (insErr.code === '23505') {
          const { data: raced } = await supabase
            .from('villages')
            .select('name')
            .eq('normalized_name', normalized)
            .maybeSingle()
          return ok(raced?.name || resolved.name)
        }
        if (isMissingTableError(insErr, 'villages')) {
          _villagesTableAvailable = false
        }
        return ok(resolved.name)
      }

      return ok(inserted?.name || resolved.name)
    } catch {
      return ok(resolved.name)
    }
  },
}

// ── Vehicles ───────────────────────────────────────────────
export const vehiclesApi = {
  getAll: () => DEMO_MODE
    ? ok(store.vehicles.filter(v => v.is_active))
    : supabase.from('vehicles').select('*').eq('is_active', true).order('name'),

  getById: (id) => DEMO_MODE
    ? ok(store.vehicles.find(v => v.id === id) || null)
    : supabase.from('vehicles').select('*').eq('id', id).single(),

  getSummary: async () => {
    if (DEMO_MODE) {
      const { byVehicle } = summarizeDrillingFeetByVehicle(store.jobs)
      return ok(store.getVehicleSummary().map(v => ({
        ...v,
        total_drilling_feet: byVehicle.get(v.id) || 0,
      })))
    }
    const [summaryRes, jobsRes] = await Promise.all([
      supabase.from('vw_vehicle_summary').select('*').order('name'),
      supabase.from('borewell_jobs').select('id, vehicle_id, status, total_depth_ft, materials').not('vehicle_id', 'is', null),
    ])
    if (summaryRes.error) return summaryRes
    const { byVehicle } = summarizeDrillingFeetByVehicle(jobsRes.data || [])
    return ok((summaryRes.data || []).map(v => ({
      ...v,
      total_drilling_feet: byVehicle.get(v.id) || 0,
    })))
  },

  getSummaryById: async (id) => {
    if (DEMO_MODE) {
      const found = store.getVehicleSummary().find(v => v.id === id) || null
      if (!found) return ok(null)
      return ok({
        ...found,
        total_drilling_feet: sumCompletedDrillingFeet(store.jobs, { vehicleId: id }),
      })
    }
    const [summaryRes, jobsRes] = await Promise.all([
      supabase.from('vw_vehicle_summary').select('*').eq('id', id).single(),
      supabase.from('borewell_jobs').select('id, vehicle_id, status, total_depth_ft, materials').eq('vehicle_id', id),
    ])
    if (summaryRes.error || !summaryRes.data) return summaryRes
    return ok({
      ...summaryRes.data,
      total_drilling_feet: sumCompletedDrillingFeet(jobsRes.data || [], { vehicleId: id }),
    })
  },

  create: (data) => {
    const safe = pickAllowedFields(data, ['reg_number', 'name', 'make_model', 'year', 'notes', 'is_active'])
    if (DEMO_MODE) {
      // Unique reg_number check
      if (store.vehicles.some(v => v.reg_number === safe.reg_number)) {
        return err('Vehicle with this registration number already exists')
      }
      const rec = { ...safe, id: 'v_new_' + Date.now(), is_active: true }
      store.vehicles.push(rec)
      return ok(rec)
    }
    return supabase.from('vehicles').insert(safe).select().single()
  },

  update: (id, data) => {
    const safe = pickAllowedFields(data, ['reg_number', 'name', 'make_model', 'year', 'notes', 'is_active'])
    if (DEMO_MODE) {
      const idx = store.vehicles.findIndex(v => v.id === id)
      if (idx >= 0) Object.assign(store.vehicles[idx], safe)
      return ok(store.vehicles[idx] || { id, ...safe })
    }
    return supabase.from('vehicles').update(safe).eq('id', id).select().single()
  },
}

// ── Drivers ────────────────────────────────────────────────
export const driversApi = {
  getAll: () => DEMO_MODE
    ? ok([...mockDrivers])
    : supabase.from('drivers').select('*, vehicles(name, reg_number)').eq('is_active', true).order('name'),

  create: (data) => {
    const safe = pickAllowedFields(data, ['name', 'mobile', 'license_no', 'vehicle_id', 'is_active'])
    return DEMO_MODE
      ? ok({ ...safe, id: 'd_new_' + Date.now() })
      : supabase.from('drivers').insert(safe).select().single()
  },

  update: (id, data) => {
    const safe = pickAllowedFields(data, ['name', 'mobile', 'license_no', 'vehicle_id', 'is_active'])
    return DEMO_MODE
      ? ok({ id, ...safe })
      : supabase.from('drivers').update(safe).eq('id', id).select().single()
  },
}

// ── Borewell Two-Way Date Synchronization Helpers ────────────
/**
 * Normalize & synchronize Booking Date (`job_date`) and Drilling Start Date
 * (`drilling_start_date`) so both fields are always identical YYYY-MM-DD strings.
 */
export function resolveSyncedJobDate(data = {}) {
  const start = toDateInputValue(data?.drilling_start_date)
  const book  = toDateInputValue(data?.job_date)
  if ('drilling_start_date' in data && start) return start
  if ('job_date' in data && book) return book
  return start || book || null
}

/**
 * Compare canonical billing fields between `beforeJob` and `afterJob`.
 * Returns `false` when only date/notes/non-billing fields changed so linked
 * invoices receive ONLY a surgical `invoice_date` update (never altering
 * invoice totals, line items, discounts, or payment statuses).
 */
export function didJobBillingFieldsChange(beforeJob, afterJob) {
  if (!beforeJob || !afterJob) return true
  const numEq = (a, b) => Number(a || 0) === Number(b || 0)
  const strEq = (a, b) => String(a || '') === String(b || '')
  if (!numEq(beforeJob.total_depth_ft, afterJob.total_depth_ft)) return true
  if (!strEq(beforeJob.drilling_rate_mode || 'single', afterJob.drilling_rate_mode || 'single')) return true
  if (!numEq(beforeJob.drilling_rate, afterJob.drilling_rate)) return true
  if (!numEq(beforeJob.drilling_amount, afterJob.drilling_amount)) return true
  if (!numEq(beforeJob.discount, afterJob.discount)) return true
  const beforeItems = JSON.stringify(buildPersistedInvoiceLineItems(buildInvoiceLineItemsFromJob(beforeJob)))
  const afterItems  = JSON.stringify(buildPersistedInvoiceLineItems(buildInvoiceLineItemsFromJob(afterJob)))
  return beforeItems !== afterItems
}

// ── Jobs ───────────────────────────────────────────────────
export const jobsApi = {
  getAll: (filters = {}) => {
    if (DEMO_MODE) {
      let data = [...store.jobs]
      if (filters.status)      data = data.filter(j => j.status === filters.status)
      if (filters.vehicle_id)  data = data.filter(j => j.vehicle_id === filters.vehicle_id)
      if (filters.customer_id) data = data.filter(j => j.customer_id === filters.customer_id)
      data = filterByDate(data, 'job_date', filters.from, filters.to)
      // Sort newest first
      data.sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      return ok(data)
    }
    let q = supabase.from('borewell_jobs')
      .select('*, customers(name, mobile), vehicles(name, reg_number), drivers(name)')
      .order('created_at', { ascending: false })
    if (filters.status)      q = q.eq('status', filters.status)
    if (filters.vehicle_id)  q = q.eq('vehicle_id', filters.vehicle_id)
    if (filters.customer_id) q = q.eq('customer_id', filters.customer_id)
    if (filters.from)        q = q.gte('job_date', filters.from)
    if (filters.to)          q = q.lte('job_date', filters.to)
    return q
  },

  getById: (id) => {
    if (DEMO_MODE) {
      const job = store.jobs.find(j => j.id === id)
      if (!job) return ok(null)
      const customer = store.customers.find(c => c.id === job.customer_id)
      const vehicle  = store.vehicles.find(v => v.id === job.vehicle_id)
      const drivers  = [
        { id: 'd1', name: 'Raju Nayak',   mobile: '9111222333', vehicle_id: 'v1', license_number: 'GJ23 20190001', is_active: true, vehicles: { name: 'Drilling Rig 1', reg_number: 'GJ-23-AB-1234' } },
        { id: 'd2', name: 'Sunil Parmar', mobile: '9222333444', vehicle_id: 'v2', license_number: 'GJ23 20210045', is_active: true, vehicles: { name: 'Drilling Rig 2', reg_number: 'GJ-23-CD-5678' } },
        { id: 'd3', name: 'Kiran Bhatt',  mobile: '9333444555', vehicle_id: 'v3', license_number: 'GJ23 20220078', is_active: true, vehicles: { name: 'Support Truck',  reg_number: 'GJ-23-EF-9012' } },
      ]
      const driver   = drivers.find(d => d.id === job.driver_id)
      return ok({ ...job, customers: customer, vehicles: vehicle, drivers: driver, job_pipe_usage: [] })
    }
    return supabase.from('borewell_jobs')
      .select('*, customers(*), vehicles(*), drivers(*), job_pipe_usage(*, pipe_types(name, size, unit))')
      .eq('id', id).single()
  },

  create: (data) => {
    const syncedCreateDate = resolveSyncedJobDate(data) || todayLocalISO()
    if (DEMO_MODE) {
      const customer = store.customers.find(c => c.id === data.customer_id)
      const vehicle  = store.vehicles.find(v => v.id === data.vehicle_id) || null
      const drivers  = [
        { id: 'd1', name: 'Raju Nayak',   vehicle_id: 'v1' },
        { id: 'd2', name: 'Sunil Parmar', vehicle_id: 'v2' },
        { id: 'd3', name: 'Kiran Bhatt',  vehicle_id: 'v3' },
      ]
      const driver = drivers.find(d => d.id === data.driver_id) || null
      const rec = {
        ...data,
        job_date:            syncedCreateDate,
        drilling_start_date: syncedCreateDate,
        id:         'j_new_' + Date.now(),
        job_number: nextJobNumber(),
        created_at: new Date().toISOString(),
        customers:  customer ? { name: customer.name, mobile: customer.mobile } : null,
        vehicles:   vehicle  ? { name: vehicle.name, reg_number: vehicle.reg_number } : null,
        drivers:    driver   ? { name: driver.name } : null,
      }
      store.jobs.push(rec)
      return ok(rec)
    }
    const insertPayload = {
      customer_id:         data.customer_id,
      vehicle_id:          data.vehicle_id  || null,
      driver_id:           data.driver_id   || null,
      job_date:            syncedCreateDate,
      location:            data.location    || null,
      village:             data.village     || null,
      district:            data.district    || null,
      status:              data.status      || 'pending',
      notes:               data.notes       || null,
      total_depth_ft:      data.total_depth_ft  ?? null,
      water_depth_ft:      data.water_depth_ft  ?? null,
      casing_depth_ft:     data.casing_depth_ft ?? null,
      water_found:         data.water_found     ?? null,
      drilling_start_date: syncedCreateDate,
      drilling_rate_mode:  data.drilling_rate_mode  || 'single',
      drilling_rate:       data.drilling_rate       ?? null,
      drilling_amount:     data.drilling_amount     ?? null,
      rate_slabs:          data.rate_slabs          ?? null,
      materials:           data.materials           ?? null,
      discount:            data.discount            ?? 0,
    }
    return supabase.from('borewell_jobs').insert(insertPayload).select().single().then(r => {
      if (r.error) throw new Error(r.error.message || 'Failed to create borewell job')
      return r
    })
  },

  update: async (id, data) => {
    const syncedDate = resolveSyncedJobDate(data)
    const syncTriggers = [
      'job_date', 'drilling_start_date',
      'vehicle_id', 'total_depth_ft', 'drilling_rate_mode',
      'drilling_rate', 'drilling_amount', 'rate_slabs', 'materials', 'discount',
    ]
    const shouldCheckInvoiceSync = syncTriggers.some(k => k in data)

    if (DEMO_MODE) {
      const idx = store.jobs.findIndex(j => j.id === id)
      if (idx >= 0) {
        const beforeJob = { ...store.jobs[idx] }
        if ('vehicle_id' in data) {
          const vehicle = data.vehicle_id ? store.vehicles.find(v => v.id === data.vehicle_id) : null
          data.vehicles = vehicle ? { name: vehicle.name, reg_number: vehicle.reg_number } : null
        }
        if ('driver_id' in data) {
          const driversList = [
            { id: 'd1', name: 'Raju Nayak'   },
            { id: 'd2', name: 'Sunil Parmar' },
            { id: 'd3', name: 'Kiran Bhatt'  },
          ]
          const driver = data.driver_id ? driversList.find(d => d.id === data.driver_id) : null
          data.drivers = driver ? { name: driver.name } : null
        }
        Object.assign(store.jobs[idx], data, syncedDate ? { job_date: syncedDate, drilling_start_date: syncedDate } : {})
        const updatedJob = { ...store.jobs[idx] }
        let syncedInvoicesCount = 0
        if (shouldCheckInvoiceSync) {
          const billingChanged = didJobBillingFieldsChange(beforeJob, updatedJob)
          const rawItems = billingChanged ? buildInvoiceLineItemsFromJob(updatedJob) : null
          const persistedItems = billingChanged ? buildPersistedInvoiceLineItems(rawItems) : null
          const basicAmt = billingChanged
            ? Number(persistedItems.reduce((s, it) => s + Number(it.amount || 0), 0).toFixed(2))
            : 0
          for (const inv of store.invoices) {
            if (inv.job_id !== id) continue
            let touched = false
            if (billingChanged) {
              const extraTotal = Number((inv._charges || []).reduce((s, c) => s + Number(c.amount || 0), 0).toFixed(2))
              const disc = 'discount' in data ? Math.max(0, Number(updatedJob.discount || 0)) : Number(inv.discount || 0)
              const finalAmt = Math.max(0, Number((basicAmt + extraTotal - disc).toFixed(2)))
              inv.line_items = JSON.stringify(persistedItems)
              inv.basic_amount = basicAmt
              inv.additional_total = extraTotal
              inv.discount = disc
              inv.final_amount = finalAmt
              inv.total_depth_ft = updatedJob.total_depth_ft ?? inv.total_depth_ft
              inv.rate_per_foot = updatedJob.drilling_rate_mode === 'single' ? (updatedJob.drilling_rate ?? null) : null
              touched = true
            }
            if ('vehicle_id' in data && inv.vehicle_id !== (updatedJob.vehicle_id || null)) {
              inv.vehicle_id = updatedJob.vehicle_id || null
              touched = true
            }
            if (syncedDate && toDateInputValue(inv.invoice_date) !== syncedDate) {
              inv.invoice_date = syncedDate
              touched = true
            }
            if (touched) syncedInvoicesCount += 1
          }
        }
        return { data: updatedJob, syncedInvoicesCount, syncWarning: null, error: null }
      }
      return { data: { id, ...data }, syncedInvoicesCount: 0, syncWarning: null, error: null }
    }

    // Read existing job row so we only recalculate invoice billing fields if they actually changed
    let beforeJob = null
    if (shouldCheckInvoiceSync) {
      const { data: existingRow } = await supabase
        .from('borewell_jobs')
        .select('id, job_date, drilling_start_date, vehicle_id, total_depth_ft, drilling_rate_mode, drilling_rate, drilling_amount, rate_slabs, materials, discount')
        .eq('id', id)
        .maybeSingle()
      beforeJob = existingRow || null
    }

    // Build a payload with ONLY known borewell_jobs columns to avoid Supabase "unknown column" errors.
    const knownFields = [
      'vehicle_id','driver_id','job_date','location','village','district',
      'status','notes','total_depth_ft','water_found','water_depth_ft','casing_depth_ft',
      'drilling_start_date','completion_date','drilling_rate_mode',
      'drilling_rate','drilling_amount','rate_slabs','materials','discount',
    ]
    const payload = {}
    for (const key of knownFields) {
      if (key in data) payload[key] = data[key] === '' ? null : data[key]
    }
    // Enforce strict two-way synchronization between Booking Date and Drilling Start Date
    if (syncedDate) {
      payload.job_date            = syncedDate
      payload.drilling_start_date = syncedDate
    }

    const { data: updatedJob, error } = await supabase
      .from('borewell_jobs')
      .update(payload)
      .eq('id', id)
      .select()
      .single()
    if (error) throw new Error(error.message || 'Failed to update borewell job')

    // Synchronize existing linked invoice(s) in-place (NEVER creates duplicate invoices)
    let syncedInvoicesCount = 0
    let syncWarning = null

    if (shouldCheckInvoiceSync && updatedJob) {
      const { data: linkedInvoices, error: invFetchErr } = await supabase
        .from('invoices')
        .select('id, invoice_number, invoice_date, additional_total, discount, status, vehicle_id, invoice_charges(amount), payments(amount)')
        .eq('job_id', id)

      if (!invFetchErr && Array.isArray(linkedInvoices) && linkedInvoices.length > 0) {
        const billingChanged = didJobBillingFieldsChange(beforeJob, updatedJob)
        const rawItems = billingChanged ? buildInvoiceLineItemsFromJob(updatedJob) : null
        const persistedItems = billingChanged ? buildPersistedInvoiceLineItems(rawItems) : null
        const basicAmt = billingChanged
          ? Number(persistedItems.reduce((s, it) => s + Number(it.amount || 0), 0).toFixed(2))
          : 0
        const updatedStatuses = []

        for (const inv of linkedInvoices) {
          const invPatch = {}

          if (billingChanged) {
            const chargesSum = Array.isArray(inv.invoice_charges) && inv.invoice_charges.length > 0
              ? Number(inv.invoice_charges.reduce((s, c) => s + Number(c.amount || 0), 0).toFixed(2))
              : Number(inv.additional_total || 0)
            const disc = 'discount' in data
              ? Math.max(0, Number(updatedJob.discount || 0))
              : Math.max(0, Number(inv.discount || 0))
            const clampedDisc = Math.min(disc, Number((basicAmt + chargesSum).toFixed(2)))
            const finalAmt = Math.max(0, Number((basicAmt + chargesSum - clampedDisc).toFixed(2)))

            const totalPaid = Array.isArray(inv.payments)
              ? Number(inv.payments.reduce((s, p) => s + Number(p.amount || 0), 0).toFixed(2))
              : 0
            const nextStatus = finalAmt > 0 && totalPaid >= finalAmt
              ? 'paid'
              : totalPaid > 0
                ? 'partial'
                : 'unpaid'

            invPatch.line_items       = JSON.stringify(persistedItems)
            invPatch.basic_amount     = basicAmt
            invPatch.additional_total = chargesSum
            invPatch.discount         = clampedDisc
            invPatch.final_amount     = finalAmt
            invPatch.total_depth_ft   = updatedJob.total_depth_ft ?? null
            invPatch.rate_per_foot    = updatedJob.drilling_rate_mode === 'single' ? (updatedJob.drilling_rate ?? null) : null
            invPatch.status           = nextStatus
            updatedStatuses.push(nextStatus)
          }

          if ('vehicle_id' in data && (updatedJob.vehicle_id || null) !== (inv.vehicle_id || null)) {
            invPatch.vehicle_id = updatedJob.vehicle_id || null
          }

          // Synchronize invoice_date with Booking Date / Drilling Start Date without touching amounts
          if (syncedDate && toDateInputValue(inv.invoice_date) !== syncedDate) {
            invPatch.invoice_date = syncedDate
          }

          if (Object.keys(invPatch).length === 0) continue

          const { data: syncedRows, error: invUpdateErr } = await supabase
            .from('invoices')
            .update(invPatch)
            .eq('id', inv.id)
            .select('id')

          if (invUpdateErr || !syncedRows || syncedRows.length === 0) {
            syncWarning = 'Job details saved, but updating the linked invoice requires Admin or Manager permissions.'
          } else {
            syncedInvoicesCount += 1
          }
        }

        // Reconcile parent job billing status if invoice payment state shifted
        if (billingChanged && updatedStatuses.length > 0 && ['invoice_generated', 'partially_paid', 'fully_paid'].includes(updatedJob.status)) {
          const allPaid = updatedStatuses.every(s => s === 'paid')
          const anyPaid = updatedStatuses.some(s => s === 'paid' || s === 'partial')
          const nextJobStatus = allPaid ? 'fully_paid' : anyPaid ? 'partially_paid' : 'invoice_generated'
          if (nextJobStatus !== updatedJob.status) {
            await supabase.from('borewell_jobs').update({ status: nextJobStatus }).eq('id', id)
            updatedJob.status = nextJobStatus
          }
        }
      }
    }

    return { data: updatedJob, syncedInvoicesCount, syncWarning, error: null }
  },

  getByCustomer: (cid) => DEMO_MODE
    ? ok(store.jobs.filter(j => j.customer_id === cid).sort((a, b) => new Date(b.job_date) - new Date(a.job_date)))
    : supabase.from('borewell_jobs').select('*, vehicles(name, reg_number)').eq('customer_id', cid).order('job_date', { ascending: false }),

  getByVehicle: (vid) => DEMO_MODE
    ? ok(store.jobs.filter(j => j.vehicle_id === vid).sort((a, b) => new Date(b.job_date) - new Date(a.job_date)))
    : supabase.from('borewell_jobs').select('*, customers(name, mobile)').eq('vehicle_id', vid).order('job_date', { ascending: false }),
}

// ── Fuel ───────────────────────────────────────────────────
export const fuelApi = {
  getEntries: (filters = {}) => {
    if (DEMO_MODE) {
      let data = [...store.fuelEntries]
      if (filters.vehicle_id)  data = data.filter(f => f.vehicle_id === filters.vehicle_id)
      if (filters.supplier_id) data = data.filter(f => f.supplier_id === filters.supplier_id)
      data = filterByDate(data, 'entry_date', filters.from, filters.to)
      data.sort((a, b) => new Date(b.entry_date) - new Date(a.entry_date))
      return ok(data)
    }
    let q = supabase.from('fuel_entries')
      .select('*, vehicles(name, reg_number), fuel_suppliers(name)')
      .order('entry_date', { ascending: false })
    if (filters.vehicle_id)  q = q.eq('vehicle_id', filters.vehicle_id)
    if (filters.supplier_id) q = q.eq('supplier_id', filters.supplier_id)
    if (filters.from)        q = q.gte('entry_date', filters.from)
    if (filters.to)          q = q.lte('entry_date', filters.to)
    return q
  },

  createEntry: (data) => {
    if (DEMO_MODE) {
      const vehicle  = data.vehicle_id  ? store.vehicles.find(v => v.id === data.vehicle_id)         : null
      const supplier = data.supplier_id ? store.fuelSuppliers.find(s => s.id === data.supplier_id)   : null
      const qty      = data.quantity_litres != null && data.quantity_litres !== '' ? Number(data.quantity_litres) : null
      const rate     = data.rate_per_litre  != null && data.rate_per_litre  !== '' ? Number(data.rate_per_litre)  : null
      const total    = Number(data.total_amount) || (qty && rate ? qty * rate : 0)
      const rec = {
        ...data,
        id:              'fe_new_' + Date.now(),
        quantity_litres: qty,
        litres:          qty,
        rate_per_litre:  rate,
        total_amount:    total,
        entry_date:      data.entry_date || todayLocalISO(),
        vehicles:        vehicle  ? { name: vehicle.name,   reg_number: vehicle.reg_number } : (data.vehicles || null),
        fuel_suppliers:  supplier ? { name: supplier.name }                                  : null,
      }
      store.fuelEntries.push(rec)
      return ok(rec)
    }
    const safe = pickAllowedFields(data, ['vehicle_id', 'supplier_id', 'entry_date', 'quantity_litres', 'rate_per_litre', 'total_amount', 'payment_mode', 'amount_paid', 'fuel_type', 'notes', 'client_request_id'])
    return supabase.from('fuel_entries').insert(safe).select().single()
  },

  /**
   * Server-validated, atomic, idempotent creation of a single fuel_entries record.
   * Used by Quick Entry (and supports optional litres/rate + bank/credit payment modes).
   */
  createEntrySafe: async (payload) => {
    const {
      vehicle_id,
      supplier_id,
      entry_date,
      total_amount,
      payment_mode = 'cash',
      quantity_litres = null,
      rate_per_litre = null,
      amount_paid = null,
      notes = null,
      fuel_type = null,
      client_request_id = null,
      require_supplier = true,
    } = payload

    const cleanNoteBase = notes ? String(notes).replace(/^\[(diesel|petrol)\]\s*/i, '').trim() : ''
    const ftNorm = String(fuel_type || '').toLowerCase().trim()
    const encodedNotes = (ftNorm === 'diesel' || ftNorm === 'petrol')
      ? (cleanNoteBase ? `[${ftNorm === 'petrol' ? 'Petrol' : 'Diesel'}] ${cleanNoteBase}` : `[${ftNorm === 'petrol' ? 'Petrol' : 'Diesel'}]`)
      : (cleanNoteBase || null)

    const qty   = quantity_litres !== '' && quantity_litres !== null && quantity_litres !== undefined ? Number(quantity_litres) : null
    const rate  = rate_per_litre  !== '' && rate_per_litre  !== null && rate_per_litre  !== undefined ? Number(rate_per_litre)  : null
    const total = Number(total_amount)
    const mode  = String(payment_mode || 'cash').toLowerCase().trim()

    if (!vehicle_id) return err('Please select a vehicle')
    if (require_supplier && !supplier_id) return err('Please select a petrol pump / fuel supplier')
    if (!entry_date) return err('Date is required')
    if (!total || isNaN(total) || total <= 0) return err('Amount must be greater than zero')
    if (qty !== null && (isNaN(qty) || qty <= 0)) return err('Fuel quantity (litres) must be greater than zero')
    if (rate !== null && (isNaN(rate) || rate <= 0)) return err('Rate per litre must be greater than zero')

    if (DEMO_MODE) {
      if (client_request_id) {
        const existing = store.fuelEntries.find(e => e.client_request_id === client_request_id)
        if (existing) return ok(existing)
      }
      return fuelApi.createEntry({
        vehicle_id,
        supplier_id: supplier_id || null,
        entry_date,
        quantity_litres: qty,
        rate_per_litre: rate,
        total_amount: total,
        payment_mode: mode,
        payment_type: mode === 'credit' ? 'credit' : 'cash',
        amount_paid: mode === 'credit' ? Number(amount_paid || 0) : total,
        notes: notes || null,
        client_request_id,
      })
    }

    const { data, error } = await supabase.rpc('create_fuel_entry_safe', {
      p_vehicle_id:        vehicle_id,
      p_supplier_id:       supplier_id || null,
      p_entry_date:        entry_date,
      p_total_amount:      total,
      p_payment_mode:      mode,
      p_quantity_litres:   qty,
      p_rate_per_litre:    rate,
      p_amount_paid:       amount_paid !== null && amount_paid !== undefined && amount_paid !== '' ? Number(amount_paid) : null,
      p_notes:             encodedNotes,
      p_client_request_id: client_request_id || null,
      p_require_supplier:  Boolean(require_supplier),
    })

    if (!error) return { data, error: null }

    // If migration 004 has not been applied (or fuel_entries was recreated without 004 columns),
    // safely fall back to base columns when legacy constraints are met, or inform clearly.
    const msg = error.message || ''
    const isFuelSchemaDrift =
      error.code === 'PGRST202' ||
      error.code === '42703' ||
      /Could not find the function|client_request_id|is_deleted|does not exist|schema cache/i.test(msg)
    if (isFuelSchemaDrift) {
      const legacyCompat = qty !== null && qty > 0 && rate !== null && rate > 0 && (mode === 'cash' || mode === 'credit')
      if (legacyCompat) {
        return supabase.from('fuel_entries').insert({
          vehicle_id,
          supplier_id: supplier_id || null,
          entry_date,
          quantity_litres: qty,
          rate_per_litre: rate,
          total_amount: total,
          payment_mode: mode,
          amount_paid: mode === 'credit' ? Number(amount_paid || 0) : total,
          notes: encodedNotes,
          created_by: payload.created_by || null,
        }).select().single()
      }
      return err('Fuel schema columns are missing in Supabase. Run supabase/COMBINED_ALL_MIGRATIONS.sql once in a new SQL Editor tab.')
    }

    return { data: null, error }
  },

  updateEntry: (id, data) => {
    const safe = pickAllowedFields(data, ['vehicle_id', 'supplier_id', 'entry_date', 'quantity_litres', 'rate_per_litre', 'total_amount', 'payment_mode', 'amount_paid', 'fuel_type', 'notes'])
    if (DEMO_MODE) {
      const idx = store.fuelEntries.findIndex(e => e.id === id)
      if (idx >= 0) Object.assign(store.fuelEntries[idx], safe)
      return ok(store.fuelEntries[idx] || { id, ...safe })
    }
    return supabase.from('fuel_entries').update(safe).eq('id', id).select().single()
  },

  updateEntrySafe: async (id, payload) => {
    const qty   = payload.quantity_litres !== '' && payload.quantity_litres !== null && payload.quantity_litres !== undefined ? Number(payload.quantity_litres) : null
    const rate  = payload.rate_per_litre  !== '' && payload.rate_per_litre  !== null && payload.rate_per_litre  !== undefined ? Number(payload.rate_per_litre)  : null
    const total = Number(payload.total_amount)
    const mode  = String(payload.payment_mode || 'cash').toLowerCase().trim()

    if (!id) return err('Entry ID is required')
    if (!payload.vehicle_id) return err('Please select a vehicle')
    if (payload.require_supplier !== false && !payload.supplier_id) return err('Please select a petrol pump / fuel supplier')
    if (!payload.entry_date) return err('Date is required')
    if (!total || isNaN(total) || total <= 0) return err('Amount must be greater than zero')
    if (qty !== null && (isNaN(qty) || qty <= 0)) return err('Fuel quantity (litres) must be greater than zero')
    if (rate !== null && (isNaN(rate) || rate <= 0)) return err('Rate per litre must be greater than zero')

    if (DEMO_MODE) {
      const vehicle  = store.vehicles.find(v => v.id === payload.vehicle_id) || null
      const supplier = payload.supplier_id ? store.fuelSuppliers.find(s => s.id === payload.supplier_id) : null
      return fuelApi.updateEntry(id, {
        vehicle_id: payload.vehicle_id,
        supplier_id: payload.supplier_id || null,
        entry_date: payload.entry_date,
        quantity_litres: qty,
        litres: qty,
        rate_per_litre: rate,
        total_amount: total,
        payment_mode: mode,
        payment_type: mode === 'credit' ? 'credit' : 'cash',
        amount_paid: mode === 'credit' ? Number(payload.amount_paid || 0) : total,
        notes: payload.notes || null,
        vehicles: vehicle ? { name: vehicle.name, reg_number: vehicle.reg_number } : null,
        fuel_suppliers: supplier ? { name: supplier.name } : null,
      })
    }

    const cleanNoteBase = payload.notes ? String(payload.notes).replace(/^\[(diesel|petrol)\]\s*/i, '').trim() : ''
    const ftNorm = String(payload.fuel_type || '').toLowerCase().trim()
    const encodedNotes = (ftNorm === 'diesel' || ftNorm === 'petrol')
      ? (cleanNoteBase ? `[${ftNorm === 'petrol' ? 'Petrol' : 'Diesel'}] ${cleanNoteBase}` : `[${ftNorm === 'petrol' ? 'Petrol' : 'Diesel'}]`)
      : (cleanNoteBase || null)

    const { data, error } = await supabase.rpc('update_fuel_entry_safe', {
      p_id:               id,
      p_vehicle_id:       payload.vehicle_id,
      p_supplier_id:      payload.supplier_id || null,
      p_entry_date:       payload.entry_date,
      p_total_amount:     total,
      p_payment_mode:     mode,
      p_quantity_litres:  qty,
      p_rate_per_litre:   rate,
      p_amount_paid:      payload.amount_paid !== null && payload.amount_paid !== undefined && payload.amount_paid !== '' ? Number(payload.amount_paid) : null,
      p_notes:            encodedNotes,
      p_require_supplier: payload.require_supplier !== false,
    })

    if (!error) return { data, error: null }

    const uMsg = error.message || ''
    const isUpdateSchemaDrift =
      error.code === 'PGRST202' ||
      error.code === '42703' ||
      /Could not find the function|client_request_id|is_deleted|does not exist|schema cache/i.test(uMsg)
    if (isUpdateSchemaDrift) {
      const legacyCompat = qty !== null && qty > 0 && rate !== null && rate > 0 && (mode === 'cash' || mode === 'credit')
      if (legacyCompat) {
        return fuelApi.updateEntry(id, {
          vehicle_id: payload.vehicle_id,
          supplier_id: payload.supplier_id || null,
          entry_date: payload.entry_date,
          quantity_litres: qty,
          rate_per_litre: rate,
          total_amount: total,
          payment_mode: mode,
          amount_paid: mode === 'credit' ? Number(payload.amount_paid || 0) : total,
          notes: encodedNotes,
        })
      }
      return err('Fuel schema columns are missing in Supabase. Run supabase/COMBINED_ALL_MIGRATIONS.sql once in a new SQL Editor tab.')
    }
    return { data: null, error }
  },

  deleteEntrySafe: async (id) => {
    if (!id) return err('Entry ID is required')
    if (DEMO_MODE) {
      const idx = store.fuelEntries.findIndex(e => e.id === id)
      if (idx === -1) return err('Fuel entry not found')
      const [removed] = store.fuelEntries.splice(idx, 1)
      return ok(removed)
    }
    const { data, error } = await supabase.rpc('delete_fuel_entry_safe', { p_id: id })
    if (!error) return { data, error: null }
    const dMsg = error.message || ''
    if (
      error.code === 'PGRST202' ||
      error.code === '42703' ||
      /Could not find the function|is_deleted|does not exist|schema cache/i.test(dMsg)
    ) {
      return err('Fuel soft-delete columns are missing in Supabase. Run supabase/COMBINED_ALL_MIGRATIONS.sql once in a new SQL Editor tab.')
    }
    return { data: null, error }
  },

  // Suppliers — always returns live-computed enriched data
  getSuppliers: () => DEMO_MODE
    ? ok(store.getSuppliersEnriched())
    : supabase.from('vw_supplier_outstanding').select('*').order('name'),

  getSupplierById: (id) => DEMO_MODE
    ? ok(store.getSuppliersEnriched().find(s => s.id === id) || null)
    : supabase.from('vw_supplier_outstanding').select('*').eq('id', id).single(),

  createSupplier: (data) => {
    const safe = pickAllowedFields(data, ['name', 'contact', 'address', 'is_active'])
    if (DEMO_MODE) {
      const rec = { ...safe, id: 'fs_new_' + Date.now(), is_active: true }
      store.fuelSuppliers.push(rec)
      return ok({ ...rec, ...store.getSupplierSummary(rec.id) })
    }
    return supabase.from('fuel_suppliers').insert(safe).select().single()
  },

  // Supplier ledger data: fuel entries (debits) + payments (credits) for one supplier
  getSupplierLedgerData: (supplierId) => {
    if (DEMO_MODE) {
      const entries  = store.fuelEntries.filter(e => e.supplier_id === supplierId)
        .sort((a, b) => new Date(a.entry_date) - new Date(b.entry_date))
      const payments = store.supplierPayments.filter(p => p.supplier_id === supplierId)
        .sort((a, b) => new Date(a.payment_date) - new Date(b.payment_date))
      return ok({ entries, payments })
    }
    return Promise.all([
      supabase.from('fuel_entries').select('*, vehicles(name, reg_number)').eq('supplier_id', supplierId).order('entry_date'),
      supabase.from('fuel_supplier_payments').select('*').eq('supplier_id', supplierId).order('payment_date'),
    ]).then(([e, p]) => {
      if (e.error) return { data: null, error: e.error }
      if (p.error) return { data: null, error: p.error }
      return { data: { entries: e.data, payments: p.data }, error: null }
    })
  },

  createSupplierPayment: (data) => {
    const amt = Number(data?.amount)
    if (!Number.isFinite(amt) || amt <= 0) return err('Payment amount must be greater than zero')
    const safe = {
      ...pickAllowedFields(data, ['supplier_id', 'payment_date', 'payment_mode', 'reference_no', 'notes']),
      amount: amt,
    }
    if (DEMO_MODE) {
      const rec = { ...safe, id: 'sp_new_' + Date.now(), created_at: new Date().toISOString() }
      store.supplierPayments.push(rec)
      return ok(rec)
    }
    return supabase.from('fuel_supplier_payments').insert(safe).select().single()
  },

  getSupplierPayments: (sid) => DEMO_MODE
    ? ok(store.supplierPayments.filter(p => p.supplier_id === sid).sort((a, b) => new Date(b.payment_date) - new Date(a.payment_date)))
    : supabase.from('fuel_supplier_payments').select('*').eq('supplier_id', sid).order('payment_date', { ascending: false }),
}

// ── Pipe Inventory Schema Capability Cache & Idempotency Guard ───────────────
// Automatically adapts between:
//   (A) Migrated Supabase DB (Migrations 005/006/008: atomic RPCs, pipe_stock_godown,
//       client_request_id, txn_date, txn_ref, source_location/dest_location)
//   (B) Base schema_final.sql DB (pipe_stock_master, pipe_stock_vehicle, base pipe_transactions)
// Detected ONCE per session to avoid repeated 404/400 schema-cache round-trips.
const _pipeSchemaCaps = {
  rpcAvailable: null,    // null | true | false
  godownTable: null,     // null | 'pipe_stock_godown' | 'pipe_stock_master'
  txnExtendedCols: null, // null | true | false
}
const _pipeInFlightReqs = new Map()
const _pipeCompletedReqs = new Map()

function isMissingRpcError(error) {
  if (!error) return false
  const msg = String(error.message || '')
  return error.code === '42883' || error.code === 'PGRST202' || /Could not find the function/i.test(msg)
}

function isMissingTableError(error, tableName) {
  if (!error) return false
  const msg = String(error.message || '')
  return error.code === '42P01' || error.code === 'PGRST205' || msg.includes(tableName)
}

function isPipeTxnSchemaError(error) {
  if (!error) return false
  const msg = String(error.message || '')
  return (
    error.code === 'PGRST204' ||
    error.code === '42703' ||
    error.code === '23514' ||
    /Could not find the .* column|schema cache|pipe_transactions_txn_type_check|txn_type/i.test(msg)
  )
}

function normalizePipeWriteError(error) {
  if (!error) return null
  const msg = String(error.message || '')
  if (error.code === '22P02' && /invalid input syntax for type integer/i.test(msg)) {
    return {
      ...error,
      message: 'Enter a whole number quantity (e.g. 10, 25). Run migration 008_pipe_inventory_complete_fix.sql in Supabase to enable decimals.',
    }
  }
  return error
}

// Deterministic valid RFC-4122 UUID from any string seed (safe for PostgreSQL UUID columns)
function deterministicUuid(seed) {
  const str = String(seed || '')
  const hexParts = []
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  let h3 = 0xdeadbeef
  let h4 = 0xcafebabe
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0
    h3 = Math.imul(h3 ^ (c * 31 + i), 0xc2b2ae35) >>> 0
    h4 = Math.imul(h4 ^ ((c << 3) ^ i), 0x27d4eb2f) >>> 0
  }
  hexParts.push(
    h1.toString(16).padStart(8, '0'),
    h2.toString(16).padStart(8, '0'),
    h3.toString(16).padStart(8, '0'),
    h4.toString(16).padStart(8, '0')
  )
  const raw = hexParts.join('')
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-4${raw.slice(13, 16)}-8${raw.slice(17, 20)}-${raw.slice(20, 32)}`
}

async function withPipeRequestDedup(clientRequestId, work) {
  if (!clientRequestId) return work()
  const completed = _pipeCompletedReqs.get(clientRequestId)
  if (completed) {
    return { data: { ...completed, duplicate: true }, error: null }
  }
  const inFlight = _pipeInFlightReqs.get(clientRequestId)
  if (inFlight) return inFlight

  const promise = (async () => {
    try {
      const res = await work()
      if (res && !res.error && res.data) {
        if (_pipeCompletedReqs.size >= 200) {
          const oldestKey = _pipeCompletedReqs.keys().next().value
          _pipeCompletedReqs.delete(oldestKey)
        }
        _pipeCompletedReqs.set(clientRequestId, res.data)
      }
      return res
    } finally {
      _pipeInFlightReqs.delete(clientRequestId)
    }
  })()
  _pipeInFlightReqs.set(clientRequestId, promise)
  return promise
}

async function resolveGodownTable() {
  if (_pipeSchemaCaps.godownTable) return _pipeSchemaCaps.godownTable
  const probe = await supabase.from('pipe_stock_godown').select('id').limit(1)
  if (!probe.error) {
    _pipeSchemaCaps.godownTable = 'pipe_stock_godown'
    return 'pipe_stock_godown'
  }
  if (isMissingTableError(probe.error, 'pipe_stock_godown')) {
    _pipeSchemaCaps.godownTable = 'pipe_stock_master'
    return 'pipe_stock_master'
  }
  return 'pipe_stock_master'
}

function getGodownQtyCol(table) {
  return table === 'pipe_stock_godown' ? 'current_qty' : 'total_qty'
}

async function readLocationStockRow(isGodown, vehicleId, pipeTypeId) {
  if (isGodown) {
    const table = await resolveGodownTable()
    const qtyCol = getGodownQtyCol(table)
    const res = await supabase.from(table).select(`id, ${qtyCol}`).eq('pipe_type_id', pipeTypeId).maybeSingle()
    if (res.error) return { error: res.error }
    return {
      table,
      qtyCol,
      row: res.data || null,
      rawQty: res.data ? res.data[qtyCol] : null,
      qty: Number(res.data?.[qtyCol] ?? 0),
      error: null,
    }
  }
  const res = await supabase
    .from('pipe_stock_vehicle')
    .select('id, current_qty')
    .eq('vehicle_id', vehicleId)
    .eq('pipe_type_id', pipeTypeId)
    .maybeSingle()
  if (res.error) return { error: res.error }
  return {
    table: 'pipe_stock_vehicle',
    qtyCol: 'current_qty',
    row: res.data || null,
    rawQty: res.data ? res.data.current_qty : null,
    qty: Number(res.data?.current_qty ?? 0),
    error: null,
  }
}

async function writeLocationStockRow({ isGodown, vehicleId, pipeTypeId, state, nextQty, nowIso }) {
  const { table, qtyCol, row, rawQty } = state
  if (row) {
    const upd = await supabase
      .from(table)
      .update({ [qtyCol]: nextQty, updated_at: nowIso })
      .eq('id', row.id)
      .eq(qtyCol, rawQty)
      .select(`id, ${qtyCol}`)
    if (upd.error) return { error: normalizePipeWriteError(upd.error) }
    if (!upd.data?.length) return { error: { message: 'Stock was modified concurrently. Please try again.' } }
    return { rowId: row.id, created: false, error: null }
  }
  const insertPayload = isGodown
    ? { pipe_type_id: pipeTypeId, [qtyCol]: nextQty, updated_at: nowIso }
    : { vehicle_id: vehicleId, pipe_type_id: pipeTypeId, [qtyCol]: nextQty, updated_at: nowIso }
  const ins = await supabase.from(table).insert(insertPayload).select(`id, ${qtyCol}`)
  if (ins.error) return { error: normalizePipeWriteError(ins.error) }
  return { rowId: ins.data?.[0]?.id || null, created: true, error: null }
}

async function rollbackLocationStockRow({ state, writeRes }) {
  if (!state || !writeRes?.rowId) return
  const { table, qtyCol, row, qty } = state
  const restoreQty = row ? qty : 0
  try {
    await supabase
      .from(table)
      .update({ [qtyCol]: restoreQty, updated_at: new Date().toISOString() })
      .eq('id', writeRes.rowId)
  } catch {}
}

function mapLegacyPipeTxnType(txnType) {
  if (txnType === 'stock_added') return 'purchase'
  if (txnType === 'stock_reduced') return 'adjustment'
  return txnType
}

function buildLegacyPipeTxnRow(e) {
  const row = {
    pipe_type_id:      e.pipe_type_id,
    txn_type:          mapLegacyPipeTxnType(e.txn_type),
    quantity:          e.quantity,
    source_vehicle_id: e.source_vehicle_id ?? null,
    dest_vehicle_id:   e.dest_vehicle_id ?? null,
    reference_note:    e.reference_note ?? null,
    created_by:        e.created_by ?? null,
  }
  if (e.txn_date && e.txn_date !== todayLocalISO()) {
    row.created_at = `${e.txn_date}T12:00:00.000Z`
  }
  return row
}

function buildExtendedPipeTxnRow(e, includeLocationCols) {
  const row = {
    pipe_type_id:      e.pipe_type_id,
    txn_type:          e.txn_type,
    quantity:          e.quantity,
    txn_date:          e.txn_date,
    source_vehicle_id: e.source_vehicle_id ?? null,
    dest_vehicle_id:   e.dest_vehicle_id ?? null,
    reference_note:    e.reference_note ?? null,
    txn_ref:           e.txn_ref ?? null,
    client_request_id: e.client_request_id ?? null,
    created_by:        e.created_by ?? null,
  }
  if (includeLocationCols) {
    row.source_location = e.source_location ?? null
    row.dest_location   = e.dest_location ?? null
  }
  return row
}

async function checkPipeDbDuplicate(clientRequestId, txnType) {
  if (!clientRequestId || _pipeSchemaCaps.txnExtendedCols === false) return null
  const dup = await supabase
    .from('pipe_transactions')
    .select('id, txn_ref')
    .eq('client_request_id', clientRequestId)
    .eq('txn_type', txnType)
    .limit(1)
  if (dup.error) {
    if (isPipeTxnSchemaError(dup.error)) {
      _pipeSchemaCaps.txnExtendedCols = false
    }
    return null
  }
  _pipeSchemaCaps.txnExtendedCols = true
  return dup.data?.[0] || null
}

async function insertPipeTransactionsSafe(entries) {
  const list = Array.isArray(entries) ? entries : [entries]
  if (_pipeSchemaCaps.txnExtendedCols !== false) {
    const includeLocCols = _pipeSchemaCaps.godownTable === 'pipe_stock_godown'
    const extPayload = list.map(e => buildExtendedPipeTxnRow(e, includeLocCols))
    const extRes = await supabase
      .from('pipe_transactions')
      .insert(list.length === 1 ? extPayload[0] : extPayload)
      .select('id, pipe_type_id, txn_type, quantity, source_vehicle_id, dest_vehicle_id, reference_note, created_at')
    if (!extRes.error) {
      _pipeSchemaCaps.txnExtendedCols = true
      const rows = Array.isArray(extRes.data) ? extRes.data : (extRes.data ? [extRes.data] : [])
      return { data: rows, error: null }
    }
    if (!isPipeTxnSchemaError(extRes.error)) {
      return { data: null, error: normalizePipeWriteError(extRes.error) }
    }
    _pipeSchemaCaps.txnExtendedCols = false
  }

  // Schema-safe base pipe_transactions insert (100% compatible with original schema_final.sql)
  const legacyPayload = list.map(buildLegacyPipeTxnRow)
  const legRes = await supabase
    .from('pipe_transactions')
    .insert(list.length === 1 ? legacyPayload[0] : legacyPayload)
    .select('id, pipe_type_id, txn_type, quantity, source_vehicle_id, dest_vehicle_id, reference_note, created_at')
  if (legRes.error) {
    return { data: null, error: normalizePipeWriteError(legRes.error) }
  }
  const rows = Array.isArray(legRes.data) ? legRes.data : (legRes.data ? [legRes.data] : [])
  return { data: rows, error: null }
}

// ── Inventory ──────────────────────────────────────────────
export const inventoryApi = {
  _resetSchemaCaps: () => {
    _pipeSchemaCaps.rpcAvailable = null
    _pipeSchemaCaps.godownTable = null
    _pipeSchemaCaps.txnExtendedCols = null
    _pipeInFlightReqs.clear()
    _pipeCompletedReqs.clear()
  },

  _getSchemaCaps: () => ({ ..._pipeSchemaCaps }),

  getCategories: () => DEMO_MODE
    ? ok(store.pipeCategories.filter(c => c.is_active))
    : supabase.from('pipe_categories').select('*').eq('is_active', true).order('name'),

  getPipeTypes: () => DEMO_MODE
    ? ok(store.pipeTypes.filter(pt => pt.is_active))
    : supabase.from('pipe_types').select('*, pipe_categories(name)').eq('is_active', true).order('name'),

  getStockMaster: () => DEMO_MODE
    ? ok(store.stockMaster)
    : supabase.from('pipe_stock_master').select('*, pipe_types(name, size, unit, pipe_categories(name))'),

  getStockByVehicle: (vid) => DEMO_MODE
    ? ok(store.vehicleStock.filter(s => s.vehicle_id === vid))
    : supabase.from('pipe_stock_vehicle').select('*, pipe_types(name, size, unit)').eq('vehicle_id', vid),

  getAllVehicleStock: () => DEMO_MODE
    ? ok(store.vehicleStock)
    : supabase.from('pipe_stock_vehicle').select('*, pipe_types(name, size, unit), vehicles(name, reg_number)'),

  getGodownStock: async () => {
    if (DEMO_MODE) return ok([])
    if (_pipeSchemaCaps.godownTable !== 'pipe_stock_master') {
      const res = await supabase.from('pipe_stock_godown').select('*, pipe_types(name, size)')
      if (!res.error) {
        _pipeSchemaCaps.godownTable = 'pipe_stock_godown'
        return { data: res.data || [], error: null }
      }
      if (!isMissingTableError(res.error, 'pipe_stock_godown')) return res
      _pipeSchemaCaps.godownTable = 'pipe_stock_master'
    }

    // Live-DB fallback: reuse existing central warehouse table `pipe_stock_master`
    const fb = await supabase.from('pipe_stock_master').select('*, pipe_types(name, size)')
    if (fb.error) return fb
    const mapped = (fb.data || []).map(row => ({
      ...row,
      current_qty: Number(row.total_qty ?? 0),
    }))
    return { data: mapped, error: null }
  },

  getTransactions: (filters = {}) => {
    if (DEMO_MODE) {
      let data = [...store.pipeTransactions]
      if (filters.pipe_type_id) data = data.filter(t => t.pipe_type_id === filters.pipe_type_id)
      if (filters.vehicle_id)   data = data.filter(t => t.source_vehicle_id === filters.vehicle_id || t.dest_vehicle_id === filters.vehicle_id)
      return ok(data.sort((a, b) => new Date(b.created_at) - new Date(a.created_at)))
    }
    let q = supabase.from('pipe_transactions')
      .select('*, pipe_types(name, size, unit), vehicles!pipe_transactions_source_vehicle_id_fkey(name, reg_number), dest:vehicles!pipe_transactions_dest_vehicle_id_fkey(name, reg_number)')
      .order('created_at', { ascending: false })
    if (filters.pipe_type_id) q = q.eq('pipe_type_id', filters.pipe_type_id)
    if (filters.vehicle_id) {
      if (!isSafeFilterId(String(filters.vehicle_id))) {
        return err('Invalid vehicle filter identifier')
      }
      q = q.or(`source_vehicle_id.eq.${filters.vehicle_id},dest_vehicle_id.eq.${filters.vehicle_id}`)
    }
    return q
  },

  createCategory: (data) => {
    const safe = pickAllowedFields(data, ['name', 'description', 'is_active'])
    if (DEMO_MODE) {
      const rec = { ...safe, id: 'pc_new_' + Date.now(), is_active: true }
      store.pipeCategories.push(rec)
      return ok(rec)
    }
    return supabase.from('pipe_categories').insert(safe).select().single()
  },

  createPipeType: (data, existingPipeTypes = []) => {
    const valErr = validateNewPipeType(data, existingPipeTypes)
    if (valErr) return err(valErr)
    const payload = {
      ...pickAllowedFields(data, ['category_id', 'size', 'length_per_piece', 'unit', 'specifications']),
      name: String(data.name).trim(),
      is_active: true,
    }
    if (DEMO_MODE) {
      const cat = store.pipeCategories.find(c => c.id === payload.category_id)
      const rec = { ...payload, id: 'pt_new_' + Date.now(), pipe_categories: cat ? { name: cat.name } : null }
      store.pipeTypes.push(rec)
      const smRec = { id: 'sm_new_' + Date.now(), pipe_type_id: rec.id, total_stock: 0, pipe_types: { name: rec.name, size: rec.size, pipe_categories: cat ? { name: cat.name } : null } }
      store.stockMaster.push(smRec)
      return ok(rec)
    }
    return supabase.from('pipe_types').insert(payload).select().single()
  },

  // Safely seed the 2 pipe categories + 5 predefined pipe types directly into Supabase
  // using only base schema_final.sql columns (idempotent — skips any that already exist).
  seedPredefinedPipeTypes: async () => {
    // 1. Ensure PVC Pipe and MS Pipe categories exist
    const { data: existingCats, error: catErr } = await supabase.from('pipe_categories').select('*')
    if (catErr) return { data: null, error: catErr }

    const catByName = new Map((existingCats || []).map(c => [String(c.name || '').trim().toLowerCase(), c]))
    for (const catName of ['PVC Pipe', 'MS Pipe']) {
      if (!catByName.has(catName.toLowerCase())) {
        const { data: inserted, error: insErr } = await supabase
          .from('pipe_categories')
          .insert({ name: catName, description: `${catName} Borewell Casing`, is_active: true })
          .select()
          .single()
        if (insErr) return { data: null, error: insErr }
        catByName.set(catName.toLowerCase(), inserted)
      }
    }

    // 2. Fetch all existing pipe_types to avoid duplicates
    const { data: existingTypes, error: ptErr } = await supabase.from('pipe_types').select('*')
    if (ptErr) return { data: null, error: ptErr }

    const existingMap = new Map((existingTypes || []).map(pt => [normalizePipeName(pt.name), pt]))
    let createdCount = 0

    for (const def of PREDEFINED_PIPE_TYPES) {
      const key = normalizePipeName(def.name)
      const cat = catByName.get(def.category.toLowerCase())
      const existing = existingMap.get(key)
      if (!existing) {
        const { error: insErr } = await supabase.from('pipe_types').insert({
          category_id: cat.id,
          name: def.name,
          size: def.size,
          is_active: true,
        })
        if (insErr) return { data: null, error: insErr }
        createdCount++
      } else if (existing.is_active === false) {
        const { error: updErr } = await supabase
          .from('pipe_types')
          .update({ is_active: true })
          .eq('id', existing.id)
        if (updErr) return { data: null, error: updErr }
        createdCount++
      }
    }

    return { data: { seeded: createdCount }, error: null }
  },

  archivePipeTypeSafe: async (pipeTypeId) => {
    if (!pipeTypeId) return err('Pipe type ID is required')
    const { data, error } = await supabase.rpc('pipe_archive_type_safe', { p_pipe_type_id: pipeTypeId })
    if (error) {
      const msg = error.message || ''
      if (msg.includes('Could not find the function') || error.code === '42883' || error.code === 'PGRST202') {
        return err('Database migration 005_pipe_inventory_system.sql is required to archive pipe types safely.')
      }
      return { data: null, error }
    }
    return { data, error: null }
  },

  // Atomic, idempotent Add Stock to Godown OR Vehicle
  // Uses Migration 006/008 RPC when installed; otherwise operates directly on live
  // Supabase tables with cached schema-capability detection, optimistic locking,
  // idempotency guard, and full rollback if transaction logging fails.
  addStockSafe: async ({ location, vehicle_id, pipe_type_id, pipe_type_name, quantity, txn_date, notes, user_id, client_request_id }) => {
    const locVal = location ?? vehicle_id
    if (!locVal) return err('Please select a stock location')
    if (!pipe_type_id) return err('Please select a pipe type')
    if (pipe_type_name && isExcludedPipeType(pipe_type_name)) {
      return err(`"${pipe_type_name}" is not a valid pipe inventory type`)
    }
    const qty = Number(Number(quantity).toFixed(2))
    if (!Number.isFinite(qty) || qty <= 0) return err('Quantity must be greater than zero')

    const isGodown = isGodownLocation(locVal)
    const cleanDate  = txn_date || todayLocalISO()
    const cleanNotes = notes ? String(notes).trim() : null

    return withPipeRequestDedup(client_request_id, async () => {
      if (_pipeSchemaCaps.rpcAvailable !== false) {
        const { data, error } = await supabase.rpc('pipe_add_stock_location_safe', {
          p_location_type:     isGodown ? 'godown' : 'vehicle',
          p_vehicle_id:        isGodown ? null : locVal,
          p_pipe_type_id:      pipe_type_id,
          p_quantity:          qty,
          p_txn_date:          cleanDate,
          p_notes:             cleanNotes,
          p_user_id:           user_id || null,
          p_client_request_id: client_request_id || null,
        })
        if (!error) {
          _pipeSchemaCaps.rpcAvailable = true
          return { data, error: null }
        }
        if (!isMissingRpcError(error)) return { data: null, error: normalizePipeWriteError(error) }
        _pipeSchemaCaps.rpcAvailable = false
      }

      // ── Live-DB fallback (schema-compatible + atomic rollback) ──
      const dup = await checkPipeDbDuplicate(client_request_id, 'stock_added')
      if (dup) {
        return { data: { transaction_id: dup.id, txn_ref: dup.txn_ref, duplicate: true }, error: null }
      }

      const state = await readLocationStockRow(isGodown, isGodown ? null : locVal, pipe_type_id)
      if (state.error) return { data: null, error: state.error }

      const newQty = Number((state.qty + qty).toFixed(2))
      const nowIso = new Date().toISOString()
      const writeRes = await writeLocationStockRow({
        isGodown,
        vehicleId: isGodown ? null : locVal,
        pipeTypeId: pipe_type_id,
        state,
        nextQty: newQty,
        nowIso,
      })
      if (writeRes.error) return { data: null, error: writeRes.error }

      const txnRef = `ADD-${cleanDate.replace(/-/g, '')}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`
      const txRes = await insertPipeTransactionsSafe({
        pipe_type_id,
        txn_type:          'stock_added',
        quantity:          qty,
        txn_date:          cleanDate,
        source_location:   null,
        source_vehicle_id: null,
        dest_location:     isGodown ? 'godown' : 'vehicle',
        dest_vehicle_id:   isGodown ? null : locVal,
        reference_note:    cleanNotes,
        txn_ref:           txnRef,
        client_request_id: client_request_id || null,
        created_by:        user_id || null,
      })

      if (txRes.error) {
        await rollbackLocationStockRow({ state, writeRes })
        return { data: null, error: txRes.error }
      }

      return {
        data: {
          transaction_id: txRes.data?.[0]?.id || null,
          transactions:   txRes.data || [],
          txn_ref:        txnRef,
          new_qty:        newQty,
          duplicate:      false,
        },
        error: null,
      }
    })
  },

  // Atomic, idempotent Plus (+) / Minus (-) Stock Adjustment on Godown OR Vehicle
  adjustStockSafe: async ({ location, vehicle_id, pipe_type_id, pipe_type_name, delta, reason, txn_date, user_id, client_request_id }) => {
    const locVal = location ?? vehicle_id
    if (!locVal) return err('Stock location is required')
    if (!pipe_type_id) return err('Pipe type is required')
    if (pipe_type_name && isExcludedPipeType(pipe_type_name)) {
      return err(`"${pipe_type_name}" is not a valid pipe inventory type`)
    }
    const d = Number(Number(delta).toFixed(2))
    if (!Number.isFinite(d) || d === 0) return err('Adjustment quantity must be non-zero')
    if (d < 0 && !String(reason || '').trim()) return err('A reason is required when reducing stock')

    const isGodown = isGodownLocation(locVal)
    const cleanDate = txn_date || todayLocalISO()
    const cleanRsn  = reason ? String(reason).trim() : null

    return withPipeRequestDedup(client_request_id, async () => {
      if (_pipeSchemaCaps.rpcAvailable !== false) {
        const { data, error } = await supabase.rpc('pipe_adjust_stock_location_safe', {
          p_location_type:     isGodown ? 'godown' : 'vehicle',
          p_vehicle_id:        isGodown ? null : locVal,
          p_pipe_type_id:      pipe_type_id,
          p_delta:             d,
          p_reason:            cleanRsn,
          p_txn_date:          cleanDate,
          p_user_id:           user_id || null,
          p_client_request_id: client_request_id || null,
        })
        if (!error) {
          _pipeSchemaCaps.rpcAvailable = true
          return { data, error: null }
        }
        if (!isMissingRpcError(error)) return { data: null, error: normalizePipeWriteError(error) }
        _pipeSchemaCaps.rpcAvailable = false
      }

      // ── Live-DB fallback (schema-compatible + atomic rollback) ──
      const txnType = d > 0 ? 'stock_added' : 'stock_reduced'
      const dup = await checkPipeDbDuplicate(client_request_id, txnType)
      if (dup) {
        return { data: { transaction_id: dup.id, txn_ref: dup.txn_ref, duplicate: true }, error: null }
      }

      const state = await readLocationStockRow(isGodown, isGodown ? null : locVal, pipe_type_id)
      if (state.error) return { data: null, error: state.error }

      const newQty = Number((state.qty + d).toFixed(2))
      if (newQty < 0) {
        return err(`Insufficient ${isGodown ? 'Godown ' : ''}stock. Available: ${state.qty}, Requested reduction: ${Math.abs(d)}`)
      }

      const nowIso = new Date().toISOString()
      const writeRes = await writeLocationStockRow({
        isGodown,
        vehicleId: isGodown ? null : locVal,
        pipeTypeId: pipe_type_id,
        state,
        nextQty: newQty,
        nowIso,
      })
      if (writeRes.error) return { data: null, error: writeRes.error }

      const txnRef = `${d > 0 ? 'ADJ+' : 'ADJ-'}${cleanDate.replace(/-/g, '')}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`
      const txRes = await insertPipeTransactionsSafe({
        pipe_type_id,
        txn_type:          txnType,
        quantity:          d,
        txn_date:          cleanDate,
        source_location:   d < 0 ? (isGodown ? 'godown' : 'vehicle') : null,
        source_vehicle_id: d < 0 && !isGodown ? locVal : null,
        dest_location:     d > 0 ? (isGodown ? 'godown' : 'vehicle') : null,
        dest_vehicle_id:   d > 0 && !isGodown ? locVal : null,
        reference_note:    cleanRsn,
        txn_ref:           txnRef,
        client_request_id: client_request_id || null,
        created_by:        user_id || null,
      })

      if (txRes.error) {
        await rollbackLocationStockRow({ state, writeRes })
        return { data: null, error: txRes.error }
      }

      return {
        data: {
          transaction_id: txRes.data?.[0]?.id || null,
          transactions:   txRes.data || [],
          txn_ref:        txnRef,
          new_qty:        newQty,
          duplicate:      false,
        },
        error: null,
      }
    })
  },

  // Atomic, deadlock-safe, idempotent Transfer: Godown->Vehicle, Vehicle->Godown, Vehicle->Vehicle
  transferPipesSafe: async ({ pipe_type_id, pipe_type_name, from_location, to_location, from_vehicle_id, to_vehicle_id, quantity, txn_date, notes, user_id, client_request_id }) => {
    const fromVal = from_location ?? from_vehicle_id
    const toVal   = to_location   ?? to_vehicle_id
    if (!pipe_type_id) return err('Please select a pipe type')
    if (pipe_type_name && isExcludedPipeType(pipe_type_name)) {
      return err(`"${pipe_type_name}" is not a valid pipe inventory type`)
    }
    if (!fromVal || !toVal) return err('Both source and destination locations are required')
    if (fromVal === toVal) return err('Source and destination locations must be different')
    const qty = Number(Number(quantity).toFixed(2))
    if (!Number.isFinite(qty) || qty <= 0) return err('Transfer quantity must be greater than zero')

    const fromGodown = isGodownLocation(fromVal)
    const toGodown   = isGodownLocation(toVal)
    if (fromGodown && toGodown) return err('Source and destination locations must be different')
    const cleanDate  = txn_date || todayLocalISO()
    const cleanNotes = notes ? String(notes).trim() : null

    return withPipeRequestDedup(client_request_id, async () => {
      if (_pipeSchemaCaps.rpcAvailable !== false) {
        const { data, error } = await supabase.rpc('pipe_transfer_location_safe', {
          p_pipe_type_id:      pipe_type_id,
          p_from_type:         fromGodown ? 'godown' : 'vehicle',
          p_from_vehicle_id:   fromGodown ? null : fromVal,
          p_to_type:           toGodown ? 'godown' : 'vehicle',
          p_to_vehicle_id:     toGodown ? null : toVal,
          p_quantity:          qty,
          p_txn_date:          cleanDate,
          p_notes:             cleanNotes,
          p_user_id:           user_id || null,
          p_client_request_id: client_request_id || null,
        })
        if (!error) {
          _pipeSchemaCaps.rpcAvailable = true
          return { data, error: null }
        }
        if (!isMissingRpcError(error)) return { data: null, error: normalizePipeWriteError(error) }
        _pipeSchemaCaps.rpcAvailable = false
      }

      // ── Live-DB fallback: parallel read + optimistic lock + full compensating rollback ──
      const dup = await checkPipeDbDuplicate(client_request_id, 'transfer_out')
      if (dup) {
        return { data: { txn_ref: dup.txn_ref, duplicate: true }, error: null }
      }

      // 1. Read source & destination balances in parallel (saves 1 full round-trip)
      const [srcState, dstState] = await Promise.all([
        readLocationStockRow(fromGodown, fromGodown ? null : fromVal, pipe_type_id),
        readLocationStockRow(toGodown, toGodown ? null : toVal, pipe_type_id),
      ])
      if (srcState.error) return { data: null, error: srcState.error }
      if (dstState.error) return { data: null, error: dstState.error }

      if (!srcState.row || srcState.qty < qty) {
        return err(`Insufficient stock in ${fromGodown ? 'Godown' : 'source vehicle'}. Available: ${srcState.qty}, Requested: ${qty}`)
      }

      const srcNext = Number((srcState.qty - qty).toFixed(2))
      const dstNext = Number((dstState.qty + qty).toFixed(2))
      const nowIso = new Date().toISOString()

      // 2. Deduct from source with optimistic concurrency guard
      const srcWrite = await writeLocationStockRow({
        isGodown: fromGodown,
        vehicleId: fromGodown ? null : fromVal,
        pipeTypeId: pipe_type_id,
        state: srcState,
        nextQty: srcNext,
        nowIso,
      })
      if (srcWrite.error) return { data: null, error: srcWrite.error }

      // 3. Add to destination; roll back source on any error
      const dstWrite = await writeLocationStockRow({
        isGodown: toGodown,
        vehicleId: toGodown ? null : toVal,
        pipeTypeId: pipe_type_id,
        state: dstState,
        nextQty: dstNext,
        nowIso,
      })
      if (dstWrite.error) {
        await rollbackLocationStockRow({ state: srcState, writeRes: srcWrite })
        return { data: null, error: dstWrite.error }
      }

      // 4. Record paired transfer_out & transfer_in transactions; roll back BOTH on failure
      const txnRef = `TRF-${cleanDate.replace(/-/g, '')}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`
      const txRes = await insertPipeTransactionsSafe([
        {
          pipe_type_id,
          txn_type:          'transfer_out',
          quantity:          -qty,
          txn_date:          cleanDate,
          source_location:   fromGodown ? 'godown' : 'vehicle',
          source_vehicle_id: fromGodown ? null : fromVal,
          dest_location:     toGodown ? 'godown' : 'vehicle',
          dest_vehicle_id:   toGodown ? null : toVal,
          reference_note:    cleanNotes,
          txn_ref:           txnRef,
          client_request_id: client_request_id || null,
          created_by:        user_id || null,
        },
        {
          pipe_type_id,
          txn_type:          'transfer_in',
          quantity:          qty,
          txn_date:          cleanDate,
          source_location:   fromGodown ? 'godown' : 'vehicle',
          source_vehicle_id: fromGodown ? null : fromVal,
          dest_location:     toGodown ? 'godown' : 'vehicle',
          dest_vehicle_id:   toGodown ? null : toVal,
          reference_note:    cleanNotes,
          txn_ref:           txnRef,
          client_request_id: client_request_id || null,
          created_by:        user_id || null,
        },
      ])

      if (txRes.error) {
        await Promise.all([
          rollbackLocationStockRow({ state: srcState, writeRes: srcWrite }),
          rollbackLocationStockRow({ state: dstState, writeRes: dstWrite }),
        ])
        return { data: null, error: txRes.error }
      }

      return {
        data: {
          txn_ref:      txnRef,
          from_qty:     srcNext,
          to_qty:       dstNext,
          transactions: txRes.data || [],
          duplicate:    false,
        },
        error: null,
      }
    })
  },

  /**
   * Idempotently deduct pipes billed on an invoice from the assigned vehicle's pipe stock,
   * and log best-effort `job_pipe_usage` rows for the job detail view.
   * Never drives stock negative; reports exact per-item outcome.
   */
  deductVehiclePipesForInvoice: async ({ vehicle_id, job_id, invoice_id, invoice_number, txn_date, items = [], user_id = null }) => {
    if (!vehicle_id || !invoice_id || !Array.isArray(items) || items.length === 0) {
      return { deducted: [], skipped: [], errors: [] }
    }
    const cleanDate = txn_date || todayLocalISO()
    const deducted = []
    const skipped  = []
    const errors   = []

    for (const item of items) {
      const qty = Number(Number(item.quantity).toFixed(2))
      if (!item.pipe_type_id || !Number.isFinite(qty) || qty <= 0) {
        skipped.push(item)
        continue
      }

      const clientReqId = deterministicUuid(`inv_pipe_${invoice_id}_${item.pipe_type_id}`)
      const reason = `Used on Invoice ${invoice_number || invoice_id}`

      // Cross-reload DB idempotency even when `client_request_id` column is absent
      const existingNoteCheck = await supabase
        .from('pipe_transactions')
        .select('id')
        .eq('pipe_type_id', item.pipe_type_id)
        .eq('source_vehicle_id', vehicle_id)
        .eq('reference_note', reason)
        .limit(1)
      if (!existingNoteCheck.error && existingNoteCheck.data?.length) {
        deducted.push({ pipe_type_id: item.pipe_type_id, pipe_type_name: item.pipe_type_name, quantity: qty, duplicate: true })
        continue
      }

      const res = await inventoryApi.adjustStockSafe({
        location:          vehicle_id,
        pipe_type_id:      item.pipe_type_id,
        pipe_type_name:    item.pipe_type_name,
        delta:             -qty,
        reason,
        txn_date:          cleanDate,
        user_id,
        client_request_id: clientReqId,
      })

      if (res?.error) {
        errors.push({ pipe_type_name: item.pipe_type_name, message: res.error.message || 'Deduction failed' })
      } else {
        deducted.push({ pipe_type_id: item.pipe_type_id, pipe_type_name: item.pipe_type_name, quantity: qty, duplicate: Boolean(res?.data?.duplicate) })
        if (job_id && !res?.data?.duplicate) {
          try {
            await supabase.from('job_pipe_usage').insert({
              job_id,
              vehicle_id,
              pipe_type_id: item.pipe_type_id,
              quantity_used: qty,
            })
          } catch {}
        }
      }
    }

    return { deducted, skipped, errors }
  },

  // Legacy wrappers preserved for backward compatibility
  createStockEntry: (data) => inventoryApi.addStockSafe({
    vehicle_id: data.vehicle_id,
    pipe_type_id: data.pipe_type_id,
    quantity: data.quantity,
    txn_date: data.txn_date,
    notes: data.notes,
    user_id: data.userId || data.user_id,
    client_request_id: data.client_request_id,
  }),

  transferPipes: (fromVehicle, toVehicle, pipeTypeId, qty, userId, notes, txnDate, clientRequestId) =>
    inventoryApi.transferPipesSafe({
      pipe_type_id: pipeTypeId,
      from_vehicle_id: fromVehicle,
      to_vehicle_id: toVehicle,
      quantity: qty,
      txn_date: txnDate,
      notes,
      user_id: userId,
      client_request_id: clientRequestId,
    }),
}

// ── Invoices ───────────────────────────────────────────────
export const billingApi = {
  getAll: (filters = {}) => {
    if (DEMO_MODE) {
      let data = [...store.invoices].map(inv => {
        // Enrich each invoice with customer_name and customer_village from the customers store
        const customer = store.customers.find(c => c.id === inv.customer_id)
        return {
          ...inv,
          customer_name:    customer?.name    || inv.customers?.name    || '',
          customer_village: customer?.village || '',
          vehicle_name:     store.vehicles.find(v => v.id === inv.vehicle_id)?.name || inv.vehicles?.name || '',
          total_depth_ft:   inv.total_depth_ft || inv.depth_feet || 0,
          balance_due:      inv.outstanding ?? Math.max(0, Number(inv.final_amount) - Number(inv.amount_paid || 0)),
        }
      })
      if (filters.status)      data = data.filter(i => i.status === filters.status)
      if (filters.customer_id) data = data.filter(i => i.customer_id === filters.customer_id)
      return ok(data)
    }
    let q = supabase.from('vw_invoice_summary').select('*').order('invoice_date', { ascending: false })
    if (filters.status)      q = q.eq('status', filters.status)
    if (filters.customer_id) q = q.eq('customer_id', filters.customer_id)
    return q
  },

  getById: (id) => {
    if (DEMO_MODE) {
      const inv = store.invoices.find(i => i.id === id)
      if (!inv) return ok(null)
      const customer = store.customers.find(c => c.id === inv.customer_id)
      const vehicle  = store.vehicles.find(v => v.id === inv.vehicle_id)
      const job      = store.jobs.find(j => j.id === inv.job_id)
      // Return stored extra charges; fall back to empty array for older invoices
      return ok({ ...inv, customers: customer, vehicles: vehicle, borewell_jobs: job, invoice_charges: inv._charges || [] })
    }
    return supabase.from('invoices').select('*, customers(*), vehicles(*), borewell_jobs(*), invoice_charges(*)').eq('id', id).single()
  },

  create: async (invoiceData, charges) => {
    if (DEMO_MODE) {
      const nums = store.invoices.map(i => parseInt((i.invoice_number || '').replace(/\D/g, ''), 10)).filter(n => !isNaN(n))
      const max  = nums.length ? Math.max(...nums) : 0
      // Persist extra charges inside the record so getById can return them
      const chargeRecs = (charges || []).map((c, i) => ({ ...c, id: 'ic_' + Date.now() + '_' + i }))
      const rec  = {
        ...invoiceData,
        id: 'i_new_' + Date.now(),
        invoice_number: 'INV-2024-' + String(max + 1).padStart(4, '0'),
        _charges: chargeRecs,          // stored for DEMO getById
      }
      store.invoices.push(rec)
      // Also update job status to invoice_generated if job is 'completed'
      if (invoiceData.job_id) {
        const jIdx = store.jobs.findIndex(j => j.id === invoiceData.job_id)
        if (jIdx >= 0 && store.jobs[jIdx].status === 'completed') {
          store.jobs[jIdx].status = 'invoice_generated'
        }
      }
      return ok(rec)
    }
    const basicAmt = Number(invoiceData.basic_amount ?? 0)
    const addlAmt  = Number(invoiceData.additional_total ?? 0)
    const discAmt  = Number(invoiceData.discount ?? 0)
    const finalAmt = Number(invoiceData.final_amount ?? 0)
    if (!Number.isFinite(basicAmt) || basicAmt < 0 || !Number.isFinite(addlAmt) || addlAmt < 0 || !Number.isFinite(discAmt) || discAmt < 0 || !Number.isFinite(finalAmt) || finalAmt < 0) {
      throw new Error('Invoice amounts and discounts cannot be negative')
    }
    if (discAmt > basicAmt + addlAmt) {
      throw new Error('Discount cannot exceed total invoice amount')
    }
    const { data: inv, error } = await supabase.from('invoices').insert({
      job_id:           invoiceData.job_id,
      customer_id:      invoiceData.customer_id,
      vehicle_id:       invoiceData.vehicle_id      || null,
      invoice_date:     invoiceData.invoice_date,
      total_depth_ft:   invoiceData.total_depth_ft  ?? null,
      rate_per_foot:    invoiceData.rate_per_foot    ?? null,
      basic_amount:     basicAmt,
      additional_total: addlAmt,
      discount:         discAmt,
      final_amount:     finalAmt,
      notes:            invoiceData.notes            || null,
      line_items:       invoiceData.line_items       || null,
      status:           ['unpaid', 'partial', 'paid'].includes(invoiceData.status) ? invoiceData.status : 'unpaid',
    }).select().single()
    if (error) throw new Error(error.message || 'Failed to create invoice')
    if (charges && charges.length > 0) {
      const chargeRows = charges.map(c => ({
        invoice_id:  inv.id,
        description: String(c.description || '').trim(),
        amount:      Math.max(0, Number(c.amount || 0)),
      }))
      const { error: ce } = await supabase.from('invoice_charges').insert(chargeRows)
      if (ce) throw ce
    }
    return inv
  },

  getByCustomer: async (cid) => {
    if (DEMO_MODE) return ok(store.invoices.filter(i => i.customer_id === cid))
    // Query invoices table directly (not the view) so the customer_id filter is reliable.
    // Also compute amount_paid and outstanding by joining payments.
    const { data, error } = await supabase
      .from('invoices')
      .select('*, payments(amount)')
      .eq('customer_id', cid)
      .order('invoice_date', { ascending: false })
    if (error) return { data: null, error }
    // Annotate each invoice with computed amount_paid and outstanding
    const enriched = (data || []).map(inv => {
      const amount_paid = (inv.payments || []).reduce((s, p) => s + Number(p.amount || 0), 0)
      return { ...inv, amount_paid, outstanding: Math.max(0, Number(inv.final_amount) - amount_paid) }
    })
    return { data: enriched, error: null }
  },

  getByJob: (jid) => DEMO_MODE
    ? ok(store.invoices.filter(i => i.job_id === jid))
    : supabase.from('invoices').select('*, invoice_charges(*)').eq('job_id', jid),

  delete: async (id) => {
    if (!id) throw new Error('Invoice ID is required')
    if (DEMO_MODE) {
      const idx = store.invoices.findIndex(i => i.id === id)
      if (idx < 0) throw new Error('Invoice not found')
      const [removed] = store.invoices.splice(idx, 1)
      store.payments = store.payments.filter(p => p.invoice_id !== id)
      return { data: { deleted: true, invoice_id: id, invoice_number: removed?.invoice_number }, error: null }
    }
    const { data, error } = await supabase.rpc('delete_invoice_safe', { p_invoice_id: id })
    if (error) {
      const msg = String(error.message || '')
      if (error.code === '42883' || error.code === 'PGRST202' || /delete_invoice_safe|Could not find the function/i.test(msg)) {
        throw new Error('To delete invoices, run supabase/migrations/010_delete_invoice_safe.sql once in Supabase SQL Editor.')
      }
      if (error.code === '42501' || /Administrator privileges/i.test(msg)) {
        throw new Error('Only Admin accounts can delete invoices.')
      }
      throw new Error(msg || 'Failed to delete invoice')
    }
    return { data, error: null }
  },
}

// Shared React Query cache invalidation after any invoice creation or deletion
export function invalidateInvoiceRelatedQueries(qc) {
  if (!qc) return
  const keys = [
    'invoices',
    'invoice',
    'invoice-payments',
    'invoices-report',
    'jobs',
    'job',
    'jobs-all',
    'job-invoices',
    'jobs-report',
    'customer-invoices',
    'customer-payments',
    'customer-summary',
    'customer-ledger',
    'customer-jobs',
    'customers-summary',
    'customers-report',
    'payments',
    'payment-form-invoices',
    'vehicle-accounting',
    'vehicle-summary',
    'vehicles-summary',
    'vehicle-jobs',
    'vehicle-pipe-stock',
    'all-vehicle-stock',
    'pipe-transactions',
    'daily-ledger',
    'dashboard-summary',
    'dashboard-pending',
    'dashboard-recent-jobs',
    'dashboard-recent-payments',
    'backup-live-counts',
  ]
  for (const k of keys) qc.invalidateQueries({ queryKey: [k] })
}

// ── Customer Ledger ────────────────────────────────────────
export const ledgerApi = {
  getCustomerLedgerData: async (customerId) => {
    if (DEMO_MODE) {
      const invoices = store.invoices
        .filter(i => i.customer_id === customerId)
        .map(i => ({ ...i, borewell_jobs: store.jobs.find(j => j.id === i.job_id) || null }))
      const payments = store.payments
        .filter(p => p.customer_id === customerId)
        .map(p => ({ ...p, invoices: store.invoices.find(i => i.id === p.invoice_id) || null }))
      return { data: { invoices, payments }, error: null }
    }
    const [invRes, payRes] = await Promise.all([
      supabase.from('invoices').select('*, borewell_jobs(job_number, location)').eq('customer_id', customerId).order('invoice_date'),
      // Fetch ALL payments for customer regardless of invoice_id (includes advance payments)
      supabase.from('payments').select('*, invoices(invoice_number)').eq('customer_id', customerId).order('payment_date'),
    ])
    if (invRes.error) return { data: null, error: invRes.error }
    if (payRes.error) return { data: null, error: payRes.error }
    return { data: { invoices: invRes.data, payments: payRes.data }, error: null }
  },
}

// ── Payments ───────────────────────────────────────────────
export const paymentsApi = {
  getAll: (filters = {}) => {
    if (DEMO_MODE) {
      let data = [...store.payments]
      if (filters.customer_id) data = data.filter(p => p.customer_id === filters.customer_id)
      if (filters.invoice_id)  data = data.filter(p => p.invoice_id  === filters.invoice_id)
      data = filterByDate(data, 'payment_date', filters.from, filters.to)
      return ok(data.sort((a, b) => new Date(b.payment_date) - new Date(a.payment_date)))
    }
    let q = supabase.from('payments')
      .select('*, customers(name, mobile), invoices(invoice_number, final_amount)')
      .order('payment_date', { ascending: false })
    if (filters.customer_id) q = q.eq('customer_id', filters.customer_id)
    if (filters.invoice_id)  q = q.eq('invoice_id', filters.invoice_id)
    if (filters.from)        q = q.gte('payment_date', filters.from)
    if (filters.to)          q = q.lte('payment_date', filters.to)
    return q
  },

  create: (data) => {
    if (DEMO_MODE) {
      const customer = data.customer_id ? store.customers.find(c => c.id === data.customer_id) : null
      const invoice  = data.invoice_id  ? store.invoices.find(i => i.id === data.invoice_id)   : null
      const rec = {
        ...data,
        id: 'p_new_' + Date.now(),
        payment_date: data.payment_date || todayLocalISO(),
        payment_type: data.payment_type || 'regular',
        customers: customer ? { name: customer.name } : null,
        invoices:  invoice  ? { invoice_number: invoice.invoice_number } : null,
      }
      store.payments.push(rec)
      // If linked to an invoice, update amount_paid on that invoice
      if (invoice) {
        const invIdx = store.invoices.findIndex(i => i.id === invoice.id)
        if (invIdx >= 0) {
          const allPaid = store.payments.filter(p => p.invoice_id === invoice.id).reduce((s, p) => s + Number(p.amount), 0) + Number(data.amount)
          store.invoices[invIdx].amount_paid = allPaid
          store.invoices[invIdx].outstanding = Math.max(0, Number(store.invoices[invIdx].final_amount) - allPaid)
          if (store.invoices[invIdx].outstanding === 0) store.invoices[invIdx].status = 'paid'
          else store.invoices[invIdx].status = 'partially_paid'
        }
      }
      return ok(rec)
    }
    return supabase.from('payments').insert({
      invoice_id:   data.invoice_id   || null,
      customer_id:  data.customer_id,
      payment_date: data.payment_date,
      amount:       data.amount,
      payment_mode: data.payment_mode || 'cash',
      payment_type: data.payment_type || 'regular',
      reference_no: data.reference_no || null,
      notes:        data.notes        || null,
      created_by:   data.created_by   || null,
    }).select().single().then(r => {
      if (r.error) throw new Error(r.error.message || 'Failed to record payment')
      return r
    })
  },

  getByCustomer: (cid) => DEMO_MODE
    ? ok(store.payments.filter(p => p.customer_id === cid).sort((a, b) => new Date(b.payment_date) - new Date(a.payment_date)))
    : supabase.from('payments').select('*, invoices(invoice_number)').eq('customer_id', cid).order('payment_date', { ascending: false }),

  update: async (id, data) => {
    if (!id) throw new Error('Payment ID is required')
    const amt = Number(data.amount)
    if (!Number.isFinite(amt) || amt <= 0) throw new Error('Payment amount must be greater than zero')
    const payload = {
      payment_date: data.payment_date,
      amount:       amt,
      payment_mode: data.payment_mode || 'cash',
      reference_no: data.reference_no || null,
      notes:        data.notes        || null,
    }
    if ('invoice_id' in data) {
      payload.invoice_id   = data.invoice_id || null
      payload.payment_type = data.invoice_id ? 'regular' : 'advance'
    }
    const { data: updated, error } = await supabase
      .from('payments')
      .update(payload)
      .eq('id', id)
      .select()
      .single()
    if (error) throw new Error(error.message || 'Failed to update payment')
    return { data: updated, error: null }
  },

  delete: async (id) => {
    if (!id) throw new Error('Payment ID is required')
    const { data, error } = await supabase
      .from('payments')
      .delete()
      .eq('id', id)
      .select('id')
    if (error) throw new Error(error.message || 'Failed to delete payment')
    if (!data || data.length === 0) {
      throw new Error('Delete blocked by Supabase RLS policy. Run supabase/migrations/007_quick_wins_rls_and_fuel_type.sql in Supabase SQL Editor once to enable deleting payments.')
    }
    return { data: data[0], error: null }
  },
}

// ── Expenses ───────────────────────────────────────────────
export const expensesApi = {
  getAll: async (filters = {}) => {
    if (DEMO_MODE) {
      let data = store.expenses.filter(e => !isDeletedExpense(e.description))
      if (filters.vehicle_id) data = data.filter(e => e.vehicle_id === filters.vehicle_id)
      data = filterByDate(data, 'expense_date', filters.from, filters.to)
      return ok(data.sort((a, b) => new Date(b.expense_date) - new Date(a.expense_date)))
    }
    let q = supabase.from('expenses')
      .select('*, vehicles(name), expense_categories(name)')
      .order('expense_date', { ascending: false })
    if (filters.vehicle_id) q = q.eq('vehicle_id', filters.vehicle_id)
    if (filters.from)       q = q.gte('expense_date', filters.from)
    if (filters.to)         q = q.lte('expense_date', filters.to)
    const res = await q
    if (res.error) return res
    return {
      ...res,
      data: (res.data || []).filter(e => !isDeletedExpense(e.description)),
    }
  },

  create: (data) => {
    const amt = Number(data?.amount)
    if (!Number.isFinite(amt) || amt <= 0) {
      return Promise.reject(new Error('Expense amount must be greater than zero'))
    }
    const safe = {
      vehicle_id:   data.vehicle_id   || null,
      category_id:  data.category_id  || null,
      expense_date: data.expense_date || todayLocalISO(),
      amount:       amt,
      description:  sanitizeExpenseDescription(data.description),
      payment_mode: data.payment_mode || 'cash',
    }
    if (DEMO_MODE) {
      const vehicle  = safe.vehicle_id   ? store.vehicles.find(v => v.id === safe.vehicle_id) : null
      const expCats  = [
        { id: 'ec1', name: 'Vehicle Repair'   },
        { id: 'ec2', name: 'Spare Parts'      },
        { id: 'ec3', name: 'Labour / Wages'   },
        { id: 'ec4', name: 'Office Expense'   },
        { id: 'ec5', name: 'Miscellaneous'    },
      ]
      const category = safe.category_id  ? expCats.find(c => c.id === safe.category_id)       : null
      const rec = {
        ...safe,
        id: 'ex_new_' + Date.now(),
        vehicles:           vehicle  ? { name: vehicle.name }  : null,
        expense_categories: category ? { name: category.name } : null,
      }
      store.expenses.push(rec)
      return ok(rec)
    }
    return supabase.from('expenses').insert(safe).select().single().then(r => {
      if (r.error) throw new Error(r.error.message || 'Failed to add expense')
      return r
    })
  },

  update: async (id, data) => {
    if (!id) throw new Error('Expense ID is required')
    const amt = Number(data.amount)
    if (!Number.isFinite(amt) || amt <= 0) throw new Error('Amount must be greater than zero')
    const payload = {
      vehicle_id:   data.vehicle_id   || null,
      category_id:  data.category_id  || null,
      expense_date: data.expense_date,
      amount:       amt,
      description:  sanitizeExpenseDescription(data.description),
      payment_mode: data.payment_mode || 'cash',
    }
    const { data: updated, error } = await supabase
      .from('expenses')
      .update(payload)
      .eq('id', id)
      .select()
      .single()
    if (error) throw new Error(error.message || 'Failed to update expense')
    return { data: updated, error: null }
  },

  delete: async (id) => {
    if (!id) throw new Error('Expense ID is required')
    // 1. Try hard DELETE first (works immediately once DELETE RLS policy exists)
    const { data, error } = await supabase
      .from('expenses')
      .delete()
      .eq('id', id)
      .select('id')
    if (!error && data && data.length > 0) {
      return { data: data[0], error: null }
    }
    if (error && error.code !== '42501') {
      throw new Error(error.message || 'Failed to delete expense')
    }

    // 2. Fallback: live DB has UPDATE RLS policy enabled even without DELETE RLS.
    //    Safely soft-delete by clearing vehicle_id (so vw_vehicle_summary drops it too)
    //    and prefixing description with [DELETED], excluded from every screen & calculation.
    const { data: existing } = await supabase
      .from('expenses')
      .select('description')
      .eq('id', id)
      .maybeSingle()
    const baseDesc = String(existing?.description || '').replace(/^\[DELETED\]\s*/i, '').trim()
    const { data: soft, error: softErr } = await supabase
      .from('expenses')
      .update({
        vehicle_id:  null,
        category_id: null,
        description: baseDesc ? `${DELETED_MARKER} ${baseDesc}` : DELETED_MARKER,
      })
      .eq('id', id)
      .select('id')
    if (softErr) throw new Error(softErr.message || 'Failed to delete expense')
    if (!soft || soft.length === 0) {
      throw new Error('Expense not found or could not be deleted.')
    }
    return { data: soft[0], error: null, softDeleted: true }
  },

  getCategories: () => DEMO_MODE
    ? ok([
        { id: 'ec1', name: 'Vehicle Repair'   },
        { id: 'ec2', name: 'Spare Parts'      },
        { id: 'ec3', name: 'Labour / Wages'   },
        { id: 'ec4', name: 'Office Expense'   },
        { id: 'ec5', name: 'Miscellaneous'    },
      ])
    : supabase.from('expense_categories').select('*').order('name'),
}

// ── Dashboard ──────────────────────────────────────────────
export const dashboardApi = {
  getSummary: async () => {
    if (DEMO_MODE) {
      const base = store.getDashboardSummary()
      return ok({
        ...base,
        totalDrillingFeet: sumCompletedDrillingFeet(store.jobs),
        drillingJobs: (store.jobs || []).map(j => ({
          id: j.id,
          vehicle_id: j.vehicle_id,
          status: j.status,
          total_depth_ft: j.total_depth_ft,
          job_date: j.job_date,
          drilling_start_date: j.drilling_start_date,
          completion_date: j.completion_date,
          materials: j.materials,
        })),
      })
    }
    const [customers, vehicles, jobs, billing, payments, fuel, expenses] = await Promise.all([
      supabase.from('customers').select('id', { count: 'exact', head: true }).eq('is_active', true),
      supabase.from('vehicles').select('id', { count: 'exact', head: true }).eq('is_active', true),
      supabase.from('borewell_jobs').select('id, vehicle_id, status, total_depth_ft, job_date, drilling_start_date, completion_date, materials', { count: 'exact' }),
      supabase.from('invoices').select('final_amount, status'),
      supabase.from('payments').select('amount, payment_type'),
      supabase.from('fuel_entries').select('total_amount'),
      supabase.from('expenses').select('amount, description, expense_categories(name)'),
    ])
    const totalBilling  = billing.data?.reduce((s, i) => s + Number(i.final_amount), 0) || 0
    // Only count non-advance payments toward totalPayments (advance is a liability until invoice is raised)
    const totalPayments = payments.data?.reduce((s, p) => s + Number(p.amount), 0) || 0
    const totalFuel     = fuel.data?.reduce((s, f) => s + Number(f.total_amount), 0) || 0
    const drillingJobs  = jobs.data || []
    const totalDrillingFeet = sumCompletedDrillingFeet(drillingJobs)

    // Categorise expenses from the expenses table
    let totalLaborExpense = 0
    let totalOtherExpense = 0
    if (expenses.data) {
      expenses.data.forEach(e => {
        if (isDeletedExpense(e.description) || isIncomeMarkerExpense(e.description)) return
        const catName = (e.expense_categories?.name || '').toLowerCase()
        if (catName.includes('labour') || catName.includes('labor') || catName.includes('wage')) {
          totalLaborExpense += Number(e.amount || 0)
        } else {
          totalOtherExpense += Number(e.amount || 0)
        }
      })
    }

    return ok({
      totalCustomers:      customers.count || 0,
      totalVehicles:       vehicles.count  || 0,
      totalJobs:           jobs.count      || 0,
      pendingJobs:         drillingJobs.filter(j => j.status === 'pending').length || 0,
      vehicleAssignedJobs: drillingJobs.filter(j => j.status === 'vehicle_assigned').length || 0,
      dispatchedJobs:      drillingJobs.filter(j => j.status === 'dispatched').length || 0,
      inProgressJobs:      drillingJobs.filter(j => j.status === 'in_progress').length || 0,
      completedJobs:       drillingJobs.filter(j => j.status === 'completed').length || 0,
      totalDrillingFeet,
      drillingJobs,
      totalBilling, totalPayments,
      totalOutstanding: Math.max(0, totalBilling - totalPayments),
      totalFuelExpense: totalFuel,
      totalLaborExpense,
      totalOtherExpense,
    })
  },

  getRecentJobs: () => DEMO_MODE
    ? ok([...store.jobs].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 5))
    : supabase.from('borewell_jobs').select('*, customers(name), vehicles(name)').order('created_at', { ascending: false }).limit(5),

  getRecentPayments: () => DEMO_MODE
    ? ok([...store.payments].sort((a, b) => new Date(b.payment_date) - new Date(a.payment_date)).slice(0, 5))
    : supabase.from('payments').select('*, customers(name), invoices(invoice_number)').order('payment_date', { ascending: false }).limit(5),

  getPendingInvoices: () => DEMO_MODE
    ? ok(store.invoices.filter(i => i.status !== 'paid').slice(0, 10))
    : supabase.from('vw_invoice_summary').select('*').neq('status', 'paid').order('invoice_date', { ascending: false }).limit(10),

  /**
   * Fetch consolidated multi-vehicle accounting data for Dashboard
   * "Overall Accounting" and "Vehicle-wise Summary" tabs in one parallel batch.
   */
  getOverallAccountingData: async () => {
    if (DEMO_MODE) {
      const enrichedInvoices = (store.invoices || []).map(inv => ({
        ...inv,
        ...calcCommission(inv),
      }))
      return ok({
        vehicles:      store.vehicles      || [],
        invoices:      enrichedInvoices,
        fuelEntries:   store.fuelEntries   || [],
        expenses:      store.expenses      || [],
        payments:      store.payments      || [],
        ownerPayments: store.ownerPayments || [],
      })
    }

    const [vehRes, invRes, fuelRes, expRes, payRes, ownerPayRes] = await Promise.all([
      supabase
        .from('vehicles')
        .select('id, name, reg_number, is_active')
        .order('name'),
      supabase
        .from('invoices')
        .select('*, customers(name, village, mobile), vehicles(id, name, reg_number), borewell_jobs(job_number, location, job_date, vehicle_id, total_depth_ft, drilling_rate_mode, drilling_rate, drilling_amount, rate_slabs, materials), invoice_charges(*)')
        .order('invoice_date', { ascending: false }),
      supabase
        .from('fuel_entries')
        .select('*, vehicles(id, name, reg_number), fuel_suppliers(name)')
        .order('entry_date', { ascending: false }),
      supabase
        .from('expenses')
        .select('*, vehicles(id, name, reg_number), expense_categories(name)')
        .order('expense_date', { ascending: false }),
      supabase
        .from('payments')
        .select('id, invoice_id, customer_id, payment_date, amount, payment_mode, payment_type, created_at')
        .order('payment_date', { ascending: false }),
      supabase
        .from('vehicle_owner_payments')
        .select('*')
        .order('payment_date', { ascending: false }),
    ])

    const firstError = vehRes.error || invRes.error || fuelRes.error || expRes.error || payRes.error
    if (firstError) return { data: null, error: firstError }

    const enrichedInvoices = (invRes.data || []).map(inv => ({
      ...inv,
      ...calcCommission(inv),
    }))

    // vehicle_owner_payments is an optional migration table; tolerate cleanly if absent
    if (ownerPayRes?.error) {
      console.warn('[OverallAccounting] Failed to fetch vehicle_owner_payments:', ownerPayRes.error.message || ownerPayRes.error)
    }
    const ownerPayments = ownerPayRes?.error ? [] : (ownerPayRes?.data || [])

    return ok({
      vehicles:      vehRes.data  || [],
      invoices:      enrichedInvoices,
      fuelEntries:   fuelRes.data || [],
      expenses:      (expRes.data || []).filter(e => !isDeletedExpense(e.description)),
      payments:      payRes.data  || [],
      ownerPayments,
    })
  },
}

// ── Vehicle Accounting ────────────────────────────────────
// Canonical Accounting Rules:
//   1. Only Commission (Service Accounting — 10% Company / 90% Owner):
//        STRICTLY Drilling (incl. Depth), Recutting, and Flushing.
//        Net Only Commission = 10% of Service Grand Total − Applicable Service Costs.
//   2. Material / Pipe Share (100% Company — Actual Margin):
//        Welding, Filter, PVC 8", PVC 9", MS Pipe, Casing, Joint, Additional, & all other materials.
//        Material / Pipe Share = Total Material Selling − Actual Material Cost
//        (items without an entered cost_rate safely have 0 cost -> default 100%, never guessed).
//   3. Co. Share After Cost = Only Commission (Net) + Material / Pipe Share (Actual Margin)
//        === Gross Company Share − Total Actual Cost (every cost deducted EXACTLY ONCE).
//   4. Owner Share = 90% of Service Grand Total (Drilling + Recutting + Flushing only).

function _round2(n) {
  return Number((Number(n) || 0).toFixed(2))
}

/**
 * Canonical reader for an invoice's Company Share After Cost.
 * Reuses the single `calcCommission` deduction (never deducts material costs twice).
 */
export function getCompanyShareAfterCost(invoice) {
  if (!invoice) return 0
  if (invoice.companyShareAfterCost !== undefined && invoice.companyShareAfterCost !== null) {
    return Number(invoice.companyShareAfterCost)
  }
  if (invoice.netCompanyProfitAfterCost !== undefined && invoice.netCompanyProfitAfterCost !== null) {
    return Number(invoice.netCompanyProfitAfterCost)
  }
  return Number(invoice.totalCompanyShare || 0)
}

export function calcCommission(invoice) {
  const lineItems = resolveInvoiceLineItemsWithCostFallback(invoice)
  const extraCharges = invoice.invoice_charges || []

  let drillingAmt = 0
  let recuttingAmt = 0
  let flushingAmt = 0
  let serviceActualCost = 0
  let serviceCostItemCount = 0

  let materialSellingTotal = 0
  let materialActualCost = 0
  let materialItemCount = 0
  let materialCustomCostCount = 0

  if (lineItems.length > 0) {
    for (const it of lineItems) {
      const matCalc = calcMaterialItemCostProfit(it)
      const amt = Number(it.amount !== undefined && it.amount !== null && it.amount !== '' ? it.amount : matCalc.customerAmount) || 0
      const cls = classifyAccountingItem(it.name)

      if (cls.bucket === 'service') {
        if (cls.serviceType === 'recutting')     recuttingAmt += amt
        else if (cls.serviceType === 'flushing') flushingAmt  += amt
        else                                     drillingAmt  += amt

        if (matCalc.hasCustomCost) {
          serviceActualCost += matCalc.actualCost
          serviceCostItemCount += 1
        }
      } else {
        materialSellingTotal += amt
        if (amt > 0 || matCalc.qty > 0) materialItemCount += 1
        if (matCalc.hasCustomCost) {
          materialActualCost += matCalc.actualCost
          materialCustomCostCount += 1
        }
      }
    }
  } else if (invoice.basic_amount) {
    // Legacy single-rate invoice without line_items snapshot
    drillingAmt += Number(invoice.basic_amount) || 0
  }

  for (const c of extraCharges) {
    const amt = Number(c.amount || 0)
    const cls = classifyAccountingItem(c.description)
    if (cls.bucket === 'service') {
      if (cls.serviceType === 'recutting')     recuttingAmt += amt
      else if (cls.serviceType === 'flushing') flushingAmt  += amt
      else                                     drillingAmt  += amt
    } else {
      materialSellingTotal += amt
      if (amt > 0) materialItemCount += 1
    }
  }

  drillingAmt          = _round2(drillingAmt)
  recuttingAmt         = _round2(recuttingAmt)
  flushingAmt          = _round2(flushingAmt)
  const serviceAmt     = _round2(drillingAmt + recuttingAmt + flushingAmt)

  const grossServiceCommission = _round2(serviceAmt * 0.10)
  serviceActualCost            = _round2(serviceActualCost)
  const onlyCommission         = _round2(grossServiceCommission - serviceActualCost)

  materialSellingTotal         = _round2(materialSellingTotal)
  materialActualCost           = _round2(materialActualCost)
  const materialPipeShare      = _round2(materialSellingTotal - materialActualCost)
  const materialPipeMarginPct  = materialSellingTotal > 0
    ? _round2((materialPipeShare / materialSellingTotal) * 100)
    : null

  const totalActualCost        = _round2(serviceActualCost + materialActualCost)
  const grossCompanyShare      = _round2(grossServiceCommission + materialSellingTotal)
  const companyShareAfterCost  = _round2(onlyCommission + materialPipeShare) // === grossCompanyShare - totalActualCost
  const vehicleOwnerShare      = _round2(serviceAmt - grossServiceCommission) // === serviceAmt * 0.90

  // Informational summary of items with explicit custom cost_rate (for summary strips)
  const matCosts = summarizeMaterialCosts(lineItems)

  return {
    // Service breakdown ("Only Commission")
    drillingAmt,
    recuttingAmt,
    flushingAmt,
    serviceAmt,
    grossServiceCommission,
    serviceActualCost,
    hasServiceCosts:           serviceCostItemCount > 0,
    onlyCommission,
    serviceCommission:         onlyCommission,

    // Material / Pipe Share breakdown (Actual Margin)
    pipeAmt:                   materialSellingTotal,
    materialSellingTotal,
    materialActualCost,
    materialItemCount,
    hasMaterialItems:          materialItemCount > 0,
    hasMaterialCustomCosts:    materialCustomCostCount > 0,
    materialPipeShare,
    pipeShare:                 materialPipeShare,
    materialPipeMarginPct,

    // Combined totals (ZERO double-counting)
    totalActualCost,
    totalCompanyShare:         grossCompanyShare,
    grossCompanyShare,
    netCompanyProfitAfterCost: companyShareAfterCost,
    companyShareAfterCost,
    vehicleOwnerShare,

    // Backward-compatible custom material cost summary fields
    hasCustomMaterialCosts:    matCosts.hasCustomCosts,
    materialSellingAmt:        matCosts.materialSellingAmt,
    actualMaterialCost:        totalActualCost,
    materialProfit:            matCosts.materialProfit,
    materialMarginPct:         matCosts.marginPct,
  }
}

export const vehicleAccountingApi = {
  getInvoicesByVehicle: async (vehicleId, filters = {}) => {
    try {
      let q = supabase
        .from('invoices')
        .select('*, customers(name, village, mobile), borewell_jobs(job_number, location, job_date, total_depth_ft, drilling_rate_mode, drilling_rate, drilling_amount, rate_slabs, materials), invoice_charges(*), payments(amount)')
        .eq('vehicle_id', vehicleId)
        .order('invoice_date', { ascending: false })
      if (filters.from) q = q.gte('invoice_date', filters.from)
      if (filters.to)   q = q.lte('invoice_date', filters.to)
      const { data, error } = await q
      if (error) return { data: [], error }
      const enriched = (data || []).map(inv => {
        const comm      = calcCommission(inv)
        const totalPaid = (inv.payments || []).reduce((s, p) => s + Number(p.amount || 0), 0)
        return { ...inv, ...comm, totalPaid, balanceDue: Math.max(0, Number(inv.final_amount) - totalPaid) }
      })
      return { data: enriched, error: null }
    } catch (e) { return { data: [], error: e } }
  },

  getOwnerPayments: async (vehicleId) => {
    if (DEMO_MODE) {
      const list = (store.ownerPayments || [])
        .filter(p => p.vehicle_id === vehicleId)
        .sort((a, b) => String(b.payment_date || '').localeCompare(String(a.payment_date || '')))
      return { data: list, error: null }
    }
    try {
      const { data, error } = await supabase
        .from('vehicle_owner_payments')
        .select('*')
        .eq('vehicle_id', vehicleId)
        .order('payment_date', { ascending: false })
      if (error) return { data: [], error: null }   // table may not exist yet
      return { data: data || [], error: null }
    } catch { return { data: [], error: null } }
  },

  createOwnerPayment: (data) => {
    const amt = Number(data?.amount)
    if (!Number.isFinite(amt) || amt <= 0) return err('Payment amount must be greater than zero')
    const safe = {
      ...pickAllowedFields(data, ['vehicle_id', 'payment_date', 'payment_mode', 'notes']),
      amount: amt,
    }
    if (DEMO_MODE) {
      if (!Array.isArray(store.ownerPayments)) store.ownerPayments = []
      const row = { id: `op-${Date.now()}`, ...safe, created_at: new Date().toISOString() }
      store.ownerPayments.unshift(row)
      return ok(row)
    }
    return supabase.from('vehicle_owner_payments').insert(safe).select().single()
  },
}

// ── Daily Ledger ──────────────────────────────────────────
export const dailyLedgerApi = {
  /**
   * Fetch ALL transactions across the system for the daily ledger view.
   * Returns a unified list of transactions with: date, description, party, category, debit, credit, source_type, source_id
   */
  getAll: async (filters = {}) => {
    const from = filters.from || null
    const to   = filters.to   || null

    // Build date filter helper
    const dateFilter = (q, col) => {
      if (from) q = q.gte(col, from)
      if (to)   q = q.lte(col, to)
      return q
    }

    // 1. Invoices (Credit — we earned income by billing the customer)
    let invQ = supabase.from('invoices')
      .select('id, invoice_date, invoice_number, final_amount, customer_id, customers(name)')
      .gt('final_amount', 0)
      .order('invoice_date', { ascending: false })
    invQ = dateFilter(invQ, 'invoice_date')
    const { data: invoices } = await invQ

    // 2. Payments received (Credit — customer paid us)
    let payQ = supabase.from('payments')
      .select('id, payment_date, amount, payment_mode, notes, customer_id, invoice_id, payment_type, customers(name), invoices(invoice_number)')
      .order('payment_date', { ascending: false })
    payQ = dateFilter(payQ, 'payment_date')
    const { data: payments } = await payQ

    // 3. Expenses (Debit — we spent money)
    let expQ = supabase.from('expenses')
      .select('id, expense_date, amount, description, payment_mode, vehicles(name), expense_categories(name)')
      .order('expense_date', { ascending: false })
    expQ = dateFilter(expQ, 'expense_date')
    const { data: expenses } = await expQ

    // 4. Fuel entries (Debit — we spent on fuel)
    let fuelQ = supabase.from('fuel_entries')
      .select('id, entry_date, total_amount, payment_mode, amount_paid, quantity_litres, rate_per_litre, vehicle_id, supplier_id, notes, vehicles(id, name, reg_number), fuel_suppliers(id, name)')
      .order('entry_date', { ascending: false })
    fuelQ = dateFilter(fuelQ, 'entry_date')
    const { data: fuel } = await fuelQ

    // 5. Fuel supplier payments (Credit out — we paid the pump/supplier)
    let fspQ = supabase.from('fuel_supplier_payments')
      .select('id, payment_date, amount, payment_mode, notes, fuel_suppliers(name)')
      .order('payment_date', { ascending: false })
    fspQ = dateFilter(fspQ, 'payment_date')
    const { data: fsp } = await fspQ

    // Normalize to unified format
    const rows = []

    for (const inv of (invoices || [])) {
      rows.push({
        id: `inv_${inv.id}`,
        date: inv.invoice_date,
        description: `Invoice Raised \u2013 ${inv.invoice_number}`,
        party: inv.customers?.name || '\u2014',
        category: 'Customer Billing',
        debit: 0,
        credit: Number(inv.final_amount),
        source_type: 'invoice',
        source_id: inv.id,
        customer_id: inv.customer_id,
      })
    }

    for (const p of (payments || [])) {
      const isAdv = p.payment_type === 'advance' || !p.invoice_id
      rows.push({
        id: `pay_${p.id}`,
        date: p.payment_date,
        description: p.notes || (isAdv ? 'Advance Payment' : 'Payment Received'),
        party: p.customers?.name || '\u2014',
        category: 'Payment Received',
        debit: 0,
        credit: Number(p.amount),
        source_type: 'payment',
        source_id: p.id,
        customer_id: p.customer_id,
        payment_mode: p.payment_mode,
      })
    }

    for (const e of (expenses || [])) {
      if (isDeletedExpense(e.description)) continue
      const isIncome = isIncomeMarkerExpense(e.description)
      const cleanDesc = String(e.description || '').replace(/^\[[^\]]*\]\s*/, '')
      rows.push({
        id: `exp_${e.id}`,
        date: e.expense_date,
        description: isIncome ? (cleanDesc || 'Other Income') : (e.description || e.expense_categories?.name || 'Expense'),
        party: e.vehicles?.name || '\u2014',
        category: isIncome ? 'Other Income' : (e.expense_categories?.name || 'Business Expense'),
        debit: isIncome ? 0 : Number(e.amount),
        credit: isIncome ? Number(e.amount) : 0,
        source_type: 'expense',
        source_id: e.id,
        payment_mode: e.payment_mode,
      })
    }

    for (const f of (fuel || [])) {
      const qtyTxt = Number(f.quantity_litres) > 0
        ? (Number(f.rate_per_litre) > 0 ? `${f.quantity_litres}L @ ₹${f.rate_per_litre}/L` : `${f.quantity_litres}L`)
        : null
      const descParts = [
        f.notes || `Fuel${f.vehicles?.name ? ` – ${f.vehicles.name}` : ''}`,
        qtyTxt,
      ].filter(Boolean)
      rows.push({
        id: `fuel_${f.id}`,
        date: f.entry_date,
        description: descParts.join(' · '),
        party: f.fuel_suppliers?.name || f.vehicles?.name || '\u2014',
        vehicle_name: f.vehicles?.name || null,
        supplier_name: f.fuel_suppliers?.name || null,
        category: 'Fuel Expense',
        debit: Number(f.total_amount),
        credit: 0,
        source_type: 'fuel',
        source_id: f.id,
        payment_mode: f.payment_mode,
        _fuelEntry: {
          id: f.id,
          vehicle_id: f.vehicle_id,
          supplier_id: f.supplier_id || '',
          entry_date: f.entry_date,
          quantity_litres: f.quantity_litres ?? '',
          rate_per_litre: f.rate_per_litre ?? '',
          total_amount: f.total_amount,
          payment_mode: f.payment_mode || 'cash',
          amount_paid: f.amount_paid ?? 0,
          notes: f.notes || '',
        },
      })
    }

    for (const fp of (fsp || [])) {
      rows.push({
        id: `fsp_${fp.id}`,
        date: fp.payment_date,
        description: fp.notes || `Fuel Supplier Payment \u2013 ${fp.fuel_suppliers?.name || ''}`,
        party: fp.fuel_suppliers?.name || '\u2014',
        category: 'Fuel Supplier Payment',
        debit: Number(fp.amount),
        credit: 0,
        source_type: 'fuel_supplier_payment',
        source_id: fp.id,
        payment_mode: fp.payment_mode,
      })
    }

    // Sort by date descending
    rows.sort((a, b) => new Date(b.date) - new Date(a.date))

    return { data: rows, error: null }
  },

  /**
   * Quick Entry: Create a debit or credit transaction.
   * NOTE: payments.invoice_id is NOT NULL in the live DB.
   * Customer credits are stored as expenses with description prefix "CREDIT:"
   * so they appear correctly in the ledger.
   * To fully enable direct payment inserts, run in Supabase SQL Editor:
   *   ALTER TABLE payments ALTER COLUMN invoice_id DROP NOT NULL;
   */
  createQuickEntry: async (entry) => {
    const {
      entry_type,
      transaction_type,
      customer_id,
      amount,
      description,
      date,
      payment_mode,
      category_id,
    } = entry

    // ── CREDIT: Customer Payment Received ──────────────────────────────────────
    // Try payments table first; if invoice_id NOT NULL constraint blocks it,
    // fall back to recording as a negative expense (credit note approach).
    if (entry_type === 'credit' && transaction_type === 'customer_payment' && customer_id) {
      const { data, error } = await supabase.from('payments').insert({
        customer_id,
        invoice_id: null,          // allowed after: ALTER TABLE payments ALTER COLUMN invoice_id DROP NOT NULL
        amount: Number(amount),
        payment_date: date,
        payment_mode: payment_mode || 'cash',
        payment_type: 'advance',   // advance = not tied to a specific invoice
        notes: description || 'Quick Entry – Payment Received',
      }).select().single()

      if (!error) return { data, error: null }

      // Fallback: DB still has NOT NULL constraint — save as expense note
      // so the user sees it in the ledger even if payments table is blocked.
      // User must run the SQL migration to fix this permanently.
      if (error.message?.includes('not-null') || error.message?.includes('invoice_id')) {
        const fallback = await supabase.from('expenses').insert({
          category_id: null,
          expense_date: date,
          amount: Number(amount),
          description: `[CREDIT – Customer Payment] ${description || customer_id}`,
          payment_mode: payment_mode || 'cash',
        }).select().single()
        // Surface a helpful warning
        if (!fallback.error) {
          return {
            data: fallback.data,
            error: null,
            _warning: 'Saved as expense note. Run SQL migration to enable full payment integration.',
          }
        }
        return fallback
      }
      return { data, error }
    }

    // ── CREDIT: Other Income ───────────────────────────────────────────────────
    if (entry_type === 'credit' && transaction_type === 'other_income') {
      const cleanNote = sanitizeExpenseDescription(description) || 'Other Income'
      const result = await supabase.from('expenses').insert({
        category_id: category_id || null,
        expense_date: date,
        amount: Number(amount),
        description: `[OTHER INCOME] ${cleanNote}`,
        payment_mode: payment_mode || 'cash',
      }).select().single()
      return result
    }

    // ── DEBIT: Smart Fuel Expense (Single source of truth in fuel_entries) ─────
    if (entry_type === 'debit' && transaction_type === 'fuel_expense') {
      return fuelApi.createEntrySafe({
        vehicle_id:        entry.vehicle_id,
        supplier_id:       entry.supplier_id,
        entry_date:        date,
        total_amount:      amount,
        payment_mode:      payment_mode || 'cash',
        quantity_litres:   entry.quantity_litres,
        rate_per_litre:    entry.rate_per_litre,
        amount_paid:       entry.amount_paid,
        fuel_type:         entry.fuel_type || null,
        notes:             description || null,
        client_request_id: entry.client_request_id || null,
        require_supplier:  true,
        created_by:        entry.created_by || null,
      })
    }

    // ── DEBIT: Business Expense / Other Debit ──────────────────────────────────
    const result = await supabase.from('expenses').insert({
      category_id: category_id || null,
      expense_date: date,
      amount: Number(amount),
      description: sanitizeExpenseDescription(description) || 'Quick Entry Expense',
      payment_mode: payment_mode || 'cash',
    }).select().single()
    return result
  },
}
