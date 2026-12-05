/*
 * What every arcade game shares: the page around the canvas, input, the loop,
 * sound helpers, particles, and the run with the server. A game gives a score
 * to the server when it ends; the server decides what it is worth.
 *
 * Kit.start({ id, title, width, height, track, help, reset(), update(dt),
 *             draw(g, time), key(code), down(x, y, id), move(x, y, id), up(x, y, id) })
 */
window.Kit = (() => {
  'use strict';

  const { el, api } = Net;
  const STEP = 1 / 60;
  const fmt = (n) => Math.floor(n).toLocaleString('en-US');

  let game = null;
  let canvas = null;
  let g = null;
  let stage = null;
  let screen = null;
  let state = 'menu';            // menu, starting, playing, paused, over
  let score = 0;
  let time = 0;
  let run = null;
  let user = null;
  let board = { top: [], best: 0, today: 0, cap: 600 };
  let view = { scale: 1, dpr: 1 };
  let last = 0;
  let spare = 0;
  let particles = [];
  let floats = [];
  let shaking = 0;
  let note = '';
  const stats = {};

  const keys = new Set();
  const pointers = new Map();    // id -> { x, y, sx, sy }
  const mouse = { x: 0, y: 0, down: false, seen: false };

  /* ---------------------------------------------------------------- sound */

  let out = null;
  function audio() {
    const ctx = SFX.context();
    if (!ctx || ctx.state !== 'running' || SFX.isMuted()) return null;
    if (!out) {
      out = ctx.createGain();
      out.gain.value = 0.5;
      out.connect(ctx.destination);
    }
    return ctx;
  }
  function tone({ freq, to, type = 'sine', duration = 0.12, volume = 0.2, delay = 0 }) {
    const ctx = audio();
    if (!ctx) return;
    const at = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, at + duration);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + duration + 0.03);
  }
  function noise({ duration = 0.1, volume = 0.2, type = 'lowpass', freq = 1200, to, delay = 0 }) {
    const ctx = audio();
    if (!ctx) return;
    const at = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = SFX.noise();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, at);
    if (to) filter.frequency.exponentialRampToValueAtTime(to, at + duration);
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    source.connect(filter).connect(gain).connect(out);
    source.start(at, Math.random() * 0.4);
    source.stop(at + duration + 0.02);
  }

  /* -------------------------------------------------------------- effects */

  function burst(x, y, color, count = 10, speed = 180) {
    for (let i = 0; i < count && particles.length < 500; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random() * 0.7);
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, color, age: 0, life: 0.3 + Math.random() * 0.35, size: 2 + Math.random() * 3 });
    }
  }
  const float = (x, y, text, color = '#ffffff', size = 18) => floats.push({ x, y, text, color, size, age: 0 });
  const shake = (amount) => { shaking = Math.max(shaking, amount); };

  function updateEffects(dt) {
    for (const p of particles) {
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
    }
    particles = particles.filter((p) => p.age < p.life);
    for (const f of floats) f.age += dt;
    floats = floats.filter((f) => f.age < 0.9);
    shaking = Math.max(0, shaking - dt * 30);
  }
  function drawEffects() {
    for (const p of particles) {
      g.globalAlpha = 1 - p.age / p.life;
      g.fillStyle = p.color;
      g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    for (const f of floats) {
      g.globalAlpha = Math.min(1, (0.9 - f.age) * 3);
      Art.label(g, f.text, f.x, f.y - f.age * 40, { size: f.size, fill: f.color });
    }
    g.globalAlpha = 1;
  }

  // The player's own character, feet at (x, y).
  function hero(c, x, y, scale, options = {}) {
    const look = user
      ? { color: user.color, hat: user.hat, wear: user.wear || {} }
      : { color: '#58a8ff', hat: 'none', wear: {} };
    c.save();
    c.translate(x, y);
    c.scale(scale, scale);
    Wear.avatar(c, 0, 0, look, { pet: false, t: time, ...options });
    c.restore();
  }

  /* ------------------------------------------------------------------ HUD */

  function hud() {
    const set = (key, value) => { if (stats[key].textContent !== value) stats[key].textContent = value; };
    set('score', fmt(score));
    set('best', fmt(Math.max(board.best, state === 'menu' ? 0 : score)));
    set('coins', user ? fmt(user.coins) : '-');
  }

  /* -------------------------------------------------------------- screens */

  function leaderboard() {
    const rows = board.top.map((row, i) => el('li', { class: user && row.name === user.name ? 'me' : '' },
      el('i', { text: String(i + 1) }), el('span', { text: row.name }), el('b', { text: fmt(row.score) })));
    return el('div', { class: 'k-board' }, el('h3', { text: 'Leaderboard' }),
      rows.length ? el('ol', {}, rows) : el('p', { text: 'No scores yet.' }),
      user ? el('p', { text: `Coins from games today: ${fmt(board.today)} of ${fmt(board.cap)}` }) : null);
  }

  const goButton = (text, onclick, extra = '') => el('button', { type: 'button', class: 'k-go ' + extra, text, onclick });
  const backLink = (text = 'Back') => el('a', { class: 'k-go quiet', text, href: `/#/game/${game.id}` });

  function show(...content) {
    screen.replaceChildren(el('div', { class: 'k-card' }, ...content));
    screen.hidden = false;
    const button = screen.querySelector('button.k-go');
    if (button) button.focus();
  }
  const hide = () => { screen.hidden = true; if (document.activeElement) document.activeElement.blur(); };

  function menu() {
    state = 'menu';
    const cover = el('img', { class: 'k-cover', alt: '', src: Covers.url(game.id, 640) });
    const portrait = window.innerHeight > window.innerWidth && game.width > game.height;
    show(el('h2', { text: game.title }),
      el('div', { class: 'k-columns' },
        el('div', {}, cover, el('ul', { class: 'k-help' }, game.help.map((line) => el('li', { text: line })))),
        leaderboard()),
      portrait ? el('p', { class: 'k-note', text: 'Turn your phone sideways for a bigger view.' }) : null,
      user ? null : el('p', { class: 'k-note' }, el('a', { class: 'k-btn', href: '/#/login', text: 'Log in' }), ' to save scores and earn coins.'),
      note ? el('p', { class: 'k-note', text: note }) : null,
      el('div', { class: 'k-row' }, goButton('Play', play), backLink()));
  }

  function pause() {
    if (state !== 'playing') return;
    state = 'paused';
    keys.clear();
    pointers.clear();
    mouse.down = false;
    Music.play('silence');
    show(el('h2', { text: 'Paused' }),
      el('p', { class: 'k-big', text: fmt(score) }),
      el('div', { class: 'k-row' }, goButton('Resume', resume), goButton('End run', () => over('Run ended.'), 'quiet'), backLink('Leave')));
    if (game.paused) game.paused(true);
  }
  function resume() {
    if (state !== 'paused') return;
    state = 'playing';
    hide();
    Music.play(game.track || 'silence');
    if (game.paused) game.paused(false);
  }

  async function play() {
    if (state === 'starting' || state === 'playing') return;
    state = 'starting';
    SFX.unlock();
    Music.start();
    note = '';
    run = null;
    if (user) {
      try {
        run = (await api('/api/arcade/start', { game: game.id })).run;
      } catch (err) {
        note = err.message;
        if (err.status === 403) { menu(); return; }
      }
    }
    score = 0;
    time = 0;
    spare = 0;
    particles = [];
    floats = [];
    shaking = 0;
    keys.clear();
    pointers.clear();
    mouse.down = false;
    game.reset();
    state = 'playing';
    Music.play(game.track || 'silence');
    hide();
  }

  async function over(reason = '') {
    if (state !== 'playing' && state !== 'paused') return;
    state = 'over';
    keys.clear();
    pointers.clear();
    mouse.down = false;
    const final = Math.floor(score);
    const finished = run;
    run = null;
    Music.play('silence');
    tone({ freq: 330, to: 110, type: 'triangle', duration: 0.6, volume: 0.22 });

    const result = el('div', {}, el('p', { class: 'k-note', text: finished ? 'Saving your score' : (user ? 'This run was not saved.' : 'Log in to save scores and earn coins.') }));
    const side = el('div', {}, leaderboard());
    const again = goButton('Play again', play);
    // a short wait stops a held key from skipping the result
    again.disabled = true;
    setTimeout(() => {
      again.disabled = false;
      if (state === 'over') again.focus();
    }, 700);
    setTimeout(() => {
      if (state !== 'over') return;
      show(el('h2', { text: reason || 'Run over' }),
        el('div', { class: 'k-columns' }, el('div', { style: 'text-align:center' }, el('p', { class: 'k-big', text: fmt(final) }), result), side),
        el('div', { class: 'k-row' }, again, backLink()));
    }, 500);

    if (!finished) return;
    try {
      const reply = await api('/api/arcade/finish', { run: finished, score: final });
      board = reply;
      if (user) user.coins = reply.coins;
      result.replaceChildren(
        ...[reply.record ? el('span', { class: 'k-tag', text: 'New best' }) : null,
          el('p', { class: 'k-note', text: reply.reward ? `You earned ${fmt(reply.reward)} coins.` : (reply.today >= reply.cap ? 'You have reached today\'s coin limit for games.' : 'No coins for this run.') })].filter(Boolean));
      side.replaceChildren(leaderboard());
    } catch (err) {
      result.replaceChildren(el('p', { class: 'k-note', text: err.message }));
    }
  }

  /* ------------------------------------------------------------- the loop */

  function resize() {
    const w = stage.clientWidth - 8;
    const h = stage.clientHeight - 8;
    const scale = Math.max(0.1, Math.min(w / game.width, h / game.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.style.width = Math.floor(game.width * scale) + 'px';
    canvas.style.height = Math.floor(game.height * scale) + 'px';
    canvas.width = Math.floor(game.width * scale * dpr);
    canvas.height = Math.floor(game.height * scale * dpr);
    view = { scale, dpr };
  }

  function frame(now) {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (state === 'playing') {
      spare += dt;
      while (spare >= STEP && state === 'playing') {
        spare -= STEP;
        time += STEP;
        game.update(STEP, time);
      }
    }
    if (state !== 'paused') updateEffects(dt);
    const k = canvas.width / game.width;
    g.setTransform(k, 0, 0, k, 0, 0);
    if (shaking > 0 && state === 'playing') g.translate((Math.random() - 0.5) * shaking, (Math.random() - 0.5) * shaking);
    game.draw(g, state === 'playing' ? time : now / 1000);
    drawEffects();
    hud();
    requestAnimationFrame(frame);
  }

  /* ---------------------------------------------------------------- input */

  function point(event) {
    const box = canvas.getBoundingClientRect();
    return { x: ((event.clientX - box.left) / box.width) * game.width, y: ((event.clientY - box.top) / box.height) * game.height };
  }

  function listen() {
    canvas.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      SFX.unlock();
      if (state !== 'playing' || event.button > 0) return;
      try { canvas.setPointerCapture(event.pointerId); } catch { /* already gone */ }
      const p = point(event);
      pointers.set(event.pointerId, { ...p, sx: p.x, sy: p.y, touch: event.pointerType === 'touch' });
      Object.assign(mouse, p, { down: true, seen: event.pointerType !== 'touch' });
      if (game.down) game.down(p.x, p.y, event.pointerId, event.pointerType);
    });
    canvas.addEventListener('pointermove', (event) => {
      const p = point(event);
      if (event.pointerType !== 'touch') Object.assign(mouse, p, { seen: true });
      const held = pointers.get(event.pointerId);
      if (held) Object.assign(held, p);
      if (state === 'playing' && game.move) game.move(p.x, p.y, event.pointerId, event.pointerType);
    });
    const lift = (event) => {
      const p = point(event);
      const held = pointers.get(event.pointerId);
      pointers.delete(event.pointerId);
      if (event.pointerType !== 'touch') mouse.down = false;
      if (held && state === 'playing' && game.up) game.up(p.x, p.y, event.pointerId, event.type === 'pointercancel');
    };
    canvas.addEventListener('pointerup', lift);
    canvas.addEventListener('pointercancel', lift);
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());

    window.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      SFX.unlock();
      if (state === 'playing') {
        if (event.code === 'Escape' || event.code === 'KeyP') { pause(); return; }
        if (/^(Arrow|Space)/.test(event.code)) event.preventDefault();
        keys.add(event.code);
        if (!event.repeat && game.key) game.key(event.code);
      } else if (state === 'paused' && (event.code === 'Escape' || event.code === 'KeyP')) {
        resume();
      }
    });
    window.addEventListener('keyup', (event) => {
      keys.delete(event.code);
      if (state === 'playing' && game.release) game.release(event.code);
    });
    window.addEventListener('blur', () => { keys.clear(); pause(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
    window.addEventListener('resize', resize);
  }

  /* ---------------------------------------------------------------- start */

  function toggle(label, isOff, flip) {
    const node = el('button', { type: 'button', class: 'k-btn', text: label });
    const draw = () => node.setAttribute('aria-pressed', String(!isOff()));
    node.addEventListener('click', () => { SFX.unlock(); flip(); draw(); node.blur(); });
    draw();
    return node;
  }

  async function start(config) {
    game = config;
    document.title = `${game.title} - Excalibur`;
    const stat = (key, label) => el('span', {}, label + ' ', (stats[key] = el('b', { text: '0' })));
    canvas = el('canvas', { role: 'img', 'aria-label': `${game.title} playing field` });
    g = canvas.getContext('2d');
    screen = el('div', { class: 'k-screen' });
    stage = el('main', { class: 'k-stage' }, canvas, screen);
    document.body.append(
      el('header', { class: 'k-top' },
        el('a', { class: 'k-btn', href: `/#/game/${game.id}`, text: 'Back' }),
        el('h1', { text: game.title }),
        el('div', { class: 'k-stats' }, stat('score', 'Score'), stat('best', 'Best'), stat('coins', 'Coins')),
        toggle('Music', () => Music.isMuted(), () => Music.setMuted(!Music.isMuted())),
        toggle('Sound', () => SFX.isMuted(), () => SFX.setMuted(!SFX.isMuted())),
        el('button', { type: 'button', class: 'k-btn', text: 'Pause', onclick: (event) => { event.currentTarget.blur(); if (state === 'paused') resume(); else pause(); } })),
      stage);
    resize();
    listen();
    game.reset();
    try {
      user = (await api('/api/me')).user;
      board = await api('/api/arcade/top?game=' + game.id);
    } catch (err) {
      note = err.message;
    }
    resize();
    menu();
    requestAnimationFrame((now) => { last = now; requestAnimationFrame(frame); });
  }

  return {
    start, over, tone, noise, burst, float, shake, hero, keys, pointers, mouse,
    add: (points) => { if (state === 'playing') score += points; },
    get score() { return score; },
    get time() { return time; },
    get playing() { return state === 'playing'; },
  };
})();
