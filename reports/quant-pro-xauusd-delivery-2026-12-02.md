# QUANT PRO — XAUUSD teslimat ve doğrulama raporu

Tarih: 2026-12-02  
Dal: `research/standalone-gold-app`  
Durum: **Preview yayını hazır; sinyal motoru araştırma amaçlıdır, kârlılık kanıtlanmamıştır.**

## Uygulama

- Pazar: yalnızca XAUUSD.
- Arayüz: mobil uyumlu sade tek ekran; kök sayfa `/gold-edge.html` sayfasına yönlendirilir.
- Veri: Twelve Data bağımsız piyasa verisi; XM entegrasyonu ve emir gönderimi yok.
- Karar: AL / SAT / İŞLEM YOK.
- Sinyal kartı: güncel fiyat ve veri zamanı, yön, giriş, SL, TP1, TP2, risk/getiri, son tamamlanmış H1 kapanışına mesafe ve geçerlilik bitişi.
- Zaman dilimleri: tamamlanmış H1 ve tamamlanmış H4.
- Sinyal motoru: H1 EMA20/50 yönü ve kapanış konumu, H4 EMA8/20 yönü ve kapanış konumu, MACD(12/26/9) histogram yönü, ATR(14) tabanlı stop. H1/H4 uyuşmazlığı, MACD onayı eksikliği, aşırı volatilite veya eski/eksik veri durumunda işlem yok.
- TP1: 1R; TP2: 2R.
- Tarihsel kazanma olasılığı: **GÖSTERİLMİYOR**. Bu kesin canlı giriş modeli için doğrulanmış değil.
- Giriş, sağlayıcının son 1 dakikalık mum kapanışıdır; anlık tick veya gerçekleşebilir işlem fiyatı garantisi değildir.
- Geçerlilik: sinyalin dayandığı tamamlanmış H1 mum kapanışından sonraki bir saatlik mum kapanışına kadar.

## Tarihsel test protokolü

- Veri kaynağı: Sepaul Research herkese açık XAUUSD H1 BID OHLC; 33.991 mum, 2021-01-03–2026-10-01. H4 yalnızca tamamlanmış H1 mumlarından birleştirildi.
- Testte sinyal tamamlanmış H1 kapanışında üretildi; giriş sonraki H1 açılışından varsayıldı. Tamamlanmış H4 yönü kullanıldı.
- Stop ATR(14) × 1,5; hedef 2R; azami tutma 72 saat; sinyal/giriş mesafesi üst sınırı %0,1.
- Maliyet varsayımı: toplam spread $0,50/ons ve her yönde $0,20 kayma. Komisyon ve swap dahil değil. Bu veri XM gerçekleşen fiyatları değildir.
- Geliştirme: 2022–2023. Değerlendirme: 2024–2025. Yeni 2026 değerlendirmesi: 2026-01-01–2026-10-01; parametre ayarı yapılmadı.
- Güven aralıkları 2.000 tekrarlı, 10 işlem bloklu circular moving-block bootstrap ile hesaplandı. Bunlar kazanma olasılığı değildir.
- Canlı motordaki giriş son 1 dakikalık kapanış, tarihsel testteki giriş sonraki H1 açılışı olduğundan testler birebir canlı giriş modelini doğrulamaz.

## Sonuçlar — $0,20/yan kayma

| Strateji | Bölüm | İşlem | Kazanma | PF | Net R | Beklenti R/işlem | Maks. düşüş R |
|---|---|---:|---:|---:|---:|---:|---:|
| EMA/MACD | Geliştirme 2022–23 | 561 | %34,40 | 0,966 | -12,748 | -0,0227 | 58,727 |
| EMA/MACD | Değerlendirme 2024–25 | 567 | %35,98 | 1,021 | +7,869 | +0,0139 | 34,672 |
| EMA/MACD | Yeni 2026 dönemi | 198 | %41,41 | 1,320 | +37,827 | +0,1910 | 9,176 |
| EMA20 pullback/reclaim | Geliştirme | 54 | %38,89 | 1,217 | +7,235 | +0,1340 | 5,441 |
| EMA20 pullback/reclaim | Değerlendirme | 61 | %34,43 | 0,982 | -0,747 | -0,0122 | 11,084 |
| EMA20 pullback/reclaim | Yeni 2026 dönemi | 17 | %41,18 | 1,349 | +3,610 | +0,2124 | 3,023 |
| 20-bar H1 breakout | Geliştirme | 300 | %31,67 | 0,844 | -32,873 | -0,1096 | 60,285 |
| 20-bar H1 breakout | Değerlendirme | 323 | %35,91 | 1,062 | +12,955 | +0,0401 | 20,728 |
| 20-bar H1 breakout | Yeni 2026 dönemi | 107 | %42,06 | 1,401 | +24,915 | +0,2329 | 12,093 |
| Asya aralığı breakout | Geliştirme | 170 | %27,65 | 0,717 | -36,323 | -0,2137 | 40,757 |
| Asya aralığı breakout | Değerlendirme | 156 | %32,69 | 0,942 | -6,246 | -0,0400 | 18,146 |
| Asya aralığı breakout | Yeni 2026 dönemi | 39 | %41,03 | 1,376 | +8,716 | +0,2235 | 9,063 |
| RSI(2) reclaim + H4 | Geliştirme | 473 | %31,08 | 0,835 | -55,164 | -0,1166 | 60,636 |
| RSI(2) reclaim + H4 | Değerlendirme | 458 | %36,90 | 1,088 | +25,907 | +0,0566 | 26,140 |
| RSI(2) reclaim + H4 | Yeni 2026 dönemi | 169 | %36,69 | 1,056 | +6,125 | +0,0362 | 14,187 |
| EMA20 wick reclaim + H4 | Geliştirme | 359 | %32,87 | 0,913 | -21,647 | -0,0603 | 33,902 |
| EMA20 wick reclaim + H4 | Değerlendirme | 339 | %33,04 | 0,938 | -14,365 | -0,0424 | 36,910 |
| EMA20 wick reclaim + H4 | Yeni 2026 dönemi | 118 | %31,36 | 0,914 | -6,958 | -0,0590 | 14,621 |
| Breakout retest 20 H1 | Geliştirme | 247 | %35,63 | 1,007 | +1,066 | +0,0043 | 32,794 |
| Breakout retest 20 H1 | Değerlendirme | 277 | %38,27 | 1,150 | +25,857 | +0,0933 | 14,232 |
| Breakout retest 20 H1 | Yeni 2026 dönemi | 91 | %40,66 | 1,173 | +9,418 | +0,1035 | 14,637 |

## Karar

**Hiçbir aday bütün dönemlerde pozitif, istatistiksel olarak savunulabilir ve maliyetlere dayanıklı sonuç vermedi.**

- Canlı motora en yakın EMA/MACD kontrolü geliştirme döneminde negatif; 2024–25 döneminde çok az pozitif ve %95 beklenti aralığı sıfırı kapsıyor ([-0,0979; +0,1244] R). Yeni 2026 dönemindeki pozitif sonuç tek başına yeterli değildir.
- Breakout retest 2024–25 değerlendirmesinde en iyi görünen adaydır; fakat geliştirme beklentisi yalnızca +0,0043R ve güven aralığı sıfırı kapsıyor. 2026 örneklemi 91 işlemle 100 işlem eşiğinin altında ve güven aralığı sıfırı kapsıyor.
- RSI, Asya seansı ve wick-reclaim adayları geliştirme veya değerlendirme dönemlerinde başarısızdır.
- AI lojistik regresyonu %0,60 eşikte hiçbir işlem seçemedi; canlı motora eklenmedi.
- Bu nedenle doğrulanmış bir kazanan seçilmedi; tarihsel kazanma olasılığı boş/UNAVAILABLE kalır. Uygulama sinyalleri araştırma sinyali olarak etiketler.

## Yayın ve test

- GitHub dalı: `research/standalone-gold-app`.
- Son uygulama commit'i: `d293b1120489e93deb61607af580d491bbc82c3c` için ilk hazır preview; kök sayfa yönlendirmesi ve test düzeltmeleri ayrıca kaydedildi.
- Vercel Preview: READY durumunda. Son kök yönlendirme commit'i için yeni preview dağıtımı otomatik oluşturuldu; hazır olduğunda kök URL sade sinyal ekranına yönlendirir.
- GitHub Pages ayrı yayın akışı, GitHub Pages sitesini oluşturma izni nedeniyle başarısız: `Resource not accessible by integration`. Vercel preview bu hatadan bağımsızdır.
- Twelve Data anahtarı Vercel projesinde `TWELVE_DATA_API_KEY` adıyla Preview ve Production hedeflerine tanımlı bir secret değişken olarak mevcut; gizli değer bu rapora yazılmaz. Secret kaydının varlığı, anahtarın geçerli olduğunu tek başına kanıtlamaz. API canlı çağrısıyla doğrulanmalıdır.
- Son test revizyonunda yönlendirme değişikliği eski HTML varsayımlarını bozdu; bu iki testi yeni ürün davranışına göre güncelledim. Güncel test workflow sonucu ayrıca kontrol edilecektir.

## Sonraki güvenilir doğrulama

Twelve Data akışının gerçek cevap verdiğini canlı endpoint üzerinden kontrol etmek; ardından XM'e bağlanmadan, aynı bağımsız veri sağlayıcısıyla birkaç hafta ileri-test günlüğü tutmak. XM komisyonu, swap ve gerçek emir gerçekleşme eşitliği kanıtlanmadıkça bu sonuçlar XM kârlılık garantisi değildir.


## 2026-12-02 follow-up: stable H1-anchored signal levels

- Live planned entry is now anchored to the last completed H1 candle close. The provider's latest 1-minute close is retained separately as `quotePrice` and is used only for the maximum entry-distance gate.
- SL and TP are calculated from the fixed H1-anchored entry, so refreshing the same completed-H1 setup no longer moves the displayed entry, stop, or target levels.
- Signal identity remains tied to the completed H1 setup; a new H1 close creates a new signal identity.
- Validation on commit `bca3eb41a5b2cc6b7eb042cf013512118934a8b2`: 169 tests passed, 0 failed. Vercel Preview deployment is READY at https://quant-pro-terminal-git-research-standalone-gold-app-zlfmtn.vercel.app/gold-edge.html. This is a Preview deployment, not a Production promotion.
- This entry anchoring change does not establish a profitable strategy. The exact live entry model has no validated historical win probability. Candidate research remains research-only: no tested strategy passed the predeclared positive-expectancy evidence gate; do not present any candidate as trade-ready.
- Persistent single-active-trade journaling and automated OHLC outcome reconciliation are not included in this follow-up and remain separate work.
