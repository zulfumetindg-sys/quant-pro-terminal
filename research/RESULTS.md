# XAUUSD strategy failure analysis — research only

## Data and execution assumptions
- EV Trading Labs XAUUSD H1 historical archive, 2009–2025: 101,409 H1 candles.
- Bid/ask OHLC retained; midpoint used for indicators; 22,476 complete H4 candles aggregated by UTC four-hour buckets.
- Chronological splits: train 2010–2018; validation 2019–2022; holdout 2023–2025.
- Next H1 open execution: ask for BUY, bid for SELL; historical bid/ask spread is variable.
- Slippage sensitivity: $0.10 and $0.20 per side. Stop-first if stop and target touch in one H1 candle. Maximum holding time 48 H1 bars.
- Not XM-specific; actual XM fills, commissions and slippage are not verified.

## Models compared
- Old trend: H1 EMA20/50 + completed H4 EMA8/20 + MACD histogram direction; ATR14 x 1.5 stop, 2R target.
- Exact inverse: opposite direction of each old-model signal, same stop/target geometry.
- Failed breakout reversal: 20-bar high/low sweep, close back inside, H4 aligned with reversal; wick-based stop, 1.5R target.
- Pullback continuation: H1/H4 trend aligned, close reclaims EMA20 in trend direction, MACD agrees; ATR14 x 1.5 stop, 2R target.
- Mean reversion: close at least 2 ATR from H1 EMA50 and reversal candle; H4 must not oppose the reversal; 1.2 ATR stop, 1.5R target.

## Results — $0.10 slippage per side
| Model | Trades | Win % | PF | Net R | Max DD R |
|---|---:|---:|---:|---:|---:|
| Old trend | 4,780 | 33.0 | 0.927 | -238.0 | 316.0 |
| Exact inverse | 5,710 | 29.6 | 0.784 | -881.0 | 886.7 |
| Failed breakout reversal | 3,043 | 33.0 | 0.684 | -672.1 | 677.4 |
| Pullback continuation | 696 | 31.5 | 0.873 | -61.8 | 95.9 |
| Mean reversion | 4,710 | 32.9 | 0.703 | -962.6 | 966.3 |

## Chronological validation — $0.10 slippage per side
| Model | Train PF / Net R | Validation PF / Net R | Holdout PF / Net R |
|---|---:|---:|---:|
| Old trend | 0.901 / -172.1 | 0.866 / -101.7 | 1.087 / +48.1 |
| Exact inverse | 0.766 / -503.8 | 0.815 / -173.7 | 0.783 / -158.1 |
| Failed breakout reversal | 0.705 / -325.9 | 0.626 / -197.7 | 0.763 / -81.7 |
| Pullback continuation | 0.914 / -21.1 | 0.608 / -50.0 | 1.153 / +12.4 |
| Mean reversion | 0.701 / -514.6 | 0.727 / -198.3 | 0.693 / -181.9 |

## Cost sensitivity — $0.20 slippage per side
| Model | Trades | Win % | PF | Net R | Max DD R |
|---|---:|---:|---:|---:|---:|
| Old trend | 4,817 | 32.4 | 0.877 | -412.4 | 476.3 |
| Exact inverse | 5,767 | 28.9 | 0.737 | -1,111.5 | 1,116.1 |
| Failed breakout reversal | 3,077 | 31.5 | 0.594 | -936.0 | 941.1 |
| Pullback continuation | 702 | 30.5 | 0.810 | -96.2 | 118.5 |
| Mean reversion | 4,756 | 32.0 | 0.646 | -1,201.2 | 1,204.8 |

## Conclusion
No candidate passes the profitability gate. Directly reversing signals is materially worse. Failed-breakout and simple mean-reversion ideas also fail. Pullback continuation is less bad overall and positive in the 2023–2025 holdout, but fails validation (PF 0.608), has only 127 holdout trades, and is negative overall; it is not deployable. The old model's positive holdout does not erase its negative train and validation periods.

This is a comparative research harness, not a byte-for-byte reproduction of the production V9 engine. It must not be presented as a live win probability. More filters or parameter tuning on the same holdout would risk overfitting. Keep live execution disabled until a new, independently validated edge is found.