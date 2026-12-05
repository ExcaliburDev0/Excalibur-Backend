/*
 * Beat Line: four lanes. The track is written on the spot and its backing is
 * played from the same clock as the notes, so the two never drift apart.
 */
(() => {
  'use strict';

  const W = 520;
  const H = 720;
  const LANES = 4;
  const LANE = 112;
  const LEFT = (W - LANE * LANES) / 2;
  const LINE = 610;
  const BPM = 118;
  const BEAT = 60 / BPM;
  const FALL = 1.55;               // seconds a note is on screen before the line
  const PERFECT = 0.06;
  const GOOD = 0.13;
  const LENGTH = 180;              // a set lasts three minutes
  const KEYS = { KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3, ArrowLeft: 0, ArrowDown: 1, ArrowUp: 2, ArrowRight: 3 };
  const COLORS = ['#ff6a8f', '#ffc04a', '#58d8ff', '#8cf08a'];
  const PITCH = [392, 440, 523, 587];
  const ROOTS = [110, 87.3, 130.8, 98];      // A, F, C, G

  let clock;          // seconds into the set
  let notes;
  let written;        // beats already turned into notes
  let streak;
  let best;
  let health;
  let hits;
  let total;
  let lit;
  let verdict;
  let lane;           // the lane the last note went to

  function reset() {
    clock = -2.4;
    notes = [];
    written = 0;
    streak = 0;
    best = 0;
    health = 100;
    hits = 0;
    total = 0;
    lit = [0, 0, 0, 0];
    verdict = { text: '', for: 0, color: '#fff' };
    lane = 1;
  }

  // A different lane from the last one, usually a neighbour so it can be played.
  function nextLane() {
    const step = Math.random() < 0.7 ? 1 : 2;
    let to = lane + (Math.random() < 0.5 ? -step : step);
    if (to < 0) to = lane + step;
    if (to >= LANES) to = lane - step;
    lane = to;
    return to;
  }

  // Write one beat of notes. It gets denser, but never past two a beat.
  function writeBeat(beat) {
    const t = beat * BEAT;
    if (t > LENGTH) return;
    const level = Math.min(1, t / 140);
    if (beat % 16 === 15) return;                       // a breath every four bars
    const roll = Math.random();
    if (roll < 0.12 + level * 0.5) {
      notes.push({ t, lane: nextLane() }, { t: t + BEAT / 2, lane: nextLane() });
      total += 2;
    } else if (beat % 8 === 0 && level > 0.2) {
      const a = nextLane();
      notes.push({ t, lane: a }, { t, lane: (a + 2) % LANES });
      total += 2;
    } else if (roll < 0.88 + level * 0.12 || beat % 4 === 0) {
      notes.push({ t, lane: nextLane() });
      total += 1;
    }
  }

  // Drums and bass for one beat, scheduled slightly ahead.
  function backing(beat, delay) {
    if (delay < 0) return;
    if (beat < 0) {                                     // count-in clicks
      Kit.tone({ freq: 880, type: 'square', duration: 0.05, volume: 0.08, delay });
      return;
    }
    const bar = Math.floor(beat / 4);
    const root = ROOTS[Math.floor(bar / 2) % ROOTS.length];
    Kit.tone({ freq: 150, to: 45, duration: 0.2, volume: 0.42, delay });
    if (beat % 2 === 1) Kit.noise({ duration: 0.13, volume: 0.17, type: 'bandpass', freq: 1900, delay });
    for (const half of [0, 0.5]) {
      Kit.noise({ duration: 0.04, volume: half ? 0.08 : 0.05, type: 'highpass', freq: 7000, delay: delay + half * BEAT });
      Kit.tone({ freq: half ? root * 2 : root, type: 'triangle', duration: BEAT * 0.42, volume: 0.2, delay: delay + half * BEAT });
    }
    if (beat % 4 === 0) {
      for (const k of [2, 2.4, 3]) Kit.tone({ freq: root * k, type: 'sine', duration: BEAT * 3.4, volume: 0.035, delay });
    }
  }

  function judge(text, color) {
    verdict = { text, color, for: 0.6 };
  }

  const multiplier = () => 1 + Math.min(1, Math.floor(streak / 10) * 0.2);

  function press(i) {
    lit[i] = 0.16;
    let found = null;
    for (const n of notes) {
      if (n.lane !== i || n.done || Math.abs(n.t - clock) > GOOD) continue;
      if (!found || Math.abs(n.t - clock) < Math.abs(found.t - clock)) found = n;
    }
    if (!found) {
      Kit.noise({ duration: 0.05, volume: 0.08, freq: 400 });
      if (clock > 0) { streak = 0; health -= 2; }
      return;
    }
    found.done = true;
    const perfect = Math.abs(found.t - clock) <= PERFECT;
    streak += 1;
    best = Math.max(best, streak);
    hits += 1;
    health = Math.min(100, health + (perfect ? 2 : 1));
    Kit.add(Math.round((perfect ? 30 : 18) * multiplier()));
    judge(perfect ? 'Perfect' : 'Good', perfect ? '#ffd45c' : '#bfe8ff');
    Kit.tone({ freq: PITCH[i], type: 'square', duration: 0.12, volume: 0.07 });
    Kit.tone({ freq: PITCH[i] * 2, type: 'triangle', duration: 0.18, volume: 0.1 });
    Kit.burst(LEFT + LANE * i + LANE / 2, LINE, COLORS[i], perfect ? 14 : 7, 220);
    if (streak && streak % 25 === 0) Kit.float(W / 2, 260, `${streak} streak`, '#ffc933', 28);
  }

  function update(dt) {
    clock += dt;
    // notes are written far enough ahead to be seen falling
    while (written * BEAT < clock + FALL + 0.5 && written * BEAT <= LENGTH) writeBeat(written++);
    const beat = Math.floor((clock + 0.25) / BEAT);
    const before = Math.floor((clock - dt + 0.25) / BEAT);
    if (beat !== before && beat * BEAT <= LENGTH) backing(beat, beat * BEAT - clock);

    for (const n of notes) {
      if (n.done || clock - n.t <= GOOD) continue;
      n.done = true;
      n.missed = true;
      streak = 0;
      health -= 9;
      judge('Miss', '#ff7a8a');
    }
    notes = notes.filter((n) => clock - n.t < 0.5);
    lit = lit.map((v) => Math.max(0, v - dt));
    verdict.for = Math.max(0, verdict.for - dt);

    if (health <= 0) Kit.over('Set stopped');
    else if (clock > LENGTH + 1.5) {
      Kit.add(500);
      Kit.over('Set complete');
    }
  }

  function draw(g, time) {
    const pulse = Kit.time && clock > 0 ? Math.max(0, 1 - ((clock % BEAT) / BEAT) * 2) : 0;
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#0b0a1c');
    sky.addColorStop(1, '#221340');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    Art.glow(g, W / 2, 60, 300, '#7a48ff', 0.14 + pulse * 0.1);

    for (let i = 0; i < LANES; i++) {
      const x = LEFT + i * LANE;
      g.fillStyle = i % 2 ? 'rgba(255,255,255,0.035)' : 'rgba(255,255,255,0.06)';
      g.fillRect(x, 0, LANE, H);
      if (lit[i] > 0) {
        const beam = g.createLinearGradient(0, 300, 0, LINE);
        beam.addColorStop(0, 'rgba(255,255,255,0)');
        beam.addColorStop(1, COLORS[i]);
        g.globalAlpha = lit[i] * 3.5;
        g.fillStyle = beam;
        g.fillRect(x, 300, LANE, LINE - 300);
        g.globalAlpha = 1;
      }
      Art.box(g, x + 10, LINE - 17, LANE - 20, 34, 11, lit[i] > 0 ? COLORS[i] : '#17142c', 3);
      Art.label(g, 'DFJK'[i], x + LANE / 2, LINE + 52, { size: 22, fill: COLORS[i] });
    }
    g.fillStyle = `rgba(255,255,255,${0.5 + pulse * 0.4})`;
    g.fillRect(LEFT, LINE - 1.5, LANE * LANES, 3);

    if (!notes) return;
    for (const n of notes) {
      if (n.done && !n.missed) continue;
      const y = LINE - ((n.t - clock) / FALL) * (LINE + 30);
      if (y < -30) continue;
      const x = LEFT + n.lane * LANE;
      g.globalAlpha = n.missed ? 0.3 : 1;
      Art.box(g, x + 13, y - 14, LANE - 26, 28, 10, COLORS[n.lane], 3);
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.fillRect(x + 24, y - 9, LANE - 48, 5);
      g.globalAlpha = 1;
    }

    if (!Kit.time) return;
    g.fillStyle = 'rgba(255,255,255,0.14)';
    g.fillRect(LEFT, 18, LANE * LANES, 10);
    g.fillStyle = health > 35 ? '#8cf08a' : '#ff6a7a';
    g.fillRect(LEFT, 18, LANE * LANES * Math.max(0, health) / 100, 10);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.fillRect(LEFT, 32, LANE * LANES * Math.max(0, Math.min(1, clock / LENGTH)), 3);
    if (streak > 1) {
      Art.label(g, String(streak), W / 2, 120, { size: 56, fill: '#ffffff' });
      Art.label(g, `streak  x${multiplier().toFixed(1)}`, W / 2, 158, { size: 16, fill: '#c8bcf0' });
    }
    if (verdict.for > 0) Art.label(g, verdict.text, W / 2, LINE - 90, { size: 30 + verdict.for * 8, fill: verdict.color });
    if (clock < 0) Art.label(g, clock < -0.6 ? 'Get ready' : 'Go', W / 2, 330, { size: 40 });
  }

  const laneAt = (x) => Math.max(0, Math.min(LANES - 1, Math.floor((x - LEFT) / LANE)));

  Kit.start({
    id: 'beatline',
    title: 'Beat Line',
    width: W,
    height: H,
    help: ['D F J K (or the arrow keys) for the four lanes. Tap them on touch.', 'Hit each note as it crosses the line.', 'Streaks multiply your score. Too many misses ends the set.', 'Turn sound on: the beat is the guide.'],
    reset,
    update,
    draw,
    key(code) { if (code in KEYS) press(KEYS[code]); },
    down(x) { press(laneAt(x)); },
  });
})();
