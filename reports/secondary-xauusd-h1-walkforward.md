# QUANT PRO — Secondary XAUUSD H1 Walk-Forward (Research Only)

**Status:** NOT TRADE-READY  
**Branch:** `research/strategy-comparison-v1`  
**Dataset:** Sepaul Research XAUUSD H1, SHA-256 verified against the publisher's `CHECKSUMS.sha256`  
**Attribution/license:** Sepaul Research, CC BY 4.0. The market data itself is not copied into this repository.

## Data and method

- 33,991 H1 bid candles, 2021-01-03 23:00 UTC through 2026-10-01 14:00 UTC.
- 7,383 H4 candles reconstructed from complete UTC H1 groups.
- Only full calendar years with pre-period warmup were scored: 2022, 2023, 2024, 2025.
- Fixed live H1/H4 EMA + MACD + ATR strategy rules; no parameter optimization.
- Historical entry proxy: next H1 open after the completed signal candle.
- Source is a separate OTC/CFD feed, not XM. Bid OHLC is not an XM execution quote.
- Because the publisher describes spread in points without sufficiently specifying the XAUUSD point-size conversion, execution simulation uses an explicit fixed **$0.50 total spread on every bar**, stressed at 1.0x / 1.5x / 2.0x. Raw source spread counts are retained for audit only.
- Slippage is stressed separately at $0.10 / $0.20 / $0.30 / $0.50 per side.
- Commission, swap, XM spread, and XM fill parity are not included or verified.
- Historical win rate is an observed backtest statistic, **not** a forward win probability.

## Key results

| Spread cost | Slippage / side | Trades | Win rate | Profit factor | Net R | Expectancy / trade | Max drawdown |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1.0x ($0.50) | $0.10 | 1,133 | 35.48% | 1.027 | +19.731R | +0.0174R | 46.825R |
| 1.0x ($0.50) | $0.20 | 1,128 | 35.20% | 0.993 | -4.879R | -0.0043R | 58.727R |
| 1.0x ($0.50) | $0.30 | 1,135 | 34.54% | 0.946 | -41.050R | -0.0362R | 85.073R |
| 1.0x ($0.50) | $0.50 | 1,142 | 33.36% | 0.863 | -110.032R | -0.0964R | 133.995R |
| 1.5x ($0.75) | $0.10 | 1,142 | 34.06% | 0.963 | -28.239R | -0.0247R | 67.232R |
| 2.0x ($1.00) | $0.10 | 1,136 | 33.19% | 0.922 | -59.290R | -0.0522R | 95.689R |
| 2.0x ($1.00) | $0.20 | 1,141 | 32.78% | 0.887 | -88.615R | -0.0777R | 124.302R |

### Year-by-year, least-cost scenario (1.0x spread, $0.10 slippage per side)

| Year | Trades | Win rate | Profit factor | Net R |
|---|---:|---:|---:|---:|
| 2022 | 278 | 31.65% | 0.872 | -24.560R |
| 2023 | 287 | 37.98% | 1.162 | +28.960R |
| 2024 | 276 | 32.25% | 0.854 | -27.400R |
| 2025 | 292 | 39.73% | 1.242 | +42.720R |

## Interpretation

The strategy does **not** demonstrate a robust cost-adjusted edge on this second feed. Its best tested case is only marginally positive (PF 1.027, +0.0174R/trade), while increasing slippage to $0.20 per side makes expectancy negative and PF falls below 1. Results also alternate between losing and winning years. Commission and XM execution costs would make the actual result no better than this model unless the broker's conditions are materially cheaper.

Therefore:
- No historical win probability is published: **UNAVAILABLE**.
- Do not use this backtest as a live trading authorization.
- Do not promote the strategy to production or label it trade-ready.
- Continue with independent feed comparison, XM-specific execution-cost verification, and a frozen out-of-sample forward test.

Regression suite on the research branch: **142/142 tests passed**.
