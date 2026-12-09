import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { supabase } from './supabase';
import { registerPush } from './native';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export const ADMIN_ROLES = ['hod', 'assistant_hod'];

export const ROLE_LABEL = {
  hod: 'HOD',
  assistant_hod: 'Assistant HOD',
  team_lead: 'Team Lead',
  member: 'Member',
  assimilation_member: 'Assimilation Member',
};

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async (uid) => {
    if (!uid) return setProfile(null);
    const { data } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
    setProfile(data || null);
  }, []);

  // Store apps only: send this phone's push token to the server once someone is signed in and approved.
  useEffect(() => {
    if (profile?.status === 'active') registerPush((token, platform) => supabase.rpc('register_device', { p_token: token, p_platform: platform })).catch(() => {});
  }, [profile?.status]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      loadProfile(data.session?.user.id).finally(() => setLoading(false));
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      loadProfile(s?.user.id);
    });
    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  const value = {
    session,
    profile,
    loading,
    isAdmin: !!profile && profile.status === 'active' && ADMIN_ROLES.includes(profile.role),
    isHod: !!profile && profile.status === 'active' && profile.role === 'hod',
    refresh: () => loadProfile(session?.user.id),
    signOut: () => supabase.auth.signOut(),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
