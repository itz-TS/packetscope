import { MsgType, SYMBOLS } from '../../shared/protocol.js';

// Rough starting prices in paise so the ticker looks plausible.
const START_PRICES = [292000, 412000, 188000, 172000, 128000, 81000, 47000, 365000];

// Very small market model: each symbol does a random walk around its mid,
// quotes straddle the mid with a 1-3 tick spread, trades print at the touch.
export class Market {
  constructor(rng = Math.random) {
    this.rng = rng;
    this.mids = START_PRICES.slice(0, SYMBOLS.length);
  }

  next() {
    const symbolId = Math.floor(this.rng() * SYMBOLS.length);
    const tick = 5; // 5 paise
    const drift = Math.round((this.rng() - 0.5) * 6) * tick;
    this.mids[symbolId] = Math.max(1000, this.mids[symbolId] + drift);
    const mid = this.mids[symbolId];
    const halfSpread = (1 + Math.floor(this.rng() * 3)) * tick;

    if (this.rng() < 0.3) {
      const side = this.rng() < 0.5 ? 'B' : 'S';
      return {
        type: MsgType.TRADE,
        symbolId,
        price: side === 'B' ? mid + halfSpread : mid - halfSpread,
        qty: 1 + Math.floor(this.rng() * 500),
        side,
      };
    }
    return {
      type: MsgType.QUOTE,
      symbolId,
      bidPx: mid - halfSpread,
      bidQty: 1 + Math.floor(this.rng() * 2000),
      askPx: mid + halfSpread,
      askQty: 1 + Math.floor(this.rng() * 2000),
    };
  }
}
