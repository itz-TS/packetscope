import { memo } from 'react';
import { useRealtime } from '../realtime/RealtimeProvider';
import { fmtUs, fmtClockUs, fmtPx } from '../lib/format';
import Icon from './Icon';

function LatencyBar({ us, p99 }) {
  const pct = p99 ? Math.min(100, (us / (p99 * 1.2)) * 100) : 0;
  const tone = p99 && us > p99 ? 'crit' : us > (p99 ?? Infinity) * 0.5 ? 'warn' : 'ok';
  return (
    <span className="latbar">
      <i className={`tone-bg-${tone}`} style={{ width: `${Math.max(4, pct)}%` }} />
      <em className="mono">{fmtUs(us)}</em>
    </span>
  );
}

// Rows are memoised: when new packets arrive only the new rows render.
const TailRow = memo(function TailRow({ p, p99, onSelect }) {
  return (
    <tr onClick={() => onSelect(p)} className={p.recovered ? 'row-recovered' : ''}>
      <td className="mono muted">{fmtClockUs(p.ts.exch).slice(0, 15)}</td>
      <td className="mono">{p.seq}</td>
      <td className="sym">{p.symbol}</td>
      <td>
        <span className={`type-badge type-${p.type}`}>{p.type}</span>
        {p.recovered && <span className="type-badge type-recovered">retx</span>}
      </td>
      <td className="mono payload">
        {p.type === 'trade' ? (
          <>
            <b className={p.side === 'S' ? 'down' : 'up'}>{p.side}</b> {p.qty} @ {fmtPx(p.price)}
          </>
        ) : (
          <>
            {fmtPx(p.bidPx)} <span className="muted">×</span> {fmtPx(p.askPx)}
          </>
        )}
      </td>
      <td>
        <LatencyBar us={p.lat.ingest} p99={p99} />
      </td>
      <td className="mono muted">{fmtUs(p.lat.e2e)}</td>
    </tr>
  );
});

export default function LiveTail({ onSelect, limit = 40 }) {
  const { tail, paused, setPaused, snapshot } = useRealtime();
  // round p99 so rows don't all re-render every time it moves by a few µs
  const raw = snapshot?.hops?.ingest?.p99;
  const p99 = raw ? Number(raw.toPrecision(2)) : null;

  return (
    <div className="tail" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="tail-status">
        <span className={`live-dot ${paused ? 'paused' : ''}`} />
        {paused ? 'paused while you hover' : 'streaming sampled packets'}
        <Icon name={paused ? 'pause' : 'play'} size={12} />
      </div>
      <table className="grid-table">
        <thead>
          <tr>
            <th>exch time</th>
            <th>seq</th>
            <th>symbol</th>
            <th>type</th>
            <th>payload</th>
            <th>exch → db</th>
            <th>e2e</th>
          </tr>
        </thead>
        <tbody>
          {tail.slice(0, limit).map((p) => (
            <TailRow key={`${p.session}:${p.seq}`} p={p} p99={p99} onSelect={onSelect} />
          ))}
        </tbody>
      </table>
      {!tail.length && <p className="muted empty">Waiting for packets…</p>}
    </div>
  );
}
