// Strings -> overdrive -> speaker cabinet -> echo + reverb.
// drive/drive2: gain of the two clipping stages (0 = none)
// tight: bass cut (Hz) before distortion. mud: low-mid cut (dB) after it.
// bite: upper-mid boost (dB). sustain: seconds a string rings.
export const TONES = {
  punk:   { drive: 12, drive2: 1.6, tight: 300, mud: -8, bite: 7, level: 0.27, wet: 0,    echo: 0,    sustain: 4.5 },
  clean:  { drive: 0,  drive2: 0,   tight: 110, mud: 0,  bite: 4, level: 0.9,  wet: 0.2,  echo: 0.08, sustain: 7 },
  crunch: { drive: 4,  drive2: 0,   tight: 240, mud: -6, bite: 6, level: 0.42, wet: 0.04, echo: 0,    sustain: 5 },
  lead:   { drive: 60, drive2: 3,   tight: 180, mud: -2, bite: 4, level: 0.2,  wet: 0.2,  echo: 0.28, sustain: 7 },
};

export async function createAmp(ctx) {
  await ctx.audioWorklet.addModule('./guitar-worklet.js');
  const strings = new AudioWorkletNode(ctx, 'strings', { numberOfInputs: 0, outputChannelCount: [1] });
  const node = (type, props) => {
    const n = ctx.createBiquadFilter();
    n.type = type;
    for (const k in props) n[k].value = props[k];
    return n;
  };
  const gain = v => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const chain = (...n) => n.reduce((a, b) => (a.connect(b), b));

  const shaper = ctx.createWaveShaper(), shaper2 = ctx.createWaveShaper(), level = gain(1);
  shaper.oversample = shaper2.oversample = '4x';
  const cab = [
    node('highpass', { frequency: 100 }),
    node('peaking', { frequency: 350, Q: 0.9, gain: 0 }),
    node('peaking', { frequency: 800, Q: 0.8, gain: -3 }),
    node('peaking', { frequency: 2500, Q: 1, gain: 4 }),
    node('lowpass', { frequency: 4800, Q: 0.7 }),
    node('lowpass', { frequency: 6000, Q: 0.7 }),
  ];
  const bus = gain(1), limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -8; limiter.ratio.value = 12;
  const tight = node('highpass', { frequency: 130 });
  // Pickup voicing and tight lows going in, a second clipping stage for thickness.
  chain(strings, tight,
        node('peaking', { frequency: 1400, Q: 0.7, gain: 8 }), shaper,
        node('highpass', { frequency: 100 }), node('lowpass', { frequency: 5500 }), shaper2,
        ...cab, level, bus, limiter, ctx.destination);

  const echo = ctx.createDelay(1), feedback = gain(0.35), echoMix = gain(0);
  echo.delayTime.value = 0.34;
  chain(level, echo, echoMix, bus);
  chain(echo, feedback, echo);

  const verb = ctx.createConvolver(), wet = gain(0);
  const ir = ctx.createBuffer(2, ctx.sampleRate * 1.6, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  }
  verb.buffer = ir;
  chain(level, verb, wet, bus);

  function setTone(name) {
    const t = TONES[name];
    const curve = drive => Float32Array.from({ length: 2048 }, (_, i) => {
      const x = i / 2047 * 2 - 1;
      return drive ? Math.tanh(drive * x) : x;
    });
    tight.frequency.value = t.tight;
    cab[1].gain.value = t.mud;
    cab[3].gain.value = t.bite;
    strings.port.postMessage({ type: 'sustain', seconds: t.sustain });
    shaper.curve = curve(t.drive);
    shaper2.curve = curve(t.drive2);
    level.gain.value = t.level; wet.gain.value = t.wet; echoMix.gain.value = t.echo;
  }
  return { send: m => strings.port.postMessage(m), setTone, output: limiter };
}
