"use strict";

const comparison = require("./strategy-comparison-engine");
const base = require("../api/backtest").__test;

const SPREAD_USD = 0.30;
const SLIPPAGES = [0.10, 0.20];
const MAX_HOLD_HOURS = 72;
const TARGET_R = 1.5;

function runOne(candles, startTime, now, slippage, filterMode) {
  const h4 = base.makeH4(candles).filter(bar => bar.end <= now);
  const d1 = comparison.aggregateD1(candles, now);
  const start = typeof startTime === "number" ? startTime : Date.parse(startTime);
  const warmH4 = h4.filter(bar => bar.end <= start);
  const warmD1 = d1.filter(bar => bar.end <= start);
  const model = filterMode === "H4_ATR14_GT_MEDIAN50"
    ? "D_H4_BOLLINGER_H4_VOLATILITY"
    : "C_H4_BOLLINGER_D1_VOLATILITY";
  const requiredD1 = filterMode === "D1_ATR14_GT_ATR100";
  const warmup = {
    completedH4BeforeStart: warmH4.length,
    completedD1BeforeStart: warmD1.length,
    h4Ready: warmH4.length >= 100,
    d1Ready: !requiredD1 || warmD1.length >= 101
  };
  const common = {
    model,
    filterMode,
    side: "LONG_ONLY",
    periodStart: new Date(start).toISOString(),
    slippagePerSideUSD: slippage,
    spreadUSD: SPREAD_USD,
    entryModel: "NEXT_COMPLETED_H4_OPEN_PROXY",
    winProbability: "UNAVAILABLE",
    warmup
  };
  if (!warmup.h4Ready || !warmup.d1Ready) {
    return { ...common, status: "WARMUP_INCOMPLETE", metrics: null, closedTrades: [], openTrade: null };
  }

  const atr14 = comparison.rollingAtr(h4, 14);
  const d1Atr14 = comparison.rollingAtr(d1, 14);
  const d1Atr100 = comparison.rollingAtr(d1, 100);
  const precomputed = { h4Atr14: atr14, d1Atr14, d1Atr100 };
  const firstIndex = h4.findIndex(bar => bar.time >= start);
  const trades = [];
  let openTrade = null;
  let i = firstIndex < 0 ? h4.length : Math.max(20, firstIndex);
  const halfSpread = SPREAD_USD / 2;

  while (i < h4.length - 1) {
    const signalBar = h4[i];
    const signalCloseTime = signalBar.end;
    if (signalCloseTime <= start || signalCloseTime > now) { i++; continue; }

    const d1Index = comparison.findD1Index(d1, signalCloseTime);
    const signalResult = comparison.h4BollingerSignal(
      h4, d1, i, d1Index, precomputed, filterMode
    );
    if (!signalResult.signal) { i++; continue; }

    const nextBar = h4[i + 1];
    if (!nextBar || nextBar.end > now) { i++; continue; }

    const entry = nextBar.open + halfSpread + slippage;
    const stop = signalResult.signal.stop;
    const risk = entry - stop;
    if (!(risk > 0) || !Number.isFinite(risk)) { i++; continue; }
    const target = entry + risk * TARGET_R;
    const maxExitTime = signalCloseTime + MAX_HOLD_HOURS * 3600000;
    let closed = null;

    for (let j = i + 1; j < h4.length && h4[j].end <= now; j++) {
      const bar = h4[j];
      const hitStop = bar.low - halfSpread <= stop;
      const hitTarget = bar.high - halfSpread >= target;

      if (hitStop || hitTarget) {
        const openQuote = bar.open - halfSpread;
        const gapThroughStop = openQuote <= stop;
        const exit = hitStop
          ? (gapThroughStop ? openQuote - slippage : stop - slippage)
          : target - slippage;
        closed = {
          side: "BUY",
          signalTime: new Date(signalCloseTime).toISOString(),
          entryReference: nextBar.open,
          entry,
          stopLoss: stop,
          takeProfit: target,
          exit,
          exitTime: new Date(bar.end).toISOString(),
          exitReason: hitStop ? "STOP_LOSS" : "TAKE_PROFIT",
          netR: +((exit - entry) / risk).toFixed(3)
        };
        i = j + 1;
        break;
      }

      if (bar.end >= maxExitTime) {
        const exit = bar.close - halfSpread - slippage;
        closed = {
          side: "BUY",
          signalTime: new Date(signalCloseTime).toISOString(),
          entryReference: nextBar.open,
          entry,
          stopLoss: stop,
          takeProfit: target,
          exit,
          exitTime: new Date(bar.end).toISOString(),
          exitReason: "TIME_EXIT",
          netR: +((exit - entry) / risk).toFixed(3)
        };
        i = j + 1;
        break;
      }

      if (j === h4.length - 1 || h4[j + 1]?.end > now) {
        const mark = bar.close - halfSpread - slippage;
        openTrade = {
          side: "BUY",
          signalTime: new Date(signalCloseTime).toISOString(),
          entryReference: nextBar.open,
          entry,
          stopLoss: stop,
          takeProfit: target,
          lastPrice: bar.close,
          unrealizedR: +((mark - entry) / risk).toFixed(3),
          status: "OPEN_NOT_COUNTED"
        };
        i = h4.length;
        break;
      }
    }

    if (closed) {
      trades.push(closed);
      continue;
    }
    if (openTrade) break;
    i++;
  }

  let previousExit = start;
  let previousSignal = start;
  const valid = trades.every(trade => {
    const signalTime = Date.parse(trade.signalTime);
    const exitTime = Date.parse(trade.exitTime);
    const ok = Number.isFinite(signalTime) && Number.isFinite(exitTime) &&
      signalTime > start && signalTime > previousSignal &&
      signalTime > previousExit && exitTime > signalTime &&
      trade.side === "BUY" && trade.stopLoss < trade.entry &&
      trade.takeProfit > trade.entry && Number.isFinite(trade.netR);
    if (ok) { previousSignal = signalTime; previousExit = exitTime; }
    return ok;
  });

  return {
    ...common,
    status: valid ? "COLLECTING_FROZEN_FORWARD_SAMPLE" : "INTEGRITY_FAILED",
    integrity: { valid, closedTradeCount: trades.length, openTradeExcluded: !!openTrade },
    metrics: valid ? comparison.metrics(trades) : null,
    closedTrades: valid ? trades : [],
    openTrade: valid ? openTrade : null,
    winProbability: "UNAVAILABLE",
    costModel: {
      assumedSpreadUSD: SPREAD_USD,
      slippagePerSideUSD: slippage,
      commission: "NOT_INCLUDED_UNVERIFIED",
      swap: "NOT_INCLUDED_UNVERIFIED"
    }
  };
}

function runForwardCandidateTests(candles, startTime, now = Date.now()) {
  const h4 = base.makeH4(candles).filter(bar => bar.end <= now);
  const d1 = comparison.aggregateD1(candles, now);
  return {
    engine: "QUANT_PRO_FROZEN_H4_CANDIDATE_FORWARD_V1",
    mode: "RESEARCH_ONLY",
    startTime: new Date(typeof startTime === "number" ? startTime : Date.parse(startTime)).toISOString(),
    lastCompletedH4: h4.length ? new Date(h4[h4.length - 1].end).toISOString() : null,
    completedH4Count: h4.length,
    completedD1Count: d1.length,
    rulesFrozen: true,
    variants: ["C_H4_BOLLINGER_D1_VOLATILITY", "D_H4_BOLLINGER_H4_VOLATILITY"],
    results: [
      ...SLIPPAGES.map(s => runOne(candles, startTime, now, s, "D1_ATR14_GT_ATR100")),
      ...SLIPPAGES.map(s => runOne(candles, startTime, now, s, "H4_ATR14_GT_MEDIAN50"))
    ],
    persistence: "NOT_STORED_PERMANENTLY; PROVIDER_ROLLING_WINDOW_CAN_DROP_OLD_TRADES",
    executionStatus: "RESEARCH_ONLY_NOT_TRADE_READY",
    warning: "İleri test yalnızca sınır tarihinden sonra tamamlanmış H4 mumlarını kullanır. Açık işlemler kazanma oranı ve performans metriklerine dahil edilmez. Sonuçlar Twelve Data OHLC ve varsayılan spread/kayma modelidir; XM gerçek alış-satış, komisyon ve swap doğrulanmamıştır. Kazanma olasılığı UNAVAILABLE."
  };
}

module.exports = { runForwardCandidateTests };
