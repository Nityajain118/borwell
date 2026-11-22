// ─────────────────────────────────────────────────────────────────────────────
//  Developer Super-Admin Utility
//  Route: /dev-9k4p  (keep this URL secret — share only with yourself)
//  Secret key is checked in the page itself (never sent to any server).
//  All client records are stored in localStorage under 'bw_dev_clients'.
//  In production with Supabase connected, password reset and block/unblock
//  use Supabase Admin API via service-role key (configure in .env).
// ─────────────────────────────────────────────────────────────────────────────

// ── Secret developer password ─────────────────────────────────────────────
// CHANGE THIS to something only you know before deploying!
export const DEV_SECRET = 'BorwellDev@2026#'

// ── localStorage key ──────────────────────────────────────────────────────
const STORE_KEY = 'bw_dev_clients'

// ── Default clients list (pre-seeded for first run) ──────────────────────
const DEFAULT_CLIENTS = [
  {
    id:            'client-demo-001',
    businessName:  'Demo Borewell Services',
    ownerName:     'Admin User',
    email:         'admin@borwell.com',
    phone:         '9876543210',
    plan:          'Basic',
    status:        'active',          // 'active' | 'blocked'
    subscriptionExpiry: '2027-12-31',
    notes:         'Demo / preview instance',
    createdAt:     new Date().toISOString(),
  },
]

// ── CRUD helpers ──────────────────────────────────────────────────────────

/** Load all clients from localStorage */
export function loadClients() {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (raw) return JSON.parse(raw)
    // First run — seed defaults
    saveClients(DEFAULT_CLIENTS)
    return DEFAULT_CLIENTS
  } catch {
    return DEFAULT_CLIENTS
  }
}

/** Persist clients array to localStorage */
export function saveClients(clients) {
  localStorage.setItem(STORE_KEY, JSON.stringify(clients))
}

/** Add a new client */
export function addClient(data) {
  const clients = loadClients()
  const newClient = {
    id:            `client-${Date.now()}`,
    businessName:  data.businessName  || '',
    ownerName:     data.ownerName     || '',
    email:         data.email         || '',
    phone:         data.phone         || '',
    plan:          data.plan          || 'Basic',
    status:        'active',
    subscriptionExpiry: data.subscriptionExpiry || '',
    notes:         data.notes         || '',
    createdAt:     new Date().toISOString(),
  }
  clients.push(newClient)
  saveClients(clients)
  return newClient
}

/** Update any fields on a client */
export function updateClient(id, patch) {
  const clients = loadClients()
  const idx = clients.findIndex(c => c.id === id)
  if (idx === -1) throw new Error('Client not found')
  clients[idx] = { ...clients[idx], ...patch }
  saveClients(clients)
  return clients[idx]
}

/** Block a client (they will see an access-denied screen when logging in) */
export function blockClient(id) {
  return updateClient(id, { status: 'blocked' })
}

/** Unblock a client */
export function unblockClient(id) {
  return updateClient(id, { status: 'active' })
}

/** Delete a client record (does NOT delete Supabase user — do that separately if needed) */
export function deleteClient(id) {
  const clients = loadClients().filter(c => c.id !== id)
  saveClients(clients)
}

// ── Subscription expiry check ─────────────────────────────────────────────
/** Returns true if the client's subscription has expired */
export function isExpired(client) {
  if (!client.subscriptionExpiry) return false
  return new Date(client.subscriptionExpiry) < new Date()
}

/** Returns a human-readable expiry label */
export function expiryLabel(client) {
  if (!client.subscriptionExpiry) return '—'
  const d = new Date(client.subscriptionExpiry)
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}
