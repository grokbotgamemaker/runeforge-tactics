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
    hit() { tone(190, 0.05, 'square', 0.04, 110); },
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
