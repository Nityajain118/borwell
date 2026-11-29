import React, { useState, useEffect } from 'react'
import { Outlet, NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { useNavLayout } from '@/contexts/NavLayoutContext'
import { useLang } from '@/contexts/LangContext'
import { useTheme } from '@/contexts/ThemeContext'
import { t } from '@/lib/i18n'
import {
  LayoutDashboard, Users, Truck, Wrench, Fuel, Package,
  FileText, CreditCard, Receipt, BarChart3, Settings,
  LogOut, Menu, X, ChevronRight, Sun, Moon, BookOpen,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import kushwahaLogo from '@/assets/kushwaha-logo.png'

function NavItem({ item, collapsed, onClick }) {
  return (
    <NavLink
      to={item.to}
      end={item.exact}
      onClick={onClick}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-200',
          isActive
            ? 'bg-primary text-primary-foreground shadow-sm'
            : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
          collapsed && 'justify-center px-2'
        )
      }
    >
      <item.icon className="h-5 w-5 shrink-0" />
      {!collapsed && <span>{item.label}</span>}
    </NavLink>
  )
}

export default function Layout() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()
  const { layout } = useNavLayout()
  const { lang } = useLang()
  const { theme, setTheme } = useTheme()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)

  function ThemeToggle({ className = '' }) {
    return (
      <Button
        variant="ghost"
        size="icon"
        onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        className={cn('shrink-0', className)}
        title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      >
        {theme === 'dark'
          ? <Sun className="h-4 w-4 text-yellow-400" />
          : <Moon className="h-4 w-4" />}
      </Button>
    )
  }

  // Build translated nav items inside the component
  const navItems = [
    { to: '/', label: t('nav_dashboard', lang), icon: LayoutDashboard, exact: true },
    { to: '/customers', label: t('nav_customers', lang), icon: Users },
    { to: '/vehicles', label: t('nav_vehicles', lang), icon: Truck },
    { to: '/jobs', label: t('nav_jobs', lang), icon: Wrench },
    { to: '/fuel', label: t('nav_fuel', lang), icon: Fuel },
    { to: '/inventory', label: t('nav_inventory', lang), icon: Package },
    { to: '/billing', label: t('nav_billing', lang), icon: FileText },
    { to: '/payments', label: t('nav_payments', lang), icon: CreditCard },
    { to: '/expenses', label: t('nav_expenses', lang), icon: Receipt },
    { to: '/ledger', label: 'Daily Ledger', icon: BookOpen },
    { to: '/reports', label: t('nav_reports', lang), icon: BarChart3 },
    { to: '/settings', label: t('nav_settings', lang), icon: Settings },
  ]

  const bottomNavItems = [
    { to: '/', label: t('nav_dashboard', lang), icon: LayoutDashboard, exact: true },
    { to: '/customers', label: t('nav_customers', lang), icon: Users },
    { to: '/jobs', label: lang === 'hi' ? 'कार्य' : lang === 'hl' ? 'Kaam' : 'Jobs', icon: Wrench },
    { to: '/fuel', label: t('nav_fuel', lang), icon: Fuel },
    { to: '/billing', label: t('nav_billing', lang), icon: FileText },
  ]

  // Drawer shows the FULL nav list (same as normal sidebar mode)
  // so all pages are reachable in bottom-nav mode too
  const drawerItems = navItems

  // Close drawer on Escape key
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') {
        setDrawerOpen(false)
        setSidebarOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Close drawer when switching layout
  useEffect(() => {
    setDrawerOpen(false)
    setSidebarOpen(false)
  }, [layout])

  async function handleSignOut() {
    await signOut()
    toast.success('Signed out successfully')
    navigate('/login')
  }

  // ─── BOTTOM NAVIGATION MODE ───────────────────────────────────────────────
  if (layout === 'bottom') {
    return (
      <div className="flex h-screen bg-background overflow-hidden flex-col">
        {/* Top header — always visible */}
        <header className="flex items-center justify-between px-4 h-14 border-b bg-card shrink-0">
          <Button variant="ghost" size="icon" onClick={() => setDrawerOpen(true)}>
            <Menu className="h-5 w-5" />
          </Button>
          <div className="flex items-center gap-2">
            <img src={kushwahaLogo} alt="Kushwaha Borwell" className="w-8 h-8 object-contain rounded-lg" />
            <span className="font-semibold text-sm">Kushwaha Borwell</span>
          </div>
          <ThemeToggle />
        </header>

        {/* Page content — extra bottom padding so content clears nav bar */}
        <main className="flex-1 overflow-y-auto pb-20">
          <div className="p-4 md:p-6 max-w-7xl mx-auto">
            <Outlet />
          </div>
        </main>

        {/* Bottom navigation bar */}
        <nav className="fixed bottom-0 left-0 right-0 z-50 bg-card border-t flex items-center justify-around h-16 safe-area-bottom">
          {bottomNavItems.map(item => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.exact}
              className={({ isActive }) =>
                cn(
                  'flex flex-col items-center gap-0.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors min-w-[56px]',
                  isActive ? 'text-primary' : 'text-muted-foreground'
                )
              }
            >
              {({ isActive }) => (
                <>
                  <item.icon className={cn('h-5 w-5', isActive && 'text-primary')} />
                  <span>{item.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>

        {/* Hamburger drawer overlay */}
        {drawerOpen && (
          <>
            <div
              className="fixed inset-0 bg-black/50 z-40"
              onClick={() => setDrawerOpen(false)}
            />
            <aside className="fixed left-0 top-0 h-full w-64 z-50 bg-card border-r shadow-lg flex flex-col">
              {/* Drawer header */}
              <div className="flex items-center justify-between p-4 border-b">
                <div className="flex items-center gap-2">
                  <img src={kushwahaLogo} alt="Kushwaha Borwell" className="w-10 h-10 object-contain rounded-lg shrink-0" />
                  <div>
                    <p className="font-bold text-sm leading-tight">Kushwaha Borwell</p>
                    <p className="text-xs text-muted-foreground">Management System</p>
                  </div>
                </div>
                <Button variant="ghost" size="icon" onClick={() => setDrawerOpen(false)}>
                  <X className="h-5 w-5" />
                </Button>
              </div>

              {/* Drawer nav items */}
              <nav className="flex-1 overflow-y-auto p-2 space-y-1">
                {drawerItems.map(item => (
                  <NavItem
                    key={item.to}
                    item={item}
                    collapsed={false}
                    onClick={() => setDrawerOpen(false)}
                  />
                ))}
              </nav>

              {/* User info + sign out */}
              <div className="border-t p-2 space-y-1">
                {profile && (
                  <div className="px-3 py-2">
                    <p className="text-sm font-medium truncate">{profile.full_name}</p>
                    <p className="text-xs text-muted-foreground capitalize">{profile.role}</p>
                  </div>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleSignOut}
                  className="w-full justify-start gap-2 text-muted-foreground hover:text-destructive"
                >
                  <LogOut className="h-4 w-4 shrink-0" />
                  {t('nav_sign_out', lang)}
                </Button>
              </div>
            </aside>
          </>
        )}
      </div>
    )
  }

  // ─── SIDEBAR NAVIGATION MODE (default) ───────────────────────────────────
  return (
    <div className="flex h-screen bg-background overflow-hidden">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside className={cn(
        'fixed left-0 top-0 h-full z-50 flex flex-col bg-card border-r shadow-sm transition-all duration-300',
        'lg:static lg:z-auto',
        sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
        collapsed ? 'w-16' : 'w-64'
      )}>
        {/* Logo */}
        <div className={cn('flex items-center gap-3 p-4 border-b', collapsed && 'justify-center p-2')}>
          <img
            src={kushwahaLogo}
            alt="Kushwaha Borwell"
            className={cn('object-contain shrink-0 rounded-lg', collapsed ? 'h-10 w-10' : 'h-12 w-12')}
          />
          {!collapsed && (
            <div className="overflow-hidden flex-1">
              <p className="font-bold text-sm leading-tight">Kushwaha Borwell</p>
              <p className="text-xs text-muted-foreground">Management System</p>
            </div>
          )}
          {!collapsed && <ThemeToggle />}
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto p-2 space-y-1">
          {navItems.map(item => (
            <NavItem
              key={item.to}
              item={item}
              collapsed={collapsed}
              onClick={() => setSidebarOpen(false)}
            />
          ))}
        </nav>

        {/* User + collapse */}
        <div className="border-t p-2 space-y-1">
          {!collapsed && profile && (
            <div className="px-3 py-2">
              <p className="text-sm font-medium truncate">{profile.full_name}</p>
              <p className="text-xs text-muted-foreground capitalize">{profile.role}</p>
            </div>
          )}
          <div className={cn('flex items-center gap-1', collapsed ? 'justify-center' : 'px-1')}>
            <ThemeToggle className="flex-1 justify-center" />
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleSignOut}
            className={cn('w-full text-muted-foreground hover:text-destructive', collapsed ? 'justify-center px-2' : 'justify-start gap-2')}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && t('nav_sign_out', lang)}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setCollapsed(!collapsed)}
            className={cn('w-full hidden lg:flex text-muted-foreground', collapsed ? 'justify-center px-2' : 'justify-end gap-2')}
          >
            <ChevronRight className={cn('h-4 w-4 transition-transform', collapsed && 'rotate-180')} />
          </Button>
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top bar (mobile only) */}
        <header className="lg:hidden flex items-center justify-between px-4 h-14 border-b bg-card shrink-0">
          <Button variant="ghost" size="icon" onClick={() => setSidebarOpen(true)}>
            <Menu className="h-5 w-5" />
          </Button>
          <div className="flex items-center gap-2">
            <img src={kushwahaLogo} alt="Kushwaha Borwell" className="h-7 w-7 object-contain rounded-lg" />
            <span className="font-semibold text-sm">Kushwaha Borwell</span>
          </div>
          <ThemeToggle />
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-y-auto">
          <div className="p-4 md:p-6 max-w-7xl mx-auto">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
