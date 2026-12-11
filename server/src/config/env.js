import 'dotenv/config';

const num = (v, d) => (v === undefined || v === '' ? d : Number(v));

export const config = {
  port: num(process.env.PORT, 4000),
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/packetscope',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  feedPort: num(process.env.FEED_PORT, 9100),
  // set to "false" to run exchange-sim yourself in another terminal
  spawnExchange: process.env.SPAWN_EXCHANGE !== 'false',
  recoveryPort: num(process.env.RECOVERY_PORT, 9101),
  retentionMinutes: num(process.env.RETENTION_MINUTES, 60),
  // max time a packet waits in the write buffer before a batch is sent
  dbFlushMs: num(process.env.DB_FLUSH_MS, 10),
  sim: {
    rate: num(process.env.SIM_RATE, 200),
  },
};
