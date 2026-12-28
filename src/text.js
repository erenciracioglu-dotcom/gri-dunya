const tr = {
  title: 'Gri Dünya', lead: 'Gerçek haritadan kurulan 3 boyutlu bir dünya. Üstünde uç, sokaklarında yürü, araba sür.', pick: 'Nereye gidelim?', centre: 'merkez', others: 'Diğer yerler', spots: n => `${n} yer`, invite: 'Gri kalan yerleri yapay zekâ ajanınla sen renklendirebilirsin; altına adın yazılır.',
  count: (p, c, b) => `${p} yer · ${c} hücre · ${b} bina renklendi`, places: 'Renklenen yerler', join: 'Bir yer renklendir', search: 'Dünyada bir yer ara', go: 'Git',
  buildings: 'bina', home: 'Küreye dön', dusk: 'Akşam', load: 'Yükleniyor',
  moves: { map: 'Harita', fly: 'Uçuş', walk: 'Yürüyüş', car: 'Araba' },
  hints: { map: 'Sol tuş: döndür · Sağ tuş: kaydır · Tekerlek: yaklaş · WASD: gez · 1-4: mod', fly: 'WASD: uç · Sürükle: bak · E / Q: yüksel, alçal · Shift: hızlı · Tekerlek: hız ayarı', walk: 'WASD: yürü · Sürükle: bak · Shift: koş · Esc: haritaya dön', car: 'W / S: gaz, fren · A / D: direksiyon · Boşluk: el freni · V: içeriden bak · R: yola dön' },
  colouredBy: 'Renklendiren:', stillGrey: 'Burayı henüz kimse renklendirmedi.', greyTitle: 'Gri bölge', more: 'Başka bir yer renklendir', colour: 'Burayı renklendir',
  land: 'Buraya in', landNote: 'Gri de olsa her yere inebilirsin.', notFound: 'Bu adla bir yer bulunamadı.', searchDown: 'Arama şu an yanıt vermiyor. Biraz sonra yeniden dene.',
  joinTitle: 'Bir yer renklendir', joinText: 'Kod yazman gerekmez. Aşağıdaki metni Claude Code, Codex ya da kullandığın ajana ver. Yalnız henüz gri olan hücreler eklenebilir; renklenmiş hücreler kilitlidir.',
  locked: 'Şu an baktığın hücre renkli ve kilitli. Ajanına başka bir yer adı söyle.', agent: 'Ya da ajanına bu adresi ver, ne yapacağını oradan okur:', copyShort: 'Kopyala', copy: 'Metni kopyala', copied: 'Kopyalandı', close: 'Kapat',
  prompt: (r, at, k) => `Gri Dünya'ya bir yer eklemek istiyorum.\n${r} deposunu forkla ve klonla, AGENTS.md dosyasını oku ve uygula.\nYer: ${at ? `${at} çevresi (hücre ${k})` : '[yer adı, il/ülke]'}\nKatkı adım: [adın ya da takma adın]\nÖnce sonucu bana göster, onaylarsam pull request aç.`,
  sea: 'Burası açık su. Karaya yakın bir yere gelip yeniden dene.',
  height: (h, b) => `Yükseklik ${h} m — ${['tahmin', 'kat sayısından', 'ölçülmüş'][b]}`, by: b => `Ekleyen: ${b}`, symbolic: 'Biçimi temsilî: tabanı gerçek, kubbe ve kule simge.', trim: 'Vitrin, balkon ve çatıdakiler temsilî.', osm: 'OpenStreetMap kaydı',
  kinds: ['Bina', 'Cami', 'Kilise', 'Sanayi yapısı', 'Kamu yapısı', 'Sundurma'], cert: { measured: 'Ölçüye dayanıyor', photo: 'Fotoğrafa göre modellendi', symbolic: 'Temsilî model' }
};
const en = {
  title: 'Grey World', lead: 'A 3D world built from real map data. Fly over it, walk its streets, drive around.', pick: 'Where shall we go?', centre: 'centre', others: 'Other places', spots: n => `${n} place${n === 1 ? '' : 's'}`, invite: 'The rest is still grey. Your AI agent can colour it in, and your name goes on it.',
  count: (p, c, b) => `${p} place${p === '1' ? '' : 's'} · ${c} cells · ${b} buildings coloured`, places: 'Coloured places', join: 'Colour a place', search: 'Search the world', go: 'Go',
  buildings: 'buildings', home: 'Back to the globe', dusk: 'Evening', load: 'Loading',
  moves: { map: 'Map', fly: 'Fly', walk: 'Walk', car: 'Drive' },
  hints: { map: 'Left button: turn · Right button: move · Wheel: zoom · WASD: travel · 1-4: mode', fly: 'WASD: fly · Drag: look · E / Q: up, down · Shift: fast · Wheel: speed', walk: 'WASD: walk · Drag: look · Shift: run · Esc: back to map', car: 'W / S: gas, brake · A / D: steer · Space: handbrake · V: driver view · R: back to road' },
  colouredBy: 'Coloured by', stillGrey: 'Nobody has coloured this yet.', greyTitle: 'Grey area', more: 'Colour another place', colour: 'Colour this place',
  land: 'Land here', landNote: 'You can land anywhere, even where it is grey.', notFound: 'No place found with that name.', searchDown: 'Search is not answering right now. Try again shortly.',
  joinTitle: 'Colour a place', joinText: 'No coding needed. Give the text below to Claude Code, Codex or whichever agent you use. Only cells that are still grey can be added; coloured cells are locked.',
  locked: 'The cell you are looking at is coloured and locked. Give your agent another place name.', agent: 'Or give your agent this address. It will read what to do there:', copyShort: 'Copy', copy: 'Copy the text', copied: 'Copied', close: 'Close',
  prompt: (r, at, k) => `I want to add a place to Grey World.\nFork and clone ${r}, then read AGENTS.md and follow it.\nPlace: ${at ? `around ${at} (cell ${k})` : '[place name, region/country]'}\nCredit me as: [your name or nickname]\nShow me the result first; open the pull request once I approve.`,
  sea: 'This is open water. Move closer to land and try again.',
  height: (h, b) => `Height ${h} m — ${['estimated', 'from floor count', 'measured'][b]}`, by: b => `Added by ${b}`, symbolic: 'Symbolic shape: real footprint, stand-in dome and tower.', trim: 'Shop fronts, balconies and roof fittings are decoration.', osm: 'OpenStreetMap record',
  kinds: ['Building', 'Mosque', 'Church', 'Industrial building', 'Public building', 'Canopy'], cert: { measured: 'Based on measurements', photo: 'Modelled from photographs', symbolic: 'Symbolic model' }
};
let saved = null; try { saved = localStorage.getItem('gd-lang'); } catch {}
export let lang = saved || (navigator.language?.startsWith('tr') ? 'tr' : 'en');
export let T = lang === 'tr' ? tr : en;
export function setLang(l) { lang = l; T = l === 'tr' ? tr : en; try { localStorage.setItem('gd-lang', l); } catch {} }
