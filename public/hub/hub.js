/* The hub island. Walking, chat and the on-screen buttons live in /shared/world.js. */
(() => {
  'use strict';

  const { el, api, picture } = Net;
  const map = Maps.hub();
  const T = map.T;
  const W = map.W;
  const NAMES = map.tileNames;
  const GRASS = 1, PLAZA = 2, COBBLE = 3, PLANK = 4, SAND = 5, WATER = 6, SNOW = 7, ICE = 8, CARPET = 9, VOID = 0;

  const SCARECROW_LINES = [
    'Crows? Never heard of them.',
    'I have been standing here ALL day.',
    'The cabbages are growing. I can hear it.',
    'Psst. The well likes visitors.',
    'Nice hat. Mine is nicer.',
  ];

  let games = new Map();          // id -> catalog entry
  let world = null;
  let party = false;
  let spot = null;                // where a surprise drop landed
  let crowSays = null;
  let bouncedAt = -10;
  const drops = new Map();        // coins lying on the ground
  const trampoline = map.objects.find((o) => o.kind === 'trampoline');
  const crow = map.objects.find((o) => o.kind === 'scarecrow');
  const bell = map.objects.find((o) => o.kind === 'bell');
  const well = map.objects.find((o) => o.kind === 'well');

  let snowing = true;
  try { snowing = localStorage.getItem('excalibur.snow') !== 'off'; } catch { /* private mode */ }
  const flakes = Array.from({ length: 110 }, (_, i) => ({
    x: Maps.hash(i, 1, 40), y: Maps.hash(i, 2, 40), r: 1.4 + Maps.hash(i, 3, 40) * 2.6, phase: Maps.hash(i, 4, 40) * 7,
  }));

  /* ============================================================== ground */

  const tintAt = (tx, ty) => map.tints[map.tint[ty * W + tx]] || 'meadow';

  // The island's underside: how many tiles of dirt cliff this empty tile shows.
  function cliffDepth(tx, ty) {
    if (map.get(tx, ty) !== VOID) return 0;
    for (let k = 1; k <= 3; k++) if (map.get(tx, ty - k) !== VOID) return k;
    return 0;
  }
  const solid = (tx, ty) => map.get(tx, ty) !== VOID || cliffDepth(tx, ty) > 0;

  const LIPS = {
    [GRASS]: '#5fae4e', [PLAZA]: '#b6a5de', [COBBLE]: '#928bad', [PLANK]: '#a86f42', [SAND]: '#e7c57d',
    [WATER]: '#bfeaff', [SNOW]: '#e8f4ff', [ICE]: '#bfe6ff', [CARPET]: '#a8293c',
  };

  // Round off the outer corners of ponds, paths and beaches, and the island's top corners.
  function softenCorners(c, x, y, tx, ty, type) {
    if (type === GRASS) {
      for (const [corner, dx] of [['nw', -1], ['ne', 1]]) {
        if (map.get(tx + dx, ty) !== VOID || map.get(tx, ty - 1) !== VOID) continue;
        Art.roundCorner(c, x, y, corner, 22, () => {
          c.globalCompositeOperation = 'destination-out';
          c.fillStyle = '#000';
          c.fillRect(x, y, T, T);
        }, Art.OUTLINE, 3);
      }
      return;
    }
    if (type === CARPET) return;
    const lower = type === WATER ? (n) => n !== WATER && n !== VOID
      : type === ICE ? (n) => n === SNOW
        : type === SAND || type === SNOW ? (n) => n === GRASS
          : (n) => n === GRASS || n === SAND || n === SNOW;
    const color = type === SAND ? 'rgba(150,110,50,0.45)' : type === SNOW || type === ICE ? 'rgba(80,130,180,0.6)' : Art.OUTLINE;
    for (const [corner, dx, dy] of [['nw', -1, -1], ['ne', 1, -1], ['sw', -1, 1], ['se', 1, 1]]) {
      const side = map.get(tx + dx, ty);
      if (!lower(side) || !lower(map.get(tx, ty + dy))) continue;
      const ux = tx + dx;
      Art.roundCorner(c, x, y, corner, type === WATER || type === ICE ? 24 : 18, () => {
        Art.tile(c, NAMES[side], x, y, ux, ty, { tint: tintAt(ux, ty) });
      }, color, 2.5);
    }
  }

  function paintTile(c, x, y, tx, ty) {
    const type = map.get(tx, ty);
    if (type === VOID) {
      const depth = cliffDepth(tx, ty);
      if (!depth) return false;
      Art.cliff(c, x, y, depth, { left: !solid(tx - 1, ty), right: !solid(tx + 1, ty), lip: LIPS[map.get(tx, ty - 1)] }, tx, ty);
      return true;
    }
    Art.tile(c, NAMES[type], x, y, tx, ty, { tint: tintAt(tx, ty), vertical: !!map.upright[ty * W + tx] });
    const around = (test) => ({
      n: test(map.get(tx, ty - 1)), s: test(map.get(tx, ty + 1)),
      w: test(map.get(tx - 1, ty)), e: test(map.get(tx + 1, ty)),
    });
    const soft = (n) => n === GRASS || n === SAND || n === SNOW;
    if (type === WATER) {
      const land = around((n) => n !== WATER && n !== VOID);
      Art.shore(c, x, y, land);
      Art.edge(c, x, y, land, Art.OUTLINE, 2.5);
    } else if (type === PLANK || type === PLAZA || type === COBBLE || type === CARPET) {
      Art.edge(c, x, y, around(soft), 'rgba(27,22,54,0.7)', 2.5);
    } else if (type === SAND) {
      Art.edge(c, x, y, around((n) => n === GRASS), 'rgba(150,110,50,0.45)', 3);
    } else if (type === SNOW) {
      Art.edge(c, x, y, around((n) => n === GRASS), 'rgba(80,130,180,0.55)', 3);
    } else if (type === ICE) {
      Art.edge(c, x, y, around((n) => n === SNOW), 'rgba(60,115,170,0.75)', 3);
    }
    const rim = around((n) => n === VOID);
    rim.s = false;
    Art.edge(c, x, y, rim, Art.OUTLINE, 3);
    softenCorners(c, x, y, tx, ty, type);
    return type === WATER ? 'animated' : true;
  }

  // Far-off islands drifting in the sky: [x, y, size, seed]
  const ISLETS = [
    [-700, 900, 1.4, 3], [-420, 3500, 0.9, 8], [6350, 1300, 1.1, 5], [6200, 4100, 1.5, 11],
    [900, -520, 1.0, 7], [4500, -640, 1.3, 2], [2900, 5750, 1.2, 9], [500, 5400, 0.8, 4], [5200, 5500, 0.9, 6],
  ];

  function background(g, w, h, cam, time, scale) {
    Art.sky(g, w, h, cam.x, cam.y, time);
    for (const [x, y, size, seed] of ISLETS) {
      const sx = w / 2 + (x - cam.x) * scale * 0.55;
      const sy = h / 2 + (y - cam.y) * scale * 0.55 + Math.sin(time * 0.6 + seed) * 8;
      if (sx < -150 * size || sx > w + 150 * size || sy < -120 * size || sy > h + 120 * size) continue;
      Art.islet(g, sx, sy, size * scale * 0.8, seed);
    }
  }

  /* ============================================================= scenery */

  function drawObject(g, o, time, res) {
    if (o.kind === 'fountain') {
      Art.fountain(g, o.x, o.y, time);
    } else if (o.kind === 'gate') {
      Art.gate(g, o.x, o.y, o.data.color, time, o.data.id);
      Art.banner(g, o.x, o.y - 160, o.data.name, o.data.color);
    } else if (o.kind === 'trampoline') {
      const since = time - bouncedAt;
      Art.trampoline(g, o.x, o.y, time, since < 0.9 ? Math.abs(Math.sin(since * 14)) * (1 - since / 0.9) : 0);
    } else {
      Art.stamp(g, o.kind, o.v, o.x, o.y, res);
      if (o.kind === 'windmill') Art.windmillSails(g, o.x, o.y, time);
    }
  }

  /* ================================================================= map */

  const GRASS_MAP = ['#7bcd63', '#89d35e', '#9dceac', '#aece54', '#83d276'];
  const MAP_COLORS = [null, null, '#ded3f7', '#a9a2c4', '#b57a47', '#f4d995', '#47a8e6', '#f2f9ff', '#b9e2ff', '#c0334a'];
  const BIG = {
    house: ['#ff7a7a', 2], barn: ['#e0564a', 3], windmill: ['#f4e2c4', 2], lighthouse: ['#ffffff', 2], casinoDoor: ['#ffc933', 4],
    tree: ['#3f9e55', 0.9], pine: ['#2c8466', 0.9], palm: ['#3fbf66', 0.9], plazaTree: ['#3f9e55', 1.2], stall: ['#ff9f9f', 1.4],
    snowman: ['#ffffff', 1], fountain: ['#47a8e6', 1.8],
  };

  function mapColor(tx, ty) {
    const type = map.get(tx, ty);
    if (type === VOID) return cliffDepth(tx, ty) ? '#7b4a33' : null;
    return type === GRASS ? GRASS_MAP[map.tint[ty * W + tx]] : MAP_COLORS[type];
  }
  function mapMarks(dot) {
    for (const o of map.objects) {
      const big = BIG[o.kind];
      if (big) dot(o.x, o.y - 10, big[0], big[1]);
    }
  }
  function mapDots(dot) {
    for (const o of map.objects) if (o.kind === 'gate') dot(o.x, o.y - 20, o.data.color);
    for (const coin of drops.values()) dot(coin.x, coin.y, '#ffd43b');
  }

  /* ========================================================= extra sights */

  function entities(add, time) {
    for (const coin of drops.values()) {
      add(coin.y, (g) => {
        const age = time - coin.born;
        const fall = coin.kind === 'rain' ? Math.max(0, 1 - age / 1.3) ** 2 * 420 : Math.max(0, 1 - age / 0.5) * 60;
        Art.dropCoin(g, coin.x, coin.y, time, coin.phase, fall);
      });
    }
  }

  function above(g, time) {
    if (crowSays) {
      if (time > crowSays.until) crowSays = null;
      else Art.bubble(g, crowSays.text, crow.x, crow.y - 104);
    }
    if (spot) {
      Art.addGlow(g, spot.x, spot.y - 10, 90, '#ffd43b', 0.25 + Math.sin(time * 5) * 0.08);
      Art.label(g, 'Coin drop', spot.x, spot.y - 92 + Math.sin(time * 4) * 4, { size: 20, fill: '#ffe36b' });
    }
  }

  const PARTY = ['#ff5fbf', '#57e0ff', '#ffe14a', '#8dff7a', '#b98cff'];
  const mod = (a, n) => ((a % n) + n) % n;

  function screen(g, width, height, cam, time) {
    if (party) {
      g.save();
      g.fillStyle = 'rgba(40,10,80,0.16)';
      g.fillRect(0, 0, width, height);
      g.globalCompositeOperation = 'lighter';
      PARTY.forEach((color, i) => {
        const x = width * (0.5 + 0.45 * Math.sin(time * (0.7 + i * 0.13) + i * 1.9));
        const y = height * (0.5 + 0.4 * Math.cos(time * (0.9 + i * 0.11) + i * 2.7));
        Art.glow(g, x, y, Math.min(width, height) * 0.28, color, 0.3 + 0.1 * Math.sin(time * 8 + i));
      });
      for (let i = 0; i < 34; i++) {
        const x = mod(Maps.hash(i, 1, 55) * width + Math.sin(time + i) * 40, width);
        const y = mod(Maps.hash(i, 2, 55) * height + time * (40 + (i % 5) * 18), height);
        g.fillStyle = PARTY[i % PARTY.length];
        g.fillRect(x, y, 6, 4);
      }
      g.restore();
    }
    if (snowing) {
      for (const f of flakes) {
        const x = mod(f.x * (width + 40) + Math.sin(time * 0.8 + f.phase) * 18 - cam.left * 0.35, width + 40) - 20;
        const y = mod(f.y * (height + 40) + time * (18 + f.r * 9) - cam.top * 0.35, height + 40) - 20;
        Art.flake(g, x, y, f.r);
      }
    }
  }

  /* ========================================================= using things */

  function portal(thing) {
    const game = thing.game;
    const info = games.get(game.id) || { blurb: '', price: 0 };
    const cover = picture(400, 225, (c) => Art.cover(c, 400, 225, game.id, game.color));
    const owned = world.user.owned.game.includes(game.id);
    const price = !info.price ? 'Free to play when it opens.'
      : owned ? 'In your library.' : `Costs ${info.price.toLocaleString('en-US')} coins in the Store.`;
    SFX.play('door');
    world.openPanel(game.name, [
      cover,
      el('p', { text: info.blurb }),
      el('p', { text: 'This game is still being built. Coming soon.' }),
      el('p', { text: price }),
      el('div', { class: 'w-buttons' }, el('button', { type: 'button', class: 'w-button', text: 'Back to the island', onclick: () => world.closePanel() })),
    ]);
  }

  let wishing = false;
  async function wish() {
    if (wishing) return;
    wishing = true;
    try {
      const reply = await api('/api/wish', {});
      SFX.play('wish');
      world.burst(well.x, well.y - 50, '#9fe3ff', 14);
      world.toast(reply.text, 4.5);
    } catch (err) {
      world.toast(err.message);
      SFX.play('error');
    }
    wishing = false;
  }

  function ringBell(volume) {
    SFX.play('bell', volume);
    world.burst(bell.x, bell.y - 50, '#ffe27a', 8);
  }

  function use(thing) {
    const { action } = thing;
    if (action === 'portal') {
      portal(thing);
    } else if (action === 'sign') {
      SFX.play('open');
      world.openPanel(thing.title, el('ul', { class: 'w-list' }, thing.lines.map((line) => el('li', { text: line }))));
    } else if (action === 'casino') {
      SFX.play('door');
      location.href = '/casino/';
    } else if (action === 'wish') {
      wish();
    } else if (action === 'wardrobe') {
      SFX.play('open');
      Shop.wardrobe(world);
    } else if (action === 'bounce') {
      if (world.time - bouncedAt < 0.85) return;
      bouncedAt = world.time;
      world.jump(world.me, 90, 0.85);
      world.send({ t: 'hop' });
      SFX.play('bounce');
      world.burst(trampoline.x, trampoline.y - 30, '#ffffff', 8);
    } else if (action === 'bell') {
      ringBell(1);
      world.send({ t: 'bell' });
    } else if (action === 'scarecrow') {
      const choices = SCARECROW_LINES.filter((line) => !crowSays || line !== crowSays.text);
      crowSays = { text: choices[Math.floor(Math.random() * choices.length)], until: world.time + 3.5 };
      SFX.play('caw');
    }
  }

  /* ============================================================ messages */

  function addDrop(coin, born) {
    drops.set(coin.id, { ...coin, born, phase: Math.random() * 6 });
  }

  const messages = {
    drop(m) {
      for (const coin of m.coins) addDrop(coin, world.time + (coin.kind === 'rain' ? Math.random() * 0.4 : 0));
    },
    dropGone(m) {
      for (const id of m.ids) {
        const coin = drops.get(id);
        if (!coin) continue;
        drops.delete(id);
        if (m.by) world.burst(coin.x, coin.y - 16, '#ffd43b', 6);
      }
    },
    bell() { ringBell(world.loudness(bell.x, bell.y)); },
  };

  function onEvent(event) {
    party = !!event && event.type === 'party';
    spot = event && event.type === 'drop' && event.spot ? event.spot : null;
  }

  /* =============================================================== start */

  const params = new URLSearchParams(location.search);
  const query = {};
  for (const key of ['from', 'goto']) if (params.get(key)) query[key] = params.get(key);
  if (location.search) history.replaceState(null, '', location.pathname);

  api('/api/catalog').then((catalog) => { games = new Map(catalog.games.map((g) => [g.id, g])); }).catch(() => {});

  world = World.start({
    place: 'hub',
    map,
    query,
    title: 'Excalibur hub world',
    welcomeTitle: 'Welcome to the island',
    welcomeText: 'Games are through the portals up north. The casino is behind the big gold door out east.',
    mapLabels: [
      { text: 'Portal Plaza', x: 70.5, y: 15 }, { text: 'Town Square', x: 70.5, y: 64 }, { text: 'Playground Park', x: 25, y: 49 },
      { text: 'Frosty Corner', x: 112, y: 36 }, { text: 'Casino Row', x: 119, y: 63 }, { text: 'Sunny Farm', x: 31, y: 94 },
      { text: 'Sandy Cove', x: 108, y: 95 },
    ],
    hooks: {
      paintTile,
      animateTile: (g, tx, ty, time) => Art.shimmer(g, tx * T, ty * T, tx, ty, time),
      background,
      drawObject,
      mapColor, mapMarks, mapDots,
      entities, above, screen, use, messages,
      event: onEvent,
      track: (area) => (party ? 'party' : map.areas[area].track),
      npcChoices: (npc) => (npc.action === 'shop' ? [{ label: 'Show me', run: () => Shop.shop(world) }] : []),
      hidePrompt: (thing) => crowSays && thing.action === 'scarecrow',
      stepSound(tx, ty) {
        const type = map.get(tx, ty);
        return type === PLANK ? 'woodstep' : type === SAND || type === SNOW ? 'sandstep' : 'step';
      },
      welcome(m) {
        drops.clear();
        for (const coin of m.drops || []) addDrop(coin, -10);
      },
    },
  });
})();
