import React from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import Layout from '@/components/Layout'
import ErrorBoundary from '@/components/ErrorBoundary'
import LoginPage from '@/pages/LoginPage'
import Dashboard from '@/pages/Dashboard'
import CustomersPage from '@/pages/CustomersPage'
import CustomerDetailPage from '@/pages/CustomerDetailPage'
import VehiclesPage from '@/pages/VehiclesPage'
import VehicleDetailPage from '@/pages/VehicleDetailPage'
import JobsPage from '@/pages/JobsPage'
import JobDetailPage from '@/pages/JobDetailPage'
import FuelPage from '@/pages/FuelPage'
import FuelSuppliersPage from '@/pages/FuelSuppliersPage'
import SupplierDetailPage from '@/pages/SupplierDetailPage'
import InventoryPage from '@/pages/InventoryPage'
import BillingPage from '@/pages/BillingPage'
import InvoiceDetailPage from '@/pages/InvoiceDetailPage'
import PaymentsPage from '@/pages/PaymentsPage'
import ExpensesPage from '@/pages/ExpensesPage'
import DailyLedgerPage from '@/pages/DailyLedgerPage'
import ReportsPage from '@/pages/ReportsPage'
import SettingsPage from '@/pages/SettingsPage'
// Developer Super-Admin Panel — hidden route, never linked in the UI
import DevAdminPage from '@/pages/DevAdminPage'

function PrivateRoute({ children }) {
  const { user, loading } = useAuth()
  if (loading) return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
    </div>
  )
  return user ? children : <Navigate to="/login" replace />
}

export default function App() {
  const { user, loading } = useAuth()

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="text-center space-y-4">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto"></div>
        <p className="text-muted-foreground">Loading...</p>
      </div>
    </div>
  )

  return (
    <Routes>
      {/* ── Hidden Developer Super-Admin Panel (no layout, no auth guard) ── */}
      <Route path="/dev-9k4p" element={<DevAdminPage />} />

      <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route path="/" element={<PrivateRoute><Layout /></PrivateRoute>}>
        <Route index element={<ErrorBoundary><Dashboard /></ErrorBoundary>} />
        <Route path="customers" element={<ErrorBoundary><CustomersPage /></ErrorBoundary>} />
        <Route path="customers/:id" element={<ErrorBoundary><CustomerDetailPage /></ErrorBoundary>} />
        <Route path="vehicles" element={<ErrorBoundary><VehiclesPage /></ErrorBoundary>} />
        <Route path="vehicles/:id" element={<ErrorBoundary><VehicleDetailPage /></ErrorBoundary>} />
        <Route path="jobs" element={<ErrorBoundary><JobsPage /></ErrorBoundary>} />
        <Route path="jobs/:id" element={<ErrorBoundary><JobDetailPage /></ErrorBoundary>} />
        <Route path="fuel" element={<ErrorBoundary><FuelPage /></ErrorBoundary>} />
        <Route path="fuel/suppliers" element={<ErrorBoundary><FuelSuppliersPage /></ErrorBoundary>} />
        <Route path="fuel/suppliers/:supplierId" element={<ErrorBoundary><SupplierDetailPage /></ErrorBoundary>} />
        <Route path="inventory" element={<ErrorBoundary><InventoryPage /></ErrorBoundary>} />
        <Route path="billing" element={<ErrorBoundary><BillingPage /></ErrorBoundary>} />
        <Route path="billing/:id" element={<ErrorBoundary><InvoiceDetailPage /></ErrorBoundary>} />
        <Route path="payments" element={<ErrorBoundary><PaymentsPage /></ErrorBoundary>} />
        <Route path="expenses" element={<ErrorBoundary><ExpensesPage /></ErrorBoundary>} />
        <Route path="ledger" element={<ErrorBoundary><DailyLedgerPage /></ErrorBoundary>} />
        <Route path="reports" element={<ErrorBoundary><ReportsPage /></ErrorBoundary>} />
        <Route path="settings" element={<ErrorBoundary><SettingsPage /></ErrorBoundary>} />
      </Route>
    </Routes>
  )
}
