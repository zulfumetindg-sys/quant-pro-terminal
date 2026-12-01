# QUANT PRO — XAUUSD Strategy Comparison Snapshot

**Run date:** 2026-12-01  
**Branch:** `research/strategy-comparison-v1`  
**Scope:** research only; this report does not authorize changing the live signal engine.

## Data and execution assumptions

- Provider: Twelve Data
- H1 candles: 7,056; completed H4 candles: 1,763; completed UTC D1 candles: 294
- Data range: 2026-02-10 00:00 UTC through 2026-12-01 00:00 UTC
- Entry: next H1 open proxy after the signal candle closes
- Assumed spread: USD 0.30 total
- Slippage stress: USD 0.10 and USD 0.20 per side
- Stop: max(ATR14 × 1.5, 0.10% of entry); target: 2R; maximum holding time: 72 hours
- Commission and swap are not included or verified. The data are OHLC candles, not XM executable bid/ask ticks.

## Untouched holdout: 2026-09-01 through 2026-12-01

Results below use the more conservative USD 0.20 per-side slippage assumption.

| Model | Trades | Win rate | Expectancy | Profit factor | Net R | Max DD |
|---|---:|---:|---:|---:|---:|---:|
| CONTROL, D1 off | 88 | 45.45% | +0.2961R | 1.535 | +26.054R | 6.828R |
| Pullback/reclaim, D1 off | 32 | 28.13% | -0.1711R | 0.766 | -5.475R | 9.272R |
| Pullback/reclaim, D1 on | 12 | 16.67% | -0.5097R | 0.394 | -6.117R | 6.117R |
| 20-bar breakout, D1 off | 49 | 40.82% | +0.1710R | 1.285 | +8.377R | 6.145R |
| 20-bar breakout, D1 on | 25 | 48.00% | +0.4297R | 1.819 | +10.743R | 5.067R |

The 20-bar breakout with D1 direction has the strongest holdout metrics among the entry-trigger candidates, but only 25 closed trades. The engine correctly flags this sample as insufficient (<30). It is not a validated strategy and its 48% historical result is not a live win probability.

## Development-period consistency check

At USD 0.20 per-side slippage:

| Model | May–June net R / expectancy | July–August net R / expectancy |
|---|---:|---:|
| CONTROL, D1 off | +12.432R / +0.1973R | +2.630R / +0.0393R |
| Pullback/reclaim, D1 off | -8.289R / -0.4876R | +3.246R / +0.1353R |
| Pullback/reclaim, D1 on | -4.118R / -0.4118R | -0.201R / -0.0167R |
| 20-bar breakout, D1 off | -2.516R / -0.0614R | +2.132R / +0.0666R |
| 20-bar breakout, D1 on | +4.780R / +0.1912R | -7.177R / -0.4486R |

This is mixed regime performance. In particular, the D1-filtered breakout changes from positive in May–June to negative in July–August. That instability is a reason not to promote it to the live engine.

## Decision

1. Keep the live engine unchanged. The research candidates have not demonstrated stable, cost-complete out-of-sample performance.
2. Do not present any of these historical win rates as a forward/live probability.
3. Do not label the system trade-ready.
4. Before another strategy decision, verify XM MT5 candle boundaries against the research UTC candles, collect actual bid/ask and spread observations across sessions, and include commission, swap, and realistic gap/slippage handling.
5. Continue a pre-registered forward test without changing parameters after observing holdout outcomes. Record every eligible signal, skipped signal, entry, exit, and invalidation so the test cannot silently select only favorable trades.

**Current conclusion:** no candidate is approved for live signal-engine promotion. When evidence is incomplete, the production decision remains İŞLEM YOK / research only.


## Operational verification — 2026-12-01 06:35 CET

The research preview deployment was verified as READY at commit
`17404fa25ffbfb2dc1945b41a7b2a23de2ea7da3`. The deployed comparison endpoint
returned HTTP 200 and reproduced the holdout figures above. The dashboard HTML
was also checked: the account-balance/risk-limit calculator is absent, while
the research comparison panel remains present. The production branch was not changed.

### Fixed-start forward observation

A fresh `mode=forward` request returned 105 completed H1 candles from
2026-11-26 20:00 UTC through 2026-12-01 05:00 UTC. Both slippage scenarios
passed the trade-sequence integrity checks, but only five trades had closed:

| Slippage per side | Closed trades | Observed wins | Net R | Expectancy | PF |
|---:|---:|---:|---:|---:|---:|
| USD 0.10 | 5 | 1/5 (20%) | -2.05R | -0.411R | 0.493 |
| USD 0.20 | 5 | 1/5 (20%) | -2.11R | -0.422R | 0.485 |

This is an extremely small, early observation, not a statistically meaningful
win-rate estimate. It is negative so far and does not support live promotion.
The minimum 30 closed-trade reporting threshold has not been reached.

### Live signal endpoint availability

A request to `/api/signal-engine` returned HTTP 502 with Twelve Data's explicit
message that the current-minute API credit limit had been exceeded (17 credits
used against an 8-credit limit). This is a provider quota failure, not evidence
of a market signal. The endpoint did not return a usable live signal during
this check. Do not retry repeatedly; wait for quota reset or review the provider
plan/credit budget before further tests.

### Updated decision

- Keep the production signal logic unchanged.
- Do not use the 20-bar breakout + D1 candidate as a live strategy: its holdout
  has only 25 trades and its development-period results are inconsistent.
- Treat the fixed-start forward observation as preliminary and currently
  negative; continue recording all eligible signals without changing rules.
- Resolve data-provider credit limits and verify XM MT5 candle boundaries,
  executable bid/ask, commission, swap and slippage before any trade-readiness
  claim.
