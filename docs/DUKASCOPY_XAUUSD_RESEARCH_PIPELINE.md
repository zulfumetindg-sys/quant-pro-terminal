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

The standard `dukascopy-node` H1 candle endpoint began returning HTTP 403 in late 2026. The validation workflow therefore uses the separate public tick-data endpoint through `tradedesk-marketdata`, which downloads hourly `.bi5` files from `datafeed.dukascopy.com`, decodes bid and ask ticks, and exports paired H1 candles. This is a different route from the JETTA candle API. The downloader is an independent open-source tool; it is not affiliated with Dukascopy.

The manual workflow first probes the tick price format, then downloads the requested range with one worker, a 90-second read timeout and retries. It uses a 100 price divisor for XAUUSD int32 ticks. The CSV parser rejects malformed candles, mismatched bid/ask timestamps, crossed open/close spreads and long data gaps.

For a local run, install Node.js 20+ and Python 3.11+, then:

```bash
python -m pip install tradedesk-marketdata
tradedesk-md-export --source dukascopy --symbols XAUUSD \
  --from 2026-01-05 --to 2026-12-01 --resample 1H \
  --out ./data/dukascopy --cache-dir ./cache/dukascopy \
  --price-divisor 100 --workers 1 --connect-timeout 15 \
  --read-timeout 90 --retries 5
```

The generated files are normally named `XAUUSD_1H_bid.csv` and `XAUUSD_1H_ask.csv`, with a `timestamp,open,high,low,close,volume` header.

## Run the research backtest

Two GitHub Actions workflows are available on the research branch. The direct-tick workflow probes the feed and price scale, downloads ticks, exports paired H1 bid/ask files, runs the same local script, and stores the JSON report as a 30-day artifact. A separate H1 candle workflow can be run manually from **Actions → QUANT PRO Dukascopy XAUUSD H1 bid ask validation**; it stores raw CSV files and the JSON report. Choose the UTC date range and slippage scenarios. The direct-tick workflow is triggered by changes to its workflow file; the H1 workflow is manual or triggered by changes to its own workflow file.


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
