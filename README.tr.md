# CreatorDesk — Editöryal Storyboard

> **TypeScript**, **Node.js** ve **SQLite** ile geliştirilmiş, hesap/OAuth gerektirmeyen yerel içerik üretici çalışma merkezi — Kanban üretim aşamaları, içerik takvimi, fikir havuzu, canlı WPM süreli senaryo editörü, platform ölçü denetimi ve CSV dışa aktarma.

English documentation: [README.md](README.md)

![CreatorDesk Açık Arayüz (EN)](docs/screenshots/creatordesk-light-en.png)

## Özellikler
- **6 Aşamalı Üretim Kanban Panosu:** `Idea → Scripting → Filming → Editing → Ready → Published` akışı ve platform filtreleri (`YouTube`, `TikTok`, `Instagram`).
- **İçerik Takvimi ve CSV Raporu:** Yayın tarihlerini planlayın ve Excel uyumlu UTF-8 BOM CSV olarak dışa aktarın.
- **Fikir Havuzu:** Fikirleri tek tıkla aktif projeye dönüştürün.
- **Senaryo ve Prompt Alanı:** `Hook / Body / CTA` bölümleri ve canlı konuşma süresi tahmini.
- **Platform Ölçü Denetimi:** YouTube (`16:9`), TikTok/Reels (`9:16`) ve Instagram (`4:5`) çözünürlük kontrolü.

![CreatorDesk Koyu Arayüz (TR)](docs/screenshots/creatordesk-dark-tr.png)

## Hızlı Başlangıç
```powershell
npm test
node src/server/index.ts --port 43240 --seed-sample
```

## Lisans
[MIT](LICENSE)
