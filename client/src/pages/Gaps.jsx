import { useEffect, useState } from 'react';
import Panel from '../components/Panel';
import KpiCard from '../components/KpiCard';
import { GapStatus } from '../components/GapFeed';
import { api } from '../lib/api';
import { useRealtime } from '../realtime/RealtimeProvider';
import { fmtNum, fmtTime } from '../lib/format';

export default function Gaps() {
  const { snapshot, gaps: liveGaps } = useRealtime();
  const [status, setStatus] = useState('');
  const [gaps, setGaps] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .gaps({ status, limit: 100 })
        .then((r) => !cancelled && setGaps(r.gaps))
        .catch((err) => !cancelled && setError(err.message));
    load();
    const t = setInterval(load, 3000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [status]);

  const c = snapshot?.counters;
  const inFlight = liveGaps.filter((g) => g.status === 'open' || g.status === 'recovering');

  return (
    <div className="page">
      <p className="explainer">
        Each packet carries a sequence number. When the gateway sees seq <b>N+2</b> after <b>N</b>, it holds the newer packets and waits a
        short reorder window. If <b>N+1</b> shows up, the gap was just <span className="gap-status gap-reordered">reordered</span>. If not,
        it asks the exchange to resend over UDP and the gap becomes <span className="gap-status gap-recovered">recovered</span>. If nothing
        comes back in time, the missing messages are <span className="gap-status gap-lost">lost</span> and the stream moves on.
      </p>

      {c && (
        <div className="kpis">
          <KpiCard label="Gaps detected" value={fmtNum(c.gapsOpened)} tone="violet" />
          <KpiCard label="Recovered (retransmit)" value={fmtNum(c.gapsRecovered)} tone="green" />
          <KpiCard label="Reordered" value={fmtNum(c.gapsReordered)} tone="cyan" />
          <KpiCard label="Lost messages" value={fmtNum(c.lostMsgs)} tone={c.lostMsgs ? 'red' : 'green'} />
          <KpiCard label="Duplicates dropped" value={fmtNum(c.duplicates)} tone="indigo" />
          <KpiCard label="In flight now" value={inFlight.length} tone="pink" />
        </div>
      )}

      <Panel
        title="Gap history"
        subtitle="resolved gaps stored in MongoDB"
        bodyClassName="flush"
        actions={
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status filter">
            <option value="">All outcomes</option>
            <option value="recovered">Recovered</option>
            <option value="reordered">Reordered</option>
            <option value="partial">Partly lost</option>
            <option value="lost">Lost</option>
          </select>
        }
      >
        {error && <p className="error-text pad">{error}</p>}
        <table className="grid-table">
          <thead>
            <tr>
              <th>detected</th>
              <th>session</th>
              <th>seq range</th>
              <th>size</th>
              <th>outcome</th>
              <th>lost</th>
              <th>time to resolve</th>
            </tr>
          </thead>
          <tbody>
            {gaps.map((g) => (
              <tr key={`${g.session}:${g.from}:${g.detectedAt}`}>
                <td className="mono muted">{fmtTime(new Date(g.detectedAt).getTime())}</td>
                <td className="mono muted">{g.session}</td>
                <td className="mono">
                  {g.from}
                  {g.to !== g.from && `–${g.to}`}
                </td>
                <td className="mono">{g.size}</td>
                <td>
                  <GapStatus status={g.status} />
                </td>
                <td className={`mono ${g.lost ? 'warn-text' : 'muted'}`}>{g.lost || 0}</td>
                <td className="mono">{g.durationMs}ms</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!gaps.length && <p className="muted empty">No gaps recorded yet. Add packet loss from the Live flow page.</p>}
      </Panel>
    </div>
  );
}
