import { NavLink } from 'react-router-dom';
import Icon from './Icon';

const LINKS = [
  { to: '/', label: 'Live flow', icon: 'flow', end: true },
  { to: '/explorer', label: 'Packet explorer', icon: 'search' },
  { to: '/analytics', label: 'Analytics', icon: 'chart' },
  { to: '/gaps', label: 'Gaps & recovery', icon: 'alert' },
];

export default function Sidebar() {
  return (
    <aside className="sidebar">
      <div className="logo">
        <img src="/favicon.svg" alt="" width="30" height="30" />
        <div>
          <strong>PacketScope</strong>
          <span>feed observability</span>
        </div>
      </div>
      <nav>
        {LINKS.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} className="nav-link">
            <Icon name={l.icon} size={18} />
            <span>{l.label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="sidebar-foot">
        <span className="mono">MERN · UDP · WebSocket</span>
      </div>
    </aside>
  );
}
