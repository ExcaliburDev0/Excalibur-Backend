/*
 * The Cosmetic Maker: a 24 x 24 pixel editor with layers, a palette, mirror,
 * undo and a live preview on your own character. Drafts are saved to your
 * account. Submitted designs go to staff before anyone else can see them.
 */
window.Maker = (() => {
  'use strict';

  const { el, api } = Net;
  const S = Site;
  const SIZE = Wear.SIZE;
  const EMPTY = SIZE * SIZE;
  const CANVAS = 480;
  const CELL = CANVAS / SIZE;
  const MAX_LAYERS = 4;
  const PREVIEW = 'maker-preview';
  const SWATCHES = ['#1b1636', '#ffffff', '#e5484d', '#f2872e', '#ffc933', '#4cc38a', '#2fb5c4', '#4f7dff', '#8e5cf0', '#ef6fae', '#8a5a3b', '#8b909c'];
  const TOOLS = [
    ['pencil', 'Pencil', 'B'], ['eraser', 'Eraser', 'E'], ['fill', 'Fill', 'G'], ['line', 'Line', 'L'],
    ['rect', 'Box', 'R'], ['oval', 'Oval', 'O'], ['pick', 'Pick colour', 'I'],
  ];
  const NOTES = {
    hat: 'Sits on your head. The dashed line is the top of the body.',
    face: 'Drawn over the eyes and mouth.',
    top: 'Clothing. Only the part inside the body shows.',
    back: 'Drawn behind your character, so the middle is hidden.',
    pet: 'Follows beside you. The bottom row is the ground.',
  };

  // The work in progress stays here while you look at other pages.
  let doc = null;
  let past = [];
  let future = [];
  let tool = 'pencil';
  let color = 0;
  let mirror = false;
  let gridOn = true;
  let guideOn = true;

  const blankLayer = (name) => ({ name, shown: true, cells: Array(EMPTY).fill('.') });
  function fresh(slot = 'hat') {
    return { id: null, name: '', slot, palette: SWATCHES.slice(), layers: [blankLayer('Layer 1')], active: 0, dirty: false };
  }
  const packed = (all = false) => doc.layers.filter((l) => all || l.shown).map((l) => l.cells.join(''));
  const filled = (layers) => layers.reduce((n, l) => n + l.replace(/\./g, '').length, 0);

  /* ---------------------------------------------------------------- history */

  const snapshot = () => ({ palette: doc.palette.slice(), active: doc.active, layers: doc.layers.map((l) => ({ ...l, cells: l.cells.slice() })) });
  function remember() {
    past.push(snapshot());
    if (past.length > 80) past.shift();
    future = [];
    doc.dirty = true;
  }
  function restore(state) {
    Object.assign(doc, { palette: state.palette, active: state.active, layers: state.layers, dirty: true });
    color = Math.min(color, doc.palette.length - 1);
  }

  /* ------------------------------------------------------------------ shapes */

  function linePoints(x0, y0, x1, y1) {
    const out = [];
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let error = dx + dy;
    for (;;) {
      out.push([x0, y0]);
      if (x0 === x1 && y0 === y1) return out;
      const twice = 2 * error;
      if (twice >= dy) { error += dy; x0 += sx; }
      if (twice <= dx) { error += dx; y0 += sy; }
    }
  }
  function shapePoints(kind, x0, y0, x1, y1) {
    if (kind === 'line') return linePoints(x0, y0, x1, y1);
    const left = Math.min(x0, x1);
    const right = Math.max(x0, x1);
    const top = Math.min(y0, y1);
    const bottom = Math.max(y0, y1);
    const inside = (x, y) => {
      if (x < left || x > right || y < top || y > bottom) return false;
      if (kind === 'rect') return true;
      const rx = (right - left + 1) / 2;
      const ry = (bottom - top + 1) / 2;
      return ((x - (left + right) / 2) / rx) ** 2 + ((y - (top + bottom) / 2) / ry) ** 2 <= 1;
    };
    // the outline: cells in the shape with a neighbour outside it
    const out = [];
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        if (inside(x, y) && !(inside(x - 1, y) && inside(x + 1, y) && inside(x, y - 1) && inside(x, y + 1))) out.push([x, y]);
      }
    }
    return out;
  }

  function put(cells, x, y, value) {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
    cells[y * SIZE + x] = value;
    if (mirror) cells[y * SIZE + (SIZE - 1 - x)] = value;
  }
  function flood(cells, x, y, value) {
    const from = cells[y * SIZE + x];
    if (from === value) return;
    const queue = [[x, y]];
    cells[y * SIZE + x] = value;
    while (queue.length) {
      const [cx, cy] = queue.pop();
      for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
        if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE || cells[ny * SIZE + nx] !== from) continue;
        cells[ny * SIZE + nx] = value;
        queue.push([nx, ny]);
      }
    }
  }

  /* ------------------------------------------------------------------- guide */

  // The character, placed so that the slot's box fills the whole editor.
  function paintGuide(c, slot) {
    const T = Wear.TEMPLATE[slot];
    const k = CANVAS / T.w;
    const user = S.state.user;
    const look = { color: user ? user.color : '#58a8ff', hat: 'none', wear: {} };
    c.save();
    c.scale(k, k);
    if (slot === 'pet') {
      c.translate(-T.x, -T.y);
      Art.shadow(c, 0, -0.5, 11);
    } else {
      const top = -46;
      c.translate(-T.x, -(top + T.y));
      Wear.avatar(c, 0, 0, look, { pet: false, t: Math.PI / 2.6 });
    }
    c.restore();
  }

  /* -------------------------------------------------------------------- page */

  function render(root) {
    if (!S.state.user) {
      root.append(S.panel('Sign in to make cosmetics', el('p', { class: 'note', text: 'Drafts and submissions are saved to your account.' }),
        el('div', { class: 'row' }, S.button('login', 'Sign in', 'gold', () => S.go('account')))));
      return null;
    }
    if (!doc || doc.owner !== S.state.user.name) {
      doc = fresh();
      doc.owner = S.state.user.name;
      past = [];
      future = [];
    }
    let limits = { min: 100, max: 2000, pending: 5, drafts: 20, cut: 0.3 };
    let mine = [];
    let drafts = [];
    let stroke = null;          // the drag in progress
    let hover = null;

    const board = el('canvas', { width: CANVAS, height: CANVAS, class: 'mk-board', tabIndex: 0, role: 'img', 'aria-label': 'Pixel editor' });
    const g = board.getContext('2d');
    const under = el('canvas', { width: CANVAS, height: CANVAS });
    const slots = el('div', { class: 'chips' });
    const slotNote = el('p', { class: 'note mk-note' });
    const tools = el('div', { class: 'mk-tools' });
    const toggles = el('div', { class: 'mk-tools' });
    const swatches = el('div', { class: 'mk-swatches' });
    const layerList = el('div', { class: 'mk-layers' });
    const draftList = el('div', { class: 'mk-drafts' });
    const nameInput = el('input', { class: 'num wide', placeholder: 'Name your design', maxLength: 28, 'aria-label': 'Design name', oninput: () => { doc.name = nameInput.value; doc.dirty = true; } });
    const picker = el('input', { type: 'color', class: 'mk-picker', 'aria-label': 'Edit the selected colour' });
    const status = el('p', { class: 'note', 'aria-live': 'polite' });

    const preview = Shop.stage(() => {
      const look = S.myLook();
      look.wear = { ...look.wear };
      const key = 'c:' + PREVIEW;
      if (doc.slot === 'hat') look.hat = key;
      else look.wear[doc.slot] = key;
      return look;
    }, { named: false });

    const define = () => Wear.define({ id: PREVIEW, slot: doc.slot, palette: doc.palette, layers: packed() });

    function paintUnder() {
      const c = under.getContext('2d');
      c.clearRect(0, 0, CANVAS, CANVAS);
      paintGuide(c, doc.slot);
    }

    function draw() {
      g.clearRect(0, 0, CANVAS, CANVAS);
      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          g.fillStyle = (x + y) % 2 ? '#26262c' : '#2d2d34';
          g.fillRect(x * CELL, y * CELL, CELL, CELL);
        }
      }
      const behind = doc.slot === 'back';
      if (guideOn && !behind) { g.globalAlpha = 0.5; g.drawImage(under, 0, 0); g.globalAlpha = 1; }
      let layers = doc.layers.map((l) => (l.shown ? l.cells : null));
      if (stroke && stroke.shape) {
        const cells = doc.layers[doc.active].cells.slice();
        for (const [x, y] of shapePoints(tool, stroke.x0, stroke.y0, stroke.x, stroke.y)) put(cells, x, y, color.toString(16));
        layers = layers.map((l, i) => (i === doc.active ? cells : l));
      }
      Wear.pixels(g, { palette: doc.palette, layers: layers.filter(Boolean) }, 0, 0, CANVAS, CANVAS);
      if (guideOn && behind) { g.globalAlpha = 0.55; g.drawImage(under, 0, 0); g.globalAlpha = 1; }

      const T = Wear.TEMPLATE[doc.slot];
      const k = CANVAS / T.w;
      if (guideOn && doc.slot === 'top') {
        g.save();
        const [x, y, w, h, r] = [(-19 - T.x) * k, -T.y * k, 38 * k, 40 * k, 14 * k];
        g.beginPath();
        g.rect(0, 0, CANVAS, CANVAS);
        g.moveTo(x + r, y);
        g.arcTo(x + w, y, x + w, y + h, r);
        g.arcTo(x + w, y + h, x, y + h, r);
        g.arcTo(x, y + h, x, y, r);
        g.arcTo(x, y, x + w, y, r);
        g.closePath();
        g.fillStyle = 'rgba(0,0,0,0.55)';
        g.fill('evenodd');
        g.restore();
      }
      if (guideOn && doc.slot === 'hat') {
        g.setLineDash([8, 8]);
        g.strokeStyle = 'rgba(255,201,51,0.7)';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(0, -T.y * k);
        g.lineTo(CANVAS, -T.y * k);
        g.stroke();
        g.setLineDash([]);
      }
      if (gridOn) {
        g.strokeStyle = 'rgba(255,255,255,0.09)';
        g.lineWidth = 1;
        g.beginPath();
        for (let i = 1; i < SIZE; i++) {
          g.moveTo(i * CELL + 0.5, 0); g.lineTo(i * CELL + 0.5, CANVAS);
          g.moveTo(0, i * CELL + 0.5); g.lineTo(CANVAS, i * CELL + 0.5);
        }
        g.stroke();
      }
      if (mirror) {
        g.strokeStyle = 'rgba(255,201,51,0.85)';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(CANVAS / 2, 0);
        g.lineTo(CANVAS / 2, CANVAS);
        g.stroke();
      }
      if (hover) {
        g.strokeStyle = '#ffffff';
        g.lineWidth = 2;
        g.strokeRect(hover.x * CELL + 1, hover.y * CELL + 1, CELL - 2, CELL - 2);
      }
    }

    function changed() {
      define();
      draw();
      drawLayers();
    }

    /* pointer drawing */
    function cellAt(event) {
      const box = board.getBoundingClientRect();
      const at = (v, size) => Math.max(0, Math.min(SIZE - 1, Math.floor((v / size) * SIZE)));
      return { x: at(event.clientX - box.left, box.width), y: at(event.clientY - box.top, box.height) };
    }
    function paintStroke(x0, y0, x1, y1) {
      const cells = doc.layers[doc.active].cells;
      const value = tool === 'eraser' ? '.' : color.toString(16);
      for (const [x, y] of linePoints(x0, y0, x1, y1)) put(cells, x, y, value);
    }
    board.addEventListener('pointerdown', (event) => {
      if (event.button > 0 || stroke) return;
      event.preventDefault();
      board.focus({ preventScroll: true });
      const p = cellAt(event);
      if (tool === 'pick') {
        for (let i = doc.layers.length - 1; i >= 0; i--) {
          const ch = doc.layers[i].cells[p.y * SIZE + p.x];
          if (doc.layers[i].shown && ch !== '.') { color = parseInt(ch, 16); setTool('pencil'); drawSwatches(); break; }
        }
        return;
      }
      if (!doc.layers[doc.active].shown) { S.toast('That layer is hidden.'); return; }
      remember();
      if (tool === 'fill') {
        const cells = doc.layers[doc.active].cells;
        flood(cells, p.x, p.y, color.toString(16));
        if (mirror) flood(cells, SIZE - 1 - p.x, p.y, color.toString(16));
        changed();
        return;
      }
      try { board.setPointerCapture(event.pointerId); } catch { /* already gone */ }
      const shape = tool === 'line' || tool === 'rect' || tool === 'oval';
      stroke = { id: event.pointerId, x0: p.x, y0: p.y, x: p.x, y: p.y, shape };
      if (!shape) paintStroke(p.x, p.y, p.x, p.y);
      define();
      draw();
    });
    board.addEventListener('pointermove', (event) => {
      const p = cellAt(event);
      if (event.pointerType !== 'touch') hover = p;
      if (stroke && stroke.id === event.pointerId && (p.x !== stroke.x || p.y !== stroke.y)) {
        if (!stroke.shape) paintStroke(stroke.x, stroke.y, p.x, p.y);
        stroke.x = p.x;
        stroke.y = p.y;
        define();
      }
      draw();
    });
    const lift = (event) => {
      if (!stroke || stroke.id !== event.pointerId) return;
      if (stroke.shape) {
        const cells = doc.layers[doc.active].cells;
        for (const [x, y] of shapePoints(tool, stroke.x0, stroke.y0, stroke.x, stroke.y)) put(cells, x, y, color.toString(16));
      }
      stroke = null;
      changed();
    };
    board.addEventListener('pointerup', lift);
    board.addEventListener('pointercancel', lift);
    board.addEventListener('pointerleave', () => { hover = null; draw(); });

    /* toolbars */
    const small = (text, onclick, extra = {}) => el('button', { type: 'button', class: 'chip', text, onclick, ...extra });
    function setTool(id) {
      tool = id;
      drawTools();
    }
    function undo() {
      if (!past.length) return;
      future.push(snapshot());
      restore(past.pop());
      drawSwatches();
      changed();
    }
    function redo() {
      if (!future.length) return;
      past.push(snapshot());
      restore(future.pop());
      drawSwatches();
      changed();
    }
    function drawTools() {
      tools.replaceChildren(...TOOLS.map(([id, label, key]) => small(label, () => setTool(id), { class: 'chip' + (tool === id ? ' on' : ''), title: `${label} (${key})` })));
      const toggle = (label, on, flip, title) => small(label, () => { flip(); drawTools(); draw(); }, { class: 'chip' + (on ? ' on' : ''), title, 'aria-pressed': String(on) });
      toggles.replaceChildren(
        toggle('Mirror', mirror, () => { mirror = !mirror; }, 'Mirror left and right (M)'),
        toggle('Grid', gridOn, () => { gridOn = !gridOn; }, 'Show the grid'),
        toggle('Guide', guideOn, () => { guideOn = !guideOn; }, 'Show your character behind the pixels'),
        small('Undo', undo, { title: 'Undo (Ctrl+Z)' }),
        small('Redo', redo, { title: 'Redo (Ctrl+Y)' }),
        small('Clear layer', () => { remember(); doc.layers[doc.active].cells.fill('.'); changed(); }));
    }

    function drawSlots() {
      slots.replaceChildren(...Items.CUSTOM_SLOTS.map((slot) => small(Items.SLOTS[slot], () => {
        doc.slot = slot;
        doc.dirty = true;
        drawSlots();
        paintUnder();
        changed();
      }, { class: 'chip' + (doc.slot === slot ? ' on' : '') })));
      slotNote.textContent = NOTES[doc.slot];
    }

    function drawSwatches() {
      swatches.replaceChildren(...doc.palette.map((value, i) => {
        const node = el('button', { type: 'button', class: 'mk-swatch' + (i === color ? ' on' : ''), 'aria-label': `Colour ${i + 1}, ${value}`, onclick: () => {
          color = i;
          if (tool === 'eraser' || tool === 'pick') setTool('pencil');
          drawSwatches();
        } });
        node.style.background = value;
        return node;
      }), doc.palette.length < 16 ? el('button', { type: 'button', class: 'mk-swatch add', text: '+', 'aria-label': 'Add a colour', onclick: () => {
        remember();
        doc.palette.push('#c0c4d0');
        color = doc.palette.length - 1;
        drawSwatches();
        changed();
      } }) : '');
      picker.value = doc.palette[color];
    }
    // one undo step per visit to the colour picker
    let picking = false;
    picker.addEventListener('input', () => {
      if (!picking) { remember(); picking = true; }
      doc.palette[color] = picker.value.toLowerCase();
      const node = swatches.children[color];
      if (node) node.style.background = picker.value;
      define();
      draw();
    });
    picker.addEventListener('change', () => { picking = false; drawSwatches(); changed(); });

    /* layers: the last one in the list is drawn on top */
    function drawLayers() {
      const rows = doc.layers.map((layer, i) => {
        const pic = el('canvas', { width: 48, height: 48 });
        Wear.pixels(pic.getContext('2d'), { palette: doc.palette, layers: [layer.cells.join('')] }, 0, 0, 48, 48);
        return el('div', { class: 'mk-layer' + (i === doc.active ? ' on' : '') + (layer.shown ? '' : ' off') },
          el('button', { type: 'button', class: 'mk-pick', onclick: () => { doc.active = i; drawLayers(); } }, pic, el('span', { text: layer.name })),
          small(layer.shown ? 'Shown' : 'Hidden', () => { layer.shown = !layer.shown; changed(); }, { 'aria-pressed': String(layer.shown) }));
      }).reverse();
      const move = (by) => {
        const to = doc.active + by;
        if (to < 0 || to >= doc.layers.length) return;
        remember();
        const [layer] = doc.layers.splice(doc.active, 1);
        doc.layers.splice(to, 0, layer);
        doc.active = to;
        changed();
      };
      layerList.replaceChildren(...rows, el('div', { class: 'mk-tools' },
        small('Add layer', () => {
          if (doc.layers.length >= MAX_LAYERS) { S.toast(`A design has up to ${MAX_LAYERS} layers.`); return; }
          remember();
          let n = doc.layers.length + 1;
          while (doc.layers.some((l) => l.name === `Layer ${n}`)) n += 1;
          doc.layers.push(blankLayer(`Layer ${n}`));
          doc.active = doc.layers.length - 1;
          changed();
        }),
        small('Move up', () => move(1)),
        small('Move down', () => move(-1)),
        small('Delete layer', () => {
          if (doc.layers.length === 1) { S.toast('A design needs one layer.'); return; }
          remember();
          doc.layers.splice(doc.active, 1);
          doc.active = Math.min(doc.active, doc.layers.length - 1);
          changed();
        })));
    }

    /* drafts */
    function load(next) {
      doc = next;
      doc.owner = S.state.user.name;
      past = [];
      future = [];
      color = 0;
      nameInput.value = doc.name;
      status.textContent = '';
      drawSlots();
      drawSwatches();
      paintUnder();
      changed();
      drawDrafts();
    }
    const replace = (next) => {
      if (doc.dirty && filled(packed(true))) S.ask('Replace what you are drawing?', 'Changes you have not saved will be lost.', 'Replace', () => load(next), true);
      else load(next);
    };
    const fromDraft = (d) => ({
      id: d.id, name: d.name, slot: d.slot, palette: d.palette.slice(), active: d.layers.length - 1, dirty: false,
      layers: d.layers.map((l, i) => ({ name: `Layer ${i + 1}`, shown: true, cells: l.split('') })),
    });

    async function save() {
      try {
        const reply = await api('/api/community/draft', { id: doc.id, name: doc.name, slot: doc.slot, palette: doc.palette, layers: packed(true) });
        doc.id = reply.id;
        doc.dirty = false;
        drafts = reply.drafts;
        drawDrafts();
        S.toast('Draft saved.');
      } catch (err) { S.fail(err); }
    }

    function drawDrafts() {
      const rows = drafts.slice().sort((a, b) => b.t - a.t).map((d) => {
        const pic = el('canvas', { width: 96, height: 96 });
        Wear.pixels(pic.getContext('2d'), d, 0, 0, 96, 96);
        return el('div', { class: 'mk-draft' + (d.id === doc.id ? ' on' : '') },
          el('button', { type: 'button', class: 'mk-pick', onclick: () => replace(fromDraft(d)) }, pic,
            el('span', {}, el('b', { text: d.name }), el('small', { text: Items.SLOTS[d.slot] }))),
          small('Delete', () => S.ask(`Delete ${d.name}?`, 'This draft will be gone for good.', 'Delete', async () => {
            try {
              drafts = (await api('/api/community/deleteDraft', { id: d.id })).drafts;
              if (doc.id === d.id) doc.id = null;
              drawDrafts();
            } catch (err) { S.fail(err); }
          }, true)));
      });
      draftList.replaceChildren(...(rows.length ? rows : [el('p', { class: 'note', text: 'No drafts yet.' })]));
    }

    function submit() {
      const layers = packed();
      if (filled(layers) < 8) { S.fail(new Error('Draw something first.')); return; }
      const waiting = mine.filter((m) => m.status === 'pending').length;
      if (waiting >= limits.pending) { S.fail(new Error(`You already have ${limits.pending} designs waiting for review.`)); return; }
      S.modal((box, close) => {
        const name = el('input', { class: 'num wide', value: doc.name, maxLength: 28, placeholder: 'Name', 'aria-label': 'Name' });
        const price = el('input', { class: 'num wide', type: 'number', min: limits.min, max: limits.max, step: 10, value: Math.max(limits.min, 250), 'aria-label': 'Price in coins' });
        const send = el('button', { type: 'submit', class: 'btn gold', text: 'Send for review' });
        const form = el('form', {}, el('h2', { text: 'Submit your design' }),
          el('p', { class: 'note', text: `${Items.SLOTS[doc.slot]}. Staff check each design before it goes on sale. You get ${Math.round(limits.cut * 100)}% of every sale. ${waiting} of ${limits.pending} review places in use.` }),
          el('label', { class: 'note', text: 'Name (3 to 28 characters)' }), name,
          el('label', { class: 'note', text: `Price (${S.fmt(limits.min)} to ${S.fmt(limits.max)} coins)` }), price,
          el('div', { class: 'row end' }, S.button(null, 'Cancel', 'alt', () => close()), send));
        form.noValidate = true;
        form.onsubmit = async (event) => {
          event.preventDefault();
          send.disabled = true;
          try {
            S.took(await api('/api/community/submit', { name: name.value, price: Number(price.value), slot: doc.slot, palette: doc.palette, layers }));
            doc.name = name.value;
            nameInput.value = doc.name;
            doc.dirty = false;
            close(true);
            S.toast('Sent for review.');
            refresh();
          } catch (err) {
            send.disabled = false;
            S.fail(err);
          }
        };
        box.append(form);
      });
    }

    function refresh() {
      api('/api/community/shop?sort=new').then((reply) => {
        limits = reply.limits;
        mine = reply.mine;
        const waiting = mine.filter((m) => m.status === 'pending').length;
        const live = mine.filter((m) => m.status === 'approved').length;
        status.textContent = mine.length ? `${waiting} waiting for review, ${live} live. See them under Community.` : `Up to ${limits.pending} designs can wait for review at once.`;
      }).catch(() => {});
      api('/api/drafts').then((reply) => { drafts = reply.drafts || []; drawDrafts(); }).catch((err) => S.fail(err));
    }

    function keys(event) {
      if (document.querySelector('.gmodal, .lockm, .xmenu, .xintro, .xtut')) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) && event.target.type !== 'color') return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        if (key === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); }
        else if (key === 'y') { event.preventDefault(); redo(); }
        else if (key === 's') { event.preventDefault(); save(); }
        return;
      }
      if (event.altKey) return;
      const found = TOOLS.find((t) => t[2].toLowerCase() === key);
      if (found) setTool(found[0]);
      else if (key === 'm') { mirror = !mirror; drawTools(); draw(); }
    }
    window.addEventListener('keydown', keys);

    root.append(el('div', { class: 'mk' },
      el('div', { class: 'mk-main' },
        slots, slotNote, tools,
        el('div', { class: 'mk-frame' }, board),
        toggles,
        el('div', { class: 'mk-palette' }, swatches, el('label', { class: 'mk-edit' }, picker, el('span', { text: 'Change colour' })))),
      el('div', { class: 'mk-side' },
        S.panel('Preview', el('div', { class: 'lprev' }, preview.canvas)),
        S.panel('Layers', layerList),
        S.panel('Save and submit', nameInput,
          el('div', { class: 'row' },
            S.button(null, 'Save draft', 'alt', save),
            S.button(null, 'New', 'alt', () => replace(fresh(doc.slot))),
            S.button(null, 'Submit', 'gold', submit)),
          status),
        S.panel('Drafts', draftList))));

    nameInput.value = doc.name;
    drawSlots();
    drawTools();
    drawSwatches();
    drawLayers();
    paintUnder();
    define();
    draw();
    drawDrafts();
    refresh();
    // fonts and equipped items can arrive after the first paint
    const late = setTimeout(() => { paintUnder(); draw(); }, 400);

    return () => {
      window.removeEventListener('keydown', keys);
      clearTimeout(late);
    };
  }

  return { render };
})();
