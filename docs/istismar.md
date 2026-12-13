# İstismar bələdçisi — Xanlıqlar yeni sistem

## Ünvanlar
- Tətbiq / admin panel: https://xanliqlar.az/app/ (brauzerdə admin panel, telefonda APK — eyni sistem)
- APK: https://xanliqlar.az/app/releases/xanliqlar-1.0.9.apk (Ayarlar → "Android tətbiqini yüklə")
- Köhnə sayt və köhnə admin (xanliqlar.az) dəyişməyib, paralel işləyir.

## Server (`ssh pos`)
| Nə | Harada |
|---|---|
| Kod | `/var/www/xanliqlar-app` (pm2 prosesi `xanliqlar-app`, port 127.0.0.1:3045) |
| Sirlər | `/var/www/xanliqlar-app/.env` (baza parolu, Wialon tokeni) — yalnız root |
| İlk super admin girişi | `/root/xanliqlar-app-admin.txt` — daxil olub parolu dəyişin, sonra faylı silin |
| Baza | PostgreSQL `xanliqlar` (istifadəçi `xanliqlar_app`) |
| Ehtiyat nüsxə | `/var/backups/xanliqlar/` — hər gecə 03:15, 14 gün (`/etc/cron.d/xanliqlar-backup`) |
| nginx | `xanliqlar` saytında `location /app/`; əvvəlki konfiqurasiya `/root/nginx-xanliqlar.bak-*` |
| APK faylları | `/var/www/xanliqlar-app/releases/` + `latest.json` |

Bərpa: `zcat /var/backups/xanliqlar/xanliqlar-TARİX.sql.gz | sudo -u postgres psql xanliqlar_yeni`

## Wialon GPS
`.env` faylında `WIALON_TOKEN=` sətrinə tokeni yazın, sonra `pm2 restart xanliqlar-app`.
Hər sürücünün "Wialon maşın adı və ya ID" sahəsi İşçilər bölməsində doldurulur.

## Kod yeniləməsi (veb tərəf)
`rsync -a --exclude node_modules --exclude .env --exclude releases backend/ pos:/var/www/xanliqlar-app/` → `ssh pos pm2 restart xanliqlar-app`.
Ekran dəyişiklikləri telefonlara dərhal çatır (APK yeniləməsi lazım deyil).

## Yeni APK versiyası (yalnız qabıq dəyişəndə)
1. `android/AndroidManifest.xml`: `versionCode` +1, `versionName` dəyiş.
2. `android/build.sh` (Ubuntu: `aapt zipalign apksigner dalvik-exchange android-sdk-platform-23 openjdk-17-jdk-headless`), sonra `android/sign.sh`.
3. Super admin: Ayarlar → "Yeni versiya dərc et" (fayl, versiya, kod). Telefonlarda Ayarlar → "İndi yenilə".

**İmza açarı:** `android/keystore/` (git-ə düşmür). İtərsə mövcud tətbiqi yeniləmək mümkün olmaz — ehtiyat nüsxəsini ayrıca təhlükəsiz yerdə saxlayın.

## Yoxlamalar
- `node backend/zones.js` — zona tapma özünü-yoxlaması.
- `backend/test.js` — uçdan-uca API testi (boş test bazasına qarşı: `BASE=… ADMIN_PASS=… node test.js`).

## Müştəri köçürməsi
`node --env-file=.env migrate-customers.js /var/www/xanliqlar/data/customers.json` — təkrar işlədilə bilər, yalnız yeni müştəriləri əlavə edir.
13.12.2026: 3028 müştəri, borc cəmi 48 392.00 ₼ (mənbə ilə eyni). Sifariş/ödəniş tarixçəsi E-sistemdədir — rəsmi export gələndə köçürüləcək.
