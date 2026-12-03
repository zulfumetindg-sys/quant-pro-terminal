let latestSignal = null;
let lastSignalRequestAt = 0;
const MIN_REFRESH_MS = 60000;

const $ = id => document.getElementById(id);
const esc = value => String(value == null ? "" : value).replace(/[&<>"']/g, ch => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[ch]));
const fmt = value => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value))
  ? Number(value).toFixed(2) : "—";

function setNotice(title, message, type = "") {
  const notice = $("connectionNotice");
  notice.className = "notice " + type;
  $("connectionTitle").textContent = title;
  $("connectionText").textContent = message;
}

function updateStats(signal, dataOnline) {
  const active = signal && (signal.status === "BUY" || signal.status === "SELL");
  $("activeCount").textContent = active ? "1" : "0";
  $("activeDetail").textContent = active ? "Altın için sinyal var" : "Şu an AL / SAT sinyali yok";
  $("dataStatus").textContent = dataOnline ? "DOĞRULANDI" : "DOĞRULANMADI";
  $("dataDetail").textContent = dataOnline ? "Son tamamlanmış M15 mumu güncel" : "M15 verisinin güncelliği doğrulanamadı";
}

function renderSignal(signal) {
  const box = $("goldSignal");
  if (!signal) {
    box.innerHTML = '<p class="signal-error">Altın verisi henüz alınamadı.</p>';
    return;
  }
  const side = signal.status || "NONE";
  const label = side === "BUY" ? "AL (BUY)" : side === "SELL" ? "SAT (SELL)" : "İŞLEM YOK";
  const trend = signal.h1Trend === "BULLISH" ? "YUKARI" : signal.h1Trend === "BEARISH" ? "AŞAĞI" : "NÖTR";
  const levels = side === "BUY" || side === "SELL";
  const distanceText = "Canlı tick/alış-satış fiyatı alınmadı; girişe mesafe hesaplanmadı.";
  let html = '<div class="signal-top"><span class="signal-side ' +
    (side === "BUY" ? "buy" : side === "SELL" ? "sell" : "wait") +
    '">' + label + '</span><span class="signal-muted">XAUUSD · M15 + H1</span></div>';
  html += '<div class="signal-grid">' +
    '<div><small>Son tamamlanmış M15 kapanışı</small><b>' + fmt(signal.price) + '</b></div>' +
    '<div><small>Sinyal giriş referansı</small><b>' + (levels ? fmt(signal.price) : "—") + '</b></div>' +
    '<div><small>Stop loss</small><b>' + fmt(levels ? signal.sl : null) + '</b></div>' +
    '<div><small>Take profit</small><b>' + fmt(levels ? signal.tp : null) + '</b></div>' +
    '<div><small>Risk / getiri</small><b>' + (levels ? '1:1.6' : '—') + '</b></div>' +
    '<div><small>Güncel fiyata giriş mesafesi</small><b>ÖLÇÜLMEDİ</b></div>' +
    '<div><small>Geçmiş kazanma oranı</small><b>' + esc(signal.historicalWinProbability || "UNAVAILABLE") + '</b></div>' +
    '<div><small>H1 ana yönü</small><b>' + trend + '</b></div>' +
    '<div><small>M15 ATR / eşik</small><b>' + fmt(signal.atr) + ' / ' + fmt(signal.volThreshold) + '</b></div>' +
    '<div><small>EMA21 uzama</small><b>' + (signal.ema21DistanceAtr == null ? "—" : esc(signal.ema21DistanceAtr) + "x ATR") + '</b></div>' +
    '<div><small>RSI 14</small><b>' + fmt(signal.rsi) + '</b></div>' +
    '<div><small>AL / SAT puanı</small><b>' + fmt(signal.bullishScore) + ' / ' + fmt(signal.bearishScore) + '</b></div>' +
    '</div>' +
    '<p class="signal-muted">' + distanceText + '</p>' +
    '<p class="signal-muted">' + esc(signal.reason || "Sinyal koşulları kontrol edildi.") + '</p>' +
    '<p class="risk-note">Strateji: EMA 9/21 · H1 EMA 21/50 + MACD · RSI 14 · ATR 14 · SL 1,8 ATR · TP 1,6R · aynı yönde 3 M15 mum bekleme. Emir gönderilmez.</p>' +
    '<p class="risk-note">Kazanma olasılığı ancak yeterli ve aynı stratejiyle doğrulanmış geçmiş test bulunduğunda gösterilir. M15 kapanış fiyatı gerçek XM alış/satış fiyatı değildir.</p>';
  box.innerHTML = html;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 30000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (error && error.name === "AbortError") {
      throw new Error("İstek zaman aşımına uğradı (" + Math.round(timeoutMs / 1000) + " sn). API yanıt vermedi.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}


const SIGNAL_NOTIFICATION_KEY = "quantProLastNotifiedSignalV1";
let backgroundPushEnabled = false;
function setSignalNotificationStatus(message, bad = false) {
  const status = $("signalNotificationStatus");
  if (!status) return;
  status.textContent = message;
  status.className = "journal-status" + (bad ? " bad" : " ok");
}
function decodeVapidKey(value) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from(raw, char => char.charCodeAt(0));
}
async function enableSignalNotifications() {
  if (!("Notification" in window)) {
    setSignalNotificationStatus("Bu tarayıcı bildirimleri desteklemiyor.", true);
    return;
  }
  if (!("serviceWorker" in navigator)) {
    setSignalNotificationStatus("Bildirim için servis çalışanı desteklenmiyor. Android Chrome üzerinden tekrar dene.", true);
    return;
  }
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      setSignalNotificationStatus(permission === "denied"
        ? "Bildirim izni reddedildi. Telefonun site izinlerinden açabilirsin."
        : "Bildirim izni verilmedi.", true);
      return;
    }
    const registration = await navigator.serviceWorker.ready;
    if (latestSignal && (latestSignal.status === "BUY" || latestSignal.status === "SELL") && latestSignal.signalId) {
      localStorage.setItem(SIGNAL_NOTIFICATION_KEY, latestSignal.signalId);
    }

    let config = null;
    try {
      const response = await fetchWithTimeout("/api/push-config", { cache: "no-store" }, 10000);
      config = await response.json();
    } catch (_) {}

    if (config && config.ok && config.enabled && config.publicKey && registration.pushManager) {
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeVapidKey(config.publicKey)
        });
      }
      const saved = await fetchWithTimeout("/api/push-subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription)
      }, 15000);
      const result = await saved.json();
      if (!saved.ok || !result.ok) throw new Error(result.error || "PUSH_SUBSCRIPTION_SAVE_FAILED");
      backgroundPushEnabled = true;
      $("signalNotificationBtn").textContent = "Arka plan bildirimleri açık";
      setSignalNotificationStatus("Arka plan Web Push aboneliği kaydedildi. Sunucu yeni ve geçerli sinyalleri yaklaşık 5 dakikada bir kontrol eder; teslimat garantili değildir. Bildirim geldiğinde fiyatı yeniden doğrula.");
      return;
    }

    backgroundPushEnabled = false;
    $("signalNotificationBtn").textContent = "Bildirimler açık";
    setSignalNotificationStatus("Tarayıcı bildirimi açık. Arka plan Web Push sunucu ayarları henüz tamamlanmadığı için bildirim yalnızca uygulama açıkken ve veriyi yenilediğinde çalışır.");
  } catch (error) {
    setSignalNotificationStatus("Bildirim kurulamadı: " + error.message, true);
  }
}
async function notifyNewSignal(signal) {
  if (!signal || backgroundPushEnabled || !("Notification" in window) || Notification.permission !== "granted" ||
      !("serviceWorker" in navigator) || !window.QuantSignalNotifications) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    // Do not infer server-side delivery from a local browser subscription alone.
    // If background configuration is unavailable, retain foreground alerts.
    const previousId = localStorage.getItem(SIGNAL_NOTIFICATION_KEY);
    const decision = window.QuantSignalNotifications.evaluate(signal, previousId, Date.now());
    if (!decision.notify) {
      if (decision.nextId) localStorage.setItem(SIGNAL_NOTIFICATION_KEY, decision.nextId);
      return;
    }
    const sideLabel = signal.status === "BUY" ? "AL" : "SAT";
    await registration.showNotification("QUANT PRO · XAUUSD " + sideLabel, {
      body: "Yeni M15 + H1 sinyali. Giriş: " + (signal.entry ?? "—") +
        " · SL: " + (signal.sl ?? "—") + " · TP: " + (signal.tp ?? "—"),
      tag: "quant-pro-" + signal.signalId,
      renotify: false,
      data: { url: "./" }
    });
    localStorage.setItem(SIGNAL_NOTIFICATION_KEY, decision.nextId);
    setSignalNotificationStatus("Yeni " + sideLabel + " sinyali için bildirim gönderildi. Fiyat ve koşulları panelden yeniden doğrula.");
  } catch (error) {
    setSignalNotificationStatus("Sinyal bildirimi gönderilemedi: " + error.message, true);
  }
}

async function loadSignal(force = false) {
  const now = Date.now();
  const remaining = MIN_REFRESH_MS - (now - lastSignalRequestAt);
  if (!force && lastSignalRequestAt && remaining > 0) {
    setNotice("API kotası koruma modu", "Yeni veri isteği için " + Math.ceil(remaining / 1000) + " saniye bekle.", "ok");
    return;
  }
  const button = $("refreshBtn");
  button.disabled = true;
  button.textContent = "Altın verisi alınıyor…";
  lastSignalRequestAt = now;
  try {
    const response = await fetchWithTimeout("/api/gold-momentum?format=json", {cache:"no-store"}, 30000);
    const payload = await response.json();
    if (!response.ok || !payload.ok || !payload.signal) {
      throw new Error(payload.message || payload.error || "Gold Momentum verisi alınamadı.");
    }
    const s = payload.signal;
    const candleStart = Date.parse(String(s.candleUtc || "").replace(" ","T") + "Z");
    const candleClose = candleStart + 15 * 60 * 1000;
    const ageMs = Date.now() - candleClose;
    const fresh = Number.isFinite(candleClose) && ageMs >= -60000 && ageMs <= 45 * 60 * 1000;
    latestSignal = {
      ...s,
      status: s.signal,
      currentPrice: s.price,
      entry: s.signal === "NONE" ? null : s.price,
      signalId: s.signal === "NONE" || !Number.isFinite(candleClose) ? null : "XAUUSD:" + s.signal + ":" + candleClose,
      signalCandleClosedAt: Number.isFinite(candleClose) ? new Date(candleClose).toISOString() : null,
      signalValidUntil: Number.isFinite(candleClose) ? new Date(candleClose + 60 * 60 * 1000).toISOString() : null,
      dataFresh: fresh
    };
    if (!fresh && latestSignal.status !== "NONE") {
      latestSignal.status = "NONE";
      latestSignal.reason = "Son tamamlanmış M15 mumu güncel değil; eski veriden AL/SAT gösterilmiyor.";
    }
    notifyNewSignal(latestSignal);
    renderSignal(latestSignal);
    renderManualJournal();
    updateStats(latestSignal, fresh);
    $("signalMeta").textContent =
      "Motor: " + payload.engine + " · Kaynak: " + payload.provider +
      " · Son M15: " + (s.candleUtc || "—") + " UTC" +
      " · Mum: " + (s.candleCount ?? "—") + " M15 / " + (s.h1CandleCount ?? "—") + " H1" +
      " · Geçmiş: " + (payload.historyPersistence || "—");
    if (fresh) {
      setNotice("M15 + H1 verisi alındı", "Twelve Data'dan tamamlanmış mumlar işlendi. Fiyat son M15 kapanışıdır; canlı tick/bid/ask değildir.", "ok");
    } else {
      setNotice("Veri güncelliği doğrulanamadı", "Son tamamlanmış M15 mumu 45 dakikadan eski. Güvenlik için AL/SAT gösterilmiyor.", "bad");
    }
  } catch (error) {
    updateStats(null, false);
    $("goldSignal").innerHTML = '<p class="signal-error">' + esc(error.message) + '</p>';
    $("signalMeta").textContent = "Gold Momentum verisi alınamadı.";
    setNotice("Veri sağlayıcı yanıt vermedi", error.message + " API kotası açılana kadar tekrar tekrar yenileme yapma.", "bad");
  } finally {
    button.disabled = false;
    button.textContent = "Altın verisini yenile";
  }
}

function loadFreeAnalysis() {
  const output = $("aiAnalysisResults");
  if (!latestSignal) {
    output.textContent = "Önce XAUUSD teknik verisinin yüklenmesini bekle.";
    return;
  }
  const s = latestSignal;
  const lines = [
    "GOLD MOMENTUM · KURAL TABANLI AÇIKLAMA",
    "Karar: " + (s.status === "BUY" ? "AL" : s.status === "SELL" ? "SAT" : "İŞLEM YOK"),
    "Zaman dilimi: M15 sinyal + H1 yön filtresi.",
    "H1 trend: " + (s.h1Trend || "—") + ".",
    "RSI 14: " + fmt(s.rsi) + " · ATR 14: " + fmt(s.atr) + " · ATR eşiği: " + fmt(s.volThreshold) + ".",
    "AL puanı: " + fmt(s.bullishScore) + " · SAT puanı: " + fmt(s.bearishScore) + ".",
    "EMA21 uzama: " + (s.ema21DistanceAtr == null ? "—" : s.ema21DistanceAtr + "x ATR") + ".",
    "Gerekçe: " + (s.reason || "—"),
    "SL: 1,8 ATR · TP: 1,6R · aynı yönde bekleme: 3 M15 mumu.",
    "Geçmiş kazanma oranı: " + (s.historicalWinProbability || "UNAVAILABLE") + ".",
    "Bu açıklama sinyal motorunun kararını değiştirmez ve yapay zekâ tahmini değildir."
  ];
  output.textContent = lines.join("\n");
}

let lastBacktestRequestAt = 0;
const MIN_BACKTEST_REQUEST_MS = 5 * 60 * 1000;
function allowBacktestRequest(output) {
  const now = Date.now();
  const remaining = MIN_BACKTEST_REQUEST_MS - (now - lastBacktestRequestAt);
  if (lastBacktestRequestAt && remaining > 0) {
    output.textContent = "API kotası koruma modu: yeni tarihsel/ileri test isteği için " +
      Math.ceil(remaining / 60000) + " dakika bekle. Bu testler 5.000 mumluk ek veri isteği yapar.";
    return false;
  }
  lastBacktestRequestAt = now;
  return true;
}

async function loadBacktest() {
  const button = $("backtestBtn");
  const output = $("backtestResults");
  if (!allowBacktestRequest(output)) return;
  button.disabled = true;
  button.textContent = "Geçmiş test çalışıyor…";
  output.textContent = "Gemini dosyasındaki aynı M15 + H1 kuralları gerçek geçmiş mumlarda test ediliyor…";
  try {
    const response = await fetchWithTimeout("/api/gold-momentum?format=backtest", {cache:"no-store"}, 60000);
    const p = await response.json();
    if (!response.ok || !p.ok) throw new Error(p.message || p.error || "Geçmiş test başarısız.");
    const pct = x => x == null ? "—" : Number(x).toFixed(1) + "%";
    const pf = p.profitFactor === "Infinity" ? "∞" : p.profitFactor == null ? "—" : Number(p.profitFactor).toFixed(2);
    output.innerHTML =
      '<div class="backtest-row"><b>7 günlük test · ' + esc(p.windowStart.slice(0,16).replace("T"," ")) + ' – ' + esc(p.windowEnd.slice(0,16).replace("T"," ")) + ' UTC</b>' +
      '<span>Motor: ' + esc(p.engine) + ' · Veri: ' + esc(p.dataSource) + ' · Mum: ' + esc(p.bars.m15) + ' M15 / ' + esc(p.bars.h1) + ' H1</span>' +
      '<span>Kapanan: ' + esc(p.closedTrades) + ' · Açık: ' + esc(p.openTrades) + ' · TP: ' + esc(p.wins) + ' · SL: ' + esc(p.losses) + '</span>' +
      '<span>Kazanma oranı: ' + pct(p.winRate) + ' · Net sonuç: ' + esc(p.netR) + 'R · Profit factor: ' + pf + '</span>' +
      '<span>Maksimum düşüş: ' + esc(p.maxDrawdownR) + 'R</span>' +
      '<span>AL: ' + esc(p.buy.trades) + ' işlem / ' + pct(p.buy.winRate) + ' · SAT: ' + esc(p.sell.trades) + ' işlem / ' + pct(p.sell.winRate) + '</span>' +
      '<span>Kurallar: SL 1,8 ATR · TP 1,6R · aynı mumda SL ve TP birlikteyse SL önce sayılır.</span>' +
      '<span>Spread ve kayma dahil değildir. Az işlemli sonuçlar güvenilir kazanma olasılığı sayılmaz.</span></div>';
  } catch (error) {
    output.textContent = "Geçmiş test alınamadı: " + error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Tarihsel geri testi çalıştır";
  }
}

async function loadStrategyComparison() {
  const button = $("strategyCompareBtn");
  const output = $("strategyCompareResults");
  if (!allowBacktestRequest(output)) return;
  button.disabled = true;
  button.textContent = "Üç strateji karşılaştırılıyor…";
  output.textContent = "Aynı XAUUSD M15/H1 mumları üzerinde üç ayrı motor test ediliyor. Mevcut sinyal motoru değiştirilmez.";
  try {
    const days = Number($("strategyCompareDays")?.value || 7);
    const response = await fetchWithTimeout("/api/gold-momentum?format=compare&days=" + days, {cache:"no-store"}, 120000);
    const p = await response.json();
    if (!response.ok || !p.ok || !p.strategies) throw new Error(p.message || p.error || "Karşılaştırma başarısız.");
    const pct = x => x == null ? "—" : Number(x).toFixed(1) + "%";
    const pf = x => x === "Infinity" ? "∞" : x == null ? "—" : Number(x).toFixed(2);
    const rows = Object.entries(p.strategies).map(([key, s]) =>
      '<tr><td><b>' + esc(key + " · " + s.name) + '</b></td><td>' + esc(s.closed) +
      ' <small>(açık ' + esc(s.open) + ')</small></td><td>' + esc(s.tp) + ' / ' + esc(s.sl) +
      '</td><td>' + pct(s.winRate) + '</td><td>' + esc(s.netR) + 'R</td><td>' + pf(s.profitFactor) +
      '</td><td>' + esc(s.maxDrawdownR) + 'R</td></tr>'
    ).join("");
    output.innerHTML =
      '<div class="backtest-row"><b>Üçlü karşılaştırma · ' +
      esc(p.windowStart.slice(0,16).replace("T"," ")) + ' – ' +
      esc(p.windowEnd.slice(0,16).replace("T"," ")) + ' UTC</b>' +
      '<span>Veri: ' + esc(p.dataSource) + ' · XAUUSD · ' + esc(p.bars.m15) +
      ' M15 / ' + esc(p.bars.h1) + ' H1 mumu</span>' +
      '<div style="overflow-x:auto"><table><thead><tr><th>Strateji</th><th>Kapanan</th><th>TP / SL</th><th>Kazanma</th><th>Net</th><th>PF</th><th>Maks. DD</th></tr></thead><tbody>' +
      rows + '</tbody></table></div>' +
      '<span>A: mevcut GOLD MOMENTUM V2 (değiştirilmedi). B: H1 yönü + M15 trend devamı. C: H1 yönü + M15 kırılım/geri test.</span>' +
      '<span>Üçünde de SL 1,8 ATR · TP 1,6R · aynı yönde 3 M15 mum bekleme · aynı mumda SL/TP birlikteyse SL önce.</span>' +
      '<span>Spread/kayma dahil değil. Bu 7 günlük kısa örneklem kârlılık kanıtı değildir; açık işlemler kazanma oranına ve net R hesabına katılmaz.</span></div>';
  } catch (error) {
    output.textContent = "Strateji karşılaştırması alınamadı: " + error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Üç stratejiyi ayrı karşılaştır";
  }
}

async function loadForwardTest() {
  const output = $("forwardTestResults");
  if (output) output.textContent = "Eski H1 + H4 ileri test motoru bu sürümde devre dışı. Yanlış strateji verisi göstermemek için yalnızca M15 + H1 Gold Momentum geri testi kullanılıyor.";
}

const JOURNAL_STORAGE_KEY = "quantProManualJournalV1";
let journalState = { trades: [], activeTradeId: "" };
try {
  const saved = JSON.parse(localStorage.getItem(JOURNAL_STORAGE_KEY) || "null");
  if (saved && Array.isArray(saved.trades) && typeof saved.activeTradeId === "string") journalState = saved;
} catch (_) {}
function saveJournal() {
  try {
    localStorage.setItem(JOURNAL_STORAGE_KEY, JSON.stringify(journalState));
    $("journalStatus").textContent = "Bu cihazın tarayıcısına kaydedildi · " + journalState.trades.length + " kayıt.";
    $("journalStatus").className = "journal-status ok";
  } catch (_) {
    $("journalStatus").textContent = "Tarayıcı kaydı başarısız. Depolama alanını kontrol et.";
    $("journalStatus").className = "journal-status bad";
  }
}
function renderManualJournal() {
  const active = journalState.trades.find(x => x.tradeId === journalState.activeTradeId && x.status === "OPEN");
  $("journalOpenBtn").disabled = !!active;
  $("journalCloseBtn").disabled = !active;
  $("journalActive").innerHTML = active
    ? '<h3>Açık manuel işlem</h3><div class="journal-row"><b>' + esc(active.side) + ' · XAUUSD</b><span>Giriş: ' + fmt(active.fillPrice) + '</span><span>SL: ' + fmt(active.stopLoss) + '</span><span>TP: ' + fmt(active.takeProfit) + '</span><span>Açılış: ' + esc(active.openedAt) + '</span></div>'
    : '<h3>Açık manuel işlem yok</h3><p>Gerçek MT5 işlemini elle kaydedebilirsin.</p>';
  const history = [...journalState.trades].reverse();
  $("journalHistory").innerHTML = '<h3>İşlem geçmişi (' + history.length + ')</h3>' +
    (history.length ? history.slice(0, 50).map(t =>
      '<div class="journal-row"><b>' + esc(t.side) + ' · ' + esc(t.status) + '</b>' +
      '<span>Giriş: ' + fmt(t.fillPrice) + '</span><span>SL: ' + fmt(t.stopLoss) + '</span>' +
      '<span>TP: ' + fmt(t.takeProfit) + '</span><span>Çıkış: ' + (t.exitPrice == null ? "—" : fmt(t.exitPrice)) + '</span>' +
      '<span>Sonuç: ' + (t.realizedR == null ? "Açık" : esc(t.realizedR) + "R") + '</span></div>'
    ).join("") : '<p>Henüz kayıt yok.</p>');
}
function recordManualOpen() {
  if (journalState.activeTradeId) return;
  const side = $("journalSide").value;
  const fillPrice = Number($("journalFillPrice").value);
  const stopLoss = Number($("journalStopLoss").value);
  const takeProfit = Number($("journalTakeProfit").value);
  if (![fillPrice, stopLoss, takeProfit].every(Number.isFinite) || [fillPrice, stopLoss, takeProfit].some(x => x <= 0)) {
    $("journalStatus").textContent = "Giriş, SL ve TP fiyatlarını doğru gir.";
    $("journalStatus").className = "journal-status bad"; return;
  }
  const geometry = side === "BUY" ? stopLoss < fillPrice && takeProfit > fillPrice : stopLoss > fillPrice && takeProfit < fillPrice;
  const rr = Math.abs(takeProfit - fillPrice) / Math.abs(fillPrice - stopLoss);
  if (!geometry || !Number.isFinite(rr) || rr < 1.6) {
    $("journalStatus").textContent = "Fiyat yönü hatalı veya brüt R:R 1:1,6 altında. Kayıt yapılmadı.";
    $("journalStatus").className = "journal-status bad"; return;
  }
  const trade = {
    tradeId: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)),
    symbol: "XAUUSD", side, fillPrice, stopLoss, takeProfit, plannedRR: +rr.toFixed(3),
    openedAt: new Date().toISOString(), status: "OPEN", costs: "NOT_INCLUDED"
  };
  journalState.trades.push(trade);
  journalState.activeTradeId = trade.tradeId;
  $("journalFillPrice").value = $("journalStopLoss").value = $("journalTakeProfit").value = "";
  saveJournal(); renderManualJournal();
}
function recordManualClose() {
  const trade = journalState.trades.find(x => x.tradeId === journalState.activeTradeId && x.status === "OPEN");
  const exitPrice = Number($("journalExitPrice").value);
  if (!trade || !Number.isFinite(exitPrice) || exitPrice <= 0) {
    $("journalStatus").textContent = "Açık işlem ve geçerli çıkış fiyatı gerekli.";
    $("journalStatus").className = "journal-status bad"; return;
  }
  const risk = Math.abs(trade.fillPrice - trade.stopLoss);
  const pnl = trade.side === "BUY" ? exitPrice - trade.fillPrice : trade.fillPrice - exitPrice;
  trade.exitPrice = exitPrice;
  trade.closedAt = new Date().toISOString();
  trade.realizedR = risk > 0 ? +(pnl / risk).toFixed(4) : null;
  trade.status = "CLOSED";
  journalState.activeTradeId = "";
  $("journalExitPrice").value = "";
  saveJournal(); renderManualJournal();
}
function exportJournal() {
  const blob = new Blob([JSON.stringify(journalState, null, 2)], {type:"application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = "quant-pro-islem-gunlugu.json"; a.click();
  URL.revokeObjectURL(url);
}
function importJournal(event) {
  const file = event.target.files && event.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result));
      if (!data || !Array.isArray(data.trades) || typeof data.activeTradeId !== "string" ||
          data.trades.length > 500 || (data.activeTradeId && !data.trades.some(t => t.tradeId === data.activeTradeId && t.status === "OPEN"))) throw new Error();
      journalState = data; saveJournal(); renderManualJournal();
    } catch (_) {
      $("journalStatus").textContent = "Yedek dosyası geçersiz; mevcut kayıtlar korunuyor.";
      $("journalStatus").className = "journal-status bad";
    }
    event.target.value = "";
  };
  reader.readAsText(file);
}
$("journalOpenBtn").addEventListener("click", recordManualOpen);
$("journalCloseBtn").addEventListener("click", recordManualClose);
$("journalExportBtn").addEventListener("click", exportJournal);
$("journalImportFile").addEventListener("change", importJournal);
renderManualJournal();
$("journalStatus").textContent = "Veritabanı gerekmiyor · kayıtlar bu cihazın tarayıcısında tutulur.";

$("refreshBtn").addEventListener("click", () => loadSignal());
$("signalNotificationBtn").addEventListener("click", enableSignalNotifications);
$("backtestBtn").addEventListener("click", loadBacktest);
$("strategyCompareBtn").addEventListener("click", loadStrategyComparison);
function exportForwardArchive() {
  const data = window.QuantForwardArchive && window.QuantForwardArchive.exportBackup(window.localStorage);
  if (!data) { $("forwardArchiveStatus").textContent = "Henüz ileri test arşivi yok."; return; }
  const blob = new Blob([data], {type:"application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = "quant-pro-ileri-test-yedegi.json"; a.click();
  URL.revokeObjectURL(url);
  $("forwardArchiveStatus").textContent = "İleri test arşivi yedeği indirildi.";
}
function importForwardArchive(event) {
  const file = event.target.files && event.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const result = window.QuantForwardArchive
      ? window.QuantForwardArchive.restoreBackup(String(reader.result), window.localStorage)
      : { ok: false, error: "ARCHIVE_HELPER_UNAVAILABLE" };
    $("forwardArchiveStatus").textContent = result.ok
      ? "Yedek birleştirildi · yeni kayıt: " + result.added + " · toplam: " + result.recordCount + " · çakışma: " + result.conflictCount
      : "Yedek yüklenemedi: " + result.error + " · mevcut arşiv korundu.";
    event.target.value = "";
  };
  reader.readAsText(file);
}
$("forwardArchiveExportBtn").addEventListener("click", exportForwardArchive);
$("forwardArchiveImportFile").addEventListener("change", importForwardArchive);
$("forwardTestBtn").addEventListener("click", loadForwardTest);
$("aiAnalyzeBtn").addEventListener("click", loadFreeAnalysis);
let installPrompt;
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
  $("installBtn").hidden = false;
});
$("installBtn").addEventListener("click", async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $("installBtn").hidden = true;
});
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
loadSignal();
