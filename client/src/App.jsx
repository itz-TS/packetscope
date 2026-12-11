import { Route, Routes, useLocation } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import LiveFlow from './pages/LiveFlow';
import Explorer from './pages/Explorer';
import Analytics from './pages/Analytics';
import Gaps from './pages/Gaps';

const TITLES = {
  '/': 'Live flow',
  '/explorer': 'Packet explorer',
  '/analytics': 'Latency analytics',
  '/gaps': 'Gaps & recovery',
};

export default function App() {
  const { pathname } = useLocation();
  return (
    <div className="shell">
      <Sidebar />
      <div className="main">
        <TopBar title={TITLES[pathname] ?? 'PacketScope'} />
        <main className="content">
          <Routes>
            <Route path="/" element={<LiveFlow />} />
            <Route path="/explorer" element={<Explorer />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/gaps" element={<Gaps />} />
            <Route path="*" element={<p className="muted">Page not found.</p>} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
