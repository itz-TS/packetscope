import { fmtUs, fmtClockUs, fmtPx, fmtCompact, latencyTone } from '../lib/format';

describe('fmtUs', () => {
  it('picks a sensible unit', () => {
    expect(fmtUs(7)).toBe('7µs');
    expect(fmtUs(999)).toBe('999µs');
    expect(fmtUs(1234)).toBe('1.23ms');
    expect(fmtUs(45600)).toBe('45.6ms');
    expect(fmtUs(2_500_000)).toBe('2.50s');
    expect(fmtUs(null)).toBe('—');
  });
});

describe('fmtClockUs', () => {
  it('keeps microsecond precision', () => {
    const d = new Date(2026, 11, 11, 9, 5, 7, 123);
    const us = d.getTime() * 1000 + 456;
    expect(fmtClockUs(us)).toBe('09:05:07.123456');
  });
});

describe('number formats', () => {
  it('formats paise as rupees and compacts counts', () => {
    expect(fmtPx(292050)).toBe('2,920.50');
    expect(fmtCompact(950)).toBe('950');
    expect(fmtCompact(7895)).toBe('7.9k');
    expect(fmtCompact(2_400_000)).toBe('2.4M');
  });

  it('grades latency against thresholds', () => {
    expect(latencyTone(500, 1000, 5000)).toBe('ok');
    expect(latencyTone(2000, 1000, 5000)).toBe('warn');
    expect(latencyTone(9000, 1000, 5000)).toBe('crit');
    expect(latencyTone(null)).toBe('idle');
  });
});
