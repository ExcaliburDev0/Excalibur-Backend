/*
 * Key art for every game: used as the big background on the home screen, on
 * the cards and on game pages. All drawn in code on a 320 x 180 sheet. The
 * left side stays calm, because titles sit there.
 */
window.Covers = (() => {
  'use strict';

  const { box, oval, dot, poly, line, ink, glow, star, shade, rng, OUTLINE } = Art;
  const TAU = Math.PI * 2;

  function sky(c, top, bottom) {
    const g = c.createLinearGradient(0, 0, 0, 180);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    c.fillStyle = g;
    c.fillRect(0, 0, 320, 180);
  }
  const rect = (c, x, y, w, h, fill) => { c.fillStyle = fill; c.fillRect(x, y, w, h); };
  function person(c, x, y, scale, look, options = {}) {
    c.save();
    c.translate(x, y);
    c.scale(scale, scale);
    Wear.avatar(c, 0, 0, look, { t: 1, pet: false, ...options });
    c.restore();
  }
  const text = (c, value, x, y, size, color, glowColor) =>
    Art.label(c, value, x, y, { size, fill: color, outline: size * 0.16, glowColor, weight: 700 });
  function dim(c) {
    const g = c.createLinearGradient(0, 0, 200, 0);
    g.addColorStop(0, 'rgba(5,6,10,0.62)');
    g.addColorStop(1, 'rgba(5,6,10,0)');
    rect(c, 0, 0, 320, 180, g);
  }

  const SCENES = {
    hub(c, random) {
      sky(c, '#0d1426', '#2c4266');
      for (let i = 0; i < 70; i++) dot(c, random() * 320, random() * 90, random() * 0.8 + 0.2, 'rgba(255,255,255,0.8)');
      glow(c, 262, 30, 34, '#cfe4ff', 0.5);
      oval(c, 262, 30, 11, 11, '#e9f2ff', 0);
      // town roofs
      for (let x = 0; x < 320; x += 30) {
        const h = 36 + random() * 36;
        rect(c, x, 132 - h, 28, h, '#141c31');
        poly(c, [x - 2, 132 - h, x + 14, 120 - h, x + 30, 132 - h], '#1d2842', 0);
        for (let wy = 138 - h; wy < 120; wy += 11) for (let wx = x + 4; wx < x + 22; wx += 9) if (random() < 0.4) rect(c, wx, wy, 4, 5, '#ffcf6a');
      }
      // the casino front
      box(c, 214, 70, 84, 66, 4, '#43121c', 2);
      box(c, 222, 60, 68, 17, 5, '#17090c', 2);
      text(c, 'CASINO', 256, 69, 12, '#ffd36a', '#ffb02e');
      box(c, 244, 100, 24, 36, 10, '#f2b84b', 2);
      rect(c, 255, 104, 2, 32, '#6b4308');
      oval(c, 160, 196, 240, 62, '#c4d4ea', 0);
      oval(c, 200, 186, 170, 40, '#dbe7f6', 0);
      for (const x of [118, 206, 306]) {
        line(c, [x, 156, x, 112], '#1b1f2e', 3);
        glow(c, x, 110, 22, '#ffd36a', 0.75);
        dot(c, x, 111, 4, '#fff2c4');
      }
      person(c, 162, 162, 0.9, { color: '#ff6b6b', hat: 'beanie-black', wear: { top: 'hoodie-black' } }, { lookX: 0.5 });
      person(c, 232, 170, 1.05, { color: '#58a8ff', hat: 'crown', wear: { back: 'cape-red' } });
      person(c, 276, 158, 0.85, { color: '#ffd43b', hat: 'headphones', wear: {} }, { lookX: -0.7 });
      for (let i = 0; i < 60; i++) dot(c, random() * 320, random() * 180, random() * 1.1 + 0.4, 'rgba(255,255,255,0.75)');
    },
    casino(c, random) {
      sky(c, '#1c070c', '#4a0f1c');
      for (let x = 0; x < 320; x += 40) rect(c, x, 0, 20, 112, 'rgba(0,0,0,0.18)');
      for (const x of [60, 160, 260]) {
        line(c, [x, 0, x, 14], '#b98a2c', 1.5);
        glow(c, x, 24, 34, '#ffd77a', 0.55);
        for (let i = -3; i <= 3; i++) dot(c, x + i * 6, 22 + Math.abs(i) * 1.6, 2, '#ffedb8');
      }
      oval(c, 200, 176, 150, 54, '#5b3413', 3);
      oval(c, 200, 172, 134, 44, '#0f5a3c', 2);
      oval(c, 146, 162, 34, 18, '#4a2a10', 2);
      for (let i = 0; i < 16; i++) {
        c.beginPath();
        c.moveTo(146, 160);
        c.ellipse(146, 160, 28, 14, 0, (i / 16) * TAU, ((i + 1) / 16) * TAU);
        c.fillStyle = i === 0 ? '#1f8a54' : i % 2 ? '#b3222f' : '#14151a';
        c.fill();
      }
      oval(c, 146, 160, 9, 4.5, '#d9a62f', 1);
      for (const [x, y, rot, suit, col] of [[236, 154, -0.25, 'A', '#14151a'], [252, 153, 0.12, 'K', '#b3222f']]) {
        c.save(); c.translate(x, y); c.rotate(rot);
        box(c, -9, -13, 18, 26, 3, '#f7f4ec', 1.6);
        text(c, suit, 0, 0, 11, col);
        c.restore();
      }
      for (const [x, y, col] of [[208, 170, '#c8323c'], [217, 173, '#2f66c9'], [270, 169, '#14151a'], [280, 172, '#c8323c']]) {
        for (let i = 0; i < 4; i++) { oval(c, x, y - i * 3.4, 7, 3.4, col, 1.2); }
      }
      person(c, 196, 134, 1.0, { color: '#43d6c5', hat: 'none', wear: { top: 'vest', face: 'stache', hair: 'sweep-black' } });
      person(c, 272, 138, 1.05, { color: '#a07cff', hat: 'fedora', wear: { top: 'suit', face: 'shades-gold' } }, { lookX: -0.6 });
    },
    siege(c, random) {
      sky(c, '#070a16', '#141033');
      c.strokeStyle = 'rgba(90,120,255,0.2)';
      c.lineWidth = 1;
      for (let x = 0; x <= 320; x += 20) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 180); c.stroke(); }
      for (let y = 0; y <= 180; y += 20) { c.beginPath(); c.moveTo(0, y); c.lineTo(320, y); c.stroke(); }
      const enemy = (x, y, s, col, sides) => {
        glow(c, x, y, s * 2.4, col, 0.55);
        const pts = [];
        for (let i = 0; i < sides; i++) pts.push(x + Math.cos((i / sides) * TAU + x) * s, y + Math.sin((i / sides) * TAU + x) * s);
        poly(c, pts, col, 2);
        dot(c, x - s * 0.3, y - 1, s * 0.17, '#ffffff'); dot(c, x + s * 0.3, y - 1, s * 0.17, '#ffffff');
      };
      enemy(278, 46, 15, '#ff3d6e', 4); enemy(300, 118, 11, '#ff8a2e', 3); enemy(236, 24, 9, '#ff3d6e', 4);
      enemy(120, 40, 8, '#ff8a2e', 3); enemy(268, 156, 13, '#b44bff', 5); enemy(176, 20, 7, '#ff3d6e', 4);
      for (let i = 1; i < 6; i++) {
        const x = 214 + i * 12;
        const y = 98 - i * 9;
        glow(c, x, y, 8, '#3dd7ff', 0.9);
        line(c, [x - 4, y + 3, x + 4, y - 3], '#d6f8ff', 3);
      }
      c.beginPath(); c.ellipse(196, 130, 40, 13, 0, 0, TAU); c.strokeStyle = 'rgba(61,215,255,0.55)'; c.lineWidth = 2; c.stroke();
      person(c, 196, 132, 1.5, { color: '#58a8ff', hat: 'stealth', wear: { top: 'track' } }, { lookX: 0.8, lookY: -0.3 });
      line(c, [214, 108, 232, 96], OUTLINE, 11);
      line(c, [214, 108, 231, 97], '#aeb6c8', 6);
      glow(c, 234, 94, 14, '#3dd7ff', 0.9);
    },
    rooftop(c, random) {
      sky(c, '#2a1840', '#e0663a');
      glow(c, 214, 104, 80, '#ffd27a', 0.75);
      oval(c, 214, 110, 30, 30, '#ffcf7a', 0);
      for (const [shade_, base, w] of [['#5a2b52', 126, 26], ['#33183a', 146, 34]]) {
        for (let x = 0; x < 330; x += w) {
          const h = 20 + random() * 46;
          rect(c, x, base - h, w - 3, h + 60, shade_);
          for (let wy = base - h + 6; wy < base + 20; wy += 10) for (let wx = x + 4; wx < x + w - 8; wx += 8) if (random() < 0.22) rect(c, wx, wy, 3, 4, '#ffcf6a');
        }
      }
      for (const [x, y, w] of [[-10, 158, 130], [150, 146, 74], [250, 128, 90]]) {
        box(c, x, y, w, 60, 3, '#1a1424', 2);
        rect(c, x, y, w, 5, '#3a2f4e');
      }
      box(c, 262, 112, 16, 16, 2, '#4a4f5e', 2);
      line(c, [296, 128, 296, 96], '#1a1424', 2); dot(c, 296, 95, 2.5, '#ff3d52');
      for (let i = 0; i < 6; i++) { c.globalAlpha = 0.14 + i * 0.09; person(c, 118 + i * 13, 128 - Math.sin(i / 5.5 * Math.PI * 0.8) * 44, 0.95, { color: '#ffd43b', hat: 'cap-black', wear: {} }, { lookX: 1, moving: true, walk: i }); }
      c.globalAlpha = 1;
      person(c, 204, 92, 1.15, { color: '#ffd43b', hat: 'cap-black', wear: { top: 'hoodie-red', shoes: 'kicks-white' } }, { lookX: 1, moving: true, walk: 1 });
      for (const [x, y] of [[246, 70], [268, 58], [292, 66]]) { glow(c, x, y, 12, '#ffd43b', 0.8); Art.coin(c, x, y, 7); }
    },
    beatline(c, random) {
      sky(c, '#08060f', '#1d0b33');
      const lanes = ['#31e0ff', '#ff3d8f', '#ffd43b', '#6fe08a'];
      const horizon = 28;
      for (let i = 0; i <= 4; i++) line(c, [212 + (i - 2) * 11, horizon, 212 + (i - 2) * 56, 186], 'rgba(190,170,255,0.45)', 1.4);
      lanes.forEach((col, i) => {
        const at = (k) => [212 + (i - 1.5) * (11 + k * 45), horizon + k * 158];
        const [rx, ry] = at(0.83);
        glow(c, rx, ry, 22, col, 0.5);
        oval(c, rx, ry, 17, 7, 'rgba(10,8,20,0.8)', 0);
        c.beginPath(); c.ellipse(rx, ry, 17, 7, 0, 0, TAU); c.strokeStyle = col; c.lineWidth = 2.4; c.stroke();
        for (const k of [[0.2, 0.52], [0.42, 0.83], [0.12, 0.64], [0.3, 0.7]][i]) {
          const [x, y] = at(k);
          const w = 6 + k * 18;
          glow(c, x, y, w * 1.4, col, 0.6);
          box(c, x - w / 2, y - w / 5, w, w / 2.5, w / 7, col, 1.6);
        }
      });
      for (let x = 0; x < 120; x += 9) rect(c, x, 180 - (8 + random() * 50), 6, 60, 'rgba(140,90,255,0.28)');
      person(c, 292, 94, 1.25, { color: '#ff84c1', hat: 'headphones', wear: { face: 'visor-cyan', top: 'tee-black' } }, { lookX: -0.8 });
      for (const [x, y] of [[272, 40], [300, 28], [138, 56]]) { line(c, [x + 4, y + 8, x + 4, y - 6, x + 11, y - 3], '#bda8ff', 2.4); oval(c, x, y + 9, 4.5, 3.4, '#bda8ff', 0); }
    },
    gridlock(c, random) {
      sky(c, '#0b1418', '#12303a');
      const T = 15;
      const x0 = 156;
      const y0 = 14;
      box(c, x0 - 5, y0 - 5, T * 9 + 10, T * 10 + 10, 6, '#081015', 2);
      for (let i = 0; i < 9; i++) for (let j = 0; j < 10; j++) rect(c, x0 + i * T + 1, y0 + j * T + 1, T - 2, T - 2, 'rgba(255,255,255,0.045)');
      const cols = ['#e5484d', '#f2b84b', '#3dd7ff', '#6fe08a', '#b46bff'];
      const block = (i, j, col, a = 1) => {
        c.globalAlpha = a;
        box(c, x0 + i * T + 1, y0 + j * T + 1, T - 2, T - 2, 3, col, 1.4);
        rect(c, x0 + i * T + 4, y0 + j * T + 4, T - 9, 2.5, 'rgba(255,255,255,0.55)');
        c.globalAlpha = 1;
      };
      const stack = ['4.13222..', '44113.20.', '000.34000', '331224411'];
      stack.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== '.') block(i, 6 + j, cols[+ch]); }));
      glow(c, x0 + 4.5 * T, y0 + 9.5 * T, 70, '#ffffff', 0.18);
      for (const [i, j] of [[3, 1], [4, 1], [5, 1], [4, 2]]) block(i, j, '#ff7ad9');
      for (const [i, j] of [[3, 7], [4, 7], [5, 7], [4, 8]]) block(i, j, '#ff7ad9', 0.22);
      person(c, 296, 172, 1.15, { color: '#6bdc7a', hat: 'none', wear: { face: 'round', hair: 'curls-brown', top: 'flannel' } }, { lookX: -1, lookY: -0.2 });
    },
    lastline(c, random) {
      sky(c, '#17200f', '#34421f');
      for (let i = 0; i < 240; i++) dot(c, random() * 320, random() * 180, 1 + random(), random() < 0.5 ? 'rgba(0,0,0,0.18)' : 'rgba(160,190,90,0.16)');
      c.lineCap = 'round';
      c.lineJoin = 'round';
      for (const [w, col] of [[34, '#3b2c18'], [28, '#8a6a3c']]) {
        line(c, [-10, 140, 90, 140, 90, 52, 190, 52, 190, 126, 330, 126], col, w);
      }
      for (const [x, y, col] of [[40, 140, '#c8323c'], [90, 106, '#c8323c'], [104, 54, '#7b3fb0'], [150, 52, '#c8323c'], [190, 84, '#7b3fb0']]) {
        oval(c, x, y, 8, 8, col, 2);
        dot(c, x - 2.5, y - 1.5, 1.6, '#ffffff'); dot(c, x + 2.5, y - 1.5, 1.6, '#ffffff');
        box(c, x - 8, y - 15, 16, 4, 2, '#14151a', 0); rect(c, x - 7, y - 14, 4 + random() * 10, 2, '#6fe08a');
      }
      const tower = (x, y, col, aim) => {
        oval(c, x, y + 8, 17, 8, '#23262e', 2);
        box(c, x - 11, y - 6, 22, 15, 5, '#6a7186', 2);
        line(c, [x, y - 4, x + Math.cos(aim) * 20, y - 4 + Math.sin(aim) * 20], OUTLINE, 9);
        line(c, [x, y - 4, x + Math.cos(aim) * 19, y - 4 + Math.sin(aim) * 19], '#aeb6c8', 4.5);
        oval(c, x, y - 5, 8, 7, col, 2);
      };
      tower(132, 98, '#f2b84b', -2.2); tower(140, 150, '#3dd7ff', -1.1); tower(232, 82, '#e5484d', 2.3); tower(238, 160, '#f2b84b', -1.9);
      line(c, [216, 98, 193, 120], 'rgba(255,225,140,0.9)', 2);
      glow(c, 192, 121, 13, '#ffd36a', 0.95);
      person(c, 284, 118, 1.25, { color: '#a07cff', hat: 'viking', wear: { top: 'armor', back: 'cape-black' } }, { lookX: -1 });
    },
  };


  /* ---------------------------------------------------------- casino tables */

  function felt(c, random, tint = '#0f5a3c') {
    sky(c, '#170609', '#3a0c16');
    for (let x = 0; x < 320; x += 40) rect(c, x, 0, 20, 118, 'rgba(0,0,0,0.2)');
    for (const x of [90, 230]) glow(c, x, 14, 46, '#ffd77a', 0.45);
    oval(c, 185, 188, 190, 66, '#5b3413', 3);
    oval(c, 185, 184, 174, 56, tint, 2);
    for (let i = 0; i < 40; i++) dot(c, random() * 320, random() * 70, random() * 0.8 + 0.2, 'rgba(255,225,150,0.5)');
  }
  function stack(c, x, y, col, n = 4) {
    for (let i = 0; i < n; i++) oval(c, x, y - i * 4, 9, 4.4, col, 1.4);
    dot(c, x, y - (n - 1) * 4, 2.4, '#f4f1e8');
  }
  function card(c, x, y, rot, value, col) {
    c.save(); c.translate(x, y); c.rotate(rot);
    box(c, -19, -27, 38, 54, 5, '#f7f4ec', 2.2);
    text(c, value, 0, -3, 22, col);
    dot(c, 0, 16, 4, col);
    c.restore();
  }

  Object.assign(SCENES, {
    slots(c, random) {
      felt(c, random, '#3a1220');
      box(c, 160, 24, 128, 140, 14, '#8f1f2c', 3);
      box(c, 170, 32, 108, 24, 7, '#17090c', 2);
      text(c, 'SLOTS', 224, 45, 15, '#ffd36a', '#ffb02e');
      for (let i = 0; i < 9; i++) dot(c, 172 + i * 13, 61, 2.6, i % 2 ? '#ffedb8' : '#f2b84b');
      for (let i = 0; i < 3; i++) {
        box(c, 171 + i * 36, 68, 34, 46, 4, '#f7f4ec', 2);
        text(c, '7', 188 + i * 36, 92, 28, '#c8323c');
      }
      box(c, 182, 124, 84, 12, 5, '#f2b84b', 2);
      line(c, [288, 108, 304, 108, 304, 66], '#1b1636', 6);
      oval(c, 304, 62, 9, 9, '#e5484d', 2.4);
      for (const [x, y] of [[132, 150], [150, 164], [124, 168], [298, 158]]) Art.coin(c, x, y, 8);
    },
    blackjack(c, random) {
      felt(c, random);
      card(c, 188, 124, -0.2, 'A', '#14151a');
      card(c, 226, 122, 0.14, 'K', '#b3222f');
      text(c, '21', 276, 70, 34, '#ffd36a', '#ffb02e');
      stack(c, 140, 160, '#c8323c', 5);
      stack(c, 270, 158, '#2f66c9', 4);
      stack(c, 291, 164, '#14151a', 6);
    },
    roulette(c, random) {
      felt(c, random);
      oval(c, 224, 110, 82, 58, '#6b3d18', 3);
      oval(c, 224, 108, 70, 48, '#2a1608', 2);
      for (let i = 0; i < 24; i++) {
        c.beginPath();
        c.moveTo(224, 108);
        c.ellipse(224, 108, 64, 43, 0, (i / 24) * TAU, ((i + 1) / 24) * TAU);
        c.fillStyle = i === 0 ? '#1f8a54' : i % 2 ? '#b3222f' : '#14151a';
        c.fill();
      }
      oval(c, 224, 108, 34, 23, '#7a4a1f', 2);
      oval(c, 224, 105, 12, 8, '#d9a62f', 2);
      line(c, [224, 105, 224, 88], '#d9a62f', 3);
      oval(c, 262, 90, 6, 6, '#ffffff', 2);
      stack(c, 126, 164, '#f2b84b', 3);
    },
    crash(c, random) {
      sky(c, '#070b18', '#171c3a');
      for (let i = 0; i < 70; i++) dot(c, random() * 320, random() * 180, random() * 0.9 + 0.2, 'rgba(255,255,255,0.7)');
      for (let y = 40; y < 180; y += 35) rect(c, 110, y, 210, 1, 'rgba(255,255,255,0.1)');
      c.beginPath();
      c.moveTo(112, 168);
      c.quadraticCurveTo(214, 164, 262, 62);
      c.strokeStyle = '#f2b84b';
      c.lineWidth = 6;
      c.lineCap = 'round';
      c.stroke();
      glow(c, 262, 60, 38, '#ff8a2e', 0.75);
      c.save(); c.translate(266, 54); c.rotate(0.46);
      poly(c, [0, -24, 10, -4, 10, 16, -10, 16, -10, -4], '#e9eefb', 2.4);
      poly(c, [-10, 6, -19, 20, -10, 17], '#e5484d', 2);
      poly(c, [10, 6, 19, 20, 10, 17], '#e5484d', 2);
      oval(c, 0, -3, 4.5, 4.5, '#58a8ff', 2);
      c.restore();
      text(c, '4.20x', 178, 58, 28, '#6fe08a', '#3fd97a');
    },
    plinko(c, random) {
      sky(c, '#10081e', '#2a1448');
      for (let row = 0; row < 7; row++) {
        for (let i = 0; i <= row + 2; i++) dot(c, 222 - (row + 2) * 11 + i * 22, 22 + row * 18, 3.4, '#e9eefb');
      }
      const cols = ['#e5484d', '#ff8a2e', '#f2b84b', '#6fe08a', '#f2b84b', '#ff8a2e', '#e5484d'];
      cols.forEach((col, i) => box(c, 124 + i * 28, 150, 25, 18, 4, col, 2));
      glow(c, 233, 74, 22, '#ffd36a', 0.9);
      oval(c, 233, 74, 8, 8, '#ffd43b', 2.4);
      for (let i = 0; i < 30; i++) dot(c, random() * 120, random() * 180, random() + 0.3, 'rgba(190,160,255,0.45)');
    },
    mines(c, random) {
      sky(c, '#0a1214', '#16282c');
      for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 5; x++) {
          const px = 140 + x * 33;
          const py = 22 + y * 34;
          const open = (x * 3 + y * 5) % 7 < 3;
          box(c, px, py, 30, 31, 6, open ? '#10191c' : '#4a6470', 2.2);
          if (open && !(x === 3 && y === 1)) poly(c, [px + 15, py + 6, px + 24, py + 14, px + 15, py + 26, px + 6, py + 14], '#43e0b0', 2);
          if (x === 3 && y === 1) {
            oval(c, px + 15, py + 17, 9, 9, '#1b1d24', 2.4);
            line(c, [px + 19, py + 10, px + 24, py + 4], '#d8cfa8', 2);
            glow(c, px + 25, py + 3, 9, '#ff8a2e', 1);
          }
        }
      }
      for (let i = 0; i < 30; i++) dot(c, random() * 320, random() * 180, random() + 0.3, 'rgba(120,240,200,0.25)');
    },
    dice(c, random) {
      felt(c, random, '#12406a');
      for (const [x, y, rot, pips] of [[190, 112, -0.28, [[-12, -12], [0, 0], [12, 12], [-12, 12], [12, -12]]], [258, 128, 0.35, [[-12, -12], [12, 12], [0, 0]]]]) {
        c.save(); c.translate(x, y); c.rotate(rot);
        box(c, -25, -25, 50, 50, 9, '#f4f1e8', 3);
        for (const [px, py] of pips) dot(c, px, py, 4.4, '#b3222f');
        c.restore();
      }
      text(c, 'OVER 50', 224, 46, 20, '#ffd36a', '#ffb02e');
      stack(c, 138, 164, '#c8323c', 4);
    },
    wheel(c, random) {
      felt(c, random, '#3a1220');
      const cols = ['#e5484d', '#f2b84b', '#2f66c9', '#6fe08a', '#8a4fd0', '#f4f1e8'];
      oval(c, 224, 96, 78, 78, '#2a1608', 3);
      for (let i = 0; i < 18; i++) {
        c.beginPath();
        c.moveTo(224, 96);
        c.arc(224, 96, 70, (i / 18) * TAU, ((i + 1) / 18) * TAU);
        c.fillStyle = cols[i % cols.length];
        c.fill();
      }
      for (let i = 0; i < 18; i++) dot(c, 224 + Math.cos((i / 18) * TAU) * 74, 96 + Math.sin((i / 18) * TAU) * 74, 2.4, '#ffedb8');
      oval(c, 224, 96, 16, 16, '#d9a62f', 3);
      poly(c, [213, 10, 235, 10, 224, 34], '#f4f1e8', 2.6);
    },
  });

  function paint(c, w, h, id) {
    c.save();
    c.scale(w / 320, h / 180);
    (SCENES[id] || SCENES.hub)(c, rng(id.length * 977 + id.charCodeAt(0)));
    dim(c);
    c.restore();
  }

  const cache = new Map();
  // A data URL of the art, for CSS backgrounds.
  function url(id, width = 1280) {
    const key = id + ':' + width;
    if (!cache.has(key)) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = Math.round((width * 9) / 16);
      paint(canvas.getContext('2d'), canvas.width, canvas.height, id);
      cache.set(key, canvas.toDataURL('image/jpeg', 0.86));
    }
    return cache.get(key);
  }

  return { paint, url, ids: Object.keys(SCENES) };
})();
