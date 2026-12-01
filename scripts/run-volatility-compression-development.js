"use strict";

// Fixed-rule H1 volatility-compression breakout. Development years only.
const fs = require("node:fs");
const path = require("node:path");
const engine = require("../api/backtest").__test;
const { metrics, blockBootstrapExpectancyCI } = require("./run-entry-strategy-comparison");
const YEARS = [
  { year: "2022", start: Date.parse("2022-01-01T00:00:00Z"), end: Date.parse("2023-01-01T00:00:00Z") },
  { year: "2023", start: Date.parse("2023-01-01T00:00:00Z"), end: Date.parse("2024-01-01T00:00:00Z") }
];
const ATR_LOOKBACK = 100, BREAKOUT_LOOKBACK = 20, STOP_ATR = 1.5, TARGET_R = 2;
const SPREAD = 0.50, SLIPPAGES = [0.10, 0.20, 0.30], MAX_HOLD = 72;

function load(file) {
  const lines = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const headers = lines[0].split(",").map(x => x.trim().toLowerCase());
  const rows = lines.slice(1).map(line => {
    const cells = line.split(","), o = {};
    headers.forEach((h, i) => o[h] = (cells[i] || "").trim());
    return o;
  });
  const candles = engine.normalizeHistoricalCandles(rows, Date.now());
  if (candles.length < 3000) throw new Error("INSUFFICIENT_HISTORY");
  return candles;
}
function percentile(values, p) {
  const a = values.filter(Number.isFinite).slice().sort((x,y)=>x-y);
  if (!a.length) return NaN;
  return a[Math.min(a.length-1, Math.floor((a.length-1)*p))];
}
function signalAt(c, atr, i) {
  if (i < ATR_LOOKBACK + BREAKOUT_LOOKBACK || i+1 >= c.length) return null;
  const a = atr[i];
  if (!(a > 0)) return null;
  const history = atr.slice(i-ATR_LOOKBACK, i).filter(Number.isFinite);
  if (history.length < ATR_LOOKBACK*0.9) return null;
  const compression = a <= percentile(history, 0.30);
  if (!compression) return null;
  const prior = c.slice(i-BREAKOUT_LOOKBACK, i);
  const hi = Math.max(...prior.map(x=>x.high)), lo = Math.min(...prior.map(x=>x.low));
  const up = c[i].close > hi, down = c[i].close < lo;
  if (up === down) return null;
  return { side: up ? "BUY":"SELL", atr:a };
}
function tradeAt(c, i, sig, slip, last) {
  const buy = sig.side === "BUY", raw = c[i+1].open;
  const entry = buy ? raw + SPREAD + slip : raw - slip;
  const risk = sig.atr * STOP_ATR;
  const sl = buy ? entry-risk : entry+risk, tp = buy ? entry+TARGET_R*risk : entry-TARGET_R*risk;
  for (let j=i+1;j<=last;j++) {
    const x=c[j], hitSL=buy ? x.low<=sl : x.high+SPREAD>=sl, hitTP=buy ? x.high>=tp : x.low+SPREAD<=tp;
    let exit;
    if (hitSL) {
      const px=buy?x.open:x.open+SPREAD, gap=buy?px<=sl:px>=sl;
      exit=gap?(buy?px-slip:px+slip):(buy?sl-slip:sl+slip);
    } else if (hitTP) exit=buy?tp-slip:tp+slip;
    else if (j===last || x.time+3600000>=c[i].time+3600000+MAX_HOLD*3600000)
      exit=buy?x.close-slip:x.close+SPREAD+slip;
    else continue;
    const pnl=buy?exit-entry:entry-exit;
    return {side:sig.side,netR:+(pnl/risk).toFixed(4),exitIndex:j};
  }
  return null;
}
function runPeriod(c, atr, year, slip) {
  const first=c.findIndex(x=>x.time>=year.start), after=c.findIndex(x=>x.time>=year.end);
  const last=after>=0?after-1:c.length-1;
  if(first<0 || c[first].time-year.start>96*3600000 || c[last].time+3600000<year.end-96*3600000)
    return {status:"PERIOD_BOUNDARY_GAP",trades:[]};
  for(let k=first+1;k<=last;k++) if(c[k].time-c[k-1].time>96*3600000)
    return {status:"INTERNAL_DATA_GAP",trades:[]};
  const trades=[]; let i=Math.max(first,ATR_LOOKBACK+BREAKOUT_LOOKBACK);
  while(i<last) {
    if(c[i].time+3600000<=year.start || c[i].time+3600000>=year.end){i++;continue;}
    const s=signalAt(c,atr,i);
    if(!s){i++;continue;}
    const t=tradeAt(c,i,s,slip,last);
    if(!t){i++;continue;}
    trades.push(t);
    // One position at a time; exit index is not exposed, so conservative one-bar cooldown.
    i++;
  }
  return {status:"COMPLETE",metrics:metrics(trades),trades};
}
function run(input, output) {
  const c=load(input), ind=engine.buildIndicators(c), results=[];
  for(const slip of SLIPPAGES) {
    const yearly=YEARS.map(y=>{const r=runPeriod(c,ind.atr,y,slip);return {year:y.year,status:r.status,metrics:r.metrics,trades:r.trades};});
    const trades=yearly.flatMap(x=>x.trades||[]), m=metrics(trades), ci=blockBootstrapExpectancyCI(trades,5000,10,20261203);
    results.push({slippagePerSideUSD:slip,yearly:yearly.map(({trades,...x})=>x),aggregate:m,expectancyCI95:ci,
      passesDevelopmentGate:trades.length>=100 && m.profitFactor>1 && ci.lower95>0 &&
        yearly.every(x=>x.status==="COMPLETE" && x.metrics && x.metrics.profitFactor>0.90)});
  }
  const report={report:"XAUUSD_H1_VOLATILITY_COMPRESSION_BREAKOUT_DEVELOPMENT_ONLY",
    dataSource:"Sepaul Research H1 BID OHLC; not XM execution data",holdoutAccessed:false,
    rules:{compression:"ATR14 <= 30th percentile of prior 100 completed H1 ATR values",
      trigger:"H1 close outside prior 20 completed H1 high/low",entry:"next H1 open",
      stop:"1.5 x signal ATR",target:"2R",maxHoldHours:MAX_HOLD,spreadUSD:SPREAD,
      slippagePerSideUSD:SLIPPAGES,collision:"stop first",commissionAndSwapIncluded:false},
    developmentYears:["2022","2023"],results,
    decision:results.some(x=>x.passesDevelopmentGate)?"CANDIDATE_ELIGIBLE_FOR_ONE_TIME_HOLDOUT_REVIEW":"NO_DEVELOPMENT_EDGE; DO_NOT_OPEN_HOLDOUT",
    historicalWinProbability:"UNAVAILABLE",tradeReadiness:"RESEARCH_ONLY_NOT_TRADE_READY"};
  const json=JSON.stringify(report,null,2)+"\n"; process.stdout.write(json);
  if(output){fs.mkdirSync(path.dirname(path.resolve(output)),{recursive:true});fs.writeFileSync(output,json);}
  return report;
}
if(require.main===module) run(process.argv[2]||"/tmp/XAUUSD_secondary_h1.csv",process.argv[3]||"reports/xauusd-volatility-compression-development.json");
module.exports={percentile,signalAt,tradeAt,runPeriod,run};
