// What your chord hand means.
//
// `up` says which fingers are extended, e.g. { thumb:false, index:true, ... }
// Return a chord name from CHORDS (in app.js), or null to keep things as they are.
export function chooseChord(up) {
  const n = [up.index, up.middle, up.ring, up.pinky].filter(Boolean).length;
  if (up.index && up.pinky && !up.middle && !up.ring) return up.thumb ? 'B5' : 'D5'; // horns
  if (n === 4) return 'C5';                        // thumb doesn't matter
  if (n === 3) return 'A5';
  if (n === 2) return 'G5';
  if (n === 1 && up.index) return 'E5';
  return null;
}

// Legend shown on screen. Keep it in step with chooseChord.
export const LEGEND = [
  ['☝️ index', 'E5'], ['✌️ two fingers', 'G5'], ['three fingers', 'A5'],
  ['four or five fingers', 'C5'], ['🤘 horns', 'D5'], ['🤘 + thumb', 'B5'],
];
