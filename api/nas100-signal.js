const SYMBOL = process.env.NAS100_TWELVE_DATA_SYMBOL || "NDX";
const MARKET = "NAS100";
const CACHE_MS = 60000;
const MAX_QUOTE_AGE_MS = 180000;
let cached = null;
let cachedAt = 0;

function parseTime(value) {
  let s = String(value || "").trim();
  if (!/[zZ]|[+-]\\d{2}:?\\d{2}$/.test(s)) s = s.replace(" ", "T") + "Z";
  return Date.parse(s);
}

function normalize(values, intervalMs) {
  const now = Date.now();
  const map = new Map();
  for (const raw of values || []) {
    const time = parseTime(raw.datetime);
    const candle = {
      time,
      datetime: Number.isFinite(time) ? new Date(time).toISOString() : null,
      open: Number(raw.open), high: Number(raw.high),
      low: Number(raw.low), close: Number(raw.close)
    };
    const valid = [candle.open,candle.high,candle.low,candle.close].every(Number.isFinite) &&
      candle.high >= Math.max(candle.open,candle.close,candle.low) &&
      candle.low <= Math.min(candle.open,candle.close,candle.high);
    if (!Number.isFinite(time) || time + intervalMs > now || !valid) continue;
    map.set(time,candle);
  }
  return [...map.values()].sort((a,b)=>a.time-b.time);
}

function emaSeries(values, period) {
  const out = Array(values.length).fill(null);
  if (values.length < period) return out;
  let v = values.slice(0,period).reduce((a,b)=>a+b,0)/period;
  out[period-1]=v;
  const k=2/(period+1);
  for(let i=period;i<values.length;i++){v=values[i]*k+v*(1-k);out[i]=v;}
  return out;
}
function ema(values,period) {
  const s=emaSeries(values,period);
  return s[s.length-1] ?? null;
}
function macdHistogram(candles) {
  const close=candles.map(c=>c.close);
  const a=emaSeries(close,12), b=emaSeries(close,26);
  const macd=close.map((_,i)=>a[i]===null||b[i]===null?null:a[i]-b[i]);
  const signal=Array(close.length).fill(null);
  const first=33;
  if(close.length<=first) return null;
  let v=0; for(let i=25;i<=33;i++) v+=macd[i];
  v/=9; signal[33]=v; const k=0.2;
  for(let i=34;i<close.length;i++){v=macd[i]*k+v*(1-k);signal[i]=v;}
  return macd.map((x,i)=>x===null||signal[i]===null?null:x-signal[i]).at(-1);
}
function atr(candles,period=14) {
  if(candles.length<period+1)return null;
  const ranges=[];
  for(let i=1;i<candles.length;i++){
    const c=candles[i],p=candles[i-1];
    ranges.push(Math.max(c.high-c.low,Math.abs(c.high-p.close),Math.abs(c.low-p.close)));
  }
  const last=ranges.slice(-period);
  return last.reduce((a,b)=>a+b,0)/last.length;
}
function trend(candles,fastPeriod,slowPeriod,requireClose=true) {
  if(candles.length<slowPeriod)return {direction:"WAIT"};
  const close=candles.map(c=>c.close);
  const fast=ema(close,fastPeriod),slow=ema(close,slowPeriod),price=close.at(-1);
  const direction=fast>slow && (!requireClose || price>fast&&price>slow)?"BUY":
    fast<slow && (!requireClose || price<fast&&price<slow)?"SELL":"WAIT";
  return {direction,fast,slow,close:price,lastCandle:candles.at(-1).datetime};
}
async function td(path, params, key) {
  const url=new URL("https://api.twelvedata.com/"+path);
  for(const [k,v] of Object.entries(params))url.searchParams.set(k,String(v));
  const response=await fetch(url,{headers:{Authorization:"apikey "+key}});
  const body=await response.json();
  if(!response.ok||body.status==="error")throw new Error(body.message||"TWELVE_DATA_ERROR");
  return body;
}
async function buildSignal(key) {
  const [h1Body,h4Body,quote]=await Promise.all([
    td("time_series",{symbol:SYMBOL,interval:"1h",outputsize:5000,timezone:"UTC"},key),
    td("time_series",{symbol:SYMBOL,interval:"4h",outputsize:1500,timezone:"UTC"},key),
    td("quote",{symbol:SYMBOL,interval:"1min",timezone:"UTC"},key)
  ]);
  const h1=normalize(h1Body.values,3600000);
  const h4=normalize(h4Body.values,4*3600000);
  if(h1.length<400||h4.length<100)throw new Error("H1/H4 geçmiş mum sayısı yetersiz: H1 "+h1.length+", H4 "+h4.length);
  const h1Age=Date.now()-(h1.at(-1).time+3600000);
  const h4Age=Date.now()-(h4.at(-1).time+4*3600000);
  const quoteTime=Number(quote.last_quote_at||quote.timestamp)*1000;
  const quoteAge=Date.now()-quoteTime;
  const price=Number(quote.close);
  const h1t=trend(h1,20,50,false);
  const h4t=trend(h4,8,20,false);
  const priorH1=h1.slice(-21,-1);
  const priorHigh=priorH1.length===20?Math.max(...priorH1.map(c=>c.high)):null;
  const priorLow=priorH1.length===20?Math.min(...priorH1.map(c=>c.low)):null;
  const lastH1=h1.at(-1);
  const breakoutConfirmed=h1t.direction==="BUY"?lastH1.close>priorHigh:
    h1t.direction==="SELL"?lastH1.close<priorLow:false;
  const hist=macdHistogram(h1);
  const volatility=atr(h1);
  const base={
    market:MARKET,symbol:SYMBOL,provider:"Twelve Data",
    currentPrice:Number.isFinite(price)?price:null,
    quoteTime:Number.isFinite(quoteTime)?new Date(quoteTime).toISOString():null,
    quoteAgeSeconds:Number.isFinite(quoteAge)?Math.floor(quoteAge/1000):null,
    h1Trend:h1t.direction,h4Trend:h4t.direction,
    breakoutHigh:priorHigh,breakoutLow:priorLow,breakoutConfirmed,
    h1LastCandle:h1.at(-1).datetime,h4LastCandle:h4.at(-1).datetime,
    h1Candles:h1.length,h4Candles:h4.length,
    macdHistogram:Number.isFinite(hist)?Number(hist.toFixed(5)):null,
    atr14:Number.isFinite(volatility)?Number(volatility.toFixed(3)):null,
    historicalBacktest:{
      period:"2024–2026 YTD",trades:443,winRatePercent:39.73,profitFactor:1.278,netR:73.84,
      source:"Dukascopy USATECHIDXUSD NAS100 proxy · BREAKOUT_20_H1",
      recent2026:{trades:147,winRatePercent:36.05,profitFactor:1.073,netR:6.84,maxDrawdownR:18},
      note:"Sıfır spread/kayma/komisyon varsayımı; Twelve Data canlı sembolüyle aynı fiyat akışı değildir. Canlı sinyal olasılığı değildir."
    },
    generatedAt:new Date().toISOString(),
    status:"WAIT",reason:"SETUP_NOT_CONFIRMED"
  };
  if(!Number.isFinite(price)||price<=0) return {...base,reason:"LIVE_PRICE_UNAVAILABLE"};
  if(!Number.isFinite(quoteTime)||quoteAge<0||quoteAge>MAX_QUOTE_AGE_MS)
    return {...base,reason:"QUOTE_STALE_OR_UNVERIFIED"};
  if(quote.is_market_open===false)return {...base,reason:"MARKET_CLOSED"};
  if(h1Age<0||h1Age>2*3600000)return {...base,reason:"H1_DATA_STALE"};
  if(h4Age<0||h4Age>6*3600000)return {...base,reason:"H4_DATA_STALE"};
  if(!volatility||!Number.isFinite(volatility)||!Number.isFinite(hist))
    return {...base,reason:"INDICATOR_DATA_UNAVAILABLE"};
  if(h1t.direction==="WAIT"||h1t.direction!==h4t.direction)
    return {...base,reason:"H1_H4_NOT_ALIGNED"};
  if(!breakoutConfirmed)return {...base,reason:"BREAKOUT_NOT_CONFIRMED"};
  if((h1t.direction==="BUY"&&hist<=0)||(h1t.direction==="SELL"&&hist>=0))
    return {...base,reason:"MACD_NOT_CONFIRMED"};
  const entryDistancePercent=Math.abs(price-h1t.close)/Math.abs(h1t.close)*100;
  if(!Number.isFinite(entryDistancePercent)||entryDistancePercent>0.10)
    return {...base,entryDistancePercent:Number.isFinite(entryDistancePercent)?Number(entryDistancePercent.toFixed(3)):null,reason:"ENTRY_TOO_FAR_FROM_SIGNAL_CLOSE"};
  const side=h1t.direction;
  const risk=Math.max(volatility*1.5,price*0.001);
  const entry=price,sl=side==="BUY"?entry-risk:entry+risk;
  const tp1=side==="BUY"?entry+risk:entry-risk;
  const tp2=side==="BUY"?entry+2*risk:entry-2*risk;
  return {...base,status:side,reason:"ALL_FILTERS_PASSED",entry:Number(entry.toFixed(2)),
    sl:Number(sl.toFixed(2)),tp1:Number(tp1.toFixed(2)),tp2:Number(tp2.toFixed(2)),
    riskReward:"1:2",entryDistancePercent:Number(entryDistancePercent.toFixed(3)),
    signalCandleClosedAt:new Date(h1.at(-1).time+3600000).toISOString(),
    historicalWinProbability:"NOT_A_SIGNAL_PROBABILITY"};
}

module.exports=async function handler(req,res){
  res.setHeader("Content-Type","application/json; charset=utf-8");
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="GET")return res.status(405).json({ok:false,error:"METHOD_NOT_ALLOWED"});
  if(cached&&Date.now()-cachedAt<CACHE_MS)return res.status(200).json({...cached,cache:"HIT"});
  const key=process.env.TWELVE_DATA_API_KEY;
  if(!key)return res.status(503).json({ok:false,error:"TWELVE_DATA_API_KEY_MISSING"});
  try{
    const signal=await buildSignal(key);
    const payload={ok:true,engine:"QUANT PRO NAS100 H1/H4 BREAKOUT MACD V2",mode:"SIGNALS_ONLY",...signal};
    cached=payload;cachedAt=Date.now();
    return res.status(200).json(payload);
  }catch(error){
    return res.status(502).json({ok:false,market:MARKET,symbol:SYMBOL,error:"NAS100_DATA_UNAVAILABLE",
      message:error.message,generatedAt:new Date().toISOString()});
  }
};
