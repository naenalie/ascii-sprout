// ASCII renderer. Each frame: move the animated particles, rotate the
// cloud around the island, project with perspective into a grid of
// character cells, keep the nearest particle per cell (z-buffer), light
// it with a fixed lamp and pick a glyph from its family's ramp by how
// bright it is. The grid is then painted to a canvas, or read as text.

import { COLORS, COLOR_IDS, KINDS, ANIM } from './grow.js?v=10';

export const BG = '#10261a';
const LEVELS = [0.42, 0.6, 0.78, 0.92, 1.0]; // mix with background
const FLASH = COLOR_IDS.length; // extra colour slot for newborn glyphs
const NLEV = LEVELS.length;
const CREAM = COLOR_IDS.indexOf('cream');
const YELLOW = COLOR_IDS.indexOf('yellow');
const ORANGE = COLOR_IDS.indexOf('orange');
const BLUE = COLOR_IDS.indexOf('blue');
const RED = COLOR_IDS.indexOf('red');
const LETTUCE = COLOR_IDS.indexOf('lettuce');

function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function mix(a, b, t) { return a.map((v, i) => Math.round(v + (b[i] - v) * t)); }
const bgRgb = hexToRgb(BG);
export const STYLE_TABLE = [];
for (let c = 0; c <= COLOR_IDS.length; c++) {
  const base = c === FLASH ? [255, 250, 232] : hexToRgb(COLORS[COLOR_IDS[c]]);
  for (let l = 0; l < NLEV; l++) {
    const rgb = mix(bgRgb, base, LEVELS[l]);
    STYLE_TABLE.push(`rgb(${rgb[0]},${rgb[1]},${rgb[2]})`);
  }
}
const KEYS = STYLE_TABLE.length;
const key = (c, l) => c * NLEV + l;

// lamp: up, left and towards the viewer (view space, +z is away)
const LIGHT = (() => { const v = [-0.55, 0.75, -0.6]; const l = Math.hypot(...v); return v.map((x) => x / l); })();

export class Grid {
  constructor(cols, rows) {
    this.cols = cols; this.rows = rows;
    const n = cols * rows;
    this.z = new Float32Array(n);
    this.ch = new Uint16Array(n);
    this.key = new Uint16Array(n);
    this.order = new Int32Array(n);
    this.bucket = new Int32Array(KEYS + 1);
  }
  clear() { this.z.fill(Infinity); this.ch.fill(0); }
  put(i, ch, k, z) {
    if (z < this.z[i]) { this.z[i] = z; this.ch[i] = ch; this.key[i] = k; }
  }
  // text on a row, ignores depth (drawn last)
  text(col, row, str, k) {
    if (row < 0 || row >= this.rows) return;
    for (let j = 0; j < str.length; j++) {
      const c = col + j;
      if (c < 0 || c >= this.cols) continue;
      const i = row * this.cols + c;
      if (str[j] === ' ') continue;
      this.z[i] = -1; this.ch[i] = str.charCodeAt(j); this.key[i] = k;
    }
  }
  // blank a box so a label reads cleanly over the scene
  wipe(col, row, w, h) {
    for (let r = Math.max(0, row); r < Math.min(this.rows, row + h); r++) {
      for (let c = Math.max(0, col); c < Math.min(this.cols, col + w); c++) {
        const i = r * this.cols + c;
        this.z[i] = -1; this.ch[i] = 0;
      }
    }
  }
  toText() {
    const lines = [];
    for (let r = 0; r < this.rows; r++) {
      let s = '';
      for (let c = 0; c < this.cols; c++) { const v = this.ch[r * this.cols + c]; s += v ? String.fromCharCode(v) : ' '; }
      lines.push(s.replace(/\s+$/, ''));
    }
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    while (lines.length && !lines[0]) lines.shift();
    return lines.join('\n');
  }
}

const rampCodes = KINDS.map((k) => Array.from(k.ramp).map((c) => c.charCodeAt(0)));
const C = (s) => s.charCodeAt(0);

// timing ---------------------------------------------------------------
export function timeline(scene) {
  let t = 0;
  const starts = [];
  for (const s of scene.stages) {
    starts.push(t);
    if (!s.skip) t += s.dur;
  }
  return { starts, end: t };
}
export function stageAt(scene, tl, T) {
  let cur = 0;
  for (let i = 0; i < scene.stages.length; i++) {
    if (scene.stages[i].skip) continue;
    if (T >= tl.starts[i]) cur = i;
  }
  return cur;
}

// one frame into the grid -----------------------------------------------
// view: { T (seconds on the build clock), clock (wall seconds, for
// motion), yaw, pitch, cw, ch (cell size in px) }
export function drawFrame(scene, tl, grid, view) {
  const { cols, rows } = grid;
  const { T, clock, yaw, pitch, cw, ch } = view;
  grid.clear();
  const W = cols * cw, H = rows * ch;
  const D = 6.2;
  const span = scene.height + 1.25;
  const f = Math.min((H * 0.9 * D) / span, (W * 0.92 * D) / 2.7);
  const cy0 = (scene.height - 0.95) / 2 + 0.05; // centre of the build vertically
  const cyw = Math.cos(yaw), syw = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const Hs = H * 0.47;

  drawSky(scene, tl, grid, view);

  const P = scene.cloud;
  const g = scene.genome;
  const wind = g.weather === 'wind' ? 1 : 0;
  let drawn = 0;
  for (let i = 0; i < P.n; i++) {
    const st = P.stage[i];
    const stage = scene.stages[st];
    if (stage.skip) continue;
    const born = tl.starts[st] + P.birth[i] * stage.dur * 0.82;
    if (T < born) continue;
    const age = T - born;
    let x = P.x[i], y = P.y[i], z = P.z[i];
    const anim = P.anim[i];
    const ph = P.phase[i];
    if (anim === ANIM.sway) {
      const amp = (0.006 + wind * 0.02) * Math.max(0, y) ;
      x += Math.sin(clock * 1.7 + ph + y * 2) * amp;
      z += Math.cos(clock * 1.3 + ph) * amp * 0.5;
    } else if (anim === ANIM.fall) {
      const fall = (ph + clock * 0.45) % 1; // 0..1
      const d = fall * 2.6;
      const out = 0.12 * Math.sqrt(d);
      x += P.nx[i] * out; z += P.nz[i] * out;
      y = -d;
    } else if (anim === ANIM.orbit) {
      const a = clock * z + ph;
      const rr = x, hh = y + Math.sin(clock * 0.8 + ph) * 0.08;
      x = Math.cos(a) * rr; z = Math.sin(a) * rr; y = hh;
    } else if (anim === ANIM.drift) {
      x += Math.sin(clock * 0.7 + ph) * 0.12;
      y += Math.sin(clock * 0.9 + ph * 1.7) * 0.08;
      z += Math.cos(clock * 0.6 + ph) * 0.12;
    } else if (anim === ANIM.flutter) {
      const a = clock * z + ph;
      const rr = x + Math.sin(clock * 2 + ph) * 0.1;
      x = Math.cos(a) * rr; z = Math.sin(a) * rr;
      y = y + Math.sin(clock * 3 + ph) * 0.06;
    }
    // world -> view
    y -= cy0;
    const vx = x * cyw - z * syw;
    let vz = x * syw + z * cyw;
    const vy = y * cp + vz * sp;
    vz = -y * sp + vz * cp + D;
    if (vz < 0.5) continue;
    const sx = W / 2 + (f * vx) / vz;
    const syy = Hs - (f * vy) / vz;
    const col = Math.floor(sx / cw), row = Math.floor(syy / ch);
    if (col < 0 || col >= cols || row < 0 || row >= rows) continue;
    const idx = row * cols + col;
    if (vz >= grid.z[idx]) continue;

    const kind = P.kind[i];
    // lighting
    let b;
    const nx0 = P.nx[i], ny0 = P.ny[i], nz0 = P.nz[i];
    if (anim === ANIM.fall || (nx0 === 0 && ny0 === 0 && nz0 === 0)) {
      b = 0.72;
    } else {
      const nvx = nx0 * cyw - nz0 * syw;
      let nvz = nx0 * syw + nz0 * cyw;
      const nvy = ny0 * cp + nvz * sp;
      nvz = -ny0 * sp + nvz * cp;
      if (KINDS[kind].cull && nvz > 0.35) continue; // faces away
      const d = nvx * LIGHT[0] + nvy * LIGHT[1] + nvz * LIGHT[2];
      b = 0.22 + 0.78 * Math.max(0, d);
    }
    // farther = dimmer
    b *= 1 - 0.28 * Math.min(1, Math.max(0, (vz - D + 0.6) / 1.8));
    let code, k;
    if (age < 0.32 && anim !== ANIM.fall) {
      code = age < 0.14 ? 42 /* * */ : 43 /* + */;
      k = key(FLASH, age < 0.14 ? 4 : 3);
    } else {
      const ramp = rampCodes[kind];
      if (kind === 8) code = ramp[Math.floor(clock * 4 + ph) & 1]; // bird flap
      else if (kind === 9) { // firefly blink
        const on = Math.sin(clock * 2.3 + ph * 3) > 0.1;
        code = ramp[on ? 1 : 0]; b = on ? 1 : 0.4;
      } else if (kind === 10) code = ramp[Math.floor(clock * 6 + ph) & 1];
      else code = ramp[Math.min(ramp.length - 1, Math.floor(b * ramp.length))];
      const lev = b < 0.3 ? 0 : b < 0.48 ? 1 : b < 0.66 ? 2 : b < 0.84 ? 3 : 4;
      k = key(P.col[i], lev);
    }
    grid.z[idx] = vz; grid.ch[idx] = code; grid.key[idx] = k;
    drawn++;
  }

  drawWeatherFront(scene, tl, grid, view);
  drawName(scene, tl, grid, view);
  return drawn;
}

function skyVisible(scene, tl, T) { return T - tl.starts[0]; }

function drawSky(scene, tl, grid, view) {
  const { cols, rows } = grid;
  const { T, clock } = view;
  const t = skyVisible(scene, tl, T);
  if (t < 0) return;
  const sky = scene.sky;
  const dur = scene.stages[0].dur * 0.8;
  const far = 1e6;
  // stars and specks
  for (let i = 0; i < sky.stars.length; i++) {
    const s = sky.stars[i];
    if (t < s.b * dur) continue;
    const c = Math.floor(s.u * cols), r = Math.floor(s.v * rows);
    const tw = Math.sin(clock * 1.5 + s.ph);
    const ch = tw > 0.85 && s.ch === '+' ? '*' : s.ch;
    grid.put(r * cols + c, C(ch), key(s.col, tw > 0.2 ? 3 : 1), far);
  }
  // sun or moon, built from rings of glyphs
  const bt = Math.min(1, t / (dur * 0.9));
  const [bu, bv] = sky.bodyPos;
  const ccol = bu * cols, crow = bv * rows;
  const R = Math.max(2.5, rows * 0.07) * bt;
  const aspect = 2.1; // cells are taller than wide
  if (sky.body === 'moon') {
    for (let r = Math.floor(crow - R - 1); r <= crow + R + 1; r++) {
      for (let c = Math.floor(ccol - R * aspect - 1); c <= ccol + R * aspect + 1; c++) {
        if (r < 0 || r >= rows || c < 0 || c >= cols) continue;
        const dx = (c - ccol) / aspect, dy = r - crow;
        const d1 = Math.hypot(dx, dy);
        const d2 = Math.hypot(dx - R * 0.45, dy - R * 0.2);
        if (d1 <= R && d2 > R * 0.85) grid.put(r * cols + c, C(d1 > R - 0.9 ? '(' : '@'), key(CREAM, d1 > R - 0.9 ? 3 : 4), far - 1);
      }
    }
  } else {
    const dusk = sky.time === 'dusk';
    const col = dusk ? ORANGE : YELLOW;
    for (let r = Math.floor(crow - R * 1.8); r <= crow + R * 1.8; r++) {
      for (let c = Math.floor(ccol - R * aspect * 1.8); c <= ccol + R * aspect * 1.8; c++) {
        if (r < 0 || r >= rows || c < 0 || c >= cols) continue;
        const dx = (c - ccol) / aspect, dy = r - crow;
        const d = Math.hypot(dx, dy);
        if (d <= R) {
          grid.put(r * cols + c, C(d > R - 0.8 ? 'O' : '@'), key(col, 4), far - 1);
        } else if (d < R * 1.75) {
          // rays turn slowly
          const a = Math.atan2(dy, dx) + clock * 0.25;
          const ray = Math.abs(Math.sin(a * 6));
          if (ray > 0.93 && bt >= 1) {
            const ang = ((Math.atan2(dy, dx) % Math.PI) + Math.PI) % Math.PI;
            const glyph = ang < 0.39 || ang > 2.75 ? '-' : ang < 1.18 ? '\\' : ang < 1.96 ? '|' : '/';
            grid.put(r * cols + c, C(glyph), key(col, 2), far - 1);
          }
        }
      }
    }
    if (dusk) {
      // a low band of dusk light behind the island
      const br = Math.floor(rows * 0.62);
      for (let c = 0; c < cols; c++) {
        if ((c * 7 + Math.floor(clock * 2)) % 11 < 4 && t > dur * 0.5) grid.put(br * cols + c, C('_'), key(RED, 1), far);
      }
    }
  }
  // rain or wind behind everything
  for (const d of sky.drops) {
    if (t < d.b * dur) continue;
    const c = Math.floor(((d.u + (sky.weather === 'wind' ? clock * d.sp * 0.4 : clock * 0.05)) % 1) * cols);
    const r = Math.floor(((d.v + (sky.weather === 'rain' ? clock * d.sp : Math.sin(clock + d.u * 9) * 0.01)) % 1) * rows);
    if (sky.weather === 'rain') grid.put(r * cols + c, C('/'), key(BLUE, 2), far - 2);
    else grid.put(r * cols + c, C(d.b > 0.5 ? '~' : '-'), key(CREAM, 1), far - 2);
  }
}

function drawWeatherFront(scene, tl, grid, view) {
  const sky = scene.sky;
  if (sky.weather !== 'rain') return;
  const { cols, rows } = grid;
  const { T, clock } = view;
  const t = T - tl.starts[0];
  if (t < 0) return;
  // a few drops pass in front of the island
  for (let i = 0; i < sky.drops.length; i += 4) {
    const d = sky.drops[i];
    const c = Math.floor(((d.u * 1.37 + 0.3) % 1) * cols);
    const r = Math.floor(((d.v + clock * d.sp * 1.2) % 1) * rows);
    const idx = r * cols + c;
    grid.z[idx] = -0.5; grid.ch[idx] = C('/'); grid.key[idx] = key(BLUE, 3);
  }
}

export function spaced(s) { return s.toUpperCase().split('').join(' '); }

function drawName(scene, tl, grid, view) {
  const idx = scene.stages.findIndex((s) => s.key === 'name');
  const t = view.T - tl.starts[idx];
  if (t < 0) return;
  const { cols, rows } = grid;
  const name = scene.genome.name;
  let big = spaced(name);
  if (big.length > cols - 4) big = name.toUpperCase();
  const shown = Math.min(big.length, Math.floor(t * 18));
  const row = rows - 4;
  const col0 = Math.floor((cols - big.length) / 2);
  const cyc = [YELLOW, ORANGE, RED, LETTUCE, CREAM];
  const sentW = Math.min(cols - 4, scene.genome.text.length + 2);
  const boxW = Math.max(big.length, sentW) + 4;
  grid.wipe(Math.floor((cols - boxW) / 2), row - 1, boxW, 4);
  for (let j = 0; j < shown; j++) {
    const ch = big[j];
    if (ch === ' ') continue;
    const fresh = shown - j < 3 && shown < big.length;
    const c = fresh ? FLASH : cyc[Math.floor(j / 2 + view.clock * 1.2) % cyc.length];
    grid.text(col0 + j, row, ch, key(c, 4));
  }
  // the sentence that grew it, smaller and quiet
  if (t > big.length / 18 + 0.3) {
    let s = '"' + scene.genome.text + '"';
    if (s.length > cols - 4) s = s.slice(0, cols - 7) + '..."';
    const n = Math.min(s.length, Math.floor((t - big.length / 18 - 0.3) * 40));
    grid.text(Math.floor((cols - s.length) / 2), row + 2, s.slice(0, n), key(CREAM, 2));
  }
}

// paint the grid to a 2D canvas, one fillStyle per colour bucket
export function paint(ctx, grid, cw, ch, font) {
  const { cols, rows } = grid;
  const n = cols * rows;
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, cols * cw, rows * ch);
  ctx.font = font;
  ctx.textBaseline = 'top';
  const bucket = grid.bucket;
  bucket.fill(0);
  for (let i = 0; i < n; i++) if (grid.ch[i]) bucket[grid.key[i] + 1]++;
  for (let k = 1; k <= KEYS; k++) bucket[k] += bucket[k - 1];
  const pos = bucket.slice();
  for (let i = 0; i < n; i++) if (grid.ch[i]) grid.order[pos[grid.key[i]]++] = i;
  for (let k = 0; k < KEYS; k++) {
    const a = bucket[k], b = bucket[k + 1];
    if (a === b) continue;
    ctx.fillStyle = STYLE_TABLE[k];
    for (let j = a; j < b; j++) {
      const i = grid.order[j];
      const r = (i / cols) | 0, c = i - r * cols;
      ctx.fillText(String.fromCharCode(grid.ch[i]), c * cw, r * ch);
    }
  }
}
