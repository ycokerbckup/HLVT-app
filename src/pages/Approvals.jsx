import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import { ROLE_LABEL } from '../auth';
import PageHead from '../components/PageHead';
import ManageTabs from '../components/ManageTabs';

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
      <ManageTabs />
      <div className="tabs">
        {['pending', 'all'].map((t) => (
          <button key={t} className={tab === t ? 'tab on' : 'tab'} onClick={() => { setTab(t); setPage(0); }}>
            {t === 'pending' ? 'Awaiting approval' : 'Members'}
          </button>
        ))}
      </div>
      {msg && <p className="msg" role="alert">{msg}</p>}
      {rows.length === 0 && <p className="empty">{tab === 'pending' ? 'Nobody is waiting for approval.' : 'No members yet.'}</p>}
      {rows.length > 0 && (
        <div className="group">
          {rows.map((r) => (
            <div className="item static pad" key={r.id}>
              <span className="initials" aria-hidden="true">{(r.full_name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
              <span className="item-main">
                <strong>{r.full_name || 'No name'}</strong>
                <span className="hint">{r.email}{r.phone ? ` · ${r.phone}` : ''}</span>
                {r.status !== 'pending' ? (
                  <select className="role-select" aria-label={`Role for ${r.full_name}`} value={r.role} onChange={(e) => update(r.id, { role: e.target.value })}>
                    {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                ) : <span className="hint">{ROLE_LABEL[r.role]}</span>}
              </span>
              {r.status === 'pending' && <button className="btn sm" onClick={() => update(r.id, { status: 'active' })}>Approve</button>}
              {r.status === 'active' && r.role === 'assimilation_member' && <button className="btn sm" onClick={() => update(r.id, { role: 'member' })}>Promote</button>}
              {r.status === 'active' && r.role !== 'assimilation_member' && <button className="link-btn" onClick={() => update(r.id, { status: 'suspended' })}>Hold</button>}
              {r.status === 'suspended' && <><span className="badge soft">On hold</span><button className="link-btn" onClick={() => update(r.id, { status: 'active' })}>Restore</button></>}
            </div>
          ))}
        </div>
      )}
      {(page > 0 || more) && (
        <div className="pager">
          <button className="link-btn" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <button className="link-btn" disabled={!more} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </section>
  );
}
