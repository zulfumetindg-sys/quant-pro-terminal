"use strict";

// Time-of-day screen for the fixed H1/H4 baseline. Development data only.
const fs=require("node:fs");
const {PERIODS,loadCandles,runOne,metrics}=require("./run-entry-strategy-comparison");
const DEVELOPMENT=PERIODS.filter(p=>p.partition==="DEVELOPMENT");
const CANDIDATES=["SESSION_LONDON_AM","SESSION_NY_AM","SESSION_OVERLAP","SESSION_ACTIVE_UTC"];
const SPREAD_USD=0.50,SLIPPAGE_USD=0.20,BLOCK_LENGTH=10,REPLICATES=10000;
function familywiseLowerBound(trades,candidateIndex){
 const values=trades.map(t=>t.netR).filter(Number.isFinite);if(!values.length)return null;
 let state=(20261201+candidateIndex*65537)>>>0;
 const random=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return(state>>>0)/4294967296;};
 const means=[];
 for(let b=0;b<REPLICATES;b++){let total=0,count=0;while(count<values.length){const start=Math.floor(random()*values.length);for(let k=0;k<BLOCK_LENGTH&&count<values.length;k++){total+=values[(start+k)%values.length];count++;}}means.push(total/values.length);}
 means.sort((a,b)=>a-b);const alpha=0.05/CANDIDATES.length;const ix=Math.max(0,Math.min(means.length-1,Math.floor(alpha*(means.length-1))));
 return {lowerFamilywise95:+means[ix].toFixed(4),adjustedAlpha:+alpha.toFixed(5),familyTests:CANDIDATES.length,replicates:REPLICATES,blockLength:BLOCK_LENGTH,method:"CIRCULAR_MOVING_BLOCK_BOOTSTRAP_BONFERRONI"};
}
function run(file,outputFile){
 const candles=loadCandles(file),engine=require("../api/backtest").__test;
 const h4=engine.makeH4(candles),indicators=engine.buildIndicators(candles);
 const results=CANDIDATES.map((candidate,index)=>{
  const yearly=DEVELOPMENT.map(period=>{const r=runOne(candles,h4,indicators,candidate,period,SPREAD_USD,SLIPPAGE_USD);return{year:period.name,status:r.status,metrics:r.metrics,trades:r.trades||[]};});
  const trades=yearly.flatMap(y=>y.trades),aggregate=metrics(trades),familywiseConfidence=familywiseLowerBound(trades,index);
  const yearlyConsistency=yearly.every(y=>y.status==="COMPLETE"&&y.metrics&&y.metrics.profitFactor>0.90);
  const passes=trades.length>=100&&typeof aggregate.profitFactor==="number"&&aggregate.profitFactor>1&&familywiseConfidence&&familywiseConfidence.lowerFamilywise95>0&&yearlyConsistency;
  return{candidate,yearly:yearly.map(({trades:_trades,...row})=>row),aggregate,familywiseConfidence,yearlyConsistency,passesPredeclaredGate:Boolean(passes)};
 });
 const report={report:"XAUUSD_SESSION_FILTER_DEVELOPMENT_SCREEN",dataSource:"Sepaul Research public XAUUSD H1 BID OHLC; not XM execution data",
  developmentYears:DEVELOPMENT.map(p=>p.name),holdoutAccessed:false,candidates:CANDIDATES,
  sessionDefinitions:{SESSION_LONDON_AM:"08:00-12:00 Europe/London local time",SESSION_NY_AM:"08:00-12:00 America/New_York local time",SESSION_OVERLAP:"13:00-16:00 Europe/London local time",SESSION_ACTIVE_UTC:"07:00-17:00 UTC"},
  fixedRules:{baseSignal:"H1 EMA20/50 + MACD; completed H4 EMA8/20",spreadUSD:SPREAD_USD,slippagePerSideUSD:SLIPPAGE_USD,stop:"ATR14 x 1.5",target:"2R",maxHoldingHours:72},
  selectionGate:">=100 trades; PF>1; Bonferroni-adjusted one-sided 95% block-bootstrap lower expectancy bound >0; PF>0.90 in each development year",
  results,decision:results.some(r=>r.passesPredeclaredGate)?"DEVELOPMENT_CANDIDATE_REQUIRES_FROZEN_HOLDOUT":"NO_SESSION_FILTER_PASSES_DEVELOPMENT_GATE",generatedAt:new Date().toISOString()};
 const json=JSON.stringify(report,null,2)+"\n";process.stdout.write(json);
 if(outputFile){fs.mkdirSync(require("node:path").dirname(require("node:path").resolve(outputFile)),{recursive:true});fs.writeFileSync(outputFile,json);}return report;
}
if(require.main===module)run(process.argv[2]||"/tmp/XAUUSD_secondary_h1.csv",process.argv[3]||"reports/xauusd-session-screen.json");
module.exports={DEVELOPMENT,CANDIDATES,familywiseLowerBound,run};
