# Funksiya xəritəsi (A–Z) — xanliqlar.az admin + tətbiq

Prinsip: admin paneldə edilən hər şey (icazə verilibsə) tətbiqdə də edilə bilsin. İcazələr `staff.permissions` ilə super admin tərəfindən verilir.

## Rol × giriş
| Rol | Admin panel (web) | Tətbiq (APK) |
|---|---|---|
| Super admin | ✓ tam | ✓ tam |
| Satıcı (müştəri təmsilçisi) | ✓ (icazəyə görə) | ✓ (icazəyə görə) |
| Sürücü | — | ✓ |

## A. Müştərilər
- Siyahı: axtarış (ad/telefon), zona filtri, aktiv/passiv, **borclu/borcsuz**, ödənilmiş/ödənilməmiş, tarixə görə sıralama.
- Müştəri yaratmaq / redaktə / silmə (soft-delete).
- Müştəri kartı: əlaqə, ünvan + xəritə keçidi, bidon sayı, balans/borc, sifariş və ödəniş tarixçəsi.
- Mövcud (saxlanılır): passiv müştəri (3 ay əməliyyat yoxdursa), bidon riski izləmə.

## B. Zəng mərkəzi (follow-up — mövcud funksiya saxlanılır)
- Danışıldı / danışılmadı, danışıq nəticəsi (sifariş verəcək, fikirləşəcək, sonra zəng, imtina, nömrə səhv, bidon qaytaracaq, digər).
- Qeyd + tarixçə, günlük zəng limiti, danışan şəxs.
- Bidon düzəlişi, bidon geri götürmə sorğusu / tamamlama.

## C. Sifarişlər
- Yaratmaq: müştəri + məhsul(lar) + say + plan günü + zona (ünvandan avtomatik) + sürücü (zonaya görə avtomatik, əl ilə dəyişmək olar).
- Siyahı/filtr: gün, zona, sürücü, status (gözləyən/tamamlanmış/ləğv).
- Redaktə / ləğv; həftəlik plan görünüşü.
- Çatdırma (sürücü): tamamla, bidon dəyişimi, ödəniş/borc, çatdırılma vaxtı.

## D. Məhsullar və qiymətlər
- Məhsul siyahısı (Su 19 lt və s.), qiymət, vahid, aktiv/passiv.

## E. Zonalar / ərazilər
- Rayon/məhəllə siyahısı, yaratmaq; sürücüyə əsas zona təyini; sifariş zonaya görə filtr.

## F. Ödənişlər
- Müştəridən alınan ödənişlər (nağd/köçürmə), kassa hesabına yazılır, tarixçə.
- Borc kimi yazmaq; borcun bağlanması.

## G. Borclar / qalıqlar
- Borclu müştərilər siyahısı (məbləğ, tarix, sürücü/zona), toplam borc.
- Müştəri balansı: sifariş borcu artırır, ödəniş azaldır.

## H. Kassa hesabları və xərclər
- Şəxs üzrə kassa hesabları (sürücü/şirkət): gəlir / xərc / qalıq ("cibdə olan pul").
- Xərc əlavə et: kassa, kateqoriya, məbləğ, qeyd.
- Kassa hesabatı (aqreqasiya; ayrıca cədvəl saxlanmır).

## I. Hesabatlar
- Satış (gün/həftə/ay), sürücü üzrə, zona üzrə, məhsul üzrə.
- Gəlir/xərc/borc icmalı; çatdırılan sifariş sayı; export (CSV/Excel).

## J. Canlı izləmə (Wialon GPS)
- Admin: bütün sürücülərin canlı xəritəsi (kim harada, hərəkət/dayanma).
- Tətbiq: sürücünün öz yeri + marşrut; satıcı/admin icazə ilə sürücüləri görür.

## K. İşçilər (super admin)
- Sürücü/satıcı/super admin yaratmaq: ad, login, parol, rol, zona, **icazələr**.
- Aktiv/passiv, parol sıfırlama, redaktə/silmə.

## L. Sayt məzmunu (xanliqlar.az landing — mövcud)
- Kampaniya, elan, bidon xəbərdarlığı mətnləri; əlaqə/WhatsApp.

## M. Ayarlar və parametrlər
- Su qiyməti, bidon dəyəri, günlük zəng limiti, risk müddəti, zonalar.
- **Tətbiq yeniləməsi** (bax: N).

## N. Tətbiq yeniləmə sistemi (self-hosted)
- Serverdə `app-releases/latest.json` + APK/AAB; `GET /api/app/version`.
- Ayarlarda "İndi yenilə"; super admin paneldən yeni versiya dərc edir; `mandatory`.

## O. Offline iş
- Sürücü/satıcı internetsiz sifariş/ödəniş/xərc yaradır (`client_uuid`), qoşulanda təkrarsız sinxron.

## P. Təhlükəsizlik və sistem
- JWT auth, rol + icazə yoxlaması; audit (kim nə etdi); backup/restore; API sənədləşmə.

---
**Status:** maketdə var → giriş, sürücü sifarişlər/çatdırma/kassa/xərc, satıcı müştərilər/yeni sifariş/zəng mərkəzi/borclar, super admin icmal/işçi/hesabatlar/canlı xəritə/ayarlar. Qalan ekranlar (redaktə formaları, sayt məzmunu) eyni sistemlə qurulur.
