"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  isActionableSignalPayload,
  buildSignalHistoryEntry,
  formatTelegramMessage
} = require("../lib/signal-events");

const now = Date.parse("2026-12-30T18:00:00.000Z");
const validSignal = {
  status: "BUY",
  signalId: "XAUUSD:BUY:1798650000000",
  signalCandleClosedAt: "2026-12-30T17:00:00.000Z",
  signalValidUntil: "2026-12-30T18:00:00.000Z",
  currentPrice: 3520,
  entry: 3510,
  sl: 3500,
  tp: 3530,
  riskReward: "1:2.0"
};
const validPayload = {
  ok: true,
  quote: { status: "ok", price: 3520, ageSeconds: 30 },
  signal: validSignal
};

test("only a fresh, matching and unexpired signal is actionable", () => {
  assert.deepEqual(isActionableSignalPayload(validPayload, now), { valid: true });
});
test("rejects stale quote and price mismatch", () => {
  assert.equal(isActionableSignalPayload({
    ...validPayload, quote: { ...validPayload.quote, ageSeconds: 181 }
  }, now).reason, "QUOTE_STALE_OR_INVALID");
  assert.equal(isActionableSignalPayload({
    ...validPayload, quote: { ...validPayload.quote, price: 3521 }
  }, now).reason, "QUOTE_SIGNAL_MISMATCH");
});
test("rejects invalid SL/TP direction", () => {
  assert.equal(isActionableSignalPayload({
    ...validPayload, signal: { ...validSignal, sl: 3525, tp: 3535 }
  }, now).reason, "INVALID_SL_TP_GEOMETRY");
});
test("history entry stores signal identity and levels", () => {
  const entry = buildSignalHistoryEntry(validSignal, now, "PENDING");
  assert.equal(entry.signalId, validSignal.signalId);
  assert.equal(entry.side, "BUY");
  assert.equal(entry.entry, 3510);
  assert.equal(entry.telegramStatus, "PENDING");
});
test("Telegram message contains levels and no-order warning", () => {
  const message = formatTelegramMessage(buildSignalHistoryEntry(validSignal, now));
  assert.match(message, /YENİ AL SİNYALİ/);
  assert.match(message, /Giriş: 3510/);
  assert.match(message, /Stop Loss: 3500/);
  assert.match(message, /Take Profit: 3530/);
  assert.match(message, /Emir göndermez/);
});
