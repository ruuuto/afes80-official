// 夜桜のステンドグラス。画面の状態は、スクロール量 p (0〜1) だけで決まる。
// 戻せば花びらも枝に戻る。時間で動くのは、わずかな揺れだけ。
// 確認用: ?p=0.3 で進み具合を固定、?still で「動きを減らす」の表示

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
// 小さい花びらは、1枚が1色のガラス。幅、反り、切れ込みを1枚ごとに変える
function smallPetal(g, L, color) {
  const w = L * range(.76, .96), notch = range(.86, .97), bend = range(-.16, .16);
  g.transform(1, 0, bend, 1, 0, 0); petalPath(g, L, w, notch);
  g.save(); g.clip(); g.fillStyle = color; g.fillRect(-L, -L * 1.1, 2 * L, L * 1.1); marble(g, L, 5, .13); g.restore();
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
    g.fillStyle = tone(k); g.fillRect(-L, -L * 1.2, 2 * L, L * 1.2); marble(g, L, 4, .12); g.restore();
    g.beginPath(); edge(); g.strokeStyle = LEAD; g.lineWidth = L * .016; g.stroke();
  };
  petalPath(g, L); g.save(); g.clip();
  g.strokeStyle = LEAD; g.lineWidth = L * .016; g.lineCap = 'round';
  g.fillStyle = tone(.76); g.fillRect(-L, -L * 1.1, 2 * L, L * 1.1); marble(g, L, 6, .16);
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
let W, H, S, L, D, dpr, portrait, cells, wood, twigs, flowers, buds, loose, sprites, big, pivot, fallers;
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
  rnd = seed(80);
  W = innerWidth; H = canvas.clientHeight || innerHeight;
  portrait = H > W;
  dpr = Math.min(devicePixelRatio || 1, portrait ? 2 : 1.5);
  S = Math.sqrt(W * H); L = S * (portrait ? .056 : .044); D = S * 1.3;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  buildSprites(); buildNight(); buildTree(); buildLoose(); buildItems();
  fallers = [...loose, ...flowers.flatMap((f) => f.petals.filter((o) => o.t0 < 1 && !o.item))];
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
  for (let k = 0; k < rings.length - 1; k++) {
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
  }
}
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
    Object.assign(it, { el, own, words, sm, home: starts[i] });
    it.home.item = true; // この1枚は、散り始めたら大きい方へ引き継ぐ
    it.home.t0 = START + i * STEP;
    it.focus = 0;
    if (still) own.style.opacity = 1;
  });
}

// ---- カメラ ---------------------------------------------------------------
// 正面から始め、桜を画面に収めたまま左下へ回り込む。最後は45度見上げ、右へ90度向く
let eye;
function camera(p) {
  const pitch = ease(seg(p, .04, .8)) * Math.PI / 4, yaw = ease(seg(p, .08, .92)) * Math.PI / 2, k = ease(seg(p, .02, .7));
  const dir = [Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  const right = [Math.cos(yaw), 0, Math.sin(yaw)], down = cross(right, dir);
  const pos = add(mix3([W / 2, H / 2, 0], pivot, k), dir, -lerp(D, D * (portrait ? .95 : .86), k));
  return { pos, dir, right, down, yaw };
}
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
  if (z < D * .16) return;
  const s = o.size * k / SP, r = o.size * k;
  if (x < -r - W * .1 || x > W * 1.1 + r || y < -r - H * .1 || y > H * 1.1 + r) return;
  if (Math.abs(dot(cross(out, side), eye.dir)) < .1) return; // 真横を向いた一瞬は描かない
  const m = dpr * view.k;
  ctx.setTransform(dot(side, eye.right) * s * m, dot(side, eye.down) * s * m, -dot(out, eye.right) * s * m, -dot(out, eye.down) * s * m, (x * view.k + view.x) * dpr, (y * view.k + view.y) * dpr);
  const img = (c) => ctx.drawImage(r * m < SP * .75 ? c.half : c, -SP * .55, -SP * 1.06, SP * 1.1, SP * 1.12);
  light = clamp(light);
  if (light < 1) img(art.dim);
  if (light > 0) { ctx.globalAlpha = light; img(art.lit); ctx.globalAlpha = 1; }
}
const flat = () => ctx.setTransform(dpr * view.k, 0, 0, dpr * view.k, view.x * dpr, view.y * dpr);
const line = (pts, color, width) => {
  ctx.beginPath(); pts.forEach((q) => ctx.lineTo(q[0], q[1])); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
};
function stem(root, end) {
  const m = mix3(root, end, .55), sag = Math.hypot(...add(end, root, -1)) * .12, a = project(root), b = project([m[0], m[1] - sag, m[2]]), c = project(end);
  if (Math.min(a[3], b[3], c[3]) < D * .16) return;
  for (const [col, w] of [[LEAD, .15], ['#7a3a34', .06]]) {
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo(b[0], b[1], c[0], c[1]); ctx.strokeStyle = col; ctx.lineWidth = L * w * c[2]; ctx.stroke();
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
  quad(-1, cut, o.up); quad(cut, 1, o.dn); side(-1); side(cut); side(1);
  const slash = (u, v) => line([[a[0] + nx * ra * u, a[1] + ny * ra * u], [lerp(a[0], b[0], .35) + nx * ra * v, lerp(a[1], b[1], .35) + ny * ra * v]], LEAD, lw);
  if (o.joint) slash(cut, 1);
  if (o.half) slash(-1, cut);
}

function drawNight(p) {
  flat(); ctx.lineJoin = 'round';
  const reach = Math.hypot(W, H) / 2 / D, edge = Math.cos(Math.atan(reach) + .14);
  const flatAt = (v) => { const k = D / dot(v, eye.dir); return [W / 2 + dot(v, eye.right) * k, H / 2 + dot(v, eye.down) * k]; };
  const seen = [];
  for (const c of cells) {
    if (dot(c.mid, eye.dir) < edge) continue;
    const pts = c.pts.map(flatAt), path = new Path2D(); pts.forEach((q) => path.lineTo(q[0], q[1])); path.closePath();
    // 進むほど照明が強くなり、低い位置から紺がピンクに変わる
    const t = clamp(lerp(.27 - .55 * c.e, .92 - .62 * c.e, ease(seg(p, .1, 1))) + c.tone * (1 + p * .6));
    ctx.fillStyle = NIGHT[c.hue][Math.round(t * 64)]; ctx.fill(path);
    const mid = flatAt(c.mid);
    for (const it of ITEMS) if (it.glow > .02) { // 項目の光が、近くのガラスを1枚ずつ染める
      const d = Math.hypot(mid[0] - it.x, mid[1] - it.y), far = big * (it.zoom ? .75 : .5);
      if (d < far) { ctx.globalAlpha = .85 * it.glow * (1 - d / far); ctx.fillStyle = it.color; ctx.fill(path); ctx.globalAlpha = 1; }
    }
    ctx.strokeStyle = 'rgba(214,206,255,.06)'; ctx.lineWidth = S * .013; ctx.beginPath();
    for (const s of c.streaks) { const [a, b, e] = s.map(flatAt); ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo(b[0], b[1], e[0], e[1]); }
    ctx.stroke();
    seen.push(path);
  }
  ctx.strokeStyle = 'rgba(3,5,25,.30)'; ctx.lineWidth = S * .013; for (const path of seen) ctx.stroke(path);
  ctx.strokeStyle = LEAD; ctx.lineWidth = S * .0052; for (const path of seen) ctx.stroke(path);
}

// 枝を離れてからの位置と向き。風は、その時点のカメラから見て左から右へ吹く
function fly(o, p, time) {
  const s = (p - o.t0) / o.dur; if (s <= 0 || s >= 1) return null;
  const yaw = o.yaw ??= camera(clamp(o.t0 + o.dur * .5)).yaw, r = [Math.cos(yaw), 0, Math.sin(yaw)], f = [Math.sin(yaw), 0, -Math.cos(yaw)];
  const go = Math.pow(s, 1.35), wave = Math.sin(s * 8 + o.base[0] / S * 5) - Math.sin(o.base[0] / S * 5);
  let q = add(o.base, r, o.far * go + Math.sin(time * .9 + o.turn) * 5 * Math.min(1, s * 6));
  q = add(q, f, o.depth * go);
  q[1] += o.sink * Math.pow(s, 1.6) + Math.max(0, wave) * o.sway;
  const a = o.turn * s + Math.sin(time * .6 + o.turn) * .12 * Math.min(1, s * 6);
  return { q, out: spinBy(o.out, o.axis, a), side: spinBy(o.side, o.axis, a), s };
}

// 項目の花びら。枝から離れて流れ、途中でカメラが寄り、また流れていく。最後に5枚で花になる
function poseItem(it, i, p, time) {
  const t = p - (START + i * STEP), st = it.el.style;
  const come = ease(seg(t, 0, .06)), go = seg(t, .1, .142), away = go * go;
  const join = ease(seg(p, END + i * .012, END + .085 + i * .012));
  const flying = t > 0 && t < .142;
  it.zoom = flying ? ease(seg(t, .012, .06)) * (1 - ease(seg(t, .1, .138))) : 0;
  it.glow = Math.max(it.zoom, join * .6);
  st.visibility = flying || join > 0 ? 'visible' : 'hidden';
  st.pointerEvents = it.zoom > .5 || join > .9 ? '' : 'none';
  if (!flying && !join) return;
  const small = L / big;
  if (flying) {
    const from = project(it.home.base), slow = seg(t, .06, .1) * .04; // 寄っている間も、わずかに流れ続ける
    it.x = lerp(lerp(clamp(from[0], W * .05, W * .7), W * REST[0], come) + W * slow, W * 1.25, away);
    it.y = lerp(lerp(clamp(from[1], H * .1, H * .7), H * REST[1], come) + H * slow, H * 1.2, away);
    it.scale = lerp(lerp(small, 1 / ZOOM, ease(seg(t, .012, .06))), small * 1.5, away); // カメラの倍率を掛ける前
    it.rot = (1 - come) * -4 + away * 3.5 + Math.sin(time * .8 + i) * .03 * it.zoom;
    it.flip = Math.cos((1 - come) * Math.PI * 4) * Math.cos(away * Math.PI * 3);
  } else {
    const petal = portrait ? Math.min(W * .45, H * .3) : H * .45, turn = i * TAU / 5, d = petal * .56;
    it.x = lerp(-W * .15, W * (portrait ? .5 : .37) + Math.sin(turn) * d, join);
    it.y = lerp(H * .1, H * (portrait ? .57 : .53) - Math.cos(turn) * d, join);
    it.scale = lerp(small * 1.5, petal / big, join);
    it.rot = turn - (1 - join) * 5; it.flip = Math.cos((1 - join) * Math.PI * 4);
  }
  it.own.style.opacity = flying ? seg(come, .4, .9) : 1;
  it.words.style.opacity = flying ? seg(come, .8, 1) * (1 - seg(go, 0, .5)) : seg(join, .75, 1);
  it.words.style.transform = flying ? '' : `rotate(${-it.rot}rad) scale(${portrait ? 1.08 : 1.2})`;
  it.sm.style.display = flying ? '' : 'none';
}
const ZOOM = 1.5;
let REST; // 寄ったときの花びらの位置。後ろの桜が見えるよう、端に寄せる

function draw(p, time) {
  eye = camera(p); REST = portrait ? [.48, .6] : [.68, .54];
  if (!still) ITEMS.forEach((it, i) => poseItem(it, i, p, time));
  const it = still ? null : ITEMS.find((o) => o.zoom > 0), k = it ? lerp(1, ZOOM, it.zoom) : 1;
  view = { k, x: it ? it.x * (1 - k) : 0, y: it ? it.y * (1 - k) : 0 };
  if (!still) for (const o of ITEMS) if (o.el.style.visibility === 'visible') {
    const s = o.scale * k, f = Math.abs(o.flip) < .06 ? .06 : o.flip;
    o.el.style.transform = `translate(${o.x * k + view.x - big / 2}px, ${o.y * k + view.y - big / 2}px) rotate(${o.rot}rad) scale(${s * f}, ${s})`;
  }
  drawNight(p);

  // 奥から順に描く
  const list = [], put = (q, run) => { const z = dot(add(q, eye.pos, -1), eye.dir); if (z > 0) list.push([z, run]); };
  const glow = p * .35;
  for (const o of wood) put(o.mid, () => drawWood(o));
  for (const b of buds) put(b.p, () => { flat(); ctx.lineCap = 'round'; stem(b.root, b.p); drawPetal({ size: L * .66, art: sprites.bud }, b.p, b.dir, unit(cross(b.dir, eye.dir)), .8); });
  for (const f of flowers) put(f.p, () => drawFlower(f, p, glow));
  if (!still) for (const o of fallers) {
    if (p <= o.t0) continue;
    const a = fly(o, p, time); if (!a) continue;
    const size = o.extra ? o.size * Math.min(1, a.s * 14) : o.size;
    put(a.q, () => drawPetal({ size, art: o.art }, a.q, a.out, a.side, .55 + glow + a.s * .5));
  }
  list.sort((a, b) => b[0] - a[0]);
  for (const [, run] of list) run();
  const rest = still ? 0 : ease(seg(p, END, .95));
  if (rest) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = `rgba(9,10,44,${.6 * rest})`; ctx.fillRect(0, 0, canvas.width, canvas.height); }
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
