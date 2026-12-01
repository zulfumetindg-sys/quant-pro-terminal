"use strict";

// Fixed, predeclared trend-exit screen. Development years only.
const fs=require("node:fs");
const {PERIODS,loadCandles,strategySignal,calculateTradeBid,metrics}=require("./run-entry-strategy-comparison");
const engine=require("../api/backtest").__test;
const DEVELOPMENT=PERIODS.filter(p=>p.partition==="DEVELOPMENT");
const CANDIDATES=["FIXED_2R","H1_EMA20_CLOSE","H1_EMA50_CLOSE","H1_MACD_FLIP","H4_TREND_FLIP"];
const SPREAD_USD=0.50,SLIPPAGE_USD=0.20,STOP_ATR=1.5,MAX_HOLD_HOURS=72,BLOCK_LENGTH=10,REPLICATES=10000;
function familywiseLowerBound(trades,candidateIndex){
 const values=trades.map(t=>t.netR).filter(Number.isFinite);if(!values.length)return null;
 let state=(20261201+candidateIndex*99991)>>>0;
 const random=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return(state>>>0)/4294967296;};
 const means=[];
 for(let b=0;b<REPLICATES;b++){let total=0,count=0;while(count<values.length){const start=Math.floor(random()*values.length);for(let k=0;k<BLOCK_LENGTH&&count<values.length;k++){total+=values[(start+k)%values.length];count++;}}means.push(total/values.length);}
 means.sort((a,b)=>a-b);const alpha=0.05/CANDIDATES.length;const ix=Math.max(0,Math.min(means.length-1,Math.floor(alpha*(means.length-1))));
 return{lowerFamilywise95:+means[ix].toFixed(4),adjustedAlpha:+alpha.toFixed(5),familyTests:CANDIDATES.length,replicates:REPLICATES,blockLength:BLOCK_LENGTH,method:"CIRCULAR_MOVING_BLOCK_BOOTSTRAP_BONFERRONI"};
}
function customTrade(candles,h4,indicators,i,signal,policy,maxIndex){
 const side=signal.side,reference=candles[i+1].open;
 const risk=Math.max(signal.atr*STOP_ATR,Math.abs(reference)*0.001);
 const entry=side==="BUY"?reference+SPREAD_USD+SLIPPAGE_USD:reference-SLIPPAGE_USD;
 const sl=side==="BUY"?entry-risk:entry+risk;
 const deadline=candles[i].time+3600000+MAX_HOLD_HOURS*3600000;
 for(let j=i+1;j<=maxIndex;j++){
  const c=candles[j];
  const hitSL=side==="BUY"?c.low<=sl:c.high+SPREAD_USD>=sl;
  if(hitSL){
   const opening=side==="BUY"?c.open:c.open+SPREAD_USD;
   const gapped=side==="BUY"?opening<=sl:opening>=sl;
   const exit=gapped?(side==="BUY"?opening-SLIPPAGE_USD:opening+SLIPPAGE_USD):(side==="BUY"?sl-SLIPPAGE_USD:sl+SLIPPAGE_USD);
   const profit=side==="BUY"?exit-entry:entry-exit;
   return{side,netR:+(profit/risk).toFixed(3),exitReason:"STOP_LOSS",exitIndex:j};
  }
  let shouldExit=false;
  if(policy==="H1_EMA20_CLOSE") shouldExit=side==="BUY"?c.close<indicators.e20[j]:c.close>indicators.e20[j];
  if(policy==="H1_EMA50_CLOSE") shouldExit=side==="BUY"?c.close<indicators.e50[j]:c.close>indicators.e50[j];
  if(policy==="H1_MACD_FLIP") shouldExit=side==="BUY"?indicators.histogram[j]<=0:indicators.histogram[j]>=0;
  if(policy==="H4_TREND_FLIP"){
   const closeTime=c.time+3600000;
   let h4Index=-1;
   for(let k=0;k<h4.length;k++){if(h4[k].end<=closeTime)h4Index=k;else break;}
   shouldExit=h4Index>=0&&engine.trend(h4,h4Index,8,20)!==side;
  }
  const timeExit=c.time+3600000>=deadline;
  if(shouldExit||timeExit||j===maxIndex){
   const exit=side==="BUY"?c.close-SLIPPAGE_USD:c.close+SPREAD_USD+SLIPPAGE_USD;
   const profit=side==="BUY"?exit-entry:entry-exit;
   return{side,netR:+(profit/risk).toFixed(3),exitReason:shouldExit?policy:"TIME_EXIT",exitIndex:j};
  }
 }
 return{open:true};
}
function runOne(candles,h4,indicators,period,policy){
 const start=Date.parse(period.start),end=Date.parse(period.end);
 const warm=candles.filter(c=>c.time+3600000<=start);
 if(warm.length<400||engine.makeH4(warm).length<100)return{status:"WARMUP_INCOMPLETE",trades:[]};
 const scored=candles.filter(c=>c.time>=start&&c.time<end);
 if(!scored.length)return{status:"NO_PERIOD_DATA",trades:[]};
 const first=candles.findIndex(c=>c.time>=start),lastAt=candles.findIndex(c=>c.time>=end);
 const maxIndex=lastAt>=0?lastAt-1:candles.length-1;
 const trades=[];let i=Math.max(60,first-1);
 while(i<maxIndex){
  const closeTime=candles[i].time+3600000;
  if(closeTime<=start||closeTime>=end){i++;continue;}
  let hi=-1;for(let k=0;k<h4.length;k++){if(h4[k].end<=closeTime)hi=k;else break;}
  const signal=strategySignal(candles,h4,indicators,i,hi,"BASELINE_EMA_MACD");
  if(!signal){i++;continue;}
  if(policy==="FIXED_2R"){
   const t=calculateTradeBid(candles,i,signal,SLIPPAGE_USD,maxIndex,true,SPREAD_USD);
   if(t.open){i++;continue;}
   trades.push(t);i=Math.max(i+1,t.exitIndex+1);continue;
  }
  const t=customTrade(candles,h4,indicators,i,signal,policy,maxIndex);
  if(t.open){i++;continue;}
  trades.push(t);i=Math.max(i+1,t.exitIndex+1);
 }
 return{status:"COMPLETE",trades};
}
function run(file,outputFile){
 const candles=loadCandles(file),h4=engine.makeH4(candles),indicators=engine.buildIndicators(candles);
 const results=CANDIDATES.map((candidate,index)=>{
  const yearly=DEVELOPMENT.map(period=>{const r=runOne(candles,h4,indicators,period,candidate);return{year:period.name,status:r.status,metrics:metrics(r.trades),trades:r.trades};});
  const trades=yearly.flatMap(y=>y.trades),aggregate=metrics(trades),familywiseConfidence=familywiseLowerBound(trades,index);
  const yearlyConsistency=yearly.every(y=>y.status==="COMPLETE"&&y.metrics&&y.metrics.profitFactor>0.90);
  const passes=trades.length>=100&&typeof aggregate.profitFactor==="number"&&aggregate.profitFactor>1&&familywiseConfidence&&familywiseConfidence.lowerFamilywise95>0&&yearlyConsistency;
  return{candidate,yearly:yearly.map(({trades:_trades,...row})=>row),aggregate,familywiseConfidence,yearlyConsistency,passesPredeclaredGate:Boolean(passes)};
 });
 const report={report:"XAUUSD_TREND_EXIT_POLICY_DEVELOPMENT_SCREEN",dataSource:"Sepaul Research public XAUUSD H1 BID OHLC; not XM execution data",
  developmentYears:DEVELOPMENT.map(p=>p.name),holdoutAccessed:false,candidates:CANDIDATES,
  fixedRules:{entry:"existing H1 EMA20/50 + MACD; completed H4 EMA8/20",initialStop:"ATR14 x 1.5",fixedTarget:"2R only for FIXED_2R control",otherExits:"completed H1 close below/above EMA20 or EMA50; MACD histogram flip; completed H4 trend flip",maxHoldingHours:MAX_HOLD_HOURS,spreadUSD:SPREAD_USD,slippagePerSideUSD:SLIPPAGE_USD},
  selectionGate:">=100 trades; PF>1; Bonferroni-adjusted one-sided 95% block-bootstrap lower expectancy bound >0; PF>0.90 in each development year",
  results,decision:results.some(r=>r.passesPredeclaredGate)?"EXIT_POLICY_CANDIDATE_REQUIRES_FROZEN_HOLDOUT":"NO_EXIT_POLICY_PASSES_DEVELOPMENT_GATE",generatedAt:new Date().toISOString()};
 const json=JSON.stringify(report,null,2)+"\n";process.stdout.write(json);
 if(outputFile){fs.mkdirSync(require("node:path").dirname(require("node:path").resolve(outputFile)),{recursive:true});fs.writeFileSync(outputFile,json);}return report;
}
if(require.main===module)run(process.argv[2]||"/tmp/XAUUSD_secondary_h1.csv",process.argv[3]||"reports/xauusd-exit-policy-screen.json");
module.exports={DEVELOPMENT,CANDIDATES,familywiseLowerBound,customTrade,runOne,run};
