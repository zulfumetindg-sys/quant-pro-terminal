"use strict";

// Predeclared ADX regime filter screen. Development years only; no holdout access.
const fs = require("node:fs");
const {
  PERIODS, loadCandles, strategySignal, runOne, metrics
} = require("./run-entry-strategy-comparison");

const THRESHOLDS = [10, 15, 20, 25, 30, 35];
const DEVELOPMENT = PERIODS.filter(p => p.partition === "DEVELOPMENT");
const SPREAD_USD = 0.50;
const SLIPPAGE_USD = 0.20;
const BLOCK_LENGTH = 10;
const REPLICATES = 10000;
const FAMILY_ALPHA = 0.05;
const FAMILY_TESTS = THRESHOLDS.length * 2;

function adxSeries(candles, period = 14) {
  const out = Array(candles.length).fill(null);
  if (candles.length < period * 2 + 1) return out;
  const tr = Array(candles.length).fill(0);
  const plus = Array(candles.length).fill(0);
  const minus = Array(candles.length).fill(0);
  for (let i = 1; i < candles.length; i++) {
    const up = candles[i].high - candles[i - 1].high;
    const down = candles[i - 1].low - candles[i].low;
    plus[i] = up > down && up > 0 ? up : 0;
    minus[i] = down > up && down > 0 ? down : 0;
    tr[i] = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close)
    );
  }
  let trSum = 0, plusSum = 0, minusSum = 0;
  for (let i = 1; i <= period; i++) {
    trSum += tr[i]; plusSum += plus[i]; minusSum += minus[i];
  }
  const dx = Array(candles.length).fill(null);
  const calcDx = i => {
    if (trSum <= 0) return 0;
    const pdi = 100 * plusSum / trSum;
    const mdi = 100 * minusSum / trSum;
    return pdi + mdi === 0 ? 0 : 100 * Math.abs(pdi - mdi) / (pdi + mdi);
  };
  dx[period] = calcDx(period);
  for (let i = period + 1; i < candles.length; i++) {
    trSum = trSum - trSum / period + tr[i];
    plusSum = plusSum - plusSum / period + plus[i];
    minusSum = minusSum - minusSum / period + minus[i];
    dx[i] = calcDx(i);
  }
  const firstAdx = period * 2 - 1;
  let initial = 0;
  for (let i = period; i <= firstAdx; i++) {
    if (!Number.isFinite(dx[i])) return out;
    initial += dx[i];
  }
  out[firstAdx] = initial / period;
  for (let i = firstAdx + 1; i < candles.length; i++) {
    out[i] = ((out[i - 1] * (period - 1)) + dx[i]) / period;
  }
  return out;
}

function familywiseLowerBound(trades, candidateIndex, alpha = FAMILY_ALPHA, replicates = REPLICATES) {
  const values = trades.map(t => t.netR).filter(Number.isFinite);
  if (!values.length) return null;
  let state = (20261201 + candidateIndex * 7919) >>> 0;
  const random = () => {
    state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
  const means = [];
  for (let b = 0; b < replicates; b++) {
    let total = 0, count = 0;
    while (count < values.length) {
      const start = Math.floor(random() * values.length);
      for (let k = 0; k < BLOCK_LENGTH && count < values.length; k++) {
        total += values[(start + k) % values.length];
        count++;
      }
    }
    means.push(total / values.length);
  }
  means.sort((a, b) => a - b);
  const adjustedAlpha = alpha / FAMILY_TESTS;
  const index = Math.max(0, Math.min(means.length - 1, Math.floor(adjustedAlpha * (means.length - 1))));
  return {
    lowerFamilywise95: +means[index].toFixed(4),
    adjustedAlpha: +adjustedAlpha.toFixed(6),
    familyTests: FAMILY_TESTS,
    replicates,
    blockLength: BLOCK_LENGTH,
    method: "CIRCULAR_MOVING_BLOCK_BOOTSTRAP_BONFERRONI"
  };
}

function run(file, outputFile) {
  const candles = loadCandles(file);
  const h4 = require("../api/backtest").__test.makeH4(candles);
  const indicators = require("../api/backtest").__test.buildIndicators(candles);
  indicators.adx14 = adxSeries(candles, 14);
  indicators.h4Adx14 = adxSeries(h4, 14);
  const candidates = [
    ...THRESHOLDS.map(x => ({ name: "H1_ADX_" + x, timeframe: "H1", threshold: x })),
    ...THRESHOLDS.map(x => ({ name: "H4_ADX_" + x, timeframe: "H4", threshold: x }))
  ];
  const results = candidates.map((candidate, index) => {
    const yearly = DEVELOPMENT.map(period => {
      const r = runOne(candles, h4, indicators, candidate.name, period, SPREAD_USD, SLIPPAGE_USD);
      return { year: period.name, status: r.status, metrics: r.metrics, trades: r.trades || [] };
    });
    const trades = yearly.flatMap(y => y.trades);
    const aggregate = metrics(trades);
    const adjusted = familywiseLowerBound(trades, index);
    const yearlyConsistent = yearly.every(y => y.status === "COMPLETE" && y.metrics && y.metrics.profitFactor > 0.90);
    const passes = trades.length >= 100 &&
      typeof aggregate.profitFactor === "number" && aggregate.profitFactor > 1 &&
      adjusted && adjusted.lowerFamilywise95 > 0 && yearlyConsistent;
    return {
      candidate: candidate.name,
      timeframe: candidate.timeframe,
      threshold: candidate.threshold,
      yearly: yearly.map(({ trades: _trades, ...row }) => row),
      aggregate,
      familywiseConfidence: adjusted,
      yearlyConsistencyGate: yearlyConsistent,
      passesPredeclaredGate: Boolean(passes)
    };
  });
  const report = {
    report: "XAUUSD_ADX_REGIME_FILTER_DEVELOPMENT_SCREEN",
    dataSource: "Sepaul Research public XAUUSD H1 BID OHLC; not XM execution data",
    developmentYears: DEVELOPMENT.map(p => p.name),
    holdoutAccessed: false,
    fixedRules: {
      baseSignal: "H1 EMA20/50 + MACD direction; completed H4 EMA8/20 direction",
      adx: "Wilder ADX(14), computed on completed bars only",
      thresholds: THRESHOLDS,
      spreadUSD: SPREAD_USD,
      slippagePerSideUSD: SLIPPAGE_USD,
      stop: "ATR14 x 1.5",
      target: "2R",
      maxHoldingHours: 72
    },
    selectionGate: ">=100 trades; PF>1; Bonferroni-adjusted one-sided 95% block-bootstrap lower expectancy bound >0; PF>0.90 in each development year",
    results,
    decision: results.some(r => r.passesPredeclaredGate)
      ? "DEVELOPMENT_CANDIDATE_REQUIRES_FROZEN_HOLDOUT"
      : "NO_ADX_FILTER_PASSES_DEVELOPMENT_GATE",
    generatedAt: new Date().toISOString()
  };
  const json = JSON.stringify(report, null, 2) + "\n";
  process.stdout.write(json);
  if (outputFile) {
    fs.mkdirSync(require("node:path").dirname(require("node:path").resolve(outputFile)), { recursive: true });
    fs.writeFileSync(outputFile, json);
  }
  return report;
}

if (require.main === module) run(process.argv[2] || "/tmp/XAUUSD_secondary_h1.csv", process.argv[3] || "reports/xauusd-adx-regime-screen.json");
module.exports = { THRESHOLDS, DEVELOPMENT, adxSeries, familywiseLowerBound, run };
