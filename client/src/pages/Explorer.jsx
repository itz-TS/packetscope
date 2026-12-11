import { useCallback, useEffect, useState } from 'react';
import Panel from '../components/Panel';
import TraceDrawer from '../components/TraceDrawer';
import { api } from '../lib/api';
import { fmtUs, fmtClockUs, fmtPx, fmtNum } from '../lib/format';

const SYMBOLS = ['RELIANCE', 'TCS', 'INFY', 'HDFCBANK', 'ICICIBANK', 'SBIN', 'ITC', 'LT'];
const EMPTY = { symbol: '', type: '', recovered: '', minLatencyMs: '', seqFrom: '', seqTo: '', minutes: '15', sort: 'recent' };

export default function Explorer() {
  const [filters, setFilters] = useState(EMPTY);
  const [applied, setApplied] = useState(EMPTY);
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(null);
  const close = useCallback(() => setSelected(null), []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    api
      .packets({
        symbol: applied.symbol,
        type: applied.type,
        recovered: applied.recovered,
        minLatencyUs: applied.minLatencyMs ? Math.round(Number(applied.minLatencyMs) * 1000) : undefined,
        seqFrom: applied.seqFrom,
        seqTo: applied.seqTo,
        minutes: applied.minutes,
        sort: applied.sort,
        page,
        limit: 25,
      })
      .then((res) => !cancelled && setData(res))
      .catch((err) => !cancelled && setError(err.details?.length ? err.details.map((d) => `${d.field}: ${d.message}`).join(' · ') : err.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [applied, page]);

  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    setPage(1);
    setApplied(filters);
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <div className="page">
      <Panel title="Search stored packets" subtitle="every packet is persisted in MongoDB with all its stage timestamps">
        <form className="filters" onSubmit={submit}>
          <select value={filters.symbol} onChange={set('symbol')} aria-label="Symbol">
            <option value="">All symbols</option>
            {SYMBOLS.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select value={filters.type} onChange={set('type')} aria-label="Type">
            <option value="">Quotes + trades</option>
            <option value="quote">Quotes</option>
            <option value="trade">Trades</option>
          </select>
          <select value={filters.recovered} onChange={set('recovered')} aria-label="Recovered">
            <option value="">Any delivery</option>
            <option value="true">Recovered only</option>
            <option value="false">First-time only</option>
          </select>
          <input type="number" min="0" step="0.1" placeholder="min latency (ms)" value={filters.minLatencyMs} onChange={set('minLatencyMs')} aria-label="Minimum latency in ms" />
          <input type="number" min="0" placeholder="seq from" value={filters.seqFrom} onChange={set('seqFrom')} aria-label="Seq from" />
          <input type="number" min="0" placeholder="seq to" value={filters.seqTo} onChange={set('seqTo')} aria-label="Seq to" />
          <select value={filters.minutes} onChange={set('minutes')} aria-label="Time range">
            <option value="5">Last 5 min</option>
            <option value="15">Last 15 min</option>
            <option value="60">Last hour</option>
          </select>
          <select value={filters.sort} onChange={set('sort')} aria-label="Sort">
            <option value="recent">Newest first</option>
            <option value="slowest">Slowest first</option>
          </select>
          <button className="btn btn-glow">Search</button>
          <button type="button" className="btn" onClick={() => { setFilters(EMPTY); setApplied(EMPTY); setPage(1); }}>Reset</button>
        </form>
      </Panel>

      <Panel
        title="Results"
        subtitle={data ? `${fmtNum(data.total)}${data.totalCapped ? '+' : ''} packets match` : ' '}
        bodyClassName="flush"
        actions={
          <div className="pager">
            <button className="btn btn-sm" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>← Prev</button>
            <span className="mono muted">{page} / {pages}</span>
            <button className="btn btn-sm" disabled={page >= pages || loading} onClick={() => setPage((p) => p + 1)}>Next →</button>
          </div>
        }
      >
        {error && <p className="error-text pad">{error}</p>}
        <table className={`grid-table ${loading ? 'loading' : ''}`}>
          <thead>
            <tr>
              <th>exch time</th>
              <th>session / seq</th>
              <th>symbol</th>
              <th>type</th>
              <th>payload</th>
              <th>network</th>
              <th>mongo</th>
              <th>exch → db</th>
              <th>e2e</th>
            </tr>
          </thead>
          <tbody>
            {data?.packets.map((p) => (
              <tr key={p._id} onClick={() => setSelected(p)} className={p.recovered ? 'row-recovered' : ''}>
                <td className="mono muted">{fmtClockUs(p.ts?.exch)}</td>
                <td className="mono">
                  <span className="muted">{p.session}/</span>
                  {p.seq}
                </td>
                <td className="sym">{p.symbol}</td>
                <td>
                  <span className={`type-badge type-${p.type}`}>{p.type}</span>
                  {p.recovered && <span className="type-badge type-recovered">retx</span>}
                </td>
                <td className="mono payload">{p.type === 'trade' ? `${p.side} ${p.qty} @ ${fmtPx(p.price)}` : `${fmtPx(p.bidPx)} × ${fmtPx(p.askPx)}`}</td>
                <td className="mono">{fmtUs(p.lat?.network)}</td>
                <td className="mono">{fmtUs(p.lat?.db)}</td>
                <td className="mono strong">{fmtUs(p.lat?.ingest)}</td>
                <td className="mono muted">{fmtUs(p.lat?.e2e)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && !data.packets.length && <p className="muted empty">No packets match these filters.</p>}
      </Panel>

      <TraceDrawer packet={selected} onClose={close} />
    </div>
  );
}
