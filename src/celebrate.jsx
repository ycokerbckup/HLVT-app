import { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from './supabase';

// Who is celebrating today (birthday, membership milestone, joined the team). Their avatar becomes a confetti emoji everywhere.
const Ctx = createContext({});
export function CelebrationProvider({ children }) {
  const [map, setMap] = useState({});
  useEffect(() => {
    let live = true;
    const load = () => supabase.rpc('celebrations_today').then(({ data }) => { if (live && Array.isArray(data)) setMap(Object.fromEntries(data.map((x) => [x.profile_id, x.kind]))); });
    load();
    const t = setInterval(load, 30 * 60e3);
    return () => { live = false; clearInterval(t); };
  }, []);
  return <Ctx.Provider value={map}>{children}</Ctx.Provider>;
}
export const useCelebrating = (id) => useContext(Ctx)[id] || null;
