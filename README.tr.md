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

## Öne Çıkan Özellikler

- **Tam Ekran Teleprompter:** Kanca, gövde ve kapanışı süreli bloklara böler; gövdedeki `[Bölüm]` bloğa ad verir. Hız (dakikada `80–260` sözcük), punto (`28–64px`), yansıtıcı cam için ayna modu, geçen ve toplam süre, kısayollar (`Boşluk`, `↑`/`↓`, `M`, `R`, `Esc`). Sırası gelen sözcükler, hız değişse de okuma çizgisinde kalır.
- **Çekim Listesi ve B-Roll Kontrolü:** `A-Roll`, `B-Roll`, `Screen`, `Audio` ve `Overlay` çekimlerini doğrudan senaryo bölümlerine (`Hook`/`Body`/`CTA`) kamera notları ve tamamlanma takibiyle bağlar.
- **Sponsorluk ve Gelir Takibi:** Anlaşmaları ilk görüşmeden ödemeye kadar ücret, gider ve teslim tarihiyle izler. Toplamlar her para birimi için ayrı tutulur; farklı para birimleri toplanmaz.
- **Yayın Kontrol Listesi Şablonları:** Tek tıkla uygulanabilen yayın kalite kontrol şablonları (`YouTube 16:9 Launch`, `Short-Form Vertical`, `Sponsored Video QC`).
- **Takvim Dosyası ve Yedek:** Tarihli projeleri ve sponsor teslimlerini `.ics`, planı CSV, bütün stüdyoyu SHA-256 özetli ZIP olarak dışa aktarır. Geri yükleme stüdyoyu değiştirir ya da onunla birleştirir; tek bir kayıt bile bozuksa hiçbir şey değişmez.
- **Sıfır Bağımlılık ve Yerel Çalışma:** Yalnızca Node.js 24+ gerekir; `127.0.0.1` üzerinde, Host ve Origin denetimiyle çalışır. Hesap veya sosyal medya bağlantısı yoktur. Türkçe ve İngilizce, açık ve koyu tema.

## Hızlı Başlangıç

**İndirme:** Taşınabilir ZIP ve `SHA256SUMS.txt` dosyası [sürümler sayfasında](https://github.com/zaferaltun05/creator-desk/releases/latest). ZIP'i açın ve o klasörde `node src/server/index.ts` yazın. Yalnızca Node.js 24 veya üstü gerekir.

```bash
# Örnek stüdyo verisiyle yerel sunucuyu başlat (http://127.0.0.1:43240)
node src/server/index.ts --seed-sample

# 74 birim ve entegrasyon testini çalıştır
npm test

# Gerçek tarayıcı (Edge/Chrome headless) uçtan uca arayüz testini çalıştır
npm run e2e

# Taşınabilir ZIP paketi + SHA256SUMS.txt üret ve boş klasör duman testini çalıştır
npm run package
npm run smoke
```

Verileriniz programın yanındaki `data` klasöründe durur; `--data-dir <klasör>` başka bir klasör seçer.

## Sınırlar

Hiçbir şey yayımlanmaz veya yüklenmez, video dönüştürülmez. Ayrıntılar: [Bilinen Sınırlar](docs/KNOWN_LIMITATIONS.md).

## Nasıl geliştirildi?

CreatorDesk, insan yönlendirmesiyle yapay zekâ kodlama ajanları (Claude Code ve Antigravity) kullanılarak geliştirildi. İnceleme notları: [docs/REVIEW.md](docs/REVIEW.md).

## Lisans

MIT — ayrıntılar için [LICENSE](LICENSE).
