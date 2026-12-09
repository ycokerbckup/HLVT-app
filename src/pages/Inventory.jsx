import { useEffect, useState, useCallback, useMemo } from 'react';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import PageHead from '../components/PageHead';
import Sheet from '../components/Sheet';
import { IconPlus, IconEdit, IconTrash, IconChevron } from '../components/icons';
import { toInput } from '../calendar/lib';

const fmtStamp = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

const CATS = { camera: 'Cameras', lens: 'Lenses', audio: 'Audio', lighting: 'Lighting', support: 'Support', power: 'Power', storage: 'Storage', other: 'Other' };
const COND = { good: 'Good', fair: 'Fair', needs_repair: 'Needs repair', retired: 'Retired' };
const RET = { good: 'Good', fair: 'Some wear', needs_repair: 'Needs repair' };
const TABS = [['all', 'All'], ['free', 'Available'], ['mine', 'Mine']];

const blank = { name: '', category: 'camera', asset_tag: '', serial_number: '', condition: 'good', notes: '', bulk: '' };

export default function Inventory() {
  const { profile, isAdmin } = useAuth();
  const isLead = isAdmin || profile?.role === 'team_lead';
  const [items, setItems] = useState(null);
  const [open, setOpen] = useState({});
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState(null);
  const [history, setHistory] = useState([]);
  const [mode, setMode] = useState(null); // 'out' | 'in'
  const [out, setOut] = useState({ event: '', due: '', note: '', who: '' });
  const [back, setBack] = useState({ condition: 'good', note: '' });
  const [events, setEvents] = useState([]);
  const [people, setPeople] = useState([]);
  const [form, setForm] = useState(null);
  const [tk, setTk] = useState({ title: '', body: '' });
  const [sent, setSent] = useState('');

  const load = useCallback(async () => {
    const [i, c] = await Promise.all([
      supabase.from('inventory_items').select('*').order('name'),
      supabase.from('inventory_checkouts').select('id,item_id,profile_id,event_id,due_at,checked_out_at,note,holder:profile_id(full_name)').is('returned_at', null),
    ]);
    if (i.error || c.error) return setMsg(friendly(i.error || c.error));
    setMsg('');
    const byItem = Object.fromEntries((c.data || []).map((x) => [x.item_id, x]));
    setItems((i.data || []).map((it) => ({ ...it, out: byItem[it.id] || null })));
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (items || []).filter((it) => {
      if (tab === 'free' && (it.out || !['good', 'fair'].includes(it.condition))) return false;
      if (tab === 'mine' && it.out?.profile_id !== profile?.id) return false;
      if (!s) return true;
      return [it.name, it.asset_tag, it.serial_number].some((v) => v && v.toLowerCase().includes(s));
    });
  }, [items, tab, q, profile]);

  async function openItem(it) {
    setSel(it); setMode(null); setMsg('');
    setOut({ event: '', due: '', note: '', who: '' });
    setBack({ condition: 'good', note: '' });
    const { data } = await supabase.from('inventory_checkouts')
      .select('id,checked_out_at,returned_at,return_condition,holder:profile_id(full_name),event:event_id(title)')
      .eq('item_id', it.id).order('checked_out_at', { ascending: false }).limit(8);
    setHistory(data || []);
  }
  async function startOut() {
    setMode('out');
    const [e, p] = await Promise.all([
      supabase.from('events').select('id,title,starts_at').gte('starts_at', new Date(Date.now() - 864e5).toISOString()).order('starts_at').limit(20),
      isLead ? supabase.from('profiles').select('id,full_name').eq('status', 'active').order('full_name') : Promise.resolve({ data: [] }),
    ]);
    setEvents(e.data || []);
    setPeople(p.data || []);
  }
  async function run(fn) {
    setBusy(true); setMsg('');
    const { error } = await fn();
    setBusy(false);
    if (error) return setMsg(friendly(error));
    setSel(null); setMode(null); load();
  }
  const doOut = (e) => { e.preventDefault(); return run(() => supabase.rpc('checkout_item', {
    p_item: sel.id, p_event: out.event || null, p_due: out.due ? new Date(out.due).toISOString() : null, p_note: out.note.trim() || null, p_for: out.who || null })); };
  const doBack = (e) => { e.preventDefault(); return run(() => supabase.rpc('return_item', { p_checkout: sel.out.id, p_condition: back.condition, p_note: back.note.trim() || null })); };

  const doTicket = (e) => { e.preventDefault(); return run(async () => {
    const r = await supabase.rpc('create_ticket', { p_kind: 'gear', p_title: tk.title.trim(), p_body: tk.body.trim() || null, p_item: sel.id });
    if (!r.error) { setSent('Ticket sent. The HOD has been told.'); setTimeout(() => setSent(''), 5000); }
    return r;
  }); };

  async function save(e) {
    e.preventDefault();
    const f = form;
    if (f.id) {
      return run(() => supabase.from('inventory_items').update({ name: f.name.trim(), category: f.category, asset_tag: f.asset_tag.trim() || null, serial_number: f.serial_number.trim() || null, condition: f.condition, notes: f.notes.trim() || null }).eq('id', f.id)).then(() => setForm(null));
    }
    const names = f.bulk.trim() ? f.bulk.split('\n').map((x) => x.trim()).filter(Boolean) : [f.name.trim()];
    const rows = names.map((name) => ({ name, category: f.category, condition: f.condition, ...(names.length === 1 ? { asset_tag: f.asset_tag.trim() || null, serial_number: f.serial_number.trim() || null, notes: f.notes.trim() || null } : {}) }));
    setBusy(true); setMsg('');
    const { error } = await supabase.from('inventory_items').insert(rows);
    setBusy(false);
    if (error) return setMsg(friendly(error));
    setForm(null); load();
  }
  async function remove(it) {
    if (!window.confirm(`Delete ${it.name}? Its checkout history goes with it.`)) return;
    setBusy(true);
    const { error } = await supabase.from('inventory_items').delete().eq('id', it.id);
    setBusy(false);
    if (error) return setMsg(friendly(error));
    setSel(null); load();
  }

  const status = (it) => {
    if (it.out) {
      const late = it.out.due_at && new Date(it.out.due_at) < new Date();
      return <><span className={late ? 'badge warn' : 'badge soft'}>{late ? 'Overdue' : 'Out'}</span></>;
    }
    if (it.condition === 'needs_repair') return <span className="badge warn">Repair</span>;
    if (it.condition === 'retired') return <span className="badge soft">Retired</span>;
    return null;
  };
  const sub = (it) => it.out
    ? `${it.out.profile_id === profile?.id ? 'You' : it.out.holder?.full_name || 'Someone'}${it.out.due_at ? ` · due ${fmtStamp(it.out.due_at)}` : ''}`
    : [it.asset_tag, it.condition === 'fair' ? 'Some wear' : ''].filter(Boolean).join(' · ') || 'Available';

  const mineOrLead = sel?.out && (sel.out.profile_id === profile?.id || isLead);
  const canOut = sel && !sel.out && ['good', 'fair'].includes(sel.condition);

  return (
    <section className="stack-lg">
      <PageHead title="Gear" />
      <div className="stack">
        <div className="tabs" role="tablist">
          {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'tab on' : 'tab'} onClick={() => setTab(k)}>{l}</button>)}
        </div>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, tag or serial" aria-label="Search gear" />
      </div>
      {sent && <p className="msg ok" role="status">{sent}</p>}
      {msg && !sel && !form && <p className="msg" role="alert">{msg}</p>}
      {items === null && <div className="skeleton" />}
      {items && shown.length === 0 && <p className="empty">{items.length === 0 ? (isAdmin ? 'No gear listed yet. Tap + to add some.' : 'No gear has been listed yet.') : 'Nothing matches.'}</p>}
      {Object.entries(CATS).map(([cat, label]) => {
        const list = shown.filter((it) => it.category === cat);
        if (!list.length) return null;
        const collapsed = open[cat] === false;
        return (
          <div className="stack" key={cat}>
            <button className="section-title link-btn" style={{ justifyContent: 'space-between', width: '100%', textDecoration: 'none' }} aria-expanded={!collapsed} onClick={() => setOpen({ ...open, [cat]: collapsed })}>
              <span className="label">{label} · {list.length}</span><IconChevron dir={collapsed ? 'right' : 'down'} />
            </button>
            {!collapsed && (
              <div className="group">
                {list.map((it) => (
                  <button className="item pad" key={it.id} onClick={() => openItem(it)}>
                    <span className="item-main"><strong>{it.name}</strong><span className="hint">{sub(it)}</span></span>
                    {status(it)}<IconChevron />
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {isAdmin && <button className="fab" aria-label="Add gear" onClick={() => { setMsg(''); setForm({ ...blank }); }}><IconPlus /></button>}

      <Sheet open={!!sel} onClose={() => setSel(null)} title={sel?.name || ''}
        actions={isAdmin && sel && (<>
          <button className="icon-btn" aria-label="Edit item" onClick={() => { setMsg(''); setForm({ ...blank, ...sel, asset_tag: sel.asset_tag || '', serial_number: sel.serial_number || '', notes: sel.notes || '' }); setSel(null); }}><IconEdit /></button>
          <button className="icon-btn" aria-label="Delete item" onClick={() => remove(sel)}><IconTrash /></button>
        </>)}
        footer={sel && !mode && (canOut
          ? <button className="btn" onClick={startOut}>Check out</button>
          : mineOrLead ? <button className="btn" onClick={() => setMode('in')}>Return</button> : null)}>
        {sel && !mode && (
          <div className="stack">
            <div className="group plain">
              <div className="item"><span className="item-main"><span className="hint">Category</span><strong>{CATS[sel.category]}</strong></span></div>
              <div className="item"><span className="item-main"><span className="hint">Condition</span><strong>{COND[sel.condition]}</strong></span></div>
              {sel.asset_tag && <div className="item"><span className="item-main"><span className="hint">Asset tag</span><strong>{sel.asset_tag}</strong></span></div>}
              {sel.serial_number && <div className="item"><span className="item-main"><span className="hint">Serial</span><strong>{sel.serial_number}</strong></span></div>}
              {sel.out && <div className="item"><span className="item-main"><span className="hint">With</span><strong>{sel.out.profile_id === profile?.id ? 'You' : sel.out.holder?.full_name}</strong>{sel.out.due_at && <span className="hint">Due {fmtStamp(sel.out.due_at)}</span>}</span></div>}
            </div>
            {sel.notes && <p className="hint">{sel.notes}</p>}
            {history.length > 0 && (<>
              <p className="label">Recent use</p>
              <div className="group plain">
                {history.map((h) => (
                  <div className="item" key={h.id}><span className="item-main">
                    <strong>{h.holder?.full_name || 'Unknown'}{h.event?.title ? ` · ${h.event.title}` : ''}</strong>
                    <span className="hint">{fmtStamp(h.checked_out_at)}{h.returned_at ? ` → returned${h.return_condition && h.return_condition !== 'good' ? `, ${RET[h.return_condition].toLowerCase()}` : ''}` : ' → still out'}</span>
                  </span></div>
                ))}
              </div>
            </>)}
            <button type="button" className="btn ghost" onClick={() => { setMsg(''); setTk({ title: '', body: '' }); setMode('ticket'); }}>Report a problem with this item</button>
            {msg && <p className="msg" role="alert">{msg}</p>}
          </div>
        )}
        {sel && mode === 'ticket' && (
          <form id="gear-ticket" className="stack" onSubmit={doTicket}>
            <p className="hint">Tell the HOD what is wrong with {sel.name}. This sends a ticket they will see on their dashboard.</p>
            <label>What is wrong?<input value={tk.title} maxLength={120} onChange={(e) => setTk({ ...tk, title: e.target.value })} placeholder="e.g. Lens will not focus" /></label>
            <label>Details (optional)<textarea rows={3} maxLength={1000} value={tk.body} onChange={(e) => setTk({ ...tk, body: e.target.value })} /></label>
            {msg && <p className="msg" role="alert">{msg}</p>}
            <div className="row-actions"><button className="btn" disabled={busy || tk.title.trim().length < 3}>{busy ? 'Sending...' : 'Send ticket'}</button><button type="button" className="btn ghost" onClick={() => setMode(null)}>Back</button></div>
          </form>
        )}
        {sel && mode === 'out' && (
          <form id="gear-out" className="stack" onSubmit={doOut}>
            {isLead && (
              <label>Who is taking it
                <select value={out.who} onChange={(e) => setOut({ ...out, who: e.target.value })}>
                  <option value="">Me</option>
                  {people.filter((p) => p.id !== profile?.id).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                </select>
              </label>
            )}
            <label>For which event (optional)
              <select value={out.event} onChange={(e) => setOut({ ...out, event: e.target.value })}>
                <option value="">None</option>
                {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title} · {fmtStamp(ev.starts_at)}</option>)}
              </select>
            </label>
            <label>Bring back by (optional)<input type="datetime-local" value={out.due} min={toInput(new Date().toISOString())} onChange={(e) => setOut({ ...out, due: e.target.value })} /></label>
            <label>Note (optional)<input value={out.note} maxLength={200} onChange={(e) => setOut({ ...out, note: e.target.value })} /></label>
            {msg && <p className="msg" role="alert">{msg}</p>}
            <div className="row-actions"><button className="btn" disabled={busy}>{busy ? 'Saving...' : 'Confirm check out'}</button><button type="button" className="btn ghost" onClick={() => setMode(null)}>Back</button></div>
          </form>
        )}
        {sel && mode === 'in' && (
          <form id="gear-in" className="stack" onSubmit={doBack}>
            <p className="label">Condition it came back in</p>
            <div className="tabs">
              {Object.entries(RET).map(([k, l]) => <button type="button" key={k} className={back.condition === k ? 'tab on' : 'tab'} onClick={() => setBack({ ...back, condition: k })}>{l}</button>)}
            </div>
            {back.condition === 'needs_repair' && <p className="hint">The item will be taken out of circulation and the HOD told.</p>}
            <label>Note (optional)<input value={back.note} maxLength={200} onChange={(e) => setBack({ ...back, note: e.target.value })} placeholder="What went wrong, if anything" /></label>
            {msg && <p className="msg" role="alert">{msg}</p>}
            <div className="row-actions"><button className="btn" disabled={busy}>{busy ? 'Saving...' : 'Confirm return'}</button><button type="button" className="btn ghost" onClick={() => setMode(null)}>Back</button></div>
          </form>
        )}
      </Sheet>

      <Sheet open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Edit gear' : 'Add gear'}
        footer={<button className="btn" form="gear-form" disabled={busy || !(form?.name.trim() || form?.bulk.trim())}>{busy ? 'Saving...' : 'Save'}</button>}>
        {form && (
          <form id="gear-form" className="stack" onSubmit={save}>
            {!form.bulk.trim() && <label>Name<input value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Sony FX6" /></label>}
            <label>Category
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{Object.entries(CATS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
            <label>Condition
              <select value={form.condition} onChange={(e) => setForm({ ...form, condition: e.target.value })}>{Object.entries(COND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
            {!form.bulk.trim() && (<>
              <label>Asset tag (optional)<input value={form.asset_tag} maxLength={40} onChange={(e) => setForm({ ...form, asset_tag: e.target.value })} /></label>
              <label>Serial number (optional)<input value={form.serial_number} maxLength={80} onChange={(e) => setForm({ ...form, serial_number: e.target.value })} /></label>
              <label>Notes (optional)<input value={form.notes} maxLength={300} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
            </>)}
            {!form.id && !form.name.trim() && (
              <label>Or add many, one name per line
                <textarea rows={4} value={form.bulk} onChange={(e) => setForm({ ...form, bulk: e.target.value })} placeholder={'Tripod 1\nTripod 2\nWireless mic set'} />
              </label>
            )}
            {msg && <p className="msg" role="alert">{msg}</p>}
          </form>
        )}
      </Sheet>
    </section>
  );
}
