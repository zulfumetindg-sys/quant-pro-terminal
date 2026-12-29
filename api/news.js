"use strict";

function decodeXml(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}
function tag(block, name) {
  const match = block.match(new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)<\\/" + name + ">", "i"));
  return match ? decodeXml(match[1]).trim() : "";
}
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=300");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "GET") return res.status(405).json({ ok: false, error: "METHOD_NOT_ALLOWED" });
  try {
    const url = "https://news.google.com/rss/search?q=" +
      encodeURIComponent('(XAUUSD OR "gold price" OR "gold market") when:1d') +
      "&hl=en-US&gl=US&ceid=US:en";
    const response = await fetch(url, { headers: { "User-Agent": "GoldTradingDesk/1.0" }, signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error("NEWS_PROVIDER_HTTP_" + response.status);
    const xml = await response.text();
    const cutoff = Date.now() - 24 * 3600000;
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].map(match => {
      const block = match[1];
      const title = tag(block, "title");
      const link = tag(block, "link");
      const pubDate = tag(block, "pubDate");
      const source = tag(block, "source");
      const timestamp = Date.parse(pubDate);
      return { title, link, publishedAt: Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null, source };
    }).filter(item => item.title && /^https?:\/\//i.test(item.link) && item.publishedAt && Date.parse(item.publishedAt) >= cutoff)
      .slice(0, 10);
    return res.status(200).json({
      ok: true,
      provider: "Google News RSS",
      windowHours: 24,
      checkedAt: new Date().toISOString(),
      items,
      note: "Haber başlıklarıdır; fiyat hareketinin nedeni oldukları otomatik olarak kanıtlanmış değildir. X gönderileri bu uç noktada yer almaz."
    });
  } catch (error) {
    return res.status(502).json({ ok: false, error: "NEWS_FEED_UNAVAILABLE", message: error.message });
  }
};
