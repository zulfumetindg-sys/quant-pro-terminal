# XAUUSD Strategy Search — Evidence Report

Date: 2026-12-01  
Branch: `research/strategy-comparison-v1`  
Status: research only; production branch unchanged.

## Decision

**No strategy is yet approved as a reliably profitable live AL/SAT signal system.** The current EMA/MACD baseline produced a notably positive result in the new 2026 evaluation window, but its performance was negative in 2022–2023 and statistically inconclusive in 2024–2025. This points to regime dependence, not a proven all-weather edge.

## Data and execution assumptions

- Independent third-party XAUUSD H1 BID OHLC feed: 33,991 H1 bars, 2021-01-03 through 2026-10-01 14:00 UTC; 7,383 reconstructed H4 bars.
- Not XM data. XM bid/ask quotes, commission, swap, fills, and slippage parity are not verified.
- Assumed total spread: $0.50/oz; directional bid/ask execution model; slippage $0.20 per side in the primary table.
- Signal at completed H1 close; modeled entry at next H1 open; completed H4 trend; ATR(14) x 1.5 stop; 2R target; 72-hour time exit; 0.10% maximum entry distance.
- Development: 2022–2023. Previously inspected evaluation: 2024–2025. New 2026 evaluation: 2026-01-01 to 2026-10-01 15:00 UTC, including the final complete H1 bar.
- 95% expectancy intervals: circular moving-block bootstrap, 2,000 replicates, block length 10 trades. They are uncertainty estimates, not live win probabilities.

## Seven-strategy comparison at $0.20 slippage per side

| Strategy | 2022–23 development | 2024–25 evaluation | 2026 YTD evaluation |
|---|---:|---:|---:|
| EMA/MACD baseline | 561 trades; PF 0.966; -0.0227R/trade | 567; PF 1.021; +0.0139R/trade | 198; PF 1.320; +0.1910R/trade; 95% CI [+0.0075,+0.3843] |
| EMA20 pullback/reclaim | 54; PF 1.217; +0.1340R/trade (small sample) | 61; PF 0.982; -0.0122R/trade | 17; PF 1.349; +0.2124R/trade (small sample) |
| 20-bar H1 breakout | 300; PF 0.844; -0.1096R/trade | 323; PF 1.062; +0.0401R/trade | 107; PF 1.401; +0.2329R/trade; 95% CI [-0.0226,+0.4899] |
| Asia range breakout | 170; PF 0.717; -0.2137R/trade | 156; PF 0.942; -0.0400R/trade | 39; PF 1.376; +0.2235R/trade (small sample) |
| RSI(2) reclaim + H4 trend | 473; PF 0.835; -0.1166R/trade | 458; PF 1.088; +0.0566R/trade | 169; PF 1.056; +0.0362R/trade |
| EMA20 wick reclaim + H4 trend | 359; PF 0.913; -0.0603R/trade | 339; PF 0.938; -0.0424R/trade | 118; PF 0.914; -0.0590R/trade |
| 20-bar breakout + 1–4 bar retest | 247; PF 1.007; +0.0043R/trade | 277; PF 1.150; +0.0933R/trade | 91; PF 1.173; +0.1035R/trade (small sample) |

## Cost stress

At $0.30 slippage per side, the baseline remained positive in 2026 YTD (197 trades, PF 1.324, +0.1936R/trade; 95% CI [+0.0113,+0.3808]) but was negative in development (567 trades, PF 0.909, -0.0629R/trade) and slightly negative in 2024–2025 (568 trades, PF 0.986, -0.0095R/trade).

The 20-bar breakout was also positive in 2026 YTD (107 trades, PF 1.394, +0.2294R/trade), but negative in development (300 trades, PF 0.810, -0.1360R/trade); its 2026 confidence interval crossed zero.

## H4 trend-strength screen — development only

A fixed H4 EMA8/EMA20 separation grid was tested only on 2022–2023. No candidate met the predeclared gate of at least 100 trades, PF > 1, and a 95% lower expectancy bound > 0.

- H4 separation >= 0.08%: 500 trades, PF 1.024, +0.0161R/trade, 95% CI [-0.0972,+0.1287].
- Breakout/retest: 247 development trades, PF 1.007, +0.0043R/trade, 95% CI [-0.1504,+0.1672].
- H4 separation >= 0.04%: 536 trades, PF 0.992, -0.0052R/trade, 95% CI [-0.1130,+0.1043].
- Other tested H4 thresholds also failed the gate.

The 2026 data was not used to select these filters.

## Why this is not yet a live-trading recommendation

1. The baseline's 2026 result is promising, including a positive bootstrap lower bound, but it does not generalize to the earlier development and evaluation regimes.
2. The 20-bar breakout and breakout/retest candidates have positive later-period point estimates, but both have development confidence intervals crossing zero; the original breakout is negative in development.
3. The other candidates either have too few trades or negative expectancy in at least one major partition.
4. The H4 trend-strength filter screen did not identify a statistically supported development-only filter.
5. The feed and cost model are not XM execution parity; commissions and swaps are not included.

## Product decision

- Do not display a historical win probability; keep it `UNAVAILABLE`.
- Do not promote any candidate to trade-ready AL/SAT instructions.
- The most promising research lead is the EMA/MACD baseline **during the 2026 regime only**. This is not a recommendation to trade it live.
- The next valid step is a frozen XM MT5 bid/ask paper-forward capture and evaluation. Do not tune against the 2026 period after seeing its results.
- Continue candidate development on 2022–2023 only; any later period must remain a one-time untouched evaluation.

## Workflow provenance

- Seven-strategy / 2026 holdout and development-screen workflow artifact: `xauusd-entry-strategy-comparison`, run `46688455311`.
- H4 development-only screen artifact: `xauusd-entry-strategy-comparison`, run `46688168805`.
- Both reports were generated from the research branch; production was not changed.


## Additional development-only searches (2022–2023)

After the seven-entry comparison, additional predeclared filters and exit rules were screened without accessing the holdout periods. All used a modeled $0.50/oz spread and $0.20/oz slippage per side, with a Bonferroni-adjusted one-sided 95% block-bootstrap lower bound and minimum 100-trade gate.

- ADX(14): 12 H1/H4 thresholds from 10 to 35. None passed. Best point estimate was H1 ADX >=10: 560 trades, PF 0.969, expectancy -0.0209R/trade; adjusted lower bound -0.1656R.
- Completed D1 trend confirmation: D1 EMA20/50 alignment gave 296 trades, PF 0.990, expectancy -0.0067R; D1 EMA order alone gave 329 trades, PF 0.983, expectancy -0.0111R. Neither passed.
- Time-of-day: London AM, New York AM, London overlap and active UTC. None passed. Best was New York AM: 303 trades, PF 0.957, expectancy -0.0291R.
- Exit management: fixed 2R, H1 EMA20 close, H1 EMA50 close, H1 MACD flip and completed H4 trend flip. None passed. H4 trend flip had PF 0.993 and expectancy -0.0049R, but adjusted lower bound -0.2402R.

Detailed reports:
- [ADX, D1 and session screens](./xauusd-regime-search-round2.md)
- [Exit policy screen](./xauusd-exit-policy-screen.md)

**Research decision after this round:** no entry filter, regime filter, session filter, or exit policy has shown a statistically defensible positive edge on the development data. The 2026 baseline result remains a regime-specific observation, not a proven durable edge. Stop mining this same historical feed for more indicators; the next meaningful evidence must come from XM-specific bid/ask forward observations with frozen rules.
