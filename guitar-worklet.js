// Six Karplus-Strong strings. Pitch can change while ringing (slides, bends).
class Strings extends AudioWorkletProcessor {
  constructor() {
    super();
    this.s = Array.from({ length: 6 }, () => ({
      buf: new Float32Array(2048), w: 0, period: 200, target: 200,
      decay: 0.996, lp: 0, bright: 0.6, on: false, queue: null,
    }));
    this.sustain = 7;
    this.port.onmessage = ({ data: m }) => {
      if (m.type === 'sustain') { this.sustain = m.seconds; return; }
      const s = this.s[m.string];
      if (m.type === 'pluck') s.queue = { ...m, wait: Math.round((m.delay || 0) * sampleRate) };
      else if (m.type === 'pitch') s.target = sampleRate / m.freq;
      else if (m.type === 'mute') { s.decay = 0.9; s.queue = null; }
    };
  }
  pluck(s, { freq, velocity, muted }) {
    s.period = s.target = sampleRate / freq;
    s.bright = 0.6 + 0.35 * velocity;
    // T60-style sustain, independent of pitch; muted notes die fast.
    s.decay = Math.pow(0.001, 1 / (freq * (muted ? 0.18 : this.sustain)));
    const n = Math.ceil(s.period) + 1, pick = Math.floor(n * 0.18);
    const noise = new Float32Array(n);
    let prev = 0, mean = 0;
    for (let i = 0; i < n; i++) { prev += (Math.random() * 2 - 1 - prev) * s.bright; noise[i] = prev; mean += prev / n; }
    for (let i = 0; i < n; i++) {   // comb filter = pick position
      const v = (noise[i] - mean - (noise[(i + pick) % n] - mean)) * velocity * 0.6;
      s.buf[(s.w - n + i + 2048) & 2047] = v;
    }
    s.lp = 0; s.on = true;
  }
  process(_, outputs) {
    const out = outputs[0][0];
    out.fill(0);
    for (const s of this.s) {
      for (let i = 0; i < out.length; i++) {
        if (s.queue && s.queue.wait-- <= 0) { this.pluck(s, s.queue); s.queue = null; }
        if (!s.on) continue;
        s.period += (s.target - s.period) * 0.002;
        const r = s.w - s.period + 0.2 + 2048;       // +0.2 offsets the loop filter's delay
        const a = Math.floor(r), f = r - a;
        const x = s.buf[a & 2047] * (1 - f) + s.buf[(a + 1) & 2047] * f;
        const y = x * 0.8 + s.lp * 0.2;          // light damping, like steel on a solid body
        s.lp = x;
        s.buf[s.w] = y * s.decay;
        s.w = (s.w + 1) & 2047;
        out[i] += x * 0.5;
      }
    }
    return true;
  }
}
registerProcessor('strings', Strings);
