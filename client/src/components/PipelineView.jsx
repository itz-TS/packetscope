import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Icon from './Icon';
import { NODES, ZONES, HOP_ORDER, HOP_THRESHOLDS } from '../lib/pipeline';
import { useRealtime } from '../realtime/RealtimeProvider';
import { fmtUs, fmtNum, latencyTone } from '../lib/format';

const HEIGHT = 320;
const TRACK_Y = 112; // packets travel along this "bus" above the node cards
const NODE_Y = 196; // centre of the node cards
const MAX_PARTICLES = 450;
const TONE_COLORS = { ok: '#34d399', warn: '#fbbf24', crit: '#f87171', idle: '#334155' };
const COLORS = { quote: '#a78bfa', trade: '#22d3ee', recovered: '#fbbf24', slow: '#fb7185' };

// Real hops range from ~5µs to tens of ms. Animate on a log scale so every hop
// is visible but slow ones still look slow: 5µs ≈ 0.26s, 1ms ≈ 0.75s, 20ms ≈ 1s.
const animMs = (us) => Math.min(1600, 220 + 220 * Math.log10(1 + Math.max(0, us ?? 0) / 10));

// Pre-rendered glow dots. shadowBlur per particle is very slow (it was eating
// enough main-thread time to delay socket messages by 100ms+).
const spriteCache = new Map();
function glowSprite(color, big) {
  const key = color + big;
  if (spriteCache.has(key)) return spriteCache.get(key);
  const size = big ? 40 : 28;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const r = size / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.12, color);
  grad.addColorStop(0.35, `${color}88`);
  grad.addColorStop(1, `${color}00`);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  if (big) {
    g.strokeStyle = `${color}aa`;
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(r, r, 8, 0, Math.PI * 2);
    g.stroke();
  }
  spriteCache.set(key, c);
  return c;
}

function layout(width) {
  const pad = 70;
  const step = (width - pad * 2) / (NODES.length - 1);
  return NODES.map((n, i) => ({ ...n, x: pad + i * step, y: NODE_Y, w: Math.min(124, step - 12) }));
}

function hopTone(hop, summary) {
  const [warn, crit] = HOP_THRESHOLDS[hop] ?? [1000, 25000];
  return latencyTone(summary?.p99, warn, crit);
}

function nodeMetric(node, s) {
  if (!s) return null;
  const h = s.hops;
  const ex = s.exchange?.stats;
  switch (node.id) {
    case 'engine':
      return ex ? [`seq ${fmtNum(ex.seq)}`, `${fmtNum(ex.sent)} sent`] : ['external', ''];
    case 'rx':
      return [`${fmtNum(s.rates.rx)}/s`, `p99 ${fmtUs(h.network?.p99)}`];
    case 'decoder':
      return [`p99 ${fmtUs(h.decode?.p99)}`, `${s.counters.decodeErrors} errors`];
    case 'sequencer':
      return [`p99 ${fmtUs(h.sequencer?.p99)}`, `${s.gauges.pending} held · ${s.gauges.openGaps} gaps`];
    case 'mongo':
      return [`p99 ${fmtUs(h.db?.p99)}`, `queue ${s.gauges.dbQueue} · ${s.gauges.dbBatchMs}ms`];
    case 'ws':
      return [`p99 ${fmtUs(h.publish?.p99)}`, `${fmtNum(s.rates.sampled)}/s sampled`];
    case 'browser':
      return [`p99 ${fmtUs(h.delivery?.p99)}`, `e2e ${fmtUs(h.e2e?.p99)}`];
    default:
      return [`p50 ${fmtUs(h[node.hopIn]?.p50)}`, `p99 ${fmtUs(h[node.hopIn]?.p99)}`];
  }
}

export default function PipelineView({ onSelectPacket }) {
  const { snapshot, subscribePackets, hello } = useRealtime();
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const particlesRef = useRef([]);
  const nodesRef = useRef([]);
  const snapRef = useRef(null);
  const [nodes, setNodes] = useState([]);
  const [hovered, setHovered] = useState(null);

  snapRef.current = snapshot;

  // size the canvas to the container (and handle HiDPI)
  useLayoutEffect(() => {
    const el = wrapRef.current;
    const resize = () => {
      const width = el.clientWidth;
      const dpr = window.devicePixelRatio || 1;
      const c = canvasRef.current;
      c.width = width * dpr;
      c.height = HEIGHT * dpr;
      c.style.width = `${width}px`;
      c.style.height = `${HEIGHT}px`;
      c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
      const laid = layout(width);
      nodesRef.current = laid;
      setNodes(laid);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // every sampled packet becomes a particle that replays its journey
  useEffect(
    () =>
      subscribePackets((packets) => {
        if (document.hidden) return;
        const p99 = snapRef.current?.hops?.ingest?.p99;
        const now = performance.now();
        for (const p of packets) {
          const durations = HOP_ORDER.map((hop) => animMs(hop === 'exchange' && p.recovered ? p.lat.retransmit : p.lat[hop]));
          const color = p.recovered ? COLORS.recovered : p99 && p.lat.ingest > p99 ? COLORS.slow : COLORS[p.type];
          particlesRef.current.push({
            packet: p,
            start: now + Math.random() * 120, // spread a batch out a little
            durations,
            total: durations.reduce((a, b) => a + b, 0),
            lane: (p.type === 'trade' ? 5 : -5) + (Math.random() - 0.5) * 6,
            color,
            big: p.recovered || color === COLORS.slow,
          });
        }
        const extra = particlesRef.current.length - MAX_PARTICLES;
        if (extra > 0) particlesRef.current.splice(0, extra);
      }),
    [subscribePackets]
  );

  // render loop
  useEffect(() => {
    let raf;
    const ctx = canvasRef.current.getContext('2d');

    const draw = (now) => {
      const laid = nodesRef.current;
      const width = canvasRef.current.clientWidth;
      ctx.clearRect(0, 0, width, HEIGHT);
      if (laid.length) {
        drawLinks(ctx, laid, snapRef.current, now);
        drawParticles(ctx, laid, particlesRef.current, now);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  function handleClick(e) {
    const rect = canvasRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let best = null;
    let bestD = 14 * 14;
    for (const p of particlesRef.current) {
      if (p.x == null) continue;
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bestD) {
        best = p;
        bestD = d;
      }
    }
    if (best) onSelectPacket?.(best.packet);
  }

  const zones = ZONES.map((z) => {
    const members = nodes.filter((n) => n.zone === z.id);
    if (!members.length) return null;
    const left = members[0].x - members[0].w / 2 - 10;
    const right = members.at(-1).x + members.at(-1).w / 2 + 10;
    return { ...z, left, width: right - left };
  }).filter(Boolean);

  const hopDesc = Object.fromEntries((hello?.hops ?? []).map((h) => [h.key, h.desc]));

  return (
    <div className="pipeline" ref={wrapRef} style={{ height: HEIGHT }} onClick={handleClick}>
      {zones.map((z) => (
        <div key={z.id} className="zone" style={{ left: z.left, width: z.width, '--zone': z.color }}>
          <span>{z.label}</span>
        </div>
      ))}

      {nodes.map((n, i) => {
        const tone = n.hopIn ? hopTone(n.hopIn, snapshot?.hops?.[n.hopIn]) : 'ok';
        const metric = nodeMetric(n, snapshot);
        const alert = n.id === 'sequencer' && snapshot?.gauges.openGaps > 0;
        return (
          <div
            key={n.id}
            className={`pnode tone-${tone} ${alert ? 'pnode-alert' : ''}`}
            style={{ left: n.x - n.w / 2, top: n.y - 46, width: n.w, '--zone': ZONES.find((z) => z.id === n.zone).color }}
            onMouseEnter={() => setHovered(i)}
            onMouseLeave={() => setHovered(null)}
          >
            <div className="pnode-icon">
              <Icon name={n.icon} size={18} />
            </div>
            <strong>{n.label}</strong>
            <span className="pnode-sub">{n.sub}</span>
            {metric && (
              <span className="pnode-metric mono">
                {metric[0]}
                <br />
                <em>{metric[1]}</em>
              </span>
            )}
            {hovered === i && n.hopIn && hopDesc[n.hopIn] && <div className="pnode-tip">{hopDesc[n.hopIn]}</div>}
          </div>
        );
      })}

      {nodes.slice(1).map((n, i) => {
        const prev = nodes[i];
        const s = snapshot?.hops?.[n.hopIn];
        return (
          <span key={n.hopIn} className={`hop-label mono tone-${hopTone(n.hopIn, s)}`} style={{ left: (prev.x + n.x) / 2, top: TRACK_Y - 34 }}>
            {fmtUs(s?.p50)}
          </span>
        );
      })}

      <canvas ref={canvasRef} className="pipeline-canvas" />

      <div className="pipeline-legend">
        <span><i style={{ background: COLORS.quote }} />quote</span>
        <span><i style={{ background: COLORS.trade }} />trade</span>
        <span><i style={{ background: COLORS.recovered }} />recovered</span>
        <span><i style={{ background: COLORS.slow }} />slower than p99</span>
        <span className="legend-note">each dot is a real sampled packet replaying its measured hop latencies (log-scaled) · click one to trace it · labels show hop p50</span>
      </div>
    </div>
  );
}

function drawLinks(ctx, nodes, snap, now) {
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i];
    const b = nodes[i + 1];
    const hop = b.hopIn;
    const color = TONE_COLORS[hopTone(hop, snap?.hops?.[hop])];

    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.14;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(a.x + 8, TRACK_Y);
    ctx.lineTo(b.x - 8, TRACK_Y);
    ctx.stroke();

    // moving dashes so a link looks "alive" even between packets
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 6]);
    ctx.lineDashOffset = -((now / 40) % 10);
    ctx.beginPath();
    ctx.moveTo(a.x + 8, TRACK_Y);
    ctx.lineTo(b.x - 8, TRACK_Y);
    ctx.stroke();
    ctx.restore();
  }

  // a port on the bus above each node, with a short drop into the card
  for (const n of nodes) {
    ctx.save();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(n.x, TRACK_Y + 6);
    ctx.lineTo(n.x, NODE_Y - 54);
    ctx.stroke();
    ctx.fillStyle = '#0b0f17';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(n.x, TRACK_Y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

function drawParticles(ctx, nodes, particles, now) {
  let write = 0;
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    const elapsed = now - p.start;
    if (elapsed > p.total + 250) continue; // finished: drop it
    particles[write++] = p;
    if (elapsed < 0) {
      p.x = null;
      continue;
    }

    // which hop are we on?
    let hop = 0;
    let acc = 0;
    while (hop < p.durations.length && elapsed > acc + p.durations[hop]) acc += p.durations[hop++];

    let x;
    let y;
    let alpha = 1;
    if (hop >= p.durations.length) {
      // arrived: fade out in the browser node
      const last = nodes.at(-1);
      x = last.x;
      y = TRACK_Y + p.lane;
      alpha = Math.max(0, 1 - (elapsed - p.total) / 250);
    } else {
      const t = (elapsed - acc) / p.durations[hop];
      const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      const a = nodes[hop];
      const b = nodes[hop + 1];
      x = a.x + (b.x - a.x) * eased;
      y = TRACK_Y + p.lane;
    }
    p.x = x;
    p.y = y;

    ctx.globalAlpha = alpha;
    const grad = ctx.createLinearGradient(x - 26, y, x, y);
    grad.addColorStop(0, `${p.color}00`);
    grad.addColorStop(1, p.color);
    ctx.strokeStyle = grad;
    ctx.lineWidth = p.big ? 3 : 2;
    ctx.beginPath();
    ctx.moveTo(x - 26, y);
    ctx.lineTo(x, y);
    ctx.stroke();
    const sprite = glowSprite(p.color, p.big);
    ctx.drawImage(sprite, x - sprite.width / 2, y - sprite.height / 2);
  }
  ctx.globalAlpha = 1;
  particles.length = write;
}
