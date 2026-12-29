# XAUUSD Asia late-session BUY-only candidate — validation report

## Candidate definition
- Trade only BUY signals; suppress SELL signals.
- Entry timestamp must be 04:00–05:59 UTC (two hourly entry bars).
- Signal logic is the existing trend engine: H1 EMA20/EMA50 alignment, completed H4 EMA8/EMA20 alignment and MACD histogram positive.
- ATR14 stop = 1.5 x ATR; target = 2R; next H1 bar open entry.
- No automatic orders. Research candidate only.

## Historical data and execution model
- EV Trading Labs XAUUSD H1 archive, 2009–2025; 101,409 H1 candles.
- 22,476 complete H4 candles built from complete UTC four-hour buckets.
- Midpoint OHLC used for indicators; ask-side entry and bid-side exit for BUY trades.
- Added slippage tested at $0.10, $0.20 and $0.30 per side.
- Stop assumed first if stop and target both touched in one H1 candle; maximum holding period 48 H1 bars.
- Not XM-specific. Broker commissions, swaps, actual XM spread and live fills have not been independently modelled.

## Results
| Added slippage / side | Trades | Win rate | PF | Net R | Max DD R |
|---|---:|---:|---:|---:|---:|
| $0.10 | 894 | 39.1% | 1.214 | +117.7R | 27.1R |
| $0.20 | 895 | 38.8% | 1.160 | +90.5R | 31.6R |
| $0.30 | 896 | 38.2% | 1.098 | +56.9R | 40.8R |

## Chronological splits
| Slippage | Train 2010–2018 | Validation 2019–2022 | Holdout 2023–2025 |
|---|---|---|---|
| $0.10 | 421 trades; PF 1.202; +52.1R | 210; PF 1.070; +9.5R | 204; PF 1.327; +39.6R |
| $0.20 | 421; PF 1.150; +39.5R | 210; PF 1.040; +5.6R | 204; PF 1.278; +34.3R |
| $0.30 | 422; PF 1.083; +22.6R | 210; PF 0.971; -4.2R | 204; PF 1.230; +29.0R |

## Interpretation and limitations
This is the strongest candidate found in the session sweep: the BUY-only version in the 04:00–06:00 UTC late-Asia window remains positive across train, validation and holdout at $0.10 and $0.20 additional slippage per side. At $0.30, validation turns slightly negative. The win rate is about 39%, not 90%; positive expectancy comes from the 2R target, not a high hit rate.

Important caveat: this candidate was selected after comparing multiple session windows and model variants on the same historical archive. That creates selection/overfitting risk even though chronological splits are positive. It is not proof of future profitability. The test is a comparative research harness, not a byte-for-byte production-engine replay, and historical bid/ask data is not the user's XM feed.

## Deployment gate
Do not activate in the live app or use with real money yet. Next steps: lock this candidate without further tuning, obtain XM-specific tick/spread/commission data, run at least 8–12 weeks of demo forward testing, and require positive net expectancy after actual costs before considering any production integration.