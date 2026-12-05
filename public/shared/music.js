/*
 * Excalibur background music, composed live with the Web Audio API.
 * A scheduler writes one bar at a time from six instruments:
 * kick, snare, hi-hat, bass, pluck and pad. Each place has its own track.
 * Load after sfx.js (it shares the AudioContext).
 */
window.Music = (() => {
  'use strict';

  const STORE = 'excalibur.music';
  const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

  /*
   * Patterns are 16 steps to the bar. "x" is a hit. Bass digits: 0 root,
   * 1 fifth, 2 octave. Pluck digits pick a chord note: 0 1 2, then the same
   * notes an octave up as 3 4 5.
   */
  const TRACKS = {
    home: {
      bpm: 92, root: 62, swing: 0, echo: 0.25,
      chords: [[0, 4, 7], [-3, 0, 4], [5, 9, 12], [7, 11, 14]],
      kick: 'x.......x.......', snare: '....x.......x...', hat: '..x...x...x...x.',
      bass: '0.......1.....0.',
      pluck: ['0...2...3...2.1.', '0..1..2...4...3.'],
    },
    town: {
      bpm: 108, root: 60, swing: 0.1, echo: 0.12,
      chords: [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]],
      kick: 'x.....x.x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.xx',
      bass: '0..0..1.0..0..2.',
      pluck: ['3.2.1.2.3...4.3.', '0.1.2.3.2...1...'],
    },
    plaza: {
      bpm: 118, root: 57, swing: 0, echo: 0.2,
      chords: [[0, 4, 7], [5, 9, 12], [-3, 0, 4], [7, 11, 14]],
      kick: 'x...x...x...x...', snare: '....x.......x..x', hat: '..x...x...x...x.',
      bass: '0.0.0.0.0.0.0.2.',
      pluck: ['012301230123454.', '3.3.2.2.4.4.3...'],
    },
    meadow: {
      bpm: 94, root: 65, swing: 0.14, echo: 0.2,
      chords: [[0, 4, 7], [5, 9, 12], [0, 4, 7], [7, 11, 14]],
      kick: 'x.........x.....', snare: '........x.......', hat: '....x.......x...',
      bass: '0.......1.......',
      pluck: ['2...3.....1.2...', '4...3...2.......'],
    },
    park: {
      bpm: 112, root: 64, swing: 0.18, echo: 0.1,
      chords: [[0, 4, 7], [-3, 0, 4], [5, 9, 12], [7, 11, 14]],
      kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.',
      bass: '0...1...0..0..1.',
      pluck: ['3.4.5.4.3...2...', '0.0.2.3.4.3.2...'],
    },
    snow: {
      bpm: 78, root: 67, swing: 0, echo: 0.42,
      chords: [[0, 4, 7], [-3, 0, 4], [-7, -3, 0], [-5, -1, 2]],
      kick: 'x...............', snare: '................', hat: '....x.......x...',
      bass: '0.........1.....',
      pluck: ['3...4...5...4...', '5.....3.....4...'],
    },
    casinorow: {
      bpm: 104, root: 58, swing: 0.2, echo: 0.14,
      chords: [[0, 4, 7], [5, 9, 12], [2, 5, 9], [7, 11, 14]],
      kick: 'x.......x.......', snare: '....x.......x...', hat: 'x..xx..xx..xx..x',
      bass: '0...3...1...3...',
      pluck: ['3..2..4...3.....', '..5..4..3.4.....'],
    },
    farm: {
      bpm: 114, root: 55, swing: 0.26, echo: 0.06,
      chords: [[0, 4, 7], [0, 4, 7], [5, 9, 12], [7, 11, 14]],
      kick: 'x...x...x...x...', snare: '..x...x...x...x.', hat: 'x.x.x.x.x.x.x.x.',
      bass: '0...1...0...1...',
      pluck: ['3.34.3.2..1.2...', '0.12.3.4..3.2.1.'],
    },
    // Smooth jazz: seventh chords, a walking bass, brushed drums and a swung beat.
    jazz: {
      bpm: 88, root: 60, swing: 0.62, echo: 0.2, swing8: true, soft: true, comp: '......x.......x.',
      chords: [[2, 5, 9, 12], [-5, -1, 2, 5], [0, 4, 7, 11], [-3, 1, 4, 7]],
      kick: 'x.......x.......', snare: '....x.......x...', hat: 'x...x.x.x...x.x.',
      bass: '0...3...1...4...',
      pluck: ['....3.4.5...4...', '5.....4.3.2.....', '..2.3.4...5.....', '................'],
    },
    party: {
      bpm: 128, root: 60, swing: 0, echo: 0.15, comp: '..x...x...x...x.',
      chords: [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]],
      kick: 'x...x...x...x...', snare: '....x.......x..x', hat: 'x.x.x.x.x.x.x.xx',
      bass: '0.20.20.0.20.20.',
      pluck: ['3.4.5.3.4.5.4.3.', '012345..012345..'],
    },
    // Arcade tracks: one for each game that has music underneath it.
    siege: {
      bpm: 126, root: 52, swing: 0, echo: 0.16,
      chords: [[0, 3, 7], [0, 3, 7], [-4, 0, 3], [-2, 2, 5]],
      kick: 'x...x...x...x.x.', snare: '....x.......x...', hat: 'xxxxxxxxxxxxxxxx',
      bass: '0.00..0.0.00..2.',
      pluck: ['0.......3.2.....', '5...4...3...2...', '................'],
    },
    rooftop: {
      bpm: 138, root: 57, swing: 0.06, echo: 0.14, comp: '..x...x...x...x.',
      chords: [[0, 4, 7], [-3, 0, 4], [5, 9, 12], [7, 11, 14]],
      kick: 'x.....x.x.....x.', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.',
      bass: '0.0.2.0.0.0.2.1.',
      pluck: ['3.45..3.2.34....', '5.4.3.2.3...4...'],
    },
    gridlock: {
      bpm: 84, root: 62, swing: 0.1, echo: 0.34,
      chords: [[0, 4, 7, 11], [-3, 0, 4, 7], [5, 9, 12, 16], [2, 5, 9, 12]],
      kick: 'x.......x.......', snare: '................', hat: '....x.......x...',
      bass: '0.......2.......',
      pluck: ['0...2...4...3...', '..3...5...4.....', '................'],
    },
    lastline: {
      bpm: 96, root: 55, swing: 0, echo: 0.18,
      chords: [[0, 3, 7], [-2, 2, 5], [-4, 0, 3], [-5, -1, 2]],
      kick: 'x...x...x...x...', snare: '..x...x...x...xx', hat: '................',
      bass: '0...0...1...0...',
      pluck: ['0.......2.......', '3...2...0.......', '................'],
    },
    cove: {
      bpm: 100, root: 58, swing: 0.12, echo: 0.22,
      chords: [[0, 4, 7], [5, 9, 12], [7, 11, 14], [5, 9, 12]],
      kick: 'x..x....x..x....', snare: '....x.......x...', hat: 'x.xxx.xxx.xxx.xx',
      bass: '0..1..2.0..1..2.',
      pluck: ['3..3..4...3..2..', '5..4..3...2..1..'],
    },
  };

  let ctx = null;
  let master = null;
  let current = null;   // { name, track, bus, send, nodes, nextTime, bar }
  let wanted = 'home';
  let timer = null;
  let muted = read() === 'off';

  function read() {
    try { return localStorage.getItem(STORE); } catch { return null; }
  }
  function write(value) {
    try { localStorage.setItem(STORE, value); } catch { /* private mode */ }
  }

  /* --------------------------------------------------------- instruments */

  function voice(type, freq, time, duration, volume, out, attack = 0.005, cutoff = 0) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, time);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(volume, time + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    let node = osc;
    if (cutoff) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = cutoff;
      osc.connect(filter);
      node = filter;
    }
    node.connect(gain).connect(out);
    osc.start(time);
    osc.stop(time + duration + 0.05);
    return osc;
  }

  function noiseHit(time, duration, volume, type, freq, out) {
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = SFX.noise();
    filter.type = type;
    filter.frequency.value = freq;
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    source.connect(filter).connect(gain).connect(out);
    source.start(time, Math.random() * 0.5);
    source.stop(time + duration + 0.02);
  }

  const instruments = {
    kick(time, out) {
      const osc = voice('sine', 140, time, 0.22, 0.5, out);
      osc.frequency.exponentialRampToValueAtTime(45, time + 0.14);
    },
    snare(time, out) {
      noiseHit(time, 0.14, 0.16, 'bandpass', 1900, out);
      voice('triangle', 190, time, 0.09, 0.12, out);
    },
    hat(time, out) {
      noiseHit(time, 0.045, 0.07, 'highpass', 7500, out);
    },
    bass(time, midi, duration, out) {
      voice('triangle', hz(midi), time, duration, 0.28, out, 0.01);
      voice('square', hz(midi), time, duration * 0.8, 0.045, out, 0.01, 420);
    },
    pluck(time, midi, out) {
      voice('triangle', hz(midi), time, 0.34, 0.15, out, 0.004);
      voice('square', hz(midi + 12), time, 0.12, 0.025, out, 0.004, 2600);
    },
    stab(time, midi, out) {
      voice('triangle', hz(midi), time, 0.2, 0.05, out, 0.008);
      voice('sine', hz(midi + 12), time, 0.16, 0.022, out, 0.008);
    },
    pad(time, notes, duration, out) {
      for (const midi of notes) {
        for (const detune of [-6, 6]) {
          const osc = voice('sawtooth', hz(midi), time, duration, 0.018, out, duration * 0.35, 950);
          osc.detune.value = detune;
        }
      }
    },
  };

  /* ----------------------------------------------------------- scheduler */

  function barLength(track) {
    return (60 / track.bpm) * 4;
  }

  function scheduleBar(playing) {
    const { track, bus, drums, send, bar, nextTime } = playing;
    const step = barLength(track) / 16;
    const chord = track.chords[bar % track.chords.length];
    const melody = track.pluck[Math.floor(bar / 2) % track.pluck.length];
    const rest = bar % 16 >= 12; // every so often the melody takes a breath

    instruments.pad(nextTime, chord.map((n) => track.root + n), barLength(track) * 1.05, bus);
    for (let i = 0; i < 16; i++) {
      // jazz swings the off-beat eighths; the other tracks swing sixteenths
      const late = track.swing8 ? (i % 4 === 2 ? step * track.swing : 0) : (i % 2 ? step * track.swing : 0);
      const time = nextTime + i * step + late;
      if (track.kick[i] === 'x' && !(track.soft && i % 8)) instruments.kick(time, track.soft ? drums : bus);
      if (track.snare[i] === 'x') instruments.snare(time, track.soft ? drums : bus);
      if (track.comp && track.comp[i] === 'x') {
        for (const n of chord) instruments.stab(time, track.root + n, bus);
      }
      if (track.hat[i] === 'x') instruments.hat(time, bus);
      const b = track.bass[i];
      if (b !== '.') {
        const offset = [chord[0], chord[0] + 7, chord[0] + 12, chord[1], chord[chord.length - 1] - 1][+b];
        instruments.bass(time, track.root - 24 + offset, step * 2.6, bus);
      }
      const p = melody[i];
      if (p !== '.' && !rest) {
        const n = +p;
        const midi = track.root + chord[n % 3] + (n >= 3 ? 12 : 0);
        instruments.pluck(time, midi, bus);
        if (send) instruments.pluck(time, midi, send);
      }
    }
  }

  function startTrack(name) {
    const track = TRACKS[name];
    const now = ctx.currentTime;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, now);
    bus.gain.exponentialRampToValueAtTime(1, now + 0.9);
    bus.connect(master);
    const nodes = [bus];
    let send = null;
    if (track.echo) {
      send = ctx.createGain();
      send.gain.value = track.echo;
      const delay = ctx.createDelay(2);
      const feedback = ctx.createGain();
      delay.delayTime.value = (60 / track.bpm) * 0.75;
      feedback.gain.value = 0.34;
      send.connect(delay);
      delay.connect(feedback).connect(delay);
      delay.connect(bus);
      nodes.push(send, delay, feedback);
    }
    const drums = ctx.createGain();   // quieter, for brushed drums
    drums.gain.value = 0.4;
    drums.connect(bus);
    nodes.push(drums);
    current = { name, track, bus, drums, send, nodes, nextTime: now + 0.08, bar: 0 };
  }

  function stopTrack() {
    if (!current) return;
    const { bus, nodes } = current;
    const now = ctx.currentTime;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setValueAtTime(Math.max(0.0001, bus.gain.value), now);
    bus.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);
    setTimeout(() => nodes.forEach((node) => node.disconnect()), 900); // frees the echo loop too
    current = null;
  }

  function tick() {
    if (muted || !ctx || ctx.state !== 'running') return;
    if (wanted === 'silence') {
      stopTrack();
      return;
    }
    if (!current || current.name !== wanted) {
      stopTrack();
      startTrack(wanted);
    }
    // If the tab slept, do not try to catch up on missed bars.
    if (current.nextTime < ctx.currentTime) current.nextTime = ctx.currentTime + 0.08;
    // One bar at a time, a little before it is needed (timers slow down in hidden tabs).
    if (current.nextTime < ctx.currentTime + 1.2) {
      scheduleBar(current);
      current.nextTime += barLength(current.track);
      current.bar += 1;
    }
  }

  // Call from a click or key press.
  function start() {
    ctx = SFX.context();
    if (!ctx) return;
    SFX.unlock();
    if (!master) {
      master = ctx.createGain();
      master.gain.value = 0.32;
      master.connect(ctx.destination);
    }
    if (!timer) timer = setInterval(tick, 100);
  }

  function play(name) {
    if (name === 'silence' || TRACKS[name]) wanted = name;
  }

  function setMuted(value) {
    muted = !!value;
    write(muted ? 'off' : 'on');
    if (muted && ctx) stopTrack();
  }

  return {
    start, play, setMuted,
    isMuted: () => muted,
    current: () => wanted,
    tracks: Object.keys(TRACKS),
  };
})();
