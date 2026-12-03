"use strict";

const mean = a => a.length ? a.reduce((x,y)=>x+y,0)/a.length : 0;
function ema(a,p){if(!a.length)return 0;let v=a[0],k=2/(p+1);for(let i=1;i<a.length;i++)v=a[i]*k+v*(1-k);return v;}
function macd(a){if(a.length<35)return 0;let f=a[0],s=a[0],kf=2/13,ks=2/27,line=[];for(const x of a){f=x*kf+f*(1-kf);s=x*ks+s*(1-ks);line.push(f-s);}let sig=line[0];for(let i=1;i<line.length;i++)sig=line[i]*.2+sig*.8;return line.at(-1)-sig;}
function rsi(a,p=14){if(a.length<=p)return 50;let g=0,l=0;for(let i=1;i<=p;i++){const d=a[i]-a[i-1];if(d>=0)g+=d;else l-=d;}let ag=g/p,al=l/p;for(let i=p+1;i<a.length;i++){const d=a[i]-a[i-1];ag=(ag*(p-1)+Math.max(d,0))/p;al=(al*(p-1)+Math.max(-d,0))/p;}return al===0?100:100-100/(1+ag/al);}
function atrs(cs,p=14){const tr=cs.map((c,i)=>i?Math.max(c.high-c.low,Math.abs(c.high-cs[i-1].close),Math.abs(c.low-cs[i-1].close)):c.high-c.low);let v=mean(tr.slice(0,p));return tr.map((x,i)=>{if(i>=p)v=(v*(p-1)+x)/p;return v;});}
function direction(h1){const c=h1.map(x=>x.close),a=ema(c,21),b=ema(c,50),m=macd(c);return a>b&&m>0?"BUY":a<b&&m<0?"SELL":null;}
function utc(s){const n=Date.parse(s.includes("T")?s:s.replace(" ","T")+"Z");return Number.isFinite(n)?n:0;}
function stats(trades){const closed=trades.filter(x=>x.result==="TP"||x.result==="SL").sort((a,b)=>utc(a.exitTime||"")-utc(b.exitTime||"")),wins=closed.filter(x=>x.result==="TP").length,losses=closed.filter(x=>x.result==="SL").length,net=wins*1.6-losses;let eq=0,peak=0,dd=0;for(const t of closed){eq+=t.result==="TP"?1.6:-1;peak=Math.max(peak,eq);dd=Math.max(dd,peak-eq);}const grossWin=wins*1.6;return{closed:closed.length,open:trades.filter(x=>x.result==="OPEN").length,tp:wins,sl:losses,winRate:closed.length?+(wins/closed.length*100).toFixed(1):null,netR:+net.toFixed(2),profitFactor:losses?+(grossWin/losses).toFixed(2):(wins?"Infinity":null),maxDrawdownR:+dd.toFixed(2),trades};}
function simulate(name,m15,h1,first,signalFn){
 const trades=[],open=[];let lastEntry={BUY:-Infinity,SELL:-Infinity};const atr=atrs(m15);
 for(let i=Math.max(54,first);i<m15.length;i++){
  const bar=m15[i],t=utc(bar.datetime);
  for(let j=open.length-1;j>=0;j--){
   const trade=open[j];if(t<=utc(trade.entryTime))continue;
   const hitSL=trade.side==="BUY"?bar.low<=trade.sl:bar.high>=trade.sl;
   const hitTP=trade.side==="BUY"?bar.high>=trade.tp:bar.low<=trade.tp;
   if(hitSL||hitTP){trade.result=hitSL?"SL":"TP";trade.exitTime=bar.datetime;trades.push(trade);open.splice(j,1);}
  }
  const h1Done=h1.filter(x=>utc(x.datetime)+3600000<=t+900000);
  if(h1Done.length<55)continue;
  const side=signalFn(m15.slice(0,i+1),h1Done,atr[i],i);
  if(!side||open.some(x=>x.side===side)||t-lastEntry[side]<3*15*60000)continue;
  const entry=bar.close,dist=atr[i]*1.8;
  open.push({strategy:name,side,entryTime:bar.datetime,entry,sl:+(side==="BUY"?entry-dist:entry+dist).toFixed(2),tp:+(side==="BUY"?entry+dist*1.6:entry-dist*1.6).toFixed(2),result:"OPEN",exitTime:null});
  lastEntry[side]=t;
 }
 return stats([...trades,...open]);
}
function trendSignal(cs,hs,atr){
 const dir=direction(hs);if(!dir)return null;
 const c=cs.map(x=>x.close),e9=ema(c,9),e21=ema(c,21),m=macd(c),r=rsi(c),last=cs.at(-1),prev=cs.at(-2);
 if(dir==="BUY"&&e9>e21&&m>0&&r>50&&last.close>prev.close)return"BUY";
 if(dir==="SELL"&&e9<e21&&m<0&&r<50&&last.close<prev.close)return"SELL";
 return null;
}
function breakoutRetest(cs,hs,atr){
 const dir=direction(hs);if(!dir||cs.length<30)return null;
 const n=20,prior=cs.slice(-(n+4),-4),recent=cs.slice(-4,-1),last=cs.at(-1);
 const high=Math.max(...prior.map(x=>x.high)),low=Math.min(...prior.map(x=>x.low));
 if(dir==="BUY"){
  const broke=recent.some(x=>x.close>high+atr*.1);
  if(broke&&last.low<=high+atr*.15&&last.close>high&&last.close>last.open)return"BUY";
 }
 if(dir==="SELL"){
  const broke=recent.some(x=>x.close<low-atr*.1);
  if(broke&&last.high>=low-atr*.15&&last.close<low&&last.close<last.open)return"SELL";
 }
 return null;
}
function compare(m15,h1,startMs,analyse){
 const first=m15.findIndex(x=>utc(x.datetime)>=startMs);if(first<0)throw Error("No candles in comparison window");
 let hist=[];
 for(let i=Math.max(54,first);i<m15.length;i++){
  const closeAt=utc(m15[i].datetime)+900000,hDone=h1.filter(x=>utc(x.datetime)+3600000<=closeAt);
  if(hDone.length<55)continue;
  const out=analyse(m15.slice(0,i+1),hDone,hist);hist=out.history||hist;
 }
 const a=stats(hist.filter(x=>utc(x.candleUtc)>=startMs&&(x.status==="TP"||x.status==="SL"||x.status==="OPEN")).map(x=>({strategy:"A",side:x.side,entryTime:x.candleUtc,entry:x.entry,sl:x.sl,tp:x.tp,result:x.status,exitTime:x.closedAt})));
 const b=simulate("B",m15,h1,first,trendSignal);
 const c=simulate("C",m15,h1,first,breakoutRetest);
 return{windowStart:new Date(startMs).toISOString(),windowEnd:new Date().toISOString(),bars:{m15:m15.length,h1:h1.length},rules:{stop:"1.8 ATR",target:"1.6R",cooldown:"3 M15 candles",sameCandle:"SL first",spreadAndSlippage:"not included"},strategies:{A:{name:"GOLD MOMENTUM V2 (unchanged)",...a},B:{name:"H1 trend + M15 continuation",...b},C:{name:"M15 breakout + retest with H1 filter",...c}}};
}
module.exports={compare,trendSignal,breakoutRetest,stats};
