# PacketScope

**Real-time observability for a market-data feed.** A simulated exchange sends binary market data over UDP. A feed gateway receives it, restores sequence order, recovers lost packets, builds an order book, persists every packet to MongoDB and streams samples to the browser. PacketScope timestamps every packet at **every hop** and shows the whole journey live: where the time goes, which packets were slow, which ones had to be recovered, and the raw bytes on the wire.

Think of it as a small Datadog APM for a trading feed handler, built on the MERN stack.

![Live flow](docs/screenshots/01-live-flow.png)

---

## Why

In trading systems the question is always *"where did the latency come from?"* The exchange, the network, our decoder, the sequencer waiting on a gap, the database, or the fan-out to users? Averages hide it. You need per-packet timestamps at every stage, and percentiles.

PacketScope builds that whole path end to end and makes it visible. The moving parts are real, not a front-end animation over fake numbers:

- The exchange runs as a **separate OS process** and sends real UDP datagrams.
- Packet loss, jitter and reordering are injected on the wire, and the gateway really detects the gaps and recovers them with **retransmission requests**.
- Every packet is persisted to MongoDB with all its timestamps. The browser reports when *it* received a packet, so the stored trace covers the whole path.

## Features

**Live flow**
- **Animated packet journey.** Each dot is a real sampled packet replaying its *measured* latency per hop (log-scaled so µs and ms hops are both visible). Click a dot to open its trace.
- **Per-hop health.** Each link turns green, amber or red from its live p99, and each node shows p50/p99 and queue depths.
- **KPIs with sparklines:** throughput, exchange → MongoDB p99, exchange → browser p99, network p99, gap recovery ratio, Mongo write queue.
- **"Where the time goes":** a stacked p50 per hop, plus throughput vs tail latency.
- **Live tail** of packets with latency bars. It pauses while you hover so you can click a row.
- **Exchange controls:** change message rate, packet loss, link latency and jitter while the feed runs. Presets ("Lossy WAN", "Market open"), an 8× burst, and a restart with a new session.
- **Gap feed and market ticker** (top of book, last trade, VWAP, volume per symbol).

**Trace view**
- Datadog-style **waterfall** of all 8 hops.
- Absolute timestamps (µs) and the delta between stages.
- **Annotated hex dump** of the original 56-byte UDP frame. Hover a field to decode it (e.g. `seq = 63528`).

**Packet explorer**: search MongoDB by symbol, type, recovered or not, minimum latency, seq range and time window. Sort newest or slowest first.

**Analytics**: latency histogram (`$bucket`), per-symbol breakdown (`$group`), average time per hop, and per-second metric history, all aggregated in MongoDB.

**Gaps & recovery**: every gap with its outcome (`reordered`, `recovered`, `partial`, `lost`) and time to resolve.

| | |
|---|---|
| ![Trace](docs/screenshots/02-trace.png) | ![Analytics](docs/screenshots/04-analytics.png) |
| ![Explorer](docs/screenshots/03-explorer.png) | ![Gaps](docs/screenshots/05-gaps.png) |

Full live page: [docs/screenshots/01b-live-flow-full.png](docs/screenshots/01b-live-flow-full.png)

## Architecture

```mermaid
flowchart LR
  subgraph EX[exchange-sim · child process]
    ME[market model<br/>random walk] --> TX[UDP sender<br/>loss / jitter / burst]
    RB[(ring buffer<br/>64k frames)] -.-> RT[retransmit server]
  end

  TX == "UDP 56-byte frames" ==> RX
  RT == "UDP resend" ==> RX
  SQ -. "retransmit request" .-> RT

  subgraph GW[server · Node.js]
    RX[UDP receiver] --> DEC[decoder] --> SQ[sequencer<br/>reorder + gap recovery] --> OB[order book]
    OB --> W[batched writer]
    W --> S[sampler]
    S --> IO[socket.io]
    MH[metrics hub<br/>p50/p90/p99 windows] --> IO
    API[Express REST API]
  end

  W == insertMany ==> DB[(MongoDB<br/>packets · gaps · metrics)]
  API --> DB
  IO == WebSocket ==> UI[React dashboard]
  UI -. "ack: received at" .-> IO
  UI -- REST --> API
```

### A packet's life, and the timestamps it collects

| ts | stamped when | hop (latency = this ts − previous) |
|---|---|---|
| `exch` | the exchange's matching engine creates the event | |
| `send` | the frame leaves the exchange | **exchange** (or **retransmit** for recovered packets) |
| `rx` | the gateway's UDP socket hands it to us | **network** |
| `decode` | the binary frame is parsed | **decode** |
| `seq` | the sequencer releases it in order | **sequencer** (time held behind a gap) |
| `book` | the order book is updated | **book** |
| `db` | MongoDB acknowledges the batch insert | **db** |
| `ws` | it's pushed on the WebSocket (sampled packets) | **publish** |
| `ui` | the browser receives it and acks back | **delivery** |

All timestamps are µs since epoch from `performance.timeOrigin + performance.now()`. Every process runs on one host, so the clocks agree to within a few µs (I measured < 1 ms between Chrome and Node).

### Wire protocol

Fixed 56-byte little-endian frames ([`shared/protocol.js`](shared/protocol.js)), shared by the exchange and the gateway:

| offset | size | field |
|---|---|---|
| 0 | 2 | magic `0x5053` |
| 2 | 1 | version |
| 3 | 1 | msgType: 1 quote, 2 trade, 3 heartbeat |
| 4 | 1 | flags: bit0 = retransmission |
| 6 | 2 | symbolId |
| 8 | 4 | session (changes when the exchange restarts) |
| 16 | 8 | seq |
| 24 | 8 | exchTs (µs) |
| 32 | 8 | sendTs (µs) |
| 40 | 16 | body: quote `bidPx bidQty askPx askQty` / trade `price qty side` / heartbeat `nextSeq` |

### Gap detection and recovery

[`server/src/feed/sequencer.js`](server/src/feed/sequencer.js):

1. In-order packets are released immediately.
2. A packet that jumps ahead opens a **gap**. Packets after the hole are held in `pending`.
3. If the missing seq arrives within the **reorder window** (20 ms), the gap was just `reordered`.
4. Otherwise the gateway sends a **retransmit request** to the exchange, which resends the frames from its ring buffer with the retransmit flag set. When they arrive, the gap is `recovered`.
5. If recovery takes longer than 1 s, the missing seqs are declared `lost` (or `partial`) and the stream moves on.
6. Heartbeats carry the exchange's next seq, so a gap at the *end* of the stream is caught too. Duplicates are dropped. A new session id resets everything.

### Getting data to MongoDB without slowing the feed

- **Batched writes** ([`PacketWriter`](server/src/store/PacketWriter.js)): `insertMany` every 10 ms or 1000 docs, whichever comes first, with one insert in flight at a time. The queue depth is shown on the dashboard.
- After the ack, a single **pipeline `updateMany`** stores `ts.db` and derives `lat.db`/`lat.ingest` from each document's own fields. That's one extra round trip per batch, not per packet. Sampled packets are pushed to browsers *before* that update, so it doesn't count toward fan-out latency.
- Writes use the native collection (`Packet.collection`) to skip Mongoose document overhead on the hot path. Reads and aggregations go through Mongoose.
- Indexes: unique `{session, seq}`, TTL on `createdAt` (default 60 min), `lat.ingest` (for "slowest first"), and `{symbol, createdAt}`.

### Sampling

Every packet is stored, but browsers get a **sample** of about 40 packets/s (token bucket). Recovered packets and packets slower than the current p99 are always sent, a simple form of tail-based sampling. That keeps the WebSocket and the animation light at thousands of msgs/s without hiding the interesting packets.

## Tech stack

| | |
|---|---|
| Frontend | React 19, React Router 7, Vite, Recharts, Canvas 2D, socket.io-client |
| Backend | Node.js 22, Express 5, socket.io, `node:dgram` (UDP), `child_process.fork` + IPC |
| Database | MongoDB with Mongoose 9: aggregation (`$facet`, `$bucket`, `$group`), pipeline updates, TTL indexes |
| Validation | zod, on REST bodies, query params and WebSocket acks |
| Testing | Jest, Supertest and mongodb-memory-server (server); Vitest and Testing Library (client) |
| CI | GitHub Actions (lint, tests and build) |

## Project structure

```
packetscope/
├── shared/protocol.js           binary frame encode/decode (used by both sides)
├── exchange-sim/src/            the simulated exchange (separate process)
│   ├── market.js                random-walk quotes and trades
│   ├── exchange.js              UDP sender, loss/jitter/burst, retransmit server
│   └── index.js                 entry point, IPC with the gateway
├── server/src/
│   ├── feed/                    Gateway (pipeline), Sequencer, OrderBook, hop definitions
│   ├── store/PacketWriter.js    batched MongoDB writer
│   ├── metrics/                 latency windows (percentiles) + MetricsHub
│   ├── exchange/                spawns and controls exchange-sim
│   ├── realtime/socket.js       socket.io events
│   ├── models/                  Packet, Gap, MetricSnapshot
│   ├── controllers/ routes/ validators/ middleware/
│   └── server.js                wires it all together
└── client/src/
    ├── realtime/                socket provider (state + packet bus for the canvas)
    ├── components/              PipelineView, TraceDrawer, HexDump, LiveTail, ...
    ├── pages/                   LiveFlow, Explorer, Analytics, Gaps
    └── lib/                     formatting, pipeline layout, frame layout, API client
```

## Getting started

**Prerequisites**
- Node.js 20+
- MongoDB, any of:
  - local [MongoDB Community Server](https://www.mongodb.com/try/download/community)
  - `docker compose up -d` (uses the included `docker-compose.yml`)
  - a free [MongoDB Atlas](https://www.mongodb.com/cloud/atlas) cluster (put its `mongodb+srv://` URI in `server/.env`)

**Run**

```bash
git clone https://github.com/itz-TS/packetscope.git
cd packetscope
npm run setup                       # installs root, server and client deps
cp server/.env.example server/.env  # defaults work with a local MongoDB
npm run dev                         # starts API + exchange + web app
```

Open **http://localhost:5173**. Within a second you should see packets flowing.

Things to try:
1. Click **Lossy WAN** in *Exchange controls*. Amber (recovered) packets appear, the sequencer node lights up, and the *Gaps & recovery* feed fills.
2. Click **Burst ×8** and watch throughput and the Mongo write queue jump.
3. Click any moving dot, or any row in the live tail, to open its trace and hex dump.
4. On **Packet explorer**, choose *Slowest first* to find the worst packets of the last 15 minutes.

`npm run dev` runs two processes: the server (which forks the exchange simulator) and Vite. Ctrl-C stops all of them.

### Configuration (`server/.env`)

| var | default | |
|---|---|---|
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/packetscope` | |
| `PORT` | `4000` | REST + WebSocket |
| `FEED_PORT` | `9100` | UDP port the gateway listens on |
| `SIM_RATE` | `200` | starting message rate (change it live in the UI) |
| `DB_FLUSH_MS` | `10` | max time a packet waits before its batch is written |
| `RETENTION_MINUTES` | `60` | TTL for stored packets |
| `SPAWN_EXCHANGE` | `true` | set `false` to run `exchange-sim` yourself (`cd exchange-sim && FEED_PORT=9100 npm start`) |
| `CLIENT_ORIGIN` | `http://localhost:5173` | CORS |

### API

| method | path | |
|---|---|---|
| GET | `/api/health` | db + exchange status |
| GET | `/api/live` | latest metrics snapshot |
| GET | `/api/packets` | `?symbol&type&recovered&sampled&seqFrom&seqTo&minLatencyUs&minutes&sort=recent\|slowest&page&limit` |
| GET | `/api/packets/:session/:seq` | one packet with raw hex and waterfall spans |
| GET | `/api/sessions` | exchange sessions seen |
| GET | `/api/gaps` | `?status&limit` |
| GET | `/api/analytics/latency` | `?minutes`: histogram, per-symbol, per-hop averages |
| GET | `/api/metrics/history` | `?minutes`: per-second snapshots |
| GET / PATCH | `/api/exchange` | read or change `{ rate, lossPct, latencyMs, jitterMs, paused }` |
| POST | `/api/exchange/burst` | 8× rate for 5 s |
| POST | `/api/exchange/restart` | new exchange session |

WebSocket events: `hello`, `metrics` (2/s), `packets` (sampled, batched), `gap`, `session-reset`. The client sends `ack` with its receive timestamps.

Errors always look like `{ "error": { "message", "details": [{ "field", "message" }] } }`.

## Testing

```bash
npm test     # server (41 tests) + client (12 tests)
```

- **Protocol:** encode/decode round trips, in-place timestamp patching, malformed frames.
- **Sequencer:** in order, late join, reorder within the window, retransmit → recovered, timeout → lost, partial recovery, several gaps settling in order, duplicates, tail gap from a heartbeat, session reset.
- **Gateway integration:** a fake exchange sends over **real UDP** to the gateway with an in-memory MongoDB. It checks stage timestamps are monotonic, that a dropped packet is recovered through a real retransmit request, that browser acks close the trace (and forged or repeated acks are ignored), and that garbage datagrams don't crash anything.
- **REST API:** filters, validation errors, 404/400, the `$facet` analytics and its cache, exchange control validation, 503 when the exchange runs externally.
- **Client:** formatting, waterfall span building, frame layout, and HexDump decoding on hover.

> mongodb-memory-server downloads MongoDB 7, which needs a CPU with AVX. On older CPUs or VMs without AVX, run the server tests with `MONGOMS_VERSION=4.4.29` (add `MONGOMS_DISTRO=rhel-8.2` on RHEL-like systems).

## Performance notes

Measured on the dev box at 400 msg/s with 1.5% loss and 2 ms jitter:

| hop | p50 |
|---|---|
| decode | ~15 µs |
| sequencer (no gap) | ~3 µs |
| order book | ~4 µs |
| network (loopback + jitter) | ~1.2 ms |
| MongoDB batch | ~7 ms |
| WebSocket publish | ~30 µs |

Of more than 1,000 gaps in that run, every one was reordered or recovered, and no data was lost.

- **The dashboard was slowing down its own measurements.** At first the browser hop showed a 200 ms+ p50. A CPU profile showed the main thread almost never idle: per-particle `shadowBlur` on the canvas, `toLocaleString()` creating a new `Intl` formatter for every table cell, and every live-tail row re-rendering twice a second. Pre-rendered glow sprites, cached formatters and memoised rows took median frame time from **108 ms to 17 ms**. The browser hop for a sample packet dropped to under 1 ms.
- **Analytics** scans every packet in the time window. 15 minutes at 400 msg/s is ~360k docs and takes ~2.5 s on the test box. The pipeline projects only the needed fields before `$facet`, and results are cached for 5 s.

## Known limitations

- **No hardware timestamps.** `rx` is taken when Node's UDP socket delivers the datagram, not on the NIC. Real feed handlers use `SO_TIMESTAMPING`/PTP, which Node can't access. The schema has room to add them.
- **Single host assumed.** Cross-process latencies are only meaningful because every process shares a clock. On separate machines you'd need PTP/NTP sync and a recorded clock offset.
- **The exchange is simulated.** The protocol is a small custom binary format, not a real exchange spec, and "network" is loopback plus injected delay.
- **One gateway, no failover.** A restarted gateway starts a fresh sequencer and treats the next packet as the start of the stream.
- **Sampling.** Only sampled packets get `ws`/`ui` timestamps, so the browser leg of the trace exists for about 40 packets/s plus every recovered or slow one.
- **Analytics cost** grows with the time window (see above). For long windows I'd pre-aggregate into per-second rollups instead of scanning raw packets.
- **No authentication.** Anyone who can reach the server can change the exchange settings. Fine for a local tool, not for a shared deployment.
- **Large client bundle** (Recharts). Route-level code splitting would help.

## AI development experience (Code0)

| # | Task | How Code0 helped | What I verified myself | Outcome |
|---|------|------------------|------------------------|---------|
| 1 | Understand `server/src/feed/sequencer.js` | Explained how the sequencer handles out-of-order packets, detects missing sequence numbers, buffers incoming packets, requests retransmission, and declares packets lost after a timeout. | Reviewed the explanation against the sequencer implementation, including the handling of missing packets and buffered packets. | Gained a clearer understanding of packet sequencing, gap detection, retransmission, and recovery. |
| 2 | Write tests for `server/src/metrics/LatencyWindow.js` | Generated a Jest test file covering p50/p99 percentile calculations, nearest-rank logic, ring-buffer wraparound, stale entries, and edge cases. | Ran `npm test`. Confirmed that some existing test suites passed. Identified an incorrect expectation in the generated wraparound test, and MongoDB setup timeouts affecting the API and gateway tests. | Generated additional test coverage and identified issues requiring correction. Full test verification remains pending. |
| 3 | Add a `?symbol=` filter to `GET /api/packets` | Inspected the packet controller, Zod schemas, and existing Supertest tests. Identified that symbol filtering, validation against known symbols, and test coverage were already implemented. | Reviewed the existing controller logic, Zod validation, and Supertest cases for valid and invalid symbols. | Confirmed that the requested functionality was already present. Code0 avoided unnecessary duplicate changes. |
| 4 | Performance review of `server/src/store/PacketWriter.js` | Reviewed batch flushing using `insertMany` and `updateMany`. Identified potential risks involving queue overflow, sequential database operations, duplicate-key handling, timestamp consistency, batch sizing, retries, and atomicity. | Examined the suggested risks against the existing implementation and considered which improvements were appropriate for reliability and performance. | Identified potential bottlenecks and data-consistency risks, along with possible improvements such as back-pressure, retry handling, and better error management. |
