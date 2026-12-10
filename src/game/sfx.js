// Every sound is synthesized: noise through a filter for guns and blasts, a few oscillators
// for the rest. Nothing plays until the player has touched the page. play(name, metres away).
export function makeSfx() {
  let ctx = null, noiseBuf = null, out = null;
  const last = {};
  const tone = (type, f0, f1, dur, vol, delay = 0) => {
    const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.02);
  };
  // a burst of noise swept through a filter
  const noise = (dur, vol, f0, f1, type = 'lowpass', q = 0.8, delay = 0) => {
    const t = ctx.currentTime + delay, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(out);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.02);
  };
  const SOUND = {
    shot: (v) => { noise(0.16, 0.5 * v, 5200, 500); tone('square', 210, 55, 0.11, 0.2 * v); },
    rifle: (v) => { noise(0.3, 0.55 * v, 7000, 320); tone('square', 150, 40, 0.2, 0.26 * v); noise(0.5, 0.1 * v, 900, 200, 'lowpass', 0.5, 0.12); },
    boom2: (v) => { noise(0.32, 0.6 * v, 3000, 200); tone('sine', 120, 38, 0.3, 0.4 * v); },
    boom: (v) => { noise(0.9, 0.8 * v, 1800, 60); tone('sine', 95, 26, 0.8, 0.6 * v); noise(1.6, 0.16 * v, 500, 80, 'lowpass', 0.5, 0.25); },
    thunder: (v) => { noise(2.6, 0.5 * v, 700, 50, 'lowpass', 0.4); noise(1.2, 0.2 * v, 2400, 200, 'lowpass', 0.4, 0.1); },
    click: (v) => noise(0.03, 0.3 * v, 3500, 2500, 'highpass'),
    clang: (v) => { tone('square', 2100, 1500, 0.05, 0.08 * v); tone('sine', 3100, 2700, 0.22, 0.07 * v); noise(0.04, 0.22 * v, 6000, 3200, 'highpass'); },
    cock: (v) => { noise(0.03, 0.25 * v, 2600, 1800, 'bandpass', 3); noise(0.04, 0.3 * v, 1500, 1000, 'bandpass', 3, 0.08); },
    load: (v) => { for (let i = 0; i < 4; i++) noise(0.03, 0.18 * v, 2200, 1600, 'bandpass', 4, i * 0.16); },
    swish: (v) => noise(0.16, 0.22 * v, 700, 3600, 'bandpass', 1.6),
    stab: (v) => { noise(0.07, 0.4 * v, 1800, 300); tone('sine', 150, 60, 0.09, 0.2 * v); },
    thud: (v) => { noise(0.07, 0.3 * v, 900, 150); tone('sine', 110, 50, 0.08, 0.15 * v); },
    hurt: (v) => { tone('sawtooth', 210, 80, 0.2, 0.2 * v); noise(0.1, 0.3 * v, 1400, 300); },
    die: (v) => { tone('sawtooth', 170, 45, 0.34, 0.1 * v); noise(0.2, 0.12 * v, 800, 150); },
    snarl: (v) => { tone('sawtooth', 130, 90, 0.2, 0.12 * v); noise(0.2, 0.14 * v, 1300, 500, 'bandpass', 4); },
    neigh: (v) => { tone('sawtooth', 900, 420, 0.45, 0.07 * v); tone('sawtooth', 1150, 500, 0.4, 0.05 * v, 0.05); },
    hooves: (v) => { for (let i = 0; i < 6; i++) noise(0.05, 0.22 * v, 500, 120, 'lowpass', 1, i * 0.11 + (i % 2) * 0.03); },
    fuse: (v) => noise(0.9, 0.12 * v, 5000, 7000, 'highpass'),
    alert: (v) => { tone('square', 620, 620, 0.07, 0.08 * v); tone('square', 930, 930, 0.12, 0.08 * v, 0.08); },
    whistle: (v) => { tone('sine', 1500, 2300, 0.18, 0.12 * v); tone('sine', 2300, 1700, 0.25, 0.12 * v, 0.2); },
    pick: (v) => { tone('triangle', 880, 1320, 0.09, 0.1 * v); tone('triangle', 1320, 1760, 0.1, 0.07 * v, 0.06); },
    use: (v) => { tone('triangle', 440, 660, 0.18, 0.1 * v); tone('triangle', 660, 880, 0.22, 0.08 * v, 0.12); },
    quest: (v) => { tone('triangle', 523, 523, 0.22, 0.09 * v); tone('triangle', 659, 659, 0.22, 0.09 * v, 0.1); tone('triangle', 784, 784, 0.4, 0.09 * v, 0.2); },
    deed: (v) => { tone('triangle', 392, 392, 0.2, 0.1 * v); tone('triangle', 523, 523, 0.2, 0.1 * v, 0.12); tone('triangle', 659, 659, 0.2, 0.1 * v, 0.24); tone('triangle', 1046, 1046, 0.6, 0.1 * v, 0.36); },
    word: (v) => tone('square', 190, 120, 0.07, 0.06 * v),
    bell: (v) => { tone('sine', 520, 512, 2.4, 0.2 * v); tone('sine', 1043, 1030, 1.4, 0.07 * v); tone('sine', 1570, 1550, 0.8, 0.03 * v); },
  };
  const play = (name, dist = 0) => {
    if (play.muted || !SOUND[name]) return;
    const now = performance.now();
    if (now - (last[name] || 0) < 35) return; // a volley is one sound, not twenty
    last[name] = now;
    try {
      if (!ctx) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        const n = ctx.sampleRate, d = (noiseBuf = ctx.createBuffer(1, n, n)).getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
        const comp = ctx.createDynamicsCompressor();
        out = ctx.createGain(); out.gain.value = 0.8;
        out.connect(comp).connect(ctx.destination);
      }
      if (ctx.state === 'suspended') ctx.resume();
      SOUND[name](1 / (1 + (dist / 28) * (dist / 28)));
    } catch (e) { /* no audio on this device: carry on silently */ }
  };
  play.muted = false;
  return play;
}
