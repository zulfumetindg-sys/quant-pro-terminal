# QUANT PRO Strategy Comparison V1

Status: research specification only. This document does not change the live signal engine or authorize trading.

## Objective

Test whether a defined entry trigger and a completed-D1 direction filter improve the existing XAUUSD H1 + completed-H4 trend framework. Compare variants on identical candles, timestamps, execution assumptions, and cost scenarios. Do not select a winner from in-sample results alone.

## Immutable control

Keep the existing H1/H4 EMA + MACD model as the control:
- H1: EMA20 / EMA50; completed H1 close must be beyond both in the EMA direction.
- H4: EMA8 / EMA20; only completed UTC four-hour candles; close must be beyond both in EMA direction.
- H1 and H4 must agree.
- MACD 12/26/9 histogram must agree with direction.
- Entry proxy: next completed H1 candle open, never the signal candle close.
- Stop: max(ATR14 x 1.5, 0.10% of execution reference).
- Target: 2.0R.
- Maximum holding period: 72 hours; one position at a time.
- Reject entry if next-H1-open distance from signal H1 close exceeds 0.10%.

## Candidate entry triggers

### Model A — H1 EMA20 pullback-and-reclaim

At completed H1 candle i:
- All control H1/H4/MACD direction conditions must pass.
- BUY: candle i low touches or crosses its H1 EMA20, and candle i closes above EMA20 and EMA50.
- SELL: candle i high touches or crosses its H1 EMA20, and candle i closes below EMA20 and EMA50.
- The signal is evaluated only after candle i has closed. Fill is modeled at candle i+1 open plus the same directional spread/slippage model as the control.
- No intrabar or same-close fills.

This is a testable definition of a pullback, not a claim that pullbacks are profitable.

### Model B — 20-bar H1 close breakout

At completed H1 candle i:
- All control H1/H4/MACD direction conditions must pass.
- BUY: candle i close is strictly above the maximum high of candles i-20 through i-1.
- SELL: candle i close is strictly below the minimum low of candles i-20 through i-1.
- The breakout reference excludes candle i to avoid look-ahead.
- Fill is modeled at candle i+1 open plus the same directional spread/slippage model as the control.

## D1 filter experiment

For both Model A and Model B, run two variants:
- D1-OFF: D1 is diagnostic only.
- D1-ON: require the latest fully completed D1 candle to agree with direction: EMA20 > EMA50 and D1 close above both for BUY; EMA20 < EMA50 and D1 close below both for SELL.

Build D1 from completed H1 UTC-day aggregates using the exact production aggregation rules. Never use the current/incomplete UTC day. A missing, incomplete, or stale D1 candle blocks D1-ON; it must not silently fall back to D1-OFF.

This creates four candidates: A-D1-OFF, A-D1-ON, B-D1-OFF, B-D1-ON. Keep the existing strategy as a fifth control.

## Fair-test protocol

- Use identical chronological periods and candle data for all five models.
- Preserve at least 400 completed H1 and 100 completed H4 warmup bars before each scored period; D1-ON also requires at least 50 completed D1 bars before scoring.
- Use chronological walk-forward: train/select only on earlier periods; report the next untouched period separately. Do not optimize thresholds on the final holdout.
- Include both existing slippage stress cases ($0.10 and $0.20 per side) and the existing $0.30 assumed spread.
- Commission and swap are currently unverified. Report them as NOT_INCLUDED / UNVERIFIED; do not imply the test is fully net-of-costs.
- Use conservative stop-first handling when SL and TP are both touched within one OHLC candle; model stop gaps at the worse opening quote.
- Enforce one open position at a time; no overlapping trades or duplicate signal timestamps.
- Do not count open/unrealized positions in closed-trade performance metrics.
- If data continuity, warmup, D1 completeness, or trade-sequence integrity fails, return no performance metrics for that period/model.

## Required outputs per model and period

- Number of closed trades; wins/losses; win rate.
- Gross/net R under the declared cost model; average R / expectancy per trade.
- Profit factor; maximum drawdown in R; longest consecutive losing streak.
- Average holding time; exit reasons (SL / TP / time exit).
- Spread and slippage assumptions; commission/swap status.
- Signal counts rejected by each gate (H1, H4, MACD, D1, trigger, entry-distance, data freshness).
- Separate in-sample, validation, and untouched out-of-sample results.
- Sample size warning. Do not publish a live win probability from historical results.

## Acceptance / decision gates

- No candidate is promoted because it has a higher win rate alone.
- Require positive out-of-sample expectancy after modeled spread/slippage, profit factor above 1, and acceptable drawdown across more than one chronological segment.
- Treat fewer than 30 closed trades as insufficient evidence; 30 is only a minimum reporting threshold, not statistical proof.
- Compare trade count as well as performance: a filter that removes most trades may produce unstable apparent metrics.
- Independently verify XM MT5 H1/H4/D1 candle alignment and actual execution costs before any live-use consideration.
- Keep all candidates RESEARCH_ONLY_NOT_TRADE_READY until forward validation and broker parity are independently established.

## Explicit non-goals for this phase

No auto-trading, no live strategy switch, no account-specific lot sizing, no news filter, no production/main changes, and no removal of the existing research-only guard.


## Implementation and invocation

The isolated comparison engine lives in `lib/strategy-comparison-engine.js`. It is exposed through the existing `/api/backtest` serverless function using `?mode=compare`; no additional Vercel function is created.

Example preview request:
`GET /api/backtest?mode=compare`

The handler makes three bounded Twelve Data H1 history requests (one per scored period), each with an 80-calendar-day pre-period buffer so the D1-ON variant can obtain at least 50 completed daily bars. It merges/deduplicates the UTC candles before running all five variants at both slippage assumptions. Expected result count: 30 rows (5 variants x 3 periods x 2 slippage cases).

Each row includes:
- `sampleRole`: development segment or untouched holdout.
- `status` and warmup evidence; rows with inadequate history or continuity return no metrics.
- `gateCounts`: H1/H4/MACD/ATR/D1/entry-trigger/entry-distance rejection counts.
- `metrics`: win rate, expectancy, profit factor, net R, maximum drawdown, losing streak, holding time, and exit reasons.
- Explicit spread/slippage and commission/swap caveats.

The response is research JSON, not a new live signal mode. It does not alter live decisions, forward-test records, account risk settings, or production/main. The endpoint must not be used to place trades.
