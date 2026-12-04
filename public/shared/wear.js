/*
 * Everything you can wear, drawn as layers on top of the character. The
 * character itself (Art.character) is not changed: it only calls these at
 * fixed points, and does nothing extra for someone wearing nothing.
 *
 * Layer order: back item, feet, shoes, body, bottoms, top, face, face item,
 * hair, hat. Coordinates here are relative to (x, top of the body).
 */
window.Wear = (() => {
  'use strict';

  const { OUTLINE, box, oval, dot, poly, line, ink, shade, star, glow, roundPath } = Art;
  const TAU = Math.PI * 2;

  /* ------------------------------------------------------- community items */

  // Where a 24 x 24 design lands for each slot, relative to (x, body top).
  const TEMPLATE = {
    hat: { x: -20, y: -28, w: 40, h: 40 },
    face: { x: -20, y: -2, w: 40, h: 40 },
    top: { x: -20, y: 0, w: 40, h: 40 },
    back: { x: -32, y: -14, w: 64, h: 64 },
    pet: { x: -14, y: -28, w: 28, h: 28 },
  };
  const SIZE = 24;
  const defs = new Map();       // community id -> { slot, palette, layers }
  const sprites = new Map();    // community id -> canvas
  const wanted = new Set();
  const listeners = new Set();
  let asking = null;

  function define(item) {
    defs.set(item.id, item);
    sprites.delete(item.id);
  }
  // Ask the server about designs we have been told to draw but have not seen.
  function need(id) {
    if (defs.has(id) || wanted.has(id)) return;
    wanted.add(id);
    if (asking) return;
    asking = setTimeout(async () => {
      asking = null;
      const ids = [...wanted].filter((i) => !defs.has(i)).slice(0, 60);
      if (!ids.length) return;
      try {
        const reply = await fetch('/api/community/defs?ids=' + ids.map(encodeURIComponent).join(','));
        const data = await reply.json();
        for (const item of data.items || []) define(item);
        listeners.forEach((fn) => fn());
      } catch { for (const id2 of ids) wanted.delete(id2); }
    }, 60);
  }
  const onDefs = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

  function pixels(c, design, x, y, w, h) {
    const px = w / SIZE;
    const py = h / SIZE;
    for (const layer of design.layers) {
      for (let i = 0; i < layer.length; i++) {
        const ch = layer[i];
        if (ch === '.') continue;
        c.fillStyle = design.palette[parseInt(ch, 16)] || '#000000';
        c.fillRect(x + (i % SIZE) * px, y + Math.floor(i / SIZE) * py, px + 0.25, py + 0.25);
      }
    }
  }
  function custom(c, id, x, y, w, h) {
    const design = defs.get(id);
    if (!design) { need(id); return; }
    let sprite = sprites.get(id);
    if (!sprite) {
      sprite = document.createElement('canvas');
      sprite.width = sprite.height = SIZE * 6;
      pixels(sprite.getContext('2d'), design, 0, 0, SIZE * 6, SIZE * 6);
      sprites.set(id, sprite);
    }
    c.drawImage(sprite, x, y, w, h);
  }
  const isCustom = (id) => typeof id === 'string' && id.startsWith('c:');

  // The item behind an id in a slot, or null for nothing / unknown.
  const item = (slot, id) => (!id || id === 'none' || isCustom(id) ? null : Items.get(slot, id));

  function path(c, fn, fill, lw = 2.2, stroke = OUTLINE) {
    c.beginPath();
    fn();
    ink(c, fill, lw, stroke);
  }

  /* ----------------------------------------------------------------- hats */

  const BASE_HATS = ['cap', 'party', 'flower', 'beanie', 'headphones', 'viking', 'tophat', 'crown'];
  const HATS = {
    snapback(c, c1, c2, f) {
      const s = f < -0.2 ? -1 : 1;
      oval(c, s * 13, 3, 13, 4.2, shade(c1, -0.25));
      path(c, () => { c.arc(0, 4, 15.5, Math.PI, 0); c.closePath(); }, c1, 3);
      oval(c, 0, -11.5, 3, 2.4, c2, 1.8);
      box(c, -5, -6, 10, 6, 2, c2, 1.6);
    },
    knit(c, c1, c2) {
      path(c, () => { c.moveTo(-17, 4); c.bezierCurveTo(-18, -22, 18, -22, 17, 4); c.closePath(); }, c1, 3);
      box(c, -18, -1, 36, 8, 4, c2, 2.5);
      for (let i = -12; i <= 12; i += 6) line(c, [i, 0, i, 5], shade(c2, -0.3), 1.6);
    },
    bucket(c, c1, c2) {
      poly(c, [-13, 1, -10, -14, 10, -14, 13, 1], c1);
      poly(c, [-21, 7, -13, -2, 13, -2, 21, 7], c2);
      line(c, [-11, -6, 11, -6], shade(c1, 0.25), 2);
    },
    fedora(c, c1, c2) {
      oval(c, 0, 2, 22, 5.5, c1);
      path(c, () => { c.moveTo(-12, 2); c.lineTo(-10, -13); c.quadraticCurveTo(-4, -17, 0, -12); c.quadraticCurveTo(4, -17, 10, -13); c.lineTo(12, 2); c.closePath(); }, c1);
      c.fillStyle = c2;
      c.fillRect(-11, -4, 22, 4);
    },
    cowboy(c, c1, c2) {
      path(c, () => { c.moveTo(-27, -3); c.quadraticCurveTo(-18, 9, 0, 6); c.quadraticCurveTo(18, 9, 27, -3); c.quadraticCurveTo(14, 1, 0, 0); c.quadraticCurveTo(-14, 1, -27, -3); c.closePath(); }, c1);
      path(c, () => { c.moveTo(-12, 1); c.quadraticCurveTo(-13, -18, -4, -15); c.quadraticCurveTo(0, -11, 4, -15); c.quadraticCurveTo(13, -18, 12, 1); c.closePath(); }, c1);
      line(c, [-11, -2, 11, -2], c2, 3);
    },
    hardhat(c, c1, c2) {
      path(c, () => { c.arc(0, 3, 16, Math.PI, 0); c.closePath(); }, c1, 3);
      box(c, -19, 1, 38, 5, 2, c1, 2.5);
      box(c, -3.5, -14, 7, 16, 3, c2, 2);
    },
    helmet(c, c1, c2) {
      path(c, () => { c.arc(0, 11, 22, Math.PI * 0.95, Math.PI * 0.05); c.quadraticCurveTo(12, 3, 0, 4); c.quadraticCurveTo(-12, 3, -21.7, 7.6); c.closePath(); }, c1, 3);
      path(c, () => { c.moveTo(-3, -11); c.lineTo(3, -11); c.lineTo(5, 4); c.lineTo(-5, 4); c.closePath(); }, c2, 1.8);
      line(c, [-14, -3, -9, -7], 'rgba(255,255,255,0.7)', 2.5);
    },
    horns(c, c1) {
      for (const s of [-1, 1]) {
        path(c, () => { c.moveTo(s * 7, 3); c.quadraticCurveTo(s * 20, 0, s * 17, -15); c.quadraticCurveTo(s * 13, -6, s * 4, -3); c.closePath(); }, c1);
      }
    },
    halo(c, c1) {
      glow(c, 0, -15, 20, c1, 0.5);
      c.beginPath(); c.ellipse(0, -15, 14, 4.5, 0, 0, TAU);
      c.strokeStyle = OUTLINE; c.lineWidth = 7; c.stroke();
      c.strokeStyle = c1; c.lineWidth = 3; c.stroke();
    },
    pirate(c, c1, c2) {
      path(c, () => { c.moveTo(-22, 2); c.quadraticCurveTo(-20, -8, -12, -8); c.quadraticCurveTo(0, -24, 12, -8); c.quadraticCurveTo(20, -8, 22, 2); c.quadraticCurveTo(0, 8, -22, 2); c.closePath(); }, c1, 3);
      dot(c, 0, -7, 3.6, c2);
      line(c, [-6, -3, 6, 2], c2, 2); line(c, [6, -3, -6, 2], c2, 2);
      dot(c, -1.4, -7.5, 0.9, c1); dot(c, 1.4, -7.5, 0.9, c1);
    },
    wizard(c, c1, c2) {
      oval(c, 0, 3, 21, 5, shade(c1, -0.2));
      path(c, () => { c.moveTo(-13, 2); c.quadraticCurveTo(-4, -14, 2, -29); c.quadraticCurveTo(6, -26, 12, -28); c.quadraticCurveTo(6, -18, 13, 2); c.closePath(); }, c1);
      star(c, -2, -7, 3.6, c2, 5, 0.5);
      star(c, 4, -17, 2.4, c2, 5, 0.5);
    },
    flamecrown(c, c1, c2, f, t) {
      const flick = Math.sin(t * 11) * 2;
      glow(c, 0, -8, 24, c1, 0.5);
      path(c, () => { c.moveTo(-13, 3); c.quadraticCurveTo(-20, -8, -13, -15 - flick); c.quadraticCurveTo(-10, -8, -6, -8); c.quadraticCurveTo(-7, -17, 0, -23 + flick); c.quadraticCurveTo(7, -17, 6, -8); c.quadraticCurveTo(10, -8, 13, -15 + flick); c.quadraticCurveTo(20, -8, 13, 3); c.closePath(); }, c1);
      path(c, () => { c.moveTo(-7, 2); c.quadraticCurveTo(-6, -6, 0, -12 + flick); c.quadraticCurveTo(6, -6, 7, 2); c.closePath(); }, c2, 0);
      box(c, -13, 0, 26, 6, 3, '#ffcc33', 2);
    },
  };

  // Drop-in for Art.hat: (x, y) is the same anchor the base hats use.
  function hat(c, x, y, id, facing = 0, t = 0) {
    if (!id || id === 'none') return;
    if (isCustom(id)) {
      const T = TEMPLATE.hat;
      custom(c, id.slice(2), x + T.x, y - 3 + T.y, T.w, T.h);
      return;
    }
    if (BASE_HATS.includes(id)) { Art.hat(c, x, y, id, facing); return; }
    const it = item('hat', id);
    if (!it || !HATS[it.style]) return;
    c.save();
    c.translate(x, y);
    HATS[it.style](c, it.c1, it.c2, facing, t);
    c.restore();
  }

  /* ----------------------------------------------------------------- hair */

  function crownOfHair(c, color) {
    path(c, () => {
      c.moveTo(-19.5, 13);
      c.bezierCurveTo(-22, -7, 22, -7, 19.5, 13);
      c.quadraticCurveTo(13, 3, 4, 7);
      c.quadraticCurveTo(-3, 2, -10, 7);
      c.quadraticCurveTo(-16, 5, -19.5, 13);
    }, color);
  }
  const HAIR = {
    spikes(c, col) {
      poly(c, [-19, 12, -21, -1, -13, 1, -13, -9, -5, -3, 0, -13, 6, -3, 14, -9, 13, 1, 21, -1, 19, 12, 10, 5, 0, 7, -10, 5], col, 2.2);
    },
    mohawk(c, col) {
      path(c, () => { c.moveTo(-5, 6); c.quadraticCurveTo(-9, -14, 0, -17); c.quadraticCurveTo(10, -16, 6, 6); c.closePath(); }, col);
      line(c, [-1, -11, -2, 1], shade(col, 0.4), 1.8);
    },
    curls(c, col) {
      for (const [x, y, r] of [[-16, 8, 6], [-14, 0, 6.5], [-7, -4, 7], [1, -5, 7.5], [9, -3, 7], [15, 2, 6], [17, 9, 5]]) oval(c, x, y, r, r, col, 2);
      for (const [x, y] of [[-10, 0], [-1, -2], [8, 0]]) oval(c, x, y, 5, 4, col, 0);
    },
    sweep(c, col) {
      path(c, () => { c.moveTo(-19.5, 14); c.bezierCurveTo(-23, -10, 14, -12, 20, 4); c.quadraticCurveTo(22, 9, 19, 12); c.quadraticCurveTo(16, 3, 8, 4); c.quadraticCurveTo(-6, 13, -19.5, 14); c.closePath(); }, col);
      line(c, [-10, 1, 6, -3], shade(col, 0.35), 2);
    },
    long(c, col) {
      for (const s of [-1, 1]) path(c, () => { c.moveTo(s * 18, 2); c.quadraticCurveTo(s * 26, 16, s * 22, 32); c.quadraticCurveTo(s * 18, 30, s * 17.5, 24); c.quadraticCurveTo(s * 20, 14, s * 15, 6); c.closePath(); }, col);
      crownOfHair(c, col);
    },
    bun(c, col) {
      oval(c, 0, -9, 7.5, 7, col);
      crownOfHair(c, col);
      line(c, [-4, -4, 4, -4], '#c8323c', 2.4);
    },
    pony(c, col, c2, f, t) {
      const sway = Math.sin(t * 4) * 2;
      path(c, () => { c.moveTo(12, -2); c.quadraticCurveTo(31 + sway, -4, 26 + sway, 20); c.quadraticCurveTo(21, 10, 15, 8); c.closePath(); }, col);
      crownOfHair(c, col);
      dot(c, 14, 0, 2.4, '#f2b84b');
    },
    afro(c, col) {
      for (const [x, y, r] of [[-17, 4, 9], [-12, -6, 10], [0, -10, 11], [12, -6, 10], [17, 4, 9]]) oval(c, x, y, r, r, col, 2.2);
      for (const [x, y, r] of [[-12, -1, 9], [0, -4, 10], [12, -1, 9]]) oval(c, x, y, r, r - 1, col, 0);
    },
    flamehair(c, col, c2, f, t) {
      const k = Math.sin(t * 10) * 2;
      glow(c, 0, -4, 24, col, 0.4);
      path(c, () => { c.moveTo(-19, 12); c.quadraticCurveTo(-26, -2, -17, -10 - k); c.quadraticCurveTo(-15, -1, -9, -3); c.quadraticCurveTo(-10, -15, 1, -20 + k); c.quadraticCurveTo(2, -9, 8, -6); c.quadraticCurveTo(12, -14, 20, -12 - k); c.quadraticCurveTo(17, -4, 19, 12); c.quadraticCurveTo(8, 3, 0, 7); c.quadraticCurveTo(-9, 3, -19, 12); }, col);
      path(c, () => { c.moveTo(-8, 5); c.quadraticCurveTo(-3, -9, 1, -11 + k); c.quadraticCurveTo(4, -3, 9, 4); c.closePath(); }, c2, 0);
    },
  };
  function hair(c, x, top, id, facing, t) {
    const it = item('hair', id);
    if (!it || !HAIR[it.style]) return;
    c.save();
    c.translate(x, top);
    HAIR[it.style](c, it.c1, it.c2, facing, t);
    c.restore();
  }

  /* ----------------------------------------------------------------- face */

  const lens = (c, x, w, h, fill, rim = OUTLINE) => {
    roundPath(c, x - w / 2, -h / 2, w, h, 3.5);
    ink(c, fill, 2, rim);
  };
  // Drawn around the middle point between the eyes; the eyes are at x = -7.4 and 7.4.
  const FACES = {
    shades(c, c1, c2) {
      line(c, [-18, -2, 18, -2], c2 || c1, 2.4);
      for (const s of [-1, 1]) { lens(c, s * 7.6, 13.5, 10, c1, c2 || OUTLINE); line(c, [s * 7.6 - 4, -2.5, s * 7.6 - 1, -2.5], 'rgba(255,255,255,0.65)', 1.6); }
    },
    aviators(c, c1, c2) {
      line(c, [-3, -3, 3, -3], c2, 2);
      for (const s of [-1, 1]) path(c, () => { c.moveTo(s * 1.5, -5); c.lineTo(s * 15, -4); c.quadraticCurveTo(s * 15, 7, s * 8, 7); c.quadraticCurveTo(s * 2, 6, s * 1.5, -5); c.closePath(); }, c1, 1.8, c2);
    },
    round(c, c1) {
      for (const s of [-1, 1]) { c.beginPath(); c.arc(s * 7.6, 0, 7.8, 0, TAU); c.strokeStyle = c1; c.lineWidth = 1.8; c.stroke(); }
      line(c, [-1, -1, 1, -1], c1, 1.8);
    },
    visor(c, c1) {
      glow(c, 0, 0, 24, c1, 0.35);
      roundPath(c, -19, -6, 38, 11, 5);
      ink(c, c1, 2.2);
      line(c, [-14, -2.5, -4, -2.5], 'rgba(255,255,255,0.8)', 2);
    },
    eyepatch(c, c1) {
      line(c, [-18, -9, 17, 1], c1, 2);
      oval(c, -7.4, 0, 7, 8, c1, 2);
    },
    monocle(c, c1) {
      c.beginPath(); c.arc(7.4, 0, 8.4, 0, TAU); c.strokeStyle = c1; c.lineWidth = 2.4; c.stroke();
      line(c, [14, 5, 17, 12, 14, 18], c1, 1.3);
    },
    bandana(c, c1) {
      path(c, () => { c.moveTo(-18, 6); c.quadraticCurveTo(0, 3, 18, 6); c.quadraticCurveTo(10, 17, 0, 20); c.quadraticCurveTo(-10, 17, -18, 6); c.closePath(); }, c1);
      for (const [x, y] of [[-7, 9], [0, 13], [7, 9]]) dot(c, x, y, 1.1, 'rgba(255,255,255,0.7)');
    },
    stache(c, c1) {
      path(c, () => { c.moveTo(0, 8); c.quadraticCurveTo(5, 4.5, 11, 9); c.quadraticCurveTo(5, 10.5, 0, 9.5); c.quadraticCurveTo(-5, 10.5, -11, 9); c.quadraticCurveTo(-5, 4.5, 0, 8); }, c1, 1.4);
    },
    stubble(c, c1) {
      c.globalAlpha *= 0.55;
      for (let i = 0; i < 22; i++) dot(c, -11 + (i % 11) * 2.2 + (i > 10 ? 1 : 0), 13 + (i > 10 ? 2.6 : 0) + (i % 3) * 0.5, 0.8, c1);
    },
    warpaint(c, c1) {
      for (const s of [-1, 1]) { line(c, [s * 10, 8, s * 16, 6], c1, 2.4); line(c, [s * 10, 12, s * 16, 10], c1, 2.4); }
    },
    starshades(c, c1) {
      line(c, [-4, -1, 4, -1], OUTLINE, 2.4);
      for (const s of [-1, 1]) { star(c, s * 8, 0, 10.5, OUTLINE, 5, 0.55); star(c, s * 8, 0, 8, c1, 5, 0.55); }
    },
    threed(c) {
      box(c, -17, -7, 34, 12, 3, '#f4f6ff', 2);
      box(c, -14, -5, 11, 8, 2, '#ff3d52', 0);
      box(c, 3, -5, 11, 8, 2, '#31c8ff', 0);
    },
    cyber(c, c1) {
      path(c, () => { c.moveTo(1, -9); c.lineTo(17, -7); c.lineTo(18, 6); c.lineTo(10, 10); c.lineTo(2, 6); c.closePath(); }, '#8a93a8', 2);
      glow(c, 8.5, -0.5, 11, c1, 0.7);
      oval(c, 8.5, -0.5, 4.5, 4.5, c1, 1.8);
      dot(c, 7.4, -1.8, 1.3, '#ffffff');
    },
  };
  // (ex, ey) is the middle point between the eyes.
  function face(c, ex, ey, x, top, id) {
    if (isCustom(id)) {
      const T = TEMPLATE.face;
      custom(c, id.slice(2), x + T.x + (ex - x), top + T.y + (ey - top - 18.4), T.w, T.h);
      return;
    }
    const it = item('face', id);
    if (!it || !FACES[it.style]) return;
    c.save();
    c.translate(ex, ey);
    FACES[it.style](c, it.c1, it.c2);
    c.restore();
  }

  /* ------------------------------------------------------ tops and bottoms */

  // The top edge of a shirt: higher at the shoulders, dipping under the chin.
  function collar(c, y = 30, dip = 4) {
    c.beginPath();
    c.moveTo(-21, y);
    c.quadraticCurveTo(-11, y, -8, y + 1);
    c.quadraticCurveTo(0, y + dip * 2, 8, y + 1);
    c.quadraticCurveTo(11, y, 21, y);
    c.lineTo(21, 44);
    c.lineTo(-21, 44);
    c.closePath();
  }
  const shirt = (c, fill, y, dip) => { collar(c, y, dip); ink(c, fill, 2); };
  const TOPS = {
    tee(c, a) { shirt(c, a); },
    hoodie(c, a, b) {
      shirt(c, a, 29.5);
      line(c, [-10, 30.5, -4, 34, 0, 34.5, 4, 34, 10, 30.5], b, 2.6);
      line(c, [-2.5, 34, -3, 39], '#e8e8e8', 1.3);
      line(c, [2.5, 34, 3, 39], '#e8e8e8', 1.3);
    },
    logotee(c, a, b) { shirt(c, a); star(c, 0, 36.5, 3.6, b, 5, 0.5); },
    jersey(c, a, b) {
      shirt(c, a);
      for (const s of [-1, 1]) { c.fillStyle = b; c.fillRect(s * 14 - 1.5, 29, 3, 12); }
      line(c, [-2.5, 35, 2.5, 35, -1, 40], b, 1.8);
    },
    jacket(c, a, b) {
      shirt(c, a, 29.5);
      poly(c, [-6, 31, 6, 31, 1.5, 44, -1.5, 44], b, 1.4);
      line(c, [-8, 30, -3, 36], shade(a, 0.3), 2);
      line(c, [8, 30, 3, 36], shade(a, 0.3), 2);
    },
    varsity(c, a, b) {
      shirt(c, a);
      c.fillStyle = b;
      c.fillRect(-21, 28.5, 8, 16);
      c.fillRect(13, 28.5, 8, 16);
      line(c, [2, 35, -3, 35, -3, 40, 2, 40], b, 1.6);
      line(c, [-3, 37.5, 1, 37.5], b, 1.6);
    },
    suit(c, a, b) {
      shirt(c, a, 29.5);
      poly(c, [-8, 29, 8, 29, 0, 40], '#f4f6ff', 1.2);
      poly(c, [-2.4, 32, 2.4, 32, 1.4, 34, 2.4, 40, 0, 43, -2.4, 40, -1.4, 34], b, 1);
      if (a === b) { poly(c, [-6, 32, 0, 34.5, -6, 37], '#101116', 1); poly(c, [6, 32, 0, 34.5, 6, 37], '#101116', 1); }
    },
    vest(c, a, b) {
      shirt(c, '#eef0f4', 30);
      poly(c, [-21, 29, -7, 30, 0, 38, 7, 30, 21, 29, 21, 44, -21, 44], a, 1.6);
      dot(c, 0, 40.5, 1.3, b);
      dot(c, -4, 34, 1, b);
    },
    flannel(c, a, b) {
      shirt(c, a);
      c.globalAlpha *= 0.75;
      for (let x = -18; x <= 18; x += 7) line(c, [x, 30, x, 42], b, 2);
      for (const y of [34, 38.5]) line(c, [-21, y, 21, y], b, 1.6);
    },
    track(c, a, b) {
      shirt(c, a, 29.5);
      line(c, [0, 33, 0, 42], b, 1.6);
      for (const s of [-1, 1]) { line(c, [s * 13, 28, s * 15, 42], b, 1.6); line(c, [s * 16.5, 28, s * 18.5, 42], b, 1.6); }
    },
    armor(c, a, b) {
      shirt(c, a, 29.5);
      line(c, [-8, 29, 0, 35, 8, 29], b, 2.2);
      line(c, [0, 35, 0, 42], shade(a, -0.35), 1.6);
      for (const s of [-1, 1]) { dot(c, s * 14, 33, 2, b); line(c, [s * 5, 40, s * 18, 38], shade(a, -0.35), 1.4); }
    },
    hivis(c, a, b) {
      shirt(c, a);
      c.fillStyle = b;
      c.fillRect(-21, 35, 42, 3);
      for (const s of [-1, 1]) c.fillRect(s * 10 - 1.5, 29, 3, 12);
    },
  };

  // The bottom edge of the body. y is where the waist sits.
  function waist(c, y, fill) {
    c.beginPath();
    c.rect(-21, y, 42, 46 - y);
    ink(c, fill, 2);
  }
  const BOTTOMS = {
    pants(c, a) { waist(c, 32.5, a); line(c, [-21, 34.8, 21, 34.8], shade(a, -0.35), 1.4); line(c, [0, 35, 0, 42], shade(a, -0.35), 1.5); },
    cargo(c, a, b) { waist(c, 32.5, a); for (const s of [-1, 1]) box(c, s * 13 - 4, 34, 8, 5.5, 1.5, b, 1.2); },
    shorts(c, a, b) { waist(c, 33, a); line(c, [-14, 34, -16, 41], b, 2); line(c, [14, 34, 16, 41], b, 2); line(c, [-5, 35, 5, 35], b, 1.2); },
    camo(c, a, b) { waist(c, 32.5, a); for (const [x, y] of [[-13, 35], [-3, 39], [6, 35.5], [14, 38.5]]) oval(c, x, y, 4.5, 2.6, b, 0); },
    joggers(c, a, b) { waist(c, 32.5, a); for (const s of [-1, 1]) line(c, [s * 15, 33.5, s * 15, 42], b, 2.2); },
    plaid(c, a, b) { waist(c, 32.5, a); for (let x = -17; x <= 17; x += 6) line(c, [x, 33, x, 42], b, 1.4); line(c, [-21, 36.5, 21, 36.5], b, 1.4); },
    greaves(c, a, b) { waist(c, 32.5, a); line(c, [-21, 33.4, 21, 33.4], b, 2.4); for (const s of [-1, 1]) poly(c, [s * 10, 34.5, s * 15, 37, s * 10, 42, s * 5, 37], shade(a, 0.2), 1.2); },
  };

  // Clothes are clipped to the body and the body outline is redrawn over them.
  function clothes(c, x, top, wear) {
    const bottom = item('bottom', wear.bottom);
    const upper = isCustom(wear.top) ? wear.top : item('top', wear.top);
    if (!bottom && !upper) return;
    c.save();
    c.translate(x, top);
    c.save();
    roundPath(c, -19, 0, 38, 40, 14);
    c.clip();
    if (typeof upper === 'string') {
      const T = TEMPLATE.top;
      custom(c, upper.slice(2), T.x, T.y, T.w, T.h);
    } else if (upper && TOPS[upper.style]) {
      TOPS[upper.style](c, upper.c1, upper.c2);
    }
    if (bottom && BOTTOMS[bottom.style]) {
      BOTTOMS[bottom.style](c, bottom.c1, bottom.c2);
    }
    c.restore();
    roundPath(c, -19, 0, 38, 40, 14);
    ink(c, null, 3);
    c.restore();
  }

  /* ---------------------------------------------------------------- shoes */

  // Drawn over one foot, whose middle is (0, 0) and which is 15 x 11.
  const SHOES = {
    sneaker(c, a, b) { oval(c, 0, 0, 8, 5.6, a, 2.6); line(c, [-5.5, 2.6, 5.5, 2.6], '#ffffff', 1.8); line(c, [-3, -1, 3, -1.5], b, 1.8); },
    boot(c, a, b) { box(c, -7.5, -7, 15, 12.5, 5, a, 2.6); line(c, [-6, 3, 6, 3], b, 2.6); line(c, [-2.5, -3.5, 2.5, -3.5], b, 1.4); },
    hightop(c, a, b) { box(c, -7.5, -7.5, 15, 13, 5.5, a, 2.6); line(c, [-5.5, 2.8, 5.5, 2.8], b, 2); line(c, [-4, -4, 4, -4], b, 1.6); line(c, [-4, -1, 4, -1], b, 1.6); },
    slides(c, a, b) { oval(c, 0, -0.5, 6.5, 4.5, b, 2.2); box(c, -8, 1, 16, 4.5, 2.2, a, 2); box(c, -6, -3, 12, 3.5, 1.6, a, 1.4); },
    skate(c, a, b) { box(c, -7.5, -6.5, 15, 10, 4.5, a, 2.4); line(c, [-6, 4.5, 6, 4.5], b, 2); dot(c, -4.5, 6.5, 2.6, OUTLINE); dot(c, 4.5, 6.5, 2.6, OUTLINE); dot(c, -4.5, 6.5, 1.1, b); dot(c, 4.5, 6.5, 1.1, b); },
  };
  function shoe(c, x, y, id) {
    const it = item('shoes', id);
    if (!it || !SHOES[it.style]) return;
    c.save();
    c.translate(x, y);
    SHOES[it.style](c, it.c1, it.c2);
    c.restore();
  }

  /* ----------------------------------------------------------------- back */

  const BACKS = {
    pack(c, a, b) {
      box(c, -25, 10, 50, 27, 9, a);
      box(c, -25, 24, 9, 11, 3, b, 2); box(c, 16, 24, 9, 11, 3, b, 2);
      box(c, -12, 5, 24, 9, 4, b, 2);
    },
    cape(c, a, b, t, moving) {
      const w = Math.sin(t * (moving ? 9 : 2.4)) * (moving ? 3.5 : 1.2);
      path(c, () => { c.moveTo(-17, 8); c.quadraticCurveTo(-29, 26 + w, -28 - w, 44); c.quadraticCurveTo(-14, 39 + w, 0, 44); c.quadraticCurveTo(14, 39 - w, 28 - w, 44); c.quadraticCurveTo(29, 26 - w, 17, 8); c.closePath(); }, a, 3);
      if (b) line(c, [-27 - w, 41, -14, 37 + w, 0, 41, 14, 37 - w, 27 - w, 41], b, 2.4);
    },
    wings(c, a, b, t, moving) {
      const flap = Math.sin(t * (moving ? 10 : 2.2)) * (moving ? 0.18 : 0.07);
      for (const s of [-1, 1]) {
        c.save(); c.translate(s * 14, 18); c.scale(s, 1); c.rotate(-flap);
        path(c, () => { c.moveTo(0, -2); c.quadraticCurveTo(18, -24, 32, -16); c.quadraticCurveTo(28, -10, 31, -5); c.quadraticCurveTo(24, -2, 25, 4); c.quadraticCurveTo(18, 5, 18, 11); c.quadraticCurveTo(8, 10, 0, 6); c.closePath(); }, a, 2.6);
        line(c, [6, 0, 24, -11], shade(a, -0.18), 1.4); line(c, [6, 3, 20, 0], shade(a, -0.18), 1.4);
        c.restore();
      }
    },
    batwings(c, a, b, t, moving) {
      const flap = Math.sin(t * (moving ? 11 : 2.2)) * (moving ? 0.2 : 0.07);
      for (const s of [-1, 1]) {
        c.save(); c.translate(s * 14, 17); c.scale(s, 1); c.rotate(-flap);
        path(c, () => { c.moveTo(0, -1); c.quadraticCurveTo(14, -22, 33, -18); c.lineTo(28, -2); c.quadraticCurveTo(23, -8, 20, 4); c.quadraticCurveTo(14, -2, 10, 10); c.quadraticCurveTo(5, 5, 0, 8); c.closePath(); }, a, 2.6);
        line(c, [1, 0, 32, -17], shade(a, 0.35), 1.6); line(c, [13, -9, 20, 3], shade(a, 0.35), 1.2);
        c.restore();
      }
    },
    jetpack(c, a, b, t, moving) {
      for (const s of [-1, 1]) {
        if (moving) { const k = 7 + Math.sin(t * 30 + s) * 3; glow(c, s * 22, 38 + k / 2, 12, b, 0.7); poly(c, [s * 22 - 4, 34, s * 22, 36 + k + 5, s * 22 + 4, 34], b, 1.4); }
        box(c, s * 22 - 6, 8, 12, 27, 6, a);
        box(c, s * 22 - 5, 31, 10, 5, 2, shade(a, -0.4), 1.6);
        line(c, [s * 22 - 2, 13, s * 22 - 2, 22], 'rgba(255,255,255,0.7)', 2);
      }
    },
    katana(c, a) {
      line(c, [-24, 40, 21, -3], OUTLINE, 7); line(c, [-24, 40, 21, -3], '#2a2d36', 3.5);
      line(c, [19, -1, 30, -12], OUTLINE, 8); line(c, [19, -1, 30, -12], a, 4);
      line(c, [15, -5, 23, 3], OUTLINE, 5); line(c, [15, -5, 23, 3], '#f2b84b', 2);
    },
    guitar(c, a) {
      line(c, [10, 22, 29, -9], OUTLINE, 8); line(c, [10, 22, 29, -9], '#5a3a24', 4);
      box(c, 26, -16, 9, 9, 2, '#2b2118', 2);
      oval(c, -13, 31, 14, 12, a); oval(c, -1, 23, 10, 9, a, 0); oval(c, -11, 29, 3.5, 3.5, OUTLINE, 0);
    },
    shield(c, a, b) {
      oval(c, 0, 21, 27, 25, a);
      c.beginPath(); c.ellipse(0, 21, 22, 20, 0, 0, TAU); c.strokeStyle = b; c.lineWidth = 3; c.stroke();
    },
    duffel(c, a) {
      box(c, -29, 20, 58, 19, 9, a);
      for (const s of [-1, 1]) line(c, [s * 18, 21, s * 18, 38], shade(a, 0.3), 2.4);
      poly(c, [24, 22, 29, 15, 31, 24], '#6fae6a', 1.4);
    },
  };
  function back(c, x, top, id, t, moving) {
    if (isCustom(id)) {
      const T = TEMPLATE.back;
      custom(c, id.slice(2), x + T.x, top + T.y, T.w, T.h);
      return;
    }
    const it = item('back', id);
    if (!it || !BACKS[it.style]) return;
    c.save();
    c.translate(x, top);
    BACKS[it.style](c, it.c1, it.c2, t, moving);
    c.restore();
  }

  /* ----------------------------------------------------------------- pets */

  const eyes = (c, x, y, gap = 3.4, r = 1.7) => { for (const s of [-1, 1]) { dot(c, x + s * gap, y, r, OUTLINE); dot(c, x + s * gap - 0.5, y - 0.6, 0.6, '#ffffff'); } };
  // Each pet is drawn with (0, 0) on the ground under it.
  const PETS = {
    slime(c, a, b, t) { const k = Math.sin(t * 5) * 1.5; path(c, () => { c.moveTo(-11, 0); c.bezierCurveTo(-11, -20 + k, 11, -20 + k, 11, 0); c.closePath(); }, a); eyes(c, 0, -7 + k / 2); dot(c, -5, -11 + k, 1.8, 'rgba(255,255,255,0.7)'); },
    cat(c, a, b, t) { line(c, [8, -6, 14, -10, 13 + Math.sin(t * 4) * 2, -18], OUTLINE, 6); line(c, [8, -6, 14, -10, 13 + Math.sin(t * 4) * 2, -18], a, 3); oval(c, 1, -7, 10, 7, a); poly(c, [-10, -17, -9, -26, -4, -20], a, 2.2); poly(c, [0, -20, 5, -26, 6, -16], a, 2.2); oval(c, -2, -15, 9, 8, a); eyes(c, -2, -15); },
    dog(c, a, b, t) { line(c, [9, -9, 14, -15 + Math.sin(t * 12) * 3], OUTLINE, 6); line(c, [9, -9, 14, -15 + Math.sin(t * 12) * 3], a, 3); oval(c, 1, -7, 11, 7.5, a); oval(c, -3, -15, 9, 8.5, a); oval(c, -11, -14, 3.5, 7, shade(a, -0.35), 2); oval(c, 5, -14, 3.5, 7, shade(a, -0.35), 2); eyes(c, -3, -17); oval(c, -3, -12.5, 2.4, 1.8, OUTLINE, 0); },
    duck(c, a, b, t) { oval(c, 2, -7, 10, 7.5, a); oval(c, -4, -17, 7.5, 7, a); poly(c, [-11, -17, -17, -15, -10, -13], '#ff9a2e', 2); eyes(c, -4, -19, 2.4, 1.4); path(c, () => { c.moveTo(1, -8); c.quadraticCurveTo(6, -3, 10, -9); }, null, 1.8); },
    ghost(c, a, b, t) { const f = -6 + Math.sin(t * 3) * 3; c.globalAlpha *= 0.85; path(c, () => { c.moveTo(-10, f); c.bezierCurveTo(-12, f - 24, 12, f - 24, 10, f); for (let i = 0; i < 3; i++) c.quadraticCurveTo(10 - i * 6.7 - 3.3, f - 6, 10 - (i + 1) * 6.7, f); c.closePath(); }, a); eyes(c, 0, f - 11, 3.4, 2.1); },
    drone(c, a, b, t) { const f = -20 + Math.sin(t * 4) * 2.5; for (const s of [-1, 1]) { line(c, [s * 6, f, s * 13, f - 5], OUTLINE, 3); oval(c, s * 13, f - 7, 7 * Math.abs(Math.cos(t * 30)) + 2, 1.6, '#c9d2e4', 1.2); } box(c, -8, f - 5, 16, 11, 5, a); glow(c, 0, f, 7, b, 0.8); dot(c, 0, f, 2.6, b); },
    bot(c, a, b, t) { box(c, -8, -12, 16, 10, 3, shade(a, -0.15)); box(c, -9, -25, 18, 13, 4, a); line(c, [0, -25, 0, -30], OUTLINE, 2.4); dot(c, 0, -31, 2.2, Math.sin(t * 6) > 0 ? '#ff5a6e' : b); box(c, -6, -22, 12, 6, 2, OUTLINE, 0); dot(c, -2.6, -19, 1.6, b); dot(c, 2.6, -19, 1.6, b); dot(c, -5, -1.5, 2.4, OUTLINE); dot(c, 5, -1.5, 2.4, OUTLINE); },
    bat(c, a, b, t) { const f = -21 + Math.sin(t * 4) * 3; const w = Math.sin(t * 14) * 5; for (const s of [-1, 1]) poly(c, [s * 4, f - 2, s * 17, f - 8 + w, s * 13, f + 1, s * 8, f - 1, s * 4, f + 3], a, 2); oval(c, 0, f, 6.5, 6.5, a); poly(c, [-5, f - 4, -4, f - 11, -1, f - 6], a, 1.8); poly(c, [1, f - 6, 4, f - 11, 5, f - 4], a, 1.8); dot(c, -2.4, f - 1, 1.6, '#ff5a6e'); dot(c, 2.4, f - 1, 1.6, '#ff5a6e'); },
    dragon(c, a, b, t) { const f = -4 + Math.sin(t * 3) * 2; const w = Math.sin(t * 8) * 4; poly(c, [2, f - 11, 17, f - 24 + w, 13, f - 8, 8, f - 12], b, 2); line(c, [7, f - 5, 15, f - 2, 18, f - 8], OUTLINE, 6.5); line(c, [7, f - 5, 15, f - 2, 18, f - 8], a, 3.4); oval(c, 1, f - 8, 9, 7.5, a); oval(c, -5, f - 18, 8, 7.5, a); poly(c, [-8, f - 24, -9, f - 31, -4, f - 25], b, 1.6); poly(c, [-2, f - 25, 2, f - 31, 2, f - 22], b, 1.6); oval(c, -11, f - 16, 4.5, 3.6, a, 2); eyes(c, -5, f - 20, 2.8, 1.5); },
    cube(c, a, b, t) { const f = -20 + Math.sin(t * 2.6) * 3; glow(c, 0, f, 22, a, 0.55); c.save(); c.translate(0, f); c.rotate(t * 1.1); box(c, -7.5, -7.5, 15, 15, 3, a); box(c, -3.5, -3.5, 7, 7, 1.5, '#ffffff', 0); c.restore(); },
  };
  // (x, y) is the ground under the pet.
  function pet(c, x, y, id, t = 0) {
    if (!id || id === 'none') return;
    Art.shadow(c, x, y, 9);
    c.save();
    c.translate(x, y);
    if (isCustom(id)) {
      const T = TEMPLATE.pet;
      custom(c, id.slice(2), T.x, T.y + Math.sin(t * 3) * 2, T.w, T.h);
    } else {
      const it = item('pet', id);
      if (it && PETS[it.style]) PETS[it.style](c, it.c1, it.c2, t);
    }
    c.restore();
  }

  /* --------------------------------------------------- names and bubbles */

  const SPECTRUM = ['#ff6b6b', '#ffc04d', '#ffe66b', '#6fe08a', '#52e8ff', '#8aa6ff', '#d58bff'];
  function nameColor(id, t = 0) {
    const it = item('namecolor', id);
    if (!it) return '#ffffff';
    if (it.style === 'pulse') return Math.sin(t * 3) > 0 ? it.c1 : it.c2;
    if (it.style === 'rainbow') return SPECTRUM[Math.floor(t * 5) % SPECTRUM.length];
    return it.c1;
  }
  function bubbleStyle(id) {
    const it = item('bubble', id);
    if (!it) return null;
    return { bg: it.c1, fg: it.c2, glow: it.style === 'glow', square: it.style === 'square' || it.style === 'glitch', glitch: it.style === 'glitch' };
  }
  const titleText = (id) => { const it = item('title', id); return it ? it.name : ''; };

  /* --------------------------------------------------------------- emotes */

  // A drawn reaction above the head. age runs from 0 to 1. (x, y) is just above it.
  const EMOTES = {
    wave(c, a) { c.rotate(Math.sin(a * 24) * 0.5); box(c, -6, -4, 12, 12, 5, '#ffd3a8', 2.2); for (let i = 0; i < 4; i++) box(c, -7 + i * 3.6, -12 + Math.abs(i - 1.5) * 1.6, 3.4, 11, 1.7, '#ffd3a8', 1.8); },
    gg(c) { Art.label(c, 'GG', 0, 0, { size: 18, fill: '#ffd43b', stroke: OUTLINE, weight: 700 }); },
    laugh(c, a) { oval(c, 0, 0, 12, 12, '#ffd43b', 2.4); line(c, [-7, -4, -3, -2, -7, 0], OUTLINE, 1.8); line(c, [7, -4, 3, -2, 7, 0], OUTLINE, 1.8); path(c, () => { c.moveTo(-7, 3); c.quadraticCurveTo(0, 12 + Math.sin(a * 30) * 2, 7, 3); c.closePath(); }, '#7a1f2b', 1.8); },
    shrug(c) { Art.label(c, '¯\\_(ツ)_/¯', 0, 0, { size: 13, fill: '#ffffff', stroke: OUTLINE, weight: 700 }); },
    sleep(c, a) { for (let i = 0; i < 3; i++) Art.label(c, 'Z', -8 + i * 8, 6 - i * 7 - a * 6, { size: 10 + i * 3, fill: '#bfe3ff', stroke: OUTLINE, weight: 700 }); },
    heart(c, a) { const s = 1 + Math.sin(a * 18) * 0.12; c.scale(s, s); path(c, () => { c.moveTo(0, 10); c.bezierCurveTo(-18, -1, -9, -16, 0, -5); c.bezierCurveTo(9, -16, 18, -1, 0, 10); c.closePath(); }, '#ff4f7a', 2.4); },
    rage(c, a) { c.scale(1 + Math.sin(a * 40) * 0.1, 1 + Math.sin(a * 40) * 0.1); for (let i = 0; i < 4; i++) { c.save(); c.rotate((i * Math.PI) / 2); line(c, [3, -11, 3, -3, 11, -3], OUTLINE, 6); line(c, [3, -11, 3, -3, 11, -3], '#ff4d3d', 3); c.restore(); } },
    flex(c, a) { const k = Math.sin(a * 14) * 2; path(c, () => { c.moveTo(-12, 9); c.quadraticCurveTo(-10, -2, 0, 0 - k); c.quadraticCurveTo(7, -2, 5, -10); c.lineTo(12, -11); c.quadraticCurveTo(17, 4, 6, 9); c.closePath(); }, '#ffd3a8', 2.4); },
    dance(c, a) { for (const [x, p] of [[-9, 0], [9, 2.4]]) { const y = Math.sin(a * 20 + p) * 4; line(c, [x + 3, y + 3, x + 3, y - 9, x + 9, y - 7], OUTLINE, 5); line(c, [x + 3, y + 3, x + 3, y - 9, x + 9, y - 7], '#7fe3ff', 2.2); oval(c, x, y + 4, 4, 3, '#7fe3ff', 2); } },
    money(c, a) { for (let i = 0; i < 5; i++) { const y = ((a * 3 + i * 0.37) % 1) * 36 - 16; c.save(); c.translate(-16 + i * 8, y); c.rotate(Math.sin(a * 9 + i)); box(c, -6, -3.5, 12, 7, 1.5, '#7bd66f', 1.6); dot(c, 0, 0, 1.8, '#2f6b32'); c.restore(); } },
    skull(c) { oval(c, 0, -2, 11, 10, '#f4f6ff', 2.4); box(c, -6, 5, 12, 6, 2, '#f4f6ff', 2); dot(c, -4, -2, 3, OUTLINE); dot(c, 4, -2, 3, OUTLINE); dot(c, 0, 3, 1.5, OUTLINE); line(c, [-2, 7, -2, 10], OUTLINE, 1.2); line(c, [2, 7, 2, 10], OUTLINE, 1.2); },
    crown(c, a) { glow(c, 0, 0, 22, '#ffd43b', 0.6); c.translate(0, Math.sin(a * 12) * 2); poly(c, [-13, 7, -15, -10, -6, -2, 0, -13, 6, -2, 15, -10, 13, 7], '#ffcc33', 2.4); },
  };
  function emote(c, x, y, id, age) {
    const draw = EMOTES[id];
    if (!draw || age >= 1) return;
    c.save();
    c.translate(x, y - 6 - Math.min(1, age * 6) * 8);
    const pop = Math.min(1, age * 8);
    c.scale(0.5 + pop * 0.5, 0.5 + pop * 0.5);
    c.globalAlpha *= age > 0.8 ? (1 - age) / 0.2 : 1;
    draw(c, age);
    c.restore();
  }

  /* ------------------------------------------------------------- entrances */

  const rnd = (i) => { const v = Math.sin(i * 91.7 + 13.1) * 43758.5; return v - Math.floor(v); };
  const ENTRANCES = {
    smoke(c, a) { for (let i = 0; i < 12; i++) { c.globalAlpha = (1 - a) * 0.85; oval(c, (rnd(i) - 0.5) * 70 * (0.3 + a), -rnd(i + 20) * 50 - a * 20, 8 + a * 14, 8 + a * 14, '#c9ccd6', 0); } },
    confetti(c, a) { for (let i = 0; i < 34; i++) { const ang = rnd(i) * TAU; const r = a * (40 + rnd(i + 9) * 50); c.save(); c.globalAlpha = 1 - a * a; c.translate(Math.cos(ang) * r, -25 + Math.sin(ang) * r + a * a * 60); c.rotate(a * 9 + i); box(c, -3, -2, 6, 4, 1, SPECTRUM[i % SPECTRUM.length], 0); c.restore(); } },
    lightning(c, a) { if (a < 0.45 && Math.floor(a * 30) % 3 !== 2) { const pts = [0, -220]; for (let i = 1; i <= 6; i++) pts.push(i === 6 ? 0 : (rnd(i + Math.floor(a * 12)) - 0.5) * 34, -220 + i * 36.6); glow(c, 0, -20, 60, '#cfe8ff', 0.8); line(c, pts, '#7fc4ff', 8); line(c, pts, '#ffffff', 3); } c.globalAlpha = 1 - a; c.beginPath(); c.ellipse(0, 0, 12 + a * 50, 5 + a * 18, 0, 0, TAU); c.strokeStyle = '#bfe3ff'; c.lineWidth = 3; c.stroke(); },
    flames(c, a) { c.globalAlpha = 1 - a * a; for (let i = 0; i < 11; i++) { const x = (i - 5) * 6; const h = (22 + rnd(i) * 26) * Math.sin(Math.min(1, a * 3) * Math.PI / 2) * (0.8 + Math.sin(a * 30 + i) * 0.2); poly(c, [x - 6, 2, x, -h, x + 6, 2], '#ff6a1f', 0); poly(c, [x - 3, 2, x, -h * 0.55, x + 3, 2], '#ffd43b', 0); } },
    portal(c, a) { c.globalAlpha = 1 - a * a; glow(c, 0, -22, 50, '#9b6bff', 0.7); for (let i = 0; i < 4; i++) { c.beginPath(); c.ellipse(0, -22, 8 + i * 6 + a * 8, 14 + i * 8 + a * 8, 0, a * 9 + i, a * 9 + i + 4); c.strokeStyle = i % 2 ? '#31e0ff' : '#c09bff'; c.lineWidth = 3.4; c.stroke(); } },
    coins(c, a) { for (let i = 0; i < 18; i++) { const p = Math.min(1, a * 1.4 + rnd(i) * 0.3 - 0.15); if (p < 0) continue; c.globalAlpha = a > 0.75 ? (1 - a) * 4 : 1; Art.coin(c, (rnd(i + 5) - 0.5) * 80, -110 * (1 - p * p) - 4 - rnd(i + 2) * 6, 6); } },
    meteor(c, a) { if (a < 0.3) { const k = a / 0.3; const x = 90 * (1 - k); const y = -190 * (1 - k) - 18; glow(c, x, y, 30, '#ff8a2e', 0.8); line(c, [x, y, x + 34, y - 70], 'rgba(255,170,70,0.7)', 12); oval(c, x, y, 11, 11, '#ffb43a', 2.4); } else { const k = (a - 0.3) / 0.7; c.globalAlpha = 1 - k; c.beginPath(); c.ellipse(0, 0, 10 + k * 70, 4 + k * 26, 0, 0, TAU); c.strokeStyle = '#ffb43a'; c.lineWidth = 6 * (1 - k) + 1; c.stroke(); for (let i = 0; i < 9; i++) dot(c, Math.cos(i * 0.7) * k * 60, -Math.abs(Math.sin(i * 1.9)) * k * 50, 3, '#ffd43b'); } },
    spotlight(c, a) { c.globalAlpha = a < 0.7 ? 0.55 : (1 - a) * 1.8; const g = c.createLinearGradient(0, -200, 0, 0); g.addColorStop(0, 'rgba(255,244,200,0)'); g.addColorStop(1, 'rgba(255,244,200,0.85)'); c.fillStyle = g; c.beginPath(); c.moveTo(-12, -200); c.lineTo(12, -200); c.lineTo(34, 0); c.lineTo(-34, 0); c.fill(); oval(c, 0, 0, 34, 11, 'rgba(255,244,200,0.8)', 0); },
  };
  const ENTRANCE_MS = 1300;
  function entrance(c, x, y, id, age) {
    const draw = ENTRANCES[id];
    if (!draw || age >= 1 || age < 0) return;
    c.save();
    c.translate(x, y);
    draw(c, age);
    c.restore();
  }

  /* --------------------------------------------------------------- preview */

  // A whole person for menus and shops. look = { color, hat, wear: {...} }.
  function avatar(c, x, y, look, options = {}) {
    const wear = look.wear || {};
    Art.character(c, x, y, { color: look.color, hat: look.hat, wear, t: 1, ...options });
    if (options.pet !== false) pet(c, x + 30, y + 2, wear.pet, options.t === undefined ? 1 : options.t);
  }

  // One cosmetic on its own in a square, for shop cards and lockers.
  function thumb(c, item, size) {
    const { slot, id } = item;
    const k = size / 74;
    c.save();
    c.scale(k, k);
    const t = 1.2;
    if (slot === 'color') {
      c.beginPath();
      c.arc(37, 37, 24, 0, Math.PI * 2);
      c.fillStyle = id;
      c.fill();
      c.lineWidth = 3.5;
      c.strokeStyle = '#1b1636';
      c.stroke();
    } else if (slot === 'emote') {
      c.translate(37, 62);
      c.scale(1.5, 1.5);
      emote(c, 0, 0, id, 0.4);
    } else if (slot === 'entrance') {
      c.translate(37, 64);
      c.scale(0.78, 0.78);
      avatar(c, 0, 0, { color: '#58a8ff', hat: 'none', wear: {} }, { pet: false });
      entrance(c, 0, 0, id, 0.35);
    } else if (slot === 'namecolor') {
      c.font = '700 19px Fredoka, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineWidth = 4;
      c.strokeStyle = '#1b1636';
      c.strokeText('Name', 37, 37);
      c.fillStyle = nameColor(id, t) || '#ffffff';
      c.fillText('Name', 37, 37);
    } else if (slot === 'bubble') {
      const style = bubbleStyle(id) || { bg: '#ffffff', fg: '#1b1636' };
      c.beginPath();
      if (c.roundRect) c.roundRect(8, 18, 58, 32, style.square ? 3 : 14);
      else c.rect(8, 18, 58, 32);
      if (style.glow) { c.shadowColor = style.fg; c.shadowBlur = 8; }
      c.fillStyle = style.bg;
      c.fill();
      c.shadowBlur = 0;
      c.lineWidth = 3;
      c.strokeStyle = '#1b1636';
      c.stroke();
      c.fillStyle = style.fg;
      c.font = '700 15px Fredoka, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('gg', 37, 34);
    } else if (slot === 'pet') {
      c.translate(37, 58);
      c.scale(1.8, 1.8);
      c.translate(14, 0);
      pet(c, -14, 0, id, t);
    } else if (slot === 'trail') {
      c.translate(37, 66);
      c.scale(0.72, 0.72);
      for (let i = 0; i < 9; i++) Art.trailPiece(c, id, -30 + i * 7.5, -(i % 3) * 9, 0.7 - i * 0.07, i * 7 + 3);
    } else {
      // worn items: draw the person and zoom on the part that changed
      const zoom = { hat: [1.15, 74], hair: [1.5, 82], face: [1.7, 78], top: [1.3, 62], bottom: [1.5, 50], shoes: [1.9, 44], back: [0.95, 66] }[slot] || [1, 66];
      c.translate(37, zoom[1]);
      c.scale(zoom[0], zoom[0]);
      const look = { color: '#8fa3c0', hat: slot === 'hat' ? id : 'none', wear: slot === 'hat' ? {} : { [slot]: id } };
      avatar(c, 0, 0, look, { pet: false, facing: slot === 'back' ? -1 : 1 });
    }
    c.restore();
  }

  return {
    thumb, TEMPLATE, SIZE, define, need, onDefs, pixels, custom, isCustom, defs,
    hat, hair, face, clothes, shoe, back, pet, nameColor, bubbleStyle, titleText,
    emote, entrance, ENTRANCE_MS, avatar,
  };
})();
