import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import Panel from '../components/Panel';
import { api } from '../lib/api';
import { fmtUs, fmtNum, fmtTime } from '../lib/format';
import { HOP_COLORS } from '../lib/pipeline';
import { HOP_DEFS } from '../lib/trace';

const axis = { stroke: '#475569', fontSize: 11, tickLine: false, axisLine: false };
const tipStyle = { background: '#0f1420', border: '1px solid #263048', borderRadius: 8, fontSize: 12 };

export default function Analytics() {
  const [minutes, setMinutes] = useState(15);
  const [latency, setLatency] = useState(null);
  const [history, setHistory] = useState(null);
  const [error, setError] = useState('');

  // two independent loads: history is a cheap indexed read, the latency
  // aggregation can take a few seconds over a big window
  useEffect(() => {
    let cancelled = false;
    setLatency(null);
    setHistory(null);
    const onErr = (err) => !cancelled && setError(err.message);
    const load = () => {
      api.history(minutes).then((h) => !cancelled && setHistory(h)).catch(onErr);
      api.latency(minutes).then((l) => !cancelled && (setLatency(l), setError(''))).catch(onErr);
    };
    load();
    const t = setInterval(load, 10000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [minutes]);

  const hist = latency?.histogram.map((b) => ({ ...b, label: b.to ? `<${fmtUs(b.to)}` : `≥${fmtUs(b.from)}` })) ?? [];
  const hopAvg = latency?.hopAverages
    ? HOP_DEFS.filter((h) => latency.hopAverages[h.key] != null).map((h) => ({ hop: h.label, key: h.key, avg: Math.round(latency.hopAverages[h.key]) }))
    : [];
  const points = history?.points.map((p) => ({ t: new Date(p.t).getTime(), rx: p.rxRate, p99: p.hops?.ingest?.p99, p50: p.hops?.ingest?.p50 })) ?? [];

  return (
    <div className="page">
      <div className="page-tools">
        <span className="muted">Aggregated in MongoDB ($facet, $bucket, $group) · refreshes every 10s</span>
        <div className="seg">
          {[5, 15, 60].map((m) => (
            <button key={m} className={m === minutes ? 'on' : ''} onClick={() => setMinutes(m)}>
              {m < 60 ? `${m}m` : '1h'}
            </button>
          ))}
        </div>
      </div>
      {error && <p className="error-text">{error}</p>}

      <div className="grid-2">
        <Panel title="Ingest latency distribution" subtitle={latency ? `exchange → MongoDB ack, ${fmtNum(latency.hopAverages?.count ?? 0)} packets` : 'aggregating…'}>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={hist}>
              <CartesianGrid stroke="#1e2636" vertical={false} />
              <XAxis dataKey="label" {...axis} />
              <YAxis {...axis} tickFormatter={fmtNum} width={44} />
              <Tooltip contentStyle={tipStyle} cursor={{ fill: '#ffffff08' }} formatter={(v) => [fmtNum(v), 'packets']} />
              <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                {hist.map((b) => (
                  <Cell key={b.from} fill={b.from >= 25000 ? '#fb7185' : b.from >= 5000 ? '#fbbf24' : '#8b5cf6'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Panel>

        <Panel title="Average time per hop" subtitle={latency ? 'mean time spent in each stage (log scale)' : 'aggregating…'}>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={hopAvg} layout="vertical" margin={{ left: 20 }}>
              <CartesianGrid stroke="#1e2636" horizontal={false} />
              <XAxis type="number" {...axis} tickFormatter={fmtUs} scale="log" domain={[1, 'auto']} allowDataOverflow />
              <YAxis type="category" dataKey="hop" {...axis} width={80} />
              <Tooltip contentStyle={tipStyle} cursor={{ fill: '#ffffff08' }} formatter={(v) => [fmtUs(v), 'avg']} />
              <Bar dataKey="avg" radius={[0, 4, 4, 0]}>
                {hopAvg.map((h) => (
                  <Cell key={h.key} fill={HOP_COLORS[h.key]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Panel>
      </div>

      <Panel title="History" subtitle={history ? `per-second snapshots stored in MongoDB · ${history.points.length} points` : 'loading…'}>
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={points}>
            <CartesianGrid stroke="#1e2636" vertical={false} />
            <XAxis dataKey="t" {...axis} tickFormatter={(t) => fmtTime(t)} minTickGap={60} />
            <YAxis yAxisId="r" {...axis} width={44} />
            <YAxis yAxisId="l" orientation="right" {...axis} tickFormatter={fmtUs} width={56} />
            <Tooltip contentStyle={tipStyle} labelFormatter={(t) => fmtTime(t)} formatter={(v, name) => [name === 'msgs/s' ? v : fmtUs(v), name]} />
            <Line yAxisId="r" dataKey="rx" name="msgs/s" stroke="#8b5cf6" dot={false} isAnimationActive={false} />
            <Line yAxisId="l" dataKey="p99" name="ingest p99" stroke="#fb7185" dot={false} isAnimationActive={false} />
            <Line yAxisId="l" dataKey="p50" name="ingest p50" stroke="#22d3ee" dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </Panel>

      <Panel title="By symbol" subtitle={latency ? undefined : 'aggregating…'} bodyClassName="flush">
        <table className="grid-table">
          <thead>
            <tr>
              <th>symbol</th>
              <th>packets</th>
              <th>trades</th>
              <th>volume</th>
              <th>recovered</th>
              <th>avg exch → db</th>
              <th>max exch → db</th>
            </tr>
          </thead>
          <tbody>
            {latency?.bySymbol.map((s) => (
              <tr key={s.symbol}>
                <td className="sym">{s.symbol}</td>
                <td className="mono">{fmtNum(s.packets)}</td>
                <td className="mono">{fmtNum(s.trades)}</td>
                <td className="mono">{fmtNum(s.volume)}</td>
                <td className={`mono ${s.recovered ? 'warn-text' : 'muted'}`}>{fmtNum(s.recovered)}</td>
                <td className="mono">{fmtUs(s.avgIngest)}</td>
                <td className="mono">{fmtUs(s.maxIngest)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
