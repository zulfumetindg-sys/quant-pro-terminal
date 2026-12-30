"use strict";

const { validateSignalIdentity } = require("../public/signal-notification-policy");

function isActionableSignalPayload(payload, now = Date.now()) {
  if (!payload || payload.ok !== true || !payload.signal || !payload.quote) {
    return { valid: false, reason: "SIGNAL_PAYLOAD_MISSING" };
  }
  const signal = payload.signal;
  const quote = payload.quote;
  if (quote.status !== "ok") return { valid: false, reason: "QUOTE_NOT_VERIFIED" };
  const ageSeconds = Number(quote.ageSeconds);
  const quotePrice = Number(quote.price);
  if (!Number.isFinite(ageSeconds) || ageSeconds < 0 || ageSeconds > 180 ||
      !Number.isFinite(quotePrice) || quotePrice <= 0) {
    return { valid: false, reason: "QUOTE_STALE_OR_INVALID" };
  }
  const identity = validateSignalIdentity(signal, now);
  if (!identity.valid) return identity;
  const values = [signal.currentPrice, signal.entry, signal.sl, signal.tp].map(Number);
  if (!values.every(value => Number.isFinite(value) && value > 0)) {
    return { valid: false, reason: "INVALID_SIGNAL_PRICES" };
  }
  const [currentPrice, entry, sl, tp] = values;
  const tolerance = Math.max(0.000001, quotePrice * 0.000000001);
  if (Math.abs(currentPrice - quotePrice) > tolerance) {
    return { valid: false, reason: "QUOTE_SIGNAL_MISMATCH" };
  }
  const geometryValid = signal.status === "BUY"
    ? sl < entry && tp > entry
    : sl > entry && tp < entry;
  if (!geometryValid) return { valid: false, reason: "INVALID_SL_TP_GEOMETRY" };
  return { valid: true };
}

function buildSignalHistoryEntry(signal, now = Date.now(), telegramStatus = "PENDING") {
  return {
    signalId: signal.signalId,
    market: "XAUUSD",
    side: signal.status,
    createdAt: new Date(now).toISOString(),
    signalCandleClosedAt: signal.signalCandleClosedAt || null,
    signalValidUntil: signal.signalValidUntil || null,
    currentPrice: Number(signal.currentPrice),
    entry: Number(signal.entry),
    sl: Number(signal.sl),
    tp: Number(signal.tp),
    riskReward: signal.riskReward || "—",
    telegramStatus
  };
}

function formatTelegramMessage(entry) {
  const side = entry.side === "BUY" ? "AL" : "SAT";
  const signalTime = entry.signalCandleClosedAt || entry.createdAt;
  let formattedTime = signalTime;
  const parsed = new Date(signalTime);
  if (Number.isFinite(parsed.getTime())) {
    formattedTime = parsed.toLocaleString("tr-TR", { timeZone: "Europe/Berlin" });
  }
  let validUntil = entry.signalValidUntil || "—";
  const expiry = new Date(validUntil);
  if (Number.isFinite(expiry.getTime())) {
    validUntil = expiry.toLocaleString("tr-TR", { timeZone: "Europe/Berlin" });
  }
  return [
    "🚨 QUANT PRO · XAUUSD",
    "YENİ " + side + " SİNYALİ",
    "Zaman (Almanya): " + formattedTime,
    "Güncel fiyat: " + entry.currentPrice,
    "Giriş: " + entry.entry,
    "Stop Loss: " + entry.sl,
    "Take Profit: " + entry.tp,
    "Risk/Getiri: " + entry.riskReward,
    "Geçerlilik sonu: " + validUntil,
    "Sinyal kimliği: " + entry.signalId,
    "",
    "Uyarı: Araştırma amaçlı sinyaldir. Emir göndermez. İşlem öncesi MT5 fiyatını ve maliyetleri doğrula."
  ].join("\n");
}

module.exports = { isActionableSignalPayload, buildSignalHistoryEntry, formatTelegramMessage };
