// The wave generator of water.js by Eren Çıracıoğlu (MIT licence), unchanged; the drawing part is in water.js next to this file.
const TAU = Math.PI * 2;
const GRAVITY = 9.81;
const DEG = Math.PI / 180;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// patlama tohumu: her istemcide aynı, işaretsiz 32 bit tam sayı (kesirli ve negatifler dahil)
const normSeed = (s) => (Number.isInteger(s) ? s >>> 0 : Math.imul((s * 4294967296) | 0, 0x9e3779b1) >>> 0);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth01 = (t) => t * t * (3 - 2 * t);
const modTau = (x) => x - TAU * Math.floor(x / TAU);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rand) {
  let u = 0;
  while (u === 0) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * rand());
}

// ---------------------------------------------------------------------------
// Hazır senaryolar. Renkler doğrusal (linear) uzayda, soğurma 1/metre.
// "sky" alanı Sky sınıfı içindir; Water onu görmezden gelir.
// ---------------------------------------------------------------------------
export const DEFAULT_PARAMS = {
  windSpeed: 6,          // m/s
  windDirection: 0,      // derece, 0 = +X yönüne eser
  fetch: 5000,           // m, rüzgarın su üzerinde estiği mesafe (Infinity = açık okyanus)
  waveScale: 1,          // dalga yüksekliği çarpanı
  choppiness: 0.7,       // dalga tepelerinin sivriliği (0-1.5)
  spread: 1,             // dalga yönlerinin dağınıklığı
  detailScale: 1,        // küçük dalgaların (pürüz) gücü
  swellHeight: 0,        // m, uzak fırtınalardan gelen uzun dalga (ölü dalga)
  swellLength: 120,      // m
  swellDirection: 0,     // derece
  flow: [0, 0],          // m/s, sabit akış (nehir); değişken akış için setFlowMap
  flowCycle: 2,          // s, değişken akışta doku döngüsü
  waterColor: [0.004, 0.02, 0.035],   // suyun derin (saçılma) rengi
  absorption: [0.45, 0.07, 0.04],     // 1/m, kanal başına soğurma
  turbidity: 0.05,                    // 1/m, bulanıklık
  depthDarkening: 0,     // 0-1: su altında derinlikle kararma (0 = sabit su gövdesi rengi)
  sssColor: [0.02, 0.09, 0.07],       // dalga tepesinden geçen ışığın rengi
  sss: 1,
  roughness: 0.0001,     // taban pürüzlülük (eğim varyansı)
  refraction: 1,
  edgeSoftness: 0.12,    // m, kıyı çizgisinin yumuşaklığı
  whitecaps: 1,          // dalga köpüğü: 1 = rüzgar hızına göre ölçülmüş gerçek kapsama (Monahan)
  shoreFoam: 0.6,
  shoreFoamWidth: 1.2,   // m
  flowFoam: 0,
  foamScale: 6,          // m, köpük dokusunun boyutu
  foamStreaks: 0,        // rüzgar yönünde köpük şeritleri (fırtına)
  caustics: 0.6,
  causticScale: 3,       // m
  rain: 0,               // 0-1, yağmur damlası halkaları
  seed: 1337,
};

function seaState(p) {
  const U = Math.max(0.5, p.windSpeed);
  const fetch = p.fetch > 0 ? Math.min(p.fetch, 1e9) : 1e9;
  const X = Math.min((GRAVITY * fetch) / (U * U), 2.2e4); // boyutsuz fetch; tam gelişmiş denizde sabitlenir
  const Hs = (0.0016 * Math.sqrt(X) * U * U) / GRAVITY;
  const fp = 3.5 * (GRAVITY / U) * Math.pow(X, -0.33);
  const wp = TAU * fp;
  const kp = (wp * wp) / GRAVITY;
  const gamma = 1 + 2.3 * clamp((Math.log10(2.2e4) - Math.log10(X)) / 2, 0, 1);
  return { U, Hs, wp, kp, gamma };
}

function jonswapK(k, s) {
  const w = Math.sqrt(GRAVITY * k);
  const sigma = w <= s.wp ? 0.07 : 0.09;
  const r = Math.exp(-((w - s.wp) ** 2) / (2 * sigma * sigma * s.wp * s.wp));
  const Sw = Math.pow(w, -5) * Math.exp(-1.25 * Math.pow(s.wp / w, 4)) * Math.pow(s.gamma, r);
  return (Sw * GRAVITY) / (2 * w); // S(k) = S(ω)·dω/dk
}

function spectrumNorm(s) {
  const n = 400;
  const l0 = Math.log(s.kp * 0.1), l1 = Math.log(s.kp * 1000);
  const d = (l1 - l0) / n;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const k = Math.exp(l0 + (i + 0.5) * d);
    sum += jonswapK(k, s) * k * d;
  }
  return (s.Hs / 4) ** 2 / sum;
}

// Eğim kovaryansı (xx, zz, xz); döndürülmüş doku kopyasıyla ortalaması (shader'daki 2 örnek)
function layerCov(waves, P, rc, rs) {
  let xx = 0, zz = 0, xz = 0;
  for (const w of waves) {
    const kx = (TAU * w.m) / P, kz = (TAU * w.n) / P;
    xx += 0.5 * (w.a * kx) ** 2;
    zz += 0.5 * (w.a * kz) ** 2;
    xz += 0.5 * w.a * w.a * kx * kz;
  }
  const rxx = xx * rc * rc + 2 * xz * rc * rs + zz * rs * rs;
  const rzz = xx * rs * rs - 2 * xz * rc * rs + zz * rc * rc;
  const rxz = (zz - xx) * rc * rs + xz * (rc * rc - rs * rs);
  return [0.5 * (xx + rxx), 0.5 * (zz + rzz), 0.5 * (xz + rxz)];
}

function makeWave(k, angle, a, rand) {
  return { dx: Math.cos(angle), dz: Math.sin(angle), k, w: Math.sqrt(GRAVITY * k), a, c: 0, phase0: rand() * TAU };
}

// Döşenebilir detay katmanı: dalga vektörleri tamsayı (m, n) → doku kenarları birleşir.
const DETAIL_CMIN = 3; // detay katmanının en uzun dalgası = yama/3 (2 olunca yönler çok kaba kuantalanıyordu)

function buildDetailLayer(P, count, cMax, windA, spreadFn, S, rand) {
  const cMin = DETAIL_CMIN;
  const waves = [];
  const used = new Set();
  const dln = Math.log(cMax / cMin) / count;
  for (let i = 0; i < count; i++) {
    const c = cMin * Math.exp((i + rand()) * dln);
    let ang = windA + gauss(rand) * spreadFn((TAU * c) / P);
    if (rand() < 0.12) ang += Math.PI; // kısa dalgaların bir kısmı ters yönde
    let m = Math.round(c * Math.cos(ang));
    let n = Math.round(c * Math.sin(ang));
    for (let t = 0; t < 10 && ((m === 0 && n === 0) || used.has(m + ',' + n)); t++) {
      if (t & 1) n += rand() < 0.5 ? -1 : 1;
      else m += rand() < 0.5 ? -1 : 1;
    }
    if ((m === 0 && n === 0) || used.has(m + ',' + n)) continue;
    used.add(m + ',' + n);
    used.add(-m + ',' + -n);
    const k = (TAU * Math.hypot(m, n)) / P;
    const a = Math.sqrt(2 * S(k) * k * dln);
    // kılcal dalga terimi: çok kısa dalgalar biraz daha hızlı ilerler
    waves.push({ m, n, k, a, P, w: Math.sqrt(GRAVITY * k + 7.4e-5 * k * k * k), phase0: rand() * TAU });
  }
  return waves;
}

/**
 * Parametrelerden tam bir dalga seti üretir.
 * cfg: { vertexCount, detailCount, detailSize, nearSpacing, fixedPatch }
 */
export function buildWaveSet(p, cfg) {
  const rand = mulberry32(p.seed);
  const sp = seaState(p);
  const norm = spectrumNorm(sp);
  const S = (k) => jonswapK(k, sp) * norm;
  const windA = p.windDirection * DEG;
  const spreadFn = (k) => p.spread * (0.32 + 0.6 * clamp(Math.log(k / sp.kp) / Math.log(40), 0, 1));

  // --- Büyük dalgalar (köşe shader'ı) ---
  const vertex = [];
  const hasSwell = p.swellHeight > 0.001;
  const vCount = cfg.vertexCount - (hasSwell ? 3 : 0);
  const kMesh = TAU / (6 * cfg.nearSpacing);
  const kLo = 0.5 * sp.kp;
  const kHi = Math.min(sp.kp * 10, kMesh);
  let detailStart = 0.5 * sp.kp;
  if (kHi > kLo * 1.25 && vCount > 0) {
    const dln = Math.log(kHi / kLo) / vCount;
    for (let i = 0; i < vCount; i++) {
      const k = kLo * Math.exp((i + 0.25 + 0.5 * rand()) * dln);
      const ang = windA + gauss(rand) * spreadFn(k);
      vertex.push(makeWave(k, ang, Math.sqrt(2 * S(k) * k * dln) * p.waveScale, rand));
    }
    detailStart = kHi;
  }
  if (hasSwell) {
    // dar bantlı ölü dalga: 3 bileşen (dalga boyu ±%15, yön ±~7°); iki sabit dalganın
    // düzenli vuru deseni yerine doğal gruplanma. Toplam varyans (Hs/4)² korunur.
    const ks = TAU / Math.max(p.swellLength, 1);
    const sa = p.swellDirection * DEG;
    const comps = [[1, 0, 1], [1.16, 0.12, 0.72], [0.88, -0.1, 0.8]];
    const aTot = (p.swellHeight / (2 * Math.SQRT2)) * p.waveScale;
    const rn = Math.sqrt(comps.reduce((t, c) => t + c[2] * c[2], 0));
    for (const [km, da, r] of comps) {
      vertex.push(makeWave(ks * km, sa + da + (rand() - 0.5) * 0.06, (aTot * r) / rn, rand));
    }
  }
  // Dalga tepelerinin sivriliği (Tessendorf "choppiness"): yatay genlik = λ·a
  let sumAK = 0;
  for (const w of vertex) sumAK += w.a * w.k;
  const lambda = sumAK > 0 ? Math.min(p.choppiness, 0.92 / sumAK) : 0;
  let vertexVar = 0;
  for (const w of vertex) {
    w.c = lambda * w.a;
    vertexVar += 0.5 * (w.a * w.k) ** 2;
  }

  // --- Küçük dalgalar (detay dokusu, iki katman) ---
  const cMax = cfg.detailSize / 4;
  // yama en az 4 m: küçük sularda tekrar görünmesin, yansımayı oynatan orta dalgalar olsun
  const PA = cfg.fixedPatch ? cfg.fixedPatch.PA : Math.max((DETAIL_CMIN * TAU) / detailStart, 4);
  const PB = cfg.fixedPatch ? cfg.fixedPatch.PB : ((PA * DETAIL_CMIN) / cMax) * 0.93;
  const detailA = buildDetailLayer(PA, cfg.detailCount, cMax, windA, spreadFn, S, rand);
  const detailB = buildDetailLayer(PB, cfg.detailCount, cMax, windA, spreadFn, S, rand);
  // Toplam eğim varyansını Cox–Munk ölçümüne göre ayarla (rüzgar ↑ → pürüz ↑)
  const coxMunk = 0.003 + 0.00512 * sp.U;
  const target = Math.max(0.3 * coxMunk, coxMunk - vertexVar) * p.detailScale * p.detailScale;
  let varA = 0, varB = 0;
  for (const w of detailA) varA += 0.5 * (w.a * w.k) ** 2;
  for (const w of detailB) varB += 0.5 * (w.a * w.k) ** 2;
  const f = varA + varB > 0 ? Math.sqrt(target / (varA + varB)) : 0;
  for (const w of detailA) w.a *= f;
  for (const w of detailB) w.a *= f;
  varA *= f * f;
  varB *= f * f;
  // A katmanı geometri olarak da çizilir: tepe sivriliği (döngü yapmasın diye sınırlı)
  let sumAKd = 0, ampA = 0;
  for (const w of detailA) { sumAKd += w.a * w.k; ampA += w.a; }
  const chopA = sumAKd > 0 ? Math.min(p.choppiness, 0.8 / sumAKd) : 0;
  let jVarA = 0;
  for (const w of detailA) jVarA += 0.5 * (chopA * w.a * w.k) ** 2;
  const covA = layerCov(detailA, PA, 0.6216, 0.7833);
  const covB = layerCov(detailB, PB, -0.4161, 0.9093);

  let maxA = 0;
  for (const w of vertex) maxA += w.a;
  return {
    vertex, detailA, detailB, PA, PB, varA, varB, chopA, jVarA, ampA, akA: sumAKd, covA, covB,
    Hs: Math.max(sp.Hs * p.waveScale, 0.02),
    maxAmplitude: maxA,
    kp: sp.kp,
  };
}
