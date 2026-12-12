# FOSECO · Teknik Bakım Portalı (iOS tema)

Eski portalın (denise.fra1.mystaging.site) tüm içerik ve işlevleri, DeniseTech iOS temasıyla yeniden giydirildi.

- `index.html` — giriş ekranı (Safety Audit / Operatör / Bakım), 9 bölüm, alt sayfalar
- `css/style.css` — tema (sarı duvar kâğıdı, cam kartlar, iPad yan menü / iPhone alt sekme) + portal bileşenleri
- `css/tw.css` — eski koddan gelen Tailwind sınıflarının derlenmiş hâli (CDN gerekmez)
- `js/data.js` — kullanıcılar, hatlar, makineler, 1228 kalem yedek parça kataloğu
- `js/portal.js` — iş mantığı (eski kodun aynısı + kabuk kancaları)
- `js/app.js` — kabuk: #adres yönlendirme, menüler, görünüm/tema (`dt-prefs`), Lucide ikonları
- `js/vendor/` — Chart.js 4.4.7, SheetJS 0.20.3 (yerel kopya)

Yayın: GitHub Pages. PHP gerektiren iki parça eski sunucuda kalır ve `js/data.js` içindeki `API_BASE`
adresinden çağrılır: `sync.php` (ortak veritabanı, cihazlar arası senkron) ve `mail.php` (yönetici e-postaları).
Sunucu adresi değişirse yalnızca `API_BASE` güncellenir.

Tek dosya önizleme: `python3 tools/build-preview.py`
