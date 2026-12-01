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

No candidate in this note has been independently replicated in QUANT PRO yet. No reported external performance has been copied into the live signal engine. Production branch remains untouched.


## Added candidate C — H4 Bollinger breakout (2026-12-01)

Candidate C is implemented in the isolated comparison engine only. It does not feed the live signal engine.

Frozen replication rules:
- Use completed H4 candles built from four consecutive completed UTC H1 bars.
- Long only: H4 close must be strictly above the upper Bollinger band, period 20 and population standard deviation 2.
- Volatility gate: latest completed UTC D1 ATR(14) must be greater than D1 ATR(100). Both ATRs are simple moving averages of true range in this implementation; this is an explicit reproducible proxy because the vendor's exact ATR smoothing convention is not published.
- The signal H4 candle must open at 08:00, 12:00, or 16:00 UTC (London session 08:00–17:00).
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
