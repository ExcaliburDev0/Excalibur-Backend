/*
 * The two walkable worlds, as plain data. The browser draws them and the server
 * uses the very same data to check that nobody walks through walls.
 * Browser: window.Maps. Node: require('./maps.js').
 */
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Maps = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const BODY = 13;     // collision radius at the feet
  const CELL = 120;    // size of a collision bucket

  function rng(seed) {
    let s = seed | 0;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash(x, y, salt = 0) {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(salt | 0, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // Would a circle of radius r at (px, py) hit a solid tile or a solid object?
  function collider(T, objects, solidTile) {
    const buckets = new Map();
    for (const o of objects) {
      if (!o.solid) continue;
      const b = o.solid.box;
      const s = b
        ? { x0: o.x + b[0], y0: o.y + b[1], x1: o.x + b[0] + b[2], y1: o.y + b[1] + b[3] }
        : { r: o.solid.r, x: o.x, y: o.y - 4, x0: o.x - o.solid.r, y0: o.y - 4 - o.solid.r, x1: o.x + o.solid.r, y1: o.y - 4 + o.solid.r };
      for (let i = Math.floor(s.x0 / CELL); i <= Math.floor(s.x1 / CELL); i++) {
        for (let j = Math.floor(s.y0 / CELL); j <= Math.floor(s.y1 / CELL); j++) {
          const key = i + j * 1000;
          if (!buckets.has(key)) buckets.set(key, []);
          buckets.get(key).push(s);
        }
      }
    }
    return (px, py, r = BODY) => {
      for (let ty = Math.floor((py - r) / T); ty <= Math.floor((py + r) / T); ty++) {
        for (let tx = Math.floor((px - r) / T); tx <= Math.floor((px + r) / T); tx++) {
          if (!solidTile(tx, ty)) continue;
          const dx = px - Math.max(tx * T, Math.min(px, tx * T + T));
          const dy = py - Math.max(ty * T, Math.min(py, ty * T + T));
          if (dx * dx + dy * dy < r * r) return true;
        }
      }
      for (let i = Math.floor((px - r) / CELL); i <= Math.floor((px + r) / CELL); i++) {
        for (let j = Math.floor((py - r) / CELL); j <= Math.floor((py + r) / CELL); j++) {
          for (const s of buckets.get(i + j * 1000) || []) {
            if (s.r) {
              if ((px - s.x) ** 2 + (py - s.y) ** 2 < (r + s.r) ** 2) return true;
            } else {
              const dx = px - Math.max(s.x0, Math.min(px, s.x1));
              const dy = py - Math.max(s.y0, Math.min(py, s.y1));
              if (dx * dx + dy * dy < r * r) return true;
            }
          }
        }
      }
      return false;
    };
  }

  /* ===================================================================== hub */

  // The five arcade games behind the portals.
  const PORTAL_GAMES = [
    { id: 'siege', name: 'Neon Siege', color: '#80609c' },
    { id: 'rooftop', name: 'Rooftop Run', color: '#b0673f' },
    { id: 'beatline', name: 'Beat Line', color: '#3f7fa8' },
    { id: 'gridlock', name: 'Gridlock', color: '#3f8c66' },
    { id: 'lastline', name: 'Last Line', color: '#878c44' },
  ];

  const HUB_AREAS = {
    plaza: { name: 'Portal Plaza', track: 'plaza', color: '#c8d2e6' },
    square: { name: 'Town Square', track: 'town', color: '#f0c860' },
    park: { name: 'The Park', track: 'park', color: '#a5dc8c' },
    camp: { name: 'Hilltop Camp', track: 'meadow', color: '#e8b07a' },
    snow: { name: 'The Snowfield', track: 'snow', color: '#c4e4f6' },
    casino: { name: 'Casino Row', track: 'casinorow', color: '#f0c04a' },
    farm: { name: 'The Farm', track: 'farm', color: '#e8b06a' },
    cove: { name: 'The Cove', track: 'cove', color: '#86d4e6' },
    dock: { name: 'Fishing Pond', track: 'cove', color: '#9cc8e0' },
    sword: { name: 'Sword Green', track: 'meadow', color: '#cfd6c0' },
    meadow: { name: 'The Meadows', track: 'meadow', color: '#bfe09a' },
  };

  const npcDef = (id, name, title, at, color, hat, lines, extra = {}) => ({ id, name, title, at, color, hat, lines, ...extra });

  const HUB_NPCS = [
    npcDef('pip', 'Pip', 'Guide', [67.2, 69], '#58a8ff', 'cap', [
      'The arcade portals are at the north end of the island.',
      'The casino is east. Follow the road.',
      'Press M for the full map.',
      'Q opens quick chat. X opens emotes.',
      'The daily reward is in Rewards, or at the casino ATM.']),
    npcDef('mara', 'Mara', 'Shop', [62.4, 66.2], '#c8607a', 'flower', [
      'The featured items change every day.',
      'You can try anything on before buying.',
      'The weekly bundle is cheaper than buying each piece.',
      'Hats, jackets, pets. Have a look.'], { action: 'shop' }),
    npcDef('gus', 'Gus', 'Farmer', [31.5, 92.2], '#ffa447', 'cap', [
      'Cabbages handle the cold better than I do.',
      'Coin drops sometimes land out here during events.',
      'The windmill has not stopped all winter.',
      'Go in through the gap in the fence.']),
    npcDef('nell', 'Nell', 'Lifeguard', [108.3, 91.2], '#ff6b6b', 'headphones', [
      'Too cold for swimming.',
      'The bell on the pier carries across the island.',
      'Good view from the end of the pier.',
      'The lighthouse stays lit all night.']),
    npcDef('ollie', 'Ollie', 'Snow sculptor', [105.5, 41.8], '#43d6c5', 'beanie', [
      'That is my fifth snowman this week.',
      'The pond is frozen solid. You can walk on it.',
      'The fire is a good place to wait.',
      'The pines keep the wind off.']),
    npcDef('vinnie', 'Vinnie', 'Doorman', [118.2, 66.4], '#4a4f6e', 'tophat', [
      'The tables are open all day.',
      'High Limit needs 5,000 coins.',
      'The machines out here work the same as the ones inside.',
      'The rooftop terrace is at the north end.',
      'Mind the step.']),
    npcDef('rae', 'Rae', 'Scorekeeper', [66.4, 26.9], '#a07cff', 'headphones', [
      'Top scores go on the board.',
      'Each game keeps its own list.',
      'Arcade runs pay coins, up to a daily limit.',
      'Walk into a portal to see the game.']),
    npcDef('sol', 'Sol', 'Camper', [36.4, 27.2], '#6bdc7a', 'beanie', [
      'The fire is still going.',
      'Quieter up here than the square.',
      'You can see the portals from the ridge.',
      'I came for a night. It has been a week.']),
    npcDef('bo', 'Bo', 'Angler', [27.4, 73], '#ffd43b', 'cap', [
      'Cast from the end of the dock.',
      'Nothing big in this pond. Still worth a try.',
      'Patience is most of it.',
      'The farm is just south of here.']),
    npcDef('wren', 'Wren', 'Caretaker', [73.2, 86.2], '#8c93ad', 'none', [
      'The sword has been in that stone as long as anyone remembers.',
      'People try it every day. Go ahead.',
      'The island is named for it.',
      'The benches here are the quietest on the island.']),
  ];

  // People with somewhere to be. Routes are in tiles and walked in a loop.
  const walkerDef = (name, color, hat, route, lines, speed = 58) => ({ name, title: '', color, hat, route, lines, speed });
  const HUB_WALKERS = [
    walkerDef('Ash', '#58a8ff', 'beanie', [[68, 58.6], [73, 58.6], [73, 69.4], [68, 69.4]],
      ['Doing laps. Keeps me warm.', 'Have you tried the portals?', 'Nice day for it.']),
    walkerDef('Kit', '#ff84c1', 'none', [[87, 64.4], [96, 64.4], [108, 64.4], [96, 64.4]],
      ['Off to the slot row.', 'The casino has a rooftop, you know.', 'Long road, good view.'], 66),
    walkerDef('Milo', '#6bdc7a', 'cap', [[54, 63.6], [43.4, 63.6], [43.4, 52], [43.4, 63.6]],
      ['Heading to the park.', 'The trampoline is still there.', 'See you around.'], 62),
    walkerDef('June', '#ffd43b', 'flower', [[70.4, 49.5], [70.4, 31.5]],
      ['Back and forth to the plaza.', 'I am working on my high score.', 'The gates light up at night.'], 54),
    walkerDef('Ravi', '#a07cff', 'headphones', [[62.4, 77], [62.4, 91.6], [48, 91.6], [62.4, 91.6]],
      ['Going down to the farm.', 'Good road for a walk.', 'Watch for coin drops.'], 60),
    walkerDef('Noor', '#43d6c5', 'beanie', [[78.4, 77], [78.4, 91.6], [92, 91.6], [78.4, 91.6]],
      ['The cove is this way.', 'Ring the bell if you pass it.', 'Cold by the water.'], 56),
    walkerDef('Theo B.', '#ffa447', 'cap', [[60, 24], [80, 24]],
      ['Which gate first?', 'Gridlock is harder than it looks.', 'One more run.'], 50),
    walkerDef('Lena', '#ff6b6b', 'none', [[33.4, 44], [33.4, 31]],
      ['The camp is up the path.', 'Fresh air.', 'Quiet today.'], 48),
  ];

  const HUB_SOLIDS = {
    tree: { r: 12 }, pine: { r: 11 }, bush: { r: 15 }, rock: { r: 18 }, stump: { r: 14 }, palm: { r: 11 },
    umbrella: { r: 9 }, lighthouse: { r: 34 }, bell: { box: [-28, -10, 56, 14] }, hay: { box: [-25, -20, 50, 22] },
    scarecrow: { r: 9 }, fenceH: { box: [-22, -10, 44, 12] }, fenceV: { box: [-5, -42, 10, 44] },
    barn: { box: [-84, -56, 168, 58] }, windmill: { box: [-40, -34, 80, 36] }, sunflower: { r: 7 }, lamp: { r: 8 },
    crate: { box: [-19, -22, 38, 24] }, barrel: { r: 15 }, house: { box: [-64, -52, 128, 54] },
    bench: { box: [-37, -18, 74, 20] }, planter: { r: 19 }, signpost: { r: 9 }, well: { r: 38 },
    wardrobe: { box: [-46, -20, 92, 22] }, pennant: { r: 6 }, stall: { box: [-50, -28, 100, 30] }, plazaTree: { r: 24 },
    fountain: { box: [-60, -40, 120, 54] }, gate: { box: [-52, -16, 104, 18] }, casinoDoor: { box: [-150, -76, 300, 78] },
    snowman: { r: 17 }, slide: { box: [-52, -24, 104, 28] }, swings: { box: [-58, -14, 116, 18] },
    trampoline: { r: 28 }, npc: { r: 13 },
    slot: { box: [-24, -24, 48, 26] }, clocktower: { box: [-36, -34, 72, 36] }, scoreboard: { box: [-52, -16, 104, 18] },
    tent: { box: [-54, -40, 108, 42] }, campfire: { r: 20 }, swordstone: { r: 30 }, telescope: { r: 11 }, mailbox: { r: 9 },
  };
  // Things that fade when you walk behind them: [half width, height].
  const HUB_TALL = {
    tree: [36, 112], pine: [30, 112], house: [72, 146], barn: [92, 150], windmill: [60, 190], lighthouse: [42, 204],
    palm: [52, 140], plazaTree: [36, 112], stall: [56, 100], casinoDoor: [150, 230], gate: [56, 150],
    clocktower: [44, 230], tent: [58, 96], scoreboard: [56, 108],
  };

  const H_VOID = 0, H_GRASS = 1, H_PLAZA = 2, H_COBBLE = 3, H_PLANK = 4, H_SAND = 5, H_WATER = 6, H_SNOW = 7, H_ICE = 8, H_CARPET = 9;
  const HUB_TILES = [null, 'grass', 'plaza', 'cobble', 'plank', 'sand', 'water', 'snow', 'ice', 'carpet'];
  const TINTS = ['meadow', 'park', 'frost', 'farm', 'cove'];

  function hubAreaAt(x, y) {
    const tx = x / 40;
    const ty = y / 40;
    if (tx >= 50 && tx < 91 && ty >= 9 && ty < 32) return 'plaza';
    if (tx >= 53 && tx < 88 && ty >= 50 && ty < 78) return 'square';
    if (Math.hypot(tx - 121, ty - 65) < 13) return 'casino';
    if (Math.hypot(tx - 33, ty - 24) < 11) return 'camp';
    if (Math.hypot(tx - 70, ty - 84) < 9) return 'sword';
    if (Math.hypot(tx - 22, ty - 74) < 8) return 'dock';
    if (Math.hypot(tx - 25, ty - 49) < 19) return 'park';
    if (Math.hypot(tx - 112, ty - 36) < 18) return 'snow';
    if (Math.hypot(tx - 32, ty - 94) < 20) return 'farm';
    if (Math.hypot(tx - 108, ty - 95) < 21) return 'cove';
    return 'meadow';
  }

  let hubCache = null;
  function hub() {
    if (hubCache) return hubCache;
    const T = 40, W = 140, H = 128;
    const tiles = new Uint8Array(W * H);
    const tint = new Uint8Array(W * H);
    const upright = new Uint8Array(W * H);  // boards run north-south on east-west roads
    const reserved = new Uint8Array(W * H);
    let objects = [];
    const usables = [];
    const rand = rng(20261);

    const inMap = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
    const get = (x, y) => (inMap(x, y) ? tiles[y * W + x] : H_VOID);
    const set = (x, y, type) => { if (get(x, y) !== H_VOID) tiles[y * W + x] = type; };
    const eachTile = (fn) => { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) fn(x, y); };

    function disc(type, cx, cy, rx, ry, wobble = 0.1) {
      eachTile((x, y) => {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (Math.hypot(dx, dy) < 1 + wobble * Math.sin(Math.atan2(dy, dx) * 5 + cx)) set(x, y, type);
      });
    }
    function block(type, x0, y0, x1, y1, corner = 0) {
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const dx = Math.max(x0 + corner - (x + 0.5), x + 0.5 - (x1 - corner), 0);
          const dy = Math.max(y0 + corner - (y + 0.5), y + 0.5 - (y1 - corner), 0);
          if (dx * dx + dy * dy <= corner * corner) set(x, y, type);
        }
      }
    }
    function road(points) {
      for (let i = 1; i < points.length; i++) {
        const [ax, ay] = points[i - 1];
        const [bx, by] = points[i];
        const across = ay === by;
        for (let x = Math.min(ax, bx) - 1; x <= Math.max(ax, bx) + 1; x++) {
          for (let y = Math.min(ay, by) - 1; y <= Math.max(ay, by) + 1; y++) {
            set(x, y, H_PLANK);
            if (inMap(x, y)) upright[y * W + x] = across ? 1 : 0;
          }
        }
      }
    }

    /* the floating island */
    eachTile((x, y) => {
      const dx = (x + 0.5 - 70) / 65;
      const dy = (y + 0.5 - 61.5) / 58;
      const a = Math.atan2(dy, dx);
      const wobble = 0.018 * Math.sin(a * 5 + 1.3) + 0.012 * Math.sin(a * 11 + 4) + 0.008 * Math.sin(a * 23 + 2);
      if (Math.cbrt(Math.abs(dx) ** 3 + Math.abs(dy) ** 3) < 1 + wobble) tiles[y * W + x] = H_GRASS;
    });
    eachTile((x, y) => {
      const j = hash(x, y, 90) * 2.5;
      let k = 0;
      if (Math.hypot(x - 25, y - 49) + j < 19) k = 1;
      else if (Math.hypot(x - 112, y - 36) + j < 20) k = 2;
      else if (Math.hypot(x - 32, y - 94) + j < 20) k = 3;
      else if (Math.hypot(x - 108, y - 95) + j < 22) k = 4;
      tint[y * W + x] = k;
    });

    /* ground */
    disc(H_SAND, 108, 95, 17, 16);
    disc(H_COBBLE, 27, 49.5, 8, 6.5);
    disc(H_SNOW, 112, 36, 14.5, 12.5, 0.09);
    disc(H_ICE, 116, 34, 6.2, 4.6, 0.05);
    for (const [x, y, rx, ry] of [[16, 41, 4.3, 3.3], [46, 36, 4.3, 3.3], [70, 100, 7.3, 4.3], [20, 75, 4.3, 3.3], [112.5, 99, 9, 7]]) {
      disc(H_WATER, x, y, rx, ry, 0.06);
    }
    for (const type of [H_WATER, H_COBBLE, H_SAND, H_SNOW, H_ICE]) {
      const trim = [];
      eachTile((x, y) => {
        if (get(x, y) !== type) return;
        const outside = [get(x + 1, y), get(x - 1, y), get(x, y + 1), get(x, y - 1)].filter((n) => n !== type && n !== H_VOID);
        if (outside.length >= 3) trim.push([x, y, outside[0]]);
      });
      for (const [x, y, other] of trim) set(x, y, other);
    }

    road([[70, 29], [70, 53]]);
    road([[56, 64], [43, 64], [43, 50], [33, 50]]);
    road([[84, 64], [113, 64]]);
    road([[97, 64], [97, 41], [102, 41]]);
    road([[62, 75], [62, 92], [44, 92]]);
    road([[78, 75], [78, 92], [94, 92]]);
    road([[33, 49], [33, 28]]);                  // park -> hilltop camp
    road([[43, 64], [43, 75], [27, 75]]);        // west road -> fishing pond
    road([[70, 75], [70, 80]]);                  // town square -> sword green

    block(H_COBBLE, 55, 52, 86, 76, 4);     // town square
    block(H_PLAZA, 57, 54, 84, 74, 3);
    block(H_COBBLE, 66, 60, 75, 67, 2);     // fountain ring
    block(H_PLAZA, 52, 12, 89, 30, 4);      // portal plaza
    block(H_COBBLE, 110, 57, 131, 74, 4);   // casino row
    block(H_PLAZA, 112, 59, 129, 72, 3);
    block(H_CARPET, 120, 63, 124, 72);
    block(H_PLANK, 111, 88, 114, 101);      // pier
    block(H_COBBLE, 27, 20, 40, 30, 4);     // hilltop camp
    block(H_PLANK, 20, 74, 27, 77);         // fishing dock
    block(H_COBBLE, 64, 79, 77, 89, 5);     // sword green
    block(H_PLAZA, 67, 81, 74, 87, 3);
    block(H_CARPET, 112, 63, 118, 65);      // carpet along the outdoor slots
    block(H_CARPET, 126, 63, 131, 65);
    for (let y = 88; y < 101; y++) for (let x = 111; x < 114; x++) upright[y * W + x] = 0;

    /* placing things (coordinates are in tiles) */
    function add(kind, tx, ty, options = {}) {
      const object = {
        kind, v: options.v || 0, x: Math.round(tx * T), y: Math.round(ty * T),
        solid: HUB_SOLIDS[kind] || null, tall: HUB_TALL[kind] || null, data: options.data || null,
      };
      objects.push(object);
      return object;
    }
    function usable(object, action, text, top, reach, extra = {}) {
      usables.push({ x: object.x, y: object.y, action, text, top, reach, object, ...extra });
    }
    function reserve(x0, y0, x1, y1) {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (inMap(x, y)) reserved[y * W + x] = 1;
    }
    function signpost(tx, ty, title, lines) {
      usable(add('signpost', tx, ty), 'sign', 'Read', 90, 66, { title, lines });
    }

    for (const npc of HUB_NPCS) {
      const o = add('npc', npc.at[0], npc.at[1], { data: npc });
      usables.push({ x: o.x, y: o.y + 8, action: 'talk', text: 'Talk', top: 112, reach: 66, object: o, npc });
    }

    /* Town Square */
    add('fountain', 70.5, 63.8);
    usable(add('well', 62.5, 60.2), 'wish', 'Toss a coin (1 coin)', 112, 84);
    usable(add('wardrobe', 78.5, 60.5), 'wardrobe', 'Change your look', 110, 84);
    for (const [x, y, v] of [[66, 60.4, 0], [75, 60.4, 1], [66, 67.4, 2], [75, 67.4, 3]]) add('planter', x, y, { v });
    add('bench', 63, 70.4);
    add('bench', 78, 69);
    for (const [x, y] of [[56, 54], [85, 54], [56, 75.7], [85, 75.7], [67.7, 53.7], [73.3, 53.7]]) add('lamp', x, y);
    [[50.5, 58], [50.5, 73], [90.5, 58], [90.5, 73], [61, 49], [80, 49]].forEach(([x, y], v) => add('house', x, y, { v }));
    add('stall', 60, 65.4, { v: 0 });
    add('stall', 81, 65.5, { v: 1 });
    [[65.3, 56.6], [75.7, 56.6], [60, 70.8], [81, 70.8]].forEach(([x, y], v) => add('plazaTree', x, y, { v }));
    add('planter', 68, 73.4, { v: 1 });
    add('planter', 73.4, 73.4, { v: 3 });
    usable(add('clocktower', 60.4, 56.4), 'clock', 'Check the time', 210, 82);
    usable(add('mailbox', 76.6, 55.6), 'mail', 'Check the post', 84, 60);
    signpost(73.6, 71.4, 'Town Square', ['North: Portal Plaza', 'East: Casino Row', 'North-east: Snowfield',
      'West: Park, Hilltop Camp', 'South: Sword Green', 'South-west: Farm', 'South-east: Cove']);
    reserve(46, 45, 95, 78);

    /* Portal Plaza */
    PORTAL_GAMES.forEach((game, i) => {
      const x = 70.5 + (i - (PORTAL_GAMES.length - 1) / 2) * 5.6;
      const gate = add('gate', x, 19.5, { data: game });
      usables.push({ x: gate.x, y: gate.y + 12, action: 'portal', text: game.name, top: 188, reach: 78, game, object: gate });
    });
    for (let i = 0; i <= PORTAL_GAMES.length; i++) add('pennant', 70.5 + (i - PORTAL_GAMES.length / 2) * 5.6, 18.7, { v: i });
    usable(add('scoreboard', 63.4, 26.6), 'scores', 'High scores', 116, 76);
    for (const [x, y] of [[53.7, 15.5], [87.3, 15.5], [53.7, 28], [87.3, 28], [62, 28.6], [79, 28.6]]) add('lamp', x, y);
    for (const x of [57.5, 83.5]) add('bench', x, 24);
    for (const x of [74.5, 79]) add('bench', x, 27.4);
    for (const [x, v] of [[66.3, 2], [74.7, 0]]) add('planter', x, 29, { v });
    reserve(49, 9, 92, 33);

    /* Casino Row */
    const door = add('casinoDoor', 122, 63);
    usables.push({ x: door.x, y: door.y + 20, action: 'casino', text: 'Enter the casino', top: 150, reach: 74, object: door });
    for (const [x, y] of [[119, 67], [125, 67], [119, 71], [125, 71]]) add('lamp', x, y, { v: 1 });
    for (const [x, y, v] of [[113, 60, 1], [131, 67.6, 2], [113, 70.5, 0], [128, 70.8, 3]]) add('planter', x, y, { v });
    // the outdoor slot row along the casino frontage
    [112.4, 113.7, 115.0, 116.3, 126.7, 128.0, 129.3].forEach((x, i) => {
      const o = add('slot', x, 63.1, { v: i % 3 });
      usables.push({ x: o.x, y: o.y + 24, action: 'slots', text: 'Play slots', top: 104, reach: 36, object: o });
    });
    add('slotsign', 114.35, 62.2, { data: { text: 'SLOTS' } });
    add('slotsign', 128, 62.2, { data: { text: 'SLOTS' } });
    add('bench', 115.5, 70);
    signpost(110.6, 66.8, 'Casino Row', ['Casino entrance', 'Outdoor slots along the front', 'West: Town Square']);
    reserve(109, 55, 132, 76);

    /* Frosty Corner */
    for (const [x, y, v] of [[108, 33, 0], [107, 45, 1], [119.5, 42.5, 2], [113, 27, 3]]) add('snowman', x, y, { v });
    add('house', 104, 33, { v: 1 });
    add('bench', 115, 41);
    for (const [x, y] of [[100, 39], [111, 41.5], [121, 38.8]]) add('lamp', x, y);
    signpost(100.5, 43.4, 'Snowfield', ['Frozen pond ahead', 'South: East road']);
    usable(add('campfire', 111.6, 44.6), 'warm', 'Warm up', 72, 66);
    add('bench', 108.8, 46.6);
    add('bench', 115, 46);
    reserve(108, 29, 124, 40);

    /* Playground Park */
    usable(add('trampoline', 26, 47.4), 'bounce', 'Bounce', 74, 70);
    add('slide', 21, 52);
    add('swings', 31, 46.4);
    add('house', 18, 60, { v: 3 });
    add('house', 38.6, 37, { v: 5 });
    for (const [x, y] of [[23, 55], [33, 54], [20.5, 45.5], [31, 41.5]]) add('bench', x, y);
    for (const [x, y] of [[30, 54], [20, 49], [37.5, 47.5], [37.5, 52.8]]) add('lamp', x, y);
    signpost(35.4, 53.4, 'The Park', ['North: Hilltop Camp', 'East: Town Square']);
    reserve(18, 42, 35, 57);

    /* Hilltop Camp */
    add('tent', 29.6, 22.6, { v: 0 });
    add('tent', 37.4, 22.4, { v: 1 });
    usable(add('campfire', 33.4, 25), 'warm', 'Warm up', 72, 66);
    add('bench', 30, 26.6);
    add('bench', 33.4, 28.2);
    add('crate', 27.8, 25);
    add('barrel', 27.8, 26.4);
    usable(add('telescope', 39.4, 26.4), 'telescope', 'Look through', 84, 58);
    for (const [x, y] of [[27.6, 20.8], [39.6, 20.8], [31.2, 31], [35.6, 31], [31.2, 41], [35.6, 41]]) add('lamp', x, y);
    signpost(35.8, 34.6, 'Hilltop Camp', ['North: Camp', 'South: The Park']);
    reserve(26, 18, 42, 33);

    /* Fishing Pond */
    usable(add('crate', 20.6, 74.4), 'fish', 'Cast a line', 64, 70);
    add('barrel', 26.4, 77.6);
    add('bench', 30, 72.8);
    for (const [x, y] of [[27.6, 77.6], [33, 72.6], [41, 77]]) add('lamp', x, y);
    signpost(40.6, 72.6, 'Fishing Pond', ['West: Dock', 'East: West road']);
    reserve(18, 70, 32, 78);

    /* Sword Green */
    usable(add('swordstone', 70.5, 84), 'sword', 'Try the sword', 106, 70);
    for (const [x, y] of [[65.6, 80.4], [75.4, 80.4], [65.6, 87.8], [75.4, 87.8]]) add('lamp', x, y);
    add('bench', 66.4, 84.4);
    add('bench', 74.8, 84.4);
    add('planter', 68.4, 88.4, { v: 2 });
    add('planter', 72.6, 88.4, { v: 1 });
    reserve(63, 78, 78, 90);

    /* Sunny Farm */
    function field(x0, y0, x1, y1, gapSide, crop) {
      const middle = Math.floor((x0 + x1) / 2);
      for (let x = x0; x < x1; x++) {
        const gap = Math.abs(x - middle) <= 1;
        if (!(gap && gapSide === 'top')) add('fenceH', x + 0.5, y0);
        if (!(gap && gapSide === 'bottom')) add('fenceH', x + 0.5, y1);
      }
      for (let y = y0 + 1; y <= y1; y++) { add('fenceV', x0, y); add('fenceV', x1, y); }
      for (let y = y0 + 1.6; y < y1 - 0.3; y += 1.7) {
        for (let x = x0 + 1.2; x < x1 - 0.6; x += 1.8) {
          if (Math.abs(x - middle - 0.5) > 1.2) add(crop, x, y, { v: (x * 3 + y) | 0 });
        }
      }
      reserve(x0 - 1, y0 - 1, x1 + 2, y1 + 2);
    }
    field(27, 97, 38, 102, 'top', 'cabbage');
    field(17, 79, 28, 84, 'bottom', 'carrot');
    add('barn', 24, 94);
    reserve(20, 89, 29, 96);
    add('windmill', 43.5, 103.5);
    add('house', 39, 80, { v: 4 });
    usable(add('scarecrow', 34.5, 90), 'scarecrow', 'Say hello', 108, 68);
    for (let i = 0; i < 5; i++) add('sunflower', 36.5 + i * 1.1, 94.6);
    add('hay', 29.5, 93);
    add('hay', 30.8, 94);
    add('hay', 20.5, 98);
    for (const [x, y] of [[46, 89.8], [40, 93.8]]) add('lamp', x, y);
    signpost(47, 94.3, 'The Farm', ['Mind the crops', 'North-east: Town Square']);

    /* Sandy Cove */
    add('lighthouse', 121, 90);
    usable(add('bell', 112.5, 99.7), 'bell', 'Ring the bell', 92, 74);
    add('boat', 117.3, 101.5);
    add('boat', 107, 101);
    add('crate', 110.2, 89.3);
    add('barrel', 110.3, 90.5);
    [[101, 89], [105, 86.5], [99, 98], [106, 108]].forEach(([x, y], v) => add('umbrella', x, y, { v }));
    [[95, 88], [99, 82], [116, 82], [94.5, 99], [102, 109], [116.5, 108], [124, 84]].forEach(([x, y], v) => add('palm', x, y, { v }));
    add('ball', 103, 89.5);
    add('ball', 101, 100);
    add('house', 104, 81, { v: 1 });
    signpost(95, 89.7, 'The Cove', ['Pier and bell ahead', 'West: Town Square']);

    /* out in the meadows */
    signpost(46.6, 67, 'West road', ['North-west: Park', 'West: Fishing Pond', 'East: Town Square']);
    signpost(94.5, 67, 'East road', ['North: Snowfield', 'East: Casino', 'West: Town Square']);
    add('bench', 66, 94.3);
    add('bench', 74, 94.3);
    add('lamp', 70, 93.4);
    for (const [x, y] of [[72.8, 34], [67.6, 40], [72.8, 46], [52, 61.8], [45.8, 57], [37, 47.8], [89, 61.8], [103, 61.8],
      [94.8, 54], [99.2, 47], [64.8, 81], [59.6, 87], [53, 89.8], [75.4, 81], [80.8, 87], [87, 89.8]]) add('lamp', x, y);

    /* greenery, so that no grass looks empty */
    const taken = new Map();
    const takenKey = (x, y) => Math.floor(x / 100) + ',' + Math.floor(y / 100);
    const remember = (o) => {
      const key = takenKey(o.x, o.y);
      if (!taken.has(key)) taken.set(key, []);
      taken.get(key).push(o);
    };
    objects.forEach(remember);
    function crowded(x, y, distance) {
      const gx = Math.floor(x / 100);
      const gy = Math.floor(y / 100);
      for (let i = gx - 2; i <= gx + 2; i++) {
        for (let j = gy - 2; j <= gy + 2; j++) {
          for (const o of taken.get(i + ',' + j) || []) {
            const wide = o.solid && o.solid.box ? o.solid.box[2] / 2 : 0;
            if (Math.hypot(Math.max(0, Math.abs(o.x - x) - wide), o.y - y) < distance) return true;
          }
        }
      }
      return false;
    }
    function near(tx, ty, test) {
      for (let y = ty - 1; y <= ty + 1; y++) for (let x = tx - 1; x <= tx + 1; x++) if (test(get(x, y))) return true;
      return false;
    }
    const isPath = (t) => t === H_PLANK || t === H_PLAZA || t === H_COBBLE || t === H_CARPET;
    function pick(table) {
      let total = 0;
      for (const entry of table) total += entry[1];
      let roll = rand() * total;
      for (const entry of table) { roll -= entry[1]; if (roll <= 0) return entry[0]; }
      return table[0][0];
    }
    const GREENERY = {
      meadow: [['tree', 30], ['pine', 18], ['bush', 18], ['rock', 8], ['flowers', 18], ['stump', 4], ['clump', 6]],
      square: [['tree', 22], ['bush', 28], ['flowers', 34], ['pine', 10]],
      plaza: [['pine', 28], ['tree', 20], ['flowers', 28], ['bush', 20]],
      park: [['tree', 34], ['bush', 20], ['flowers', 28], ['pine', 10], ['clump', 8]],
      snow: [['pine', 52], ['rock', 14], ['bush', 14], ['stump', 6], ['tree', 6]],
      casino: [['bush', 40], ['flowers', 30], ['tree', 20], ['pine', 10]],
      farm: [['tree', 20], ['cabbage', 12], ['sunflower', 16], ['bush', 18], ['flowers', 22], ['hay', 7], ['stump', 4]],
      cove: [['palm', 30], ['bush', 20], ['flowers', 24], ['rock', 12], ['clump', 14]],
      camp: [['pine', 40], ['tree', 20], ['rock', 12], ['stump', 10], ['clump', 14]],
      dock: [['bush', 30], ['clump', 24], ['rock', 16], ['tree', 14], ['flowers', 14]],
      sword: [['flowers', 34], ['bush', 26], ['rock', 14], ['pine', 14], ['clump', 10]],
    };
    const SANDY = [['shell', 50], ['rock', 14], ['clump', 14], ['palm', 14], ['ball', 4]];
    const SNOWY = [['pine', 60], ['rock', 22], ['stump', 8], ['bush', 10]];
    const variants = { tree: 3, pine: 3, bush: 6, rock: 3, flowers: 6, clump: 3, cabbage: 3, shell: 2, palm: 2 };
    function scatter(kind, tx, ty, snowy) {
      let v = Math.floor(rand() * (variants[kind] || 1));
      if (kind === 'tree' && rand() < 0.07) v = 3;
      // variants from 10 up are the snow-covered versions
      if (snowy && (kind === 'pine' || kind === 'rock' || kind === 'bush' || kind === 'stump' || kind === 'tree')) v += 10;
      remember(add(kind, tx, ty, { v }));
    }
    for (let gy = 1; gy < H; gy += 3) {
      for (let gx = 1; gx < W; gx += 3) {
        const x = gx + 0.5 + (rand() - 0.5) * 1.2;
        const y = gy + 0.5 + (rand() - 0.5) * 1.2;
        const tx = Math.floor(x);
        const ty = Math.floor(y);
        const type = get(tx, ty);
        if (reserved[ty * W + tx] || crowded(x * T, y * T, 70)) continue;
        const area = hubAreaAt(x * T, y * T);
        if (get(tx, Math.floor(y - 0.2)) === H_WATER) continue;
        if (type === H_GRASS) {
          if (near(tx, ty, isPath)) continue;
          let kind = pick(GREENERY[area]);
          if (near(tx, ty, (n) => n === H_WATER) && HUB_TALL[kind]) kind = rand() < 0.5 ? 'rock' : 'clump';
          scatter(kind, x, y, tint[ty * W + tx] === 2);
        } else if (type === H_SAND) {
          if (near(tx, ty, (n) => n === H_PLANK) || rand() < 0.25) continue;
          scatter(pick(SANDY), x, y);
        } else if (type === H_SNOW) {
          if (near(tx, ty, (n) => n === H_PLANK || n === H_ICE) || rand() < 0.35) continue;
          scatter(pick(SNOWY), x, y, true);
        }
      }
    }
    for (let gy = 0; gy < H; gy += 3) {
      for (let gx = 0; gx < W; gx += 3) {
        const x = gx + 0.5 + (rand() - 0.5);
        const y = gy + 0.5 + (rand() - 0.5);
        const tx = Math.floor(x);
        const ty = Math.floor(y);
        if (get(tx, ty) !== H_GRASS || reserved[ty * W + tx] || tint[ty * W + tx] === 2 || rand() > 0.62 || crowded(x * T, y * T, 44)) continue;
        scatter(rand() < 0.6 ? 'flowers' : 'clump', x, y);
      }
    }
    for (const [x0, y0, x1, y1] of [[46, 45, 95, 79], [49, 9, 92, 33]]) {  // fill the town
      for (let y = y0; y < y1; y += 2) {
        for (let x = x0; x < x1; x += 2) {
          const px = x + 0.3 + rand();
          const py = y + 0.3 + rand();
          const tx = Math.floor(px);
          const ty = Math.floor(py);
          if (get(tx, ty) !== H_GRASS || near(tx, ty, isPath) || crowded(px * T, py * T, 58)) continue;
          scatter(pick(GREENERY.square), px, py);
        }
      }
    }

    const blocked = collider(T, objects, (x, y) => { const t = get(x, y); return t === H_VOID || t === H_WATER; });
    const at = (tx, ty) => ({ x: Math.round(tx * T), y: Math.round(ty * T) });
    const spot = (id, name, tx, ty) => ({ id, name, ...at(tx, ty) });
    const spots = [
      spot('square', 'Town Square', 70.5, 69.8), spot('plaza', 'Portal Plaza', 70.5, 24), spot('casino', 'Casino Row', 122, 68),
      spot('park', 'The Park', 27, 50.5), spot('camp', 'Hilltop Camp', 33.4, 29.4), spot('snow', 'Snowfield', 103, 40.8),
      spot('dock', 'Fishing Pond', 29, 75.4), spot('farm', 'The Farm', 32, 90), spot('sword', 'Sword Green', 70.5, 86.6),
      spot('cove', 'The Cove', 104, 91.5),
    ];

    hubCache = {
      id: 'hub', T, W, H, tiles, tint, upright, get, objects, usables, blocked,
      areaAt: hubAreaAt, areas: HUB_AREAS, tileNames: HUB_TILES, tints: TINTS,
      spawn: { x: 70.5 * T, y: 69.8 * T },
      casinoExit: { x: 122 * T, y: 65.6 * T },
      walkers: HUB_WALKERS, spots,
    };
    return hubCache;
  }

  /* ================================================================== casino */

  const CASINO_ROOMS = {
    g: { name: 'Lobby', color: '#e8dcc0', track: 'jazz' },
    c: { name: 'Main Floor', color: '#e09090', track: 'jazz' },
    s: { name: 'Slots Hall', color: '#c0a8e0', track: 'jazz' },
    h: { name: 'High Limit', color: '#f0c860', track: 'jazz' },
    l: { name: 'Sports Lounge', color: '#8fc0e8', track: 'plaza' },
    o: { name: 'Rooftop Terrace', color: '#b8c8e8', track: 'cove' },
    p: { name: 'Cashier Hall', color: '#a8d8b8', track: 'jazz' },
    u: { name: 'The Vault', color: '#c8b890', track: 'snow' },
    b: { name: 'The Café', color: '#e0b890', track: 'town' },
    v: { name: 'Owner Vault', color: '#d85060', track: 'snow' },
  };

  /*
   * One row per object type.
   *   box / r: collision, measured from the object's position
   *   use:     where you stand to use it, [dx, dy]
   *   reach:   how close to that point you must be
   *   prompt:  how high above the object the "E" bubble appears
   *   flat:    lies on the floor, drawn under everybody
   */
  const gameTable = (action, text, w = 152) => ({ box: [-w / 2, -44, w, 50], use: [0, 32], reach: 66, prompt: 96, action, text });
  const CASINO_TYPES = {
    atm: { box: [-24, -22, 48, 24], use: [0, 26], reach: 52, prompt: 100, action: 'daily', text: 'Daily reward', glow: '#6dd89a' },
    fountain: { box: [-70, -46, 140, 60] },
    statue: { box: [-40, -34, 80, 40], use: [0, 34], reach: 56, prompt: 150, action: 'statue', text: 'Look' },
    exit: { use: [0, -14], reach: 56, prompt: 118, action: 'exit', text: 'Back to the island', glow: '#e8b845' },
    slot: { box: [-24, -24, 48, 26], use: [0, 24], reach: 40, prompt: 104, action: 'slots', text: 'Play slots', glow: '#d870c0' },
    jackpot: { box: [-56, -36, 112, 40], use: [0, 32], reach: 60, prompt: 168, action: 'jackpot', text: 'Jackpot machine', glow: '#e8b845' },
    blackjack: gameTable('blackjack', 'Blackjack'),
    roulette: gameTable('roulette', 'Roulette', 164),
    dice: gameTable('dice', 'Dice'),
    crash: gameTable('crash', 'Crash'),
    plinko: gameTable('plinko', 'Plinko'),
    mines: gameTable('mines', 'Mines'),
    wheel: { box: [-60, -34, 120, 40], use: [0, 32], reach: 62, prompt: 168, action: 'wheel', text: 'Money Wheel' },
    cage: { box: [-240, -44, 480, 48], use: [0, 30], reach: 80, prompt: 132, action: 'cashier', text: 'Cashier' },
    bar: { box: [-120, -34, 240, 40], use: [0, 30], reach: 60, prompt: 140, action: 'talk', text: 'Talk' },
    counter: { box: [-130, -34, 260, 40], use: [0, 30], reach: 60, prompt: 124, action: 'talk', text: 'Order' },
    screen: { box: [-118, -28, 236, 30], use: [0, 30], reach: 62, prompt: 130, action: 'screen', text: 'Big wins' },
    board: { box: [-52, -20, 104, 22], use: [0, 28], reach: 54, prompt: 120, action: 'board', text: 'Big wins board' },
    pooltable: { box: [-70, -40, 140, 46], use: [0, 32], reach: 60, prompt: 90, action: 'pool', text: 'Rack up' },
    dartboard: { box: [-18, -12, 36, 14], use: [0, 30], reach: 50, prompt: 110, action: 'darts', text: 'Throw a dart' },
    telescope: { r: 11, use: [0, 24], reach: 48, prompt: 86, action: 'telescope', text: 'Look through' },
    firepit: { r: 28, use: [0, 40], reach: 56, prompt: 76, action: 'warm', text: 'Warm up' },
    safe: { box: [-28, -30, 56, 32], use: [0, 26], reach: 48, prompt: 92, action: 'safe', text: 'Check the safe' },
    gold: { box: [-34, -22, 68, 24], use: [0, 26], reach: 48, prompt: 70, action: 'gold', text: 'Look' },
    vaultdoor: { box: [-68, -30, 136, 32], use: [0, 30], reach: 60, prompt: 150, action: 'strongroom', text: 'Try the door' },
    hatch: { use: [0, 0], reach: 56, prompt: 56, action: 'hatch', text: 'Open the hatch', flat: true, boss: true },
    vent: { use: [0, 0], reach: 44, prompt: 48, action: 'vent', text: 'Use the vent', flat: true, boss: true },
    throne: { box: [-42, -34, 84, 36], use: [0, 28], reach: 48, prompt: 138, action: 'throne', text: 'Sit' },
    modDesk: { box: [-62, -30, 124, 34], use: [0, 30], reach: 60, prompt: 100, action: 'modmenu', text: 'Mod Menu' },
    hammerStand: { box: [-30, -22, 60, 24], use: [0, 28], reach: 54, prompt: 118, action: 'hammer', text: 'Ban Hammer' },
    banBoard: { box: [-70, -26, 140, 28], use: [0, 30], reach: 58, prompt: 130, action: 'banboard', text: 'Ban board' },
    treasury: { box: [-50, -30, 100, 32], use: [0, 28], reach: 56, prompt: 108, action: 'treasury', text: 'Treasury' },
    ladder: { use: [0, 0], reach: 52, prompt: 118, action: 'vaultexit', text: 'Climb out' },
    brazier: { r: 16 },
    banner: {},
    couch: { box: [-58, -26, 116, 32] },
    table: { r: 20 },
    stool: { r: 9 },
    plant: { r: 15 },
    planter: { box: [-34, -16, 68, 18] },
    lantern: { r: 8 },
    rope: { box: [-44, -8, 88, 10] },
    npc: { r: 13, use: [0, 26], reach: 54, prompt: 112, action: 'talk', text: 'Talk' },
    dealer: {},
    sign: { glow: true },
  };

  const person = (name, title, color, hat, lines) => ({ name, title, color, hat, lines });
  const CASINO_NPCS = {
    greeter: person('Goldie', 'Host', '#d8a030', 'tophat', [
      'The tables are straight ahead.', 'Cashier to the west, café to the east.', 'The ATM pays your daily reward.',
      'High Limit is past the rope, west of the main floor.', 'The rooftop is up the north stairs.']),
    bartender: person('Rosa', 'Bartender', '#c85050', 'flower', [
      'The screens show the latest big wins.', 'There is a quiet couch by the window.', 'The wheel has had a crowd all evening.',
      'The dartboard is free.']),
    pitboss: person('Dana', 'Pit Boss', '#4a4f6e', 'none', [
      'I have watched every system there is. The math stays the same.', 'Limits are shown on each game.',
      'High Limit bets start at 100.', 'Take your time. The table is not going anywhere.']),
    door: person('Ray', 'Doorman', '#2b2f38', 'cap', [
      '5,000 coins to get past the rope.', 'Same games, bigger limits.', 'Nobody gets rushed in there.', 'Evening.']),
    attendant: person('Pax', 'Attendant', '#8a6fe0', 'headphones', [
      'The big machine up top is the jackpot.', 'Three crowns on the jackpot pays 500 times the bet.',
      'The row outside takes the same bets.', 'Machines do not remember the last spin.']),
    regular: person('Marco', 'Regular', '#3f87b8', 'cap', [
      'Big wins show up on all three screens.', 'I came in for one game. That was a while ago.',
      'The terrace is through the west door.', 'Anyone for pool?']),
    stargazer: person('Iris', 'Stargazer', '#5a4a92', 'beanie', [
      'Clear night. You can see the whole island.', 'The telescopes work. Try one.', 'The fire pits stay lit.',
      'Good place for a break.']),
    barista: person('Theo', 'Barista', '#8a5a3c', 'none', [
      'Fresh coffee, if you want a break from the floor.', 'Slots are through the north door.', 'Sit anywhere.',
      'Lobby is just west of here.']),
    clerk: person('Ames', 'Records', '#6b7a5a', 'none', [
      'This is the old strongroom.', 'The big door has not opened in years.', 'The safes are empty. Mostly.',
      'Nothing to see in here.']),
    cashier: person('Cashier', 'Cashier', '#3d7a5a', 'none', []),
    dealer: person('Dealer', 'Dealer', '#3d4a7a', 'none', []),
  };

  const guest = (name, color, hat, route, lines, speed = 52) => ({ name, title: '', color, hat, route, lines, speed });
  const CASINO_WALKERS = [
    guest('Vera', '#c85a8a', 'flower', [[37.6, 23], [37.6, 41]], ['Just looking.', 'The wheel is calling.', 'Busy tonight.']),
    guest('Jonah', '#58a8ff', 'cap', [[43, 41], [43, 23]], ['Which table is yours?', 'I had a good run on Mines.', 'Walking it off.'], 60),
    guest('Sami', '#6bdc7a', 'none', [[22.6, 32.4], [34.5, 32.4]], ['Dice over here.', 'One more round.', 'Taking my time.']),
    guest('Bea', '#ffd43b', 'beanie', [[44, 32.4], [57, 32.4]], ['Plinko is relaxing.', 'Nice outfit.', 'Seen the rooftop?']),
    guest('Otto', '#8c93ad', 'tophat', [[69.7, 26.6], [69.7, 41]], ['Checking every machine.', 'This one looks friendly.', 'Slots are loud.'], 44),
    guest('Mina', '#ff84c1', 'headphones', [[30, 54.4], [36, 54.4], [36, 49], [30, 49]], ['Meeting someone here.', 'Hi.', 'Lobby is nice.'], 46),
    guest('Cal', '#ffa447', 'cap', [[47, 12.4], [57, 12.4]], ['Watching the screens.', 'Did you see that win?', 'Good seat over there.'], 40),
    guest('Rue', '#43d6c5', 'none', [[10, 10.4], [25, 10.4]], ['Fresh air.', 'The view is worth the stairs.', 'Cold up here.'], 40),
    guest('Hana', '#a07cff', 'beanie', [[64, 55], [70, 55], [70, 50.4], [64, 50.4]], ['Coffee break.', 'Slots after this.', 'Long night.'], 42),
  ];

  let casinoCache = null;
  function casino() {
    if (casinoCache) return casinoCache;
    const T = 48, W = 120, H = 60;
    const grid = Array.from({ length: H }, () => new Array(W).fill('#'));
    const fill = (letter, x, y, w, h) => {
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) grid[j][i] = letter;
    };
    /* rooms */
    fill('o', 4, 2, 36, 11);     // rooftop terrace
    fill('l', 46, 2, 30, 13);    // sports lounge
    fill('c', 21, 21, 38, 22);   // main floor
    fill('h', 2, 20, 16, 16);    // high limit
    fill('s', 62, 23, 16, 21);   // slots hall
    fill('u', 4, 39, 14, 6);     // the vault room
    fill('p', 6, 47, 16, 12);    // cashier hall
    fill('g', 26, 47, 28, 12);   // lobby
    fill('b', 58, 47, 18, 12);   // café
    fill('v', 99, 20, 18, 18);   // the owner vault, far away from everything
    /* passages */
    fill('o', 34, 13, 6, 8);     // stairs: main floor <-> rooftop
    fill('o', 40, 6, 6, 4);      // rooftop <-> lounge
    fill('l', 49, 15, 4, 6);     // lounge <-> main floor
    fill('c', 18, 26, 3, 5);     // main floor <-> high limit
    fill('c', 59, 30, 3, 6);     // main floor <-> slots
    fill('c', 36, 43, 8, 4);     // main floor <-> lobby
    fill('g', 22, 50, 4, 6);     // lobby <-> cashier
    fill('g', 54, 50, 4, 6);     // lobby <-> café
    fill('u', 6, 45, 3, 2);      // cashier <-> vault room
    fill('b', 66, 44, 6, 3);     // café <-> slots

    const rows = grid.map((row) => row.join(''));
    const get = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? rows[y][x] : '#');
    const px = (n) => Math.round(n * T);

    const objects = [];
    const usables = [];
    const tables = [];
    const vents = [];
    function add(type, tx, ty, data = null, extra = {}) {
      const spec = CASINO_TYPES[type];
      const o = {
        kind: type, v: (data && data.v) || 0, x: px(tx), y: px(ty), data, glow: spec.glow || null, flat: !!spec.flat,
        solid: spec.box ? { box: spec.box } : spec.r ? { r: spec.r } : null,
      };
      objects.push(o);
      if (spec.action) {
        usables.push({
          x: o.x + spec.use[0], y: o.y + spec.use[1], reach: spec.reach, top: spec.prompt,
          action: spec.action, text: extra.text || spec.text, object: o, npc: data && data.lines && data.lines.length ? data : null,
          boss: !!spec.boss, ...extra,
        });
      }
      return o;
    }
    const npc = (who, tx, ty) => add('npc', tx, ty, CASINO_NPCS[who]);
    const sign = (text, color, tx, ty) => add('sign', tx, ty, { text, color });
    const vent = (id, name, tx, ty) => {
      const o = add('vent', tx, ty, null, { vent: id });
      vents.push({ id, name, x: o.x, y: o.y });
    };
    // a table with its dealer and the spot the server counts players around
    const DEALER_NAMES = ['Lena', 'Hugo', 'Priya', 'Sam', 'Noor', 'Eli', 'Kit', 'June', 'Rafa', 'Mei', 'Owen', 'Tess', 'Ivo', 'Dee', 'Arun', 'Cleo', 'Finn', 'Lio', 'Vik', 'Ada', 'Hal'];
    let dealers = 0;
    const dealer = (tx, ty) => add('dealer', tx, ty, { ...CASINO_NPCS.dealer, name: DEALER_NAMES[dealers++ % DEALER_NAMES.length] });
    const seat = (type, tx, ty, high = false) => {
      const id = type + '-' + tables.length;
      dealer(tx, ty - 1.15);
      const o = add(type, tx, ty, { high, id }, high ? { high: true, text: CASINO_TYPES[type].text + ' (High)' } : {});
      tables.push({ id, x: o.x, y: o.y + 34, r: 84 });
    };

    /* lobby */
    add('atm', 29, 47.7);
    add('board', 50, 47.7);
    add('fountain', 40, 51.4);
    npc('greeter', 44.6, 53.6);
    add('exit', 40, 58.7);
    for (const [x, y] of [[26.7, 48.2], [53.3, 48.2], [26.7, 58.6], [53.3, 58.6]]) add('plant', x, y);
    for (const [x, y] of [[37, 57.4], [43, 57.4]]) add('rope', x, y);
    for (const [x, v] of [[30.4, 0], [49.6, 1]]) { add('couch', x, 58.5, { v }); add('table', x, 56.4); }
    sign('MAIN FLOOR', '#e8b845', 33.4, 46.9);
    sign('CAFÉ', '#e0a070', 47, 46.9);
    vent('lobby', 'Lobby', 34, 56);

    /* main floor */
    seat('blackjack', 25.5, 24.2); seat('blackjack', 31.6, 24.2); seat('roulette', 46.5, 24.2); seat('roulette', 55.4, 24.2);
    seat('dice', 25.5, 29.8); seat('dice', 31.6, 29.8); seat('crash', 46.5, 29.8); seat('crash', 55.4, 29.8);
    seat('blackjack', 25.5, 35.4); seat('roulette', 31.6, 35.4); seat('plinko', 46.5, 35.4); seat('plinko', 55.4, 35.4);
    seat('mines', 25.5, 41); seat('blackjack', 31.6, 41); seat('mines', 46.5, 41);
    add('wheel', 40.4, 27.4, { id: 'wheel-main' });
    dealer(42.2, 27.4);
    tables.push({ id: 'wheel-main', x: px(40.4), y: px(27.4) + 34, r: 84 });
    add('wheel', 55.4, 41, { id: 'wheel-side' });
    tables.push({ id: 'wheel-side', x: px(55.4), y: px(41) + 34, r: 84 });
    add('statue', 40.4, 36);
    npc('pitboss', 36, 31.4);
    npc('door', 22, 31.8);
    for (const [x, y] of [[21.6, 21.6], [58.4, 21.6], [21.6, 42.6], [58.4, 42.6]]) add('plant', x, y);
    sign('TABLES', '#e07070', 26, 20.9);
    sign('HIGH LIMIT', '#e8b845', 30.8, 20.9);
    sign('LOUNGE', '#70b8e0', 55.4, 20.9);
    sign('ROULETTE', '#e07070', 45.6, 20.9);
    vent('floor', 'Main Floor', 36, 42);

    /* high limit, behind the rope */
    seat('blackjack', 6.4, 23.2, true); seat('roulette', 13.4, 23.2, true);
    seat('dice', 6.4, 28.8, true); seat('crash', 13.4, 33.4, true);
    add('wheel', 13.6, 28.6, { id: 'wheel-high', high: true }, { high: true, text: 'Money Wheel (High)' });
    tables.push({ id: 'wheel-high', x: px(13.6), y: px(28.6) + 34, r: 84 });
    for (const [i, x] of [3, 4.3, 5.6].entries()) add('slot', x, 33.4, { v: i % 3, high: true }, { high: true, text: 'Slots (High)' });
    for (const [x, y] of [[2.6, 20.8], [17.4, 20.8], [2.6, 35.6], [17.4, 35.6]]) add('plant', x, y);
    add('rope', 19, 26.35);
    add('rope', 19, 30.9);
    sign('MEMBERS', '#e8b845', 4, 19.9);
    sign('HIGH LIMIT', '#e8b845', 10, 19.9);

    /* slots hall */
    add('jackpot', 70, 24.8);
    npc('attendant', 76, 25.4);
    for (const y of [28.6, 33.2, 37.8]) {
      [64.6, 65.9, 67.2, 72.2, 73.5, 74.8].forEach((x, i) => add('slot', x, y, { v: (i + Math.round(y)) % 3 }));
    }
    add('plant', 62.6, 23.8);
    add('plant', 77.4, 43.4);
    sign('SLOTS', '#c0a0e8', 65, 22.9);
    sign('JACKPOT', '#e8b845', 75, 22.9);
    vent('slots', 'Slots Hall', 76.4, 41.6);

    /* sports lounge */
    add('screen', 50.4, 2.7, { v: 0 });
    add('bar', 58.4, 2.75, CASINO_NPCS.bartender);
    add('screen', 66.4, 2.7, { v: 1 });
    add('screen', 72.9, 2.7, { v: 2 });
    for (const x of [56.2, 57.2, 59.6, 60.6]) add('stool', x, 4.5);
    for (const [x, v] of [[50.4, 0], [66.4, 1], [72.6, 2]]) { add('couch', x, 8, { v }); add('table', x, 6.2); }
    add('pooltable', 63, 11.8);
    add('dartboard', 75, 11);
    npc('regular', 54, 8.6);
    add('plant', 46.6, 2.8);
    add('plant', 75.4, 14.5);
    add('plant', 46.6, 14.5);
    vent('lounge', 'Lounge', 47.4, 11);

    /* rooftop terrace */
    add('telescope', 6, 3.4);
    add('telescope', 37.6, 3.4);
    for (const [x, v] of [[14, 0], [27, 1]]) {
      add('firepit', x, 7);
      add('couch', x, 4.4, { v });
      add('couch', x - 4.2, 7.4, { v });
      add('couch', x + 4.2, 7.4, { v });
    }
    for (const x of [9, 20.5, 32]) add('planter', x, 2.5);
    for (const [x, y] of [[4.6, 12.4], [20.5, 12.4], [33, 12.4], [39.4, 2.6], [4.6, 2.6]]) add('lantern', x, y);
    npc('stargazer', 8.4, 5);

    /* cashier hall */
    add('cage', 15, 47.7);
    add('safe', 20.9, 47.75);
    add('atm', 7.4, 58.3);
    for (const x of [11.6, 18.4]) add('rope', x, 51.4);
    for (const x of [11.6, 18.4]) add('rope', x, 53.6);
    add('plant', 21.4, 58.6);
    add('couch', 14.6, 58.5, { v: 2 });
    vent('cashier', 'Cashier Hall', 19.4, 56.4);

    /* the vault room, with the hatch */
    add('vaultdoor', 11.4, 39.7);
    add('gold', 6, 40);
    add('gold', 16.2, 40);
    add('safe', 4.8, 43.9);
    add('safe', 17.2, 43.9);
    npc('clerk', 10.4, 42.6);
    const hatch = add('hatch', 14.4, 42.6);
    vent('vault', 'Vault Room', 5.2, 42.2);

    /* café */
    add('counter', 61.6, 47.75, CASINO_NPCS.barista);
    for (const [x, y] of [[61, 52.4], [73, 52.4], [61, 56.8], [67, 56.8], [73, 56.8]]) {
      add('table', x, y);
      add('stool', x - 1, y);
      add('stool', x + 1, y);
    }
    add('board', 74, 47.7);
    add('plant', 58.6, 58.6);
    add('plant', 75.4, 58.6);
    sign('SLOTS', '#c0a0e8', 64.8, 46.9);
    vent('cafe', 'Café', 74.6, 54.6);

    /* the owner vault */
    add('throne', 108, 21.4);
    add('banner', 104.6, 20.9, { v: 0 });
    add('banner', 111.4, 20.9, { v: 1 });
    add('banBoard', 101.6, 20.65);
    for (const [x, y] of [[100, 23.6], [116, 23.6], [100, 35.6], [116, 35.6], [105, 28.6], [111, 28.6]]) add('brazier', x, y);
    add('modDesk', 102.6, 27);
    add('hammerStand', 113.6, 27);
    add('treasury', 114.4, 20.75);
    add('ladder', 108, 36.6);

    const blocked = collider(T, objects, (x, y) => get(x, y) === '#');
    const point = (tx, ty) => ({ x: px(tx), y: px(ty) });
    const spot = (id, name, tx, ty, vault = false) => ({ id, name, ...point(tx, ty), vault });
    const rect = (x0, y0, x1, y1) => ({ x0: px(x0), y0: px(y0), x1: px(x1), y1: px(y1) });
    const spots = [
      spot('lobby', 'Lobby', 40, 55.4), spot('floor', 'Main Floor', 40.4, 32), spot('slots', 'Slots', 70, 30.8),
      spot('high', 'High Limit', 10, 26), spot('lounge', 'Lounge', 58, 9), spot('rooftop', 'Rooftop', 20.5, 7.5),
      spot('cashier', 'Cashier', 15, 50), spot('cafe', 'Café', 67, 52), spot('vaultroom', 'Vault', 12.5, 43.4),
      spot('owner', 'Owner Vault', 108, 31, true),
    ];

    casinoCache = {
      id: 'casino', T, W, H, rows, get, objects, usables, blocked,
      areaAt: (x, y) => { const c = get(Math.floor(x / T), Math.floor(y / T)); return CASINO_ROOMS[c] ? c : 'c'; },
      areas: CASINO_ROOMS, spawn: point(40, 55.6),
      walkers: CASINO_WALKERS, tables, vents, spots,
      bounds: rect(0, 0, 80, 60),
      zones: { high: rect(2, 20, 18, 36), vault: rect(97, 17, 120, 41) },
      hatch: { x: hatch.x, y: hatch.y },
      vaultSpawn: point(108, 34), vaultExit: point(14.4, 43.9),
    };
    return casinoCache;
  }

  return { BODY, hub, casino, hash, rng, PORTAL_GAMES, CASINO_TYPES };
});
