// Auto-player songs: one chord per bar, eight slots per bar.
// Patterns: X power strum, m muted chug, D down, U up, - let ring,
// a digit picks that one string of the chord (0 = lowest).
// Wonderwall, one entry per two beats: intro, verse, pre-chorus, chorus.
const WONDERWALL = [
  'Em G D A7sus4 '.repeat(2),
  'Em G D A7sus4 '.repeat(3) + 'C D A7sus4 A7sus4',
  'C D Em Em C D Em Em C D G D Em D A7sus4 A7sus4',
  'C Em G G Em C Em G Em C Em G Em C Em Em',
].join(' ').replace(/ +/g, ' ');

export const SONGS = {
  punk: { label: 'Punk original', chart: 'E5 E5 G5 A5 E5 E5 C5 D5', bpm: 170,
          tone: 'punk', pattern: 'XmmXmmXm', power: true },
  crush: { label: 'Instant Crush', chart: 'B♭m A♭ G♭ Fm E♭m B♭m A♭ Fm7', bpm: 110,
           tone: 'crunch', pattern: '02345432' },
  // Chart and shapes are written relative to the capo, as a guitarist reads them.
  wonderwall: { label: 'Wonderwall', chart: WONDERWALL, bpm: 174, times: 1,
    tone: 'clean', pattern: 'D-D-DUDU', capo: 2, shapes: {
      // the top two strings stay put through every change
      Em: [0,2,2,0,3,3], G: [3,2,0,0,3,3], D: [null,null,0,2,3,3], A7sus4: [null,0,2,0,3,3],
      C: [null,3,2,0,3,3],
    } },
};

const ROOTS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// movable shapes with the root on the low E or the A string
const E_SHAPE = { '': [0,2,2,1,0,0], m: [0,2,2,0,0,0], 7: [0,2,0,1,0,0], m7: [0,2,0,0,0,0],
                  sus4: [0,2,2,2,0,0], '7sus4': [0,2,0,2,0,0], 5: [0,2,2,null,null,null] };
const A_SHAPE = { '': [null,0,2,2,2,0], m: [null,0,2,2,1,0], 7: [null,0,2,0,2,0], m7: [null,0,2,0,1,0],
                  sus4: [null,0,2,2,3,0], '7sus4': [null,0,2,0,3,0], 5: [null,0,2,2,null,null] };

// "B♭m7" -> { name, frets }. Frets count from the nut, capo included.
export function chordShape(word, song = {}) {
  const m = /^([A-G])([#b♯♭]?)([^/]*)/.exec(word);
  if (!m) return null;
  const capo = song.capo || 0;
  const raise = frets => frets.map(f => f === null ? null : f + capo);
  if (song.shapes?.[word]) return { name: word, frets: raise(song.shapes[word]) };
  const root = (ROOTS[m[1]] + (!m[2] ? 0 : '#♯'.includes(m[2]) ? 1 : 11)) % 12;
  const quality = song.power ? '5'
    : /^(7sus4|sus4|m7|7|5)/.exec(m[3])?.[1] ?? (/^m(?!aj)/.test(m[3]) ? 'm' : '');
  const e = (root + 8) % 12, a = (root + 3) % 12;
  const [shape, at] = e <= 4 ? [E_SHAPE, e] : [A_SHAPE, a];
  const name = song.power ? m[1] + m[2] + '5' : word;
  return { name, frets: raise(shape[quality].map(f => f === null ? null : f + at)) };
}

// Which strings a pattern slot sounds, in the order the pick meets them.
export function slotStrings(slot, frets) {
  const all = [0,1,2,3,4,5].filter(i => frets[i] !== null);
  if (slot === 'X' || slot === 'D') return all;
  if (slot === 'U') return all.slice(-4).reverse();
  if (slot === 'm') return all.slice(0, 3);
  if (/\d/.test(slot)) return [all[slot % all.length]];
  return [];
}
