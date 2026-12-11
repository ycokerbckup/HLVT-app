import { useEffect, useState } from 'react';
import { supabase } from '../supabase';

// Dues are switched on by the HOD with: update public.dues_settings set enabled = true;
// Until then every dues entry point shows the "coming soon" screen. Cached so each screen does not refetch.
let cached = null;
let inflight = null;
export function useDuesEnabled() {
  const [v, setV] = useState(cached);
  useEffect(() => {
    if (cached !== null) return;
    inflight = inflight || supabase.rpc('dues_enabled').then(({ data }) => { cached = data === true; return cached; });
    inflight.then(setV);
  }, []);
  return { ready: v !== null, enabled: v === true };
}
