# XAUUSD Exit Policy Screen

Date: 2026-12-01  
Research branch only; production unchanged.

## Protocol
- Development data only: 2022–2023. No 2024–2026 holdout access.
- Base entry: completed H1 EMA20/50 + MACD direction, confirmed by completed H4 EMA8/20.
- Entry next H1 open; initial stop 1.5 x ATR(14); modeled $0.50/oz spread and $0.20/oz slippage per side.
- Compared fixed 2R target with exits on completed H1 close beyond EMA20, H1 close beyond EMA50, H1 MACD histogram flip, and completed H4 trend flip.
- Maximum holding period 72 hours.
- Selection gate: at least 100 trades, PF > 1, Bonferroni-adjusted one-sided 95% block-bootstrap lower expectancy bound > 0, and PF > 0.90 in each development year.

## Results

| Exit policy | Trades | WR | PF | Net R | Expectancy R/trade | Adjusted lower 95% |
|---|---:|---:|---:|---:|---:|---:|
| Fixed 2R | 561 | 34.40% | 0.966 | -12.748 | -0.0227 | -0.1468 |
| H1 close through EMA20 | 474 | 25.53% | 0.911 | -24.392 | -0.0515 | -0.2252 |
| H1 close through EMA50 | 390 | 23.85% | 0.954 | -12.282 | -0.0315 | -0.2436 |
| H1 MACD histogram flips | 519 | 29.67% | 0.878 | -33.910 | -0.0653 | -0.2099 |
| Completed H4 trend flips | 376 | 24.73% | 0.993 | -1.852 | -0.0049 | -0.2402 |

None passed the predeclared gate. The H4 trend-flip exit had the best point estimate by PF, but its adjusted confidence bound was materially negative and both-year consistency gate failed. It is not a validated edge.

## Decision
No tested exit policy repairs the baseline on the 2022–2023 development period. Do not select or deploy an exit variant from this screen. The next step should not be more indicator or parameter mining on the same historical feed; obtain XM-specific bid/ask execution observations and run a frozen forward paper test. Historical win probability remains unavailable and live signals remain research-only.

Workflow run: `46695360965`; npm test job passed.
