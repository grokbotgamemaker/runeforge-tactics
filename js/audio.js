(function(root) {
  'use strict';

  let ctx = null;
  let enabled = true;

  function ensure() {
    if (!enabled) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  let noiseBuf = null;
  function noise(dur, vol, freq, type) {
    const c = ensure();
    if (!c) return;
    if (!noiseBuf) {
      noiseBuf = c.createBuffer(1, c.sampleRate * 0.5, c.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = c.createBufferSource(); src.buffer = noiseBuf;
    const f = c.createBiquadFilter(); f.type = type || 'bandpass'; f.frequency.value = freq || 1800;
    const g = c.createGain(); const now = c.currentTime;
    g.gain.setValueAtTime(vol || 0.08, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(f); f.connect(g); g.connect(c.destination);
    src.start(now); src.stop(now + dur + 0.02);
  }

  function tone(freq, dur, type, vol, slideTo) {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type || 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol || 0.12, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }


  // v1.4 simple music loops: soft pad + plucked melody, scheduled ahead
  let musicTimer = null, musicMode = null, musicStep = 0, nextNoteT = 0;
  const SCALES = {
    menu:  { root: 220.00, notes: [0, 3, 5, 7, 10, 12, 10, 7], tempo: 0.42 },
    level: { root: 196.00, notes: [0, 7, 3, 10, 5, 12, 7, 3, 0, 5, 10, 7], tempo: 0.30 },
    boss:  { root: 146.83, notes: [0, 1, 0, 6, 0, 1, 3, 1], tempo: 0.24 }
  };
  function scheduleMusic() {
    const c = ctx;
    if (!c || !musicMode) return;
    const sc = SCALES[musicMode] || SCALES.menu;
    while (nextNoteT < c.currentTime + 0.6) {
      const t = Math.max(nextNoteT, c.currentTime + 0.02);
      const semi = sc.notes[musicStep % sc.notes.length];
      const f = sc.root * Math.pow(2, semi / 12);
      // melody pluck
      const o = c.createOscillator(), g = c.createGain();
      o.type = musicMode === 'boss' ? 'sawtooth' : 'triangle';
      o.frequency.setValueAtTime(f * 2, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(musicMode === 'boss' ? 0.035 : 0.045, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + sc.tempo * 1.8);
      o.connect(g); g.connect(c.destination);
      o.start(t); o.stop(t + sc.tempo * 1.9);
      // bass / pad every 4 steps
      if (musicStep % 4 === 0) {
        const b = c.createOscillator(), bg = c.createGain();
        b.type = 'sine';
        b.frequency.setValueAtTime(sc.root / 2 * (musicStep % 8 === 0 ? 1 : 1.5), t);
        bg.gain.setValueAtTime(0.0001, t);
        bg.gain.linearRampToValueAtTime(0.06, t + 0.1);
        bg.gain.exponentialRampToValueAtTime(0.0001, t + sc.tempo * 4);
        b.connect(bg); bg.connect(c.destination);
        b.start(t); b.stop(t + sc.tempo * 4.1);
      }
      musicStep++;
      nextNoteT = t + sc.tempo;
    }
  }

  const SFX = {
    setEnabled(v) { enabled = !!v; },
    isEnabled() { return enabled; },
    tap() { tone(440, 0.06, 'sine', 0.07, 520); },
    buy() { tone(520, 0.09, 'triangle', 0.11, 740); },
    sell() { tone(620, 0.10, 'sine', 0.09, 390); },
    roll() { tone(300, 0.08, 'sawtooth', 0.05, 480); },
    levelUp() {
      tone(440, 0.12, 'triangle', 0.12);
      setTimeout(() => tone(554, 0.12, 'triangle', 0.12), 80);
      setTimeout(() => tone(659, 0.22, 'triangle', 0.14), 160);
    },
    merge2() {
      tone(523, 0.12, 'triangle', 0.14);
      setTimeout(() => tone(659, 0.12, 'triangle', 0.14), 70);
      setTimeout(() => tone(784, 0.24, 'triangle', 0.16), 140);
    },
    merge3() {
      [523, 659, 784, 1046].forEach((f, i) => {
        setTimeout(() => tone(f, 0.22, 'triangle', 0.16), i * 75);
      });
    },
    hit() { tone(190, 0.05, 'square', 0.04, 110); },    // v1.4.1 layered SFX
    summon() { noise(0.18, 0.07, 2400, 'highpass'); tone(392, 0.10, 'triangle', 0.10, 784); setTimeout(() => tone(1175, 0.16, 'sine', 0.08, 1568), 70); },
    mergeFx(tier) {
      noise(0.22, 0.09, 1200);
      const base = 440 * Math.pow(1.06, Math.min(7, tier || 2));
      [1, 1.25, 1.5, 2].forEach((m, i) => setTimeout(() => { tone(base * m, 0.2, 'triangle', 0.13); tone(base * m * 2, 0.12, 'sine', 0.05); }, i * 60));
      if ((tier || 0) >= 4) setTimeout(() => { tone(base / 2, 0.5, 'sawtooth', 0.06); noise(0.4, 0.06, 600, 'lowpass'); }, 240);
    },
    sellFx() { tone(880, 0.07, 'square', 0.05, 1320); setTimeout(() => tone(1318, 0.09, 'square', 0.05, 1760), 55); setTimeout(() => noise(0.12, 0.04, 5000, 'highpass'), 90); },
    bossIntro() { tone(70, 0.9, 'sawtooth', 0.12, 55); tone(73, 0.9, 'sawtooth', 0.08, 50); setTimeout(() => noise(0.5, 0.10, 300, 'lowpass'), 300); },
    bossDefeat() { noise(0.6, 0.14, 400, 'lowpass'); tone(120, 0.6, 'sawtooth', 0.10, 40); [659, 784, 988, 1318].forEach((f, i) => setTimeout(() => tone(f, 0.25, 'triangle', 0.12), 200 + i * 90)); },
    star(i) { tone([784, 988, 1318][i] || 1318, 0.28, 'triangle', 0.14); tone(([784, 988, 1318][i] || 1318) * 2, 0.18, 'sine', 0.05); },
    fanfare() { noise(0.3, 0.05, 3000, 'highpass'); [523, 659, 784, 1046, 1318].forEach((f, i) => setTimeout(() => tone(f, 0.3, 'triangle', 0.12), i * 80)); },

    coreHit() { tone(90, 0.22, 'sawtooth', 0.12, 45); tone(140, 0.12, 'square', 0.05, 70); },
    music(mode) {
      if (!enabled) mode = null;
      if (mode === musicMode) return;
      musicMode = mode;
      if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
      if (!mode) return;
      const c = ensure();
      if (!c) { musicMode = null; return; }
      musicStep = 0;
      nextNoteT = c.currentTime + 0.05;
      musicTimer = setInterval(scheduleMusic, 200);
    },
    cast() { tone(360, 0.14, 'sine', 0.08, 720); },
    win() {
      [440, 554, 659, 880].forEach((f, i) => setTimeout(() => tone(f, 0.18, 'triangle', 0.12), i * 70));
    },
    lose() {
      [330, 277, 220].forEach((f, i) => setTimeout(() => tone(f, 0.20, 'sawtooth', 0.08), i * 110));
    }
  };

  root.RFT_AUDIO = SFX;
})(typeof window !== 'undefined' ? window : globalThis);
