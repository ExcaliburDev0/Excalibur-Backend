/*
 * Excalibur sound effects, all synthesised with the Web Audio API.
 * Browsers only allow sound after a click or key press: call SFX.unlock() then.
 */
window.SFX = (() => {
  'use strict';

  const STORE = 'excalibur.sound';
  const MENU_STORE = 'excalibur.menu';
  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let muted = read() === 'off';

  function read(key = STORE) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function write(value, key = STORE) {
    try { localStorage.setItem(key, value); } catch { /* private mode */ }
  }
  let menuOff = read(MENU_STORE) === 'off';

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
    coin() {
      [1319, 1760, 2637].forEach((f, i) => tone({ freq: f, type: 'triangle', duration: 0.14, volume: 0.15, delay: i * 0.05 }));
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
    door() {
      hiss({ duration: 0.35, volume: 0.07, freq: 500, to: 1500, q: 3 });
      [523, 784, 1047].forEach((f, i) => tone({ freq: f, type: 'triangle', duration: 0.25, volume: 0.1, delay: i * 0.07 }));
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
    wish() {
      hiss({ duration: 0.25, volume: 0.12, freq: 900, to: 250 });
      [784, 988, 1175, 1568].forEach((f, i) => tone({ freq: f, duration: 0.5, volume: 0.1, delay: 0.25 + i * 0.1 }));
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
    // console-style menu sounds: short and soft
    hover() { tone({ freq: 1180, duration: 0.045, volume: 0.045 }); },
    select() {
      tone({ freq: 660, duration: 0.09, volume: 0.11 });
      tone({ freq: 990, duration: 0.14, volume: 0.1, delay: 0.055 });
    },
    back() {
      tone({ freq: 620, duration: 0.08, volume: 0.09 });
      tone({ freq: 415, duration: 0.13, volume: 0.09, delay: 0.055 });
    },
    // casino
    reel() { hiss({ duration: 0.035, volume: 0.09, freq: 1600, q: 4 }); tone({ freq: 240, duration: 0.05, volume: 0.08, type: 'square' }); },
    card() { hiss({ duration: 0.09, volume: 0.13, filter: 'highpass', freq: 1800, to: 4200 }); },
    chip() { tone({ freq: 2100, duration: 0.04, volume: 0.08, type: 'square' }); tone({ freq: 2800, duration: 0.05, volume: 0.05, delay: 0.03 }); },
    tick() { tone({ freq: 1500, duration: 0.025, volume: 0.05, type: 'square' }); },
    plink() { tone({ freq: 900 + Math.random() * 500, duration: 0.07, volume: 0.07, type: 'triangle' }); },
    safe() { tone({ freq: 880, to: 1320, duration: 0.12, volume: 0.13, type: 'triangle' }); },
    boom() {
      hiss({ duration: 0.5, volume: 0.28, filter: 'lowpass', freq: 900, to: 90 });
      tone({ freq: 130, to: 40, duration: 0.45, volume: 0.28 });
    },
    win() { [523, 659, 784, 1047].forEach((f, i) => tone({ freq: f, type: 'triangle', duration: 0.22, volume: 0.15, delay: i * 0.08 })); },
    lose() { [330, 262].forEach((f, i) => tone({ freq: f, type: 'triangle', duration: 0.22, volume: 0.1, delay: i * 0.13 })); },
    bigwin() {
      [523, 659, 784, 1047, 784, 1047, 1319, 1568].forEach((f, i) => {
        tone({ freq: f, type: 'square', duration: 0.18, volume: 0.07, delay: i * 0.1 });
        tone({ freq: f * 2, duration: 0.22, volume: 0.06, delay: i * 0.1 });
      });
    },
    hop() { tone({ freq: 260, to: 520, duration: 0.14, volume: 0.1 }); },
    slam() {
      hiss({ duration: 0.35, volume: 0.32, filter: 'lowpass', freq: 600, to: 80 });
      tone({ freq: 95, to: 38, duration: 0.4, volume: 0.35 });
      tone({ freq: 320, to: 90, type: 'square', duration: 0.12, volume: 0.1 });
    },
    thunder() {
      hiss({ duration: 0.09, volume: 0.3, filter: 'highpass', freq: 2200 });
      hiss({ duration: 1.4, volume: 0.24, filter: 'lowpass', freq: 500, to: 60 });
    },
    vent() { hiss({ duration: 0.3, volume: 0.14, freq: 700, to: 200, q: 5 }); tone({ freq: 180, to: 70, type: 'square', duration: 0.18, volume: 0.08 }); },
    announce() { [784, 1047, 784, 1319].forEach((f, i) => tone({ freq: f, type: 'triangle', duration: 0.2, volume: 0.11, delay: i * 0.1 })); },
  };
  const MENU = ['hover', 'select', 'back'];

  // volume is 0..1 and lets far-away sounds be quieter.
  function play(name, volume = 1) {
    if (muted || !ctx || ctx.state !== 'running' || !SOUNDS[name] || volume <= 0.02) return;
    if (menuOff && MENU.includes(name)) return;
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

  function setMenuSounds(on) {
    menuOff = !on;
    write(on ? 'on' : 'off', MENU_STORE);
  }

  return { context, unlock, noise, play, setMuted, isMuted: () => muted, setMenuSounds, menuSounds: () => !menuOff };
})();
