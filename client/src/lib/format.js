// Latency values from the server are integers in microseconds.
export function fmtUs(us) {
  if (us == null || Number.isNaN(us)) return '—';
  if (us < 1000) return `${Math.round(us)}µs`;
  if (us < 1e6) return `${(us / 1000).toFixed(us < 10000 ? 2 : 1)}ms`;
  return `${(us / 1e6).toFixed(2)}s`;
}

// toLocaleString() builds a new Intl formatter on every call, which showed up
// as ~10% of main-thread time in the live tail; reuse one instead.
const intFmt = new Intl.NumberFormat('en-IN');
const pxFmt = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function fmtNum(n) {
  if (n == null) return '—';
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(1)}k`;
  return intFmt.format(n);
}

export function fmtCompact(n) {
  if (n == null) return '—';
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
  return String(n);
}

export const fmtPx = (paise) => (paise == null ? '—' : pxFmt.format(paise / 100));

const pad = (n, w = 2) => String(n).padStart(w, '0');

// HH:MM:SS from a ms epoch timestamp (local time)
export function fmtTime(ms) {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// 17:51:26.448123 from a µs epoch timestamp
export function fmtClockUs(us) {
  if (!us) return '—';
  const ms = Math.floor(us / 1000);
  return `${fmtTime(ms)}.${pad(ms % 1000, 3)}${pad(Math.floor(us % 1000), 3)}`;
}

export const nowMicros = () => Math.round((performance.timeOrigin + performance.now()) * 1000);

// green / amber / red for a hop's p99, thresholds in µs
export function latencyTone(us, warn = 1000, crit = 25000) {
  if (us == null) return 'idle';
  if (us < warn) return 'ok';
  if (us < crit) return 'warn';
  return 'crit';
}
