import { MsgType, SYMBOLS } from '../../../shared/protocol.js';

// Top-of-book + last trade per symbol. Prices stay in paise internally.
export class OrderBook {
  constructor() {
    this.books = SYMBOLS.map((symbol) => ({
      symbol,
      bid: null,
      bidQty: 0,
      ask: null,
      askQty: 0,
      last: null,
      lastQty: 0,
      lastSide: null,
      open: null,
      volume: 0,
      turnover: 0,
      trades: 0,
      updates: 0,
      updatedAt: null,
    }));
  }

  apply(msg) {
    const b = this.books[msg.symbolId];
    if (!b) return;
    b.updates += 1;
    b.updatedAt = msg.exchTs;
    if (msg.type === MsgType.QUOTE) {
      b.bid = msg.bidPx;
      b.bidQty = msg.bidQty;
      b.ask = msg.askPx;
      b.askQty = msg.askQty;
    } else if (msg.type === MsgType.TRADE) {
      if (b.open === null) b.open = msg.price;
      b.last = msg.price;
      b.lastQty = msg.qty;
      b.lastSide = msg.side;
      b.volume += msg.qty;
      b.turnover += msg.price * msg.qty;
      b.trades += 1;
    }
  }

  snapshot() {
    return this.books.map((b) => ({
      ...b,
      vwap: b.volume ? Math.round(b.turnover / b.volume) : null,
      changePct: b.open && b.last ? ((b.last - b.open) / b.open) * 100 : 0,
    }));
  }
}
