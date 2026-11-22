import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://hklvbxopdaqbagjnumqj.supabase.co'
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_Zaanh_HtzhD1L5cyzJupcw_r2Ce3xmW'

export const supabase = createClient(supabaseUrl, supabaseAnonKey)

