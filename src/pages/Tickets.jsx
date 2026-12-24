import { useEffect, useState, useCallback, useMemo } from 'react';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import PageHead from '../components/PageHead';
import Sheet from '../components/Sheet';
import { IconPlus, IconChevron } from '../components/icons';

const STATUS = { open: 'Open', in_progress: 'In progress', resolved: 'Resolved' };
const stamp = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export default function Tickets() {
  const { isAdmin, profile } = useAuth();
  const [people, setPeople] = useState([]);
  useEffect(() => { if (isAdmin) supabase.from('profiles').select('id,full_name').eq('status', 'active').order('full_name').then(({ data }) => setPeople(data || [])); }, [isAdmin]);
  const [rows, setRows] = useState(null);
  const [tab, setTab] = useState('open');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(null);
  const [sel, setSel] = useState(null);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('tickets')
      .select('id,kind,title,body,status,admin_note,created_at,resolved_at,assigned_to,item:item_id(name),who:created_by(full_name),assignee:assigned_to(full_name)')
      .order('created_at', { ascending: false }).limit(200);
    if (error) return setMsg(friendly(error));
    setMsg(''); setRows(data || []);
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => (rows || []).filter((r) => (tab === 'open' ? r.status !== 'resolved' : r.status === 'resolved')), [rows, tab]);
  const openCount = (rows || []).filter((r) => r.status !== 'resolved').length;

  async function create(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const { error } = await supabase.rpc('create_ticket', { p_kind: 'general', p_title: form.title.trim(), p_body: form.body.trim() || null, p_item: null });
    setBusy(false);
    if (error) return setMsg(friendly(error));
    setForm(null); setTab('open'); load();
  }
  async function setStatus(status) {
    setBusy(true); setMsg('');
    const { error } = await supabase.rpc('set_ticket_status', { p_id: sel.id, p_status: status, p_note: note.trim() || null });
    setBusy(false);
    if (error) return setMsg(friendly(error));
    setSel(null); load();
  }
  async function assign(id) {
    setBusy(true); setMsg('');
    const { error } = await supabase.rpc('assign_ticket', { p_id: sel.id, p_profile: id || null });
    setBusy(false);
    if (error) return setMsg(friendly(error));
    setSel({ ...sel, assigned_to: id || null }); load();
  }
  const mine = sel && (isAdmin || sel.assigned_to === profile.id);
  const badge = (t) => <span className={t.status === 'resolved' ? 'badge soft' : t.status === 'in_progress' ? 'badge' : 'badge warn'}>{STATUS[t.status]}</span>;

  return (
    <section className="stack-lg">
      <PageHead title="Tickets" />
      <p className="hint">{isAdmin ? 'Problems and requests from the team.' : 'Report a problem or ask for a change. The HOD is told straight away.'}</p>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'open'} className={tab === 'open' ? 'tab on' : 'tab'} onClick={() => setTab('open')}>Open{openCount ? ` · ${openCount}` : ''}</button>
        <button role="tab" aria-selected={tab === 'done'} className={tab === 'done' ? 'tab on' : 'tab'} onClick={() => setTab('done')}>Resolved</button>
      </div>
      {msg && !form && !sel && <p className="msg" role="alert">{msg}</p>}
      {rows === null && !msg && <div className="skeleton" />}
      {rows && shown.length === 0 && <p className="empty">{tab === 'open' ? 'No open tickets.' : 'Nothing resolved yet.'}</p>}
      {shown.length > 0 && (
        <div className="group">
          {shown.map((t) => (
            <button key={t.id} className="item pad" onClick={() => { setMsg(''); setNote(t.admin_note || ''); setSel(t); }}>
              <span className="item-main">
                <strong>{t.title}</strong>
                <span className="hint">{[t.kind === 'gear' ? `Gear${t.item?.name ? `: ${t.item.name}` : ''}` : null, isAdmin ? t.who?.full_name : null, t.assigned_to === profile.id ? 'Assigned to you' : t.assignee?.full_name ? `With ${t.assignee.full_name}` : null, stamp(t.created_at)].filter(Boolean).join(' · ')}</span>
              </span>
              {badge(t)}<IconChevron />
            </button>
          ))}
        </div>
      )}
      <button className="fab" aria-label="New ticket" onClick={() => { setMsg(''); setForm({ title: '', body: '' }); }}><IconPlus /></button>

      <Sheet open={!!form} onClose={() => setForm(null)} title="New ticket"
        footer={<button className="btn" form="ticket-form" disabled={busy || form?.title.trim().length < 3}>{busy ? 'Sending...' : 'Send ticket'}</button>}>
        {form && (
          <form id="ticket-form" className="stack" onSubmit={create}>
            <label>What is it about?<input value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Request a change to the roster" /></label>
            <label>Details (optional)<textarea rows={4} maxLength={1000} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></label>
            {msg && <p className="msg" role="alert">{msg}</p>}
          </form>
        )}
      </Sheet>

      <Sheet open={!!sel} onClose={() => setSel(null)} title={sel?.title || ''}
        footer={mine && (
          <div className="row-actions">
            {sel.status !== 'in_progress' && sel.status !== 'resolved' && <button className="btn ghost" disabled={busy} onClick={() => setStatus('in_progress')}>Start</button>}
            {sel.status !== 'resolved' ? <button className="btn" disabled={busy} onClick={() => setStatus('resolved')}>Mark resolved</button> : <button className="btn ghost" disabled={busy} onClick={() => setStatus('open')}>Reopen</button>}
          </div>
        )}>
        {sel && (
          <div className="stack">
            <div className="chips" style={{ marginTop: 0 }}>{badge(sel)}{sel.kind === 'gear' && <span className="chip">Gear{sel.item?.name ? `: ${sel.item.name}` : ''}</span>}</div>
            <p className="hint">{isAdmin && sel.who?.full_name ? `From ${sel.who.full_name} · ` : ''}Sent {stamp(sel.created_at)}{sel.resolved_at ? ` · resolved ${stamp(sel.resolved_at)}` : ''}</p>
            {sel.body && <p style={{ whiteSpace: 'pre-wrap' }}>{sel.body}</p>}
            {!mine && sel.admin_note && <div className="group plain"><div className="item"><span className="item-main"><span className="hint">Reply</span><strong>{sel.admin_note}</strong></span></div></div>}
            {isAdmin && sel.kind === 'gear' && <label>Assigned to
              <select value={sel.assigned_to || ''} disabled={busy} onChange={(e) => assign(e.target.value)}>
                <option value="">Nobody</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select></label>}
            {mine && <label>Reply or note (optional)<textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>}
            {msg && <p className="msg" role="alert">{msg}</p>}
          </div>
        )}
      </Sheet>
    </section>
  );
}
