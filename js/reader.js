// Reads a sentence (Indonesian or English) and turns it into the
// "genome" of a floating island. No model, no server: a small
// hand-written lexicon plus the hash of the text. Every word that
// changed something is reported back so the page can show its work.

import { hashString, makeRng } from './rng.js?v=10';

// category -> stems. A word matches a stem if it contains it
// (stems of 4+ letters) or starts with it (shorter stems).
// The longest matching stem wins, so "sunyi" beats "sun".
export const LEXICON = {
  joy: ['senang', 'bahagia', 'gembira', 'ceria', 'happy', 'joy', 'glad', 'yay', 'seru', 'asik', 'asyik', 'lucu', 'tawa', 'ketawa', 'smile', 'senyum', 'fun', 'party', 'pesta', 'menang', 'win'],
  love: ['cinta', 'sayang', 'rindu', 'love', 'kangen', 'peluk', 'kasih', 'hug', 'heart', 'hati', 'miss'],
  sad: ['sedih', 'galau', 'nangis', 'tangis', 'sad', 'cry', 'lelah', 'capek', 'cape', 'sepi', 'sunyi', 'lonely', 'hilang', 'lost', 'tired', 'pergi', 'patah', 'luka', 'hurt'],
  angry: ['marah', 'kesal', 'benci', 'angry', 'mad', 'emosi', 'sebel', 'kesel', 'hate', 'rage', 'api', 'fire', 'bakar'],
  calm: ['tenang', 'damai', 'santai', 'calm', 'peace', 'pelan', 'diam', 'teduh', 'sejuk', 'quiet', 'slow', 'rest', 'istirahat', 'napas', 'breathe'],
  rain: ['hujan', 'gerimis', 'rain', 'badai', 'storm', 'basah', 'mendung', 'cloud', 'awan', 'petir', 'thunder'],
  wind: ['angin', 'wind', 'terbang', 'fly', 'bebas', 'free', 'breeze', 'sepoi'],
  night: ['malam', 'bulan', 'bintang', 'night', 'moon', 'star', 'gelap', 'tidur', 'mimpi', 'dream', 'dark', 'sleep', 'midnight'],
  day: ['pagi', 'siang', 'matahari', 'sunny', 'sunshine', 'sunrise', 'morning', 'cerah', 'panas', 'hari', 'day'],
  dusk: ['senja', 'sore', 'sunset', 'dusk', 'jingga', 'petang', 'evening'],
  water: ['laut', 'pantai', 'sungai', 'air', 'sea', 'ocean', 'river', 'ombak', 'danau', 'lake', 'terjun', 'waterfall', 'wave', 'mandi', 'renang', 'swim'],
  flower: ['bunga', 'mekar', 'kembang', 'flower', 'bloom', 'mawar', 'rose', 'melati', 'anggrek', 'tulip', 'sakura', 'petal', 'kelopak'],
  fruit: ['buah', 'mangga', 'apel', 'jeruk', 'fruit', 'apple', 'mango', 'manis', 'sweet', 'panen', 'harvest', 'cherry', 'ceri', 'pisang', 'durian', 'rambutan'],
  bird: ['burung', 'bird', 'kicau', 'sayap', 'wing', 'merpati', 'elang', 'nyanyi', 'sing', 'lagu', 'song'],
  butterfly: ['kupu', 'butterfly', 'tari', 'dance', 'menari'],
  firefly: ['kunang', 'firefly', 'cahaya', 'light', 'lampu', 'lilin', 'glow', 'nyala'],
  tall: ['tinggi', 'besar', 'tumbuh', 'grow', 'tall', 'big', 'raksasa', 'huge', 'langit', 'sky', 'naik', 'rise', 'kuat', 'strong'],
  small: ['kecil', 'mungil', 'tiny', 'small', 'little', 'sedikit', 'pendek', 'short'],
  old: ['tua', 'lama', 'old', 'kakek', 'nenek', 'dulu', 'kenang', 'memory', 'ancient', 'abadi', 'forever'],
};

// What each category does, in words the page shows next to the word.
export const EFFECT_LABEL = {
  joy: 'lebih banyak bunga, dahan menjulang',
  love: 'bunga merah muda',
  sad: 'dahan menjuntai',
  angry: 'dahan tajam dan berpilin',
  calm: 'tajuk bulat dan rapi',
  rain: 'hujan turun',
  wind: 'angin memiringkan pohon',
  night: 'langit malam dan bulan',
  day: 'matahari muncul',
  dusk: 'warna senja',
  water: 'air terjun dari batu',
  flower: 'bunga',
  fruit: 'buah',
  bird: 'burung berputar',
  butterfly: 'kupu-kupu',
  firefly: 'kunang-kunang',
  tall: 'pohon lebih tinggi',
  small: 'pohon lebih kecil',
  old: 'batang tua yang tebal',
};

const STEMS = [];
for (const [cat, list] of Object.entries(LEXICON)) {
  for (const stem of list) STEMS.push({ stem, cat });
}
STEMS.sort((a, b) => b.stem.length - a.stem.length);

export function tokenize(text) {
  return (text.toLowerCase().match(/[\p{L}]+/gu) || []);
}

function matchWord(word) {
  for (const { stem, cat } of STEMS) {
    if (stem.length >= 4 ? word.includes(stem) : word.startsWith(stem)) {
      // short stems must not swallow a longer unrelated word
      if (stem.length < 4 && word.length > stem.length + 3) continue;
      return { stem, cat };
    }
  }
  return null;
}

const GENUS_END = ['ia', 'ella', 'ara', 'opsis', 'anthus', 'ina', 'alis'];
const SPECIES = {
  joy: 'gaudens', love: 'amans', sad: 'lacrimosa', angry: 'furens', calm: 'tranquilla',
  rain: 'pluvialis', wind: 'ventosa', night: 'noctiflora', day: 'solaris', dusk: 'vesperina',
  water: 'fluvialis', flower: 'floribunda', fruit: 'fructuosa', bird: 'avium',
  butterfly: 'papilionis', firefly: 'lucens', tall: 'gigantea', small: 'minima', old: 'antiqua',
};

function genusFrom(words, rng) {
  const w = words.slice().sort((a, b) => b.length - a.length)[0] || 'nihil';
  // keep consonant+vowel chunks, take the first two syllables
  const syl = w.match(/[^aeiou]*[aeiou]+/g) || [w];
  let g = syl.slice(0, 2).join('');
  if (g.length < 3) g = w.slice(0, 4);
  g = g.replace(/[aeiou]+$/, '');
  g = g + rng.pick(GENUS_END);
  return g.charAt(0).toUpperCase() + g.slice(1);
}

export function readSentence(raw) {
  const text = (raw || '').trim().slice(0, 240);
  const norm = text.toLowerCase().replace(/\s+/g, ' ');
  const seed = hashString(norm || 'sprout');
  const rng = makeRng(seed);
  const words = tokenize(text);

  const counts = {};
  const hits = [];
  for (const w of words) {
    const m = matchWord(w);
    if (!m) continue;
    counts[m.cat] = (counts[m.cat] || 0) + 1;
    if (!hits.some((h) => h.word === w)) hits.push({ word: w, cat: m.cat, effect: EFFECT_LABEL[m.cat] });
  }
  const c = (k) => counts[k] || 0;
  const bangs = (text.match(/!/g) || []).length;
  const asks = (text.match(/\?/g) || []).length;

  // time of day: strongest wins, otherwise the hash decides
  const times = [['night', c('night')], ['day', c('day')], ['dusk', c('dusk')]].sort((a, b) => b[1] - a[1]);
  const time = times[0][1] > 0 ? times[0][0] : rng.pick(['day', 'night', 'dusk', 'day']);

  // mood
  const moods = ['joy', 'love', 'sad', 'angry', 'calm'].map((k) => [k, c(k)]).sort((a, b) => b[1] - a[1]);
  const mood = moods[0][1] > 0 ? moods[0][0] : rng.pick(['joy', 'calm', 'calm', 'love']);

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const g = {
    text,
    seed,
    words: words.length,
    mood,
    time,
    hits,
    height: clamp(1 + 0.18 * c('tall') - 0.2 * c('small') + rng.range(-0.08, 0.1), 0.7, 1.4),
    spread: clamp(34 + 8 * c('angry') + 6 * asks - 4 * c('calm') + rng.range(-6, 8), 24, 56),
    iterations: clamp(5 + (words.length > 6 ? 1 : 0) + (bangs > 0 ? 1 : 0), 5, 6),
    droop: clamp(0.04 + 0.32 * c('sad') + 0.1 * c('rain') - 0.1 * c('joy'), 0, 0.85),
    lean: clamp(0.22 * c('wind'), 0, 0.5),
    twist: clamp(0.15 + 0.35 * c('angry') + 0.2 * asks, 0, 1),
    trunk: clamp(1 + 0.45 * c('old') + rng.range(-0.1, 0.15), 0.8, 2),
    leafDensity: clamp(0.8 + 0.05 * words.length + 0.2 * c('calm') - 0.15 * c('sad') + rng.range(-0.1, 0.15), 0.55, 1.5),
    blooms: clamp(0.15 * (mood === 'joy' || mood === 'love' ? 1 : 0) + 0.35 * c('flower') + 0.15 * c('love') + 0.1 * c('joy') + rng.range(0, 0.12), 0, 1),
    fruit: clamp(0.4 * c('fruit') + (rng.chance(0.3) ? 0.12 : 0), 0, 1),
    weather: c('rain') ? 'rain' : c('wind') ? 'wind' : 'clear',
    water: c('water') > 0,
    visitors: c('firefly') ? 'fireflies'
      : c('butterfly') ? 'butterflies'
      : c('bird') ? 'birds'
      : time === 'night' ? 'fireflies'
      : rng.pick(['birds', 'butterflies', 'birds']),
    rule: rng.int(0, 2),
  };
  g.bloomPalette = mood === 'love' ? ['red', 'orange', 'cream']
    : mood === 'angry' ? ['red', 'orange']
    : mood === 'sad' ? ['cream', 'blue']
    : time === 'dusk' ? ['orange', 'yellow', 'red']
    : ['yellow', 'red', 'cream', 'orange'];
  const topCat = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  g.name = genusFrom(words, rng) + ' ' + (topCat ? SPECIES[topCat[0]] : rng.pick(Object.values(SPECIES)));
  g.seedHex = seed.toString(16).padStart(8, '0');
  return g;
}

export const SAMPLE_SENTENCES = [
  'hujan pagi di jendela kamar',
  'aku rindu laut dan burung camar',
  'senja jingga, kopi manis, hati tenang',
  'malam ini bintang terang sekali!',
  'pohon kecil yang ingin menyentuh langit',
  'kupu-kupu menari di kebun nenek',
  'capek tapi tetap tumbuh',
  'angin sore membawa bunga mawar',
  'kunang-kunang di malam yang sunyi',
  'panen mangga di siang yang panas!',
  'old tree, quiet river, slow afternoon',
  'semoga semester depan lebih tenang',
];
