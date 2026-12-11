import { memo } from 'react';
import { Area, AreaChart, CartesianGrid, Line, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { HOP_COLORS } from '../lib/pipeline';
import { fmtUs, fmtTime } from '../lib/format';

const STACK = ['network', 'decode', 'sequencer', 'book', 'db'];
const axis = { stroke: '#475569', fontSize: 11, tickLine: false, axisLine: false };
const timeTick = (t) => fmtTime(t).slice(3);

function DarkTooltip({ active, payload, label, valueFmt = fmtUs }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tip">
      <div className="mono muted">{fmtTime(label)}</div>
      {payload.map((p) => (
        <div key={p.dataKey} className="chart-tip-row">
          <i style={{ background: p.color }} />
          {p.name}
          <b className="mono">{valueFmt(p.value, p.dataKey)}</b>
        </div>
      ))}
    </div>
  );
}

// "where does the time go": p50 of each hop stacked = typical exchange → MongoDB latency
export const LatencyBreakdownChart = memo(function LatencyBreakdownChart({ series }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <AreaChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <defs>
          {STACK.map((k) => (
            <linearGradient key={k} id={`g-${k}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={HOP_COLORS[k]} stopOpacity={0.7} />
              <stop offset="100%" stopColor={HOP_COLORS[k]} stopOpacity={0.15} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid stroke="#1e2636" vertical={false} />
        <XAxis dataKey="t" tickFormatter={timeTick} {...axis} minTickGap={50} />
        <YAxis tickFormatter={fmtUs} {...axis} width={56} />
        <Tooltip content={<DarkTooltip />} />
        {STACK.map((k) => (
          <Area key={k} type="monotone" dataKey={`${k}_p50`} name={k} stackId="1" stroke={HOP_COLORS[k]} fill={`url(#g-${k})`} isAnimationActive={false} connectNulls />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
});

export const ThroughputChart = memo(function ThroughputChart({ series }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <ComposedChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="g-rx" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#8b5cf6" stopOpacity={0.6} />
            <stop offset="100%" stopColor="#8b5cf6" stopOpacity={0.05} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="#1e2636" vertical={false} />
        <XAxis dataKey="t" tickFormatter={timeTick} {...axis} minTickGap={50} />
        <YAxis yAxisId="rate" {...axis} width={44} />
        <YAxis yAxisId="lat" orientation="right" tickFormatter={fmtUs} {...axis} width={56} />
        <Tooltip content={<DarkTooltip valueFmt={(v, key) => (key === 'rx' ? `${v}/s` : fmtUs(v))} />} />
        <Area yAxisId="rate" type="monotone" dataKey="rx" name="msgs/s" stroke="#8b5cf6" fill="url(#g-rx)" isAnimationActive={false} />
        <Line yAxisId="lat" type="monotone" dataKey="ingest_p99" name="ingest p99" stroke="#fb7185" dot={false} strokeWidth={1.6} isAnimationActive={false} connectNulls />
      </ComposedChart>
    </ResponsiveContainer>
  );
});
