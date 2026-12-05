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
  // style (optional): { bg, fg, glow, square, glitch } from a bought chat bubble.
  function bubble(c, text, x, y, style = null) {
    c.save();
    c.font = `600 14px ${FONT}`;
    const lines = wrap(c, text, 180);
    const w = Math.max(36, ...lines.map((l) => c.measureText(l).width)) + 22;
    const h = lines.length * 17 + 13;
    speechPath(c, x, y, w, h, style && style.square ? 3 : 12);
    if (style && style.glow) {
      c.shadowColor = style.fg;
      c.shadowBlur = 12;
    }
    ink(c, style ? style.bg : '#ffffff', 3);
    c.shadowBlur = 0;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    lines.forEach((l, i) => {
      const ty = y - h - 9 + 15.5 + i * 17;
      if (style && style.glitch) {
        c.fillStyle = '#ff2f7a';
        c.fillText(l, x - 1.5, ty);
        c.fillStyle = '#2fe8ff';
        c.fillText(l, x + 1.5, ty);
      }
      c.fillStyle = style ? style.fg : OUTLINE;
      c.fillText(l, x, ty);
    });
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

  // Glowing name sign, used above the game gates.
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
    meadow: ['#6fae62', '#68a65c', '#4c8a45'],
    park: ['#76b25a', '#6faa54', '#52903f'],
    frost: ['#93bda4', '#8bb59d', '#6e987f'],
    farm: ['#9aae56', '#93a650', '#748a3c'],
    cove: ['#72b070', '#6ba869', '#4f8e4f'],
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
        const petal = ['#e8e4da', '#e6c85a', '#c99aa8', '#aca4c8'][(hash(tx, ty, 7) * 4) | 0];
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * TAU;
          dot(c, fx + Math.cos(a) * 2.8, fy + Math.sin(a) * 2.8, 2.2, petal);
        }
        dot(c, fx, fy, 1.9, petal === '#e6c85a' ? '#b8702b' : '#d8a42e');
      }
    },

    plaza(c, x, y, tx, ty) {
      c.fillStyle = '#7f7a74';
      c.fillRect(x, y, TILE, TILE);
      roundPath(c, x + 1.2, y + 1.2, 37.6, 37.6, 4);
      c.fillStyle = (tx + ty) & 1 ? '#aaa49a' : '#a19b91';
      c.fill();
      c.fillStyle = 'rgba(255,255,255,0.18)';
      c.fillRect(x + 6, y + 4, 14, 1.8);
      if (hash(tx, ty, 8) < 0.09) poly(c, [x + 20, y + 12, x + 28, y + 20, x + 20, y + 28, x + 12, y + 20], '#8c867c', 0);
      if (hash(tx, ty, 9) < 0.12) line(c, [x + 8, y + 30, x + 17, y + 24, x + 22, y + 26], 'rgba(60,52,44,0.35)', 1.4);
    },

    cobble(c, x, y, tx, ty) {
      c.fillStyle = '#585b64';
      c.fillRect(x, y, TILE, TILE);
      const fills = ['#868b96', '#7c818c', '#8f949e'];
      for (let row = 0; row < 2; row++) {
        const split = 13 + hash(tx, ty, 10 + row) * 14; // two uneven stones per row
        for (let k = 0; k < 2; k++) {
          const sx = x + (k ? split : 0);
          const w = k ? TILE - split : split;
          const sy = y + row * 20;
          roundPath(c, sx + 1.4, sy + 1.4, w - 2.8, 17.2, 6.5);
          c.fillStyle = fills[(hash(tx, ty, 18 + row * 2 + k) * 3) | 0];
          c.fill();
          if (hash(tx, ty, 26 + row * 2 + k) < 0.5) shine(c, sx + 6, sy + 5, 3, 1.5, -0.4, 0.2);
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
      const woods = ['#a8784e', '#9e7048', '#b08256'];
      const along = o.vertical ? ty : tx;
      const across = o.vertical ? tx : ty;
      for (let k = 0; k < 4; k++) {
        const row = across * 4 + k;
        c.fillStyle = woods[(hash(row, 3, 21) * 3) | 0];
        c.fillRect(0, k * 10, TILE, 10);
        c.fillStyle = '#6a4630';
        c.fillRect(0, k * 10 + 8.6, TILE, 1.4);
        c.fillStyle = 'rgba(255,255,255,0.12)';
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
      c.fillStyle = (tx + ty) & 1 ? '#dcc28c' : '#d6bb84';
      c.fillRect(x, y, TILE, TILE);
      for (let i = 0; i < 4; i++) {
        dot(c, x + 4 + hash(tx, ty, 30 + i) * 32, y + 4 + hash(tx, ty, 40 + i) * 32, 1.4, '#bc9c66');
      }
      if (hash(tx, ty, 31) < 0.07) oval(c, x + 12 + hash(tx, ty, 32) * 16, y + 20, 4, 3, '#fff3d6', 1.5);
    },

    water(c, x, y, tx, ty) {
      c.fillStyle = (tx + ty) & 1 ? '#3a7596' : '#37708f';
      c.fillRect(x, y, TILE, TILE);
      if (hash(tx, ty, 50) < 0.3) oval(c, x + 8 + hash(tx, ty, 51) * 24, y + 8 + hash(tx, ty, 52) * 24, 8, 4, '#31667f', 0);
    },

    snow(c, x, y, tx, ty) {
      c.fillStyle = (tx + ty) & 1 ? '#f7fbff' : '#eef6fd';
      c.fillRect(x, y, TILE, TILE);
      if (hash(tx, ty, 80) < 0.35) oval(c, x + 8 + hash(tx, ty, 81) * 24, y + 10 + hash(tx, ty, 82) * 20, 9, 3.5, '#dfeefa', 0);
      if (hash(tx, ty, 83) < 0.2) dot(c, x + 6 + hash(tx, ty, 84) * 28, y + 6 + hash(tx, ty, 85) * 28, 1.8, '#c8e2f6');
    },

    ice(c, x, y, tx, ty) {
      c.fillStyle = (tx + ty) & 1 ? '#bfe9fb' : '#b6e3f8';
      c.fillRect(x, y, TILE, TILE);
      if (hash(tx, ty, 86) < 0.45) line(c, [x + 8, y + 26, x + 24, y + 10], 'rgba(255,255,255,0.85)', 3);
      if (hash(tx, ty, 87) < 0.25) line(c, [x + 18, y + 32, x + 30, y + 20], 'rgba(255,255,255,0.6)', 2);
    },

    carpet(c, x, y, tx, ty) {
      c.fillStyle = '#8a2632';
      c.fillRect(x, y, TILE, TILE);
      poly(c, [x + 20, y + 11, x + 29, y + 20, x + 20, y + 29, x + 11, y + 20], '#76202a', 0);
      dot(c, x + 20, y + 20, 2, '#c99a3a');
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

  // A soft blue daytime sky with drifting clouds. (ox, oy) is the camera.
  function sky(c, w, h, ox, oy, t) {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#8fd3ff');
    g.addColorStop(1, '#d9f2ff');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    for (const [layer, depth, size, cell, strength] of [[1, 0.06, 0.6, 330, 0.65], [2, 0.16, 1, 480, 0.95]]) {
      const offX = ox * depth - t * 6 * layer;
      const offY = oy * depth;
      for (let gx = Math.floor((offX - 200) / cell); gx * cell - offX < w + 200; gx++) {
        for (let gy = Math.floor((offY - 100) / cell); gy * cell - offY < h + 100; gy++) {
          if (hash(gx, gy, layer + 30) < 0.3) continue;
          const x = gx * cell + hash(gx, gy, layer) * cell * 0.7 - offX;
          const y = gy * cell + hash(gx, gy, layer + 10) * cell * 0.7 - offY;
          c.globalAlpha = strength;
          cloud(c, x, y, size * (0.8 + hash(gx, gy, layer + 20) * 0.6));
        }
      }
    }
    c.globalAlpha = 1;
  }

  function cloud(c, x, y, s) {
    c.fillStyle = '#ffffff';
    c.beginPath();
    for (const [dx, dy, r] of [[-42, 6, 22], [-12, -8, 32], [26, -2, 27], [52, 10, 17]]) {
      c.moveTo(x + (dx + r) * s, y + dy * s);
      c.arc(x + dx * s, y + dy * s, r * s, 0, TAU);
    }
    c.rect(x - 42 * s, y + 6 * s, 94 * s, 21 * s);
    c.fill();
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
    } else if (kind === 'beanie') {
      c.beginPath();
      c.moveTo(-16, 3);
      c.bezierCurveTo(-16, -20, 16, -20, 16, 3);
      c.closePath();
      ink(c, '#3fbfae');
      box(c, -18, -1, 36, 8, 4, '#2f9c8e', 2.5);
      oval(c, 0, -15, 6, 6, '#ffffff', 2.5);
      shine(c, -8, -8, 3, 4.5, 0.6);
    } else if (kind === 'headphones') {
      c.beginPath();
      c.arc(0, 12, 21, Math.PI * 1.08, Math.PI * 1.92);
      c.strokeStyle = OUTLINE;
      c.lineWidth = 9;
      c.stroke();
      c.strokeStyle = '#f2505f';
      c.lineWidth = 4;
      c.stroke();
      for (const s of [-1, 1]) {
        box(c, s * 20 - 5.5, 3, 11, 17, 5, '#f2505f', 2.5);
        shine(c, s * 20 - 1.5, 8, 1.5, 4, 0);
      }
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
   * The blob character. About 38 x 40 plus feet.
   * options: color, hat, lookX/lookY (-1..1), walk (step phase), moving,
   *          t (seconds), seed (offsets bob and blink), lift (jump height),
   *          wear (cosmetic layers, drawn by wear.js on top of this shape)
   */
  function character(c, x, y, options = {}) {
    const {
      color = '#58a8ff', hat: hatKind = 'none', lookX = 0, lookY = 0.4,
      walk = 0, moving = false, t = 0, seed = 0, lift = 0, wear = null,
    } = options;
    const W = window.Wear || null;
    shadow(c, x, y, Math.max(9, 18 - lift * 0.18));
    const ground = y - lift;
    const bob = moving ? -Math.abs(Math.cos(walk)) * 2.6 : Math.sin(t * 2.6 + seed) * 1.4;

    const top = ground - 46 + bob;
    if (W && wear && wear.back) W.back(c, x, top, wear.back, t + seed, moving);

    for (const side of [-1, 1]) {
      const up = moving ? Math.max(0, Math.sin(walk) * side) * 6 : 0;
      const swing = moving ? Math.cos(walk) * side * 4 * lookX : 0;
      oval(c, x + side * 9 + swing, ground - 4.5 - up, 7.5, 5.5, shade(color, -0.38), 3);
      if (W && wear && wear.shoes) W.shoe(c, x + side * 9 + swing, ground - 4.5 - up, wear.shoes);
    }

    box(c, x - 19, top, 38, 40, 14, color, 3);
    shine(c, x - 9, top + 8, 7, 4.2, -0.6, 0.55);
    if (W && wear) W.clothes(c, x, top, wear);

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

    if (W && wear && wear.face) W.face(c, ex, ey, x, top, wear.face);
    if (W && wear && wear.hair) W.hair(c, x + lookX * 1.5, top, wear.hair, lookX, t + seed);
    if (hatKind !== 'none') (W ? W.hat : hat)(c, x + lookX * 1.5, top + 3, hatKind, lookX, t + seed);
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

  // A cap of snow whose highest point is (x, y), w to each side and h deep.
  function snowCap(c, x, y, w, h) {
    c.beginPath();
    c.moveTo(x - w, y + h);
    c.quadraticCurveTo(x - w * 0.7, y + h * 0.1, x, y);
    c.quadraticCurveTo(x + w * 0.7, y + h * 0.1, x + w, y + h);
    for (let i = 0; i < 4; i++) {
      const mid = x + w - (2 * w * (i + 0.5)) / 4;
      const end = x + w - (2 * w * (i + 1)) / 4;
      c.quadraticCurveTo(mid, y + h + (i % 2 ? 1 : Math.min(7, h * 0.45)), end, y + h - (i === 3 ? 0 : 1));
    }
    ink(c, '#ffffff', 2.5);
  }

  const ROOF_COLORS = ['#8e4040', '#456078', '#5c4e70', '#42685a', '#9c6432', '#5f6672'];

  const SCENERY = {
    tree: [104, 128, 52, 114, (c, v) => {
      const greens = ['#3c8c50', '#4c9448', '#2f7c5a', '#87964a'];
      const g = greens[(v % 10) % 4];
      shadow(c, 0, 0, 32);
      box(c, -8, -38, 16, 39, 5, '#a2683f');
      line(c, [-2, -28, -2, -10], '#7e4d2e', 2.5);
      puff(c, [[-20, -52, 22], [20, -52, 22], [0, -74, 29], [0, -48, 25]], g);
      shine(c, -13, -86, 10, 6, -0.6, 0.45);
      dot(c, 17, -45, 10, shade(g, -0.12));
      dot(c, -22, -48, 6, shade(g, -0.12));
      if (v < 10 && v % 3 === 1) for (const [x, y] of [[-17, -62], [14, -72], [8, -46]]) oval(c, x, y, 4.5, 4.5, '#ff5a5f', 2);
      if (v >= 10) snowCap(c, 0, -104, 27, 21);
    }],

    pine: [88, 128, 44, 114, (c, v) => {
      const g = ['#2c7658', '#2a6a64', '#357848'][(v % 10) % 3];
      shadow(c, 0, 0, 27);
      box(c, -7, -20, 14, 21, 4, '#8d5836');
      [[-14, 34, 38], [-38, 28, 34], [-62, 21, 34]].forEach(([base, w, h], i) => {
        c.beginPath();
        c.moveTo(-w, base);
        c.quadraticCurveTo(-5, base - h * 0.45, 0, base - h);
        c.quadraticCurveTo(5, base - h * 0.45, w, base);
        c.quadraticCurveTo(0, base + 9, -w, base);
        ink(c, g);
        if (v >= 10) snowCap(c, 0, base - h, w * 0.55, h * 0.55);
        else if (i === 2) snowCap(c, 0, base - h, 10, 14);
      });
    }],

    bush: [76, 58, 38, 48, (c, v) => {
      const g = ['#3c8a4c', '#4e9044', '#2c785a'][(v % 10) % 3];
      shadow(c, 0, 0, 28);
      puff(c, [[-15, -12, 13], [15, -12, 13], [0, -20, 18], [0, -10, 14]], g);
      shine(c, -8, -29, 6, 3.5);
      if (v < 10 && v % 2 === 0) {
        const berry = v % 4 === 0 ? '#b8485c' : '#6a68a8';
        for (const [x, y] of [[-13, -15], [6, -24], [13, -9], [-1, -8]]) oval(c, x, y, 3.2, 3.2, berry, 1.8);
      }
      if (v >= 10) snowCap(c, 0, -39, 18, 13);
    }],

    rock: [68, 52, 34, 42, (c, v, r) => {
      shadow(c, 0, 0, 24);
      const f = ['#aaa6c4', '#9d9ab8', '#b8b0c8'][v % 3];
      poly(c, [-22, -2, -19, -17 - r() * 5, -6, -27 - r() * 6, 11, -24 - r() * 4, 21, -12, 21, -1, 5, 3, -12, 2], f);
      line(c, [2, -22, 6, -12, 14, -7], 'rgba(27,22,54,0.35)', 2);
      shine(c, -9, -18, 7, 3.6);
      if (v >= 10) snowCap(c, -2, -31, 17, 11);
      else if (v % 2) puff(c, [[16, -3, 6], [24, -1, 4]], '#55b552');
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

    stump: [56, 46, 28, 36, (c, v) => {
      shadow(c, 0, 0, 20);
      box(c, -14, -17, 28, 18, 5, '#a2683f');
      oval(c, 0, -17, 14, 7, '#e5b47c');
      oval(c, 0, -17, 8, 3.6, null, 1.6);
      oval(c, -16, -1, 5, 3.5, '#a2683f', 2.5);
      shine(c, -6, -20, 4, 1.8, 0);
      if (v >= 10) snowCap(c, 0, -26, 15, 9);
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
      const color = ['#9c4a4a', '#42688a', '#a07a32'][v % 3];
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
      poly(c, [0, -84, -22, -50, -3, -50], '#e2d8c0', 0);
      poly(c, [0, -84, 17, -50, 36, -50], '#e2d8c0', 0);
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
      snowCap(c, 0, -201, 15, 14);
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
      box(c, -22, -18, 44, 6, 3, '#b08a60', 2.5);
      box(c, -22, -8, 44, 6, 3, '#b08a60', 2.5);
      box(c, -17, -24, 9, 26, 4, '#c98a52', 2.5);
      box(c, 8, -24, 9, 26, 4, '#c98a52', 2.5);
    }],

    fenceV: [24, 68, 12, 56, (c) => {
      shadow(c, 0, 0, 7, 5);
      box(c, -3, -48, 6, 40, 3, '#b08a60', 2.5);
      box(c, -5, -24, 10, 26, 4, '#c98a52', 2.5);
    }],

    barn: [210, 190, 105, 172, (c) => {
      shadow(c, 0, 0, 98, 22);
      poly(c, [-80, 0, -80, -78, 0, -124, 80, -78, 80, 0], '#9c463c');
      for (const x of [-60, -40, 40, 60]) line(c, [x, -72, x, -5], '#78342e', 2.5);
      poly(c, [-94, -74, -62, -118, 0, -146, 62, -118, 94, -74, 80, -68, 54, -106, 0, -130, -54, -106, -80, -68], '#474056');
      box(c, -30, -58, 60, 59, 5, '#ded2ba');
      box(c, -25, -53, 50, 53, 3, '#9a4a3c', 2.5);
      line(c, [-24, -52, 24, -2], '#fff0d8', 4);
      line(c, [24, -52, -24, -2], '#fff0d8', 4);
      line(c, [0, -52, 0, -1], OUTLINE, 2.5);
      glow(c, 0, -92, 26, '#ffd86a', 0.6);
      oval(c, 0, -92, 14, 14, '#ffe58a');
      line(c, [-13, -92, 13, -92], OUTLINE, 2.5);
      line(c, [0, -105, 0, -79], OUTLINE, 2.5);
      shine(c, -48, -112, 18, 4.5, -0.55);
      snowCap(c, 0, -149, 50, 24);
    }],

    windmill: [150, 210, 75, 192, (c) => {
      shadow(c, 0, 0, 52);
      poly(c, [-40, 0, -25, -126, 25, -126, 40, 0], '#d6c6a8');
      for (const [x, y] of [[-20, -30], [12, -52], [-12, -82], [14, -18]]) box(c, x, y, 13, 8, 3, '#dcc49c', 2);
      c.beginPath();
      c.moveTo(-32, -122);
      c.quadraticCurveTo(0, -176, 32, -122);
      c.closePath();
      ink(c, '#8e4040');
      snowCap(c, 0, -151, 20, 14);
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

    cabbage: [52, 44, 26, 34, (c, v) => {
      const g = ['#9fd86a', '#86cc6f', '#b3dd74'][v % 3];
      shadow(c, 0, 0, 19);
      puff(c, [[-11, -9, 10], [11, -9, 10], [0, -16, 12]], '#5fae4e');
      oval(c, 0, -12, 12, 11, g, 2.5);
      line(c, [0, -3, 0, -18], '#e6f6c8', 2);
      line(c, [0, -9, -7, -15], '#e6f6c8', 1.6);
      line(c, [0, -11, 7, -17], '#e6f6c8', 1.6);
      snowCap(c, 0, -24, 8, 6);
    }],

    carrot: [44, 46, 22, 36, (c) => {
      shadow(c, 0, 0, 13, 4.5);
      oval(c, 0, -1, 14, 5, '#8a5a3c', 2.5);
      poly(c, [-7, -4, 7, -4, 5, -12, -5, -12], '#ff8f2e', 2.5);
      for (const [x, y] of [[-8, -24], [0, -29], [8, -23]]) beam(c, 0, -12, x, y, 3, '#57ae48');
    }],

    snowman: [90, 120, 45, 106, (c, v) => {
      shadow(c, 0, 0, 28);
      for (const s of [-1, 1]) beam(c, s * 14, -46, s * 36, -60 - (v % 2) * 8, 3.5, '#8d5836');
      oval(c, 0, -22, 25, 23, '#ffffff');
      oval(c, 0, -54, 18, 17, '#ffffff');
      oval(c, 0, -80, 14, 13, '#ffffff');
      dot(c, -5, -83, 2.2, OUTLINE);
      dot(c, 5, -83, 2.2, OUTLINE);
      poly(c, [0, -79, 17, -76, 0, -74], '#ff8f2e', 2);
      for (const y of [-58, -50]) dot(c, 0, y, 2.4, OUTLINE);
      if (v % 4 === 1) hat(c, 0, -92, 'beanie');
      else if (v % 4 === 2) hat(c, 0, -93, 'cap', 1);
      else box(c, -11, -103, 22, 14, 4, v % 4 === 0 ? '#8c93ad' : '#e0564a', 2.5);
      shine(c, -13, -31, 6, 8, 0.4, 0.8);
      shine(c, -8, -60, 4, 5, 0.4, 0.8);
    }],

    slide: [150, 130, 75, 112, (c) => {
      shadow(c, 0, 0, 58, 14);
      beam(c, -40, 0, -40, -66, 5, '#4a6478');
      beam(c, -16, 0, -16, -66, 5, '#4a6478');
      for (let y = -14; y > -62; y -= 13) beam(c, -40, y, -16, y, 3.5, '#aebcc8');
      box(c, -46, -76, 40, 12, 5, '#a8863a');
      beam(c, -46, -90, -8, -90, 4, '#8c4444');
      beam(c, -44, -90, -44, -72, 4, '#8c4444');
      c.beginPath();
      c.moveTo(-8, -76);
      c.quadraticCurveTo(14, -70, 26, -34);
      c.quadraticCurveTo(34, -10, 58, -10);
      c.lineTo(58, 2);
      c.quadraticCurveTo(24, 2, 14, -28);
      c.quadraticCurveTo(6, -58, -8, -62);
      c.closePath();
      ink(c, '#9c4c4c');
      line(c, [4, -66, 18, -40, 30, -14, 48, -5], 'rgba(255,255,255,0.4)', 3);
      snowCap(c, -26, -83, 17, 7);
    }],

    swings: [150, 130, 75, 112, (c) => {
      shadow(c, 0, 0, 62, 12);
      for (const s of [-1, 1]) {
        beam(c, s * 62, 0, s * 52, -86, 5.5, '#8a4a44');
        beam(c, s * 44, 0, s * 52, -86, 5.5, '#8a4a44');
      }
      beam(c, -56, -86, 56, -86, 6, '#a8863a');
      for (const x of [-22, 22]) {
        line(c, [x - 9, -84, x - 9, -26], OUTLINE, 2.5);
        line(c, [x + 9, -84, x + 9, -26], OUTLINE, 2.5);
        box(c, x - 13, -28, 26, 8, 4, '#4a6478', 2.5);
      }
      box(c, -44, -93, 88, 7, 3.5, '#cfc6b2', 2.5);
    }],

    casinoDoor: [340, 270, 170, 244, (c) => {
      shadow(c, 0, 2, 156, 18);
      box(c, -148, -168, 296, 170, 16, '#3a3448');
      for (const y of [-140, -112, -84, -56, -28]) line(c, [-142, y, 142, y], 'rgba(0,0,0,0.22)', 2);
      for (const x of [-124, 92]) {
        for (const y of [-134, -78]) {
          box(c, x, y, 32, 38, 10, '#f0cf80', 2.5);
          shine(c, x + 9, y + 10, 4, 8, 0.5, 0.8);
        }
      }
      // the large gold-framed doorway
      const arch = (halfW, top, fill) => {
        c.beginPath();
        c.moveTo(-halfW, 2);
        c.lineTo(-halfW, top + halfW);
        c.arc(0, top + halfW, halfW, Math.PI, 0);
        c.lineTo(halfW, 2);
        c.closePath();
        ink(c, fill);
      };
      arch(74, -164, '#f2b84b');
      arch(63, -153, '#ffd76a');
      arch(52, -142, '#4a1d2c');
      arch(52, -142, null);
      for (const s of [-1, 1]) {
        box(c, s < 0 ? -48 : 3, -88, 45, 90, 8, '#8e2437', 2.5);
        box(c, s < 0 ? -40 : 11, -78, 29, 34, 6, '#a83048', 2);
        oval(c, s * 11, -34, 3.5, 3.5, '#ffc933', 2);
      }
      glow(c, 0, -104, 40, '#ffd76a', 0.55);
      for (let i = 0; i <= 8; i++) {
        const a = Math.PI + (i / 8) * Math.PI;
        dot(c, Math.cos(a) * 68.5, -90 + Math.sin(a) * 68.5, 3.2, '#fff7d6');
      }
      // pillars
      for (const s of [-1, 1]) {
        box(c, s * 86 - 11, -112, 22, 114, 6, '#ffd76a');
        box(c, s * 86 - 15, -122, 30, 14, 6, '#f2b84b');
        box(c, s * 86 - 15, -8, 30, 12, 6, '#f2b84b');
        shine(c, s * 86 - 4, -70, 3, 26, 0, 0.7);
      }
      // roof and sign
      box(c, -158, -184, 316, 22, 10, '#6e2230');
      box(c, -92, -228, 184, 50, 18, '#4a1d2c');
      box(c, -85, -221, 170, 36, 13, '#6d2438', 2.5);
      label(c, 'CASINO', 0, -202, { size: 31, fill: '#ffd76a' });
      for (let i = 0; i < 12; i++) {
        dot(c, -78 + i * 14.2, -224, 2.4, '#fff7d6');
        dot(c, -78 + i * 14.2, -182, 2.4, '#fff7d6');
      }
      for (const x of [-126, 126]) snowCap(c, x, -193, 30, 11);
      snowCap(c, 0, -238, 62, 12);
    }],

    lamp: [90, 130, 45, 114, (c, v) => {
      const light = ['#fff0a8', '#ffe27a'][v % 2];
      shadow(c, 0, 0, 15, 5.5);
      box(c, -9, -8, 18, 10, 4, '#4b5570');
      beam(c, 0, -6, 0, -64, 5, '#66718f');
      oval(c, 0, -76, 13, 14, light);
      poly(c, [-16, -86, 0, -100, 16, -86], '#4b5570');
      snowCap(c, 0, -101, 12, 9);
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
      box(c, 30, -124, 17, 36, 4, '#7c625a');
      box(c, -62, -74, 124, 75, 9, '#d8ccb4');
      for (const x of [-48, 22]) {
        box(c, x, -52, 27, 25, 7, '#eccb78', 2.5);
        line(c, [x + 13.5, -50, x + 13.5, -29], OUTLINE, 2);
        line(c, [x + 2, -39.5, x + 25, -39.5], OUTLINE, 2);
        box(c, x - 2, -27, 31, 6, 3, '#a2683f', 2);
        for (const fx of [4, 13, 22]) dot(c, x + fx, -28, 3.2, '#a8566a');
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
      snowCap(c, 0, -135, 40, 19);
    }],

    bench: [86, 60, 43, 46, (c) => {
      shadow(c, 0, 0, 36, 9);
      for (const x of [-28, 28]) box(c, x - 4, -30, 8, 31, 3, '#3c4048', 2.5);
      box(c, -37, -34, 74, 10, 5, '#98704a');
      box(c, -37, -18, 74, 11, 5, '#aa8058');
      shine(c, -24, -31, 8, 2, 0);
    }],

    planter: [62, 64, 31, 52, (c, v) => {
      shadow(c, 0, 0, 24);
      puff(c, [[-11, -26, 10], [11, -26, 10], [0, -33, 12]], '#3c8a4c');
      const color = ['#b86a80', '#d0aa4a', '#8d7ab0', '#c0754e'][v % 4];
      flowerHead(c, -12, -29, color, 4);
      flowerHead(c, 1, -40, color, 4.4);
      flowerHead(c, 12, -28, color, 4);
      poly(c, [-21, -21, 21, -21, 15, 1, -15, 1], '#8d8780');
      box(c, -23, -24, 46, 8, 4, '#a8a298', 2.5);
      shine(c, -11, -9, 3, 6, 0.2);
    }],

    signpost: [86, 92, 43, 80, (c) => {
      shadow(c, 0, 0, 18);
      beam(c, 0, 0, 0, -54, 7, '#8c5a35');
      poly(c, [-30, -62, 22, -62, 33, -52, 22, -42, -30, -42], '#bc9068');
      poly(c, [28, -40, -20, -40, -31, -31, -20, -22, 28, -22], '#a87e56');
      line(c, [-20, -52, 12, -52], '#8c5a35', 3.5);
      line(c, [-16, -31, 18, -31], '#8c5a35', 3.5);
      box(c, -29, -68, 52, 8, 4, '#ffffff', 2.5);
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
      poly(c, [-50, -72, 0, -104, 50, -72], '#8e4040');
      snowCap(c, 0, -105, 27, 17);
      line(c, [0, -64, 0, -46], OUTLINE, 2);
      box(c, -8, -48, 16, 13, 3, '#c4854f', 2.5);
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
      box(c, -46, -92, 92, 10, 3, '#6e4a30');
      box(c, -48, -104, 96, 15, 6, '#8a5c3a');
      line(c, [-40, -96, 40, -96], '#5c3c26', 2);
      star(c, 0, -96.5, 6, '#e0bc52', 5, 0.45);
      hat(c, -30, -4, 'beanie');
      hat(c, 33, -4, 'cap', 1);
    }],

    stall: [140, 132, 70, 112, (c, v) => {
      const color = ['#74393c', '#34536c', '#4a4264'][v % 3];
      shadow(c, 0, 0, 62, 15);
      beam(c, -45, -4, -45, -76, 6, '#6e4a30');
      beam(c, 45, -4, 45, -76, 6, '#6e4a30');
      box(c, -50, -33, 100, 34, 5, '#98704a');
      for (const x of [-26, 0, 26]) line(c, [x, -28, x, -5], '#6e4a30', 2.5);
      const goods = v % 2 ? ['#c07a30', '#6a9a50', '#a8484c'] : ['#4a7aa0', '#a8607e', '#c8a23c'];
      for (let i = 0; i < 6; i++) box(c, -41 + i * 14, -43 - (i % 2) * 3, 11, 11 + (i % 2) * 3, 3, goods[i % 3], 2.2);
      poly(c, [-56, -74, -40, -104, 40, -104, 56, -74], color);
      box(c, -57, -77, 114, 9, 3, shade(color, -0.25), 2.5);
      line(c, [-20, -100, -26, -78], shade(color, -0.2), 2);
      line(c, [20, -100, 26, -78], shade(color, -0.2), 2);
      line(c, [32, -68, 32, -62], OUTLINE, 2);
      glow(c, 32, -56, 15, '#ffd878', 0.6);
      box(c, 27, -62, 10, 12, 3, '#f0cf6c', 2);
      snowCap(c, 0, -112, 38, 12);
    }],

    plazaTree: [104, 134, 52, 112, (c, v, r) => {
      oval(c, 0, -1, 36, 15, '#76716a');
      oval(c, 0, -3, 28, 10, '#8a5a3c', 2.5);
      c.save();
      c.translate(0, -3);
      SCENERY.tree[4](c, v, r);
      c.restore();
    }],

    clocktower: [120, 256, 60, 234, (c) => {
      shadow(c, 0, 2, 50, 14);
      box(c, -36, -22, 72, 23, 4, '#77746f');
      box(c, -28, -164, 56, 144, 4, '#948f86');
      for (const y of [-140, -116, -92, -68, -44]) {
        line(c, [-26, y, 26, y], 'rgba(0,0,0,0.2)', 2);
        line(c, [(y / 24) % 2 ? -6 : 10, y, (y / 24) % 2 ? -6 : 10, y + 24], 'rgba(0,0,0,0.2)', 2);
      }
      c.beginPath();
      c.moveTo(-11, -21);
      c.lineTo(-11, -42);
      c.arc(0, -42, 11, Math.PI, 0);
      c.lineTo(11, -21);
      c.closePath();
      ink(c, '#5a3c28');
      box(c, -34, -170, 68, 10, 3, '#77746f');
      oval(c, 0, -134, 21, 21, '#ece4d0');
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        dot(c, Math.cos(a) * 16, -134 + Math.sin(a) * 16, i % 3 ? 1 : 2, OUTLINE);
      }
      poly(c, [-36, -170, 0, -222, 36, -170], '#456078');
      line(c, [0, -222, 0, -232], OUTLINE, 3);
      oval(c, 0, -233, 3.5, 3.5, '#e0bc52', 2);
      snowCap(c, 0, -223, 18, 18);
    }],

    scoreboard: [130, 134, 65, 116, (c) => {
      shadow(c, 0, 0, 54, 10);
      beam(c, -42, 0, -42, -50, 7, '#6e4a30');
      beam(c, 42, 0, 42, -50, 7, '#6e4a30');
      box(c, -52, -100, 104, 66, 6, '#8a5c3a');
      box(c, -45, -93, 90, 52, 3, '#232a30', 2.5);
      label(c, 'TOP SCORES', 0, -83, { size: 11, fill: '#f0cf6c', outline: 0 });
      for (let i = 0; i < 4; i++) {
        dot(c, -36, -71 + i * 8.5, 2.2, i ? '#9aa0a8' : '#f0cf6c');
        box(c, -30, -73 + i * 8.5, 40 - i * 5, 3.5, 1.5, '#c8cdd4', 0);
        box(c, 20, -73 + i * 8.5, 17, 3.5, 1.5, '#8c9298', 0);
      }
      box(c, -58, -108, 116, 11, 4, '#5a3c28');
      snowCap(c, 0, -113, 56, 8);
    }],

    mailbox: [44, 72, 22, 62, (c) => {
      shadow(c, 0, 0, 12, 4);
      beam(c, 0, 0, 0, -28, 6, '#6e4a30');
      box(c, -14, -48, 28, 22, 9, '#8c3c3c');
      box(c, -9, -40, 18, 4, 2, '#2a1c1c', 0);
      beam(c, 14, -36, 14, -52, 2.5, '#c8cdd4');
      box(c, 14, -54, 9, 7, 1, '#e0bc52', 1.8);
      snowCap(c, 0, -51, 12, 6);
    }],

    tent: [136, 118, 68, 98, (c, v) => {
      const cloth = ['#5c6a46', '#8a5a40'][v % 2];
      shadow(c, 0, 0, 60, 14);
      poly(c, [-58, 0, 0, -78, 58, 0], cloth);
      poly(c, [-20, 0, 0, -58, 20, 0], '#231a14', 2.5);
      poly(c, [-20, 0, 0, -58, -9, 0], shade(cloth, 0.18), 2.5);
      line(c, [0, -78, 0, -88], '#6e4a30', 4);
      line(c, [-58, 0, -66, 8], OUTLINE, 2);
      line(c, [58, 0, 66, 8], OUTLINE, 2);
      line(c, [-40, -18, -22, -42], shade(cloth, 0.25), 3);
      snowCap(c, 0, -80, 22, 20);
    }],

    campfire: [80, 60, 40, 42, (c) => {
      shadow(c, 0, 2, 32, 11);
      oval(c, 0, -4, 25, 12, '#3a3230', 2.5);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU;
        oval(c, Math.cos(a) * 24, -4 + Math.sin(a) * 12, 6.5, 5, i % 2 ? '#8c8880' : '#77736c', 2.2);
      }
      beam(c, -15, -1, 13, -12, 6, '#6e4a30');
      beam(c, 15, -1, -13, -12, 6, '#5a3c28');
    }],

    swordstone: [112, 134, 56, 112, (c) => {
      shadow(c, 0, 2, 48, 15);
      poly(c, [-44, 0, -36, -24, -18, -40, 10, -43, 34, -28, 44, -4, 28, 6, -26, 7], '#8a8c90');
      poly(c, [-36, -24, -18, -40, 10, -43, 2, -30, -22, -24], '#a4a6aa', 2);
      line(c, [14, -24, 22, -12, 18, -3], 'rgba(27,22,54,0.35)', 2);
      poly(c, [-5, -34, -5, -70, 5, -70, 5, -34], '#d4dae4');
      line(c, [0, -38, 0, -68], '#9aa4b4', 1.8);
      box(c, -17, -77, 34, 8, 3, '#e0bc52');
      box(c, -4, -92, 8, 16, 3, '#5a3c28', 2.5);
      oval(c, 0, -95, 6, 6, '#e0bc52', 2.5);
      dot(c, 0, -73, 2.4, '#b8485c');
      shine(c, -2, -60, 1.5, 10, 0, 0.8);
      oval(c, -30, -5, 9, 5, '#4c8a45', 2);
      snowCap(c, -22, -39, 10, 7);
    }],

    telescope: [74, 96, 37, 80, (c) => {
      shadow(c, 0, 0, 18, 6);
      beam(c, 0, -30, -14, 0, 4, '#5a3c28');
      beam(c, 0, -30, 14, 0, 4, '#5a3c28');
      beam(c, 0, -30, 2, -2, 4, '#6e4a30');
      beam(c, -16, -32, 18, -58, 11, '#b08a3c');
      beam(c, 14, -55, 24, -63, 15, '#d4ac4c');
      oval(c, 0, -34, 5, 5, '#3c4048', 2);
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
  };
  const GAME_FLAGS = ['#80609c', '#b0673f', '#3f7fa8', '#3f8c66', '#878c44', '#8c4a5c'];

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
    const things = ['tree', 'pine', 'bush', 'pine', 'tree'];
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

  /* ====================================================== hub set pieces */

  // The town fountain, with moving water. About 130 wide.
  function fountain(c, x, y, t, rim = '#cfd6e8', trim = '#ffffff') {
    shadow(c, x, y + 4, 74, 22);
    oval(c, x, y - 8, 66, 30, rim);
    oval(c, x, y - 14, 66, 30, trim);
    oval(c, x, y - 14, 54, 22, '#47a8e6', 2.5);
    for (let i = 0; i < 3; i++) {
      const k = (t * 0.5 + i / 3) % 1;
      c.beginPath();
      c.ellipse(x, y - 14, 14 + k * 36, 6 + k * 14, 0, 0, TAU);
      c.strokeStyle = `rgba(255,255,255,${(1 - k) * 0.7})`;
      c.lineWidth = 2;
      c.stroke();
    }
    box(c, x - 9, y - 66, 18, 54, 7, rim);
    oval(c, x, y - 64, 28, 10, trim);
    oval(c, x, y - 66, 21, 6, '#47a8e6', 2);
    oval(c, x, y - 78, 7, 8, trim);
    for (const side of [-1, 1]) {
      for (const reach of [26, 40]) {
        for (let i = 0; i < 7; i++) {
          const k = (t * 1.1 + i / 7 + (reach > 30 ? 0.07 : 0)) % 1;
          const dx = side * reach * k;
          const dy = -82 - Math.sin(k * Math.PI) * (reach * 0.55) + k * k * 66;
          dot(c, x + dx, y + dy, 2.8, '#d6f4ff');
        }
      }
    }
  }

  // A small drawn picture for each game, centred on (x, y), about 60 across.
  function gameIcon(c, id, x, y, s = 1) {
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    if (id === 'siege') {
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU;
        poly(c, [Math.cos(a) * 25, Math.sin(a) * 25, Math.cos(a + 0.28) * 17, Math.sin(a + 0.28) * 17, Math.cos(a - 0.28) * 17, Math.sin(a - 0.28) * 17], '#d8506a', 2);
      }
      oval(c, 0, 0, 11, 11, '#4cc8e0');
      beam(c, 0, 0, 17, -13, 5, '#e8eef4');
    } else if (id === 'rooftop') {
      for (const [bx, bh] of [[-27, 20], [-8, 34], [12, 26]]) box(c, bx, 24 - bh, 17, bh, 2, '#4a5470', 2.5);
      oval(c, -2, -20, 7, 7, '#f0a040');
      beam(c, -4, -14, -10, -6, 4, '#f0a040');
      line(c, [-24, -22, -14, -22], '#ffffff', 3);
      line(c, [-27, -14, -17, -14], '#ffffff', 3);
    } else if (id === 'beatline') {
      for (let k = 0; k < 4; k++) box(c, -28 + k * 15, -24, 11, 48, 3, '#222a44', 2);
      for (const [k, ny, col] of [[0, -16, '#d8506a'], [1, 2, '#f0c040'], [2, -6, '#50c878'], [3, 10, '#4cb0e0']]) box(c, -28 + k * 15, ny, 11, 8, 3, col, 2);
      line(c, [-31, 19, 31, 19], '#ffffff', 3);
    } else if (id === 'gridlock') {
      for (const [gx, gy, col] of [[0, 0, '#4cb0e0'], [1, 0, '#4cb0e0'], [1, 1, '#4cb0e0'], [2, 1, '#f0c040'], [0, 2, '#50c878'], [1, 2, '#50c878'], [2, 2, '#50c878']]) {
        box(c, -25 + gx * 17, -25 + gy * 17, 15, 15, 3, col, 2.5);
      }
    } else if (id === 'lastline') {
      line(c, [-30, 18, -6, 18, -6, 2, 30, 2], '#c4a878', 9);
      box(c, -20, -16, 20, 22, 3, '#8c909a');
      box(c, -23, -23, 26, 9, 2, '#a8acb4', 2.5);
      beam(c, -4, -19, 16, -26, 5, '#4a4e5a');
      oval(c, 20, 2, 7, 7, '#d8506a', 2.5);
    } else if (id === 'dice') {
      die(c, -11, 4, 27, 4);
      die(c, 14, -9, 24, 2);
    } else if (id === 'wheel') {
      for (let k = 0; k < 8; k++) {
        c.beginPath();
        c.moveTo(0, 0);
        c.arc(0, 0, 25, (k / 8) * TAU, ((k + 1) / 8) * TAU);
        c.closePath();
        c.fillStyle = ['#a8444a', '#e6dcc0', '#3c5c8c', '#e6dcc0'][k % 4];
        c.fill();
      }
      oval(c, 0, 0, 25, 25, null, 3);
      oval(c, 0, 0, 6, 6, '#e0bc52', 2.5);
      poly(c, [-5, -31, 5, -31, 0, -20], '#d8404c', 2);
    } else if (id === 'hub') {
      poly(c, [-26, 4, 26, 4, 8, 24, -4, 18, -14, 20], '#a96a40');
      oval(c, 0, 3, 28, 9, '#7bcd63');
      c.save();
      c.scale(0.38, 0.38);
      SCENERY.pine[4](c, 0);
      c.restore();
      box(c, 8, -10, 14, 13, 3, '#fff1d6', 2.5);
      poly(c, [6, -10, 15, -20, 24, -10], '#ff6b6b', 2.5);
    } else if (id === 'casino') {
      for (const [cx, cy, col] of [[-12, 8, '#e0564a'], [13, 10, '#3f7fe0'], [2, -9, '#2f2f3e']]) {
        oval(c, cx, cy, 16, 16, col);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU;
          dot(c, cx + Math.cos(a) * 12, cy + Math.sin(a) * 12, 2.4, '#ffffff');
        }
        oval(c, cx, cy, 7, 7, '#ffd76a', 2);
      }
    } else if (id === 'slots') {
      box(c, -30, -19, 60, 38, 8, '#f2b84b');
      for (const [i, name] of ['seven', 'cherry', 'seven'].entries()) {
        box(c, -26 + i * 18, -14, 16, 28, 4, '#ffffff', 2);
        slotSymbol(c, name, -18 + i * 18, 0, 0.34);
      }
    } else if (id === 'blackjack') {
      c.save();
      c.rotate(-0.22);
      playingCard(c, -28, -26, { r: 1, s: 0 }, 32, 46);
      c.restore();
      c.save();
      c.rotate(0.18);
      playingCard(c, -3, -23, { r: 13, s: 1 }, 32, 46);
      c.restore();
    } else if (id === 'roulette') {
      oval(c, 0, 0, 27, 27, '#8a5134');
      for (let i = 0; i < 12; i++) {
        c.beginPath();
        c.moveTo(0, 0);
        c.arc(0, 0, 21, (i / 12) * TAU, ((i + 1) / 12) * TAU);
        c.closePath();
        c.fillStyle = i === 0 ? '#2f9d6a' : i % 2 ? '#d63b4c' : '#2f2f3e';
        c.fill();
      }
      oval(c, 0, 0, 21, 21, null, 2);
      oval(c, 0, 0, 8, 8, '#ffd76a');
      oval(c, 13, -9, 3.5, 3.5, '#ffffff', 1.5);
    } else if (id === 'crash') {
      line(c, [-27, 22, -12, 18, 2, 8, 14, -8, 20, -22], '#ff8a4c', 5);
      line(c, [-28, -22, -28, 23, 28, 23], OUTLINE, 3);
      star(c, 20, -22, 13, '#ffd43b', 8, 0.55);
    } else if (id === 'plinko') {
      for (let r = 0; r < 4; r++) {
        for (let i = 0; i <= r; i++) oval(c, (i - r / 2) * 15, -12 + r * 11, 3.2, 3.2, '#ffffff', 2);
      }
      oval(c, 4, -23, 7, 7, '#ffd43b', 2.5);
      ['#ff6b6b', '#ffa447', '#ffd43b', '#ffa447', '#ff6b6b'].forEach((col, i) => box(c, -30 + i * 12.2, 24, 11, 8, 3, col, 2));
    } else if (id === 'mines') {
      oval(c, -2, 4, 19, 19, '#3a4060');
      box(c, -8, -22, 12, 9, 3, '#8c93ad', 2.5);
      line(c, [-2, -22, 6, -28, 16, -24], '#8a5134', 3);
      star(c, 18, -24, 8, '#ffd43b', 6, 0.45);
      shine(c, -9, -3, 5, 7, 0.6);
    }
    c.restore();
  }

  // The gate to a game: a bright archway with an awning. About 112 wide, 150 tall.
  function gate(c, x, y, color, t, id) {
    shadow(c, x, y + 1, 60, 13);
    box(c, x - 55, y - 14, 110, 16, 7, '#8a8680');
    c.beginPath();
    c.moveTo(x - 46, y - 10);
    c.lineTo(x - 46, y - 82);
    c.arc(x, y - 82, 46, Math.PI, 0);
    c.lineTo(x + 46, y - 10);
    c.closePath();
    ink(c, color, 3.5);
    c.beginPath();
    c.moveTo(x - 33, y - 10);
    c.lineTo(x - 33, y - 80);
    c.arc(x, y - 80, 33, Math.PI, 0);
    c.lineTo(x + 33, y - 10);
    c.closePath();
    ink(c, shade(color, 0.72));
    gameIcon(c, id, x, y - 56 + Math.sin(t * 2 + x) * 3, 0.95);
    for (let i = 0; i < 9; i++) {
      const a = Math.PI + (i / 8) * Math.PI;
      oval(c, x + Math.cos(a) * 39.5, y - 81 + Math.sin(a) * 39.5, 3.4, 3.4, (Math.floor(t * 3) + i) % 2 ? '#ffffff' : '#fff1a8', 1.5);
    }
    shine(c, x - 39, y - 52, 3, 20, 0, 0.55);
    snowCap(c, x, y - 134, 32, 13);
  }

  function trampoline(c, x, y, t, squash = 0) {
    shadow(c, x, y + 2, 46, 15);
    for (const dx of [-30, 0, 30]) beam(c, x + dx, y - 2, x + dx, y - 20, 4, '#8c93ad');
    oval(c, x, y - 22, 42, 19, '#456c8c');
    oval(c, x, y - 22 + squash * 7, 31, 13, '#3a4060', 2.5);
    star(c, x, y - 22 + squash * 7, 9, '#ffd43b', 5, 0.45);
    shine(c, x - 26, y - 32, 8, 3, -0.3);
  }

  // A coin lying on the ground, waiting to be picked up.
  function dropCoin(c, x, y, t, phase = 0, fall = 0) {
    const float = Math.abs(Math.sin(t * 3 + phase)) * 5;
    shadow(c, x, y, 9, 3.5);
    c.save();
    c.translate(x, y - 14 - float - fall);
    c.scale(0.35 + 0.65 * Math.abs(Math.cos(t * 2.4 + phase)), 1);
    coin(c, 0, 0, 11);
    c.restore();
  }

  function flake(c, x, y, r) {
    dot(c, x, y, r, '#ffffff');
    if (r > 2.4) {
      c.beginPath();
      c.arc(x, y, r, 0, TAU);
      c.strokeStyle = 'rgba(110,160,210,0.55)';
      c.lineWidth = 0.8;
      c.stroke();
    }
  }

  // A non-player character's green name tag, with what they do underneath.
  function namePill(c, x, y, name, title) {
    const w = Math.max(textWidth(c, name, 14), textWidth(c, title || '', 11, 600)) + 22;
    if (!title) {
      box(c, x - w / 2, y - 21, w, 23, 11, '#35b25a', 2.5);
      label(c, name, x, y - 10, { size: 14, outline: 3 });
      return;
    }
    box(c, x - w / 2, y - 31, w, 33, 12, '#35b25a', 2.5);
    label(c, name, x, y - 20, { size: 14, outline: 3 });
    c.save();
    c.font = `600 11px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#eaffef';
    c.fillText(title, x, y - 7);
    c.restore();
  }

  /* ============================================================ trails */

  const RAINBOW = ['#ff6b6b', '#ffa447', '#ffd43b', '#6bdc7a', '#58a8ff', '#a07cff'];

  function heartPath(c, x, y, r) {
    c.beginPath();
    c.moveTo(x, y + r);
    c.bezierCurveTo(x - r * 1.6, y - r * 0.1, x - r * 0.7, y - r * 1.3, x, y - r * 0.45);
    c.bezierCurveTo(x + r * 0.7, y - r * 1.3, x + r * 1.6, y - r * 0.1, x, y + r);
  }

  // One piece of a trail. age runs from 0 (new) to 1 (gone).
  function trailPiece(c, kind, x, y, age, seed, color = '#58a8ff') {
    const fade = 1 - age;
    c.save();
    c.globalAlpha *= Math.min(1, fade * 1.6);
    const lift = y - 8 - age * 12;
    if (kind === 'dots') oval(c, x, y - 4, 5 * fade + 2, 3.5 * fade + 1.5, color, 1.8);
    else if (kind === 'snow') {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI + seed;
        line(c, [x - Math.cos(a) * 6, lift - Math.sin(a) * 6, x + Math.cos(a) * 6, lift + Math.sin(a) * 6], '#ffffff', 2.4);
      }
    } else if (kind === 'bubbles') {
      oval(c, x + Math.sin(age * 9 + seed) * 4, lift - age * 12, 4 + (seed % 3), 4 + (seed % 3), 'rgba(200,240,255,0.65)', 1.8);
    } else if (kind === 'hearts') {
      heartPath(c, x, lift, 7);
      ink(c, '#ff5f8f', 2);
    } else if (kind === 'stars') {
      star(c, x, lift, 9, OUTLINE, 5, 0.5);
      star(c, x, lift, 6.5, '#ffd43b', 5, 0.5);
    } else if (kind === 'confetti') {
      c.translate(x, lift + age * 18);
      c.rotate(seed + age * 6);
      box(c, -4, -2.5, 8, 5, 1, RAINBOW[seed % RAINBOW.length], 1.5);
    } else if (kind === 'rainbow') {
      RAINBOW.forEach((col, i) => dot(c, x, y - 28 + i * 4.4, 3.2 * fade + 1, col));
    } else if (kind === 'fire') {
      const s = 4 + fade * 7;
      poly(c, [x - s * 0.7, y - 3, x + Math.sin(age * 12 + seed) * 3, y - 6 - s * 1.7, x + s * 0.7, y - 3], '#ff6a1f', 0);
      dot(c, x, y - 5, s * 0.45, '#ffd43b');
    } else if (kind === 'sparks') {
      for (let i = 0; i < 3; i++) {
        const a = seed + i * 2.1;
        const r = 4 + age * 14;
        line(c, [x + Math.cos(a) * r * 0.5, lift + Math.sin(a) * r * 0.5, x + Math.cos(a) * r, lift + Math.sin(a) * r], i ? '#ffe066' : '#7fe3ff', 2);
      }
    } else if (kind === 'coins') {
      coin(c, x + Math.sin(seed) * 6, y - 6 - Math.sin(Math.min(1, age * 2) * Math.PI) * 14, 5);
    } else if (kind === 'bolts') {
      poly(c, [x - 2, lift - 9, x + 5, lift - 9, x + 1, lift - 2, x + 5, lift - 2, x - 4, lift + 9, x - 1, lift, x - 5, lift], '#ffe45c', 1.6);
    } else if (kind === 'leaves') {
      c.translate(x + Math.sin(age * 7 + seed) * 6, y - 22 + age * 20);
      c.rotate(seed + age * 4);
      oval(c, 0, 0, 5.5, 3, ['#d8702b', '#c23b2b', '#d9a62f'][seed % 3], 1.5);
      line(c, [-4, 0, 4, 0], '#7a3a16', 1);
    } else if (kind === 'smoke') {
      oval(c, x + Math.sin(seed) * 4, lift - age * 6, 4 + age * 7, 4 + age * 7, 'rgba(140,144,158,0.55)', 0);
    } else if (kind === 'pixels') {
      c.fillStyle = ['#31e0ff', '#ff3d8f', '#ffe45c', '#6fe08a'][seed % 4];
      c.fillRect(Math.round((x + Math.sin(seed * 5) * 8) / 4) * 4, Math.round((lift + 4) / 4) * 4, 5, 5);
    }
    c.restore();
  }

  /* ======================================================== button icons */

  // White line icons for the toolbar, drawn inside a 28 x 28 square at (0, 0).
  function icon(c, name, color = '#ffffff', off = false) {
    c.save();
    c.strokeStyle = color;
    c.fillStyle = color;
    c.lineWidth = 2.6;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const path = (pts, close) => {
      c.beginPath();
      c.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
      if (close) c.closePath();
      c.stroke();
    };
    const circle = (x, y, r, fill) => {
      c.beginPath();
      c.arc(x, y, r, 0, TAU);
      if (fill) c.fill(); else c.stroke();
    };
    if (name === 'map') { path([3, 7, 10, 4, 18, 7, 25, 4, 25, 21, 18, 24, 10, 21, 3, 24], true); path([10, 4, 10, 21]); path([18, 7, 18, 24]); }
    else if (name === 'shirt') path([9, 4, 3, 9, 6, 14, 9, 12, 9, 24, 19, 24, 19, 12, 22, 14, 25, 9, 19, 4, 14, 7], true);
    else if (name === 'chat') { path([4, 5, 24, 5, 24, 19, 13, 19, 7, 24, 8, 19, 4, 19], true); for (const x of [10, 14, 18]) circle(x, 12, 1.3, true); }
    else if (name === 'music') { path([11, 20, 11, 6, 22, 4, 22, 18]); circle(8, 20, 3.4, true); circle(19, 18, 3.4, true); }
    else if (name === 'sound') { path([4, 11, 9, 11, 15, 5, 15, 23, 9, 17, 4, 17], true); c.beginPath(); c.arc(15, 14, 6, -0.9, 0.9); c.stroke(); c.beginPath(); c.arc(15, 14, 10, -0.9, 0.9); c.stroke(); }
    else if (name === 'help') { c.beginPath(); c.arc(14, 11, 5.5, Math.PI, Math.PI * 2.4); c.quadraticCurveTo(14, 15, 14, 18); c.stroke(); circle(14, 23, 1.8, true); }
    else if (name === 'home') { path([4, 13, 14, 4, 24, 13]); path([7, 12, 7, 24, 21, 24, 21, 12]); path([12, 24, 12, 17, 16, 17, 16, 24]); }
    else if (name === 'shield') { path([14, 3, 23, 7, 22, 17, 14, 25, 6, 17, 5, 7], true); path([10, 14, 13, 17, 19, 10]); }
    else if (name === 'smile') { circle(14, 14, 10.5); circle(10, 11, 1.6, true); circle(18, 11, 1.6, true); c.beginPath(); c.arc(14, 14, 6, 0.35, Math.PI - 0.35); c.stroke(); }
    else if (name === 'user') { circle(14, 9, 5); c.beginPath(); c.arc(14, 26, 10, Math.PI, 0); c.stroke(); }
    if (off) { c.strokeStyle = '#ff6b6b'; c.lineWidth = 3.4; path([4, 24, 24, 4]); }
    c.restore();
  }

  /* ===================================================== cards and reels */

  function slotSymbol(c, name, x, y, s = 1) {
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    if (name === 'cherry') {
      line(c, [-11, 8, -2, -16, 12, -20], '#3f9c4a', 5);
      line(c, [11, 6, -2, -16], '#3f9c4a', 5);
      for (const [cx, cy] of [[-12, 12], [12, 10]]) { oval(c, cx, cy, 12, 12, '#e0364a', 4); shine(c, cx - 4, cy - 4, 4, 3); }
    } else if (name === 'lemon') {
      c.beginPath();
      c.moveTo(-28, 2);
      c.quadraticCurveTo(-14, -26, 12, -16);
      c.quadraticCurveTo(24, -12, 28, -2);
      c.quadraticCurveTo(14, 26, -12, 16);
      c.quadraticCurveTo(-22, 12, -28, 2);
      ink(c, '#ffd83d', 4);
      shine(c, -8, -9, 9, 5, -0.4);
    } else if (name === 'melon') {
      c.beginPath();
      c.arc(0, -6, 28, 0.12, Math.PI - 0.12);
      c.closePath();
      ink(c, '#4fb34c', 4);
      c.beginPath();
      c.arc(0, -6, 21, 0.1, Math.PI - 0.1);
      c.closePath();
      c.fillStyle = '#ff5f6d';
      c.fill();
      for (const [sx, sy] of [[-10, 2], [0, 8], [10, 2]]) oval(c, sx, sy, 2.2, 3.4, OUTLINE, 0);
    } else if (name === 'bell') {
      c.beginPath();
      c.moveTo(-23, 14);
      c.quadraticCurveTo(-15, 8, -15, -6);
      c.bezierCurveTo(-14, -28, 14, -28, 15, -6);
      c.quadraticCurveTo(15, 8, 23, 14);
      c.closePath();
      ink(c, '#ffc92e', 4);
      oval(c, 0, 20, 6, 6, '#e89a12', 3.5);
      shine(c, -7, -9, 4, 9, 0.2);
    } else if (name === 'star') {
      star(c, 0, 0, 31, OUTLINE, 5, 0.5);
      star(c, 0, 0, 24, '#45c2ff', 5, 0.5);
      shine(c, -5, -8, 4, 3);
    } else if (name === 'seven') {
      poly(c, [-22, -24, 22, -24, 22, -13, 4, 25, -11, 25, 7, -11, -22, -11], '#e0364a', 4);
      shine(c, -12, -19, 8, 2.5, 0);
    } else if (name === 'bar') {
      box(c, -29, -15, 58, 30, 8, '#3a4060', 4);
      label(c, 'BAR', 0, 1, { size: 21, fill: '#ffd76a' });
    } else if (name === 'crown') {
      poly(c, [-26, 18, -29, -16, -13, -2, 0, -24, 13, -2, 29, -16, 26, 18], '#ffc92e', 4);
      box(c, -26, 11, 52, 11, 4, '#f2a418', 3);
      for (const [cx, col] of [[-14, '#45c2ff'], [0, '#e0364a'], [14, '#45c2ff']]) dot(c, cx, 16.5, 3.4, col);
    }
    c.restore();
  }

  function suitShape(c, s, x, y, r) {
    c.fillStyle = s === 1 || s === 2 ? '#d62f45' : '#222640';
    if (s === 1) { heartPath(c, x, y, r); c.fill(); }
    else if (s === 2) { c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r * 0.8, y); c.lineTo(x, y + r); c.lineTo(x - r * 0.8, y); c.fill(); }
    else if (s === 0) {
      c.save(); c.translate(x, y); c.scale(1, -1); heartPath(c, 0, r * 0.15, r * 0.95); c.fill(); c.restore();
      c.fillRect(x - r * 0.16, y, r * 0.32, r);
    } else {
      for (const [dx, dy] of [[0, -0.45], [-0.5, 0.2], [0.5, 0.2]]) dot(c, x + dx * r, y + dy * r, r * 0.45, c.fillStyle);
      c.fillRect(x - r * 0.16, y, r * 0.32, r);
    }
  }

  // card = { r: 1..13, s: 0..3 }, or null for a face-down card. (x, y) is top-left.
  function playingCard(c, x, y, card, w = 60, h = 86) {
    box(c, x, y, w, h, w * 0.14, card ? '#ffffff' : '#c22f40', 2.5);
    if (!card) {
      box(c, x + 5, y + 5, w - 10, h - 10, 5, '#a32536', 2);
      star(c, x + w / 2, y + h / 2, w * 0.24, '#ffd76a', 5, 0.45);
      return;
    }
    const rank = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' }[card.r] || String(card.r);
    c.save();
    c.font = `700 ${w * 0.34}px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = card.s === 1 || card.s === 2 ? '#d62f45' : '#222640';
    c.fillText(rank, x + w * 0.27, y + w * 0.27);
    c.restore();
    suitShape(c, card.s, x + w * 0.57, y + h * 0.62, w * 0.23);
  }

  /* ============================================================== casino */

  // One floor tile of the casino. (x, y) is the top-left of a T-sized tile.
  const FLOORS = {
    g: ['#d8d0c0', '#cdc5b3'], c: ['#6a232e', '#64202b'], s: ['#2b2e45', '#282b41'], h: ['#1f3a31', '#1c352d'],
    l: ['#6e4c34', '#66462f'], o: ['#67625c', '#5f5a55'], p: ['#869688', '#7c8c7e'], u: ['#6c6a66', '#66645f'],
    b: ['#c4ae92', '#7a5c48'], v: ['#2b272f', '#27232b'],
  };
  function floor(c, kind, x, y, tx, ty, T) {
    const [light, dark] = FLOORS[kind] || FLOORS.c;
    c.fillStyle = (tx + ty) & 1 ? light : dark;
    c.fillRect(x, y, T, T);
    const mid = T / 2;
    if (kind === 'g') {
      const k = hash(tx, ty, 90) * T;
      line(c, [x + k, y + 3, x + k * 0.6 + 8, y + mid, x + k * 0.8 + 4, y + T - 4], 'rgba(120,108,92,0.25)', 1.5);
      c.strokeStyle = 'rgba(150,130,90,0.4)';
      c.lineWidth = 1;
      c.strokeRect(x + 0.5, y + 0.5, T - 1, T - 1);
    } else if (kind === 'c') {
      c.strokeStyle = 'rgba(196,156,70,0.35)';
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(x + mid, y + 6);
      c.lineTo(x + T - 6, y + mid);
      c.lineTo(x + mid, y + T - 6);
      c.lineTo(x + 6, y + mid);
      c.closePath();
      c.stroke();
      dot(c, x, y, 2.2, '#a8823a');
    } else if (kind === 's') {
      dot(c, x + 13, y + 13, 2.2, '#a8884a');
      dot(c, x + T - 13, y + T - 13, 2.2, '#5a6090');
      line(c, [x + 8, y + T - 8, x + 18, y + T - 18], '#393d5a', 2);
    } else if (kind === 'h') {
      if ((tx + ty) % 2 === 0) poly(c, [x + mid, y + 14, x + mid + 7, y + mid, x + mid, y + T - 14, x + mid - 7, y + mid], '#2c4c40', 0);
      else dot(c, x + mid, y + mid, 2.4, '#b8963c');
    } else if (kind === 'l') {
      for (let i = 0; i < 4; i++) {
        c.fillStyle = ['#6e4c34', '#664630', '#76523a'][(hash(tx, ty * 4 + i, 93) * 3) | 0];
        c.fillRect(x, y + i * (T / 4), T, T / 4);
        c.fillStyle = 'rgba(30,16,8,0.4)';
        c.fillRect(x, y + (i + 1) * (T / 4) - 1.4, T, 1.4);
      }
    } else if (kind === 'o') {
      for (let i = 1; i < 3; i++) {
        c.fillStyle = 'rgba(20,18,16,0.35)';
        c.fillRect(x, y + i * (T / 3), T, 1.6);
      }
      c.fillRect(x + (hash(tx, ty, 94) * (T - 6) | 0), y, 1.6, T / 3);
      if (hash(tx, ty, 95) < 0.12) oval(c, x + mid, y + mid + 6, 11, 4, 'rgba(235,242,250,0.5)', 0);
    } else if (kind === 'p' || kind === 'b') {
      c.strokeStyle = 'rgba(40,32,24,0.3)';
      c.lineWidth = 1;
      c.strokeRect(x + 0.5, y + 0.5, T - 1, T - 1);
    } else if (kind === 'u') {
      c.strokeStyle = 'rgba(20,18,16,0.35)';
      c.lineWidth = 2;
      if (tx % 2 === 0) { c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + T); c.stroke(); }
      if (ty % 2 === 0) { c.beginPath(); c.moveTo(x, y); c.lineTo(x + T, y); c.stroke(); }
      if (hash(tx, ty, 96) < 0.25) dot(c, x + 10 + hash(tx, ty, 97) * 28, y + 10 + hash(tx, ty, 98) * 28, 1.6, '#524f4a');
    } else if (kind === 'v') {
      c.strokeStyle = 'rgba(0,0,0,0.55)';
      c.lineWidth = 2;
      const off = ty % 2 ? mid : 0;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + T, y);
      c.moveTo(x + off, y);
      c.lineTo(x + off, y + T);
      c.stroke();
      if (hash(tx, ty, 99) < 0.14) line(c, [x + 9, y + 14, x + 20, y + 22, x + 24, y + 36], 'rgba(0,0,0,0.5)', 1.4);
    }
  }

  const WALL_FACES = { g: '#a89878', c: '#4c1c26', s: '#22243a', h: '#142b23', l: '#46301f', p: '#3a5044', u: '#4a4843', b: '#664a36', v: '#3c0f16', '#': '#4c1c26' };

  /*
   * A wall tile. If the tile below is floor (room is its letter) it shows a
   * front face there; otherwise only the top of the wall is seen.
   */
  function wall(c, x, y, T, room) {
    c.fillStyle = '#221c33';
    c.fillRect(x, y, T, T);
    if (!room) return;
    if (room === 'o') { // the parapet: night sky over the town, then a rail
      const sky = c.createLinearGradient(0, y, 0, y + T);
      sky.addColorStop(0, '#141a33');
      sky.addColorStop(1, '#27335a');
      c.fillStyle = sky;
      c.fillRect(x, y, T, T);
      for (let i = 0; i < 4; i++) {
        const h = 6 + hash((x / T) | 0, i, 120) * 18;
        c.fillStyle = '#10142a';
        c.fillRect(x + i * (T / 4), y + T - 12 - h, T / 4 - 2, h);
        if (hash((x / T) | 0, i, 121) < 0.6) { c.fillStyle = '#e8c870'; c.fillRect(x + i * (T / 4) + 3, y + T - 8 - h, 2.5, 2.5); }
      }
      c.fillStyle = '#b8bcc8';
      c.fillRect(x, y + T - 16, T, 4);
      c.fillRect(x + 4, y + T - 14, 3, 14);
      c.fillRect(x + T / 2 + 4, y + T - 14, 3, 14);
      c.fillStyle = OUTLINE;
      c.fillRect(x, y + T - 3, T, 3);
      return;
    }
    const top = y + T * 0.2;
    c.fillStyle = WALL_FACES[room] || WALL_FACES.c;
    c.fillRect(x, top, T, T * 0.8);
    c.fillStyle = 'rgba(255,255,255,0.06)';
    c.fillRect(x + 6, top + 8, T - 12, T * 0.8 - 20);
    if (room === 'v') {
      c.fillStyle = 'rgba(0,0,0,0.35)';
      c.fillRect(x, top + T * 0.4, T, 2);
      c.fillRect(x + T / 2, top, 2, T * 0.4);
    }
    c.fillStyle = room === 'u' ? '#8c8880' : '#c49c46';
    c.fillRect(x, top, T, 5);
    c.fillRect(x, y + T - 9, T, 3);
    c.fillStyle = OUTLINE;
    c.fillRect(x, top - 1.5, T, 3);
    c.fillRect(x, y + T - 3, T, 3);
  }

  // Soft light added on top of signs and machines.
  function addGlow(c, x, y, r, color, strength = 0.3) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    glow(c, x, y, r, color, strength);
    c.restore();
  }

  function neonSign(c, x, y, text, color, t) {
    const w = textWidth(c, text, 20) + 30;
    box(c, x - w / 2, y - 17, w, 34, 12, '#1b1636');
    c.save();
    c.shadowColor = color;
    c.shadowBlur = 14;
    roundPath(c, x - w / 2 + 4, y - 13, w - 8, 26, 9);
    c.strokeStyle = color;
    c.lineWidth = 2.5;
    c.stroke();
    c.restore();
    label(c, text, x, y + 1, { size: 20, fill: shade(color, 0.55), glowColor: color });
    addGlow(c, x, y, w * 0.62, color, 0.14 + Math.sin(t * 3 + x) * 0.04);
  }

  // An upright arcade or slot cabinet: body, lit top and screen.
  function cabinet(c, x, y, color, w, h) {
    shadow(c, x, y + 2, w * 0.66, 11);
    box(c, x - w / 2, y - h, w, h, 11, color);
    box(c, x - w / 2 - 3, y - h - 12, w + 6, 20, 9, shade(color, 0.25));
    box(c, x - w / 2 + 4, y - 30, w - 8, 14, 6, shade(color, -0.3), 2.5);
    shine(c, x - w / 2 + 7, y - h * 0.5, 2.5, h * 0.2, 0, 0.45);
  }

  function table(c, x, y, w, felt) {
    shadow(c, x, y + 6, w * 0.56, 17);
    for (const dx of [-w * 0.32, w * 0.32]) box(c, x + dx - 8, y - 22, 16, 28, 6, '#6d3f2f');
    oval(c, x, y - 28, w / 2, 33, '#8a5134');
    oval(c, x, y - 31, w / 2 - 9, 25, felt, 2.5);
  }

  function chips(c, x, y, color, n) {
    for (let i = 0; i < n; i++) oval(c, x, y - i * 4, 7, 3.6, color, 1.8);
  }

  const COUCH_COLORS = ['#8c3c3c', '#36655f', '#524780'];

  // A floor grate. (The Owner Vault's hatch is one of these, with hinges.)
  function grate(c, x, y, w, h, hinged) {
    box(c, x - w / 2 - 4, y - h / 2 - 4, w + 8, h + 8, 5, '#57545c', 2.5);
    box(c, x - w / 2, y - h / 2, w, h, 3, '#141218', 2);
    for (let i = 1; i < 5; i++) box(c, x - w / 2 + (i * w) / 5 - 2, y - h / 2 + 2, 4, h - 4, 1.5, '#6c6972', 1);
    for (const dx of [-1, 1]) for (const dy of [-1, 1]) dot(c, x + dx * (w / 2 + 0.5), y + dy * (h / 2 + 0.5), 1.8, '#a8a5ae');
    if (hinged) for (const dx of [-12, 12]) box(c, x + dx - 5, y - h / 2 - 7, 10, 7, 2, '#8c8992', 1.8);
  }

  function flame(c, x, y, s, t, seed) {
    for (const [col, k, speed] of [['#e0602c', 1, 7], ['#f0a032', 0.68, 9], ['#ffe27a', 0.38, 11]]) {
      const sway = Math.sin(t * speed + seed) * 2.4 * s;
      const h = (26 + Math.sin(t * speed * 1.3 + seed * 2) * 5) * s * k;
      c.beginPath();
      c.moveTo(x - 10 * s * k, y);
      c.quadraticCurveTo(x - 11 * s * k, y - h * 0.55, x + sway, y - h);
      c.quadraticCurveTo(x + 11 * s * k, y - h * 0.55, x + 10 * s * k, y);
      c.quadraticCurveTo(x, y + 4 * s * k, x - 10 * s * k, y);
      c.closePath();
      c.fillStyle = col;
      c.fill();
    }
    addGlow(c, x, y - 14 * s, 46 * s, '#ffa040', 0.26 + Math.sin(t * 9 + seed) * 0.04);
  }

  // A felt table with a tag naming the game.
  function gameTable(c, x, y, name, felt, w = 150) {
    table(c, x, y, w, felt);
    const tw = textWidth(c, name, 11) + 16;
    box(c, x - tw / 2, y - 14, tw, 17, 6, '#241c14', 2);
    label(c, name, x, y - 5, { size: 11, fill: '#f0cf6c', outline: 0 });
  }

  function die(c, x, y, s, face) {
    box(c, x - s / 2, y - s / 2, s, s, 3, '#f4efe2', 2);
    const q = s * 0.26;
    const pips = [[[0, 0]], [[-q, -q], [q, q]], [[-q, -q], [0, 0], [q, q]], [[-q, -q], [q, -q], [-q, q], [q, q]],
      [[-q, -q], [q, -q], [0, 0], [-q, q], [q, q]], [[-q, -q], [q, -q], [-q, 0], [q, 0], [-q, q], [q, q]]][face];
    for (const [dx, dy] of pips) dot(c, x + dx, y + dy, s * 0.09, OUTLINE);
  }

  function wheelOfMoney(c, x, y, t) {
    shadow(c, x, y + 2, 58, 12);
    poly(c, [x - 36, y, x - 8, y - 62, x + 8, y - 62, x + 36, y], '#5a3c28');
    box(c, x - 46, y - 6, 92, 10, 4, '#46301f');
    const cy = y - 90;
    oval(c, x, cy, 58, 58, '#b8903c', 4);
    const colors = ['#9c3c3c', '#e6dcc0', '#34566e', '#e6dcc0', '#3c6e50', '#e6dcc0', '#c49c3c', '#e6dcc0'];
    const spin = t * 0.45;
    for (let i = 0; i < 16; i++) {
      c.beginPath();
      c.moveTo(x, cy);
      c.arc(x, cy, 49, spin + (i / 16) * TAU, spin + ((i + 1) / 16) * TAU);
      c.closePath();
      c.fillStyle = colors[i % 8];
      c.fill();
    }
    for (let i = 0; i < 16; i++) {
      const a = spin + (i / 16) * TAU;
      dot(c, x + Math.cos(a) * 53.5, cy + Math.sin(a) * 53.5, 2.4, '#fff4d0');
    }
    oval(c, x, cy, 49, 49, null, 2);
    oval(c, x, cy, 11, 11, '#e0bc52', 3);
    poly(c, [x - 7, cy - 64, x + 7, cy - 64, x, cy - 46], '#d8404c', 2.5);
  }

  // Draw a casino object standing at (x, y). t is time, extra is the object's data.
  function casinoObject(c, kind, x, y, t, v = 0, extra = null) {
    const high = !!(extra && extra.high);
    const felt = high ? '#5c1f2c' : '#27704c';
    if (kind === 'slot') {
      const color = high ? '#8a6c24' : ['#7c3454', '#33507c', '#86622a'][v % 3];
      cabinet(c, x, y, color, 44, 78);
      box(c, x - 17, y - 64, 34, 24, 5, '#f0ead8', 2.5);
      const names = ['cherry', 'seven', 'bell', 'star', 'lemon'];
      for (let i = 0; i < 3; i++) {
        slotSymbol(c, names[(Math.floor(t * 0.8 + x * 0.1) + i * 2 + v) % names.length], x - 10.5 + i * 10.5, y - 52, 0.17);
      }
      label(c, high ? 'HIGH' : 'SLOT', x, y - 78, { size: 11, fill: '#fff0b0' });
      for (let i = 0; i < 3; i++) dot(c, x - 10 + i * 10, y - 35, 2.2, (Math.floor(t * 3 + x) + i) % 3 ? '#5a4a30' : '#ffe27a');
      beam(c, x + 23, y - 36, x + 27, y - 56, 3, '#c8cdd4');
      oval(c, x + 27, y - 58, 5, 5, '#c8484c', 2.5);
    } else if (kind === 'jackpot') {
      cabinet(c, x, y, '#7c2432', 106, 118);
      box(c, x - 52, y - 154, 104, 30, 13, '#c49c3c');
      label(c, 'JACKPOT', x, y - 139, { size: 19, fill: '#ffffff' });
      box(c, x - 42, y - 98, 84, 42, 8, '#f0ead8', 3);
      for (let i = 0; i < 3; i++) {
        box(c, x - 38 + i * 26, y - 94, 24, 34, 4, '#fff6de', 1.5);
        slotSymbol(c, 'crown', x - 26 + i * 26, y - 77, 0.36);
      }
      for (let i = 0; i < 7; i++) dot(c, x - 42 + i * 14, y - 112, 3.6, (Math.floor(t * 4) + i) % 2 ? '#fff7d6' : '#c49c3c');
      label(c, '500x', x, y - 42, { size: 17, fill: '#f0cf6c' });
    } else if (kind === 'atm') {
      cabinet(c, x, y, '#2f6a4e', 46, 74);
      box(c, x - 16, y - 62, 32, 22, 5, '#b8ecd0', 2.5);
      coin(c, x, y - 51, 8);
      label(c, 'ATM', x, y - 76, { size: 13 });
    } else if (kind === 'blackjack') {
      gameTable(c, x, y, high ? 'BLACKJACK HIGH' : 'BLACKJACK', felt);
      c.beginPath();
      c.ellipse(x, y - 40, 44, 12, 0, 0.1, Math.PI - 0.1);
      c.strokeStyle = 'rgba(255,255,255,0.55)';
      c.lineWidth = 2;
      c.stroke();
      playingCard(c, x - 22, y - 48, { r: 1, s: 0 }, 19, 26);
      playingCard(c, x + 2, y - 48, { r: 13, s: 1 }, 19, 26);
      chips(c, x - 48, y - 26, '#a8444a', 4);
      chips(c, x + 46, y - 28, '#3c5c9c', 3);
    } else if (kind === 'roulette') {
      gameTable(c, x, y, high ? 'ROULETTE HIGH' : 'ROULETTE', felt, 162);
      oval(c, x - 40, y - 36, 27, 17, '#6a4430', 2.5);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU + t * 0.7;
        oval(c, x - 40 + Math.cos(a) * 18, y - 36 + Math.sin(a) * 10.5, 4.5, 3.4, i % 2 ? '#a83844' : '#25252e', 0);
      }
      oval(c, x - 40, y - 36, 8, 5, '#e0bc52', 2);
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 3; j++) box(c, x - 4 + i * 15, y - 47 + j * 9.5, 13, 8, 2, (i + j) % 2 ? '#a83844' : '#25252e', 1.2);
      }
      chips(c, x + 60, y - 24, '#c49c3c', 3);
    } else if (kind === 'dice') {
      gameTable(c, x, y, high ? 'DICE HIGH' : 'DICE', felt);
      const roll = Math.floor(t * 0.6 + x);
      die(c, x - 14, y - 36, 17, roll % 6);
      die(c, x + 10, y - 31, 17, (roll * 5 + 2) % 6);
      chips(c, x - 48, y - 26, '#c49c3c', 3);
      chips(c, x + 44, y - 27, '#a8444a', 4);
    } else if (kind === 'crash') {
      gameTable(c, x, y, high ? 'CRASH HIGH' : 'CRASH', high ? felt : '#2e3450');
      box(c, x - 30, y - 84, 60, 40, 5, '#101426', 3);
      const k = (t * 0.35 + x * 0.01) % 1;
      c.beginPath();
      c.moveTo(x - 24, y - 50);
      for (let i = 1; i <= 12; i++) {
        const u = (i / 12) * k;
        c.lineTo(x - 24 + u * 48, y - 50 - u * u * 28);
      }
      c.strokeStyle = '#e8724c';
      c.lineWidth = 3;
      c.stroke();
      dot(c, x - 24 + k * 48, y - 50 - k * k * 28, 3.2, '#ffe27a');
      chips(c, x - 48, y - 26, '#3c5c9c', 3);
      chips(c, x + 46, y - 28, '#a8444a', 2);
    } else if (kind === 'plinko') {
      gameTable(c, x, y, 'PLINKO', '#27607a');
      box(c, x - 28, y - 90, 56, 52, 5, '#162636', 3);
      for (let r = 0; r < 5; r++) for (let i = 0; i <= r; i++) dot(c, x + (i - r / 2) * 9, y - 82 + r * 8, 1.8, '#e8e4d8');
      const k = (t * 0.7 + x * 0.013) % 1;
      dot(c, x + Math.sin(k * 15) * 6 * k * 2, y - 86 + k * 40, 3.4, '#f0c444');
      for (let i = 0; i < 5; i++) box(c, x - 24 + i * 10, y - 45, 8, 5, 1, ['#a8444a', '#c07a34', '#c4ac44', '#c07a34', '#a8444a'][i], 1);
    } else if (kind === 'mines') {
      gameTable(c, x, y, 'MINES', '#3e6636');
      const open = Math.floor(t * 1.2 + x) % 16;
      box(c, x - 26, y - 52, 52, 32, 4, '#1c2418', 2.5);
      for (let r = 0; r < 3; r++) {
        for (let i = 0; i < 5; i++) {
          const hit = r * 5 + i === open;
          box(c, x - 23.5 + i * 9.6, y - 49.5 + r * 9.3, 8, 7.6, 1.5, hit ? '#f0cf6c' : '#71845c', 1);
        }
      }
      oval(c, x + 48, y - 31, 8, 8, '#2a2c34', 2);
      line(c, [x + 51, y - 37, x + 56, y - 43], '#c49c3c', 2);
    } else if (kind === 'wheel') {
      wheelOfMoney(c, x, y, t);
      if (high) label(c, 'HIGH', x, y - 24, { size: 12, fill: '#f0cf6c' });
    } else if (kind === 'cage') {
      shadow(c, x, y + 3, 250, 12);
      box(c, x - 240, y - 124, 480, 126, 8, '#46301f');
      for (const dx of [-150, 0, 150]) {
        box(c, x + dx - 52, y - 104, 104, 64, 6, '#17231d', 3);
        character(c, x + dx, y - 42, { color: '#3d7a5a', hat: 'none', t, seed: dx, lookY: 0.6 });
        for (let i = 0; i < 7; i++) box(c, x + dx - 48 + i * 16, y - 104, 4, 64, 2, '#d4ac4c', 1.5);
        box(c, x + dx - 58, y - 44, 116, 10, 3, '#8a5c3a', 2.5);
        chips(c, x + dx - 40, y - 46, '#c49c3c', 3);
      }
      for (const dx of [-210, -75, 75, 210]) box(c, x + dx - 9, y - 112, 18, 112, 4, '#5a3c28', 2.5);
      box(c, x - 74, y - 132, 148, 24, 6, '#241c14');
      label(c, 'CASHIER', x, y - 120, { size: 15, fill: '#f0cf6c' });
    } else if (kind === 'bar') {
      shadow(c, x, y + 4, 130, 14);
      box(c, x - 108, y - 128, 216, 92, 8, '#46301f');
      for (let i = 0; i < 12; i++) {
        const col = ['#4c8a58', '#a8484c', '#41688c', '#c4a044', '#6a5490'][i % 5];
        box(c, x - 98 + i * 17, y - 114 - (i % 3) * 3, 10, 24 + (i % 3) * 3, 4, col, 2);
        box(c, x - 95 + i * 17, y - 121 - (i % 3) * 3, 4, 8, 1, col, 1.5);
      }
      line(c, [x - 104, y - 88, x + 104, y - 88], '#8a5c3a', 5);
      character(c, x, y - 28, { color: (extra && extra.color) || '#c85050', hat: (extra && extra.hat) || 'flower', t, seed: 3, lookY: 0.7 });
      box(c, x - 120, y - 38, 240, 40, 9, '#6a4430');
      box(c, x - 126, y - 50, 252, 17, 7, '#a8784e');
      for (let i = -2; i <= 2; i++) box(c, x + i * 44 - 14, y - 27, 28, 22, 5, '#5a3c28', 2);
      for (const dx of [-76, 54]) { box(c, x + dx, y - 65, 13, 17, 4, '#e8eef0', 2); box(c, x + dx + 2, y - 61, 9, 11, 2, '#b0743c', 0); }
    } else if (kind === 'counter') {
      shadow(c, x, y + 4, 138, 13);
      box(c, x - 116, y - 112, 232, 72, 7, '#3e2c20');
      box(c, x - 100, y - 102, 70, 44, 3, '#1f2a24', 2.5);
      for (let i = 0; i < 4; i++) box(c, x - 92, y - 95 + i * 9, 34 + (i % 2) * 18, 3, 1, '#d8d4c4', 0);
      box(c, x + 40, y - 82, 54, 40, 6, '#8c9098', 3);
      for (const dx of [52, 76]) box(c, x + dx, y - 60, 8, 12, 2, '#3c4048', 1.5);
      line(c, [x + 56, y - 92 - Math.sin(t * 2) * 2, x + 60, y - 100, x + 56, y - 108], 'rgba(230,230,235,0.5)', 3);
      character(c, x - 4, y - 28, { color: (extra && extra.color) || '#8a5a3c', hat: 'none', t, seed: 5, lookY: 0.7 });
      box(c, x - 130, y - 38, 260, 40, 7, '#7c5638');
      box(c, x - 135, y - 49, 270, 15, 6, '#c4ae92');
      for (const dx of [-96, -76, 74]) box(c, x + dx, y - 62, 12, 14, 4, '#e8e4da', 2);
    } else if (kind === 'screen') {
      box(c, x - 118, y - 122, 236, 108, 9, '#17181f', 3.5);
      box(c, x - 109, y - 113, 218, 90, 5, '#0f2236', 2);
      addGlow(c, x, y - 68, 130, '#4c8cc8', 0.1);
      box(c, x - 14, y - 14, 28, 14, 3, '#3c4048', 2.5);
    } else if (kind === 'board') {
      shadow(c, x, y, 52, 9);
      for (const dx of [-40, 40]) beam(c, x + dx, y, x + dx, y - 40, 6, '#5a3c28');
      box(c, x - 54, y - 112, 108, 82, 7, '#8a6a30');
      box(c, x - 46, y - 104, 92, 68, 3, '#161c24', 2.5);
    } else if (kind === 'pooltable') {
      shadow(c, x, y + 4, 80, 14);
      for (const dx of [-54, 54]) box(c, x + dx - 7, y - 22, 14, 28, 4, '#46301f');
      box(c, x - 72, y - 52, 144, 40, 10, '#6a4430');
      box(c, x - 62, y - 47, 124, 28, 4, '#27704c', 2.5);
      for (const [dx, dy] of [[-56, -44], [0, -45], [56, -44], [-56, -22], [0, -21], [56, -22]]) dot(c, x + dx, y + dy, 3.6, '#0e120e');
      ['#e8c23c', '#a8383e', '#3a5c9c', '#26262e', '#c46a2c'].forEach((col, i) => oval(c, x + 14 + (i % 3) * 8 + (i > 2 ? 4 : 0), y - 35 + (i > 2 ? 6 : 0), 4, 4, col, 1.5));
      oval(c, x - 30, y - 32, 4, 4, '#f4f0e4', 1.5);
      beam(c, x - 80, y - 12, x - 38, y - 30, 3, '#c49c6c');
    } else if (kind === 'dartboard') {
      shadow(c, x, y, 18, 6);
      beam(c, x, y, x, y - 44, 6, '#5a3c28');
      oval(c, x, y - 68, 27, 27, '#25252e', 3);
      for (const [r, col] of [[22, '#e6dcc0'], [16, '#a8383e'], [10, '#e6dcc0'], [5, '#3c6e50']]) oval(c, x, y - 68, r, r, col, 1);
      dot(c, x, y - 68, 2, '#a8383e');
    } else if (kind === 'telescope') {
      stamp(c, 'telescope', 0, x, y);
    } else if (kind === 'firepit') {
      oval(c, x, y - 6, 34, 17, '#4a4642', 3);
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * TAU;
        oval(c, x + Math.cos(a) * 31, y - 6 + Math.sin(a) * 15, 7.5, 6, i % 2 ? '#8c8880' : '#77736c', 2.2);
      }
      beam(c, x - 17, y - 3, x + 15, y - 14, 7, '#6e4a30');
      beam(c, x + 17, y - 3, x - 15, y - 14, 7, '#5a3c28');
      flame(c, x, y - 8, 1.15, t, x);
    } else if (kind === 'safe') {
      shadow(c, x, y + 2, 32, 9);
      box(c, x - 28, y - 62, 56, 64, 7, '#565a64');
      box(c, x - 22, y - 56, 44, 52, 4, '#6a6e7a', 2);
      oval(c, x - 4, y - 32, 11, 11, '#c8cdd4', 2.5);
      line(c, [x - 4, y - 32, x - 4, y - 40], OUTLINE, 2);
      beam(c, x + 11, y - 38, x + 11, y - 24, 4, '#e0bc52');
    } else if (kind === 'gold') {
      shadow(c, x, y + 2, 38, 9);
      box(c, x - 34, y - 12, 68, 14, 3, '#5a3c28');
      for (const [row, n] of [[0, 3], [1, 2], [2, 1]]) {
        for (let i = 0; i < n; i++) {
          const bx = x + (i - (n - 1) / 2) * 21;
          const by = y - 14 - row * 12;
          poly(c, [bx - 10, by, bx - 7, by - 11, bx + 7, by - 11, bx + 10, by], '#e0b840', 2);
          line(c, [bx - 5, by - 8, bx + 3, by - 8], '#fff0a8', 2);
        }
      }
    } else if (kind === 'vaultdoor') {
      box(c, x - 70, y - 128, 140, 130, 10, '#4a4c54');
      oval(c, x, y - 64, 56, 56, '#7c808a', 4);
      oval(c, x, y - 64, 44, 44, '#8c909a', 2.5);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU;
        dot(c, x + Math.cos(a) * 50, y - 64 + Math.sin(a) * 50, 3.4, '#3c3e46');
      }
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU + 0.5;
        beam(c, x, y - 64, x + Math.cos(a) * 28, y - 64 + Math.sin(a) * 28, 6, '#c8cdd4');
        oval(c, x + Math.cos(a) * 30, y - 64 + Math.sin(a) * 30, 5, 5, '#c8cdd4', 2);
      }
      oval(c, x, y - 64, 9, 9, '#e0bc52', 2.5);
    } else if (kind === 'hatch') {
      grate(c, x, y, 54, 36, true);
    } else if (kind === 'vent') {
      grate(c, x, y, 36, 24, false);
    } else if (kind === 'throne') {
      shadow(c, x, y + 3, 52, 13);
      box(c, x - 44, y - 10, 88, 14, 4, '#3a363e');
      box(c, x - 32, y - 126, 64, 100, 8, '#c49c3c');
      box(c, x - 23, y - 116, 46, 82, 6, '#7c1c28', 2.5);
      for (const dx of [-32, 0, 32]) oval(c, x + dx, y - 130 - (dx ? 0 : 8), 7, 7, '#e0bc52', 2.5);
      box(c, x - 34, y - 40, 68, 26, 7, '#9c2432');
      for (const dx of [-40, 28]) box(c, x + dx, y - 56, 12, 48, 5, '#c49c3c');
      dot(c, x, y - 100, 5, '#4cc0d8');
    } else if (kind === 'modDesk') {
      shadow(c, x, y + 3, 68, 11);
      for (const [dx, hue] of [[-34, '#4cb8d8'], [20, '#d8a444']]) {
        box(c, x + dx - 24, y - 90, 48, 34, 4, '#17181f', 3);
        for (let i = 0; i < 3; i++) box(c, x + dx - 17, y - 82 + i * 8, 14 + ((i * 11 + Math.floor(t * 2)) % 18), 3, 1, hue, 0);
        box(c, x + dx - 4, y - 56, 8, 14, 2, '#3c4048', 2);
        addGlow(c, x + dx, y - 74, 34, hue, 0.14);
      }
      box(c, x - 62, y - 44, 124, 16, 4, '#5a2028');
      box(c, x - 56, y - 30, 112, 32, 4, '#3a141a');
      box(c, x - 18, y - 45, 36, 7, 2, '#8c909a', 1.8);
      star(c, x, y - 15, 9, '#e0bc52', 4, 0.3);
    } else if (kind === 'hammerStand') {
      shadow(c, x, y + 2, 32, 9);
      box(c, x - 30, y - 16, 60, 18, 5, '#3a363e');
      box(c, x - 20, y - 24, 40, 10, 3, '#57545c', 2.5);
      if (!(extra && extra.taken)) {
        line(c, [x, y - 24, x, y - 88], OUTLINE, 10);
        line(c, [x, y - 24, x, y - 88], '#8a5a32', 5);
        box(c, x - 27, y - 110, 54, 30, 7, '#c8323c', 3);
        box(c, x - 21, y - 105, 9, 20, 3, '#f2b84b', 2);
        box(c, x + 12, y - 105, 9, 20, 3, '#f2b84b', 2);
        addGlow(c, x, y - 90, 56, '#ff5060', 0.12 + Math.sin(t * 2.4) * 0.05);
      }
    } else if (kind === 'banBoard') {
      box(c, x - 70, y - 118, 140, 112, 8, '#6a4430');
      box(c, x - 62, y - 110, 124, 96, 3, '#2a1418', 2.5);
      label(c, 'BANNED', x, y - 98, { size: 13, fill: '#ff7078', outline: 0 });
    } else if (kind === 'treasury') {
      shadow(c, x, y + 3, 56, 10);
      box(c, x - 50, y - 40, 100, 42, 7, '#3a363e');
      box(c, x - 40, y - 96, 80, 52, 6, '#17181f', 3);
      for (let i = 0; i < 6; i++) {
        const h = 8 + ((i * 13 + 7) % 30) + Math.sin(t * 1.5 + i) * 3;
        box(c, x - 32 + i * 11.5, y - 52 - h, 7, h, 1.5, '#58c88c', 0);
      }
      for (const dx of [-30, -14, 22]) chips(c, x + dx, y - 20, '#e0b840', 4);
    } else if (kind === 'ladder') {
      oval(c, x, y, 34, 18, 'rgba(255,240,190,0.18)', 0);
      for (const dx of [-17, 17]) beam(c, x + dx, y, x + dx, y - 118, 6, '#8c9098');
      for (let i = 1; i < 9; i++) beam(c, x - 17, y - i * 13, x + 17, y - i * 13, 4, '#a8acb4');
      addGlow(c, x, y - 120, 48, '#fff0b0', 0.28);
    } else if (kind === 'brazier') {
      shadow(c, x, y, 20, 7);
      beam(c, x, y, x, y - 30, 7, '#3a363e');
      beam(c, x - 13, y, x, y - 12, 4, '#3a363e');
      beam(c, x + 13, y, x, y - 12, 4, '#3a363e');
      poly(c, [x - 20, y - 44, x + 20, y - 44, x + 12, y - 28, x - 12, y - 28], '#57545c');
      flame(c, x, y - 43, 1, t, x + y);
    } else if (kind === 'banner') {
      const sway = Math.sin(t * 1.4 + x) * 2;
      beam(c, x - 30, y - 112, x + 30, y - 112, 5, '#e0bc52');
      poly(c, [x - 24, y - 110, x + 24, y - 110, x + 24 + sway, y - 36, x + sway, y - 52, x - 24 + sway, y - 36], '#8c1c2a');
      box(c, x - 2.5 + sway * 0.5, y - 100, 5, 32, 2, '#e8e4da', 1.8);
      box(c, x - 11 + sway * 0.5, y - 76, 22, 5, 2, '#e0bc52', 1.8);
      dot(c, x + sway * 0.5, y - 64, 4, '#e0bc52');
    } else if (kind === 'statue') {
      shadow(c, x, y + 3, 52, 13);
      box(c, x - 42, y - 28, 84, 32, 6, '#8a867e');
      box(c, x - 33, y - 40, 66, 16, 5, '#a29d94');
      stamp(c, 'swordstone', 0, x, y - 34);
      label(c, 'EXCALIBUR', x, y - 11, { size: 10, fill: '#f0cf6c' });
    } else if (kind === 'stool') {
      shadow(c, x, y, 13, 5);
      beam(c, x, y, x, y - 18, 4, '#8c9098');
      oval(c, x, y - 21, 13, 7, '#8c3c3c');
    } else if (kind === 'couch') {
      const color = COUCH_COLORS[v % 3];
      shadow(c, x, y + 2, 64, 12);
      box(c, x - 54, y - 52, 108, 36, 15, shade(color, -0.12));
      box(c, x - 58, y - 28, 116, 28, 12, color);
      for (const dx of [-58, 38]) box(c, x + dx, y - 42, 20, 40, 10, shade(color, 0.1));
      line(c, [x, y - 24, x, y - 6], shade(color, -0.3), 2.5);
      shine(c, x - 24, y - 43, 14, 4, 0);
    } else if (kind === 'table') {
      shadow(c, x, y, 24, 9);
      beam(c, x, y - 2, x, y - 16, 6, '#46301f');
      oval(c, x, y - 20, 24, 11, '#a8784e');
      box(c, x - 6, y - 32, 10, 12, 3, '#e8eef0', 2);
    } else if (kind === 'plant') {
      shadow(c, x, y, 20, 7);
      for (const [dx, dy, a] of [[-14, -34, -0.7], [14, -34, 0.7], [-7, -48, -0.3], [8, -46, 0.3], [0, -54, 0]]) {
        oval(c, x + dx, y + dy, 7, 17, '#357c4a', 2.5, a);
      }
      poly(c, [x - 16, y - 22, x + 16, y - 22, x + 11, y + 2, x - 11, y + 2], '#8c6048');
      box(c, x - 18, y - 27, 36, 9, 4, '#a87c5c', 2.5);
    } else if (kind === 'planter') {
      shadow(c, x, y, 40, 8);
      puff(c, [[-18, -18, 12], [0, -24, 15], [18, -18, 12]].map(([dx, dy, r]) => [x + dx, y + dy, r]), '#3c7c4a');
      box(c, x - 36, y - 18, 72, 20, 4, '#77736c');
    } else if (kind === 'lantern') {
      shadow(c, x, y, 12, 5);
      beam(c, x, y, x, y - 48, 5, '#3c4048');
      addGlow(c, x, y - 58, 44, '#ffd878', 0.3);
      box(c, x - 10, y - 68, 20, 22, 6, '#f0cf6c');
      poly(c, [x - 14, y - 68, x, y - 80, x + 14, y - 68], '#3c4048');
    } else if (kind === 'rope') {
      shadow(c, x, y, 46, 6);
      c.beginPath();
      c.moveTo(x - 40, y - 34);
      c.quadraticCurveTo(x, y - 8, x + 40, y - 34);
      c.strokeStyle = OUTLINE;
      c.lineWidth = 11;
      c.stroke();
      c.strokeStyle = '#8c2434';
      c.lineWidth = 6;
      c.stroke();
      for (const dx of [-40, 40]) {
        beam(c, x + dx, y, x + dx, y - 36, 5, '#c49c3c');
        oval(c, x + dx, y - 39, 6, 6, '#e0bc52', 2.5);
      }
    } else if (kind === 'exit') {
      box(c, x - 52, y - 8, 104, 22, 9, '#5c1c28');
      for (const dx of [-46, 46]) {
        beam(c, x + dx, y + 2, x + dx, y - 74, 9, '#c49c3c');
        oval(c, x + dx, y - 80, 9, 9, '#e0bc52');
      }
      neonSign(c, x, y - 78, 'EXIT', '#6dd89a', t);
    } else if (kind === 'fountain') {
      fountain(c, x, y, t, '#d8d0c0', '#c49c3c');
    } else if (kind === 'sign') {
      neonSign(c, x, y - 18, extra.text, extra.color, t);
    }
  }

  return {
    OUTLINE, TILE, FONT,
    rng, hash, shade, alpha,
    ink, roundPath, box, oval, dot, poly, line, beam, puff, shadow, shine, glow, star,
    label, textWidth, wrap, bubble, keycap, prompt, banner, coin, snowCap,
    tile, shore, shimmer, edge, roundCorner, cliff, sky, cloud, islet,
    character, hat,
    sprite, stamp, clearCache, windmillSails,
    fountain, gate, trampoline, gameIcon, dropCoin, flake, namePill, trailPiece, icon, slotSymbol, playingCard,
    floor, wall, casinoObject, addGlow, neonSign, flame,
  };
})();
