"use strict";

// Predeclared, non-optimised strategy comparison.
// Development: 2022-2023. Final candidate holdout: 2024-2025.
// The holdout is evaluated once per workflow run and is not used to tune rules.

const fs = require("node:fs");
const path = require("node:path");
const engine = require("../api/backtest").__test;

const STRATEGIES = ["BASELINE_EMA_MACD", "PULLBACK_RECLAIM_EMA20", "BREAKOUT_20_H1", "ASIA_RANGE_BREAKOUT", "RSI2_RECLAIM_H4_TREND", "EMA20_WICK_RECLAIM_H4", "BREAKOUT_RETEST_20_H1"];
const PERIODS = [
  { name: "2022", start: "2022-01-01T00:00:00Z", end: "2023-01-01T00:00:00Z", partition: "DEVELOPMENT" },
  { name: "2023", start: "2023-01-01T00:00:00Z", end: "2024-01-01T00:00:00Z", partition: "DEVELOPMENT" },
  { name: "2024", start: "2024-01-01T00:00:00Z", end: "2025-01-01T00:00:00Z", partition: "FINAL_HOLDOUT" },
  { name: "2025", start: "2025-01-01T00:00:00Z", end: "2026-01-01T00:00:00Z", partition: "FINAL_HOLDOUT" },
  { name: "2026_YTD", start: "2026-01-01T00:00:00Z", end: "2026-10-01T15:00:00Z", partition: "UNSEEN_2026_HOLDOUT" }
];
const STOP_ATR = 1.5;
const TARGET_R = 2;
const MAX_HOLD_HOURS = 72;
const MAX_ENTRY_DISTANCE_PERCENT = 0.10;

function loadCandles(file) {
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

function strategySignal(candles, h4, indicators, i, h4Index, strategy) {
  if (strategy === "BASELINE_EMA_MACD" || strategy.startsWith("EMA_STRENGTH_") || strategy.startsWith("H4_STRENGTH_") || strategy.startsWith("H1_ADX_") || strategy.startsWith("H4_ADX_") || strategy === "D1_ALIGNMENT" || strategy === "D1_EMA_ORDER" || strategy.startsWith("SESSION_") || strategy === "MACD_ZERO_CROSS") {
    const signal = engine.getSignal(candles, h4, indicators, i, h4Index, {
      includeDiagnostics: strategy !== "BASELINE_EMA_MACD"
    });
    if (!signal || strategy === "BASELINE_EMA_MACD") return signal;
    if (strategy === "MACD_ZERO_CROSS") {
      const current = indicators.histogram[i], previous = indicators.histogram[i - 1];
      if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
      const crossed = signal.side === "BUY" ? previous <= 0 && current > 0 : previous >= 0 && current < 0;
      return crossed ? signal : null;
    }
    if (strategy.startsWith("H4_STRENGTH_")) {
      const threshold = Number(strategy.slice("H4_STRENGTH_".length));
      const strength = signal.trendDiagnostics?.h4EmaSpreadPercent;
      return Number.isFinite(threshold) && Number.isFinite(strength) && strength >= threshold ? signal : null;
    }
    if (strategy.startsWith("SESSION_")) {
      const entryTime = candles[i + 1]?.time;
      if (!Number.isFinite(entryTime)) return null;
      const hourIn = timeZone => Number(new Intl.DateTimeFormat("en-GB", {
        timeZone, hour: "2-digit", hourCycle: "h23"
      }).format(new Date(entryTime)));
      const utcHour = new Date(entryTime).getUTCHours();
      let allowed = false;
      if (strategy === "SESSION_LONDON_AM") {
        const h = hourIn("Europe/London"); allowed = h >= 8 && h < 12;
      } else if (strategy === "SESSION_NY_AM") {
        const h = hourIn("America/New_York"); allowed = h >= 8 && h < 12;
      } else if (strategy === "SESSION_OVERLAP") {
        const london = hourIn("Europe/London"); allowed = london >= 13 && london < 16;
      } else if (strategy === "SESSION_ACTIVE_UTC") {
        allowed = utcHour >= 7 && utcHour < 17;
      }
      return allowed ? signal : null;
    }
    if (strategy === "D1_ALIGNMENT" || strategy === "D1_EMA_ORDER") {
      const daily = indicators.d1Diagnostics?.[i];
      if (!daily) return null;
      const aligned = strategy === "D1_ALIGNMENT"
        ? daily.confirmation === signal.side
        : daily.emaTrend === signal.side;
      return aligned ? signal : null;
    }
    if (strategy.startsWith("H1_ADX_")) {
      const threshold = Number(strategy.slice("H1_ADX_".length));
      const strength = indicators.adx14?.[i];
      return Number.isFinite(threshold) && Number.isFinite(strength) && strength >= threshold ? signal : null;
    }
    if (strategy.startsWith("H4_ADX_")) {
      const threshold = Number(strategy.slice("H4_ADX_".length));
      const strength = indicators.h4Adx14?.[h4Index];
      return Number.isFinite(threshold) && Number.isFinite(strength) && strength >= threshold ? signal : null;
    }
    const threshold = Number(strategy.slice("EMA_STRENGTH_".length));
    const strength = signal.trendDiagnostics?.h1EmaSpreadAtr;
    return Number.isFinite(threshold) && Number.isFinite(strength) && strength >= threshold
      ? signal : null;
  }
  if (strategy === "ASIA_RANGE_BREAKOUT") {
    if (h4Index < 20) return null;
    const candle = candles[i];
    const hour = new Date(candle.time).getUTCHours();
    if (hour < 6 || hour > 9) return null;
    const dayStartIndex = i - hour;
    const asia = candles.slice(dayStartIndex, dayStartIndex + 6);
    if (asia.length !== 6) return null;
    const day = new Date(candle.time).toISOString().slice(0, 10);
    for (let h = 0; h < 6; h++) {
      const expected = new Date(day + "T00:00:00Z").getTime() + h * 3600000;
      if (asia[h].time !== expected) return null;
    }
    const rangeHigh = Math.max(...asia.map(c => c.high));
    const rangeLow = Math.min(...asia.map(c => c.low));
    const h4Side = engine.trend(h4, h4Index, 8, 20);
    const prevClose = candles[i - 1]?.close;
    const atr = indicators.atr[i];
    if (!Number.isFinite(prevClose) || !Number.isFinite(atr) || atr <= 0) return null;
    let side = null;
    if (h4Side === "BUY" && prevClose <= rangeHigh && candle.close > rangeHigh) side = "BUY";
    if (h4Side === "SELL" && prevClose >= rangeLow && candle.close < rangeLow) side = "SELL";
    if (!side) return null;
    const nextOpen = candles[i + 1]?.open;
    if (!Number.isFinite(nextOpen) || nextOpen <= 0) return null;
    const distance = Math.abs(nextOpen - candle.close) / candle.close * 100;
    if (distance > MAX_ENTRY_DISTANCE_PERCENT) return null;
    return { side, atr, entryDistancePercent: distance, asiaRangeHigh: rangeHigh, asiaRangeLow: rangeLow };
  }
  if (strategy === "BREAKOUT_RETEST_20_H1") {
    if (h4Index < 20 || i < 25) return null;
    const h4Side = engine.trend(h4, h4Index, 8, 20);
    const candle = candles[i], close = candle.close, prevClose = candles[i - 1].close;
    const fast = indicators.e20[i], slow = indicators.e50[i], histogram = indicators.histogram[i], atr = indicators.atr[i];
    if (![close,prevClose,fast,slow,histogram,atr].every(Number.isFinite) || atr <= 0) return null;
    let side = null;
    for (let lookback = 1; lookback <= 4 && !side; lookback++) {
      const breakoutIndex = i - lookback;
      const prior = candles.slice(breakoutIndex - 20, breakoutIndex);
      if (prior.length !== 20) continue;
      const priorHigh = Math.max(...prior.map(c => c.high));
      const priorLow = Math.min(...prior.map(c => c.low));
      const breakout = candles[breakoutIndex];
      const beforeBreakout = candles[breakoutIndex - 1]?.close;
      if (!Number.isFinite(beforeBreakout)) continue;
      if (h4Side === "BUY" && fast > slow && histogram > 0 &&
          beforeBreakout <= priorHigh && breakout.close > priorHigh &&
          candle.low <= priorHigh && close > priorHigh) side = "BUY";
      if (h4Side === "SELL" && fast < slow && histogram < 0 &&
          beforeBreakout >= priorLow && breakout.close < priorLow &&
          candle.high >= priorLow && close < priorLow) side = "SELL";
    }
    if (!side) return null;
    const nextOpen = candles[i + 1]?.open;
    if (!Number.isFinite(nextOpen) || nextOpen <= 0) return null;
    const distance = Math.abs(nextOpen - close) / close * 100;
    if (distance > MAX_ENTRY_DISTANCE_PERCENT) return null;
    return { side, atr, entryDistancePercent: distance };
  }
  if (strategy === "RSI2_RECLAIM_H4_TREND" || strategy === "EMA20_WICK_RECLAIM_H4") {
    if (h4Index < 20 || i < 2) return null;
    const h4Side = engine.trend(h4, h4Index, 8, 20);
    const close = candles[i].close, prevClose = candles[i - 1].close;
    const fast = indicators.e20[i], slow = indicators.e50[i];
    const prevFast = indicators.e20[i - 1], atr = indicators.atr[i];
    if (![close,prevClose,fast,slow,prevFast,atr].every(Number.isFinite) || atr <= 0) return null;
    let side = null;
    if (strategy === "RSI2_RECLAIM_H4_TREND") {
      const currentRsi = indicators.rsi2?.[i], previousRsi = indicators.rsi2?.[i - 1];
      if (!Number.isFinite(currentRsi) || !Number.isFinite(previousRsi)) return null;
      if (h4Side === "BUY" && fast > slow && close > slow && previousRsi <= 10 && currentRsi > 10) side = "BUY";
      if (h4Side === "SELL" && fast < slow && close < slow && previousRsi >= 90 && currentRsi < 90) side = "SELL";
    } else {
      if (h4Side === "BUY" && fast > slow && prevClose > prevFast && candles[i].low <= fast && close > fast) side = "BUY";
      if (h4Side === "SELL" && fast < slow && prevClose < prevFast && candles[i].high >= fast && close < fast) side = "SELL";
    }
    if (!side) return null;
    const nextOpen = candles[i + 1]?.open;
    if (!Number.isFinite(nextOpen) || nextOpen <= 0) return null;
    const distance = Math.abs(nextOpen - close) / close * 100;
    if (distance > MAX_ENTRY_DISTANCE_PERCENT) return null;
    return { side, atr, entryDistancePercent: distance };
  }
  if (h4Index < 20 || i < 21) return null;
  const h4Side = engine.trend(h4, h4Index, 8, 20);
  if (h4Side !== "BUY" && h4Side !== "SELL") return null;
  const close = candles[i].close;
  const prevClose = candles[i - 1].close;
  const fast = indicators.e20[i];
  const slow = indicators.e50[i];
  const prevFast = indicators.e20[i - 1];
  const histogram = indicators.histogram[i];
  const atr = indicators.atr[i];
  if (![close, prevClose, fast, slow, prevFast, histogram, atr].every(Number.isFinite) || atr <= 0) return null;

  let side = null;
  if (strategy === "PULLBACK_RECLAIM_EMA20") {
    if (h4Side === "BUY" && fast > slow && prevClose <= prevFast && close > fast && histogram > 0) side = "BUY";
    if (h4Side === "SELL" && fast < slow && prevClose >= prevFast && close < fast && histogram < 0) side = "SELL";
  } else if (strategy === "BREAKOUT_20_H1") {
    // The breakout range ends at i-1. The signal candle is never included.
    const prior = candles.slice(i - 20, i);
    if (prior.length !== 20) return null;
    const priorHigh = Math.max(...prior.map(c => c.high));
    const priorLow = Math.min(...prior.map(c => c.low));
    if (h4Side === "BUY" && fast > slow && close > priorHigh && histogram > 0) side = "BUY";
    if (h4Side === "SELL" && fast < slow && close < priorLow && histogram < 0) side = "SELL";
  }
  if (!side) return null;
  const nextOpen = candles[i + 1]?.open;
  if (!Number.isFinite(nextOpen) || nextOpen <= 0) return null;
  const distance = Math.abs(nextOpen - close) / close * 100;
  if (distance > MAX_ENTRY_DISTANCE_PERCENT) return null;
  return { side, atr, entryDistancePercent: distance };
}

function metrics(trades) {
  const wins = trades.filter(t => t.netR > 0);
  const losses = trades.filter(t => t.netR < 0);
  const winR = wins.reduce((s,t) => s+t.netR,0);
  const lossR = Math.abs(losses.reduce((s,t) => s+t.netR,0));
  let equity=0, peak=0, dd=0, streak=0, longest=0;
  for (const t of trades) {
    equity += t.netR; peak=Math.max(peak,equity); dd=Math.max(dd,peak-equity);
    if (t.netR < 0) { streak++; longest=Math.max(longest,streak); } else if (t.netR > 0) streak=0;
  }
  return {
    trades: trades.length, wins: wins.length, losses: losses.length,
    winRatePercent: trades.length ? +(wins.length/trades.length*100).toFixed(2) : null,
    profitFactor: lossR ? +(winR/lossR).toFixed(3) : winR ? "NO_LOSSES" : null,
    netR: +equity.toFixed(3), expectancyR: trades.length ? +(equity/trades.length).toFixed(4) : null,
    maxDrawdownR: +dd.toFixed(3), longestLossStreak: longest
  };
}


function calculateTradeBid(candles, i, signal, slippage, maxIndex, forceCloseAtEnd, spreadUSD) {
  const { side, atr } = signal;
  const executionReference = candles[i + 1].open;
  const riskDistance = Math.max(atr * STOP_ATR, Math.abs(executionReference) * 0.001);
  // Source candles are BID OHLC: BUY opens at ASK (BID + full spread),
  // SELL opens at BID. Closing a SELL pays ASK (BID + full spread).
  const entry = side === "BUY"
    ? executionReference + spreadUSD + slippage
    : executionReference - slippage;
  const sl = side === "BUY" ? entry - riskDistance : entry + riskDistance;
  const tp = side === "BUY" ? entry + riskDistance * TARGET_R : entry - riskDistance * TARGET_R;
  const maxHoldTime = candles[i].time + 3600000 + MAX_HOLD_HOURS * 3600000;
  for (let j = i + 1; j <= maxIndex; j++) {
    const candle = candles[j];
    const hitSL = side === "BUY" ? candle.low <= sl : candle.high + spreadUSD >= sl;
    const hitTP = side === "BUY" ? candle.high >= tp : candle.low + spreadUSD <= tp;
    let exit = null, exitReason = null;
    if (hitSL) {
      const openingExit = side === "BUY" ? candle.open : candle.open + spreadUSD;
      const gapped = side === "BUY" ? openingExit <= sl : openingExit >= sl;
      exit = gapped
        ? (side === "BUY" ? openingExit - slippage : openingExit + slippage)
        : (side === "BUY" ? sl - slippage : sl + slippage);
      exitReason = "STOP_LOSS";
    } else if (hitTP) {
      exit = side === "BUY" ? tp - slippage : tp + slippage;
      exitReason = "TAKE_PROFIT";
    } else if (candle.time + 3600000 >= maxHoldTime || (forceCloseAtEnd && j === maxIndex)) {
      exit = side === "BUY" ? candle.close - slippage : candle.close + spreadUSD + slippage;
      exitReason = "TIME_EXIT";
    }
    if (exit === null) continue;
    const profit = side === "BUY" ? exit - entry : entry - exit;
    return {
      side, entryReference: executionReference, entry, stopLoss: sl, takeProfit: tp,
      exit, exitTime: new Date(candle.time + 3600000).toISOString(), exitReason,
      entrySpreadUSD: side === "BUY" ? spreadUSD : 0,
      exitSpreadUSD: side === "SELL" ? spreadUSD : 0,
      netR: +((profit / riskDistance).toFixed(3)), exitIndex: j
    };
  }
  return { open: true, side, entry, stopLoss: sl, takeProfit: tp, status: "OPEN_NOT_COUNTED" };
}


function blockBootstrapExpectancyCI(trades, replicates = 2000, blockLength = 10, seed = 20261201) {
  const values = trades.map(t => t.netR).filter(Number.isFinite);
  if (!values.length) return { lower95: null, upper95: null, replicates: 0, blockLength, method: "CIRCULAR_MOVING_BLOCK_BOOTSTRAP" };
  let state = seed >>> 0;
  const random = () => {
    state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
  const means = [];
  for (let b = 0; b < replicates; b++) {
    let total = 0, count = 0;
    while (count < values.length) {
      const start = Math.floor(random() * values.length);
      for (let k = 0; k < blockLength && count < values.length; k++) {
        total += values[(start + k) % values.length];
        count++;
      }
    }
    means.push(total / values.length);
  }
  means.sort((a,b)=>a-b);
  const quantile = p => means[Math.min(means.length-1,Math.max(0,Math.floor(p*(means.length-1))))];
  return { lower95:+quantile(0.025).toFixed(4), upper95:+quantile(0.975).toFixed(4),
    replicates, blockLength, method:"CIRCULAR_MOVING_BLOCK_BOOTSTRAP",
    interpretation:"UNCERTAINTY_ESTIMATE_NOT_A_LIVE_WIN_PROBABILITY" };
}

function runOne(candles, h4, indicators, strategy, period, spreadUSD, slippage) {
  const start=Date.parse(period.start), end=Date.parse(period.end);
  const warm= candles.filter(c=>c.time+3600000<=start);
  if (warm.length<400 || engine.makeH4(warm).length<100) return {status:"WARMUP_INCOMPLETE",metrics:null};
  const scored=candles.filter(c=>c.time>=start && c.time<end);
  if (!scored.length) return {status:"NO_PERIOD_DATA",metrics:null};
  const gaps=[];
  const maxGap=96*3600000;
  if (scored[0].time-start>maxGap || end-(scored[scored.length-1].time+3600000)>maxGap) return {status:"PERIOD_BOUNDARY_GAP",metrics:null};
  for(let k=1;k<scored.length;k++) if(scored[k].time-scored[k-1].time>maxGap) gaps.push(k);
  if(gaps.length) return {status:"INTERNAL_DATA_GAP",metrics:null};

  let h4Index=-1, i=Math.max(60,candles.findIndex(c=>c.time>=start)-1);
  const firstAtOrAfterEnd=candles.findIndex(c=>c.time>=end);
  const lastIndex=firstAtOrAfterEnd>=0 ? firstAtOrAfterEnd-1 : (candles[candles.length-1].time+3600000>=end ? candles.length-1 : -1);
  if(lastIndex<0) return {status:"PERIOD_NOT_CLOSED",metrics:null};
  const trades=[];
  while(i<lastIndex) {
    const closeTime=candles[i].time+3600000;
    while(h4Index+1<h4.length && h4[h4Index+1].end<=closeTime) h4Index++;
    if(closeTime<=start || closeTime>=end) { i++; continue; }
    const signal=strategySignal(candles,h4,indicators,i,h4Index,strategy);
    if(!signal) { i++; continue; }
    const trade=calculateTradeBid(candles,i,signal,slippage,lastIndex,true,spreadUSD);
    if(trade.open) { i++; continue; }
    const exitIndex=trade.exitIndex; delete trade.exitIndex;
    trades.push(trade); i=Math.max(i+1,exitIndex+1);
  }
  return {status:"COMPLETE",metrics:metrics(trades),trades};
}

function run(file, outputFile) {
  const candles=loadCandles(file), h4=engine.makeH4(candles), indicators=engine.buildIndicators(candles);
  indicators.rsi2 = Array(candles.length).fill(null);
  for (let i=2;i<candles.length;i++) {
    let gains=0,losses=0;
    for (let j=i-1;j<=i;j++) {
      const change=candles[j].close-candles[j-1].close;
      if (change>0) gains+=change; else losses-=change;
    }
    indicators.rsi2[i] = gains===0 && losses===0 ? 50 : losses===0 ? 100 : gains===0 ? 0 : 100-(100/(1+gains/losses));
  }
  const spreadUSD=0.50, slippages=[0.10,0.20,0.30];
  const results=[];
  for(const strategy of STRATEGIES) for(const slippage of slippages) {
    const yearly=PERIODS.map(period=>{
      const r=runOne(candles,h4,indicators,strategy,period,spreadUSD,slippage);
      return {year:period.name,partition:period.partition,status:r.status,metrics:r.metrics};
    });
    for(const partition of ["DEVELOPMENT","FINAL_HOLDOUT","UNSEEN_2026_HOLDOUT"]) {
      const years=yearly.filter(y=>y.partition===partition);
      const allTrades=years.flatMap(y=>{
        const period=PERIODS.find(p=>p.name===y.year);
        return runOne(candles,h4,indicators,strategy,period,spreadUSD,slippage).trades || [];
      });
      const aggregate = metrics(allTrades);
      const confidenceInterval = blockBootstrapExpectancyCI(allTrades);
      results.push({strategy,slippagePerSideUSD:slippage,spreadUSD,partition,
        yearly:years,aggregate,
        expectancyConfidenceInterval:confidenceInterval,
        minimumSampleMet:allTrades.length>=100,
        positiveExpectancyEvidence:confidenceInterval.lower95 !== null && confidenceInterval.lower95 > 0,
        decision:"RESEARCH_ONLY_NO_AUTOMATIC_SELECTION"});
    }
  }
  const report={
    report:"PREDECLARED_XAUUSD_ENTRY_STRATEGY_COMPARISON",
    dataSource:"Sepaul Research public XAUUSD H1 BID OHLC; not XM execution data",
    candleCount:candles.length,h4CandleCount:h4.length,
    firstCandle:new Date(candles[0].time).toISOString(),lastCandle:new Date(candles[candles.length-1].time).toISOString(),
    protocol:{
      developmentYears:["2022","2023"],finalHoldoutYears:["2024","2025"],unseen2026Holdout:"2026-01-01 through 2026-10-01 15:00 UTC; evaluate once; no tuning",
      holdoutUse:"2024-2025 previously inspected; 2026_YTD is a new unseen evaluation period; no parameter tuning on either",
      candidates:STRATEGIES,
      signalTiming:"COMPLETED_H1_CLOSE; ENTRY_NEXT_H1_OPEN",
      h4:"COMPLETED_H4_ONLY",d1:"NOT_USED",
      stop:"ATR14 x 1.5",target:"2R",maxHoldingHours:MAX_HOLD_HOURS,
      maxEntryDistancePercent:MAX_ENTRY_DISTANCE_PERCENT,
      costModel:"FIXED_TOTAL_SPREAD_0.50_USD; DIRECTIONAL_BID_ASK; SLIPPAGE_PER_SIDE_0.10_0.20_0.30_USD",
      commissionIncluded:false,xmExecutionParityVerified:false,
      caveat:"Candidate comparison is exploratory. The 2024-2025 baseline has been previously inspected; candidate holdout results are not used to tune these fixed rules."
    },
    results,
    historicalWinProbability:"UNAVAILABLE",
    tradeReadiness:"RESEARCH_ONLY_NOT_TRADE_READY",
    generatedAt:new Date().toISOString()
  };
  const json=JSON.stringify(report,null,2)+"\n";
  process.stdout.write(json);
  if(outputFile){fs.mkdirSync(path.dirname(path.resolve(outputFile)),{recursive:true});fs.writeFileSync(outputFile,json);}
  return report;
}
if(require.main===module) run(process.argv[2]||"/tmp/XAUUSD_secondary_h1.csv",process.argv[3]||"reports/entry-strategy-comparison.json");
module.exports={STRATEGIES,PERIODS,loadCandles,strategySignal,calculateTradeBid,metrics,blockBootstrapExpectancyCI,runOne,run};
