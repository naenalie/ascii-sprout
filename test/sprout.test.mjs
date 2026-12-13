import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSentence, tokenize } from '../js/reader.js';
import { buildScene } from '../js/grow.js';
import { Grid, drawFrame, timeline, stageAt } from '../js/render.js';

test('same sentence, same garden', () => {
  const a = buildScene(readSentence('hujan pagi di jendela kamar'));
  const b = buildScene(readSentence('  Hujan pagi di jendela kamar '));
  assert.equal(a.genome.seed, b.genome.seed);
  assert.equal(a.cloud.n, b.cloud.n);
  assert.deepEqual(Array.from(a.cloud.x.slice(0, 50)), Array.from(b.cloud.x.slice(0, 50)));
});

test('different sentences grow different gardens', () => {
  const a = readSentence('aku rindu laut');
  const b = readSentence('aku rindu gunung');
  assert.notEqual(a.seed, b.seed);
});

test('reader picks up Indonesian and English words', () => {
  const g = readSentence('hujan malam, kupu-kupu dan bunga mawar');
  const cats = g.hits.map((h) => h.cat);
  assert.ok(cats.includes('rain'));
  assert.ok(cats.includes('night'));
  assert.ok(cats.includes('butterfly'));
  assert.ok(cats.includes('flower'));
  assert.equal(g.weather, 'rain');
  assert.equal(g.time, 'night');
  assert.equal(g.visitors, 'butterflies');
  const e = readSentence('a sad tree by the river');
  assert.ok(e.droop > 0.3);
  assert.ok(e.water);
});

test('longest stem wins: sunyi is not sun', () => {
  const g = readSentence('sunyi');
  assert.equal(g.hits[0].cat, 'sad');
  assert.deepEqual(tokenize('Hé, café!'), ['hé', 'café']);
});

test('empty and odd input still grows', () => {
  for (const t of ['', '!!!', '🌱🌱', 'a'.repeat(500)]) {
    const sc = buildScene(readSentence(t));
    assert.ok(sc.cloud.n > 5000, t);
    assert.ok(sc.genome.name.length > 3);
  }
});

test('stages appear in order and the build ends', () => {
  const sc = buildScene(readSentence('panen mangga di siang yang panas!'));
  const tl = timeline(sc);
  assert.ok(tl.end > 15 && tl.end < 30);
  assert.equal(stageAt(sc, tl, 0), 0);
  assert.equal(sc.stages[stageAt(sc, tl, tl.end + 1)].key, 'name');
  const grid = new Grid(90, 50);
  const view = (T) => ({ T, clock: T, yaw: 0.4, pitch: 0.34, cw: 8, ch: 14 });
  const early = drawFrame(sc, tl, grid, view(tl.starts[1] + 0.5));
  const late = drawFrame(sc, tl, grid, view(tl.end));
  assert.ok(late > early * 1.5, `${early} -> ${late}`);
  const txt = grid.toText();
  assert.ok(txt.includes(sc.genome.name.toUpperCase().split('').join(' ').slice(0, 5)));
});

test('a full frame stays fast', () => {
  const sc = buildScene(readSentence('malam ini bintang terang sekali!'));
  const tl = timeline(sc);
  const grid = new Grid(120, 64);
  const t0 = performance.now();
  for (let i = 0; i < 10; i++) drawFrame(sc, tl, grid, { T: 99, clock: i, yaw: i * 0.1, pitch: 0.34, cw: 8, ch: 14 });
  const ms = (performance.now() - t0) / 10;
  assert.ok(ms < 60, `frame took ${ms.toFixed(1)} ms`);
});
