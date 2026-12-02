// cbBTC trend sentry: a selective, long-only trend follower for the agent-fun/bars-replay/v1 harness.
//
// Idea: on one-minute bars of an on-chain pool, short-horizon signals do not beat the ~15-26 bps a
// round trip costs, so this bot stays in cash by default and only rides clear multi-hour up-moves:
//   - Entry: EMA(60) of closes at least BAND above EMA(240), and the close above EMA(60).
//   - Exit (whole position): close under EMA(240) by BAND, or close TRAIL under the highest close
//     since entry (a trailing stop).
//   - After an exit it waits COOLDOWN bars before it may enter again (avoids whipsaw fees).
//   - Equity guard: once equity falls under GUARD of the starting capital it goes flat for good.
//   - No new trend entries in the last LATE_BARS bars of the 24 h window.
//   - Guaranteed trade: if nothing of its own has filled an hour before the end, it buys a tiny
//     2 USDC position (held to the final flatten) so the guardrail of >= 1 trade is always met.
//
// Determinism: no clock, no randomness, no files; all state comes from the harness messages.
// Speaks the protocol directly with Node's standard library only.

import { createInterface } from 'node:readline';

const FAST = 60;
const SLOW = 240;
const BAND = 0.004;
const TRAIL = 0.015;
const COOLDOWN = 30;
const GUARD = 0.975;
const LATE_BARS = 30;
const WINDOW_BARS = 1440;
const FALLBACK_AT = WINDOW_BARS - 60;
const FALLBACK_NOTIONAL = 2_000_000n; // 2 USDC in quote units
const BUY_SLIP_BPS = 40;
const SELL_SLIP_BPS = 1000;

interface Bar { symbol: string; t: number; o: string; h: string; l: string; c: string; o_depth: string[]; c_depth: string[] }
interface Fill { client_id: string; side: 'buy' | 'sell'; status: 'filled' | 'rejected'; reason: string | null; price: string; qty: string }
interface Position { symbol: string; qty: string; cost_quote_units: string }
interface Account { cash_quote_units: string; positions: Position[]; equity_quote_units: string }

type Order =
  | { side: 'buy'; client_id: string; symbol: string; notional_quote_units: string; max_slippage_bps: number }
  | { side: 'sell'; client_id: string; symbol: string; qty: string; max_slippage_bps: number };

class Ema {
  private value: number | null = null;
  private readonly alpha: number;
  constructor(span: number) { this.alpha = 2 / (span + 1); }
  update(x: number): number {
    this.value = this.value === null ? x : this.value + this.alpha * (x - this.value);
    return this.value;
  }
}

class Sentry {
  symbol = 'CBBTC';
  priceScale = 1;
  startCash = 0n;
  minNotional = 1_000_000n;
  firstClose = 0;
  private fast = new Ema(FAST);
  private slow = new Ema(SLOW);
  private seen = 0;
  private peak = 0;
  private cooldown = 0;
  private ownFills = 0;
  private halted = false;
  private dustOnly = false;

  hello(msg: any): void {
    const sym = msg.symbols[0];
    this.symbol = sym.symbol;
    this.priceScale = 10 ** sym.price_scale;
    this.startCash = BigInt(msg.capital.quote_units);
    this.minNotional = BigInt(msg.fees.min_notional_quote_units);
    this.firstClose = msg.first_close_ms;
  }

  decide(seq: number, t: number, bars: Bar[], fills: Fill[], account: Account): Order[] {
    for (const f of fills) {
      if (f.status !== 'filled' || f.client_id.startsWith('_')) continue;
      this.ownFills += 1;
      if (f.side === 'buy' && f.client_id.startsWith('f')) this.dustOnly = true;
      else if (f.side === 'buy') { this.dustOnly = false; this.peak = Number(f.price) / this.priceScale; }
    }
    const bar = bars.find((b) => b.symbol === this.symbol);
    const pos = account.positions.find((p) => p.symbol === this.symbol);
    const qty = pos ? BigInt(pos.qty) : 0n;
    const cash = BigInt(account.cash_quote_units);
    const equity = BigInt(account.equity_quote_units);
    const index = Math.round((t - this.firstClose) / 60_000); // 0 on the first bar
    if (!bar) return []; // a minute with no bar: nothing new to read

    const close = Number(bar.c) / this.priceScale;
    const ef = this.fast.update(close);
    const es = this.slow.update(close);
    this.seen += 1;

    if (!this.halted && equity * 1000n < this.startCash * BigInt(Math.round(GUARD * 1000))) this.halted = true;

    const orders: Order[] = [];
    if (qty > 0n && !this.dustOnly) {
      if (close > this.peak) this.peak = close;
      const trendBroken = this.seen >= SLOW && close < es * (1 - BAND);
      const stopped = close < this.peak * (1 - TRAIL);
      if (this.halted || trendBroken || stopped) {
        orders.push({ side: 'sell', client_id: `s${seq}`, symbol: this.symbol, qty: qty.toString(), max_slippage_bps: SELL_SLIP_BPS });
        this.cooldown = COOLDOWN;
      }
      return orders;
    }

    if (this.cooldown > 0) this.cooldown -= 1;
    const late = index >= WINDOW_BARS - LATE_BARS;
    const trendUp = this.seen >= SLOW && ef > es * (1 + BAND) && close > ef;
    if (!this.halted && !late && this.cooldown === 0 && trendUp && cash >= this.minNotional) {
      this.peak = 0; // set from the fill price
      orders.push({ side: 'buy', client_id: `b${seq}`, symbol: this.symbol, notional_quote_units: cash.toString(), max_slippage_bps: BUY_SLIP_BPS });
      return orders;
    }

    if (this.ownFills === 0 && qty === 0n && index >= FALLBACK_AT && cash >= FALLBACK_NOTIONAL) {
      orders.push({ side: 'buy', client_id: `f${seq}`, symbol: this.symbol, notional_quote_units: FALLBACK_NOTIONAL.toString(), max_slippage_bps: 200 });
    }
    return orders;
  }
}

const bot = new Sentry();
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  if (line.trim() === '') return;
  const msg = JSON.parse(line);
  if (msg.type === 'hello') {
    bot.hello(msg);
  } else if (msg.type === 'batch') {
    const orders = bot.decide(msg.seq, msg.t, msg.bars, msg.fills, msg.account);
    process.stdout.write(JSON.stringify({ type: 'reply', seq: msg.seq, orders }) + '\n');
  } else if (msg.type === 'done') {
    rl.close();
  }
});
