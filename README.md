# cbbtc-trend-sentry

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/NMinh-123/cbbtc-trend-sentry/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/NMinh-123/cbbtc-trend-sentry/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

A selective multi-hour trend-following bot for Coinbase Wrapped BTC (cbBTC) on Solana, built for make.fun's bars-replay/v1 harness. Node 22 standard library only, deterministic.

- **Enter** (all in) when the 60-minute mean of closes is at least 0.4% above the 240-minute mean and the close is above the 60-minute mean.
- **Exit** (all out) when the close falls 0.4% below the 240-minute mean, or 1.5% below the highest close since entry.
- 30-minute cooldown after each exit, no new entries in the last 30 minutes, and a permanent stop if equity drops below 97.5% of the starting $1,000.
- If it has not traded by minute 1380 it buys a $2 position, so the race's one-trade minimum is always met.

Dev window (btc-race-24h-20261201-1800): +25.89 USDC net, 2 trades, 1.10% max drawdown.

## Run it

```sh
node main.ts < bars.jsonl
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
