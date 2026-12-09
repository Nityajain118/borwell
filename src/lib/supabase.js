import { createClient } from '@supabase/supabase-js'

const envUrl = import.meta.env.VITE_SUPABASE_URL
const envAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

// Guard against accidentally bundling a privileged Supabase service-role secret
if (
  import.meta.env.VITE_SUPABASE_SERVICE_ROLE_KEY ||
  (typeof envAnonKey === 'string' && envAnonKey.startsWith('sb_secret_'))
) {
  throw new Error(
    '[Security] Never place a Supabase service_role / sb_secret_ key in frontend VITE_* environment variables.'
  )
}

export const isSupabaseConfigured = Boolean(envUrl && envAnonKey)

if (!isSupabaseConfigured && typeof console !== 'undefined') {
  console.error(
    '[Config] Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Configure them in .env locally and in your hosting dashboard.'
  )
}

export const supabase = createClient(
  envUrl || 'https://placeholder-unconfigured.supabase.co',
  envAnonKey || 'unconfigured-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
)
