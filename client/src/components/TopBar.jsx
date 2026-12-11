import { useEffect, useState } from 'react';
import { useRealtime } from '../realtime/RealtimeProvider';
import { fmtNum } from '../lib/format';

function Pill({ label, state, detail }) {
  return (
    <span className={`pill pill-${state}`} title={detail}>
      <i className="dot" />
      {label}
      {detail && <em>{detail}</em>}
    </span>
  );
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="clock mono">{now.toLocaleTimeString('en-GB', { hour12: false })}</span>;
}

export default function TopBar({ title }) {
  const { connected, snapshot } = useRealtime();
  const ex = snapshot?.exchange;
  const exState = !ex ? 'idle' : ex.status === 'running' ? (ex.config?.paused ? 'warn' : 'ok') : 'crit';
  const dbOk = snapshot?.db === 'connected';

  return (
    <header className="topbar">
      <h1>{title}</h1>
      <div className="topbar-right">
        <Pill label="Exchange" state={exState} detail={ex ? (ex.config?.paused ? 'paused' : `${fmtNum(ex.config?.rate)}/s`) : 'external'} />
        <Pill label="Gateway" state={snapshot ? 'ok' : 'idle'} detail={snapshot ? `${fmtNum(snapshot.rates?.rx ?? 0)} rx/s` : undefined} />
        <Pill label="MongoDB" state={dbOk ? 'ok' : snapshot ? 'crit' : 'idle'} detail={snapshot?.db} />
        <Pill label="WebSocket" state={connected ? 'ok' : 'crit'} detail={connected ? 'live' : 'reconnecting'} />
        {ex?.session && <span className="session mono">session {ex.session}</span>}
        <Clock />
      </div>
    </header>
  );
}
