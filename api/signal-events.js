"use strict";

const {
  isActionableSignalPayload,
  buildSignalHistoryEntry,
  formatTelegramMessage
} = require("../lib/signal-events");

const HISTORY_KEY = "quant:signal:history:ids";
const HISTORY_LIMIT = 100;
const EVENT_TTL_SECONDS = 60 * 60 * 24 * 30;

function storageConfigured(env = process.env) {
  return !!env.KV_REST_API_URL && !!env.KV_REST_API_TOKEN;
}
function telegramConfigured(env = process.env) {
  return !!env.TELEGRAM_BOT_TOKEN && !!env.TELEGRAM_CHAT_ID;
}
async function redis(command) {
  const response = await fetch(process.env.KV_REST_API_URL, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.KV_REST_API_TOKEN,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(command)
  });
  const result = await response.json();
  if (!response.ok || result.error) throw new Error("SIGNAL_HISTORY_STORAGE_UNAVAILABLE");
  return result.result;
}
function eventKey(signalId) {
  return "quant:signal:event:" + encodeURIComponent(signalId);
}
async function readSignalEnginePayload(signalEngineHandler = require("./signal-engine")) {
  let statusCode = 200;
  let payload = null;
  const response = {
    setHeader() {},
    status(code) { statusCode = code; return this; },
    json(value) { payload = value; return this; }
  };
  await signalEngineHandler({ method: "GET" }, response);
  if (statusCode !== 200 || !payload || payload.ok !== true) {
    throw new Error("SIGNAL_SOURCE_UNAVAILABLE");
  }
  return payload;
}
async function sendTelegram(entry, env = process.env) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch("https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/sendMessage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        text: formatTelegramMessage(entry),
        disable_web_page_preview: true
      }),
      signal: controller.signal
    });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error("TELEGRAM_DELIVERY_FAILED");
    return true;
  } finally {
    clearTimeout(timeout);
  }
}
async function getHistory() {
  const ids = await redis(["LRANGE", HISTORY_KEY, "0", String(HISTORY_LIMIT - 1)]);
  if (!Array.isArray(ids) || !ids.length) return [];
  const records = await Promise.all(ids.map(async id => {
    const raw = await redis(["GET", eventKey(id)]);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (_) { return null; }
  }));
  return records.filter(Boolean);
}
async function storeAndNotify(signal) {
  const key = eventKey(signal.signalId);
  const existingRaw = await redis(["GET", key]);
  let entry;
  let isNew = false;
  if (existingRaw) {
    try { entry = JSON.parse(existingRaw); } catch (_) { entry = null; }
  }
  if (!entry) {
    entry = buildSignalHistoryEntry(signal, Date.now(),
      telegramConfigured() ? "PENDING" : "NOT_CONFIGURED");
    const created = await redis(["SET", key, JSON.stringify(entry), "NX", "EX", String(EVENT_TTL_SECONDS)]);
    if (created === "OK") {
      isNew = true;
      await redis(["LPUSH", HISTORY_KEY, signal.signalId]);
      await redis(["LTRIM", HISTORY_KEY, "0", String(HISTORY_LIMIT - 1)]);
      await redis(["EXPIRE", HISTORY_KEY, String(EVENT_TTL_SECONDS)]);
    } else {
      const latest = await redis(["GET", key]);
      if (latest) {
        try { entry = JSON.parse(latest); } catch (_) {}
      }
    }
  }

  if (!telegramConfigured()) {
    entry.telegramStatus = entry.telegramStatus === "SENT" ? "SENT" : "NOT_CONFIGURED";
  } else {
    const encodedId = encodeURIComponent(signal.signalId);
    const sentKey = "quant:telegram:sent:" + encodedId;
    const lockKey = "quant:telegram:lock:" + encodedId;
    const alreadySent = await redis(["GET", sentKey]);
    if (alreadySent) {
      entry.telegramStatus = "SENT";
    } else {
      const lock = await redis(["SET", lockKey, "1", "NX", "EX", "90"]);
      if (lock === "OK") {
        try {
          await sendTelegram(entry);
          await redis(["SET", sentKey, "1", "EX", String(EVENT_TTL_SECONDS)]);
          entry.telegramStatus = "SENT";
          entry.telegramSentAt = new Date().toISOString();
        } catch (_) {
          entry.telegramStatus = "FAILED";
        } finally {
          await redis(["DEL", lockKey]);
        }
      } else {
        entry.telegramStatus = "SENDING";
      }
    }
  }
  await redis(["SET", key, JSON.stringify(entry), "EX", String(EVENT_TTL_SECONDS)]);
  return { entry, isNew };
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "METHOD_NOT_ALLOWED" });
  }
  const hasStorage = storageConfigured();
  const hasTelegram = telegramConfigured();

  if (req.method === "GET") {
    if (!hasStorage) {
      return res.status(200).json({ ok: true, storageReady: false, telegramConfigured: hasTelegram, records: [] });
    }
    try {
      const records = await getHistory();
      return res.status(200).json({ ok: true, storageReady: true, telegramConfigured: hasTelegram, records });
    } catch (_) {
      return res.status(503).json({ ok: false, storageReady: false, error: "SIGNAL_HISTORY_UNAVAILABLE" });
    }
  }
  if (!hasStorage) {
    return res.status(503).json({ ok: false, error: "PERSISTENT_STORAGE_NOT_CONFIGURED" });
  }
  try {
    const payload = await readSignalEnginePayload();
    const validation = isActionableSignalPayload(payload);
    if (!validation.valid) {
      return res.status(200).json({
        ok: true, status: "NO_VALID_SIGNAL", reason: validation.reason,
        storageReady: true, telegramConfigured: hasTelegram
      });
    }
    const result = await storeAndNotify(payload.signal);
    return res.status(200).json({
      ok: true,
      status: result.isNew ? "RECORDED" : "ALREADY_RECORDED",
      signalId: result.entry.signalId,
      telegramStatus: result.entry.telegramStatus,
      storageReady: true,
      telegramConfigured: hasTelegram
    });
  } catch (_) {
    return res.status(503).json({
      ok: false, error: "SIGNAL_EVENT_PROCESSING_FAILED",
      storageReady: hasStorage, telegramConfigured: hasTelegram
    });
  }
};

module.exports.__test = { storageConfigured, telegramConfigured, readSignalEnginePayload, getHistory, storeAndNotify };
