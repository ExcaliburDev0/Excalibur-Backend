/* Last Line: tower defence along a winding road. Twenty get through and it ends. */
(() => {
  'use strict';

  const W = 960;
  const H = 600;
  const T = 60;
  const COLS = 16;
  const ROWS = 9;                 // the bottom strip is the tower bar
  const BAR = ROWS * T;
  const TAU = Math.PI * 2;
  // corners of the road, in tiles
  const PATH = [[-1, 1], [3, 1], [3, 6], [6, 6], [6, 2], [10, 2], [10, 7], [13, 7], [13, 3], [16, 3]];

  const TOWERS = {
    bolt: { name: 'Bolt', cost: 50, range: 140, gap: 0.55, damage: 12, color: '#6fd0ff', note: 'fast, one target' },
    mortar: { name: 'Mortar', cost: 90, range: 165, gap: 1.5, damage: 26, splash: 62, color: '#ffa24d', note: 'hits a group' },
    frost: { name: 'Frost', cost: 70, range: 115, gap: 0.9, damage: 5, slow: 0.5, color: '#b8a2ff', note: 'slows them down' },
  };
  const FOES = {
    walker: { hp: 34, speed: 52, pay: 6, color: '#d86a6a', r: 13 },
    runner: { hp: 24, speed: 96, pay: 6, color: '#e8b04a', r: 11 },
    tank: { hp: 130, speed: 34, pay: 14, color: '#8a72c8', r: 18 },
    boss: { hp: 700, speed: 30, pay: 80, color: '#c8384c', r: 25 },
  };

  const road = new Set();
  const points = PATH.map(([x, y]) => ({ x: x * T + T / 2, y: y * T + T / 2 }));
  for (let i = 1; i < PATH.length; i++) {
    const [ax, ay] = PATH[i - 1];
    const [bx, by] = PATH[i];
    const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
    for (let s = 0; s <= steps; s++) road.add(`${ax + Math.sign(bx - ax) * s},${ay + Math.sign(by - ay) * s}`);
  }
  // plots are the open tiles beside the road
  const plots = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (road.has(`${x},${y}`)) continue;
      const beside = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => road.has(`${x + dx},${y + dy}`));
      if (beside) plots.push({ x, y, cx: x * T + T / 2, cy: y * T + T / 2 });
    }
  }
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
  const total = lengths.reduce((a, b) => a + b, 0);
  function along(distance) {
    let left = distance;
    for (let i = 0; i < lengths.length; i++) {
      if (left <= lengths[i]) {
        const k = left / lengths[i];
        return { x: points[i].x + (points[i + 1].x - points[i].x) * k, y: points[i].y + (points[i + 1].y - points[i].y) * k };
      }
      left -= lengths[i];
    }
    return points[points.length - 1];
  }

  let towers;
  let foes;
  let shots;
  let money;
  let leaks;
  let wave;
  let pending;
  let spawnIn;
  let nextIn;        // seconds until the next wave starts by itself
  let choice;        // tower type picked in the bar
  let selected;      // a built tower
  let fast;
  let hover;

  function reset() {
    towers = [];
    foes = [];
    shots = [];
    money = 130;
    leaks = 0;
    wave = 0;
    pending = [];
    spawnIn = 0;
    nextIn = 10;
    choice = 'bolt';
    selected = null;
    fast = false;
    hover = null;
  }

  function startWave() {
    if (pending.length) return;
    if (wave && nextIn > 0) {
      const bonus = Math.floor(nextIn * 2);
      money += bonus;
      if (bonus) Kit.float(W - 90, BAR - 20, `+${bonus} early`, '#ffd45c', 16);
    }
    wave += 1;
    const list = [];
    for (let i = 0; i < 6 + wave * 2 && list.length < 36; i++) {
      list.push(wave >= 4 && i % 5 === 4 ? 'tank' : wave >= 2 && i % 3 === 2 ? 'runner' : 'walker');
    }
    if (wave % 6 === 0) list.push('boss');
    pending = list;
    nextIn = 0;
    Kit.tone({ freq: 196, type: 'sawtooth', duration: 0.35, volume: 0.12 });
    Kit.tone({ freq: 294, type: 'sawtooth', duration: 0.45, volume: 0.1, delay: 0.18 });
  }

  const stats = (tower) => {
    const base = TOWERS[tower.type];
    const up = tower.level - 1;
    return { ...base, damage: base.damage * (1 + up * 0.75), range: base.range * (1 + up * 0.1), gap: base.gap * (1 - up * 0.1) };
  };
  const upgradeCost = (tower) => Math.round(TOWERS[tower.type].cost * (tower.level === 1 ? 0.9 : 1.5));
  const sellValue = (tower) => Math.round(tower.spent * 0.6);

  function build(plot) {
    const spec = TOWERS[choice];
    if (money < spec.cost) {
      Kit.float(plot.cx, plot.cy, `Needs ${spec.cost}`, '#ff8a94', 15);
      Kit.tone({ freq: 140, type: 'square', duration: 0.12, volume: 0.08 });
      return;
    }
    money -= spec.cost;
    towers.push({ type: choice, plot, x: plot.cx, y: plot.cy, level: 1, spent: spec.cost, cool: 0, aim: -Math.PI / 2 });
    Kit.burst(plot.cx, plot.cy, spec.color, 12, 130);
    Kit.noise({ duration: 0.18, volume: 0.18, freq: 500 });
    Kit.tone({ freq: 440, to: 660, type: 'triangle', duration: 0.15, volume: 0.12 });
  }
  function upgrade() {
    if (!selected || selected.level >= 3) return;
    const cost = upgradeCost(selected);
    if (money < cost) { Kit.float(selected.x, selected.y - 20, `Needs ${cost}`, '#ff8a94', 15); return; }
    money -= cost;
    selected.spent += cost;
    selected.level += 1;
    Kit.burst(selected.x, selected.y, '#ffd45c', 16, 160);
    [440, 554, 659].forEach((f, i) => Kit.tone({ freq: f, type: 'triangle', duration: 0.14, volume: 0.12, delay: i * 0.07 }));
  }
  function sell() {
    if (!selected) return;
    money += sellValue(selected);
    Kit.float(selected.x, selected.y, `+${sellValue(selected)}`, '#ffd45c', 16);
    Kit.tone({ freq: 660, to: 330, type: 'triangle', duration: 0.2, volume: 0.14 });
    towers.splice(towers.indexOf(selected), 1);
    selected = null;
  }

  function damage(foe, amount) {
    if (foe.hp <= 0) return;
    foe.hp -= amount;
    foe.flash = 0.07;
    if (foe.hp > 0) return;
    const spec = FOES[foe.kind];
    money += spec.pay;
    Kit.add(foe.kind === 'boss' ? 100 : foe.kind === 'tank' ? 20 : 10);
    Kit.burst(foe.x, foe.y, spec.color, foe.kind === 'boss' ? 50 : 9, 170);
    Kit.noise({ duration: foe.kind === 'boss' ? 0.6 : 0.09, volume: foe.kind === 'boss' ? 0.35 : 0.09, freq: 1200, to: 150 });
  }

  function step(dt) {
    if (pending.length) {
      spawnIn -= dt;
      if (spawnIn <= 0) {
        const kind = pending.shift();
        const hp = FOES[kind].hp * Math.pow(1.16, wave - 1);
        foes.push({ kind, hp, max: hp, at: 0, x: points[0].x, y: points[0].y, slowFor: 0, slow: 1, flash: 0 });
        spawnIn = Math.max(0.42, 0.95 - wave * 0.03);
        if (!pending.length) nextIn = 14;
      }
    } else if (wave === 0 || nextIn > 0) {
      nextIn -= dt;
      // a quick clear brings the next one sooner
      if (wave && !foes.length && nextIn > 5) { nextIn = 5; Kit.add(25 + wave * 2); money += 10 + wave; }
      if (nextIn <= 0) startWave();
    }

    for (const f of foes) {
      f.slowFor -= dt;
      f.flash = Math.max(0, f.flash - dt);
      f.at += FOES[f.kind].speed * (f.slowFor > 0 ? f.slow : 1) * dt;
      Object.assign(f, along(f.at));
      if (f.at >= total) {
        f.hp = 0;
        leaks += f.kind === 'boss' ? 5 : 1;
        Kit.shake(8);
        Kit.tone({ freq: 160, to: 80, type: 'sawtooth', duration: 0.3, volume: 0.18 });
        if (leaks >= 20) { leaks = 20; Kit.over(`The line fell on wave ${wave}`); }
      }
    }

    for (const t of towers) {
      const s = stats(t);
      t.cool -= dt;
      // the one furthest along the road, within range
      let target = null;
      for (const f of foes) {
        if (f.hp > 0 && f.x > 0 && Math.hypot(f.x - t.x, f.y - t.y) <= s.range && (!target || f.at > target.at)) target = f;
      }
      if (!target) continue;
      t.aim = Math.atan2(target.y - t.y, target.x - t.x);
      if (t.cool > 0) continue;
      t.cool = s.gap;
      shots.push({ x: t.x, y: t.y, target, tx: target.x, ty: target.y, type: t.type, damage: s.damage, splash: s.splash, slow: s.slow });
      if (t.type === 'bolt') Kit.tone({ freq: 900, to: 420, type: 'square', duration: 0.05, volume: 0.025 });
      else if (t.type === 'mortar') Kit.tone({ freq: 120, to: 60, duration: 0.18, volume: 0.14 });
      else Kit.tone({ freq: 1500, to: 900, type: 'sine', duration: 0.12, volume: 0.04 });
    }

    for (const s of shots) {
      if (s.target.hp > 0) { s.tx = s.target.x; s.ty = s.target.y; }
      const dx = s.tx - s.x;
      const dy = s.ty - s.y;
      const d = Math.hypot(dx, dy);
      const move = (s.type === 'mortar' ? 340 : 620) * dt;
      if (d > move) {
        s.x += (dx / d) * move;
        s.y += (dy / d) * move;
        continue;
      }
      s.done = true;
      if (s.splash) {
        for (const f of foes) if (Math.hypot(f.x - s.tx, f.y - s.ty) <= s.splash) damage(f, s.damage);
        Kit.burst(s.tx, s.ty, '#ffa24d', 14, 190);
        Kit.noise({ duration: 0.2, volume: 0.14, freq: 700, to: 90 });
      } else if (s.target.hp > 0) {
        if (s.slow) { s.target.slow = s.slow; s.target.slowFor = 1.5; }
        damage(s.target, s.damage);
      }
    }
    shots = shots.filter((s) => !s.done);
    foes = foes.filter((f) => f.hp > 0);
  }

  function update(dt) {
    step(dt);
    if (fast && Kit.playing) step(dt);
  }

  /* ---------------------------------------------------------------- input */

  // The buttons along the bottom bar. Which ones show depends on the selection.
  function buttons() {
    const list = Object.entries(TOWERS).map(([id, spec], i) => ({
      x: 10 + i * 148, w: 140, label: spec.name, sub: `${spec.cost}  ${spec.note}`, color: spec.color,
      on: choice === id && !selected, dim: money < spec.cost, run: () => { choice = id; selected = null; },
    }));
    if (selected) {
      list.push({ x: 468, w: 118, label: selected.level >= 3 ? 'Max level' : 'Upgrade', sub: selected.level >= 3 ? '' : `${upgradeCost(selected)} (U)`, color: '#ffd45c', dim: selected.level >= 3 || money < upgradeCost(selected), run: upgrade });
      list.push({ x: 592, w: 96, label: 'Sell', sub: `+${sellValue(selected)} (X)`, color: '#ff8a94', run: sell });
    }
    list.push({ x: 694, w: 112, label: pending.length ? 'Incoming' : 'Next wave', sub: pending.length ? `${pending.length} to come` : (wave ? `in ${Math.max(0, Math.ceil(nextIn))}s (N)` : 'start (N)'), color: '#8cf08a', dim: !!pending.length, run: startWave });
    list.push({ x: 812, w: 138, label: fast ? 'Speed 2x' : 'Speed 1x', sub: '(F)', color: '#c8d0e8', on: fast, run: () => { fast = !fast; } });
    return list;
  }

  function down(x, y) {
    if (y >= BAR) {
      const hit = buttons().find((b) => x >= b.x && x <= b.x + b.w);
      if (hit) { hit.run(); Kit.tone({ freq: 700, type: 'triangle', duration: 0.05, volume: 0.1 }); }
      return;
    }
    const tx = Math.floor(x / T);
    const ty = Math.floor(y / T);
    const tower = towers.find((t) => t.plot.x === tx && t.plot.y === ty);
    if (tower) { selected = selected === tower ? null : tower; return; }
    if (selected) { selected = null; return; }
    const plot = plots.find((p) => p.x === tx && p.y === ty);
    if (plot) build(plot);
  }

  function key(code) {
    const ids = Object.keys(TOWERS);
    const digit = /^(Digit|Numpad)([123])$/.exec(code);
    if (digit) { choice = ids[Number(digit[2]) - 1]; selected = null; }
    else if (code === 'KeyU') upgrade();
    else if (code === 'KeyX') sell();
    else if (code === 'KeyN' || code === 'Space') startWave();
    else if (code === 'KeyF') fast = !fast;
  }

  /* -------------------------------------------------------------- drawing */

  function tower(g, t) {
    const spec = TOWERS[t.type];
    Art.oval(g, t.x, t.y + 14, 22, 9, 'rgba(0,0,0,0.3)', 0);
    Art.dot(g, t.x, t.y + 4, 21, '#5c5a66');
    Art.dot(g, t.x, t.y + 1, 18, '#7a7886');
    g.save();
    g.translate(t.x, t.y);
    g.rotate(t.aim);
    if (t.type === 'mortar') Art.box(g, -9, -9, 28, 18, 6, spec.color, 3);
    else if (t.type === 'bolt') { Art.box(g, 2, -4, 22, 8, 3, '#dceeff', 2.5); Art.box(g, -10, -10, 20, 20, 6, spec.color, 3); }
    else {
      g.restore();
      g.save();
      g.translate(t.x, t.y);
      Art.poly(g, [0, -22, 11, -4, 0, 10, -11, -4], spec.color, 3);
    }
    g.restore();
    for (let i = 0; i < t.level; i++) Art.dot(g, t.x - 8 + i * 8, t.y + 23, 3, '#ffd45c');
  }

  function range(g, x, y, r, color) {
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fill();
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.stroke();
  }

  function draw(g, time) {
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        g.fillStyle = (x + y) % 2 ? '#3c5c40' : '#406244';
        g.fillRect(x * T, y * T, T, T);
        if ((x * 7 + y * 13) % 5 === 0) {
          g.fillStyle = 'rgba(255,255,255,0.07)';
          g.fillRect(x * T + 14, y * T + 20, 4, 9);
          g.fillRect(x * T + 40, y * T + 38, 4, 9);
        }
      }
    }
    g.lineJoin = 'round';
    g.lineCap = 'round';
    for (const [width, color] of [[52, '#5a4630'], [44, '#9a8060'], [3, 'rgba(255,255,255,0.18)']]) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.setLineDash(width === 3 ? [10, 14] : []);
      g.beginPath();
      points.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      g.stroke();
    }
    g.setLineDash([]);
    for (const p of plots) {
      Art.roundPath(g, p.x * T + 7, p.y * T + 7, T - 14, T - 14, 10);
      g.fillStyle = 'rgba(20,20,30,0.22)';
      g.fill();
    }

    if (hover && !selected && hover.y < BAR) {
      const plot = plots.find((p) => p.x === Math.floor(hover.x / T) && p.y === Math.floor(hover.y / T));
      if (plot && !towers.some((t) => t.plot === plot)) range(g, plot.cx, plot.cy, TOWERS[choice].range, TOWERS[choice].color);
    }
    if (selected) range(g, selected.x, selected.y, stats(selected).range, '#ffd45c');
    for (const t of towers) tower(g, t);

    for (const f of foes) {
      const spec = FOES[f.kind];
      const bob = Math.sin(time * 9 + f.at * 0.1) * 2;
      Art.oval(g, f.x, f.y + spec.r, spec.r, 5, 'rgba(0,0,0,0.3)', 0);
      Art.dot(g, f.x, f.y + bob, spec.r + 2, '#17141f');
      Art.dot(g, f.x, f.y + bob, spec.r, f.flash > 0 ? '#ffffff' : spec.color);
      Art.dot(g, f.x - spec.r * 0.35, f.y + bob - 2, 2.6, '#17141f');
      Art.dot(g, f.x + spec.r * 0.35, f.y + bob - 2, 2.6, '#17141f');
      if (f.slowFor > 0) range(g, f.x, f.y + bob, spec.r + 4, '#b8a2ff');
      if (f.hp < f.max) {
        g.fillStyle = '#17141f';
        g.fillRect(f.x - spec.r, f.y - spec.r - 9, spec.r * 2, 5);
        g.fillStyle = '#8cf08a';
        g.fillRect(f.x - spec.r, f.y - spec.r - 9, spec.r * 2 * (f.hp / f.max), 5);
      }
    }
    for (const s of shots) {
      if (s.type === 'mortar') Art.dot(g, s.x, s.y, 6, '#2a2530');
      else Art.dot(g, s.x, s.y, 4, TOWERS[s.type].color);
    }

    // header and bar
    Art.label(g, `Money ${money}`, 14, 20, { size: 18, align: 'left', fill: '#ffd45c' });
    Art.label(g, `Wave ${wave}`, W / 2, 20, { size: 18 });
    Art.label(g, `Through ${leaks} / 20`, W - 14, 20, { size: 18, align: 'right', fill: leaks > 12 ? '#ff8a94' : '#ffffff' });
    g.fillStyle = '#121118';
    g.fillRect(0, BAR, W, H - BAR);
    for (const b of buttons()) {
      g.globalAlpha = b.dim ? 0.45 : 1;
      Art.box(g, b.x, BAR + 7, b.w, 46, 10, b.on ? '#38324a' : '#221f2c', 0);
      g.strokeStyle = b.on ? '#ffd45c' : '#3d384c';
      g.lineWidth = 2;
      Art.roundPath(g, b.x, BAR + 7, b.w, 46, 10);
      g.stroke();
      Art.label(g, b.label, b.x + b.w / 2, BAR + 22, { size: 15, fill: b.color, outline: 0 });
      Art.label(g, b.sub, b.x + b.w / 2, BAR + 40, { size: 11, fill: '#b0abc0', outline: 0 });
      g.globalAlpha = 1;
    }
  }

  document.addEventListener('pointermove', (event) => {
    const canvas = document.querySelector('.k-stage canvas');
    if (!canvas || event.pointerType === 'touch') return;
    const box = canvas.getBoundingClientRect();
    hover = { x: ((event.clientX - box.left) / box.width) * W, y: ((event.clientY - box.top) / box.height) * H };
  });

  Kit.start({
    id: 'lastline',
    title: 'Last Line',
    width: W,
    height: H,
    track: 'lastline',
    help: ['Pick a tower in the bar (or 1 2 3), then click a plot beside the road.', 'Click a tower to upgrade it (U) or sell it (X).', 'N sends the next wave early for a bonus. F doubles the speed.', 'The run ends after twenty enemies get through.'],
    reset,
    update,
    draw,
    down,
    key,
  });
})();
