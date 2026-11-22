// ─────────────────────────────────────────────────────────────
//  DEMO MOCK DATA  –  Borwell Drilling Services
//  Used when DEMO_MODE = true in AuthContext
//
//  MUTABLE STORE: All primary arrays are stored in a single
//  `store` object whose arrays can be mutated (push/splice/assign).
//  Named exports (mockCustomers etc.) point to the SAME arrays
//  so existing imports still work.
// ─────────────────────────────────────────────────────────────

// ── Primary data arrays (mutable) ─────────────────────────
let _customers = [
  { id: 'c1',  name: 'Ramesh Patel',      mobile: '9876543210', alt_mobile: '',           village: 'Nandpur',     is_active: true, created_at: '2024-01-10', notes: '' },
  { id: 'c2',  name: 'Suresh Sharma',     mobile: '9823456701', alt_mobile: '',           village: 'Gandhinagar', is_active: true, created_at: '2024-01-15', notes: '' },
  { id: 'c3',  name: 'Dinesh Verma',      mobile: '9712345678', alt_mobile: '',           village: 'Kalol',       is_active: true, created_at: '2024-02-01', notes: '' },
  { id: 'c4',  name: 'Bhavesh Raval',     mobile: '9988776655', alt_mobile: '',           village: 'Vijapur',     is_active: true, created_at: '2024-02-14', notes: '' },
  { id: 'c5',  name: 'Mahesh Joshi',      mobile: '9654321098', alt_mobile: '',           village: 'Unjha',       is_active: true, created_at: '2024-02-20', notes: '' },
  { id: 'c6',  name: 'Prakash Desai',     mobile: '9545678901', alt_mobile: '',           village: 'Kadi',        is_active: true, created_at: '2024-03-05', notes: '' },
  { id: 'c7',  name: 'Nilesh Chaudhary',  mobile: '9436789012', alt_mobile: '',           village: 'Vadnagar',    is_active: true, created_at: '2024-03-12', notes: '' },
  { id: 'c8',  name: 'Arvind Solanki',    mobile: '9327890123', alt_mobile: '',           village: 'Sidhpur',     is_active: true, created_at: '2024-03-20', notes: 'Pending borewell request' },
  { id: 'c9',  name: 'Haresh Trivedi',    mobile: '9218901234', alt_mobile: '',           village: 'Dehgam',      is_active: true, created_at: '2024-04-01', notes: '' },
  { id: 'c10', name: 'Jignesh Modi',      mobile: '9109012345', alt_mobile: '9109012346', village: 'Dholka',      is_active: true, created_at: '2024-04-10', notes: '' },
]

let _vehicles = [
  { id: 'v1', name: 'Drilling Rig 1', reg_number: 'GJ-23-AB-1234', make: 'TATA',          model: 'LPT 2518', year: 2019, is_active: true },
  { id: 'v2', name: 'Drilling Rig 2', reg_number: 'GJ-23-CD-5678', make: 'Ashok Leyland', model: 'U-Truck',  year: 2021, is_active: true },
  { id: 'v3', name: 'Support Truck',  reg_number: 'GJ-23-EF-9012', make: 'TATA',          model: 'Ace HT',   year: 2022, is_active: true },
]

// Drivers — static (rarely mutated)
export const mockDrivers = [
  { id: 'd1', name: 'Raju Nayak',   mobile: '9111222333', vehicle_id: 'v1', license_number: 'GJ23 20190001', is_active: true, vehicles: { name: 'Drilling Rig 1', reg_number: 'GJ-23-AB-1234' } },
  { id: 'd2', name: 'Sunil Parmar', mobile: '9222333444', vehicle_id: 'v2', license_number: 'GJ23 20210045', is_active: true, vehicles: { name: 'Drilling Rig 2', reg_number: 'GJ-23-CD-5678' } },
  { id: 'd3', name: 'Kiran Bhatt',  mobile: '9333444555', vehicle_id: 'v3', license_number: 'GJ23 20220078', is_active: true, vehicles: { name: 'Support Truck',  reg_number: 'GJ-23-EF-9012' } },
]

let _fuelSuppliers = [
  { id: 'fs1', name: 'Shiv Petrol Pump',    contact: '9444555666', address: 'NH-48, Mehsana',        is_active: true },
  { id: 'fs2', name: 'Jai Hind Fuel Point', contact: '9555666777', address: 'State Highway, Kalol',   is_active: true },
]

let _fuelEntries = [
  { id: 'fe1',  vehicle_id: 'v1', supplier_id: 'fs1', entry_date: '2024-11-01', quantity_litres: 120, litres: 120, rate_per_litre: 92.50, total_amount: 11100, payment_type: 'credit', amount_paid: 0,     notes: 'Monthly fill',   vehicles: { name: 'Drilling Rig 1', reg_number: 'GJ-23-AB-1234' }, fuel_suppliers: { name: 'Shiv Petrol Pump'    } },
  { id: 'fe2',  vehicle_id: 'v2', supplier_id: 'fs1', entry_date: '2024-11-02', quantity_litres: 100, litres: 100, rate_per_litre: 92.50, total_amount: 9250,  payment_type: 'cash',   amount_paid: 9250,  notes: '',                vehicles: { name: 'Drilling Rig 2', reg_number: 'GJ-23-CD-5678' }, fuel_suppliers: { name: 'Shiv Petrol Pump'    } },
  { id: 'fe3',  vehicle_id: 'v1', supplier_id: 'fs2', entry_date: '2024-11-05', quantity_litres: 80,  litres: 80,  rate_per_litre: 93.00, total_amount: 7440,  payment_type: 'cash',   amount_paid: 7440,  notes: 'Job site refill', vehicles: { name: 'Drilling Rig 1', reg_number: 'GJ-23-AB-1234' }, fuel_suppliers: { name: 'Jai Hind Fuel Point' } },
  { id: 'fe4',  vehicle_id: 'v2', supplier_id: 'fs1', entry_date: '2024-11-08', quantity_litres: 150, litres: 150, rate_per_litre: 92.50, total_amount: 13875, payment_type: 'credit', amount_paid: 10000, notes: 'Partial payment', vehicles: { name: 'Drilling Rig 2', reg_number: 'GJ-23-CD-5678' }, fuel_suppliers: { name: 'Shiv Petrol Pump'    } },
  { id: 'fe5',  vehicle_id: 'v3', supplier_id: 'fs2', entry_date: '2024-11-10', quantity_litres: 60,  litres: 60,  rate_per_litre: 93.00, total_amount: 5580,  payment_type: 'cash',   amount_paid: 5580,  notes: '',                vehicles: { name: 'Support Truck',  reg_number: 'GJ-23-EF-9012' }, fuel_suppliers: { name: 'Jai Hind Fuel Point' } },
  { id: 'fe6',  vehicle_id: 'v1', supplier_id: 'fs1', entry_date: '2024-11-12', quantity_litres: 130, litres: 130, rate_per_litre: 92.50, total_amount: 12025, payment_type: 'credit', amount_paid: 0,     notes: '',                vehicles: { name: 'Drilling Rig 1', reg_number: 'GJ-23-AB-1234' }, fuel_suppliers: { name: 'Shiv Petrol Pump'    } },
  { id: 'fe7',  vehicle_id: 'v2', supplier_id: 'fs2', entry_date: '2024-11-15', quantity_litres: 90,  litres: 90,  rate_per_litre: 93.00, total_amount: 8370,  payment_type: 'cash',   amount_paid: 8370,  notes: 'Vijapur trip',    vehicles: { name: 'Drilling Rig 2', reg_number: 'GJ-23-CD-5678' }, fuel_suppliers: { name: 'Jai Hind Fuel Point' } },
  { id: 'fe8',  vehicle_id: 'v1', supplier_id: 'fs1', entry_date: '2024-11-18', quantity_litres: 110, litres: 110, rate_per_litre: 92.50, total_amount: 10175, payment_type: 'cash',   amount_paid: 10175, notes: '',                vehicles: { name: 'Drilling Rig 1', reg_number: 'GJ-23-AB-1234' }, fuel_suppliers: { name: 'Shiv Petrol Pump'    } },
  { id: 'fe9',  vehicle_id: 'v3', supplier_id: 'fs1', entry_date: '2024-11-20', quantity_litres: 70,  litres: 70,  rate_per_litre: 92.50, total_amount: 6475,  payment_type: 'credit', amount_paid: 5000,  notes: '',                vehicles: { name: 'Support Truck',  reg_number: 'GJ-23-EF-9012' }, fuel_suppliers: { name: 'Shiv Petrol Pump'    } },
  { id: 'fe10', vehicle_id: 'v2', supplier_id: 'fs1', entry_date: '2024-11-22', quantity_litres: 140, litres: 140, rate_per_litre: 92.50, total_amount: 12950, payment_type: 'cash',   amount_paid: 12950, notes: 'Full tank',       vehicles: { name: 'Drilling Rig 2', reg_number: 'GJ-23-CD-5678' }, fuel_suppliers: { name: 'Shiv Petrol Pump'    } },
]

let _supplierPayments = [
  { id: 'sp1', supplier_id: 'fs1', payment_date: '2024-11-04', amount: 20000, payment_mode: 'cash',          notes: 'Cash payment against Nov purchases', created_at: '2024-11-04' },
  { id: 'sp2', supplier_id: 'fs1', payment_date: '2024-11-10', amount: 10000, payment_mode: 'upi',           notes: 'UPI transfer - partial settlement',  created_at: '2024-11-10' },
  { id: 'sp3', supplier_id: 'fs1', payment_date: '2024-11-19', amount: 10175, payment_mode: 'cash',          notes: 'Against fe8 full payment',           created_at: '2024-11-19' },
  { id: 'sp4', supplier_id: 'fs1', payment_date: '2024-11-23', amount: 9825,  payment_mode: 'bank_transfer', notes: 'Bank NEFT transfer',                 created_at: '2024-11-23' },
  { id: 'sp5', supplier_id: 'fs2', payment_date: '2024-11-05', amount: 7440,  payment_mode: 'cash',          notes: 'Cash - same day',                    created_at: '2024-11-05' },
  { id: 'sp6', supplier_id: 'fs2', payment_date: '2024-11-10', amount: 5580,  payment_mode: 'cash',          notes: 'Cash payment',                       created_at: '2024-11-10' },
  { id: 'sp7', supplier_id: 'fs2', payment_date: '2024-11-16', amount: 8370,  payment_mode: 'upi',           notes: 'GPay payment',                       created_at: '2024-11-16' },
]

let _jobs = [
  { id: 'j1',  job_number: 'BW-2024-0001', customer_id: 'c1',  vehicle_id: 'v1', driver_id: 'd1', job_date: '2024-10-15', location: 'Survey 12',         village: 'Nandpur',    total_depth_ft: 350, water_depth_ft: 320, casing_depth_ft: 80,  status: 'completed',        notes: 'Good water found at 320ft',           created_at: '2024-10-14', customers: { name: 'Ramesh Patel',     mobile: '9876543210' }, vehicles: { name: 'Drilling Rig 1', reg_number: 'GJ-23-AB-1234' }, drivers: { name: 'Raju Nayak'   } },
  { id: 'j2',  job_number: 'BW-2024-0002', customer_id: 'c2',  vehicle_id: 'v2', driver_id: 'd2', job_date: '2024-10-18', location: 'Plot No 12',        village: 'Gandhinagar', total_depth_ft: 420, water_depth_ft: 400, casing_depth_ft: 100, status: 'completed',        notes: 'Hard rock layer at 200ft',            created_at: '2024-10-17', customers: { name: 'Suresh Sharma',    mobile: '9823456701' }, vehicles: { name: 'Drilling Rig 2', reg_number: 'GJ-23-CD-5678' }, drivers: { name: 'Sunil Parmar' } },
  { id: 'j3',  job_number: 'BW-2024-0003', customer_id: 'c3',  vehicle_id: 'v1', driver_id: 'd1', job_date: '2024-10-25', location: 'Survey 45',         village: 'Kalol',       total_depth_ft: 280, water_depth_ft: 260, casing_depth_ft: 60,  status: 'completed',        notes: 'Completed in 2 days',                 created_at: '2024-10-24', customers: { name: 'Dinesh Verma',     mobile: '9712345678' }, vehicles: { name: 'Drilling Rig 1', reg_number: 'GJ-23-AB-1234' }, drivers: { name: 'Raju Nayak'   } },
  { id: 'j4',  job_number: 'BW-2024-0004', customer_id: 'c4',  vehicle_id: 'v2', driver_id: 'd2', job_date: '2024-11-01', location: 'Near Water Tank',   village: 'Vijapur',    total_depth_ft: 500, water_depth_ft: 480, casing_depth_ft: 120, status: 'completed',        notes: 'Deep drilling, water at 480ft',       created_at: '2024-10-30', customers: { name: 'Bhavesh Raval',    mobile: '9988776655' }, vehicles: { name: 'Drilling Rig 2', reg_number: 'GJ-23-CD-5678' }, drivers: { name: 'Sunil Parmar' } },
  { id: 'j5',  job_number: 'BW-2024-0005', customer_id: 'c5',  vehicle_id: 'v1', driver_id: 'd1', job_date: '2024-11-05', location: 'Opp. Temple',       village: 'Unjha',      total_depth_ft: 380, water_depth_ft: 350, casing_depth_ft: 90,  status: 'completed',        notes: '',                                    created_at: '2024-11-04', customers: { name: 'Mahesh Joshi',     mobile: '9654321098' }, vehicles: { name: 'Drilling Rig 1', reg_number: 'GJ-23-AB-1234' }, drivers: { name: 'Raju Nayak'   } },
  { id: 'j6',  job_number: 'BW-2024-0006', customer_id: 'c6',  vehicle_id: 'v2', driver_id: 'd2', job_date: '2024-11-08', location: 'Kheralu Road',      village: 'Kadi',       total_depth_ft: 310, water_depth_ft: 290, casing_depth_ft: 70,  status: 'completed',        notes: 'Sandy soil, fast drilling',           created_at: '2024-11-07', customers: { name: 'Prakash Desai',    mobile: '9545678901' }, vehicles: { name: 'Drilling Rig 2', reg_number: 'GJ-23-CD-5678' }, drivers: { name: 'Sunil Parmar' } },
  { id: 'j7',  job_number: 'BW-2024-0007', customer_id: 'c7',  vehicle_id: 'v1', driver_id: 'd1', job_date: '2024-11-12', location: 'Village Vadnagar',  village: 'Vadnagar',   total_depth_ft: null, water_depth_ft: null, casing_depth_ft: null, status: 'in_progress',     notes: 'Drilling in progress',                created_at: '2024-11-11', customers: { name: 'Nilesh Chaudhary', mobile: '9436789012' }, vehicles: { name: 'Drilling Rig 1', reg_number: 'GJ-23-AB-1234' }, drivers: { name: 'Raju Nayak'   } },
  { id: 'j8',  job_number: 'BW-2024-0008', customer_id: 'c8',  vehicle_id: 'v2', driver_id: 'd2', job_date: '2024-11-15', location: 'Near Panchayat',    village: 'Sidhpur',    total_depth_ft: null, water_depth_ft: null, casing_depth_ft: null, status: 'vehicle_assigned', notes: 'Vehicle assigned, dispatching soon',  created_at: '2024-11-14', customers: { name: 'Arvind Solanki',   mobile: '9327890123' }, vehicles: { name: 'Drilling Rig 2', reg_number: 'GJ-23-CD-5678' }, drivers: { name: 'Sunil Parmar' } },
  { id: 'j9',  job_number: 'BW-2024-0009', customer_id: 'c9',  vehicle_id: null, driver_id: null, job_date: '2024-11-18', location: 'Mansa Road',        village: 'Dehgam',     total_depth_ft: null, water_depth_ft: null, casing_depth_ft: null, status: 'pending',          notes: 'Vehicle not yet assigned',            created_at: '2024-11-17', customers: { name: 'Haresh Trivedi',   mobile: '9218901234' }, vehicles: null, drivers: null },
  { id: 'j10', job_number: 'BW-2024-0010', customer_id: 'c10', vehicle_id: 'v2', driver_id: 'd2', job_date: '2024-11-20', location: 'Survey 78',         village: 'Dholka',     total_depth_ft: 390, water_depth_ft: 360, casing_depth_ft: 95,  status: 'completed',        notes: 'Good yield',                          created_at: '2024-11-19', customers: { name: 'Jignesh Modi',     mobile: '9109012345' }, vehicles: { name: 'Drilling Rig 2', reg_number: 'GJ-23-CD-5678' }, drivers: { name: 'Sunil Parmar' } },
]

let _invoices = [
  { id: 'i1',  invoice_number: 'INV-2024-0001', customer_id: 'c1',  job_id: 'j1',  vehicle_id: 'v1', invoice_date: '2024-10-18', depth_feet: 350, rate_per_foot: 180, basic_amount: 63000,  additional_charges: 2500, discount: 500, final_amount: 65000,  amount_paid: 65000, outstanding: 0,     status: 'paid',           customers: { name: 'Ramesh Patel'     }, vehicles: { name: 'Drilling Rig 1' }, borewell_jobs: { job_number: 'BW-2024-0001', location: 'Village Nandpur'    } },
  { id: 'i2',  invoice_number: 'INV-2024-0002', customer_id: 'c2',  job_id: 'j2',  vehicle_id: 'v2', invoice_date: '2024-10-22', depth_feet: 420, rate_per_foot: 200, basic_amount: 84000,  additional_charges: 3000, discount: 0,   final_amount: 87000,  amount_paid: 50000, outstanding: 37000, status: 'partially_paid', customers: { name: 'Suresh Sharma'    }, vehicles: { name: 'Drilling Rig 2' }, borewell_jobs: { job_number: 'BW-2024-0002', location: 'Gandhinagar'        } },
  { id: 'i3',  invoice_number: 'INV-2024-0003', customer_id: 'c3',  job_id: 'j3',  vehicle_id: 'v1', invoice_date: '2024-10-28', depth_feet: 280, rate_per_foot: 180, basic_amount: 50400,  additional_charges: 1500, discount: 900, final_amount: 51000,  amount_paid: 51000, outstanding: 0,     status: 'paid',           customers: { name: 'Dinesh Verma'     }, vehicles: { name: 'Drilling Rig 1' }, borewell_jobs: { job_number: 'BW-2024-0003', location: 'Kalol Road'         } },
  { id: 'i4',  invoice_number: 'INV-2024-0004', customer_id: 'c4',  job_id: 'j4',  vehicle_id: 'v2', invoice_date: '2024-11-04', depth_feet: 500, rate_per_foot: 200, basic_amount: 100000, additional_charges: 5000, discount: 0,   final_amount: 105000, amount_paid: 70000, outstanding: 35000, status: 'partially_paid', customers: { name: 'Bhavesh Raval'    }, vehicles: { name: 'Drilling Rig 2' }, borewell_jobs: { job_number: 'BW-2024-0004', location: 'Vijapur'            } },
  { id: 'i5',  invoice_number: 'INV-2024-0005', customer_id: 'c5',  job_id: 'j5',  vehicle_id: 'v1', invoice_date: '2024-11-08', depth_feet: 380, rate_per_foot: 180, basic_amount: 68400,  additional_charges: 2000, discount: 400, final_amount: 70000,  amount_paid: 0,      outstanding: 70000, status: 'unpaid',         customers: { name: 'Mahesh Joshi'     }, vehicles: { name: 'Drilling Rig 1' }, borewell_jobs: { job_number: 'BW-2024-0005', location: 'Unjha'              } },
  { id: 'i6',  invoice_number: 'INV-2024-0006', customer_id: 'c6',  job_id: 'j6',  vehicle_id: 'v2', invoice_date: '2024-11-11', depth_feet: 310, rate_per_foot: 190, basic_amount: 58900,  additional_charges: 2100, discount: 0,   final_amount: 61000,  amount_paid: 61000, outstanding: 0,     status: 'paid',           customers: { name: 'Prakash Desai'    }, vehicles: { name: 'Drilling Rig 2' }, borewell_jobs: { job_number: 'BW-2024-0006', location: 'Kadi'               } },
  { id: 'i7',  invoice_number: 'INV-2024-0007', customer_id: 'c7',  job_id: 'j7',  vehicle_id: 'v1', invoice_date: '2024-11-13', depth_feet: 450, rate_per_foot: 200, basic_amount: 90000,  additional_charges: 3500, discount: 500, final_amount: 93000,  amount_paid: 30000, outstanding: 63000, status: 'partially_paid', customers: { name: 'Nilesh Chaudhary' }, vehicles: { name: 'Drilling Rig 1' }, borewell_jobs: { job_number: 'BW-2024-0007', location: 'Vadnagar'           } },
  { id: 'i8',  invoice_number: 'INV-2024-0008', customer_id: 'c8',  job_id: 'j8',  vehicle_id: 'v2', invoice_date: '2024-11-16', depth_feet: 0,   rate_per_foot: 190, basic_amount: 0,      additional_charges: 0,    discount: 0,   final_amount: 0,      amount_paid: 0,      outstanding: 0,     status: 'unpaid',         customers: { name: 'Arvind Solanki'   }, vehicles: { name: 'Drilling Rig 2' }, borewell_jobs: { job_number: 'BW-2024-0008', location: 'Sidhpur'            } },
  { id: 'i9',  invoice_number: 'INV-2024-0009', customer_id: 'c9',  job_id: 'j9',  vehicle_id: 'v1', invoice_date: '2024-11-19', depth_feet: 0,   rate_per_foot: 180, basic_amount: 0,      additional_charges: 0,    discount: 0,   final_amount: 0,      amount_paid: 0,      outstanding: 0,     status: 'unpaid',         customers: { name: 'Haresh Trivedi'   }, vehicles: { name: 'Drilling Rig 1' }, borewell_jobs: { job_number: 'BW-2024-0009', location: 'Dehgam'             } },
  { id: 'i10', invoice_number: 'INV-2024-0010', customer_id: 'c10', job_id: 'j10', vehicle_id: 'v2', invoice_date: '2024-11-21', depth_feet: 390, rate_per_foot: 200, basic_amount: 78000,  additional_charges: 2000, discount: 0,   final_amount: 80000,  amount_paid: 80000, outstanding: 0,     status: 'paid',           customers: { name: 'Jignesh Modi'     }, vehicles: { name: 'Drilling Rig 2' }, borewell_jobs: { job_number: 'BW-2024-0010', location: 'Dholka'             } },
]

let _payments = [
  { id: 'p1',  customer_id: 'c1',  invoice_id: 'i1',  payment_date: '2024-10-18', amount: 65000, payment_mode: 'cash',   notes: 'Full payment at site',      customers: { name: 'Ramesh Patel'     }, invoices: { invoice_number: 'INV-2024-0001' } },
  { id: 'p2',  customer_id: 'c2',  invoice_id: 'i2',  payment_date: '2024-10-22', amount: 30000, payment_mode: 'cash',   notes: 'Advance payment',           customers: { name: 'Suresh Sharma'    }, invoices: { invoice_number: 'INV-2024-0002' } },
  { id: 'p3',  customer_id: 'c2',  invoice_id: 'i2',  payment_date: '2024-11-01', amount: 20000, payment_mode: 'online', notes: 'UPI transfer',              customers: { name: 'Suresh Sharma'    }, invoices: { invoice_number: 'INV-2024-0002' } },
  { id: 'p4',  customer_id: 'c3',  invoice_id: 'i3',  payment_date: '2024-10-30', amount: 51000, payment_mode: 'cheque', notes: 'Cheque No: 123456',         customers: { name: 'Dinesh Verma'     }, invoices: { invoice_number: 'INV-2024-0003' } },
  { id: 'p5',  customer_id: 'c4',  invoice_id: 'i4',  payment_date: '2024-11-04', amount: 50000, payment_mode: 'cash',   notes: 'First installment',         customers: { name: 'Bhavesh Raval'    }, invoices: { invoice_number: 'INV-2024-0004' } },
  { id: 'p6',  customer_id: 'c4',  invoice_id: 'i4',  payment_date: '2024-11-10', amount: 20000, payment_mode: 'online', notes: 'Second installment - GPay', customers: { name: 'Bhavesh Raval'    }, invoices: { invoice_number: 'INV-2024-0004' } },
  { id: 'p7',  customer_id: 'c6',  invoice_id: 'i6',  payment_date: '2024-11-12', amount: 61000, payment_mode: 'cash',   notes: 'Full payment',              customers: { name: 'Prakash Desai'    }, invoices: { invoice_number: 'INV-2024-0006' } },
  { id: 'p8',  customer_id: 'c7',  invoice_id: 'i7',  payment_date: '2024-11-14', amount: 30000, payment_mode: 'cash',   notes: 'Partial advance',           customers: { name: 'Nilesh Chaudhary' }, invoices: { invoice_number: 'INV-2024-0007' } },
  { id: 'p9',  customer_id: 'c10', invoice_id: 'i10', payment_date: '2024-11-21', amount: 50000, payment_mode: 'cash',   notes: 'First payment',             customers: { name: 'Jignesh Modi'     }, invoices: { invoice_number: 'INV-2024-0010' } },
  { id: 'p10', customer_id: 'c10', invoice_id: 'i10', payment_date: '2024-11-22', amount: 30000, payment_mode: 'online', notes: 'Balance by PhonePe',        customers: { name: 'Jignesh Modi'     }, invoices: { invoice_number: 'INV-2024-0010' } },
]

let _expenses = [
  { id: 'ex1',  vehicle_id: 'v1', category_id: 'ec1', expense_date: '2024-10-20', amount: 8500,  description: 'Engine oil change and filter',       vehicles: { name: 'Drilling Rig 1' }, expense_categories: { name: 'Vehicle Repair' } },
  { id: 'ex2',  vehicle_id: 'v2', category_id: 'ec2', expense_date: '2024-10-22', amount: 4200,  description: 'New drill bit purchased',             vehicles: { name: 'Drilling Rig 2' }, expense_categories: { name: 'Spare Parts'    } },
  { id: 'ex3',  vehicle_id: null, category_id: 'ec3', expense_date: '2024-10-25', amount: 25000, description: 'Monthly labour wages - October',      vehicles: null,                      expense_categories: { name: 'Labour / Wages' } },
  { id: 'ex4',  vehicle_id: 'v1', category_id: 'ec1', expense_date: '2024-10-28', amount: 3200,  description: 'Tyre puncture repair and balancing',  vehicles: { name: 'Drilling Rig 1' }, expense_categories: { name: 'Vehicle Repair' } },
  { id: 'ex5',  vehicle_id: null, category_id: 'ec4', expense_date: '2024-11-01', amount: 1500,  description: 'Stationery and printing',             vehicles: null,                      expense_categories: { name: 'Office Expense' } },
  { id: 'ex6',  vehicle_id: 'v2', category_id: 'ec1', expense_date: '2024-11-05', amount: 12000, description: 'Hydraulic pump repair',               vehicles: { name: 'Drilling Rig 2' }, expense_categories: { name: 'Vehicle Repair' } },
  { id: 'ex7',  vehicle_id: 'v1', category_id: 'ec2', expense_date: '2024-11-08', amount: 6800,  description: 'Drill rod coupling replacement',      vehicles: { name: 'Drilling Rig 1' }, expense_categories: { name: 'Spare Parts'    } },
  { id: 'ex8',  vehicle_id: null, category_id: 'ec3', expense_date: '2024-11-10', amount: 15000, description: 'Diwali bonus for staff',              vehicles: null,                      expense_categories: { name: 'Labour / Wages' } },
  { id: 'ex9',  vehicle_id: 'v3', category_id: 'ec1', expense_date: '2024-11-15', amount: 2500,  description: 'Battery replacement',                vehicles: { name: 'Support Truck'  }, expense_categories: { name: 'Vehicle Repair' } },
  { id: 'ex10', vehicle_id: null, category_id: 'ec5', expense_date: '2024-11-20', amount: 3000,  description: 'Site visit food and refreshments',    vehicles: null,                      expense_categories: { name: 'Miscellaneous' } },
]

let _pipeCategories = [
  { id: 'pc1', name: 'MS Casing Pipe',   description: 'Mild Steel casing pipes for borewell',  is_active: true },
  { id: 'pc2', name: 'PVC Casing Pipe',  description: 'PVC casing pipes, light weight',         is_active: true },
  { id: 'pc3', name: 'Drill Rods',       description: 'Drill rod pipes used for drilling',       is_active: true },
]

let _pipeTypes = [
  { id: 'pt1', name: '4 inch MS Pipe',  size: '4 inch',  unit: 'pcs', category_id: 'pc1', pipe_categories: { name: 'MS Casing Pipe'  }, is_active: true },
  { id: 'pt2', name: '6 inch MS Pipe',  size: '6 inch',  unit: 'pcs', category_id: 'pc1', pipe_categories: { name: 'MS Casing Pipe'  }, is_active: true },
  { id: 'pt3', name: '4 inch PVC Pipe', size: '4 inch',  unit: 'pcs', category_id: 'pc2', pipe_categories: { name: 'PVC Casing Pipe' }, is_active: true },
  { id: 'pt4', name: '6 inch PVC Pipe', size: '6 inch',  unit: 'pcs', category_id: 'pc2', pipe_categories: { name: 'PVC Casing Pipe' }, is_active: true },
  { id: 'pt5', name: 'Drill Rod 3m',    size: '3 meter', unit: 'pcs', category_id: 'pc3', pipe_categories: { name: 'Drill Rods'      }, is_active: true },
]

let _stockMaster = [
  { id: 'sm1', pipe_type_id: 'pt1', total_stock: 150, pipe_types: { name: '4 inch MS Pipe',  size: '4 inch',  unit: 'pcs', pipe_categories: { name: 'MS Casing Pipe'  } } },
  { id: 'sm2', pipe_type_id: 'pt2', total_stock: 80,  pipe_types: { name: '6 inch MS Pipe',  size: '6 inch',  unit: 'pcs', pipe_categories: { name: 'MS Casing Pipe'  } } },
  { id: 'sm3', pipe_type_id: 'pt3', total_stock: 200, pipe_types: { name: '4 inch PVC Pipe', size: '4 inch',  unit: 'pcs', pipe_categories: { name: 'PVC Casing Pipe' } } },
  { id: 'sm4', pipe_type_id: 'pt4', total_stock: 60,  pipe_types: { name: '6 inch PVC Pipe', size: '6 inch',  unit: 'pcs', pipe_categories: { name: 'PVC Casing Pipe' } } },
  { id: 'sm5', pipe_type_id: 'pt5', total_stock: 40,  pipe_types: { name: 'Drill Rod 3m',    size: '3 meter', unit: 'pcs', pipe_categories: { name: 'Drill Rods'      } } },
]

let _vehicleStock = [
  { id: 'vs1',  vehicle_id: 'v1', pipe_type_id: 'pt1', quantity: 50, pipe_types: { name: '4 inch MS Pipe',  size: '4 inch',  unit: 'pcs' }, vehicles: { name: 'Drilling Rig 1', reg_number: 'GJ-23-AB-1234' } },
  { id: 'vs2',  vehicle_id: 'v1', pipe_type_id: 'pt2', quantity: 30, pipe_types: { name: '6 inch MS Pipe',  size: '6 inch',  unit: 'pcs' }, vehicles: { name: 'Drilling Rig 1', reg_number: 'GJ-23-AB-1234' } },
  { id: 'vs3',  vehicle_id: 'v1', pipe_type_id: 'pt5', quantity: 15, pipe_types: { name: 'Drill Rod 3m',    size: '3 meter', unit: 'pcs' }, vehicles: { name: 'Drilling Rig 1', reg_number: 'GJ-23-AB-1234' } },
  { id: 'vs4',  vehicle_id: 'v2', pipe_type_id: 'pt1', quantity: 60, pipe_types: { name: '4 inch MS Pipe',  size: '4 inch',  unit: 'pcs' }, vehicles: { name: 'Drilling Rig 2', reg_number: 'GJ-23-CD-5678' } },
  { id: 'vs5',  vehicle_id: 'v2', pipe_type_id: 'pt3', quantity: 80, pipe_types: { name: '4 inch PVC Pipe', size: '4 inch',  unit: 'pcs' }, vehicles: { name: 'Drilling Rig 2', reg_number: 'GJ-23-CD-5678' } },
  { id: 'vs6',  vehicle_id: 'v2', pipe_type_id: 'pt4', quantity: 25, pipe_types: { name: '6 inch PVC Pipe', size: '6 inch',  unit: 'pcs' }, vehicles: { name: 'Drilling Rig 2', reg_number: 'GJ-23-CD-5678' } },
  { id: 'vs7',  vehicle_id: 'v2', pipe_type_id: 'pt5', quantity: 20, pipe_types: { name: 'Drill Rod 3m',    size: '3 meter', unit: 'pcs' }, vehicles: { name: 'Drilling Rig 2', reg_number: 'GJ-23-CD-5678' } },
  { id: 'vs8',  vehicle_id: 'v3', pipe_type_id: 'pt3', quantity: 40, pipe_types: { name: '4 inch PVC Pipe', size: '4 inch',  unit: 'pcs' }, vehicles: { name: 'Support Truck',  reg_number: 'GJ-23-EF-9012' } },
  { id: 'vs9',  vehicle_id: 'v3', pipe_type_id: 'pt4', quantity: 20, pipe_types: { name: '6 inch PVC Pipe', size: '6 inch',  unit: 'pcs' }, vehicles: { name: 'Support Truck',  reg_number: 'GJ-23-EF-9012' } },
  { id: 'vs10', vehicle_id: 'v3', pipe_type_id: 'pt1', quantity: 15, pipe_types: { name: '4 inch MS Pipe',  size: '4 inch',  unit: 'pcs' }, vehicles: { name: 'Support Truck',  reg_number: 'GJ-23-EF-9012' } },
]

let _pipeTransactions = [
  { id: 'tx1', pipe_type_id: 'pt1', transaction_type: 'purchase',  quantity: 50, source_vehicle_id: null, dest_vehicle_id: 'v1', notes: 'Initial stock purchase',       created_at: '2024-10-01', pipe_types: { name: '4 inch MS Pipe',  size: '4 inch' }, vehicles: { name: 'Drilling Rig 1' }, dest: null },
  { id: 'tx2', pipe_type_id: 'pt3', transaction_type: 'purchase',  quantity: 80, source_vehicle_id: null, dest_vehicle_id: 'v2', notes: 'PVC stock purchase',            created_at: '2024-10-02', pipe_types: { name: '4 inch PVC Pipe', size: '4 inch' }, vehicles: { name: 'Drilling Rig 2' }, dest: null },
  { id: 'tx3', pipe_type_id: 'pt1', transaction_type: 'job_issue', quantity: 20, source_vehicle_id: 'v1', dest_vehicle_id: null, notes: 'Issued for Job BW-2024-0001',   created_at: '2024-10-15', pipe_types: { name: '4 inch MS Pipe',  size: '4 inch' }, vehicles: { name: 'Drilling Rig 1' }, dest: null },
  { id: 'tx4', pipe_type_id: 'pt1', transaction_type: 'return',    quantity: 5,  source_vehicle_id: null, dest_vehicle_id: 'v1', notes: 'Returned from Job BW-2024-0001', created_at: '2024-10-18', pipe_types: { name: '4 inch MS Pipe',  size: '4 inch' }, vehicles: { name: 'Drilling Rig 1' }, dest: null },
  { id: 'tx5', pipe_type_id: 'pt1', transaction_type: 'transfer',  quantity: 10, source_vehicle_id: 'v2', dest_vehicle_id: 'v1', notes: 'Transfer to Rig 1 for job',     created_at: '2024-10-20', pipe_types: { name: '4 inch MS Pipe',  size: '4 inch' }, vehicles: { name: 'Drilling Rig 2' }, dest: { name: 'Drilling Rig 1' } },
]

// ── Static lookup data ─────────────────────────────────────
export const mockExpenseCategories = [
  { id: 'ec1', name: 'Vehicle Repair'   },
  { id: 'ec2', name: 'Spare Parts'      },
  { id: 'ec3', name: 'Labour / Wages'   },
  { id: 'ec4', name: 'Office Expense'   },
  { id: 'ec5', name: 'Miscellaneous'    },
]

// ── Mutable store (single source of truth) ─────────────────
// All getters return the LIVE array — mutations are reflected immediately.
export const store = {
  get customers()         { return _customers },
  get vehicles()          { return _vehicles },
  get fuelSuppliers()     { return _fuelSuppliers },
  get fuelEntries()       { return _fuelEntries },
  get supplierPayments()  { return _supplierPayments },
  get jobs()              { return _jobs },
  get invoices()          { return _invoices },
  get payments()          { return _payments },
  get expenses()          { return _expenses },
  get pipeCategories()    { return _pipeCategories },
  get pipeTypes()         { return _pipeTypes },
  get stockMaster()       { return _stockMaster },
  get vehicleStock()      { return _vehicleStock },
  get pipeTransactions()  { return _pipeTransactions },

  // ── Computed: supplier totals (recalculated on demand) ───
  getSupplierSummary(supplierId) {
    const entries  = _fuelEntries.filter(e => e.supplier_id === supplierId)
    const pmts     = _supplierPayments.filter(p => p.supplier_id === supplierId)
    const totalDebit  = entries.reduce((s, e) => s + Number(e.total_amount), 0)
    const totalCredit = pmts.reduce((s, p) => s + Number(p.amount), 0)
    const outstanding = Math.max(0, totalDebit - totalCredit)
    const advance     = Math.max(0, totalCredit - totalDebit)
    return { totalDebit, totalCredit, outstanding, advance, totalEntries: entries.length }
  },

  getSuppliersEnriched() {
    return _fuelSuppliers.map(s => ({ ...s, ...this.getSupplierSummary(s.id) }))
  },

  // ── Computed: customer summary (live) ────────────────────
  getCustomerSummary() {
    return _customers.filter(c => c.is_active).map(c => {
      const bills    = _invoices.filter(i => i.customer_id === c.id)
      const pmts     = _payments.filter(p => p.customer_id === c.id)
      const totalBilled = bills.reduce((s, i) => s + Number(i.final_amount), 0)
      const totalPaid   = pmts.reduce((s, p) => s + Number(p.amount), 0)
      const jobCount    = _jobs.filter(j => j.customer_id === c.id).length
      return { ...c, total_billed: totalBilled, total_paid: totalPaid, outstanding: totalBilled - totalPaid, total_jobs: jobCount, job_count: jobCount }
    })
  },

  // ── Computed: vehicle summary (live) ─────────────────────
  getVehicleSummary() {
    return _vehicles.filter(v => v.is_active).map(v => {
      const jobs      = _jobs.filter(j => j.vehicle_id === v.id && j.status === 'completed')
      const fuel      = _fuelEntries.filter(f => f.vehicle_id === v.id)
      const exps      = _expenses.filter(e => e.vehicle_id === v.id)
      const bills     = _invoices.filter(i => i.vehicle_id === v.id)
      return {
        ...v,
        total_jobs:     _jobs.filter(j => j.vehicle_id === v.id).length,
        total_income:   bills.reduce((s, i) => s + Number(i.final_amount), 0),
        total_fuel:     fuel.reduce((s, f) => s + Number(f.total_amount), 0),
        total_expenses: exps.reduce((s, e) => s + Number(e.amount), 0),
        total_depth:    jobs.reduce((s, j) => s + (j.total_depth_ft || 0), 0),
      }
    })
  },

  // ── Computed: dashboard summary (live) ───────────────────
  getDashboardSummary() {
    const activeCust  = _customers.filter(c => c.is_active)
    const activeVeh   = _vehicles.filter(v => v.is_active)
    const totalBilling  = _invoices.reduce((s, i) => s + Number(i.final_amount), 0)
    const totalPayments = _payments.reduce((s, p) => s + Number(p.amount), 0)
    const custSummary   = this.getCustomerSummary()
    return {
      totalCustomers:        activeCust.length,
      totalVehicles:         activeVeh.length,
      totalJobs:             _jobs.length,
      pendingJobs:           _jobs.filter(j => j.status === 'pending').length,
      vehicleAssignedJobs:   _jobs.filter(j => j.status === 'vehicle_assigned').length,
      dispatchedJobs:        _jobs.filter(j => j.status === 'dispatched').length,
      inProgressJobs:        _jobs.filter(j => j.status === 'in_progress').length,
      completedJobs:         _jobs.filter(j => j.status === 'completed').length,
      invoiceGeneratedJobs:  _jobs.filter(j => j.status === 'invoice_generated').length,
      partiallyPaidJobs:     _jobs.filter(j => j.status === 'partially_paid').length,
      fullyPaidJobs:         _jobs.filter(j => j.status === 'fully_paid').length,
      cancelledJobs:         _jobs.filter(j => j.status === 'cancelled').length,
      totalFuelEntries:      _fuelEntries.length,
      totalFuelExpense:      _fuelEntries.reduce((s, f) => s + Number(f.total_amount), 0),
      totalExpenses:         _expenses.reduce((s, e) => s + Number(e.amount), 0),
      totalBilling,
      totalPayments,
      totalOutstanding:      custSummary.reduce((s, c) => s + Number(c.outstanding), 0),
    }
  },
}

// ── Named exports (backward compat) ───────────────────────
// These point to the SAME live arrays through store getters,
// but they are captured at module load time — use store.xxx
// for reads that need to be live (APIs already do this).
export const mockCustomers          = _customers
export const mockVehicles           = _vehicles
export const mockFuelSuppliers      = _fuelSuppliers
export const mockFuelEntries        = _fuelEntries
export const mockSupplierPayments   = _supplierPayments
export const mockJobs               = _jobs
export const mockInvoices           = _invoices
export const mockPayments           = _payments
export const mockExpenses           = _expenses
export const mockPipeCategories     = _pipeCategories
export const mockPipeTypes          = _pipeTypes
export const mockStockMaster        = _stockMaster
export const mockVehicleStock       = _vehicleStock
export const mockPipeTransactions   = _pipeTransactions

// ── Legacy computed exports (now live-computed via store) ──
export const mockFuelSuppliersEnriched = store.getSuppliersEnriched()  // snapshot at load — API uses store.getSuppliersEnriched() directly
export const mockCustomerSummary       = store.getCustomerSummary()    // snapshot at load — API uses store.getCustomerSummary() directly
export const mockVehicleSummary        = store.getVehicleSummary()     // snapshot at load — API uses store.getVehicleSummary() directly
export const mockDashboardSummary      = store.getDashboardSummary()   // snapshot at load — API uses store.getDashboardSummary() directly
export const mockSupplierSummaries     = {
  fs1: store.getSupplierSummary('fs1'),
  fs2: store.getSupplierSummary('fs2'),
}
