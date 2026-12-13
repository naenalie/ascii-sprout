import { readSentence, SAMPLE_SENTENCES } from './reader.js?v=10';
import { buildScene, RULESETS } from './grow.js?v=10';
import { Grid, drawFrame, paint, timeline, stageAt } from './render.js?v=10';

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const ctx = canvas.getContext('2d', { alpha: false });
const screenEl = $('screen');

const state = {
  scene: null, tl: null, grid: null,
  T: 0, clock: 0, paused: false,
  yaw: 0.5, dragYaw: 0, pitch: 0.34,
  cw: 8, ch: 14, font: '', dpr: 1,
  stage: -1, recording: null, last: 0,
};

// ---------- sizing ----------
function layout() {
  const w = screenEl.clientWidth;
  const narrow = w < 560;
  const fs = Math.max(9, Math.min(14, Math.round(w / (narrow ? 58 : 92))));
  state.font = `${fs}px "Space Mono", ui-monospace, monospace`;
  ctx.font = state.font;
  const cw = ctx.measureText('M').width;
  const ch = Math.round(fs * 1.18);
  const cols = Math.floor(w / cw);
  const rows = Math.floor((w * (narrow ? 1.25 : 0.66)) / ch);
  state.cw = cw; state.ch = ch;
  state.grid = new Grid(cols, rows);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  state.dpr = dpr;
  canvas.width = Math.round(cols * cw * dpr);
  canvas.height = Math.round(rows * ch * dpr);
  canvas.style.width = cols * cw + 'px';
  canvas.style.height = rows * ch + 'px';
  screenEl.style.height = rows * ch + 'px';
}

// ---------- growing ----------
function grow(text, { push = true } = {}) {
  const g = readSentence(text);
  state.scene = buildScene(g);
  state.tl = timeline(state.scene);
  state.T = 0;
  state.stage = -1;
  state.dragYaw = 0;
  state.yaw = ((g.seed % 628) / 100);
  if (state.paused) togglePause();
  renderChain();
  renderReadings(g);
  renderGenome(state.scene);
  if (push) {
    const h = '#' + encodeURIComponent(g.text);
    if (location.hash !== h) history.replaceState(null, '', h);
  }
}

function renderChain() {
  const chain = $('stageChain');
  chain.innerHTML = '';
  state.scene.stages.forEach((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'badge' + (s.skip ? ' skip' : '');
    b.setAttribute('role', 'tab');
    b.dataset.i = i;
    b.title = s.skip ? `${s.title.toLowerCase()} · tidak ada di kebun ini` : `lompat ke ${s.title.toLowerCase()}`;
    b.disabled = s.skip;
    b.innerHTML = `<span class="badge-ring"><svg aria-hidden="true"><use href="#s-${s.key}"/></svg>${String(i + 1).padStart(2, '0')}</span><span class="badge-name">${s.title.toLowerCase()}</span>`;
    b.addEventListener('click', () => { state.T = state.tl.starts[i] + 0.01; state.stage = -1; });
    chain.appendChild(b);
  });
}

function updateStageUI(cur) {
  const sc = state.scene;
  const live = sc.stages.filter((s) => !s.skip);
  const pos = live.indexOf(sc.stages[cur]) + 1;
  $('pouchCount').textContent = `${pos}/${live.length}`;
  [...$('stageChain').children].forEach((b, i) => {
    b.classList.toggle('now', i === cur);
    b.classList.toggle('done', i < cur && !sc.stages[i].skip);
    b.setAttribute('aria-selected', i === cur ? 'true' : 'false');
  });
  const s = sc.stages[cur];
  $('captionTitle').textContent = s.title.toLowerCase();
  $('captionText').textContent = s.caption;
  $('caption').classList.toggle('flip', cur % 2 === 1);
}

const ID = {
  day: 'siang', night: 'malam', dusk: 'senja', rain: 'hujan', wind: 'berangin',
  joy: 'gembira', love: 'cinta', sad: 'sedih', angry: 'marah', calm: 'tenang',
  whorl: 'pusaran', leader: 'menjulang', bush: 'semak',
};
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function renderReadings(g) {
  const ul = $('readings');
  if (!g.hits.length) {
    ul.innerHTML = `<li class="none">Kali ini tidak ada kata kebun, jadi benihnya memilih langit, suasana dan tamunya sendiri.</li>`;
    return;
  }
  ul.innerHTML = g.hits.slice(0, 8).map((h) => `<li class="cat-${h.cat}"><span class="w">${esc(h.word)}</span><span class="e">${esc(h.effect)}</span></li>`).join('');
}

function renderGenome(sc) {
  const g = sc.genome;
  const rows = [
    ['nama', `<dd class="name">${esc(g.name)}</dd>`],
    ['benih', `<dd>${g.seedHex}</dd>`],
    ['langit', `<dd>${ID[g.time]}${g.weather !== 'clear' ? ', ' + ID[g.weather] : ''}</dd>`],
    ['suasana', `<dd>${ID[g.mood]}</dd>`],
    ['bentuk', `<dd>${ID[sc.lsys.ruleset.name] || sc.lsys.ruleset.name}, cabang ${Math.round(g.spread)}°</dd>`],
    ['tunas', `<dd>${sc.lsys.tips}</dd>`],
  ];
  $('genome').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt>${v}`).join('');
  $('lsIter').textContent = sc.genome.iterations;
  const stamp = document.getElementById('stampText');
  if (stamp) stamp.textContent = `${g.name.toUpperCase()} · BENIH ${g.seedHex} · `;
  $('lsRule').textContent = `X → ${sc.lsys.ruleset.main}`;
  $('lsSteps').innerHTML = sc.lsys.steps.map((s) => `<li>${esc(s)}</li>`).join('');
}

// ---------- loop ----------
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - (state.last || now)) / 1000);
  if (now - state.last < 30 && !state.recording) return; // ~30 fps is plenty for letters
  state.last = now;
  if (!state.paused) {
    state.T += dt;
    state.clock += dt;
  }
  const sc = state.scene;
  if (!sc) return;
  const yaw = state.yaw + state.clock * 0.3 + state.dragYaw;
  const drawn = drawFrame(sc, state.tl, state.grid, { T: state.T, clock: state.clock, yaw, pitch: state.pitch, cw: state.cw, ch: state.ch });
  ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  paint(ctx, state.grid, state.cw, state.ch, state.font);
  const cur = stageAt(sc, state.tl, state.T);
  if (cur !== state.stage) { state.stage = cur; updateStageUI(cur); }
  const deg = (((yaw * 180) / Math.PI) % 360 + 360) % 360;
  $('hud').textContent = `putaran ${deg.toFixed(1)}°   huruf ${drawn.toLocaleString('id')}   benih ${sc.genome.seedHex}`;
  if (state.recording && state.T > state.tl.end + 1.6) stopRecording();
}

// ---------- controls ----------
function togglePause() {
  state.paused = !state.paused;
  const b = $('pauseBtn');
  b.setAttribute('aria-pressed', String(state.paused));
  b.querySelector('use').setAttribute('href', state.paused ? '#i-play' : '#i-pause');
  b.querySelector('.cut-in > span').textContent = state.paused ? 'Putar' : 'Jeda';
}

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.textContent = ''; }, 3200);
}

function fileBase() {
  return 'sprout-' + state.scene.genome.name.toLowerCase().replace(/[^a-z]+/g, '-');
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

$('growBtn').addEventListener('click', () => {
  const v = $('seedText').value.trim();
  if (!v) { $('seedText').value = $('seedText').placeholder; }
  grow($('seedText').value);
});
$('seedText').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('growBtn').click(); }
});
let lastSample = -1;
$('randomBtn').addEventListener('click', () => {
  let i;
  do { i = Math.floor(Math.random() * SAMPLE_SENTENCES.length); } while (i === lastSample);
  lastSample = i;
  $('seedText').value = SAMPLE_SENTENCES[i];
  grow(SAMPLE_SENTENCES[i]);
});
$('pauseBtn').addEventListener('click', togglePause);
$('replayBtn').addEventListener('click', () => { state.T = 0; state.stage = -1; if (state.paused) togglePause(); });
$('pngBtn').addEventListener('click', () => {
  canvas.toBlob((b) => { if (b) { download(b, fileBase() + '.png'); toast('Gambar tersimpan'); } }, 'image/png');
});
$('txtBtn').addEventListener('click', async () => {
  const txt = state.grid.toText() + '\n';
  try {
    await navigator.clipboard.writeText(txt);
    toast('Tersalin sebagai teks');
  } catch {
    download(new Blob([txt], { type: 'text/plain' }), fileBase() + '.txt');
    toast('Tersimpan sebagai file .txt');
  }
});
$('linkBtn').addEventListener('click', async () => {
  const url = location.href.split('#')[0] + '#' + encodeURIComponent(state.scene.genome.text);
  try { await navigator.clipboard.writeText(url); toast('Tautan tersalin, kebunnya akan tumbuh sama persis'); }
  catch { prompt('Salin tautan ini', url); }
});

function pickMime() {
  const opts = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  return opts.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
}
$('recBtn').addEventListener('click', () => {
  if (state.recording) { stopRecording(); return; }
  if (!window.MediaRecorder || !canvas.captureStream) { toast('Browser ini tidak bisa merekam video'); return; }
  const mime = pickMime();
  const stream = canvas.captureStream(30);
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 6e6 } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = () => {
    const type = rec.mimeType || mime || 'video/webm';
    download(new Blob(chunks, { type }), fileBase() + (type.includes('mp4') ? '.mp4' : '.webm'));
    toast('Video tersimpan');
  };
  state.T = 0; state.stage = -1;
  if (state.paused) togglePause();
  rec.start(500);
  state.recording = rec;
  $('recBtn').classList.add('busy');
  $('recBtn').querySelector('.cut-in > span').textContent = 'Berhenti';
  toast('Merekam seluruh pertumbuhan');
});
function stopRecording() {
  const rec = state.recording;
  state.recording = null;
  $('recBtn').classList.remove('busy');
  $('recBtn').querySelector('.cut-in > span').textContent = 'Rekam';
  if (rec && rec.state !== 'inactive') rec.stop();
}

// drag to turn
let drag = null;
canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, yaw: state.dragYaw, pitch: state.pitch }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  state.dragYaw = drag.yaw + (e.clientX - drag.x) * 0.01;
  state.pitch = Math.max(0.05, Math.min(0.7, drag.pitch + (e.clientY - drag.y) * 0.004));
});
const endDrag = () => { drag = null; };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('keydown', (e) => {
  if (e.key === ' ') { e.preventDefault(); togglePause(); }
  if (e.key === 'ArrowLeft') state.dragYaw -= 0.15;
  if (e.key === 'ArrowRight') state.dragYaw += 0.15;
});

window.addEventListener('hashchange', () => {
  const t = decodeURIComponent(location.hash.slice(1));
  if (t === 'how') return; // the page's own anchor, not a sentence
  if (t && (!state.scene || t !== state.scene.genome.text)) { $('seedText').value = t; grow(t, { push: false }); }
});

let resizeTimer;
new ResizeObserver(() => { clearTimeout(resizeTimer); resizeTimer = setTimeout(layout, 120); }).observe(screenEl);

// ---------- start ----------
(async function start() {
  try { await document.fonts.load('14px "Space Mono"'); } catch { /* fall back to system mono */ }
  layout();
  let first = '';
  try { first = decodeURIComponent(location.hash.slice(1)); } catch { first = ''; }
  if (first === 'how') first = '';
  if (!first) first = SAMPLE_SENTENCES[Math.floor(Math.random() * SAMPLE_SENTENCES.length)];
  $('seedText').value = first;
  grow(first);
  requestAnimationFrame(frame);
})();

export { state, RULESETS };
