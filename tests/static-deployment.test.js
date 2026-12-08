const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

test("Vercel root static entry mirrors the tested public app", () => {
  const rootHtml = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const publicHtml = fs.readFileSync(path.join(root, "public", "index.html"), "utf8");

  assert.equal(rootHtml, publicHtml, "root and Netlify public entry points must stay identical");
  assert.doesNotMatch(rootHtml, /<\/section>ion>/, "HTML must not contain the previous malformed closing tag");
  assert.doesNotMatch(rootHtml, /id="risk-panel"/, "the unused balance/risk panel must not return");

  const localAssets = [
    ...[...rootHtml.matchAll(/<(?:script|link)\b[^>]*(?:src|href)="([^"]+)"/g)]
      .map(match => match[1])
      .filter(value => !/^(?:https?:|data:|#)/i.test(value))
      .map(value => value.split("?")[0])
  ];
  for (const asset of localAssets) {
    assert.ok(fs.existsSync(path.join(root, asset)), "missing Vercel root asset: " + asset);
  }

  for (const id of [
    "refreshBtn", "signalNotificationBtn", "signalNotificationStatus",
    "goldSignal", "backtestBtn", "forwardTestBtn",
    "forwardArchiveExportBtn", "journalOpenBtn", "journalCloseBtn"
  ]) {
    assert.match(rootHtml, new RegExp('id="' + id + '"'), "missing app.js DOM target: " + id);
  }

  assert.ok(fs.existsSync(path.join(root, "signal-notification-policy.js")));
  assert.ok(fs.existsSync(path.join(root, "forward-archive.js")));
});
