/* Rooftop Run: an endless run across the city. Jump the gaps, slide under signs. */
(() => {
  'use strict';

  const W = 960;
  const H = 540;
  const RUNNER_X = 190;
  const GRAVITY = 2300;
  const JUMP = 760;
  const AGAIN = 660;          // the second jump
  const METRE = 22;

  let me;
  let roofs;                  // { x, w, y, things: [], coins: [], windows }
  let distance;
  let counted;                // metres already added to the score
  let speed;
  let scroll;
  let swipe;
  let nextCheer;

  const rand = (a, b) => a + Math.random() * (b - a);

  function reset() {
    me = { y: 360, vy: 0, grounded: true, jumps: 0, slide: 0, walk: 0, coyote: 0, buffer: 0, dead: 0 };
    roofs = [{ x: -20, w: 900, y: 360, things: [], coins: [], seed: 3 }];
    distance = 0;
    counted = 0;
    speed = 330;
    scroll = 0;
    swipe = null;
    nextCheer = 250;
    while (roofs[roofs.length - 1].x < W + 600) addRoof();
  }

  function addRoof() {
    const last = roofs[roofs.length - 1];
    const air = (2 * JUMP) / GRAVITY;                      // seconds in one jump
    const gap = rand(0.3, 0.62) * air * speed;
    const y = Math.max(270, Math.min(430, last.y + rand(-70, 80)));
    const w = rand(1.35, 2.7) * speed + 140;
    const roof = { x: last.x + last.w + gap, w, y, things: [], coins: [], seed: Math.floor(Math.random() * 1000) };

    // obstacles need room to land first and room to react after
    let at = roof.x + Math.max(220, speed * 0.82);          // a long jump can land this far in
    while (at < roof.x + roof.w - Math.max(200, speed * 0.7)) {
      if (Math.random() < 0.55) {
        const sign = Math.random() < 0.45;
        roof.things.push(sign ? { kind: 'sign', x: at, w: 70 } : { kind: 'unit', x: at, w: rand(34, 52), h: rand(30, 44) });
      }
      at += speed * rand(0.9, 1.4);
    }
    if (Math.random() < 0.8) {
      const count = 3 + Math.floor(Math.random() * 4);
      const start = roof.x + rand(60, Math.max(70, w - count * 36 - 60));
      for (let i = 0; i < count; i++) {
        const x = start + i * 36;
        const blocked = roof.things.find((t) => Math.abs(t.x + t.w / 2 - x) < t.w / 2 + 26);
        const lift = blocked ? (blocked.kind === 'unit' ? blocked.h + 62 : 16) : 28 + Math.sin((i / Math.max(1, count - 1)) * Math.PI) * 26;
        roof.coins.push({ x, y: y - lift });
      }
    }
    roofs.push(roof);
  }

  const roofUnder = (x) => roofs.find((r) => x + 12 > r.x && x - 12 < r.x + r.w);

  function jump() {
    me.buffer = 0.12;
  }
  function tryJump() {
    if (me.dead) return;
    if (me.grounded || me.coyote > 0) {
      me.vy = -JUMP;
      me.jumps = 1;
      Kit.tone({ freq: 300, to: 600, type: 'triangle', duration: 0.13, volume: 0.13 });
    } else if (me.jumps < 2) {
      me.vy = -AGAIN;
      me.jumps = 2;
      Kit.tone({ freq: 450, to: 900, type: 'triangle', duration: 0.13, volume: 0.13 });
      Kit.burst(RUNNER_X, me.y, '#bcd4ff', 8, 130);
    } else return;
    me.grounded = false;
    me.coyote = 0;
    me.buffer = 0;
    me.slide = 0;
  }
  function slide() {
    if (me.dead) return;
    if (!me.grounded) { me.vy = Math.max(me.vy, 620); me.slide = 0.6; return; }
    if (me.slide <= 0) Kit.noise({ duration: 0.25, volume: 0.12, type: 'bandpass', freq: 1400, to: 500 });
    me.slide = 0.6;
  }

  function die(why) {
    if (me.dead) return;
    me.dead = 0.001;
    Kit.shake(16);
    Kit.noise({ duration: 0.35, volume: 0.3, freq: 700, to: 80 });
    Kit.over(why);
  }

  function update(dt) {
    speed = Math.min(780, 330 + distance * 0.5);
    const move = speed * dt;
    scroll += move;
    distance += move / METRE;
    while (counted < Math.floor(distance)) { counted += 1; Kit.add(1); }
    if (distance > nextCheer) {
      Kit.float(RUNNER_X + 80, me.y - 90, `${nextCheer} m`, '#ffc933', 24);
      Kit.tone({ freq: 880, type: 'triangle', duration: 0.2, volume: 0.1 });
      nextCheer += 250;
    }

    for (const roof of roofs) {
      roof.x -= move;
      for (const t of roof.things) t.x -= move;
      for (const c of roof.coins) c.x -= move;
    }
    if (roofs[0].x + roofs[0].w < -80) roofs.shift();
    while (roofs[roofs.length - 1].x < W + 600) addRoof();

    me.buffer -= dt;
    me.coyote -= dt;
    me.slide -= dt;
    if ((Kit.keys.has('ArrowDown') || Kit.keys.has('KeyS')) && me.grounded) me.slide = Math.max(me.slide, 0.1);
    if (me.buffer > 0) tryJump();

    const was = me.y;
    const roof = roofUnder(RUNNER_X);
    me.vy += GRAVITY * dt;
    me.y += me.vy * dt;
    if (roof && me.vy >= 0 && me.y >= roof.y && was <= roof.y + 14) {
      if (!me.grounded) {
        Kit.noise({ duration: 0.08, volume: 0.1, freq: 500 });
        Kit.burst(RUNNER_X, roof.y, '#c9c4bc', 6, 90);
      }
      me.y = roof.y;
      me.vy = 0;
      me.grounded = true;
      me.jumps = 0;
    } else {
      if (me.grounded) me.coyote = 0.09;
      me.grounded = false;
      // ran into the face of a building
      if (roof && me.y > roof.y + 14) die('You missed the ledge');
    }
    if (me.y > H + 60) die('You fell');
    if (me.grounded) me.walk += dt * (speed / 24);

    const height = me.slide > 0 && me.grounded ? 24 : 46;
    for (const r of roofs) {
      for (const t of r.things) {
        if (RUNNER_X + 12 < t.x || RUNNER_X - 12 > t.x + t.w) continue;
        if (t.kind === 'unit' && me.y > r.y - t.h + 6) die('Clipped a vent unit');
        // a sign hangs from above: slide under it
        if (t.kind === 'sign' && me.y - height < r.y - 30 && me.y > r.y - 190) die('Hit a sign');
      }
      for (const c of r.coins) {
        if (c.taken || Math.abs(c.x - RUNNER_X) > 22 || Math.abs(c.y - (me.y - height / 2)) > height / 2 + 12) continue;
        c.taken = true;
        Kit.add(5);
        Kit.float(c.x, c.y, '+5', '#ffd45c', 14);
        Kit.tone({ freq: 1320, to: 1760, type: 'square', duration: 0.07, volume: 0.05 });
      }
    }
  }

  /* -------------------------------------------------------------- drawing */

  // Two layers of towers behind, repeating.
  function skyline(g, offset, base, tall, color, light, step) {
    const first = Math.floor(offset / step);
    for (let i = first; i < first + Math.ceil(W / step) + 2; i++) {
      const x = i * step - offset;
      const h = tall * (0.45 + ((i * 7919) % 97) / 180);
      g.fillStyle = color;
      g.fillRect(x, base - h, step - 10, h + 200);
      g.fillStyle = light;
      for (let wy = base - h + 12; wy < base - 8; wy += 24) {
        for (let wx = x + 9; wx < x + step - 24; wx += 20) {
          if ((i * 31 + Math.floor(wy) * 7 + Math.floor(wx - x)) % 11 < 3) g.fillRect(wx, wy, 7, 10);
        }
      }
    }
  }

  function draw(g, time) {
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#101536');
    sky.addColorStop(0.7, '#4a2c58');
    sky.addColorStop(1, '#a85a48');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    Art.glow(g, 760, 96, 110, '#ffe2c0', 0.45);
    Art.dot(g, 760, 96, 34, '#fff0d8');
    skyline(g, scroll * 0.14, 380, 230, '#252049', 'rgba(255,214,140,0.35)', 92);
    skyline(g, scroll * 0.34, 450, 190, '#1b1838', 'rgba(255,214,140,0.5)', 128);

    for (const r of roofs) {
      if (r.x > W || r.x + r.w < 0) continue;
      g.fillStyle = '#2b2734';
      g.fillRect(r.x, r.y, r.w, H - r.y);
      g.fillStyle = '#4b4452';
      g.fillRect(r.x - 4, r.y, r.w + 8, 12);
      g.fillStyle = '#6c6272';
      g.fillRect(r.x - 4, r.y, r.w + 8, 3);
      for (let wy = r.y + 30; wy < H; wy += 40) {
        let i = 0;
        for (let wx = r.x + 18; wx < r.x + r.w - 24; wx += 36, i++) {
          g.fillStyle = (r.seed + i * 7 + Math.floor(wy)) % 9 < 3 ? '#e8b85c' : '#17151f';
          g.fillRect(wx, wy, 16, 22);
        }
      }
      for (const t of r.things) {
        if (t.kind === 'unit') {
          Art.box(g, t.x, r.y - t.h, t.w, t.h, 5, '#8a9098', 3);
          for (let y = r.y - t.h + 9; y < r.y - 6; y += 8) Art.line(g, [t.x + 7, y, t.x + t.w - 7, y], '#4d525a', 3);
        } else {
          Art.line(g, [t.x + 10, 0, t.x + 10, r.y - 80], '#16131f', 4);
          Art.line(g, [t.x + t.w - 10, 0, t.x + t.w - 10, r.y - 80], '#16131f', 4);
          Art.box(g, t.x, r.y - 190, t.w, 160, 6, '#1d1a2a', 3);
          g.fillStyle = Math.sin(time * 5 + r.seed) > -0.7 ? '#ff6aa8' : '#7a3858';
          for (let y = r.y - 176; y < r.y - 52; y += 30) g.fillRect(t.x + 14, y, t.w - 28, 14);
          for (let x = t.x; x < t.x + t.w; x += 20) Art.poly(g, [x, r.y - 42, x + 10, r.y - 30, x + 20, r.y - 42], '#ffd45c', 0);
        }
      }
      for (const c of r.coins) if (!c.taken) Art.coin(g, c.x, c.y, 9);
    }

    const sliding = me.slide > 0 && me.grounded;
    g.save();
    g.translate(RUNNER_X, me.y);
    if (sliding) { g.rotate(-1.25); g.translate(6, 4); }
    else if (!me.grounded && me.jumps === 2) { g.translate(0, -24); g.rotate((time * 12) % (Math.PI * 2)); g.translate(0, 24); }
    Kit.hero(g, 0, 0, 0.95, { walk: me.walk, moving: me.grounded && !sliding, lookX: 1, lookY: 0.1 });
    g.restore();

    if (Kit.time) Art.label(g, `${Math.floor(distance)} m`, 20, 30, { size: 22, align: 'left' });
  }

  Kit.start({
    id: 'rooftop',
    title: 'Rooftop Run',
    width: W,
    height: H,
    track: 'rooftop',
    help: ['Space, W or up to jump. Press again in the air to double jump.', 'S or down to slide under signs.', 'On touch: tap to jump, swipe down to slide.', 'Coins on the roofs add to your score.'],
    reset,
    update,
    draw,
    key(code) {
      if (code === 'Space' || code === 'ArrowUp' || code === 'KeyW') jump();
      else if (code === 'ArrowDown' || code === 'KeyS') slide();
    },
    down(x, y, id, type) {
      if (type === 'touch') swipe = { id, y, used: false, at: performance.now() };
      else if (y > H * 0.78) slide();
      else jump();
    },
    move(x, y, id) {
      if (!swipe || swipe.id !== id || swipe.used || y - swipe.y < 40) return;
      swipe.used = true;
      slide();
    },
    up(x, y, id) {
      if (!swipe || swipe.id !== id) return;
      if (!swipe.used) jump();
      swipe = null;
    },
  });
})();
