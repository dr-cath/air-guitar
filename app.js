import { FilesetResolver, HandLandmarker } from './vendor/vision_bundle.mjs';
import { createAmp } from './audio.js';
import { chooseChord, LEGEND } from './gestures.js';
import { SONGS, chordShape, slotStrings } from './song.js';

const OPEN = [40, 45, 50, 55, 59, 64]; // MIDI: E2 A2 D3 G3 B3 E4
// Fret per string, low E first. null = not played.
// Roots and fifths only, spread up to the thin strings.
export const CHORDS = {
  E5: [0,2,2,4,0,0], G5: [3,5,5,7,3,3], A5: [null,0,2,2,5,5],
  B5: [null,2,4,4,7,7], C5: [null,3,5,5,8,8], D5: [null,5,7,7,10,10],
};
const NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const freq = midi => 440 * 2 ** ((midi - 69) / 12);

const $ = id => document.getElementById(id);
const canvas = $('stage'), g = canvas.getContext('2d'), video = $('video');
const state = { chord: 'E5', solo: false, lefty: false, fret: 0, bend: 0 };
let amp, ctx, landmarker, W = 0, H = 0;
const vib = Array(6).fill(-1e9), lastHit = Array(6).fill(-1e9);
const prevPts = new Map();

// All layout is in "right-handed" coordinates; lefty mode flips x.
const stringY = i => H * (0.44 + i * 0.062);          // low E on top, like a real guitar
const NECK = { x0: 0.06, x1: 0.50 }, STRUM = { x0: 0.52, x1: 0.94 };
const FRETS = 12;
const fretX = f => W * (NECK.x0 + (NECK.x1 - NECK.x0) * f / FRETS);
const flip = x => state.lefty ? W - x : x;

function resize() {
  const d = Math.min(devicePixelRatio || 1, 2);
  W = canvas.clientWidth; H = canvas.clientHeight;
  canvas.width = W * d; canvas.height = H * d;
  g.setTransform(d, 0, 0, d, 0, 0);
}
addEventListener('resize', resize);

function midiFor(i) {
  if (state.solo) return OPEN[i] + state.fret;
  const f = CHORDS[state.chord][i];
  return f === null ? null : OPEN[i] + f;
}

function pluck(i, velocity, delay = 0, muted = false) {
  const m = midiFor(i);
  if (m === null || !amp) return;
  vib[i] = performance.now() + delay * 1000;
  amp.send({ type: 'pluck', string: i, freq: freq(m + state.bend), velocity, delay, muted });
}

// A pick point moved from a to b (layout coords) in dt ms: sound every string it crossed.
export function sweep(a, b, dt) {
  if (song) return;
  const speed = Math.abs(b.y - a.y) / H / Math.max(dt, 1) * 1000; // screen-heights per second
  if (speed < 0.15) return;
  const now = performance.now();
  for (let i = 0; i < 6; i++) {
    const y = stringY(i);
    if ((a.y < y) === (b.y < y)) continue;
    const t = (y - a.y) / (b.y - a.y);
    const x = a.x + (b.x - a.x) * t;
    if (x < W * STRUM.x0 || x > W * STRUM.x1 || now - lastHit[i] < 70) continue;
    lastHit[i] = now;
    pluck(i, Math.min(1, 0.25 + speed * 0.4), t * Math.min(dt, 40) / 1000);
  }
}

function setChord(name) {
  if (!CHORDS[name]) return;
  if (name !== state.chord) {   // damp strings the new chord doesn't use
    CHORDS[name].forEach((f, i) => { if (f === null) amp?.send({ type: 'mute', string: i }); });
  }
  state.chord = name;
}

// cuts off ringing notes when a song is stopped
function silence() {
  vib.fill(-1e9);
  for (let i = 0; i < 6; i++) amp?.send({ type: 'mute', string: i });
}

function setFret(fret, bend) {
  if (fret === state.fret && Math.abs(bend - state.bend) < 0.04) return;
  state.fret = fret; state.bend = bend;
  for (let i = 0; i < 6; i++) amp?.send({ type: 'pitch', string: i, freq: freq(OPEN[i] + fret + bend) });
}

// ---------- auto-play ----------
let song = null;
function playSong() {
  const style = SONGS[$('songs').value];
  const bars = $('chart').value.split(/[\s|,-]+/).map(w => chordShape(w, style)).filter(Boolean);
  if (!bars.length) return;
  if (state.solo) $('solo').click();
  const bpm = Math.max(60, Math.min(220, +$('bpm').value || style.bpm));
  const { pattern } = style;
  const step = 30 / bpm, total = bars.length * pattern.length * (style.times || 2);
  const start = ctx.currentTime + 8 * step;   // four-beat count-in
  let n = 0, next = start;
  CHORDS[bars[0].name] = bars[0].frets;
  setChord(bars[0].name);
  const tick = () => {
    while (next <= ctx.currentTime) {
      if (n === total) { endSong(); return; }
      const bar = bars[Math.floor(n / pattern.length) % bars.length];
      CHORDS[bar.name] = bar.frets;
      setChord(bar.name);
      const slot = pattern[n % pattern.length];
      const velocity = { X: 0.9, D: 0.8, U: 0.5, m: 0.75 }[slot] ?? 0.65;
      const spread = style.power ? 0.005 : 0.014;
      slotStrings(slot, bar.frets).forEach((i, k) => pluck(i, velocity, k * spread, slot === 'm'));
      n++; next += step;
    }
  };
  song = { bars, start, step, total, pattern, capo: style.capo || 0, timer: setInterval(tick, 10) };
  $('play').textContent = '■ Stop song';
}
function endSong() {
  if (!song) return;
  clearInterval(song.timer);
  song = null;
  $('play').textContent = '▶ Play song';
}

// ---------- hands ----------
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export function fingersUp(p) {
  const straight = (tip, pip) => dist(p[tip], p[0]) > dist(p[pip], p[0]) * 1.12;
  return {
    thumb: dist(p[4], p[17]) > dist(p[2], p[17]) * 1.25,
    index: straight(8, 6), middle: straight(12, 10), ring: straight(16, 14), pinky: straight(20, 18),
  };
}

let pending = null, pendingCount = 0, bendBase = null;
let hands = [];
export function handleHands(list, t) {
  // list: arrays of 21 {x,y} points in layout pixels
  let fretting = null, strumming = null;
  for (const p of list) {
    if (p[9].x < W * 0.51) fretting ??= p; else strumming ??= p;
  }
  if (fretting) {
    const c = chooseChord(fingersUp(fretting));
    if (c === pending) pendingCount++; else { pending = c; pendingCount = 1; }
    if (!song && state.solo) {
      const x = (fretting[8].x / W - NECK.x0) / (NECK.x1 - NECK.x0);
      const raw = x * FRETS;
      const fret = Math.abs(raw - (state.fret + 0.5)) < 0.7 ? state.fret
                 : Math.max(0, Math.min(FRETS, Math.floor(raw)));
      if (bendBase === null || fret !== state.fret) bendBase = fretting[0].y;
      // push the hand up to bend, up to a whole tone; small dead zone
      const lift = (bendBase - fretting[0].y) / H;
      setFret(fret, Math.max(0, Math.min(2, (lift - 0.03) * 16)));
    } else if (!song && c && pendingCount >= 3) setChord(c);
  }
  if (strumming) {
    const tip = { x: strumming[8].x, y: strumming[8].y }, old = prevPts.get('pick');
    if (old && t - old.t < 150 && dist(old, tip) < H * 0.6) sweep(old, tip, t - old.t);
    prevPts.set('pick', { ...tip, t });
  } else prevPts.delete('pick');
  hands = list;
}

// ---------- drawing ----------
function draw(now) {
  g.clearRect(0, 0, W, H);
  g.save();
  if (video.readyState >= 2) {
    const s = Math.max(W / video.videoWidth, H / video.videoHeight);
    const w = video.videoWidth * s, h = video.videoHeight * s;
    g.translate(W, 0); g.scale(-1, 1);
    g.globalAlpha = 0.6;
    g.drawImage(video, (W - w) / 2, (H - h) / 2, w, h);
  }
  g.restore();

  const top = stringY(0) - H * 0.035, bottom = stringY(5) + H * 0.035;
  const rect = (x, y, w, h) => g.fillRect(state.lefty ? W - x - w : x, y, w, h);
  g.fillStyle = 'rgba(150,20,30,.55)';
  g.beginPath();
  g.ellipse(flip(W * 0.73), (top + bottom) / 2, W * 0.24, H * 0.27, 0, 0, 7);
  g.fill();
  g.fillStyle = 'rgba(55,30,15,.85)';
  rect(fretX(0), top, W * (STRUM.x0 - NECK.x0), bottom - top);
  g.fillStyle = 'rgba(15,15,18,.85)';
  rect(W * 0.66, top, W * 0.035, bottom - top);
  rect(W * 0.80, top, W * 0.035, bottom - top);
  g.fillStyle = '#c9c9c9';
  for (let f = 0; f <= FRETS; f++) rect(fretX(f), top, f ? 2 : 6, bottom - top);
  g.textAlign = 'center'; g.font = '11px system-ui';
  for (const f of [3, 5, 7, 9, 12]) g.fillText(f, flip(fretX(f - 0.5)), bottom + 14);

  if (state.solo) {
    g.fillStyle = 'rgba(255,200,60,.35)';
    if (state.fret) rect(fretX(state.fret - 1), top, fretX(1) - fretX(0), bottom - top);
    else rect(fretX(0) - 8, top, 8, bottom - top);
  }

  for (let i = 0; i < 6; i++) {
    const y = stringY(i), age = (now - vib[i]) / 1000;
    const amp_ = age >= 0 && age < 2 ? 6 * Math.exp(-age * 3) : 0;
    g.strokeStyle = amp_ > 0.2 ? '#ffd45c'
      : !state.solo && CHORDS[state.chord][i] === null ? 'rgba(232,232,238,.25)' : '#e8e8ee';
    g.lineWidth = 3.2 - i * 0.4;
    g.beginPath(); g.moveTo(flip(fretX(0)), y);
    g.quadraticCurveTo(flip(W * 0.7), y + Math.sin(now / 11) * amp_ * 2, flip(W * STRUM.x1), y);
    g.stroke();
    const f = state.solo ? null : CHORDS[state.chord][i];
    if (f && !song) {
      g.fillStyle = '#ffd45c';
      g.beginPath(); g.arc(flip(fretX(f - 0.5)), y, 6, 0, 7); g.fill();
    }
  }

  if (song) drawGuide();

  for (const p of hands) {
    const isStrum = p[9].x >= W * 0.51;
    g.fillStyle = isStrum ? '#5ee6ff' : '#9dff7a';
    for (const q of p) { g.beginPath(); g.arc(flip(q.x), q.y, 3, 0, 7); g.fill(); }
    if (isStrum) { g.beginPath(); g.arc(flip(p[8].x), p[8].y, 11, 0, 7); g.fill(); }
  }

  g.fillStyle = '#fff'; g.font = `700 ${Math.min(72, W * 0.09)}px system-ui`;
  g.fillText(state.solo ? NAMES[(OPEN[0] + state.fret) % 12] + ' position · fret ' + state.fret
             : state.chord, flip(W * 0.27), H * 0.3);
}

// Follow-along guide: where to put your fretting fingers and when to strum.
function drawGuide() {
  const dot = (x, y, r, color, label) => {
    g.fillStyle = color;
    g.beginPath(); g.arc(flip(x), y, r, 0, 7); g.fill();
    g.fillStyle = '#111'; g.font = `700 ${r}px system-ui`;
    g.fillText(label, flip(x), y + r * 0.35);
  };
  const frets = CHORDS[state.chord], { capo, pattern } = song;
  if (capo) {
    const top = stringY(0) - H * 0.035, w = 10, x = fretX(capo - 0.35);
    g.fillStyle = '#bbb';
    g.fillRect(flip(x) - w / 2, top - 8, w, stringY(5) - stringY(0) + H * 0.07 + 16);
    g.fillText('capo', flip(x), top - 14);
  }
  // lowest fret is finger 1 (the barre), the rest count up from there
  const held = [0,1,2,3,4,5].filter(i => frets[i] !== null && frets[i] > capo)
    .sort((a, b) => frets[a] - frets[b] || a - b);
  let finger = 1;
  held.forEach((i, k) => {
    if (k && !(frets[i] === frets[held[0]] && finger === 1)) finger = Math.min(4, finger + 1);
    dot(fretX(frets[i] - 0.5), stringY(i), Math.min(15, H * 0.026), '#ff9de2', finger);
  });

  const t = (ctx.currentTime - song.start) / song.step;
  const x = W * 0.73;
  // where the pick starts and ends during slot n (null for a rest)
  const path = n => {
    const bar = song.bars[Math.floor(n / pattern.length) % song.bars.length];
    const s = slotStrings(pattern[n % pattern.length], bar.frets);
    if (!s.length) return null;
    const lean = s.length > 1 ? Math.sign(s.at(-1) - s[0]) * H * 0.03 : 0;
    return [stringY(s[0]) - lean, stringY(s.at(-1)) + lean];
  };
  const upcoming = n => { for (let k = n; k < n + 8; k++) { const p = path(k); if (p) return p[0]; } return stringY(0); };
  let y = upcoming(0), dx = 0;
  if (t >= 0 && t < song.total) {
    const n = Math.floor(t), u = t - n, p = path(n);
    if (!p) y = upcoming(n + 1);
    else if (u < 0.3) y = p[0] + (p[1] - p[0]) * u / 0.3;          // hit
    else {                                                         // travel to the next one
      const v = (u - 0.3) / 0.7, to = upcoming(n + 1);
      y = p[1] + (to - p[1]) * v;
      dx = Math.sin(v * Math.PI) * W * 0.07 * Math.min(1, Math.abs(to - p[1]) / (H * 0.2));
    }
  }
  dot(x + dx, y, Math.min(24, H * 0.038), 'rgba(94,230,255,.9)', '');

  g.fillStyle = '#fff'; g.font = '700 20px system-ui';
  if (t < 0) g.fillText(`Get ready… ${Math.ceil(-t / 2)}`, flip(W * 0.73), H * 0.2);
  else {
    const next = song.bars[(Math.floor(t / pattern.length) + 1) % song.bars.length];
    g.fillText(`next: ${next.name}`, flip(W * 0.27), H * 0.3 + 30);
  }
}

// ---------- loop ----------
let lastVideoTime = -1;
function frame(now) {
  if (landmarker && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const res = landmarker.detectForVideo(video, now);
    const s = Math.max(W / video.videoWidth, H / video.videoHeight);
    const w = video.videoWidth * s, h = video.videoHeight * s;
    handleHands(res.landmarks.map(p => p.map(q => ({
      x: flip((W - w) / 2 + (1 - q.x) * w), y: (H - h) / 2 + q.y * h,
    }))), now);
  }
  draw(now);
  requestAnimationFrame(frame);
}

// ---------- start & controls ----------
async function startAudio() {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'interactive' });
    amp = await createAmp(ctx);
    amp.setTone($('tone').value);
  }
  await ctx.resume();
}

async function startCamera() {
  const status = t => $('status').textContent = t;
  try {
    status('Asking for your camera…');
    await startAudio();
    video.srcObject = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 960 }, height: { ideal: 540 }, facingMode: 'user' } });
    await video.play();
  } catch (e) {
    status(e.name === 'NotFoundError' ? 'No camera found. Mouse and keys still work.'
      : e.name === 'NotAllowedError' ? 'Camera unavailable here (try a desktop browser). Mouse and keys still work.'
      : 'Could not start: ' + e.message);
    return;
  }
  try {
    status('Loading hand tracking (about 20 MB, first time is slow)…');
    const files = { wasmLoaderPath: './vendor/vision_wasm_internal.js', wasmBinaryPath: './vendor/vision_wasm_internal.wasm' };
    const make = delegate => HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: './vendor/hand_landmarker.bin', delegate },
      runningMode: 'VIDEO', numHands: 2 });
    landmarker = await make('GPU').catch(() => make('CPU'));
    $('overlay').hidden = true;
  } catch (e) {
    status('Hand tracking failed to load: ' + (e.message || e));
  }
}

$('start').onclick = startCamera;
$('play').onclick = async () => {
  if (song) { endSong(); silence(); return; }
  await startAudio();
  if (!$('overlay').hidden) { await startCamera(); $('overlay').hidden = true; }
  playSong();
};
$('songs').onchange = e => {
  if (song) { endSong(); silence(); }
  loadSong();
  e.target.blur();
};
function loadSong() {
  const s = SONGS[$('songs').value];
  $('chart').value = s.chart;
  $('bpm').value = s.bpm;
  $('tone').value = s.tone;
  amp?.setTone(s.tone);
}
for (const [id, s] of Object.entries(SONGS)) $('songs').add(new Option(s.label, id));
loadSong();
document.addEventListener('visibilitychange', () => { if (document.hidden && song) { endSong(); silence(); } });
$('mouse').onclick = async () => { await startAudio(); $('overlay').hidden = true; };
$('tone').onchange = e => { amp?.setTone(e.target.value); e.target.blur(); };
$('solo').onclick = () => {
  state.solo = !state.solo; state.fret = 0; state.bend = 0;
  $('solo').textContent = state.solo ? 'Mode: solo' : 'Mode: chords';
  $('legend').hidden = state.solo; $('solohelp').hidden = !state.solo;
};
$('lefty').onclick = () => { state.lefty = !state.lefty; prevPts.clear(); };

for (const [shape, chord] of LEGEND) {
  const span = document.createElement('span');
  span.textContent = `${shape}: ${chord}`;
  $('legend').append(span);
}

let drag = null;
const at = e => { const r = canvas.getBoundingClientRect();
  return { x: flip(e.clientX - r.left), y: e.clientY - r.top, t: e.timeStamp }; };
canvas.onpointerdown = e => { drag = at(e); canvas.setPointerCapture(e.pointerId); };
canvas.onpointermove = e => { if (!drag) return; const p = at(e); sweep(drag, p, p.t - drag.t); drag = p; };
canvas.onpointerup = canvas.onpointercancel = () => drag = null;

const KEYS = ['E5','G5','A5','C5','D5','B5'];
addEventListener('keydown', e => {
  if (/SELECT|INPUT|BUTTON/.test(e.target.tagName)) return;
  if (song) return;
  const k = '123456789'.indexOf(e.key);
  if (k >= 0) { if (state.solo) setFret(k, 0); else setChord(KEYS[k]); }
  if (e.code === 'Space') {
    e.preventDefault();
    if (e.repeat) return;
    for (let i = 0; i < 6; i++) pluck(i, 0.8, i * 0.012);
  }
});

resize();
requestAnimationFrame(frame);
