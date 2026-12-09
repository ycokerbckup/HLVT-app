import { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { AvatarFace } from '../components/Avatar';
import { useNavigate, useMatch } from 'react-router-dom';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import Sheet from '../components/Sheet';
import { IconBack, IconSend, IconTrash, IconEdit, IconReply, IconPin, IconStar } from '../components/icons';

const PAGE = 40;
const COLS = 'id,sender_id,body,created_at,edited_at,deleted_at,reply_to,pinned_at,first_read_at,read_count';
const EMOJI = ['👍', '❤️', '🙏', '😂', '🎉', '🔥'];
const EDIT_MS = 60e3, DELETE_MS = 5 * 60e3;
const within = (m, ms) => !m.first_read_at || Date.now() - new Date(m.first_read_at).getTime() <= ms;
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
  const [reacts, setReacts] = useState([]);
  const [saved, setSaved] = useState(() => new Set());
  const [reply, setReply] = useState(null);
  const [pinAt, setPinAt] = useState(0);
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
      const [c, p, m, rx, sv] = await Promise.all([
        supabase.from('channels').select('id,name,kind').eq('id', id).maybeSingle(),
        supabase.from('profiles').select('id,full_name,avatar_path').eq('status', 'active'),
        supabase.from('messages').select(COLS).eq('channel_id', id).order('created_at', { ascending: false }).limit(PAGE),
        supabase.from('message_reactions').select('message_id,profile_id,emoji').eq('channel_id', id),
        supabase.from('message_saves').select('message_id'),
      ]);
      if (!live) return;
      if (c.error || m.error) return setMsg(friendly(c.error || m.error));
      if (!c.data) return nav('/chat', { replace: true });
      setChannel(c.data);
      setNames(Object.fromEntries((p.data || []).map((x) => [x.id, x.full_name]))); setPics(Object.fromEntries((p.data || []).map((x) => [x.id, x.avatar_path])));
      if (c.data.kind === 'dm') { const o = (await supabase.rpc('my_dms')).data?.find((d) => d.channel_id === id); setChannel({ ...c.data, name: o?.other_name || 'Direct message' }); }
      setReacts(rx.data || []); setSaved(new Set((sv.data || []).map((x) => x.message_id)));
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
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, (e) => {
        const o = e.eventType === 'DELETE' ? e.old : e.new;
        if (o.channel_id && o.channel_id !== id) return;
        setReacts((r) => { const rest = r.filter((x) => !(x.message_id === o.message_id && x.profile_id === o.profile_id)); return e.eventType === 'DELETE' ? rest : [...rest, { message_id: o.message_id, profile_id: o.profile_id, emoji: o.emoji }]; });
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
    const { data, error } = await supabase.from('messages').select(COLS).eq('channel_id', id).lt('created_at', first.created_at).order('created_at', { ascending: false }).limit(PAGE);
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
      ? supabase.from('messages').update({ body }).eq('id', editing.id).select(COLS).single()
      : supabase.from('messages').insert({ channel_id: id, body, ...(reply ? { reply_to: reply.id } : {}) }).select(COLS).single();
    const { data, error } = await q;
    setBusy(false);
    if (error) return setMsg(friendly(error));
    stick.current = true;
    setRows((r) => (editing ? r.map((x) => (x.id === data.id ? data : x)) : r.some((x) => x.id === data.id) ? r : [...r, data]));
    setText('');
    setEditing(null);
    setReply(null);
    if (box.current) box.current.style.height = 'auto';
  }
  async function remove(m) {
    const { error } = await supabase.from('messages').update({ deleted_at: new Date().toISOString() }).eq('id', m.id);
    setPick(null);
    if (error) return setMsg(friendly(error));
    setRows((r) => r.map((x) => (x.id === m.id ? { ...x, body: '[removed]', deleted_at: new Date().toISOString() } : x)));
  }
  async function act(fn, args, after) {
    setPick(null); setMsg('');
    const { error } = await supabase.rpc(fn, args);
    if (error) return setMsg(friendly(error));
    after?.();
  }
  const react = (m, e) => act('react_message', { p_message: m.id, p_emoji: e }, () => setReacts((r) => {
    const mine = r.find((x) => x.message_id === m.id && x.profile_id === profile.id);
    const rest = r.filter((x) => !(x.message_id === m.id && x.profile_id === profile.id));
    return mine?.emoji === e ? rest : [...rest, { message_id: m.id, profile_id: profile.id, emoji: e }];
  }));
  const toggleSave = (m) => { const on = !saved.has(m.id); return act('save_message', { p_message: m.id, p_saved: on }, () => setSaved((s0) => { const n = new Set(s0); if (on) n.add(m.id); else n.delete(m.id); return n; })); };
  const togglePin = (m) => { const on = !m.pinned_at; return act('pin_message', { p_message: m.id, p_pinned: on }, () => setRows((r) => r.map((x) => (x.id === m.id ? { ...x, pinned_at: on ? new Date().toISOString() : null } : x)))); };
  const jump = (mid) => { const el = document.getElementById(`m-${mid}`); if (!el) return setMsg('That message is not loaded. Load earlier messages first.'); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); };
  const startSwipe = (e) => { const t = e.touches[0]; e.currentTarget._s = { x: t.clientX, y: t.clientY, dx: 0 }; };
  const moveSwipe = (e) => { const st = e.currentTarget._s; if (!st) return; const t = e.touches[0]; const dx = t.clientX - st.x; if (Math.abs(t.clientY - st.y) > Math.abs(dx)) return; st.dx = Math.max(0, Math.min(dx, 72)); e.currentTarget.style.transform = `translateX(${st.dx}px)`; };
  const endSwipe = (e, m) => { const st = e.currentTarget._s; e.currentTarget.style.transform = ''; if (st && st.dx > 56 && !m.deleted_at) { setReply(m); setTimeout(() => box.current?.focus(), 30); } e.currentTarget._s = null; };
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

  const pins = rows.filter((x) => x.pinned_at && !x.deleted_at).sort((a, b) => new Date(b.pinned_at) - new Date(a.pinned_at));
  const byMsg = (mid) => reacts.filter((x) => x.message_id === mid);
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

      {pins.length > 0 && (
        <button className="pinbar" onClick={() => { const i = pinAt % pins.length; setPinAt(i + 1); jump(pins[i].id); }}>
          <IconPin /><span className="pin-text"><strong>{pins.length} pinned</strong> {pins[pinAt % pins.length].body}</span>
        </button>
      )}
      <div className="thread-body" ref={scroller} onScroll={onScroll}>
        <p className="hint center">Chats clear after 48 hours. Save a message to keep it.</p>
        {more && <button className="link-btn center-btn" onClick={older}>Load earlier messages</button>}
        {rows.length === 0 && channel && <p className="empty">No messages yet. Say hello.</p>}
        {rows.map((m, i) => {
          const mine = m.sender_id === profile.id;
          const prev = rows[i - 1];
          const newDay = dayKey(m.created_at) !== lastDay;
          lastDay = dayKey(m.created_at);
          const joined = prev && prev.sender_id === m.sender_id && !newDay && new Date(m.created_at) - new Date(prev.created_at) < 5 * 60e3;
          const rs = byMsg(m.id);
          const orig = m.reply_to ? rows.find((x) => x.id === m.reply_to) : null;
          const read = mine && m.first_read_at;
          return (
            <div key={m.id} id={`m-${m.id}`} className="mrow">
              {newDay && <p className="day-chip">{dayLabel(m.created_at)}</p>}
              <div className={`msg-row ${mine ? 'mine' : ''} ${joined ? 'joined' : ''}`}>
                {!mine && !joined && <p className="who"><span className="mini"><AvatarFace id={m.sender_id} name={names[m.sender_id]} path={pics[m.sender_id]} /></span>{names[m.sender_id] || 'Member'}</p>}
                <div className="swipe" onTouchStart={startSwipe} onTouchMove={moveSwipe} onTouchEnd={(e) => endSwipe(e, m)} onTouchCancel={(e) => endSwipe(e, m)}>
                  <div className={`bubble ${m.deleted_at ? 'gone' : 'tappable'}`} role={m.deleted_at ? undefined : 'button'} tabIndex={m.deleted_at ? undefined : 0} onClick={m.deleted_at ? undefined : () => setPick(m)} onKeyDown={m.deleted_at ? undefined : (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPick(m); } }} aria-label={m.deleted_at ? undefined : 'Message options'}>
                    {m.reply_to && !m.deleted_at && (
                      <span className="quote" onClick={(e) => { e.stopPropagation(); jump(m.reply_to); }}>
                        <strong>{orig ? (orig.sender_id === profile.id ? 'You' : names[orig.sender_id] || 'Member') : 'Earlier message'}</strong>
                        <span>{orig ? (orig.deleted_at ? 'Message removed' : orig.body) : 'Not loaded'}</span>
                      </span>
                    )}
                    <span className="text">{m.deleted_at ? 'Message removed' : m.body}</span>
                    <span className="when">
                      {m.pinned_at && !m.deleted_at ? '📌 ' : ''}{saved.has(m.id) ? '★ ' : ''}{clock(m.created_at)}{m.edited_at && !m.deleted_at ? ' · edited' : ''}
                      {mine && !m.deleted_at && <span className={read ? 'rtick read' : 'rtick'} aria-label={read ? (channel?.kind === 'dm' || m.read_count < 2 ? 'Read' : `Read by ${m.read_count}`) : 'Sent'}>{read ? '✓✓' : '✓'}{read && channel?.kind !== 'dm' && m.read_count > 1 ? ` ${m.read_count}` : ''}</span>}
                    </span>
                  </div>
                </div>
                {rs.length > 0 && !m.deleted_at && <span className="reacts">{Object.entries(rs.reduce((o, x) => ({ ...o, [x.emoji]: (o[x.emoji] || 0) + 1 }), {})).map(([e, n]) => <span key={e} className={rs.some((x) => x.emoji === e && x.profile_id === profile.id) ? 'rchip mine' : 'rchip'}>{e}{n > 1 ? ` ${n}` : ''}</span>)}</span>}
              </div>
            </div>
          );
        })}
      </div>

      {msg && <p className="msg thread-msg" role="alert">{msg}</p>}
      {editing && (
        <div className="editing"><span>Editing message</span><button className="link-btn" onClick={() => { setEditing(null); setText(''); if (box.current) box.current.style.height = 'auto'; }}>Cancel</button></div>
      )}
      {reply && (
        <div className="editing"><span className="reply-line"><strong>Replying to {reply.sender_id === profile.id ? 'yourself' : names[reply.sender_id] || 'member'}</strong> {reply.body}</span><button className="link-btn" onClick={() => setReply(null)}>Cancel</button></div>
      )}
      <form className="composer" onSubmit={send}>
        <textarea ref={box} rows={1} value={text} onChange={grow} onKeyDown={onKey} placeholder="Message" aria-label="Message" maxLength={2000} />
        <button className="send" disabled={busy || !text.trim()} aria-label="Send"><IconSend /></button>
      </form>

      <Sheet open={!!pick} onClose={() => setPick(null)} title="Message">
        {pick && (() => {
          const mine = pick.sender_id === profile.id;
          const canEdit = mine && within(pick, EDIT_MS);
          const canDel = (mine && within(pick, DELETE_MS)) || (isAdmin && !mine);
          return (
            <div className="stack">
              <p className="body">{pick.body}</p>
              <div className="emoji-row">{EMOJI.map((e) => <button key={e} className="emoji" aria-label={`React ${e}`} onClick={() => react(pick, e)}>{e}</button>)}</div>
              <div className="group">
                <button className="item pad" onClick={() => { setReply(pick); setPick(null); setTimeout(() => box.current?.focus(), 50); }}><span className="item-main"><strong>Reply</strong></span><IconReply /></button>
                <button className="item pad" onClick={() => togglePin(pick)}><span className="item-main"><strong>{pick.pinned_at ? 'Unpin' : 'Pin'}</strong></span><IconPin /></button>
                <button className="item pad" onClick={() => toggleSave(pick)}><span className="item-main"><strong>{saved.has(pick.id) ? 'Remove from saved' : 'Save'}</strong><span className="hint">{saved.has(pick.id) ? 'It will clear after 48 hours' : 'Saved messages are kept past 48 hours'}</span></span><IconStar /></button>
                {canEdit && <button className="item pad" onClick={() => { setEditing(pick); setText(pick.body); setPick(null); setTimeout(() => box.current?.focus(), 50); }}><span className="item-main"><strong>Edit</strong></span><IconEdit /></button>}
                {canDel && <button className="item pad" onClick={() => remove(pick)}><span className="item-main"><strong style={{ color: 'var(--err)' }}>Delete</strong></span><IconTrash /></button>}
              </div>
              {mine && (!canEdit || !canDel) && <p className="hint">{!canEdit ? 'Editing closes 1 minute after a message is read.' : ''} {!canDel ? 'Deleting closes 5 minutes after it is read.' : ''}</p>}
            </div>
          );
        })()}
      </Sheet>
    </div>
  );
}
