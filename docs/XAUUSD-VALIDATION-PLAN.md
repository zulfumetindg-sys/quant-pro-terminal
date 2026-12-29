# XAUUSD Strategy Validation Gate

## Current decision
The existing H1/H4 EMA + MACD strategy is **not approved for live trading**. The 2009–2025 midpoint-price replay previously produced PF 0.812 and -581.60R with a fixed $0.30 spread and $0.30 per-side slippage assumption. Even with zero slippage it was below break-even (PF 0.973). These are research estimates, not XM fills.

## Research protocol
1. Freeze a candidate's rules before each evaluation window.
2. Use chronological walk-forward windows: train 36 months, validate 12 months, then test the next 6 months; roll forward 6 months. Do not tune on a test window.
3. Report every window and calendar year, not only the aggregate.
4. Split BUY and SELL results; also report trades, win rate, PF, expectancy in R, max drawdown in R, longest losing streak, exposure and no-trade count.
5. Re-run each candidate with realistic broker-specific bid/ask, commission, financing and slippage. Until XM execution costs are supplied, label costs as scenarios, not facts.
6. Compare trend continuation, pullback and breakout candidates against the unchanged baseline. Keep a simple benchmark.
7. Do not select a strategy solely by win rate. Require positive net expectancy and PF > 1 after costs in the untouched test, stability across windows, and acceptable drawdown.
8. Keep the final holdout untouched until the candidate and all thresholds are frozen.

## Promotion criteria (research, not a guarantee)
- At least 300 out-of-sample trades overall, with enough trades in each direction to make side-specific conclusions.
- Positive net expectancy after all modeled costs.
- Profit factor above 1.10 in the aggregate and not dependent on one exceptional window.
- At least 70% of out-of-sample windows profitable.
- No unresolved look-ahead, incomplete-candle, missing-data or fill-model defects.
- Manual forward test before any real-money use.

## Six-role fail-closed gates
- Scanner: completed and fresh H1 volume data; missing volume blocks.
- News: verified, fresh source; missing source blocks.
- Entry/Exit: valid direction and reward/risk >= 1.8.
- Skeptic: H1/H4 alignment, D1 not opposing, MACD alignment and volatility shock <= 2.
- Risk: verified inputs; trade risk <= 1%, daily loss < 3%, fewer than 3 consecutive losses.
- Diary: persist every decision and each block reason.

The role validator is a standalone research module. It is not connected to the live signal endpoint. No automated order execution is permitted.
