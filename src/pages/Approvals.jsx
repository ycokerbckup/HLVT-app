import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import { ROLE_LABEL } from '../auth';
import PageHead from '../components/PageHead';

const PAGE = 20;

export default function Approvals() {
  const [tab, setTab] = useState('pending');
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [from, setFrom] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    let q = supabase.from('profiles').select('*').order('created_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE);
    q = tab === 'pending' ? q.eq('status', 'pending') : q.neq('status', 'pending');
    if (from) q = q.gte('created_at', new Date(`${from}T00:00:00`).toISOString());
    const { data, error } = await q;
    if (error) return setMsg(friendly(error));
    setMsg(''); setMore(data.length > PAGE); setRows(data.slice(0, PAGE));
  }, [tab, page, from]);
  useEffect(() => { load(); }, [load]);

  async function update(id, patch) {
    const { error } = await supabase.from('profiles').update(patch).eq('id', id);
    if (error) return setMsg(friendly(error));
    load();
  }

  return (
    <section className="stack-lg">
      <PageHead eyebrow="Manage" title="People" />
      <div className="tabs">
        {['pending', 'all'].map((t) => (
          <button key={t} className={tab === t ? 'tab on' : 'tab'} onClick={() => { setTab(t); setPage(0); }}>
            {t === 'pending' ? 'Awaiting approval' : 'Members'}
          </button>
        ))}
      </div>
      <div className="toolbar">
        <label className="inline">Joined since<input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(0); }} /></label>
        {from && <button className="btn sm ghost" onClick={() => { setFrom(''); setPage(0); }}>Clear</button>}
      </div>
      {msg && <p className="msg" role="alert">{msg}</p>}
      {rows.length === 0 && <p className="hint">Nobody here yet.</p>}
      <div className="stack">
        {rows.map((r) => (
          <div className="card stack" key={r.id}>
            <div>
              <strong>{r.full_name || 'No name'}</strong>
              <p className="hint">{r.email}{r.phone ? ` · ${r.phone}` : ''}</p>
              <div className="meta"><span className="chip">{ROLE_LABEL[r.role]}</span>{r.status === 'suspended' && <span className="chip dark">On hold</span>}</div>
            </div>
            <div className="row-actions">
              {r.status === 'pending' && <button className="btn sm" onClick={() => update(r.id, { status: 'active' })}>Approve</button>}
              {r.status === 'active' && r.role === 'assimilation_member' && <button className="btn sm" onClick={() => update(r.id, { role: 'member' })}>Promote to member</button>}
              {r.status === 'active' && <button className="btn sm ghost" onClick={() => update(r.id, { status: 'suspended' })}>Hold</button>}
              {r.status === 'suspended' && <button className="btn sm" onClick={() => update(r.id, { status: 'active' })}>Restore</button>}
            </div>
            {r.status !== 'pending' && (
              <label>Role
                <select value={r.role} onChange={(e) => update(r.id, { role: e.target.value })}>
                  {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
            )}
          </div>
        ))}
      </div>
      <div className="pager">
        <button className="btn sm ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
        <button className="btn sm ghost" disabled={!more} onClick={() => setPage(page + 1)}>Next</button>
      </div>
    </section>
  );
}
