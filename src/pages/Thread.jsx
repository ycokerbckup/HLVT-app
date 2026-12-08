import { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { AvatarFace } from '../components/Avatar';
import { useNavigate, useMatch } from 'react-router-dom';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import Sheet from '../components/Sheet';
import { IconBack, IconSend, IconTrash, IconEdit } from '../components/icons';

const PAGE = 40;
const dayKey = (iso) => new Date(iso).toDateString();
const dayLabel = (iso) => {
  const d = new Date(iso);
  const t = new Date();
  const y = new Date(Date.now() - 86400e3);
  if (d.toDateString() === t.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
};
const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();

export default function Thread() {
  const id = useMatch('/chat/:id')?.params.id;
  const nav = useNavigate();
  const { profile, isAdmin } = useAuth();
  const [channel, setChannel] = useState(null);
  const [pics, setPics] = useState({});
  const [names, setNames] = useState({});
  const [rows, setRows] = useState([]);
  const [more, setMore] = useState(false);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(null);
  const [pick, setPick] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const scroller = useRef(null);
  const stick = useRef(true);
  const box = useRef(null);

  const markRead = useCallback(async () => {
    await supabase.rpc('mark_channel_read', { p_channel: id });
  }, [id]);

  useEffect(() => {
    let live = true;
    (async () => {
      const [c, p, m] = await Promise.all([
        supabase.from('channels').select('id,name,kind').eq('id', id).maybeSingle(),
        supabase.from('profiles').select('id,full_name,avatar_path').eq('status', 'active'),
        supabase.from('messages').select('id,sender_id,body,created_at,edited_at,deleted_at').eq('channel_id', id).order('created_at', { ascending: false }).limit(PAGE),
      ]);
      if (!live) return;
      if (c.error || m.error) return setMsg(friendly(c.error || m.error));
      if (!c.data) return nav('/chat', { replace: true });
      setChannel(c.data);
      setNames(Object.fromEntries((p.data || []).map((x) => [x.id, x.full_name]))); setPics(Object.fromEntries((p.data || []).map((x) => [x.id, x.avatar_path])));
      if (c.data.kind === 'dm') { const o = (await supabase.rpc('my_dms')).data?.find((d) => d.channel_id === id); setChannel({ ...c.data, name: o?.other_name || 'Direct message' }); }
      setRows([...(m.data || [])].reverse());
      setMore((m.data || []).length === PAGE);
      markRead();
    })();
    const sub = supabase.channel(`thread-${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `channel_id=eq.${id}` }, (e) => {
        setRows((r) => (r.some((x) => x.id === e.new.id) ? r : [...r, e.new]));
        markRead();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: `channel_id=eq.${id}` }, (e) => {
        setRows((r) => r.map((x) => (x.id === e.new.id ? { ...x, ...e.new } : x)));
      })
      .subscribe();
    return () => { live = false; supabase.removeChannel(sub); };
  }, [id, nav, markRead]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [rows]);

  function onScroll() {
    const el = scroller.current;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  }
  async function older() {
    const first = rows[0];
    if (!first) return;
    const { data, error } = await supabase.from('messages').select('id,sender_id,body,created_at,edited_at,deleted_at').eq('channel_id', id).lt('created_at', first.created_at).order('created_at', { ascending: false }).limit(PAGE);
    if (error) return setMsg(friendly(error));
    stick.current = false;
    setRows((r) => [...[...(data || [])].reverse(), ...r]);
    setMore((data || []).length === PAGE);
  }
  async function send(e) {
    e?.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setMsg('');
    const q = editing
      ? supabase.from('messages').update({ body }).eq('id', editing.id).select('id,sender_id,body,created_at,edited_at,deleted_at').single()
      : supabase.from('messages').insert({ channel_id: id, body }).select('id,sender_id,body,created_at,edited_at,deleted_at').single();
    const { data, error } = await q;
    setBusy(false);
    if (error) return setMsg(friendly(error));
    stick.current = true;
    setRows((r) => (editing ? r.map((x) => (x.id === data.id ? data : x)) : r.some((x) => x.id === data.id) ? r : [...r, data]));
    setText('');
    setEditing(null);
    if (box.current) box.current.style.height = 'auto';
  }
  async function remove(m) {
    const { error } = await supabase.from('messages').update({ deleted_at: new Date().toISOString() }).eq('id', m.id);
    setPick(null);
    if (error) return setMsg(friendly(error));
    setRows((r) => r.map((x) => (x.id === m.id ? { ...x, body: '[removed]', deleted_at: new Date().toISOString() } : x)));
  }
  async function dropChannel() {
    if (!window.confirm(`Delete the group "${channel.name}" and all its messages?`)) return;
    const { error } = await supabase.from('channels').delete().eq('id', id);
    if (error) return setMsg(friendly(error));
    nav('/chat', { replace: true });
  }
  function grow(e) {
    setText(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 132)}px`;
  }
  function onKey(e) {
    if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(min-width: 640px)').matches) send(e);
  }

  let lastDay = '';
  return (
    <div className="thread">
      <header className="thread-head">
        <button className="icon-btn" aria-label="Back to chat" onClick={async () => { await markRead(); nav('/chat'); }}><IconBack /></button>
        <div className="grow">
          <h1>{channel ? `${channel.kind === 'custom' || channel.kind === 'dm' ? '' : '# '}${channel.name}` : ' '}</h1>
          <p className="hint">{channel?.kind === 'department' ? 'Everyone in the department' : channel?.kind === 'team' ? 'Team members and admins' : channel?.kind === 'dm' ? 'Direct message' : channel ? 'Invited members and admins' : ''}</p>
        </div>
        {isAdmin && channel?.kind === 'custom' && <button className="icon-btn danger" aria-label="Delete group" onClick={dropChannel}><IconTrash /></button>}
      </header>

      <div className="thread-body" ref={scroller} onScroll={onScroll}>
        {more && <button className="link-btn center-btn" onClick={older}>Load earlier messages</button>}
        {rows.length === 0 && channel && <p className="empty">No messages yet. Say hello.</p>}
        {rows.map((m, i) => {
          const mine = m.sender_id === profile.id;
          const prev = rows[i - 1];
          const newDay = dayKey(m.created_at) !== lastDay;
          lastDay = dayKey(m.created_at);
          const joined = prev && prev.sender_id === m.sender_id && !newDay && new Date(m.created_at) - new Date(prev.created_at) < 5 * 60e3;
          const canAct = !m.deleted_at && (mine || isAdmin);
          return (
            <div key={m.id}>
              {newDay && <p className="day-chip">{dayLabel(m.created_at)}</p>}
              <div className={`msg-row ${mine ? 'mine' : ''} ${joined ? 'joined' : ''}`}>
                {!mine && !joined && <p className="who"><span className="mini"><AvatarFace id={m.sender_id} name={names[m.sender_id]} path={pics[m.sender_id]} /></span>{names[m.sender_id] || 'Member'}</p>}
                <button className={`bubble ${m.deleted_at ? 'gone' : ''}`} disabled={!canAct} onClick={() => setPick(m)} aria-label={canAct ? 'Message options' : undefined}>
                  <span className="text">{m.deleted_at ? 'Message removed' : m.body}</span>
                  <span className="when">{clock(m.created_at)}{m.edited_at && !m.deleted_at ? ' · edited' : ''}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {msg && <p className="msg thread-msg" role="alert">{msg}</p>}
      {editing && (
        <div className="editing"><span>Editing message</span><button className="link-btn" onClick={() => { setEditing(null); setText(''); if (box.current) box.current.style.height = 'auto'; }}>Cancel</button></div>
      )}
      <form className="composer" onSubmit={send}>
        <textarea ref={box} rows={1} value={text} onChange={grow} onKeyDown={onKey} placeholder="Message" aria-label="Message" maxLength={2000} />
        <button className="send" disabled={busy || !text.trim()} aria-label="Send"><IconSend /></button>
      </form>

      <Sheet open={!!pick} onClose={() => setPick(null)} title="Message">
        {pick && (
          <div className="stack">
            <p className="body">{pick.body}</p>
            <div className="row-actions">
              {pick.sender_id === profile.id && <button className="btn ghost" onClick={() => { setEditing(pick); setText(pick.body); setPick(null); setTimeout(() => box.current?.focus(), 50); }}><IconEdit />Edit</button>}
              <button className="btn ghost danger" onClick={() => remove(pick)}><IconTrash />Delete</button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
