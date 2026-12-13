# Faza 0 — Mövcud vəziyyət (2026-12-13, read-only analiz)

Serverdə yalnız oxuma əmrləri icra olunub; heç bir fayl, servis və ya data dəyişdirilməyib.

## Server (`pos`)
- Ubuntu 24.04, 7.8 GB RAM, **disk 96 GB-dan 93 GB dolu (97%)**.
- Paylaşılan serverdir: possistem, izgroup, playmint, tortum, curiobot və s. layihələr də buradadır. Hamısı `root` altında işləyir.
- Quraşdırılıb: nginx, Node, pm2, MariaDB 10.11, PostgreSQL 16, PHP 8.3, Docker.

## xanliqlar.az tətbiqi (`/var/www/xanliqlar`)
- Sadə Node serveri (`server.js`, ~750 sətir), **heç bir asılılıq və framework yoxdur**.
- pm2 (`xanliqlar`, root) → `127.0.0.1:3040` → nginx → Cloudflare.
- **Verilənlər bazası yoxdur**: data `data/*.json` fayllarındadır.
- **Git repo deyil**. Versiyalar `releases/` qovluğu + `public` symlink ilə idarə olunur.
- **xanliqlar datası üçün backup tapılmadı** (cron-da yalnız playmint və curiobot backup-ı var).
- Testlər var: `tests/server.test.mjs` (`node --test`).

## Mövcud funksiyalar
| Sahə | Funksiya | Endpoint |
|---|---|---|
| Sayt | Landing səhifə, elan/kampaniya/bidon xəbərdarlığı | `GET /api/site` |
| Admin | Giriş/çıxış, sessiya | `/api/admin/login`, `logout`, `me` |
| Admin | Müştəri siyahısı, yeni müştəri, redaktə/silmə | `/api/admin/customers` |
| Admin | Zəng mərkəzi (follow-up): danışıldı/danışılmadı, nəticə, qeyd, tarixçə, günlük limit | `POST .../followup` |
| Admin | Passiv müştəri (3 ay əməliyyat yoxdur) və bidon riski izləmə | — |
| Admin | Bidon düzəlişi, bidon geri götürmə sorğusu | follow-up əməliyyatları |
| Admin | Sayt məzmununun redaktəsi | `/api/admin/site` |
| Super | İcmal, ayarlar, operator hesabları | `/api/super/overview`, `settings`, `users` |

Rollar: `super` və `operator`. Hazırda **1 istifadəçi** var (super).

**Yoxdur:** sifarişlər, məhsullar, qiymətlər, sürücülər, ödənişlər, anbar qalığı, hesabatlar, mobil API.

## Data
| Fayl | Məzmun | Mənbə |
|---|---|---|
| `customers.json` | 3028 müştəri: ad, telefon, ünvan, bought, paid, debt, bidon sayı | E-sistemdən hər 30 saniyədə kopyalanır |
| `customer-followup.json` | ~700 müştəri üçün zəng tarixçəsi, qeydlər, bidon düzəlişləri | **Yalnız burada** (lokal) |
| `users.json` | 1 hesab + ayarlar | Lokal |
| `site.json` | Sayt məzmunu | Lokal |

## E-sistem inteqrasiyası (`sync-esistem.js`)
- Şirkətin E-sistem hesabı ilə `api.e-sistem.az`-a login olur və `/commerce/customers/?limit=all` oxuyur.
- Bu, E-sistem veb tətbiqinin daxili API-sidir (sorğu `Origin: app.e-sistem.az` başlığı ilə göndərilir), sənədləşdirilmiş rəsmi API deyil.
- Yalnız müştərilər oxunur, bir istiqamətli. Sifariş, ödəniş, sürücü datası heç vaxt çəkilməyib.

## Nəticə
1. **Bütün əməliyyat datası E-sistemdədir.** Öz serverdə yalnız müştəri surəti və zəng tarixçəsi var.
2. Mövcud "admin panel" kiçik zəng mərkəzi alətidir. Sifariş/sürücü/ödəniş backend-i **sıfırdan** qurulmalıdır.
3. Yeni sistem üçün JSON faylları yetərli deyil; PostgreSQL 16 artıq serverdədir.
4. Migrasiya E-sistemin export/API imkanından asılıdır — əsas blocker budur.

## Risklər (indi mövcud)
- Disk 97% dolu: yeni DB və backup-lar üçün yer yoxdur.
- xanliqlar datasının backup-ı yoxdur; `customer-followup.json` itərsə bərpa olunmur.
- Kod git-də deyil.
- pm2 prosesinin mühit dəyişənlərində başqa sessiyadan qalma lazımsız dəyişənlər (tokenlər daxil) var.
- Hər şey root altında, başqa layihələrlə eyni serverdə.
