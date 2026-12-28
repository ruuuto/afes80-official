// PC 版の立体の描画。桜、花びら、枝、瓶、グラスを three.js の立体として描き、深度バッファで前後を決める
// 空 (丸天井のステンドグラスと星の光) は main.js の 2D の描き方で描き、その画像を一番奥に貼る
// 位置、カメラ、スクロールとの対応は main.js のものをそのまま使う (main.js の変数を直接読む)
// まとめ方: npm pack three@0.188.0 で取り出した package/build/three.module.js を使い、
// npx esbuild src/gl.src.js --bundle --minify --format=iife --alias:three=<three.module.js のパス> --outfile=gl.js
// three.js 0.188.0 (MIT License, https://threejs.org)
import * as THREE from 'three';

THREE.ColorManagement.enabled = false; // 色は 2D と同じ値のまま使う

const V = (q) => new THREE.Vector3(q[0], -q[1], q[2]); // main.js の座標 (y が下向き) を three.js の座標 (y が上向き) にする
let renderer, glCanvas, cam, rt, skyTex, world, back, front, petalMat, fallGeo, fallN = 0, itemMeshes = [], bottleMat, overlay, overlayScene, built = false;

function init() {
  glCanvas = document.createElement('canvas');
  glCanvas.id = 'gl';
  glCanvas.setAttribute('aria-hidden', 'true');
  canvas.after(glCanvas);
  renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.autoClear = false;
}

// 画面いっぱいの四角。頂点はそのまま画面の位置として使う
// three.js は画面の外にある物を描かないので、画面いっぱいの四角はその判断から外す
const screenQuad = (frag, uniforms, extra = {}) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
  uniforms, depthTest: false, depthWrite: false, ...extra,
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: frag,
})); m.frustumCulled = false; return m; };

// ---- 花びらの絵をまとめた画像 ----------------------------------------------
function atlas() {
  const arts = [...sprites, sprites.accent, sprites.bud, sprites.calyx, sprites.core];
  const cw = arts[0].lit.width, ch = arts[0].lit.height, cols = 8, rows = Math.ceil(arts.length / cols);
  const make = (key) => { const c = document.createElement('canvas'); c.width = cw * cols; c.height = ch * rows; const g = c.getContext('2d'); arts.forEach((a, i) => g.drawImage(a[key], (i % cols) * cw, Math.floor(i / cols) * ch)); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; return t; };
  const cell = new Map(arts.map((a, i) => [a, [(i % cols) / cols, 1 - (Math.floor(i / cols) + 1) / rows, 1 / cols, 1 / rows]]));
  return { dim: make('dim'), lit: make('lit'), cell };
}

// 花びら1枚 = 絵を貼った四角い板。mode 0: 枝の花びら (p が t0 を過ぎたら散って消える)、1: 液面の花びら (t0 から現れる)、2: 散っている花びら
// fixed は明るさを決めたもの。負なら花びらの向きから明るさを求める
const PETAL_V = `
  attribute vec3 aOut, aFace; attribute float aT0, aMode, aFixed, aSide;
  uniform float uP, uGlow, uStill; uniform vec3 uCamPos;
  varying vec2 vUv; varying float vLight, vDepth, vMode;
  void main() {
    vUv = uv; vMode = aMode; vDepth = -(viewMatrix * vec4(position, 1.)).z;
    vec3 toCam = uCamPos - position;
    float facing = dot(aFace, toCam);
    float seen = facing >= 0. ? -1. : 1.; // main.js と同じく、カメラの向きに対する面の向き
    vLight = (aFixed >= 0. ? aFixed : .6 - .28 * aOut.y + .3 * aFace.y * seen + uGlow) + .12;
    bool hide = (aMode == 0. && uP > aT0 && uStill < .5) || (aMode == 1. && uP < aT0) || (aSide == 1. && facing < 0.) || (aSide == 2. && facing >= 0.);
    gl_Position = hide ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * vec4(position, 1.);
  }`;
const PETAL_F = `
  uniform sampler2D uDim, uLit; uniform float uNear; varying vec2 vUv; varying float vLight, vDepth, vMode;
  void main() {
    if (vMode != 1. && vDepth < uNear) discard; // カメラに近すぎる花びらは描かない (液面の花びらは除く)
    vec4 d = texture2D(uDim, vUv), l = texture2D(uLit, vUv);
    vec4 c = mix(d, l, clamp(vLight, 0., 1.));
    if (c.a < .5) discard;
    gl_FragColor = vec4(c.rgb / max(c.a, .001), .86);
  }`;

// 板の4つの角。main.js の drawPetal と同じ配置 (根元が base、out の向きへ伸びる)
function quad(out, base, dirOut, side, size, box, rect, extra) {
  const [x0, y0, bw, bh] = box ?? [-.55, -1.06, 1.1, 1.12], [u, v, du, dv] = rect;
  const at = (x, y) => V(add(add(base, side, x * size), dirOut, -y * size));
  const c = [[x0, y0, u, v + dv], [x0 + bw, y0, u + du, v + dv], [x0 + bw, y0 + bh, u + du, v], [x0, y0 + bh, u, v]];
  for (const k of [0, 1, 2, 0, 2, 3]) { const [x, y, uu, vv] = c[k], p = at(x, y); out.pos.push(p.x, p.y, p.z); out.uv.push(uu, vv); extra(out); }
}
function petalBuffers() { return { pos: [], uv: [], aOut: [], aFace: [], aT0: [], aMode: [], aFixed: [], aSide: [] }; }
function petalGeometry(b) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  for (const [k, n] of [['aOut', 3], ['aFace', 3], ['aT0', 1], ['aMode', 1], ['aFixed', 1], ['aSide', 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(b[k], n));
  return g;
}
const tag = (dirOut, face, t0, mode, fixed, sideOnly) => (o) => { const a = V(dirOut), f = V(face); o.aOut.push(a.x, a.y, a.z); o.aFace.push(f.x, f.y, f.z); o.aT0.push(t0); o.aMode.push(mode); o.aFixed.push(fixed); o.aSide.push(sideOnly); };

// ---- 枝 ---------------------------------------------------------------------
// 太さの変わる筒。区切りがつながっている間は、筒の向き (断面の基準) をねじらずに受け渡す
// 色は点ごとの向きで決める。下 (照明の当たる側) を向く所は明るい色、上を向く所は暗い色のガラスで、境目に鉛の線を引く
const M = 16;
function woodGeometry(segs, grow, dark) {
  const pos = [], nor = [], up = [], dn = [], thr = [], idx = [], cu = new THREE.Color(), cd = new THREE.Color();
  let prev = null, e1 = null;
  const ringAt = (C, r, axis, base) => {
    const e2 = new THREE.Vector3().crossVectors(axis, e1);
    for (let i = 0; i <= M; i++) {
      const t = i / M * Math.PI * 2, n = e1.clone().multiplyScalar(Math.cos(t)).addScaledVector(e2, Math.sin(t)), p = C.clone().addScaledVector(n, r);
      pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); up.push(cu.r, cu.g, cu.b); dn.push(cd.r, cd.g, cd.b); thr.push(base);
    }
  };
  for (const o of segs) {
    const A = V(o.a), B = V(o.b), axis = B.clone().sub(A), len = axis.length(); if (len < 1e-6) continue;
    axis.normalize();
    if (!e1 || prev !== o.a) { const ref = Math.abs(axis.y) < .9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0); e1 = new THREE.Vector3().crossVectors(axis, ref).normalize(); }
    else { e1.addScaledVector(axis, -e1.dot(axis)).normalize(); } // 前の区切りの断面の基準を、ねじらずに受け渡す
    const out = dark ? L * treeK * .035 : 0, ra = o.ra * grow + out, rb = o.rb * grow + out;
    cu.set(dark ? LEAD : o.up); cd.set(dark ? LEAD : o.dn);
    const k0 = pos.length / 3, t = -o.bias * .6;
    ringAt(A, ra, axis, t); ringAt(B, rb, axis, t);
    for (let i = 0; i < M; i++) { const a = k0 + i, b = k0 + M + 1 + i; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    if (!dark && o.joint) { // 継ぎ目の鉛。細い帯
      cu.set(LEAD); cd.set(LEAD); const k1 = pos.length / 3, r2 = ra * 1.05;
      ringAt(A, r2, axis, 0); ringAt(A.clone().addScaledVector(axis, Math.min(len * .06, ra * .6)), r2, axis, 0);
      for (let i = 0; i < M; i++) { const a = k1 + i, b = k1 + M + 1 + i; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    }
    prev = o.b;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aUp', new THREE.Float32BufferAttribute(up, 3)); g.setAttribute('aDn', new THREE.Float32BufferAttribute(dn, 3)); g.setAttribute('aThr', new THREE.Float32BufferAttribute(thr, 1));
  g.setIndex(idx); return g;
}
// 花柄。根元から花まで、たるんだ曲線の細い筒
function stalkSegments(list) {
  const segs = [];
  for (const [root, end] of list) {
    const m = mix3(root, end, .55), sag = Math.hypot(...add(end, root, -1)) * .12, c = [m[0], m[1] - sag, m[2]];
    const at = (t) => [0, 1, 2].map((i) => (1 - t) * (1 - t) * root[i] + 2 * (1 - t) * t * c[i] + t * t * end[i]);
    for (let k = 0; k < 6; k++) segs.push({ a: at(k / 6), b: at((k + 1) / 6), ra: L * treeK * .03, rb: L * treeK * .03, up: '#7a3a34', dn: '#7a3a34', bias: -9 }); // 境目の線は出さない
  }
  return segs;
}

// ---- 器 ---------------------------------------------------------------------
// 輪郭を回した立体。高さを等間隔に区切るので、貼る画像の縦は高さと一致する
function lathe(o, grow = 0, from = 0, to = 1) {
  const pts = []; for (let i = 0; i <= 48; i++) { const h = lerp(from, to, i / 48); pts.push(new THREE.Vector2(radiusAt(o.profile, h) * o.h + grow, h * o.h)); }
  const g = new THREE.LatheGeometry(pts, 48); const b = V(o.base); g.translate(b.x, b.y, b.z); return g;
}
// 器のガラス片の割り付けを描いた画像。横は器のまわりの角度、縦は高さ
function paneTexture(bands, colorOf, cols = 8) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024; const g = c.getContext('2d');
  const Y = (h) => (1 - h) * 1024;
  bands.forEach(([h0, h1], i) => {
    const cuts = Array.from({ length: cols + 1 }, (_, k) => (k + (k % cols ? range(-.25, .25) : 0)) / cols * 1024);
    for (let k = 0; k < cols; k++) {
      const [color, a] = colorOf(i, k, h0, h1), x0 = cuts[k], x1 = cuts[k + 1], y0 = Y(h1), y1 = Y(h0), w = x1 - x0, h = y1 - y0;
      g.save(); g.beginPath(); g.rect(x0, y0, w, h); g.clip();
      g.globalAlpha = a; g.fillStyle = color; g.fillRect(x0, y0, w, h);
      const split = h > 40 && range(0, 1) < .4, d = range(0, 1) < .5; // 一部のガラス片は斜めに割り、片側を少し濃くする
      if (split) { g.fillStyle = 'rgba(60,10,70,.16)'; g.beginPath(); g.moveTo(d ? x0 : x1, y0); g.lineTo(d ? x1 : x0, y1); g.lineTo(d ? x1 : x0, y0); g.fill(); }
      // ガラスの質感: 濃い筋と淡い筋、泡、鉛の近くの暗さ (濃さは塗りの不透明さに合わせる)
      const k2 = Math.min(1, a * 3);
      for (let n = 0; n < 2; n++) { const x = x0 + w * range(.15, .85); g.globalAlpha = k2; g.strokeStyle = n ? 'rgba(255,255,255,.2)' : 'rgba(70,10,70,.14)'; g.lineWidth = w * range(.12, .24); g.beginPath(); g.moveTo(x, y1); g.quadraticCurveTo(x + w * range(-.3, .3), (y0 + y1) / 2, x + w * range(-.3, .3), y0); g.stroke(); }
      for (let n = 0, m = Math.floor(range(0, 3)); n < m; n++) { g.globalAlpha = k2; g.fillStyle = 'rgba(255,250,255,.45)'; g.beginPath(); g.ellipse(x0 + w * range(.15, .85), y0 + h * range(.15, .85), w * .025, w * .02, 0, 0, Math.PI * 2); g.fill(); }
      g.globalAlpha = k2; g.strokeStyle = 'rgba(30,8,50,.28)'; g.lineWidth = Math.min(w, h) * .3; g.strokeRect(x0, y0, w, h);
      g.restore(); g.globalAlpha = 1; g.strokeStyle = LEAD; g.lineWidth = 11;
      if (split) { g.beginPath(); g.moveTo(d ? x0 : x1, y0); g.lineTo(d ? x1 : x0, y1); g.stroke(); }
      g.beginPath(); g.moveTo(x0, y1); g.lineTo(x0, y0); g.stroke();
    }
    g.lineWidth = 11; g.beginPath(); g.moveTo(0, Y(h0)); g.lineTo(1024, Y(h0)); g.stroke();
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; return t;
}
// 縦長の白い映り込みと縁の暗さ。nx は画面から見た面の向き (左右)
const SHINE = 'float shine(float nx){ return smoothstep(.2, .04, abs(nx + .45)) * .42 + smoothstep(.08, .01, abs(nx - .6)) * .25; }';
// 口の縁のガラスの厚み。輪の形にし、外側を鉛で縁取る
function lip(o, color) {
  const R = radiusAt(o.profile, 1) * o.h, t = o.h * .013, b = V(o.base), m = new THREE.Group();
  for (const [r2, mat] of [[t, new THREE.MeshBasicMaterial({ color })], [t * 1.8, new THREE.MeshBasicMaterial({ color: LEAD, side: THREE.BackSide })]]) {
    const tor = new THREE.Mesh(new THREE.TorusGeometry(R, r2, 8, 64), mat); tor.rotation.x = Math.PI / 2; tor.position.set(b.x, b.y + o.h, b.z); m.add(tor);
  }
  return m;
}
const outline = (geo) => new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: LEAD, side: THREE.BackSide }));

// 画面の細かさ。最初は細かく描き、速度が足りない端末では 1 倍に下げる (一度下げたら戻さない)
let coarse = false, frames = 0, since = 0;
const fineDpr = () => coarse ? 1 : Math.min(devicePixelRatio || 1, 1.5);
function watchSpeed(ms) {
  if (coarse || fineDpr() <= 1) return;
  if (!since) since = ms; frames++;
  if (ms - since > 1500) { if (frames / (ms - since) * 1000 < 48) { coarse = true; build(); } frames = 0; since = ms; } // 1.5秒ごとに測り、48fps 未満なら下げる
}
function build3d() {
  if (!scene || query.has('2d')) { if (glCanvas) glCanvas.style.display = 'none'; canvas.style.visibility = ''; built = false; return; } // スマホは 2D のまま。?2d で PC も 2D (見比べる用)
  if (!renderer) init();
  glCanvas.style.display = '';
  for (const s of [world, back, front]) s?.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
  const glDpr = fineDpr(); renderer.setPixelRatio(glDpr); renderer.setSize(W, H, false);
  // 空の 2D の絵は画像として毎コマ渡すので、画面と同じ細かさで描く (main.js の dpr を 1 にする)
  dpr = 1; canvas.width = W; canvas.height = H;
  glCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  canvas.style.visibility = 'hidden'; // 空は 2D で描き、画像として立体の一番奥に貼る
  rt?.dispose(); rt = new THREE.WebGLRenderTarget(Math.round(W * glDpr / 2), Math.round(H * glDpr / 2)); // 瓶に映す景色は半分の細かさで足りる
  skyTex?.dispose(); skyTex = new THREE.CanvasTexture(canvas); skyTex.colorSpace = THREE.NoColorSpace; skyTex.generateMipmaps = false; skyTex.minFilter = THREE.LinearFilter;
  cam = new THREE.PerspectiveCamera(2 * Math.atan(H / 2 / D) * 180 / Math.PI, W / H, D * .02, S * 40); cam.matrixAutoUpdate = false;
  world = new THREE.Scene(); back = new THREE.Scene(); front = new THREE.Scene();
  const sky = screenQuad('uniform sampler2D uSky; varying vec2 vUv; void main(){ gl_FragColor = texture2D(uSky, vUv); }', { uSky: { value: skyTex } }); sky.renderOrder = -10;
  world.add(sky);

  // 枝、花柄
  const woodShader = (side, near = .05) => new THREE.ShaderMaterial({ side, uniforms: { uNear: { value: D * near }, uLead: { value: new THREE.Color(LEAD) } },
    vertexShader: 'attribute vec3 aUp, aDn; attribute float aThr; varying vec3 vUp, vDn, vN; varying float vThr, vD; void main(){ vUp = aUp; vDn = aDn; vThr = aThr; vN = normal; vec4 mv = modelViewMatrix * vec4(position, 1.); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float uNear; uniform vec3 uLead; varying vec3 vUp, vDn, vN; varying float vThr, vD; void main(){ if (vD < uNear) discard; float d = -normalize(vN).y; vec3 c = d > vThr ? vDn : vUp; if (abs(d - vThr) < .06) c = uLead; gl_FragColor = vec4(c, 1.); }' });
  const woodMat = woodShader(THREE.FrontSide), woodDark = woodShader(THREE.BackSide); // カメラに近すぎる枝は描かない
  world.add(new THREE.Mesh(woodGeometry(wood, 1, false), woodMat), new THREE.Mesh(woodGeometry(wood, 1.06, true), woodDark));
  const stalks = stalkSegments([...flowers.map((f) => [f.root, add(f.p, f.n, -f.size * .12)]), // 花柄は花の裏 (がくの位置) につなぐ
    ...buds.map((b) => [b.root, b.p])]);
  const stalkDark = stalks.map((s) => ({ ...s, ra: L * treeK * .04, rb: L * treeK * .04 })); // 縁取りで .035 太くなり、合わせて .075
  world.add(new THREE.Mesh(woodGeometry(stalks, 1, false), woodShader(THREE.FrontSide, .16)), new THREE.Mesh(woodGeometry(stalkDark, 1, true), woodShader(THREE.BackSide, .16))); // 花柄は花びらと同じく D*.16 より近いと描かない

  // 花びら、花芯、がく、つぼみ、液面の花びら
  const A = atlas(), b = petalBuffers();
  petalMat = new THREE.ShaderMaterial({ uniforms: { uDim: { value: A.dim }, uLit: { value: A.lit }, uP: { value: 0 }, uGlow: { value: 0 }, uStill: { value: still ? 1 : 0 }, uCamPos: { value: new THREE.Vector3() }, uNear: { value: D * .16 } }, vertexShader: PETAL_V, fragmentShader: PETAL_F, transparent: true, side: THREE.DoubleSide });
  for (const f of flowers) {
    for (const o of f.petals) quad(b, o.base, o.out, o.side, o.size, null, A.cell.get(o.art), tag(o.out, cross(o.out, o.side), o.t0, 0, -1, 0));
    const disc = (art, size, lift, sideOnly) => { const c = add(f.p, f.n, f.size * lift), out = f.v.map((x) => -x); quad(b, add(c, f.v, size * .5), out, f.u, size, null, A.cell.get(art), tag(out, cross(out, f.u), 9, 0, .9, sideOnly)); };
    disc(sprites.core, f.size * .46, .12, 1); disc(sprites.calyx, f.size * .5, -.04, 2); // 正面からは花芯、裏からはがく
  }
  for (const bd of buds) { const side = unit(cross(bd.dir, [0, 1, 0])); quad(b, bd.p, bd.dir, side, L * .66 * (bd.big ?? 1), null, A.cell.get(sprites.bud), tag(bd.dir, cross(bd.dir, side), 9, 0, .8, 0)); }
  const g = vessels.glass;
  // 液面の花びらは、液面と同じ高さだと前後が決まらないので、わずかに浮かせる
  // 1枚ずつ高さを少しずつ変える。同じ高さで重なると、どちらを手前に描くか決まらず点滅する
  g.floaters.forEach((o, n) => { const base = add(g.liquid, [o.at[0], -g.rl * (.01 + n * .004), o.at[1]]); quad(b, base, o.out, o.side, o.size, null, A.cell.get(o.art), tag(o.out, cross(o.out, o.side), o.t0, 1, .95, 0)); });
  world.add(new THREE.Mesh(petalGeometry(b), petalMat));

  // 散る花びら (毎コマ位置を入れ替える)
  fallN = fallers.length; const fb = petalBuffers();
  for (const o of fallers) quad(fb, o.base, o.out, o.side, o.size, null, A.cell.get(o.art), tag(o.out, cross(o.out, o.side), 9, 2, .6, 0));
  fallGeo = petalGeometry(fb); fallGeo.attributes.position.setUsage(THREE.DynamicDrawUsage); fallGeo.attributes.aFixed.setUsage(THREE.DynamicDrawUsage); fallGeo.attributes.aOut.setUsage(THREE.DynamicDrawUsage); fallGeo.attributes.aFace.setUsage(THREE.DynamicDrawUsage);
  fallers.forEach((o) => o.cell = A.cell.get(o.art));
  const fallMesh = new THREE.Mesh(fallGeo, petalMat); fallMesh.frustumCulled = false; world.add(fallMesh); // 散る花びらは毎コマ動くので、画面の外かどうかの判断から外す

  // 液面の項目の花びら。桜色で浮かび、最後に項目の色へ変わる
  itemMeshes = ITEMS.map((it, i) => {
    const t = (c) => { const x = new THREE.CanvasTexture(c); x.colorSpace = THREE.NoColorSpace; return x; };
    const mat = new THREE.ShaderMaterial({ uniforms: { uA: { value: t(it.pink) }, uB: { value: t(it.own) }, uMix: { value: 0 } }, side: THREE.DoubleSide, transparent: true,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
      fragmentShader: 'uniform sampler2D uA, uB; uniform float uMix; varying vec2 vUv; void main(){ vec4 c = mix(texture2D(uA, vUv), texture2D(uB, vUv), uMix); if (c.a < .5) discard; gl_FragColor = vec4(c.rgb / max(c.a, .001), .86); }' });
    // 項目の花びらは液面の花びらより上に、1枚ずつ高さを変えて置く
    const q = petalBuffers(); quad(q, add(it.base, [0, -g.rl * (.11 + i * .012), 0]), it.out, it.side, it.len, [-.515, -1.015, 1.03, 1.03], [0, 0, 1, 1], tag(it.out, it.side, 0, 0, 1, 0));
    const m = new THREE.Mesh(petalGeometry(q), mat); m.userData.t0 = START + i * STEP + .142; world.add(m); return m;
  });

  // カクテルグラス: 脚と椀の外側 (ガラス片の画像)、椀の内側、液面
  const glassTex = paneTexture([[0, .03], [.03, .53], [.53, .66], [.66, .79], [.79, LIQ], [LIQ, 1]], (i, k) => i < 2 ? ['#e6def8', 1] : i < 5 ? [k % 3 === 1 ? '#fde3ea' : pick(['#f4a5ab', '#ee8ba0', '#f7bdbb', '#e57295', '#f9c6cf', '#f08fa6']), 1] : [k % 3 === 1 ? '#ffffff' : '#efe9fb', k % 3 === 1 ? .6 : .35]);
  const glassMesh = new THREE.Mesh(lathe(g), new THREE.ShaderMaterial({ uniforms: { uMap: { value: glassTex } }, transparent: true,
    vertexShader: 'varying vec3 vN; varying vec2 vUv; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform sampler2D uMap; varying vec3 vN; varying vec2 vUv; ${SHINE}
      void main(){ vec4 c = texture2D(uMap, vUv); float nx = vN.x, s = shine(nx);
        c.rgb = mix(c.rgb, vec3(60., 30., 90.) / 255., smoothstep(.8, 1., abs(nx)) * .45); // 縁は暗く
        gl_FragColor = vec4(mix(c.rgb, vec3(1.), s), max(c.a, s)); }` }));
  const inner = new THREE.Mesh(lathe(g, -1, .53, 1), new THREE.MeshBasicMaterial({ color: '#cfc4ee', side: THREE.BackSide }));
  const liquid = new THREE.Mesh(new THREE.CircleGeometry(g.rl, 48), new THREE.MeshBasicMaterial({ color: '#f6aebf', side: THREE.DoubleSide }));
  const lq = V(g.liquid); liquid.rotation.x = -Math.PI / 2; liquid.position.copy(lq);
  world.add(inner, liquid, glassMesh, outline(lathe(g, L * treeK * .09)), lip(g, '#f3eefe'));

  // 瓶: 後ろの景色を写した画像を、縁ほど大きくずらして貼る。縁は暗いガラスで覆い、ガラス片の割り付けを重ねる
  const o = vessels.bottle, cuts = [0, .1, .33, .56, .66, .76, .79, .93, 1];
  // 瓶の色。背景のステンドグラスと同じ原色 (緑、金、コバルト、紫、青緑、少しのルビー) のガラスを、少しだけ透かして重ねる
  const BOTTLE = ['#12b07a', '#f5c22e', '#2f63f0', '#8a45e0', '#22c8b8', '#e0284a'];
  const bottleTex = paneTexture(cuts.slice(1).map((h, i) => [cuts[i], h]), (i, k) => k === 2 ? ['#ffffff', .24] : [pick(BOTTLE), range(.72, .84)]);
  bottleMat = new THREE.ShaderMaterial({ uniforms: { uBack: { value: rt.texture }, uPanes: { value: bottleTex }, uRes: { value: new THREE.Vector2(W * glDpr, H * glDpr) }, uR: { value: 100 } },
    vertexShader: 'varying vec3 vN; varying vec2 vUv; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform sampler2D uBack, uPanes; uniform vec2 uRes; uniform float uR; varying vec3 vN; varying vec2 vUv; ${SHINE}
      void main(){
        vec2 uv = gl_FragCoord.xy / uRes; float nx = vN.x;
        uv.x -= sign(nx) * pow(abs(nx), 6.) * .35 * uR / uRes.x; // 縁ほど光が大きく曲がる
        vec3 c = texture2D(uBack, clamp(uv, 0., 1.)).rgb;
        c = mix(c, vec3(34., 28., 86.) / 255., smoothstep(.78, 1., abs(nx)) * .82); // 縁は暗く
        vec4 p = texture2D(uPanes, vUv); c = mix(c, p.rgb, p.a);
        c = mix(c, vec3(1.), shine(nx));
        gl_FragColor = vec4(c, 1.);
      }` });
  const bottleMesh = new THREE.Mesh(lathe(o), bottleMat);
  front.add(bottleMesh, outline(lathe(o, L * treeK * .09)), lip(o, '#d9d2fa'));
  back = world; // 瓶の後ろの景色を写すときは、瓶のない立体をそのまま描く
  overlay = screenQuad('uniform float uA; void main(){ gl_FragColor = vec4(9./255., 10./255., 44./255., uA); }', { uA: { value: 0 } }, { transparent: true });
  overlay.renderOrder = 10; overlayScene = new THREE.Scene(); overlayScene.add(overlay);
  built = true;
}

const tmp = new THREE.Matrix4();
function render3d(p, time) {
  if (!built) return false;
  watchSpeed(performance.now());
  skyTex.needsUpdate = true;
  // カメラ。main.js の right、down、dir から向きを作り、項目に寄るときの画面の拡大 (view) を投影に掛ける
  const r = V(eye.right), u = V(eye.down).negate(), bk = V(eye.dir).negate();
  cam.matrixWorld.makeBasis(r, u, bk).setPosition(V(eye.pos)); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
  cam.updateProjectionMatrix();
  const k = view.k, tx = k - 1 + 2 * view.x / W, ty = 1 - k - 2 * view.y / H;
  tmp.set(k, 0, 0, tx, 0, k, 0, ty, 0, 0, 1, 0, 0, 0, 0, 1); cam.projectionMatrix.premultiply(tmp); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  petalMat.uniforms.uP.value = p; petalMat.uniforms.uGlow.value = p * .35; petalMat.uniforms.uCamPos.value.copy(V(eye.pos));
  // 散る花びら
  const pos = fallGeo.attributes.position.array, fx = fallGeo.attributes.aFixed.array, ao = fallGeo.attributes.aOut.array, af = fallGeo.attributes.aFace.array;
  const CX = [-.55, .55, .55, -.55], CY = [-1.06, -1.06, .06, .06], ORDER = [0, 1, 2, 0, 2, 3]; // 計算用の入れ物は作らず、直接書き込む
  for (let i = 0; i < fallers.length; i++) {
    const o = fallers[i], a = still || p <= o.t0 ? null : fly(o, p, time), j = i * 18;
    if (!a) { pos.fill(0, j, j + 18); continue; }
    const size = o.extra ? o.size * Math.min(1, a.s * 14) : o.size, q = a.q, sd = a.side, ot = a.out;
    const fcx = ot[1] * sd[2] - ot[2] * sd[1], fcy = ot[2] * sd[0] - ot[0] * sd[2], fcz = ot[0] * sd[1] - ot[1] * sd[0], light = .55 + p * .35 + a.s * .5;
    for (let m = 0; m < 6; m++) {
      const n = ORDER[m], x = CX[n] * size, y = -CY[n] * size, k = j + m * 3;
      pos[k] = q[0] + sd[0] * x + ot[0] * y; pos[k + 1] = -(q[1] + sd[1] * x + ot[1] * y); pos[k + 2] = q[2] + sd[2] * x + ot[2] * y;
      fx[i * 6 + m] = light; ao[k] = ot[0]; ao[k + 1] = -ot[1]; ao[k + 2] = ot[2]; af[k] = fcx; af[k + 1] = -fcy; af[k + 2] = fcz;
    }
  }
  for (const key of ['position', 'aFixed', 'aOut', 'aFace']) fallGeo.attributes[key].needsUpdate = true;
  itemMeshes.forEach((m, i) => { m.visible = p >= m.userData.t0; m.material.uniforms.uMix.value = ITEMS[i].join ?? 0; });
  // 瓶の画面上の半径
  const o = vessels.bottle, c0 = project(o.center), c1 = project(add(o.center, eye.right, radiusAt(o.profile, .5) * o.h));
  bottleMat.uniforms.uR.value = Math.abs(c1[0] - c0[0]) * view.k * bottleMat.uniforms.uRes.value.x / W;
  overlay.material.uniforms.uA.value = still ? 0 : .12 * ease(seg(p, END, .95));
  // 1回目: 瓶のない立体を、瓶に映す景色として写す。2回目: 画面に同じ立体を描き、その奥行きを使って瓶を重ねる
  const onScreen = c0[3] > 0 && c0[0] > -W * .6 && c0[0] < W * 1.6; // 瓶が画面にないときは、瓶に映す景色を写さない
  if (onScreen) { renderer.setRenderTarget(rt); renderer.clear(); renderer.render(world, cam); }
  front.visible = onScreen; renderer.setRenderTarget(null); renderer.clear(); renderer.render(world, cam); renderer.render(front, cam);
  renderer.clearDepth(); renderer.render(overlayScene, cam);
  return true;
}

window.GL = { build: build3d, render: render3d };
build3d();
