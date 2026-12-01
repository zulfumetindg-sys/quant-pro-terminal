"use strict";

// Development-only XAUUSD liquidity sweep / failed-breakout reclaim test.
// Fixed rules; this script never reads 2024-2026 holdout periods.
const fs = require("node:fs");
const path = require("node:path");
const engine = require("../api/backtest").__test;
const { metrics, blockBootstrapExpectancyCI } = require("./run-entry-strategy-comparison");

const PERIODS = [
  { name: "2022", start: "2022-01-01T00:00:00Z", end: "2023-01-01T00:00:00Z" },
  { name: "2023", start: "2023-01-01T00:00:00Z", end: "2024-01-01T00:00:00Z" }
];
const LOOKBACK = 24;
const STOP_BUFFER_ATR = 0.10;
const MIN_STOP_ATR = 0.50;
const MAX_STOP_ATR = 2.00;
const TARGET_R = 2.0;
const MAX_HOLD_HOURS = 72;
const SPREAD_USD = 0.50;
const SLIPPAGES = [0.10, 0.20, 0.30];

function load(file) {
  const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  const lines = raw.trim().split(/\r?\n/);
  const headers = lines[0].split(",").map(x => x.trim().toLowerCase());
  const rows = lines.slice(1).map(line => {
    const cells = line.split(",");
    const row = {};
    headers.forEach((key, i) => { row[key] = (cells[i] || "").trim(); });
    return row;
  });
  const candles = engine.normalizeHistoricalCandles(rows, Date.now());
  if (candles.length < 2000) throw new Error("INSUFFICIENT_HISTORY");
  return candles;
}

function signalAt(candles, atr, i) {
  if (i < LOOKBACK || i + 1 >= candles.length) return null;
  const c = candles[i], a = atr[i];
  if (!Number.isFinite(a) || a <= 0) return null;
  const prior = candles.slice(i - LOOKBACK, i);
  const priorHigh = Math.max(...prior.map(x => x.high));
  const priorLow = Math.min(...prior.map(x => x.low));
  const sweptLow = c.low < priorLow && c.close > priorLow;
  const sweptHigh = c.high > priorHigh && c.close < priorHigh;
  // H1 OHLC cannot resolve the intrabar order when both sides are swept.
  if (sweptLow === sweptHigh) return null;
  const side = sweptLow ? "BUY" : "SELL";
  const entryRef = candles[i + 1].open;
  const stopRef = side === "BUY"
    ? c.low - a * STOP_BUFFER_ATR
    : c.high + a * STOP_BUFFER_ATR;
  const risk = side === "BUY" ? entryRef - stopRef : stopRef - entryRef;
  if (!(risk >= a * MIN_STOP_ATR && risk <= a * MAX_STOP_ATR)) return null;
  return { side, stopRef, riskAtr: risk / a };
}

function execute(candles, i, signal, slippage, maxIndex) {
  const side = signal.side;
  const ref = candles[i + 1].open;
  const entry = side === "BUY" ? ref + SPREAD_USD + slippage : ref - slippage;
  // Preserve the swept extreme as the structural stop, with entry-side costs reflected.
  const sl = signal.stopRef;
  const risk = side === "BUY" ? entry - sl : sl - entry;
  if (!(risk > 0)) return null;
  const tp = side === "BUY" ? entry + TARGET_R * risk : entry - TARGET_R * risk;
  const maxExitTime = candles[i].time + 3600000 + MAX_HOLD_HOURS * 3600000;

  for (let j = i + 1; j <= maxIndex; j++) {
    const c = candles[j];
    const hitSL = side === "BUY" ? c.low <= sl : c.high + SPREAD_USD >= sl;
    const hitTP = side === "BUY" ? c.high >= tp : c.low + SPREAD_USD <= tp;
    let exit, reason;
    // Conservative stop-first rule if both levels are touched in one H1 bar.
    if (hitSL) {
      const openExit = side === "BUY" ? c.open : c.open + SPREAD_USD;
      const gap = side === "BUY" ? openExit <= sl : openExit >= sl;
      exit = gap
        ? (side === "BUY" ? openExit - slippage : openExit + slippage)
        : (side === "BUY" ? sl - slippage : sl + slippage);
      reason = "STRUCTURAL_STOP";
    } else if (hitTP) {
      exit = side === "BUY" ? tp - slippage : tp + slippage;
      reason = "2R_TARGET";
    } else if (c.time + 3600000 >= maxExitTime || j === maxIndex) {
      exit = side === "BUY" ? c.close - slippage : c.close + SPREAD_USD + slippage;
      reason = "TIME_EXIT";
    } else continue;
    const pnl = side === "BUY" ? exit - entry : entry - exit;
    return { side, entry, stopLoss: sl, takeProfit: tp, exit, reason,
      netR: +(pnl / risk).toFixed(4), exitIndex: j };
  }
  return null;
}

function runPeriod(candles, atr, period, slippage) {
  const start = Date.parse(period.start), end = Date.parse(period.end);
  const warm = candles.filter(c => c.time + 3600000 <= start);
  if (warm.length < 400) return { status: "WARMUP_INCOMPLETE", trades: [] };
  const scored = candles.filter(c => c.time >= start && c.time < end);
  if (!scored.length || scored[0].time - start > 96 * 3600000 ||
      end - (scored[scored.length - 1].time + 3600000) > 96 * 3600000) {
    return { status: "PERIOD_BOUNDARY_GAP", trades: [] };
  }
  for (let k = 1; k < scored.length; k++) {
    if (scored[k].time - scored[k - 1].time > 96 * 3600000) {
      return { status: "INTERNAL_DATA_GAP", trades: [] };
    }
  }
  const first = candles.findIndex(c => c.time >= start);
  const after = candles.findIndex(c => c.time >= end);
  const last = after >= 0 ? after - 1 : candles.length - 1;
  let i = Math.max(LOOKBACK, first - 1);
  const trades = [];
  while (i < last) {
    const closeTime = candles[i].time + 3600000;
    if (closeTime <= start || closeTime >= end) { i++; continue; }
    const signal = signalAt(candles, atr, i);
    if (!signal) { i++; continue; }
    const trade = execute(candles, i, signal, slippage, last);
    if (!trade) { i++; continue; }
    const exitIndex = trade.exitIndex;
    delete trade.exitIndex;
    trades.push(trade);
    i = Math.max(i + 1, exitIndex + 1);
  }
  return { status: "COMPLETE", metrics: metrics(trades), trades };
}

function run(input, output) {
  const candles = load(input);
  const indicators = engine.buildIndicators(candles);
  const rows = [];
  for (const slip of SLIPPAGES) {
    const yearly = PERIODS.map(p => {
      const r = runPeriod(candles, indicators.atr, p, slip);
      return { year: p.name, status: r.status, metrics: r.metrics, trades: r.trades };
    });
    const trades = yearly.flatMap(x => x.trades || []);
    const m = metrics(trades);
    const ci = blockBootstrapExpectancyCI(trades, 5000, 10, 20261202);
    rows.push({ slippagePerSideUSD: slip, yearly: yearly.map(({trades, ...x}) => x),
      aggregate: m, expectancyCI95: ci,
      passesDevelopmentGate: trades.length >= 100 && typeof m.profitFactor === "number" &&
        m.profitFactor > 1 && ci.lower95 > 0 });
  }
  const report = {
    report: "XAUUSD_LIQUIDITY_SWEEP_FAILED_BREAKOUT_RECLAIM_DEVELOPMENT_ONLY",
    dataSource: "Sepaul Research H1 BID OHLC; not XM execution data",
    holdoutAccessed: false,
    rules: {
      setup: "Current H1 candle sweeps the prior 24 completed H1 bars' high or low and closes back inside the prior range",
      ambiguity: "Skip candles sweeping both sides; H1 OHLC cannot establish intrabar sequence",
      entry: "Next H1 open",
      stop: "Beyond sweep extreme by 0.10 ATR; accept only 0.50-2.00 ATR entry-to-stop distance",
      target: "2R",
      maxHoldHours: MAX_HOLD_HOURS,
      spreadUSD: SPREAD_USD,
      slippagePerSideUSD: SLIPPAGES,
      intrabarCollision: "Stop first",
      commissionAndSwapIncluded: false
    },
    developmentYears: ["2022", "2023"],
    results: rows,
    decision: rows.some(x => x.passesDevelopmentGate)
      ? "CANDIDATE_ELIGIBLE_FOR_ONE_TIME_HOLDOUT_REVIEW"
      : "NO_DEVELOPMENT_EDGE; DO_NOT_OPEN_HOLDOUT",
    historicalWinProbability: "UNAVAILABLE",
    tradeReadiness: "RESEARCH_ONLY_NOT_TRADE_READY"
  };
  const json = JSON.stringify(report, null, 2) + "\n";
  process.stdout.write(json);
  if (output) {
    fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
    fs.writeFileSync(output, json);
  }
  return report;
}

if (require.main === module) run(process.argv[2] || "/tmp/XAUUSD_secondary_h1.csv",
  process.argv[3] || "reports/xauusd-liquidity-sweep-development.json");
module.exports = { LOOKBACK, STOP_BUFFER_ATR, MIN_STOP_ATR, MAX_STOP_ATR, TARGET_R,
  signalAt, execute, runPeriod, run };
