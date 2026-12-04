import { createClient } from '@supabase/supabase-js';

export const APP_ENV = import.meta.env.VITE_APP_ENV || 'staging';

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  { auth: { persistSession: true, autoRefreshToken: true } }
);
