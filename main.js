// 夜桜のステンドグラス。画面の状態は、スクロール量 p (0〜1) だけで決まる。
// 戻せば花びらも枝に戻る。時間で動くのは、わずかな揺れだけ。
// 確認用: ?p=0.3 で進み具合を固定、?still で「動きを減らす」の表示、?water で瓶に水を入れる
// PC (横長の画面) では、ポスターの絵に合わせてカクテルグラスと瓶、星を置く

const ITEMS = [
  { id: 'exhibits', name: '展示と校舎', text: '校舎の地図から展示を探せます', color: '#f2a81d' },
  { id: 'stage',    name: 'ステージ',   text: '中庭と講堂の出演予定を見られます', color: '#dc2440' },
  { id: 'food',     name: '飲食',       text: '食べものと飲みものの店を探せます', color: '#f26a2a' },
  { id: 'goods',    name: '物販',       text: '文化祭グッズの一覧です', color: '#1f9d62' },
  { id: 'access',   name: '行き方',     text: '最寄り駅からの道順がわかります', color: '#35b4dc' },
];
const LEAD = '#06070f';
const query = new URLSearchParams(location.search);
const fixedP = query.has('p') ? +query.get('p') : null;
const still = query.has('still') || matchMedia('(prefers-reduced-motion: reduce)').matches;

const canvas = document.getElementById('glass');
const ctx = canvas.getContext('2d');
const title = document.querySelector('.title');
const holder = document.getElementById('petals');

// ---- 計算の小道具 ---------------------------------------------------------
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const seg = (p, a, b) => clamp((p - a) / (b - a));
const ease = (t) => t * t * (3 - 2 * t);
const TAU = Math.PI * 2;
let rnd;
const seed = (a) => () => { // mulberry32。毎回同じ絵にするため
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const range = (a, b) => a + rnd() * (b - a);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(lerp(v, y[i], t)).toString(16).padStart(2, '0')).join(''); };
const ramp = (stops, t) => {
  const k = clamp(t) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(k));
  return mix(stops[i], stops[i + 1], k - i);
};
const layer = (w, h, s) => {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * s); c.height = Math.ceil(h * s);
  const g = c.getContext('2d'); g.scale(s, s);
  return [c, g];
};

// ---- 花びら ---------------------------------------------------------------
// 根元が原点、先が上。L は長さ、w は幅。丸く単純な形に、桜の浅い切れ込みだけ残す
function petalPath(g, L, w = L * .88, notch = .92) {
  const h = w / 2;
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(h * .75, -L * .1, h * 1.08, -L * .42, h, -L * .68);
  g.bezierCurveTo(h * .92, -L * .92, h * .42, -L * 1.04, 0, -L * notch);
  g.bezierCurveTo(-h * .42, -L * 1.04, -h * .92, -L * .92, -h, -L * .68);
  g.bezierCurveTo(-h * 1.08, -L * .42, -h * .75, -L * .1, 0, 0);
  g.closePath();
}
// 色ガラスのむら。同じ向きの太く淡い筋を数本
function marble(g, L, n, k) {
  const tilt = range(-.5, .5);
  for (let i = 0; i < n; i++) {
    const x = range(-.6, .6) * L;
    g.strokeStyle = rnd() < .6 ? `rgba(255,255,255,${k})` : `rgba(90,10,70,${k * .7})`; g.lineWidth = L * range(.03, .13);
    g.beginPath(); g.moveTo(x, 0); g.quadraticCurveTo(x + range(-.15, .15) * L, -L * .5, x + tilt * L, -L * 1.1); g.stroke();
  }
}
// 背景と同じガラスの質感 (PC のみ)。厚い所の濃い筋、手吹きの泡、鉛の近くの絵付けの暗さ
// outline は今の切り抜きと同じ形の線を引く関数。切り抜きの中で呼ぶ
let tex = seed(7); // 質感だけの乱数。背景や枝の形の乱数とは分ける
function glassTexture(g, L, outline) {
  if (!scene) return;
  const range = (a, b) => a + tex() * (b - a), tilt = range(-.4, .4);
  for (let i = 0; i < 2; i++) { const x = range(-.45, .45) * L; g.strokeStyle = 'rgba(70,10,70,.16)'; g.lineWidth = L * range(.14, .26); g.beginPath(); g.moveTo(x, 0); g.quadraticCurveTo(x + range(-.2, .2) * L, -L * .5, x + tilt * L, -L * 1.1); g.stroke(); }
  for (let i = 0, n = Math.floor(range(1, 4)); i < n; i++) { g.fillStyle = 'rgba(255,250,255,.45)'; g.beginPath(); g.ellipse(range(-.3, .3) * L, -range(.15, .85) * L, L * range(.015, .035), L * range(.012, .028), range(0, TAU), 0, TAU); g.fill(); }
  outline(); g.strokeStyle = 'rgba(40,6,50,.24)'; g.lineWidth = L * .2; g.stroke();
}
// 小さい花びらは、1枚が1色のガラス。幅、反り、切れ込みを1枚ごとに変える
function smallPetal(g, L, color) {
  const w = L * range(.76, .96), notch = range(.86, .97), bend = range(-.16, .16);
  g.transform(1, 0, bend, 1, 0, 0); petalPath(g, L, w, notch);
  g.save(); g.clip(); g.fillStyle = color; g.fillRect(-L, -L * 1.1, 2 * L, L * 1.1); marble(g, L, 5, .13); glassTexture(g, L, () => petalPath(g, L, w, notch)); g.restore();
  petalPath(g, L, w, notch); g.lineJoin = 'round'; g.strokeStyle = LEAD; g.lineWidth = L * .07; g.stroke();
}
// 項目の花びら。左右非対称の曲線で割り、1枚ずつ濃さを変える。割り方は項目ごとに違う
// 中央は文字を載せるので淡い
function bigPetal(g, L, base, flip) {
  const tone = (k) => k > 0 ? mix(base, '#fff4ea', k) : mix(base, '#4a0f46', -k);
  const j = () => range(-.055, .055);
  const p = (x, y) => [x * L * flip, -y * L];
  const curve = (...q) => { const v = q.map(([x, y], i) => p(x + (i ? j() : 0), y + (i ? j() : 0))); return () => { g.moveTo(...v[0]); v.length === 4 ? g.bezierCurveTo(...v[1], ...v[2], ...v[3]) : g.quadraticCurveTo(...v[1], ...v[2]); }; };
  const left = curve([0, 0], [-.42, .3], [-.38, .72], [-.13, 1.1]), right = curve([0, 0], [.36, .16], [.4, .5], [.58, .8]);
  const top = curve([.46, .3], [.36, .66], [.28, .9], [.2, 1.12]);
  const cap = curve([-.6, .76], [.02, .85], [.6, .72]), foot = curve([-.6, .29], [-.05, .2], [.6, .25]);
  const low = curve([-.7, .62], [-.4, .5], [-.15, .36]), high = curve([-.1, .7], [.05, .95], [.02, 1.1]);
  // 塗ってから境の鉛を描く。後の面が前の線の余りを覆うので、線は必ず次の鉛で止まる
  const area = (edge, corners, k) => {
    g.save(); g.beginPath(); edge(); corners.forEach(([x, y]) => g.lineTo(...p(x, y))); g.closePath(); g.clip();
    g.fillStyle = tone(k); g.fillRect(-L, -L * 1.2, 2 * L, L * 1.2); marble(g, L, 4, .12);
    glassTexture(g, L * .7, () => { g.beginPath(); edge(); corners.forEach(([x, y]) => g.lineTo(...p(x, y))); g.closePath(); }); g.restore();
    g.beginPath(); edge(); g.strokeStyle = LEAD; g.lineWidth = L * .016; g.stroke();
  };
  petalPath(g, L); g.save(); g.clip();
  g.strokeStyle = LEAD; g.lineWidth = L * .016; g.lineCap = 'round';
  g.fillStyle = tone(.76); g.fillRect(-L, -L * 1.1, 2 * L, L * 1.1); marble(g, L, 6, .16); glassTexture(g, L, () => petalPath(g, L));
  area(cap, [[.6, 1.2], [-.6, 1.2]], .34 + j());
  g.save(); g.beginPath(); cap(); g.lineTo(...p(.6, 1.2)); g.lineTo(...p(-.6, 1.2)); g.clip(); area(high, [[.7, 1.2], [.7, .6]], .54); g.restore();
  area(foot, [[.6, 0], [-.6, 0]], .12 + j());
  area(top, [[.8, 1.2], [.8, .4]], .48 + j());
  area(right, [[.8, .8], [.8, 0]], .02);
  area(left, [[-.8, 1.1], [-.8, 0]], .26 + j());
  g.save(); g.beginPath(); left(); g.lineTo(...p(-.8, 1.1)); g.lineTo(...p(-.8, 0)); g.clip(); area(low, [[0, 0], [-.7, 0]], -.12); g.restore();
  g.beginPath(); left(); g.stroke(); g.restore();
  petalPath(g, L); g.lineJoin = 'round'; g.strokeStyle = LEAD; g.lineWidth = L * .024; g.stroke();
}

// 花びらの色。隣り合う番号ほど近い色で、1輪の中では近い色を混ぜる
const TINTS = ['#fbe9e4', '#f9d3cf', '#f7bdbb', '#f4a5ab', '#ee8ba0', '#e57295', '#d75c86', '#cf7fae', '#e3a3c8', '#f2c4d8', '#f8cdb8', '#f3ab94'];
const ACCENT = '#c3264f';

// ---- 場面を作る -----------------------------------------------------------
// 座標は x が右、y が下、z が手前。最初の正面の画面では、z=0 の面が画面のpxと一致する
let W, H, S, L, D, dpr, portrait, scene, vessels, back, backCtx, cells, wood, twigs, flowers, buds, loose, sprites, big, pivot, fallers;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const d = Math.hypot(...a) || 1; return [a[0] / d, a[1] / d, a[2] / d]; };
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const spinBy = (v, k, a) => { // 軸 k のまわりに a だけ回す
  const c = Math.cos(a), s = Math.sin(a), x = cross(k, v), d = dot(k, v) * (1 - c);
  return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d];
};

function build() {
  rnd = seed(80); tex = seed(7);
  W = innerWidth; H = canvas.clientHeight || innerHeight;
  portrait = H > W; scene = !portrait; treeK = 1;
  dpr = Math.min(devicePixelRatio || 1, portrait ? 2 : 1.5);
  S = Math.sqrt(W * H); L = S * (portrait ? .056 : .044); D = S * 1.3;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  back = document.createElement('canvas'); back.width = canvas.width; back.height = canvas.height; backCtx = back.getContext('2d');
  buildSprites(); buildNight(); buildTree(); buildLoose(); if (scene) deepen(TREE_DEPTH); buildItems(); buildVessels(); if (scene) faceEnd();
  fallers = [...loose, ...flowers.flatMap((f) => f.petals.filter((o) => o.t0 < 1 && !o.item))];
  window.GL?.build();
}

// 花びらの絵。形を8種類用意し、描くときに立体の向きへ変形する
const SP = 150; // 絵の中での花びらの長さ
function buildSprites() {
  const paint = (draw, shade) => {
    const [c, q] = layer(SP * 1.1, SP * 1.12, 1);
    q.translate(SP * .55, SP * 1.06); draw(q);
    if (shade) { q.globalCompositeOperation = 'source-atop'; q.fillStyle = 'rgba(38,16,92,.42)'; q.fillRect(-SP, -2 * SP, 2 * SP, 3 * SP); }
    const [half, h] = layer(SP * 1.1, SP * 1.12, .5); // 小さく描くとき用
    h.imageSmoothingQuality = 'high'; h.drawImage(c, 0, 0, c.width, c.height);
    c.half = half; return c;
  };
  const pair = (draw) => { const s = Math.floor(rnd() * 1e6); rnd = seed(s); const dim = paint(draw, true); rnd = seed(s); return { dim, lit: paint(draw) }; };
  sprites = [...TINTS, ...TINTS].map((c) => // 同じ色でも形の違う2枚を持つ
    pair((q) => smallPetal(q, SP * .98, c)));
  sprites.accent = pair((q) => smallPetal(q, SP * .98, ACCENT));
  sprites.bud = pair((q) => { // つぼみは濃淡2枚のガラス
    smallPetal(q, SP * .98, ACCENT); petalPath(q, SP * .98); q.save(); q.clip();
    q.beginPath(); q.moveTo(0, 0); q.quadraticCurveTo(-SP * .1, -SP * .6, SP * .2, -SP * 1.1); q.lineTo(SP, -SP); q.lineTo(SP, 0); q.closePath();
    q.fillStyle = '#ef8fa6'; q.fill(); q.strokeStyle = LEAD; q.lineWidth = SP * .075; q.stroke(); q.restore();
    petalPath(q, SP * .98); q.stroke();
  });
  sprites.calyx = pair((q) => { // 花の裏側のがく
    q.translate(0, -SP * .5); q.beginPath(); for (let i = 0; i < 10; i++) { const a = i * TAU / 10, d = SP * (i % 2 ? .2 : .46); q.lineTo(Math.sin(a) * d, -Math.cos(a) * d); }
    q.closePath(); q.fillStyle = '#8a3547'; q.fill(); q.lineJoin = 'round'; q.strokeStyle = LEAD; q.lineWidth = SP * .08; q.stroke();
  });
  sprites.core = pair((q) => { // 花芯は金色の粒ガラス
    q.translate(0, -SP * .5); q.fillStyle = LEAD; q.beginPath(); q.arc(0, 0, SP * .47, 0, TAU); q.fill();
    for (let i = 0; i < 9; i++) {
      const a = i * TAU / 8 + range(-.1, .1), d = i === 8 ? 0 : SP * .3;
      q.fillStyle = pick(['#f3b04a', '#e8923a', '#f8c866', '#d97b34']);
      q.beginPath(); q.ellipse(Math.cos(a) * d, Math.sin(a) * d, SP * .115, SP * range(.08, .11), a, 0, TAU); q.fill();
    }
  });
}

// 夜空。桜を包む丸天井のガラス。a は水平の向き、e は見上げる角度
function buildNight() {
  const bend = (a, e) => a + .16 * Math.sin(e * 2.3 + .6) + .07 * Math.sin(a * 3 + e * 4) + .03 * Math.sin(a * 9 + e * 8);
  const wave = (a, e) => e + (.075 * Math.sin(a * 2 + 1) + .045 * Math.sin(a * 5 + e * 3) + .018 * Math.sin(a * 13 + e * 6)) * Math.cos(e);
  const at = (a, e) => { const x = bend(a, e), y = Math.min(wave(a, e), Math.PI / 2); return [Math.sin(x) * Math.cos(y), -Math.sin(y), -Math.cos(x) * Math.cos(y)]; };
  const rings = [-1.1];
  while (rings.at(-1) < 1.45) rings.push(rings.at(-1) + range(.085, .15));
  rings[rings.length - 1] = Math.PI / 2;
  const N = 32, beam = Array.from({ length: N }, (_, i) => (i % 2 ? .08 : -.04) + range(-.04, .04));
  const ray = beam.map((_, i) => (i + range(-.18, .18)) * TAU / N); ray.push(ray[0] + TAU);
  cells = [];
  const addCells = (rings) => { for (let k = 0; k < rings.length - 1; k++) {
    const e0 = rings[k], e1 = rings[k + 1], wide = Math.cos((e0 + e1) / 2);
    const join = wide < .2 ? 4 : wide < .4 ? 2 : 1; // 天頂に近いほど、隣どうしをまとめる
    for (let j = 0; j < N; j += join) {
      const a0 = ray[j], a1 = ray[j + join], n = wide > .55 && rnd() < .72 ? 2 : 1, cut = range(.35, .65);
      for (let i = 0; i < n; i++) {
        const a = n === 1 ? a0 : i ? lerp(a0, a1, cut) : a0, b = n === 1 || i ? a1 : lerp(a0, a1, cut), pts = [];
        for (let s = 0; s <= 4; s++) pts.push(at(lerp(a, b, s / 4), e0));
        pts.push(at(b, (e0 + e1) / 2));
        for (let s = 4; s >= 0; s--) pts.push(at(lerp(a, b, s / 4), e1));
        pts.push(at(a, (e0 + e1) / 2));
        const streaks = Array.from({ length: 4 }, () => { const u = range(.15, .85), v = u + range(-.25, .25); return [at(a, lerp(e0, e1, u)), at((a + b) / 2, lerp(e0, e1, (u + v) / 2 + .08)), at(b, lerp(e0, e1, v))]; });
        cells.push({ pts, streaks, mid: at((a + b) / 2, (e0 + e1) / 2), e: (e0 + e1) / 2, tone: beam[j] + range(-.07, .07), hue: rnd() < .52 ? 0 : 1 + Math.floor(rnd() * 3) });
      }
    }
  } };
  addCells(rings);
  if (scene) { // 最後にグラスを見下ろすので、地平より下も夜空のガラスで埋める。下ほど照明でピンクになる
    const keep = rnd; rnd = seed(82);
    const low = [-Math.PI / 2 + .02]; while (low.at(-1) < -1.26) low.push(low.at(-1) + range(.085, .15)); low.push(-1.1);
    addCells(low); rnd = keep;
    placeStars();
  }
}

// ポスターの絵の星。ステンドグラスの後ろにある光で、ガラスを照らす。鉛の線は光の上に引くので、光に照らされたガラスに見える
let bigStars = [], dots = [];
const glowArt = (() => { // 光のにじみ。中心ほど明るい
  const [c, g] = layer(128, 128, 1), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, a] of [[0, 1], [.18, .7], [.45, .22], [1, 0]]) gr.addColorStop(at, `rgba(255,240,205,${a})`);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return c;
})();
function placeStars() {
  const keep = rnd; rnd = seed(84);
  const dirOf = (a, e) => [Math.sin(a) * Math.cos(e), -Math.sin(e), -Math.cos(a) * Math.cos(e)];
  // [方位, 高さ, 大きさ, 8本か]。最初の画面に3つ、回り込むと見える範囲に5つ。題字の後ろ (方位 .2〜.48、高さ .15 以上) は避ける
  const spots = [[-.36, .15, .09, false], [-.05, .2, .075, true], [.13, .09, .06, false],
    [.95, .55, .12, false], [1.35, .3, .09, true], [1.7, .62, .13, false], [.4, .8, .1, true], [1.2, .95, .11, false]];
  bigStars = spots.map(([a0, e0, size, eight]) => {
    const v = dirOf(a0 + range(-.05, .05), e0 + range(-.03, .03)), t1 = unit(cross([0, -1, 0], v)), t2 = cross(v, t1), n = eight ? 16 : 8, tilt = range(-.12, .12);
    const star = (k) => Array.from({ length: n }, (_, i) => { // 縦に長い十字。8本のときは斜めの先端を短くする
      const a = i * TAU / n + tilt, d = i % 2 ? .2 : eight && i % 4 === 2 ? .45 : i % (eight ? 8 : 4) === 0 ? 1 : .6;
      return unit(add(v, add(t2.map((x) => x * Math.cos(a)), t1, Math.sin(a)), size * d * k));
    });
    return { v, size, outer: star(1), inner: star(.4) };
  });
  // 実際のステンドグラスの原色。コバルトの青、エメラルドの緑、金色、紫、透明に近い白。桜色と同じ系統のルビーの赤は少なめ
  const PRIMARY = [['#1d3fe0', 26], ['#2a2cc0', 16], ['#0f9fb4', 14], ['#139a58', 12], ['#f2b21c', 9], ['#6a28c8', 10], ['#a8123c', 4], ['#e4ecff', 4]];
  const total = PRIMARY.reduce((a, [, w]) => a + w, 0);
  for (const c of cells) {
    if (rnd() > .42) continue; // 4割ほどのガラス片を原色にする
    let x = rnd() * total; for (const [col, w] of PRIMARY) { x -= w; if (x <= 0) { c.prim = col; break; } }
  }
  for (const c of cells) { // 手吹きのガラスの泡。1枚に0〜3個、丸か楕円
    const n = Math.floor(rnd() * 4); c.seeds = [];
    for (let i = 0; i < n; i++) { const q = pick(c.pts), k = range(.15, .7); c.seeds.push({ v: unit(mix3(c.mid, q, k)), r: S * range(.0018, .0042) }); }
  }
  // ポスターの飛び散った粒。小さい光の点
  const disc = (a, e, r) => {
    const v = dirOf(a, e);
    dots.push({ v, r, a: range(.45, .8) });
  };
  dots = [];
  const seen = () => rnd() < .85 ? range(-.75, 2.3) : range(-Math.PI, Math.PI); // カメラが向く範囲に集める
  const splash = (a0, e0, n, spread) => { for (let i = 0; i < n; i++) { const d = spread * Math.pow(rnd(), 1.6), t = range(0, TAU); disc(a0 + Math.cos(t) * d / Math.max(.3, Math.cos(e0)), e0 + Math.sin(t) * d, S * (i === 0 ? range(.007, .013) : range(.003, .0075))); } };
  for (let c = 0; c < 26; c++) splash(range(-.55, .55), .3 * Math.sqrt(rnd()) - .02, 5 + Math.floor(rnd() * 12), range(.03, .09)); // 最初の画面。上の方ほど多い
  for (let c = 0; c < 70; c++) splash(seen(), rnd() < .8 ? range(-.08, 1) : range(1, 1.5), 4 + Math.floor(rnd() * 14), range(.04, .13));
  for (let i = 0; i < 220; i++) disc(seen(), -.2 + 1.6 * Math.pow(rnd(), .9), S * range(.003, .008));
  rnd = keep;
}

// PC の背景は、後ろから光が当たったガラスの色。明るさの幅は不透明な絵の10〜15倍 (Encyclopedia.com "Stained Glass")
// 桜色を引き立てる色を中心にする。ピンクの反対側の青緑と緑を、紺と青紫に混ぜる。桜色と同じ系統の赤紫やピンクは使わない
const NIGHT_LIT = [['#000000', 0], ['#14b3a6', .38], ['#22a05a', .32], ['#5b2ec4', .36]].map(([c, k]) => Array.from({ length: 65 }, (_, i) => mix(ramp(['#0c1863', '#13299a', '#1c45cc', '#2266de', '#1f8fc8', '#2bb2b0', '#8fdcc8'], i / 64), c, k)));
const NIGHT = [['#000000', 0], ['#2a86a8', .3], ['#7a3fa0', .34], ['#c04a7c', .26]].map(([c, k]) => Array.from({ length: 65 }, (_, i) => mix(ramp(['#0b1233', '#101c4d', '#1b2f78', '#38409a', '#7a4a9c', '#c9648f', '#f3a9a8'], i / 64), c, k)));

// 枝と花。奥行きのある位置に置く
function buildTree() {
  const P = portrait
    ? { main: [[-.05, .2, .1], [.18, .29, .02], [.4, .42, -.06], [.6, .5, .0], [.86, .66, .08]], sub: [[-.05, .66, .1], [.12, .71, .14], [.3, .8, .1]],
        mainRoot: [[-1.5, -.45, .1], [-.95, -.18, .16], [-.5, .02, .14]], subRoot: [[-.5, .02, .14], [-.4, .3, .12], [-.24, .54, .1]],
        spots: [.16, .4, .62, .85], per: [9, 10, 9, 7], side: [[.3, .06, .02, .34, 7], [.5, .1, -.04, -.36, 7], [.72, .06, .03, .3, 6]] }
    : { main: [[-.03, .1, .06], [.12, .2, .0], [.28, .3, -.06], [.44, .43, -.02], [.6, .5, .05], [.75, .62, .02], [.87, .69, -.06]], sub: [[-.03, .6, .12], [.07, .67, .16], [.17, .77, .14], [.25, .82, .08]],
        mainRoot: [[-1.4, -.7, .1], [-.9, -.42, .16], [-.45, -.17, .12]], subRoot: [[-.45, -.17, .12], [-.36, .16, .12], [-.2, .43, .12]],
        spots: [.17, .37, .55, .72, .88], per: [10, 12, 11, 10, 7], side: [[.27, .06, -.05, .34, 8], [.42, .08, -.07, -.38, 9], [.6, .06, -.05, .36, 8], [.74, .06, -.03, -.3, 7]] };
  const curve = (q) => { // Catmull-Rom。x は幅、y は高さ、z は S に対する割合
    const out = [], v = [q[0], ...q, q.at(-1)], m = [W, H, S];
    for (let i = 1; i < v.length - 2; i++) for (let s = 0; s < 8; s++) {
      const t = s / 8;
      out.push([0, 1, 2].map((k) => m[k] * .5 * (2 * v[i][k] + (v[i + 1][k] - v[i - 1][k]) * t + (2 * v[i - 1][k] - 5 * v[i][k] + 4 * v[i + 1][k] - v[i + 2][k]) * t * t + (3 * v[i][k] - v[i - 1][k] - 3 * v[i + 1][k] + v[i + 2][k]) * t ** 3)));
    }
    out.push(q.at(-1).map((x, k) => x * m[k]));
    return out;
  };
  const at = (pts, t) => pts[Math.round(t * (pts.length - 1))];
  wood = []; flowers = []; buds = [];
  let up, dn, mid; // 上下の破片は、別々の位置で色が変わる
  const shard = (i) => {
    if (i % 2 === 0) dn = pick(['#a8482f', '#c4633a', '#8a3530', '#b5562f', '#d47f45']);
    if (i % 4 === 1 || !up) up = rnd() < .1 ? '#2b7a96' : pick(['#4a1f33', '#5d2430', '#371a36', '#6e2b2f']);
    if (i % 2 === 0 || mid === undefined) mid = range(-.35, .35);
    return { up, dn, bias: mid };
  };
  const limb = (pts, w0, w1) => {
    const r = pts.map((_, i) => lerp(w0, w1, i / (pts.length - 1)) * (1 + .14 * Math.sin(i * 2.3) + (i % 6 === 3 ? .28 : 0)) / 2);
    for (let i = 0; i < pts.length - 1; i++) wood.push({ a: pts[i], b: pts[i + 1], ra: r[i], rb: r[i + 1], mid: mix3(pts[i], pts[i + 1], .5), joint: i % 2 === 0, half: i % 4 === 1, ...shard(i) });
    return pts;
  };
  const near = (pts, q) => pts.reduce((m, o) => Math.hypot(o[0] - q[0], (o[1] - q[1]) * .5, o[2] - q[2]) < Math.hypot(m[0] - q[0], (m[1] - q[1]) * .5, m[2] - q[2]) ? o : m);
  const cluster = (pts, t, n) => {
    const c = at(pts, t), own = [];
    const spot = (r) => { const a = range(-1.75, 1.75), b = range(0, Math.PI), k = Math.abs(a) > 1.3 ? .6 : 1; return [Math.sin(a) * Math.cos(b) * r * 1.2 * k, Math.cos(a) * r * k, Math.sin(a) * Math.sin(b) * r * 1.1 * k]; };
    for (let tries = 0; own.length < n && tries < 500; tries++) {
      const o = spot(L * range(.6, 1.2 + n * .19)), q = add(c, o);
      if (own.some((f) => Math.hypot(f.p[0] - q[0], f.p[1] - q[1], (f.p[2] - q[2]) * .6) < L * 1.4)) continue;
      const away = unit(o); // 枝から外へ向き、下を向き気味。向きは花ごとに大きくばらつく
      own.push(flower(q, unit([away[0] * .6 + range(-.6, .6), away[1] * .3 + .3 + range(-.4, .4), away[2] * .4 + .66 + range(-.6, .4)]), near(pts, q)));
    }
    flowers.push(...own);
    for (let i = 0; i < 2; i++) { const o = spot(L * range(1.6, 2 + n * .17)), q = add(c, o); buds.push({ p: q, root: near(pts, q), dir: unit([o[0], Math.abs(o[1]) + L * .5, o[2]]) }); }
  };
  // 花びら1枚ずつが、立体の中で独立した向きを持つガラス板。n は花の正面
  const flower = (p, n, root) => {
    const size = L * range(.84, 1.16), spin = range(0, TAU), cup = range(.08, .5), hue = Math.floor(rnd() * TINTS.length);
    const u = unit(cross(Math.abs(n[1]) > .9 ? [1, 0, 0] : [0, 1, 0], n)), v = cross(n, u);
    const petals = Array.from({ length: 5 }, (_, i) => {
      const q = spin + i * TAU / 5 + range(-.12, .12), c = cup + range(-.2, .2), roll = range(-.22, .22);
      const ray = add(u.map((x) => x * Math.cos(q)), v, Math.sin(q)), across = cross(n, ray);
      const out = add(ray.map((x) => x * Math.cos(c)), n, Math.sin(c)), face = cross(out, across);
      const tint = (hue + Math.floor(range(-1.5, 2.5)) + TINTS.length) % TINTS.length + (rnd() < .5 ? TINTS.length : 0);
      return { base: p, out, side: add(across.map((x) => x * Math.cos(roll)), face, Math.sin(roll)), size: size * range(.86, 1.1),
        art: rnd() < .035 ? sprites.accent : sprites[tint], t0: rnd() < .22 ? .03 + rnd() * .85 : 9, ...flight() }; // 散るのは2割ほど
    });
    return { p, n, u, v, root, size, petals };
  };
  const w = S * (portrait ? .032 : .031), grown = (root, pts, w0, w1) => { // 見える部分の太さを変えずに、根元側へ太くしながら伸ばす
    const all = curve([...root, ...pts]), k = root.length * 8, n = all.length - 1;
    limb(all, w0 + (w0 - w1) * k / (n - k), w1); return all.slice(k);
  };
  const main = grown(P.mainRoot, P.main, w, w * .22), sub = grown(P.subRoot, P.sub, w * .62, w * .2);
  P.spots.forEach((t, i) => cluster(main, t, P.per[i]));
  for (const [t, dx, dy, dz, n] of P.side) { // 手前と奥へ伸びる枝。回り込んだときに厚みが見える
    const o = at(main, t), b = [o[0] / W, o[1] / H, o[2] / S];
    const twig = limb(curve([b, [b[0] + dx * .4, b[1] + dy * .8, b[2] + dz * .5], [b[0] + dx, b[1] + dy, b[2] + dz]]), w * .42, w * .14);
    cluster(twig, .62, Math.ceil(n / 2)); cluster(twig, 1, Math.floor(n / 2) + 1);
  }
  cluster(sub, portrait ? .8 : .66, portrait ? 4 : 6);
  pivot = [W * .5, H * .43, 0];
}

// 風に乗る動き。横へ流れながら沈むだけで、枝より上へは行かない
const flight = () => ({ dur: range(.14, .3), far: range(.9, 1.7) * S, sink: range(.55, 1.15) * S, depth: range(-.45, .45) * S, sway: range(.015, .045) * S,
  axis: unit([range(-1, 1), range(-1, 1), range(-1, 1)]), turn: range(5, 14) });

// 量を足すための花びら。生まれる場所は、必ずどれかの花の位置
function buildLoose() {
  loose = Array.from({ length: portrait ? 420 : 800 }, () => {
    const f = pick(flowers), out = unit([range(-1, 1), range(-1, 1), range(-1, 1)]);
    return { base: f.p, out, side: unit(cross(out, unit([range(-1, 1), range(-1, 1), .3]))), size: L * range(.7, 1.05), art: pick(sprites), t0: range(-.06, .9), extra: true, ...flight() };
  });
}

function buildItems() {
  big = Math.min(W * (portrait ? 1 : .46), H * (portrait ? .56 : .66));
  document.documentElement.style.setProperty('--L', `${still ? Math.min(420, W * .92) : big}px`);
  holder.replaceChildren();
  // 枝のうち、手前に見える花から1枚ずつ選ぶ
  const starts = [.55, .3, .75, .45, .65].map((t) => flowers[Math.floor(t * flowers.length)].petals[2]);
  ITEMS.forEach((it, i) => {
    const el = document.createElement('a');
    el.className = 'petal'; el.href = `#${it.id}`;
    const face = (col) => {
      const [c, q] = layer(big, big, dpr);
      q.translate(big / 2, big * .985); rnd = seed(200 + i); bigPetal(q, big * .97, col, i % 2 ? -1 : 1); return c;
    };
    const words = document.createElement('span'); words.className = 'words';
    const b = document.createElement('b'); b.textContent = it.name;
    const sm = document.createElement('small'); sm.textContent = it.text;
    words.append(b, sm);
    const pink = face('#e57295'), own = face(it.color);
    el.append(pink, own, words);
    holder.append(el);
    const box = [-SP * .515, -SP * 1.015, SP * 1.03, SP * 1.03]; // 大きい花びらの絵を、立体の花びらとして描くときの配置
    Object.assign(it, { el, own, pink, words, sm, home: starts[i], art: { dim: pink, lit: own, box } });
    it.home.item = true; // この1枚は、散り始めたら大きい方へ引き継ぐ
    it.home.t0 = START + i * STEP;
    it.focus = 0;
    if (still) own.style.opacity = 1;
  });
}

// PC では、桜を瓶より奥へ下げる。正面から見た絵が変わらないよう、カメラから遠ざけた分だけ大きくする
let treeK = 1; // 桜を大きくした倍率。花柄の太さに使う
let TREE_DEPTH = .2; // 下げる量 (S に対する割合)
let TREE_TILT = .4; // 画面の右ほど奥へ (正) か手前へ (負) 傾ける量。最初の画面の見た目は変わらない
function deepen(z) {
  const k = (D + z * S) / D, cam = [W / 2, H / 2, D], seen = new Set(); treeK = k;
  const move = (q) => { if (seen.has(q)) return; seen.add(q); const sx = (q[0] - W / 2) * D / (D - q[2]) / W, kk = (D + (z + TREE_TILT * sx) * S) / D; for (let i = 0; i < 3; i++) q[i] = cam[i] + (q[i] - cam[i]) * kk; };
  const grow = (o) => { o.size *= k; for (const f of ['far', 'sink', 'depth', 'sway']) if (o[f] !== undefined) o[f] *= k; };
  for (const o of wood) { move(o.a); move(o.b); move(o.mid); o.ra *= k; o.rb *= k; }
  for (const f of flowers) { move(f.p); move(f.root); f.size *= k; f.petals.forEach((o) => { move(o.base); grow(o); }); }
  for (const b of buds) { move(b.p); move(b.root); b.big = k; }
  for (const o of loose) { move(o.base); grow(o); }
}

// ---- カクテルグラスと瓶 ----------------------------------------------------
// どちらも縦軸のまわりの回転体。輪郭は [高さ, 半径] で、どちらも全体の高さに対する割合
const PROFILE = {
  bottle: [[0, .15], [.03, .165], [.56, .165], [.63, .148], [.7, .1], [.76, .066], [.79, .056], [.93, .056], [.94, .068], [1, .068]],
  glass: [[0, .2], [.022, .2], [.03, .022], [.5, .018], [.53, .04], [1, .36]],
};
const LIQ = .9; // カクテルの液面の高さ
const radiusAt = (pr, h) => { for (let i = 1; i < pr.length; i++) if (h <= pr[i][0]) return lerp(pr[i - 1][1], pr[i][1], (h - pr[i - 1][0]) / (pr[i][0] - pr[i - 1][0] || 1)); return pr.at(-1)[1]; };
// ガラス片の割り付け。breaks は横の切れ目の高さ、cutsFor は帯ごとの縦の切れ目 (-1 が左端、1 が右端)
function panes(breaks, cutsFor, colorFor) {
  const tilt = breaks.map((_, i) => i && i < breaks.length - 1 ? range(-.025, .025) : 0), out = [];
  for (let i = 0; i < breaks.length - 1; i++) {
    const cuts = cutsFor(i), lean = cuts.map((c) => Math.abs(c) === 1 ? [0, 0] : [range(-.06, .06), range(-.06, .06)]);
    const lo = (s) => breaks[i] + tilt[i] * s, hi = (s) => breaks[i + 1] + tilt[i + 1] * s;
    for (let j = 0; j < cuts.length - 1; j++) {
      const a0 = cuts[j] + lean[j][0], a1 = cuts[j] + lean[j][1], c0 = cuts[j + 1] + lean[j + 1][0], c1 = cuts[j + 1] + lean[j + 1][1];
      out.push({ pts: [[lo(a0), a0], [lo(c0), c0], [hi(c1), c1], [hi(a1), a1]], ...colorFor(i, j) });
    }
  }
  return out;
}

// 瓶を通る光。断面を円とみなし、外側のガラス、内側の空気か水を順に通る光線をスネルの法則で追う
// u は瓶の中心からの距離 (半径を1とする)。返すのは、瓶を出た位置と向き
function trace(u, rin, nGlass, nCore) {
  let x = u, z = 2, dx = 0, dz = -1;
  for (let k = 0; k < 12; k++) {
    let best = Infinity, hit = 0;
    for (const R of [1, rin]) {
      const b = x * dx + z * dz, d = b * b - (x * x + z * z - R * R); if (d < 0) continue;
      for (const t of [-b - Math.sqrt(d), -b + Math.sqrt(d)]) if (t > 1e-7 && t < best) { best = t; hit = R; }
    }
    if (best === Infinity) break;
    x += dx * best; z += dz * best;
    const nx = x / hit, nz = z / hit, inward = dx * nx + dz * nz < 0;
    const n1 = inward ? (hit === 1 ? 1 : nGlass) : (hit === 1 ? nGlass : nCore), n2 = inward ? (hit === 1 ? nGlass : nCore) : (hit === 1 ? 1 : nGlass);
    const N = inward ? [nx, nz] : [-nx, -nz], ci = -(dx * N[0] + dz * N[1]), eta = n1 / n2, k2 = 1 - eta * eta * (1 - ci * ci);
    if (k2 < 0) { dx += 2 * ci * N[0]; dz += 2 * ci * N[1]; continue; } // 全反射
    const m = eta * ci - Math.sqrt(k2); dx = eta * dx + m * N[0]; dz = eta * dz + m * N[1];
    const l = Math.hypot(dx, dz); dx /= l; dz /= l;
    if (!inward && hit === 1) return { x, z, dx, dz };
  }
  return { x: u, z: 0, dx: 0, dz: -1 };
}
const LENS = {};
const water = query.has('water'); // 瓶は空。?water で水を入れる
const lens = () => LENS[water] ??= Array.from({ length: 257 }, (_, i) => trace((i / 128 - 1) * .995, .92, 1.52, water ? 1.333 : 1));

let PLACE = { bottle: -.15, glass: .25, foot: 1.1, bx: .25, gx: .64, gtop: .64 }; // 瓶とグラスの奥行き (S に対する割合)。正面から見た位置と大きさは変わらない
function buildVessels() {
  vessels = null; if (!scene) return;
  const keep = rnd; rnd = seed(83);
  // 正面から見た画面上の位置 (sx, sy) と奥行き z から、世界の位置を求める
  const spot = (sx, sy, z) => [W / 2 + (sx - .5) * W * (D - z) / D, H / 2 + (sy - .5) * H * (D - z) / D, z];
  const stand = (sx, top, bottom, z, profile) => { const base = spot(sx, bottom, z), h = base[1] - spot(sx, top, z)[1]; return { base, h, profile, center: add(base, [0, -h * .5, 0]) }; };
  // 瓶は桜より手前、グラスはさらに手前。カメラは瓶を中心に回るので、瓶は止まり、グラスは右へ、桜は左へ流れる
  const b = stand(PLACE.bx ?? .25, .13, 1.2, S * PLACE.bottle, PROFILE.bottle), g = stand(PLACE.gx ?? .8, PLACE.gtop ?? .7, PLACE.foot ?? 1.1, S * PLACE.glass, PROFILE.glass);
  b.dist = D - b.center[2];
  b.screen = [W / 2 + (b.center[0] - W / 2) * D / b.dist, H / 2 + (b.center[1] - H / 2) * D / b.dist];
  b.panes = panes([0, .1, .33, .56, .66, .76, .79, .93, 1], (i) => i < 5 ? [-1, -.6, -.36, range(.1, .5), 1] : [-1, -.45, -.1, 1],
    (i, j) => j === 1 ? { color: '#ffffff', alpha: .24 } : { color: pick(['#9d93ea', '#8580d8', '#b3a6f0', '#7f8be0', '#c2b4f2']), alpha: range(.1, .2) });
  const rl = radiusAt(g.profile, LIQ) * g.h;
  Object.assign(g, { rl, liquid: add(g.base, [0, -LIQ * g.h, 0]), dist: radiusAt(g.profile, 1) * g.h * D / (H * .62) });
  g.dist0 = D - g.liquid[2]; g.screen = [W / 2 + (g.liquid[0] - W / 2) * D / g.dist0, H / 2 + (g.liquid[1] - H / 2) * D / g.dist0];
  g.lower = panes([.53, .66, .79, LIQ], () => [-1, -.6, -.34, range(.05, .45), 1],
    (i, j) => ({ color: j === 1 ? '#fde3ea' : pick(['#f4a5ab', '#ee8ba0', '#f7bdbb', '#e57295', '#f9c6cf', '#f08fa6']), alpha: 1 }));
  g.upper = panes([LIQ, 1], () => [-1, -.6, -.34, 1], (i, j) => ({ color: j === 1 ? '#ffffff' : '#efe9fb', alpha: j === 1 ? .6 : .35 }));
  // 液面に浮かぶ小さい花びら。散った花びらが少しずつたまっていく
  g.floaters = Array.from({ length: 22 }, () => {
    const a = range(0, TAU), r = range(.55, .88) * rl, d = range(0, TAU);
    return { at: [Math.cos(a) * r, Math.sin(a) * r], out: [Math.cos(d), 0, Math.sin(d)], side: [-Math.sin(d), 0, Math.cos(d)], size: rl * range(.2, .3), art: pick(sprites), t0: range(.12, .8), phase: range(0, TAU), close: true };
  });
  // 項目の花びらは、液面の上に5枚の花の形で浮かぶ。最後のカメラから見て、1枚目が画面の上を向く
  const len = H * .45 * g.dist / D * .97, ye = TURN[1] * Math.PI / 180, up = [Math.sin(ye), 0, -Math.cos(ye)], rt = [Math.cos(ye), 0, Math.sin(ye)];
  ITEMS.forEach((it, i) => {
    const t = i * TAU / 5, out = add(up.map((x) => x * Math.cos(t)), rt, Math.sin(t)), side = add(rt.map((x) => x * Math.cos(t)), up, -Math.sin(t));
    Object.assign(it, { len, out, side, base: add(g.liquid, out, len * .04), spot: add(g.liquid, out, len * .54) });
  });
  // 左の画面外から吹き込み、瓶の後ろを通る花びら
  loose.push(...Array.from({ length: 240 }, () => {
    const out = unit([range(-1, 1), range(-1, 1), range(-1, 1)]);
    return { base: spot(range(-.35, -.08), range(.2, .8), range(-.35, .15) * S), out, side: unit(cross(out, unit([range(-1, 1), range(-1, 1), .3]))), size: L * range(.7, 1.05), art: pick(sprites), t0: range(-.1, .88), ...flight() };
  }));
  vessels = { bottle: b, glass: g };
  clearVessels();
  pickHomes();
  rnd = keep;
}

// 器の中に入り込む点を、器の軸から外へ、一番近い向きに押し出す。カメラがどこへ回っても器に刺さって見えない
// 返り値は押し出したかどうか。margin は点のまわりに広がる花びらの分の余裕
function keepOut(o, q, margin) {
  const h = (o.base[1] - q[1]) / o.h; if (h < -.05 || h > 1.05) return false;
  const R = radiusAt(o.profile, clamp(h, 0, 1)) * o.h + margin, dx = q[0] - o.base[0], dz = q[2] - o.base[2], d = Math.hypot(dx, dz);
  if (d >= R) return false;
  const ux = d > 1e-6 ? dx / d : 1, uz = d > 1e-6 ? dz / d : 0;
  q[0] = o.base[0] + ux * R; q[2] = o.base[2] + uz * R; return true;
}
// 枝と花を、瓶とグラスから外へよける。点は枝と花で共有しているので、枝はつながったまま器を避ける
// 枝の近くの花を、花びらが枝にかからない距離まで離す。花柄の根元は枝に残す
function untangle() {
  const closest = (w, q) => { const d = add(w.b, w.a, -1), t = clamp(dot(add(q, w.a, -1), d) / (dot(d, d) || 1)); return [mix3(w.a, w.b, t), lerp(w.ra, w.rb, t)]; };
  for (let pass = 0; pass < 3; pass++) for (const f of flowers) for (const w of wood) {
    const [c, r] = closest(w, f.p), v = add(f.p, c, -1), d = Math.hypot(...v), need = f.size * 1.05 + r;
    if (d >= need) continue;
    const u = d > 1e-6 ? v.map((x) => x / d) : f.n; for (let i = 0; i < 3; i++) f.p[i] = c[i] + u[i] * need;
  }
}
function clearVessels() {
  const pad = L * treeK * 2.8, out = (q) => { for (let k = 0; k < 2; k++) for (const o of [vessels.bottle, vessels.glass]) keepOut(o, q, pad); };
  const seen = new Set(), once = (q) => { if (!seen.has(q)) { seen.add(q); out(q); } };
  for (const w of wood) { once(w.a); once(w.b); w.mid.splice(0, 3, ...mix3(w.a, w.b, .5)); }
  for (const b of buds) { once(b.p); once(b.root); }
  for (const f of flowers) once(f.root);
  // 花は、枝から離す処理と器から離す処理を交互に繰り返す。片方だけだと、もう片方の近くへ押し戻される
  for (let round = 0; round < 4; round++) { untangle(); for (const f of flowers) out(f.p); }
}

// 項目の花びらは、紹介が始まると画面のいちばん手前に重ねる花びらに切り替わる。
// 元の花びらが瓶やグラスの後ろにあると、切り替えた瞬間に前へ出て見えるので、その時点で重ならない花から選び直す
function pickHomes() {
  const keep = eye, used = new Set();
  ITEMS.forEach((it, i) => {
    const t0 = START + i * STEP; eye = camera(t0);
    const box = (o) => { const f = frameOf(o); if (!f) return null; const q = f.hs.flatMap((h) => [f.at(h, -1), f.at(h, 1)]); return [Math.min(...q.map((v) => v[0])), Math.max(...q.map((v) => v[0])), Math.min(...q.map((v) => v[1])), Math.max(...q.map((v) => v[1]))]; };
    const boxes = [box(vessels.bottle), box(vessels.glass)].filter(Boolean), pad = W * .04;
    const free = ([x, y]) => !boxes.some(([x0, x1, y0, y1]) => x > x0 - pad && x < x1 + pad && y > y0 - pad && y < y1 + pad);
    const order = flowers.map((f, k) => [f, Math.abs(k - Math.floor([.55, .3, .75, .45, .65][i] * flowers.length))]).sort((a, b) => a[1] - b[1]);
    for (const [f] of order) {
      const q = project(f.p); if (used.has(f) || q[3] <= 0 || q[0] < W * .08 || q[0] > W * .72 || q[1] < H * .12 || q[1] > H * .7 || !free(q)) continue;
      it.home.item = false; it.home.t0 = 9; // 元の候補は、ふつうの花びらに戻す
      it.home = f.petals[2]; it.home.item = true; it.home.t0 = t0; used.add(f); break;
    }
  });
  eye = keep;
}

// 毎コマ、器をカメラに向けたときの座標。s は輪郭上の左右 (-1〜1) で、手前側の面の点を返す
function frameOf(o) {
  const mid = o.center; if (dot(add(mid, eye.pos, -1), eye.dir) < D * .1) return null;
  const v = add(eye.pos, mid, -1), F = unit([v[0], 0, v[2]]), R = [F[2], 0, -F[0]];
  const point = (h, x, y) => { const w = radiusAt(o.profile, h) * o.h; return project([o.base[0] + (R[0] * x + F[0] * y) * w, o.base[1] - h * o.h, o.base[2] + (R[2] * x + F[2] * y) * w]); };
  const faces = (h) => { // その高さの手前の外壁が、カメラの側を向いているか
    const slope = (radiusAt(o.profile, h + .01) - radiusAt(o.profile, h - .01)) / .02, w = radiusAt(o.profile, h) * o.h;
    const q = [o.base[0] + F[0] * w, o.base[1] - h * o.h, o.base[2] + F[2] * w];
    return dot(unit([F[0], slope, F[2]]), add(eye.pos, q, -1)) > 0;
  };
  // 見上げたときの肩のように、外側の面が裏を向く高さでは、手前へふくらませずに軸を通る面の上に描く
  const at = (h, s) => { const c = clamp(s, -1, 1); return point(h, c, faces(h) ? Math.sqrt(1 - c * c) : 0); };
  const poly = (pts, n = 6) => { const path = new Path2D(); pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]; for (let k = 0; k < n; k++) { const q = at(lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)); path.lineTo(q[0], q[1]); } }); path.closePath(); return path; };
  const ring = (h) => { const path = new Path2D(); for (let i = 0; i < 32; i++) { const a = i / 32 * TAU, q = point(h, Math.cos(a), Math.sin(a)); path.lineTo(q[0], q[1]); } path.closePath(); return path; };
  const hs = o.profile.flatMap(([h], i) => i ? Array.from({ length: 6 }, (_, k) => lerp(o.profile[i - 1][0], h, (k + 1) / 6)) : [0]);
  const silhouette = () => { const path = new Path2D(); for (const h of hs) { const q = at(h, -1); path.lineTo(q[0], q[1]); } for (const h of [...hs].reverse()) { const q = at(h, 1); path.lineTo(q[0], q[1]); } path.closePath(); return path; };
  const sides = () => { const path = new Path2D(); for (const s of [-1, 1]) { path.moveTo(...at(0, s)); for (const h of hs) { const q = at(h, s); path.lineTo(q[0], q[1]); } } return path; }; // 口が開いた器の輪郭。左右の縁だけで、口を横切る線は引かない
  const above = (h) => eye.pos[1] < o.base[1] - h * o.h;
  return { at, poly, ring, silhouette, sides, above, faces, hs, R, k: project(mid)[2] };
}
function shade(f, list, lw) {
  for (const pn of list) {
    const path = f.poly(pn.pts);
    ctx.globalAlpha = pn.alpha; ctx.fillStyle = pn.color; ctx.fill(path); ctx.globalAlpha = 1;
    if (scene) { ctx.save(); ctx.clip(path); ctx.strokeStyle = `rgba(30,10,60,${.1 + pn.alpha * .14})`; ctx.lineWidth = lw * 5; ctx.stroke(path); ctx.restore(); } // 鉛の近くを暗く
    ctx.strokeStyle = LEAD; ctx.lineWidth = lw; ctx.stroke(path);
  }
}

// 瓶。後ろの絵を写し取り、縦1列ごとに、瓶を通った光が来る位置から描き直す
function drawBottle(o) {
  const f = frameOf(o); if (!f) return;
  const c = project(o.center); if (c[0] < -W * .5 || c[0] > W * 1.5) return;
  const table = lens(), dev = (q) => [(q[0] * view.k + view.x) * dpr, (q[1] * view.k + view.y) * dpr];
  // 見上げると肩の手前の面は左右の縁より下へふくらむので、範囲は手前の面の点で測る
  const across = [-1, -.6, -.25, 0, .25, .6, 1];
  const spot = (h) => across.map((s) => dev(f.at(h, s)));
  const edge = f.hs.flatMap(spot), xs = edge.map((q) => q[0]), ys = edge.map((q) => q[1]);
  const pad = (Math.max(...xs) - Math.min(...xs)) * .5; // 光が曲がって届く範囲として、左右に瓶の半径1つ分を足す
  const bx = clamp(Math.floor(Math.min(...xs) - pad), 0, canvas.width), by = clamp(Math.floor(Math.min(...ys) - 4), 0, canvas.height);
  const bw = clamp(Math.ceil(Math.max(...xs) + pad), 0, canvas.width) - bx, bh = clamp(Math.ceil(Math.max(...ys) + 4), 0, canvas.height) - by;
  if (bw < 2 || bh < 2) return;
  backCtx.setTransform(1, 0, 0, 1, 0, 0); backCtx.drawImage(canvas, bx, by, bw, bh, bx, by, bw, bh);
  const dist = Math.hypot(...add(o.center, eye.pos, -1)), Lbg = S * .35, shrink = dist / (dist + Lbg);
  const pr = o.profile, bands = pr.slice(1).flatMap(([h, r], i) => { const n = Math.abs(r - pr[i][1]) < 1e-4 ? 1 : Math.max(1, Math.round(Math.abs(dev(f.at(h, 0))[1] - dev(f.at(pr[i][0], 0))[1]) / 40)); return Array.from({ length: n }, (_, k) => [lerp(pr[i][0], h, k / n), lerp(pr[i][0], h, (k + 1) / n)]); });
  for (const [h0, h1] of bands) {
    // 帯ごとに、手前の面の形で切り抜いてから描く。隣の帯と重ならない
    const pts = [...spot(h0), ...spot(h1)], l0 = dev(f.at(h0, -1)), r0 = dev(f.at(h0, 1)), l1 = dev(f.at(h1, -1)), r1 = dev(f.at(h1, 1));
    const cx = (l0[0] + r0[0] + l1[0] + r1[0]) / 4, rs = (r0[0] - l0[0] + r1[0] - l1[0]) / 4;
    const top = Math.max(0, Math.floor(Math.min(...pts.map((q) => q[1])) - 1)), bottom = Math.min(canvas.height, Math.ceil(Math.max(...pts.map((q) => q[1])) + 1)), tall = bottom - top;
    if (tall <= 0 || rs < 1) continue;
    flat(); ctx.save(); ctx.clip(f.poly([[h0, -1], [h0, 1], [h1, 1], [h1, -1]], 10)); ctx.setTransform(1, 0, 0, 1, 0, 0);
    const lr = Lbg / (radiusAt(pr, (h0 + h1) / 2) * o.h), xa = [], src = [];
    for (let k = 0; k <= 24; k++) { // 縁ほど細かく24に区切り、各点で光が来る位置を求める。区切りの間は直線で補う
      const u = -Math.cos(Math.PI * k / 24) * .995, q = (u / .995 + 1) * 128, i = Math.min(255, Math.floor(q)), t = q - i;
      const ray = (e) => e.dz < -.05 ? e.x + e.dx * (-lr - e.z) / e.dz : e.x + Math.sign(e.dx) * 4, far = lerp(ray(table[i]), ray(table[i + 1]), t);
      xa.push(cx + u * rs); src.push(clamp(cx + u * rs + (clamp(far, -6, 6) - u) * rs * shrink * .55, bx, bx + bw - 1)); // ずれは物理の値の55%に抑える。縁で後ろの枝が大きくずれると、枝が瓶に刺さって見える
    }
    for (let a = 0; a < 24; a++) {
      const b = a + 1, w = xa[b] - xa[a], sw = src[b] - src[a];
      if (Math.abs(src[a] - xa[a]) < 1.5 && Math.abs(sw - w) < 1.5) continue; // ずれが1.5px未満なら、描き直さなくても見分けがつかない
      if (sw >= 0) ctx.drawImage(back, src[a], top, Math.max(sw, .5), tall, xa[a], top, w + .6, tall);
      else { ctx.setTransform(-1, 0, 0, 1, xa[a] + xa[b], 0); ctx.drawImage(back, src[a] + sw, top, -sw, tall, xa[a] - .3, top, w + .6, tall); ctx.setTransform(1, 0, 0, 1, 0, 0); }
    }
    // 縁は光が強く曲がって絵が乱れる。実物のガラス瓶と同じく、縁ほど暗く見えるようにして覆う
    const shade = ctx.createLinearGradient(cx - rs, 0, cx + rs, 0);
    for (const [at, a] of [[0, .82], [.1, .45], [.2, 0], [.8, 0], [.9, .45], [1, .82]]) shade.addColorStop(at, `rgba(34,28,86,${a})`);
    ctx.fillStyle = shade; ctx.fillRect(cx - rs - 2, top, rs * 2 + 4, tall);
    ctx.restore();
  }
  flat(); ctx.lineJoin = 'round';
  shade(f, o.panes, S * .0042 * f.k); // 輪郭も、ガラス片の縁をそのまま使う
  if (f.above(1)) { ctx.strokeStyle = LEAD; ctx.lineWidth = S * .0042 * f.k; ctx.stroke(f.ring(1)); }
}

// カクテルグラス。脚、液面、浮かぶ花びら、手前の壁の順に重ねる
function drawGlass(g, p, time) {
  const f = frameOf(g); if (!f) return;
  flat(); ctx.lineJoin = 'round';
  const lw = S * .0032 * f.k, fill = (path, color, a = 1) => { ctx.globalAlpha = a; ctx.fillStyle = color; ctx.fill(path); ctx.globalAlpha = 1; ctx.strokeStyle = LEAD; ctx.lineWidth = lw; ctx.stroke(path); };
  fill(f.ring(.022), '#ddd3f5');
  fill(f.poly([[.03, -1], [.03, 1], [.53, 1], [.53, -1]]), '#e6def8');
  const front = f.faces(.75); // 椀は上へ開いているので、真上近くから見ると外壁は裏を向いて見えない
  if (f.above(1)) fill(f.ring(1), '#cfc4ee');
  if (f.above(LIQ)) {
    fill(f.ring(LIQ), '#f6aebf');
    for (const o of g.floaters) {
      if (p < o.t0) continue;
      drawPetal(o, add(g.liquid, [o.at[0], -Math.sin(time * .8 + o.phase) * g.rl * .015, o.at[1]]), o.out, o.side, .95);
    }
    ITEMS.forEach((it, i) => { // 落ちてきた項目の花びら。桜色で浮かび、最後に項目の色へ変わる
      if (p >= START + i * STEP + .142) drawPetal({ size: it.len, art: it.art, close: true }, it.base, it.out, it.side, it.join ?? 0);
    });
    flat();
  }
  if (front) { shade(f, g.lower, lw); shade(f, g.upper, lw); }
  ctx.strokeStyle = LEAD; ctx.lineWidth = lw * 1.7;
  if (front) ctx.stroke(f.sides());
  if (f.above(1)) ctx.stroke(f.ring(1));
}

// 最後の場面 (グラスを見下ろす) で画面に入る花は、正面をカメラへ向ける。横から見ると5枚の花びらが重なって見えるため
// 花全体を花の中心のまわりに回すので、花びらどうしの形と並びは変わらない。項目の元になる花は動かさない
function faceEnd() {
  const keep = eye; eye = sceneCamera(1);
  try {
    for (const f of flowers) {
      const [x, y, , z] = project(f.p);
      if (z < D * .16 || x < -W * .15 || x > W * 1.15 || y < -H * .15 || y > H * 1.15 || f.petals.some((o) => o.item)) continue;
      const n = unit(add(eye.pos, f.p, -1)), axis = cross(f.n, n), sin = Math.hypot(...axis); if (sin < 1e-4) continue;
      const k = unit(axis), a = Math.atan2(sin, dot(f.n, n)), turn = (v) => spinBy(v, k, a);
      f.n = turn(f.n); f.u = turn(f.u); f.v = turn(f.v);
      for (const o of f.petals) { o.out = turn(o.out); o.side = turn(o.side); o.t0 = 9; } // 最後まで5枚そろうように、この花の花びらは散らさない
      { // 花柄が花びらを覆わないように、花柄の向きが花びらと花びらの間に来るまで花を回す
        const toRoot = add(f.root, f.p, -1), ang = (w) => Math.atan2(dot(w, f.v), dot(w, f.u)), stalk = ang(toRoot);
        const gaps = f.petals.map((o) => ang(o.out) + TAU / 10), d = (a) => Math.atan2(Math.sin(a), Math.cos(a));
        const spin = gaps.map((g) => d(stalk - g)).reduce((m, x) => Math.abs(x) < Math.abs(m) ? x : m), roll = (w) => spinBy(w, f.n, spin);
        f.u = roll(f.u); f.v = roll(f.v); for (const o of f.petals) { o.out = roll(o.out); o.side = roll(o.side); }
      }
      // カメラに近すぎて画面の端で切れる花は、画面に収まる大きさまで奥へ下げ、画面の内側へ寄せる
      const r = f.size * D / z, cap = W * .062;
      if (r > cap || x - r < 0 || y - r < 0) {
        // 液面より奥へ下げると液面に隠れるので、奥行きは液面の手前で止め、足りない分は花を小さくする
        const z2 = Math.max(z, Math.min(f.size * D / cap, vessels.glass.dist * .9)), sc = Math.min(1, cap * z2 / (f.size * D));
        f.size *= sc; for (const o of f.petals) o.size *= sc;
        const r2 = f.size * D / z2, tx = Math.min(Math.max(x, r2 * 1.1), W - r2 * 1.1), ty = Math.min(Math.max(y, r2 * 1.1 + H * .08), H - r2 * 1.1);
        const q = add(add(add(eye.pos, eye.dir, z2), eye.right, (tx - W / 2) * z2 / D), eye.down, (ty - H / 2) * z2 / D);
        for (const b of new Set([f.p, ...f.petals.map((o) => o.base)])) b.splice(0, 3, ...q);
      }
    }
  } finally { eye = keep; }
}

// ---- カメラ ---------------------------------------------------------------
// 正面から始め、桜を画面に収めたまま左下へ回り込む。最後は45度見上げ、右へ90度向く
let eye;
function camera(p) {
  if (scene) return sceneCamera(p);
  const pitch = ease(seg(p, .04, .8)) * Math.PI / 4, yaw = ease(seg(p, .08, .92)) * Math.PI / 2, k = ease(seg(p, .02, .7));
  const dir = [Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  const right = [Math.cos(yaw), 0, Math.sin(yaw)], down = cross(right, dir);
  const pos = add(mix3([W / 2, H / 2, 0], pivot, k), dir, -lerp(D, D * (portrait ? .95 : .86), k));
  return { pos, dir, right, down, yaw };
}
// PC。右下のカクテルを中心に回る。カクテルは画面の右下で止まって見え、左の瓶は左に残る
// 動きの大きさは前のカメラと同じで、最後は45度見上げ、右へ90度向く。そこからグラスを見下ろす
function sceneCamera(p) { // 計算の途中で eye を使うので、最後に元へ戻す
  const keep = eye; try { return sceneCameraAt(p); } finally { eye = keep; }
}
function sceneCameraAt(p) {
  const deg = Math.PI / 180, g = vessels.glass;
  const orbit = (p) => { // 紹介中のカメラ
    const pitch = ease(seg(p, .04, .8)) * TURN[0] * deg, yaw = ease(seg(p, .08, .8)) * TURN[1] * deg;
    const v0 = [W / 2 - g.liquid[0], 0, D - g.liquid[2]], c = Math.cos(yaw), s = Math.sin(yaw), k = lerp(1, ORBIT.r, ease(seg(p, .02, .7)));
    return { pos: add(g.liquid, [(v0[0] * c - v0[2] * s) * k, H / 2 - g.liquid[1] + ORBIT.d * H * ease(seg(p, .04, .8)), (v0[0] * s + v0[2] * c) * k]),
      dir: [Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)] };
  };
  if (p <= SWING[0]) { const o = orbit(p), right = unit(cross([0, -1, 0], o.dir)); return { pos: o.pos, dir: o.dir, right, down: cross(right, o.dir), yaw: Math.atan2(o.dir[0], -o.dir[2]) }; }
  const a = orbit(SWING[0]), t = ease(seg(p, SWING[0], SWING[2])), u = ease(seg(p, SWING[0], SWING[1]));
  // 最後の姿勢: グラスを62度見下ろし、液面の中心が画面の (0.37, 0.53) に来る
  const yawEnd = TURN[1] * deg, dirEnd = [Math.sin(yawEnd) * Math.cos(62 * deg), Math.sin(62 * deg), -Math.cos(yawEnd) * Math.cos(62 * deg)];
  const rEnd = [Math.cos(yawEnd), 0, Math.sin(yawEnd)], dEnd = cross(rEnd, dirEnd);
  const posEnd = add(add(add(g.liquid, dirEnd, -g.dist), rEnd, -(W * .37 - W / 2) * g.dist / D), dEnd, -(H * .53 - H / 2) * g.dist / D);
  // グラスを中心にした弧の上を移る。直線で移ると、途中でグラスのすぐ横を通ってしまう
  const va = add(a.pos, g.liquid, -1), ve = add(posEnd, g.liquid, -1);
  const pos = add(g.liquid, unit(mix3(unit(va), unit(ve), t)), lerp(Math.hypot(...va), Math.hypot(...ve), t));
  const pose = (dir) => { const right = unit(cross([0, -1, 0], dir)); return { pos, dir, right, down: cross(right, dir), yaw: Math.atan2(dir[0], -dir[2]) }; };
  // 液面が画面の (sx, sy) に見える向き
  const aim = (sx, sy) => { const d0 = unit(add(g.liquid, pos, -1)), r0 = unit(cross([0, -1, 0], d0)), w0 = cross(r0, d0); return unit(add(add(d0, r0, -(sx - W / 2) / D), w0, -(sy - H / 2) / D)); };
  const r0 = unit(cross([0, -1, 0], a.dir)); eye = { pos: a.pos, dir: a.dir, right: r0, down: cross(r0, a.dir) };
  const from = project(g.liquid); // 動き始めたときに液面が見えていた位置
  let sx = lerp(from[0], W * .37, t), sy = lerp(from[1], H * .53, t), dir;
  dir = unit(mix3(a.dir, aim(sx, sy), u)); eye = pose(dir);
  { // グラスの脚の底が画面の下の端より上に見えるときは、その分だけカクテルを下へずらす。液面は画面の外へ出さない
    const foot = project(g.base), rim = project(add(g.base, [0, -g.h, 0])), rr = radiusAt(g.profile, 1) * g.h * rim[2];
    // 上から見ると、脚は椀の陰に隠れる。陰に入る手前から、ずらす量を少しずつ減らす
    const shown = eye.pos[1] < rim[1] ? seg(Math.hypot(foot[0] - rim[0], foot[1] - rim[1]) / rr, .9, 2) : 1;
    if (foot[3] > 0 && foot[1] < H * 1.1 && shown > 0) { sy = Math.min(H * .97, sy + (H * 1.1 - foot[1]) * shown); dir = unit(mix3(a.dir, aim(sx, sy), u)); }
  }
  return pose(unit(mix3(dir, dirEnd, seg(p, SWING[2] - .03, SWING[2]))));
}
const SWING = [.79, .85, .95]; // グラスの方を向く区間と、上へ回り込む区間
let ORBIT = { d: 1.05, r: 1.2 }; // 寄りすぎない、調整前 (1.2, 1.4) と空白の少ない値 (.9, 1) の間 // d は下がる量 (画面の高さに対する割合)、r は円の半径の縮み
let TURN = [45, 90]; // 紹介中に見上げる角度と、右へ回る角度
// 画面上の位置と、その奥行きでの倍率
function project(q) {
  const v = add(q, eye.pos, -1), z = dot(v, eye.dir), k = D / Math.max(z, 1);
  return [W / 2 + dot(v, eye.right) * k, H / 2 + dot(v, eye.down) * k, k, z];
}

// ---- 1コマ描く ------------------------------------------------------------
const START = .1, STEP = .145, END = START + STEP * ITEMS.length; // 項目の紹介は .10〜.825
let view; // 項目に寄るときの、画面全体の拡大 { k, x, y }

function drawPetal(o, base, out, side, light) {
  const art = o.art;
  const [x, y, k, z] = project(base);
  if (z < (o.close ? D * .02 : D * .16)) return; // 液面の花びらは、見下ろすカメラのすぐ前にある
  const s = o.size * k / SP, r = o.size * k;
  if (x < -r - W * .1 || x > W * 1.1 + r || y < -r - H * .1 || y > H * 1.1 + r) return;
  if (Math.abs(dot(cross(out, side), eye.dir)) < .1) return; // 真横を向いた一瞬は描かない
  const m = dpr * view.k;
  ctx.setTransform(dot(side, eye.right) * s * m, dot(side, eye.down) * s * m, -dot(out, eye.right) * s * m, -dot(out, eye.down) * s * m, (x * view.k + view.x) * dpr, (y * view.k + view.y) * dpr);
  const box = art.box ?? [-SP * .55, -SP * 1.06, SP * 1.1, SP * 1.12], img = (c) => ctx.drawImage(r * m < SP * .75 ? c.half ?? c : c, ...box);
  light = clamp(light);
  const glass = scene ? GLASS : 1; if (scene) light += .12; // 透かした分、照明を少し明るくして色を保つ
  // PC では花びらを少し透かし、重なりと後ろの空が見えるようにする
  if (light < 1) { ctx.globalAlpha = glass; img(art.dim); }
  if (light > 0) { ctx.globalAlpha = glass * light; img(art.lit); }
  ctx.globalAlpha = 1;
}
const GLASS = .86; // 花びらと枝のガラスの不透明さ
const flat = () => ctx.setTransform(dpr * view.k, 0, 0, dpr * view.k, view.x * dpr, view.y * dpr);
const line = (pts, color, width) => {
  ctx.beginPath(); pts.forEach((q) => ctx.lineTo(q[0], q[1])); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
};
function stem(root, end) {
  const m = mix3(root, end, .55), sag = Math.hypot(...add(end, root, -1)) * .12, a = project(root), b = project([m[0], m[1] - sag, m[2]]), c = project(end);
  if (Math.min(a[3], b[3], c[3]) < D * .16) return;
  for (const [col, w] of [[LEAD, .15], ['#7a3a34', .06]]) {
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo(b[0], b[1], c[0], c[1]); ctx.strokeStyle = col; ctx.lineWidth = L * treeK * w * c[2]; ctx.stroke();
  }
}

function drawFlower(f, p, glow) {
  if (project(f.p)[3] < D * .16) return;
  const stalk = () => { flat(); ctx.lineCap = 'round'; stem(f.root, f.p); };
  const disc = (art, size, lift) => { const c = add(f.p, f.n, f.size * lift); drawPetal({ size, art }, add(c, f.v, size * .5), f.v.map((x) => -x), f.u, .9); };
  const toUs = dot(f.n, add(eye.pos, f.p, -1)) > 0;
  toUs ? stalk() : disc(sprites.core, f.size * .46, .12);
  for (const o of [...f.petals].sort((a, b) => dot(b.out, eye.dir) - dot(a.out, eye.dir))) {
    if (p > o.t0 && !still) continue; // もう散った
    // 板の面が下を向くほど、下からの照明を受けて明るい
    const face = cross(o.out, o.side), seen = Math.sign(dot(face, eye.dir)) || 1;
    drawPetal(o, o.base, o.out, o.side, .6 + .28 * o.out[1] - .3 * face[1] * seen + glow);
  }
  toUs ? disc(sprites.core, f.size * .46, .12) : (stalk(), disc(sprites.calyx, f.size * .5, -.04));
}

// 花柄。根元から花まで、たるんだ曲線を3つに分け、それぞれの奥行きで並べる。花柄が手前の花の上を通らない
function stalkParts(root, end, keyOf, putZ) {
  const m = mix3(root, end, .55), sag = Math.hypot(...add(end, root, -1)) * .12, c = [m[0], m[1] - sag, m[2]];
  const at = (t) => [0, 1, 2].map((i) => (1 - t) * (1 - t) * root[i] + 2 * (1 - t) * t * c[i] + t * t * end[i]);
  for (const [t0, t1] of [[0, .34], [.34, .67], [.67, 1]]) {
    const pts = [t0, (t0 * 2 + t1) / 3, (t0 + t1 * 2) / 3, t1].map(at);
    putZ(keyOf(at((t0 + t1) / 2)), () => {
      const q = pts.map(project); if (q.some((v) => v[3] < D * .16)) return;
      flat(); ctx.lineCap = 'round';
      for (const [col, w] of [[LEAD, .15], ['#7a3a34', .06]]) { ctx.beginPath(); q.forEach((v) => ctx.lineTo(v[0], v[1])); ctx.strokeStyle = col; ctx.lineWidth = L * treeK * w * q[3][2]; ctx.stroke(); }
    });
  }
}
// 花の部品を、それぞれの位置の奥行きで並べる。花1輪をまとめると、奥の花柄や花びらまで手前に描いてしまう
function flowerParts(f, p, glow, keyOf, putZ) {
  if (project(f.p)[3] < D * .16) return;
  const toUs = dot(f.n, add(eye.pos, f.p, -1)) > 0, keys = [];
  for (const o of f.petals) {
    if (p > o.t0 && !still) continue; // もう散った
    const face = cross(o.out, o.side), seen = Math.sign(dot(face, eye.dir)) || 1, k = keyOf(add(o.base, o.out, o.size * .45));
    if (k === null) continue; keys.push(k);
    putZ(k, () => drawPetal(o, o.base, o.out, o.side, .6 + .28 * o.out[1] - .3 * face[1] * seen + glow)); // 板の面が下を向くほど明るい
  }
  stalkParts(f.root, f.p, keyOf, putZ);
  const disc = (art, size, lift) => { const c = add(f.p, f.n, f.size * lift); drawPetal({ size, art }, add(c, f.v, size * .5), f.v.map((x) => -x), f.u, .9); };
  const near = keys.length ? Math.min(...keys) : keyOf(f.p), far = keys.length ? Math.max(...keys) : near;
  if (near === null) return;
  if (toUs) putZ(near - .5, () => disc(sprites.core, f.size * .46, .12)); // 正面から見ると、花芯は花びらより手前
  else { putZ(far + .5, () => disc(sprites.core, f.size * .46, .12)); putZ(near - .5, () => disc(sprites.calyx, f.size * .5, -.04)); } // 裏から見ると、がくが手前
}
function budParts(b, keyOf, putZ) {
  stalkParts(b.root, b.p, keyOf, putZ);
  putZ(keyOf(b.p), () => drawPetal({ size: L * .66 * (b.big ?? 1), art: sprites.bud }, b.p, b.dir, unit(cross(b.dir, eye.dir)), .8));
}

function drawWood(o) {
  const near = D * .05, depth = (q) => dot(add(q, eye.pos, -1), eye.dir), za = depth(o.a), zb = depth(o.b);
  if (Math.max(za, zb) <= near) return;
  const cutAt = (q, other, z, z2) => project(z >= near ? q : mix3(q, other, (near - z) / (z2 - z)));
  const a = cutAt(o.a, o.b, za, zb), b = cutAt(o.b, o.a, zb, za);
  flat();
  let nx = -(b[1] - a[1]), ny = b[0] - a[0]; const d = Math.hypot(nx, ny) || 1; nx /= d; ny /= d;
  // 画面上で、世界の下にあたる側を明るい面にする。見上げるほど明るい面が広い
  if (nx * eye.right[1] + ny * eye.down[1] < 0) { nx = -nx; ny = -ny; }
  const cut = clamp(o.bias - .5 * Math.max(0, -eye.dir[1]), -.8, .8), ra = o.ra * a[2], rb = o.rb * b[2];
  const quad = (u, v, col) => { ctx.beginPath(); ctx.moveTo(a[0] + nx * ra * u, a[1] + ny * ra * u); ctx.lineTo(b[0] + nx * rb * u, b[1] + ny * rb * u); ctx.lineTo(b[0] + nx * rb * v, b[1] + ny * rb * v); ctx.lineTo(a[0] + nx * ra * v, a[1] + ny * ra * v); ctx.closePath(); ctx.fillStyle = col; ctx.fill(); };
  const lw = S * .0036 * a[2], side = (u) => line([[a[0] + nx * ra * u, a[1] + ny * ra * u], [b[0] + nx * rb * u, b[1] + ny * rb * u]], LEAD, lw);
  ctx.lineCap = 'round';
  if (scene) ctx.globalAlpha = GLASS + .08; // 枝のガラスも少し透かす。鉛の線は透かさない
  quad(-1, cut, o.up); quad(cut, 1, o.dn); ctx.globalAlpha = 1;
  if (scene) { quad(-.4, -.05, 'rgba(255,236,214,.16)'); quad(.25, .6, 'rgba(255,236,214,.12)'); } // ガラスの中央を明るく残し、縁を暗く見せる
  side(-1); side(cut); side(1);
  const slash = (u, v) => line([[a[0] + nx * ra * u, a[1] + ny * ra * u], [lerp(a[0], b[0], .35) + nx * ra * v, lerp(a[1], b[1], .35) + ny * ra * v]], LEAD, lw);
  if (o.joint) slash(cut, 1);
  if (o.half) slash(-1, cut);
}

function drawNight(p, time) {
  flat(); ctx.lineJoin = 'round';
  const reach = Math.hypot(W, H) / 2 / D, edge = Math.cos(Math.atan(reach) + .14);
  const flatAt = (v) => { const k = D / dot(v, eye.dir); return [W / 2 + dot(v, eye.right) * k, H / 2 + dot(v, eye.down) * k]; };
  const seen = [], dense = new Path2D(), faint = new Path2D(), bubbles = new Path2D();
  for (const c of cells) {
    if (dot(c.mid, eye.dir) < edge) continue;
    const pts = c.pts.map(flatAt), path = new Path2D(); pts.forEach((q) => path.lineTo(q[0], q[1])); path.closePath();
    // 進むほど照明が強くなり、低い位置から紺がピンクに変わる
    const t = clamp(lerp(.27 - .55 * c.e, .92 - .62 * c.e, ease(seg(p, .1, 1))) + c.tone * (1 + p * .6));
    ctx.fillStyle = scene && c.prim ? mix(c.prim, '#04061c', clamp(.42 - t * .5 - c.tone)) : (scene ? NIGHT_LIT : NIGHT)[c.hue][Math.round(clamp(t + (scene ? c.tone : 0)) * 64)]; ctx.fill(path); // PC は隣どうしの明るさの差を大きくする
    const mid = flatAt(c.mid);
    for (const it of ITEMS) if (it.glow > .02) { // 項目の光が、近くのガラスを1枚ずつ染める
      const d = Math.hypot(mid[0] - it.x, mid[1] - it.y), far = big * (it.zoom ? .75 : .5);
      if (d < far) { ctx.globalAlpha = .85 * it.glow * (1 - d / far); ctx.fillStyle = it.color; ctx.fill(path); ctx.globalAlpha = 1; }
    }
    c.streaks.forEach((s, k) => { const [a, b, e] = s.map(flatAt), p = scene && k < 2 ? dense : faint; p.moveTo(a[0], a[1]); p.quadraticCurveTo(b[0], b[1], e[0], e[1]); });
    if (scene && c.seeds) for (const q of c.seeds) { const [x, y] = flatAt(q.v); bubbles.moveTo(x + q.r, y); bubbles.arc(x, y, q.r, 0, TAU); }
    seen.push(path);
  }
  // ガラスの質感。厚い所は色が濃く (濃い筋)、薄い所は淡い。手吹きのガラスには泡が入る (Lamberts "Genuine antique glass")
  ctx.lineCap = 'round';
  if (scene) { ctx.strokeStyle = 'rgba(6,8,48,.2)'; ctx.lineWidth = S * .022; ctx.stroke(dense); }
  ctx.strokeStyle = scene ? 'rgba(235,232,255,.1)' : 'rgba(214,206,255,.06)'; ctx.lineWidth = S * .013; ctx.stroke(faint);
  if (scene) { ctx.fillStyle = 'rgba(240,244,255,.4)'; ctx.fill(bubbles); }
  // ガラスの後ろの光。加算で重ねて、光の当たったガラスを明るくする。鉛はこのあとに引く
  if (scene) {
    ctx.globalCompositeOperation = 'lighter';
    const poly = (pts) => { const p = new Path2D(); pts.forEach((q) => { if (dot(q, eye.dir) > .05) p.lineTo(...flatAt(q)); }); p.closePath(); return p; };
    for (const st of bigStars) {
      if (dot(st.v, eye.dir) < edge - .3) continue;
      const [x, y] = flatAt(st.v), R = st.size * D * 2.6;
      ctx.globalAlpha = .3; ctx.drawImage(glowArt, x - R, y - R, R * 2, R * 2); // 周りのガラスに広がる光
      ctx.globalAlpha = .55; ctx.fillStyle = '#ffd98e'; ctx.fill(poly(st.outer)); ctx.globalAlpha = .7; ctx.fillStyle = '#fff1cc'; ctx.fill(poly(st.inner));
    }
    for (const d of dots) {
      if (dot(d.v, eye.dir) < edge) continue;
      const [x, y] = flatAt(d.v), R = d.r * 3.4; ctx.globalAlpha = d.a; ctx.drawImage(glowArt, x - R, y - R, R * 2, R * 2);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  // 鉛の近くは絵付けの塗料で暗くし、中央を明るく残す (V&A "Stained glass: an introduction")
  const net = new Path2D(); for (const path of seen) net.addPath(path); // 輪郭は1つにまとめて、1回の命令で描く
  if (scene) { ctx.strokeStyle = 'rgba(4,6,30,.22)'; ctx.lineWidth = S * .036; ctx.stroke(net); }
  ctx.strokeStyle = 'rgba(3,5,25,.30)'; ctx.lineWidth = S * .013; ctx.stroke(net);
  ctx.strokeStyle = LEAD; ctx.lineWidth = S * .0052; ctx.stroke(net);

}

// 枝を離れてからの位置と向き。風は、その時点のカメラから見て左から右へ吹く
function fly(o, p, time) {
  const s = (p - o.t0) / o.dur; if (s <= 0 || s >= 1) return null;
  const yaw = o.yaw ??= camera(clamp(o.t0 + o.dur * .5)).yaw, r = [Math.cos(yaw), 0, Math.sin(yaw)], f = [Math.sin(yaw), 0, -Math.cos(yaw)];
  const go = Math.pow(s, 1.35), wave = Math.sin(s * 8 + o.base[0] / S * 5) - Math.sin(o.base[0] / S * 5);
  let q = add(o.base, r, o.far * go + Math.sin(time * .9 + o.turn) * 5 * Math.min(1, s * 6));
  q = add(q, f, o.depth * go);
  q[1] += o.sink * Math.pow(s, 1.6) + Math.max(0, wave) * o.sway;
  if (vessels) for (const v of [vessels.bottle, vessels.glass]) keepOut(v, q, o.size * .7); // 器を通り抜けず、外へよける
  const a = o.turn * s + Math.sin(time * .6 + o.turn) * .12 * Math.min(1, s * 6);
  return { q, out: spinBy(o.out, o.axis, a), side: spinBy(o.side, o.axis, a), s };
}

// 項目の花びら。枝から離れて流れ、途中でカメラが寄り、また流れていく。最後に5枚で花になる
// PC では、紹介のあとカクテルに落ちて液面の花びらに替わり、最後は花の位置にそのまま表示する
function poseItem(it, i, p, time) {
  const t = p - (START + i * STEP), st = it.el.style;
  const come = ease(seg(t, 0, .06)), go = seg(t, .1, .142), away = go * go;
  const join = scene ? ease(seg(p, .915 + i * .008, .95 + i * .008)) : ease(seg(p, END + i * .012, END + .085 + i * .012)); // PC はカメラが真上に着く頃に表示する
  const flying = t > 0 && t < .142;
  it.zoom = flying ? ease(seg(t, .012, .06)) * (1 - ease(seg(t, .1, .138))) : 0;
  it.glow = Math.max(it.zoom, join * .6);
  st.visibility = flying || join > 0 ? 'visible' : 'hidden'; // PC では、液面に着いたあと桜色の小さい花びらに替わる
  st.pointerEvents = it.zoom > .5 || (join > .9 && !scene) ? '' : 'none';
  it.words.style.pointerEvents = scene && join > .9 ? 'auto' : ''; // PC の最後は花びらが重なり合うので、押せる範囲を文字の部分だけにする
  it.fy = 1; it.join = join;
  if (!flying && !join) return;
  const small = L / big;
  if (flying) {
    const from = project(it.home.base), slow = seg(t, .06, .1) * .04; // 寄っている間も、わずかに流れ続ける
    const x0 = lerp(clamp(from[0], W * .05, W * .7), W * REST[0], come) + W * slow, y0 = lerp(clamp(from[1], H * .1, H * .7), H * REST[1], come) + H * slow;
    const s0 = lerp(small, 1 / ZOOM, ease(seg(t, .012, .06))), r0 = (1 - come) * -4 + Math.sin(time * .8 + i) * .03 * it.zoom; // 倍率はカメラの拡大を掛ける前
    if (scene) { // 紹介が終わると、液面の花の位置へ落ちる。落ちながら項目の色が抜け、桜色になる
      const q = petalOnScreen(it), k = ease(go);
      it.x = lerp(x0, q.x, k); it.y = lerp(y0, q.y, k) - Math.sin(k * Math.PI) * H * .06;
      it.scale = lerp(s0, q.s, k); it.rot = lerp(r0, q.rot, k);
      it.flip = Math.cos((1 - come) * Math.PI * 4) * Math.cos(k * Math.PI * 2);
    } else {
      it.x = lerp(x0, W * 1.25, away); it.y = lerp(y0, H * 1.2, away);
      it.scale = lerp(s0, small * 1.5, away); it.rot = r0 + away * 3.5;
      it.flip = Math.cos((1 - come) * Math.PI * 4) * Math.cos(away * Math.PI * 3);
    }
  } else {
    const petal = portrait ? Math.min(W * .45, H * .3) : H * .45, turn = i * TAU / 5, d = petal * .56;
    const fx = W * (portrait ? .5 : .37) + Math.sin(turn) * d, fy = H * (portrait ? .57 : .53) - Math.cos(turn) * d;
    if (scene) { // 液面に浮かぶ花びら (立体で描く) に、文字と押せる範囲だけを重ねる
      const q = petalOnScreen(it); Object.assign(it, { x: q.x, y: q.y, scale: q.s, rot: q.rot, flip: 1 });
    } else {
      it.x = lerp(-W * .15, fx, join); it.y = lerp(H * .1, fy, join);
      it.scale = lerp(small * 1.5, petal / big, join); it.rot = turn - (1 - join) * 5; it.flip = Math.cos((1 - join) * Math.PI * 4);
    }
  }
  it.own.style.opacity = flying ? seg(come, .4, .9) * (scene ? 1 - ease(go) : 1) : scene ? 0 : 1;
  it.pink.style.opacity = !flying && scene ? 0 : '';
  it.words.style.opacity = flying ? seg(come, .8, 1) * (1 - seg(go, 0, .5)) : seg(join, scene ? .3 : .75, 1);
  it.words.style.transform = flying ? '' : `rotate(${-it.rot}rad) scale(${portrait ? 1.08 : 1.2})`;
  it.sm.style.display = flying ? '' : 'none';
}
// 液面に浮かぶ項目の花びらが、画面のどこにどの向きで見えるか
function petalOnScreen(it) {
  const a = project(it.base), b = project(add(it.base, it.out, it.len)), l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, s: l / (big * .97), rot: Math.atan2(b[0] - a[0], a[1] - b[1]) };
}
const ZOOM = 1.5;
let REST; // 寄ったときの花びらの位置。後ろの桜が見えるよう、端に寄せる

function draw(p, time) {
  eye = camera(p); REST = portrait ? [.48, .6] : [.68, .54];
  let origin = null; // 拡大の中心。PC では瓶にして、寄っても瓶が画面に残るようにする
  if (scene) { // 瓶とカクテルの中間を中心に拡大し、寄っている間も両方を画面に残す
    const b = project(vessels.bottle.center), g = project(vessels.glass.liquid), o = [(b[0] + g[0]) / 2, (b[1] + g[1]) / 2]; origin = o;
    REST = [(o[0] + (W * .68 - o[0]) / ZOOM) / W, (o[1] + (H * .54 - o[1]) / ZOOM) / H];
  }
  if (!still) ITEMS.forEach((it, i) => poseItem(it, i, p, time));
  const it = still ? null : ITEMS.find((o) => o.zoom > 0), k = it ? lerp(1, ZOOM, it.zoom) : 1;
  const ox = origin ? origin[0] : it?.x, oy = origin ? origin[1] : it?.y;
  view = { k, x: it ? ox * (1 - k) : 0, y: it ? oy * (1 - k) : 0 };
  if (!still) for (const o of ITEMS) if (o.el.style.visibility === 'visible') {
    const s = o.scale * k, f = Math.abs(o.flip) < .06 ? .06 : o.flip;
    o.el.style.transform = `translate(${o.x * k + view.x - big / 2}px, ${o.y * k + view.y - big / 2}px) scale(1, ${o.fy ?? 1}) rotate(${o.rot}rad) scale(${s * f}, ${s})`;
  }
  drawNight(p, time);
  if (scene && window.GL?.render(p, time)) return; // PC は立体の描画 (gl.js) に任せる。空だけ 2D で描いて画像として渡す

  // 奥から順に描く
  // 画面で器と重なる物は、カメラからその物までの線をたどり、途中で器の中を通れば器の後ろ、通らなければ前に描く
  // 器は中心の奥行きで1回に描くので、奥行きだけで並べると前後が食い違う
  const inside = (o, q) => { const h = (o.base[1] - q[1]) / o.h; return h >= 0 && h <= 1 && Math.hypot(q[0] - o.base[0], q[2] - o.base[2]) < radiusAt(o.profile, h) * o.h; };
  const near = vessels ? [vessels.bottle, vessels.glass].map((o) => {
    const f = frameOf(o); if (!f) return null;
    const q = f.hs.flatMap((h) => [f.at(h, -1), f.at(h, 1), f.at(h, 0)]), xs = q.map((v) => v[0]), ys = q.map((v) => v[1]);
    return { o, z: dot(add(o.center, eye.pos, -1), eye.dir), box: [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] };
  }).filter(Boolean) : [];
  const list = [], keyOf = (q, self) => {
    let z = dot(add(q, eye.pos, -1), eye.dir); if (z <= 0) return null;
    if (near.length && !self) {
      const s2 = project(q);
      for (const { o, z: zc, box } of near) {
        if (s2[0] < box[0] || s2[0] > box[1] || s2[1] < box[2] || s2[1] > box[3]) continue;
        let hidden = false; for (let t = .006; t < .994 && !hidden; t += .006) hidden = inside(o, mix3(eye.pos, q, t)); // 首と脚が細いので刻みは細かく
        z = hidden ? Math.max(z, zc + 1) : Math.min(z, zc - 1);
      }
    }
    return z;
  };
  const putZ = (z, run) => { if (z !== null) list.push([z, run]); }, put = (q, run, self) => putZ(keyOf(q, self), run);
  const behind = (q) => near.some(({ o, box }) => { const s2 = project(q); if (s2[0] < box[0] || s2[0] > box[1] || s2[1] < box[2] || s2[1] > box[3]) return false; for (let t = .006; t < .994; t += .006) if (inside(o, mix3(eye.pos, q, t))) return true; return false; });
  const glow = p * .35;
  for (const o of wood) {
    // 器の縁をまたぐ区切りは、両端の前後が一致するまで半分に分けて描く (最大8つ)
    const split = (s, depth) => {
      if (scene && (depth === 0 || (depth < 3 && near.length && behind(s.a) !== behind(s.b)))) { // 細かく並べるため、まず必ず半分に分ける
        const m = mix3(s.a, s.b, .5), rm = (s.ra + s.rb) / 2;
        split({ ...s, b: m, rb: rm, mid: mix3(s.a, m, .5) }, depth + 1); split({ ...s, a: m, ra: rm, mid: mix3(m, s.b, .5), joint: false, half: false }, depth + 1);
      } else put(s.mid, () => drawWood(s));
    };
    split(o, 0);
  }
  for (const b of buds) scene ? budParts(b, keyOf, putZ) : put(b.p, () => { flat(); ctx.lineCap = 'round'; stem(b.root, b.p); drawPetal({ size: L * .66 * (b.big ?? 1), art: sprites.bud }, b.p, b.dir, unit(cross(b.dir, eye.dir)), .8); });
  for (const f of flowers) scene ? flowerParts(f, p, glow, keyOf, putZ) : put(f.p, () => drawFlower(f, p, glow));
  if (vessels) { put(vessels.bottle.center, () => drawBottle(vessels.bottle), vessels.bottle); put(vessels.glass.center, () => drawGlass(vessels.glass, p, time), vessels.glass); }
  if (!still) for (const o of fallers) {
    if (p <= o.t0) continue;
    const a = fly(o, p, time); if (!a) continue;
    const size = o.extra ? o.size * Math.min(1, a.s * 14) : o.size;
    put(a.q, () => drawPetal({ size, art: o.art }, a.q, a.out, a.side, .55 + glow + a.s * .5));
  }
  list.sort((a, b) => b[0] - a[0]);
  for (const [, run] of list) run();
  const rest = still ? 0 : ease(seg(p, END, .95));
  if (rest) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = `rgba(9,10,44,${(scene ? .12 : .6) * rest})`; ctx.fillRect(0, 0, canvas.width, canvas.height); }
}

// ---- 動かす ---------------------------------------------------------------
let shown = 0;
const target = () => fixedP ?? clamp(scrollY / (document.documentElement.scrollHeight - innerHeight));
function frame(ms) {
  shown = Math.abs(target() - shown) < .0002 || fixedP !== null ? target() : lerp(shown, target(), .11);
  draw(shown, fixedP !== null ? 0 : ms / 1000);
  const hide = seg(shown, .05, .1) * (1 - seg(shown, .9, .95));
  title.style.opacity = 1 - hide;
  requestAnimationFrame(frame);
}

document.documentElement.classList.toggle('still', still);
build();
if (still) draw(0, 0); else { shown = target(); requestAnimationFrame(frame); }

let wait, lastW = innerWidth, lastH = innerHeight;
addEventListener('resize', () => {
  // スマホはアドレス欄の出入りでも高さが変わる。小さな変化では作り直さない
  if (innerWidth === lastW && Math.abs(innerHeight - lastH) < 140) return;
  clearTimeout(wait);
  wait = setTimeout(() => { lastW = innerWidth; lastH = innerHeight; build(); if (still) draw(0, 0); }, 200);
});
// 試作の間、上のメニューは各花びらの紹介位置まで移動する
document.querySelectorAll('.nav a').forEach((a, i) => a.addEventListener('click', (e) => {
  e.preventDefault();
  if (still) return ITEMS[i].el.scrollIntoView({ block: 'center' });
  scrollTo({ top: (START + i * STEP + .08) * (document.documentElement.scrollHeight - innerHeight), behavior: 'smooth' });
}));
