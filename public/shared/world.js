/*
 * The walking engine shared by the hub and the casino: camera, controls,
 * path finding, other players, chat, name tags, trails and the on-screen
 * buttons. Each world passes in its map and a few drawing hooks.
 */
window.World = (() => {
  'use strict';

  const { el, picture, api } = Net;
  const VIEW_W = 1100;      // roughly how much world the camera shows
  const VIEW_H = 650;
  const CHUNK = 12;         // ground is cached in 12 x 12 tile pieces
  const MAX_CHUNKS = 36;
  const NAV = 20;           // path finding cell, pixels
  const HOP_TIME = 0.46;
  const ACCEL = 14;         // how fast walking speeds up
  const BRAKE = 18;         // how fast it stops
  const EMOTE_TIME = 2;
  const HIGH_LIMIT = 5000;  // coins needed at the High Limit rope (the server checks too)
  const TALL_HATS = ['party', 'tophat', 'wizardhat', 'flamecrown', 'halo', 'horns'];
  const MOVES = {
    KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
    KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
  };

  /* ========================================================= path finding */

  function createPathfinder(map) {
    const NW = Math.ceil((map.W * map.T) / NAV);
    const NH = Math.ceil((map.H * map.T) / NAV);
    const free = new Uint8Array(NW * NH);
    for (let y = 0; y < NH; y++) {
      for (let x = 0; x < NW; x++) free[y * NW + x] = map.blocked(x * NAV + NAV / 2, y * NAV + NAV / 2) ? 0 : 1;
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
        if (map.blocked(ax + ((bx - ax) * i) / steps, ay + ((by - ay) * i) / steps)) return false;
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
        heap.push(null);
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
      if (closest === target && !map.blocked(gx, gy)) points.push({ x: gx, y: gy });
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

  /* ================================================================ engine */

  function start(config) {
    const { place, map, hooks = {} } = config;
    const T = map.T;
    const CHUNK_PX = CHUNK * T;
    const paths = createPathfinder(map);
    const canvas = el('canvas', { id: 'game', 'aria-label': config.title });
    const g = canvas.getContext('2d');

    let me = null;
    let user = null;               // the account, from /api/me
    const others = new Map();
    let socket = null;
    let quickPhrases = [];
    let speed = 210;
    let sprintFactor = 1.6;

    const keys = new Set();
    let shift = false;
    let path = null;
    let marker = null;
    let stuckFor = 0;
    let vx = 0;
    let vy = 0;
    let boost = 1;
    let boss = false;
    let shakeFor = 0;
    let shakeForce = 0;
    let flash = 0;
    let rings = [];
    let sky = null;                // world effect: { kind, until, bits }
    let gateTold = 0;
    let time = 0;
    let lastFrame = 0;
    let sendTimer = 0;
    let lastSent = '';

    let dpr = 1;
    let scale = 1;       // CSS pixels per world pixel
    let px = 1;          // device pixels per world pixel
    let res = 2;         // resolution of cached pictures
    const cam = { x: map.spawn.x, y: map.spawn.y, left: 0, top: 0, viewW: VIEW_W, viewH: VIEW_H };
    const chunks = new Map();

    let area = null;
    let areaCandidate = null;
    let areaTimer = 0;
    let nearby = null;
    let promptBox = null;
    let sparks = [];
    let floaters = [];
    let trail = [];
    let holdCoins = false;
    let panelState = null;
    let dialogState = null;

    /* ------------------------------------------------------------- page */

    const avatar = el('canvas', { width: 128, height: 128, class: 'w-avatar' });
    const nameLine = el('div', { class: 'w-name' });
    const coinValue = el('span');
    const card = el('div', { class: 'w-card w-ui' }, avatar,
      el('div', {}, nameLine, el('div', { class: 'coins w-coins' }, Net.coin(22), coinValue)));

    const toolbar = el('div', { class: 'w-toolbar w-ui' });
    const count = el('div', { class: 'w-count' });
    const chatLog = el('div', { class: 'w-log', role: 'log' });
    const chatInput = el('input', { maxLength: 120, autocomplete: 'off', placeholder: 'Press Enter to chat', 'aria-label': 'Chat message' });
    const chatForm = el('form', {}, chatInput);
    const chatBox = el('div', { class: 'w-chat w-ui' }, chatLog, chatForm);
    const controls = el('div', { class: 'w-controls' });
    for (const [key, text] of [['WASD', 'Walk'], ['Click', 'Move'], ['Shift', 'Sprint'], ['Space', 'Hop'], ['E', 'Use'], ['Q', 'Chat wheel'], ['X', 'Emote'], ['M', 'Map']]) {
      controls.append(el('span', {}, el('kbd', { text: key }), text));
    }
    const minimap = el('canvas', { class: 'w-minimap w-ui', title: 'Open the map (M)' });
    const banner = el('div', { class: 'w-banner', role: 'status' });
    const toastBox = el('div', { class: 'w-toast', role: 'status', hidden: true });

    const dialogBox = el('div', { class: 'w-dialog', hidden: true });
    const panelTitle = el('h2');
    const panelCoins = el('span');
    const panelBody = el('div', { class: 'w-panel-body' });
    const panelClose = el('button', { type: 'button', class: 'w-x', 'aria-label': 'Close', text: 'x', onclick: () => closePanel() });
    const panelCard = el('div', { class: 'w-panel-card', role: 'dialog', 'aria-modal': 'true' },
      el('header', {}, panelTitle, el('span', { class: 'coins w-coins' }, Net.coin(20), panelCoins), panelClose), panelBody);
    const panel = el('div', { class: 'w-shade', hidden: true }, panelCard);
    const wheel = el('div', { class: 'w-wheel', hidden: true });
    const mapCanvas = el('canvas', { class: 'w-bigmap' });
    const mapShade = el('div', { class: 'w-shade', hidden: true }, mapCanvas);
    const tutorial = el('div', { class: 'w-shade', hidden: true });
    const overlayTitle = el('h2', { text: 'Loading' });
    const overlayText = el('p', { text: 'One moment.' });
    const overlayButtons = el('div', { class: 'w-buttons' });
    const overlay = el('div', { class: 'w-shade' }, el('div', { class: 'w-small' }, overlayTitle, overlayText, overlayButtons));

    document.body.append(canvas, card, toolbar, count, chatBox, controls, minimap, banner, toastBox,
      dialogBox, panel, wheel, mapShade, tutorial, overlay);

    function showOverlay(title, text, buttons = []) {
      overlayTitle.textContent = title;
      overlayText.textContent = text;
      overlayButtons.replaceChildren(...buttons.map(([label, run]) => el('button', { type: 'button', class: 'w-button', text: label, onclick: run })));
      overlay.hidden = false;
    }

    /* ---------------------------------------------------------- toolbar */

    function toolButton(icon, label, run) {
      const picture_ = picture(28, 28, (c) => Art.icon(c, icon));
      const button = el('button', { type: 'button', title: label, 'aria-label': label, class: 'w-tool' }, picture_);
      button.onclick = () => { wake(); SFX.play('select'); run(); button.blur(); };
      button.redraw = (off) => {
        const c = picture_.getContext('2d');
        c.clearRect(0, 0, 28, 28);
        Art.icon(c, icon, '#ffffff', off);
      };
      return button;
    }

    function buildToolbar() {
      const music = toolButton('music', 'Music on or off', () => {
        Music.setMuted(!Music.isMuted());
        music.redraw(Music.isMuted());
        toast(Music.isMuted() ? 'Music off' : 'Music on', 1.5);
      });
      const sound = toolButton('sound', 'Sound effects on or off', () => {
        SFX.setMuted(!SFX.isMuted());
        sound.redraw(SFX.isMuted());
        toast(SFX.isMuted() ? 'Sound effects off' : 'Sound effects on', 1.5);
      });
      music.redraw(Music.isMuted());
      sound.redraw(SFX.isMuted());
      toolbar.replaceChildren(...[
        toolButton('map', 'Map (M)', toggleMap),
        toolButton('chat', 'Quick chat (Q)', toggleWheel),
        toolButton('smile', 'Emotes (X)', toggleEmotes),
        toolButton('shirt', 'Your look', () => Shop.wardrobe(api_)),
        music, sound,
        toolButton('help', 'How to play', showTutorial),
        user && user.role !== 'player' ? toolButton('shield', 'Staff panel', () => { location.href = '/admin/'; }) : null,
        toolButton('home', 'Back to the game list', () => { location.href = '/'; }),
      ].filter(Boolean));
    }

    /* ------------------------------------------------------------- cards */

    function drawAvatar() {
      const c = avatar.getContext('2d');
      c.setTransform(2, 0, 0, 2, 0, 0);
      c.clearRect(0, 0, 64, 64);
      c.save();
      c.beginPath();
      c.arc(32, 32, 30, 0, Math.PI * 2);
      c.fillStyle = '#bfe6ff';
      c.fill();
      c.clip();
      Art.character(c, 32, 62, { color: me.color, hat: me.hat, wear: me.wear, t: 1 });
      c.restore();
      Art.oval(c, 32, 32, 30, 30, null, 3);
    }

    function showCoins() {
      if (!me || holdCoins) return;
      const text = me.coins.toLocaleString('en-US');
      coinValue.textContent = text;
      panelCoins.textContent = text;
    }

    function drawCard() {
      nameLine.replaceChildren(el('span', { text: me.name }), me.role === 'player' ? '' : el('em', { text: me.role }));
      drawAvatar();
      showCoins();
    }

    function updateCount() {
      const total = others.size + 1;
      count.textContent = `${total} in the ${place}`;
    }

    /* -------------------------------------------------------------- chat */

    function logChat(message) {
      const line = el('div', {}, el('b', { text: message.name + ': ' }), el('span', { text: message.text }));
      line.dataset.mid = message.mid;
      chatLog.append(line);
      while (chatLog.children.length > 30) chatLog.firstChild.remove();
      chatLog.scrollTop = chatLog.scrollHeight;
    }

    chatForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const text = chatInput.value.trim();
      if (text) socket.send({ t: 'chat', text });
      chatInput.value = '';
      chatInput.blur();
    });
    chatInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') chatInput.blur();
      event.stopPropagation();
    });
    chatInput.addEventListener('focus', () => { keys.clear(); chatBox.classList.add('active'); });
    chatInput.addEventListener('blur', () => chatBox.classList.remove('active'));

    /* -------------------------------------------------------- quick chat */

    function say(i) {
      socket.send({ t: 'quick', i });
      wheel.hidden = true;
    }
    let wheelKind = null;
    function showWheel(kind, entries) {
      if (!wheel.hidden && wheelKind === kind) { wheel.hidden = true; return; }
      if (!panel.hidden || !me) return;
      closeDialog();
      wheelKind = kind;
      wheel.replaceChildren(el('div', { class: 'w-hub', text: kind === 'chat' ? 'Q to close' : 'X to close' }), ...entries.map((entry, i) => {
        const angle = (i / entries.length) * Math.PI * 2 - Math.PI / 2;
        const button = el('button', { type: 'button', onclick: entry.run }, el('kbd', { text: String(i + 1) }), el('span', { text: entry.label }));
        button.style.left = `${50 + Math.cos(angle) * 38}%`;
        button.style.top = `${50 + Math.sin(angle) * 38}%`;
        return button;
      }));
      wheel.hidden = false;
      SFX.play('open');
    }
    const toggleWheel = () => showWheel('chat', quickPhrases.map((label, i) => ({ label, run: () => say(i) })));

    // The emotes you own, the equipped one first.
    function myEmotes() {
      const owned = (user && user.owned && user.owned.emote) || [];
      const list = Items.inSlot('emote').filter((i) => i.id !== 'none' && (i.price === 0 || owned.includes(i.id)));
      list.sort((a, b) => (b.id === (me.wear || {}).emote) - (a.id === (me.wear || {}).emote));
      return list.slice(0, 8);
    }
    function emote(id) {
      wheel.hidden = true;
      socket.send({ t: 'emote', id });
    }
    async function toggleEmotes() {
      if (!me) return;
      try { user = (await api('/api/me')).user || user; } catch { /* use what we have */ }
      const list = myEmotes();
      if (!list.length) { toast('No emotes yet. The shop has them.'); return; }
      showWheel('emote', list.map((item) => ({ label: item.name, run: () => emote(item.id) })));
    }

    /* --------------------------------------------------------------- map */

    let mapPicture = null;
    const MAP_PX = Math.max(2, Math.floor(560 / map.W)); // picture pixels per tile

    function paintMapPicture() {
      const surface = document.createElement('canvas');
      surface.width = map.W * MAP_PX;
      surface.height = map.H * MAP_PX;
      const c = surface.getContext('2d');
      for (let ty = 0; ty < map.H; ty++) {
        for (let tx = 0; tx < map.W; tx++) {
          const color = hooks.mapColor(tx, ty);
          if (!color) continue;
          c.fillStyle = color;
          c.fillRect(tx * MAP_PX, ty * MAP_PX, MAP_PX, MAP_PX);
        }
      }
      if (hooks.mapMarks) {
        hooks.mapMarks((x, y, color, r) => Art.dot(c, (x / T) * MAP_PX, (y / T) * MAP_PX, r * MAP_PX, color));
      }
      return surface;
    }

    // The part of the world you are in: the normal map, or a sealed room off to the side.
    const inRect = (r, x, y) => !!r && x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1;
    function region() {
      const zones = map.zones || {};
      if (me && inRect(zones.vault, me.x, me.y)) return zones.vault;
      return map.bounds || { x0: 0, y0: 0, x1: map.W * T, y1: map.H * T };
    }

    // Draw the map and everyone on it into a canvas of the given CSS width.
    function drawMapInto(target, width, labels) {
      const r = region();
      const height = (width * (r.y1 - r.y0)) / (r.x1 - r.x0);
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      if (target.width !== Math.round(width * ratio) || target.height !== Math.round(height * ratio)) {
        target.width = Math.round(width * ratio);
        target.height = Math.round(height * ratio);
        target.style.width = width + 'px';
        target.style.height = height + 'px';
      }
      const c = target.getContext('2d');
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.clearRect(0, 0, width, height);
      const k = MAP_PX / T;
      c.drawImage(mapPicture, r.x0 * k, r.y0 * k, (r.x1 - r.x0) * k, (r.y1 - r.y0) * k, 0, 0, width, height);
      const at = (wx, wy) => [((wx - r.x0) / (r.x1 - r.x0)) * width, ((wy - r.y0) / (r.y1 - r.y0)) * height];
      const size = labels ? 5 : 3;
      for (const p of others.values()) {
        const [x, y] = at(p.x, p.y);
        Art.oval(c, x, y, size, size, p.color, 1.5);
      }
      if (hooks.mapDots) hooks.mapDots((wx, wy, color) => Art.dot(c, ...at(wx, wy), size * 0.7, color));
      if (labels) for (const label of config.mapLabels) {
        const [x, y] = at(label.x * T, label.y * T);
        Art.label(c, label.text, x, y, { size: Math.max(11, width / 52) });
      }
      const [x, y] = at(me.x, me.y);
      Art.glow(c, x, y, size * 3 + Math.sin(time * 4) * 2, '#ffffff', 0.9);
      Art.oval(c, x, y, size + 1.5, size + 1.5, '#ffc933', 2);
    }

    function bigMapWidth() {
      const r = region();
      return Math.min(window.innerWidth - 32, ((window.innerHeight - 32) * (r.x1 - r.x0)) / (r.y1 - r.y0), 820);
    }
    function toggleMap() {
      if (!me || !panel.hidden) return;
      mapShade.hidden = !mapShade.hidden;
      closeDialog();
      wheel.hidden = true;
      keys.clear();
      SFX.play(mapShade.hidden ? 'back' : 'open');
      if (!mapShade.hidden) drawMapInto(mapCanvas, bigMapWidth(), true);
    }
    minimap.addEventListener('click', toggleMap);
    mapShade.addEventListener('click', toggleMap);

    /* ---------------------------------------------------------- tutorial */

    function closeTutorial() {
      if (tutorial.hidden) return;
      tutorial.hidden = true;
      wake();
      SFX.play('select');
    }
    function showTutorial() {
      const rows = [
        ['WASD / Arrows', 'walk, or click the ground'],
        ['Shift', 'sprint'], ['Space', 'hop'], ['E', 'talk and use things'],
        ['Enter', 'chat'], ['Q / X', 'chat wheel and emotes'], ['M', 'full map'],
      ];
      closePanel(true);
      closeDialog();
      tutorial.replaceChildren(el('div', { class: 'w-small', role: 'dialog' },
        el('h2', { text: config.welcomeTitle }),
        el('p', { text: config.welcomeText }),
        el('dl', {}, rows.flatMap(([key, text]) => [el('dt', {}, el('kbd', { text: key })), el('dd', { text })])),
        el('div', { class: 'w-buttons' }, el('button', { type: 'button', class: 'w-button', text: 'Got it' }))));
      tutorial.hidden = false;
      keys.clear();
    }
    tutorial.addEventListener('click', closeTutorial);

    /* ------------------------------------------------------ panel, dialog */

    function openPanel(title, content, options = {}) {
      closeDialog();
      if (panelState) closePanel(true);
      wheel.hidden = true;
      mapShade.hidden = true;
      keys.clear();
      path = null;
      panelState = options;
      panelTitle.textContent = title;
      panelCard.classList.toggle('wide', !!options.wide);
      panelCard.classList.toggle('full', !!options.full);
      panelBody.replaceChildren(...[content].flat());
      panel.hidden = false;
      showCoins();
      panelClose.focus();
    }
    // Fill the open panel (for games that need the panel to exist first).
    function setPanel(content) {
      panelBody.replaceChildren(...[content].flat());
    }
    function closePanel(quiet) {
      if (panel.hidden) return;
      const state = panelState;
      panelState = null;
      panel.hidden = true;
      panelBody.replaceChildren();
      holdCoins = false;
      showCoins();
      if (document.activeElement) document.activeElement.blur();
      if (state && state.onClose) state.onClose();
      if (!quiet) SFX.play('back');
    }
    panel.addEventListener('pointerdown', (event) => { if (event.target === panel) closePanel(); });

    // A speech box: lines one at a time, then the given choices.
    function dialog(speaker, lines, choices = []) {
      keys.clear();
      path = null;
      dialogState = { speaker, lines, choices, i: 0, x: me.x, y: me.y };
      renderDialog();
      SFX.play('open');
    }
    function renderDialog() {
      const { speaker, lines, choices, i } = dialogState;
      const last = i >= lines.length - 1;
      const buttons = last
        ? [...choices.map((choice) => el('button', {
          type: 'button', class: 'w-button', text: choice.label,
          onclick: () => { closeDialog(); SFX.play('select'); choice.run(); },
        })), el('button', { type: 'button', class: 'w-button quiet', text: 'Bye', onclick: () => { closeDialog(); SFX.play('back'); } })]
        : [el('button', { type: 'button', class: 'w-button', text: 'Next', onclick: advanceDialog })];
      dialogBox.replaceChildren(
        picture(72, 84, (c) => Art.character(c, 36, 78, { color: speaker.color, hat: speaker.hat, wear: speaker.wear, t: 1 })),
        el('div', { class: 'w-speech' },
          el('div', { class: 'w-pill' }, el('b', { text: speaker.name }), el('small', { text: speaker.title })),
          el('p', { text: lines[i] }),
          el('div', { class: 'w-buttons' }, buttons)));
      dialogBox.hidden = false;
    }
    function advanceDialog() {
      if (!dialogState) return;
      if (dialogState.i < dialogState.lines.length - 1) {
        dialogState.i += 1;
        renderDialog();
        SFX.play('hover');
      } else if (dialogState.choices.length) {
        const [choice] = dialogState.choices;
        closeDialog();
        choice.run();
      } else {
        closeDialog();
      }
    }
    function closeDialog() {
      dialogState = null;
      dialogBox.hidden = true;
    }

    /* ------------------------------------------------------------ effects */

    let toastTimer = null;
    function toast(text, seconds = 3.5) {
      toastBox.textContent = text;
      toastBox.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toastBox.hidden = true; }, seconds * 1000);
    }

    function burst(x, y, color, amount) {
      if (document.hidden) return; // nothing would clear them until the tab returns
      for (let i = 0; i < amount; i++) {
        const a = (i / amount) * Math.PI * 2 + Math.random();
        const v = 40 + Math.random() * 90;
        sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, color, age: 0, life: 0.5 + Math.random() * 0.4 });
      }
    }
    const floater = (x, y, text, color) => floaters.push({ x, y, text, color, age: 0 });
    function shake(force, seconds) {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      shakeForce = Math.max(shakeForce, force);
      shakeFor = Math.max(shakeFor, seconds);
    }
    function startSky(kind) {
      sky = { kind, until: time + 12, bits: [], next: 0 };
      if (kind === 'storm') SFX.play('thunder', 0.6);
    }
    // Fireworks, storms and snow bursts, drawn over the whole screen.
    function drawSky(w, h, dt) {
      for (const ring of rings) {
        ring.age += dt;
        const k = ring.age / 0.5;
        g.setTransform(px, 0, 0, px, -cam.left * px, -cam.top * px);
        g.beginPath();
        g.ellipse(ring.x, ring.y, 10 + k * 90, 5 + k * 40, 0, 0, Math.PI * 2);
        g.strokeStyle = `rgba(255,214,110,${Math.max(0, 1 - k)})`;
        g.lineWidth = 6 * Math.max(0, 1 - k) + 1;
        g.stroke();
      }
      rings = rings.filter((r) => r.age < 0.5);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (sky) {
        const left = sky.until - time;
        const fade = Math.max(0, Math.min(1, left));
        if (sky.kind === 'storm') {
          g.fillStyle = `rgba(12,16,40,${0.45 * fade})`;
          g.fillRect(0, 0, w, h);
          g.strokeStyle = `rgba(170,200,255,${0.55 * fade})`;
          g.lineWidth = 1.5;
          g.beginPath();
          for (let i = 0; i < 140; i++) {
            const x = ((i * 97.3 + time * 220) % (w + 200)) - 100;
            const y = (i * 61.7 + time * 900) % h;
            g.moveTo(x, y);
            g.lineTo(x - 5, y + 18);
          }
          g.stroke();
          if (left > 1 && Math.random() < dt * 0.5) { flash = 0.55; SFX.play('thunder', 0.5); }
        } else if (sky.kind === 'snow') {
          g.fillStyle = `rgba(255,255,255,${0.9 * fade})`;
          for (let i = 0; i < 220; i++) {
            const x = (i * 83.1 + Math.sin(time * 2 + i) * 30 + time * 60) % w;
            const y = (i * 47.9 + time * (90 + (i % 5) * 30)) % h;
            g.beginPath();
            g.arc(x, y, 1.5 + (i % 4), 0, Math.PI * 2);
            g.fill();
          }
        } else if (sky.kind === 'fireworks') {
          sky.next -= dt;
          if (sky.next <= 0 && left > 1.5) {
            sky.next = 0.25 + Math.random() * 0.4;
            sky.bits.push({ x: w * (0.15 + Math.random() * 0.7), y: h * (0.12 + Math.random() * 0.4), hue: Math.floor(Math.random() * 360), age: 0 });
            SFX.play('boom', 0.35);
          }
          for (const b of sky.bits) {
            b.age += dt;
            const r = 130 * (1 - Math.exp(-b.age * 3));
            g.fillStyle = `hsla(${b.hue},95%,65%,${Math.max(0, 1 - b.age / 1.4)})`;
            for (let i = 0; i < 36; i++) {
              const a = (i / 36) * Math.PI * 2;
              const reach = i % 2 ? r : r * 0.6;
              g.beginPath();
              g.arc(b.x + Math.cos(a) * reach, b.y + Math.sin(a) * reach + b.age * b.age * 40, 2.6, 0, Math.PI * 2);
              g.fill();
            }
          }
          sky.bits = sky.bits.filter((b) => b.age < 1.4);
        }
        if (left <= 0) sky = null;
      }
      if (flash > 0) {
        g.fillStyle = `rgba(235,242,255,${flash})`;
        g.fillRect(0, 0, w, h);
        flash = Math.max(0, flash - dt * 2.2);
      }
    }

    // Sounds made by other things get quieter with distance.
    const loudness = (x, y) => (me ? Math.max(0, 1 - Math.hypot(x - me.x, y - me.y) / 800) : 0);

    function showBanner(key) {
      const info = map.areas[key];
      const name = el('div', { class: 'w-banner-name', text: info.name });
      name.style.setProperty('--glow', info.color);
      banner.replaceChildren(name);
    }

    /* ----------------------------------------------------------- network */

    function makePlayer(p) {
      return {
        id: p.id, name: p.name, role: p.role, color: p.color, hat: p.hat, trail: p.trail, frozen: p.frozen,
        wear: p.wear || {}, size: p.size || 1, hammer: !!p.hammer,
        x: p.x, y: p.y, tx: p.x, ty: p.y, fx: p.fx || 0, fy: p.fy ?? 1,
        walk: 0, moving: false, hop: -10, hopTall: 34, hopLength: HOP_TIME, bubble: null, seed: p.id * 1.9, trailTimer: 0,
        pet: { x: p.x - 30, y: p.y + 4, moving: false }, emote: null, entered: -10, vent: null, smitten: -10, swing: -10, drop: -10,
      };
    }
    // Their chosen way of arriving, if they bought one.
    function arrive(p) {
      if (!p.wear.entrance || p.wear.entrance === 'none') return;
      p.entered = time;
      SFX.play('area', p === me ? 1 : loudness(p.x, p.y));
    }
    function teleport(p, x, y) {
      p.x = p.tx = x;
      p.y = p.ty = y;
      p.pet.x = x - 30;
      p.pet.y = y + 4;
    }
    const playerById = (id) => (me && me.id === id ? me : others.get(id));

    function jump(p, tall = 34, length = HOP_TIME) {
      p.hop = time;
      p.hopTall = tall;
      p.hopLength = length;
    }

    const handlers = {
      welcome(m) {
        speed = m.speed;
        sprintFactor = m.sprint;
        quickPhrases = m.quick;
        boss = !!m.boss;
        boost = 1;
        vx = vy = 0;
        me = makePlayer(m.you);
        me.coins = m.coins;
        arrive(me);
        others.clear();
        for (const p of m.players) others.set(p.id, makePlayer(p));
        chatLog.replaceChildren();
        for (const line of m.chat) logChat(line);
        path = null;
        lastSent = '';
        cam.x = me.x;
        cam.y = me.y - 30;
        area = null;
        areaCandidate = null;
        overlay.hidden = true;
        drawCard();
        updateCount();
        if (hooks.welcome) hooks.welcome(m);
      },
      join(m) {
        const p = makePlayer(m.p);
        others.set(p.id, p);
        updateCount();
        if (m.fresh) { arrive(p); SFX.play('join', 0.5); }
      },
      leave(m) {
        others.delete(m.id);
        updateCount();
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
        Object.assign(p, { color: m.color, hat: m.hat, trail: m.trail, role: m.role, wear: m.wear || {}, size: m.size || 1, hammer: !!m.hammer });
        if (p === me) { drawCard(); buildToolbar(); }
      },
      emote(m) {
        const p = playerById(m.id);
        if (!p) return;
        p.emote = { id: m.emote, at: time };
        SFX.play('hover', p === me ? 1 : loudness(p.x, p.y));
      },
      moved(m) {
        const p = others.get(m.id);
        if (p) teleport(p, m.x, m.y);
      },
      warp(m) {
        closeDialog();
        closePanel(true);
        path = null;
        marker = null;
        vx = vy = 0;
        teleport(me, m.x, m.y);
        cam.x = me.x;
        cam.y = me.y - 30;
        lastSent = '';
        area = null;
        if (hooks.warp) hooks.warp(m);
      },
      boost(m) { boost = m.mult; toast(m.mult > 1 ? 'Speed boost on.' : 'Speed boost off.', 2); },
      vent(m) {
        const p = playerById(m.id);
        if (p) p.vent = { phase: m.phase, at: time, x: m.x, y: m.y };
        if (hooks.vent) hooks.vent(m);
        SFX.play('vent', p === me ? 1 : loudness(m.x, m.y));
      },
      slam(m) {
        const p = playerById(m.id);
        if (p) p.swing = time;
        const near = loudness(m.x, m.y);
        rings.push({ x: m.x, y: m.y, age: 0 });
        burst(m.x, m.y, '#ffd36a', 18);
        shake(10 * near, 0.45);
        SFX.play('slam', Math.max(0.2, near));
      },
      smite(m) {
        const p = playerById(m.id);
        if (!p) return;
        p.smitten = time;
        const near = loudness(p.x, p.y);
        flash = Math.max(flash, 0.75 * near);
        shake(9 * near, 0.4);
        SFX.play('thunder', Math.max(0.3, near));
      },
      fx(m) { startSky(m.kind); },
      role(m) {
        if (user) user.role = m.role;
        me.role = m.role;
        boss = m.role === 'owner' || m.role === 'coowner';
        if (hooks.role) hooks.role(boss);
        drawCard();
        buildToolbar();
        toast(`Your role is now: ${m.role}`);
      },
      chat(m) {
        logChat(m);
        const p = playerById(m.id);
        if (!p) return;
        p.bubble = { mid: m.mid, text: m.text, until: time + 4.5 + m.text.length * 0.04 };
        SFX.play('chat', p === me ? 1 : Math.max(0.15, loudness(p.x, p.y)));
      },
      chatDelete(m) {
        chatLog.querySelectorAll(`[data-mid="${CSS.escape(m.mid)}"]`).forEach((n) => n.remove());
        for (const p of [me, ...others.values()]) if (p.bubble && p.bubble.mid === m.mid) p.bubble = null;
      },
      hop(m) {
        const p = others.get(m.id);
        if (!p) return;
        jump(p);
        SFX.play('hop', loudness(p.x, p.y) * 0.8);
      },
      frozen(m) {
        const p = m.id ? others.get(m.id) : me;
        if (!p) return;
        p.frozen = m.on;
        if (p === me) {
          path = null;
          toast(m.on ? 'A staff member froze you.' : 'You can move again.');
        }
      },
      coins(m) {
        const delta = m.delta;
        me.coins = m.coins;
        showCoins();
        if (!panel.hidden || !delta) return;
        floater(me.x, me.y - 76, (delta > 0 ? '+' : '') + delta, delta > 0 ? '#ffd94a' : '#ffb0b0');
        SFX.play(delta > 0 ? 'coin' : 'spend');
        if ((m.why || '').includes('gift')) toast(`A staff member gave you ${delta} coins.`);
      },
      correct(m) {
        me.x = m.x;
        me.y = m.y;
        vx = vy = 0;
        path = null;
      },
      notice(m) { toast(m.text); },
    };

    function receive(message) {
      if (LiveUI.handle(message)) return;
      if (!me && message.t !== 'welcome') return;
      const handler = handlers[message.t] || (hooks.messages && hooks.messages[message.t]);
      if (handler) handler(message);
    }

    function gone(code, reason) {
      keys.clear();
      closePanel(true);
      const toList = ['Back to the games', () => { location.href = '/'; }];
      if (code === 4001) showOverlay('Playing elsewhere', 'This account just joined from another window.', [['Play here', () => location.reload()], toList]);
      else if (code === 4004) showOverlay('Removed', reason || 'A staff member removed you.', [toList]);
      else if (code === 4005) showOverlay('Banned', reason || 'This account is banned.', [toList]);
      else location.href = '/#/login';
    }

    /* -------------------------------------------------------------- input */

    const busy = () => !panel.hidden || !overlay.hidden || !tutorial.hidden || !mapShade.hidden;

    function wake() {
      SFX.unlock();
      Music.start();
    }

    function hop() {
      if (!me || me.frozen || time - me.hop < me.hopLength) return;
      jump(me);
      SFX.play('hop');
      socket.send({ t: 'hop' });
    }

    window.addEventListener('keydown', (event) => {
      wake();
      shift = event.shiftKey;
      if (event.ctrlKey || event.metaKey || event.altKey || !me || !overlay.hidden) return;
      const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName);
      if (event.code === 'Escape') {
        if (!panel.hidden) closePanel();
        else if (!mapShade.hidden) toggleMap();
        else if (!wheel.hidden) wheel.hidden = true;
        else closeDialog();
        return;
      }
      if (!tutorial.hidden && (MOVES[event.code] || event.code === 'Space' || event.code === 'Escape')) closeTutorial();
      if (typing || !panel.hidden || !tutorial.hidden) return;
      if (hooks.key && hooks.key(event)) return;
      if (event.code === 'KeyM' && !event.repeat) { toggleMap(); return; }
      if (!mapShade.hidden) return;
      if (event.code === 'KeyQ' && !event.repeat) { toggleWheel(); return; }
      if (event.code === 'KeyX' && !event.repeat) { toggleEmotes(); return; }
      if (!wheel.hidden && /^(Digit|Numpad)[1-8]$/.test(event.code)) {
        const button = wheel.querySelectorAll('button')[Number(event.code.slice(-1)) - 1];
        if (button) button.click();
        return;
      }
      if (MOVES[event.code]) {
        event.preventDefault();
        closeDialog();
        wheel.hidden = true;
        keys.add(event.code);
      } else if (event.code === 'Space') {
        event.preventDefault();
        if (!event.repeat) hop();
      } else if (event.code === 'KeyE' && !event.repeat) {
        if (dialogState) advanceDialog();
        else if (nearby) use(nearby);
      } else if (event.code === 'Enter') {
        event.preventDefault();
        chatInput.focus();
      }
    });
    window.addEventListener('keyup', (event) => { shift = event.shiftKey; keys.delete(event.code); });
    window.addEventListener('blur', () => { keys.clear(); shift = false; });
    window.addEventListener('resize', resize);
    window.addEventListener('pointerdown', wake);

    canvas.addEventListener('pointerdown', (event) => {
      if (!me || busy() || event.button > 0) return;
      if (document.activeElement === chatInput) chatInput.blur();
      wheel.hidden = true;
      const x = cam.left + event.clientX / scale;
      const y = cam.top + event.clientY / scale;
      if (nearby && promptBox && x >= promptBox.x && x <= promptBox.x + promptBox.w && y >= promptBox.y && y <= promptBox.y + promptBox.h) {
        use(nearby);
        return;
      }
      closeDialog();
      if (hooks.click && hooks.click(x, y)) return;
      if (me.frozen) return;
      path = paths.find(me.x, me.y, x, y);
      stuckFor = 0;
      marker = path && path.length ? { ...path[path.length - 1], age: 0 } : null;
    });

    function use(thing) {
      path = null;
      wheel.hidden = true;
      if (thing.npc && thing.action === 'talk') {
        const npc = thing.npc;
        // one line at a time, a different one each visit
        npc.said = npc.said === undefined ? 0 : npc.said + 1;
        dialog(npc, [npc.lines[npc.said % npc.lines.length]], hooks.npcChoices ? hooks.npcChoices(npc) : []);
      } else if (hooks.use) {
        hooks.use(thing);
      }
    }

    /* ------------------------------------------------------------- update */

    const gated = (x, y) => {
      const high = map.zones && map.zones.high;
      if (!inRect(high, x, y) || inRect(high, me.x, me.y) || boss || me.coins >= HIGH_LIMIT) return false;
      if (time - gateTold > 3) {
        gateTold = time;
        toast(`High Limit: ${HIGH_LIMIT.toLocaleString('en-US')} coins to get past the rope.`);
      }
      return true;
    };
    const solid = (x, y) => map.blocked(x, y) || gated(x, y);

    // Walking straight at a corner or a round post: ease round it.
    function ease(alongX, direction, amount) {
      for (let off = 3; off <= 18; off += 3) {
        for (const side of [1, -1]) {
          const probeX = me.x + (alongX ? direction * 5 : side * off);
          const probeY = me.y + (alongX ? side * off : direction * 5);
          if (map.blocked(probeX, probeY)) continue;
          const nx = me.x + (alongX ? 0 : side * Math.min(amount, off));
          const ny = me.y + (alongX ? side * Math.min(amount, off) : 0);
          if (!solid(nx, ny)) { me.x = nx; me.y = ny; }
          return;
        }
      }
    }

    // Each axis is resolved on its own, so walls are slid along, never stuck to.
    function walkBy(dx, dy) {
      if (map.blocked(me.x, me.y)) { // already wedged: let the player out
        me.x += dx;
        me.y += dy;
        return;
      }
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 4));
      let hitX = false;
      let hitY = false;
      for (let i = 0; i < steps; i++) {
        if (dx) { if (!solid(me.x + dx / steps, me.y)) me.x += dx / steps; else hitX = true; }
        if (dy) { if (!solid(me.x, me.y + dy / steps)) me.y += dy / steps; else hitY = true; }
      }
      if (hitX && Math.abs(dy) < Math.abs(dx) * 0.2) ease(true, Math.sign(dx), Math.abs(dx));
      else if (hitY && Math.abs(dx) < Math.abs(dy) * 0.2) ease(false, Math.sign(dy), Math.abs(dy));
    }

    function updateMe(dt) {
      const stuck = busy() || me.frozen || !!me.vent;
      let ix = 0;
      let iy = 0;
      if (!stuck) {
        for (const code of keys) {
          ix += MOVES[code][0];
          iy += MOVES[code][1];
        }
        ix = Math.sign(ix);
        iy = Math.sign(iy);
      }
      const sprinting = shift && !me.frozen;
      const top = speed * (sprinting ? sprintFactor : 1) * boost;
      const beforeX = me.x;
      const beforeY = me.y;
      const toward = (from, to, rate) => from + (to - from) * (1 - Math.exp(-dt * rate));

      if (ix || iy) {
        path = null;
        const length = Math.hypot(ix, iy); // diagonals are no faster
        vx = toward(vx, (ix / length) * top, ACCEL);
        vy = toward(vy, (iy / length) * top, ACCEL);
        walkBy(vx * dt, vy * dt);
        me.fx = ix / length;
        me.fy = iy / length;
      } else if (path && path.length && !stuck) {
        let remaining = Math.hypot(path[0].x - me.x, path[0].y - me.y);
        for (let i = 1; i < path.length; i++) remaining += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
        const pace = toward(Math.hypot(vx, vy), Math.min(top, remaining * 9 + 45), ACCEL);
        let step = pace * dt;
        while (step > 0.001 && path.length) {
          const next = path[0];
          const distance = Math.hypot(next.x - me.x, next.y - me.y);
          if (distance < 0.5) { path.shift(); continue; }
          const ux = (next.x - me.x) / distance;
          const uy = (next.y - me.y) / distance;
          const take = Math.min(step, distance);
          walkBy(ux * take, uy * take);
          vx = ux * pace;
          vy = uy * pace;
          me.fx = ux;
          me.fy = uy;
          step -= take;
          if (Math.hypot(next.x - me.x, next.y - me.y) < 1) path.shift();
          else break;
        }
        stuckFor = Math.hypot(me.x - beforeX, me.y - beforeY) < pace * dt * 0.3 ? stuckFor + dt : 0;
        if (stuckFor > 0.4 || !path.length) { path = null; vx = vy = 0; stuckFor = 0; }
      } else {
        vx = stuck ? 0 : toward(vx, 0, BRAKE);
        vy = stuck ? 0 : toward(vy, 0, BRAKE);
        if (Math.hypot(vx, vy) < 8) vx = vy = 0;
        else walkBy(vx * dt, vy * dt);
      }

      const pace = Math.hypot(me.x - beforeX, me.y - beforeY) / Math.max(dt, 0.001);
      me.moving = pace > 30;
      me.sprinting = me.moving && sprinting && pace > speed * 1.15;
      if (me.moving) {
        const before = Math.floor(me.walk / Math.PI);
        me.walk += dt * (me.sprinting ? 19 : 13) * Math.min(1, pace / speed + 0.15);
        if (Math.floor(me.walk / Math.PI) !== before) {
          SFX.play(hooks.stepSound ? hooks.stepSound(Math.floor(me.x / T), Math.floor(me.y / T)) : 'step');
          if (me.sprinting) sparks.push({ x: me.x - me.fx * 14, y: me.y - 4, vx: -me.fx * 20, vy: -22, color: '#ffffff', age: 0, life: 0.35, dust: true });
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
          socket.send(message);
        }
      }
    }

    // Pets trot along a little behind.
    function followPet(p, dt) {
      const pet = p.pet;
      const wantX = p.x - (p.fx || 0.7) * 34 * p.size;
      const wantY = p.y - (p.fy || 0) * 22 * p.size + 5;
      const distance = Math.hypot(wantX - pet.x, wantY - pet.y);
      if (distance > 300) { pet.x = wantX; pet.y = wantY; return; }
      const k = 1 - Math.exp(-dt * (distance > 20 ? 5 : 2));
      pet.x += (wantX - pet.x) * k;
      pet.y += (wantY - pet.y) * k;
    }

    // Ambient people with somewhere to be.
    const walkers = (map.walkers || []).map((w, i) => {
      const route = w.route.map(([tx, ty]) => ({ x: tx * T, y: ty * T }));
      const walker = { npc: w, x: route[0].x, y: route[0].y, route, at: 1 % route.length, wait: i % 3, walk: 0, moving: false, fx: 0, fy: 1 };
      walker.usable = { x: walker.x, y: walker.y, reach: 62, npc: w, action: 'talk', text: `Talk to ${w.name}`, object: walker, top: 78 };
      return walker;
    });
    function updateWalkers(dt) {
      for (const w of walkers) {
        const talking = dialogState && dialogState.speaker === w.npc;
        w.moving = false;
        if (w.wait > 0) w.wait -= dt;
        else if (!talking) {
          const next = w.route[w.at];
          const distance = Math.hypot(next.x - w.x, next.y - w.y);
          const step = (w.npc.speed || 62) * dt;
          if (distance <= step) {
            w.x = next.x;
            w.y = next.y;
            w.at = (w.at + 1) % w.route.length;
            w.wait = 1 + ((w.at * 7 + w.npc.name.length) % 4);
          } else {
            w.fx = (next.x - w.x) / distance;
            w.fy = (next.y - w.y) / distance;
            w.x += w.fx * step;
            w.y += w.fy * step;
            w.moving = true;
            w.walk += dt * 9;
          }
        }
        w.usable.x = w.usable.object.x = w.x;
        w.usable.y = w.y;
      }
    }

    function leaveTrail(p, dt) {
      if (!p.moving || !p.trail || p.trail === 'none' || document.hidden) return;
      p.trailTimer += dt;
      if (p.trailTimer < 0.07) return;
      p.trailTimer = 0;
      trail.push({
        x: p.x - p.fx * 20 + (Math.random() - 0.5) * 10, y: p.y - p.fy * 12 + (Math.random() - 0.5) * 6,
        kind: p.trail, color: p.color, seed: Math.floor(Math.random() * 100), age: 0,
      });
    }

    function update(dt) {
      updateMe(dt);
      updateWalkers(dt);
      followPet(me, dt);
      // a body stays down a vent until the server brings it out the other end
      if (me.vent && time - me.vent.at > (me.vent.phase === 'in' ? 2.6 : 1.2)) me.vent = null;
      // glide other players toward where the server last saw them
      for (const p of others.values()) {
        const dx = p.tx - p.x;
        const dy = p.ty - p.y;
        const distance = Math.hypot(dx, dy);
        if (distance > 400) {
          p.x = p.tx;
          p.y = p.ty;
        } else {
          const k = 1 - Math.exp(-dt * 13);
          p.x += dx * k;
          p.y += dy * k;
        }
        p.moving = distance > 2.5;
        if (p.moving) p.walk += dt * 13;
        leaveTrail(p, dt);
        followPet(p, dt);
        if (p.vent && time - p.vent.at > 1.2) p.vent = null;
      }
      leaveTrail(me, dt);

      const follow = 1 - Math.exp(-dt * 8);
      cam.x += (me.x - cam.x) * follow;
      cam.y += (me.y - 30 - cam.y) * follow;

      // area changes (with a short pause so borders do not flicker)
      const here = map.areaAt(me.x, me.y);
      if (here !== areaCandidate) {
        areaCandidate = here;
        areaTimer = 0;
      }
      areaTimer += dt;
      if (here !== area && (area === null || areaTimer > 0.3)) {
        area = here;
        showBanner(here);
        refreshMusic();
        SFX.play('area');
      }

      nearby = null;
      if (!busy() && !dialogState) {
        let best = Infinity;
        for (const u of [...map.usables, ...walkers.map((w) => w.usable)]) {
          if (u.hidden || (u.boss && !boss)) continue;
          const d = Math.hypot(me.x - u.x, me.y - u.y);
          if (d < u.reach && d / u.reach < best) {
            best = d / u.reach;
            nearby = u;
          }
        }
      }
      if (dialogState && Math.hypot(me.x - dialogState.x, me.y - dialogState.y) > 40) closeDialog();
      if (shakeFor > 0) { shakeFor -= dt; if (shakeFor <= 0) shakeForce = 0; }

      for (const s of sparks) {
        s.age += dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vy += (s.dust ? 20 : 160) * dt;
      }
      sparks = sparks.filter((s) => s.age < s.life);
      for (const f of floaters) f.age += dt;
      floaters = floaters.filter((f) => f.age < 1.3);
      for (const piece of trail) piece.age += dt / 0.8;
      trail = trail.filter((piece) => piece.age < 1);
      if (marker && (marker.age += dt) > 0.9) marker = null;
      if (hooks.update) hooks.update(dt);
    }

    function refreshMusic() {
      if (area) Music.play(hooks.track ? hooks.track(area) : map.areas[area].track);
    }

    /* ------------------------------------------------------------ drawing */

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      scale = Math.sqrt((w * h) / (VIEW_W * VIEW_H));
      px = scale * dpr;
      const wanted = Math.max(1, Math.min(2, Math.ceil(px * 2) / 2));
      if (wanted !== res) {
        res = wanted;
        chunks.clear();
        Art.clearCache();
      }
      if (!mapShade.hidden && me) drawMapInto(mapCanvas, bigMapWidth(), true);
    }

    function paintChunk(cx, cy) {
      const surface = document.createElement('canvas');
      surface.width = surface.height = Math.ceil(CHUNK_PX * res);
      const c = surface.getContext('2d');
      c.scale(res, res);
      const animated = [];
      let painted = false;
      for (let j = 0; j < CHUNK; j++) {
        for (let i = 0; i < CHUNK; i++) {
          const tx = cx * CHUNK + i;
          const ty = cy * CHUNK + j;
          const result = hooks.paintTile(c, i * T, j * T, tx, ty);
          if (!result) continue;
          painted = true;
          if (result === 'animated') animated.push([tx, ty]);
        }
      }
      return painted ? { surface, animated } : null;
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

    function drawGround() {
      g.setTransform(1, 0, 0, 1, 0, 0);
      const visible = [];
      for (let cy = Math.floor(cam.top / CHUNK_PX); cy * CHUNK_PX < cam.top + cam.viewH; cy++) {
        for (let cx = Math.floor(cam.left / CHUNK_PX); cx * CHUNK_PX < cam.left + cam.viewW; cx++) {
          if (cx < 0 || cy < 0 || cx * CHUNK >= map.W || cy * CHUNK >= map.H) continue;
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
      if (hooks.animateTile) {
        for (const chunk of visible) for (const [tx, ty] of chunk.animated) hooks.animateTile(g, tx, ty, time);
      }
    }

    const hopHeight = (p) => {
      const since = time - p.hop;
      return since >= 0 && since < p.hopLength ? Math.sin((since / p.hopLength) * Math.PI) * p.hopTall : 0;
    };
    // How far above the feet the name tag sits (tall hats need more room).
    const headroom = (p) => {
      const hat = p.hat || 'none';
      const tall = TALL_HATS.includes(hat) || hat.startsWith('c:');
      const hair = p.wear && p.wear.hair && p.wear.hair !== 'none';
      return (tall ? 86 : hat !== 'none' || hair ? 74 : 60) * (p.size || 1);
    };
    const snap = (v) => Math.round(v * px) / px;

    function drawHammer(p) {
      const side = p.fx < -0.2 ? -1 : 1;
      const since = time - p.swing;
      const angle = since < 0.4 ? -0.9 + Math.min(1, since / 0.18) * 2.4 : -0.5 + Math.sin(time * 2) * 0.06;
      g.save();
      g.translate(side * 21, -20);
      g.scale(side, 1);
      g.rotate(angle);
      Art.line(g, [0, 8, 0, -30], '#1b1636', 8);
      Art.line(g, [0, 8, 0, -30], '#8a5a32', 4);
      Art.box(g, -17, -46, 34, 20, 5, '#c8323c', 3);
      Art.box(g, -13, -43, 6, 14, 2, '#f2b84b', 1.5);
      Art.box(g, 7, -43, 6, 14, 2, '#f2b84b', 1.5);
      g.restore();
    }

    function drawPlayer(p) {
      const arriving = (time - p.entered) * 1000 / Wear.ENTRANCE_MS;
      const smitten = time - p.smitten;
      g.save();
      g.translate(snap(p.x), snap(p.y));
      g.scale(p.size, p.size);
      const falling = (time - p.drop) / 0.55;
      if (falling >= 0 && falling < 1) g.translate(0, -230 * (1 - falling * falling)); // dropping into the vault
      let hidden = arriving >= 0 && arriving < 0.35;
      if (p.vent) {
        // sink into the grate, or climb out of it
        const k = Math.min(1, (time - p.vent.at) / 0.55);
        const depth = p.vent.phase === 'in' ? k : 1 - k;
        if (depth >= 0.98) hidden = true;
        g.beginPath();
        g.rect(-80, -140, 160, 144);
        g.clip();
        g.translate(0, depth * 64);
      }
      if (!hidden) {
        Art.character(g, 0, 0, {
          color: smitten >= 0 && smitten < 0.5 && Math.floor(time * 16) % 2 ? '#ffffff' : p.color,
          hat: p.hat, wear: p.wear, lookX: p.fx, lookY: p.fy, walk: p.walk,
          moving: p.moving, t: time, seed: p.seed, lift: hopHeight(p),
        });
        if (p.hammer) drawHammer(p);
      }
      if (p.frozen) {
        Art.roundPath(g, -27, -58, 54, 62, 12);
        g.fillStyle = 'rgba(170,225,255,0.5)';
        g.fill();
        Art.ink(g, null, 3);
        Art.shine(g, -14, -44, 4, 13, 0.4, 0.85);
        Art.line(g, [-27, -6, -12, -20, -14, -34], 'rgba(255,255,255,0.8)', 2);
      }
      if (arriving >= 0 && arriving < 1) Wear.entrance(g, 0, 0, p.wear.entrance, arriving);
      if (smitten >= 0 && smitten < 0.9) Wear.entrance(g, 0, 0, 'lightning', smitten / 0.9);
      g.restore();
    }

    function drawPet(p) {
      g.save();
      g.translate(snap(p.pet.x), snap(p.pet.y));
      Wear.pet(g, 0, 0, p.wear.pet, time + p.seed);
      g.restore();
    }

    function drawNpc(o) {
      const npc = o.data;
      const dx = me.x - o.x;
      const dy = me.y - o.y;
      const distance = Math.hypot(dx, dy) || 1;
      const near = distance < 170;
      Art.character(g, o.x, o.y, {
        color: npc.color, hat: npc.hat, wear: npc.wear, t: time, seed: o.x % 7,
        lookX: near ? dx / distance : 0, lookY: near ? dy / distance : 0.5,
      });
    }

    function drawWalker(w) {
      Art.character(g, snap(w.x), snap(w.y), {
        color: w.npc.color, hat: w.npc.hat, wear: w.npc.wear, t: time, seed: w.npc.name.length,
        walk: w.walk, moving: w.moving, lookX: w.fx, lookY: w.fy,
      });
    }

    // Everything that stands on the ground, drawn from the back to the front.
    function drawActors() {
      const list = [];
      const left = cam.left - 200;
      const right = cam.left + cam.viewW + 200;
      const top = cam.top - 60;
      const bottom = cam.top + cam.viewH + 280;
      const names = [];
      for (const o of map.objects) {
        if (o.x < left || o.x > right || o.y < top || o.y > bottom) continue;
        const isNpc = o.kind === 'npc' || o.kind === 'dealer';
        list.push({ y: o.flat ? o.y - 1e6 : o.y, object: o, npc: isNpc }); // grates lie under everyone
        if (isNpc) names.push(o);
      }
      if (hooks.entities) hooks.entities((y, draw) => list.push({ y, draw }), time);
      for (const piece of trail) list.push({ y: piece.y - 1, draw: () => Art.trailPiece(g, piece.kind, piece.x, piece.y, piece.age, piece.seed, piece.color) });
      for (const w of walkers) {
        if (w.x < left || w.x > right || w.y < top || w.y > bottom) continue;
        list.push({ y: w.y, draw: () => drawWalker(w) });
      }
      for (const p of [...others.values(), me]) {
        list.push({ y: p.y, player: p });
        if (p.wear.pet && p.wear.pet !== 'none' && !p.vent) list.push({ y: p.pet.y, draw: () => drawPet(p) });
      }
      list.sort((a, b) => a.y - b.y);

      for (const item of list) {
        if (item.player) drawPlayer(item.player);
        else if (item.draw) item.draw(g);
        else if (item.npc) drawNpc(item.object);
        else {
          const o = item.object;
          const hides = o.tall && o.y > me.y + 6 && Math.abs(o.x - me.x) < o.tall[0] && o.y - me.y < o.tall[1];
          if (hides) g.globalAlpha = 0.45;
          hooks.drawObject(g, o, time, res);
          if (hides) g.globalAlpha = 1;
        }
      }
      return names;
    }

    function drawAbove(npcs) {
      if (marker) {
        const k = marker.age / 0.9;
        g.globalAlpha = 1 - k * k;
        g.beginPath();
        g.ellipse(marker.x, marker.y, 7 + k * 9, 3.5 + k * 4.5, 0, 0, Math.PI * 2);
        g.strokeStyle = '#ffffff';
        g.lineWidth = 2.5;
        g.stroke();
        Art.oval(g, marker.x, marker.y, 4, 2, '#ffffff', 1.5);
        g.globalAlpha = 1;
      }
      for (const s of sparks) {
        g.globalAlpha = 1 - s.age / s.life;
        if (s.dust) Art.dot(g, s.x, s.y, 3 + s.age * 12, '#ffffff');
        else Art.star(g, s.x, s.y, 6, s.color);
      }
      g.globalAlpha = 1;
      if (hooks.above) hooks.above(g, time);

      for (const o of npcs) Art.namePill(g, o.x, o.y - (TALL_HATS.includes(o.data.hat) ? 82 : 68), o.data.name, o.data.title);
      for (const w of walkers) Art.namePill(g, w.x, w.y - (TALL_HATS.includes(w.npc.hat) ? 82 : 68), w.npc.name, w.npc.title);
      const everyone = [...others.values(), me].filter((p) => !p.vent);
      for (const p of everyone) {
        const wear = p.wear || {};
        const fill = wear.namecolor && wear.namecolor !== 'none'
          ? Wear.nameColor(wear.namecolor, time)
          : p === me ? '#ffe36b' : p.role === 'player' ? '#ffffff' : '#8ff0ff';
        const y = p.y - headroom(p) - hopHeight(p);
        const title = Wear.titleText(wear.title);
        Art.label(g, p.name, p.x, title ? y - 12 : y, { size: 13, fill });
        if (title) Art.label(g, title, p.x, y + 1, { size: 9.5, fill: '#ffcf5a', weight: 600 });
        if (p.emote) {
          const age = (time - p.emote.at) / EMOTE_TIME;
          if (age >= 1) p.emote = null;
          else Wear.emote(g, p.x, y - (title ? 22 : 10), p.emote.id, age);
        }
      }
      for (const p of everyone) {
        if (!p.bubble) continue;
        if (time > p.bubble.until) p.bubble = null;
        else {
          const title = p.wear.title && p.wear.title !== 'none';
          Art.bubble(g, p.bubble.text, p.x, p.y - headroom(p) - (title ? 23 : 11) - hopHeight(p), Wear.bubbleStyle(p.wear.bubble));
        }
      }
      promptBox = null;
      if (nearby && !me.vent && !(hooks.hidePrompt && hooks.hidePrompt(nearby))) {
        promptBox = Art.prompt(g, nearby.x, nearby.object.y - nearby.top, nearby.text, time);
      }
      for (const f of floaters) {
        g.globalAlpha = Math.min(1, (1.3 - f.age) * 2);
        Art.label(g, f.text, f.x, f.y - f.age * 40, { size: 24, fill: f.color });
      }
      g.globalAlpha = 1;
    }

    let minimapTimer = 0;
    function render(dt) {
      cam.viewW = canvas.width / px;
      cam.viewH = canvas.height / px;
      let left = cam.x - cam.viewW / 2;
      let top = cam.y - cam.viewH / 2;
      if (config.clamp) {
        const r = region();
        const fit = (value, from, to, view) => (view >= to - from ? (from + to - view) / 2 : Math.max(from, Math.min(to - view, value)));
        left = fit(left, r.x0, r.x1, cam.viewW);
        top = fit(top, r.y0, r.y1, cam.viewH);
      }
      if (shakeFor > 0) {
        left += (Math.random() - 0.5) * shakeForce * 2;
        top += (Math.random() - 0.5) * shakeForce * 2;
      }
      cam.left = Math.round(left * px) / px;
      cam.top = Math.round(top * px) / px;

      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      hooks.background(g, window.innerWidth, window.innerHeight, cam, time, scale);
      drawGround();
      const npcs = drawActors();
      drawAbove(npcs);
      drawSky(window.innerWidth, window.innerHeight, dt);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (hooks.screen) hooks.screen(g, window.innerWidth, window.innerHeight, cam, time, dt);

      if (panelState && panelState.paint) panelState.paint(time, dt);
      minimapTimer -= dt;
      if (minimapTimer <= 0) {
        minimapTimer = 0.15;
        drawMapInto(minimap, window.innerWidth < 760 || window.innerHeight < 520 ? 110 : 190, false);
        if (!mapShade.hidden) drawMapInto(mapCanvas, bigMapWidth(), true);
      }
    }

    function frame(now) {
      const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
      lastFrame = now;
      time += dt;
      if (me) {
        update(dt);
        render(dt);
      } else {
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        hooks.background(g, window.innerWidth, window.innerHeight, cam, time, scale);
      }
      requestAnimationFrame(frame);
    }

    /* ------------------------------------------------------------- start */

    const api_ = {
      map, cam, others, paths,
      get me() { return me; },
      get user() { return user; },
      get time() { return time; },
      get area() { return area; },
      get nearby() { return nearby; },
      get socket() { return socket; },
      send: (message) => socket.send(message),
      get boss() { return boss; },
      shake, startSky, closeDialog,
      toast, dialog, openPanel, setPanel, closePanel, burst, floater, loudness, jump, use, refreshMusic, showCoins,
      isPanelOpen: () => !panel.hidden,
      // Games hold the coin counter still until their animation has finished.
      holdCoins(on) { holdCoins = on; showCoins(); },
      setCoins(amount) { if (me) { me.coins = amount; showCoins(); } },
    };

    async function boot() {
      resize();
      requestAnimationFrame((now) => { lastFrame = now; frame(now); });
      try {
        user = (await api('/api/me')).user;
      } catch {
        showOverlay('No server', 'Could not reach the Excalibur server.', [['Try again', () => location.reload()]]);
        return;
      }
      if (!user) {
        location.href = '/#/login';
        return;
      }
      // give the rounded font a moment before drawing text with it
      if (document.fonts) {
        await Promise.race([
          Promise.all([document.fonts.load('700 20px Fredoka'), document.fonts.load('600 14px Fredoka')]).catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 1500)),
        ]);
      }
      mapPicture = paintMapPicture();
      buildToolbar();
      LiveUI.init({ send: (m) => socket.send(m), onEvent: (event) => { if (hooks.event) hooks.event(event); refreshMusic(); } });
      socket = Net.connect({
        place,
        query: config.query,
        message: receive,
        down: () => showOverlay('Reconnecting', 'Lost touch with the server. Trying again.'),
        gone,
      });
      if (!(user.seen && user.seen.tutorial)) {
        showTutorial();
        api('/api/seen', { what: 'tutorial' }).catch(() => {});
      }
      Wear.onDefs(() => { if (me) drawCard(); });
      if (hooks.boot) hooks.boot(api_);
    }

    boot();
    return api_;
  }

  return { start };
})();
