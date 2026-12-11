const STATUS_LABEL = {
  open: 'detected',
  recovering: 'retransmit requested',
  recovered: 'recovered',
  reordered: 'reordered',
  lost: 'lost',
  partial: 'partly lost',
};

export function GapStatus({ status }) {
  return <span className={`gap-status gap-${status}`}>{STATUS_LABEL[status] ?? status}</span>;
}

export default function GapFeed({ gaps, limit = 12 }) {
  if (!gaps.length) {
    return (
      <div className="gap-empty">
        <span className="ok-ring" />
        <p>No gaps. The feed is clean.</p>
        <p className="muted">Turn up packet loss or jitter in the exchange controls to see recovery in action.</p>
      </div>
    );
  }
  return (
    <ul className="gap-feed">
      {gaps.slice(0, limit).map((g) => (
        <li key={`${g.session}:${g.from}`}>
          <GapStatus status={g.status} />
          <span className="mono">
            seq {g.from}
            {g.to !== g.from && `–${g.to}`}
          </span>
          <span className="muted">
            {g.size} msg{g.size > 1 ? 's' : ''}
          </span>
          <span className="mono gap-dur">{g.durationMs != null ? `${g.durationMs}ms` : '…'}</span>
        </li>
      ))}
    </ul>
  );
}
