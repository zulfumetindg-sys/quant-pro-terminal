"use strict";

// Fixed-rule chronological walk-forward evaluation over completed calendar years.
// No parameter search is performed. Every year is scored only after its own
// prior-history warmup. This is a research report, not a live win probability.

const fs = require("node:fs");
const path = require("node:path");
const engine = require("../api/backtest").__test;

function loadCandles(file) {
  let raw = fs.readFileSync(file, "utf8");
  if (raw.charCodeAt(0) === 65279) raw = raw.slice(1);
  const lines = raw.trim().split(/\r?\n/);
  if (lines.length < 501) throw new Error("HISTORICAL_CSV_TOO_SMALL");
  const headers = lines[0].split(",").map(x => x.trim().toLowerCase());
  const required = ["datetime", "open", "high", "low", "close"];
  for (const key of required) if (!headers.includes(key)) throw new Error("CSV_MISSING_COLUMN: " + key);
  const rows = lines.slice(1).map(line => {
    const cells = line.split(",");
    const row = {};
    headers.forEach((key, i) => { row[key] = (cells[i] || "").trim(); });
    return row;
  });
  return engine.normalizeHistoricalCandles(rows, Date.now());
}

function completedCalendarYears(candles) {
  const firstYear = new Date(candles[0].time).getUTCFullYear();
  const lastYear = new Date(candles[candles.length - 1].time).getUTCFullYear();
  const periods = [];
  for (let year = firstYear + 1; year <= lastYear; year++) {
    const start = Date.UTC(year, 0, 1);
    const end = Date.UTC(year + 1, 0, 1);
    if (candles.some(c => c.time < start) && candles.some(c => c.time >= end)) {
      periods.push({
        name: String(year),
        start: new Date(start).toISOString(),
        end: new Date(end).toISOString()
      });
    }
  }
  return periods;
}

function aggregateTrades(trades) {
  const sorted = [...trades].sort((a, b) => Date.parse(a.exitTime) - Date.parse(b.exitTime));
  const wins = sorted.filter(t => t.netR > 0);
  const losses = sorted.filter(t => t.netR < 0);
  const grossWinR = wins.reduce((s, t) => s + t.netR, 0);
  const grossLossR = Math.abs(losses.reduce((s, t) => s + t.netR, 0));
  let equity = 0, peak = 0, maxDrawdownR = 0, lossStreak = 0, longestLossStreak = 0;
  for (const trade of sorted) {
    equity += trade.netR;
    peak = Math.max(peak, equity);
    maxDrawdownR = Math.max(maxDrawdownR, peak - equity);
    if (trade.netR < 0) {
      lossStreak++;
      longestLossStreak = Math.max(longestLossStreak, lossStreak);
    } else if (trade.netR > 0) lossStreak = 0;
  }
  return {
    trades: sorted.length,
    wins: wins.length,
    losses: losses.length,
    winRatePercent: sorted.length ? Number((wins.length / sorted.length * 100).toFixed(2)) : null,
    profitFactor: grossLossR ? Number((grossWinR / grossLossR).toFixed(3)) : grossWinR ? "NO_LOSSES" : null,
    netR: Number(equity.toFixed(3)),
    expectancyR: sorted.length ? Number((equity / sorted.length).toFixed(4)) : null,
    chronologicalMaxDrawdownR: Number(maxDrawdownR.toFixed(3)),
    longestConsecutiveLosses: longestLossStreak,
    grossWinR: Number(grossWinR.toFixed(3)),
    grossLossR: Number(grossLossR.toFixed(3))
  };
}

function run(file, outputFile) {
  const candles = loadCandles(file);
  if (candles.length < 2000) throw new Error("INSUFFICIENT_LONG_HISTORY_FOR_RESEARCH");
  const h4 = engine.makeH4(candles);
  const indicators = engine.buildIndicators(candles);
  const periods = completedCalendarYears(candles);
  if (!periods.length) throw new Error("NO_COMPLETED_CALENDAR_YEAR_WITH_POST_PERIOD_DATA");

  const fallbackSpreadUSD = Number(process.env.QUANT_PRO_FALLBACK_SPREAD_USD || 0.30);
  const spreadMultipliers = [1.0, 1.5, 2.0];
  const slippages = [0.10, 0.20, 0.30, 0.50];
  const scenarios = spreadMultipliers.flatMap(spreadMultiplier => slippages.map(slippage => {
    const results = periods.map(period => engine.runBacktest(
      candles, h4, indicators, slippage, period, Date.now(), {
        includeTrades: true, spreadUSD: fallbackSpreadUSD, spreadMultiplier
      }
    ));
    const valid = results.filter(r => r.periodStatus === "PERIOD_COMPLETE" &&
      r.warmupComplete === true && r.continuityComplete === true && Array.isArray(r.closedTrades));
    const excluded = results.filter(r => !valid.includes(r)).map(r => ({
      period: r.period,
      status: r.periodStatus,
      warning: r.warning || null,
      warmupAvailable: r.warmupAvailable || null
    }));
    const trades = valid.flatMap(r => r.closedTrades.map(t => ({ ...t, period: r.period })));
    return {
      slippagePerSideUSD: slippage,
      observedSpreadMultiplier: spreadMultiplier,
      fallbackSpreadUSD,
      validYearCount: valid.length,
      requestedYearCount: periods.length,
      excludedPeriods: excluded,
      aggregate: aggregateTrades(trades),
      yearly: results.map(r => ({
        period: r.period,
        status: r.periodStatus,
        metrics: r.metrics,
        warning: r.warning || null
      }))
    };
  }));

  const report = {
    report: "QUANT_PRO_FIXED_RULES_CALENDAR_YEAR_WALK_FORWARD",
    strategy: "CURRENT_H1_H4_EMA_MACD_ATR_RULES_UNCHANGED",
    source: process.env.QUANT_PRO_SOURCE_LABEL || "EV Trading Labs OHLCV archive converted by convert-evtradelabs-xauusd.js",
    sourceFile: path.basename(file),
    dataIsXM: false,
    candleCount: candles.length,
    h4CandleCount: h4.length,
    firstCandle: new Date(candles[0].time).toISOString(),
    lastCandle: new Date(candles[candles.length - 1].time).toISOString(),
    periodPolicy: "FULL_CALENDAR_YEARS_ONLY; EACH_YEAR_HAS_PRIOR_WARMUP; NO_PARAMETER_OPTIMIZATION",
    executionModel: process.env.QUANT_PRO_EXECUTION_MODEL || "NEXT_H1_OPEN_PROXY; MID_OHLC; OBSERVED_H1_OPEN_SPREAD_SCALED_AT_1X_1.5X_2X; FALLBACK_SPREAD_WHEN_MISSING; SLIPPAGE_PER_SIDE_STRESSED",
    spreadSource: process.env.QUANT_PRO_SPREAD_SOURCE || "Per-candle source-feed opening bid/ask spread when present; not XM execution spread and not intrabar-varying spread",
    commissionIncluded: false,
    sourceAttribution: process.env.QUANT_PRO_ATTRIBUTION || "EV Trading Labs",
    observedSpreadMultipliers: spreadMultipliers,
    fallbackSpreadUSD,
    slippageScenariosPerSideUSD: slippages,
    xmExecutionParityVerified: false,
    scenarios,
    historicalWinProbability: "UNAVAILABLE_UNTIL_DATA_AND_EXECUTION_PARITY_ARE_VERIFIED",
    tradeReadiness: "RESEARCH_ONLY_NOT_TRADE_READY",
    generatedAt: new Date().toISOString()
  };
  const json = JSON.stringify(report, null, 2) + "\n";
  process.stdout.write(json);
  if (outputFile) {
    fs.mkdirSync(path.dirname(path.resolve(outputFile)), { recursive: true });
    fs.writeFileSync(outputFile, json, "utf8");
  }
  return report;
}

if (require.main === module) {
  const file = process.argv[2] || "/tmp/XAUUSD_1h_evtradelabs.csv";
  const output = process.argv[3] || "/tmp/quant-pro-evtradelabs-walkforward.json";
  run(file, output);
}

module.exports = { completedCalendarYears, aggregateTrades, run };
