# XAUUSD Regime Search — Round 2

Date: 2026-12-01  
Branch: `research/strategy-comparison-v1`  
Production/main branch: unchanged.

## Research question

Can the H1/H4 EMA20/50 + MACD baseline be improved by a simple, predeclared market-regime or timing filter, using only 2022–2023 development data?

## Fixed test protocol

- Data: 33,991 XAUUSD H1 BID OHLC bars from a third-party public source; not XM quotes.
- Periods: 2022 and 2023 only. No 2024–2026 holdout data was accessed by these filter screens.
- Base signal: completed H1 EMA20/EMA50 alignment, MACD histogram direction, completed H4 EMA8/EMA20 direction.
- Entry: next H1 open. Stop: 1.5 x ATR(14). Target: 2R. Maximum hold: 72 hours.
- Costs: modeled $0.50/oz total spread plus $0.20/oz slippage per side. No XM execution parity, commission, or swap.
- Minimum selection gate: at least 100 trades, PF > 1, Bonferroni-adjusted one-sided 95% block-bootstrap lower expectancy bound > 0, and PF > 0.90 in each development year.
- Bootstrap: 10,000 circular moving-block replicates, block length 10 trades; Bonferroni correction across the tested filters.

## Results

### Baseline reference

At the same cost model, the baseline produced 561 trades in 2022–2023, WR 34.40%, PF 0.966, net -12.748R, expectancy -0.0227R/trade. The ordinary 95% block-bootstrap interval was [-0.1324,+0.0850]R/trade.

### ADX(14) filters

Wilder ADX was calculated separately on completed H1 and completed H4 bars. Thresholds 10, 15, 20, 25, 30 and 35 were screened on each timeframe.

| Candidate | Trades | PF | Expectancy R/trade | Adjusted lower 95% bound |
|---|---:|---:|---:|---:|
| H1 ADX >= 10 | 560 | 0.969 | -0.0209 | -0.1656 |
| H1 ADX >= 15 | 531 | 0.943 | -0.0382 | -0.1799 |
| H1 ADX >= 20 | 429 | 0.904 | -0.0654 | -0.2291 |
| H1 ADX >= 25 | 344 | 0.850 | -0.1043 | -0.2920 |
| H1 ADX >= 30 | 235 | 0.864 | -0.0948 | -0.3236 |
| H1 ADX >= 35 | 188 | 0.787 | -0.1521 | -0.3998 |
| H4 ADX >= 10 | 562 | 0.963 | -0.0245 | -0.1654 |
| H4 ADX >= 15 | 505 | 0.959 | -0.0278 | -0.1689 |
| H4 ADX >= 20 | 362 | 0.873 | -0.0878 | -0.2632 |
| H4 ADX >= 25 | 223 | 0.873 | -0.0881 | -0.3196 |
| H4 ADX >= 30 | 136 | 0.925 | -0.0513 | -0.3153 |
| H4 ADX >= 35 | 84 | 0.992 | -0.0050 | -0.4110 |

No ADX candidate passed. The H4 ADX 35 candidate also failed the minimum 100-trade sample requirement.

### Completed D1 confirmation

Daily bars were constructed from UTC H1 candles only after the UTC day was complete, with at least 20 H1 candles and no internal gap over two hours.

| Candidate | Trades | PF | Expectancy R/trade | Adjusted lower 95% bound |
|---|---:|---:|---:|---:|
| D1 EMA20/50 + close beyond both (alignment) | 296 | 0.990 | -0.0067 | -0.1594 |
| D1 EMA20/50 order only | 329 | 0.983 | -0.0111 | -0.1548 |

Neither passed.

### Time-of-day filters

All times use timezone-aware local session clocks; daylight-saving transitions are handled by IANA time zones.

| Candidate | Trades | PF | Expectancy R/trade | Adjusted lower 95% bound |
|---|---:|---:|---:|---:|
| London 08:00–12:00 local | 228 | 0.837 | -0.1167 | -0.3321 |
| New York 08:00–12:00 local | 303 | 0.957 | -0.0291 | -0.2326 |
| London overlap 13:00–16:00 local | 244 | 0.871 | -0.0907 | -0.2984 |
| Active UTC 07:00–17:00 | 468 | 0.898 | -0.0703 | -0.2097 |

No session filter passed.

## Decision

**No regime or time filter tested in this round has demonstrated a statistically defensible positive edge on the development period.** Do not promote any of these filters to live signals.

The positive 2026 baseline result remains a regime-specific research observation, not proof of durable profitability. The next research avenue is exit management (fixed 2R versus completed-bar EMA/MACD/H4 trend exits), still screened only on 2022–2023. If no predeclared exit policy passes the corrected development gate, stop adding indicators and move to XM-specific forward data collection rather than continuing to optimize historical data.

## Reproducibility

- ADX screen artifact: workflow run `46694312874`.
- D1 and session screen artifact: workflow run `46695025071`.
- Both workflow test jobs passed. All files and reports remain on the research branch.
