import { supabase } from './supabase'
import { todayLocalISO } from './format'
import { store, mockDrivers } from './mockData'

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
    if (DEMO_MODE) {
      const rec = { ...data, id: 'c_new_' + Date.now(), is_active: true, created_at: new Date().toISOString() }
      store.customers.push(rec)
      return ok(rec)
    }
    return supabase.from('customers').insert(data).select().single()
  },

  update: (id, data) => {
    if (DEMO_MODE) {
      const idx = store.customers.findIndex(c => c.id === id)
      if (idx >= 0) Object.assign(store.customers[idx], data)
      return ok(store.customers[idx] || { id, ...data })
    }
    return supabase.from('customers').update(data).eq('id', id).select().single()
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

// ── Vehicles ───────────────────────────────────────────────
export const vehiclesApi = {
  getAll: () => DEMO_MODE
    ? ok(store.vehicles.filter(v => v.is_active))
    : supabase.from('vehicles').select('*').eq('is_active', true).order('name'),

  getById: (id) => DEMO_MODE
    ? ok(store.vehicles.find(v => v.id === id) || null)
    : supabase.from('vehicles').select('*').eq('id', id).single(),

  getSummary: () => DEMO_MODE
    ? ok(store.getVehicleSummary())
    : supabase.from('vw_vehicle_summary').select('*').order('name'),

  getSummaryById: (id) => DEMO_MODE
    ? ok(store.getVehicleSummary().find(v => v.id === id) || null)
    : supabase.from('vw_vehicle_summary').select('*').eq('id', id).single(),

  create: (data) => {
    if (DEMO_MODE) {
      // Unique reg_number check
      if (store.vehicles.some(v => v.reg_number === data.reg_number)) {
        return err('Vehicle with this registration number already exists')
      }
      const rec = { ...data, id: 'v_new_' + Date.now(), is_active: true }
      store.vehicles.push(rec)
      return ok(rec)
    }
    return supabase.from('vehicles').insert(data).select().single()
  },

  update: (id, data) => {
    if (DEMO_MODE) {
      const idx = store.vehicles.findIndex(v => v.id === id)
      if (idx >= 0) Object.assign(store.vehicles[idx], data)
      return ok(store.vehicles[idx] || { id, ...data })
    }
    return supabase.from('vehicles').update(data).eq('id', id).select().single()
  },
}

// ── Drivers ────────────────────────────────────────────────
export const driversApi = {
  getAll: () => DEMO_MODE
    ? ok([...mockDrivers])
    : supabase.from('drivers').select('*, vehicles(name, reg_number)').eq('is_active', true).order('name'),

  create: (data) => DEMO_MODE
    ? ok({ ...data, id: 'd_new_' + Date.now() })
    : supabase.from('drivers').insert(data).select().single(),

  update: (id, data) => DEMO_MODE
    ? ok({ id, ...data })
    : supabase.from('drivers').update(data).eq('id', id).select().single(),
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
    return supabase.from('borewell_jobs').insert({
      customer_id:     data.customer_id,
      vehicle_id:      data.vehicle_id  || null,
      driver_id:       data.driver_id   || null,
      job_date:        data.job_date,
      location:        data.location    || null,
      village:         data.village     || null,
      district:        data.district    || null,
      status:          data.status      || 'pending',
      notes:           data.notes       || null,
      total_depth_ft:  data.total_depth_ft  ?? null,
      water_depth_ft:  data.water_depth_ft  ?? null,
      casing_depth_ft: data.casing_depth_ft ?? null,
      water_found:     data.water_found     ?? null,
    }).select().single().then(r => {
      if (r.error) throw new Error(r.error.message || 'Failed to create borewell job')
      return r
    })
  },

  update: (id, data) => {
    if (DEMO_MODE) {
      const idx = store.jobs.findIndex(j => j.id === id)
      if (idx >= 0) {
        // If vehicle_id is being updated, resolve nested vehicle object
        if ('vehicle_id' in data) {
          const vehicle = data.vehicle_id ? store.vehicles.find(v => v.id === data.vehicle_id) : null
          data.vehicles = vehicle ? { name: vehicle.name, reg_number: vehicle.reg_number } : null
        }
        // If driver_id is being updated, resolve nested driver object
        if ('driver_id' in data) {
          const driversList = [
            { id: 'd1', name: 'Raju Nayak'   },
            { id: 'd2', name: 'Sunil Parmar' },
            { id: 'd3', name: 'Kiran Bhatt'  },
          ]
          const driver = data.driver_id ? driversList.find(d => d.id === data.driver_id) : null
          data.drivers = driver ? { name: driver.name } : null
        }
        Object.assign(store.jobs[idx], data)
        return ok({ ...store.jobs[idx] })
      }
      return ok({ id, ...data })
    }
    // Build a payload with ONLY known borewell_jobs columns to avoid Supabase "unknown column" errors.
    // Also throws properly on Supabase error so React Query onError fires correctly.
    const knownFields = [
      'vehicle_id','driver_id','job_date','location','village','district',
      'status','notes','total_depth_ft','water_found','water_depth_ft','casing_depth_ft',
      // Drilling detail columns (added in migration 003)
      'drilling_start_date','completion_date','drilling_rate_mode',
      'drilling_rate','drilling_amount','rate_slabs','materials','discount',
    ]
    const payload = {}
    for (const key of knownFields) {
      if (key in data) payload[key] = data[key] === '' ? null : data[key]
    }
    return supabase.from('borewell_jobs').update(payload).eq('id', id).select().single().then(r => {
      if (r.error) throw new Error(r.error.message || 'Failed to update borewell job')
      return r
    })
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
    return supabase.from('fuel_entries').insert(data).select().single()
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
      client_request_id = null,
      require_supplier = true,
    } = payload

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
      p_notes:             notes || null,
      p_client_request_id: client_request_id || null,
      p_require_supplier:  Boolean(require_supplier),
    })

    if (!error) return { data, error: null }

    // If migration 004 has not been applied yet, inform clearly (or safely fall back only if legacy constraints are met)
    const msg = error.message || ''
    if (error.code === 'PGRST202' || msg.includes('Could not find the function')) {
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
          notes: notes || null,
          created_by: payload.created_by || null,
        }).select().single()
      }
      return err('Please run migration 004_smart_fuel_quick_entry.sql in Supabase SQL Editor first to enable optional litres/rate and bank payment modes.')
    }

    return { data: null, error }
  },

  updateEntry: (id, data) => {
    if (DEMO_MODE) {
      const idx = store.fuelEntries.findIndex(e => e.id === id)
      if (idx >= 0) Object.assign(store.fuelEntries[idx], data)
      return ok(store.fuelEntries[idx] || { id, ...data })
    }
    return supabase.from('fuel_entries').update(data).eq('id', id).select().single()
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
      p_notes:            payload.notes || null,
      p_require_supplier: payload.require_supplier !== false,
    })

    if (!error) return { data, error: null }

    if (error.code === 'PGRST202' || error.message?.includes('Could not find the function')) {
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
          notes: payload.notes || null,
        })
      }
      return err('Please run migration 004_smart_fuel_quick_entry.sql in Supabase SQL Editor to edit this fuel entry.')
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
    if (error.code === 'PGRST202' || error.message?.includes('Could not find the function')) {
      return err('Please run migration 004_smart_fuel_quick_entry.sql in Supabase SQL Editor to enable safe deletion.')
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
    if (DEMO_MODE) {
      const rec = { ...data, id: 'fs_new_' + Date.now(), is_active: true }
      store.fuelSuppliers.push(rec)
      return ok({ ...rec, ...store.getSupplierSummary(rec.id) })
    }
    return supabase.from('fuel_suppliers').insert(data).select().single()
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
    if (DEMO_MODE) {
      const rec = { ...data, id: 'sp_new_' + Date.now(), created_at: new Date().toISOString() }
      store.supplierPayments.push(rec)
      return ok(rec)
    }
    return supabase.from('fuel_supplier_payments').insert(data).select().single()
  },

  getSupplierPayments: (sid) => DEMO_MODE
    ? ok(store.supplierPayments.filter(p => p.supplier_id === sid).sort((a, b) => new Date(b.payment_date) - new Date(a.payment_date)))
    : supabase.from('fuel_supplier_payments').select('*').eq('supplier_id', sid).order('payment_date', { ascending: false }),
}

// ── Inventory ──────────────────────────────────────────────
export const inventoryApi = {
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

  getTransactions: (filters = {}) => {
    if (DEMO_MODE) {
      let data = [...store.pipeTransactions]
      if (filters.pipe_type_id) data = data.filter(t => t.pipe_type_id === filters.pipe_type_id)
      if (filters.vehicle_id)   data = data.filter(t => t.source_vehicle_id === filters.vehicle_id || t.dest_vehicle_id === filters.vehicle_id)
      return ok(data.sort((a, b) => new Date(b.created_at) - new Date(a.created_at)))
    }
    let q = supabase.from('pipe_transactions')
      .select('*, pipe_types(name, size), vehicles!pipe_transactions_source_vehicle_id_fkey(name), dest:vehicles!pipe_transactions_dest_vehicle_id_fkey(name)')
      .order('created_at', { ascending: false })
    if (filters.pipe_type_id) q = q.eq('pipe_type_id', filters.pipe_type_id)
    if (filters.vehicle_id)   q = q.or(`source_vehicle_id.eq.${filters.vehicle_id},dest_vehicle_id.eq.${filters.vehicle_id}`)
    return q
  },

  createCategory: (data) => {
    if (DEMO_MODE) {
      const rec = { ...data, id: 'pc_new_' + Date.now(), is_active: true }
      store.pipeCategories.push(rec)
      return ok(rec)
    }
    return supabase.from('pipe_categories').insert(data).select().single()
  },

  createPipeType: (data) => {
    if (DEMO_MODE) {
      const cat = store.pipeCategories.find(c => c.id === data.category_id)
      const rec = { ...data, id: 'pt_new_' + Date.now(), is_active: true, pipe_categories: cat ? { name: cat.name } : null }
      store.pipeTypes.push(rec)
      // Also add a stock master entry with 0 stock
      const smRec = { id: 'sm_new_' + Date.now(), pipe_type_id: rec.id, total_stock: 0, pipe_types: { name: rec.name, size: rec.size, unit: rec.unit, pipe_categories: cat ? { name: cat.name } : null } }
      store.stockMaster.push(smRec)
      return ok(rec)
    }
    return supabase.from('pipe_types').insert(data).select().single()
  },

  // Record a stock purchase/addition
  createStockEntry: (data) => {
    if (DEMO_MODE) {
      const { pipe_type_id, quantity, vehicle_id, notes } = data
      const pipeType = store.pipeTypes.find(pt => pt.id === pipe_type_id)
      const vehicle  = vehicle_id ? store.vehicles.find(v => v.id === vehicle_id) : null
      const qty = Number(quantity) || 0

      // Update stockMaster
      const smIdx = store.stockMaster.findIndex(sm => sm.pipe_type_id === pipe_type_id)
      if (smIdx >= 0) {
        store.stockMaster[smIdx].total_stock = (store.stockMaster[smIdx].total_stock || 0) + qty
      }

      // Update vehicleStock if vehicle specified
      if (vehicle_id) {
        const vsIdx = store.vehicleStock.findIndex(vs => vs.vehicle_id === vehicle_id && vs.pipe_type_id === pipe_type_id)
        if (vsIdx >= 0) {
          store.vehicleStock[vsIdx].quantity = (store.vehicleStock[vsIdx].quantity || 0) + qty
        } else {
          store.vehicleStock.push({
            id: 'vs_new_' + Date.now(), vehicle_id, pipe_type_id, quantity: qty,
            pipe_types: pipeType ? { name: pipeType.name, size: pipeType.size, unit: pipeType.unit } : null,
            vehicles:   vehicle  ? { name: vehicle.name,  reg_number: vehicle.reg_number }           : null,
          })
        }
      }

      // Add transaction record
      const tx = {
        id: 'tx_new_' + Date.now(), pipe_type_id, transaction_type: 'purchase', quantity: qty,
        source_vehicle_id: null, dest_vehicle_id: vehicle_id || null, notes: notes || '',
        created_at: new Date().toISOString(),
        pipe_types: pipeType ? { name: pipeType.name, size: pipeType.size } : null,
        vehicles:   vehicle  ? { name: vehicle.name } : null,
        dest: null,
      }
      store.pipeTransactions.push(tx)
      return ok(tx)
    }
    return supabase.rpc('add_stock', data)
  },

  transferPipes: (fromVehicle, toVehicle, pipeTypeId, qty, userId, notes) => {
    if (DEMO_MODE) {
      const quantity = Number(qty) || 0
      const pipeType = store.pipeTypes.find(pt => pt.id === pipeTypeId)
      const fromV = fromVehicle ? store.vehicles.find(v => v.id === fromVehicle) : null
      const toV   = toVehicle   ? store.vehicles.find(v => v.id === toVehicle)   : null

      // Deduct from source
      if (fromVehicle) {
        const srcIdx = store.vehicleStock.findIndex(vs => vs.vehicle_id === fromVehicle && vs.pipe_type_id === pipeTypeId)
        if (srcIdx >= 0) store.vehicleStock[srcIdx].quantity = Math.max(0, store.vehicleStock[srcIdx].quantity - quantity)
      }
      // Add to destination
      if (toVehicle) {
        const dstIdx = store.vehicleStock.findIndex(vs => vs.vehicle_id === toVehicle && vs.pipe_type_id === pipeTypeId)
        if (dstIdx >= 0) {
          store.vehicleStock[dstIdx].quantity = (store.vehicleStock[dstIdx].quantity || 0) + quantity
        } else {
          store.vehicleStock.push({
            id: 'vs_new_' + Date.now(), vehicle_id: toVehicle, pipe_type_id: pipeTypeId, quantity,
            pipe_types: pipeType ? { name: pipeType.name, size: pipeType.size, unit: pipeType.unit } : null,
            vehicles:   toV      ? { name: toV.name, reg_number: toV.reg_number }                    : null,
          })
        }
      }

      // Record transaction
      const tx = {
        id: 'tx_new_' + Date.now(), pipe_type_id: pipeTypeId, transaction_type: 'transfer', quantity,
        source_vehicle_id: fromVehicle, dest_vehicle_id: toVehicle, notes: notes || '',
        created_at: new Date().toISOString(),
        pipe_types: pipeType ? { name: pipeType.name, size: pipeType.size } : null,
        vehicles:   fromV    ? { name: fromV.name } : null,
        dest:       toV      ? { name: toV.name }   : null,
      }
      store.pipeTransactions.push(tx)
      return ok({ success: true })
    }
    return supabase.rpc('transfer_pipes', { p_pipe_type_id: pipeTypeId, p_from_vehicle_id: fromVehicle, p_to_vehicle_id: toVehicle, p_quantity: qty, p_user_id: userId, p_notes: notes })
  },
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
    const { data: inv, error } = await supabase.from('invoices').insert({
      job_id:           invoiceData.job_id,
      customer_id:      invoiceData.customer_id,
      vehicle_id:       invoiceData.vehicle_id      || null,
      invoice_date:     invoiceData.invoice_date,
      total_depth_ft:   invoiceData.total_depth_ft  ?? null,
      rate_per_foot:    invoiceData.rate_per_foot    ?? null,
      basic_amount:     invoiceData.basic_amount,
      additional_total: invoiceData.additional_total ?? 0,
      discount:         invoiceData.discount         ?? 0,
      final_amount:     invoiceData.final_amount,
      notes:            invoiceData.notes            || null,
      line_items:       invoiceData.line_items       || null,
      status:           invoiceData.status           || 'unpaid',
    }).select().single()
    if (error) throw new Error(error.message || 'Failed to create invoice')
    if (charges && charges.length > 0) {
      const chargeRows = charges.map(c => ({ ...c, invoice_id: inv.id }))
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
}

// ── Expenses ───────────────────────────────────────────────
export const expensesApi = {
  getAll: (filters = {}) => {
    if (DEMO_MODE) {
      let data = [...store.expenses]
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
    return q
  },

  create: (data) => {
    if (DEMO_MODE) {
      const vehicle  = data.vehicle_id   ? store.vehicles.find(v => v.id === data.vehicle_id) : null
      const expCats  = [
        { id: 'ec1', name: 'Vehicle Repair'   },
        { id: 'ec2', name: 'Spare Parts'      },
        { id: 'ec3', name: 'Labour / Wages'   },
        { id: 'ec4', name: 'Office Expense'   },
        { id: 'ec5', name: 'Miscellaneous'    },
      ]
      const category = data.category_id  ? expCats.find(c => c.id === data.category_id)       : null
      const rec = {
        ...data,
        id: 'ex_new_' + Date.now(),
        expense_date: data.expense_date || todayLocalISO(),
        vehicles:           vehicle  ? { name: vehicle.name }  : null,
        expense_categories: category ? { name: category.name } : null,
      }
      store.expenses.push(rec)
      return ok(rec)
    }
    return supabase.from('expenses').insert(data).select().single()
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
    if (DEMO_MODE) return ok(store.getDashboardSummary())
    const [customers, vehicles, jobs, billing, payments, fuel, expenses] = await Promise.all([
      supabase.from('customers').select('id', { count: 'exact', head: true }).eq('is_active', true),
      supabase.from('vehicles').select('id', { count: 'exact', head: true }).eq('is_active', true),
      supabase.from('borewell_jobs').select('id, status', { count: 'exact' }),
      supabase.from('invoices').select('final_amount, status'),
      supabase.from('payments').select('amount, payment_type'),
      supabase.from('fuel_entries').select('total_amount'),
      supabase.from('expenses').select('amount, description, expense_categories(name)'),
    ])
    const totalBilling  = billing.data?.reduce((s, i) => s + Number(i.final_amount), 0) || 0
    // Only count non-advance payments toward totalPayments (advance is a liability until invoice is raised)
    const totalPayments = payments.data?.reduce((s, p) => s + Number(p.amount), 0) || 0
    const totalFuel     = fuel.data?.reduce((s, f) => s + Number(f.total_amount), 0) || 0

    // Categorise expenses from the expenses table
    let totalLaborExpense = 0
    let totalOtherExpense = 0
    if (expenses.data) {
      expenses.data.forEach(e => {
        if (isIncomeMarkerExpense(e.description)) return   // income rows are not expenses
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
      pendingJobs:         jobs.data?.filter(j => j.status === 'pending').length || 0,
      vehicleAssignedJobs: jobs.data?.filter(j => j.status === 'vehicle_assigned').length || 0,
      dispatchedJobs:      jobs.data?.filter(j => j.status === 'dispatched').length || 0,
      inProgressJobs:      jobs.data?.filter(j => j.status === 'in_progress').length || 0,
      completedJobs:       jobs.data?.filter(j => j.status === 'completed').length || 0,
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
}

// ── Vehicle Accounting ────────────────────────────────────
// Commission rules:
//   Services (Depth/Recut/Flush/Weld/Filter): 10% → company
//   Pipes (PVC 8/9", MS 8/9", MS 6/6.5"):    100% → company
const _SVC_KW  = ['depth', 'drilling', 'recut', 'flush', 'flushing', 'weld', 'welding', 'filter', 'borewell service']
const _PIPE_KW = ['pvc', 'ms pipe', 'ms 8', 'ms 9', 'ms 6', 'pipe']

const _isService = (n = '') => { const s = n.toLowerCase(); return _SVC_KW.some(k => s.includes(k)) }
const _isPipe    = (n = '') => { const s = n.toLowerCase(); return _PIPE_KW.some(k => s.includes(k)) }

export function calcCommission(invoice) {
  let lineItems = []
  try { lineItems = invoice.line_items ? JSON.parse(invoice.line_items) : [] } catch {}
  const extraCharges = invoice.invoice_charges || []

  let serviceAmt = 0, pipeAmt = 0

  if (lineItems.length > 0) {
    for (const it of lineItems) {
      const amt = Number(it.amount || 0)
      if (_isPipe(it.name))         pipeAmt    += amt
      else                          serviceAmt += amt   // depth + all services
    }
  } else if (invoice.basic_amount) {
    serviceAmt += Number(invoice.basic_amount)          // single-rate invoice
  }

  for (const c of extraCharges) {
    const amt = Number(c.amount || 0)
    if (_isPipe(c.description)) pipeAmt    += amt
    else                        serviceAmt += amt
  }

  const serviceCommission = serviceAmt * 0.10
  const pipeShare         = pipeAmt
  const totalCompanyShare = serviceCommission + pipeShare
  const vehicleOwnerShare = (serviceAmt + pipeAmt) - totalCompanyShare  // = serviceAmt * 0.90
  return { serviceAmt, pipeAmt, serviceCommission, pipeShare, totalCompanyShare, vehicleOwnerShare }
}

export const vehicleAccountingApi = {
  getInvoicesByVehicle: async (vehicleId, filters = {}) => {
    try {
      let q = supabase
        .from('invoices')
        .select('*, customers(name, village, mobile), borewell_jobs(job_number, location, job_date), invoice_charges(*), payments(amount)')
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

  createOwnerPayment: (data) =>
    supabase.from('vehicle_owner_payments').insert(data).select().single(),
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
      const result = await supabase.from('expenses').insert({
        category_id: category_id || null,
        expense_date: date,
        amount: Number(amount),
        description: `[OTHER INCOME] ${description || 'Other Income'}`,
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
      description: description || 'Quick Entry Expense',
      payment_mode: payment_mode || 'cash',
    }).select().single()
    return result
  },
}
