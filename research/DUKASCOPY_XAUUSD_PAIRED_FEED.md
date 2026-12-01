# Dukascopy XAUUSD paired BID/ASK research feed

Research-only external quote source, downloaded through dukascopy-node v1.51.1.

- Instrument: XAUUSD
- Timeframe: H1
- Date range: 2022-01-01 inclusive to 2026-10-01 exclusive (UTC)
- Separate BID and ASK OHLC CSV downloads
- Audit: exact timestamp matching, OHLC validity, non-negative open/close spreads, spread quantiles
- Output: `reports/dukascopy-xauusd-paired-h1-audit.json`

Important limitations:
- Separate hourly OHLC extrema are not synchronized tick observations. The audit therefore measures only same-hour open and close quote differences; it does not invent an intrabar spread path.
- Dukascopy quotes are not XM quotes. This source cannot establish XM spread, slippage, commissions, swap or execution parity.
- Passing the feed audit is only permission for further research, not evidence of a profitable strategy or a calibrated win probability.
- No live signal engine or production deployment is changed by this workflow.

Fallback note: when the public Dukascopy HTTP endpoint blocks hosted runners with HTTP 403, the separate mirror-validation workflow checks the archived 2024/2025 tick files row by row before any tick backtest is attempted.
