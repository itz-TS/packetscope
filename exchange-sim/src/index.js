// Runs the simulated exchange. Normally the gateway forks this file and talks
// to it over IPC; it can also run on its own (FEED_PORT=... npm start).
import { Exchange } from './exchange.js';

const exchange = new Exchange({
  targetHost: process.env.FEED_HOST || '127.0.0.1',
  targetPort: Number(process.env.FEED_PORT) || 9100,
  recoveryPort: Number(process.env.RECOVERY_PORT) || 9101,
  config: process.env.SIM_RATE ? { rate: Number(process.env.SIM_RATE) } : {},
});

await exchange.start();
const ready = { type: 'ready', recoveryPort: exchange.recoveryPort, session: exchange.session };

if (process.send) {
  process.send(ready);
  process.on('message', (msg) => {
    if (msg?.type === 'configure') exchange.configure(msg.config);
  });
  setInterval(() => process.send({ type: 'stats', stats: exchange.snapshot() }), 500);
  process.on('disconnect', () => process.exit(0));
} else {
  console.log(`exchange-sim session=${ready.session} -> udp://${exchange.target.host}:${exchange.target.port}, recovery on ${ready.recoveryPort}`);
  setInterval(() => console.log(JSON.stringify(exchange.snapshot())), 5000);
}

const shutdown = () => {
  exchange.stop();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
