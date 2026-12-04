import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import { ROLE_LABEL } from '../auth';

const PAGE = 20;

export default function Approvals() {
  const [tab, setTab] = useState('pending');
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [from, setFrom] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    let q = supabase.from('profiles').select('*').order('created_at', { ascending: false })
      .range(page * PAGE, page * PAGE + PAGE);
    q = tab === 'pending' ? q.eq('status', 'pending') : q.neq('status', 'pending');
    if (from) q = q.gte('created_at', from);
    const { data, error } = await q;
    if (error) return setMsg(friendly(error));
    setMsg('');
    setMore(data.length > PAGE);
    setRows(data.slice(0, PAGE));
  }, [tab, page, from]);

  useEffect(() => { load(); }, [load]);

  async function update(id, patch) {
    const { error } = await supabase.from('profiles').update(patch).eq('id', id);
    if (error) return setMsg(friendly(error));
    load();
  }

  return (
    <section>
      <h1 className="display">People</h1>
      <div className="tabs">
        {['pending', 'all'].map((t) => (
          <button key={t} className={tab === t ? 'tab on' : 'tab'} onClick={() => { setTab(t); setPage(0); }}>
            {t === 'pending' ? 'Awaiting approval' : 'Members'}
          </button>
        ))}
      </div>
      <label className="inline">Joined since
        <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(0); }} />
      </label>
      {msg && <p className="msg" role="alert">{msg}</p>}
      {rows.length === 0 && <p className="hint">Nobody here yet.</p>}
      {rows.map((r) => (
        <div className="card row" key={r.id}>
          <div>
            <strong>{r.full_name || 'No name'}</strong>
            <div className="hint">{r.email}{r.phone ? ` · ${r.phone}` : ''}</div>
            <div className="hint">{ROLE_LABEL[r.role]}{r.status === 'suspended' ? ' · On hold' : ''}</div>
          </div>
          <div className="actions">
            {r.status === 'pending' && <button className="btn sm" onClick={() => update(r.id, { status: 'active' })}>Approve</button>}
            {r.status === 'active' && r.role === 'assimilation_member' && (
              <button className="btn sm" onClick={() => update(r.id, { role: 'member' })}>Promote</button>
            )}
            {r.status !== 'pending' && (
              <select value={r.role} aria-label="Role" onChange={(e) => update(r.id, { role: e.target.value })}>
                {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            )}
            {r.status === 'active' && <button className="btn sm ghost" onClick={() => update(r.id, { status: 'suspended' })}>Hold</button>}
            {r.status === 'suspended' && <button className="btn sm" onClick={() => update(r.id, { status: 'active' })}>Restore</button>}
          </div>
        </div>
      ))}
      <div className="pager">
        <button className="btn sm ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
        <button className="btn sm ghost" disabled={!more} onClick={() => setPage(page + 1)}>Next</button>
      </div>
    </section>
  );
}
