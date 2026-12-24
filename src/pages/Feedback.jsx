import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import PageHead from '../components/PageHead';
import { fmtStamp } from '../calendar/lib';

export default function Feedback() {
  const { isAdmin } = useAuth();
  const [body, setBody] = useState('');
  const [rows, setRows] = useState([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('feedback')
      .select('id,body,created_at,who:profile_id(full_name)').order('created_at', { ascending: false }).limit(100);
    if (error) return setMsg(friendly(error));
    setRows(data || []);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function send(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const { error } = await supabase.from('feedback').insert({ body: body.trim() });
    setBusy(false);
    if (error) return setMsg(friendly(error));
    setBody(''); setMsg('Thank you. Your feedback was sent.'); load();
  }

  return (
    <section className="stack-lg">
      <PageHead title="Feedback" />
      <form className="stack" onSubmit={send}>
        <label>What should we know? The HOD and assistant HOD see this with your name.
          <textarea rows={5} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} /></label>
        <button className="btn" disabled={busy || body.trim().length < 3}>{busy ? 'Sending...' : 'Send feedback'}</button>
      </form>
      {msg && <p className="msg" role="status">{msg}</p>}
      {rows.length > 0 && <p className="label">{isAdmin ? 'Received' : 'Your feedback'}</p>}
      {rows.map((r) => (
        <article className="card stack" key={r.id}>
          <p className="body">{r.body}</p>
          <p className="hint">{isAdmin ? `${r.who?.full_name || 'Member'} · ` : ''}{fmtStamp(r.created_at)}</p>
        </article>
      ))}
    </section>
  );
}
