<p align="center">
  <img src="assets/logo.svg" alt="CreatorDesk Logo" width="84" />
</p>

<h1 align="center">CreatorDesk</h1>

<p align="center">
  <strong>İçerik Üreticileri için Yerel Editöryal Storyboard ve Üretim Stüdyosu</strong><br />
  Teleprompter · Çekim &amp; B-Roll Listesi · Sponsorluk Gelirleri · iCalendar (.ics) · Doğrulamalı ZIP Yedekleme
</p>

<p align="center">
  <a href="README.md">English Documentation</a> ·
  <a href="docs/ARCHITECTURE.md">Mimari</a> ·
  <a href="docs/USER_GUIDE.md">Kullanım Kılavuzu</a> ·
  <a href="CHANGELOG.md">Değişiklik Günlüğü</a>
</p>

---

## Ekran Görüntüleri

| Koyu Tema (TR) — Kanban, Çekim Listesi ve Sponsorluklar | Tam Ekran Teleprompter Stüdyosu |
|---|---|
| ![CreatorDesk Dark TR](docs/screenshots/creatordesk-dark-tr.png) | ![CreatorDesk Teleprompter](docs/screenshots/creatordesk-teleprompter-en.png) |

## Öne Çıkan Özellikler (v1.1.0)

- **Tam Ekran Teleprompter Stüdyo Modu:** `Hook`, `[Bölüm]` etiketli Gövde ve `CTA` bloklarını zamanlı akış kartlarına böler; ayarlanabilir akış hızı (`80–260 K/dk`), punto (`28–64px`), cam yansıtıcılar için **Ayna Modu** (`scaleX(-1)`), canlı süre sayacı, aktif bölüm vurgusu ve klavye kısayolları (`Boşluk`, `↑`/`↓`, `M`, `R`, `Esc`) sunar.
- **Çekim Listesi ve B-Roll Kontrolü:** `A-Roll`, `B-Roll`, `Screen`, `Audio` ve `Overlay` çekimlerini doğrudan senaryo bölümlerine (`Hook`/`Body`/`CTA`) kamera notları ve tamamlanma takibiyle bağlar.
- **Sponsorluk, Teslimat ve Bütçe/Gelir Takibi:** Marka anlaşmalarını (`Lead` -> `Contracted` -> `DraftSent` -> `Approved` -> `Paid`), ücretleri, prodüksiyon giderlerini, teslim tarihlerini ve otomatik Net Gelir özetini takip eder.
- **Yayın Kontrol Listesi Şablonları:** Tek tıkla uygulanabilen yayın kalite kontrol şablonları (`YouTube 16:9 Launch`, `Short-Form Vertical`, `Sponsored Video QC`).
- **RFC 5545 `.ics` Takvim ve Doğrulamalı ZIP Yedekleme:** Planlanmış projeleri ve sponsor teslim tarihlerini `.ics` takvimine aktarır; tüm stüdyoyu SHA-256 ve CRC-32 doğrulamalı `.zip` veya `.json` olarak yedekleyip geri yükler.
- **Sıfır Bağımlılık ve Tam Yerel Gizlilik:** Node.js 24+ yerleşik `node:sqlite` ve `node:zlib` modülleriyle yalnızca `127.0.0.1` üzerinde çalışır; Host/Origin CSRF koruması, %100 EN/TR dil eşitliği ve Açık/Koyu tema içerir.

## Hızlı Başlangıç

```bash
# Örnek stüdyo verisiyle yerel sunucuyu başlat (http://127.0.0.1:43240)
node src/server/index.ts --seed-sample

# 51 birim ve entegrasyon testini çalıştır
npm test

# Gerçek tarayıcı (Edge/Chrome headless) uçtan uca arayüz testini çalıştır
npm run e2e

# Taşınabilir ZIP paketi + SHA256SUMS.txt üret ve boş klasör duman testini çalıştır
npm run package
npm run smoke
```

## Lisans

MIT — ayrıntılar için [LICENSE](LICENSE).
