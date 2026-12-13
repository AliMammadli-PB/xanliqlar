# İstismar bələdçisi — Xanlıqlar yeni sistem

## Ünvanlar
- Tətbiq / admin panel: https://xanliqlar.az/app/ (brauzerdə admin panel, telefonda APK — eyni sistem)
- APK: https://xanliqlar.az/app/releases/xanliqlar-1.1.0.apk (Ayarlar → "Android tətbiqini yüklə")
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

## Kod yeniləməsi
`rsync -a --exclude node_modules --exclude .env --exclude releases backend/ pos:/var/www/xanliqlar-app/` → `ssh pos pm2 restart xanliqlar-app`.
- **Server və sayt** (brauzerdə açılan panel) dərhal yenilənir.
- **Android tətbiqi (1.1.0-dan):** interfeys APK-nın içindədir, saytdan yüklənmir. Ekran dəyişikliyi telefonlara yalnız yeni APK versiyası ilə çatır; server yalnız məlumat (API) üçündür.

## Yeni APK versiyası
Tələb: JDK 17+, Android SDK (platform 34, build-tools 34); `android/local.properties` → `sdk.dir=…`. İnternet yalnız Gradle asılılıqları üçün lazımdır.
1. `android/build.gradle`: `versionCode` +1, `versionName` dəyiş.
2. `cd android && ./gradlew assembleRelease` → `build/outputs/apk/release/xanliqlar-<versiya>.apk` (imzalı; `backend/public` avtomatik paketə düşür).
3. Super admin: Ayarlar → "Yeni versiya dərc et" (fayl, versiya, kod). Telefonlarda Ayarlar → "İndi yenilə".

Sınaq quruluşu: `./gradlew assembleStaging` — emulyatordan `10.0.2.2:3046` ünvanındakı sınaq serverinə qoşulur (heç vaxt dərc olunmur).

**İmza açarı:** `android/keystore/` (git-ə düşmür; parol `keystore/.kspass`). İtərsə mövcud tətbiqi yeniləmək mümkün olmaz — ehtiyat nüsxəsini ayrıca təhlükəsiz yerdə saxlayın.

## Oflayn iş və sinxronizasiya
- Cihazda IndexedDB bazası var, hər hesab üçün ayrıca: müştərilər və −14…+21 günün sifarişləri (`GET /api/sync`), son açılan ekranların keşi, göndərilməmiş əməliyyatlar.
- İnternetsiz işləyən əməliyyatlar: sifariş yaratmaq, çatdırmaq, ödəniş, xərc, müştəri yaratmaq/dəyişmək. Onlar növbəyə düşür, bağlantı qayıdanda sıra ilə göndərilir (30 saniyədən bir də cəhd olunur).
- Hər əməliyyatın unikal `X-Op-Id` başlığı var; server onu `ops` cədvəlində saxlayır və təkrar gələndə ikinci dəfə icra etmir.
- Toqquşma: sifariş başqa cihazda artıq çatdırılıbsa və ya müştəri o vaxtdan dəyişibsə server 409 qaytarır. Belə əməliyyat silinmir — Daha çox → Sinxronizasiya ekranında "Yenidən cəhd / Mənim variantımı yaz / Ləğv et" seçilir.
- Bu cihazda ilk giriş üçün internet lazımdır; sonra tətbiq internetsiz də açılır. Giriş açarı APK-da Android Keystore ilə şifrələnir.
- Oflayn nüsxədə olmayanlar: zəng mərkəzi, hesabatların təzə rəqəmləri, canlı xəritə, serverdəki ödəniş tarixçəsi.

## Real vaxt
Hər dəyişiklikdən sonra server onlayn cihazlara hadisə göndərir (`/api/rtc/poll` uzun sorğusu) və açıq siyahılar özü yenilənir. Tətbiq arxa fonda açıqdırsa yeni sifariş və gələn zəng sistem bildirişi kimi görünür; tətbiq tam bağlıdırsa bildiriş gəlmir (push xidməti yoxdur).

## Daxili zəng üçün TURN
Serverdə coturn işləyir (`systemctl status coturn`, ayar: `/etc/turnserver.conf`): 3478 portu (UDP və TCP), ötürmə portları UDP 49160–49400, yalnız ictimai ünvanlara ötürür (serverin daxili şəbəkəsi qadağandır). Sərt mobil NAT arxasındakı cihazlar zəngi onun üzərindən qurur.
Tətbiqin `.env` faylında `TURN_URLS` və `TURN_SECRET` var; `TURN_SECRET` coturn-dakı `static-auth-secret` ilə eyni olmalıdır. Server cihazlara 12 saatlıq müvəqqəti parol verir (`GET /api/rtc/ice`). Açarı dəyişəndə hər iki faylı yeniləyin → `systemctl restart coturn && pm2 restart xanliqlar-app`.
Provayder tərəfində firewall qoşulsa bu portlar açıq qalmalıdır.

## Yoxlamalar
- `node backend/zones.js` — zona tapma özünü-yoxlaması.
- `backend/test.js` — uçdan-uca API testi (boş test bazasına qarşı: `BASE=… ADMIN_PASS=… node test.js`).
- `android/maestro/` — emulyatorda uçdan-uca axınlar (sınaq quruluşu + sınaq serveri): `maestro test -e LOGIN=… -e PW=… -e LOGIN2=… -e PW2=… -e BASE=http://127.0.0.1:3046 android/maestro`. 03–06: internetsiz ilk açılış, oflayn sifariş və sinxron, hesab dəyişmə, toqquşma, real vaxt.

## Müştəri köçürməsi
`node --env-file=.env migrate-customers.js /var/www/xanliqlar/data/customers.json` — təkrar işlədilə bilər, yalnız yeni müştəriləri əlavə edir.
13.12.2026: 3028 müştəri, borc cəmi 48 392.00 ₼ (mənbə ilə eyni). Sifariş/ödəniş tarixçəsi E-sistemdədir — rəsmi export gələndə köçürüləcək.
