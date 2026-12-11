import http from 'node:http';
import { config } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { createApp } from './app.js';
import { Packet } from './models/Packet.js';
import { Gateway } from './feed/Gateway.js';
import { ExchangeController } from './exchange/ExchangeController.js';
import { MetricsHub } from './metrics/MetricsHub.js';
import { attachRealtime } from './realtime/socket.js';

async function main() {
  await connectDB(config.mongoUri);
  await Packet.init(); // make sure indexes (incl. TTL) exist before the firehose starts

  const gateway = new Gateway({
    feedPort: config.feedPort,
    recoveryPort: config.recoveryPort,
    collection: Packet.collection,
    dbFlushMs: config.dbFlushMs,
  });
  await gateway.start();
  console.log(`[feed] listening on udp://127.0.0.1:${gateway.feedPort}`);

  let exchange = null;
  if (config.spawnExchange) {
    exchange = new ExchangeController({ feedPort: gateway.feedPort, initialConfig: config.sim });
    exchange.on('ready', ({ recoveryPort, session }) => {
      gateway.setRecoveryPort(recoveryPort);
      console.log(`[exchange] session ${session} up, retransmit server on udp ${recoveryPort}`);
    });
    await exchange.start();
  }

  const hub = new MetricsHub({ gateway, exchange });
  hub.start();

  const app = createApp({ hub, exchange, clientOrigin: config.clientOrigin });
  const server = http.createServer(app);
  attachRealtime(server, { gateway, hub, clientOrigin: config.clientOrigin });
  server.listen(config.port, () => console.log(`[api] http://localhost:${config.port}`));

  let closing = false;
  const shutdown = async (signal) => {
    if (closing) return;
    closing = true;
    console.log(`\n${signal}: shutting down`);
    hub.stop();
    await exchange?.stop();
    await gateway.close(); // flushes whatever is still queued for Mongo
    server.close();
    await disconnectDB();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Failed to start:', err.message);
  process.exit(1);
});
