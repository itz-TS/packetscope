import { useCallback, useState } from 'react';
import Panel from '../components/Panel';
import KpiCard from '../components/KpiCard';
import PipelineView from '../components/PipelineView';
import LiveTail from '../components/LiveTail';
import MarketTicker from '../components/MarketTicker';
import GapFeed from '../components/GapFeed';
import ExchangeControls from '../components/ExchangeControls';
import TraceDrawer from '../components/TraceDrawer';
import { LatencyBreakdownChart, ThroughputChart } from '../components/charts';
import { useRealtime } from '../realtime/RealtimeProvider';
import { fmtUs, fmtNum } from '../lib/format';

export default function LiveFlow() {
  const { snapshot, series, gaps } = useRealtime();
  const [selected, setSelected] = useState(null);
  const close = useCallback(() => setSelected(null), []);

  if (!snapshot) {
    return (
      <div className="boot">
        <div className="boot-spinner" />
        <p>Connecting to the gateway…</p>
        <p className="muted">Make sure the server is running (cd server &amp;&amp; npm run dev).</p>
      </div>
    );
  }

  const h = snapshot.hops;
  const c = snapshot.counters;
  const last = (key) => series.map((p) => p[key]).slice(-60);
  const gapsTotal = c.gapsRecovered + c.gapsReordered + c.gapsLost;

  return (
    <div className="page">
      <div className="kpis">
        <KpiCard label="Throughput" value={fmtNum(snapshot.rates.rx ?? 0)} unit="msg/s" hint={`${fmtNum(c.released)} total`} spark={last('rx')} tone="violet" />
        <KpiCard label="Exchange → MongoDB p99" value={fmtUs(h.ingest.p99)} hint={`p50 ${fmtUs(h.ingest.p50)}`} spark={last('ingest_p99')} tone="cyan" />
        <KpiCard label="Exchange → browser p99" value={fmtUs(h.e2e.p99)} hint={`${fmtNum(c.acked)} traces closed`} spark={last('e2e_p99')} tone="pink" />
        <KpiCard label="Network p99" value={fmtUs(h.network.p99)} hint={`p50 ${fmtUs(h.network.p50)}`} spark={last('network_p99')} tone="indigo" />
        <KpiCard
          label="Gaps recovered"
          value={`${fmtNum(c.gapsRecovered + c.gapsReordered)}/${fmtNum(gapsTotal)}`}
          hint={c.lostMsgs ? `${c.lostMsgs} msgs lost` : 'no data lost'}
          tone={c.lostMsgs ? 'red' : 'green'}
        />
        <KpiCard label="Mongo write queue" value={fmtNum(snapshot.gauges.dbQueue)} hint={`last batch ${snapshot.gauges.dbBatchMs}ms`} spark={last('db_p99')} tone="green" />
      </div>

      <Panel title="Packet journey" subtitle="exchange → network → gateway → MongoDB → WebSocket → this browser, live" className="panel-hero">
        <PipelineView onSelectPacket={setSelected} />
      </Panel>

      <div className="grid-2">
        <Panel title="Where the time goes" subtitle="p50 per hop, stacked (exchange → MongoDB)">
          <LatencyBreakdownChart series={series} />
        </Panel>
        <Panel title="Throughput vs tail latency" subtitle="msgs/s received and ingest p99">
          <ThroughputChart series={series} />
        </Panel>
      </div>

      <div className="grid-main">
        <Panel title="Live tail" subtitle="click a row for its full trace" bodyClassName="flush">
          <LiveTail onSelect={setSelected} />
        </Panel>
        <div className="stack">
          <Panel title="Exchange controls" subtitle="change the feed while it runs">
            <ExchangeControls exchange={snapshot.exchange} />
          </Panel>
          <Panel title="Gaps & recovery" subtitle="sequence gaps detected by the gateway">
            <GapFeed gaps={gaps} />
          </Panel>
        </div>
      </div>

      <Panel title="Market" subtitle="order book state built from the feed">
        <MarketTicker market={snapshot.market} />
      </Panel>

      <TraceDrawer packet={selected} onClose={close} />
    </div>
  );
}
