/* The casino floor. Walking and chat live in /shared/world.js, games in games.js. */
(() => {
  'use strict';

  const { el } = Net;
  const map = Maps.casino();
  const T = map.T;
  const wall = (tx, ty) => map.get(tx, ty) === '#';
  const outside = (tx, ty) => tx < 0 || ty < 0 || tx >= map.W || ty >= map.H;
  const fmt = (n) => Number(n).toLocaleString('en-US');
  const GAME_NAMES = {
    slots: 'Slots', jackpot: 'the Jackpot', blackjack: 'Blackjack', roulette: 'Roulette', crash: 'Crash', plinko: 'Plinko',
    mines: 'Mines', dice: 'Dice', wheel: 'the Money Wheel',
  };
  const PLAYABLE = new Set([...Object.keys(GAME_NAMES), 'daily']);
  const SEATED = new Set(['blackjack', 'roulette', 'dice', 'crash', 'plinko', 'mines', 'wheel']);
  let world = null;
  let wins = [];                 // latest big wins, newest last
  let counts = {};               // table id -> players standing at it
  let ambient = 2;               // seconds until the next chip sound

  /* ============================================================== ground */

  function paintTile(c, x, y, tx, ty) {
    if (outside(tx, ty)) return false;
    const kind = map.get(tx, ty);
    if (kind === '#') {
      const below = !outside(tx, ty + 1) && !wall(tx, ty + 1) ? map.get(tx, ty + 1) : null;
      // solid rock far from any room is left as background
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if (!wall(tx + dx, ty + dy)) near = true;
      if (!near) return false;
      Art.wall(c, x, y, T, below);
      c.fillStyle = Art.OUTLINE;
      if (!wall(tx - 1, ty)) c.fillRect(x, y, 4, T);
      if (!wall(tx + 1, ty)) c.fillRect(x + T - 4, y, 4, T);
      if (!wall(tx, ty - 1)) c.fillRect(x, y, T, 4);
      return true;
    }
    Art.floor(c, kind, x, y, tx, ty, T);
    // soft shadow under every wall face
    if (wall(tx, ty - 1)) {
      const shade = c.createLinearGradient(0, y, 0, y + 18);
      shade.addColorStop(0, 'rgba(10,8,20,0.5)');
      shade.addColorStop(1, 'rgba(10,8,20,0)');
      c.fillStyle = shade;
      c.fillRect(x, y, T, 18);
    }
    c.fillStyle = Art.OUTLINE;
    if (wall(tx, ty - 1)) c.fillRect(x, y, T, 2);
    if (wall(tx, ty + 1)) c.fillRect(x, y + T - 3, T, 3);
    if (wall(tx - 1, ty)) c.fillRect(x, y, 3, T);
    if (wall(tx + 1, ty)) c.fillRect(x + T - 3, y, 3, T);
    return true;
  }

  function background(g, w, h) {
    g.fillStyle = '#100e18';
    g.fillRect(0, 0, w, h);
  }

  /* ============================================================= objects */

  // Soft light on machines: [height above the floor, radius]
  const GLOWS = { atm: [52, 52], exit: [60, 78], slot: [52, 48], jackpot: [100, 108] };

  const clip = (text, length) => (text.length > length ? text.slice(0, length - 1) + '.' : text);

  // The big screens and the wins board show real results from the server.
  function drawWins(g, o, time) {
    if (o.kind === 'screen') {
      Art.label(g, 'BIG WINS', o.x, o.y - 100, { size: 14, fill: '#f0cf6c', outline: 0 });
      const list = wins.slice(-12).reverse();
      if (!list.length) {
        Art.label(g, 'Waiting for the next one', o.x, o.y - 62, { size: 11, fill: '#9fc4e0', outline: 0 });
        return;
      }
      const page = list.slice(o.v * 3 % list.length).concat(list).slice(0, 3);
      page.forEach((win, i) => {
        const y = o.y - 80 + i * 20;
        Art.label(g, clip(win.name, 12), o.x - 100, y, { size: 12, align: 'left', fill: '#ffffff', outline: 0 });
        Art.label(g, win.game === 'jackpot' ? 'Jackpot' : win.game[0].toUpperCase() + win.game.slice(1), o.x + 6, y, { size: 11, fill: '#8fb8d8', outline: 0 });
        Art.label(g, fmt(win.payout), o.x + 100, y, { size: 12, align: 'right', fill: '#8ee0a0', outline: 0 });
      });
    } else {
      Art.label(g, 'BIG WINS', o.x, o.y - 94, { size: 11, fill: '#f0cf6c', outline: 0 });
      wins.slice(-3).reverse().forEach((win, i) => {
        Art.label(g, clip(win.name, 10), o.x - 40, o.y - 76 + i * 15, { size: 10, align: 'left', fill: '#ffffff', outline: 0 });
        Art.label(g, fmt(win.payout), o.x + 40, o.y - 76 + i * 15, { size: 10, align: 'right', fill: '#8ee0a0', outline: 0 });
      });
    }
  }

  function drawObject(g, o, time) {
    const extra = o.kind === 'hammerStand' && window.VaultUI ? { taken: VaultUI.hammerTaken() } : o.data;
    Art.casinoObject(g, o.kind, o.x, o.y, time, o.v, extra);
    const spot = GLOWS[o.kind];
    if (spot && typeof o.glow === 'string') {
      Art.addGlow(g, o.x, o.y - spot[0], spot[1], o.glow, 0.18 + Math.sin(time * 2.6 + o.x) * 0.05);
    }
    if (o.kind === 'screen' || o.kind === 'board') drawWins(g, o, time);
    else if (o.kind === 'banBoard' && window.VaultUI) VaultUI.drawBans(g, o);
  }

  // A light over every table: how many players are at it right now.
  function above(g, time) {
    for (const table of map.tables) {
      const x = table.x + 62;
      const y = table.y - 96;
      if (Math.abs(x - world.me.x) > 900 || Math.abs(y - world.me.y) > 600) continue;
      const n = counts[table.id] || 0;
      Art.box(g, x - 15, y - 9, 30, 18, 9, '#17151f', 2);
      Art.dot(g, x - 6, y, 3.4, n ? (Math.sin(time * 4) > -0.4 ? '#6ee08a' : '#3c8c54') : '#605c68');
      Art.label(g, String(n), x + 6, y + 1, { size: 11, fill: n ? '#d8ffe0' : '#9a96a2', outline: 0 });
    }
  }

  /* ================================================================= map */

  const MAP_COLORS = { g: '#cdc5b3', c: '#7a2a36', s: '#3a3e60', h: '#2c5446', l: '#7c5838', o: '#7a756c', p: '#869688', u: '#77746f', b: '#b09678', v: '#5a1c26', '#': '#201c2c' };
  const MAP_MARKS = {
    slot: ['#d870c0', 0.4], jackpot: ['#e8b845', 1.1], blackjack: ['#48c88c', 1.2], roulette: ['#48c88c', 1.2], dice: ['#48c88c', 1.2],
    crash: ['#e8724c', 1.1], plinko: ['#4cb0e0', 1.1], mines: ['#9cc85c', 1.1], wheel: ['#e8b845', 1.3], atm: ['#6dd89a', 0.8],
    bar: ['#e0a070', 1.4], counter: ['#e0a070', 1.4], cage: ['#6dd89a', 1.8], exit: ['#e8b845', 1],
  };
  const mapColor = (tx, ty) => MAP_COLORS[map.get(tx, ty)];
  function mapMarks(dot) {
    for (const o of map.objects) {
      const mark = MAP_MARKS[o.kind];
      if (mark) dot(o.x, o.y - 16, mark[0], mark[1]);
    }
  }

  /* =============================================================== using */

  const close = () => el('button', { type: 'button', class: 'w-button quiet', text: 'Close', onclick: () => world.closePanel() });

  function panel(title, content, ...buttons) {
    SFX.play('open');
    world.openPanel(title, [...content, el('div', { class: 'w-buttons' }, ...buttons, close())]);
  }

  function cashier() {
    panel('Cashier', [
      el('p', {}, 'Your balance: ', Net.coin(18), ' ', el('b', { text: fmt(world.me.coins) })),
      el('p', { class: 'w-note', text: 'Coin history and code redemption are on your account page.' }),
    ],
    el('button', { type: 'button', class: 'w-button green', text: 'Daily reward', onclick: () => CasinoGames.open('daily') }),
    el('button', { type: 'button', class: 'w-button', text: 'Account', onclick: () => { location.href = '/#/account'; } }));
  }

  function winsPanel() {
    const rows = wins.slice().reverse().map((win) => el('div', {},
      el('span', { text: `${win.name} on ${GAME_NAMES[win.game] || win.game}` }), el('b', { text: fmt(win.payout) })));
    panel('Big wins', [rows.length ? el('div', { class: 'w-rows' }, rows) : el('p', { text: 'No big wins yet today.' })]);
  }

  const LINES = {
    statue: ['A sword in a stone. The island is named for it.', 'The plaque is worn smooth.', 'People rub the hilt for luck.'],
    pool: ['Clean break.', 'Nothing dropped.', 'The cue ball goes in.', 'Two balls down.'],
    safe: ['Locked.', 'The dial spins freely.', 'Empty.', 'Something rattles inside.'],
    gold: ['Heavy. Bolted to the pallet.', 'Stamped with a small sword.', 'Look, do not lift.'],
    strongroom: ['It does not move.', 'Three bolts. All shut.', 'No keyhole on this side.'],
    telescope: ['Lights all over the island.', 'The clock tower, lit.', 'A far islet.', 'Someone ringing the bell by the sea.'],
    throne: ['Comfortable.', 'The best seat in the building.'],
  };
  let lastLine = '';
  function say(list) {
    const choices = list.filter((line) => line !== lastLine);
    lastLine = choices[Math.floor(Math.random() * choices.length)];
    world.toast(lastLine, 3);
  }

  function use(thing) {
    const { action } = thing;
    if (action === 'exit') {
      SFX.play('door');
      location.href = '/hub/?from=casino';
    } else if (PLAYABLE.has(action)) {
      CasinoGames.open(action, { high: !!thing.high });
    } else if (action === 'cashier') {
      cashier();
    } else if (action === 'board' || action === 'screen') {
      winsPanel();
    } else if (action === 'darts') {
      const roll = Math.random();
      const score = roll < 0.04 ? 'Bullseye.' : `You score ${1 + Math.floor(Math.random() * 20) * (roll < 0.25 ? 3 : 1)}.`;
      SFX.play('plink');
      world.toast(score, 2.5);
    } else if (action === 'pool') {
      SFX.play('chip');
      say(LINES.pool);
    } else if (action === 'warm') {
      SFX.play('safe');
      world.toast('Warm.', 2);
      world.burst(thing.object.x, thing.object.y - 30, '#ffb450', 10);
    } else if (LINES[action]) {
      SFX.play('click');
      say(LINES[action]);
    } else if (window.VaultUI) {
      VaultUI.use(thing);
    }
  }

  /* ============================================================== extras */

  // The ticker across the top of the screen.
  let ticker = null;
  let tickerTimer = 0;
  function tick(win) {
    if (!ticker) {
      ticker = el('div', { class: 'c-ticker', role: 'status', hidden: true });
      document.body.append(ticker);
    }
    ticker.replaceChildren(el('span', { class: 'c-tag', text: 'Big win' }),
      el('span', { text: `${win.name} won ${fmt(win.payout)} coins on ${GAME_NAMES[win.game] || win.game}` }));
    ticker.hidden = false;
    clearTimeout(tickerTimer);
    tickerTimer = setTimeout(() => { ticker.hidden = true; }, 6000);
  }

  // Chips click now and then near the tables.
  function update(dt) {
    ambient -= dt;
    if (ambient > 0 || !world || !world.me) return;
    ambient = 1.2 + Math.random() * 3;
    let best = Infinity;
    for (const table of map.tables) best = Math.min(best, Math.hypot(world.me.x - table.x, world.me.y - table.y));
    if (best < 420 && !world.isPanelOpen()) SFX.play('chip', 0.35 * (1 - best / 420) + 0.08);
  }

  const params = new URLSearchParams(location.search);
  let wanted = params.get('game'); // the games list links straight to a game
  const query = {};
  if (params.get('goto')) query.goto = params.get('goto');
  if (location.search) history.replaceState(null, '', location.pathname);

  world = World.start({
    place: 'casino',
    map,
    query,
    clamp: true,
    title: 'Excalibur casino',
    welcomeTitle: 'The Casino',
    welcomeText: 'Walk up to a table or machine and press E.',
    mapLabels: [
      { text: 'Rooftop', x: 21, y: 7.5 }, { text: 'Lounge', x: 61, y: 8.5 }, { text: 'High Limit', x: 10, y: 28 },
      { text: 'Main Floor', x: 40, y: 32 }, { text: 'Slots', x: 70, y: 33 }, { text: 'Vault', x: 11, y: 42 },
      { text: 'Cashier', x: 14, y: 53 }, { text: 'Lobby', x: 40, y: 53 }, { text: 'Café', x: 67, y: 53 },
      { text: 'Owner Vault', x: 108, y: 29 },
    ],
    hooks: {
      paintTile, background, drawObject, above, mapColor, mapMarks, use, update,
      messages: {
        crash: (m) => CasinoGames.crashPushed(m),
        tables: (m) => { counts = m.n || {}; },
        bigwin: (m) => {
          wins.push(m.win);
          wins = wins.slice(-20);
          tick(m.win);
        },
      },
      npcChoices: (npc) => (npc.name === 'Goldie' ? [{ label: 'Daily reward', run: () => CasinoGames.open('daily') }] : []),
      stepSound: (tx, ty) => (['l', 'o', 'b'].includes(map.get(tx, ty)) ? 'woodstep' : 'step'),
      key: (event) => !!window.VaultUI && VaultUI.key(event),
      click: (x, y) => !!window.VaultUI && VaultUI.click(x, y),
      boot: (api) => { if (window.VaultUI) VaultUI.init(api); },
      warp: (m) => { if (window.VaultUI) VaultUI.warped(m); },
      role: (boss) => { if (window.VaultUI) VaultUI.role(boss); },
      welcome(m) {
        wins = m.wins || [];
        counts = m.tables || {};
        CasinoGames.init(world);
        if (window.VaultUI) VaultUI.welcome(m);
        if (!wanted) return;
        const name = wanted;
        wanted = null;
        setTimeout(() => CasinoGames.open(name), 300);
      },
    },
  });
})();
