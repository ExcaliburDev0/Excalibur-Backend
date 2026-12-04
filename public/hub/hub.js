/*
 * The Excalibur hub world.
 * Sections: map, collision and paths, state, network, input, update, drawing.
 */
(() => {
  'use strict';

  const T = Art.TILE;
  const W = 140;                    // map size in tiles (server.js uses the same)
  const H = 128;
  const VIEW_W = 1100;              // roughly how much world the camera shows
  const VIEW_H = 650;
  const CHUNK = 12;                 // ground is cached in 12 x 12 tile pieces
  const CHUNK_PX = CHUNK * T;
  const MAX_CHUNKS = 36;
  const BODY = 13;                  // collision radius at the feet
  const CELL = 120;                 // size of a collision bucket
  const NAV = 20;                   // path-finding cell

  const VOID = 0, GRASS = 1, PLAZA = 2, COBBLE = 3, PLANK = 4, SAND = 5, WATER = 6;
  const TILE_NAMES = [null, 'grass', 'plaza', 'cobble', 'plank', 'sand', 'water'];
  const TINTS = ['meadow', 'hollow', 'quarry', 'acres', 'cove'];

  const AREAS = {
    gate: { name: 'Sword Gate Terrace', track: 'gate', color: '#c9a2ff' },
    square: { name: 'Pommel Square', track: 'town', color: '#ffd45c' },
    hollow: { name: 'Glowcap Hollow', track: 'hollow', color: '#66f5d2' },
    quarry: { name: 'Prism Quarry', track: 'quarry', color: '#7fd4ff' },
    acres: { name: 'Pumpkin Acres', track: 'acres', color: '#ffa23e' },
    cove: { name: 'Pebblewake Cove', track: 'cove', color: '#6fe8ff' },
    meadow: { name: 'Wandering Meadows', track: 'meadow', color: '#a6f27a' },
  };

  function areaAt(x, y) {
    const tx = x / T;
    const ty = y / T;
    if (tx >= 50 && tx < 91 && ty >= 9 && ty < 32) return 'gate';
    if (tx >= 53 && tx < 88 && ty >= 50 && ty < 78) return 'square';
    if (Math.hypot(tx - 25, ty - 49) < 19) return 'hollow';
    if (Math.hypot(tx - 115, ty - 47) < 19) return 'quarry';
    if (Math.hypot(tx - 32, ty - 94) < 20) return 'acres';
    if (Math.hypot(tx - 108, ty - 95) < 21) return 'cove';
    return 'meadow';
  }

  /* =================================================================== map */

  // What blocks the way. r = round footprint, box = [dx, dy, width, height].
  const SOLIDS = {
    tree: { r: 12 }, pine: { r: 11 }, bush: { r: 15 }, rock: { r: 18 }, stump: { r: 14 },
    shroomBig: { r: 17 }, shroomHouse: { box: [-40, -34, 80, 36] }, palm: { r: 11 }, umbrella: { r: 9 },
    lighthouse: { r: 34 }, bell: { box: [-28, -10, 56, 14] }, pumpkin: { r: 12 },
    hay: { box: [-25, -20, 50, 22] }, scarecrow: { r: 9 },
    fenceH: { box: [-22, -10, 44, 12] }, fenceV: { box: [-5, -42, 10, 44] },
    barn: { box: [-84, -56, 168, 58] }, windmill: { box: [-40, -34, 80, 36] }, sunflower: { r: 7 },
    crystal: { r: 19 }, crystalBig: { r: 44 }, mineCart: { box: [-32, -22, 64, 24] },
    mineGate: { box: [-106, -48, 212, 52] }, lantern: { r: 7 }, lamp: { r: 8 },
    crate: { box: [-19, -22, 38, 24] }, barrel: { r: 15 }, house: { box: [-64, -52, 128, 54] },
    bench: { box: [-37, -18, 74, 20] }, planter: { r: 19 }, signpost: { r: 9 },
    swordStone: { r: 46 }, well: { r: 38 }, wardrobe: { box: [-46, -20, 92, 22] },
    pennant: { r: 6 }, pillar: { r: 19 }, stall: { box: [-50, -28, 100, 30] }, plazaTree: { r: 24 },
  };
  // Things that fade when you walk behind them: [half width, height].
  const TALL = {
    tree: [36, 112], pine: [30, 112], shroomBig: [52, 140], shroomHouse: [66, 150], house: [72, 146],
    barn: [92, 150], windmill: [60, 190], lighthouse: [42, 204], palm: [52, 140], mineGate: [104, 140],
    plazaTree: [36, 112], stall: [56, 100],
  };

  const SCARECROW_LINES = [
    'Crows? Never heard of them.',
    'I have been standing here ALL day.',
    'The pumpkins are growing. I can hear it.',
    'Psst. Gems love to float near fences.',
    'Nice hat. Mine is nicer.',
  ];

  function createWorld(gemList, games) {
    const tiles = new Uint8Array(W * H);
    const tint = new Uint8Array(W * H);
    const upright = new Uint8Array(W * H); // boards run north-south on east-west roads
    const reserved = new Uint8Array(W * H);
    const objects = [];
    const usables = [];
    const rand = Art.rng(20261);

    const inMap = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
    const get = (x, y) => (inMap(x, y) ? tiles[y * W + x] : VOID);
    const set = (x, y, type) => { if (get(x, y) !== VOID) tiles[y * W + x] = type; };
    const eachTile = (fn) => {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) fn(x, y);
    };

    function disc(type, cx, cy, rx, ry, wobble = 0.1) {
      eachTile((x, y) => {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        const a = Math.atan2(dy, dx);
        if (Math.hypot(dx, dy) < 1 + wobble * Math.sin(a * 5 + cx)) set(x, y, type);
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

    // A plank road, three tiles wide, through the given corner points.
    function road(points) {
      for (let i = 1; i < points.length; i++) {
        const [ax, ay] = points[i - 1];
        const [bx, by] = points[i];
        const across = ay === by;
        for (let x = Math.min(ax, bx) - 1; x <= Math.max(ax, bx) + 1; x++) {
          for (let y = Math.min(ay, by) - 1; y <= Math.max(ay, by) + 1; y++) {
            set(x, y, PLANK);
            if (inMap(x, y)) upright[y * W + x] = across ? 1 : 0;
          }
        }
      }
    }

    /* ---- the floating island ---- */
    eachTile((x, y) => {
      const dx = (x + 0.5 - 70) / 65;
      const dy = (y + 0.5 - 61.5) / 58;
      const a = Math.atan2(dy, dx);
      const wobble = 0.018 * Math.sin(a * 5 + 1.3) + 0.012 * Math.sin(a * 11 + 4) + 0.008 * Math.sin(a * 23 + 2);
      if (Math.cbrt(Math.abs(dx) ** 3 + Math.abs(dy) ** 3) < 1 + wobble) tiles[y * W + x] = GRASS;
    });
    eachTile((x, y) => {
      const j = Art.hash(x, y, 90) * 2.5;
      let k = 0;
      if (Math.hypot(x - 25, y - 49) + j < 19) k = 1;
      else if (Math.hypot(x - 115, y - 47) + j < 19) k = 2;
      else if (Math.hypot(x - 32, y - 94) + j < 20) k = 3;
      else if (Math.hypot(x - 108, y - 95) + j < 22) k = 4;
      tint[y * W + x] = k;
    });

    /* ---- ground ---- */
    disc(SAND, 108, 95, 17, 16);
    disc(COBBLE, 115, 47, 11.5, 9.5);
    disc(COBBLE, 27, 49.5, 5.8, 4.8);
    for (const [x, y, rx, ry] of [[17, 43, 4.3, 3.3], [46, 36, 4.3, 3.3], [95, 28, 5.3, 3.3],
      [70, 100, 7.3, 4.3], [20, 75, 4.3, 3.3], [122, 70, 4.3, 3.3], [112.5, 99, 9, 7]]) {
      disc(WATER, x, y, rx, ry, 0.06);
    }
    // trim one-tile nubs so ponds, clearings and beaches have clean outlines
    for (const type of [WATER, COBBLE, SAND]) {
      const trim = [];
      eachTile((x, y) => {
        if (get(x, y) !== type) return;
        const outside = [get(x + 1, y), get(x - 1, y), get(x, y + 1), get(x, y - 1)]
          .filter((n) => n !== type && n !== VOID);
        if (outside.length >= 3) trim.push([x, y, outside[0]]);
      });
      for (const [x, y, other] of trim) set(x, y, other);
    }

    road([[70, 29], [70, 53]]);
    road([[56, 64], [43, 64], [43, 50], [32, 50]]);
    road([[84, 64], [97, 64], [97, 48], [106, 48]]);
    road([[62, 75], [62, 92], [44, 92]]);
    road([[78, 75], [78, 92], [94, 92]]);

    block(COBBLE, 55, 52, 86, 76, 4);      // town square
    block(PLAZA, 57, 54, 84, 74, 3);
    block(COBBLE, 66, 61, 75, 66, 2);     // the sword's dais
    block(PLAZA, 52, 12, 89, 30, 4);       // portal terrace
    block(PLANK, 111, 88, 114, 101);       // pier
    for (let y = 88; y < 101; y++) for (let x = 111; x < 114; x++) upright[y * W + x] = 0;

    /* ---- placing things (coordinates are in tiles) ---- */
    function add(kind, tx, ty, options = {}) {
      const object = {
        kind, v: options.v || 0, x: Math.round(tx * T), y: Math.round(ty * T),
        solid: SOLIDS[kind] || null, fixed: !options.loose, draw: options.draw || null,
        tall: TALL[kind] || null,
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

    /* Pommel Square */
    const stone = add('swordStone', 70.5, 64, {
      draw(c, o, t, res) {
        Art.stamp(c, 'swordStone', 0, o.x, o.y, res);
        const k = (t * 0.6) % 2;
        if (k < 1) Art.star(c, o.x, o.y - 76 + k * 42, Math.sin(k * Math.PI) * 9, '#ffffff');
      },
    });
    usable(stone, 'sword', 'Pull the sword', 128, 94);
    usable(add('well', 62.5, 60.5), 'wish', 'Make a wish (1 coin)', 112, 84);
    usable(add('wardrobe', 78.5, 60.5), 'wardrobe', 'Change your look', 110, 84);
    for (const [x, y, v] of [[66, 61, 0], [75, 61, 1], [66, 67, 2], [75, 67, 3]]) add('planter', x, y, { v });
    add('bench', 63, 69);
    add('bench', 78, 69);
    for (const [x, y] of [[56, 54], [85, 54], [56, 75.7], [85, 75.7], [67.7, 53.7], [73.3, 53.7]]) add('lamp', x, y);
    [[50.5, 58], [50.5, 73], [90.5, 58], [90.5, 73], [61, 49], [80, 49]].forEach(([x, y], v) => add('house', x, y, { v }));
    add('stall', 60, 65.5, { v: 0 });
    add('stall', 81, 65.5, { v: 1 });
    [[65.3, 57], [75.7, 57], [60, 70.3], [81, 70.3]].forEach(([x, y], v) => add('plazaTree', x, y, { v }));
    add('lamp', 64.4, 64.3, { v: 1 });
    add('lamp', 76.6, 64.3, { v: 1 });
    add('planter', 68, 73.4, { v: 1 });
    add('planter', 73.4, 73.4, { v: 3 });
    signpost(66.5, 72.3, 'Pommel Square', ['North: Sword Gate Terrace', 'West: Glowcap Hollow',
      'East: Prism Quarry', 'South-west: Pumpkin Acres', 'South-east: Pebblewake Cove']);
    reserve(46, 45, 95, 78);

    /* Sword Gate Terrace */
    games.forEach((game, i) => {
      const x = 70.5 + (i - (games.length - 1) / 2) * 5.6;
      const portal = add('portal', x, 19.5, {
        draw(c, o, t) {
          Art.portal(c, o.x, o.y, game.color, t, i * 1.4);
          Art.banner(c, o.x, o.y - 152, game.name, game.color);
        },
      });
      portal.solid = { box: [-52, -16, 104, 18] };
      portal.color = game.color;
      usables.push({ x: portal.x, y: portal.y + 12, action: 'portal', text: 'Peek inside', top: 184, reach: 78, game, object: portal });
    });
    for (let i = 0; i <= games.length; i++) add('pennant', 70.5 + (i - games.length / 2) * 5.6, 18.7, { v: i });
    [[53.7, 15.5], [87.3, 15.5], [53.7, 28], [87.3, 28]].forEach(([x, y], v) => add('pillar', x, y, { v }));
    for (const x of [62, 79]) add('lamp', x, 28.6, { v: 2 });
    for (const x of [58.5, 82.5]) add('bench', x, 26);
    for (const [x, v] of [[66.3, 2], [74.7, 0]]) add('planter', x, 29, { v });
    reserve(49, 9, 92, 33);

    /* Glowcap Hollow */
    [[12, 49, 0], [15, 59, 1], [22, 37, 2], [30, 41, 1], [37, 46, 0], [36, 59, 3], [25, 63, 2], [10, 56, 3]]
      .forEach(([x, y, v]) => add('shroomBig', x, y, { v }));
    add('shroomHouse', 18.5, 54, { v: 0 });
    add('shroomHouse', 32, 36.5, { v: 1 });
    add('shroomHouse', 14, 65, { v: 2 });
    const capState = { used: -10 };
    const cap = add('bouncy', 26, 47, {
      draw(c, o, t) {
        const since = t - capState.used;
        const squash = since < 0.7 ? Math.max(0, Math.sin(since * 14) * (1 - since / 0.7)) : 0;
        Art.bouncyCap(c, o.x, o.y, t, squash);
      },
    });
    cap.solid = { r: 28 };
    usable(cap, 'bounce', 'Bounce', 72, 78, { state: capState });
    for (const [x, y] of [[22.5, 52.8], [32, 46.5], [38.5, 47.5], [38.5, 52.5]]) add('lamp', x, y, { v: 2 });
    signpost(35, 52.7, 'Glowcap Hollow', ['Mind the spores.', 'The pink cap is very springy.', 'East: back to Pommel Square']);

    /* Prism Quarry */
    add('mineGate', 115, 39.2);
    const quartzState = { used: -10 };
    const quartz = add('crystalBig', 115.5, 47.5, {
      draw(c, o, t, res) {
        const since = t - quartzState.used;
        const pulse = since < 1.6 ? 1 - since / 1.6 : 0;
        Art.glow(c, o.x, o.y - 70, 90 + pulse * 90, '#7fd4ff', 0.16 + pulse * 0.6 + Math.sin(t * 2) * 0.05);
        Art.stamp(c, 'crystalBig', 0, o.x, o.y, res);
        if (pulse) {
          c.beginPath();
          c.ellipse(o.x, o.y - 8, 50 + since * 130, 20 + since * 52, 0, 0, Math.PI * 2);
          c.strokeStyle = `rgba(190,240,255,${pulse})`;
          c.lineWidth = 4;
          c.stroke();
        }
      },
    });
    usable(quartz, 'chime', 'Strike the crystal', 164, 98, { state: quartzState });
    [[106, 43.5, 0], [109, 38.5, 1], [121, 42.5, 2], [124, 46.5, 0], [122, 53.5, 3], [109.5, 55, 1],
      [105, 52, 2], [119.5, 37.5, 3], [127, 55, 1], [103, 40, 3], [126, 42, 2]]
      .forEach(([x, y, v]) => add('crystal', x, y, { v }));
    add('mineCart', 110, 52, { v: 1 });
    add('mineCart', 121, 49.5, { v: 0 });
    add('crate', 111.2, 40.3);
    add('barrel', 119, 40.3);
    add('crate', 120.1, 40.7);
    for (const [x, y] of [[108.5, 45.3], [108.5, 51], [112, 41.6], [119, 43], [122.5, 51.5]]) add('lantern', x, y);
    signpost(103, 46, 'Prism Quarry', ['The big crystal sings if you tap it.', 'West: back to Pommel Square']);
    reserve(111, 35, 120, 40);

    /* Pumpkin Acres */
    function field(x0, y0, x1, y1, gapSide) {
      const middle = Math.floor((x0 + x1) / 2);
      for (let x = x0; x < x1; x++) {
        const gap = Math.abs(x - middle) <= 1;
        if (!(gap && gapSide === 'top')) add('fenceH', x + 0.5, y0);
        if (!(gap && gapSide === 'bottom')) add('fenceH', x + 0.5, y1);
      }
      for (let y = y0 + 1; y <= y1; y++) {
        add('fenceV', x0, y);
        add('fenceV', x1, y);
      }
      for (let y = y0 + 1.6; y < y1 - 0.3; y += 1.7) {
        for (let x = x0 + 1.2; x < x1 - 0.6; x += 1.8) {
          if (Math.abs(x - middle - 0.5) > 1.2) add('pumpkin', x, y, { v: (x * 3 + y) | 0 });
        }
      }
      reserve(x0 - 1, y0 - 1, x1 + 2, y1 + 2);
    }
    field(27, 97, 38, 102, 'top');
    field(17, 79, 28, 84, 'bottom');
    add('barn', 24, 94);
    reserve(20, 89, 29, 96);
    add('windmill', 43.5, 103.5, {
      draw(c, o, t, res) {
        Art.stamp(c, 'windmill', 0, o.x, o.y, res);
        Art.windmillSails(c, o.x, o.y, t);
      },
    });
    add('house', 39, 80, { v: 4 });
    const crow = add('scarecrow', 34.5, 90);
    usable(crow, 'scarecrow', 'Say hello', 108, 68);
    for (const [x, y, v] of [[32.8, 89.2, 0], [36.2, 89.5, 1], [33.2, 91, 2], [36, 91.2, 0]]) add('pumpkin', x, y, { v });
    for (let i = 0; i < 5; i++) add('sunflower', 36.5 + i * 1.1, 94.6);
    add('hay', 29.5, 93);
    add('hay', 30.8, 94);
    add('hay', 20.5, 98);
    for (const [x, y] of [[46, 89.8], [40, 93.8]]) add('lamp', x, y);
    signpost(47, 94.3, 'Pumpkin Acres', ['Please do not squash the squash.', 'North-east: back to Pommel Square']);

    /* Pebblewake Cove */
    add('lighthouse', 121, 90);
    const bell = add('bell', 112.5, 99.7);
    usable(bell, 'bell', 'Ring the bell', 92, 74);
    add('boat', 117.3, 101.5);
    add('boat', 107, 101);
    add('crate', 110.2, 89.3);
    add('barrel', 110.3, 90.5);
    [[101, 89], [105, 86.5], [99, 98], [106, 108]].forEach(([x, y], v) => add('umbrella', x, y, { v }));
    [[95, 88], [99, 82], [116, 82], [94.5, 99], [102, 109], [116.5, 108], [124, 84]]
      .forEach(([x, y], v) => add('palm', x, y, { v }));
    add('ball', 103, 89.5);
    add('ball', 101, 100);
    add('house', 104, 81, { v: 1 });
    signpost(95, 89.7, 'Pebblewake Cove', ['Ring the bell at the end of the pier.', 'West: back to Pommel Square']);

    /* out in the meadows */
    signpost(45.7, 67, 'West road', ['North-west: Glowcap Hollow', 'East: Pommel Square']);
    signpost(94.5, 67, 'East road', ['North-east: Prism Quarry', 'West: Pommel Square']);
    add('bench', 66, 94.3);
    add('bench', 74, 94.3);
    add('lamp', 70, 94, { v: 1 });

    // lamps beside the roads
    for (const [x, y] of [
      [72.8, 34], [67.6, 40], [72.8, 46], [52, 61.8], [45.8, 57], [37, 47.8],
      [89, 61.8], [94.4, 57], [101, 45.8], [64.8, 81], [59.6, 87], [53, 89.8],
      [75.4, 81], [80.8, 87], [87, 89.8],
    ]) add('lamp', x, y);

    /* ---- scatter greenery so that no grass looks empty ---- */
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
      for (let y = ty - 1; y <= ty + 1; y++) {
        for (let x = tx - 1; x <= tx + 1; x++) if (test(get(x, y))) return true;
      }
      return false;
    }
    const isPath = (type) => type === PLANK || type === PLAZA || type === COBBLE;

    function pick(table) {
      let total = 0;
      for (const entry of table) total += entry[1];
      let roll = rand() * total;
      for (const entry of table) {
        roll -= entry[1];
        if (roll <= 0) return entry[0];
      }
      return table[0][0];
    }

    const GREENERY = {
      meadow: [['tree', 30], ['pine', 16], ['bush', 18], ['rock', 8], ['flowers', 18], ['stump', 4], ['clump', 6]],
      square: [['tree', 22], ['bush', 28], ['flowers', 34], ['pine', 10]],
      gate: [['pine', 26], ['tree', 18], ['flowers', 22], ['bush', 16], ['crystal', 12]],
      hollow: [['shroomSmall', 34], ['shroomBig', 9], ['pine', 14], ['bush', 12], ['flowers', 10], ['rock', 6], ['clump', 10]],
      quarry: [['rock', 34], ['crystal', 18], ['pine', 28], ['clump', 12], ['stump', 6]],
      acres: [['tree', 20], ['pumpkin', 16], ['sunflower', 15], ['bush', 16], ['flowers', 20], ['hay', 7], ['stump', 4]],
      cove: [['palm', 30], ['bush', 20], ['flowers', 24], ['rock', 12], ['clump', 14]],
    };
    const SANDY = [['shell', 50], ['rock', 14], ['clump', 14], ['palm', 14], ['ball', 4]];
    const variants = { tree: 3, pine: 3, bush: 6, rock: 3, flowers: 6, clump: 3, shroomSmall: 4, shroomBig: 4, crystal: 4, pumpkin: 3, shell: 2, palm: 2 };

    function scatter(kind, tx, ty) {
      let v = Math.floor(rand() * (variants[kind] || 1));
      if (kind === 'tree' && rand() < 0.07) v = 3; // the odd blossom tree
      remember(add(kind, tx, ty, { v, loose: true }));
    }

    for (let gy = 1; gy < H; gy += 3) {
      for (let gx = 1; gx < W; gx += 3) {
        const x = gx + 0.5 + (rand() - 0.5) * 1.2;
        const y = gy + 0.5 + (rand() - 0.5) * 1.2;
        const tx = Math.floor(x);
        const ty = Math.floor(y);
        const type = get(tx, ty);
        if (type === VOID || type === WATER || type === PLANK || type === PLAZA) continue;
        if (reserved[ty * W + tx] || crowded(x * T, y * T, 70)) continue;
        const area = areaAt(x * T, y * T);
        if (type === GRASS) {
          if (near(tx, ty, isPath)) continue;
          let kind = pick(GREENERY[area]);
          const edge = near(tx, ty, (n) => n === WATER);
          if (edge && TALL[kind]) kind = rand() < 0.5 ? 'rock' : 'clump';
          scatter(kind, x, y);
        } else if (type === SAND) {
          if (near(tx, ty, (n) => n === PLANK) || rand() < 0.25) continue;
          scatter(pick(SANDY), x, y);
        } else if (type === COBBLE && area === 'quarry') {
          if (near(tx, ty, (n) => n === PLANK) || rand() > 0.16) continue;
          scatter(rand() < 0.5 ? 'rock' : 'crate', x, y);
        }
      }
    }
    // ground cover in the gaps: you can walk straight through it
    const COVER = { hollow: 'shroomSmall', quarry: 'clump', acres: 'flowers' };
    for (let gy = 0; gy < H; gy += 3) {
      for (let gx = 0; gx < W; gx += 3) {
        const x = gx + 0.5 + (rand() - 0.5);
        const y = gy + 0.5 + (rand() - 0.5);
        const tx = Math.floor(x);
        const ty = Math.floor(y);
        if (get(tx, ty) !== GRASS || reserved[ty * W + tx] || rand() > 0.62 || crowded(x * T, y * T, 44)) continue;
        const area = areaAt(x * T, y * T);
        scatter(rand() < 0.6 ? COVER[area] || 'flowers' : 'clump', x, y);
      }
    }
    // the town square and terrace get tidy flower beds and shrubs around their edges
    for (const [x0, y0, x1, y1] of [[46, 45, 95, 79], [49, 9, 92, 33]]) {
      for (let y = y0; y < y1; y += 2) {
        for (let x = x0; x < x1; x += 2) {
          const px = x + 0.3 + rand();
          const py = y + 0.3 + rand();
          const tx = Math.floor(px);
          const ty = Math.floor(py);
          if (get(tx, ty) !== GRASS || near(tx, ty, isPath) || crowded(px * T, py * T, 58)) continue;
          scatter(pick(GREENERY.square), px, py);
        }
      }
    }

    // keep every gem spot clear and visible
    const spots = gemList.map((gem) => [gem.x, gem.y]);
    const kept = objects.filter((o) => o.fixed || !spots.some(([x, y]) => (
      Math.abs(o.x - x) < 58 && o.y - y > -46 && o.y - y < 108
    )));

    /* ---- lookups for drawing and collision ---- */
    const drawBuckets = new Map();
    const solidBuckets = new Map();
    const into = (map, key, value) => {
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(value);
    };
    for (const o of kept) {
      into(drawBuckets, Math.floor(o.x / CHUNK_PX) + ',' + Math.floor(o.y / CHUNK_PX), o);
      if (!o.solid) continue;
      const s = o.solid.box
        ? { x0: o.x + o.solid.box[0], y0: o.y + o.solid.box[1], x1: o.x + o.solid.box[0] + o.solid.box[2], y1: o.y + o.solid.box[1] + o.solid.box[3] }
        : { x: o.x, y: o.y - 4, r: o.solid.r, x0: o.x - o.solid.r, y0: o.y - 4 - o.solid.r, x1: o.x + o.solid.r, y1: o.y - 4 + o.solid.r };
      for (let i = Math.floor(s.x0 / CELL); i <= Math.floor(s.x1 / CELL); i++) {
        for (let j = Math.floor(s.y0 / CELL); j <= Math.floor(s.y1 / CELL); j++) into(solidBuckets, i + j * 1000, s);
      }
    }

    // Would a circle of radius r at (px, py) hit water, sky or an object?
    function blocked(px, py, r = BODY) {
      for (let ty = Math.floor((py - r) / T); ty <= Math.floor((py + r) / T); ty++) {
        for (let tx = Math.floor((px - r) / T); tx <= Math.floor((px + r) / T); tx++) {
          const type = get(tx, ty);
          if (type !== VOID && type !== WATER) continue;
          const dx = px - Math.max(tx * T, Math.min(px, tx * T + T));
          const dy = py - Math.max(ty * T, Math.min(py, ty * T + T));
          if (dx * dx + dy * dy < r * r) return true;
        }
      }
      for (let i = Math.floor((px - r) / CELL); i <= Math.floor((px + r) / CELL); i++) {
        for (let j = Math.floor((py - r) / CELL); j <= Math.floor((py + r) / CELL); j++) {
          const list = solidBuckets.get(i + j * 1000);
          if (!list) continue;
          for (const s of list) {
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
    }

    return { tiles, tint, upright, get, objects: kept, usables, drawBuckets, blocked, portals: kept.filter((o) => o.kind === 'portal'), crow };
  }

  /* ========================================================= path finding */

  function createPathfinder(world) {
    const NW = (W * T) / NAV;
    const NH = (H * T) / NAV;
    const free = new Uint8Array(NW * NH);
    for (let y = 0; y < NH; y++) {
      for (let x = 0; x < NW; x++) free[y * NW + x] = world.blocked(x * NAV + NAV / 2, y * NAV + NAV / 2) ? 0 : 1;
    }
    const cost = new Float32Array(NW * NH);
    const from = new Int32Array(NW * NH);
    const seen = new Uint32Array(NW * NH);
    const done = new Uint32Array(NW * NH);
    let run = 0;

    function nearestFree(x, y) {
      for (let ring = 0; ring < 14; ring++) {
        let best = -1;
        let bestDistance = Infinity;
        for (let j = y - ring; j <= y + ring; j++) {
          for (let i = x - ring; i <= x + ring; i++) {
            if (i < 0 || j < 0 || i >= NW || j >= NH || !free[j * NW + i]) continue;
            const d = (i - x) ** 2 + (j - y) ** 2;
            if (d < bestDistance) { bestDistance = d; best = j * NW + i; }
          }
        }
        if (best >= 0) return best;
      }
      return -1;
    }

    function clearLine(ax, ay, bx, by) {
      const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / 5);
      for (let i = 1; i <= steps; i++) {
        if (world.blocked(ax + ((bx - ax) * i) / steps, ay + ((by - ay) * i) / steps)) return false;
      }
      return true;
    }

    // A* search; returns a list of points, ending as close to the goal as it can.
    function find(sx, sy, gx, gy) {
      const cell = (v, max) => Math.max(0, Math.min(max - 1, Math.floor(v / NAV)));
      const start = nearestFree(cell(sx, NW), cell(sy, NH));
      const goal = nearestFree(cell(gx, NW), cell(gy, NH));
      if (start < 0) return null;
      const target = goal >= 0 ? goal : cell(gy, NH) * NW + cell(gx, NW);
      const tx = target % NW;
      const ty = (target / NW) | 0;
      const guess = (n) => {
        const dx = Math.abs((n % NW) - tx);
        const dy = Math.abs(((n / NW) | 0) - ty);
        return Math.max(dx, dy) + 0.414 * Math.min(dx, dy);
      };
      run++;
      const heap = [];
      const push = (node, priority) => {
        let i = heap.length;
        heap.push([priority, node]);
        while (i > 0) {
          const parent = (i - 1) >> 1;
          if (heap[parent][0] <= priority) break;
          heap[i] = heap[parent];
          i = parent;
        }
        heap[i] = [priority, node];
      };
      const pop = () => {
        const top = heap[0];
        const last = heap.pop();
        if (heap.length) {
          let i = 0;
          for (;;) {
            let child = i * 2 + 1;
            if (child >= heap.length) break;
            if (child + 1 < heap.length && heap[child + 1][0] < heap[child][0]) child++;
            if (heap[child][0] >= last[0]) break;
            heap[i] = heap[child];
            i = child;
          }
          heap[i] = last;
        }
        return top[1];
      };
      cost[start] = 0;
      from[start] = -1;
      seen[start] = run;
      push(start, guess(start));
      let closest = start;
      let visited = 0;
      while (heap.length && visited < 40000) {
        const node = pop();
        if (done[node] === run) continue;
        done[node] = run;
        visited++;
        if (guess(node) < guess(closest)) closest = node;
        if (node === target) break;
        const x = node % NW;
        const y = (node / NW) | 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= NW || ny >= NH) continue;
            const next = ny * NW + nx;
            if (!free[next] || done[next] === run) continue;
            if (dx && dy && (!free[y * NW + nx] || !free[ny * NW + x])) continue; // no corner cutting
            const price = cost[node] + (dx && dy ? 1.414 : 1);
            if (seen[next] !== run || price < cost[next]) {
              seen[next] = run;
              cost[next] = price;
              from[next] = node;
              push(next, price + guess(next));
            }
          }
        }
      }
      const points = [];
      for (let n = closest; n >= 0; n = from[n]) {
        points.push({ x: (n % NW) * NAV + NAV / 2, y: ((n / NW) | 0) * NAV + NAV / 2 });
      }
      points.reverse();
      if (closest === target && !world.blocked(gx, gy)) points.push({ x: gx, y: gy });
      // straighten: skip points we can walk past in a straight line
      const smooth = [];
      let at = { x: sx, y: sy };
      let i = 0;
      while (i < points.length) {
        let j = Math.min(points.length - 1, i + 40);
        while (j > i && !clearLine(at.x, at.y, points[j].x, points[j].y)) j--;
        at = points[j];
        smooth.push(at);
        i = j + 1;
      }
      return smooth;
    }

    return { find, free, width: NW, height: NH };
  }

  /* ================================================================= state */

  const canvas = document.getElementById('game');
  const g = canvas.getContext('2d');
  const chatForm = document.getElementById('chat');
  const chatInput = document.getElementById('chatInput');
  const panel = document.getElementById('panel');
  const panelTitle = document.getElementById('panelTitle');
  const panelBody = document.getElementById('panelBody');
  const panelClose = document.getElementById('panelClose');
  const overlay = document.getElementById('overlay');

  let world = null;
  let paths = null;
  let me = null;
  const others = new Map();
  let gems = [];
  let games = [];
  let colors = [];
  let hats = [];
  let speed = 210;
  let socket = null;
  let retryDelay = 1000;

  const keys = new Set();
  let path = null;
  let stuckFor = 0;
  let marker = null;
  let time = 0;
  let lastFrame = 0;
  let sendTimer = 0;
  let lastSent = '';
  let shake = 0;

  let dpr = 1;
  let scale = 1;     // CSS pixels per world pixel
  let px = 1;        // device pixels per world pixel
  let ui = 1;        // HUD scale
  let res = 2;       // resolution of cached pictures
  const cam = { x: 0, y: 0, left: 0, top: 0 };

  const chunks = new Map();
  let minimap = null;

  let area = null;
  let areaCandidate = null;
  let areaTimer = 0;
  let areaBanner = null;
  let toast = null;
  let floaters = [];
  let sparks = [];
  let nearby = null;
  let promptBox = null;
  let panelPaint = null;
  let crowSays = null;
  let coinPulse = 0;
  let hudBoxes = [];

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    scale = Math.sqrt((w * h) / (VIEW_W * VIEW_H));
    px = scale * dpr;
    ui = Math.max(0.68, Math.min(1.35, Math.min(w / VIEW_W, h / VIEW_H)));
    const wanted = Math.max(1, Math.min(2, Math.ceil(px * 2) / 2));
    if (wanted !== res) {
      res = wanted;
      chunks.clear();
      Art.clearCache();
    }
  }

  function showOverlay(title, text, buttonText, onClick) {
    document.getElementById('overlayTitle').textContent = title;
    document.getElementById('overlayText').textContent = text;
    const button = document.getElementById('overlayButton');
    button.hidden = !buttonText;
    button.textContent = buttonText || '';
    button.onclick = onClick || null;
    overlay.hidden = false;
  }

  /* =============================================================== network */

  function send(message) {
    if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }

  function connect() {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    socket = ws;
    ws.onmessage = (event) => receive(JSON.parse(event.data));
    ws.onclose = (event) => {
      if (socket !== ws) return;
      socket = null;
      keys.clear();
      if (event.code === 4001) {
        showOverlay('Playing elsewhere', 'This account just joined from another window.', 'Play here', () => location.reload());
      } else if (event.code === 4003) {
        location.href = '/';
      } else {
        showOverlay('Reconnecting', 'Lost touch with the server. Trying again.');
        retry();
      }
    };
  }

  function retry() {
    setTimeout(async () => {
      retryDelay = Math.min(8000, retryDelay * 1.6);
      try {
        const reply = await (await fetch('/api/me')).json();
        if (!reply.user) location.href = '/';
        else connect();
      } catch {
        retry();
      }
    }, retryDelay);
  }

  function makePlayer(p) {
    return {
      id: p.id, name: p.name, color: p.color, hat: p.hat,
      x: p.x, y: p.y, tx: p.x, ty: p.y, fx: p.fx || 0, fy: p.fy ?? 1,
      walk: 0, moving: false, hop: -10, bubble: null, seed: p.id * 1.9,
    };
  }

  const playerById = (id) => (me && me.id === id ? me : others.get(id));

  // Sounds made by other things get quieter with distance.
  const loudness = (x, y) => Math.max(0, 1 - Math.hypot(x - me.x, y - me.y) / 800);

  const handlers = {
    welcome(m) {
      speed = m.speed;
      games = m.games;
      colors = m.colors;
      hats = m.hats;
      if (!world) {
        world = createWorld(m.gems, games);
        paths = createPathfinder(world);
        minimap = paintMinimap();
      }
      me = makePlayer(m.you);
      me.coins = m.you.coins;
      others.clear();
      for (const p of m.players) others.set(p.id, makePlayer(p));
      gems = m.gems.map((gem) => ({ ...gem, phase: gem.id * 1.7, color: Art.GEM_COLORS[gem.id % Art.GEM_COLORS.length] }));
      path = null;
      lastSent = '';
      retryDelay = 1000;
      cam.x = me.x;
      cam.y = me.y - 30;
      area = null;
      areaCandidate = null;
      overlay.hidden = true;
    },
    join(m) {
      others.set(m.p.id, makePlayer(m.p));
      say(`${m.p.name} joined the hub`);
      SFX.play('join', 0.7);
    },
    leave(m) {
      others.delete(m.id);
    },
    state(m) {
      for (const [id, x, y, fx, fy, moving] of m.p) {
        const p = others.get(id);
        if (!p) continue;
        p.tx = x;
        p.ty = y;
        p.fx = fx;
        p.fy = fy;
        p.remoteMoving = !!moving;
      }
    },
    look(m) {
      const p = playerById(m.id);
      if (!p) return;
      p.color = m.color;
      p.hat = m.hat;
    },
    chat(m) {
      const p = playerById(m.id);
      if (!p) return;
      p.bubble = { text: m.text, until: time + 4.5 + m.text.length * 0.04 };
      SFX.play('chat', p === me ? 1 : Math.max(0.15, loudness(p.x, p.y)));
    },
    gem(m) {
      const gem = gems[m.id];
      if (!gem) return;
      gem.on = false;
      burst(gem.x, gem.y - 24, gem.color, 14);
    },
    gemBack(m) {
      const gem = gems[m.id];
      if (!gem) return;
      gem.on = true;
      burst(gem.x, gem.y - 24, '#ffffff', 8);
    },
    coins(m) {
      me.coins = m.coins;
      coinPulse = 1;
      floaters.push({ x: me.x, y: me.y - 70, text: (m.gained > 0 ? '+' : '') + m.gained, color: m.gained > 0 ? '#ffe25c' : '#ffb0b0', age: 0 });
      SFX.play(m.gained > 0 ? 'gem' : 'spend');
    },
    correct(m) {
      me.x = m.x;
      me.y = m.y;
      path = null;
    },
    notice(m) {
      say(m.text);
    },
    wish(m) {
      say(m.text, 5);
      SFX.play(m.ok ? 'wish' : 'error');
    },
    emote(m) {
      const p = others.get(m.id);
      if (!p) return;
      const volume = loudness(p.x, p.y);
      if (m.kind === 'hop') {
        p.hop = time;
        SFX.play('bounce', volume);
        const spring = world.usables.find((u) => u.action === 'bounce');
        spring.state.used = time;
      } else {
        const thing = world.usables.find((u) => u.action === m.kind);
        if (thing.state) thing.state.used = time;
        SFX.play(m.kind, volume);
      }
    },
  };

  function receive(message) {
    const handler = handlers[message.t];
    if (handler && (me || message.t === 'welcome')) handler(message);
  }

  /* ================================================================= input */

  const MOVES = {
    KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
    KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
  };

  const chatting = () => !chatForm.hidden;
  const busy = () => chatting() || !panel.hidden || !overlay.hidden;

  function wake() {
    SFX.unlock();
    Music.start();
  }

  window.addEventListener('keydown', (event) => {
    wake();
    if (chatting() || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!panel.hidden) {
      if (event.code === 'Escape' || event.code === 'KeyE') {
        event.preventDefault();
        closePanel();
      }
      return;
    }
    if (MOVES[event.code]) {
      event.preventDefault();
      keys.add(event.code);
    } else if (event.code === 'KeyE' && !event.repeat) {
      if (nearby && !busy()) use(nearby);
    } else if (event.code === 'Enter' && !busy()) {
      event.preventDefault();
      openChat();
    } else if (event.code === 'KeyM' && !event.repeat) {
      Music.setMuted(!Music.isMuted());
      say(Music.isMuted() ? 'Music off' : 'Music on', 1.5);
    } else if (event.code === 'KeyN' && !event.repeat) {
      SFX.setMuted(!SFX.isMuted());
      say(SFX.isMuted() ? 'Sound effects off' : 'Sound effects on', 1.5);
    }
  });
  window.addEventListener('keyup', (event) => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());
  window.addEventListener('resize', resize);

  canvas.addEventListener('pointerdown', (event) => {
    wake();
    if (!world || !me || busy() || event.button > 0) return;
    const hx = event.clientX / ui;
    const hy = event.clientY / ui;
    if (hudBoxes.some((b) => hx >= b.x && hx <= b.x + b.w && hy >= b.y && hy <= b.y + b.h)) return;
    const x = cam.left + event.clientX / scale;
    const y = cam.top + event.clientY / scale;
    if (nearby && promptBox && x >= promptBox.x && x <= promptBox.x + promptBox.w && y >= promptBox.y && y <= promptBox.y + promptBox.h) {
      use(nearby);
      return;
    }
    path = paths.find(me.x, me.y, x, y);
    stuckFor = 0;
    marker = path && path.length ? { ...path[path.length - 1], age: 0 } : null;
  });

  function openChat() {
    keys.clear();
    chatForm.hidden = false;
    chatInput.value = '';
    chatInput.focus();
  }
  function closeChat() {
    if (chatForm.hidden) return;
    chatForm.hidden = true;
    chatInput.blur();
  }
  chatForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = chatInput.value.trim();
    if (text) send({ t: 'chat', text });
    closeChat();
  });
  chatInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeChat();
    event.stopPropagation();
  });
  chatInput.addEventListener('blur', closeChat);

  /* ================================================================ panels */

  function element(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  // A canvas sized in CSS pixels but sharp on dense screens.
  function picture(width, height) {
    const node = element('canvas', { width: width * 2, height: height * 2 });
    node.style.width = width + 'px';
    node.style.height = height + 'px';
    const context = node.getContext('2d');
    context.scale(2, 2);
    return [node, context];
  }

  function openPanel(title, content, paint = null) {
    keys.clear();
    path = null;
    panelTitle.textContent = title;
    panelBody.replaceChildren(...content);
    panelPaint = paint;
    panel.hidden = false;
    panelClose.focus();
  }
  function closePanel() {
    panel.hidden = true;
    panelPaint = null;
    document.activeElement.blur();
    SFX.play('close');
  }
  panelClose.addEventListener('click', closePanel);
  panel.addEventListener('pointerdown', (event) => { if (event.target === panel) closePanel(); });

  function openWardrobe() {
    const [preview, previewContext] = picture(160, 140);
    const swatches = element('div', { className: 'row' });
    const hatRow = element('div', { className: 'row' });
    const hatButtons = [];

    async function choose(color, hat) {
      SFX.play('click');
      try {
        const reply = await fetch('/api/look', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ color, hat }),
        });
        if (!reply.ok) throw new Error();
        me.color = color;
        me.hat = hat;
        refresh();
      } catch {
        say('Could not save your look. Try again.');
      }
    }
    function refresh() {
      [...swatches.children].forEach((b, i) => b.classList.toggle('picked', colors[i] === me.color));
      hatButtons.forEach(({ button, context, hat }) => {
        button.classList.toggle('picked', hat === me.hat);
        context.clearRect(0, 0, 62, 64);
        Art.character(context, 31, 58, { color: me.color, hat, t: 1 });
      });
    }
    for (const color of colors) {
      const swatch = element('button', { type: 'button', className: 'swatch', title: 'Colour' });
      swatch.setAttribute('aria-label', 'Colour ' + color);
      swatch.style.background = color;
      swatch.onclick = () => choose(color, me.hat);
      swatches.append(swatch);
    }
    for (const hat of hats) {
      const [icon, context] = picture(62, 64);
      const button = element('button', { type: 'button', className: 'hatpick', title: hat === 'none' ? 'No hat' : hat }, icon);
      button.setAttribute('aria-label', hat === 'none' ? 'No hat' : hat + ' hat');
      button.onclick = () => choose(me.color, hat);
      hatButtons.push({ button, context, hat });
      hatRow.append(button);
    }
    refresh();
    openPanel('Your look', [preview, swatches, hatRow], () => {
      previewContext.clearRect(0, 0, 160, 140);
      previewContext.save();
      previewContext.translate(80, 128);
      previewContext.scale(1.5, 1.5);
      Art.character(previewContext, 0, 0, { color: me.color, hat: me.hat, t: time });
      previewContext.restore();
    });
  }

  function use(thing) {
    path = null;
    const object = thing.object;
    if (thing.action === 'portal') {
      const [view, context] = picture(160, 160);
      SFX.play('portal');
      openPanel(thing.game.name, [
        view,
        element('p', { textContent: thing.game.blurb }),
        element('p', { textContent: 'This portal is still warming up. Coming soon.' }),
      ], () => {
        context.clearRect(0, 0, 160, 160);
        Art.portal(context, 80, 146, thing.game.color, time);
      });
    } else if (thing.action === 'sign') {
      SFX.play('open');
      openPanel(thing.title, [element('ul', {}, ...thing.lines.map((line) => element('li', { textContent: line })))]);
    } else if (thing.action === 'wardrobe') {
      SFX.play('open');
      openWardrobe();
    } else if (thing.action === 'sword') {
      SFX.play('sword');
      shake = 0.35;
      burst(object.x, object.y - 66, '#ffe9a0', 16);
      say('The sword does not budge. Perhaps after a few more adventures.');
    } else if (thing.action === 'wish') {
      send({ t: 'wish' });
    } else if (thing.action === 'bounce') {
      if (time - me.hop < 0.6) return;
      me.hop = time;
      thing.state.used = time;
      SFX.play('bounce');
      send({ t: 'emote', kind: 'hop' });
    } else if (thing.action === 'chime') {
      if (time - thing.state.used < 0.9) return;
      thing.state.used = time;
      SFX.play('chime');
      burst(object.x, object.y - 80, '#bff0ff', 18);
      send({ t: 'emote', kind: 'chime' });
    } else if (thing.action === 'bell') {
      SFX.play('bell');
      burst(object.x, object.y - 40, '#ffe27a', 8);
      send({ t: 'emote', kind: 'bell' });
    } else if (thing.action === 'scarecrow') {
      const choices = SCARECROW_LINES.filter((line) => !crowSays || line !== crowSays.text);
      crowSays = { text: choices[Math.floor(Math.random() * choices.length)], until: time + 3.5 };
      SFX.play('caw');
    }
  }

  function say(text, seconds = 3.5) {
    toast = { text, age: 0, life: seconds };
  }

  function burst(x, y, color, count) {
    if (document.hidden) return; // nothing would clear them until the tab returns
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random();
      const v = 40 + Math.random() * 90;
      sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, color, age: 0, life: 0.5 + Math.random() * 0.4 });
    }
  }

  /* ================================================================ update */

  // Move with sliding. Never travels further than the step it was given.
  function walkBy(dx, dy) {
    if (world.blocked(me.x, me.y)) { // already wedged: let the player out
      me.x += dx;
      me.y += dy;
      return;
    }
    let moved = false;
    if (dx && !world.blocked(me.x + dx, me.y)) { me.x += dx; moved = true; }
    if (dy && !world.blocked(me.x, me.y + dy)) { me.y += dy; moved = true; }
    if (moved) return;
    const length = Math.hypot(dx, dy) * 0.8;
    const angle = Math.atan2(dy, dx);
    for (const turn of [0.7, -0.7, 1.25, -1.25]) {
      const nx = me.x + Math.cos(angle + turn) * length;
      const ny = me.y + Math.sin(angle + turn) * length;
      if (!world.blocked(nx, ny)) {
        me.x = nx;
        me.y = ny;
        return;
      }
    }
  }

  function updateMe(dt) {
    let dx = 0;
    let dy = 0;
    if (!busy()) {
      for (const code of keys) {
        dx += MOVES[code][0];
        dy += MOVES[code][1];
      }
      dx = Math.sign(dx);
      dy = Math.sign(dy);
    }
    const step = speed * dt;
    const beforeX = me.x;
    const beforeY = me.y;
    if (dx || dy) {
      path = null;
      marker = null;
      const length = Math.hypot(dx, dy);
      walkBy((dx / length) * step, (dy / length) * step);
    } else if (path && path.length && overlay.hidden && panel.hidden) {
      const next = path[0];
      const distance = Math.hypot(next.x - me.x, next.y - me.y);
      if (distance <= step) {
        me.x = next.x;
        me.y = next.y;
        path.shift();
      } else {
        dx = (next.x - me.x) / distance;
        dy = (next.y - me.y) / distance;
        walkBy(dx * step, dy * step);
        stuckFor = Math.hypot(me.x - beforeX, me.y - beforeY) < step * 0.3 ? stuckFor + dt : 0;
        if (stuckFor > 0.4) path = null;
      }
      if (path && !path.length) path = null;
    }

    const mx = me.x - beforeX;
    const my = me.y - beforeY;
    const travelled = Math.hypot(mx, my);
    me.moving = travelled > step * 0.2;
    if (dx || dy) {
      const length = Math.hypot(dx, dy);
      me.fx = dx / length;
      me.fy = dy / length;
    }
    if (me.moving) {
      const before = Math.floor(me.walk / Math.PI);
      me.walk += dt * 13;
      if (Math.floor(me.walk / Math.PI) !== before) {
        const type = world.get(Math.floor(me.x / T), Math.floor(me.y / T));
        SFX.play(type === PLANK ? 'woodstep' : type === SAND ? 'sandstep' : 'step');
      }
    }

    sendTimer += dt;
    if (sendTimer >= 1 / 15) {
      sendTimer %= 1 / 15;
      const message = {
        t: 'move', x: Math.round(me.x * 10) / 10, y: Math.round(me.y * 10) / 10,
        fx: Math.round(me.fx * 100) / 100, fy: Math.round(me.fy * 100) / 100, m: me.moving,
      };
      const text = JSON.stringify(message);
      if (text !== lastSent) {
        lastSent = text;
        send(message);
      }
    }
  }

  function update(dt) {
    updateMe(dt);

    // glide other players toward where the server last saw them
    for (const p of others.values()) {
      const dx = p.tx - p.x;
      const dy = p.ty - p.y;
      const distance = Math.hypot(dx, dy);
      if (distance > 300) {
        p.x = p.tx;
        p.y = p.ty;
      } else {
        const k = 1 - Math.exp(-dt * 13);
        p.x += dx * k;
        p.y += dy * k;
      }
      p.moving = distance > 2.5;
      if (p.moving) p.walk += dt * 13;
    }

    const follow = 1 - Math.exp(-dt * 8);
    cam.x += (me.x - cam.x) * follow;
    cam.y += (me.y - 30 - cam.y) * follow;

    // area changes (with a short pause so borders do not flicker)
    const here = areaAt(me.x, me.y);
    if (here !== areaCandidate) {
      areaCandidate = here;
      areaTimer = 0;
    }
    areaTimer += dt;
    if (here !== area && (area === null || areaTimer > 0.35)) {
      area = here;
      areaBanner = { key: here, age: 0 };
      Music.play(AREAS[here].track);
      SFX.play('area');
    }

    nearby = null;
    if (!busy()) {
      let best = Infinity;
      for (const u of world.usables) {
        const d = Math.hypot(me.x - u.x, me.y - u.y);
        if (d < u.reach && d / u.reach < best) {
          best = d / u.reach;
          nearby = u;
        }
      }
    }

    for (const s of sparks) {
      s.age += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 160 * dt;
    }
    sparks = sparks.filter((s) => s.age < s.life);
    for (const f of floaters) f.age += dt;
    floaters = floaters.filter((f) => f.age < 1.3);
    if (toast && (toast.age += dt) > toast.life) toast = null;
    if (areaBanner && (areaBanner.age += dt) > 3.4) areaBanner = null;
    if (marker && ((marker.age += dt), !path)) marker = null;
    if (crowSays && time > crowSays.until) crowSays = null;
    coinPulse = Math.max(0, coinPulse - dt * 3);
    shake = Math.max(0, shake - dt);
  }

  /* =============================================================== drawing */

  function cliffDepth(tx, ty) {
    if (world.get(tx, ty) !== VOID) return 0;
    for (let k = 1; k <= 3; k++) if (world.get(tx, ty - k) !== VOID) return k;
    return 0;
  }

  const LIPS = {
    [GRASS]: '#5fae4e', [PLAZA]: '#b6a5de', [COBBLE]: '#928bad', [PLANK]: '#a86f42', [SAND]: '#e7c57d', [WATER]: '#bfeaff',
  };

  // Round off the outer corners of ponds, paths and beaches, and the island's top corners.
  function softenCorners(c, x, y, tx, ty, type) {
    if (type === GRASS) {
      for (const [corner, dx] of [['nw', -1], ['ne', 1]]) {
        if (world.get(tx + dx, ty) !== VOID || world.get(tx, ty - 1) !== VOID) continue;
        Art.roundCorner(c, x, y, corner, 22, () => {
          c.globalCompositeOperation = 'destination-out';
          c.fillStyle = '#000';
          c.fillRect(x, y, T, T);
        }, Art.OUTLINE, 3);
      }
      return;
    }
    const lower = type === WATER
      ? (n) => n !== WATER && n !== VOID
      : type === SAND ? (n) => n === GRASS : (n) => n === GRASS || n === SAND;
    for (const [corner, dx, dy] of [['nw', -1, -1], ['ne', 1, -1], ['sw', -1, 1], ['se', 1, 1]]) {
      const side = world.get(tx + dx, ty);
      const end = world.get(tx, ty + dy);
      if (!lower(side) || !lower(end)) continue;
      const ux = tx + dx;
      Art.roundCorner(c, x, y, corner, type === WATER ? 24 : 18, () => {
        Art.tile(c, TILE_NAMES[side], x, y, ux + 1, ty, { tint: TINTS[world.tint[ty * W + ux]] });
      }, type === SAND ? 'rgba(150,110,50,0.45)' : Art.OUTLINE, 2.5);
    }
  }

  function paintChunk(cx, cy) {
    const surface = document.createElement('canvas');
    surface.width = surface.height = Math.ceil(CHUNK_PX * res);
    const c = surface.getContext('2d');
    c.scale(res, res);
    const water = [];
    let painted = false;
    const solid = (tx, ty) => world.get(tx, ty) !== VOID || cliffDepth(tx, ty) > 0;

    for (let j = 0; j < CHUNK; j++) {
      for (let i = 0; i < CHUNK; i++) {
        const tx = cx * CHUNK + i;
        const ty = cy * CHUNK + j;
        const x = i * T;
        const y = j * T;
        const type = world.get(tx, ty);
        if (type === VOID) {
          const depth = cliffDepth(tx, ty);
          if (!depth) continue;
          painted = true;
          const above = world.get(tx, ty - 1);
          Art.cliff(c, x, y, depth, { left: !solid(tx - 1, ty), right: !solid(tx + 1, ty), lip: LIPS[above] }, tx, ty);
          continue;
        }
        painted = true;
        const index = ty * W + tx;
        Art.tile(c, TILE_NAMES[type], x, y, tx, ty, { tint: TINTS[world.tint[index]], vertical: !!world.upright[index] });
        const around = (test) => ({
          n: test(world.get(tx, ty - 1)), s: test(world.get(tx, ty + 1)),
          w: test(world.get(tx - 1, ty)), e: test(world.get(tx + 1, ty)),
        });
        if (type === WATER) {
          water.push([tx, ty]);
          const land = around((n) => n !== WATER && n !== VOID);
          Art.shore(c, x, y, land);
          Art.edge(c, x, y, land, Art.OUTLINE, 2.5);
        } else if (type === PLANK || type === PLAZA || type === COBBLE) {
          Art.edge(c, x, y, around((n) => n === GRASS || n === SAND), 'rgba(27,22,54,0.7)', 2.5);
        } else if (type === SAND) {
          Art.edge(c, x, y, around((n) => n === GRASS), 'rgba(150,110,50,0.45)', 3);
        }
        const rim = around((n) => n === VOID);
        rim.s = false;
        Art.edge(c, x, y, rim, Art.OUTLINE, 3);
        softenCorners(c, x, y, tx, ty, type);
      }
    }
    return painted ? { surface, water } : null;
  }

  function chunkAt(cx, cy) {
    const key = cx + ',' + cy;
    let chunk = chunks.get(key);
    if (chunk !== undefined) {
      chunks.delete(key); // move to the newest end of the list
      chunks.set(key, chunk);
      return chunk;
    }
    chunk = paintChunk(cx, cy);
    chunks.set(key, chunk);
    if (chunks.size > MAX_CHUNKS) chunks.delete(chunks.keys().next().value);
    return chunk;
  }

  const MAP_SCALE = 1.4; // minimap pixels per tile

  function paintMinimap() {
    const surface = document.createElement('canvas');
    const k = MAP_SCALE * 2;
    surface.width = W * k;
    surface.height = H * k;
    const c = surface.getContext('2d');
    const grass = ['#7bcd63', '#51ba9d', '#87c08a', '#aece54', '#83d276'];
    const fills = [null, null, '#ded3f7', '#a9a2c4', '#b57a47', '#f4d995', '#47a8e6'];
    for (let ty = 0; ty < H; ty++) {
      for (let tx = 0; tx < W; tx++) {
        const type = world.get(tx, ty);
        if (type === VOID) {
          if (!cliffDepth(tx, ty)) continue;
          c.fillStyle = '#7b4a33';
        } else {
          c.fillStyle = type === GRASS ? grass[world.tint[ty * W + tx]] : fills[type];
        }
        c.fillRect(Math.floor(tx * k), Math.floor(ty * k), Math.ceil(k), Math.ceil(k));
      }
    }
    const BIG = { plazaTree: '#3f9e55', stall: '#ff9f9f', house: '#ff7a7a', barn: '#e0564a', shroomBig: '#c06cff', shroomHouse: '#ff5f9d', tree: '#3f9e55', pine: '#2c8466', palm: '#3fbf66', crystal: '#9ff0ff', crystalBig: '#e0fbff', lighthouse: '#ffffff', windmill: '#f4e2c4', swordStone: '#ffd23f', mineGate: '#5a5480' };
    for (const o of world.objects) {
      if (!BIG[o.kind]) continue;
      const r = (o.kind === 'tree' || o.kind === 'pine' || o.kind === 'palm') ? 2 : 3.6;
      Art.dot(c, (o.x / T) * k, (o.y / T) * k - r / 2, r, BIG[o.kind]);
    }
    return surface;
  }

  // Distant islands drifting in the sky: [x, y, size, seed]
  const ISLETS = [
    [-700, 900, 1.4, 3], [-420, 3500, 0.9, 8], [6350, 1300, 1.1, 5], [6200, 4100, 1.5, 11],
    [900, -520, 1.0, 7], [4500, -640, 1.3, 2], [2900, 5750, 1.2, 9], [500, 5400, 0.8, 4], [5200, 5500, 0.9, 6],
  ];

  function drawSky() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = window.innerWidth;
    const h = window.innerHeight;
    Art.sky(g, w, h, cam.x, cam.y, time);
    for (const [x, y, size, seed] of ISLETS) {
      const sx = w / 2 + (x - cam.x) * scale * 0.55;
      const sy = h / 2 + (y - cam.y) * scale * 0.55 + Math.sin(time * 0.6 + seed) * 8;
      if (sx < -150 * size || sx > w + 150 * size || sy < -120 * size || sy > h + 120 * size) continue;
      Art.islet(g, sx, sy, size * scale * 0.8, seed);
    }
  }

  function drawGround(viewW, viewH) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    const visible = [];
    for (let cy = Math.floor(cam.top / CHUNK_PX); cy * CHUNK_PX < cam.top + viewH; cy++) {
      for (let cx = Math.floor(cam.left / CHUNK_PX); cx * CHUNK_PX < cam.left + viewW; cx++) {
        if (cx < 0 || cy < 0 || cx * CHUNK >= W || cy * CHUNK >= H) continue;
        const chunk = chunkAt(cx, cy);
        if (!chunk) continue;
        // whole device pixels, so there are no seams between chunks
        const x0 = Math.floor((cx * CHUNK_PX - cam.left) * px);
        const y0 = Math.floor((cy * CHUNK_PX - cam.top) * px);
        const x1 = Math.floor(((cx + 1) * CHUNK_PX - cam.left) * px);
        const y1 = Math.floor(((cy + 1) * CHUNK_PX - cam.top) * px);
        g.drawImage(chunk.surface, x0, y0, x1 - x0, y1 - y0);
        visible.push(chunk);
      }
    }
    g.setTransform(px, 0, 0, px, -cam.left * px, -cam.top * px);
    for (const chunk of visible) {
      for (const [tx, ty] of chunk.water) Art.shimmer(g, tx * T, ty * T, tx, ty, time);
    }
  }

  const hopHeight = (p) => {
    const since = time - p.hop;
    return since >= 0 && since < 0.7 ? Math.sin((since / 0.7) * Math.PI) * 52 : 0;
  };

  function drawPlayer(p) {
    Art.character(g, p.x, p.y, {
      color: p.color, hat: p.hat, lookX: p.fx, lookY: p.fy, walk: p.walk,
      moving: p.moving, t: time, seed: p.seed, lift: hopHeight(p),
    });
  }

  // How far above the feet the name tag sits (tall hats need more room).
  const headroom = (p) => (p.hat === 'none' ? 60 : ['wizard', 'party', 'tophat'].includes(p.hat) ? 84 : 74);

  function drawActors(viewW, viewH) {
    const list = [];
    const left = cam.left - 140;
    const right = cam.left + viewW + 140;
    const top = cam.top - 40;
    const bottom = cam.top + viewH + 240;
    for (let cy = Math.floor(top / CHUNK_PX); cy <= Math.floor(bottom / CHUNK_PX); cy++) {
      for (let cx = Math.floor(left / CHUNK_PX); cx <= Math.floor(right / CHUNK_PX); cx++) {
        for (const o of world.drawBuckets.get(cx + ',' + cy) || []) {
          if (o.x > left && o.x < right && o.y > top && o.y < bottom) list.push({ y: o.y, object: o });
        }
      }
    }
    for (const gem of gems) {
      if (gem.on && gem.x > left && gem.x < right && gem.y > top && gem.y < bottom) list.push({ y: gem.y, gem });
    }
    for (const p of others.values()) list.push({ y: p.y, player: p });
    list.push({ y: me.y, player: me });
    list.sort((a, b) => a.y - b.y);

    for (const item of list) {
      if (item.player) drawPlayer(item.player);
      else if (item.gem) Art.gem(g, item.gem.x, item.gem.y, time, item.gem.phase, item.gem.color);
      else {
        const o = item.object;
        const hides = o.tall && o.y > me.y + 6 && Math.abs(o.x - me.x) < o.tall[0] && o.y - me.y < o.tall[1];
        if (hides) g.globalAlpha = 0.45;
        if (o.draw) o.draw(g, o, time, res);
        else Art.stamp(g, o.kind, o.v, o.x, o.y, res);
        if (hides) g.globalAlpha = 1;
      }
    }
  }

  const AMBIENT = {
    hollow: { color: '#b9ff8a', rise: -6, kind: 'firefly' },
    quarry: { color: '#c9f4ff', rise: -10, kind: 'glint' },
    acres: { color: '#ff9f3d', rise: 22, kind: 'leaf' },
    cove: { color: '#ffffff', rise: -4, kind: 'glint' },
    square: { color: '#ffc2e0', rise: 16, kind: 'leaf' },
    gate: { color: '#d9bcff', rise: -18, kind: 'firefly' },
    meadow: { color: '#fff4a8', rise: -5, kind: 'firefly' },
  };

  function drawAmbient(viewW, viewH) {
    const style = AMBIENT[area] || AMBIENT.meadow;
    const wrapW = viewW + 100;
    const wrapH = viewH + 100;
    const mod = (a, n) => ((a % n) + n) % n;
    for (let i = 0; i < 24; i++) {
      const bx = Art.hash(i, 1, 80) * 2200 + Math.sin(time * 0.7 + i) * 26 + time * (Art.hash(i, 3, 80) - 0.5) * 24;
      const by = Art.hash(i, 2, 80) * 1500 + time * style.rise + Math.cos(time * 0.9 + i * 2) * 14;
      const x = cam.left - 50 + mod(bx - cam.left, wrapW);
      const y = cam.top - 50 + mod(by - cam.top, wrapH);
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.4 + i * 1.3);
      if (style.kind === 'firefly') {
        Art.glow(g, x, y, 9, style.color, 0.25 + pulse * 0.5);
        Art.dot(g, x, y, 1.8, style.color);
      } else if (style.kind === 'glint') {
        if (pulse > 0.55) Art.star(g, x, y, (pulse - 0.55) * 13, style.color);
      } else {
        g.save();
        g.translate(x, y);
        g.rotate(time * 1.4 + i);
        Art.oval(g, 0, 0, 5, 2.8, style.color, 1.2);
        g.restore();
      }
    }
  }

  function drawOverlays(viewW, viewH) {
    if (marker && path) {
      const k = (marker.age * 1.6) % 1;
      g.beginPath();
      g.ellipse(marker.x, marker.y, 8 + k * 12, 4 + k * 6, 0, 0, Math.PI * 2);
      g.strokeStyle = `rgba(255,255,255,${1 - k})`;
      g.lineWidth = 3;
      g.stroke();
      Art.oval(g, marker.x, marker.y, 6, 3, '#ffffff', 2);
    }
    for (const s of sparks) {
      g.globalAlpha = 1 - s.age / s.life;
      Art.star(g, s.x, s.y, 6, s.color);
    }
    g.globalAlpha = 1;
    drawAmbient(viewW, viewH);

    const everyone = [...others.values(), me];
    for (const p of everyone) {
      Art.label(g, p.name, p.x, p.y - headroom(p) - hopHeight(p), { size: 13, fill: p === me ? '#ffe36b' : '#ffffff' });
    }
    for (const p of everyone) {
      if (!p.bubble) continue;
      if (time > p.bubble.until) p.bubble = null;
      else Art.bubble(g, p.bubble.text, p.x, p.y - headroom(p) - 11 - hopHeight(p));
    }
    if (crowSays) Art.bubble(g, crowSays.text, world.crow.x, world.crow.y - 104);

    promptBox = null;
    if (nearby && !(crowSays && nearby.action === 'scarecrow')) {
      promptBox = Art.prompt(g, nearby.x, nearby.object.y - nearby.top, nearby.text, time);
    }
    for (const f of floaters) {
      g.globalAlpha = Math.min(1, (1.3 - f.age) * 2);
      Art.label(g, f.text, f.x, f.y - f.age * 40, { size: 24, fill: f.color });
    }
    g.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ HUD */

  function drawPlayerCard() {
    const x = 14;
    const y = 14;
    g.font = `700 18px ${Art.FONT}`;
    const width = Math.max(214, g.measureText(me.name).width + 104);
    Art.box(g, x, y, width, 76, 22, '#35297a', 3.5);
    Art.shine(g, x + width - 34, y + 13, 20, 4, 0, 0.25);
    g.save();
    g.beginPath();
    g.arc(x + 40, y + 38, 29, 0, Math.PI * 2);
    g.fillStyle = '#bfe6ff';
    g.fill();
    g.clip();
    g.translate(x + 40, y + 66);
    g.scale(0.92, 0.92);
    Art.character(g, 0, 0, { color: me.color, hat: me.hat, t: time });
    g.restore();
    Art.oval(g, x + 40, y + 38, 29, 29, null, 3.5);
    Art.label(g, me.name, x + 80, y + 25, { size: 18, align: 'left' });
    const bump = 1 + coinPulse * 0.25;
    Art.coin(g, x + 92, y + 53, 11 * bump);
    Art.label(g, String(me.coins), x + 109, y + 54, { size: 20 * bump, align: 'left', fill: '#ffe25c' });

    const count = others.size + 1;
    Art.label(g, count === 1 ? 'Just you here' : `${count} blobs in the hub`, x + 12, y + 91, { size: 13, align: 'left', fill: '#d9d0ff' });
    hudBoxes.push({ x, y, w: width, h: 100 });
  }

  function drawBanner(width) {
    if (!areaBanner) return;
    const { key, age } = areaBanner;
    const info = AREAS[key];
    const opacity = Math.min(1, age / 0.45, Math.max(0, (3.4 - age) / 0.7));
    const y = (width < 700 ? 140 : 76) + Math.max(0, 0.45 - age) * 24;
    g.save();
    g.globalAlpha = opacity;
    const w = Art.textWidth(g, info.name, 34) + 70;
    g.shadowColor = info.color;
    g.shadowBlur = 28;
    Art.roundPath(g, width / 2 - w / 2, y - 31, w, 62, 30);
    g.fillStyle = 'rgba(40,26,96,0.88)';
    g.fill();
    g.shadowBlur = 0;
    Art.ink(g, null, 3.5);
    Art.roundPath(g, width / 2 - w / 2 + 6, y - 25, w - 12, 50, 24);
    g.strokeStyle = info.color;
    g.lineWidth = 2;
    g.stroke();
    Art.label(g, info.name, width / 2, y + 2, { size: 34, glowColor: info.color });
    Art.star(g, width / 2 - w / 2 + 21, y, 8, info.color);
    Art.star(g, width / 2 + w / 2 - 21, y, 8, info.color);
    g.restore();
  }

  function drawMinimap(width, height) {
    const small = width < 760 || height < 520;
    const k = small ? 0.62 : 1;
    const mw = W * MAP_SCALE * k;
    const mh = H * MAP_SCALE * k;
    const x = width - mw - 20;
    const y = height - mh - 20;
    Art.box(g, x - 7, y - 7, mw + 14, mh + 14, 16, 'rgba(43,30,100,0.92)', 3.5);
    g.drawImage(minimap, x, y, mw, mh);
    const at = (wx, wy) => [x + (wx / T) * MAP_SCALE * k, y + (wy / T) * MAP_SCALE * k];
    for (const portal of world.portals) Art.dot(g, ...at(portal.x, portal.y), 2.6, portal.color);
    for (const gem of gems) if (gem.on) Art.dot(g, ...at(gem.x, gem.y), 1.5, '#ffffff');
    for (const p of others.values()) {
      const [dx, dy] = at(p.x, p.y);
      Art.oval(g, dx, dy, 3.2, 3.2, p.color, 1.5);
    }
    const [mx, my] = at(me.x, me.y);
    Art.glow(g, mx, my, 11 + Math.sin(time * 4) * 2, '#ffffff', 0.9);
    Art.oval(g, mx, my, 4.2, 4.2, '#ffe25c', 2);
    hudBoxes.push({ x: x - 7, y: y - 7, w: mw + 14, h: mh + 14 });
    return mw + 34;
  }

  function drawControls(width, height, mapWidth) {
    const groups = width < 700
      ? [{ keys: ['Tap'], text: 'Walk' }, { keys: ['E'], text: 'Use' }]
      : [
        { keys: ['WASD', 'Arrows'], text: 'Walk' },
        { keys: ['Click'], text: 'Walk there' },
        { keys: ['E'], text: 'Use' },
        { keys: ['Enter'], text: 'Chat' },
        { keys: ['M'], text: Music.isMuted() ? 'Music off' : 'Music' },
        { keys: ['N'], text: SFX.isMuted() ? 'Sound off' : 'Sound' },
      ];
    let total = 14;
    for (const group of groups) {
      group.widths = group.keys.map((key) => Math.max(26, Art.textWidth(g, key, 13) + 14));
      group.textWidth = Art.textWidth(g, group.text, 14, 600);
      total += group.widths.reduce((sum, w) => sum + w + 4, 0) + group.textWidth + 22;
    }
    const room = width - mapWidth - 24;
    const k = Math.min(1, room / total);
    const left = 12 + Math.max(0, Math.min((width - total) / 2 - 12, room - total * k));
    g.save();
    g.translate(left, height - 14);
    g.scale(k, k);
    Art.box(g, 0, -42, total, 42, 21, 'rgba(43,30,100,0.92)', 3.5);
    let x = 14;
    for (const group of groups) {
      group.keys.forEach((key, i) => {
        Art.keycap(g, x + group.widths[i] / 2, -21, key, group.widths[i], 26, 13);
        x += group.widths[i] + 4;
      });
      g.font = `600 14px ${Art.FONT}`;
      g.fillStyle = '#ffffff';
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText(group.text, x + 3, -20);
      x += group.textWidth + 22;
    }
    g.restore();
    hudBoxes.push({ x: left, y: height - 14 - 42 * k, w: total * k, h: 42 * k });
  }

  function drawToast(width, height) {
    if (!toast) return;
    const opacity = Math.min(1, toast.age / 0.2, (toast.life - toast.age) / 0.5);
    g.save();
    g.globalAlpha = Math.max(0, opacity);
    g.font = `600 17px ${Art.FONT}`;
    const lines = [];
    let line = '';
    for (const word of toast.text.split(' ')) {
      const next = line ? line + ' ' + word : word;
      if (line && g.measureText(next).width > Math.min(520, width - 60)) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
    const w = Math.max(...lines.map((l) => g.measureText(l).width)) + 36;
    const h = lines.length * 22 + 18;
    const y = height - 126 - h;
    Art.box(g, width / 2 - w / 2, y, w, h, 18, '#ffffff', 3.5);
    g.fillStyle = Art.OUTLINE;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    lines.forEach((l, i) => g.fillText(l, width / 2, y + 20 + i * 22));
    g.restore();
  }

  function drawHud() {
    g.setTransform(dpr * ui, 0, 0, dpr * ui, 0, 0);
    const width = window.innerWidth / ui;
    const height = window.innerHeight / ui;
    hudBoxes = [];
    drawPlayerCard();
    const mapWidth = drawMinimap(width, height);
    drawControls(width, height, mapWidth);
    drawBanner(width);
    drawToast(width, height);
  }

  function render() {
    const viewW = canvas.width / px;
    const viewH = canvas.height / px;
    const jolt = shake > 0 ? Math.sin(time * 70) * shake * 14 : 0;
    cam.left = Math.round((cam.x - viewW / 2 + jolt) * px) / px;
    cam.top = Math.round((cam.y - viewH / 2) * px) / px;
    drawSky();
    drawGround(viewW, viewH);
    Art.runeCircle(g, 70.5 * T, 25 * T, 112, time);
    drawActors(viewW, viewH);
    drawOverlays(viewW, viewH);
    drawHud();
    if (panelPaint) panelPaint();
  }

  function frame(now) {
    const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    time += dt;
    if (world && me) {
      update(dt);
      render();
    } else {
      drawSky();
    }
    requestAnimationFrame(frame);
  }

  async function boot() {
    resize();
    requestAnimationFrame((now) => {
      lastFrame = now;
      frame(now);
    });
    let user;
    try {
      user = (await (await fetch('/api/me')).json()).user;
    } catch {
      showOverlay('No server', 'Could not reach the Excalibur server.', 'Try again', () => location.reload());
      return;
    }
    if (!user) {
      location.href = '/';
      return;
    }
    // give the rounded font a moment before drawing text with it
    if (document.fonts) {
      await Promise.race([
        Promise.all([document.fonts.load('700 20px Fredoka'), document.fonts.load('600 14px Fredoka')]).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 2000)),
      ]);
    }
    connect();
  }

  boot();
})();
