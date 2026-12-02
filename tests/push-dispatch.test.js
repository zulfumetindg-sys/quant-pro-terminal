const test = require("node:test");
const assert = require("node:assert/strict");
const { readSignalEnginePayload } = require("../api/push-dispatch").__test;

test("push dispatcher reads the Gold Momentum engine in-process", async () => {
  const handler = async (req, res) => {
    assert.equal(req.method, "GET");
    assert.deepEqual(req.query, { format: "json" });
    res.status(200).json({ ok: true, signal: {
      signal: "BUY",
      candleUtc: "2026-12-02 13:15:00",
      price: 3648.5,
      sl: 3636,
      tp: 3668.5
    }});
  };
  const result = await readSignalEnginePayload(handler);
  assert.equal(result.signal.status, "BUY");
  assert.equal(result.signal.timeframe, "M15 + H1");
  assert.equal(result.signal.entry, 3648.5);
  assert.equal(result.signal.sl, 3636);
  assert.equal(result.signal.tp, 3668.5);
  assert.equal(result.signal.signalId, "XAUUSD:BUY:" + Date.parse("2026-12-02T13:30:00.000Z"));
});

test("non-signal Gold Momentum result becomes WAIT", async () => {
  const handler = async (_req, res) => {
    res.status(200).json({ ok: true, signal: { signal: "NONE", reason: "LOW_VOLATILITY" } });
  };
  assert.deepEqual(await readSignalEnginePayload(handler), { signal: { status: "WAIT" } });
});

test("push dispatcher rejects a failed Gold Momentum response", async () => {
  const handler = async (_req, res) => {
    res.status(502).json({ ok: false, error: "PROVIDER_UNAVAILABLE" });
  };
  await assert.rejects(() => readSignalEnginePayload(handler), /GOLD_MOMENTUM_SOURCE_UNAVAILABLE/);
});

test("push dispatcher rejects payloads without a signal", async () => {
  const handler = async (_req, res) => { res.status(200).json({ ok: true }); };
  await assert.rejects(() => readSignalEnginePayload(handler), /GOLD_MOMENTUM_SOURCE_UNAVAILABLE/);
});
