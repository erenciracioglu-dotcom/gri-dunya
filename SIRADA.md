# Sırada ne var

Harita sahibinin iş listesi. Artan kota olduğunda "haydi Çanakkale'yi ekle" ya da "Gri Dünya'da sıradakini yap" demek yeterli.

**Bir yer eklemek:** AGENTS.md'deki adımlar. `node tools/add.mjs "Çanakkale" --name Çanakkale --by eren --floors 6`, ekran görüntüsüyle kontrol, `npm run build`, `main`'e push. Site kendiliğinden yayınlanır.

**Kota azsa:** yalnız yeni yer ekle; iş neredeyse tamamen betikte.
**Kota çoksa:** aşağıdaki elle modelleme işlerinden al. Asıl güzelleştiren onlar.

## Yeni yerler
- [x] Güney Marmara: Keşan ve Gelibolu Yarımadası'ndan İznik'e 30 yer (Yenice, Susurluk ve Bursa'nın güneyindeki Orhaneli, Keles, Büyükorhan, Harmancık yok)
- [x] 1915 Çanakkale Köprüsü (elle)
- [ ] Çanakkale: saat kulesi, Çimenlik Kalesi, Truva atı, kordon elle
- [x] Köprünün üstünden arabayla geçiş
- [x] Cephe ve çatı süsleri (vitrin, balkon, klima, kiremit, güneş enerjisi, çanak)
- [x] Ormanlara, çalılıklara, zeytinlik ve meyve bahçelerine ağaç (orman alanları uydudan)
- [x] Eğimli arazide binalar gömülmüyor: taş temel ve bodrum kat
- [x] Büyük binalarda ev süsü yok, hanların avluları açık
- [x] Araba ve yürüyüşte suya girilmiyor (deneme: `node tools/water-test.mjs`)
- [x] Hızlı giderken yaşanan takılma: hücreler arka planda (`src/worker.js`) hazırlanıyor
- [ ] Tarla ve zemin dokusu, sokak lambaları
- [x] Canlı su (water.js dalgaları): deniz, göl, nehir
- [x] Osmangazi Köprüsü (elle, üstünden geçiliyor) ve kuzeyinde Dilovası
- [x] Karabiga: liman, kale surları, fener, sahil, santral ve iskelesi (açık kaynaklardan)
- [x] Bina düzeltme: haritayı `Gri Dunya.bat` ile aç, binaya tıkla, kat/çatı/duvar/dükkân seç; kendisi kaydeder. Sonra "yayınla" de
- [x] Karabiga: çatı renkleri, bahçeler ve ağaçlar uydu ölçümünden; kat sayıları hâlâ tahmin, Eren düzeltecek
- [ ] Aynı uydu ölçümünü (çatı rengi, bahçe, ağaç) diğer yerlere uygula: `.cache/roofs.py`, `green.py`, `kb-roofs.mjs`
- [x] Giriş ekranı: şehirler akordeon düğme (`src/cities.js`). Yeni bir yer ekleyince iline yazılmalı; yazılmazsa "Diğer yerler" altında çıkar
- [ ] Gebze ve Karamürsel merkezleri (bitince `HIDDEN` listesinden çıkar)
- [ ] Diğer köprü ve viyadükler: şu an yol zemini izliyor
- [ ] Bursa: Ulu Cami, Yeşil Türbe, Tophane saat kulesi elle
- [ ] İznik: surlar ve Ayasofya elle
- [ ] Bozcaada
- [ ] Assos / Behramkale

## Biga'yı güzelleştirme
- [ ] Ulu Camii, Çarşı Camii, Kurşunlu Cami: açık lisanslı fotoğraf bulunursa gerçek biçimleriyle
- [ ] İlyas Bayram Stadyumu tribünleri
- [x] Dere üstünde olmayan binalar (uydudan otomatik çıkarılan hatalı kayıtlar): betik artık ayıklıyor
- [ ] Dere kıyısında kalan başka hatalı bina varsa Eren'in göstereceği yerlerden düzelt
- [ ] Biga Çayı üstündeki köprüler
- [ ] Merkezdeki kat sayıları: OpenStreetMap'te yalnız birkaç binada yazılı, kalanı tahmin. Bilen biri OSM'ye girerse `--rebuild` ile harita da düzelir.

## Altyapı
- Büyük bölge eklemek: Geofabrik'ten ülke dosyasını indir, `tools/extract.mjs` ile bölgeyi kes, `tools/add.mjs --map` ile hücreleri üret. Türkiye dosyası `.cache/osm/` içinde (26.12.2026).
- [x] Katkılar onaysız yayınlanıyor, sahibine GitHub bildirimi gidiyor. Bildirimdeki yoruma `/kaldir` ya da `/engelle` yazmak yeter.
- Yayını durdurmak: depo ayarlarında `AUTO_PUBLISH` değişkenini `off` yap.
- Not: depoda 60 gün hiç hareket olmazsa GitHub zamanlı denetimi kapatır; katkılar bekler. Actions sayfasından "Cell lock" yeniden açılır.
- [ ] `cells/` toplamı 700 MB'ı geçerse hücreleri ayrı bir depoya taşı (GitHub Pages sınırı 1 GB)
