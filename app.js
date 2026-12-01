let latestSignal = null;
const SIGNAL_REFRESH_GUARD_KEY = "quantProLastSignalRequestAtV1";
let lastSignalRequestAt = 0;
try {
  const savedRequestAt = Number(localStorage.getItem(SIGNAL_REFRESH_GUARD_KEY) || 0);
  if (Number.isFinite(savedRequestAt) && savedRequestAt > 0) lastSignalRequestAt = savedRequestAt;
} catch (_) {}
let latestQuoteTimestamp = null;
let refreshTimer = null;
const MIN_REFRESH_MS = 60000;
const MAX_VISIBLE_QUOTE_AGE_MS = 180000;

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
  $("dataStatus").textContent = dataOnline ? "ZAMAN DAMGASI KONTROL EDİLDİ" : "GÜNCELLİK DOĞRULANAMADI";
  $("dataDetail").textContent = dataOnline ? "Bu kontrol yalnızca mum zaman damgasının yaşını doğrular; bid/ask ve işlem fiyatını doğrulamaz." : "Fiyat verisinin güncelliği doğrulanamadı";
}

function refreshVisibleSignalFreshness() {
  if (!latestSignal || !latestQuoteTimestamp) return true;
  const quoteTime = Date.parse(latestQuoteTimestamp);
  const ageMs = Date.now() - quoteTime;
  if (!Number.isFinite(quoteTime) || ageMs < 0 || ageMs <= MAX_VISIBLE_QUOTE_AGE_MS) return true;

  const ageSeconds = Math.floor(ageMs / 1000);
  latestSignal = {
    ...latestSignal,
    status: "WAIT",
    reason: "LIVE_QUOTE_UNAVAILABLE",
    currentPrice: null,
    entry: null,
    sl: null,
    tp: null,
    entryDistancePercent: null,
    signalId: null,
    signalValidUntil: null
  };
  latestQuoteTimestamp = null;
  renderSignal(latestSignal);
  updateStats(latestSignal, false);
  setNotice(
    "Fiyat güncelliği süresi doldu",
    "Son doğrulanmış 1 dakikalık mum " + ageSeconds + " saniye önceydi. 180 saniyelik güvenlik sınırı aşıldı; eski AL/SAT sinyali geçersiz sayıldı. Yeni veri gelene kadar işlem yok.",
    "bad"
  );
  return false;
}

function renderSignal(signal) {
  const box = $("goldSignal");
  if (!signal) {
    box.innerHTML = '<p class="signal-muted">Altın sinyali henüz alınamadı.</p>';
    return;
  }

  const side = signal.status || "WAIT";
  const label = side === "BUY" ? "AL" : side === "SELL" ? "SAT" : "İŞLEM YOK";
  const trend = value => value === "BUY" ? "AL" : value === "SELL" ? "SAT" : "—";
  const priceMove = value => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value))
    ? (Number(value) > 0 ? "+" : "") + Number(value).toFixed(3) + "%"
    : "—";

  let html = '<div class="signal-top"><span class="signal-side ' +
    (side === "BUY" ? "buy" : side === "SELL" ? "sell" : "wait") +
    '">' + label + '</span><span class="signal-muted">XAUUSD · H1 + tamamlanmış H4 · D1 yardımcı</span></div>';

  html += '<div class="signal-grid">' +
    '<div><small>Twelve Data son 1 dk mum kapanışı</small><b>' + fmt(signal.currentPrice) + '</b></div>' +
    '<div><small>Giriş referansı (yalnızca AL/SAT)</small><b>' + (side === "WAIT" ? "—" : fmt(signal.entry)) + '</b></div>' +
    '<div><small>Stop loss</small><b>' + fmt(signal.sl) + '</b></div>' +
    '<div><small>Take profit</small><b>' + fmt(signal.tp) + '</b></div>' +
    '<div><small>Brüt risk / getiri (maliyet öncesi)</small><b>' + esc(signal.riskReward || "—") + '</b></div>' +
    '<div><small>Son tamamlanmış H1 kapanışına mesafe</small><b>' + (signal.entryDistancePercent == null ? "—" : esc(signal.entryDistancePercent) + "%") + '</b></div>' +
    '<div><small>Geçmiş kazanma oranı</small><b>' + esc(signal.historicalWinProbability || "UNAVAILABLE") + '</b></div>' +
    '<div><small>EMA yön teyidi · H1 / H4</small><b>' + trend(signal.h1Trend) + ' / ' + trend(signal.h4Trend) + '</b></div>' +
    '<div><small>Fiyatın son tamamlanmış D1 kapanışına farkı</small><b>' + priceMove(signal.priceChangeFromLastCompletedD1ClosePercent) + '</b></div>' +
    '<div><small>Fiyatın son tamamlanmış H1 kapanışına farkı</small><b>' + priceMove(signal.priceChangeFromLastCompletedH1ClosePercent) + '</b></div>' +
    '<div><small>Son H1 volatilite / önceki 14 H1 ortalaması</small><b>' +
      (signal.volatilityShock && signal.volatilityShock.available ? Number(signal.volatilityShock.ratio).toFixed(2) + 'x' : 'VERİ YOK') +
    '</b></div>' +
    '</div>' +
    '<p class="signal-muted">Volatilite ölçümü yalnızca tanısaldır; doğrulanmış eşik bulunmadığı için tek başına AL/SAT kararını engellemez.</p>';
  const td = signal.trendDiagnostics;
  if (td) {
    const row = (name, d) => {
      if (!d) return '';
      const valid = [d.close, d.fast, d.slow].every(value =>
        value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value))
      );
      const emaSide = !valid ? "VERİ YOK" : d.fast > d.slow ? "AL yönlü EMA sıralaması" : d.fast < d.slow ? "SAT yönlü EMA sıralaması" : "NÖTR EMA sıralaması";
      const confirmation = d.confirmation || "WAIT";
      const freshness = name === "H1" ? signal.timeframeFreshness?.h1 : name === "H4" ? signal.timeframeFreshness?.h4 : null;
      const freshnessLine = freshness && freshness.closedAt
        ? "Mum kapanışı: " + new Date(freshness.closedAt).toLocaleString("tr-TR") + " · " + Math.floor(freshness.ageSeconds / 60) + " dk önce"
        : "Son mum başlangıcı: " + (d.lastCompletedCandle ? new Date(d.lastCompletedCandle).toLocaleString("tr-TR") : "—");
      const relation = !valid ? "Kapanış konumu yok"
        : d.close > d.fast && d.close > d.slow ? "Son kapanış iki EMA'nın üzerinde"
        : d.close < d.fast && d.close < d.slow ? "Son kapanış iki EMA'nın altında"
        : "Son kapanış EMA'ların arasında";
      const livePrice = Number(signal.currentPrice);
      const liveRelation = !valid || !Number.isFinite(livePrice) ? "Güncel fiyat konumu yok"
        : livePrice > d.fast && livePrice > d.slow ? "Güncel fiyat iki EMA'nın üzerinde"
        : livePrice < d.fast && livePrice < d.slow ? "Güncel fiyat iki EMA'nın altında"
        : "Güncel fiyat EMA'ların arasında";
      return '<div><small>' + name + ' · ' + emaSide + ' · kapanış teyidi: ' + trend(confirmation) + '</small><b>' +
        'EMA' + d.fastPeriod + ': ' + fmt(d.fast) + ' · EMA' + d.slowPeriod + ': ' + fmt(d.slow) +
        '</b><small>Son kapanış: ' + fmt(d.close) + ' · ' + relation + '</small>' +
        '<small>' + esc(freshnessLine) + (freshness && !freshness.fresh ? ' · ESKİ VERİ' : '') + '</small>' +
        '<small>Canlı referans fiyat: ' + fmt(signal.currentPrice) + ' · ' + liveRelation + '</small></div>';
    };
    html += '<h3>Trendin sayısal kontrolü · son tamamlanmış mum</h3><div class="signal-grid">' +
      row('D1', td.d1) + row('H1', td.h1) + row('H4', td.h4) + '</div>' +
      '<p class="signal-muted">D1 yardımcı yönü: ' + esc(signal.dailyConfirmation || "VERİ YOK") +
      ' · EMA sıralaması tek başına fiyat yönü değildir. Son kapanışın ve güncel fiyatın EMA seviyelerine göre konumu ayrıca değerlendirilir. D1 yalnızca yardımcı göstergedir; sinyal kararını H1 ve tamamlanmış H4 verir.</p>';
  }


  const reasonLabels = {
    XM_MARKET_CLOSED: "XM altın piyasası kapalı. AL/SAT sinyali ve bildirimler engellendi.",
    H1_H4_NOT_ALIGNED: (() => { const h1 = signal.trendDiagnostics?.h1?.confirmation || signal.h1Trend; const h4 = signal.trendDiagnostics?.h4?.confirmation || signal.h4Trend; if (h1 === "WAIT" && h4 === "WAIT") return "H1 ve H4 zaman dilimlerinde geçerli yön teyidi yok. EMA sıralaması ile tamamlanmış mum kapanışı aynı yönü doğrulamıyor."; if (h1 === "WAIT" || h4 === "WAIT") return "H1 veya H4 zaman dilimlerinden birinde kapanış teyidi eksik. İki zaman dilimi de aynı yönü doğrulamadan sinyal verilmez."; return "H1 ve H4 yön teyitleri aynı değil. İki zaman dilimi aynı yönü doğrulamadan sinyal verilmez."; })(),
    MACD_HISTOGRAM_NOT_CONFIRMED: "MACD histogramı seçilen yönü doğrulamıyor.",
    ENTRY_TOO_FAR_FROM_PRICE: "Fiyat, son tamamlanmış H1 kapanışına göre izin verilen mesafe sınırının dışında.",
    LIVE_QUOTE_UNAVAILABLE: "Güncel fiyat doğrulanamadı; sinyal üretilmedi.",
    H1_CANDLES_STALE: "Son tamamlanmış H1 mumu bir saatlik güncellik sınırını aştı. Yeni veri gelene kadar işlem yok.",
    H4_CANDLES_STALE: "Son tamamlanmış H4 mumu dört saatlik güncellik sınırını aştı. Yeni veri gelene kadar işlem yok.",
    LATEST_H4_STALE_OR_INCOMPLETE: "H4 verisi H1 kapanışına göre eski veya tamamlanmamış. İşlem engellendi.",
  };
  const reasonLabel = reasonLabels[signal.reason] || signal.reason || signal.entryModelWarning || "Sinyal koşulları kontrol edildi.";
  const blockers = Array.isArray(signal.blockReasons) ? signal.blockReasons : (signal.reason ? [signal.reason] : []);
  html += '<p class="signal-muted">Karar açıklaması: ' + esc(reasonLabel) + '</p>' +
    (blockers.length > 1 ? '<p class="signal-muted">Aynı anda geçersiz kalan tüm koşullar: ' + blockers.map(esc).join(' · ') + '</p>' : '') +
    '<p class="risk-note">RESEARCH_ONLY_NOT_TRADE_READY · Bu sistem emir göndermez. Bağımsız ileri test tamamlanmadığı için kazanma olasılığı üretilmez.</p>';
  html += '<p class="risk-note">D1 yalnızca yardımcı bağlamdır; sinyal kararını H1 + tamamlanmış H4 verir. D1 mumları Twelve Data UTC gününe göre alınır; XM MT5 sunucu günüyle hizalaması doğrulanmadı. H4 mumları UTC 00:00 / 04:00 / 08:00 / 12:00 / 16:00 / 20:00 sınırlarında oluşturulur; XM MT5 H4 hizalaması da doğrulanmadı. XM grafiğiyle birebir aynı mumları varsayma.</p>' +
    '<p class="risk-note">Geri testte giriş mesafesi sonraki H1 açılışıyla yaklaşık modellenir; canlı panelde son 1 dakikalık mum kapanışı kullanılır. Bu nedenle canlı ve tarihsel giriş koşulları birebir aynı değildir.</p>';


  if (signal.signalId && signal.signalValidUntil) {
    const validUntil = new Date(signal.signalValidUntil);
    const validText = Number.isFinite(validUntil.getTime())
      ? validUntil.toLocaleString("tr-TR")
      : "DOĞRULANAMADI";
    html += '<p class="signal-muted">Sinyal kimliği: ' + esc(signal.signalId) +
      ' · Geçerlilik bitişi: ' + esc(validText) +
      ' · Aynı H1 mumunda yeni sinyal değildir.</p>';
  }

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
      setSignalNotificationStatus("Arka plan bildirimi etkin. Yeni ve doğrulanmış XAUUSD AL/SAT sinyali, uygulama kapalıyken de gönderilebilir. Bildirim geldiğinde fiyatı yeniden doğrula.");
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
      body: "Yeni H1 + tamamlanmış H4 sinyali. Giriş: " + (signal.entry ?? "—") +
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
    const seconds = Math.ceil(remaining / 1000);
    setNotice("Yenileme koruması", "Bu cihazdaki son veri isteğinden sonra 60 saniyelik bekleme sürüyor (" + seconds + " sn). Bu, Twelve Data hata mesajı değil; tekrarlı API isteklerini sınırlayan yerel korumadır. Süre dolunca veri otomatik yenilenecek.", "ok");
    refreshVisibleSignalFreshness();
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      loadSignal(true);
    }, remaining + 100);
    return;
  }

  if (refreshTimer) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
  const button = $("refreshBtn");
  button.disabled = true;
  button.textContent = "Altın verisi alınıyor…";
  lastSignalRequestAt = now;
  try { localStorage.setItem(SIGNAL_REFRESH_GUARD_KEY, String(now)); } catch (_) {}

  try {
    const response = await fetchWithTimeout("/api/signal-engine", { cache: "no-store" }, 30000);
    const payload = await response.json();
    if (!response.ok || !payload.ok) {
      throw new Error(payload.message || payload.error || "Altın verisi alınamadı.");
    }

    latestSignal = payload.signal
      ? { ...payload.signal, timeframeFreshness: { h1: payload.h1CandleFreshness || null, h4: payload.h4CandleFreshness || null } }
      : null;
    latestQuoteTimestamp = payload.quote && payload.quote.status === "ok" ? payload.quote.timestamp : null;
    notifyNewSignal(latestSignal);
    renderSignal(latestSignal);
    renderManualJournal();
    const online = payload.quote && payload.quote.status === "ok";
    updateStats(latestSignal, online);

    $("signalMeta").textContent =
      "Sunucu kontrolü: " + (payload.generatedAt || "—") +
      " · " + (payload.candleCount ?? "—") + " tamamlanmış H1 mum" +
      " · " + (payload.completedH4Count ?? "—") + " tamamlanmış H4 mum" +
      " · H1 mum yaşı: " + (payload.h1CandleFreshness?.ageSeconds == null ? "—" : Math.floor(payload.h1CandleFreshness.ageSeconds / 60) + " dk") +
      " · H4 mum yaşı: " + (payload.h4CandleFreshness?.ageSeconds == null ? "—" : Math.floor(payload.h4CandleFreshness.ageSeconds / 60) + " dk");

    if (payload.marketSession && payload.marketSession.isOpen === false) {
      $("dataStatus").textContent = "PİYASA KAPALI";
      $("dataDetail").textContent = "XM GOLD işlem saatleri dışında";
      setNotice("XM altın piyasası kapalı", "XM işlem saatleri dışında AL/SAT sinyali ve bildirim gönderilmez. Piyasa açıldığında güncel fiyat ve veri koşulları yeniden doğrulanır.", "bad");
    } else if (online) {
      setNotice("Son 1 dakikalık veri zaman damgası kontrol edildi", "Twelve Data quote yanıtındaki son 1 dakikalık mumun zaman damgası " + (payload.quote.ageSeconds ?? "—") + " saniye önce. Fiyat alanı mumun close değeridir; gerçek tick veya işlem yapılabilir bid/ask değildir. Spread, kayma ve komisyon doğrulanmamıştır.", "ok");
    } else {
      setNotice("Fiyat güncelliği doğrulanamadı", "Zaman damgası eksik veya 180 saniyeden eski. Güvenlik gereği AL/SAT sinyali üretilmedi.", "bad");
    }
    refreshVisibleSignalFreshness();
  } catch (error) {
    updateStats(null, false);
    $("goldSignal").innerHTML = '<p class="signal-error">' + esc(error.message) + '</p>';
    $("signalMeta").textContent = "Veri alınamadı";
    setNotice("Veri sağlayıcı yanıt vermedi", error.message + " Sağlayıcı hatası durumunda art arda yenileme yapma; 60 saniyelik yerel koruma tekrar isteği sınırlar.", "bad");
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
  const side = s.status || "WAIT";
  const trend = value => value === "BUY" ? "Yukarı" : value === "SELL" ? "Aşağı" : "Belirsiz";
  const reasonText = {
    LIVE_QUOTE_UNAVAILABLE: "Canlı fiyat doğrulanamadı. Güvenilir fiyat olmadan sinyal üretilemez.",
    INSUFFICIENT_H1_H4_DATA: "Tamamlanmış H1/H4 mum sayısı yetersiz.",
    H1_H4_NOT_ALIGNED: "H1 ve H4 zaman dilimlerinde ortak, tamamlanmış mumlarla doğrulanmış bir yön yok. EMA sıralaması ile son kapanış aynı yönü göstermeden işlem açılmıyor.",
    MACD_HISTOGRAM_NOT_CONFIRMED: "MACD histogramı seçilen yönü doğrulamıyor.",
    ENTRY_TOO_FAR_FROM_PRICE: "Güncel fiyat, son tamamlanmış H1 kapanışından izin verilen %0,10 sınırından fazla uzaklaştı. Fiyat kovalanmadı; yeni H1 koşulu bekleniyor.",
    ATR_UNAVAILABLE: "ATR verisi hesaplanamadı; zarar durdur ve hedef güvenilir biçimde belirlenemiyor."
  };

  const lines = [];
  lines.push("ÜCRETSİZ KURAL TABANLI TEKNİK AÇIKLAMA");
  lines.push("Karar: " + (side === "BUY" ? "AL" : side === "SELL" ? "SAT" : "İŞLEM YOK"));
  lines.push("Ana yön teyidi · H1: " + trend(s.h1Trend) + " · H4: " + trend(s.h4Trend) + ".");
  lines.push("D1 yardımcı yönü (sinyali engellemez): " + trend(s.dailyConfirmation || s.dailyTrend) + ".");
  lines.push("Fiyatın son tamamlanmış D1 kapanışına farkı: " + (s.priceChangeFromLastCompletedD1ClosePercent == null ? "hesaplanamadı" : priceMove(s.priceChangeFromLastCompletedD1ClosePercent)) + ".");
  const shock = s.volatilityShock;
  lines.push("Son H1 volatilite oranı: " +
    (shock && shock.available ? shock.ratio + "x / önceki " + shock.baselinePeriod + " H1 ortalaması" : "hesaplanamadı") +
    " · tanısal, işlem engeli değil.");

  if (side === "BUY" || side === "SELL") {
    lines.push("Trend uyumu: H1 ve H4 aynı yönde; motorun yön filtresi olumlu.");
    if (Number.isFinite(Number(s.macdHistogram))) {
      lines.push("MACD histogramı: " + s.macdHistogram + " · yön filtresi sinyal tarafını destekliyor.");
    } else {
      lines.push("MACD histogramı: veri yok.");
    }
    lines.push("ATR(14): " + (s.atr == null ? "veri yok" : s.atr) + " · stop mesafesi volatiliteye göre hesaplandı.");
    lines.push("Risk/getiri: " + (s.riskReward || "hesaplanamadı") + " (spread/kayma/komisyon öncesi) · son tamamlanmış H1 kapanışına mesafe: " +
      (s.entryDistancePercent == null ? "bilinmiyor" : s.entryDistancePercent + "%") + ".");
    lines.push("Giriş: " + (s.entry ?? "—") + " · SL: " + (s.sl ?? "—") + " · TP: " + (s.tp ?? "—"));
  } else {
    lines.push("İşlem açılmama nedeni: " + (reasonText[s.reason] || s.reason || "Gerekli koşullar birlikte oluşmadı."));
    if (s.entryDistancePercent != null) lines.push("Güncel fiyatın son tamamlanmış H1 kapanışına mesafesi: " + s.entryDistancePercent + "% (izin verilen üst sınır %0,10).");
    if (s.macdHistogram != null) lines.push("MACD histogramı: " + s.macdHistogram + ".");
  }

  lines.push("Geçmiş kazanma oranı: " + (s.historicalWinProbability || "UNAVAILABLE") + " · doğrulanmamış oran üretilmez.");
  lines.push("Bu açıklama sabit teknik kurallardan oluşturulur; yapay zekâ değildir, harici servise bağlanmaz ve ücretsizdir.");
  lines.push("RESEARCH_ONLY_NOT_TRADE_READY · Emir göndermez ve işlem kararını değiştirmez.");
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
  button.textContent = "Geri test çalışıyor…";
  output.textContent = "Tarihsel altın mumları analiz ediliyor…";
  try {
    const response = await fetchWithTimeout("/api/backtest", { cache: "no-store" }, 60000);
    const payload = await response.json();
    if (!response.ok || !payload.ok) {
      throw new Error(payload.message || payload.error || "Geri test başarısız.");
    }
    const periods = Array.isArray(payload.results) ? payload.results : [];
    if (!periods.length) throw new Error("API geçerli dönem sonucu döndürmedi.");
    const rows = periods.map(period => {
      const metrics = period && period.metrics && typeof period.metrics === "object"
        ? period.metrics : null;
      const label = esc(period && period.period || "Dönem bilinmiyor");
      const slippage = esc(period && period.slippagePerSideUSD);
      if (!metrics) {
        const warmupMissing = period && period.periodStatus === "PERIOD_WARMUP_INCOMPLETE";
        const detail = warmupMissing
          ? '<span>H1 geçmişi: ' + esc(period.warmupAvailable && period.warmupAvailable.completedH1) + '/400</span>' +
            '<span>H4 geçmişi: ' + esc(period.warmupAvailable && period.warmupAvailable.completedH4) + '/100</span>' +
            '<span>Gösterge ısınma verisi yetersiz</span>'
          : '<span>Veri sürekliliği veya dönem doğrulaması başarısız</span>' +
            '<span>İzin verilen en uzun boşluk: ' + esc(period && period.maximumAllowedGapHours || 72) + ' saat</span>' +
            '<span>' + esc(period && period.warning || "Eksik veri nedeniyle performans hesaplanmadı.") + '</span>';
        return '<div class="backtest-row"><b>' + label + ' · Kayma/yan: ' + slippage + '</b>' +
          '<span>Performans: HESAPLANMADI</span>' + detail + '</div>';
      }
      return '<div class="backtest-row"><b>' + label + ' · Kayma/yan: ' + slippage + '</b>' +
        '<span>İşlem: ' + esc(metrics.tradeCount) + '</span>' +
        '<span>WR: ' + (metrics.winRatePercent == null ? "—" : esc(metrics.winRatePercent) + "%") + '</span>' +
        '<span>PF: ' + esc(metrics.profitFactor) + '</span>' +
        '<span>Net: ' + esc(metrics.netProfitR) + 'R</span>' +
        '<span>DD: ' + esc(metrics.maxDrawdownR) + 'R</span>' +
        '<span>' + (metrics.insufficientSample ? "Örneklem yetersiz" : "30+ işlem") + '</span>' +
        '<span>' + (period.periodComplete ? "Dönem tamamlandı" : "Dönem sürüyor · açık işlem sayılmadı") + '</span></div>';
    });
    output.innerHTML =
      '<p>Motor: ' + esc(payload.engine) + ' · Mum: ' + esc(payload.candleCount) +
      ' · Spread: ' + esc(payload.costModel && payload.costModel.spreadUSD) +
      ' · Kayma: işlem başına yön bazında $0.10 / $0.20 senaryoları</p>' +
      rows.join("") +
      '<p class="risk-note">Tüm altı maliyet/dönem kombinasyonu gösterilir. OHLC simülasyonudur; canlı kazanma olasılığı değildir. Gerçek bid/ask, spread, komisyon ve kayma doğrulanmamıştır. Tamamlanmamış dönemde açık işlemler sonuçlara dahil edilmez.</p>';
  } catch (error) {
    output.textContent = "Geri test alınamadı: " + error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Tarihsel geri testi çalıştır";
  }
}
async function loadForwardTest() {
  const button = $("forwardTestBtn");
  const output = $("forwardTestResults");
  if (!allowBacktestRequest(output)) return;
  button.disabled = true;
  button.textContent = "İleri test kontrol ediliyor…";
  output.textContent = "Sabit başlangıç tarihinden sonraki tamamlanmış H1 mumları analiz ediliyor…";
  try {
    const response = await fetchWithTimeout("/api/backtest?mode=forward", { cache: "no-store" }, 60000);
    const payload = await response.json();
    if (!response.ok || !payload.ok) {
      const reasons = {
        FORWARD_TEST_DATA_GAP: "İleri test döneminde 72 saati aşan veri boşluğu veya 72 saatten eski son mum var. Performans hesaplanmadı.",
        FORWARD_TEST_WARMUP_INCOMPLETE: "İleri test başlangıcından önce gereken H1/H4 geçmişi artık mevcut değil. Güvenilir sonuç üretilemedi."
      };
      throw new Error(reasons[payload.error] || payload.message || payload.error || "İleri test başarısız.");
    }
    if (!Array.isArray(payload.results) || !payload.results.length) {
      throw new Error("İleri test API'si geçerli sonuç döndürmedi.");
    }
    const archive = window.QuantForwardArchive
      ? window.QuantForwardArchive.capture(payload, window.localStorage)
      : { ok: false, error: "ARCHIVE_HELPER_UNAVAILABLE" };
    const archiveHtml = archive.ok
      ? '<div class="backtest-row"><b>Cihazda ileri gözlem arşivi</b>' +
        '<span>İzleme başlangıcı: ' + esc(new Date(archive.trackingStartedAt).toLocaleString("tr-TR")) + '</span>' +
        '<span>Yeni kaydedilen kapanmış kayıt: ' + esc(archive.added) + ' · Toplam kayıt: ' + esc(archive.recordCount) + '</span>' +
        archive.summaries.map(x => '<span>Kayma/yan ' + esc(x.slippagePerSideUSD) + ' · İşlem: ' + esc(x.tradeCount) +
          ' · Kazanç/kayıp: ' + esc(x.wins) + '/' + esc(x.losses) +
          ' · PF: ' + esc(x.profitFactor) + ' · Net: ' + esc(x.netR) + 'R · DD: ' + esc(x.maxDrawdownR) + 'R · Ort: ' + esc(x.averageR) + 'R · ' +
          (x.winRatePercent == null ? 'Örneklem yetersiz' : 'Gözlenen WR: ' + esc(x.winRatePercent) + '%') +
          '</span>').join("") +
        '<span>Değişen eski kayıt: ' + esc(archive.conflictCount) + ' · İlk kayıt korunur</span>' +
        (archive.started ? '<span>İlk arşiv oluşturuldu. Bu andan önceki sinyaller arşive alınmadı.</span>' : '') +
        '</div>'
      : '<div class="backtest-row"><b>İleri gözlem arşivi kaydedilemedi</b><span>' + esc(archive.error) + '</span></div>';
    const rows = payload.results.map(item => {
      const m = item && item.closedTradeMetrics && typeof item.closedTradeMetrics === "object"
        ? item.closedTradeMetrics : null;
      if (!m) return '<div class="backtest-row"><b>Kayma/yan: ' + esc(item && item.slippagePerSideUSD) +
        '</b><span>Performans: HESAPLANMADI</span></div>';
      const open = item.openTrade
        ? '<span>Açık pozisyon: ' + esc(item.openTrade.side) + ' · ' +
          esc(item.openTrade.unrealizedR) + 'R (gerçekleşmiş sonuca dahil değil)</span>'
        : '<span>Açık pozisyon yok</span>';
      const closedDetails = Array.isArray(item.lastClosedTrades) && item.lastClosedTrades.length
        ? '<div class="forward-trade-details"><b>Son kapanan işlemler</b>' +
          item.lastClosedTrades.map(trade => {
            const signalAt = new Date(trade.signalTime);
            const exitAt = new Date(trade.exitTime);
            return '<div class="journal-row"><b>' + esc(trade.side) + ' · ' + esc(trade.netR) + 'R</b>' +
              '<span>Sinyal: ' + (Number.isFinite(signalAt.getTime()) ? esc(signalAt.toLocaleString("tr-TR")) : "—") + '</span>' +
              '<span>Giriş: ' + esc(trade.entry) + ' · SL: ' + esc(trade.stopLoss) + ' · TP: ' + esc(trade.takeProfit) + '</span>' +
              '<span>Çıkış: ' + esc(trade.exit) + ' · ' + (Number.isFinite(exitAt.getTime()) ? esc(exitAt.toLocaleString("tr-TR")) : "—") + '</span>' +
              '<span>Çıkış nedeni: ' + esc(trade.exitReason) + '</span></div>';
          }).join("") + '</div>'
        : '<span>Henüz kapanmış işlem detayı yok.</span>';
      return '<div class="backtest-row"><b>İleri test · Kayma/yan: ' + esc(item.slippagePerSideUSD) + '</b>' +
        '<span>Kapanan işlem: ' + esc(m.tradeCount) + '</span>' +
        '<span>WR: ' + (m.winRatePercent == null ? "—" : esc(m.winRatePercent) + "%") + '</span>' +
        '<span>PF: ' + esc(m.profitFactor) + '</span>' +
        '<span>Net: ' + esc(m.netProfitR) + 'R</span>' +
        '<span>DD: ' + esc(m.maxDrawdownR) + 'R</span>' + open +
        '<span>İşlem bütünlüğü: ' + (item.integrity && item.integrity.valid ? 'DOĞRULANDI · ' + esc(item.integrity.uniqueSignalCount) + ' benzersiz sinyal' : 'DOĞRULANMADI') + '</span>' +
        '<span>' + (item.status === "FORWARD_SAMPLE_30_REACHED" ? "30 kapanmış işlem eşiği görüldü; doğrulama sürüyor" : "30 kapanmış işlem için veri toplanıyor") + '</span>' + closedDetails + '</div>';
    });
    output.innerHTML =
      '<p>Motor: ' + esc(payload.engine) + ' · Sabit başlangıç: ' + esc(payload.startTime) +
      ' · İleri dönem H1 mum: ' + esc(payload.forwardCandleCount) + '</p>' +
      rows.join("") +
      archiveHtml +
      '<p class="risk-note">Sabit başlangıçlı simülasyon her istekte yeniden hesaplanır. Ayrı cihaz-içi arşiv yalnızca ilk izleme başlangıcından sonra oluşan ve kapanan sinyalleri ilk gözlem değeriyle saklar; eski geçmiş işlemleri içeri almaz. Arşiv bu tarayıcıda kalır, sunucuya aktarılmaz ve tarayıcı verileri silinirse kaybolabilir. 30 işlem asgari örneklem eşiğidir; canlı kazanma olasılığı değildir. Gerçek XM spread, komisyon ve kayma doğrulanmamıştır.</p>';
  } catch (error) {
    output.textContent = "İleri test alınamadı: " + error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Sabit başlangıçlı ileri testi kontrol et";
  }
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
  if (!geometry || !Number.isFinite(rr) || rr < 1.8) {
    $("journalStatus").textContent = "Fiyat yönü hatalı veya brüt R:R 1:1,8 altında. Kayıt yapılmadı.";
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
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refreshVisibleSignalFreshness();
});
window.addEventListener("focus", refreshVisibleSignalFreshness);
setInterval(refreshVisibleSignalFreshness, 15000);
loadSignal();

/* Research-only strategy comparison UI. Uses the existing backtest serverless route. */
function compareEscape(value) {
  return String(value == null ? "—" : value).replace(/[&<>"']/g, ch => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  })[ch]);
}
let strategyComparisonPayload = null;
const STRATEGY_LABELS = {
  CONTROL:"Kontrol · tetikleyicisiz",
  A_PULLBACK_RECLAIM:"EMA20 geri çekilme + geri alma",
  B_20_BAR_BREAKOUT:"20 mum kapanış kırılımı"
};
function compareFormat(value, suffix="") {
  return value == null ? "—" : compareEscape(value) + suffix;
}
function renderStrategyComparison() {
  const payload = strategyComparisonPayload;
  if (!payload || !Array.isArray(payload.results)) return;
  const period = $("comparePeriod").value;
  const slippage = Number($("compareSlippage").value);
  const rows = payload.results.filter(x =>
    x.slippagePerSideUSD === slippage && (period === "ALL" || x.period === period)
  );
  const summary = $("compareSummary");
  const results = $("compareResults");
  const selectedPeriodRows = rows;
  const modelKeys = [...new Set(selectedPeriodRows.map(x => x.model + "|" + x.d1Filter))];
  const holdout = payload.results.filter(x => x.period === "EYLUL_KASIM" && x.slippagePerSideUSD === slippage);
  const latest = payload.data && payload.data.lastCandle ? new Date(payload.data.lastCandle) : null;
  $("compareMeta").textContent =
    "Veri: " + compareEscape(payload.data?.provider || "—") +
    " · H1: " + compareEscape(payload.data?.h1Count) +
    " · H4: " + compareEscape(payload.data?.h4Count) +
    " · D1: " + compareEscape(payload.data?.d1Count) +
    " · Son mum: " + (latest && Number.isFinite(latest.getTime()) ? latest.toLocaleString("tr-TR") : "—") +
    " · Sonuç: " + payload.results.length + "/30";
  const holdoutControl = holdout.find(x=>x.model==="CONTROL");
  summary.innerHTML = [
    ["HOLDOUT KONTROL WR · $"+slippage.toFixed(2),holdoutControl?.metrics?.winRatePercent == null ? "—" : holdoutControl.metrics.winRatePercent+"%"],
    ["HOLDOUT KONTROL PF · $"+slippage.toFixed(2),holdoutControl?.metrics?.profitFactor ?? "—"],
    ["HOLDOUT KONTROL NET R · $"+slippage.toFixed(2),holdoutControl?.metrics?.netR == null ? "—" : holdoutControl.metrics.netR+"R"],
    ["HOLDOUT MODEL SAYISI",holdout.length+"/5"]
  ].map(x=>'<div><span>'+compareEscape(x[0])+'</span><strong>'+compareEscape(x[1])+'</strong></div>').join("");
  if (!rows.length) {
    results.textContent = "Seçilen filtreler için sonuç bulunamadı.";
    return;
  }
  const html = rows.map(row => {
    const m=row.metrics;
    const title=(STRATEGY_LABELS[row.model]||row.model)+(row.d1Filter==="ON"?" · D1 zorunlu":" · D1 kapalı");
    const passed=!!m && row.status==="OK" && m.tradeCount>=30 && m.expectancyR>0 && Number(m.profitFactor)>1;
    const gateList=Object.entries(row.gateCounts||{}).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]).slice(0,5);
    return '<article class="comparison-card">'+
      '<div class="comparison-card-head"><strong>'+compareEscape(title)+'</strong><span class="comparison-state '+(passed?"pass":"blocked")+'">'+(passed?"BU DÖNEMDE EŞİKLERİ GEÇTİ":"KANIT YETERSİZ / BAŞARISIZ")+'</span></div>'+
      '<div class="comparison-period">'+compareEscape(row.period)+' · '+(row.sampleRole==="UNTOUCHED_HOLDOUT"?"ÖNCEDEN AYRILMIŞ HOLDOUT":"GELİŞTİRME DÖNEMİ")+' · kayma/yön $'+compareEscape(slippage.toFixed(2))+'</div>'+
      (m?'<div class="comparison-metrics">'+
        '<div><span>İşlem</span><b>'+compareFormat(m.tradeCount)+'</b></div>'+
        '<div><span>Kazanma</span><b>'+compareFormat(m.winRatePercent,"%")+'</b></div>'+
        '<div><span>Beklenti</span><b>'+compareFormat(m.expectancyR,"R")+'</b></div>'+
        '<div><span>Profit factor</span><b>'+compareFormat(m.profitFactor)+'</b></div>'+
        '<div><span>Net sonuç</span><b>'+compareFormat(m.netR,"R")+'</b></div>'+
        '<div><span>Maks. düşüş</span><b>'+compareFormat(m.maxDrawdownR,"R")+'</b></div>'+
        '<div><span>En uzun kayıp serisi</span><b>'+compareFormat(m.maxConsecutiveLosses)+'</b></div>'+
        '<div><span>Ort. elde tutma</span><b>'+compareFormat(m.averageHoldingHours," saat")+'</b></div>'+
        '</div>'+
        '<div class="comparison-cost">Çıkışlar: SL '+compareFormat(m.exitReasons?.stopLoss)+' · TP '+compareFormat(m.exitReasons?.takeProfit)+' · Süre '+compareFormat(m.exitReasons?.timeExit)+' | Komisyon/swap: doğrulanmadı</div>'
      :'<div class="comparison-cost">Performans hesaplanmadı · durum: '+compareEscape(row.status)+'</div>')+
      '<details><summary>Filtre / ret nedenleri</summary><div class="gate-list">'+(gateList.length?gateList.map(([k,v])=>'<span>'+compareEscape(k)+': <b>'+compareEscape(v)+'</b></span>').join(""):"Ret kaydı yok")+'</div></details>'+
      '</article>';
  }).join("");
  results.innerHTML=html;
  const candidateModels=["A_PULLBACK_RECLAIM|OFF","A_PULLBACK_RECLAIM|ON","B_20_BAR_BREAKOUT|OFF","B_20_BAR_BREAKOUT|ON"];
  const allPeriodNames=["MAYIS_HAZIRAN","TEMMUZ_AGUSTOS","EYLUL_KASIM"];
  const evaluations=candidateModels.map(key=>{
    const [model,d1]=key.split("|");
    const modelRows=payload.results.filter(x=>x.model===model&&x.d1Filter===d1&&x.slippagePerSideUSD===0.2);
    const allPeriodsPass=allPeriodNames.every(name=>{
      const x=modelRows.find(r=>r.period===name);
      return !!x&&x.status==="OK"&&x.metrics&&x.metrics.tradeCount>=30&&x.metrics.expectancyR>0&&Number(x.metrics.profitFactor)>1;
    });
    return {label:(STRATEGY_LABELS[model]||model)+(d1==="ON"?" + D1":" · D1 yok"),pass:allPeriodsPass};
  });
  const passing=evaluations.filter(x=>x.pass);
  $("compareDecision").innerHTML=
    '<strong>Model seçim kapısı</strong><p>Bir adayın üç dönemin HER BİRİNDE en az 30 kapanmış işlem, pozitif beklenti ve PF &gt; 1 sağlaması gerekir. Bu, canlı işlem onayı değil, yalnızca ilk araştırma filtresidir.</p>'+
    evaluations.map(x=>'<div class="decision-row"><span>'+compareEscape(x.label)+'</span><b class="'+(x.pass?"decision-pass":"decision-fail")+'">'+(x.pass?"İLK EŞİKLERİ GEÇTİ":"GEÇEMEDİ")+'</b></div>').join("")+
    '<p class="decision-final">'+(passing.length?"İlk araştırma filtresini geçen aday var; bağımsız doğrulama hâlâ zorunlu.":"Şu anda üç dönemin tamamında ilk eşikleri geçen giriş tetikleyicili model yok. Canlı stratejiye geçiş yapılmamalı.")+'</p>';
}
async function loadStrategyComparison() {
  const button=$("compareRunBtn"), output=$("compareStatus");
  if(!allowBacktestRequest(output)) return;
  button.disabled=true; button.textContent="Karşılaştırma çalışıyor…";
  output.textContent="Üç tarihsel dönem için Twelve Data mumları alınıyor. Lütfen sayfayı kapatma.";
  try {
    const response=await fetchWithTimeout("/api/backtest?mode=compare",{cache:"no-store"},90000);
    const payload=await response.json();
    if(!response.ok||!payload.ok) throw new Error(payload.message||payload.error||"Karşılaştırma başarısız.");
    if(!Array.isArray(payload.results)||payload.results.length!==30) throw new Error("30 beklenen model/dönem/maliyet satırı gelmedi.");
    strategyComparisonPayload=payload;
    renderStrategyComparison();
    output.textContent="Tamamlandı · "+payload.results.length+" sonuç · yalnızca araştırma · "+new Date(payload.generatedAt||Date.now()).toLocaleString("tr-TR");
    output.className="journal-status ok";
  } catch(error) {
    output.textContent="Karşılaştırma alınamadı: "+error.message;
    output.className="journal-status bad";
  } finally {
    button.disabled=false; button.textContent="30 test sonucunu güncelle";
  }
}
$("compareRunBtn").addEventListener("click",loadStrategyComparison);
$("comparePeriod").addEventListener("change",()=>{if(strategyComparisonPayload)renderStrategyComparison();});
$("compareSlippage").addEventListener("change",()=>{if(strategyComparisonPayload)renderStrategyComparison();});

/* Fail-closed XM lot sizing: no broker contract assumptions are pre-filled. */
function updateRiskCalculator() {
  const value=id=>$(id).value;
  const result=window.QuantRiskCalculator.calculate({
    balanceEUR:value("riskBalance"),riskPercent:value("riskPercent"),
    entryPrice:value("riskEntry"),stopPrice:value("riskStop"),
    contractSize:value("riskContract"),usdToEur:value("riskFx"),
    minVolume:value("riskMinVolume"),volumeStep:value("riskVolumeStep"),
    roundTripCostEURPerLot:value("riskCost")
  });
  $("riskBudgetValue").textContent="€"+Number(result.riskBudgetEUR||0).toFixed(2).replace(".",",");
  $("riskVolumeValue").textContent=result.ok?String(result.volume)+" lot":"BLOKELİ";
  $("riskEstimateValue").textContent=result.ok?"€"+result.estimatedRiskEUR.toFixed(2):"—";
  const messages={
    INVALID_ACCOUNT_BALANCE:"Hesap bakiyesi geçersiz.",
    RISK_LIMIT_MUST_BE_0_TO_2_PERCENT:"Risk sınırı %2 üstüne çıkarılamaz.",
    BROKER_SPEC_OR_COST_DATA_MISSING:"XM sözleşme büyüklüğü, USD/EUR kuru, minimum lot, lot adımı ve toplam maliyet alanlarının tamamı gereklidir.",
    INVALID_STOP_DISTANCE:"Giriş ve stop fiyatları farklı olmalıdır.",
    INVALID_RISK_PER_LOT:"Lot başına risk hesaplanamadı.",
    MINIMUM_VOLUME_EXCEEDS_RISK_BUDGET:"XM minimum lotu risk bütçesini aşıyor. İşlem AÇMA.",
    RISK_CAP_EXCEEDED_AFTER_ROUNDING:"Yuvarlama sonrası risk sınırı aşılıyor. İşlem BLOKELİ."
  };
  const status=$("riskStatus");
  if(result.ok) {
    status.textContent="Hesaplandı; broker doğrulaması yapılmadı. Hacim "+result.volume+" lot · stop riski €"+result.stopRiskEUR+" + tahmini tur maliyeti €"+result.estimatedRoundTripCostEUR+" = toplam €"+result.estimatedRiskEUR+" / bütçe €"+result.riskBudgetEUR+". Bu değer emir değildir.";
    status.className="journal-status ok";
  } else {
    const missing=result.missing? " Eksik alan: "+result.missing.map(k=>({entryPrice:"giriş fiyatı",stopPrice:"stop fiyatı",contractSize:"ons/lot sözleşme büyüklüğü",usdToEur:"USD/EUR dönüşümü",minVolume:"minimum lot",volumeStep:"lot adımı",roundTripCostEURPerLot:"lot başına tur maliyeti"}[k]||k)).join(", ")+".":"";
    status.textContent=(messages[result.reason]||"Risk hesabı blokelendi.")+(result.reason==="MINIMUM_VOLUME_EXCEEDS_RISK_BUDGET"?" Minimum lotun tahmini riski €"+result.minimumVolumeRiskEUR+"; bütçe €"+result.riskBudgetEUR+".":"")+missing+" Hiçbir lot büyüklüğü önerilmedi.";
    status.className="journal-status bad";
  }
}
$("riskCalculateBtn").addEventListener("click",updateRiskCalculator);
["riskBalance","riskPercent","riskEntry","riskStop","riskContract","riskFx","riskMinVolume","riskVolumeStep","riskCost"].forEach(id=>{
  $(id).addEventListener("input",updateRiskCalculator);
});
updateRiskCalculator();
