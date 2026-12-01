# XAUUSD — Next candidate research, 2026-12-01

## Decision summary

Do not promote the current H1 EMA/MACD control, H1 pullback/reclaim, or H1 20-bar breakout to live trading. The project's current forward observation is only five closed trades and is negative; it is not a probability estimate.

The next research queue should prioritize:
1. H4 Bollinger(20, 2) breakout with a pre-defined volatility-expansion gate, initially long-only as reported in the external result.
2. H4 inside-bar continuation, both sides, as a lower-priority candidate.
3. D1 10-EMA pullback with 200-EMA direction as a separate slow-timeframe hypothesis, not forced into the current H1/H4 engine.

These are hypotheses to replicate, not validated QUANT PRO strategies.

## Evidence gathered

### External XAUUSD H4 Bollinger candidate

A commercial strategy-lab page reports an XAUUSD H4 Bollinger(20,2) breakout, long-only, with a higher-than-usual-volatility filter and 1.5R target:
- PF 1.97
- win rate 58.3%
- max drawdown 4.7%
- last 12 months +13.8%
- overall reported return +94.9%

The page says costs are included, but this is a vendor-published result. The precise full rule, broker feed, spread distribution, commission/swap assumptions, trade count, and reproducible raw trades have not yet been independently verified. Do not copy its reported performance into QUANT PRO or display it as a probability.

Source: https://www.tesseratrades.com/trading-strategies/gold-trading-strategies

### External XAUUSD D1 pullback candidate

A separate commercial strategy-lab page describes:
- D1 close pulls back to touch EMA10 after a prior move away;
- close reclaims EMA10 in the direction of trend;
- long only above EMA200; short only below EMA200;
- entry at signal candle close;
- stop 1.5 x ATR(14); target 1.5R.

Reported: 190 trades, PF 1.36, 51.6% wins, max drawdown 4.90%; last 12 months +1.84% on only 10 trades. The unseen multi-year segment is reported positive, but the latest locked year is thin. This is a slow strategy (~9 trades/year), not a direct replacement for the user's H1/H4 preference.

Source: https://www.tesseratrades.com/trading-strategies/xauusd-daily-pullback-to-moving-average-strategy

### Negative evidence

A public reproducible XAUUSD short-term research repository reports no statistically validated net edge after costs across its tested strategy families. It specifically warns that the nearest candidate did not survive its preregistered confidence criteria. This is useful negative evidence, not proof that no strategy can work.

Source: https://github.com/LordRNR/xauscalp-research

Other public tests report that common gold break-and-retest and popular textbook intraday patterns lose after costs. This supports prioritizing H4/D1 rather than adding more H1 indicator filters.

## QUANT PRO replication protocol

Before any candidate can replace the signal engine:
- Freeze the exact rule, entry timing, stop, target, time exit, and session rules before testing.
- Use XM MT5 bid/ask history where possible; otherwise label provider OHLC proxy results as provisional.
- Model spread per side correctly, slippage on entry and exit, commission, swap/financing, and gaps.
- Use completed H4 bars only. No current/incomplete H4 candle.
- Keep a chronological untouched holdout and do not retune against it.
- Report all trades, no-trade periods, PF, expectancy in R, drawdown, longest losing streak, holding time, and costs.
- Run stress tests at 1x, 1.5x, and 2x observed costs.
- Compare against buy-and-hold/long-only exposure and a random-entry placebo.
- Require at least 100 out-of-sample closed trades for an initial statistical review; 30 trades is only a minimum display threshold, not proof.
- Use block-bootstrap confidence intervals and correct for multiple strategy/parameter trials.
- Require positive net expectancy with a 95% confidence interval lower bound above zero, positive PF after doubled costs, and consistency across more than one market regime before considering a paper-forward trial.
- Keep historical win probability UNAVAILABLE until these conditions and live-feed parity are satisfied.

## Data blocker at time of research

On 2026-12-01, the deployed Twelve Data signal endpoint returned HTTP 502 because the provider minute quota was exceeded (17 credits used against an 8-credit limit). No new provider candles could be relied on during this check. Do not hammer the endpoint or infer a live market signal from this error.

## Current status

RESEARCH ONLY — NOT TRADE READY.

Candidates C and D have now been mechanically replicated on the available Twelve Data history, but their small exploratory samples do not validate an edge. No reported external performance has been copied into the live signal engine. Production branch remains untouched.


## Added candidate C — H4 Bollinger breakout (2026-12-01)

Candidate C is implemented in the isolated comparison engine only. It does not feed the live signal engine.

Frozen replication rules:
- Use completed H4 candles built from four consecutive completed UTC H1 bars.
- Long only: H4 close must be strictly above the upper Bollinger band, period 20 and population standard deviation 2.
- Volatility gate: latest completed UTC D1 ATR(14) must be greater than D1 ATR(100). Both ATRs are simple moving averages of true range in this implementation; this is an explicit reproducible proxy because the vendor's exact ATR smoothing convention is not published.
- No session-hours restriction. An earlier experimental London-hours gate was removed because it was not part of the published rule summary.
- Stop: signal H4 low minus 0.25 × H4 ATR(14).
- Target: 1.5R.
- Entry: next completed H4 open plus half assumed spread and slippage. This deliberately avoids the vendor's same-signal-close fill and is therefore a different, more conservative execution proxy.
- One trade at a time; stop-first on intrabar collisions; stop gaps filled at worse open; maximum hold 72 hours.
- Commission and swap remain excluded/unverified.

The comparison endpoint now includes six models and 36 rows (six models × three periods × two slippage cases). The H4 candidate requires at least 101 completed D1 bars before a scored period. Its H1 data request buffer was extended from 80 to 120 calendar days to support this warmup. If a period fails warmup or continuity, it returns no performance metrics.

Important limitations:
- The source vendor reports 168 trades, PF 1.97 and 58.3% wins for its own implementation, but it says the strategy was selected from 792 variants. Those statistics are not QUANT PRO results and are not imported.
- QUANT PRO's current history request covers only the configured 2026 comparison windows, not the vendor's 2020–2026 full history. This implementation is an initial replication on available windows, not a long-cycle validation.
- Actual XM MT5 bid/ask, commission, swap, and candle alignment remain unverified.
- Candidate C remains research-only and cannot generate live AL signals.


## Live comparison result — H4 candidate replication (2026-12-01)

The deployed preview endpoint `/api/backtest?mode=compare` was called against Twelve Data. It returned HTTP 200 with 7,992 H1 candles (2026-01-01 through 2026-12-01), 1,996 complete H4 bars and 332 completed UTC D1 bars. This is a real provider response, not a fixture.

The first strict candidate variant (D1 ATR14 > ATR100 plus an added London-hours gate) produced:
- May–June development: 1 closed trade, 0 wins, -1.005R at $0.10/side slippage; -1.009R at $0.20/side.
- July–August development: 0 trades.
- September–November exploratory holdout: 1 closed trade, 1 win, +1.496R at $0.10/side; +1.492R at $0.20/side.
- Total: only 2 closed trades in six months. This is not a meaningful sample and does not prove an edge. The holdout has now been viewed and must no longer be described as untouched for subsequent variants.

The initial result exposed an arbitrary London-hours restriction that was not part of the vendor's published rule summary. It has been removed. The engine now compares two explicitly defined volatility filters, both long-only and without a session restriction:
1. C: completed D1 ATR14 > D1 ATR100.
2. D: completed H4 ATR14 > median of the previous 50 completed H4 ATR14 values (current bar excluded).

Both retain the H4 close above Bollinger(20,2) upper band, stop at signal-H4 low minus 0.25 × H4 ATR14, target 1.5R, next-H4-open execution proxy, $0.30 assumed spread and $0.10/$0.20 per-side slippage. These variants are exploratory; September–November results are not independent validation because the period was already inspected. Neither variant is eligible for live signals. A future forward sample with pre-frozen rules is required.

This report deliberately records the negative and inconclusive result rather than importing the vendor's claimed 58.3% win rate.


## Second live comparison run — two volatility-gate variants (2026-12-01)

A subsequent preview API call returned HTTP 200 from Twelve Data with 7,992 H1 candles, 1,996 H4 bars and 332 completed UTC D1 bars (2026-01-01 to 2026-12-01). All 12 candidate result rows (two variants × three periods × two slippage settings) returned status OK. The following table uses the more conservative assumed slippage of $0.20 per side and a $0.30 assumed spread. It is an exploratory summary, not an independent holdout.

| Variant | Period | Trades | Wins | Win rate | Expectancy | PF | Net R |
|---|---|---:|---:|---:|---:|---:|---:|
| C · D1 ATR14 > ATR100 | May–Jun | 1 | 0 | 0% | -1.009R | 0.000 | -1.009R |
| C · D1 ATR14 > ATR100 | Jul–Aug | 1 | 1 | 100% | +1.490R | no losses | +1.490R |
| C · D1 ATR14 > ATR100 | Sep–Nov (previously viewed) | 2 | 1 | 50% | +0.2385R | 1.469 | +0.477R |
| D · H4 ATR14 > prior-50 median | May–Jun | 1 | 1 | 100% | +1.495R | no losses | +1.495R |
| D · H4 ATR14 > prior-50 median | Jul–Aug | 8 | 6 | 75% | +0.6749R | 3.690 | +5.399R |
| D · H4 ATR14 > prior-50 median | Sep–Nov (previously viewed) | 4 | 2 | 50% | -0.3067R | 0.390 | -1.227R |

The combined sample is only 4 trades for C and 13 trades for D. D's apparent development-period performance (9 trades) deteriorates in the previously viewed Sep–Nov period (4 trades, negative expectancy and PF below 1). C has too few trades to evaluate. The apparent combined D win rate is 9/13 (69.2%), but must not be presented as a validated win probability; it hides the negative later segment and is far below the pre-registered 100-trade initial review target.

Decision: neither C nor D is accepted. Do not connect either to live AL signals. Do not tune parameters against Sep–Nov; that segment is already exposed and is exploratory only. The next valid evidence must come from a fresh, frozen forward period or a newly reserved chronological period that has not been inspected. This run still excludes verified XM commissions, swaps and actual bid/ask tick execution, so it cannot establish broker-net profitability.


## Frozen forward validation added — 2026-12-01

The isolated forward endpoint now also evaluates C and D from the same frozen boundary as the existing H1/H4 control:
- Boundary: 2026-11-26 20:00 UTC.
- Four result tracks: C and D, each at $0.10 and $0.20 per-side slippage.
- Only completed H4 candles are eligible. H4 candles are assembled from four consecutive completed UTC H1 bars.
- Minimum warmup: 100 completed H4 bars for both candidates; C additionally requires 101 completed D1 bars for ATR(100).
- Entry proxy: next completed H4 open, adjusted by assumed half-spread and slippage.
- Stop/target: frozen C/D definitions above; 1.5R target; maximum 72-hour hold.
- An open trade is explicitly excluded from closed-trade performance. Candidate win probability is always UNAVAILABLE.
- Trade sequence integrity checks reject overlapping/repeated or out-of-boundary trades.
- API response labels the candidates research-only and reports assumed spread/slippage while marking commission and swap as unverified.

The new engine is `lib/forward-candidate-engine.js`; it is invoked by `api/backtest.js?mode=forward`. Its sample is not permanently stored: Twelve Data's rolling history can eventually drop old candles. Do not treat the endpoint as a permanent trade journal. XM bid/ask tick history, commission, swap and actual fill parity are still outstanding, so even a positive provider-OHLC result would remain provisional.

The latest GitHub Actions run for commit `f03bc0422b3d54c397ce54704d2d4f0d171c77d3` completed successfully: 134 tests passed, 0 failed. The Vercel preview deployment could not be refreshed because the Vercel account hit its 100-deployments-per-day API quota (retry window reported as 24 hours). The deployed preview therefore does not yet contain these final forward-candidate additions. No production deployment or live-signal integration was performed.


## First live forward observation on frozen candidates — 2026-12-01 06:28 UTC

The deployed preview at commit `665e4558cf20bf7abdcbf9f83adf42eb5d8eeb1a` was queried once at `/api/backtest?mode=forward`. The endpoint returned HTTP 200. This is the first actual Twelve Data forward response from the new C/D candidate tracker.

Data and boundary:
- Frozen start: 2026-11-26 20:00 UTC.
- Latest completed H1 candle: 2026-12-01 06:00 UTC.
- Latest completed H4 candle: 2026-12-01 04:00 UTC.
- Forward H1 candles: 106.
- Total completed H4 history: 1,249; completed D1 bars: 208.
- Required H4/D1 warmups passed and trade-sequence integrity passed.

Existing H1/H4 control:
| Assumed slippage per side | Closed trades | Wins | Win rate | PF | Net R | Max DD |
|---|---:|---:|---:|---:|---:|---:|
| $0.10 | 5 | 1 | 20% | 0.493 | -2.05R | 4.05R |
| $0.20 | 5 | 1 | 20% | 0.485 | -2.11R | 4.10R |

The five trades were one take-profit and four stop-loss exits. This short sample is negative and insufficient for a probability estimate; it is a warning, not a statistically conclusive verdict.

Frozen H4 candidates:
- C (D1 ATR14 > ATR100): 0 closed trades at both slippage settings.
- D (H4 ATR14 > prior-50 median): 0 closed trades at both slippage settings.
- All four candidate tracks passed integrity checks and have sufficient indicator warmup, but have not yet produced a closed or open trade in this five-day window. Their win probabilities remain UNAVAILABLE. Zero trades does not mean a 0% win rate.

Decision: the control is not approved for live use; C and D remain in forward observation with no performance claim. The sample is far below the 100-trade initial review threshold. The endpoint does not permanently archive the observations, so the response must be exported or a durable store added before relying on it as a long-term journal. XM executable bid/ask, commission and swap are still unverified.
