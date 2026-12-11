import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import { api } from '../lib/api';
import { fmtNum } from '../lib/format';

const PRESETS = [
  { name: 'Calm colo', config: { rate: 200, lossPct: 0, latencyMs: 0, jitterMs: 0 } },
  { name: 'Lossy WAN', config: { rate: 400, lossPct: 2, latencyMs: 8, jitterMs: 6 } },
  { name: 'Market open', config: { rate: 2000, lossPct: 0.5, latencyMs: 0, jitterMs: 2 } },
];

const SLIDERS = [
  { key: 'rate', label: 'Message rate', min: 10, max: 5000, step: 10, unit: '/s' },
  { key: 'lossPct', label: 'Packet loss', min: 0, max: 20, step: 0.5, unit: '%' },
  { key: 'latencyMs', label: 'Link latency', min: 0, max: 50, step: 1, unit: 'ms' },
  { key: 'jitterMs', label: 'Jitter', min: 0, max: 50, step: 1, unit: 'ms' },
];

export default function ExchangeControls({ exchange }) {
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const timer = useRef(null);

  // follow the server's config until the user starts editing
  useEffect(() => {
    if (exchange?.config && !timer.current) setDraft(exchange.config);
  }, [exchange?.config]);

  if (!exchange) return <p className="muted">The exchange runs as a separate process, so it can't be controlled from here.</p>;
  if (!draft) return null;

  const push = (patch) => {
    setError('');
    return api.configureExchange(patch).catch((err) => setError(err.details?.[0]?.message || err.message));
  };

  const change = (key, value) => {
    setDraft((d) => ({ ...d, [key]: value }));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      push({ [key]: value });
    }, 250);
  };

  const run = async (label, fn) => {
    setBusy(label);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const s = exchange.stats;
  return (
    <div className="controls">
      <div className="presets">
        {PRESETS.map((p) => (
          <button key={p.name} className="chip-btn" onClick={() => { setDraft((d) => ({ ...d, ...p.config })); push(p.config); }}>
            {p.name}
          </button>
        ))}
      </div>

      {SLIDERS.map((sl) => (
        <label key={sl.key} className="slider">
          <span>
            {sl.label}
            <b className="mono">
              {fmtNum(draft[sl.key])}
              {sl.unit}
            </b>
          </span>
          <input type="range" min={sl.min} max={sl.max} step={sl.step} value={draft[sl.key]} onChange={(e) => change(sl.key, Number(e.target.value))} />
        </label>
      ))}

      <div className="control-buttons">
        <button className="btn" onClick={() => run('pause', () => push({ paused: !draft.paused }).then(() => setDraft((d) => ({ ...d, paused: !d.paused }))))}>
          <Icon name={draft.paused ? 'play' : 'pause'} size={14} />
          {draft.paused ? 'Resume' : 'Pause'}
        </button>
        <button className="btn btn-glow" disabled={busy === 'burst'} onClick={() => run('burst', api.burst)}>
          <Icon name="zap" size={14} /> Burst ×8
        </button>
        <button className="btn" disabled={busy === 'restart'} onClick={() => run('restart', api.restartExchange)} title="Restarts exchange-sim with a new session id">
          <Icon name="refresh" size={14} /> {busy === 'restart' ? 'Restarting…' : 'New session'}
        </button>
      </div>
      {error && <p className="error-text">{error}</p>}

      {s && (
        <dl className="ex-stats mono">
          <div><dt>sent</dt><dd>{fmtNum(s.sent)}</dd></div>
          <div><dt>dropped</dt><dd className={s.dropped ? 'warn-text' : ''}>{fmtNum(s.dropped)}</dd></div>
          <div><dt>retransmitted</dt><dd>{fmtNum(s.retransmitted)}</dd></div>
          <div><dt>burst</dt><dd>{s.burst ? 'ON' : 'off'}</dd></div>
        </dl>
      )}
    </div>
  );
}
