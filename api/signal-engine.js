
const { measureVolatilityShock } = require("../lib/volatility");

const SYMBOL = "XAU/USD";
const MARKET = "XAUUSD";

const STOP_ATR = 1.5;
const TARGET_R = 2.0;
const MAX_ENTRY_DISTANCE_PERCENT = 0.10;
const CACHE_TTL_MS = 30000;
const MAX_QUOTE_AGE_MS = 180000;
const XM_GOLD_TIME_ZONE = "Europe/Nicosia";

// XM GOLD CFD dealing hours in the broker's Cyprus server timezone.
// Monday-Thursday: 01:05-23:55; Friday: 01:05-23:50.
// The provider market-open flag is also required; this schedule is an additional fail-closed gate.
function getXmGoldMarketSession(now = Date.now()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: XM_GOLD_TIME_ZONE,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date(now));
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const weekday = values.weekday;
  const minuteOfDay = Number(values.hour) * 60 + Number(values.minute);
  const isWeekday = ["Mon", "Tue", "Wed", "Thu", "Fri"].includes(weekday);
  const closeMinute = weekday === "Fri" ? 23 * 60 + 50 : 23 * 60 + 55;
  const isOpen = isWeekday && minuteOfDay >= 65 && minuteOfDay < closeMinute;
  let reason = null;
  if (!isWeekday) reason = "WEEKEND_CLOSED";
  else if (minuteOfDay < 65) reason = "BEFORE_XM_GOLD_OPEN";
  else if (minuteOfDay >= closeMinute) reason = "XM_GOLD_DAILY_CLOSE";
  return {
    isOpen,
    status: isOpen ? "OPEN" : "CLOSED",
    reason,
    brokerTimeZone: XM_GOLD_TIME_ZONE,
    brokerWeekday: weekday,
    brokerTime: values.hour + ":" + values.minute,
    schedule: "XM_GOLD_CFD_MON_THU_01:05-23:55_FRI_01:05-23:50"
  };
}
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
  for (const raw of values || []) {
    const time = parseTime(raw.datetime);
    const candle = {
      time,
      datetime: Number.isFinite(time) ? new Date(time).toISOString() : null,
      open: Number(raw.open), high: Number(raw.high),
      low: Number(raw.low), close: Number(raw.close)
    };
    const validPrices = [candle.open, candle.high, candle.low, candle.close].every(Number.isFinite);
    const validOHLC = validPrices &&
      candle.high >= Math.max(candle.open, candle.close, candle.low) &&
      candle.low <= Math.min(candle.open, candle.close, candle.high);
    if (!Number.isFinite(time) || time % 86400000 !== 0 ||
        time + 86400000 > now || !validOHLC) continue;
    byTime.set(time, candle);
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

function aggregateDailyCandlesFromH1(candles, now = Date.now()) {
  const groups = new Map();
  for (const candle of candles || []) {
    const day = Math.floor(candle.time / 86400000) * 86400000;
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(candle);
  }

  return [...groups.entries()]
    .sort((a, b) => a[0] - b[0])
    .filter(([day, group]) => {
      if (day + 86400000 > now || group.length < 20) return false;
      group.sort((a, b) => a.time - b.time);
      if (group[0].time > day + 3600000 ||
          group[group.length - 1].time < day + 22 * 3600000) return false;
      for (let i = 1; i < group.length; i++) {
        if (group[i].time - group[i - 1].time > 2 * 3600000) return false;
      }
      return true;
    })
    .map(([day, group]) => ({
      time: day,
      datetime: new Date(day).toISOString(),
      open: group[0].open,
      high: Math.max(...group.map(x => x.high)),
      low: Math.min(...group.map(x => x.low)),
      close: group[group.length - 1].close,
      source: "COMPLETED_H1_UTC_DAY_AGGREGATION"
    }));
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
  const freshness = {
    ageMs,
    closedAt: new Date(closedAt).toISOString(),
    ageSeconds: Math.floor(ageMs / 1000),
    maxAgeSeconds: Math.floor(maxAgeMs / 1000)
  };
  if (ageMs > maxAgeMs) {
    return { ...freshness, fresh: false, reason: "H1_CANDLES_STALE" };
  }
  return { ...freshness, fresh: true, reason: null };
}

function checkLatestCompletedH4Freshness(candles, now = Date.now(), maxAgeMs = 4 * 3600000) {
  if (!Array.isArray(candles) || candles.length === 0) {
    return { fresh: false, ageMs: null, ageSeconds: null, closedAt: null, reason: "H4_CANDLES_UNAVAILABLE", maxAgeSeconds: Math.floor(maxAgeMs / 1000) };
  }
  const last = candles[candles.length - 1];
  const closedAtMs = Number(last.time) + 4 * 3600000;
  const ageMs = now - closedAtMs;
  if (!Number.isFinite(closedAtMs) || !Number.isFinite(ageMs) || ageMs < 0) {
    return { fresh: false, ageMs: null, ageSeconds: null, closedAt: null, reason: "H4_CANDLE_CLOSE_TIME_INVALID", maxAgeSeconds: Math.floor(maxAgeMs / 1000) };
  }
  return {
    fresh: ageMs <= maxAgeMs,
    ageMs,
    ageSeconds: Math.floor(ageMs / 1000),
    closedAt: new Date(closedAtMs).toISOString(),
    reason: ageMs > maxAgeMs ? "H4_CANDLES_STALE" : null,
    maxAgeSeconds: Math.floor(maxAgeMs / 1000)
  };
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

function analyzeDailyTrend(candles) {
  const base = analyzeTrend(candles || [], 20, 50);
  return {
    ...base,
    confirmation: base.confirmation || "WAIT",
    fastPeriod: 20,
    slowPeriod: 50
  };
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

  const price = close[close.length - 1];
  const emaTrend = fast > slow ? "BUY" : fast < slow ? "SELL" : "WAIT";
  const aboveBoth = price > fast && price > slow;
  const belowBoth = price < fast && price < slow;
  const confirmation = emaTrend === "BUY" && aboveBoth ? "BUY"
    : emaTrend === "SELL" && belowBoth ? "SELL" : "WAIT";
  const pricePosition = aboveBoth ? "ABOVE_BOTH_EMAS"
    : belowBoth ? "BELOW_BOTH_EMAS"
    : "BETWEEN_OR_TOUCHING_EMAS";

  return {
    valid: true,
    trend: confirmation,
    emaTrend,
    confirmation,
    pricePosition,
    fast,
    slow,
    price,
    candleCount: candles.length,
    lastCompletedCandle: candles[candles.length - 1].datetime
  };
}

function createSignal(candles, h4Candles, currentPrice, d1Candles) {
  const h1 = analyzeTrend(candles, 20, 50);
  const h4 = analyzeTrend(h4Candles, 8, 20);
  const d1 = Array.isArray(d1Candles) && d1Candles.length >= 50
    ? analyzeDailyTrend(d1Candles)
    : null;

  const volatilityShock = measureVolatilityShock(candles);
  const changeFromClosePercent = (price, reference) =>
    Number.isFinite(price) && Number.isFinite(reference) && reference > 0
      ? Number((((price - reference) / reference) * 100).toFixed(3))
      : null;
  const base = {
    priceChangeFromLastCompletedD1ClosePercent: changeFromClosePercent(currentPrice, d1?.price),
    priceChangeFromLastCompletedH1ClosePercent: changeFromClosePercent(currentPrice, h1.price),
    volatilityShock,
    executionStatus: "RESEARCH_ONLY_NOT_TRADE_READY",
    historicalWinProbability: "UNAVAILABLE",
    backtestStatus: "NOT_INDEPENDENTLY_VALIDATED",
    timeframe: "H1 + COMPLETED H4",
    dailyRole: "AUXILIARY_DIAGNOSTIC_ONLY_NOT_A_SIGNAL_FILTER",
    dailyTrend: d1?.trend || "UNAVAILABLE",
    dailyConfirmation: d1?.confirmation || "UNAVAILABLE",
    currentPrice,
    liveQuoteStatus: Number.isFinite(currentPrice)
      ? "OK"
      : "UNAVAILABLE",
    maxEntryDistancePercent: MAX_ENTRY_DISTANCE_PERCENT,
    h1Trend: h1.trend,
    h4Trend: h4.trend,
    trendDiagnostics: {
      basis: "EMA_FAST_SLOW_ORDER_AND_LAST_COMPLETED_CLOSE_BEYOND_BOTH",
      h1: { fastPeriod: 20, slowPeriod: 50, fast: h1.fast ?? null, slow: h1.slow ?? null, close: h1.price ?? null, emaTrend: h1.emaTrend || "UNAVAILABLE", confirmation: h1.confirmation || "WAIT", pricePosition: h1.pricePosition || "UNAVAILABLE", lastCompletedCandle: h1.lastCompletedCandle ?? null },
      h4: { fastPeriod: 8, slowPeriod: 20, fast: h4.fast ?? null, slow: h4.slow ?? null, close: h4.price ?? null, emaTrend: h4.emaTrend || "UNAVAILABLE", confirmation: h4.confirmation || "WAIT", pricePosition: h4.pricePosition || "UNAVAILABLE", lastCompletedCandle: h4.lastCompletedCandle ?? null },
      d1: d1 ? { fastPeriod: 20, slowPeriod: 50, fast: d1.fast ?? null, slow: d1.slow ?? null, close: d1.price ?? null, emaTrend: d1.emaTrend || "UNAVAILABLE", confirmation: d1.confirmation || "WAIT", pricePosition: d1.pricePosition || "UNAVAILABLE", lastCompletedCandle: d1.lastCompletedCandle ?? null } : null
    }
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

  if (volatilityShock.available && volatilityShock.blocking) {
    return {
      ...base,
      status: "WAIT",
      reason: "EXTREME_VOLATILITY_SHOCK",
      blockReasons: ["EXTREME_VOLATILITY_SHOCK"],
      h1Trend: h1.trend,
      h4Trend: h4.trend
    };
  }

  const entry = h1.price;
  const distance =
    Math.abs(currentPrice - entry) / Math.abs(entry) * 100;

  const entryFields = {
    entry: currentPrice,
    entryReference: "TWELVE_DATA_LAST_1MIN_CANDLE_CLOSE",
    signalReference: "LAST_COMPLETED_H1_CLOSE",
    entryDistancePercent: Number(distance.toFixed(4))
  };

  if (h1.trend === "WAIT" || h1.trend !== h4.trend) {
    return {
      ...base,
      ...entryFields,
      status: "WAIT",
      reason: "H1_H4_NOT_ALIGNED",
      blockReasons: ["H1_H4_NOT_ALIGNED"],
      h1Trend: h1.trend,
      h4Trend: h4.trend
    };
  }

  const histogram = calculateMACDHistogram(candles);
  const blockReasons = [];
  if (histogram === null || (h1.trend === "BUY" && histogram <= 0) || (h1.trend === "SELL" && histogram >= 0)) blockReasons.push("MACD_HISTOGRAM_NOT_CONFIRMED");
  if (distance > MAX_ENTRY_DISTANCE_PERCENT) blockReasons.push("ENTRY_TOO_FAR_FROM_PRICE");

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
      blockReasons,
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
      blockReasons,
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
    Math.abs(currentPrice) * 0.001
  );

  const reward = risk * TARGET_R;

  const sl = side === "BUY"
    ? currentPrice - risk
    : currentPrice + risk;

  const tp = side === "BUY"
    ? currentPrice + reward
    : currentPrice - reward;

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
      "Giriş, Twelve Data quote yanıtındaki son 1 dakikalık mumun close fiyatıdır; gerçek zamanlı tick veya işlem yapılabilir bid/ask değildir. Spread, kayma ve komisyon dahil değildir. Mesafe, son tamamlanmış H1 kapanışına göredir."
  };
}

async function getLatestQuote(key) {
  const session = getXmGoldMarketSession();
  if (!session.isOpen) {
    const error = new Error("XM_MARKET_CLOSED");
    error.code = "XM_MARKET_CLOSED";
    throw error;
  }
  const url = new URL("https://api.twelvedata.com/quote");
  url.searchParams.set("symbol", SYMBOL);
  url.searchParams.set("interval", "1min");
  url.searchParams.set("timezone", "UTC");

  const response = await fetch(url, {
    headers: { Authorization: `apikey ${key}` }
  });
  const body = await response.json();
  const price = Number(body.close);
  // `timestamp` is the interval candle's opening time, not the latest quote update.
  // Twelve Data defines last_quote_at as the last 1-minute candle timestamp; it is not an exchange tick timestamp.
  const quoteTimestamp = Number(body.last_quote_at);

  if (!response.ok || body.status === "error" ||
      !Number.isFinite(price) || price <= 0) {
    throw new Error(body.message || "QUOTE_DATA_UNAVAILABLE");
  }
  // A fresh last quote is not tradable when the provider says the market is closed.
  // Fail closed if this required market-state field is absent or not explicitly true.
  if (body.is_market_open !== true) {
    throw new Error("MARKET_CLOSED_OR_STATUS_UNVERIFIED");
  }
  if (!Number.isFinite(quoteTimestamp) || quoteTimestamp <= 0) {
    throw new Error("QUOTE_TIMESTAMP_UNAVAILABLE");
  }

  const ageMs = Date.now() - quoteTimestamp * 1000;
  if (ageMs < 0 || ageMs > MAX_QUOTE_AGE_MS) {
    throw new Error("QUOTE_STALE_OR_FUTURE");
  }

  return {
    status: "ok",
    price,
    timestamp: new Date(quoteTimestamp * 1000).toISOString(),
    ageSeconds: Math.floor(ageMs / 1000),
    freshness: "LAST_1MIN_CANDLE_TIMESTAMP_VERIFIED_WITHIN_180_SECONDS",
    timestampType: "LAST_1MIN_CANDLE",
    priceType: "ONE_MINUTE_CANDLE_CLOSE",
    source: "TWELVE_DATA_QUOTE_1MIN_CANDLE"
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

  const marketSession = getXmGoldMarketSession();
  const key = process.env.TWELVE_DATA_API_KEY;

  if (marketSession.isOpen && cachedPayload?.marketSession?.isOpen === true && cachedPayload && Date.now() - cachedAt < CACHE_TTL_MS) {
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

    // D1 is diagnostic only: derive completed UTC daily bars from the already fetched H1 data.
    // This saves one Twelve Data request per refresh and cannot alter the H1/H4 signal decision.
    const dailyCandles = aggregateDailyCandlesFromH1(candles);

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

    let quote;

    if (!marketSession.isOpen) {
      quote = {
        status: "error",
        price: null,
        freshness: "MARKET_CLOSED",
        errorCode: "XM_MARKET_CLOSED",
        message: "XM GOLD işlem saatleri dışında. AL/SAT sinyali engellendi."
      };
    } else {
      try {
        quote = await getLatestQuote(key);
      } catch (error) {
        quote = {
          status: "error",
          price: null,
          freshness: "UNVERIFIED",
          errorCode: error.code || error.message,
          message: error.message
        };
      }
    }

    const h1CandleFreshness = checkLatestCompletedH1Freshness(candles);
    const h4CandleFreshness = checkLatestCompletedH4Freshness(h4Candles);
    const signal = marketDataContinuity.continuous && h1CandleFreshness.fresh && h4CandleFreshness.fresh
      ? createSignal(candles, h4Candles, quote.status === "ok" ? quote.price : null, dailyCandles)
      : {
          ...createSignal(candles, h4Candles, null, dailyCandles),
          reason: !marketDataContinuity.continuous
            ? marketDataContinuity.reason
            : !h1CandleFreshness.fresh
              ? h1CandleFreshness.reason
              : h4CandleFreshness.reason,
          marketDataContinuity,
          h1CandleAgeSeconds: h1CandleFreshness.ageSeconds,
          h4CandleAgeSeconds: h4CandleFreshness.ageSeconds
        };

    if (signal.status === "WAIT" && quote.errorCode) {
      signal.reason = quote.errorCode;
    }

    const payload = {
      ok: true,
      engine: "QUANT PRO XAUUSD SIGNAL ENGINE V12",
      mode: "SIGNALS_ONLY",
      market: MARKET,
      symbol: SYMBOL,
      provider: "Twelve Data",
      timeframe: "H1 + COMPLETED H4",
      dailyRole: "AUXILIARY_DIAGNOSTIC_ONLY_NOT_A_SIGNAL_FILTER",
      candleCount: candles.length,
      completedD1Count: dailyCandles.length,
      lastCompletedD1: dailyCandles[dailyCandles.length - 1]?.datetime || null,
      completedH4Count: h4Candles.length,
      firstCandle: candles[0].datetime,
      lastCandle: candles[candles.length - 1].datetime,
      strategy: {
        d1EMA: "20/50_DIAGNOSTIC_ONLY",
        d1Role: "NON_BLOCKING_CONTEXT_ONLY",
        h1EMA: "20/50",
        h1Confirmation: "EMA20/50_DIRECTION_AND_COMPLETED_CLOSE_BEYOND_BOTH",
        h4EMA: "8/20",
        h4Confirmation: "EMA8/20_DIRECTION_AND_COMPLETED_CLOSE_BEYOND_BOTH",
        macd: "12/26/9",
        macdFilter: "HISTOGRAM DIRECTION",
        atr: 14,
        stopATR: STOP_ATR,
        targetR: TARGET_R,
        maxEntryDistancePercent: MAX_ENTRY_DISTANCE_PERCENT,
        adxFilter: false
      },
      quote,
      marketSession,
      marketDataContinuity,
      h1CandleFreshness,
      h4CandleFreshness,
      h1: analyzeTrend(candles, 20, 50),
      h4: analyzeTrend(h4Candles, 8, 20),
      d1: analyzeDailyTrend(dailyCandles),
      signal,
      executionStatus: "RESEARCH_ONLY_NOT_TRADE_READY",
      dailyCandleAlignment: "AGGREGATED_FROM_COMPLETED_H1_UTC_DAYS; DIAGNOSTIC_ONLY; XM_MT5_SERVER_DAY_ALIGNMENT_NOT_VERIFIED",
      warning:
        "Ana sinyal yalnızca H1 + tamamlanmış H4 ile üretilir; D1, tamamlanmış H1 mumlarından UTC gününe göre türetilen yardımcı tanılamadır ve sinyali engellemez. XM MT5 H4/D1 mum hizalaması doğrulanmamıştır. Fiyat zaman damgası en fazla 180 saniye eski olmalıdır. Bid/ask, gerçek spread, kayma, komisyon ve bağımsız ileri test doğrulanmamıştır.",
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
module.exports.__test = { parseTime, normalizeCandles, normalizeDailyCandles, aggregateDailyCandlesFromH1, checkLatestCompletedH1Freshness, checkRecentMarketDataContinuity, emaSeries, ema, aggregateH4, calculateMACDHistogram, calculateATR, analyzeTrend, analyzeDailyTrend, createSignal, getLatestQuote, getXmGoldMarketSession, checkLatestCompletedH4Freshness };
