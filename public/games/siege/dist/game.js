/* Neon Siege: a twin-stick shooter in a closed arena, wave after wave. */
(() => {
  'use strict';

  const W = 960;
  const H = 600;
  const TAU = Math.PI * 2;
  const WEAPONS = {
    blaster: { name: 'Blaster', gap: 0.17, spread: [0], pierce: 0, color: '#8ff4ff' },
    spread: { name: 'Spread', gap: 0.24, spread: [-0.22, 0, 0.22], pierce: 0, color: '#ffd45c' },
    rapid: { name: 'Rapid', gap: 0.08, spread: [0], pierce: 0, color: '#7dff9b' },
    pierce: { name: 'Lance', gap: 0.22, spread: [0], pierce: 3, color: '#ff8ad8' },
  };
  const KINDS = {
    chaser: { r: 14, hp: 1, speed: 105, points: 10, color: '#ff5f7e', sides: 4 },
    darter: { r: 11, hp: 1, speed: 175, points: 15, color: '#ffb13d', sides: 3 },
    brute: { r: 22, hp: 5, speed: 62, points: 30, color: '#b46bff', sides: 6 },
    gunner: { r: 15, hp: 2, speed: 80, points: 25, color: '#52e0a8', sides: 5 },
    boss: { r: 52, hp: 70, speed: 52, points: 250, color: '#ff3b5c', sides: 8 },
  };

  let player;
  let enemies;
  let shots;
  let enemyShots;
  let drops;
  let pending;      // enemy kinds still to arrive this wave
  let wave;
  let spawnIn;
  let restFor;
  let banner;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  function reset() {
    player = { x: W / 2, y: H / 2, hp: 5, safe: 1, cool: 0, aim: 0, weapon: 'blaster', weaponFor: 0, dash: 0, dashCool: 0, dx: 0, dy: 1, walk: 0, moving: false };
    enemies = [];
    shots = [];
    enemyShots = [];
    drops = [];
    pending = [];
    wave = 0;
    restFor = 1;
    spawnIn = 0;
    banner = { text: '', for: 0 };
  }

  function nextWave() {
    wave += 1;
    banner = { text: wave % 5 === 0 ? `Wave ${wave}: heavy` : `Wave ${wave}`, for: 1.8 };
    const count = 5 + wave * 2;
    const pool = ['chaser', 'chaser', 'chaser'];
    if (wave >= 2) pool.push('darter');
    if (wave >= 3) pool.push('gunner');
    if (wave >= 4) pool.push('brute');
    pending = Array.from({ length: Math.min(count, 40) }, () => pick(pool));
    if (wave % 5 === 0) pending.unshift('boss');
    Kit.tone({ freq: 220, to: 440, type: 'sawtooth', duration: 0.35, volume: 0.1 });
  }

  // Enemies come in from the edges, away from the player.
  function spawn(kind) {
    let x = 0;
    let y = 0;
    for (let i = 0; i < 12; i++) {
      const side = Math.floor(Math.random() * 4);
      x = side === 0 ? 24 : side === 1 ? W - 24 : 40 + Math.random() * (W - 80);
      y = side === 2 ? 24 : side === 3 ? H - 24 : 40 + Math.random() * (H - 80);
      if (Math.hypot(x - player.x, y - player.y) > 260) break;
    }
    const k = KINDS[kind];
    const tough = kind === 'boss' ? 1 + (wave / 5 - 1) * 0.5 : 1 + Math.floor(wave / 7);
    enemies.push({ kind, x, y, hp: k.hp * tough, max: k.hp * tough, born: 0.6, cool: 1 + Math.random(), flash: 0, spin: Math.random() * TAU });
  }

  // The first touch on each half of the screen becomes a stick.
  function sticks() {
    let move = null;
    let aim = null;
    for (const p of Kit.pointers.values()) {
      if (!p.touch) continue;
      if (p.sx < W / 2) move = move || p;
      else aim = aim || p;
    }
    return { move, aim };
  }

  function fire() {
    const w = WEAPONS[player.weapon];
    player.cool = w.gap;
    for (const off of w.spread) {
      const a = player.aim + off;
      shots.push({ x: player.x + Math.cos(a) * 20, y: player.y + Math.sin(a) * 20, vx: Math.cos(a) * 620, vy: Math.sin(a) * 620, pierce: w.pierce, color: w.color, hit: new Set(), life: 1.2 });
    }
    Kit.tone({ freq: player.weapon === 'pierce' ? 520 : 760, to: 260, type: 'square', duration: 0.07, volume: 0.045 });
  }

  function hurt() {
    if (player.safe > 0) return;
    player.hp -= 1;
    player.safe = 1.3;
    Kit.shake(14);
    Kit.burst(player.x, player.y, '#ff5f7e', 24, 260);
    Kit.noise({ duration: 0.3, volume: 0.3, freq: 900, to: 90 });
    if (player.hp <= 0) Kit.over(`Down on wave ${wave}`);
  }

  function kill(enemy) {
    const k = KINDS[enemy.kind];
    Kit.add(k.points);
    Kit.burst(enemy.x, enemy.y, k.color, enemy.kind === 'boss' ? 80 : 14, enemy.kind === 'boss' ? 380 : 200);
    Kit.float(enemy.x, enemy.y - k.r, `+${k.points}`, '#ffffff', 14);
    Kit.noise({ duration: enemy.kind === 'boss' ? 0.8 : 0.14, volume: enemy.kind === 'boss' ? 0.4 : 0.12, freq: 1500, to: 120 });
    if (enemy.kind === 'boss') Kit.shake(22);
    const roll = Math.random();
    if (enemy.kind === 'boss' || roll < 0.06) drops.push({ x: enemy.x, y: enemy.y, kind: pick(['spread', 'rapid', 'pierce']), life: 9 });
    if (enemy.kind === 'boss' || (roll > 0.975 && player.hp < 5)) drops.push({ x: enemy.x + 20, y: enemy.y, kind: 'heal', life: 9 });
  }

  function update(dt) {
    const touch = sticks();
    let mx = (Kit.keys.has('KeyD') || Kit.keys.has('ArrowRight') ? 1 : 0) - (Kit.keys.has('KeyA') || Kit.keys.has('ArrowLeft') ? 1 : 0);
    let my = (Kit.keys.has('KeyS') || Kit.keys.has('ArrowDown') ? 1 : 0) - (Kit.keys.has('KeyW') || Kit.keys.has('ArrowUp') ? 1 : 0);
    if (touch.move) {
      mx = clamp((touch.move.x - touch.move.sx) / 45, -1, 1);
      my = clamp((touch.move.y - touch.move.sy) / 45, -1, 1);
    }
    const length = Math.hypot(mx, my);
    if (length > 1) { mx /= length; my /= length; }
    player.moving = length > 0.1;
    if (player.moving) { player.dx = mx; player.dy = my; player.walk += dt * 14; }
    player.dash = Math.max(0, player.dash - dt);
    player.dashCool = Math.max(0, player.dashCool - dt);
    const speed = player.dash > 0 ? 720 : 235;
    const vx = player.dash > 0 ? player.dx : mx;
    const vy = player.dash > 0 ? player.dy : my;
    player.x = clamp(player.x + vx * speed * dt, 20, W - 20);
    player.y = clamp(player.y + vy * speed * dt, 24, H - 18);

    let shooting = false;
    if (touch.aim) {
      const ax = touch.aim.x - touch.aim.sx;
      const ay = touch.aim.y - touch.aim.sy;
      if (Math.hypot(ax, ay) > 8) { player.aim = Math.atan2(ay, ax); shooting = true; }
    } else if (Kit.mouse.seen) {
      player.aim = Math.atan2(Kit.mouse.y - player.y, Kit.mouse.x - player.x);
      shooting = Kit.mouse.down;
    }
    player.cool -= dt;
    if (shooting && player.cool <= 0) fire();
    player.safe = Math.max(0, player.safe - dt);
    if (player.weaponFor > 0) {
      player.weaponFor -= dt;
      if (player.weaponFor <= 0) player.weapon = 'blaster';
    }

    // waves
    if (pending.length) {
      spawnIn -= dt;
      if (spawnIn <= 0) {
        spawn(pending.shift());
        spawnIn = Math.max(0.34, 1.05 - wave * 0.06);
      }
    } else if (!enemies.length) {
      restFor -= dt;
      if (restFor <= 0) {
        if (wave) Kit.add(wave * 10);
        nextWave();
        restFor = 2;
      }
    }
    banner.for = Math.max(0, banner.for - dt);

    for (const s of shots) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= dt;
      for (const e of enemies) {
        if (s.life <= 0 || e.born > 0 || e.hp <= 0 || s.hit.has(e)) continue;
        if (Math.hypot(e.x - s.x, e.y - s.y) > KINDS[e.kind].r + 5) continue;
        s.hit.add(e);
        e.hp -= 1;
        e.flash = 0.08;
        Kit.burst(s.x, s.y, s.color, 3, 120);
        if (e.hp <= 0) kill(e);
        if (s.pierce-- <= 0) s.life = 0;
      }
    }
    shots = shots.filter((s) => s.life > 0 && s.x > -20 && s.x < W + 20 && s.y > -20 && s.y < H + 20);
    enemies = enemies.filter((e) => e.hp > 0);

    for (const e of enemies) {
      const k = KINDS[e.kind];
      e.spin += dt * (e.kind === 'boss' ? 0.8 : 2);
      e.flash = Math.max(0, e.flash - dt);
      if (e.born > 0) { e.born -= dt; continue; }
      const dx = player.x - e.x;
      const dy = player.y - e.y;
      const distance = Math.hypot(dx, dy) || 1;
      let toward = 1;
      if (e.kind === 'gunner') toward = distance > 250 ? 1 : distance < 180 ? -1 : 0;
      const pace = k.speed * (1 + Math.min(wave, 15) * 0.015);
      e.x = clamp(e.x + (dx / distance) * pace * toward * dt, 16, W - 16);
      e.y = clamp(e.y + (dy / distance) * pace * toward * dt, 16, H - 16);
      if (e.kind === 'gunner' || e.kind === 'boss') {
        e.cool -= dt;
        if (e.cool <= 0) {
          e.cool = e.kind === 'boss' ? 1.5 : 2.2;
          const base = Math.atan2(dy, dx);
          const fan = e.kind === 'boss' ? [-0.6, -0.3, 0, 0.3, 0.6] : [0];
          for (const off of fan) enemyShots.push({ x: e.x, y: e.y, vx: Math.cos(base + off) * 230, vy: Math.sin(base + off) * 230 });
          Kit.tone({ freq: 180, to: 90, type: 'sawtooth', duration: 0.12, volume: 0.06 });
        }
      }
      if (distance < k.r + 13 && player.dash <= 0) hurt();
    }
    // keep them from stacking on top of each other
    for (let i = 0; i < enemies.length; i++) {
      for (let j = i + 1; j < enemies.length; j++) {
        const a = enemies[i];
        const b = enemies[j];
        const need = (KINDS[a.kind].r + KINDS[b.kind].r) * 0.85;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 0.01;
        if (d >= need) continue;
        const push = (need - d) / 2;
        a.x -= (dx / d) * push; a.y -= (dy / d) * push;
        b.x += (dx / d) * push; b.y += (dy / d) * push;
      }
    }

    for (const s of enemyShots) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (player.dash <= 0 && Math.hypot(s.x - player.x, s.y - player.y) < 14) { s.dead = true; hurt(); }
    }
    enemyShots = enemyShots.filter((s) => !s.dead && s.x > -10 && s.x < W + 10 && s.y > -10 && s.y < H + 10);

    for (const d of drops) {
      d.life -= dt;
      if (Math.hypot(d.x - player.x, d.y - player.y) > 28) continue;
      d.life = 0;
      if (d.kind === 'heal') { player.hp = Math.min(5, player.hp + 1); Kit.float(d.x, d.y, '+1 health', '#7dff9b'); }
      else { player.weapon = d.kind; player.weaponFor = 10; Kit.float(d.x, d.y, WEAPONS[d.kind].name, WEAPONS[d.kind].color); }
      [520, 780, 1040].forEach((f, i) => Kit.tone({ freq: f, type: 'triangle', duration: 0.14, volume: 0.13, delay: i * 0.06 }));
    }
    drops = drops.filter((d) => d.life > 0);
  }

  function dash() {
    if (player.dashCool > 0) return;
    player.dash = 0.14;
    player.dashCool = 1.4;
    player.safe = Math.max(player.safe, 0.3);
    Kit.noise({ duration: 0.18, volume: 0.14, type: 'bandpass', freq: 500, to: 3000 });
  }

  /* -------------------------------------------------------------- drawing */

  function shape(g, x, y, r, sides, spin, color, hollow) {
    g.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = spin + (i / sides) * TAU;
      const px = x + Math.cos(a) * r;
      const py = y + Math.sin(a) * r;
      if (i) g.lineTo(px, py); else g.moveTo(px, py);
    }
    g.closePath();
    g.fillStyle = hollow ? 'rgba(10,8,24,0.85)' : color;
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = color;
    g.stroke();
  }

  function draw(g, time) {
    g.fillStyle = '#080a18';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(90,120,255,0.13)';
    g.lineWidth = 1;
    g.beginPath();
    for (let x = 0; x <= W; x += 40) { g.moveTo(x, 0); g.lineTo(x, H); }
    for (let y = 0; y <= H; y += 40) { g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();
    g.strokeStyle = '#4a5cff';
    g.lineWidth = 4;
    g.strokeRect(2, 2, W - 4, H - 4);

    for (const d of drops) {
      if (d.life < 2.5 && Math.floor(time * 8) % 2) continue;
      const color = d.kind === 'heal' ? '#7dff9b' : WEAPONS[d.kind].color;
      Art.glow(g, d.x, d.y, 26, color, 0.7);
      shape(g, d.x, d.y, 12, 4, time * 2, color, true);
      Art.label(g, d.kind === 'heal' ? '+' : WEAPONS[d.kind].name[0], d.x, d.y, { size: 13, fill: color, outline: 0 });
    }

    for (const e of enemies) {
      const k = KINDS[e.kind];
      const grow = e.born > 0 ? 1 - e.born / 0.6 : 1;
      Art.glow(g, e.x, e.y, k.r * 2.1, k.color, 0.4 * grow);
      g.globalAlpha = e.born > 0 ? 0.45 : 1;
      shape(g, e.x, e.y, k.r * (0.4 + grow * 0.6), k.sides, e.spin, e.flash > 0 ? '#ffffff' : k.color, e.flash <= 0);
      g.fillStyle = k.color;
      g.fillRect(e.x - k.r * 0.4, e.y - 3, k.r * 0.22, 6);
      g.fillRect(e.x + k.r * 0.18, e.y - 3, k.r * 0.22, 6);
      g.globalAlpha = 1;
      if (e.max > 3 && e.hp < e.max) {
        g.fillStyle = '#000000';
        g.fillRect(e.x - k.r, e.y - k.r - 12, k.r * 2, 5);
        g.fillStyle = k.color;
        g.fillRect(e.x - k.r, e.y - k.r - 12, k.r * 2 * (e.hp / e.max), 5);
      }
    }

    g.lineCap = 'round';
    for (const s of shots) {
      g.strokeStyle = s.color;
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(s.x, s.y);
      g.lineTo(s.x - s.vx * 0.022, s.y - s.vy * 0.022);
      g.stroke();
    }
    for (const s of enemyShots) {
      Art.glow(g, s.x, s.y, 12, '#ff5f7e', 0.8);
      Art.dot(g, s.x, s.y, 4.5, '#ffd0d8');
    }

    if (!Kit.playing && !Kit.time) return;
    // the player
    const w = WEAPONS[player.weapon];
    Art.glow(g, player.x, player.y, 34, w.color, 0.35);
    if (!(player.safe > 0 && Math.floor(time * 14) % 2)) {
      Kit.hero(g, player.x, player.y + 18, 0.78, { walk: player.walk, moving: player.moving, lookX: Math.cos(player.aim), lookY: Math.sin(player.aim) });
    }
    g.strokeStyle = w.color;
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(player.x + Math.cos(player.aim) * 18, player.y + Math.sin(player.aim) * 18);
    g.lineTo(player.x + Math.cos(player.aim) * 31, player.y + Math.sin(player.aim) * 31);
    g.stroke();

    // health, weapon, dash
    for (let i = 0; i < 5; i++) shape(g, 28 + i * 28, 28, 10, 4, 0, '#ff5f7e', i >= player.hp);
    Art.label(g, `Wave ${wave}`, W - 20, 28, { size: 18, align: 'right' });
    if (player.weapon !== 'blaster') {
      Art.label(g, `${w.name} ${Math.ceil(player.weaponFor)}s`, W / 2, H - 24, { size: 16, fill: w.color });
    }
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.fillRect(18, 46, 136, 5);
    g.fillStyle = '#8ff4ff';
    g.fillRect(18, 46, 136 * (1 - player.dashCool / 1.4), 5);
    if (banner.for > 0) {
      g.globalAlpha = Math.min(1, banner.for * 2);
      Art.label(g, banner.text, W / 2, H / 2 - 90, { size: 42, fill: '#ffffff' });
      g.globalAlpha = 1;
    }

    const touch = sticks();
    for (const p of [touch.move, touch.aim]) {
      if (!p) continue;
      g.strokeStyle = 'rgba(255,255,255,0.3)';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(p.sx, p.sy, 50, 0, TAU);
      g.stroke();
      const d = Math.hypot(p.x - p.sx, p.y - p.sy);
      const k = d > 50 ? 50 / d : 1;
      Art.dot(g, p.sx + (p.x - p.sx) * k, p.sy + (p.y - p.sy) * k, 18, 'rgba(255,255,255,0.35)');
    }
  }

  let lastTap = 0;
  Kit.start({
    id: 'siege',
    title: 'Neon Siege',
    width: W,
    height: H,
    track: 'siege',
    help: ['WASD or arrows to move. Aim with the mouse, hold to fire.', 'Space to dash through enemies and shots.', 'On touch: left thumb moves, right thumb aims and fires. Tap twice to dash.', 'Pick up weapon drops. Every fifth wave brings a large enemy.'],
    reset,
    update,
    draw,
    key(code) { if (code === 'Space' || code === 'ShiftLeft') dash(); },
    down(x, y, id, type) {
      if (type !== 'touch') return;
      const now = performance.now();
      if (x < W / 2) {
        if (now - lastTap < 260) dash();
        lastTap = now;
      }
    },
  });
})();
