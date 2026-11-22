# Borewell Management System — Database Schema

## Overview

Supabase (PostgreSQL) database backing the Borewell Management System. All tables use UUID primary keys and enable Row Level Security. Authenticated users can read/insert/update all business data; profile rows are user-scoped.

---

## Tables

### `user_profiles`
Extends Supabase `auth.users` with application-level metadata.

| Column | Type | Notes |
|--------|------|-------|
| id | UUID PK | FK → `auth.users(id)` |
| full_name | TEXT | Required |
| role | TEXT | `admin` / `manager` / `staff` |
| phone | TEXT | Optional |
| is_active | BOOLEAN | Soft-delete flag |

---

### `customers`
People or businesses who commission borewell jobs.

| Column | Type | Notes |
|--------|------|-------|
| id | UUID PK | |
| name | TEXT | Required |
| mobile | TEXT | Required |
| alt_mobile | TEXT | Optional |
| address / village / district | TEXT | Location fields |
| notes | TEXT | Freeform |
| is_active | BOOLEAN | Soft-delete |

**Related:** `borewell_jobs`, `invoices`, `payments`

---

### `vehicles`
Drilling rigs / trucks used to perform jobs.

| Column | Type | Notes |
|--------|------|-------|
| id | UUID PK | |
| reg_number | TEXT UNIQUE | Vehicle registration |
| name | TEXT | Friendly name (e.g. "Rig 1") |
| make_model | TEXT | e.g. "Atlas Copco T45" |
| year | INTEGER | |
| is_active | BOOLEAN | |

**Related:** `drivers`, `borewell_jobs`, `fuel_entries`, `pipe_stock_vehicle`, `expenses`

---

### `drivers`
Drivers assigned to vehicles.

| Column | Type | Notes |
|--------|------|-------|
| id | UUID PK | |
| name | TEXT | |
| mobile | TEXT | |
| license_no | TEXT | |
| vehicle_id | UUID FK | → `vehicles(id)` SET NULL on delete |
| is_active | BOOLEAN | |

---

### `fuel_suppliers`
Vendors from whom fuel is purchased.

| Column | Type | Notes |
|--------|------|-------|
| id | UUID PK | |
| name | TEXT | |
| contact | TEXT | Phone / contact info |
| address | TEXT | |
| is_active | BOOLEAN | |

**Related:** `fuel_entries`, `fuel_supplier_payments`

---

### `fuel_entries`
Records each fuel fill-up per vehicle.

| Column | Type | Notes |
|--------|------|-------|
| id | UUID PK | |
| vehicle_id | UUID FK | → `vehicles` |
| supplier_id | UUID FK | → `fuel_suppliers` |
| entry_date | DATE | |
| quantity_litres | NUMERIC(10,2) | Must be > 0 |
| rate_per_litre | NUMERIC(10,2) | Must be > 0 |
| total_amount | NUMERIC(10,2) | quantity × rate |
| payment_mode | TEXT | `cash` / `credit` |
| amount_paid | NUMERIC(10,2) | For cash entries |

---

### `fuel_supplier_payments`
Payments made to fuel suppliers (clears credit balances).

| Column | Type | Notes |
|--------|------|-------|
| id | UUID PK | |
| supplier_id | UUID FK | → `fuel_suppliers` |
| payment_date | DATE | |
| amount | NUMERIC(10,2) | Must be > 0 |
| payment_mode | TEXT | |
| reference_no | TEXT | Cheque / UPI ref |

---

### `pipe_categories`
Top-level grouping of pipe types (e.g. "MS Pipe", "PVC Casing").

---

### `pipe_types`
Specific pipe variants within a category, with size and length metadata.

| Column | Type | Notes |
|--------|------|-------|
| id | UUID PK | |
| category_id | UUID FK | → `pipe_categories` |
| name | TEXT | e.g. "6 inch MS Pipe 3m" |
| size | TEXT | |
| length_per_piece | NUMERIC(6,2) | Metres per piece |
| unit | TEXT | Default `piece` |

---

### `pipe_stock_master`
Central warehouse stock level per pipe type (one row per `pipe_type_id`).

---

### `pipe_stock_vehicle`
Per-vehicle pipe stock. Unique constraint on `(vehicle_id, pipe_type_id)`.

---

### `pipe_transactions`
Immutable audit log of all pipe movements.

| `txn_type` values | Meaning |
|---|---|
| `purchase` | Stock added to warehouse |
| `issue_to_job` | Pipes sent from vehicle to a job |
| `return_from_job` | Pipes returned after job |
| `transfer_out` / `transfer_in` | Vehicle-to-vehicle transfer (pair) |
| `damaged` | Write-off |
| `adjustment` | Manual correction |

---

### `borewell_jobs`
Core entity — one row per drilling job.

| Column | Type | Notes |
|--------|------|-------|
| id | UUID PK | |
| job_number | TEXT UNIQUE | Auto-generated `BW-YYYY-NNNN` |
| customer_id | UUID FK | → `customers` |
| vehicle_id | UUID FK | → `vehicles` |
| driver_id | UUID FK | → `drivers` |
| job_date | DATE | |
| status | TEXT | `pending` / `in_progress` / `completed` / `cancelled` |
| total_depth_ft | NUMERIC | Final drilled depth |
| water_found | BOOLEAN | |
| water_depth_ft | NUMERIC | Depth at which water was struck |
| casing_depth_ft | NUMERIC | |

**Related:** `job_pipe_usage`, `pipe_transactions`, `invoices`

---

### `job_pipe_usage`
Pipe quantities used, returned, and damaged for each job. Cascades delete with job.

---

### `invoices`
Billing document tied to a completed job.

| Column | Type | Notes |
|--------|------|-------|
| id | UUID PK | |
| invoice_number | TEXT UNIQUE | Auto-generated `INV-YYYY-NNNN` |
| job_id | UUID FK | → `borewell_jobs` |
| customer_id | UUID FK | → `customers` |
| total_depth_ft | NUMERIC | Billed depth |
| rate_per_foot | NUMERIC | Price per foot |
| basic_amount | NUMERIC | depth × rate |
| additional_total | NUMERIC | Sum of extra charges |
| discount | NUMERIC | |
| final_amount | NUMERIC | Payable amount |
| status | TEXT | `unpaid` / `partial` / `paid` — auto-updated by trigger |

---

### `invoice_charges`
Additional line items on an invoice (e.g. casing charges, mobilisation). Cascades delete with invoice.

---

### `payments`
Customer payments against invoices.

| Column | Type | Notes |
|--------|------|-------|
| payment_mode | TEXT | `cash` / `upi` / `bank_transfer` / `cheque` / `other` |

**Trigger:** `trg_payment_update_invoice_status` auto-updates `invoices.status` after each insert/update/delete.

---

### `expense_categories`
Lookup table for general expense types (e.g. "Vehicle Repair", "Labour / Wages").

---

### `expenses`
Operational expenditure records, optionally linked to a vehicle.

---

## Views

| View | Purpose |
|------|---------|
| `vw_customer_summary` | Total billed, paid, outstanding, and job count per customer |
| `vw_vehicle_summary` | Total jobs, income, fuel cost, and other expenses per vehicle |
| `vw_supplier_outstanding` | Credit purchases vs. payments per fuel supplier |
| `vw_invoice_summary` | Invoice totals with customer/vehicle/job info and balance due |

---

## Functions & Triggers

| Name | Type | Purpose |
|------|------|---------|
| `update_updated_at_column()` | Trigger fn | Sets `updated_at = NOW()` before every UPDATE |
| `transfer_pipes(...)` | Stored fn | Atomically moves pipes between vehicles, checks stock, writes two `pipe_transactions` rows |
| `update_invoice_status()` | Trigger fn | Recalculates and writes `invoices.status` after payment changes |
| `trg_*_updated_at` | BEFORE UPDATE triggers | Applied to customers, vehicles, drivers, borewell_jobs, invoices, fuel_entries, expenses |
| `trg_payment_update_invoice_status` | AFTER INSERT/UPDATE/DELETE | On `payments` table |

---

## Sequences

| Sequence | Used By | Format |
|----------|---------|--------|
| `job_number_seq` | `borewell_jobs.job_number` | `BW-YYYY-0001` |
| `invoice_number_seq` | `invoices.invoice_number` | `INV-YYYY-0001` |

---

## Row Level Security

All tables have RLS enabled. Default policies:
- **SELECT / INSERT / UPDATE**: Any `authenticated` user
- **user_profiles**: Users can only access their own row (`auth.uid() = id`)
- **DELETE**: No default policy — blocked for all roles (admin deletes to be added per requirement)
