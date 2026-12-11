import { fork } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIG } from '../../../exchange-sim/src/exchange.js';

const SIM_ENTRY = fileURLToPath(new URL('../../../exchange-sim/src/index.js', import.meta.url));

/**
 * Runs exchange-sim as a child process and relays config changes to it over IPC.
 * The child is a separate OS process, so the UDP traffic between it and the
 * gateway is real (loopback) network I/O.
 */
export class ExchangeController extends EventEmitter {
  constructor({ feedPort, initialConfig = {} }) {
    super();
    this.feedPort = feedPort;
    this.config = { ...DEFAULT_CONFIG, ...initialConfig };
    this.status = 'stopped';
    this.stats = null;
    this.child = null;
  }

  start() {
    if (this.child) return Promise.resolve();
    this.status = 'starting';
    this.child = fork(SIM_ENTRY, [], {
      env: { ...process.env, FEED_PORT: String(this.feedPort), RECOVERY_PORT: '0' },
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('exchange-sim did not start within 5s')), 5000);
      this.child.on('message', (msg) => {
        if (msg.type === 'ready') {
          clearTimeout(timeout);
          this.status = 'running';
          this.session = msg.session;
          this.recoveryPort = msg.recoveryPort;
          this.child.send({ type: 'configure', config: this.config });
          this.emit('ready', msg);
          resolve();
        } else if (msg.type === 'stats') {
          this.stats = msg.stats;
        }
      });
      this.child.on('exit', (code) => {
        this.child = null;
        this.stats = null;
        const expected = this.status === 'stopping';
        this.status = 'stopped';
        this.emit('exit', code);
        if (!expected) {
          console.warn(`[exchange] exited unexpectedly (code ${code}), restarting in 1s`);
          setTimeout(() => this.start().catch((e) => console.error('[exchange]', e.message)), 1000);
        }
      });
    });
  }

  configure(patch) {
    const { burst, ...persistent } = patch;
    Object.assign(this.config, persistent);
    this.child?.send({ type: 'configure', config: patch });
    return this.config;
  }

  async stop() {
    if (!this.child) return;
    this.status = 'stopping';
    const exited = new Promise((r) => this.child.once('exit', r));
    this.child.kill('SIGTERM');
    await exited;
  }

  async restart() {
    await this.stop();
    await this.start();
  }

  info() {
    return { status: this.status, session: this.stats?.session ?? this.session ?? null, config: this.config, stats: this.stats };
  }
}
