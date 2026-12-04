/*
 * Excalibur sound effects, all synthesised with the Web Audio API.
 * Browsers only allow sound after a click or key press: call SFX.unlock() then.
 */
window.SFX = (() => {
  'use strict';

  const STORE = 'excalibur.sound';
  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let muted = read() === 'off';

  function read() {
    try { return localStorage.getItem(STORE); } catch { return null; }
  }
  function write(value) {
    try { localStorage.setItem(STORE, value); } catch { /* private mode */ }
  }

  // One AudioContext shared by effects and music.
  function context() {
    if (!ctx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return null;
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = 0.55;
      master.connect(ctx.destination);
    }
    return ctx;
  }

  function unlock() {
    const c = context();
    if (c && c.state === 'suspended') c.resume();
  }

  function noise() {
    if (!noiseBuffer) {
      noiseBuffer = context().createBuffer(1, context().sampleRate, context().sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    return noiseBuffer;
  }

  function envelope(gain, start, attack, duration, volume) {
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  }

  function tone({ freq, to, type = 'sine', duration = 0.15, volume = 0.25, delay = 0, attack = 0.006, out }) {
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, start + duration);
    envelope(gain, start, attack, duration, volume);
    osc.connect(gain).connect(out || master);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  function hiss({ duration = 0.1, volume = 0.15, delay = 0, filter = 'bandpass', freq = 1200, to, q = 1 }) {
    const start = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    const shape = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = noise();
    shape.type = filter;
    shape.frequency.setValueAtTime(freq, start);
    if (to) shape.frequency.exponentialRampToValueAtTime(to, start + duration);
    shape.Q.value = q;
    envelope(gain, start, 0.004, duration, volume);
    source.connect(shape).connect(gain).connect(master);
    source.start(start);
    source.stop(start + duration + 0.02);
  }

  const SOUNDS = {
    step() { hiss({ duration: 0.05, volume: 0.05, filter: 'lowpass', freq: 500 + Math.random() * 300 }); },
    woodstep() {
      tone({ freq: 150 + Math.random() * 40, to: 90, type: 'triangle', duration: 0.06, volume: 0.09 });
    },
    sandstep() { hiss({ duration: 0.08, volume: 0.045, filter: 'highpass', freq: 2500 }); },
    gem() {
      [1047, 1319, 1568, 2093].forEach((f, i) => tone({ freq: f, type: 'triangle', duration: 0.18, volume: 0.17, delay: i * 0.055 }));
    },
    spend() {
      tone({ freq: 880, to: 440, type: 'triangle', duration: 0.18, volume: 0.15 });
    },
    click() { tone({ freq: 620, to: 880, type: 'square', duration: 0.05, volume: 0.05 }); },
    open() {
      tone({ freq: 392, to: 784, type: 'triangle', duration: 0.16, volume: 0.14 });
      tone({ freq: 587, to: 1175, duration: 0.16, volume: 0.08, delay: 0.04 });
    },
    close() { tone({ freq: 660, to: 300, type: 'triangle', duration: 0.12, volume: 0.12 }); },
    chat() {
      tone({ freq: 740, duration: 0.06, volume: 0.1 });
      tone({ freq: 988, duration: 0.09, volume: 0.1, delay: 0.06 });
    },
    join() {
      [523, 784].forEach((f, i) => tone({ freq: f, type: 'triangle', duration: 0.14, volume: 0.1, delay: i * 0.08 }));
    },
    portal() {
      hiss({ duration: 0.7, volume: 0.12, freq: 300, to: 2600, q: 5 });
      tone({ freq: 160, to: 640, duration: 0.6, volume: 0.12 });
      tone({ freq: 243, to: 960, type: 'triangle', duration: 0.6, volume: 0.07, delay: 0.05 });
    },
    bounce() {
      tone({ freq: 140, to: 620, type: 'square', duration: 0.22, volume: 0.09 });
      tone({ freq: 280, to: 900, duration: 0.25, volume: 0.14, delay: 0.03 });
    },
    bell() {
      for (const [f, v] of [[660, 0.22], [1320, 0.09], [1815, 0.06], [2640, 0.03]]) {
        tone({ freq: f, duration: 1.8, volume: v, attack: 0.003 });
        tone({ freq: f * 1.004, duration: 1.6, volume: v * 0.5, attack: 0.003 });
      }
    },
    chime() {
      [880, 1109, 1319, 1760, 1319, 2217].forEach((f, i) => tone({ freq: f, duration: 0.7, volume: 0.11, delay: i * 0.12 }));
    },
    wish() {
      hiss({ duration: 0.25, volume: 0.12, freq: 900, to: 250 });
      [784, 988, 1175, 1568].forEach((f, i) => tone({ freq: f, duration: 0.5, volume: 0.1, delay: 0.25 + i * 0.1 }));
    },
    sword() {
      hiss({ duration: 0.35, volume: 0.1, filter: 'highpass', freq: 3000, to: 8000 });
      for (const f of [1245, 1865, 2489]) tone({ freq: f, duration: 0.9, volume: 0.07, delay: 0.05 });
      tone({ freq: 98, to: 60, type: 'triangle', duration: 0.25, volume: 0.2 });
    },
    caw() {
      tone({ freq: 520, to: 300, type: 'sawtooth', duration: 0.18, volume: 0.07 });
      tone({ freq: 470, to: 260, type: 'sawtooth', duration: 0.2, volume: 0.07, delay: 0.22 });
    },
    error() {
      tone({ freq: 220, to: 160, type: 'square', duration: 0.16, volume: 0.07 });
    },
    area() {
      [523, 659, 784].forEach((f, i) => tone({ freq: f, duration: 0.6, volume: 0.05, delay: i * 0.09 }));
    },
  };

  // volume is 0..1 and lets far-away sounds be quieter.
  function play(name, volume = 1) {
    if (muted || !ctx || ctx.state !== 'running' || !SOUNDS[name] || volume <= 0.02) return;
    if (volume >= 1) {
      SOUNDS[name]();
      return;
    }
    const normal = master;
    const quiet = ctx.createGain();
    quiet.gain.value = volume;
    quiet.connect(normal);
    master = quiet;
    SOUNDS[name]();
    master = normal;
  }

  function setMuted(value) {
    muted = !!value;
    write(muted ? 'off' : 'on');
  }

  return { context, unlock, noise, play, setMuted, isMuted: () => muted };
})();
