# XAUUSD Development-Only Regime and Entry Screen

Date: 2026-12-01  
Branch: `research/strategy-comparison-v1`  
Status: research only; no production deployment.

## Protocol

- Source: Sepaul Research public XAUUSD H1 BID OHLC, 33,991 candles, 2021-01-03 through 2026-10-01. This is not XM execution data.
- Development-only period: 2022 and 2023.
- The 2024-2025 holdout was not accessed by this screen.
- Entry at next H1 open after a completed H1 signal; completed H4 trend only.
- Existing stop/target: 1.5 ATR stop, 2R target, 72-hour maximum hold.
- Modeled spread: $0.50 total, directional BID/ASK conversion; slippage: $0.20 per side.
- Bootstrap: 2,000 circular moving-block replicates, block length 10 trades.
- A candidate can proceed to holdout only with at least 100 trades, PF > 1, and 95% lower confidence bound of expectancy > 0.

## Results

| Candidate | Trades | Win rate | PF | Net R | Expectancy 95% CI | Passes gate |
|---|---:|---:|---:|---:|---:|---|
| EMA separation / ATR >= 0.05 | 555 | 34.41% | 0.966 | -12.711 | [-0.1391, +0.0875] | No |
| EMA separation / ATR >= 0.10 | 549 | 34.24% | 0.956 | -16.160 | [-0.1356, +0.0787] | No |
| EMA separation / ATR >= 0.15 | 535 | 34.77% | 0.980 | -7.240 | [-0.1237, +0.0990] | No |
| EMA separation / ATR >= 0.20 | 531 | 34.46% | 0.961 | -13.968 | [-0.1278, +0.0863] | No |
| EMA separation / ATR >= 0.30 | 526 | 32.89% | 0.902 | -35.540 | [-0.1731, +0.0363] | No |
| MACD histogram zero-cross | 228 | 31.14% | 0.831 | -27.054 | [-0.2853, +0.0460] | No |

## Decision

**No candidate passes the predeclared development gate. Do not open the 2024-2025 holdout for these candidates and do not enable them for live trading.**

The tested EMA-strength filters did not improve the baseline. The MACD zero-cross entry was worse in this development sample. Historical win probability remains unavailable.

## Next engineering requirement

The historical feed is BID-only and is not XM. The modeled spread is an assumption, not a measured XM spread. A reliable next step is to capture timestamped XM MT5 bid/ask quotes and compare them with the research feed, including rollover/news widening and slippage. Until execution parity and a candidate passing the development gate are established, the terminal must remain research-only.
