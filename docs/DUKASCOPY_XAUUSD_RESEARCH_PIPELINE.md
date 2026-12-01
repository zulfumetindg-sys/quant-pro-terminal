# QUANT PRO — Dukascopy XAUUSD bid/ask research pipeline

**Scope:** research branch only. This pipeline does not change the live signal engine or production branch.

## Why this was added

The existing comparison uses a fixed assumed spread over single-price OHLC. Dukascopy's public historical feed can provide separate bid and ask candles. This runner pairs those exact H1 timestamps and uses the executable side for each leg:

- BUY: enter at ASK open; exit against BID OHLC.
- SELL: enter at BID open; exit against ASK OHLC.
- Stops are evaluated before targets when both are touched in one H1 bar.
- Entry and exit slippage are charged separately.
- No fixed spread is added on top of the paired bid/ask data.

This is a better execution proxy than a single mid/close series with a constant spread, but it is still bar-level OHLC, not tick-by-tick execution. It is Dukascopy data, not XM MT5 data.

## Download the paired data

Install Node.js 20+ and run the documented Dukascopy CLI twice for the same date range. Example for a multi-year research sample:

```bash
npx dukascopy-node -i xauusd -from 2021-01-01 -to 2026-12-01 -t h1 -p bid -f csv --retries 3 --cache
npx dukascopy-node -i xauusd -from 2021-01-01 -to 2026-12-01 -t h1 -p ask -f csv --retries 3 --cache
```

The generated files are normally named like `xauusd-h1-bid-...` and `xauusd-h1-ask-...`. The CSV header must include `timestamp,open,high,low,close`. Timestamps must be UTC Unix milliseconds aligned to the hour. Both sides must cover matching hours.

## Run the research backtest

A one-click GitHub Actions workflow is also available on the research branch: open **Actions → QUANT PRO Dukascopy XAUUSD bid ask validation → Run workflow**. Choose the UTC date range and slippage scenarios. It downloads the paired H1 bid/ask files, runs the same local script, and stores both the raw CSV files and JSON report as a 30-day artifact. The workflow is manual only; it does not run on every push.


```bash
node scripts/run-dukascopy-xauusd-backtest.js \
  --bid download/xauusd-h1-bid-2021-01-01-2026-12-01.csv \
  --ask download/xauusd-h1-ask-2021-01-01-2026-12-01.csv \
  --slippage 0.10,0.20,0.30 \
  --out dukascopy-xauusd-report.json
```

The runner:
- rejects malformed OHLC, crossed/zero open or close spreads, excessive bid/ask timestamp mismatch, and gaps over 72 hours;
- reports observed median, p75, p90, p95 and maximum open/close spread;
- reuses the current H1/H4 EMA/MACD signal rules for research comparison only;
- excludes open trades from closed-trade statistics;
- reports yearly breakdowns, Wilson 95% win-rate intervals, expectancy, PF, drawdown and losing streak;
- always labels the output research-only and historical win probability unavailable.

## Limitations and promotion gate

Dukascopy's quote stream is not the user's XM feed. Commission, swap, XM spread distribution, execution latency and fill parity are not included. H1 OHLC also cannot reconstruct the order of every intrabar tick; same-bar stop/target collisions are resolved stop-first.

No candidate may be promoted based on this report alone. Require a pre-frozen untouched chronological holdout, at least 100 out-of-sample closed trades for an initial review, positive net expectancy with a 95% confidence lower bound above zero, PF above 1 after doubled costs, consistency across regimes, and separate XM cost/fill validation. Do not display this backtest's win rate as a live signal probability.

## Primary data documentation

- [dukascopy-node XAUUSD and historical instrument data](https://www.dukascopy-node.app/instrument/xauusd)
- [Bid/ask tick and historical data guide](https://www.dukascopy-node.app/downloading-tick-data)
- [CSV output format and timestamp schema](https://www.dukascopy-node.app/output-formats)
