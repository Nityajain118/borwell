import React, { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

const AuthContext = createContext({})

// Demo mode: set to true to bypass Supabase login for local preview
const DEMO_MODE = false
const DEMO_USER = { id: 'demo-user', email: 'admin@borwell.com' }
const DEMO_PROFILE = { id: 'demo-user', full_name: 'Admin User', role: 'admin', email: 'admin@borwell.com' }

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (DEMO_MODE) {
      // Check if demo session exists in localStorage
      const demoSession = localStorage.getItem('borwell_demo_session')
      if (demoSession) {
        setUser(DEMO_USER)
        setProfile(DEMO_PROFILE)
      }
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

  async function fetchProfile(userId, email) {
    try {
      const { data } = await supabase.from('user_profiles').select('*').eq('id', userId).maybeSingle()
      if (data) {
        setProfile(data)
      } else {
        const fallback = {
          id: userId,
          full_name: email ? email.split('@')[0] : 'Admin User',
          role: 'admin',
          is_active: true
        }
        try {
          await supabase.from('user_profiles').insert([fallback])
        } catch (_) {}
        setProfile(fallback)
      }
    } catch (e) {
      console.error('Profile fetch error', e)
      setProfile({ id: userId, full_name: 'Admin User', role: 'admin' })
    } finally {
      setLoading(false)
    }
  }

  async function signIn(email, password) {
    if (DEMO_MODE) {
      // Demo login — accept any credentials or use demo defaults
      if (email === 'admin@borwell.com' && password === 'demo1234') {
        localStorage.setItem('borwell_demo_session', 'true')
        setUser(DEMO_USER)
        setProfile(DEMO_PROFILE)
        return
      }
      throw new Error('Demo mode: use email admin@borwell.com and password demo1234')
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw error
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

  async function changePassword(newPassword) {
    if (DEMO_MODE) {
      // In demo mode, simulate success but explain it's not real
      throw new Error('DEMO_MODE: Password change is disabled in demo/preview mode. Connect your Supabase project to enable this feature.')
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword })
    if (error) throw error
  }

  return (
    <AuthContext.Provider value={{ user, profile, loading, signIn, signOut, changePassword }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
