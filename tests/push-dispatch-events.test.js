"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { __test } = require("../api/push-dispatch");

test("scheduled dispatcher invokes the signal event handler as POST", async () => {
  let captured = null;
  const result = await __test.readSignalEventsResult(async (req, res) => {
    captured = req;
    res.status(200).json({ ok: true, status: "RECORDED", signalId: "XAUUSD:BUY:1798650000000" });
  });
  assert.equal(captured.method, "POST");
  assert.deepEqual(captured.body, {});
  assert.equal(result.status, "RECORDED");
});

test("scheduled dispatcher rejects an unsuccessful signal event response", async () => {
  await assert.rejects(
    __test.readSignalEventsResult(async (_req, res) => {
      res.status(503).json({ ok: false, error: "STORAGE_UNAVAILABLE" });
    }),
    /SIGNAL_EVENT_DISPATCH_FAILED/
  );
});
