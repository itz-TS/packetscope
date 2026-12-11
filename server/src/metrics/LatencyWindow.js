// Rolling window of latency samples for one hop. Keeps the most recent
// `capacity` samples in a ring buffer and computes percentiles over the
// ones newer than `windowMs`.
export class LatencyWindow {
  constructor(capacity = 20000) {
    this.capacity = capacity;
    this.values = new Float64Array(capacity);
    this.times = new Float64Array(capacity);
    this.size = 0;
    this.head = 0;
  }

  push(value, at = Date.now()) {
    this.values[this.head] = value;
    this.times[this.head] = at;
    this.head = (this.head + 1) % this.capacity;
    if (this.size < this.capacity) this.size += 1;
  }

  summary(windowMs = 5000, now = Date.now()) {
    const cutoff = now - windowMs;
    const recent = [];
    for (let i = 0; i < this.size; i++) {
      if (this.times[i] >= cutoff) recent.push(this.values[i]);
    }
    if (!recent.length) return { count: 0, p50: null, p90: null, p99: null, max: null };
    recent.sort((a, b) => a - b);
    return {
      count: recent.length,
      p50: percentile(recent, 50),
      p90: percentile(recent, 90),
      p99: percentile(recent, 99),
      max: recent[recent.length - 1],
    };
  }
}

// nearest-rank percentile on a sorted array
export function percentile(sorted, p) {
  if (!sorted.length) return null;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))];
}
