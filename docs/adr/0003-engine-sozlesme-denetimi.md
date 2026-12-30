# Bağımlılık engine-sözleşme denetimi

- **Durum:** Kabul edildi
- **Tarih:** 2026-12-30
- **İlişkili:** ADR 0002, scripts/check-engines.js, test/check-engines.test.js, .github/actions/verify/action.yml

## Bağlam

ADR 0002'deki jsdom/undici kırılmasının yapısal nedeni: `npm` varsayılan olarak
`engine-strict=false` olduğundan, bir bağımlılığın (veya transitif bağımlılığın)
daha yeni Node istemesi **kurulumda yakalanmaz**; paket ancak runtime'da patlar.
Bu, "CI'da yeşil ama gerçek ortamda kırık" sessiz tuzakları doğurur.

Denetim ilk koşusunda hemen gerçek bir tutarsızlık buldu: `jsdom@31.3.0` ve
`w3c-xmlserializer@6.0.0` `^22.22.2 || ^24.15.0 || >=26` istiyor, oysa proje beyanı
`>=22.19.0` idi. Yani proje minimum'u, en az bir bağımlılığın gerçek gereksinimini
karşılamıyordu.

## Karar

`scripts/check-engines.js` eklenir ve **verify composite action'ına** bağlanır
(böylece hem `ci.yml` hem `release.yml` doğrulamasında koşar):

- `package.json` `engines.node` aralığından proje minimum Node çıkarılır (`semver.minVersion`).
- `node_modules` ağacı (iç içe dâhil) taranır; her paketin `engines.node` değeri
  proje minimumuna karşı `semver.satisfies` ile test edilir.
- Karşılamayan bağımlılık varsa iş **kırmızıya** düşer. `ACCEPTED` listesi (audit-gate
  örüntüsü) bilinçli istisnalar İçindir.
- Semver, electron-updater (prod) + overrides üzerinden ağaçta garantili olduğundan
  ayrı bir devDependency'ye gerek yoktur.

## Sonuçlar

- jsdom/undici türü "sessiz sürüm tuzakları" build anında engellenir.
- Yeni bir bağımlılık proje minimumundan yüksek Node isterse CI durur; çözüm ya
  `engines.node` tabanını yükseltmektir (jsdom vakasındaki gibi) ya da bağımlılığı
  uyumlu bir sürüme sabitlemektir.
- Denetim ucuzdur (yalnızca yerel dosya taraması, ağ yok) ve birim testlidir
  (test/check-engines.test.js, saf mantık).

## Değerlendirilen alternatifler

- *`engine-strict=true` yapmak:* npm'in kendi mekanizması transitif bağımlılıkların
  tümündeki engines'i katı uygulayamaz ve mevcut curated override'larla çakışır; elendi.
- *Sadece CI Node sürümünü pin'lemek:* bağımlılık gereksinimi ile proje beyanı
  arasındaki uyumsuzluğu görmez; elendi.
