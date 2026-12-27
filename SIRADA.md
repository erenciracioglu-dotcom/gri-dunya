# Sırada ne var

Harita sahibinin iş listesi. Artan kota olduğunda "haydi Çanakkale'yi ekle" ya da "Gri Dünya'da sıradakini yap" demek yeterli.

**Bir yer eklemek:** AGENTS.md'deki adımlar. `node tools/add.mjs "Çanakkale" --name Çanakkale --by eren --floors 6`, ekran görüntüsüyle kontrol, `npm run build`, `main`'e push. Site kendiliğinden yayınlanır.

**Kota azsa:** yalnız yeni yer ekle; iş neredeyse tamamen betikte.
**Kota çoksa:** aşağıdaki elle modelleme işlerinden al. Asıl güzelleştiren onlar.

## Yeni yerler
- [x] Çanakkale, Lapseki, Karabiga ve Biga ile aralarındaki yollar
- [x] 1915 Çanakkale Köprüsü (elle)
- [ ] Çanakkale: saat kulesi, Çimenlik Kalesi, Truva atı, kordon elle
- [ ] Köprünün üstünden arabayla geçiş (araba şu an yalnız yerde gidiyor)
- [ ] Bozcaada
- [ ] Gelibolu
- [ ] Assos / Behramkale

## Biga'yı güzelleştirme
- [ ] Ulu Camii, Çarşı Camii, Kurşunlu Cami: açık lisanslı fotoğraf bulunursa gerçek biçimleriyle
- [ ] İlyas Bayram Stadyumu tribünleri
- [x] Dere üstünde olmayan binalar (uydudan otomatik çıkarılan hatalı kayıtlar): betik artık ayıklıyor
- [ ] Dere kıyısında kalan başka hatalı bina varsa Eren'in göstereceği yerlerden düzelt
- [ ] Biga Çayı üstündeki köprüler
- [ ] Merkezdeki kat sayıları: OpenStreetMap'te yalnız birkaç binada yazılı, kalanı tahmin. Bilen biri OSM'ye girerse `--rebuild` ile harita da düzelir.

## Altyapı
- [x] Katkılar onaysız yayınlanıyor, sahibine GitHub bildirimi gidiyor. Bildirimdeki yoruma `/kaldir` ya da `/engelle` yazmak yeter.
- Yayını durdurmak: depo ayarlarında `AUTO_PUBLISH` değişkenini `off` yap.
- Not: depoda 60 gün hiç hareket olmazsa GitHub zamanlı denetimi kapatır; katkılar bekler. Actions sayfasından "Cell lock" yeniden açılır.
- [ ] `cells/` toplamı 700 MB'ı geçerse hücreleri ayrı bir depoya taşı (GitHub Pages sınırı 1 GB)
