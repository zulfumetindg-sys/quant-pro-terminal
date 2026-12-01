# XAUUSD Entry Strategy Comparison — Research Decision

Date: 2026-12-01  
Branch: `research/strategy-comparison-v1`  
Status: research only; no production deployment.

## Executive decision

**No tested strategy has demonstrated a statistically defensible, cost-resilient edge. Keep the live terminal in research-only / no-trade mode.** The current evidence does not justify displaying a historical win probability or enabling AL/SAT as trade-ready instructions.

## Data and protocol

- Source: Sepaul Research public XAUUSD H1 BID OHLC; 33,991 H1 candles (2021-01-03 to 2026-10-01), with completed H4 candles reconstructed from H1.
- The source is not XM execution data. The test does not establish XM quote, spread, commission, swap, or fill parity.
- Fixed total spread assumption: $0.50 per ounce; directional BID/ASK modelling. Slippage is charged per side.
- The comparison uses a completed H1 signal and next H1 open execution, completed H4 trend only, ATR(14) x 1.5 stop, 2R target, 72-hour maximum holding time, and 0.10% maximum signal-to-entry distance.
- Development years: 2022–2023. Evaluation years: 2024–2025. Candidate rules were predeclared; no parameter optimization was run on the evaluation period. The baseline holdout has been inspected in earlier research, so this is not a completely pristine blind holdout.
- Expectancy intervals use 2,000 circular moving-block bootstrap replicates, block length 10 trades. These are uncertainty intervals, not win-probability estimates.

## Results at $0.20 slippage per side

| Strategy | Partition | Trades | Win rate | PF | Net R | Expectancy R/trade | 95% expectancy CI |
|---|---|---:|---:|---:|---:|---:|---:|
| EMA/MACD baseline | Development | 561 | 34.40% | 0.966 | -12.748 | -0.0227 | [-0.1324, +0.0850] |
| EMA/MACD baseline | Evaluation | 567 | 35.98% | 1.021 | +7.869 | +0.0139 | [-0.0979, +0.1244] |
| EMA20 pullback/reclaim | Development | 54 | 38.89% | 1.217 | +7.235 | +0.1340 | [-0.0845, +0.3951] |
| EMA20 pullback/reclaim | Evaluation | 61 | 34.43% | 0.982 | -0.747 | -0.0122 | [-0.2374, +0.2155] |
| 20-bar H1 breakout | Development | 300 | 31.67% | 0.844 | -32.873 | -0.1096 | [-0.2514, +0.0416] |
| 20-bar H1 breakout | Evaluation | 323 | 35.91% | 1.062 | +12.955 | +0.0401 | [-0.1240, +0.2064] |

## Cost sensitivity

At $0.30 slippage per side:
- Baseline: development -0.0629R/trade (PF 0.909); evaluation -0.0095R/trade (PF 0.986).
- Pullback/reclaim: development +0.1158R/trade but only 54 trades; evaluation -0.0220R/trade (PF 0.968).
- Breakout: development -0.1360R/trade (PF 0.810); evaluation +0.0189R/trade (PF 1.029).

At $0.10 slippage per side, the baseline is only marginally positive in both partitions (development +0.0078R/trade, PF 1.012; evaluation +0.0270R/trade, PF 1.042), but both 95% expectancy intervals cross zero. The pullback candidate has fewer than 100 trades in each partition. The breakout candidate is negative in development despite a positive evaluation result.

## Why this is a no-go

1. The baseline's small positive evaluation expectancy is not supported by a confidence interval excluding zero and disappears under higher slippage.
2. Pullback/reclaim has insufficient sample size and does not retain positive expectancy in evaluation.
3. Breakout is negative in development; its positive evaluation result cannot override that failure.
4. No candidate passes a development gate requiring at least 100 trades, PF > 1, and a 95% lower expectancy bound > 0.
5. The BID-only third-party dataset and assumed costs cannot establish XM execution performance.

## Product decision

- Do not select a winner from these results.
- Keep historical win probability as `UNAVAILABLE`.
- Keep trade readiness as `RESEARCH_ONLY_NOT_TRADE_READY`.
- Do not promote these strategies to production or label their signals as proven.
- The next meaningful evidence upgrade is timestamped XM MT5 bid/ask capture (including spread widening around rollover/news) and a frozen forward paper test. Any further candidate search must use development data only, then one predeclared final evaluation.

## Artifact provenance

GitHub Actions workflow run: `46685686886`  
Artifact: `xauusd-entry-strategy-comparison`  
The run completed both the strategy-research job and `npm test` successfully.
