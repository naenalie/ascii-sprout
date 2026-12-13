// Turns a genome (from reader.js) into a 3D cloud of glyph particles,
// grouped into stages that appear one after another.
//
// The tree is a stochastic 3D L-system read by a turtle; the island,
// leaves, flowers and fruit are sampled surfaces and volumes. Every
// particle stores where it sits, which way its surface faces (for
// light), which glyph family it uses, its colour and when it is born.

import { makeRng } from './rng.js?v=10';

export const COLORS = {
  cream: '#fcf6e4',
  yellow: '#f6d54b', // butter sun, warmer so it reads on dark green
  orange: '#ef6b2a',
  red: '#f28a9e', // pink: blooms, love, the rock's warm side
  lettuce: '#d9e46a', // lime
  bean: '#9cbf48', // leaf green, lifted for the dark screen
  blue: '#a6b1dc', // periwinkle: rain, water, night blooms
  bark: '#c47a4c',
  stone: '#f4c3b8', // pinkish clay
};
export const COLOR_IDS = Object.keys(COLORS);
const CI = Object.fromEntries(COLOR_IDS.map((k, i) => [k, i]));

// glyph families, darkest to brightest
export const KINDS = [
  { key: 'stone', ramp: '.:-=+*#%@', cull: true },
  { key: 'soil', ramp: '.,:;=o8', cull: true },
  { key: 'grass', ramp: ".,'\";|", cull: false },
  { key: 'bark', ramp: '.:;|lI#H', cull: true },
  { key: 'leaf', ramp: '.,:-+*o%&@', cull: false },
  { key: 'bloom', ramp: '+*xo@', cull: false },
  { key: 'fruit', ramp: 'oO0@', cull: false },
  { key: 'water', ramp: ".:'|!", cull: false },
  { key: 'bird', ramp: 'vw', cull: false },
  { key: 'fly', ramp: '.*', cull: false },
  { key: 'butterfly', ramp: '}{', cull: false },
];
const K = Object.fromEntries(KINDS.map((k, i) => [k.key, i]));

// how a particle moves every frame (see render.js)
export const ANIM = { none: 0, sway: 1, fall: 2, orbit: 3, drift: 4, flutter: 5 };

export const STAGE_DEFS = [
  { key: 'sky', title: 'LANGIT', dur: 2.2 },
  { key: 'rock', title: 'BATU', dur: 2.6 },
  { key: 'ground', title: 'TANAH', dur: 2.2 },
  { key: 'trunk', title: 'BATANG', dur: 4.0 },
  { key: 'leaves', title: 'DAUN', dur: 3.2 },
  { key: 'blooms', title: 'BUNGA', dur: 2.4 },
  { key: 'fruit', title: 'BUAH', dur: 2.2 },
  { key: 'visitors', title: 'TAMU', dur: 2.4 },
  { key: 'name', title: 'NAMA', dur: 3.2 },
];
const S = Object.fromEntries(STAGE_DEFS.map((s, i) => [s.key, i]));

class Cloud {
  constructor(cap) {
    this.cap = cap;
    this.n = 0;
    this.x = new Float32Array(cap); this.y = new Float32Array(cap); this.z = new Float32Array(cap);
    this.nx = new Float32Array(cap); this.ny = new Float32Array(cap); this.nz = new Float32Array(cap);
    this.col = new Uint8Array(cap); this.kind = new Uint8Array(cap); this.stage = new Uint8Array(cap);
    this.birth = new Float32Array(cap); this.phase = new Float32Array(cap); this.anim = new Uint8Array(cap);
  }
  add(x, y, z, nx, ny, nz, col, kind, stage, birth, phase = 0, anim = 0) {
    if (this.n >= this.cap) return -1;
    const i = this.n++;
    this.x[i] = x; this.y[i] = y; this.z[i] = z;
    this.nx[i] = nx; this.ny[i] = ny; this.nz[i] = nz;
    this.col[i] = col; this.kind[i] = kind; this.stage[i] = stage;
    this.birth[i] = birth; this.phase[i] = phase; this.anim[i] = anim;
    return i;
  }
}

// --- small vector helpers -------------------------------------------------
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function rotate(v, axis, ang) {
  // Rodrigues
  const c = Math.cos(ang), s = Math.sin(ang);
  const d = v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2];
  const cr = cross(axis, v);
  return [
    v[0] * c + cr[0] * s + axis[0] * d * (1 - c),
    v[1] * c + cr[1] * s + axis[1] * d * (1 - c),
    v[2] * c + cr[2] * s + axis[2] * d * (1 - c),
  ];
}

// --- L-system -------------------------------------------------------------
// Symbols: F forward, X bud, + - yaw, & ^ pitch, / \ roll, [ ] push/pop.
export const RULESETS = [
  { name: 'whorl', main: 'F[&X]/[&X]/[&X]', alt: ['F/[&X]X', 'F[&X]//[&X]'] },
  { name: 'leader', main: 'F[&+X]/F[&-X]/X', alt: ['F[&X]X', 'FF/[&+X]X'] },
  { name: 'bush', main: 'F[&X][^&&X]/[&+X]', alt: ['F[&X]/[&X]', 'F/[&-X]X'] },
];

export function expandLSystem(g, rng) {
  const rs = RULESETS[g.rule % RULESETS.length];
  let s = g.height > 1.15 ? 'FFX' : 'FX';
  const steps = [s];
  for (let it = 0; it < g.iterations; it++) {
    let out = '';
    for (const ch of s) {
      if (ch === 'X') out += rng.chance(0.72) ? rs.main : rng.pick(rs.alt);
      else if (ch === 'F') out += it === 1 && rng.chance(0.35) ? 'FF' : 'F';
      else out += ch;
      if (out.length > 24000) break;
    }
    s = out;
    steps.push(s.length > 80 ? s.slice(0, 80) + '…' : s);
    if (s.length > 24000) break;
  }
  return { ruleset: rs, string: s, steps };
}

function interpret(str, g, rng) {
  const spread = (g.spread * Math.PI) / 180;
  const roll = (137.5 * Math.PI) / 180;
  let pos = [0, 0, 0];
  let H = [0, 1, 0], L = [-1, 0, 0], U = [0, 0, 1];
  let depth = 0, path = 0, len = 0.3;
  const stack = [];
  const segs = [];
  const tips = [];
  const jitter = () => 1 + g.twist * 0.45 * rng.gauss();
  for (const ch of str) {
    switch (ch) {
      case 'F': {
        const l = len * (0.85 + 0.3 * rng());
        const b = [pos[0] + H[0] * l, pos[1] + H[1] * l, pos[2] + H[2] * l];
        segs.push({ a: pos, b, depth, p0: path, p1: path + l });
        pos = b; path += l;
        // gravity (droop), wind (lean) and a light pull up for young shoots
        const pull = 0.08 + depth * 0.06;
        const up = 0.3 - g.droop * 1.1;
        H = norm([H[0] + g.lean * pull, H[1] + up * pull * 1.6, H[2]]);
        L = norm(cross(U, H)); U = cross(H, L);
        break;
      }
      case 'X': tips.push({ p: pos, dir: H, path, depth }); break;
      case '+': case '-': {
        const a = spread * jitter() * (ch === '+' ? 1 : -1);
        H = rotate(H, U, a); L = rotate(L, U, a); break;
      }
      case '&': case '^': {
        const a = spread * jitter() * (ch === '&' ? 1 : -1);
        H = rotate(H, L, a); U = rotate(U, L, a); break;
      }
      case '/': case '\\': {
        const a = roll * (ch === '/' ? 1 : -1) * (1 + g.twist * 0.2 * rng.gauss());
        L = rotate(L, H, a); U = rotate(U, H, a); break;
      }
      case '[': stack.push({ pos, H, L, U, depth, path, len }); depth++; len *= 0.86; break;
      case ']': ({ pos, H, L, U, depth, path, len } = stack.pop()); break;
      default: break;
    }
  }
  return { segs, tips };
}

// --- scene ---------------------------------------------------------------
export function buildScene(g) {
  const rng = makeRng(g.seed ^ 0x9e3779b9);
  const P = new Cloud(60000);
  const count = new Array(STAGE_DEFS.length).fill(0);
  const add = (st, ...a) => { if (P.add(...a.slice(0, 7), a[7], st, ...a.slice(8)) >= 0) count[st]++; };
  // add(stage, x,y,z, nx,ny,nz, col, kind, birth, phase, anim)

  const R = 1.0, DEPTH = 0.95;

  // ROCK: layered stone cone, top rim at y=0
  const rockR = (v, th) => R * (1 - Math.pow(v, 1.6)) * (1 + 0.1 * Math.sin(th * 5 + g.seed) * (0.4 + v) + 0.05 * Math.sin(th * 13));
  const strata = [CI.stone, CI.orange, CI.stone, CI.red, CI.stone, CI.cream];
  let tries = 0, placed = 0;
  while (placed < 9000 && tries < 40000) {
    tries++;
    const v = rng() * 0.98, th = rng() * Math.PI * 2;
    const r = rockR(v, th);
    if (rng() > r / R + 0.05) continue;
    const y = -DEPTH * v - 0.02 * Math.sin(th * 7);
    const slope = (R * 1.6 * Math.pow(Math.max(v, 0.02), 0.6)) / DEPTH;
    const n = norm([Math.cos(th), -slope * 0.6, Math.sin(th)]);
    const band = Math.floor(v * 7 + 0.6 * Math.sin(th * 3 + v * 9));
    const col = v < 0.07 ? CI.orange : strata[((band % strata.length) + strata.length) % strata.length];
    add(S.rock, Math.cos(th) * r, y, Math.sin(th) * r, n[0], n[1], n[2], col, K.stone, 1 - v * 0.85 + rng() * 0.08);
    placed++;
  }

  // GROUND: soil disc, then grass tufts
  const pond = g.water ? { th: rng() * Math.PI * 2, r: 0.62 } : null;
  for (let i = 0; i < 3600; i++) {
    const rr = Math.sqrt(rng()) * R * 0.99, th = rng() * Math.PI * 2;
    const x = Math.cos(th) * rr, z = Math.sin(th) * rr;
    if (pond && Math.hypot(x - Math.cos(pond.th) * pond.r, z - Math.sin(pond.th) * pond.r) < 0.22) {
      add(S.ground, x, 0.005, z, 0, 1, 0, CI.blue, K.water, rr * 0.9 + 0.1 * rng(), rng() * 6.28, ANIM.none);
      continue;
    }
    add(S.ground, x, 0.0, z, 0, 1, 0, CI.orange, K.soil, rr * 0.5 + 0.5 * rng());
  }
  for (let i = 0; i < 900; i++) {
    const rr = Math.sqrt(rng()) * R * 0.97, th = rng() * Math.PI * 2;
    const x = Math.cos(th) * rr, z = Math.sin(th) * rr;
    if (pond && Math.hypot(x - Math.cos(pond.th) * pond.r, z - Math.sin(pond.th) * pond.r) < 0.26) continue;
    const h = rng.range(0.03, 0.08) * (rr > 0.8 ? 1.4 : 1);
    const col = rng.chance(0.65) ? CI.lettuce : CI.bean;
    const b = 0.35 + 0.6 * rng();
    for (let k = 1; k <= 2; k++) add(S.ground, x, (h * k) / 2, z, 0, 0, 0, col, K.grass, b + k * 0.03, rng() * 6.28, ANIM.sway);
  }
  // waterfall off the rim
  if (pond) {
    const th = pond.th;
    for (let i = 0; i < 1100; i++) {
      const w = (rng() - 0.5) * 0.16;
      const ex = Math.cos(th) * (R + 0.02) - Math.sin(th) * w;
      const ez = Math.sin(th) * (R + 0.02) + Math.cos(th) * w;
      const out = rng() * 0.08;
      // x,z on the rim; phase = starting fall height (0..1); anim fall moves it down
      add(S.ground, ex + Math.cos(th) * out, 0, ez + Math.sin(th) * out, Math.cos(th), 0, Math.sin(th),
        rng.chance(0.7) ? CI.blue : CI.cream, K.water, 0.4 + 0.6 * rng(), rng(), ANIM.fall);
    }
  }

  // TRUNK: L-system tree
  const lsys = expandLSystem(g, rng);
  const { segs, tips } = interpret(lsys.string, g, rng);
  let maxY = 0.01, maxRad = 0.01, maxPath = 0.01;
  for (const s of segs) {
    maxY = Math.max(maxY, s.b[1]);
    maxRad = Math.max(maxRad, Math.hypot(s.b[0], s.b[2]));
    maxPath = Math.max(maxPath, s.p1);
  }
  const targetH = 1.95 * g.height;
  const sc = Math.min(targetH / maxY, 1.3 / maxRad);
  const r0 = 0.085 * g.trunk;
  // put the tree a little off-centre when there is a pond
  const ox = pond ? -Math.cos(pond.th) * 0.18 : 0, oz = pond ? -Math.sin(pond.th) * 0.18 : 0;
  const T = (p) => [p[0] * sc + ox, p[1] * sc, p[2] * sc + oz];
  let trunkPts = 0;
  for (const s of segs) {
    const a = T(s.a), b = T(s.b);
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(d[0], d[1], d[2]);
    if (len < 1e-5) continue;
    const H = [d[0] / len, d[1] / len, d[2] / len];
    const ref = Math.abs(H[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const A = norm(cross(H, ref)), B = cross(H, A);
    const steps = Math.max(1, Math.ceil(len / 0.02));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const along = s.p0 + (s.p1 - s.p0) * t;
      const taper = 1 - 0.55 * (along / maxPath);
      const r = r0 * Math.pow(0.6, s.depth) * taper;
      const c = [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
      const birth = Math.pow(along / maxPath, 0.85);
      if (r < 0.014) {
        add(S.trunk, c[0], c[1], c[2], 0, 0, 0, CI.bark, K.bark, birth);
        trunkPts++;
        continue;
      }
      const ring = Math.min(26, Math.max(5, Math.round((2 * Math.PI * r) / 0.016)));
      for (let j = 0; j < ring; j++) {
        const an = (j / ring) * Math.PI * 2 + k * 0.4;
        const n = [A[0] * Math.cos(an) + B[0] * Math.sin(an), A[1] * Math.cos(an) + B[1] * Math.sin(an), A[2] * Math.cos(an) + B[2] * Math.sin(an)];
        const col = s.depth === 0 && rng.chance(0.12) ? CI.orange : CI.bark;
        add(S.trunk, c[0] + n[0] * r, c[1] + n[1] * r, c[2] + n[2] * r, n[0], n[1], n[2], col, K.bark, birth);
        trunkPts++;
      }
    }
  }

  // LEAVES: a fuzzy ball on every bud
  const tipsW = tips.map((t) => ({ ...t, p: T(t.p) }));
  const cc = [0, 0, 0];
  for (const t of tipsW) { cc[0] += t.p[0]; cc[1] += t.p[1]; cc[2] += t.p[2]; }
  const nt = Math.max(1, tipsW.length);
  cc[0] /= nt; cc[1] /= nt; cc[2] /= nt;
  const leafBudget = Math.round(11000 * g.leafDensity);
  const perTip = Math.max(8, Math.min(120, Math.round(leafBudget / nt)));
  const leafR = Math.min(0.3, Math.max(0.11, 1.1 / Math.sqrt(nt))) * (0.8 + 0.25 * g.leafDensity);
  const leafCols = g.time === 'dusk' ? [CI.lettuce, CI.bean, CI.orange, CI.lettuce]
    : g.mood === 'sad' ? [CI.bean, CI.bean, CI.lettuce]
    : [CI.lettuce, CI.lettuce, CI.bean, CI.yellow];
  for (const t of tipsW) {
    const tb = Math.min(1, t.path / maxPath);
    for (let k = 0; k < perTip; k++) {
      // uniform in a squashed sphere
      let x, y, z;
      do { x = rng() * 2 - 1; y = rng() * 2 - 1; z = rng() * 2 - 1; } while (x * x + y * y + z * z > 1);
      const p = [t.p[0] + x * leafR, t.p[1] + y * leafR * 0.75 - g.droop * leafR * 0.6, t.p[2] + z * leafR];
      const n = norm([x * 0.5 + (p[0] - cc[0]) * 0.8, y * 0.5 + (p[1] - cc[1]) * 0.8 + 0.2, z * 0.5 + (p[2] - cc[2]) * 0.8]);
      add(S.leaves, p[0], p[1], p[2], n[0], n[1], n[2], rng.pick(leafCols), K.leaf, Math.min(1, tb * 0.8 + rng() * 0.25), rng() * 6.28, ANIM.sway);
    }
  }

  // BLOOMS
  const nBloom = g.blooms < 0.07 ? 0 : Math.round(g.blooms * nt * 0.7) + 2;
  const bloomCols = g.bloomPalette.map((c) => CI[c]);
  for (let i = 0; i < nBloom; i++) {
    const t = rng.pick(tipsW);
    const out = norm([t.p[0] - cc[0] + rng.gauss() * 0.2, t.p[1] - cc[1] + 0.3, t.p[2] - cc[2] + rng.gauss() * 0.2]);
    const c = [t.p[0] + out[0] * leafR * 0.95, t.p[1] + out[1] * leafR * 0.8, t.p[2] + out[2] * leafR * 0.95];
    const col = rng.pick(bloomCols);
    const b = rng();
    for (let k = 0; k < 7; k++) {
      const off = k === 0 ? [0, 0, 0] : [rng.gauss() * 0.02, rng.gauss() * 0.02, rng.gauss() * 0.02];
      add(S.blooms, c[0] + off[0], c[1] + off[1], c[2] + off[2], out[0], out[1], out[2], k === 0 ? CI.yellow : col, K.bloom, b, rng() * 6.28, ANIM.sway);
    }
  }

  // FRUIT: hanging balls
  const nFruit = g.fruit < 0.05 ? 0 : Math.max(3, Math.round(g.fruit * nt * 0.3));
  for (let i = 0; i < nFruit; i++) {
    const t = rng.pick(tipsW);
    const c = [t.p[0] + rng.gauss() * leafR * 0.3, t.p[1] - leafR * 0.95, t.p[2] + rng.gauss() * leafR * 0.3];
    const col = rng.pick([CI.red, CI.orange, CI.yellow, CI.red]);
    const b = rng();
    for (let k = 0; k < 26; k++) {
      let x, y, z;
      do { x = rng() * 2 - 1; y = rng() * 2 - 1; z = rng() * 2 - 1; } while (x * x + y * y + z * z > 1);
      const n = norm([x, y, z]);
      add(S.fruit, c[0] + n[0] * 0.045, c[1] + n[1] * 0.05, c[2] + n[2] * 0.045, n[0], n[1], n[2], col, K.fruit, b, rng() * 6.28, ANIM.sway);
    }
  }

  // VISITORS: parameters stored in x/y/z, the renderer moves them
  const top = targetH * 0.75;
  let nVis = 0;
  if (g.visitors === 'birds') {
    nVis = rng.int(4, 7);
    for (let i = 0; i < nVis; i++) {
      add(S.visitors, rng.range(1.2, 1.7), rng.range(top * 0.8, top * 1.3), rng.range(0.4, 0.8) * (rng.chance(0.5) ? 1 : -1), 0, 0, 0,
        rng.pick([CI.cream, CI.cream, CI.yellow]), K.bird, i / nVis, rng() * 6.28, ANIM.orbit);
    }
  } else if (g.visitors === 'fireflies') {
    nVis = 60;
    for (let i = 0; i < nVis; i++) {
      add(S.visitors, cc[0] + rng.gauss() * 0.6, cc[1] + rng.gauss() * 0.5, cc[2] + rng.gauss() * 0.6, 0, 0, 0,
        rng.chance(0.8) ? CI.yellow : CI.cream, K.fly, rng(), rng() * 6.28, ANIM.drift);
    }
  } else {
    nVis = rng.int(5, 8);
    for (let i = 0; i < nVis; i++) {
      add(S.visitors, rng.range(0.7, 1.3), rng.range(0.2, top), rng.range(0.25, 0.6) * (rng.chance(0.5) ? 1 : -1), 0, 0, 0,
        rng.pick([CI.orange, CI.yellow, CI.red, CI.cream]), K.butterfly, rng(), rng() * 6.28, ANIM.flutter);
    }
  }

  // SKY lives in screen space (see render.js); here only its numbers
  const sky = {
    time: g.time,
    weather: g.weather,
    stars: [],
    drops: [],
    body: g.time === 'night' ? 'moon' : 'sun',
    bodyPos: [rng.range(0.78, 0.88), rng.range(0.13, 0.2)],
  };
  const nStars = g.time === 'night' ? 160 : g.time === 'dusk' ? 50 : 26;
  for (let i = 0; i < nStars; i++) {
    sky.stars.push({ u: rng(), v: rng() * 0.92, ch: rng.pick(g.time === 'day' ? ['.', '.', '`'] : ['.', '.', '+', '*', '.']), col: rng.pick([CI.cream, CI.cream, CI.yellow, CI.blue]), ph: rng() * 6.28, b: rng() });
  }
  if (g.weather !== 'clear') {
    const n = g.weather === 'rain' ? 130 : 60;
    for (let i = 0; i < n; i++) sky.drops.push({ u: rng(), v: rng(), sp: rng.range(0.35, 0.6), b: rng() });
  }

  count[S.sky] = sky.stars.length + sky.drops.length + 1;
  count[S.name] = g.name.length;

  const stages = STAGE_DEFS.map((d, i) => ({ ...d, index: i, count: count[i] }));
  const captions = {
    sky: g.time === 'night' ? `langit malam · ${sky.stars.length} bintang` : g.time === 'dusk' ? 'senja datang duluan' : 'langit muncul duluan',
    rock: `batu melayang masuk · ${count[S.rock].toLocaleString('id')} huruf`,
    ground: pond ? 'tanah, rumput, dan air terjun kecil' : 'tanah, lalu rumput',
    trunk: `batang memanjat · ${segs.length.toLocaleString('id')} potong dahan`,
    leaves: `daun berdatangan · ${tipsW.length} tunas`,
    blooms: `mulai berbunga · ${nBloom} kuntum`,
    fruit: `buah bergelantung · ${nFruit}`,
    visitors: g.visitors === 'birds' ? `tamu · ${nVis} burung` : g.visitors === 'fireflies' ? `tamu · ${nVis} kunang-kunang` : `tamu · ${nVis} kupu-kupu`,
    name: `kenalkan, ${g.name}`,
  };
  for (const s of stages) {
    s.caption = captions[s.key];
    s.skip = (s.key === 'blooms' && nBloom === 0) || (s.key === 'fruit' && nFruit === 0);
  }

  return {
    genome: g,
    cloud: P,
    stages,
    sky,
    lsys: { ruleset: lsys.ruleset, steps: lsys.steps, length: lsys.string.length, segments: segs.length, tips: tipsW.length },
    height: targetH,
    canopy: cc,
  };
}
