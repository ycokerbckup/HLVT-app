import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../supabase';
import { friendly } from '../errors';

// /chat/dm/:pid finds or creates the 1-to-1 conversation, then opens it.
export default function DmOpen() {
  const { pid } = useParams();
  const nav = useNavigate();
  const [msg, setMsg] = useState('');
  useEffect(() => {
    supabase.rpc('open_dm', { p_other: pid }).then(({ data, error }) => (error ? setMsg(friendly(error)) : nav(`/chat/${data}`, { replace: true })));
  }, [pid, nav]);
  return msg ? <p className="msg" role="alert">{msg}</p> : <div className="center"><div className="spinner" role="status" aria-label="Opening" /></div>;
}
