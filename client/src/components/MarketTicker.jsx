import { memo, useEffect, useRef, useState } from 'react';
import { fmtPx, fmtCompact } from '../lib/format';

const TickerCard = memo(function TickerCard({ b }) {
  const prev = useRef(b.last);
  const [flash, setFlash] = useState('');

  useEffect(() => {
    if (prev.current != null && b.last != null && b.last !== prev.current) {
      setFlash(b.last > prev.current ? 'flash-up' : 'flash-down');
      const t = setTimeout(() => setFlash(''), 450);
      prev.current = b.last;
      return () => clearTimeout(t);
    }
    prev.current = b.last;
  }, [b.last]);

  const up = b.changePct >= 0;
  return (
    <div className={`ticker ${flash}`}>
      <div className="ticker-top">
        <strong>{b.symbol}</strong>
        <span className={`chg mono ${up ? 'up' : 'down'}`}>
          {up ? '▲' : '▼'} {Math.abs(b.changePct).toFixed(2)}%
        </span>
      </div>
      <div className="ticker-px mono">{fmtPx(b.last ?? b.bid)}</div>
      <div className="ticker-ba mono">
        <span className="up">{fmtPx(b.bid)}</span>
        <span className="down">{fmtPx(b.ask)}</span>
      </div>
      <div className="ticker-ba mono muted">
        <span>×{b.bidQty}</span>
        <span>×{b.askQty}</span>
      </div>
      <div className="ticker-foot mono muted">
        vol {fmtCompact(b.volume)} · {fmtCompact(b.updates)} upd
      </div>
    </div>
  );
}, (a, b) => a.b.last === b.b.last && a.b.bid === b.b.bid && a.b.ask === b.b.ask && a.b.updates === b.b.updates);

export default function MarketTicker({ market = [] }) {
  if (!market.length) return <p className="muted">No market data yet.</p>;
  return (
    <div className="ticker-grid">
      {market.map((b) => (
        <TickerCard key={b.symbol} b={b} />
      ))}
    </div>
  );
}
