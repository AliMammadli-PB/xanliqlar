# Yeni sistem — tələblər (istifadəçidən, 2026-12-13)

Faza 1 (arxitektura) bunlara əsaslanacaq.

## Qərarlar (təsdiqlənib)
- Yeni sistem **eyni VPS-də** qalır (ayrıca VPS alınmır).
- Sürücü tətbiqi **offline** da işləməlidir (internet kəsiləndə).
- Verilənlər bazası: JSON yetərli deyil → **PostgreSQL 16** (serverdə artıq var).

## Admin panel (ofis — "xanımlar")
- Müştəri yaradılır → həmçinin **satış/sifariş** yaradılır → **sürücü seçilir**.
- Sifariş yaradılarkən **ərazi (zona)** seçilir (məs. Nərimanov).
- **İstifadəçi/sürücü girişlərini (login + parol) admin paneldən idarə** etmək.
- Ödəniş alınmış / borclu müştəri siyahıları, tarixlə.

## Sürücü tətbiqi (APK)
- Giriş: hesab admin paneldən yaradılır.
- **Getdiyi ünvanları** görmək.
- Müştəriləri siyahı formasında görmək: **ödənişi alınmış / alınmamış**, **borclu / borclu olmayan**, tarix.
- **Ərazi filtri**: sürücü öz ərazisinə (məs. Nərimanov) aid yerləri filtrlə görür.
- Offline iş: sahədə internet olmayanda da siyahı və əməliyyatlar işləsin, sonra sinxron olsun.

## Sürücü tətbiqi — mövcud iş axını (screenshot-lardan)
Menyu: Ana səhifə · Xərclər · Kassa hesabatı · Müştəri ödənişləri · Çıxış.
- **Ana səhifə (Bugünkü sifarişlər):** həftəlik plan (gün seçimi, hər gün sifariş sayı), seçilmiş günün sifarişləri. Filtrlər: **Gözləyən / Tamamlanmış / Ləğv edilən**. Sifariş kartı: müştəri №+ad, məhsul (məs. "Su 19 lt"), status (Tamamlandı), marşrut (Xanlıqlar → rayon, məs. Yasamal), günlük toplam AZN.
- **Xərclər:** sürücü xərc qeydiyyatı; əlavə et → Kassa hesabı, Kateqoriya, Məbləğ, Qeyd.
- **Kassa hesabatı:** şəxs/hesab üzrə nağd; gəlir/xərc/qalıq; "cibdə olan pul"; bir neçə aktiv hesab.
- **Müştəri ödənişləri:** alınan ödənişlərin tarixçəsi.

Əlavə yaranan anlayışlar (data modelinə):
- Kassa hesabları (şəxs üzrə), xərc kateqoriyaları, günlük/həftəlik plan, sifariş statusları, məhsul (19 lt su və s.), marşrut/rayon.

## Zona / ərazi
- Admin sifarişə zona təyin edir; sürücülər zonaya görə filtrlənir.
- Rayon/məhəllə səviyyəsində (Bakı rayonları).

## Rollar (3) və icazələr
Tək APK + admin panel, hər user öz login/parolu ilə.

1. **Super admin** — tam nəzarət: staff yaradır (login/parol, icazələr), zona, məhsul, qiymət, kassa hesabları; hər şeyi görür, hesabatlar.
2. **Müştəri təmsilçisi (satıcı)** — sifariş alır, müştəri yaradır/redaktə edir, sifariş yaradır (sürücüyə təyin və ya avtomatik), müştəri/borc siyahısını görür, sifariş statusunu izləyir.
3. **Sürücü** — öz ərazisinin/təyin olunmuş sifarişlərini görür, ünvan + xəritə, çatdırır (Tamamlandı), bidon dəyişir, ödəniş alır / borc yazır, xərc əlavə edir, öz kassa hesabatını görür.

İcazələr `staff.permissions` (jsonb) ilə super admin tərəfindən dəqiqləşdirilə bilər.

## Tövsiyə olunan sifariş axını ("ən yaxşı funksiya")
1. Satıcı müştərini tapır/yaradır → zona ünvana görə avtomatik təyin olunur (seçmək də olar).
2. Satıcı sifariş yaradır: məhsul(lar), say, plan günü.
3. **Avtomatik təyinat:** sifariş zonaya görə həmin ərazinin sürücüsünə düşür (satıcı istəsə əl ilə dəyişə bilər).
4. Sürücü APK-da bugünkü planı görür (zona filtri), ünvan + Wialon canlı xəritə.
5. Sürücü çatdırır → "Tamamlandı", bidon dəyişimi, ödəniş (nağd → kassa hesabı) və ya borc.
6. Balans avtomatik: sifariş borcu artırır, ödəniş azaldır; kassa hesabatı canlı.

## Dizayn
- Görünüş screenshot-lardakı kimi: **təmiz, kart əsaslı, rounded, sadə mobil UI**, bottom/side menyu, tanış axın (sürücü öyrəşməsin deyə).
- Brend isə **Xanlıqlar**: logo + zümrüd yaşıl (əsas) + Xanlıqlar qırmızısı (vurğu) — E-sistem-in mavi brendi/loqosu DEYİL.
- Dil: Azərbaycan dili.

## GPS tətbiqdə
- Sürücünün yeri Wialon-dan **APK-da da** görünür (təkcə admin paneldə yox).
- Zona əsaslı təyinat: məs. müştəri Nərimanovdadır → Nərimanovda olan/ora təyin sürücüyə düşür; sürücü APK-da öz ərazisinin sifarişlərini görür və çatdırır.

## Wialon GPS inteqrasiyası
- Şirkətin öz Wialon hesabı (hosting.wialon.com) ilə canlı izləmə.
- API: `https://hst-api.wialon.com` (Wialon Remote API).
- Token **serverdə secret faylında** saxlanılır (koda/git-ə YAZILMIR, söhbətdə təkrarlanmır). İstifadəçi tokeni verdi → implementasiyada server env-ə əlavə ediləcək.
- Həm admin paneldə, həm tətbiqdə: "kim harada, nə edir" canlı xəritə/status.

## Hələ açıq
- **E-sistem data export** (ən vacib): migrasiya mənbəyi. Rəsmi export/API alına bilər? (sifariş, ödəniş, sürücü, borc, qalıq tarixçəsi hələ E-sistemdədir).
- Sürücü/ofis əməkdaşı sayı, gündəlik sifariş həcmi.
- Ödəniş: nağd/köçürmə; qəbz lazımdırmı?

## Tətbiq yeniləmə sistemi (self-hosted, xanliqlar serverində)
E-sistemə bənzər öz APK yeniləmə serveri (serverdə `/var/www/pos-updates` nümunəsi var):
- Server APK/AAB release-ləri saxlayır: `app-releases/latest.json` (`version`, `versionCode`, `apkUrl`, `mandatory`, `notes`) + fayllar.
- Endpoint `GET /api/app/version` → latest.json. Tətbiq açılanda və Ayarlarda yoxlayır.
- Yeni versiya varsa: Ayarlarda **"İndi yenilə"** → APK xanliqlar serverindən yüklənir → quraşdırılır (Android installer / in-app update).
- Super admin admin paneldən yeni APK dərc edir, cari versiyanı təyin edir; `mandatory` məcburi yeniləmə üçün.

## Ayarlar ekranı
- **Parametrlər** (super admin): su qiyməti, bidon dəyəri, günlük zəng limiti, zonalar.
- **Tətbiq yeniləməsi**: cari versiya, yeni versiya kartı, "İndi yenilə" düyməsi, avtomatik yoxla.
- Çıxış.

## İşçi idarəsi (super admin)
- **Super admin satıcı və sürücüləri yaradır**: ad, login, parol, rol (sürücü/satıcı/super), zona, icazələr (`staff.permissions`).

## Əhatədən kənar (dəyişməz)
- E-sistem tətbiqinin (app-release.apk) dekompilyasiyası / funksiyalarının sureti.
- E-sistem hesabına parolla giriş.
İş axını yalnız sürücünün canlı göstərməsindən və ekran görüntülərindən öyrənilir.
