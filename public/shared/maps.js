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

  // The six games behind the portals. They are placeholders until each is built.
  const PORTAL_GAMES = [
    { id: 'turbo-karts', name: 'Turbo Karts', color: '#ff6b5e' },
    { id: 'balloon-pop', name: 'Balloon Pop', color: '#45c2ff' },
    { id: 'goal-rush', name: 'Goal Rush', color: '#ffc53d' },
    { id: 'snack-stack', name: 'Snack Stack', color: '#62d65a' },
    { id: 'snow-brawl', name: 'Snow Brawl', color: '#9b8cff' },
    { id: 'mini-golf', name: 'Mini Golf', color: '#ff86bd' },
  ];

  const HUB_AREAS = {
    plaza: { name: 'Portal Plaza', track: 'plaza', color: '#c9b8ff' },
    square: { name: 'Town Square', track: 'town', color: '#ffd45c' },
    park: { name: 'Playground Park', track: 'park', color: '#8df58a' },
    snow: { name: 'Frosty Corner', track: 'snow', color: '#bfe9ff' },
    casino: { name: 'Casino Row', track: 'casinorow', color: '#ffc933' },
    farm: { name: 'Sunny Farm', track: 'farm', color: '#ffb25e' },
    cove: { name: 'Sandy Cove', track: 'cove', color: '#6fe8ff' },
    meadow: { name: 'Green Meadows', track: 'meadow', color: '#b8f27a' },
  };

  const HUB_NPCS = [
    { id: 'pip', name: 'Pip', title: 'Town Guide', at: [67.2, 69], color: '#58a8ff', hat: 'cap',
      lines: ['Welcome to Excalibur! The games are through the portals up north.',
        'The big gold door out east is the casino. Grab your daily reward at the ATM inside.',
        'Press M for the whole map, and Q to say something quickly.'] },
    { id: 'mara', name: 'Mara', title: 'Cosmetics Shop', at: [62.4, 66.2], color: '#ff84c1', hat: 'flower', action: 'shop',
      lines: ['New colors, hats and trails, fresh in today. Want a look?'] },
    { id: 'gus', name: 'Gus', title: 'Farmer', at: [31.5, 92.2], color: '#ffa447', hat: 'cap',
      lines: ['Cabbages do not mind the cold. I do.', 'If you see coins falling from the sky, do not ask. Just run.'] },
    { id: 'nell', name: 'Nell', title: 'Lifeguard', at: [108.3, 91.2], color: '#ff6b6b', hat: 'headphones',
      lines: ['No swimming today. It is snowing!', 'Give the bell on the pier a ring.'] },
    { id: 'ollie', name: 'Ollie', title: 'Snowman Builder', at: [105.5, 41.8], color: '#43d6c5', hat: 'beanie',
      lines: ['This one is called Gerald. That one is also Gerald.', 'You can walk on the pond. It is frozen solid.'] },
    { id: 'vinnie', name: 'Vinnie', title: 'Casino Doorman', at: [118.4, 64.6], color: '#4a4f6e', hat: 'tophat',
      lines: ['Evening. The tables are open all day. Play coins only, and have fun.'] },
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
  };
  // Things that fade when you walk behind them: [half width, height].
  const HUB_TALL = {
    tree: [36, 112], pine: [30, 112], house: [72, 146], barn: [92, 150], windmill: [60, 190], lighthouse: [42, 204],
    palm: [52, 140], plazaTree: [36, 112], stall: [56, 100], casinoDoor: [150, 230], gate: [56, 150],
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

    block(H_COBBLE, 55, 52, 86, 76, 4);     // town square
    block(H_PLAZA, 57, 54, 84, 74, 3);
    block(H_COBBLE, 66, 60, 75, 67, 2);     // fountain ring
    block(H_PLAZA, 52, 12, 89, 30, 4);      // portal plaza
    block(H_COBBLE, 110, 57, 131, 74, 4);   // casino row
    block(H_PLAZA, 112, 59, 129, 72, 3);
    block(H_CARPET, 120, 63, 124, 72);
    block(H_PLANK, 111, 88, 114, 101);      // pier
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
    signpost(73.6, 71.4, 'Town Square', ['North: Portal Plaza (games)', 'East: Casino Row', 'North-east: Frosty Corner',
      'West: Playground Park', 'South-west: Sunny Farm', 'South-east: Sandy Cove']);
    reserve(46, 45, 95, 78);

    /* Portal Plaza */
    PORTAL_GAMES.forEach((game, i) => {
      const x = 70.5 + (i - (PORTAL_GAMES.length - 1) / 2) * 5.6;
      const gate = add('gate', x, 19.5, { data: game });
      usables.push({ x: gate.x, y: gate.y + 12, action: 'portal', text: 'Peek inside', top: 188, reach: 78, game, object: gate });
    });
    for (let i = 0; i <= PORTAL_GAMES.length; i++) add('pennant', 70.5 + (i - PORTAL_GAMES.length / 2) * 5.6, 18.7, { v: i });
    for (const [x, y] of [[53.7, 15.5], [87.3, 15.5], [53.7, 28], [87.3, 28], [62, 28.6], [79, 28.6]]) add('lamp', x, y);
    for (const x of [58.5, 82.5]) add('bench', x, 26);
    for (const [x, v] of [[66.3, 2], [74.7, 0]]) add('planter', x, 29, { v });
    reserve(49, 9, 92, 33);

    /* Casino Row */
    const door = add('casinoDoor', 122, 63);
    usables.push({ x: door.x, y: door.y + 20, action: 'casino', text: 'Enter the casino', top: 150, reach: 74, object: door });
    for (const [x, y] of [[119, 67], [125, 67], [119, 71], [125, 71]]) add('lamp', x, y, { v: 1 });
    for (const [x, y, v] of [[113, 60, 1], [129.2, 66, 2], [113, 70.5, 0], [128, 70.8, 3]]) add('planter', x, y, { v });
    add('bench', 115.5, 70);
    signpost(111.5, 62, 'Casino Row', ['The gold doors lead to the casino.', 'Coins here are for fun only.', 'West: Town Square']);
    reserve(109, 55, 132, 76);

    /* Frosty Corner */
    for (const [x, y, v] of [[108, 33, 0], [107, 45, 1], [119.5, 42.5, 2], [113, 27, 3]]) add('snowman', x, y, { v });
    add('house', 104, 33, { v: 1 });
    add('bench', 115, 41);
    for (const [x, y] of [[100, 39], [111, 41.5], [121, 38.8]]) add('lamp', x, y);
    signpost(100.5, 43.4, 'Frosty Corner', ['The pond is frozen. Mind your step.', 'South: back to the east road']);
    reserve(108, 29, 124, 40);

    /* Playground Park */
    usable(add('trampoline', 26, 47.4), 'bounce', 'Bounce', 74, 70);
    add('slide', 21, 52);
    add('swings', 31, 46.4);
    add('house', 18, 60, { v: 3 });
    add('house', 33, 37, { v: 5 });
    for (const [x, y] of [[23, 55], [33, 54], [20.5, 45.5], [31, 41.5]]) add('bench', x, y);
    for (const [x, y] of [[30, 54], [20, 49], [37.5, 47.5], [37.5, 52.8]]) add('lamp', x, y);
    signpost(35, 53.4, 'Playground Park', ['The trampoline is very bouncy.', 'East: back to Town Square']);
    reserve(18, 42, 35, 57);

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
    signpost(47, 94.3, 'Sunny Farm', ['Please do not trample the cabbages.', 'North-east: back to Town Square']);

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
    signpost(95, 89.7, 'Sandy Cove', ['Ring the bell at the end of the pier.', 'West: back to Town Square']);

    /* out in the meadows */
    signpost(45.7, 67, 'West road', ['North-west: Playground Park', 'East: Town Square']);
    signpost(94.5, 67, 'East road', ['North: Frosty Corner', 'East: Casino Row', 'West: Town Square']);
    add('bench', 66, 94.3);
    add('bench', 74, 94.3);
    add('lamp', 70, 94);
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
    for (const [x0, y0, x1, y1] of [[46, 45, 95, 79], [49, 9, 92, 33]]) {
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

    hubCache = {
      id: 'hub', T, W, H, tiles, tint, upright, get, objects, usables, blocked,
      areaAt: hubAreaAt, areas: HUB_AREAS, tileNames: HUB_TILES, tints: TINTS,
      spawn: { x: 70.5 * T, y: 69.8 * T },
      casinoExit: { x: 122 * T, y: 65.6 * T },
    };
    return hubCache;
  }

  /* ================================================================== casino */

  const CASINO_ROOMS = {
    g: { name: 'Marble Lobby', color: '#ffe9b0', track: 'jazz' },
    c: { name: 'Main Floor', color: '#ff8a8a', track: 'jazz' },
    r: { name: 'Slots Alley', color: '#d79bff', track: 'jazz' },
    k: { name: 'The Arcade', color: '#6ff7ff', track: 'jazz' },
    l: { name: 'The Lounge', color: '#ffc07a', track: 'jazz' },
    d: { name: 'Dance Floor', color: '#ff6fd8', track: 'disco' },
  };

  /*
   * One row per object type.
   *   box:    collision box [dx, dy, width, height] from the object's position
   *   use:    where you stand to use it, [dx, dy]
   *   reach:  how close to that point you must be
   *   prompt: how high above the object the "E" bubble appears
   */
  const CASINO_TYPES = {
    atm: { box: [-24, -22, 48, 24], use: [0, 26], reach: 52, prompt: 100, action: 'daily', text: 'Daily reward', glow: '#6dffa8' },
    fountain: { box: [-70, -46, 140, 60] },
    exit: { use: [0, -14], reach: 56, prompt: 118, action: 'exit', text: 'Back to the hub', glow: '#ffc933' },
    slot: { box: [-24, -24, 48, 26], use: [0, 24], reach: 40, prompt: 104, action: 'slots', text: 'Play slots', glow: '#ff7ad9' },
    jackpot: { box: [-56, -36, 112, 40], use: [0, 32], reach: 60, prompt: 168, action: 'jackpot', text: 'Play the jackpot', glow: '#ffc933' },
    blackjack: { box: [-76, -44, 152, 50], use: [0, 32], reach: 66, prompt: 84, action: 'blackjack', text: 'Play blackjack' },
    roulette: { box: [-82, -46, 164, 52], use: [0, 32], reach: 70, prompt: 84, action: 'roulette', text: 'Play roulette' },
    crash: { box: [-34, -28, 68, 30], use: [0, 28], reach: 52, prompt: 122, action: 'crash', text: 'Play Crash', glow: '#ff6f61' },
    plinko: { box: [-34, -28, 68, 30], use: [0, 28], reach: 52, prompt: 122, action: 'plinko', text: 'Play Plinko', glow: '#57e0ff' },
    mines: { box: [-34, -28, 68, 30], use: [0, 28], reach: 52, prompt: 122, action: 'mines', text: 'Play Mines', glow: '#8dff7a' },
    bar: { box: [-120, -34, 240, 40] },
    couch: { box: [-58, -26, 116, 32] },
    table: { r: 20 },
    stool: { r: 9 },
    djbooth: { box: [-70, -30, 140, 34], glow: '#8f6bff' },
    speaker: { box: [-22, -22, 44, 26] },
    plant: { r: 15 },
    rope: { box: [-44, -8, 88, 10] },
    npc: { r: 13, use: [0, 26], reach: 54, prompt: 112, action: 'talk', text: 'Talk' },
    dealer: {},
    sign: { glow: true },
  };

  const CASINO_NPCS = {
    greeter: { name: 'Goldie', title: 'Greeter', color: '#ffc933', hat: 'tophat',
      lines: ['Welcome in! The ATM on the left hands out a free reward once a day.',
        'Tables are straight ahead, slots to the left, arcade to the right, lounge at the back.',
        'These are play coins. Nothing here can be bought or cashed out with real money.'] },
    bartender: { name: 'Rosa', title: 'Bartender', color: '#ff6b6b', hat: 'flower',
      lines: ['One cocoa, extra marshmallows, on the house.', 'Stand on the dance floor and the DJ will notice.'] },
    dealer: { name: 'Dealer', title: 'Table Staff', color: '#3d4a7a', hat: 'none', lines: [] },
  };

  let casinoCache = null;
  function casino() {
    if (casinoCache) return casinoCache;
    const T = 48, W = 44, H = 32;
    const grid = Array.from({ length: H }, () => new Array(W).fill('#'));
    const fill = (letter, x, y, w, h) => {
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) grid[j][i] = letter;
    };
    /* rooms */
    fill('l', 8, 2, 28, 7);
    fill('d', 26, 3, 8, 5);
    fill('r', 1, 11, 11, 11);
    fill('c', 13, 11, 18, 11);
    fill('k', 32, 11, 11, 11);
    fill('g', 14, 23, 16, 8);
    /* doorways cut through the walls */
    fill('c', 20, 9, 4, 2);     // main floor <-> lounge
    fill('c', 12, 15, 1, 4);    // main floor <-> slots
    fill('c', 31, 15, 1, 4);    // main floor <-> arcade
    fill('g', 20, 22, 4, 1);    // lobby <-> main floor
    const rows = grid.map((row) => row.join(''));
    const get = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? rows[y][x] : '#');

    const objects = [];
    const usables = [];
    function add(type, tx, ty, data = null) {
      const spec = CASINO_TYPES[type];
      const o = {
        kind: type, v: (data && data.v) || 0, x: Math.round(tx * T), y: Math.round(ty * T), data, glow: spec.glow || null,
        solid: spec.box ? { box: spec.box } : spec.r ? { r: spec.r } : null,
      };
      objects.push(o);
      if (spec.action) {
        usables.push({
          x: o.x + spec.use[0], y: o.y + spec.use[1], reach: spec.reach, top: spec.prompt,
          action: spec.action, text: spec.text, object: o, npc: data && data.lines ? data : null,
        });
      }
      return o;
    }
    const npc = (who, tx, ty) => add('npc', tx, ty, CASINO_NPCS[who]);

    /* marble lobby */
    add('atm', 16, 24.3);
    add('fountain', 22, 27.2);
    npc('greeter', 25.6, 25.4);
    add('exit', 22, 30.9);
    for (const [x, y] of [[14.6, 24], [29.4, 24], [14.6, 30.6], [29.4, 30.6]]) add('plant', x, y);
    for (const [x, y] of [[18.6, 30.2], [25.4, 30.2]]) add('rope', x, y);
    add('sign', 17, 22.2, { text: 'WELCOME', color: '#ffc933' });
    add('sign', 27, 22.2, { text: 'ENJOY', color: '#6dffa8' });

    /* main floor: two blackjack and two roulette tables, each with a dealer */
    for (const [type, x, y] of [['blackjack', 17, 14.6], ['blackjack', 27, 14.6], ['roulette', 17, 19.2], ['roulette', 27, 19.2]]) {
      add('dealer', x, y - 1.15, CASINO_NPCS.dealer);
      add(type, x, y);
    }
    for (const [x, y] of [[13.6, 11.9], [30.4, 11.9], [13.6, 21.6], [30.4, 21.6]]) add('plant', x, y);
    add('sign', 16, 10.2, { text: 'BLACKJACK', color: '#ff6f6f' });
    add('sign', 28, 10.2, { text: 'ROULETTE', color: '#ff6f6f' });

    /* slots alley */
    add('jackpot', 6.5, 13);
    for (const y of [16.2, 19.4]) for (const x of [2.1, 3.4, 4.7, 8.3, 9.6, 10.9]) add('slot', x, y, { v: Math.round(x + y) % 3 });
    for (const x of [1.9, 3.2, 9.8, 11.1]) add('slot', x, 12.2, { v: Math.round(x) % 3 });
    add('plant', 1.6, 21.6);
    add('plant', 11.4, 21.6);
    add('sign', 2.8, 10.2, { text: 'SLOTS', color: '#d79bff' });
    add('sign', 10.2, 10.2, { text: 'LUCKY', color: '#ffc933' });

    /* arcade */
    for (const [type, x, y] of [['crash', 34.4, 13.4], ['plinko', 37.5, 13.4], ['mines', 40.6, 13.4],
      ['crash', 34.4, 19.2], ['plinko', 37.5, 19.2], ['mines', 40.6, 19.2]]) add(type, x, y);
    add('plant', 32.6, 21.6);
    add('plant', 42.4, 21.6);
    add('sign', 37.5, 10.2, { text: 'ARCADE', color: '#6ff7ff' });

    /* lounge and dance floor */
    npc('bartender', 12.4, 3.1);
    add('bar', 12.4, 4.2);
    for (const x of [10.6, 11.8, 13, 14.2]) add('stool', x, 5.4);
    add('couch', 17.5, 3.1, { v: 0 });
    add('couch', 23, 3.1, { v: 1 });
    add('table', 17.5, 4.8);
    add('table', 23, 4.8);
    add('couch', 17.5, 7.8, { v: 2 });
    add('djbooth', 30, 3.3);
    add('speaker', 27, 3.3);
    add('speaker', 33, 3.3);
    add('plant', 8.5, 8.4);
    add('plant', 35.4, 2.8);
    add('plant', 35.4, 8.4);
    add('sign', 13, 1.2, { text: 'BAR', color: '#ffc07a' });
    add('sign', 30, 1.2, { text: 'DANCE', color: '#ff6fd8' });

    const blocked = collider(T, objects, (x, y) => get(x, y) === '#');

    casinoCache = {
      id: 'casino', T, W, H, rows, get, objects, usables, blocked,
      areaAt: (x, y) => { const c = get(Math.floor(x / T), Math.floor(y / T)); return CASINO_ROOMS[c] ? c : 'c'; },
      areas: CASINO_ROOMS, spawn: { x: 22 * T, y: 29.4 * T },
    };
    return casinoCache;
  }

  return { BODY, hub, casino, hash, rng, PORTAL_GAMES, CASINO_TYPES };
});
