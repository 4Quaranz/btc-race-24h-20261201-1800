// Snapback — a patient long-only cbBTC bot for make.fun's
// "Race a BTC trading bot live for 24 hours" (btc-race-24h-20261201-1800).
//
// Why wait: a full-size round trip on 1-minute cbBTC bars costs about
// 26 bps in fees, slippage and price impact, so a bot that trades every
// wiggle pays the pool more than the market pays it. On this
// competition's dev window (1,440 bars, BTC roughly $57,800-$61,400,
// start about $58,800, end about $60,500, +2.9%) the market drifts up
// in bursts with shallow pullbacks, so the edge is to buy the pullback
// after it has already turned, or to buy a real breakout — never to
// chase a falling price and never to sit in a flat position for hours.
//
//   - SNAPBACK BUY: price has dropped at least 1.5% below its trailing
//     8-hour high, and the turn is already visible: the trailing
//     15-minute return has stopped falling and the close sits at least
//     0.25% above the trailing 15-minute low. A washout that has bounced.
//   - BREAKOUT BUY: otherwise, a fresh trailing 3-hour high together
//     with a trailing 45-minute return above +0.5%. A genuine push,
//     not a one-minute spike.
//   - TRAILING STOP: sell everything if the close falls 1.2% below the
//     highest close since the buy filled.
//   - TAKE PROFIT: sell everything at +4.0% from the fill price.
//   - TIME STOP: sell everything if 600 bars have passed since the
//     buy filled without either exit firing — a stale position earns
//     nothing and only risks the next slide.
//   - HARD EXIT: sell everything at batch 1420 at the latest.
//
// Limits: at most 8 round trips, no new entries after batch 1350.
// All arithmetic is integer (bigint) on raw price units — no clock,
// no environment, no randomness — so two runs on the same data
// produce the same orders byte for byte.

import { runBars, type BarsState, type Batch, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const MAX_SLIPPAGE_BPS = 500;

// Entry gates (basis points).
const SNAPBACK_DROP_BPS = 150; // 1.5% below the trailing 480-bar high
const BOUNCE_15M_BPS = 0; // trailing 15-min return must not be falling
const OFF_LOW_15M_BPS = 25; // close must sit 0.25% above the 15-min low
const BREAKOUT_45M_BPS = 50; // breakout needs a +0.5% trailing 45 minutes

// Exit gates (basis points / bars).
const TRAIL_BPS = 120; // 1.2% trailing stop below the peak since entry
const TAKE_PROFIT_BPS = 400; // +4.0% from the fill price
const TIME_STOP_BARS = 600; // give up on a stale position after 600 bars

const MAX_ROUND_TRIPS = 8;
const LAST_ENTRY_SEQ = 1350;
const HARD_EXIT_SEQ = 1420;
const HIGH_480 = 480;
const HIGH_180 = 180;

const closes: bigint[] = [];
let boughtAt: bigint | null = null;
let boughtSeq = 0;
let bestSinceBuy: bigint | null = null;
let trips = 0;
let sellPending = false;

function bpsChange(now: bigint, then: bigint): bigint {
  // (now - then) / then in basis points, integer-truncated.
  return ((now - then) * 10000n) / then;
}

function windowExtreme(n: number, pickHigh: boolean): bigint | null {
  if (closes.length < n) return null;
  let best = closes[closes.length - n];
  for (let i = closes.length - n + 1; i < closes.length; i++) {
    const c = closes[i]!;
    if (pickHigh ? c > best : c < best) best = c;
  }
  return best;
}

function trailingReturn(n: number): bigint | null {
  if (closes.length < n + 1) return null;
  return bpsChange(closes[closes.length - 1]!, closes[closes.length - 1 - n]!);
}

await runBars({
  onBatch(state: BarsState, batch: Batch) {
    if (state.warmingUp) return [];

    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar !== undefined) closes.push(BigInt(bar.c));

    const held = state.positions.get(SYMBOL);
    const qty = held !== undefined ? held.qty : 0n;

    // A sell the market refused must be retried, not waited on forever.
    if (batch.fills.some((f) => f.symbol === SYMBOL && f.side === 'sell' && f.status === 'rejected')) {
      sellPending = false;
    }

    // Learn the fill price of a buy that landed on this batch.
    if (qty > 0n && boughtAt === null) {
      const fill = batch.fills.find(
        (f) => f.symbol === SYMBOL && f.side === 'buy' && f.status === 'filled',
      );
      if (fill !== undefined) {
        boughtAt = BigInt(fill.price);
        bestSinceBuy = boughtAt;
        boughtSeq = state.seq;
      } else if (state.close(SYMBOL) !== null) {
        boughtAt = state.close(SYMBOL);
        bestSinceBuy = boughtAt;
        boughtSeq = state.seq;
      }
    }

    const close = state.close(SYMBOL);
    if (close === null) return [];

    // ---- exits -------------------------------------------------------
    if (qty > 0n && boughtAt !== null) {
      if (bestSinceBuy !== null && close > bestSinceBuy) bestSinceBuy = close;
      const peak = bestSinceBuy ?? close;
      const downFromPeak = bpsChange(peak, close); // positive when below peak
      const gain = bpsChange(close, boughtAt);
      const stopHit = downFromPeak >= BigInt(TRAIL_BPS);
      const profitHit = gain >= BigInt(TAKE_PROFIT_BPS);
      const stale = state.seq - boughtSeq >= TIME_STOP_BARS;
      const hardExit = state.seq >= HARD_EXIT_SEQ;
      if ((stopHit || profitHit || stale || hardExit) && !sellPending) {
        sellPending = true;
        trips += 1;
        const order: SellInput = {
          side: 'sell',
          symbol: SYMBOL,
          qty,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
        };
        return [order];
      }
      return [];
    }

    // The sell decided last batch has not landed yet; wait for it.
    if (sellPending) {
      if (qty === 0n) {
        sellPending = false;
        boughtAt = null;
        bestSinceBuy = null;
      }
      return [];
    }
    // Position closed by the harness (flatten / fill): reset entry state.
    if (qty === 0n && boughtAt !== null) {
      boughtAt = null;
      bestSinceBuy = null;
    }

    // ---- entries -----------------------------------------------------
    if (trips >= MAX_ROUND_TRIPS) return [];
    if (state.seq > LAST_ENTRY_SEQ) return [];
    if (state.cash <= 0n) return [];

    const high480 = windowExtreme(HIGH_480, true);
    const high180 = windowExtreme(HIGH_180, true);
    const low15 = windowExtreme(15, false);
    const ret15 = trailingReturn(15);
    const ret45 = trailingReturn(45);
    if (high480 === null || high180 === null || low15 === null || ret15 === null || ret45 === null) return [];

    const dropBps = bpsChange(high480, close); // positive when below the high
    const offLowBps = bpsChange(close, low15); // positive when above the low
    const isSnapback = dropBps >= BigInt(SNAPBACK_DROP_BPS) && ret15 >= BigInt(BOUNCE_15M_BPS) && offLowBps >= BigInt(OFF_LOW_15M_BPS);
    const isBreakout = close >= high180 && ret45 >= BigInt(BREAKOUT_45M_BPS) && dropBps < BigInt(SNAPBACK_DROP_BPS);

    if (!isSnapback && !isBreakout) return [];

    const room = state.weightRoom(SYMBOL);
    const spend = state.cash < room ? state.cash : room;
    if (spend < BigInt(state.hello.fees.min_notional_quote_units)) return [];
    const order: BuyInput = {
      side: 'buy',
      symbol: SYMBOL,
      notional_quote_units: spend,
      max_slippage_bps: MAX_SLIPPAGE_BPS,
    };
    return [order];
  },
});
