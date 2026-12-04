/*
 * Excalibur shared art kit. Every page and game draws with this one global: Art.
 *
 * House style: a 3px dark navy outline, flat bright fills, one soft white
 * highlight, and a soft dark ellipse of shadow on the ground.
 *
 * Conventions: (x, y) is usually the point where a thing touches the ground.
 */
window.Art = (() => {
  'use strict';

  const OUTLINE = '#1b1636';
  const TILE = 40;
  const TAU = Math.PI * 2;
  const FONT = '"Fredoka", "Baloo 2", "Nunito", "Segoe UI", system-ui, sans-serif';

  /* ============================================================ maths */

  function rng(seed) {
    let s = seed | 0;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // A steady pseudo-random number in [0, 1) for a grid position.
  function hash(x, y, salt = 0) {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(salt | 0, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // shade('#336699', 0.2) is lighter, shade('#336699', -0.2) is darker.
  function shade(hex, amount) {
    const n = parseInt(hex.slice(1), 16);
    const target = amount < 0 ? 0 : 255;
    const a = Math.abs(amount);
    const mix = (v) => Math.round(v + (target - v) * a);
    const r = mix(n >> 16);
    const g = mix((n >> 8) & 255);
    const b = mix(n & 255);
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  }

  function alpha(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
  }

  /* ============================================================ shapes */

  function ink(c, fill, lw = 3, stroke = OUTLINE) {
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (lw) {
      c.lineWidth = lw;
      c.strokeStyle = stroke;
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.stroke();
    }
  }

  function roundPath(c, x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r, w / 2, h / 2));
    c.beginPath();
    c.moveTo(x + rad, y);
    c.arcTo(x + w, y, x + w, y + h, rad);
    c.arcTo(x + w, y + h, x, y + h, rad);
    c.arcTo(x, y + h, x, y, rad);
    c.arcTo(x, y, x + w, y, rad);
    c.closePath();
  }

  function box(c, x, y, w, h, r, fill, lw = 3) {
    roundPath(c, x, y, w, h, r);
    ink(c, fill, lw);
  }

  function oval(c, x, y, rx, ry, fill, lw = 3, rot = 0) {
    c.beginPath();
    c.ellipse(x, y, rx, ry, rot, 0, TAU);
    ink(c, fill, lw);
  }

  function dot(c, x, y, r, fill) {
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fillStyle = fill;
    c.fill();
  }

  function poly(c, pts, fill, lw = 3) {
    c.beginPath();
    c.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.closePath();
    ink(c, fill, lw);
  }

  function line(c, pts, color, width) {
    c.beginPath();
    c.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.stroke();
  }

  // A stick or beam with the navy outline around it.
  function beam(c, x1, y1, x2, y2, width, color) {
    line(c, [x1, y1, x2, y2], OUTLINE, width + 6);
    line(c, [x1, y1, x2, y2], color, width);
  }

  // Several circles merged into one blob with a single outline.
  function puff(c, circles, fill) {
    c.lineWidth = 6;
    c.strokeStyle = OUTLINE;
    for (const [x, y, r] of circles) {
      c.beginPath();
      c.arc(x, y, r, 0, TAU);
      c.stroke();
    }
    for (const [x, y, r] of circles) dot(c, x, y, r, fill);
  }

  function shadow(c, x, y, rx, ry = rx * 0.36) {
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, TAU);
    c.fillStyle = 'rgba(24,14,56,0.26)';
    c.fill();
  }

  function shine(c, x, y, rx, ry, rot = -0.6, strength = 0.5) {
    c.beginPath();
    c.ellipse(x, y, rx, ry, rot, 0, TAU);
    c.fillStyle = `rgba(255,255,255,${strength})`;
    c.fill();
  }

  function glow(c, x, y, r, color, strength = 0.6) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, alpha(color, strength));
    g.addColorStop(1, alpha(color, 0));
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fill();
  }

  function star(c, x, y, r, color, points = 4, inner = 0.35) {
    c.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const a = (i / (points * 2)) * TAU - Math.PI / 2;
      const d = i % 2 ? r * inner : r;
      c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    }
    c.closePath();
    c.fillStyle = color;
    c.fill();
  }

  /* ============================================================ text, UI */

  function label(c, text, x, y, options = {}) {
    const {
      size = 18, fill = '#ffffff', align = 'center', baseline = 'middle',
      weight = 700, outline = Math.max(3, size * 0.26), glowColor = null,
    } = options;
    c.save();
    c.font = `${weight} ${size}px ${FONT}`;
    c.textAlign = align;
    c.textBaseline = baseline;
    c.lineJoin = 'round';
    c.lineWidth = outline;
    c.strokeStyle = OUTLINE;
    if (glowColor) {
      c.shadowColor = glowColor;
      c.shadowBlur = size;
      c.strokeText(text, x, y);
    }
    c.strokeText(text, x, y);
    c.shadowBlur = 0;
    c.fillStyle = fill;
    c.fillText(text, x, y);
    c.restore();
  }

  function textWidth(c, text, size = 18, weight = 700) {
    c.save();
    c.font = `${weight} ${size}px ${FONT}`;
    const w = c.measureText(text).width;
    c.restore();
    return w;
  }

  function wrap(c, text, maxWidth) {
    const lines = [];
    let current = '';
    for (let word of text.split(' ')) {
      // break words that are wider than a whole line
      while (c.measureText(word).width > maxWidth) {
        const chars = Array.from(word);
        let cut = chars.length - 1;
        while (cut > 1 && c.measureText(chars.slice(0, cut).join('')).width > maxWidth) cut--;
        if (current) { lines.push(current); current = ''; }
        lines.push(chars.slice(0, cut).join(''));
        word = chars.slice(cut).join('');
      }
      const next = current ? current + ' ' + word : word;
      if (c.measureText(next).width > maxWidth && current) {
        lines.push(current);
        current = word;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  function speechPath(c, x, y, w, h, r) {
    const left = x - w / 2;
    const top = y - h - 9;
    const right = left + w;
    const bottom = top + h;
    c.beginPath();
    c.moveTo(left + r, top);
    c.arcTo(right, top, right, bottom, r);
    c.arcTo(right, bottom, left, bottom, r);
    c.lineTo(x + 8, bottom);
    c.lineTo(x, y);
    c.lineTo(x - 8, bottom);
    c.arcTo(left, bottom, left, top, r);
    c.arcTo(left, top, right, top, r);
    c.closePath();
  }

  // Chat bubble whose tail points at (x, y).
  function bubble(c, text, x, y) {
    c.save();
    c.font = `600 14px ${FONT}`;
    const lines = wrap(c, text, 180);
    const w = Math.max(36, ...lines.map((l) => c.measureText(l).width)) + 22;
    const h = lines.length * 17 + 13;
    speechPath(c, x, y, w, h, 12);
    ink(c, '#ffffff', 3);
    c.fillStyle = OUTLINE;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    lines.forEach((l, i) => c.fillText(l, x, y - h - 9 + 15.5 + i * 17));
    c.restore();
  }

  function keycap(c, x, y, text, w = 26, h = 26, size = 15) {
    box(c, x - w / 2, y - h / 2, w, h, 7, '#b8b2d6', 2.5);
    roundPath(c, x - w / 2 + 2, y - h / 2 + 2, w - 4, h - 7, 5);
    c.fillStyle = '#ffffff';
    c.fill();
    c.save();
    c.font = `700 ${size}px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = OUTLINE;
    c.fillText(text, x, y - 1);
    c.restore();
  }

  // The "press E" bubble that floats over anything usable.
  function prompt(c, x, y, text, t) {
    const bob = Math.sin(t * 5) * 2.5;
    const tw = textWidth(c, text, 14, 600);
    const w = tw + 52;
    c.save();
    c.shadowColor = 'rgba(255,255,255,0.8)';
    c.shadowBlur = 12;
    speechPath(c, x, y + bob, w, 36, 14);
    c.fillStyle = '#ffffff';
    c.fill();
    c.restore();
    speechPath(c, x, y + bob, w, 36, 14);
    ink(c, '#ffffff', 3);
    keycap(c, x - w / 2 + 21, y + bob - 27, 'E', 24, 24, 15);
    c.save();
    c.font = `600 14px ${FONT}`;
    c.textBaseline = 'middle';
    c.fillStyle = OUTLINE;
    c.fillText(text, x - w / 2 + 40, y + bob - 26);
    c.restore();
    return { x: x - w / 2, y: y - 46, w, h: 46 }; // clickable area
  }

  // Glowing name sign, used above portals.
  function banner(c, x, y, text, color) {
    const w = Math.max(90, textWidth(c, text, 17) + 30);
    c.save();
    c.shadowColor = color;
    c.shadowBlur = 18;
    roundPath(c, x - w / 2, y - 16, w, 32, 14);
    c.fillStyle = shade(color, -0.35);
    c.fill();
    c.restore();
    box(c, x - w / 2, y - 16, w, 32, 14, shade(color, -0.3), 3);
    shine(c, x - w / 2 + 16, y - 9, 9, 3, -0.15, 0.45);
    label(c, text, x, y + 1, { size: 17 });
  }

  function coin(c, x, y, r) {
    oval(c, x, y, r, r, '#ffc92e', Math.max(2, r * 0.22));
    oval(c, x, y, r * 0.62, r * 0.62, '#ffdc5c', 0);
    star(c, x, y, r * 0.55, '#e89a12');
    shine(c, x - r * 0.38, y - r * 0.42, r * 0.28, r * 0.17);
  }

  /* ============================================================ ground */

  const GRASS_TINTS = {
    meadow: ['#84d66b', '#7bcd63', '#57ab4b'],
    hollow: ['#58c4a6', '#51ba9d', '#368f7e'],
    quarry: ['#90c892', '#87c08a', '#65a271'],
    acres: ['#b8d75b', '#aece54', '#86a83a'],
    cove: ['#8cdb7e', '#83d276', '#5cb15a'],
  };

  const TILE_PAINTERS = {
    grass(c, x, y, tx, ty, o) {
      const [light, dark, blade] = GRASS_TINTS[o.tint] || GRASS_TINTS.meadow;
      c.fillStyle = (tx + ty) & 1 ? light : dark;
      c.fillRect(x, y, TILE, TILE);
      if (hash(tx, ty, 1) < 0.4) {
        const gx = x + 9 + hash(tx, ty, 2) * 22;
        const gy = y + 15 + hash(tx, ty, 3) * 18;
        line(c, [gx - 5, gy - 4, gx - 1.5, gy + 2], blade, 2.4);
        line(c, [gx, gy - 8, gx, gy + 2], blade, 2.4);
        line(c, [gx + 5, gy - 4, gx + 1.5, gy + 2], blade, 2.4);
      }
      if (hash(tx, ty, 4) < 0.14) {
        const fx = x + 7 + hash(tx, ty, 5) * 26;
        const fy = y + 7 + hash(tx, ty, 6) * 26;
        const petal = ['#ffffff', '#ffd84a', '#ff9ccd', '#c3adff'][(hash(tx, ty, 7) * 4) | 0];
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * TAU;
          dot(c, fx + Math.cos(a) * 2.8, fy + Math.sin(a) * 2.8, 2.2, petal);
        }
        dot(c, fx, fy, 1.9, petal === '#ffd84a' ? '#e8802b' : '#ffc42e');
      }
    },

    plaza(c, x, y, tx, ty) {
      c.fillStyle = '#b6a5de';
      c.fillRect(x, y, TILE, TILE);
      roundPath(c, x + 1.5, y + 1.5, 37, 37, 6);
      c.fillStyle = (tx + ty) & 1 ? '#e2d8f8' : '#d7ccf3';
      c.fill();
      c.fillStyle = 'rgba(255,255,255,0.5)';
      c.fillRect(x + 7, y + 4.5, 13, 2);
      if (hash(tx, ty, 8) < 0.09) poly(c, [x + 20, y + 12, x + 28, y + 20, x + 20, y + 28, x + 12, y + 20], '#bda9ee', 0);
    },

    cobble(c, x, y, tx, ty) {
      c.fillStyle = '#8a82a6';
      c.fillRect(x, y, TILE, TILE);
      const fills = ['#bab3d2', '#b0a9c9', '#c5bfda'];
      for (let row = 0; row < 2; row++) {
        const split = 13 + hash(tx, ty, 10 + row) * 14; // two uneven stones per row
        for (let k = 0; k < 2; k++) {
          const sx = x + (k ? split : 0);
          const w = k ? TILE - split : split;
          const sy = y + row * 20;
          roundPath(c, sx + 1.4, sy + 1.4, w - 2.8, 17.2, 6.5);
          c.fillStyle = fills[(hash(tx, ty, 18 + row * 2 + k) * 3) | 0];
          c.fill();
          if (hash(tx, ty, 26 + row * 2 + k) < 0.5) shine(c, sx + 6, sy + 5, 3, 1.5, -0.4, 0.4);
        }
      }
    },

    plank(c, x, y, tx, ty, o) {
      c.save();
      if (o.vertical) {
        c.translate(x + TILE, y);
        c.rotate(Math.PI / 2);
      } else {
        c.translate(x, y);
      }
      const woods = ['#d0935b', '#c6864f', '#d89d64'];
      const along = o.vertical ? ty : tx;
      const across = o.vertical ? tx : ty;
      for (let k = 0; k < 4; k++) {
        const row = across * 4 + k;
        c.fillStyle = woods[(hash(row, 3, 21) * 3) | 0];
        c.fillRect(0, k * 10, TILE, 10);
        c.fillStyle = '#8c5a35';
        c.fillRect(0, k * 10 + 8.6, TILE, 1.4);
        c.fillStyle = 'rgba(255,255,255,0.22)';
        c.fillRect(0, k * 10, TILE, 1.2);
        if (hash(along, row, 22) < 0.45) {
          const jx = 6 + hash(along, row, 23) * 28;
          c.fillStyle = '#8c5a35';
          c.fillRect(jx, k * 10, 1.6, 9);
          dot(c, jx - 3, k * 10 + 4.4, 1.2, '#6b4228');
          dot(c, jx + 4.6, k * 10 + 4.4, 1.2, '#6b4228');
        }
      }
      c.restore();
    },

    sand(c, x, y, tx, ty) {
      c.fillStyle = (tx + ty) & 1 ? '#f8e0a3' : '#f4da98';
      c.fillRect(x, y, TILE, TILE);
      for (let i = 0; i < 4; i++) {
        dot(c, x + 4 + hash(tx, ty, 30 + i) * 32, y + 4 + hash(tx, ty, 40 + i) * 32, 1.4, '#e0bb72');
      }
      if (hash(tx, ty, 31) < 0.07) oval(c, x + 12 + hash(tx, ty, 32) * 16, y + 20, 4, 3, '#fff3d6', 1.5);
    },

    water(c, x, y, tx, ty) {
      c.fillStyle = (tx + ty) & 1 ? '#47a8e6' : '#43a2e2';
      c.fillRect(x, y, TILE, TILE);
      if (hash(tx, ty, 50) < 0.3) oval(c, x + 8 + hash(tx, ty, 51) * 24, y + 8 + hash(tx, ty, 52) * 24, 8, 4, '#3b95d8', 0);
    },
  };

  function tile(c, type, x, y, tx, ty, options = {}) {
    TILE_PAINTERS[type](c, x, y, tx, ty, options);
  }

  // Foam along the sides of a water tile that touch land.
  function shore(c, x, y, sides) {
    const strip = (rx, ry, rw, rh, color) => {
      c.fillStyle = color;
      c.fillRect(rx, ry, rw, rh);
    };
    if (sides.n) { strip(x, y, 40, 8, '#2f86c8'); strip(x, y, 40, 3.5, '#d6f4ff'); }
    if (sides.s) { strip(x, y + 33, 40, 7, '#bfeaff'); strip(x, y + 37, 40, 3, '#ffffff'); }
    if (sides.w) { strip(x, y, 6, 40, '#bfeaff'); strip(x, y, 2.5, 40, '#ffffff'); }
    if (sides.e) { strip(x + 34, y, 6, 40, '#bfeaff'); strip(x + 37.5, y, 2.5, 40, '#ffffff'); }
  }

  // Animated glints, drawn over the cached water every frame.
  function shimmer(c, x, y, tx, ty, t) {
    const phase = hash(tx, ty, 60) * TAU;
    const wave = Math.sin(t * 1.5 + phase);
    if (wave <= 0.15 || hash(tx, ty, 61) > 0.6) return;
    const cx = x + 10 + hash(tx, ty, 62) * 20 + Math.sin(t + phase) * 3;
    const cy = y + 10 + hash(tx, ty, 63) * 20;
    c.beginPath();
    c.arc(cx, cy + 7, 10, Math.PI * 1.28, Math.PI * 1.72);
    c.strokeStyle = `rgba(255,255,255,${wave * 0.75})`;
    c.lineWidth = 2.5;
    c.lineCap = 'round';
    c.stroke();
  }

  function edge(c, x, y, sides, color = OUTLINE, width = 3) {
    const half = width / 2;
    c.fillStyle = color;
    if (sides.n) c.fillRect(x, y, TILE, width);
    if (sides.s) c.fillRect(x, y + TILE - width, TILE, width);
    if (sides.w) c.fillRect(x, y, width, TILE);
    if (sides.e) c.fillRect(x + TILE - width, y, width, TILE);
    if (sides.n && sides.w) dot(c, x + half, y + half, half, color);
  }

  /*
   * Soften an outer corner of a tile. corner is 'nw', 'ne', 'sw' or 'se'.
   * paintUnder() paints whatever should show outside the curve.
   */
  function roundCorner(c, x, y, corner, radius, paintUnder, color = OUTLINE, width = 2.5) {
    const east = corner[1] === 'e';
    const south = corner[0] === 's';
    const cx = x + (east ? TILE : 0);
    const cy = y + (south ? TILE : 0);
    const ax = cx + (east ? -radius : radius);
    const by = cy + (south ? -radius : radius);
    c.save();
    c.beginPath();
    c.moveTo(cx, cy);
    c.lineTo(ax, cy);
    c.quadraticCurveTo(cx, cy, cx, by);
    c.closePath();
    c.clip();
    paintUnder();
    c.restore();
    c.beginPath();
    c.moveTo(ax, cy);
    c.quadraticCurveTo(cx, cy, cx, by);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineCap = 'round';
    c.stroke();
  }

  // One cell of the dirt cliff hanging under an island. depth is 1, 2 or 3.
  function cliff(c, x, y, depth, o, tx, ty) {
    const fills = ['#a96a40', '#8b5235', '#6d3f2f'];
    const dropAt = (column) => 8 + hash(column, 7, 70) * 24;
    if (depth < 3) {
      c.fillStyle = fills[depth - 1];
      c.fillRect(x, y, TILE, TILE);
    } else {
      const mid = 14 + hash(tx, 9, 71) * 24;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + TILE, y);
      c.lineTo(x + TILE, y + dropAt(tx + 1));
      c.lineTo(x + 20, y + mid);
      c.lineTo(x, y + dropAt(tx));
      c.closePath();
      c.fillStyle = fills[2];
      c.fill();
      line(c, [x, y + dropAt(tx), x + 20, y + mid, x + TILE, y + dropAt(tx + 1)], OUTLINE, 3);
    }
    if (depth < 3) {
      line(c, [x + 2, y + 24 + hash(tx, ty, 72) * 8, x + 38, y + 24 + hash(tx, ty, 73) * 8], 'rgba(40,18,24,0.28)', 3);
      if (hash(tx, ty, 74) < 0.55) {
        oval(c, x + 9 + hash(tx, ty, 75) * 22, y + 13 + hash(tx, ty, 76) * 10, 6, 4.5, depth === 1 ? '#c58a5c' : '#a56c4a', 2);
      }
    }
    if (o.left) line(c, [x + 1.5, y, x + 1.5, y + (depth < 3 ? TILE : dropAt(tx))], OUTLINE, 3);
    if (o.right) line(c, [x + 38.5, y, x + 38.5, y + (depth < 3 ? TILE : dropAt(tx + 1))], OUTLINE, 3);
    if (depth === 1) {
      // overhanging lip of turf
      const lip = o.lip || '#5fae4e';
      c.fillStyle = OUTLINE;
      for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(x + 5 + i * 10, y + 6, 7.4, 0, Math.PI); c.fill(); }
      c.fillRect(x, y, TILE, 8);
      c.fillStyle = lip;
      for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(x + 5 + i * 10, y + 6, 5, 0, Math.PI); c.fill(); }
      c.fillRect(x, y, TILE, 6.5);
    }
  }

  /* ============================================================ sky */

  // Dark purple starry sky. (ox, oy) is the camera, for gentle parallax.
  function sky(c, w, h, ox, oy, t) {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#140b2c');
    g.addColorStop(0.55, '#26164d');
    g.addColorStop(1, '#3c2270');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    glow(c, w * 0.2 - ox * 0.02, h * 0.3 - oy * 0.02, Math.max(w, h) * 0.35, '#7a3fc4', 0.22);
    glow(c, w * 0.85 - ox * 0.02, h * 0.75 - oy * 0.02, Math.max(w, h) * 0.3, '#2f7fc4', 0.2);
    for (const [layer, depth, size, cell] of [[1, 0.05, 1.6, 90], [2, 0.14, 2.4, 150]]) {
      const offX = ox * depth;
      const offY = oy * depth;
      for (let gx = Math.floor(offX / cell); gx * cell - offX < w; gx++) {
        for (let gy = Math.floor(offY / cell); gy * cell - offY < h; gy++) {
          const sx = gx * cell + hash(gx, gy, layer) * cell - offX;
          const sy = gy * cell + hash(gx, gy, layer + 10) * cell - offY;
          const twinkle = 0.55 + 0.45 * Math.sin(t * 1.8 + hash(gx, gy, layer + 20) * TAU);
          c.globalAlpha = twinkle;
          if (hash(gx, gy, layer + 30) < 0.07) star(c, sx, sy, size * 3.2, '#fff3c4');
          else {
            c.fillStyle = hash(gx, gy, layer + 40) < 0.3 ? '#bfe3ff' : '#ffffff';
            c.fillRect(sx, sy, size, size);
          }
        }
      }
    }
    c.globalAlpha = 1;
  }

  /* ============================================================ character */

  function hat(c, x, y, kind, facing = 0) {
    c.save();
    c.translate(x, y);
    if (kind === 'crown') {
      poly(c, [-13, 3, -15, -15, -6.5, -7, 0, -18, 6.5, -7, 15, -15, 13, 3], '#ffcc33');
      box(c, -13, -2, 26, 7, 3, '#ffb41f', 2.5);
      dot(c, 0, 1.5, 2.4, '#ff5a6e');
      dot(c, -8, 1.5, 1.8, '#53d6ff');
      dot(c, 8, 1.5, 1.8, '#53d6ff');
      shine(c, -8, -7, 2, 4, 0.4);
    } else if (kind === 'wizard') {
      oval(c, 0, 1, 22, 6.5, '#5b44b8');
      c.beginPath();
      c.moveTo(-13, 0);
      c.quadraticCurveTo(-4, -24, 12, -33);
      c.quadraticCurveTo(7, -20, 13, 0);
      c.quadraticCurveTo(0, 5, -13, 0);
      ink(c, '#6f55d6');
      star(c, -1, -9, 5, '#ffe266', 5, 0.45);
      dot(c, 5, -20, 1.8, '#ffe266');
      shine(c, -6, -12, 2.2, 6, 0.5);
    } else if (kind === 'party') {
      c.beginPath();
      c.moveTo(-11, 3);
      c.lineTo(0, -25);
      c.lineTo(11, 3);
      c.quadraticCurveTo(0, 7, -11, 3);
      ink(c, '#ff5fa8');
      line(c, [-6, -8, 4, -13], '#ffe266', 3.5);
      line(c, [-8, -1, 8, -6], '#5fe0d0', 3.5);
      oval(c, 0, -26, 5, 5, '#ffe266', 2.5);
    } else if (kind === 'cap') {
      const side = facing < -0.2 ? -1 : 1;
      oval(c, side * 12, 3, 13, 4.5, '#d93a4a');
      c.beginPath();
      c.arc(0, 4, 15, Math.PI, 0);
      c.closePath();
      ink(c, '#f2505f');
      oval(c, 0, -11, 3.5, 2.8, '#ffd9dd', 2);
      shine(c, -7, -4, 4, 2.4);
    } else if (kind === 'viking') {
      for (const s of [-1, 1]) {
        c.beginPath();
        c.moveTo(s * 11, -3);
        c.quadraticCurveTo(s * 25, -6, s * 22, -20);
        c.quadraticCurveTo(s * 17, -11, s * 10, -11);
        c.closePath();
        ink(c, '#fff0cf', 2.5);
      }
      c.beginPath();
      c.arc(0, 4, 16, Math.PI, 0);
      c.closePath();
      ink(c, '#b7bfd6');
      box(c, -17, 0, 34, 7, 3, '#8c93ad', 2.5);
      for (const rx of [-9, 0, 9]) dot(c, rx, 3.5, 1.6, '#e8ecf8');
      shine(c, -7, -5, 4, 2.6);
    } else if (kind === 'flower') {
      line(c, [-16, 5, -8, 0, 0, -1, 8, 0, 16, 5], '#3f9c4a', 4);
      const colors = ['#ff84c1', '#ffe266', '#ffffff', '#a07cff', '#ff8a5c'];
      [[-15, 3], [-8, -2], [0, -4], [8, -2], [15, 3]].forEach(([fx, fy], i) => {
        for (let p = 0; p < 5; p++) {
          const a = (p / 5) * TAU;
          oval(c, fx + Math.cos(a) * 3.2, fy + Math.sin(a) * 3.2, 3, 3, colors[i], 1.4);
        }
        dot(c, fx, fy, 2.6, i === 1 ? '#e8802b' : '#ffc42e');
      });
    } else if (kind === 'tophat') {
      oval(c, 0, 2, 20, 5.5, '#40366e');
      box(c, -12, -24, 24, 26, 4, '#4a3f80');
      c.fillStyle = '#f2505f';
      c.fillRect(-10.5, -6, 21, 5);
      shine(c, -6, -17, 2.5, 6, 0);
    }
    c.restore();
  }

  /*
   * The blob hero. About 38 x 40 plus feet.
   * options: color, hat, lookX/lookY (-1..1), walk (step phase), moving,
   *          t (seconds), seed (offsets bob and blink), lift (jump height)
   */
  function character(c, x, y, options = {}) {
    const {
      color = '#58a8ff', hat: hatKind = 'none', lookX = 0, lookY = 0.4,
      walk = 0, moving = false, t = 0, seed = 0, lift = 0,
    } = options;
    shadow(c, x, y, Math.max(9, 18 - lift * 0.18));
    const ground = y - lift;
    const bob = moving ? -Math.abs(Math.cos(walk)) * 2.6 : Math.sin(t * 2.6 + seed) * 1.4;

    for (const side of [-1, 1]) {
      const up = moving ? Math.max(0, Math.sin(walk) * side) * 6 : 0;
      const swing = moving ? Math.cos(walk) * side * 4 * lookX : 0;
      oval(c, x + side * 9 + swing, ground - 4.5 - up, 7.5, 5.5, shade(color, -0.38), 3);
    }

    const top = ground - 46 + bob;
    box(c, x - 19, top, 38, 40, 14, color, 3);
    shine(c, x - 9, top + 8, 7, 4.2, -0.6, 0.55);

    const ex = x + lookX * 4.5;
    const ey = top + 17 + lookY * 3.5;
    const blinking = (t + seed * 1.37) % 3.6 < 0.13;
    for (const side of [-1, 1]) {
      const cx = ex + side * 7.4;
      if (blinking) {
        line(c, [cx - 4.5, ey + 1, cx + 4.5, ey + 1], OUTLINE, 2.6);
      } else {
        oval(c, cx, ey, 6.2, 7.4, '#ffffff', 2.2);
        dot(c, cx + lookX * 2.3, ey + lookY * 2.6, 3.2, OUTLINE);
        dot(c, cx + lookX * 2.3 - 1.1, ey + lookY * 2.6 - 1.3, 1.1, '#ffffff');
      }
    }
    for (const side of [-1, 1]) oval(c, ex + side * 12.5, ey + 9, 2.8, 1.8, 'rgba(255,90,120,0.38)', 0);
    c.beginPath();
    c.arc(ex, ey + 8.5, 4.4, 0.18 * Math.PI, 0.82 * Math.PI);
    c.strokeStyle = OUTLINE;
    c.lineWidth = 2.2;
    c.lineCap = 'round';
    c.stroke();

    if (hatKind !== 'none') hat(c, x + lookX * 1.5, top + 3, hatKind, lookX);
  }

  /* ============================================================ gems, portals */

  function gemShape(c, x, y, s, color) {
    poly(c, [x - 11 * s, y - 4 * s, x - 5 * s, y - 12 * s, x + 5 * s, y - 12 * s, x + 11 * s, y - 4 * s, x, y + 12 * s], color, 3);
    poly(c, [x - 11 * s, y - 4 * s, x - 4 * s, y - 4 * s, x, y + 12 * s], shade(color, -0.18), 0);
    poly(c, [x - 4 * s, y - 4 * s, x - 5 * s, y - 12 * s, x + 5 * s, y - 12 * s, x + 4 * s, y - 4 * s], shade(color, 0.4), 0);
    line(c, [x - 10 * s, y - 4 * s, x + 10 * s, y - 4 * s], 'rgba(27,22,54,0.45)', 1.5);
    shine(c, x - 4.5 * s, y - 8 * s, 2.8 * s, 1.7 * s, -0.6, 0.9);
  }

  const GEM_COLORS = ['#4fe3ff', '#ff6fc2', '#8dff7a', '#ffd23f', '#b58cff'];

  function gem(c, x, y, t, phase = 0, color = GEM_COLORS[0]) {
    const float = Math.sin(t * 2.6 + phase) * 4;
    shadow(c, x, y, 10 - float * 0.4, 4);
    glow(c, x, y - 24 + float, 24, color, 0.55);
    gemShape(c, x, y - 24 + float, 1, color);
    const twinkle = Math.sin(t * 3.4 + phase * 2);
    if (twinkle > 0.6) star(c, x + 11, y - 36 + float, (twinkle - 0.6) * 16, '#ffffff');
  }

  // A swirling doorway to a game. About 110 wide and 135 tall.
  function portal(c, x, y, color, t, phase = 0) {
    c.save();
    c.translate(x, y - 2);
    c.scale(1, 0.38);
    glow(c, 0, 0, 82, color, 0.55 + Math.sin(t * 3 + phase) * 0.12);
    c.restore();
    shadow(c, x, y + 1, 58, 12);
    box(c, x - 53, y - 16, 106, 18, 8, '#8f86b8');
    shine(c, x - 36, y - 11, 11, 2.6, 0);

    const cy = y - 72;
    glow(c, x, cy, 80, color, 0.3);
    oval(c, x, cy, 46, 60, '#746ba0', 3.5);
    oval(c, x, cy, 35, 49, shade(color, -0.62), 3);
    c.save();
    c.beginPath();
    c.ellipse(x, cy, 33.5, 47.5, 0, 0, TAU);
    c.clip();
    c.translate(x, cy);
    c.scale(1, 1.4);
    glow(c, 0, 0, 38, color, 0.95);
    for (let arm = 0; arm < 4; arm++) {
      const pts = [];
      for (let s = 1; s <= 18; s++) {
        const r = s * 2.1;
        const a = (arm / 4) * TAU + s * 0.27 - t * 2.3 + phase;
        pts.push(Math.cos(a) * r, Math.sin(a) * r);
      }
      line(c, pts, alpha(shade(color, 0.35), 0.8), 5.5);
      line(c, pts, 'rgba(255,255,255,0.55)', 1.6);
    }
    glow(c, 0, 0, 15, '#ffffff', 0.95);
    for (let i = 0; i < 6; i++) {
      const k = (t * 0.45 + i / 6) % 1;
      const a = i * 2.4 + t * 1.8;
      dot(c, Math.cos(a) * 33 * (1 - k), Math.sin(a) * 33 * (1 - k), 1.8 * (1 - k) + 0.5, '#ffffff');
    }
    c.restore();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU - Math.PI / 2;
      const lit = 0.5 + 0.5 * Math.sin(t * 2.5 - i * 0.8 + phase);
      dot(c, x + Math.cos(a) * 40.5, cy + Math.sin(a) * 54.5, 3, shade(color, lit * 0.7));
    }
    shine(c, x - 31, cy - 36, 4.5, 11, 0.62, 0.6);
  }

  /* ============================================================ sword */

  // Sword pointing down. (x, y) is the middle of the crossguard.
  function sword(c, x, y, s = 1, angle = 0, bladeLength = 62) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.scale(s, s);
    poly(c, [-7, 0, 7, 0, 6, bladeLength - 10, 0, bladeLength, -6, bladeLength - 10], '#dfe9ff');
    line(c, [0, 7, 0, bladeLength - 14], '#9fb1da', 3);
    shine(c, -3.5, 20, 1.6, 12, 0, 0.9);
    box(c, -5, -22, 10, 20, 3, '#7a4a9e');
    line(c, [-4, -17, 4, -14], '#4d2c6b', 2);
    line(c, [-4, -10, 4, -7], '#4d2c6b', 2);
    c.beginPath();
    c.moveTo(-21, -2);
    c.quadraticCurveTo(0, -11, 21, -2);
    c.quadraticCurveTo(22, 6, 15, 6);
    c.quadraticCurveTo(0, 1, -15, 6);
    c.quadraticCurveTo(-22, 6, -21, -2);
    ink(c, '#ffc92e');
    oval(c, 0, -26, 7, 7, '#ffc92e');
    dot(c, 0, -26, 3.2, '#ff5a6e');
    dot(c, 0, -1, 2.6, '#53d6ff');
    c.restore();
  }

  /* ============================================================ scenery */
  /* Each entry is [width, height, anchorX, anchorY, draw(c, variant, random)] */

  function flowerHead(c, x, y, color, r = 4) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU;
      oval(c, x + Math.cos(a) * r, y + Math.sin(a) * r, r * 0.85, r * 0.85, color, 1.6);
    }
    dot(c, x, y, r * 0.7, color === '#ffd43b' ? '#e8802b' : '#ffd43b');
  }

  function crystalShard(c, x, y, w, h, color, lean) {
    const tipX = x + lean;
    poly(c, [x - w / 2, y, x - w / 2 + lean * 0.7, y - h * 0.72, tipX, y - h, x + w / 2 + lean * 0.7, y - h * 0.72, x + w / 2, y], color, 3);
    poly(c, [tipX, y - h + 2, x + w / 2 + lean * 0.7 - 2, y - h * 0.72, x + w / 2 - 2, y - 2, x + lean * 0.2, y - 2], shade(color, -0.2), 0);
    line(c, [x - w / 4 + lean * 0.2, y - h * 0.2, x - w / 4 + lean * 0.6, y - h * 0.66], 'rgba(255,255,255,0.75)', 2.4);
  }

  function mushroomCap(c, x, y, rx, ry, color) {
    c.beginPath();
    c.moveTo(x - rx, y);
    c.bezierCurveTo(x - rx, y - ry * 1.35, x + rx, y - ry * 1.35, x + rx, y);
    c.quadraticCurveTo(x, y + ry * 0.38, x - rx, y);
    ink(c, color, 3);
  }

  const CRYSTAL_COLORS = ['#5fe0ff', '#c78bff', '#ff7ac8', '#7dffb0'];
  const ROOF_COLORS = ['#ff6b6b', '#5aa9ff', '#9d7bff', '#43c7a8', '#ff9f43', '#ff7ab8'];
  const CAP_COLORS = ['#ff5f6d', '#b46cff', '#3fd0c9', '#ff9d3f'];

  const SCENERY = {
    tree: [104, 128, 52, 114, (c, v) => {
      const greens = ['#3fae5a', '#54bf55', '#2f9d6a', '#e58fc0'];
      const g = greens[v % 4];
      shadow(c, 0, 0, 32);
      box(c, -8, -38, 16, 39, 5, '#a2683f');
      line(c, [-2, -28, -2, -10], '#7e4d2e', 2.5);
      puff(c, [[-20, -52, 22], [20, -52, 22], [0, -74, 29], [0, -48, 25]], g);
      shine(c, -13, -86, 10, 6, -0.6, 0.45);
      dot(c, 17, -45, 10, shade(g, -0.12));
      dot(c, -22, -48, 6, shade(g, -0.12));
      if (v % 3 === 1) for (const [x, y] of [[-17, -62], [14, -72], [8, -46]]) oval(c, x, y, 4.5, 4.5, '#ff5a5f', 2);
    }],

    pine: [88, 128, 44, 114, (c, v) => {
      const g = ['#2e9c72', '#2b8a82', '#3c9a58'][v % 3];
      shadow(c, 0, 0, 27);
      box(c, -7, -20, 14, 21, 4, '#8d5836');
      for (const [base, w, h] of [[-14, 34, 38], [-38, 28, 34], [-62, 21, 34]]) {
        c.beginPath();
        c.moveTo(-w, base);
        c.quadraticCurveTo(-5, base - h * 0.45, 0, base - h);
        c.quadraticCurveTo(5, base - h * 0.45, w, base);
        c.quadraticCurveTo(0, base + 9, -w, base);
        ink(c, g);
      }
      shine(c, -8, -73, 3.5, 9, 0.55, 0.45);
    }],

    bush: [76, 58, 38, 48, (c, v) => {
      const g = ['#46b45c', '#62c152', '#32a070'][v % 3];
      shadow(c, 0, 0, 28);
      puff(c, [[-15, -12, 13], [15, -12, 13], [0, -20, 18], [0, -10, 14]], g);
      shine(c, -8, -29, 6, 3.5);
      if (v % 2 === 0) {
        const berry = v % 4 === 0 ? '#ff5a78' : '#7f7bff';
        for (const [x, y] of [[-13, -15], [6, -24], [13, -9], [-1, -8]]) oval(c, x, y, 3.2, 3.2, berry, 1.8);
      }
    }],

    rock: [68, 52, 34, 42, (c, v, r) => {
      shadow(c, 0, 0, 24);
      const f = ['#aaa6c4', '#9d9ab8', '#b8b0c8'][v % 3];
      poly(c, [-22, -2, -19, -17 - r() * 5, -6, -27 - r() * 6, 11, -24 - r() * 4, 21, -12, 21, -1, 5, 3, -12, 2], f);
      line(c, [2, -22, 6, -12, 14, -7], 'rgba(27,22,54,0.35)', 2);
      shine(c, -9, -18, 7, 3.6);
      if (v % 2) puff(c, [[16, -3, 6], [24, -1, 4]], '#55b552');
    }],

    flowers: [52, 42, 26, 34, (c, v) => {
      const colors = ['#ff6fae', '#ffd43b', '#ffffff', '#a98bff', '#ff8559', '#66d4ff'];
      shadow(c, 0, 0, 17, 5);
      [[-12, -13], [1, -22], [13, -11]].forEach(([x, y], i) => {
        line(c, [x * 0.5, -1, x, y], '#35853f', 3);
        flowerHead(c, x, y, colors[(v + (i === 1 ? 1 : 0)) % colors.length], i === 1 ? 4.6 : 3.8);
      });
      oval(c, -6, -2, 6, 3, '#48a850', 1.8, 0.4);
      oval(c, 7, -2, 6, 3, '#48a850', 1.8, -0.4);
    }],

    clump: [46, 36, 23, 28, (c, v) => {
      const g = ['#4fb34c', '#3fa461', '#8cc447'][v % 3];
      shadow(c, 0, 0, 15, 4);
      poly(c, [-16, 0, -17, -14, -9, -8, -5, -22, 1, -9, 9, -19, 9, -7, 17, -12, 15, 0], g, 2.5);
      shine(c, -6, -9, 2, 5, 0.3);
    }],

    stump: [56, 46, 28, 36, (c) => {
      shadow(c, 0, 0, 20);
      box(c, -14, -17, 28, 18, 5, '#a2683f');
      oval(c, 0, -17, 14, 7, '#e5b47c');
      oval(c, 0, -17, 8, 3.6, null, 1.6);
      oval(c, -16, -1, 5, 3.5, '#a2683f', 2.5);
      shine(c, -6, -20, 4, 1.8, 0);
    }],

    shroomSmall: [48, 42, 24, 34, (c, v) => {
      const cap = CAP_COLORS[v % 4];
      shadow(c, 0, 0, 15, 5);
      glow(c, 0, -14, 22, cap, 0.35);
      box(c, -5, -15, 10, 16, 4, '#fff0d8', 2.5);
      mushroomCap(c, 0, -13, 15, 13, cap);
      dot(c, -6, -19, 2.6, '#ffffff');
      dot(c, 5, -17, 2, '#ffffff');
      shine(c, -3, -23, 4, 2);
    }],

    shroomBig: [140, 160, 70, 144, (c, v) => {
      const cap = CAP_COLORS[v % 4];
      shadow(c, 0, 0, 40);
      glow(c, 0, -80, 68, cap, 0.35);
      c.beginPath();
      c.moveTo(-14, 0);
      c.quadraticCurveTo(-5, -40, -11, -74);
      c.lineTo(11, -74);
      c.quadraticCurveTo(6, -40, 15, 0);
      c.quadraticCurveTo(0, 6, -14, 0);
      ink(c, '#fbead0');
      line(c, [-3, -56, -4, -24], 'rgba(160,110,90,0.35)', 3);
      mushroomCap(c, 0, -68, 56, 54, cap);
      for (const [x, y, rx] of [[-28, -88, 9], [4, -105, 11], [30, -84, 8], [-4, -78, 6]]) oval(c, x, y, rx, rx * 0.75, '#fff6e8', 2.2);
      shine(c, -24, -104, 11, 6);
    }],

    shroomHouse: [160, 170, 80, 154, (c, v) => {
      const cap = CAP_COLORS[v % 4];
      shadow(c, 0, 0, 56);
      c.beginPath();
      c.moveTo(-38, 0);
      c.quadraticCurveTo(-44, -45, -30, -74);
      c.lineTo(30, -74);
      c.quadraticCurveTo(44, -45, 38, 0);
      c.quadraticCurveTo(0, 8, -38, 0);
      ink(c, '#fbead0');
      c.beginPath();
      c.moveTo(-13, 2);
      c.lineTo(-13, -26);
      c.arc(0, -26, 13, Math.PI, 0);
      c.lineTo(13, 2);
      c.closePath();
      ink(c, '#9a6040');
      dot(c, 7, -14, 2.4, '#ffd43b');
      for (const x of [-25, 26]) {
        glow(c, x, -42, 18, '#ffd86a', 0.7);
        oval(c, x, -42, 8, 8, '#ffe58a');
        line(c, [x - 7, -42, x + 7, -42], OUTLINE, 2);
        line(c, [x, -49, x, -35], OUTLINE, 2);
      }
      mushroomCap(c, 0, -68, 70, 62, cap);
      for (const [x, y, rx] of [[-36, -90, 11], [2, -113, 13], [38, -88, 10], [-6, -82, 7]]) oval(c, x, y, rx, rx * 0.75, '#fff6e8', 2.2);
      shine(c, -32, -112, 12, 7);
    }],

    palm: [150, 160, 75, 146, (c, v) => {
      const lean = v % 2 ? 1 : -1;
      shadow(c, 0, 0, 28);
      c.beginPath();
      c.moveTo(-8, 0);
      c.quadraticCurveTo(lean * 2, -50, lean * 16 - 5, -96);
      c.lineTo(lean * 16 + 5, -96);
      c.quadraticCurveTo(lean * 14, -50, 8, 0);
      c.quadraticCurveTo(0, 4, -8, 0);
      ink(c, '#c28a52');
      for (let i = 1; i < 6; i++) {
        const k = i / 6;
        line(c, [lean * 14 * k * k - 6, -96 * k, lean * 14 * k * k + 6, -96 * k - 3], '#8f5f38', 2.2);
      }
      const tx = lean * 16;
      for (const [dx, dy] of [[-52, 12], [50, 14], [-40, -22], [40, -24], [-2, -36]]) {
        c.beginPath();
        c.moveTo(tx, -96);
        c.quadraticCurveTo(tx + dx * 0.5, -96 + dy - 22, tx + dx, -96 + dy);
        c.quadraticCurveTo(tx + dx * 0.45, -96 + dy + 2, tx, -90);
        c.closePath();
        ink(c, '#3fbf66');
      }
      oval(c, tx - 7, -90, 7, 7, '#a96a40');
      oval(c, tx + 7, -89, 7, 7, '#a96a40');
      shine(c, tx - 20, -108, 9, 3, -0.5);
    }],

    umbrella: [100, 100, 50, 90, (c, v) => {
      const color = ['#ff5f6d', '#4aa8ff', '#ffb02e'][v % 3];
      shadow(c, 8, 0, 36);
      box(c, -34, -8, 40, 11, 5, shade(color, 0.45), 2.5);
      beam(c, 6, -2, 0, -58, 4, '#e8e3f5');
      c.save();
      c.beginPath();
      c.moveTo(-40, -52);
      c.bezierCurveTo(-36, -92, 38, -92, 40, -52);
      for (let i = 3; i >= 0; i--) c.quadraticCurveTo(-40 + i * 20 + 10, -62, -40 + i * 20, -52);
      c.closePath();
      c.fillStyle = color;
      c.fill();
      c.clip();
      poly(c, [0, -84, -22, -50, -3, -50], '#ffffff', 0);
      poly(c, [0, -84, 17, -50, 36, -50], '#ffffff', 0);
      c.restore();
      c.beginPath();
      c.moveTo(-40, -52);
      c.bezierCurveTo(-36, -92, 38, -92, 40, -52);
      for (let i = 3; i >= 0; i--) c.quadraticCurveTo(-40 + i * 20 + 10, -62, -40 + i * 20, -52);
      c.closePath();
      ink(c, null);
      oval(c, 0, -82, 4, 4, color, 2.5);
      shine(c, -22, -70, 8, 4);
    }],

    shell: [36, 32, 18, 24, (c, v) => {
      shadow(c, 0, 0, 11, 4);
      if (v % 2) {
        c.beginPath();
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * TAU - Math.PI / 2;
          const d = i % 2 ? 5 : 12;
          c.lineTo(Math.cos(a) * d, -9 + Math.sin(a) * d * 0.85);
        }
        c.closePath();
        ink(c, '#ff8a5c', 2.5);
        dot(c, 0, -9, 2, '#ffd0b8');
      } else {
        c.beginPath();
        c.moveTo(-4, 0);
        c.quadraticCurveTo(-17, -12, -7, -16);
        c.quadraticCurveTo(0, -21, 7, -16);
        c.quadraticCurveTo(17, -12, 4, 0);
        c.closePath();
        ink(c, '#ffc2d8', 2.5);
        for (const x of [-7, 0, 7]) line(c, [0, -2, x, -13], '#e585ab', 1.6);
      }
    }],

    ball: [38, 40, 19, 32, (c) => {
      shadow(c, 0, 0, 13, 4.5);
      oval(c, 0, -12, 13, 13, '#ffffff', 0);
      c.save();
      c.beginPath();
      c.arc(0, -12, 13, 0, TAU);
      c.clip();
      poly(c, [0, -12, -18, -22, -6, -30], '#ff5f6d', 0);
      poly(c, [0, -12, 18, -18, 16, 2], '#4aa8ff', 0);
      poly(c, [0, -12, -2, 6, -18, -2], '#ffcc33', 0);
      c.restore();
      oval(c, 0, -12, 13, 13, null);
      shine(c, -5, -18, 3.5, 2.4, -0.6, 0.85);
    }],

    boat: [130, 100, 65, 70, (c) => {
      c.beginPath();
      c.ellipse(0, 4, 52, 11, 0, 0, TAU);
      c.fillStyle = 'rgba(255,255,255,0.45)';
      c.fill();
      beam(c, 0, -10, 0, -58, 4, '#8d5836');
      poly(c, [4, -57, 36, -22, 4, -18], '#fff3e0');
      poly(c, [0, -60, -16, -54, 0, -48], '#ff5f6d', 2.5);
      c.beginPath();
      c.moveTo(-48, -16);
      c.lineTo(48, -16);
      c.quadraticCurveTo(38, 8, 22, 8);
      c.lineTo(-24, 8);
      c.quadraticCurveTo(-40, 6, -48, -16);
      ink(c, '#d0834a');
      line(c, [-40, -6, 40, -6], '#8c5a35', 2.5);
      shine(c, -28, -11, 9, 2.4, 0);
    }],

    lighthouse: [130, 230, 65, 212, (c) => {
      shadow(c, 0, 0, 48);
      box(c, -34, -16, 68, 18, 7, '#9d9ab8');
      poly(c, [-27, -14, -18, -138, 18, -138, 27, -14], '#fff6ea');
      for (const [a, b] of [[-44, -68], [-98, -118]]) {
        const w = (y) => 27 - ((-14 - y) / 124) * 9;
        poly(c, [-w(a), a, -w(b), b, w(b), b, w(a), a], '#ff5f6d');
      }
      box(c, -9, -36, 18, 24, 8, '#9a6040');
      oval(c, 0, -82, 6, 7, '#7fd4ff');
      box(c, -27, -148, 54, 11, 4, '#544a86');
      glow(c, 0, -164, 46, '#ffe27a', 0.85);
      box(c, -15, -176, 30, 29, 5, '#ffe27a');
      line(c, [0, -174, 0, -150], OUTLINE, 2.5);
      poly(c, [-23, -175, 0, -200, 23, -175], '#ff5f6d');
      oval(c, 0, -201, 4, 4, '#ffc92e', 2.5);
      shine(c, -11, -110, 3.5, 18, 0.05, 0.7);
    }],

    bell: [80, 100, 40, 88, (c) => {
      shadow(c, 0, 0, 28);
      beam(c, -23, 0, -23, -62, 7, '#a2683f');
      beam(c, 23, 0, 23, -62, 7, '#a2683f');
      beam(c, -29, -63, 29, -63, 8, '#8c5a35');
      line(c, [0, -60, 0, -52], OUTLINE, 4);
      c.beginPath();
      c.moveTo(-15, -26);
      c.quadraticCurveTo(-11, -30, -11, -42);
      c.bezierCurveTo(-10, -56, 10, -56, 11, -42);
      c.quadraticCurveTo(11, -30, 15, -26);
      c.closePath();
      ink(c, '#ffc92e');
      oval(c, 0, -22, 4, 4, '#e89a12', 2.5);
      shine(c, -5, -43, 2.8, 7, 0.15, 0.7);
    }],

    pumpkin: [54, 48, 27, 38, (c, v) => {
      const o = ['#ff9626', '#ff7f2a', '#ffb02e'][v % 3];
      shadow(c, 0, 0, 20);
      oval(c, -9, -13, 11, 13, o);
      oval(c, 9, -13, 11, 13, o);
      oval(c, 0, -13, 11, 15, o);
      box(c, -3, -34, 6, 9, 2, '#5f8f3a', 2.5);
      oval(c, 9, -28, 6, 3, '#62b552', 2, -0.4);
      shine(c, -9, -19, 3, 5.5, 0.3);
    }],

    hay: [68, 56, 34, 46, (c) => {
      shadow(c, 0, 0, 28);
      box(c, -25, -32, 50, 33, 12, '#f2c94c');
      for (const x of [-11, 11]) line(c, [x, -30, x, -1], '#c2502f', 3.5);
      for (const [x, y] of [[-18, -22], [0, -10], [3, -25], [17, -14], [-15, -7]]) line(c, [x, y, x + 5, y - 2], '#c99a2a', 2);
      shine(c, -14, -26, 7, 3, -0.2);
    }],

    scarecrow: [90, 116, 45, 104, (c) => {
      shadow(c, 0, 0, 22);
      beam(c, 0, 0, 0, -52, 6, '#8c5a35');
      beam(c, -32, -52, 32, -52, 5, '#8c5a35');
      for (const s of [-1, 1]) for (const d of [-4, 2, 7]) line(c, [s * 33, -52, s * 41, -52 + d], '#e8bd3f', 2.5);
      poly(c, [-24, -58, 24, -58, 14, -47, 17, -22, 0, -28, -17, -22, -14, -47], '#6f8fe0');
      box(c, -4, -44, 11, 10, 2, '#ff8a5c', 2);
      oval(c, 0, -70, 16, 15, '#f4d995');
      dot(c, -6, -72, 2.6, OUTLINE);
      dot(c, 6, -72, 2.6, OUTLINE);
      line(c, [-6, -63, -2, -61, 2, -64, 6, -62], OUTLINE, 2);
      oval(c, 0, -82, 25, 7, '#b4782f');
      box(c, -13, -98, 26, 17, 7, '#c98c3c');
      c.fillStyle = '#c2502f';
      c.fillRect(-11.5, -87, 23, 4);
      shine(c, -7, -93, 4, 3);
    }],

    fenceH: [48, 40, 24, 30, (c) => {
      shadow(c, 0, 0, 22, 4);
      box(c, -22, -18, 44, 6, 3, '#e0a96d', 2.5);
      box(c, -22, -8, 44, 6, 3, '#e0a96d', 2.5);
      box(c, -17, -24, 9, 26, 4, '#c98a52', 2.5);
      box(c, 8, -24, 9, 26, 4, '#c98a52', 2.5);
    }],

    fenceV: [24, 68, 12, 56, (c) => {
      shadow(c, 0, 0, 7, 5);
      box(c, -3, -48, 6, 40, 3, '#e0a96d', 2.5);
      box(c, -5, -24, 10, 26, 4, '#c98a52', 2.5);
    }],

    barn: [210, 190, 105, 172, (c) => {
      shadow(c, 0, 0, 98, 22);
      poly(c, [-80, 0, -80, -78, 0, -124, 80, -78, 80, 0], '#e0564a');
      for (const x of [-60, -40, 40, 60]) line(c, [x, -72, x, -5], '#b23a38', 2.5);
      poly(c, [-94, -74, -62, -118, 0, -146, 62, -118, 94, -74, 80, -68, 54, -106, 0, -130, -54, -106, -80, -68], '#6b5a9e');
      box(c, -30, -58, 60, 59, 5, '#fff0d8');
      box(c, -25, -53, 50, 53, 3, '#9a4a3c', 2.5);
      line(c, [-24, -52, 24, -2], '#fff0d8', 4);
      line(c, [24, -52, -24, -2], '#fff0d8', 4);
      line(c, [0, -52, 0, -1], OUTLINE, 2.5);
      glow(c, 0, -92, 26, '#ffd86a', 0.6);
      oval(c, 0, -92, 14, 14, '#ffe58a');
      line(c, [-13, -92, 13, -92], OUTLINE, 2.5);
      line(c, [0, -105, 0, -79], OUTLINE, 2.5);
      shine(c, -48, -112, 18, 4.5, -0.55);
    }],

    windmill: [150, 210, 75, 192, (c) => {
      shadow(c, 0, 0, 52);
      poly(c, [-40, 0, -25, -126, 25, -126, 40, 0], '#f4e2c4');
      for (const [x, y] of [[-20, -30], [12, -52], [-12, -82], [14, -18]]) box(c, x, y, 13, 8, 3, '#dcc49c', 2);
      c.beginPath();
      c.moveTo(-32, -122);
      c.quadraticCurveTo(0, -176, 32, -122);
      c.closePath();
      ink(c, '#7b5fc4');
      box(c, -12, -30, 24, 31, 11, '#9a6040');
      oval(c, 0, -70, 9, 9, '#7fd4ff');
      shine(c, -17, -92, 4, 22, 0.12);
    }],

    sunflower: [48, 78, 24, 70, (c) => {
      shadow(c, 0, 0, 12, 4);
      beam(c, 0, 0, 0, -40, 3.5, '#4a9c3f');
      oval(c, -9, -19, 9, 4.5, '#57ae48', 2.2, 0.5);
      oval(c, 9, -27, 9, 4.5, '#57ae48', 2.2, -0.5);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU;
        oval(c, Math.cos(a) * 11, -47 + Math.sin(a) * 11, 7, 4.5, '#ffd43b', 2, a);
      }
      oval(c, 0, -47, 8.5, 8.5, '#8a5134', 2.5);
      shine(c, -3, -50, 2.6, 1.8);
    }],

    crystal: [80, 92, 40, 78, (c, v) => {
      const color = CRYSTAL_COLORS[v % 4];
      shadow(c, 0, 0, 27);
      glow(c, 0, -30, 40, color, 0.5);
      crystalShard(c, -13, -3, 14, 34, color, -9);
      crystalShard(c, 14, -3, 15, 40, color, 8);
      crystalShard(c, 0, 0, 19, 58, color, 1);
      puff(c, [[-14, -2, 6], [0, 0, 7], [15, -2, 6]], '#8f8ab0');
    }],

    crystalBig: [150, 180, 75, 164, (c) => {
      shadow(c, 0, 0, 56, 18);
      box(c, -48, -18, 96, 22, 10, '#8f86b8');
      glow(c, 0, -78, 76, '#7fd4ff', 0.55);
      crystalShard(c, -26, -14, 24, 72, '#c78bff', -16);
      crystalShard(c, 27, -14, 25, 82, '#ff7ac8', 15);
      crystalShard(c, 0, -12, 36, 130, '#5fe0ff', 2);
      crystalShard(c, -33, -6, 14, 30, '#7dffb0', -8);
      crystalShard(c, 34, -6, 14, 28, '#7dffb0', 8);
      shine(c, -28, -9, 12, 3, 0);
    }],

    mineCart: [90, 74, 45, 62, (c, v) => {
      shadow(c, 0, 0, 36);
      const gems = CRYSTAL_COLORS[v % 4];
      for (const [x, y] of [[-16, -35], [0, -40], [15, -34]]) gemShape(c, x, y, 0.85, gems);
      poly(c, [-30, -34, 30, -34, 23, -9, -23, -9], '#7d779e');
      box(c, -32, -37, 64, 8, 3, '#a29cc0', 2.5);
      for (const x of [-16, 16]) {
        oval(c, x, -7, 8, 8, '#4a4270');
        dot(c, x, -7, 2.5, '#cfc9ea');
      }
      shine(c, -17, -23, 7, 3, -0.2);
    }],

    mineGate: [240, 190, 120, 172, (c) => {
      shadow(c, 0, 2, 112, 20);
      puff(c, [[-72, -32, 40], [-52, -78, 36], [-10, -104, 42], [38, -90, 40], [70, -48, 42], [78, -18, 26], [-86, -14, 22], [0, -60, 50]], '#918baf');
      for (const [x, y, rx] of [[-68, -62, 14], [28, -112, 12], [72, -52, 11]]) shine(c, x, y, rx, rx * 0.5, -0.5, 0.35);
      c.beginPath();
      c.moveTo(-36, 4);
      c.lineTo(-36, -42);
      c.quadraticCurveTo(0, -80, 36, -42);
      c.lineTo(36, 4);
      c.closePath();
      ink(c, '#2a2150');
      glow(c, 0, -20, 34, '#7fd4ff', 0.55);
      beam(c, -37, 0, -37, -54, 8, '#b4763f');
      beam(c, 37, 0, 37, -54, 8, '#b4763f');
      beam(c, -45, -57, 45, -57, 10, '#c98a52');
      crystalShard(c, -64, -2, 14, 36, '#5fe0ff', -7);
      crystalShard(c, 66, -2, 13, 30, '#c78bff', 7);
      crystalShard(c, 22, -104, 12, 28, '#ff7ac8', 6);
    }],

    lantern: [80, 110, 40, 96, (c) => {
      shadow(c, 0, 0, 13, 5);
      beam(c, 0, 0, 0, -58, 5, '#8c5a35');
      beam(c, 0, -57, 14, -57, 4, '#8c5a35');
      glow(c, 14, -43, 30, '#ffd86a', 0.8);
      box(c, 7, -53, 14, 19, 5, '#ffe27a', 2.5);
      box(c, 6, -56, 16, 5, 2, '#544a86', 2);
      shine(c, 11, -46, 2, 4.5, 0, 0.8);
    }],

    lamp: [90, 130, 45, 114, (c, v) => {
      const light = ['#ffe27a', '#b9f2ff', '#ffc2f0'][v % 3];
      shadow(c, 0, 0, 15, 5.5);
      box(c, -9, -8, 18, 10, 4, '#544a86');
      beam(c, 0, -6, 0, -64, 5, '#6b5f9e');
      glow(c, 0, -78, 42, light, 0.75);
      oval(c, 0, -76, 13, 14, light);
      poly(c, [-16, -86, 0, -100, 16, -86], '#544a86');
      shine(c, -5, -80, 3.5, 5, 0.3, 0.85);
    }],

    crate: [56, 60, 28, 48, (c) => {
      shadow(c, 0, 0, 24);
      box(c, -19, -37, 38, 39, 5, '#d89d64');
      box(c, -13, -31, 26, 27, 2, '#c4854f', 2);
      line(c, [-12, -30, 12, -5], '#8c5a35', 3.5);
      shine(c, -10, -34, 6, 1.8, 0);
    }],

    barrel: [50, 62, 25, 50, (c) => {
      shadow(c, 0, 0, 20);
      box(c, -16, -38, 32, 40, 11, '#c4854f');
      for (const y of [-30, -8]) line(c, [-15, y, 15, y], '#6b5f9e', 4.5);
      oval(c, 0, -37, 13, 5, '#e0a96d', 2.5);
      shine(c, -8, -20, 2.8, 8, 0);
    }],

    house: [180, 180, 90, 162, (c, v) => {
      const roof = ROOF_COLORS[v % ROOF_COLORS.length];
      shadow(c, 0, 0, 84, 18);
      box(c, 30, -124, 17, 36, 4, '#a8847a');
      box(c, -62, -74, 124, 75, 9, '#fff1d6');
      for (const x of [-48, 22]) {
        box(c, x, -52, 27, 25, 7, '#8fdcff', 2.5);
        line(c, [x + 13.5, -50, x + 13.5, -29], OUTLINE, 2);
        line(c, [x + 2, -39.5, x + 25, -39.5], OUTLINE, 2);
        box(c, x - 2, -27, 31, 6, 3, '#a2683f', 2);
        for (const fx of [4, 13, 22]) dot(c, x + fx, -28, 3.2, '#ff6fae');
      }
      c.beginPath();
      c.moveTo(-13, 1);
      c.lineTo(-13, -30);
      c.arc(0, -30, 13, Math.PI, 0);
      c.lineTo(13, 1);
      c.closePath();
      ink(c, '#b06c42');
      dot(c, 7, -17, 2.4, '#ffd43b');
      c.beginPath();
      c.moveTo(-76, -66);
      c.quadraticCurveTo(-50, -90, -34, -122);
      c.quadraticCurveTo(0, -140, 34, -122);
      c.quadraticCurveTo(50, -90, 76, -66);
      c.quadraticCurveTo(0, -80, -76, -66);
      ink(c, roof);
      for (const [y, w] of [[-90, 44], [-108, 30]]) {
        c.beginPath();
        c.moveTo(-w, y);
        c.quadraticCurveTo(0, y - 9, w, y);
        c.strokeStyle = shade(roof, -0.22);
        c.lineWidth = 3;
        c.stroke();
      }
      shine(c, -33, -108, 7, 15, 0.7);
    }],

    bench: [86, 60, 43, 46, (c) => {
      shadow(c, 0, 0, 36, 9);
      for (const x of [-28, 28]) box(c, x - 4, -30, 8, 31, 3, '#544a86', 2.5);
      box(c, -37, -34, 74, 10, 5, '#d89d64');
      box(c, -37, -18, 74, 11, 5, '#e8b377');
      shine(c, -24, -31, 8, 2, 0);
    }],

    planter: [62, 64, 31, 52, (c, v) => {
      shadow(c, 0, 0, 24);
      puff(c, [[-11, -26, 10], [11, -26, 10], [0, -33, 12]], '#46b45c');
      const color = ['#ff6fae', '#ffd43b', '#a98bff', '#ff8559'][v % 4];
      flowerHead(c, -12, -29, color, 4);
      flowerHead(c, 1, -40, color, 4.4);
      flowerHead(c, 12, -28, color, 4);
      poly(c, [-21, -21, 21, -21, 15, 1, -15, 1], '#c9bff0');
      box(c, -23, -24, 46, 8, 4, '#ddd5fa', 2.5);
      shine(c, -11, -9, 3, 6, 0.2);
    }],

    signpost: [86, 92, 43, 80, (c) => {
      shadow(c, 0, 0, 18);
      beam(c, 0, 0, 0, -54, 7, '#8c5a35');
      poly(c, [-30, -62, 22, -62, 33, -52, 22, -42, -30, -42], '#e8b377');
      poly(c, [28, -40, -20, -40, -31, -31, -20, -22, 28, -22], '#d89d64');
      line(c, [-20, -52, 12, -52], '#8c5a35', 3.5);
      line(c, [-16, -31, 18, -31], '#8c5a35', 3.5);
      shine(c, -18, -58, 7, 1.8, 0);
    }],

    swordStone: [130, 176, 65, 148, (c) => {
      shadow(c, 0, 4, 58, 20);
      oval(c, 0, -3, 55, 21, '#a99fd0');
      oval(c, 0, -9, 48, 17, '#cfc6ee', 2.5);
      glow(c, 0, -72, 60, '#ffe9a0', 0.55);
      sword(c, 0, -76, 1.15, 0, 56);
      poly(c, [-31, -8, -26, -30, -11, -40, 3, -34, 17, -42, 29, -24, 32, -8, 14, 0, -14, 0], '#9d98b8');
      line(c, [-11, -38, -6, -22, -13, -10], 'rgba(27,22,54,0.4)', 2);
      puff(c, [[-23, -9, 7], [-13, -4, 5]], '#55b552');
      puff(c, [[24, -10, 6], [16, -5, 4]], '#55b552');
      shine(c, -17, -28, 6, 4);
    }],

    well: [120, 136, 60, 114, (c) => {
      shadow(c, 0, 2, 46, 15);
      beam(c, -33, -22, -33, -76, 7, '#a2683f');
      beam(c, 33, -22, 33, -76, 7, '#a2683f');
      c.beginPath();
      c.moveTo(-38, -22);
      c.lineTo(-38, -4);
      c.quadraticCurveTo(0, 20, 38, -4);
      c.lineTo(38, -22);
      ink(c, '#a7a1c4');
      for (const [x, y] of [[-26, -8], [-5, -2], [17, -6]]) box(c, x, y, 15, 8, 3, '#c2bdda', 2);
      oval(c, 0, -22, 38, 13, '#c9c3e2');
      oval(c, 0, -22, 27, 8, '#47a8e6', 2.5);
      shine(c, -9, -24, 8, 2.4, 0, 0.8);
      beam(c, -34, -66, 34, -66, 5, '#8c5a35');
      poly(c, [-50, -72, 0, -104, 50, -72], '#ff6b6b');
      line(c, [0, -64, 0, -46], OUTLINE, 2);
      box(c, -8, -48, 16, 13, 3, '#c4854f', 2.5);
      shine(c, -22, -84, 12, 3.5, -0.56);
    }],

    wardrobe: [110, 132, 55, 114, (c) => {
      shadow(c, 0, 0, 46);
      beam(c, -39, 0, -39, -88, 6, '#8c5a35');
      beam(c, 39, 0, 39, -88, 6, '#8c5a35');
      oval(c, 0, -46, 25, 36, '#ffc92e');
      oval(c, 0, -46, 19, 30, '#bfeeff', 2.5);
      line(c, [-9, -56, 4, -70], 'rgba(255,255,255,0.9)', 4);
      line(c, [-8, -44, 0, -52], 'rgba(255,255,255,0.7)', 2.5);
      box(c, -14, -11, 28, 12, 4, '#a2683f', 2.5);
      for (let i = 0; i < 6; i++) {
        c.beginPath();
        c.moveTo(-48 + i * 16, -90);
        c.lineTo(-32 + i * 16, -90);
        c.arc(-40 + i * 16, -88, 8, 0, Math.PI);
        c.closePath();
        ink(c, i % 2 ? '#ffffff' : '#a07cff', 2.5);
      }
      box(c, -48, -102, 96, 14, 6, '#a07cff');
      star(c, 0, -95, 6, '#ffe266', 5, 0.45);
      hat(c, -30, -4, 'wizard');
      hat(c, 33, -4, 'cap', 1);
    }],

    stall: [140, 132, 70, 112, (c, v) => {
      const color = ['#ff5f6d', '#4aa8ff', '#a07cff'][v % 3];
      shadow(c, 0, 0, 62, 15);
      beam(c, -45, -4, -45, -72, 6, '#8c5a35');
      beam(c, 45, -4, 45, -72, 6, '#8c5a35');
      box(c, -50, -33, 100, 34, 7, '#d89d64');
      for (const x of [-26, 0, 26]) line(c, [x, -28, x, -5], '#a86f42', 2.5);
      const goods = v % 2 ? ['#ff9626', '#7fe06b', '#ff5f6d'] : ['#4fe3ff', '#ff86cf', '#ffd23f'];
      for (let i = 0; i < 7; i++) oval(c, -36 + i * 12, -37 - (i % 2) * 3, 6.5, 6.5, goods[i % 3], 2.2);
      for (let i = 0; i < 6; i++) {
        c.beginPath();
        c.moveTo(-54 + i * 18, -90);
        c.lineTo(-36 + i * 18, -90);
        c.lineTo(-36 + i * 18, -74);
        c.arc(-45 + i * 18, -74, 9, 0, Math.PI);
        c.closePath();
        ink(c, i % 2 ? '#ffffff' : color, 2.5);
      }
      poly(c, [-54, -90, -40, -104, 40, -104, 54, -90], color);
      shine(c, -27, -98, 13, 2.6, 0);
    }],

    plazaTree: [104, 134, 52, 112, (c, v, r) => {
      oval(c, 0, -1, 36, 15, '#a99fd0');
      oval(c, 0, -3, 28, 10, '#8a5a3c', 2.5);
      c.save();
      c.translate(0, -3);
      SCENERY.tree[4](c, v, r);
      c.restore();
    }],

    pennant: [64, 136, 20, 122, (c, v) => {
      const color = GAME_FLAGS[v % GAME_FLAGS.length];
      shadow(c, 0, 0, 12, 4.5);
      beam(c, 0, 0, 0, -102, 4.5, '#cfc6ee');
      oval(c, 0, -106, 5.5, 5.5, '#ffc92e', 2.5);
      poly(c, [3, -98, 35, -94, 29, -76, 35, -58, 3, -62], color);
      star(c, 17, -78, 7, '#ffffff', 5, 0.45);
      shine(c, 9, -90, 4, 2, 0.1);
    }],

    pillar: [70, 140, 35, 124, (c, v) => {
      shadow(c, 0, 0, 26);
      box(c, -21, -13, 42, 15, 5, '#b3a6e0');
      box(c, -13, -88, 26, 77, 4, '#e2d8f8');
      for (const x of [-5, 5]) line(c, [x, -82, x, -18], '#b6a5de', 2.5);
      box(c, -20, -99, 40, 13, 5, '#cdc0f2');
      const color = CRYSTAL_COLORS[v % 4];
      glow(c, 0, -112, 26, color, 0.8);
      gemShape(c, 0, -111, 0.95, color);
      shine(c, -8, -55, 2.2, 20, 0, 0.7);
    }],
  };
  const GAME_FLAGS = ['#ff6b5e', '#45d3ff', '#ffc53d', '#72e06a', '#a98bff', '#ff86cf'];

  const spriteCache = new Map();

  // Returns a cached picture of a piece of scenery at the given resolution.
  function sprite(kind, variant = 0, res = 2) {
    const key = `${kind}|${variant}|${res}`;
    let entry = spriteCache.get(key);
    if (!entry) {
      const [w, h, ax, ay, draw] = SCENERY[kind];
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(w * res);
      canvas.height = Math.ceil(h * res);
      const c = canvas.getContext('2d');
      c.scale(res, res);
      c.translate(ax, ay);
      draw(c, variant, rng(variant * 97 + 13));
      entry = { canvas, w: canvas.width / res, h: canvas.height / res, ax, ay };
      spriteCache.set(key, entry);
    }
    return entry;
  }

  // Draw a piece of scenery so that it stands on (x, y).
  function stamp(c, kind, variant, x, y, res = 2) {
    const s = sprite(kind, variant, res);
    c.drawImage(s.canvas, x - s.ax, y - s.ay, s.w, s.h);
  }

  function clearCache() {
    spriteCache.clear();
  }

  /* ------------------------------------------------------- moving scenery */

  // Sails for the windmill sprite; (x, y) is the windmill's ground point.
  function windmillSails(c, x, y, t) {
    c.save();
    c.translate(x, y - 126);
    c.rotate(t * 0.7);
    for (let i = 0; i < 4; i++) {
      c.rotate(Math.PI / 2);
      beam(c, 0, 0, 0, -66, 4, '#8c5a35');
      box(c, 3, -68, 22, 46, 5, '#fff3e0');
      line(c, [5, -53, 23, -53], '#c9a77c', 2);
      line(c, [5, -38, 23, -38], '#c9a77c', 2);
    }
    oval(c, 0, 0, 9, 9, '#ffc92e');
    shine(c, -3, -3, 3, 2);
    c.restore();
  }

  // The springy mushroom. squash goes from 0 (resting) to 1 (flattened).
  function bouncyCap(c, x, y, t, squash = 0) {
    shadow(c, x, y, 42);
    glow(c, x, y - 30, 56, '#ff86cf', 0.4 + Math.sin(t * 2.5) * 0.1);
    const drop = squash * 14;
    box(c, x - 17, y - 24 + drop, 34, 26 - drop, 9, '#fbead0');
    mushroomCap(c, x, y - 20 + drop, 40 + squash * 8, 30 - squash * 12, '#ff6fb5');
    oval(c, x - 17, y - 33 + drop, 7, 5, '#fff6e8', 2.2);
    oval(c, x + 13, y - 39 + drop, 8, 5.5, '#fff6e8', 2.2);
    oval(c, x + 24, y - 27 + drop, 4.5, 3.4, '#fff6e8', 2);
    shine(c, x - 8, y - 44 + drop, 8, 3.5, -0.25);
  }

  // A glowing magic circle lying flat on the ground.
  function runeCircle(c, x, y, radius, t, color = '#b58cff') {
    c.save();
    c.translate(x, y);
    c.scale(1, 0.55);
    glow(c, 0, 0, radius * 1.15, color, 0.3 + Math.sin(t * 1.6) * 0.08);
    for (const [r, width] of [[radius, 5], [radius * 0.68, 3]]) {
      c.beginPath();
      c.arc(0, 0, r, 0, TAU);
      c.strokeStyle = alpha(color, 0.85);
      c.lineWidth = width;
      c.stroke();
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + t * 0.25;
      star(c, Math.cos(a) * radius * 0.84, Math.sin(a) * radius * 0.84, 9, '#ffffff');
    }
    star(c, 0, 0, radius * 0.5, alpha(color, 0.7), 4, 0.22);
    c.restore();
  }

  // A small floating island, for the distant sky. Drawn around (x, y).
  function islet(c, x, y, s, seed = 1) {
    const r = rng(seed);
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    poly(c, [-70, 0, 70, 0, 52, 24 + r() * 8, 26, 34, 8, 66 + r() * 16, -12, 40, -40, 34 + r() * 8, -58, 16], '#8b5235');
    poly(c, [-56, 6, -10, 8, -22, 30, -44, 22], '#a96a40', 0);
    oval(c, 0, 0, 72, 17, '#7bcd63');
    oval(c, -12, -3, 38, 7, '#90dc76', 0);
    const things = ['tree', 'pine', 'bush', 'crystal', 'shroomSmall'];
    for (const dx of [-36, 4, 40]) {
      const kind = things[(r() * things.length) | 0];
      c.save();
      c.translate(dx, 2 + r() * 6);
      c.scale(0.62, 0.62);
      SCENERY[kind][4](c, (r() * 4) | 0, r);
      c.restore();
    }
    c.restore();
  }

  return {
    OUTLINE, TILE, FONT, GEM_COLORS, CRYSTAL_COLORS,
    rng, hash, shade, alpha,
    ink, roundPath, box, oval, dot, poly, line, beam, puff, shadow, shine, glow, star,
    label, textWidth, bubble, keycap, prompt, banner, coin,
    tile, shore, shimmer, edge, roundCorner, cliff, sky, runeCircle,
    character, hat, sword,
    gem, gemShape, portal,
    sprite, stamp, clearCache, windmillSails, bouncyCap, islet,
  };
})();
