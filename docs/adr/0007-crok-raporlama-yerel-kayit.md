# Çökme raporlama: yerel kayıt, sunucu gönderimi yok

- **Durum:** Kabul edildi (gönderimli telemetri reddedildi)
- **Tarih:** 2026-12-30
- **İlişkili:** PRIVACY.md, src/shared/main-error-log.js, src/shared/diagnostics.js, src/renderer/report-controller.js, commit 36db754

## Bağlam

Uygulama çökmeleri/hataları hakkında geliştiricinin geri bildirim alması
değerlidir; ancak BookReader'ın temel gizlilik sözü (`PRIVACY.md`):

> "BookReader çevrimdışı çalışır... üçüncü taraf bir sunucuya istek gönderilmez."
> "Bütün bu veriler cihazınızdadır; uygulama bunları hiçbir yere göndermez."

Mevcut durum: renderer tarafında hata yakalama + dışa aktarma zaten vardı
(`SharedDiagnostics` — console.error + window error/unhandledrejection halka
arabelleği; `report-controller.js` "Tanılama Raporu" — yerel JSON dışa aktarımı).
Gerçek boşluk **main süreç** çökmeleriydi: `uncaughtException` /
`unhandledRejection` hiçbir yerde yakalanmıyordu.

## Karar

**Gönderimli (merkezî) telemetri eklenmiyor.** Çökme/hata raporlama privacy-uygun
çerçevede tutulur:

1. **Yakalama:** renderer'da mevcut `SharedDiagnostics` halkası; main süreçte
   `process.on('uncaughtException')` (kaydet + Node varsayılanı `exit(1)`) ve
   `process.on('unhandledRejection')` (kaydet + devam).
2. **Depolama:** `<userData>/user/main-errors.log` — yerel JSONL, son 50 kayıt,
   mesaj/stack kırpılmış (PII/boyut güvenliği), yazma asla uygulamayı düşürmez.
3. **Erişim:** main hataları mevcut "Tanılama Raporu" dışa aktarımına akar
   (`get-diagnostics-info` → `extra.mainErrors`); yeni UI/IPC gerekmez.
4. **İletim: YOK.** Kullanıcı raporu geliştiriciye elle paylaşır (mevcut
   diagAction/dışa aktarma akışıyla).

Gerekçe: gönderimli telemetri üçüncü taraf hizmet (Sentry vb.) + kullanıcı on
altyapısı + maliyet gerektirir ve `PRIVACY.md`'yi doğrudan tersine çevirir.
Bu proje backend'siz, GitHub-Releases üzerinden dağıtılan bir uygulamadır;
yerel kayıt + kullanıcı-tetiklemeli paylaşım aynı teşhis değerini çok daha
düşük maliyet ve sıfır gizlilik riskiyle sağlar.

## Sonuçlar

- `PRIVACY.md` sözü bozulmaz; hiçbir istek üçüncü tarafa gitmez.
- Main süreç çökmeleri artık görünür: kullanıcı çökünce "Tanılama Raporu"
  dışa aktarımında `mainErrors` alanı dolar, geliştirici teşhis edebilir.
- Taviz: merkezî analiz/otomatik yığılma (crash aggregation) yoktur; teşhis
  kullanıcı-paylaşımı loglara dayanır. Bu bilinçli kabul edilmiştir.
- `process.on` kaydı `typeof` koruması içerir (test sahtesinde `.on` yok;
  main.js yüklemesi bozulmaz, gerçek Electron'da koşar).

## Değerlendirilen alternatifler

- *Sentry/merkezî telemetri:* PRIVACY.md'yi çiğner, üçüncü taraf hesap + maliyet; elendi.
- *Electron `crashReporter` (native minidump):* varsayılan olarak Adobe/Third-party
  crash.sun.com'a gönderim yapar (gizlilik ihlali); yalnızca yerel dump modu
  (`uploadToServer: false`) düşünüldü ama main-process JS çökmeleri için
  `process.on` yakalaması daha düşük maliyetli ve yeterli; elendi.
- *Yalnızca "hata raporunu kopyala" düğmesi (minimal):* mevcut Tanılama Raporu
  akışı bunu zaten karşılıyor; ayrı düğme gereksiz; elendi.