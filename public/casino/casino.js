/* The casino floor. Walking and chat live in /shared/world.js, games in games.js. */
(() => {
  'use strict';

  const map = Maps.casino();
  const T = map.T;
  const wall = (tx, ty) => map.get(tx, ty) === '#';
  const outside = (tx, ty) => tx < 0 || ty < 0 || tx >= map.W || ty >= map.H;
  let world = null;

  /* ============================================================== ground */

  function paintTile(c, x, y, tx, ty) {
    if (outside(tx, ty)) return false;
    const kind = map.get(tx, ty);
    if (kind === '#') {
      const below = !outside(tx, ty + 1) && !wall(tx, ty + 1) ? map.get(tx, ty + 1) : null;
      Art.wall(c, x, y, T, below);
      // gold trim and an outline where the wall meets floor beside or above it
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
      shade.addColorStop(0, 'rgba(16,10,36,0.5)');
      shade.addColorStop(1, 'rgba(16,10,36,0)');
      c.fillStyle = shade;
      c.fillRect(x, y, T, 18);
    }
    c.fillStyle = Art.OUTLINE;
    if (wall(tx, ty - 1)) c.fillRect(x, y, T, 2);
    if (wall(tx, ty + 1)) c.fillRect(x, y + T - 3, T, 3);
    if (wall(tx - 1, ty)) c.fillRect(x, y, 3, T);
    if (wall(tx + 1, ty)) c.fillRect(x + T - 3, y, 3, T);
    return kind === 'd' ? 'animated' : true;
  }

  const DANCE = ['#ff5fbf', '#57e0ff', '#ffe14a', '#8dff7a', '#b98cff'];

  // The dance floor changes color to the beat.
  function animateTile(g, tx, ty, time) {
    const beat = Math.floor(time * 2.1);
    const color = DANCE[Math.floor(Maps.hash(tx, ty, beat % 97) * DANCE.length)];
    const x = tx * T;
    const y = ty * T;
    g.globalAlpha = (tx + ty + beat) % 2 ? 0.88 : 0.5;
    Art.roundPath(g, x + 4, y + 4, T - 8, T - 8, 7);
    g.fillStyle = color;
    g.fill();
    g.globalAlpha = 1;
    g.strokeStyle = 'rgba(255,255,255,0.55)';
    g.lineWidth = 1.5;
    g.stroke();
  }

  function background(g, w, h) {
    g.fillStyle = '#17112b';
    g.fillRect(0, 0, w, h);
  }

  /* ============================================================= objects */

  // Soft light on machines and signs: [height above the floor, radius]
  const GLOWS = { atm: [52, 52], exit: [60, 78], slot: [52, 48], jackpot: [100, 108], crash: [62, 62], plinko: [62, 62], mines: [62, 62], djbooth: [44, 84] };

  function drawObject(g, o, time) {
    Art.casinoObject(g, o.kind, o.x, o.y, time, o.v, o.data);
    const spot = GLOWS[o.kind];
    if (spot && typeof o.glow === 'string') {
      Art.addGlow(g, o.x, o.y - spot[0], spot[1], o.glow, 0.2 + Math.sin(time * 2.6 + o.x) * 0.05);
    }
  }

  // Moving spotlights over the dance floor.
  function above(g, time) {
    DANCE.slice(0, 4).forEach((color, i) => {
      const x = (30 + Math.sin(time * (0.9 + i * 0.17) + i * 2) * 3.2) * T;
      const y = (5.5 + Math.cos(time * (1.1 + i * 0.13) + i * 3) * 1.8) * T;
      Art.addGlow(g, x, y, 90, color, 0.2);
    });
  }

  /* ================================================================= map */

  const MAP_COLORS = { '#': '#2b2442', g: '#e7e0d2', c: '#a8293c', r: '#5b3592', k: '#2b3a66', l: '#9a6240', d: '#c254a0' };
  const MAP_MARKS = {
    slot: ['#ff8fd8', 0.45], jackpot: ['#ffc933', 1.1], blackjack: ['#2fbf7a', 1.4], roulette: ['#2fbf7a', 1.4],
    crash: ['#ff6f61', 0.7], plinko: ['#57e0ff', 0.7], mines: ['#8dff7a', 0.7], atm: ['#6dffa8', 0.8], bar: ['#ffc07a', 1.5], exit: ['#ffc933', 1],
  };
  const mapColor = (tx, ty) => MAP_COLORS[map.get(tx, ty)];
  function mapMarks(dot) {
    for (const o of map.objects) {
      const mark = MAP_MARKS[o.kind];
      if (mark) dot(o.x, o.y - 16, mark[0], mark[1]);
    }
  }

  /* =============================================================== using */

  function use(thing) {
    if (thing.action === 'exit') {
      SFX.play('door');
      location.href = '/hub/?from=casino';
    } else {
      CasinoGames.open(thing.action);
    }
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
    welcomeTitle: 'Welcome to the casino',
    welcomeText: 'Walk up to a table or machine and press E. Coins here are for fun only.',
    mapLabels: [
      { text: 'Marble Lobby', x: 22, y: 28.5 }, { text: 'Main Floor', x: 22, y: 16.8 }, { text: 'Slots Alley', x: 6.5, y: 16.8 },
      { text: 'The Arcade', x: 37.5, y: 16.8 }, { text: 'The Lounge', x: 17, y: 5.5 }, { text: 'Dance Floor', x: 30, y: 5.5 },
    ],
    hooks: {
      paintTile, animateTile, background, drawObject, above, mapColor, mapMarks, use,
      messages: { crash: (m) => CasinoGames.crashPushed(m) },
      npcChoices: (npc) => (npc.name === 'Goldie' ? [{ label: 'Daily reward', run: () => CasinoGames.open('daily') }] : []),
      stepSound: (tx, ty) => (map.get(tx, ty) === 'l' || map.get(tx, ty) === 'd' ? 'woodstep' : 'step'),
      welcome() {
        CasinoGames.init(world);
        if (!wanted) return;
        const name = wanted;
        wanted = null;
        setTimeout(() => CasinoGames.open(name), 300);
      },
    },
  });
})();
