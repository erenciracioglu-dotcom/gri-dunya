// The menu on the opening screen: provinces, the coloured places in them, and a few sights worth landing at.
// A place that is not named here (a new contribution) shows up by itself under "Other places".
export const CITIES = [
  { name: 'Çanakkale', centre: 'Çanakkale', places: ['Karabiga', 'Biga', 'Lapseki', 'Gelibolu', 'Eceabat', 'Çan'], sights: [
    { tr: '1915 Çanakkale Köprüsü', en: '1915 Çanakkale Bridge', at: [40.3397, 26.6368, 1900, 60, 13] },
    { tr: 'Karabiga Limanı', en: 'Karabiga Harbour', at: [40.4024, 27.3064, 300, 140, 20] }
  ] },
  { name: 'Bursa', centre: 'Bursa', places: ['Mudanya', 'Gemlik', 'İznik', 'İnegöl', 'Orhangazi', 'Yenişehir', 'Karacabey', 'Mustafakemalpaşa', 'Kestel', 'Gürsu'] },
  { name: 'Balıkesir', places: ['Bandırma', 'Erdek', 'Marmara Adaları', 'Gönen', 'Manyas'] },
  { name: 'Yalova', centre: 'Yalova', places: ['Çınarcık', 'Termal', 'Armutlu', 'Çiftlikköy', 'Altınova'], sights: [
    { tr: 'Osmangazi Köprüsü', en: 'Osmangazi Bridge', at: [40.7548, 29.5157, 1500, 60, 12] }
  ] },
  { name: 'Kocaeli', places: ['Dilovası'], sights: [
    { tr: 'Osmangazi Köprüsü', en: 'Osmangazi Bridge', at: [40.7548, 29.5157, 1500, 60, 12] }
  ] },
  { name: 'Edirne', places: ['Keşan'] }
];
export const HIDDEN = ['İzmit Körfezi', 'Gebze', 'Karamürsel']; // open sea, and districts whose town centre is still grey
