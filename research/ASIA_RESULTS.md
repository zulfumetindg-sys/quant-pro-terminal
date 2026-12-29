# XAUUSD Asia-session backtest — research only

## Session definition
- Tokyo/Asia window: 00:00–09:00 UTC, inclusive start/exclusive end.
- Filter is applied to the next H1 bar's entry timestamp, not the signal candle timestamp.
- This is fixed UTC/Japan time (JST has no daylight-saving shift). Germany's local clock is CET/CEST and shifts seasonally.
- Data: EV Trading Labs XAUUSD H1, 2009–2025; 101,409 H1 candles and 22,476 complete H4 candles.
- H1 indicators use midpoint OHLC. Orders are approximated at ask for BUY and bid for SELL using historical bid/ask OHLC. Additional slippage assumptions are $0.10 or $0.20 per side. Stop-first if stop and target touch in the same H1 candle. Max holding period 48 H1 bars.
- Not XM-specific; commissions, actual XM spread and fills are not independently verified.

## Asia window results — $0.10 additional slippage per side
| Model | Trades | Win % | PF | Net R | Max DD R |
|---|---:|---:|---:|---:|---:|
| Existing trend | 2,831 | 35.1 | 1.010 | +18.0 | 87.5 |
| Exact inverse | 3,157 | 29.0 | 0.749 | -569.6 | 573.3 |
| Failed breakout reversal | 842 | 28.9 | 0.556 | -281.8 | 283.3 |
| Pullback continuation | 223 | 34.1 | 0.981 | -2.8 | 41.2 |
| Mean reversion | 2,344 | 32.2 | 0.684 | -513.3 | 520.6 |

## Existing trend model: chronological splits
| Period | Trades | Win % | PF | Net R | Max DD R |
|---|---:|---:|---:|---:|---:|
| Train 2010–2018 | 1,446 | 35.2 | 0.994 | -6.2 | 47.7 |
| Validation 2019–2022 | 682 | 32.3 | 0.908 | -42.9 | 64.5 |
| Holdout 2023–2025 | 539 | 36.7 | 1.123 | +42.3 | 22.4 |

## Cost sensitivity — Asia window, $0.20 additional slippage per side
| Model | Trades | Win % | PF | Net R | Max DD R |
|---|---:|---:|---:|---:|---:|
| Existing trend | 2,841 | 34.5 | 0.953 | -89.3 | 158.7 |
| Exact inverse | 3,177 | 28.2 | 0.702 | -700.0 | 703.7 |
| Failed breakout reversal | 851 | 28.1 | 0.491 | -348.9 | 350.2 |
| Pullback continuation | 223 | 33.6 | 0.930 | -10.8 | 47.1 |
| Mean reversion | 2,362 | 31.2 | 0.629 | -630.3 | 637.3 |

## Full-day vs Asia-only: existing trend model
| Window | Slippage/side | Trades | PF | Net R |
|---|---:|---:|---:|---:|
| All sessions | $0.10 | 4,780 | 0.927 | -238.0 |
| Asia 00–09 UTC | $0.10 | 2,831 | 1.010 | +18.0 |
| All sessions | $0.20 | 4,817 | 0.877 | -412.4 |
| Asia 00–09 UTC | $0.20 | 2,841 | 0.953 | -89.3 |

## Decision
Asia-only filtering improves the existing model materially compared with all-hours trading, and the 2023–2025 holdout is positive at the lower slippage assumption. However, the full Asia sample barely exceeds PF 1, the 2019–2022 validation period is negative, and the model turns negative at $0.20 extra slippage. The apparent edge is too fragile to deploy. No BUY/SELL automation or production strategy change is authorized by this result. Next work should test a narrower Asian sub-window and volatility/spread-aware no-trade conditions only on training data, then validate without retuning on the untouched holdout.
