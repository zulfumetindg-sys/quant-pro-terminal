const MARKETS = {
  XAU: { name: "ALTIN", instId: "XAU-USDT-SWAP", source: "OKX commodity perpetual · XAU index" },
  XAG: { name: "GÜMÜŞ", instId: "XAG-USDT-SWAP", source: "OKX commodity perpetual · XAG index" },
  NAS: { name: "NASDAQ 100", instId: "US100-USDT-SWAP", source: "OKX index perpetual · US100" }
};
const BASE = "https://www.okx.com";
const now = () => Date.now();
const round = (n, d=2) => Number(Number(n).toFixed(d));
const ema = (a,p) => { if (!a.length) return 0; let v=a[0], k=2/(p+1); for(let i=1;i<a.length;i++) v=a[i]*k+v*(1-k); return v; };
function rsi(a,p=14){ if(a.length<=p)return 50; let g=0,l=0; for(let i=1;i<=p;i++){let d=a[i]-a[i-1];g+=Math.max(d,0);l+=Math.max(-d,0);} let ag=g/p,al=l/p; for(let i=p+1;i<a.length;i++){let d=a[i]-a[i-1];ag=(ag*(p-1)+Math.max(d,0))/p;al=(al*(p-1)+Math.max(-d,0))/p;} return al===0?100:100-100/(1+ag/al); }
function macd(a){ if(a.length<35)return 0; let f=a[0],s=a[0],line=[],kf=2/13,ks=2/27; for(const x of a){f=x*kf+f*(1-kf);s=x*ks+s*(1-ks);line.push(f-s);} let sig=line[0];for(let i=1;i<line.length;i++)sig=line[i]*.2+sig*.8;return line.at(-1)-sig; }
function atr(cs,p=14){const tr=cs.map((c,i)=>i?Math.max(c.high-c.low,Math.abs(c.high-cs[i-1].close),Math.abs(c.low-cs[i-1].close)):c.high-c.low);let v=tr.slice(0,p).reduce((x,y)=>x+y,0)/p;for(let i=p;i<tr.length;i++)v=(v*(p-1)+tr[i])/p;return v;}
function signalFor(m15,h1){
  if(m15.length<60||h1.length<55)throw new Error("Yeterli kapanmış mum yok (M15/H1 için en az 60/55).");
  const c=m15.map(x=>x.close), hc=h1.map(x=>x.close), last=m15.at(-1), price=last.close;
  const e9=ema(c.slice(-100),9),e21=ema(c.slice(-150),21),h21=ema(hc.slice(-150),21),h50=ema(hc.slice(-200),50);
  const mh=macd(c.slice(-150)),rv=rsi(c.slice(-100)),av=atr(m15.slice(-80));
  const hdir=h21>h50?"BUY":h21<h50?"SELL":"NONE";
  const mdir=e9>e21?"BUY":e9<e21?"SELL":"NONE";
  let side=hdir, score=0, checks=[];
  const add=(name,ok)=>{checks.push({name,ok});if(ok)score++;};
  add("H1 EMA21/50 yönü",hdir!=="NONE");
  add("M15 EMA9/21 uyumu",mdir===hdir&&hdir!=="NONE");
  add("MACD momentum",hdir==="BUY"?mh>0:hdir==="SELL"?mh<0:false);
  add("RSI yön filtresi",hdir==="BUY"?rv>=50&&rv<70:hdir==="SELL"?rv<=50&&rv>30:false);
  add("Fiyat EMA21 tarafında",hdir==="BUY"?price>e21:hdir==="SELL"?price<e21:false);
  const valid=score>=4&&hdir!=="NONE"&&mdir===hdir&&av>0;
  const entry=round(price),dist=av*1.8;
  const sl=valid?round(side==="BUY"?entry-dist:entry+dist):null;
  const tp=valid?round(side==="BUY"?entry+dist*2:entry-dist*2):null;
  return {signal:valid?side:"NONE",label:valid?(side==="BUY"?"AL":"SAT"):"BEKLE",price:entry,entry:valid?entry:null,sl,tp,rr:valid?"1:2":null,score,maxScore:5,checks,reason:valid?"M15 + H1 yönü ve en az 4/5 teknik koşul uyumlu.":"Giriş koşulları tamamlanmadı; bekle.",h1Trend:hdir,rsi:round(rv,1),atr:round(av,4),macd:round(mh,6),ema9:round(e9),ema21:round(e21),h1ema21:round(h21),h1ema50:round(h50),candleTime:new Date(last.ts).toISOString(),candleAgeSec:Math.max(0,Math.floor((now()-(last.ts+900000))/1000))};
}
async function request(path,params){
  const u=new URL(BASE+path);for(const [k,v] of Object.entries(params))u.searchParams.set(k,String(v));
  u.searchParams.set("_ts",String(Date.now()));
  const r=await fetch(u,{cache:"no-store",headers:{Accept:"application/json","Cache-Control":"no-cache"},signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw new Error("OKX HTTP "+r.status);
  const j=await r.json();if(j.code!=="0"||!Array.isArray(j.data))throw new Error(j.msg||"OKX veri yanıtı geçersiz");
  return j.data;
}
function parseBars(rows,barMs){return rows.map(x=>({ts:Number(x[0]),open:Number(x[1]),high:Number(x[2]),low:Number(x[3]),close:Number(x[4]),confirm:x[8]})).filter(x=>[x.ts,x.open,x.high,x.low,x.close].every(Number.isFinite)&&x.high>=x.low&&x.confirm==="1"&&x.ts+barMs<=now()).sort((a,b)=>a.ts-b.ts);}
async function candles(instId,bar,limit=200){const rows=await request("/api/v5/market/candles",{instId,bar,limit});return parseBars(rows,bar==="15m"?900000:3600000);}
async function history(instId,bar,count){
  const all=[];let before=null;
  while(all.length<count){
    const params={instId,bar,limit:100};if(before)params.after=before;
    const rows=await request("/api/v5/market/history-candles",params);if(!rows.length)break;
    const parsed=parseBars(rows,bar==="15m"?900000:3600000);all.push(...parsed);
    const oldest=Math.min(...rows.map(x=>Number(x[0])));if(!Number.isFinite(oldest)||oldest<=0||rows.length<2)break;before=String(oldest);
    if(all.length>=count)break;
  }
  const unique=new Map(all.map(x=>[x.ts,x]));return [...unique.values()].sort((a,b)=>a.ts-b.ts).slice(-count);
}
let silverRefCache=null, silverRefFetchedAt=0;
async function independentSilverQuote(){
  if(silverRefCache&&Date.now()-silverRefFetchedAt<20000)return silverRefCache;
  const u="https://query1.finance.yahoo.com/v8/finance/chart/SI%3DF?range=1d&interval=1m&_ts="+Date.now();
  const r=await fetch(u,{cache:"no-store",headers:{Accept:"application/json","Cache-Control":"no-cache","User-Agent":"Mozilla/5.0"},signal:AbortSignal.timeout(9000)});
  if(!r.ok)throw new Error("Yahoo Finance HTTP "+r.status);
  const j=await r.json(),x=j?.chart?.result?.[0],meta=x?.meta;
  const price=Number(meta?.regularMarketPrice),ts=Number(meta?.regularMarketTime)*1000;
  if(!Number.isFinite(price)||price<=0||!Number.isFinite(ts)||ts<=0)throw new Error("Yahoo Finance XAG/USD verisi geçersiz");
  silverRefCache={price,ts,ageSec:Math.max(0,Math.floor((Date.now()-ts)/1000)),source:"Yahoo Finance · Silver Futures (SI=F)"};
  silverRefFetchedAt=Date.now();return silverRefCache;
}
async function scanOne(key){
  const m=MARKETS[key];const [m15,h1,ticker,silverRef]=await Promise.all([
    candles(m.instId,"15m",200),candles(m.instId,"1H",200),
    request("/api/v5/market/ticker",{instId:m.instId}),
    key==="XAG"?independentSilverQuote().catch(e=>({error:e.message})):Promise.resolve(null)
  ]);
  if(!ticker.length)throw new Error("OKX fiyatı yok");
  const s=signalFor(m15,h1),t=ticker[0],quoteTs=Number(t.ts),quoteAgeSec=Math.max(0,Math.floor((now()-quoteTs)/1000));
  const candleAgeSec=s.candleAgeSec,quoteFresh=Number.isFinite(quoteTs)&&quoteAgeSec<=180,candleFresh=candleAgeSec<=1800;
  let reference=null,referenceFresh=true,priceMatch=true;
  if(key==="XAG"){
    if(silverRef.error){reference={error:silverRef.error,source:"Yahoo Finance · XAG/USD"};referenceFresh=false;priceMatch=false;}
    else{
      reference={price:round(silverRef.price,4),updatedAt:silverRef.ts,ageSec:silverRef.ageSec,source:silverRef.source};
      referenceFresh=silverRef.ageSec<=300;
      const okxPrice=Number(t.last),diffPct=Math.abs(okxPrice-silverRef.price)/silverRef.price*100;
      reference.diffPct=round(diffPct,3);reference.match=diffPct<=0.75;
      priceMatch=referenceFresh&&reference.match;
    }
  }
  if(!quoteFresh||!candleFresh||!referenceFresh||!priceMatch){
    s.signal="NONE";s.label="BEKLE";s.entry=null;s.sl=null;s.tp=null;s.rr=null;
    s.reason=!quoteFresh?"OKX fiyat zamanı eski ("+quoteAgeSec+" sn). Yeni veri bekleniyor.":!candleFresh?"Son tamamlanmış M15 mumu eski ("+candleAgeSec+" sn). Yeni mum bekleniyor.":!referenceFresh?"Bağımsız XAG/USD verisi eski ("+reference.ageSec+" sn); doğrulama yapılamadı.":"OKX ile bağımsız XAG/USD fiyat farkı %"+reference.diffPct+"; eşik %0.75. Sinyal durduruldu.";
  }
  return {key,name:m.name,instId:m.instId,source:m.source,last:round(Number(t.last)),change24h:t.open24h&&Number(t.open24h)?round((Number(t.last)/Number(t.open24h)-1)*100,2):null,updatedAt:quoteTs,quoteTime:new Date(quoteTs).toISOString(),quoteAgeSec,quoteFresh,candleFresh,reference,priceMatch,m15Bars:m15.length,h1Bars:h1.length,signal:s};
}
function backtest(m15,h1){
  const trades=[];let nextAllowed=0;
  for(let i=60;i<m15.length-2;i++){
    if(i<nextAllowed)continue;
    const bar=m15[i],closeTime=bar.ts+900000;
    const hDone=h1.filter(x=>x.ts+3600000<=closeTime);
    if(hDone.length<55)continue;
    const s=signalFor(m15.slice(0,i+1),hDone);
    if(s.signal==="NONE")continue;
    const entryBar=m15[i+1],entry=entryBar.open,dist=s.atr*1.8;
    const sl=s.signal==="BUY"?entry-dist:entry+dist,tp=s.signal==="BUY"?entry+dist*2:entry-dist*2;
    let result=null,exitTime=null,exitIndex=null;
    for(let j=i+1;j<m15.length;j++){
      const b=m15[j],hitSL=s.signal==="BUY"?b.low<=sl:b.high>=sl,hitTP=s.signal==="BUY"?b.high>=tp:b.low<=tp;
      if(hitSL||hitTP){result=hitSL?"SL":"TP";exitTime=b.ts;exitIndex=j;break;}
    }
    if(result){trades.push({side:s.signal,result,entry:round(entry),sl:round(sl),tp:round(tp),entryTime:entryBar.ts,exitTime});nextAllowed=exitIndex+3;}
  }
  const wins=trades.filter(x=>x.result==="TP").length,losses=trades.length-wins;
  let eq=0,peak=0,dd=0;for(const t of trades){eq+=t.result==="TP"?2:-1;peak=Math.max(peak,eq);dd=Math.max(dd,peak-eq);}
  const gross=wins*2;
  return {closed:trades.length,wins,losses,winRate:trades.length?round(wins/trades.length*100,1):null,netR:round(eq,2),profitFactor:losses?round(gross/losses,2):wins?"Infinity":null,maxDrawdownR:round(dd,2),trades:trades.slice(-25)};
}
async function runBacktest(key){
  const m=MARKETS[key], [m15,h1]=await Promise.all([history(m.instId,"15m",672),history(m.instId,"1H",240)]);
  if(m15.length<200||h1.length<80)throw new Error("7 günlük test için yeterli OKX geçmiş mumu gelmedi.");
  const stats=backtest(m15,h1);
  return {key,name:m.name,instId:m.instId,period:"Son 7 gün",from:new Date(m15[0].ts).toISOString(),to:new Date(m15.at(-1).ts+900000).toISOString(),bars:{m15:m15.length,h1:h1.length},assumptions:{entry:"Sinyalden sonraki M15 mumunun açılışı",stop:"1.8 ATR",target:"2R",sameCandle:"SL önce",lookahead:false,costs:"Dahil değil"},...stats};
}
module.exports=async function(req,res){
  res.setHeader("Cache-Control","no-store, max-age=0");
  res.setHeader("Access-Control-Allow-Origin","*");
  if(req.method!=="GET")return res.status(405).json({ok:false,error:"METHOD_NOT_ALLOWED"});
  try{
    if(req.query&&req.query.backtest==="1"){
      const key=String(req.query.symbol||"XAU").toUpperCase();if(!MARKETS[key])return res.status(400).json({ok:false,error:"UNKNOWN_SYMBOL"});
      return res.status(200).json({ok:true,provider:"OKX",result:await runBacktest(key)});
    }
    const results=await Promise.all(Object.keys(MARKETS).map(async key=>{try{return await scanOne(key);}catch(e){return{key,name:MARKETS[key].name,instId:MARKETS[key].instId,error:e.message};}}));
    const ok=results.filter(x=>!x.error).length, fresh=results.filter(x=>!x.error&&x.quoteFresh&&x.candleFresh&&(x.key!=="XAG"||x.priceMatch)).length;
    return res.status(ok?200:502).json({ok:ok>0,provider:"OKX",updatedAt:new Date().toISOString(),refreshSeconds:23,freshMarkets:fresh,markets:results});
  }catch(e){return res.status(502).json({ok:false,error:e.message||"AURUM_UNAVAILABLE"});}
};