
const { measureVolatilityShock } = require("../lib/volatility");

const SYMBOL = "XAU/USD";
const MARKET = "XAUUSD";

const STOP_ATR = 1.5;
const TARGET_R = 2.0;
const MAX_ENTRY_DISTANCE_PERCENT = 0.10;
const CACHE_TTL_MS = 30000;
const MAX_QUOTE_AGE_MS = 180000;
let cachedPayload = null;
let cachedAt = 0;

function parseTime(value) {
  let s = String(value || "").trim();
  if (!/[zZ]|[+-]\d{2}:\d{2}$/.test(s)) {
    s = s.replace(" ", "T") + "Z";
  }
  return Date.parse(s);
}

function normalizeCandles(values) {
  const now = Date.now();
  const byTime = new Map();

  for (const raw of values) {
    const time = parseTime(raw.datetime);
    const candle = {
      time,
      datetime: Number.isFinite(time) ? new Date(time).toISOString() : null,
      open: Number(raw.open),
      high: Number(raw.high),
      low: Number(raw.low),
      close: Number(raw.close)
    };

    const validPrices = [candle.open, candle.high, candle.low, candle.close]
      .every(Number.isFinite);
    const validOHLC = validPrices &&
      candle.high >= Math.max(candle.open, candle.close, candle.low) &&
      candle.low <= Math.min(candle.open, candle.close, candle.high);

    if (
      !Number.isFinite(time) ||
      time % 3600000 !== 0 ||
      time + 3600000 > now ||
      !validOHLC
    ) continue;

    // A provider may repeat a timestamp. Keep exactly one completed bar.
    byTime.set(time, candle);
  }

  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

function normalizeDailyCandles(values, now = Date.now()) {
  const byTime = new Map();

  for (const raw of values) {
    const time = parseTime(raw.datetime);
    const candle = {
      time,
      datetime: Number.isFinite(time) ? new Date(time).toISOString() : null,
      open: Number(raw.open),
      high: Number(raw.high),
      low: Number(raw.low),
      close: Number(raw.close)
    };
    const validPrices = [candle.open, candle.high, candle.low, candle.close]
      .every(Number.isFinite);
    const validOHLC = validPrices &&
      candle.high >= Math.max(candle.open, candle.close, candle.low) &&
      candle.low <= Math.min(candle.open, candle.close, candle.high);

    // Keep only fully elapsed UTC daily bars; the current daily candle is auxiliary data only.
    if (!Number.isFinite(time) || time + 86400000 > now || !validOHLC) continue;
    byTime.set(time, candle);
  }

  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

function checkLatestCompletedH1Freshness(candles, now = Date.now(), maxAgeMs = 3600000) {
  if (!Array.isArray(candles) || candles.length === 0) {
    return { fresh: false, ageMs: null, reason: "H1_CANDLES_UNAVAILABLE" };
  }
  const last = candles[candles.length - 1];
  const closedAt = Number(last.time) + 3600000;
  const ageMs = now - closedAt;
  if (!Number.isFinite(closedAt) || !Number.isFinite(ageMs) || ageMs < 0) {
    return { fresh: false, ageMs: null, reason: "H1_CANDLE_CLOSE_TIME_INVALID" };
  }
  if (ageMs > maxAgeMs) {
    return { fresh: false, ageMs, reason: "H1_CANDLES_STALE" };
  }
  return { fresh: true, ageMs, reason: null };
}

function checkRecentMarketDataContinuity(candles, h4Candles) {
  const requiredH1 = 400;
  const requiredH4 = 100;
  const maxGapMs = 72 * 3600000;

  if (!Array.isArray(candles) || candles.length < requiredH1) {
    return { continuous: false, reason: "H1_HISTORY_INSUFFICIENT", requiredH1, availableH1: Array.isArray(candles) ? candles.length : 0 };
  }
  if (!Array.isArray(h4Candles) || h4Candles.length < requiredH4) {
    return { continuous: false, reason: "H4_HISTORY_INSUFFICIENT", requiredH4, availableH4: Array.isArray(h4Candles) ? h4Candles.length : 0 };
  }

  const recentH1 = candles.slice(-requiredH1);
  for (let i = 1; i < recentH1.length; i++) {
    if (recentH1[i].time - recentH1[i - 1].time > maxGapMs) {
      return { continuous: false, reason: "H1_GAP_OVER_72H", requiredH1, availableH1: recentH1.length };
    }
  }

  const recentH4 = h4Candles.slice(-requiredH4);
  for (let i = 1; i < recentH4.length; i++) {
    if (recentH4[i].time - recentH4[i - 1].time > maxGapMs) {
      return { continuous: false, reason: "H4_GAP_OVER_72H", requiredH4, availableH4: recentH4.length };
    }
  }

  const lastH1Close = recentH1[recentH1.length - 1].time + 3600000;
  const latestH4 = recentH4[recentH4.length - 1];
  const lastH4Close = Number.isFinite(latestH4.end)
    ? latestH4.end
    : latestH4.time + 14400000;
  const h4LagMs = lastH1Close - lastH4Close;
  if (!Number.isFinite(h4LagMs) || h4LagMs < 0 || h4LagMs >= 4 * 3600000) {
    return {
      continuous: false,
      reason: "LATEST_H4_STALE_OR_INCOMPLETE",
      latestH1Close: new Date(lastH1Close).toISOString(),
      latestH4Close: Number.isFinite(lastH4Close) ? new Date(lastH4Close).toISOString() : null,
      h4LagHours: Number.isFinite(h4LagMs) ? +(h4LagMs / 3600000).toFixed(2) : null
    };
  }

  return {
    continuous: true,
    requiredH1,
    availableH1: recentH1.length,
    requiredH4,
    availableH4: recentH4.length,
    h4LagHours: +(h4LagMs / 3600000).toFixed(2),
    maximumAllowedGapHours: 72
  };
}

function emaSeries(values, period) {
  const out = Array(values.length).fill(null);
  if (values.length < period) return out;

  let v = values.slice(0, period)
    .reduce((a, b) => a + b, 0) / period;

  out[period - 1] = v;
  const k = 2 / (period + 1);

  for (let i = period; i < values.length; i++) {
    v = values[i] * k + v * (1 - k);
    out[i] = v;
  }
  return out;
}

function ema(values, period) {
  if (values.length < period) return null;

  let v = values.slice(0, period)
    .reduce((a, b) => a + b, 0) / period;

  const k = 2 / (period + 1);

  for (let i = period; i < values.length; i++) {
    v = values[i] * k + v * (1 - k);
  }
  return v;
}

function aggregateH4(candles) {
  const groups = new Map();

  for (const c of candles) {
    const bucket =
      Math.floor(c.time / 14400000) * 14400000;

    if (!groups.has(bucket)) groups.set(bucket, []);
    groups.get(bucket).push(c);
  }

  return Array.from(groups.entries())
    .filter(([bucket, group]) => {
      if (Date.now() < bucket + 14400000) return false;
      if (group.length !== 4) return false;

      group.sort((a, b) => a.time - b.time);

      for (let i = 0; i < 4; i++) {
        if (group[i].time !== bucket + i * 3600000) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => a[0] - b[0])
    .map(([bucket, group]) => ({
      time: bucket,
      datetime: new Date(bucket).toISOString(),
      open: group[0].open,
      high: Math.max(...group.map(c => c.high)),
      low: Math.min(...group.map(c => c.low)),
      close: group[3].close
    }));
}

function calculateMACDHistogram(candles) {
  const close = candles.map(c => c.close);
  const e12 = emaSeries(close, 12);
  const e26 = emaSeries(close, 26);

  const macd = close.map((_, i) =>
    e12[i] === null || e26[i] === null
      ? null
      : e12[i] - e26[i]
  );

  const signal = Array(close.length).fill(null);
  const firstMacd = 25;
  const firstSignal = firstMacd + 8;

  if (close.length > firstSignal) {
    let value = 0;

    for (let i = firstMacd; i <= firstSignal; i++) {
      value += macd[i];
    }

    value /= 9;
    signal[firstSignal] = value;
    const k = 2 / 10;

    for (let i = firstSignal + 1; i < close.length; i++) {
      value = macd[i] * k + value * (1 - k);
      signal[i] = value;
    }
  }

  const histogram = macd.map((value, i) =>
    value === null || signal[i] === null
      ? null
      : value - signal[i]
  );

  return histogram[histogram.length - 1];
}

function calculateATR(candles, period = 14) {
  if (candles.length < period + 1) return null;

  const ranges = [];

  for (let i = 1; i < candles.length; i++) {
    const current = candles[i];
    const previous = candles[i - 1];

    ranges.push(Math.max(
      current.high - current.low,
      Math.abs(current.high - previous.close),
      Math.abs(current.low - previous.close)
    ));
  }

  const recent = ranges.slice(-period);
  return recent.reduce((a, b) => a + b, 0) / period;
}

function analyzeTrend(candles, fastPeriod, slowPeriod) {
  if (candles.length < slowPeriod) {
    return {
      valid: false,
      trend: "WAIT",
      reason: "INSUFFICIENT_CANDLES"
    };
  }

  const close = candles.map(c => c.close);
  const fast = ema(close, fastPeriod);
  const slow = ema(close, slowPeriod);

  if (fast === null || slow === null) {
    return {
      valid: false,
      trend: "WAIT",
      reason: "EMA_UNAVAILABLE"
    };
  }

  return {
    valid: true,
    trend: fast > slow ? "BUY" : fast < slow ? "SELL" : "WAIT",
    fast,
    slow,
    price: close[close.length - 1],
    candleCount: candles.length,
    lastCompletedCandle: candles[candles.length - 1].datetime
  };
}

function createSignal(candles, h4Candles, currentPrice, d1Candles = []) {
  const h1 = analyzeTrend(candles, 20, 50);
  const h4 = analyzeTrend(h4Candles, 8, 20);
  const d1 = analyzeTrend(Array.isArray(d1Candles) ? d1Candles : [], 20, 50);

  const volatilityShock = measureVolatilityShock(candles);
  const base = {
    volatilityShock,
    d1Trend: d1.valid ? d1.trend : "UNAVAILABLE",
    d1Status: d1.valid ? "AVAILABLE_AUXILIARY_ONLY" : "UNAVAILABLE",
    executionStatus: "RESEARCH_ONLY_NOT_TRADE_READY",
    historicalWinProbability: "UNAVAILABLE",
    backtestStatus: "NOT_INDEPENDENTLY_VALIDATED",
    timeframe: "H1 + COMPLETED H4",
    currentPrice,
    liveQuoteStatus: Number.isFinite(currentPrice)
      ? "OK"
      : "UNAVAILABLE",
    maxEntryDistancePercent: MAX_ENTRY_DISTANCE_PERCENT
  };

  if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
    return {
      ...base,
      status: "WAIT",
      reason: "LIVE_QUOTE_UNAVAILABLE"
    };
  }

  if (!h1.valid || !h4.valid) {
    return {
      ...base,
      status: "WAIT",
      reason: "INSUFFICIENT_H1_H4_DATA"
    };
  }

  const entry = h1.price;
  const distance =
    Math.abs(currentPrice - entry) / Math.abs(entry) * 100;

  // Freeze the hypothetical entry and all risk levels to completed H1 data.
  // The live 1-minute close is only a freshness/distance check, never a moving entry.
  const entryFields = {
    entry,
    entryReference: "LAST_COMPLETED_H1_CLOSE_FIXED_FOR_SIGNAL_ID",
    signalReference: "LAST_COMPLETED_H1_CLOSE",
    entryDistancePercent: Number(distance.toFixed(4))
  };

  if (h1.trend === "WAIT" || h1.trend !== h4.trend) {
    return {
      ...base,
      ...entryFields,
      status: "WAIT",
      reason: "H1_H4_NOT_ALIGNED",
      h1Trend: h1.trend,
      h4Trend: h4.trend
    };
  }

  const histogram = calculateMACDHistogram(candles);

  if (
    histogram === null ||
    (h1.trend === "BUY" && histogram <= 0) ||
    (h1.trend === "SELL" && histogram >= 0)
  ) {
    return {
      ...base,
      ...entryFields,
      status: "WAIT",
      reason: "MACD_HISTOGRAM_NOT_CONFIRMED",
      h1Trend: h1.trend,
      h4Trend: h4.trend,
      macdHistogram: histogram
    };
  }

  if (distance > MAX_ENTRY_DISTANCE_PERCENT) {
    return {
      ...base,
      ...entryFields,
      status: "WAIT",
      reason: "ENTRY_TOO_FAR_FROM_PRICE",
      h1Trend: h1.trend,
      h4Trend: h4.trend,
      macdHistogram: Number(histogram.toFixed(5))
    };
  }

  const atr = calculateATR(candles);

  if (!atr || !Number.isFinite(atr)) {
    return {
      ...base,
      ...entryFields,
      status: "WAIT",
      reason: "ATR_UNAVAILABLE"
    };
  }

  const side = h1.trend;
  const risk = Math.max(
    atr * STOP_ATR,
    Math.abs(entry) * 0.001
  );

  const reward = risk * TARGET_R;

  const sl = side === "BUY"
    ? entry - risk
    : entry + risk;

  const tp = side === "BUY"
    ? entry + reward
    : entry - reward;

  const signalCandleTime = candles[candles.length - 1].time + 3600000;
  const signalCandleClosedAt = new Date(signalCandleTime).toISOString();
  const signalId = `XAUUSD:${side}:${signalCandleTime}`;

  return {
    ...base,
    ...entryFields,
    status: side,
    signalId,
    signalCandleClosedAt,
    signalValidUntil: new Date(signalCandleTime + 3600000).toISOString(),
    h1Trend: h1.trend,
    h4Trend: h4.trend,
    macdHistogram: Number(histogram.toFixed(5)),
    macdFilter: "12/26/9 HISTOGRAM DIRECTION",
    atr: Number(atr.toFixed(3)),
    volatilityShock,
    stopATR: STOP_ATR,
    sl: Number(sl.toFixed(3)),
    tp: Number(tp.toFixed(3)),
    riskReward: "1:2.0",
    riskRewardBasis: "GROSS_BEFORE_SPREAD_SLIPPAGE_AND_COMMISSION",
    entryModelWarning:
      "Varsayımsal giriş, sinyal kimliğine bağlı son tamamlanmış H1 mum kapanışıdır; aynı H1 sinyali boyunca giriş, SL ve TP sabit kalır. Son 1 dakikalık mum close yalnızca fiyat güncelliği ve giriş mesafesi kontrolünde kullanılır; gerçek tick veya işlem yapılabilir bid/ask değildir. Spread, kayma ve komisyon dahil değildir."
  };
}

function applySignalExpiry(signal, now = Date.now()) {
  if (!signal || (signal.status !== "BUY" && signal.status !== "SELL")) return signal;
  const expiry = Date.parse(signal.signalValidUntil || "");
  if (!Number.isFinite(expiry) || now >= expiry) {
    return {
      ...signal,
      status: "WAIT",
      reason: "SIGNAL_EXPIRED",
      entry: null,
      sl: null,
      tp: null,
      riskReward: null,
      expiredAt: new Date(now).toISOString()
    };
  }
  return signal;
}

async function getLatestDailyCandles(key) {
  const url = new URL("https://api.twelvedata.com/time_series");
  url.searchParams.set("symbol", SYMBOL);
  url.searchParams.set("interval", "1day");
  url.searchParams.set("outputsize", "120");
  url.searchParams.set("timezone", "UTC");

  const response = await fetch(url, {
    headers: { Authorization: `apikey ${key}` }
  });
  const body = await response.json();
  const values = Array.isArray(body.values) ? body.values : body[SYMBOL]?.values;

  if (!response.ok || body.status === "error" || !Array.isArray(values)) {
    throw new Error(body.message || "D1_DATA_UNAVAILABLE");
  }

  const candles = normalizeDailyCandles(values);
  if (candles.length < 50) {
    throw new Error("D1_HISTORY_INSUFFICIENT");
  }
  return candles;
}

function normalizeOneMinuteCandles(values, now = Date.now()) {
  if (!Array.isArray(values)) return [];
  const byTime = new Map();

  for (const raw of values) {
    if (!raw || typeof raw !== "object") continue;
    const time = parseTime(raw.datetime);
    const candle = {
      time,
      closeTime: time + 60000,
      datetime: Number.isFinite(time) ? new Date(time).toISOString() : null,
      open: Number(raw.open),
      high: Number(raw.high),
      low: Number(raw.low),
      close: Number(raw.close)
    };
    const validPrices = [candle.open, candle.high, candle.low, candle.close]
      .every(Number.isFinite);
    const validOHLC = validPrices &&
      candle.open > 0 && candle.close > 0 &&
      candle.high >= Math.max(candle.open, candle.close, candle.low) &&
      candle.low <= Math.min(candle.open, candle.close, candle.high);

    // Time-series timestamps mark the candle open. Never use a still-forming minute.
    if (!Number.isFinite(time) || time % 60000 !== 0 ||
        candle.closeTime > now || !validOHLC) continue;

    byTime.set(time, candle);
  }

  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

async function getLatestQuote(key) {
  // Use the documented time_series endpoint: /quote is not a 1-minute candle feed.
  const url = new URL("https://api.twelvedata.com/time_series");
  url.searchParams.set("symbol", SYMBOL);
  url.searchParams.set("interval", "1min");
  url.searchParams.set("outputsize", "5");
  url.searchParams.set("timezone", "UTC");

  const response = await fetch(url, {
    headers: { Authorization: `apikey ${key}` }
  });
  const body = await response.json();
  const values = Array.isArray(body.values) ? body.values : body[SYMBOL]?.values;

  if (!response.ok || body.status === "error" || !Array.isArray(values)) {
    throw new Error(body.message || "ONE_MINUTE_CANDLE_DATA_UNAVAILABLE");
  }

  const candles = normalizeOneMinuteCandles(values);
  const latest = candles[candles.length - 1];
  if (!latest) throw new Error("COMPLETED_ONE_MINUTE_CANDLE_UNAVAILABLE");

  const ageMs = Date.now() - latest.closeTime;
  if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs > MAX_QUOTE_AGE_MS) {
    throw new Error("ONE_MINUTE_CANDLE_STALE_OR_FUTURE");
  }

  return {
    status: "ok",
    price: latest.close,
    timestamp: new Date(latest.closeTime).toISOString(),
    ageSeconds: Math.floor(ageMs / 1000),
    freshness: "COMPLETED_ONE_MINUTE_CANDLE_CLOSE_WITHIN_180_SECONDS",
    timestampType: "ONE_MINUTE_CANDLE_CLOSE_TIME",
    priceType: "ONE_MINUTE_CANDLE_CLOSE",
    source: "TWELVE_DATA_TIME_SERIES_1MIN"
  };
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "GET") {
    return res.status(405).json({
      ok: false,
      error: "METHOD_NOT_ALLOWED"
    });
  }

  const key = process.env.TWELVE_DATA_API_KEY;

  if (cachedPayload && Date.now() - cachedAt < CACHE_TTL_MS) {
    const quoteTime = Date.parse(cachedPayload.quote?.timestamp || "");
    const quoteAge = Date.now() - quoteTime;
    if (cachedPayload.quote?.status === "ok" &&
        Number.isFinite(quoteTime) && quoteAge >= 0 &&
        quoteAge <= MAX_QUOTE_AGE_MS) {
      return res.status(200).json({ ...cachedPayload, cache: "HIT_30_SECONDS" });
    }
    cachedPayload = null;
    cachedAt = 0;
  }
  if (!key) {
    return res.status(503).json({
      ok: false,
      error: "API_KEY_MISSING"
    });
  }

  try {
    const url = new URL(
      "https://api.twelvedata.com/time_series"
    );

    url.searchParams.set("symbol", SYMBOL);
    url.searchParams.set("interval", "1h");
    url.searchParams.set("outputsize", "5000");
    url.searchParams.set("timezone", "UTC");

    const response = await fetch(url, {
      headers: {
        Authorization: `apikey ${key}`
      }
    });

    const body = await response.json();

    if (!response.ok || body.status === "error") {
      return res.status(502).json({
        ok: false,
        error: "TWELVE_DATA_CANDLES_ERROR",
        message: body.message || "Altın mum verisi alınamadı."
      });
    }

    const values = Array.isArray(body.values)
      ? body.values
      : body[SYMBOL]?.values;

    if (!Array.isArray(values)) {
      return res.status(502).json({
        ok: false,
        error: "XAUUSD_CANDLE_DATA_UNAVAILABLE"
      });
    }

    const candles = normalizeCandles(values);
    const h4Candles = aggregateH4(candles);

    if (candles.length < 400 || h4Candles.length < 100) {
      return res.status(422).json({
        ok: false,
        error: "INSUFFICIENT_COMPLETED_CANDLES",
        candleCount: candles.length,
        h4CandleCount: h4Candles.length,
        required: { completedH1: 400, completedH4: 100 }
      });
    }

    const marketDataContinuity = checkRecentMarketDataContinuity(candles, h4Candles);

    const [quoteResult, d1Result] = await Promise.allSettled([
      getLatestQuote(key),
      getLatestDailyCandles(key)
    ]);
    const quote = quoteResult.status === "fulfilled"
      ? quoteResult.value
      : {
          status: "error",
          price: null,
          freshness: "UNVERIFIED",
          message: quoteResult.reason?.message || "QUOTE_DATA_UNAVAILABLE"
        };
    const d1Candles = d1Result.status === "fulfilled" ? d1Result.value : [];
    const d1DataStatus = d1Result.status === "fulfilled"
      ? "AVAILABLE_AUXILIARY_ONLY"
      : (d1Result.reason?.message || "D1_DATA_UNAVAILABLE");

    const h1CandleFreshness = checkLatestCompletedH1Freshness(candles);
    const rawSignal = marketDataContinuity.continuous && h1CandleFreshness.fresh
      ? createSignal(candles, h4Candles, quote.status === "ok" ? quote.price : null, d1Candles)
      : {
          ...createSignal(candles, h4Candles, null, d1Candles),
          reason: !marketDataContinuity.continuous
            ? marketDataContinuity.reason
            : h1CandleFreshness.reason,
          marketDataContinuity,
          h1CandleAgeSeconds: h1CandleFreshness.ageMs === null
            ? null
            : Math.floor(h1CandleFreshness.ageMs / 1000)
        };
    const signal = applySignalExpiry(rawSignal);

    const payload = {
      ok: true,
      engine: "QUANT PRO XAUUSD SIGNAL ENGINE V9",
      mode: "SIGNALS_ONLY",
      market: MARKET,
      symbol: SYMBOL,
      provider: "Twelve Data",
      timeframe: "H1 + COMPLETED H4",
      candleCount: candles.length,
      completedH4Count: h4Candles.length,
      firstCandle: candles[0].datetime,
      lastCandle: candles[candles.length - 1].datetime,
      strategy: {
        h1EMA: "20/50",
        h4EMA: "8/20",
        d1EMA: "20/50 AUXILIARY_ONLY",
        macd: "12/26/9",
        macdFilter: "HISTOGRAM DIRECTION",
        atr: 14,
        stopATR: STOP_ATR,
        targetR: TARGET_R,
        maxEntryDistancePercent: MAX_ENTRY_DISTANCE_PERCENT,
        adxFilter: false
      },
      quote,
      marketDataContinuity,
      h1CandleFreshness: {
        ...h1CandleFreshness,
        ageSeconds: h1CandleFreshness.ageMs === null
          ? null
          : Math.floor(h1CandleFreshness.ageMs / 1000),
        maxAgeSeconds: 3600
      },
      h1: analyzeTrend(candles, 20, 50),
      h4: analyzeTrend(h4Candles, 8, 20),
      d1: {
        ...analyzeTrend(d1Candles, 20, 50),
        role: "AUXILIARY_ONLY",
        dataStatus: d1DataStatus
      },
      signal,
      executionStatus: "RESEARCH_ONLY_NOT_TRADE_READY",
      warning:
        "Fiyat zaman damgası en fazla 180 saniye eski olmalıdır. Bid/ask, gerçek spread, kayma, komisyon ve bağımsız ileri test doğrulanmamıştır.",
      generatedAt: new Date().toISOString()
    };
    cachedPayload = payload;
    cachedAt = Date.now();
    return res.status(200).json({ ...payload, cache: "MISS" });

  } catch (error) {
    return res.status(500).json({
      ok: false,
      error: "SIGNAL_ENGINE_ERROR",
      message: error.message
    });
  }
};


// Export pure functions for deterministic automated tests. The default export remains the Vercel handler.
module.exports.__test = { parseTime, normalizeCandles, normalizeDailyCandles, normalizeOneMinuteCandles, checkLatestCompletedH1Freshness, checkRecentMarketDataContinuity, emaSeries, ema, aggregateH4, calculateMACDHistogram, calculateATR, analyzeTrend, createSignal, applySignalExpiry, getLatestDailyCandles, getLatestQuote };
