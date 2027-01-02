# İstismar bələdçisi — Xanlıqlar yeni sistem

## Ünvanlar
- Tətbiq / admin panel: https://xanliqlar.az/app/ (brauzerdə admin panel, telefonda APK — eyni sistem)
- APK: https://xanliqlar.az/app/releases/xanliqlar-1.1.1.apk (Ayarlar → "Android tətbiqini yüklə")
- Köhnə sayt və köhnə admin (xanliqlar.az) dəyişməyib, paralel işləyir.

## Server (`ssh pos`)
| Nə | Harada |
|---|---|
| Server | `/var/www/xanliqlar-app/xanliqlar-server` — Rust-da yazılmış tək icra faylı (pm2 prosesi `xanliqlar-app`, port 127.0.0.1:3045); yanında `public/` (sayt) və `releases/` |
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
Server Rust-dadır (14.12.2026-dan; əvvəl Node.js idi): mənbə `backend/src/`, baza eyni PostgreSQL, API dəyişməyib. VPS-də kompilyator yoxdur — öz kompüterdə yığılır, serverə tək fayl köçürülür:
1. `backend/build.sh` — daxili yoxlamaları işlədir və `backend/xanliqlar-server` faylını yığır (statik; heç nə quraşdırmaq lazım deyil).
2. `rsync -a --exclude target --exclude src --exclude .env --exclude releases backend/ pos:/var/www/xanliqlar-app/` → `ssh pos pm2 restart xanliqlar-app`.

3. Baza sxemi dəyişibsə (`backend/schema.sql`): yenidən başlatmadan əvvəl serverdə `cd /var/www/xanliqlar-app && set -a && . ./.env && set +a && ./xanliqlar-server --init`. Əmr təkrar işlədilə bilər: yalnız çatışmayan sütunları əlavə edir və telefon nömrələrini `+994…` şəklinə salır.

Yalnız sayt (`backend/public/`) dəyişibsə 1-ci addım lazım deyil, amma `pm2 restart` lazımdır (fayl versiyası başlanğıcda hesablanır).
Geri qayıtmaq: köhnə Node.js serveri `/var/backups/xanliqlar/node-server-pre-rust.tgz` arxivindədir (parollar və girişlər hər iki serverdə eynidir).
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
- Hər əməliyyatın unikal `X-Op-Id` başlığı var; server onu `ops` cədvəlində saxlayır və təkrar gələndə ikinci dəfə icra etmir. Qeyd, dəyişiklik və saxlanan cavab bir tranzaksiyadadır: server yarıda dayansa hər şey geri qayıdır və cihaz sonra yenidən göndərir (yarımçıq və ya ilişmiş əməliyyat qalmır).
- Göndərilməmiş əməliyyatlar cihazda iki müstəqil yerdə saxlanır (IndexedDB + localStorage jurnalı); hər yazının nəticəsi yoxlanır, alınmasa istifadəçiyə xəbər verilir. Hesab dəyişəndə yarımçıq sorğuların cavabı atılır, hər hesabın növbəsi özündə qalır.
- Toqquşma: sifariş başqa cihazda artıq çatdırılıbsa və ya müştəri o vaxtdan dəyişibsə server 409 qaytarır. Belə əməliyyat silinmir — Daha çox → Sinxronizasiya ekranında "Yenidən cəhd / Mənim variantımı yaz / Ləğv et" seçilir.
- Bu cihazda ilk giriş üçün internet lazımdır; sonra tətbiq internetsiz də açılır. Giriş açarı APK-da Android Keystore ilə şifrələnir.
- Oflayn nüsxədə olmayanlar: zəng mərkəzi, hesabatların təzə rəqəmləri, canlı xəritə, serverdəki ödəniş tarixçəsi.

## Real vaxt və arxa fon xidməti
Hər dəyişiklikdən sonra server onlayn cihazlara hadisə göndərir (`/api/rtc/poll` uzun sorğusu) və açıq siyahılar özü yenilənir.

**Tətbiq bağlı olanda (1.1.1-dən):** APK-da arxa fon xidməti (`LinkService`) var. Hesaba giriş ediləndə başlayır, tətbiq bağlananda, siyahıdan silinəndə və telefon yenidən başlayanda da işləyir; çıxış ediləndə dayanır. Serverlə ayrıca kanal saxlayır (`/api/rtc/poll?ch=bg`) və:
- gələn zəngi sistemin zəng melodiyası ilə bildirir; toxunanda cavab ekranı açılır, ekran sönülü/kilidlidirsə tam ekran açılır;
- cavabsız qalan zəngi "Buraxılmış zəng", başqasının yaratdığı sifarişi "Yeni sifariş" bildirişi kimi göstərir.

Push xidməti (Google FCM) işlədilmir — hər şey öz serverimizlə gedir. Ona görə bildiriş panelində daimi səssiz "Zəng və sifariş bildirişləri aktivdir" sətri olur (istifadəçi "Arxa fon bağlantısı" kanalını gizlədə bilər). Tətbiq ilk girişdə iki sistem icazəsi istəyir: batareya qənaətindən azad etmək və (Android 14+) tam ekran bildirişi. Bunlar verilməsə telefon uzun müddət hərəkətsiz qalanda bildiriş gecikə bilər. Bəzi istehsalçıların (Xiaomi, Huawei, Samsung) əlavə "avto-başlatma / arxa fonda işləmə" ayarı var — zəng gəlmirsə onu da açın. İstifadəçi tətbiqi sistem ayarlarından "Məcburi dayandır" edərsə xidmət tətbiq yenidən açılana qədər işləmir.

## Daxili zəng üçün TURN
Serverdə coturn işləyir (`systemctl status coturn`, ayar: `/etc/turnserver.conf`): 3478 portu (UDP və TCP), ötürmə portları UDP 49160–49400, yalnız ictimai ünvanlara ötürür (serverin daxili şəbəkəsi qadağandır). Sərt mobil NAT arxasındakı cihazlar zəngi onun üzərindən qurur.
Tətbiqin `.env` faylında `TURN_URLS` və `TURN_SECRET` var; `TURN_SECRET` coturn-dakı `static-auth-secret` ilə eyni olmalıdır. Server cihazlara 12 saatlıq müvəqqəti parol verir (`GET /api/rtc/ice`). Açarı dəyişəndə hər iki faylı yeniləyin → `systemctl restart coturn && pm2 restart xanliqlar-app`.
Provayder tərəfində firewall qoşulsa bu portlar açıq qalmalıdır.

## İnterfeys (dizayn sistemi v3, 1.1.2)
- Rənglər, ölçülər və komponentlər `backend/public/app.css`-dədir; açıq və tünd tema eyni dəyişənlərin iki dəstidir (zümrüd yaşılı, antrasit, qırıq ağ). Yeni rəng lazım olanda dəyişən əlavə edin, ekranda hərfi rəng yazmayın.
- Yazı yalnız iki çəkidədir: 400 və 500 (`fonts/sans-400.woff2`, `sans-500.woff2` — Noto Sans, "ə" və "₼" daxil alt dəst). Başqa çəki yazılsa da 500 göstərilir.
- İkonlar bir xətt dəstidir: `index.html`-dəki `<symbol>`-lar, koddan `ic('ad')`. Şəkil ikon istifadə olunmur.
- Təkrar işlənən hissələr `js/shell.js`-dədir: `hero` (əsas göstərici lövhəsi), `empty` (boş vəziyyət), `pickChip` + `choose` (süzgəc çipi və alt vərəqdə seçim), skeletlər (`SK`).
- Alt menyu 56 px-dir və klaviatura açılanda gizlənir. Düymə mətni sığmayanda iki sətrə keçir, yan-yana düymələr dar ekranda alt-alta düzülür.

## 1.2.0-da iş qaydaları
- **Sürücünün zonaları:** İşçilər → sürücü → bir neçə zona seçilir (`staff.zone_ids`; `zone_id` birincisidir, köhnə tətbiqlər üçün qalır). Sürücü bu zonaların müştərilərini görür, sürücüsüz yaradılan sifariş zonaya görə ona düşür.
- **Sifarişdə hüquqlar:** sürücü öz gözləyən sifarişində yalnız sayı və plan gününü dəyişir. Ləğv, bərpa, sürücü dəyişmə və silmə "Bütün sifarişlər" icazəsi ilədir.
- **Çatdırılmış sifarişin ləğvi və ya silinməsi** çatdırmanı geri qaytarır: həmin sifarişə yazılmış ödəniş silinir (sürücünün kassası da azalır), müştərinin bidon sayı əvvəlki halına qayıdır (`orders.returned`). Silinən sifariş bərpa olunmur.
- **Satışsız tapşırıq** (`orders.pickup`): Yeni sifariş → "Satışsız — yalnız boş bidon götürmə". Məhsul və məbləğ yoxdur; sürücü «Neçə bidon təhvil aldınız?» xanasını doldurub bağlayır (boş buraxmaq olmur). Müştəridəki bidon sıfırlanır (1.7.11: `returned` = götürülən, `canister_total: 0`; həmin gedişdə su da verilibsə, yalnız o qalır); ləğvdə əvvəlki say qayıdır.
- **Telefon:** bir müştəridə bir neçə nömrə ola bilər (bir sütunda, vergüllə). Yazılan nömrə `+994XXXXXXXXX` şəklinə salınır; axtarış `050…`, `50…` və `+99450…` yazılışlarının hamısını tapır. Əlavə nömrənin altında kimə aid olduğu (ad) yazılır (1.7.14; `customers.phone_names`, {rəqəmlər: ad}); ad kartda və zəng pəncərəsində görünür, müştəri və sifariş axtarışında da tapılır.
- **Ünvan → Waze:** Waze keçidi olduğu kimi açılır. Keçid yoxdursa və ünvanda koordinat varsa (`40°23'17.4"N 49°48'12.3"E` və ya `40.38, 49.80`), Waze həmin nöqtəyə yol göstərir; yoxdursa ünvan mətni Waze-də axtarılır. "Xəritə keçidi" xanasına paylaşılan mətn bütöv yapışdırıla bilər — yalnız keçid saxlanır. Qısa Google keçidləri (`maps.app.goo.gl`) koordinatsızdır, ona görə Google Maps-də açılır.

## İşçi hesabları və rollar (1.2.1)
- **Boss** — tək əsas hesab. Hər hesabı, o cümlədən super adminləri yaradır, dəyişir və silir. Tətbiqdən yaradılmır və silinmir; `--init` boss yoxdursa ən köhnə aktiv super admini boss edir. Başqa hesaba keçirmək: bazada `UPDATE staff SET role = 'super' WHERE role = 'boss'; UPDATE staff SET role = 'boss' WHERE login = '…';`.
- **Super admin** — bütün bölmələri görür, yalnız satıcı və sürücü hesablarını yaradır, dəyişir və silir. Super admin yarada, başqa super admini və boss-u dəyişə bilmir.
- **Satıcı və sürücü** işçi hesablarına toxuna bilmir. Heç kim öz hesabını silə bilmir.
- **Silmə:** hesab siyahılardan çıxır, girişləri bağlanır və bərpa olunmur; sətir bazada qalır (`staff.deleted`), çünki sifariş, ödəniş və zəng tarixçəsi ona bağlıdır. Sürücünün gözləyən sifarişləri sürücüsüz qalır. Login boşalır və yenidən istifadə oluna bilər.

## 1.3.0-da iş qaydaları
- **Xüsusi qiymət:** sifarişdə "qiymət" düyməsi yalnız boss və super admində var. Yazılan qiymət həmin müştəri üçün yadda qalır (`customer_prices`) və növbəti sifarişlərində avtomatik çıxır; standart qiymətə qaytaranda xüsusi qiymət silinir. Köhnə sifarişlər dəyişmir.
- **Xərc kateqoriyaları:** Xərc əlavə et ekranında boss/super admin "Yeni kateqoriya" və "sil" ilə siyahını dəyişir (`settings.expense_cats`).
- **Xərcin düzəlişi:** Kassa hesabatında (işçinin kassası seçilməklə) xərcə və ya təhvilə toxunub məbləği, kateqoriyanı dəyişmək və ya silmək — yalnız boss/super admin.
- **Sifarişdə yeni müştəri:** müştəri seçimi ekranında "Yeni müştəri" — saxlanandan sonra birbaşa sifarişə düşür.
- **Sürücünün gördüyü müştərilər:** müştəri və borc siyahısında yalnız ona təyin olunmuş (ləğv olunmamış, son 30 gündən bu yana) sifarişlərin müştəriləri. Zonalar yalnız avtomatik təyinat üçündür.

## Anbar (1.3.0)
- **Anbardar** rolu (`warehouse`) yalnız Anbar bölməsini görür; boss və super admin də anbarı tam görür. İstənilən işçiyə "Anbar" icazəsi ayrıca verilə bilər.
- **Mal qəbulu** qalığı artırır. **Satış tamamlananda** qalıq özü azalır; sifariş ləğv olunanda və ya silinəndə geri qayıdır. Qalıq hər məhsulun ilk qəbulundan sonrakı satışlara görə hesablanır, ona görə işə başlamazdan əvvəl anbardakı faktiki sayı "Mal qəbulu" kimi yazın.
- **Sürücü su götürür** (1.7.12): anbardar sürücünü və götürdüyü dolu bidonun sayını yazır ("Satılmayanı qaytarır" — geri verdiyi). Cədvəl hər sürücü üçün götürdüyünü, satdığını və maşında qalanı göstərir. Götürmə yazılan sürücüdə anbar qalığı götürəndə azalır, satışda ikinci dəfə azalmır; götürmə yazılmayan sürücüdə əvvəlki kimi satışda. "Artıq satıb" — götürmənin bir hissəsi yazılmayıb. Bazada: `stock_moves.kind = 'load'`, `qty` anbara təsirdir (götürmə mənfi).
- **Sayım düzəlişi** (məhsula toxunub faktiki qalığı yazmaq) və səhv hərəkətin silinməsi — yalnız boss/super admin.
- **Boş bidon qəbulu:** anbardar sürücünün təhvil verdiyi sayı yazır. Cədvəl hər sürücü üçün müştərilərdən götürdüyünü (çatdırmada yazılan "qaytarılan bidon"), anbara verdiyini göstərir (bu gün / 7 gün / 30 gün). Sağdakı rəqəm bütün dövr üzrə hələ təhvil verilməmiş bidondur (1.6.0). "Sürücüsüz satışlar" sətri sürücü təyin edilməmiş satışların bidonlarıdır.
- **Boş bidon göndər** (1.6.0): doluma və ya zavoda gedən boş bidon anbar qalığından çıxılır; qalıqdan çox göndərmək olmur. Boss "Qalıq" siyahısında boş bidonun sayını da düzəldə bilir.
- Anbar yalnız onlayn işləyir (oflayn növbə yoxdur).

## Müştərinin bir neçə ünvanı (1.4.0)
- Müştəri bir qeyddir: əsas ünvan `customers.address` və s. sütunlarda, əlavə ünvanlar `customers.addresses` (jsonb: ünvan, keçid, zona; ən çox 10). Zona hər ünvandan avtomatik tapılır.
- Sifariş yaradanda müştərinin ünvanları siyahı kimi çıxır, seçilən ünvan sifarişdə `orders.address/address_url` kimi donur (müştərinin ünvanı sonra dəyişsə də sifariş qalır). Yeni satışda zona həmişə «Avtomatik» açılır (1.7.13): server seçilmiş ünvanın zonasını, kartda zona yoxdursa ünvandan tapılanı yazır; əl ilə seçilən zona həmin satışa yazılır (kartda zona yoxdursa, karta da). Sürücüyə həmin ünvan və Waze keçidi görünür.
- Gözləyən sifarişin ünvanı və xəritə keçidi sifariş kartında dəyişir (1.6.2): yalnız həmin sifarişə yazılır, mətn dəyişibsə zona yenidən tapılır; müştərinin kartında keçid boşdursa ora da düşür.

- **1.4.1:** sifarişi yalnız "Bütün sifarişlər" icazəsi olanlar (admin, satıcı) yaradır; sürücü öz sifarişini çatdırır, gününü və sayını dəyişir, amma yenisini yarada bilmir.

## Köhnə admin paneldən keçid (1.5.0)
- Köhnə panel (xanliqlar.az-ın gizli admin yolu, port 3040) ayrı sistemdir: `customers.json` + `customer-followup.json`, telefon tətbiqi ilə əlaqəsi yoxdur. Satıcılar `https://xanliqlar.az/app/` ünvanında işləməlidir.
- Zəng qeydləri: `./xanliqlar-server --import-followups /var/www/xanliqlar/data/customer-followup.json` (təkrar işlədilə bilər, hər qeyd bir dəfə yazılır; bidon düzəlişləri də tətbiq olunur). Müştəri kartında "Zənglər" bölməsində görünür.
- Oflayn nüsxə ən çox 30 saniyədə bir yenilənir; aralıqda gələn dəyişiklik buraxılmır, növbəti yenilənməyə qalır.

## Eyni hesab bir neçə cihazda (1.5.1)
- Real vaxt növbəsi cihaza görədir (giriş + pəncərə nişanı `d`), hesaba görə yox: eyni hesab telefonda və paneldə birlikdə açıq olanda dəyişiklik hər ikisinə çatır. 1.5.1-dən əvvəl xəbəri yalnız biri alırdı.
- Zəng hesabın bütün cihazlarında çalır; birində cavab veriləndə o birilər susur.
- Axtarış açıq olanda siyahı, açıq sifariş kartı isə başqa cihazda dəyişəndə özü yenilənir.

## Saytın admin paneli eyni bazadadır
- Saytın (Node) paneli müştəriləri `GET /api/panel/customers`-dən oxuyur; yaratma, redaktə, silmə və zəng qeydləri də bu serverə yazılır, telefon dərhal görür.
- Açar: `.env` → `PANEL_KEY` (ən azı 32 simvol) və eyni dəyər `/etc/xanliqlar/panel-key` (0600). Açar yalnız serverin daxilindən işləyir (nginx-dən gələn sorğu qəbul edilmir), yalnız müştəri və zəng icazəsi var.
- Panelin öz faylında yalnız zəng statusları və E-sistem dövrünün alış/ödəniş məbləğləri qalır.

## Tətbiqin ekranları sayt panelində (1.5.2)
- Saytın admin panelində Satışlar, Borclar, Kassa və xərclər, Canlı xəritə, Anbar, Hesabatlar, İcmal, Daxili zəng bölmələri `/app/?embed=1` çərçivəsidir: eyni kod, eyni baza.
- Ayrıca giriş yoxdur: panel `POST /api/panel/session` ilə 12 saatlıq açar alır. Hər panel istifadəçisi üçün "İşçilər"də `sayt:<id>` loginli satıcı hesabı yaranır (parolsuz, birbaşa giriş mümkün deyil); satış və kassa onun adına yazılır.
- Tətbiqdə ("İşçilər") yaradılan boss, super admin və satıcı eyni login və parolla panelə də girir (`POST /api/panel/login`). Satış öz adına yazılır, ikinci `sayt:` hesabı yaranmır. Söndürüləndə, silinəndə, rolu və ya parolu dəyişəndə paneldən dərhal çıxır. Sürücü və anbardar panelə girmir, yalnız `/app/`.
- Hüquqları boss "İşçilər"dən dəyişir; hesab söndürülsə və ya silinsə paneldə satış bölməsi bağlanır. İşçi, məhsul, qiymət və parametrlər yalnız boss/super hesabındadır.
- Yeni satışda "Yeni müştəri yarat" düyməsi: yaradılan müştəri satışa özü düşür.

## Yeni satış, xərc şablonu, bidon hesabı (1.6.0)
- Yeni satış bir ekrandadır. Müştəri xanasına yazılan ad siyahıdan seçilməsə yeni müştəri yaranır; eyni telefon varsa mövcud müştəri təklif olunur.
- Satışda dəyişdirilən ünvan və xəritə keçidi (seçilmiş ünvan əlavədirsə, həmin əlavə ünvan), telefon və bidon sayı müştərinin kartına da düşür (1.7.12; `customers_edit` icazəsi olanda, yoxdursa yalnız satışa yazılır). Boşaldılmış ünvan xanası kartı silmir; ünvan mətni dəyişməyibsə boşaldılmış keçid də kartda qalır. Əvvəlki ünvan "Dəyişikliklər" jurnalındadır.
- "İndi ödənilən məbləğ" satışı yazan adamın kassasına düşür (`payments.order_id`), sürücü yalnız qalanı alır. Satış ləğv ediləndə və ya silinəndə bu ödəniş də silinir.
- Xərc şablonları `expense_templates` cədvəlindədir, hamı üçün ortaqdır; silmək — yaradan adam və ya boss.
- Müştərinin bidonu = əvvəlki + satılan − qaytarılan (0-dan aşağı düşmür). Faktiki dəyişmə `orders.bidon_delta`-da saxlanır və ləğvdə eynisi geri alınır. Çatdırma `updated_at`-i də yeniləyir ki, köhnə açıq kart bidon sayının üstünə yazmasın.
- Yerləşdirəndə `./xanliqlar-server --init` lazımdır (yeni cədvəl və sütun).

## Telefon və sayt paneli bərabərdir (1.6.1)
- Paneldə «Yeni müştəri» və «Redaktə et» tətbiqin öz formasını açır (1.7.11): bir neçə ünvan və telefon, zona, daimi sifariş. Panelin ayrıca redaktə forması yoxdur.
- Panelin admini tətbiqdə super admindir: boş bidonun sayı, hərəkətin silinməsi, işçilər, məhsullar, zonalar, ayarlar paneldə də var. Operatorlar satıcı hüququnda qalır. Admini məhdudlaşdırmaq üçün boss onun `sayt:…` hesabını söndürür; super admin hesablarını yalnız boss idarə edir.
- Daxili admin hesabında idarəetmə yalnız panelin parolu dəyişəndən sonra açılır (Sayt məzmunu → Panelin parolu; heş `data/admin-pass.json`-dadır). Girişdə bir ünvandan 10 dəqiqədə 10 səhv cəhdə icazə var.
- **Satışda qiyməti dəyişmək** ayrıca icazədir (`prices`): panelin admininə həmişə verilir (parol şərti yoxdur), boss istənilən işçiyə "İşçilər"dən verə bilər. Dəyişən qiymət həmin müştəri üçün yadda qalır; məhsulun ümumi qiyməti yalnız boss/super admindədir.
- Telefonda "Zəng planı və bidon toplama" və "Sayt məzmunu" saytın öz məlumatıdır: `/api/site/*` sorğuları Node saytına ötürülür (`SITE_API`, açar `PANEL_KEY`). Yalnız onlayn işləyir.
- Telefonun zəng mərkəzində yazılan qeydlər panelin tarixçəsində də görünür.
- Panel istifadəçiləri (operatorlar) və panelin zəng limiti yalnız saytın super admin səhifəsindən idarə olunur.

## 1.6.2
- Xəritə keçidi heç vaxt özü silinmir: yeni satışda ünvan dəyişəndə yalnız xəbərdarlıq çıxır; `PUT /api/customers` keçidi yalnız `address_url` sahəsi göndəriləndə dəyişir.
- Müştəri kartında ünvan dəyişəndə zona "Avtomatik"ə qayıdır (əl ilə seçmək olar).
- Sifariş kartında say və ya qiymət dəyişəndə məbləğ, alınacaq pul və qaytarılan bidon dərhal yenilənir; saxlanmamış dəyişiklik "Çatdırıldı" basanda özü yazılır (oflayn da).
- Bildiriş siyahısı son 3 günün sifarişləridir və kəsilmir (əvvəl 20 ilə kəsilirdi: biri ləğv olunanda köhnə sifariş "yeni" kimi təkrar bildirilirdi). Sürücü yalnız ona təyin olunmuş sifarişləri alır.

## 1.7.0
- **Koordinat:** müştərinin Waze linkində (`waze.com/ul/h<geohash>`) və Google linkində (`@lat,lng`) yer var; `customers.lat/lng` hər yazıda və server açılanda yenilənir.
- **Zona:** koordinat varsa 3 km içində ən yaxın 7 zonalı müştərinin çoxluğu (ən azı 3), yoxdursa ünvandakı açar sözlər. `./xanliqlar-server --fill-zones` yalnız zonasız müştəriləri doldurur (zonası olan müştərilərdə yoxlama: 90% eyni).
- **Marşrut:** Sifarişlər → "Marşrut" (günün gözləyən, linkli sifarişləri): ən yaxın qonşu + 2-opt, Google Maps-də 10 ünvanlıq keçidlər (başlanğıc — telefonun yeri).
- **Müştərilər xəritədə**, **Vaxtı çatanlar** (son çatdırılan + öz orta aralığı və ya daimi gün; WhatsApp hazır mətnlə), **Gün sonu** (sürücü üzrə çatdırma, pul, boş bidon).
- **Daimi sifariş:** müştəri kartında "hər N gündə M bidon". Server hər 30 dəqiqədə yoxlayır: son sifarişdən (ləğv daxil) N gün keçib və gözləyən yoxdursa bu günə sifariş yaradır, zonanın sürücüsünə təyin edir (qeyd "Daimi sifariş").
- **Jurnal** (`audit`): GET-dən başqa hər uğurlu əməliyyat — kim, nə, nə vaxt; silinəndə əvvəlki vəziyyət. Parol və şəkil yazılmır. 1 il saxlanır. Yalnız boss/super admin.
- **Təkrar müştərilər:** eyni telefon (son 9 rəqəm). Birləşdirmə sifariş, ödəniş, zəng, xüsusi qiyməti köçürür, bidon və açılış borcunu toplayır, ünvanları əlavə ünvan edir; ikinci kart passiv, `merged_into` ilə. Saytın panelindəki köhnə zəng qeydləri ikinci kartın nömrəsində qalır.
- **Sifarişin şəkli** (`order_photos`, ≤1280 px JPEG): kamera və ya qalereya (APK-da fayl seçimi 1.7.0 qabığındadır).
- **Saytdan sifariş:** xanliqlar.az səbət formasında WhatsApp ilə yanaşı `POST /api/order-request` (bir ünvandan 10 dəqiqədə 5, eyni nömrədən 30 dəqiqədə bir sorğu) → `order_requests` → Sifarişlər siyahısında banner və "Saytdan sifarişlər".
- **Panel:** admin hesabına idarəetmə parol dəyişmədən açılır (sahibin qərarı, 19.12.2026).

## 1.7.1
- **Ehtiyat nüsxə telefona:** Ayarlar → "Ehtiyat nüsxəni yüklə" (boss/super admin, panelin admini də). Server 5 dəqiqəlik açar verir (`POST /api/backup`), `GET /api/backup/file?t=` təzə `pg_dump` + saytın `data/` qovluğunu tar.gz kimi qaytarır. Bərpa: `pg_restore --clean -d xanliqlar xanliqlar-baza.dump`. Google Drive istifadə olunmur (sahibin qərarı).
- **Wialon maşını:** İşçi formasında maşın adları Wialon siyahısından seçilir.
- **Bidon girovu:** yeni satışda "Bidon girovu" (Ayarlar → "Bidon dəyəri" × say) sifarişin məbləğinə əlavə olunur (`orders.deposit`, `deposit_amount`); çatdırılanda müştərinin `deposit_count`-u artır, geri alınanda azalır. Müştəri kartında "girovu qaytar": pul işçinin kassasından xərc kimi çıxır ("Girov qaytarma").
- **Zəng mərkəzi:** satıcıya verilən müştəri 10 dəqiqə başqa satıcıya verilmir (yaddaşda; server yenidən başlayanda sıfırlanır).
- **Anbar internetsiz:** yazılar növbəyə düşür, internet qayıdanda göndərilir.

## 1.7.2
- **Kassa düymələri:** yuxarıda Ödənişlər · Xərclər · Təhvil · Hamısı düymələri (hər birində cəm); basanda siyahı dəyişir. Dövr seçimi (bu gün / 7 / 30 gün / hamısı), yazılar günlərə bölünür (müştəri, sifariş #, ünvan, qeyd, vaxt). Admin istənilən işçinin (sürücü, satıcı, sayt admini) kassasını seçir. `GET /api/cash?days=` (yoxdursa 30 gün, `all` — hamısı, ən çox 3000 yazı).

## 1.7.3
- **Müştəridə bidon:** çatdırmada sürücü götürdüyü boşları yazanda ekranda «Müştəridə bidon: 4 → 6» görünür; çatdırma bağlananda say müştərinin kartına özü yazılır (əvvəlki + verilən dolu − götürülən boş). Müştəri siyahısında hər sətirdə bidon sayı, çatdırılmış sifarişdə «Müştəridə indi bidon».
- **Satışda axtarış:** Sifarişlər ekranının yuxarısında axtarış — ad, telefon, ünvan, sifariş və ya müştəri nömrəsi, bütün günlər üzrə (ən çox 500, ən yenisi əvvəl). Nəticə müştəri üzrə qruplaşır, hər alışın tarixi görünür (1.7.13); sürücü və zona süzgəci axtarışa təsir etmir. `GET /api/orders?q=&from=&to=`.
- **Tarix aralığı** (1.7.13): axtarışın altındakı «Tarix aralığı» — iki tarix arasındakı bütün sifarişlər gün üzrə, cəmlər, sürücülər və status süzgəci ilə. Axtarışla birlikdə də işləyir; × həftə görünüşünə qaytarır. İnternetsiz yalnız cihazdakı son 14 gün.
- **Tək palitra:** tünd tema və tema seçimi silindi; tətbiq hər telefonda və sayt panelində eyni açıq fondadır (#f6f4ef). Sayt panelinin admin.css-i də bu palitraya keçdi.

## 1.7.4
- **İş vaxtı:** İşçilər → işçi → «İş vaxtı» (məs. 07:00–18:00, gecəyə keçə bilər). Bunu boss və super admin təyin edir. Bu vaxtdan kənar sifariş bildirişləri telefonda səssiz kanala düşür («İş vaxtından kənar»). Zənglər yenə də səslə çalır. Boş qalsa, bildiriş həmişə səslidir.
- **Səsli mesaj:** İşçilər ekranında «Kimə» seçilir, mətn yazılır və «Göndər və oxut» basılır (`POST /api/say`, yalnız admin). İşçinin telefonunda (1.7.4+, arxa fon xidməti) alarm səsi sona qədər açılır, mətn oxunur, sonra səs əvvəlki həddinə qayıdır, bildiriş də qalır. Səs telefonun öz mətndən nitq mühərriki ilə yaranır. Google mühərrikində Azərbaycan dili yoxdur, ona görə tətbiq türk səsinə keçir.
- **Masaüstü pəncərəsi (parolsuz):** `say.html`. Açar `.env`-də `SAY_KEY`-dir və yalnız `GET /api/say/staff` və `POST /api/say` üçün keçərlidir. Başqa bütün yollar bu açarla 403 qaytarır. Masaüstü nişanı `~/.config/xanliqlar/say.sh` faylını işə salır. O, açarı `say-key` faylından (600) oxuyub Chrome-u `--app` rejimində `say.html#k=…` ilə açır. Səhifə açarı localStorage-a yazır və ünvandan silir. Açarı dəyişmək üçün `.env`-də `SAY_KEY` yeni dəyərlə əvəz edilir, `pm2 restart xanliqlar-app` edilir, `say-key` faylı da yenilənir.

## Yoxlamalar
- `cargo test` (`backend/` içində) — zona tapma, GPS gün təhlili, tarix və ədəd çevirmələrinin özünü-yoxlaması.
- `backend/test.js` — uçdan-uca API testi (boş test bazasına qarşı: `BASE=… ADMIN_PASS=… node test.js`).
- `android/maestro/` — emulyatorda uçdan-uca axınlar (sınaq quruluşu + sınaq serveri): `maestro test -e LOGIN=… -e PW=… -e LOGIN2=… -e PW2=… -e BASE=http://127.0.0.1:3046 android/maestro`. 03–08: internetsiz ilk açılış, oflayn sifariş və sinxron, hesab dəyişmə, toqquşma, real vaxt, bağlı tətbiqdə gələn zəng, 1.2.0 yenilikləri, işçi silmə ekranı (08 üçün sınaq bazasında bu günə gözləyən və çatdırılmış sifariş olmalıdır). Əvvəlcə: `adb shell dumpsys deviceidle whitelist +az.xanliqlar.app` və `adb shell appops set az.xanliqlar.app USE_FULL_SCREEN_INTENT allow` (sistem pəncərələri axını kəsməsin). 07 zamanı eyni hesabla başqa açıq sessiya (məs. brauzer) olmasın — zəngi o tutur.

## Müştəri köçürməsi
`./xanliqlar-server --migrate-customers /var/www/xanliqlar/data/customers.json` — təkrar işlədilə bilər, yalnız yeni müştəriləri əlavə edir.
13.12.2026: 3028 müştəri, borc cəmi 48 392.00 ₼ (mənbə ilə eyni). Sifariş/ödəniş tarixçəsi E-sistemdədir — rəsmi export gələndə köçürüləcək.
- **Hesabat dövrü (1.7.15):** Gün (tarix və istəyə görə saatdan–saata), Həftə (seçilmiş günlə bitən 7 gün), Ay və İl (təqvim üzrə), Aralıq (tarix və saatdan tarix və saata). `GET /api/reports?from=&to=&t1=&t2=`; köhnə `period=` sorğusu əvvəlki kimi işləyir. Saat yazılanda satış `completed_at`, saatsız `plan_date` üzrə sayılır; gəlir `paid_at`, xərc `spent_at` üzrə. 62 gündən uzun dövrdə qrafik aylar üzrədir.
- **Sayt panelinin menyusu (2026-12-30):** kənarda daim ikon zolağı (telefondakı ikonlar, `/app/art/r105/`), üstünə gələndə adlar açılır. «Bütün bölmələr» telefondakı «Daha çox» siyahısını, «+ İşçi» yeni işçi formasını açır.
- **Xərcin qəbzi (1.7.16):** işçi və sürücü xərci yalnız yerində kamera ilə çəkilmiş qəbzlə yaza bilir (qalereya yoxdur); boss və super admin üçün istəyə görədir, təhvildə tələb olunmur. Şəkil, telefonun yeri (`lat`, `lng`, `acc`) və çəkilmə vaxtı `expense_photos` cədvəlindədir, xərclə bir sorğuda gedir (internetsiz növbəyə düşür). Yer icazəsi verilməyibsə şəkil qəbul olunmur; GPS tapmasa «yer tapılmadı» yazılır. Köhnə versiyadan gələn şəkilsiz xərc itmir, «qəbz yoxdur» kimi görünür. Baxış: Kassa → xərcə toxunmaq; hamısı — Kassa → «Qəbzlər xəritədə» (`GET /api/receipts`, yalnız boss və super admin).
- **1.7.17:** bildiriş şəxsidir: sifariş yalnız təyin olunduğu sürücüyə, buraxılmış zəng zəng edilən adama gedir (boss və super admin də yalnız özününkünü alır; saytdan gələn sifariş satış icazəsi olanlara). Telefonda hesab dəyişəndə əvvəlki adamın bildirişləri silinir. Kateqoriyanın adında «maaş» və ya «avans» varsa, qəbz tələb olunmur. Sifarişin «Qeyd»i sonradan dəyişir (`PUT /api/orders/:id`, `note`), siyahıda da görünür. Eyni nömrə ilə ayrıca müştəri yaratmaq olar. Müştərilər və Zəng planı yenilənəndə, kartdan qayıdanda siyahı yerində qalır (`GET /api/customers?limit=`).
