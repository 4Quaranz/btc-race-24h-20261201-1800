[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/4Quaranz/btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/4Quaranz/btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

# btc-race-24h-20261201-1800 — Snapback cbBTC bot

Entry for make.fun "Race a BTC trading bot live for 24 hours"
($100, 50 places paid; entries close 18:00 UTC 2 Dec 2026, race runs
24 hours from 18:15 UTC).

## Strategy

Trade rarely on purpose. On 1-minute cbBTC bars a round trip costs
~26 bps in fees, slippage and price impact, so fast systems bleed
out. On the published dev window (1,440 bars, BTC roughly
$57,800–$61,400, start about $58,800 → end about $60,500, +2.9%)
the market drifts up in bursts with shallow pullbacks, so Snapback
buys the pullback only after it has already turned, or buys a real
breakout — never a falling price:

- **Snapback buy:** after price falls at least 1.5% below its trailing
  8-hour high, buy full size once the bounce is real — trailing
  15-minute return no longer falling and close at least 0.25% above
  the trailing 15-minute low. A washout recovery, not a falling knife.
- **Breakout buy:** a new trailing 3-hour high with the trailing
  45-minute return above +0.5%, when no snapback set up.
- **Trailing stop:** sell everything if the close falls 1.2% below
  the highest close since entry.
- **Take profit:** sell everything at +4% from the fill price.
- **Time stop:** sell everything if 600 bars pass since the buy
  filled without either exit firing — a stale position earns
  nothing and only risks the next slide.
- **Hard exit:** sell everything at batch 1420 at the latest.
- **Limits:** at most 8 round trips, no new entries after batch 1350.

All arithmetic is integer (bigint) on raw price units — no clock, no
environment, no randomness — so two runs on the same data produce
the same orders byte for byte.

## Files

- `main.ts` — the bot (Node 22, runs as `node /bot/main.ts`)
- `vendor/makefun-bars.ts` — byte-identical copy of the kit's
  bars-replay/v1 SDK shim

## Run it

```sh
node main.ts
```

(The bot speaks agent-fun/bars-replay/v1: NDJSON on stdin/stdout.
Grade it locally with the competition kit:
`node cli/makefun.mjs grade-local --kit <kit> --bot <repo> --driver process`.)

---

<sub>Entered on [make.fun](https://make.fun/?ref=lively-sparrow-66&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
