const test=require("node:test");
const assert=require("node:assert/strict");
const {stats,trendSignal,breakoutRetest,compare}=require("../lib/gold-strategy-compare");

function bars(count,step,interval=15){
 const start=Date.parse("2026-11-25T00:00:00Z");
 return Array.from({length:count},(_,i)=>{
  const open=3600+i*step,close=open+step;
  return{datetime:new Date(start+i*interval*60000).toISOString().replace("T"," ").slice(0,19),open,high:Math.max(open,close)+1,low:Math.min(open,close)-1,close};
 });
}

test("open trades are excluded from win rate, PF and net R",()=>{
 const s=stats([{result:"TP"},{result:"SL"},{result:"OPEN"}]);
 assert.equal(s.closed,2);assert.equal(s.open,1);assert.equal(s.winRate,50);
 assert.equal(s.netR,.6);assert.equal(s.profitFactor,1.6);
});

test("drawdown uses chronological closed-trade order",()=>{
 const s=stats([
  {result:"SL",exitTime:"2026-11-26 10:45:00"},
  {result:"TP",exitTime:"2026-11-26 10:15:00"},
  {result:"SL",exitTime:"2026-11-26 11:15:00"},
  {result:"TP",exitTime:"2026-11-26 11:45:00"}
 ]);
 assert.equal(s.netR,1.2);
 assert.equal(s.maxDrawdownR,1);
});

test("trend continuation requires matching H1 direction and M15 confirmation",()=>{
 const rising15=bars(100,.3),rising60=bars(100,1.2,60);
 assert.equal(trendSignal(rising15,rising60,2),"BUY");
 const falling15=bars(100,-.3),falling60=bars(100,-1.2,60);
 assert.equal(trendSignal(falling15,falling60,2),"SELL");
 assert.equal(trendSignal(rising15,falling60,2),null);
});

test("breakout retest does not create a signal without a prior breakout",()=>{
 const flat=bars(100,0);
 assert.equal(breakoutRetest(flat,flat,2),null);
});

test("comparison returns three isolated strategies and shared assumptions",()=>{
 const m15=bars(180,.1),h1=bars(100,.4,60),start=Date.parse("2026-11-26T00:00:00Z");
 const fakeAnalyse=(m,h,history)=>({history});
 const out=compare(m15,h1,start,fakeAnalyse);
 assert.deepEqual(Object.keys(out.strategies),["A","B","C"]);
 assert.equal(out.rules.stop,"1.8 ATR");
 assert.equal(out.rules.target,"1.6R");
 assert.equal(out.rules.sameCandle,"SL first");
 for(const v of Object.values(out.strategies)){
  assert.equal(typeof v.closed,"number");assert.equal(typeof v.open,"number");
 }
});
