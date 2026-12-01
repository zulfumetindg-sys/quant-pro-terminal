"use strict";

// Development-only screen. It does NOT open the 2024-2025 holdout.
const fs=require("node:fs");
const path=require("node:path");
const engine=require("../api/backtest").__test;
const {runOne,metrics,blockBootstrapExpectancyCI}=require("./run-entry-strategy-comparison");

const DEV_PERIODS=[
 {name:"2022",start:"2022-01-01T00:00:00Z",end:"2023-01-01T00:00:00Z",partition:"DEVELOPMENT"},
 {name:"2023",start:"2023-01-01T00:00:00Z",end:"2024-01-01T00:00:00Z",partition:"DEVELOPMENT"}
];
const THRESHOLDS=[0.05,0.10,0.15,0.20,0.30];
const H4_THRESHOLDS=[0.02,0.04,0.06,0.08,0.10];
function load(file){
 const raw=fs.readFileSync(file,"utf8").replace(/^\uFEFF/,"");
 const lines=raw.trim().split(/\r?\n/), headers=lines[0].split(",").map(x=>x.trim().toLowerCase());
 const rows=lines.slice(1).map(line=>{const cells=line.split(","),o={};headers.forEach((h,i)=>o[h]=(cells[i]||"").trim());return o;});
 const candles=engine.normalizeHistoricalCandles(rows,Date.now());
 if(candles.length<2000) throw new Error("INSUFFICIENT_HISTORY");
 return candles;
}
function run(file,out){
 const candles=load(file),h4=engine.makeH4(candles),ind=engine.buildIndicators(candles);
 const rows=[];
 const candidates=[...THRESHOLDS.map(x=>({name:"EMA_STRENGTH_"+x.toFixed(2),threshold:x,metric:"H1_EMA_SEPARATION_ATR"})),...H4_THRESHOLDS.map(x=>({name:"H4_STRENGTH_"+x.toFixed(2),threshold:x,metric:"H4_EMA_SEPARATION_PERCENT"})),{name:"MACD_ZERO_CROSS",threshold:null,metric:"BASELINE_PLUS_MACD_HISTOGRAM_ZERO_CROSS"},{name:"BREAKOUT_RETEST_20_H1",threshold:null,metric:"H1_20_BAR_BREAKOUT_THEN_1_TO_4_BAR_RETEST"}];
 for(const candidate of candidates){
  const strategy=candidate.name;
  const yearly=DEV_PERIODS.map(p=>runOne(candles,h4,ind,strategy,p,0.50,0.20));
  const trades=yearly.flatMap(x=>x.trades||[]);
  const m=metrics(trades),ci=blockBootstrapExpectancyCI(trades);
  rows.push({candidate:strategy,threshold:candidate.threshold,metric:candidate.metric,yearly:yearly.map((x,i)=>({year:DEV_PERIODS[i].name,status:x.status,metrics:x.metrics})),
    aggregate:m,expectancyConfidenceInterval:ci,minimumSampleMet:trades.length>=100,
    passesPredeclaredDevelopmentGate:trades.length>=100 && m.profitFactor!==null && typeof m.profitFactor==="number" && m.profitFactor>1 && ci.lower95>0});
 }
 const report={report:"XAUUSD_DEVELOPMENT_ONLY_TREND_STRENGTH_SCREEN",dataSource:"Sepaul Research H1 BID OHLC; not XM",
  candles:candles.length,developmentYears:["2022","2023"],holdoutAccessed:false,
  fixedRules:{baseSignal:"existing H1/H4 EMA20/50 + MACD alignment",filters:[{type:"H1 EMA20-EMA50 absolute separation divided by ATR14",thresholds:THRESHOLDS},{type:"completed H4 EMA8-EMA20 absolute separation as percent of H4 close",thresholds:H4_THRESHOLDS},{type:"baseline plus completed H1 MACD histogram zero-cross",thresholds:"NONE"}],
   spreadUSD:0.50,slippagePerSideUSD:0.20,stop:"1.5 ATR",target:"2R",maxHoldingHours:72},
  selectionGate:"At least 100 trades, PF > 1, and block-bootstrap 95% lower expectancy bound > 0",
  results:rows,decision:rows.some(x=>x.passesPredeclaredDevelopmentGate)?"CANDIDATE_MAY_PROCEED_TO_ONE_TIME_HOLDOUT":"NO_CANDIDATE_PASSES; DO_NOT_OPEN_HOLDOUT",
  generatedAt:new Date().toISOString()};
 const json=JSON.stringify(report,null,2)+"\n";process.stdout.write(json);
 if(out){fs.mkdirSync(path.dirname(path.resolve(out)),{recursive:true});fs.writeFileSync(out,json);}
 return report;
}
if(require.main===module)run(process.argv[2]||"/tmp/XAUUSD_secondary_h1.csv",process.argv[3]||"reports/xauusd-regime-filter-screen.json");
module.exports={THRESHOLDS,H4_THRESHOLDS,DEV_PERIODS,load,run};
