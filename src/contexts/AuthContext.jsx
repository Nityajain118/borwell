import React, { createContext, useContext, useEffect, useState, useRef } from 'react'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { toast } from 'sonner'

const AuthContext = createContext({})

// Demo mode: keep false in production
const DEMO_MODE = false
const DEMO_USER = { id: 'demo-user', email: 'admin@borwell.com' }
const DEMO_PROFILE = { id: 'demo-user', full_name: 'Admin User', role: 'admin', email: 'admin@borwell.com' }

// Auto-logout after 8 hours of continuous user inactivity on shared office devices
const IDLE_TIMEOUT_MS = 8 * 60 * 60 * 1000
const MIN_PASSWORD_LENGTH = 10

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const lastActivityRef = useRef(Date.now())

  useEffect(() => {
    if (DEMO_MODE) {
      const demoSession = localStorage.getItem('borwell_demo_session')
      if (demoSession) {
        setUser(DEMO_USER)
        setProfile(DEMO_PROFILE)
      }
      setLoading(false)
      return
    }

    if (!isSupabaseConfigured) {
      setLoading(false)
      return
    }

    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null)
      if (session?.user) fetchProfile(session.user.id, session.user.email)
      else setLoading(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null)
      if (session?.user) fetchProfile(session.user.id, session.user.email)
      else { setProfile(null); setLoading(false) }
    })

    return () => subscription.unsubscribe()
  }, [])

  // Idle-session timeout enforcement
  useEffect(() => {
    if (!user || DEMO_MODE) return

    lastActivityRef.current = Date.now()
    let lastRecorded = Date.now()

    const markActive = () => {
      const now = Date.now()
      if (now - lastRecorded > 30_000) {
        lastRecorded = now
        lastActivityRef.current = now
      }
    }

    const events = ['pointerdown', 'keydown', 'touchstart', 'scroll']
    events.forEach(ev => window.addEventListener(ev, markActive, { passive: true }))

    const timer = window.setInterval(async () => {
      if (Date.now() - lastActivityRef.current >= IDLE_TIMEOUT_MS) {
        await supabase.auth.signOut()
        setUser(null)
        setProfile(null)
        toast.info('Signed out automatically due to inactivity.')
      }
    }, 60_000)

    return () => {
      events.forEach(ev => window.removeEventListener(ev, markActive))
      window.clearInterval(timer)
    }
  }, [user?.id])

  async function fetchProfile(userId, email) {
    try {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle()

      if (data) {
        // Enforce account deactivation immediately
        if (data.is_active === false) {
          await supabase.auth.signOut()
          setUser(null)
          setProfile(null)
          toast.error('Your account has been deactivated. Contact the administrator.')
          return
        }
        setProfile(data)
        return
      }

      // Never self-assign 'admin' from client code (VULN-002 fix).
      // Use least-privilege 'staff' fallback; server-side RLS is the source of truth.
      const leastPrivilegeFallback = {
        id: userId,
        full_name: email ? email.split('@')[0] : 'Staff User',
        role: 'staff',
        is_active: true,
      }
      if (!error) {
        try {
          await supabase.from('user_profiles').insert([leastPrivilegeFallback])
        } catch (_) {}
      }
      setProfile(leastPrivilegeFallback)
    } catch {
      setProfile({
        id: userId,
        full_name: email ? email.split('@')[0] : 'Staff User',
        role: 'staff',
        is_active: true,
      })
    } finally {
      setLoading(false)
    }
  }

  async function signIn(email, password) {
    if (!isSupabaseConfigured && !DEMO_MODE) {
      throw new Error('Application database configuration is missing. Check environment variables.')
    }
    if (DEMO_MODE) {
      if (email === 'admin@borwell.com' && password === 'demo1234') {
        localStorage.setItem('borwell_demo_session', 'true')
        setUser(DEMO_USER)
        setProfile(DEMO_PROFILE)
        return
      }
      throw new Error('Demo mode: use email admin@borwell.com and password demo1234')
    }
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw new Error('Invalid email or password.')

    // Verify account is active before completing login
    if (data?.user?.id) {
      const { data: prof } = await supabase
        .from('user_profiles')
        .select('is_active')
        .eq('id', data.user.id)
        .maybeSingle()
      if (prof && prof.is_active === false) {
        await supabase.auth.signOut()
        throw new Error('Your account has been deactivated. Contact the administrator.')
      }
    }
  }

  async function signOut() {
    if (DEMO_MODE) {
      localStorage.removeItem('borwell_demo_session')
      setUser(null)
      setProfile(null)
      return
    }
    await supabase.auth.signOut()
  }

  async function changePassword(currentPassword, newPassword) {
    if (DEMO_MODE) {
      throw new Error('DEMO_MODE: Password change is disabled in demo/preview mode.')
    }
    // Backward-compatible signature guard: require explicit currentPassword + newPassword
    if (typeof newPassword !== 'string') {
      throw new Error('Current password verification is required to change your password.')
    }
    if (!currentPassword) {
      throw new Error('Please enter your current password.')
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      throw new Error(`New password must be at least ${MIN_PASSWORD_LENGTH} characters.`)
    }
    if (currentPassword === newPassword) {
      throw new Error('New password must be different from your current password.')
    }
    if (!user?.email) {
      throw new Error('Active user session required.')
    }

    // Re-authenticate with current password first (OWASP ASVS V2.1.9)
    const { error: verifyErr } = await supabase.auth.signInWithPassword({
      email: user.email,
      password: currentPassword,
    })
    if (verifyErr) {
      throw new Error('Current password is incorrect.')
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword })
    if (error) throw new Error(error.message || 'Failed to update password.')
  }

  return (
    <AuthContext.Provider value={{ user, profile, loading, signIn, signOut, changePassword }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
