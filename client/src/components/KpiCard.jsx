// Stat tile with an inline SVG sparkline.
export default function KpiCard({ label, value, unit, hint, tone = 'default', spark = [] }) {
  const points = spark.filter((v) => v != null);
  let path = '';
  if (points.length > 1) {
    const max = Math.max(...points);
    const min = Math.min(...points);
    const range = max - min || 1;
    path = points
      .map((v, i) => `${i ? 'L' : 'M'}${((i / (points.length - 1)) * 100).toFixed(2)},${(28 - ((v - min) / range) * 24).toFixed(2)}`)
      .join(' ');
  }
  return (
    <div className={`kpi kpi-${tone}`}>
      <span className="kpi-label">{label}</span>
      <span className="kpi-value mono">
        {value}
        {unit && <small>{unit}</small>}
      </span>
      {hint && <span className="kpi-hint">{hint}</span>}
      {path && (
        <svg className="kpi-spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
          <path d={`${path} L100,30 L0,30 Z`} className="spark-fill" />
          <path d={path} className="spark-line" />
        </svg>
      )}
    </div>
  );
}
