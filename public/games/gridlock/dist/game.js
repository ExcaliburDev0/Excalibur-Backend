/* Gridlock: place shapes on a 9 by 9 board. Rows, columns and boxes clear. */
(() => {
  'use strict';

  const W = 520;
  const H = 720;
  const N = 9;
  const CELL = 52;
  const LEFT = (W - CELL * N) / 2;
  const TOP = 56;
  const TRAY = TOP + CELL * N + 34;
  const SLOT = W / 3;

  const BASE = [
    ['#'], ['##'], ['###'], ['####'], ['#####'],
    ['##', '##'], ['###', '###', '###'], ['###', '###'],
    ['#.', '##'], ['#..', '###'], ['###', '.#.'], ['##.', '.##'],
    ['#..', '#..', '###'], ['#.#', '###'], ['.#.', '###', '.#.'], ['#.', '.#'],
  ];
  const COLORS = ['#ff6f7d', '#ffb347', '#ffe066', '#6fdc8c', '#59c3ff', '#a98bff', '#ff8ed0'];

  const turn = (shape) => shape[0].split('').map((_, x) => shape.map((row) => row[x]).reverse().join(''));
  const SHAPES = [];
  for (const base of BASE) {
    const seen = new Set();
    let shape = base;
    for (let i = 0; i < 4; i++) {
      const key = shape.join('/');
      if (!seen.has(key)) {
        seen.add(key);
        const cells = [];
        shape.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#') cells.push([x, y]); }));
        SHAPES.push({ cells, w: shape[0].length, h: shape.length, weight: 1 / (i + 1) + (cells.length <= 4 ? 0.7 : 0.15) });
      }
      shape = turn(shape);
    }
  }
  const WEIGHT = SHAPES.reduce((sum, s) => sum + s.weight, 0);

  let board;
  let tray;
  let drag;
  let combo;
  let gone;          // cells fading after a clear
  let cursor;        // keyboard: which piece and where
  let ending;

  function randomShape() {
    let roll = Math.random() * WEIGHT;
    for (const s of SHAPES) {
      roll -= s.weight;
      if (roll <= 0) return s;
    }
    return SHAPES[0];
  }

  const fits = (shape, bx, by) => shape.cells.every(([x, y]) => bx + x >= 0 && bx + x < N && by + y >= 0 && by + y < N && !board[by + y][bx + x]);
  const fitsAnywhere = (shape) => {
    for (let y = 0; y <= N - shape.h; y++) for (let x = 0; x <= N - shape.w; x++) if (fits(shape, x, y)) return true;
    return false;
  };

  function deal() {
    // never hand out three shapes when none of them can be placed
    for (let attempt = 0; attempt < 12; attempt++) {
      tray = [0, 1, 2].map(() => ({ shape: randomShape(), color: Math.floor(Math.random() * COLORS.length) }));
      if (tray.some((p) => fitsAnywhere(p.shape))) break;
    }
  }

  function reset() {
    board = Array.from({ length: N }, () => Array(N).fill(0));
    drag = null;
    combo = 0;
    gone = [];
    cursor = null;
    ending = 0;
    deal();
  }

  // Every full row, column and 3x3 box, as lists of cells.
  function full() {
    const groups = [];
    for (let i = 0; i < N; i++) {
      groups.push(Array.from({ length: N }, (_, x) => [x, i]));
      groups.push(Array.from({ length: N }, (_, y) => [i, y]));
      groups.push(Array.from({ length: N }, (_, k) => [(i % 3) * 3 + (k % 3), Math.floor(i / 3) * 3 + Math.floor(k / 3)]));
    }
    return groups.filter((cells) => cells.every(([x, y]) => board[y][x]));
  }

  function place(index, bx, by) {
    const piece = tray[index];
    if (!piece || !fits(piece.shape, bx, by)) return false;
    for (const [x, y] of piece.shape.cells) board[by + y][bx + x] = piece.color + 1;
    tray[index] = null;
    Kit.add(piece.shape.cells.length);
    Kit.tone({ freq: 220, to: 160, type: 'triangle', duration: 0.09, volume: 0.2 });

    const groups = full();
    if (groups.length) {
      combo += 1;
      const points = groups.length * 18 + (groups.length - 1) * 12 + (combo - 1) * 8;
      Kit.add(points);
      for (const cells of groups) {
        for (const [x, y] of cells) {
          if (!board[y][x]) continue;
          gone.push({ x, y, color: board[y][x] - 1, age: 0 });
          Kit.burst(LEFT + x * CELL + CELL / 2, TOP + y * CELL + CELL / 2, COLORS[board[y][x] - 1], 4, 150);
          board[y][x] = 0;
        }
      }
      const text = groups.length > 1 || combo > 1 ? `+${points}  combo x${Math.max(groups.length, combo)}` : `+${points}`;
      Kit.float(W / 2, TOP + CELL * 4.5, text, '#ffd45c', 28);
      for (let i = 0; i < 3 + Math.min(4, groups.length + combo); i++) {
        Kit.tone({ freq: 440 * Math.pow(1.19, i), type: 'triangle', duration: 0.18, volume: 0.12, delay: i * 0.05 });
      }
      Kit.shake(3 + groups.length * 2);
    } else {
      combo = 0;
    }

    if (tray.every((p) => !p)) deal();
    if (!tray.some((p) => p && fitsAnywhere(p.shape))) ending = 0.9;
    return true;
  }

  function update(dt) {
    for (const c of gone) c.age += dt;
    gone = gone.filter((c) => c.age < 0.35);
    if (ending > 0) {
      ending -= dt;
      if (ending <= 0) Kit.over('No room left');
    }
  }

  /* ---------------------------------------------------------------- input */

  // Where a dragged piece would land: it floats above a finger so it can be seen.
  function target() {
    if (!drag) return null;
    const shape = tray[drag.index].shape;
    const px = drag.x - (shape.w * CELL) / 2;
    const py = drag.y - drag.lift - (shape.h * CELL) / 2;
    const bx = Math.round((px - LEFT) / CELL);
    const by = Math.round((py - TOP) / CELL);
    return { bx, by, px, py, ok: fits(shape, bx, by) };
  }

  function down(x, y, id, type) {
    if (ending > 0 || drag) return;
    if (y < TRAY - 20) return;
    const index = Math.max(0, Math.min(2, Math.floor(x / SLOT)));
    if (!tray[index]) return;
    cursor = null;
    drag = { index, id, x, y, lift: type === 'touch' ? 130 : 40 };
    Kit.tone({ freq: 520, type: 'triangle', duration: 0.05, volume: 0.1 });
  }
  function move(x, y, id) {
    if (drag && drag.id === id) Object.assign(drag, { x, y });
  }
  function up(x, y, id, cancelled) {
    if (!drag || drag.id !== id) return;
    Object.assign(drag, { x, y });
    const spot = target();
    const { index } = drag;
    drag = null;
    if (!cancelled && spot.ok) place(index, spot.bx, spot.by);
    else Kit.tone({ freq: 180, type: 'sine', duration: 0.08, volume: 0.1 });
  }

  // Keyboard: 1 2 3 picks a piece, arrows move it, Enter drops it.
  function key(code) {
    if (ending > 0) return;
    const digit = /^(Digit|Numpad)([123])$/.exec(code);
    if (digit) {
      const index = Number(digit[2]) - 1;
      if (tray[index]) cursor = { index, x: cursor ? cursor.x : 3, y: cursor ? cursor.y : 3 };
      return;
    }
    if (!cursor || !tray[cursor.index]) return;
    const shape = tray[cursor.index].shape;
    if (code === 'ArrowLeft') cursor.x -= 1;
    if (code === 'ArrowRight') cursor.x += 1;
    if (code === 'ArrowUp') cursor.y -= 1;
    if (code === 'ArrowDown') cursor.y += 1;
    cursor.x = Math.max(0, Math.min(N - shape.w, cursor.x));
    cursor.y = Math.max(0, Math.min(N - shape.h, cursor.y));
    if (code === 'Enter' || code === 'Space') {
      if (place(cursor.index, cursor.x, cursor.y)) cursor = null;
    }
  }

  /* -------------------------------------------------------------- drawing */

  function block(g, x, y, size, color, alpha = 1) {
    g.globalAlpha = alpha;
    Art.box(g, x + 2, y + 2, size - 4, size - 4, size * 0.18, COLORS[color], 2.5);
    g.fillStyle = 'rgba(255,255,255,0.38)';
    g.fillRect(x + size * 0.18, y + size * 0.16, size * 0.64, size * 0.13);
    g.globalAlpha = 1;
  }
  const piece = (g, p, x, y, size, alpha = 1) => {
    for (const [cx, cy] of p.shape.cells) block(g, x + cx * size, y + cy * size, size, p.color, alpha);
  };

  function draw(g) {
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#101a22');
    sky.addColorStop(1, '#1a1430');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);

    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        g.fillStyle = (Math.floor(x / 3) + Math.floor(y / 3)) % 2 ? '#232838' : '#2b3144';
        g.fillRect(LEFT + x * CELL, TOP + y * CELL, CELL, CELL);
        g.strokeStyle = 'rgba(255,255,255,0.07)';
        g.lineWidth = 1;
        g.strokeRect(LEFT + x * CELL + 0.5, TOP + y * CELL + 0.5, CELL - 1, CELL - 1);
        if (board[y][x]) block(g, LEFT + x * CELL, TOP + y * CELL, CELL, board[y][x] - 1);
      }
    }
    g.strokeStyle = '#6a7298';
    g.lineWidth = 2;
    g.strokeRect(LEFT, TOP, CELL * N, CELL * N);
    for (const i of [3, 6]) {
      Art.line(g, [LEFT + i * CELL, TOP, LEFT + i * CELL, TOP + N * CELL], '#6a7298', 2);
      Art.line(g, [LEFT, TOP + i * CELL, LEFT + N * CELL, TOP + i * CELL], '#6a7298', 2);
    }
    for (const c of gone) {
      const k = c.age / 0.35;
      const size = CELL * (1 - k);
      block(g, LEFT + c.x * CELL + (CELL - size) / 2, TOP + c.y * CELL + (CELL - size) / 2, Math.max(6, size), c.color, 1 - k);
    }
    if (combo > 1) Art.label(g, `Combo x${combo}`, W / 2, 28, { size: 22, fill: '#ffd45c' });
    else Art.label(g, 'Fill a row, column or box', W / 2, 28, { size: 16, fill: '#8e96ba' });

    const spot = target();
    if (spot && spot.ok) piece(g, tray[drag.index], LEFT + spot.bx * CELL, TOP + spot.by * CELL, CELL, 0.4);
    if (cursor && tray[cursor.index]) {
      const p = tray[cursor.index];
      const ok = fits(p.shape, cursor.x, cursor.y);
      piece(g, p, LEFT + cursor.x * CELL, TOP + cursor.y * CELL, CELL, ok ? 0.7 : 0.25);
    }

    tray.forEach((p, i) => {
      Art.roundPath(g, i * SLOT + 8, TRAY - 14, SLOT - 16, 150, 16);
      g.fillStyle = cursor && cursor.index === i ? 'rgba(255,201,51,0.18)' : 'rgba(255,255,255,0.05)';
      g.fill();
      Art.label(g, String(i + 1), i * SLOT + 24, TRAY + 2, { size: 12, fill: '#6a7298' });
      if (!p || (drag && drag.index === i)) return;
      const size = 28;
      piece(g, p, i * SLOT + (SLOT - p.shape.w * size) / 2, TRAY + 61 - (p.shape.h * size) / 2, size, fitsAnywhere(p.shape) ? 1 : 0.3);
    });
    if (drag) piece(g, tray[drag.index], spot.px, spot.py, CELL, 0.95);
  }

  Kit.start({
    id: 'gridlock',
    title: 'Gridlock',
    width: W,
    height: H,
    track: 'gridlock',
    help: ['Drag a shape from the tray onto the board.', 'Full rows, columns and 3 by 3 boxes clear. Clearing several, or clearing again and again, scores more.', 'Keyboard: 1 2 3 to pick, arrows to move, Enter to place.', 'The run ends when nothing fits.'],
    reset,
    update,
    draw,
    down,
    move,
    up,
    key,
    paused(on) { if (on) drag = null; },
  });
})();
