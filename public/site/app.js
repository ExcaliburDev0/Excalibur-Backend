/*
 * The site outside the game worlds, laid out like a console menu: top bar,
 * home screen, library, game pages, account and settings. Other pages are in
 * rewards.js, social.js, shop.js and maker.js. It only shows what the server
 * says. Coins are never worked out here.
 */
window.Site = (() => {
  'use strict';

  const { el, api } = Net;
  const { ic } = Icons;
  const $ = (selector) => document.querySelector(selector);
  const view = $('#view');

  const state = {
    user: null,
    catalog: { games: [], categories: [], counts: {}, featured: { items: [] }, bundle: { items: [] } },
    route: 'games',
    arg: '',
    socket: null,
    social: null,
    notice: '',
    after: '',
  };
  const pages = {};
  let cleanup = null;
  const listeners = new Set();

  const fmt = (n) => Number(n || 0).toLocaleString('en-US');
  const store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem('excalibur.' + key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem('excalibur.' + key, JSON.stringify(value)); } catch { /* private mode */ }
    },
  };

  /* ================================================================ helpers */

  const icon = (name, cls) => {
    const span = document.createElement('span');
    span.innerHTML = ic(name, cls);
    return span.firstChild;
  };
  function button(iconName, text, cls, onclick) {
    const b = el('button', { type: 'button', class: 'btn' + (cls ? ' ' + cls : '') });
    if (iconName) b.append(icon(iconName));
    if (text) b.append(el('span', { text }));
    else b.setAttribute('aria-label', iconName);
    if (onclick) b.onclick = onclick;
    return b;
  }
  const heading = (title, sub) => [el('h1', { text: title }), sub ? el('p', { class: 'sub', text: sub }) : null];
  const panel = (title, ...children) => el('section', { class: 'panel' }, title ? el('h2', { text: title }) : null, ...children);

  function toast(text) {
    const box = $('#toast');
    box.textContent = text;
    box.classList.add('show');
    if (/^(Quest done|Level |Bought|Claimed|You got)/.test(text)) UISound.play('trophy');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => box.classList.remove('show'), 2600);
  }
  function fail(err) {
    UISound.play('error');
    toast(err.message);
  }

  let openModals = [];
  function modal(build) {
    const box = el('div', { class: 'gbox', role: 'dialog', 'aria-modal': 'true' });
    const wrap = el('div', { class: 'gmodal' }, box);
    const before = document.activeElement;
    const close = (quiet) => {
      if (!wrap.isConnected) return;
      wrap.remove();
      openModals = openModals.filter((c) => c !== close);
      if (!quiet) UISound.play('promptBack');
      if (before && before.isConnected) before.focus({ preventScroll: true });
    };
    wrap.addEventListener('pointerdown', (event) => { if (event.target === wrap) close(); });
    document.body.append(wrap);
    openModals.push(close);
    UISound.play('prompt');
    build(box, close);
    const first = box.querySelector('input, button, select, textarea');
    if (first) first.focus({ preventScroll: true });
    return close;
  }
  function ask(title, text, yes, onyes, danger = false) {
    modal((box, close) => {
      box.append(el('h2', { text: title }), el('p', { class: 'note', text }),
        el('div', { class: 'row end' },
          button(null, 'Cancel', 'alt', () => close()),
          button(null, yes, danger ? 'danger' : 'gold', () => { close(true); UISound.play('promptEnter'); onyes(); })));
    });
  }

  // A person, drawn at the given CSS size.
  function person(width, height, look, options = {}) {
    return Net.picture(width, height, (c) => {
      const scale = options.scale || height / 78;
      c.translate(width / 2 - (look.wear && look.wear.pet ? scale * 10 : 0), height - scale * 8);
      c.scale(scale, scale);
      Wear.avatar(c, 0, 0, look, options);
    });
  }
  const myLook = () => {
    const u = state.user;
    return u ? { color: u.color, hat: u.hat, trail: u.trail, wear: u.wear || {} } : { color: '#58a8ff', hat: 'none', wear: {} };
  };

  /* ================================================================= account */

  function setUser(user) {
    state.user = user;
    document.body.classList.toggle('signed', !!user);
    drawMe();
  }
  async function refresh(rerender = true) {
    try {
      setUser((await api('/api/me')).user);
      state.catalog = await api('/api/catalog');
    } catch (err) {
      fail(err);
      return;
    }
    badges();
    if (rerender) render();
  }
  // Pass any API reply that carries a user through this.
  function took(reply) {
    if (reply && reply.user) setUser(reply.user);
    badges();
    return reply;
  }

  function needLogin(note) {
    if (state.user) return false;
    state.notice = note;
    state.after = location.hash;
    go('account');
    return true;
  }

  function connect() {
    if (state.socket) state.socket.close();
    state.socket = null;
    if (!state.user) return;
    state.socket = Net.connect({
      place: 'site',
      message(m) {
        if (LiveUI.handle(m)) return;
        if (m.t === 'coins' && state.user) {
          state.user.coins = m.coins;
          drawCoins(m.delta);
        } else if (m.t === 'toast') {
          toast(m.text);
          refresh(false);
        } else if (m.t === 'notice') {
          toast(m.text);
        } else if (m.t === 'role') {
          refresh();
        } else {
          listeners.forEach((fn) => fn(m));
        }
      },
      gone(code, reason) {
        if (code === 4001) return;
        leave(reason || '');
      },
    });
  }
  const onMessage = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

  function leave(notice) {
    if (state.socket) state.socket.close();
    state.socket = null;
    state.social = null;
    state.notice = notice;
    setUser(null);
    badges();
    go('account');
  }
  async function logout() {
    try {
      await api('/api/logout', {});
    } catch (err) {
      fail(err);
      return;
    }
    leave('');
    toast('Signed out');
  }

  async function claimDaily() {
    try {
      const reply = took(await api('/api/daily', {}));
      UISound.play('trophy');
      toast(`Claimed ${fmt(reply.reward)} coins. Day ${reply.streak}.${reply.crate ? ' Plus a free crate.' : ''}`);
      render();
    } catch (err) {
      fail(err);
    }
  }

  /* =================================================================== frame */

  function drawCoins(delta) {
    const user = state.user;
    $('#bal').textContent = user ? fmt(user.coins) : 'Sign in';
    if (delta) {
      const dot = $('#coinsBtn i');
      dot.classList.remove('spin');
      void dot.offsetWidth;
      dot.classList.add('spin');
    }
  }

  function drawMe() {
    drawCoins(0);
    const canvas = $('#meBtn canvas');
    const c = canvas.getContext('2d');
    c.clearRect(0, 0, 92, 92);
    c.save();
    c.translate(46, 112);
    c.scale(2.1, 2.1);
    Wear.avatar(c, 0, 0, myLook(), { pet: false, lookY: 0.2 });
    c.restore();
    const rewards = state.user && state.user.rewards;
    const share = rewards ? Math.max(0, Math.min(1, (rewards.xp - rewards.levelStart) / (rewards.levelEnd - rewards.levelStart))) : 0;
    const ring = $('#meRing');
    const around = 2 * Math.PI * 24;
    ring.style.strokeDasharray = around;
    ring.style.strokeDashoffset = around * (1 - share);
    $('#meDot').classList.toggle('on', !!state.user);
  }

  function badge(name, n) {
    for (const node of document.querySelectorAll(`.xtab[data-v="${name}"], .xdock [data-v="${name}"]`)) {
      let mark = node.querySelector('.xbadge');
      if (!n) { if (mark) mark.remove(); continue; }
      if (!mark) { mark = el('span', { class: 'xbadge' }); node.append(mark); }
      mark.textContent = n > 9 ? '9+' : String(n);
    }
  }
  function badges() {
    const user = state.user;
    let rewards = 0;
    if (user) {
      rewards = (user.daily.ready ? 1 : 0) + user.rewards.quests.filter((q) => !q.claimed && q.n >= q.goal).length + (user.rewards.levelReady ? 1 : 0);
    }
    badge('rewards', rewards);
    const social = user && state.social;
    badge('social', social ? social.incoming.length + social.friends.reduce((n, f) => n + f.unread, 0) + social.groups.reduce((n, g) => n + g.unread, 0) : 0);
  }

  function profileMenu() {
    const old = $('.xmenu');
    if (old) { old.remove(); UISound.play('close'); return; }
    UISound.play('open');
    const user = state.user;
    const menu = el('div', { class: 'xmenu', role: 'menu' });
    const canvas = el('canvas', { width: 108, height: 108 });
    const c = canvas.getContext('2d');
    c.translate(54, 128);
    c.scale(2.4, 2.4);
    Wear.avatar(c, 0, 0, myLook(), { pet: false });
    const info = el('div', { class: 'grow' });
    info.append(el('b', { text: user ? user.name : 'Guest' }),
      el('span', { text: user ? `${user.role === 'player' ? 'Signed in' : ROLE_NAMES[user.role]}, level ${user.rewards.level}` : 'Not signed in' }));
    if (user) {
      const bar = el('div', { class: 'lvl' }, el('div'));
      const r = user.rewards;
      bar.firstChild.style.width = Math.max(3, ((r.xp - r.levelStart) / (r.levelEnd - r.levelStart)) * 100) + '%';
      info.append(bar);
    }
    menu.append(el('div', { class: 'who' }, canvas, info));
    const item = (name, text, fn) => menu.append(el('button', {
      type: 'button', class: 'it', role: 'menuitem', onclick: () => { menu.remove(); fn(); },
    }, icon(name), el('span', { text })));
    item('user', user ? 'Account' : 'Sign in or create an account', () => go('account'));
    if (user) item('shirt', 'Cosmetics', () => Shop.locker());
    item('sliders', 'Settings', () => go('settings'));
    if (user && user.role !== 'player') item('shield', 'Admin', () => { location.href = '/admin/'; });
    if (user) {
      menu.append(el('hr'));
      item('logout', 'Sign out', logout);
    }
    document.body.append(menu);
    menu.querySelector('button').focus();
    const away = (event) => {
      if (!menu.isConnected) { window.removeEventListener('pointerdown', away, true); return; }
      if (!menu.contains(event.target) && !$('#meBtn').contains(event.target)) {
        menu.remove();
        UISound.play('close');
        window.removeEventListener('pointerdown', away, true);
      }
    };
    setTimeout(() => window.addEventListener('pointerdown', away, true));
    menu.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { menu.remove(); $('#meBtn').focus(); }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const all = [...menu.querySelectorAll('button')];
        const at = all.indexOf(document.activeElement);
        all[(at + (event.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus();
        UISound.play('nav');
        event.preventDefault();
      }
    });
  }
  const ROLE_NAMES = { player: 'Player', mod: 'Mod', admin: 'Admin', coowner: 'Co-owner', owner: 'Owner' };

  function frame() {
    for (const node of document.querySelectorAll('[data-xi]')) node.replaceWith(icon(node.dataset.xi));
    for (const node of document.querySelectorAll('[data-v]')) {
      node.onclick = () => {
        if (node.dataset.v === 'library') $('#q').value = '';
        go(node.dataset.v);
      };
    }
    $('#home').onclick = () => go('games');
    const search = $('#xsearch');
    search.onclick = () => { search.classList.add('open'); $('#q').focus(); };
    $('#q').onblur = () => { if (!$('#q').value) search.classList.remove('open'); };
    $('#q').oninput = () => { if (state.route !== 'library') go('library'); else render(); };
    $('#q').onkeydown = (event) => {
      if (event.key === 'Escape') { $('#q').value = ''; $('#q').blur(); if (state.route === 'library') render(); }
    };
    $('#coinsBtn').onclick = () => go(state.user ? 'rewards' : 'account');
    $('#meBtn').onclick = (event) => { event.stopPropagation(); profileMenu(); };
    const clock = () => { $('#xclock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
    clock();
    setInterval(clock, 15000);
    UISound.button($('#audSlot'));

    // quiet tick on hover, confirm sound on press, for anything clickable
    let lastHover = null;
    const clickable = 'button, a, [role="option"], label.chk';
    document.addEventListener('pointerover', (event) => {
      const target = event.target.closest && event.target.closest(clickable);
      if (target && target !== lastHover && !target.disabled && event.pointerType === 'mouse') UISound.play('tick');
      lastHover = target;
    });
    document.addEventListener('click', (event) => {
      const target = event.target.closest && event.target.closest('button, a');
      if (target && !target.dataset.quiet && !target.closest('.xrow, .xtabs, .xdock')) {
        UISound.play(target.dataset.back ? 'back' : 'enter');
      }
    }, true);
  }

  /* =================================================================== games */

  const games = () => state.catalog.games;
  const gameOf = (id) => games().find((g) => g.id === id);
  const owns = (game) => !game.price || (!!state.user && state.user.owned.game.includes(game.id));
  const isTable = (game) => game.category === 'casino' && game.id !== 'casino';
  const CATEGORY_NAMES = { social: 'Social', action: 'Action', rhythm: 'Rhythm', puzzle: 'Puzzle', strategy: 'Strategy', casino: 'Casino' };

  const art = (id, width) => `url("${Covers.url(id, width)}")`;

  function buy(game, done) {
    if (needLogin('Sign in to buy games.')) return;
    if (state.user.coins < game.price) { fail(new Error(`You need ${fmt(game.price - state.user.coins)} more coins.`)); return; }
    ask(`Buy ${game.name}?`, `${fmt(game.price)} coins. It stays on your account.`, 'Buy', async () => {
      try {
        took(await api('/api/buy', { kind: 'game', id: game.id }));
        toast(`Bought ${game.name}.`);
        if (done) done();
        else render();
      } catch (err) { fail(err); }
    });
  }
  function play(game) {
    if (!game) return;
    UISound.play('enter');
    if (needLogin('Sign in to play.')) return;
    if (!owns(game)) { buy(game); return; }
    location.href = game.href;
  }
  const playLabel = (game) => (owns(game) ? 'Play' : `Buy for ${fmt(game.price)}`);

  function factNodes(game) {
    const n = state.catalog.counts[game.id] || 0;
    const facts = [...(game.facts || [])];
    if (n) facts.unshift(['users', `${n} here now`]);
    return facts.map(([name, text]) => el('span', {}, icon(name, 's'), text));
  }

  /* ------------------------------------------------------------------- home */

  const menu = { list: [], at: store.get('selected', 0), padTime: 0, padA: false, padY: false };

  function background(game) {
    const layers = $('#xbg').querySelectorAll('.art');
    const on = $('#xbg .art.on');
    const next = on === layers[0] ? layers[1] : layers[0];
    if (on && on.dataset.id === game.id) return;
    next.dataset.id = game.id;
    next.style.backgroundImage = art(game.id, 1600);
    void next.offsetWidth;
    next.classList.add('on');
    if (on) on.classList.remove('on');
  }

  function select(index, options = {}) {
    const list = menu.list;
    if (!list.length) return;
    const at = Math.max(0, Math.min(list.length - 1, index));
    const changed = at !== menu.at || options.first;
    menu.at = at;
    store.set('selected', at);
    const row = $('.xrow');
    if (!row) return;
    const tiles = [...row.querySelectorAll('.xt:not(.more)')];
    tiles.forEach((tile, i) => {
      tile.classList.toggle('sel', i === at);
      tile.setAttribute('aria-selected', String(i === at));
    });
    const tile = tiles[at];
    if (tile) {
      const left = tile.offsetLeft - parseFloat(getComputedStyle(row).paddingLeft);
      row.scrollTo({ left: Math.max(0, left - (window.innerWidth < 820 ? 0 : 118)), behavior: options.first ? 'auto' : 'smooth' });
      if (!options.focus && !options.first && document.activeElement && document.activeElement.classList.contains('xt')) tile.focus({ preventScroll: true });
    }
    if (!changed) return;
    const game = list[at];
    const hero = $('.xhero');
    hero.classList.remove('swap');
    void hero.offsetWidth;
    hero.classList.add('swap');
    hero.querySelector('h2').textContent = game.name;
    hero.querySelector('p').textContent = game.desc;
    hero.querySelector('.facts').replaceChildren(...factNodes(game));
    const label = hero.querySelector('.xplay span');
    label.textContent = playLabel(game);
    background(game);
    if (!options.first) UISound.play('nav');
  }

  pages.games = (root) => {
    const list = (menu.list = games().filter((g) => !isTable(g)));
    if (!list.length) { root.append(el('p', { class: 'sub', text: 'Loading' })); return null; }
    if (menu.at >= list.length) menu.at = 0;
    const row = el('div', { class: 'xrow', role: 'listbox', 'aria-label': 'Games' });
    list.forEach((game, i) => {
      const tile = el('button', { type: 'button', class: 'xt', role: 'option', 'aria-label': game.name },
        el('div', { class: 'im' }, owns(game) ? null : el('span', { class: 'lockchip' }, icon('lock', 's'))), el('div', { class: 'nm', text: game.name }));
      tile.firstChild.style.backgroundImage = art(game.id, 480);
      tile.onclick = () => { if (menu.at === i) play(game); else select(i); };
      tile.onfocus = () => { if (menu.at !== i) select(i, { focus: true }); };
      row.append(tile);
    });
    const more = el('button', { type: 'button', class: 'xt more', 'aria-label': 'All games' },
      el('div', { class: 'im' }, icon('grid')), el('div', { class: 'nm', text: 'All games' }));
    more.onclick = () => go('library');
    row.append(more);

    const hero = el('div', { class: 'xhero' });
    const playButton = button('play', 'Play', 'gold xplay', () => play(menu.list[menu.at]));
    playButton.dataset.quiet = '1';
    const info = el('button', { type: 'button', class: 'btn xround', 'aria-label': 'Game details' }, icon('info'));
    info.onclick = () => go('game/' + menu.list[menu.at].id);
    const hint = el('div', { class: 'xhint' });
    hint.innerHTML = '<span><i class="kbd">&larr;</i><i class="kbd">&rarr;</i> Choose</span><span><i class="kbd">Enter</i> Play</span><span><i class="kbd">I</i> Details</span>';
    hero.append(el('h2'), el('p'), el('div', { class: 'facts' }), el('div', { class: 'acts' }, playButton, info), hint);
    root.append(el('div', { class: 'xhome' }, row, hero, dayPanels()));
    select(menu.at, { first: true });

    const busy = () => document.querySelector('.gmodal, .xmenu, .lockm, .xintro, .xtut');
    const keys = (event) => {
      if (busy() || (event.target.closest && event.target.closest('input, textarea, select'))) return;
      if (event.key === 'ArrowRight') { select(menu.at + 1); event.preventDefault(); } else if (event.key === 'ArrowLeft') { select(menu.at - 1); event.preventDefault(); } else if (event.key === 'Enter' && !(event.target.closest && event.target.closest('button:not(.xt)'))) { play(menu.list[menu.at]); event.preventDefault(); } else if (event.key === 'i' || event.key === 'I') go('game/' + menu.list[menu.at].id);
    };
    window.addEventListener('keydown', keys);
    let frameId = 0;
    const pad = () => {
      frameId = requestAnimationFrame(pad);
      const gamepad = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(Boolean);
      if (!gamepad || busy()) return;
      const now = performance.now();
      const x = gamepad.axes[0] || 0;
      const left = (gamepad.buttons[14] && gamepad.buttons[14].pressed) || x < -0.5;
      const right = (gamepad.buttons[15] && gamepad.buttons[15].pressed) || x > 0.5;
      const a = gamepad.buttons[0] && gamepad.buttons[0].pressed;
      const y = gamepad.buttons[3] && gamepad.buttons[3].pressed;
      if ((left || right) && now - menu.padTime > 220) { menu.padTime = now; select(menu.at + (right ? 1 : -1)); }
      if (a && !menu.padA) play(menu.list[menu.at]);
      if (y && !menu.padY) go('game/' + menu.list[menu.at].id);
      menu.padA = a;
      menu.padY = y;
    };
    frameId = requestAnimationFrame(pad);
    return () => { window.removeEventListener('keydown', keys); cancelAnimationFrame(frameId); };
  };

  function block(name, title, ...children) {
    return el('div', { class: 'blk' }, el('h3', {}, icon(name), el('span', { text: title })), ...children);
  }

  function dayPanels() {
    const user = state.user;
    if (!user) {
      return el('div', { class: 'xday' },
        block('gift', 'Daily reward', el('p', { class: 'note', text: 'Sign in and collect coins every day. Keep the streak for bigger ones.' }),
          el('div', { class: 'row' }, button('login', 'Sign in', 'gold', () => go('account')))),
        block('check', 'Quests', el('p', { class: 'note', text: 'Three new quests each day. Finish all of them for a free crate.' })),
        block('shirt', 'Your look', el('p', { class: 'note', text: 'Hats, hair, jackets, pets and entrances, bought with coins.' }),
          el('div', { class: 'row' }, button('shirt', 'See the shop', 'alt', () => go('shop')))));
    }
    const daily = user.daily;
    const rewards = user.rewards;
    const streak = daily.streak || 0;
    const bars = el('div', { class: 'xstreak' });
    const lit = daily.ready ? streak % 7 : ((streak - 1) % 7) + 1;
    for (let i = 0; i < 7; i++) bars.append(el('i', { class: i < lit ? 'got' : daily.ready && i === streak % 7 ? 'today' : '' }));
    const first = block('flame', streak ? `${streak} day streak` : 'Daily reward', bars,
      el('p', { class: 'note', text: daily.ready ? `${fmt(daily.reward)} coins are waiting.` : `Come back tomorrow for day ${streak + 1}.` }),
      el('div', { class: 'row' }, daily.ready ? button('gift', 'Claim today’s reward', 'gold', claimDaily) : button('gift', 'See rewards', 'alt', () => go('rewards'))));
    const quests = block('check', 'Today’s quests', rewards.quests.map((q) => {
      const bar = el('div', { class: q.n >= q.goal ? 'done' : '' });
      bar.style.width = Math.min(100, (q.n / q.goal) * 100) + '%';
      return el('div', { class: 'xq' }, el('div', { class: 'grow' }, el('div', { text: q.label }), el('div', { class: 'qb' }, bar)),
        el('small', { text: q.claimed ? 'Done' : `${fmt(q.n)} of ${fmt(q.goal)}` }));
    }));
    const crates = rewards.crates;
    const look = block('shirt', 'Your look',
      el('div', { class: 'lookline' }, person(96, 104, myLook()),
        el('p', { class: 'note', text: crates ? `You have ${crates} free crate${crates === 1 ? '' : 's'} to open.` : 'Change what you wear, or spend coins in the shop.' })),
      el('div', { class: 'row' }, button('shirt', 'Cosmetics', 'alt', () => Shop.locker()),
        crates ? button('box', 'Open a crate', 'gold', () => go('rewards')) : button('coin', 'Shop', 'alt', () => go('shop'))));
    return el('div', { class: 'xday' }, first, quests, look);
  }

  /* ---------------------------------------------------------------- library */

  let category = 'all';
  const cover = (game) => {
    const node = el('div', { class: 'art' });
    node.style.backgroundImage = art(game.id, 480);
    return node;
  };

  pages.library = (root) => {
    const query = $('#q').value.trim().toLowerCase();
    root.append(...heading('Library', query ? `Games matching “${$('#q').value.trim()}”` : 'Everything on Excalibur. Worlds, arcade games and the casino tables.').filter(Boolean));
    const chips = el('div', { class: 'chips' });
    for (const id of ['all', ...state.catalog.categories]) {
      chips.append(el('button', {
        type: 'button', class: 'chip' + (id === category ? ' on' : ''), text: id === 'all' ? 'All' : CATEGORY_NAMES[id] || id,
        onclick: () => { category = id; render(); },
      }));
    }
    const grid = el('div', { class: 'xlib grid' });
    for (const game of games()) {
      if (category !== 'all' && game.category !== category) continue;
      if (query && !game.name.toLowerCase().includes(query) && !game.desc.toLowerCase().includes(query)) continue;
      const card = el('button', { type: 'button', class: 'card' }, cover(game),
        el('div', { class: 'txt' }, el('strong', { text: game.name }), el('span', { text: game.desc })));
      const n = state.catalog.counts[game.id] || 0;
      if (n) card.firstChild.append(el('span', { class: 'cchip', text: `${n} playing` }));
      if (!owns(game)) card.firstChild.append(el('span', { class: 'cchip price' }, icon('lock', 's'), fmt(game.price)));
      card.onclick = () => go('game/' + game.id);
      grid.append(card);
    }
    if (!grid.children.length) root.append(chips, el('div', { class: 'empty' }, icon('search'), el('p', { class: 'note', text: 'Nothing matches that. Try a shorter word.' })));
    else root.append(chips, grid);
    return null;
  };

  /* -------------------------------------------------------------- game page */

  pages.game = (root, id) => {
    const game = gameOf(id);
    if (!game) { go('library'); return null; }
    const back = el('button', { type: 'button', class: 'xback', 'data-back': '1', onclick: () => history.back() }, icon('left'), el('span', { text: 'Back' }));
    const head = el('div', { class: 'cover' }, el('div', {}, el('h1', { text: game.name }), el('p', { text: game.desc }),
      el('div', { class: 'row' }, button(owns(game) ? 'play' : 'lock', playLabel(game), 'gold xplay', () => play(game)))));
    head.style.backgroundImage = art(game.id, 1280);
    const left = el('div', {}, el('p', { class: 'long', text: game.long }),
      el('h3', { text: 'How to play' }), el('ol', { class: 'how' }, game.how.map((step) => el('li', { text: step }))));
    const facts = panel('At a glance', (game.facts || []).map(([name, text]) => el('div', { class: 'frow' }, icon(name), el('span', { class: 'grow', text }))));
    const side = el('div', {}, facts);
    if (game.arcade) {
      const board = panel('Leaderboard', el('p', { class: 'note', text: 'Loading' }));
      side.append(board);
      api('/api/arcade/top?game=' + encodeURIComponent(game.id)).then((reply) => {
        const rows = reply.top.map((row, i) => el('div', { class: 'frow' + (state.user && row.name === state.user.name ? ' me' : '') },
          el('b', { class: 'rank', text: String(i + 1) }), el('span', { class: 'grow', text: row.name }), el('b', { text: fmt(row.score) })));
        board.replaceChildren(el('h2', { text: 'Leaderboard' }), ...(rows.length ? rows : [el('p', { class: 'note', text: 'No scores yet. Set the first one.' })]),
          state.user ? el('p', { class: 'note', text: `Your best: ${fmt(reply.best)}. Arcade coins today: ${fmt(reply.today)} of ${fmt(reply.cap)}.` }) : '');
      }).catch((err) => board.replaceChildren(el('h2', { text: 'Leaderboard' }), el('p', { class: 'note', text: err.message })));
    }
    root.append(el('div', { class: 'xgame' }, back, head, el('div', { class: 'body' }, left, side)));
    return null;
  };

  /* ================================================================ account */

  let loginMode = 'login';
  const field = (label, type, autocomplete, extra = {}) =>
    el('input', { class: 'num wide', type, placeholder: label, 'aria-label': label, autocomplete, maxLength: 100, ...extra });

  function signInPanel() {
    const register = loginMode === 'register';
    const name = field('Username', 'text', 'username', { maxLength: 16, autocapitalize: 'off', spellcheck: false });
    const password = field('Password', 'password', register ? 'new-password' : 'current-password');
    const again = register ? field('Repeat password', 'password', 'new-password') : null;
    const message = el('p', { class: 'rmsg', role: 'alert', text: state.notice });
    const submit = el('button', { type: 'submit', class: 'btn gold', text: register ? 'Create account' : 'Sign in' });
    const form = el('form', {}, name, password, again, message, el('div', { class: 'row' }, submit));
    form.onsubmit = async (event) => {
      event.preventDefault();
      message.textContent = '';
      if (again && again.value !== password.value) { message.textContent = 'The passwords do not match.'; return; }
      submit.disabled = true;
      try {
        const reply = await api(register ? '/api/register' : '/api/login', { name: name.value.trim(), password: password.value });
        state.notice = '';
        setUser(reply.user);
        connect();
        await refresh(false);
        Social.load();
        toast(register ? `Account made. Welcome, ${reply.user.name}.` : `Welcome back, ${reply.user.name}.`);
        const after = state.after.replace(/^#\/?/, '');
        state.after = '';
        go(after && !after.startsWith('account') ? after : 'games');
      } catch (err) {
        message.textContent = err.message;
        UISound.play('error');
        submit.disabled = false;
      }
    };
    const tab = (mode, text) => el('button', {
      type: 'button', class: loginMode === mode ? 'on' : '', text, onclick: () => { loginMode = mode; state.notice = ''; render(); },
    });
    const box = panel(null, el('div', { class: 'seg' }, tab('login', 'Sign in'), tab('register', 'Create account')), form,
      el('p', { class: 'note', text: register ? 'Names are 3 to 16 letters, numbers or underscores. Passwords need 6 or more characters. There is no reset, so keep it somewhere.' : 'New here? Create an account to keep coins, items and friends.' }));
    box.classList.add('narrow');
    return box;
  }

  pages.account = (root) => {
    const user = state.user;
    if (!user) {
      root.append(...heading('Account', 'Sign in to play, earn coins and add friends.').filter(Boolean), signInPanel());
      return null;
    }
    root.append(...heading('Account', `Signed in as ${user.name}`).filter(Boolean));
    const r = user.rewards;
    const profile = panel(null,
      el('div', { class: 'profile' }, person(130, 140, myLook()),
        el('div', {}, el('h2', { text: user.name }),
          el('p', { class: 'note', text: `${ROLE_NAMES[user.role]}  ·  Level ${r.level}  ·  ${fmt(user.coins)} coins` }),
          el('p', { class: 'note', text: `Joined ${new Date(user.created).toLocaleDateString()}  ·  ${fmt(user.stats.plays)} rounds played, ${fmt(user.stats.wins)} won` }),
          el('div', { class: 'row' }, button('shirt', 'Cosmetics', 'alt', () => Shop.locker()),
            user.role !== 'player' ? button('shield', 'Admin', 'alt', () => { location.href = '/admin/'; }) : null,
            button('logout', 'Sign out', 'alt', logout)))));

    const code = field('Enter a code', 'text', 'off', { maxLength: 24 });
    const codeForm = el('form', { class: 'row' }, code, el('button', { type: 'submit', class: 'btn', text: 'Redeem' }));
    codeForm.onsubmit = async (event) => {
      event.preventDefault();
      try {
        const reply = took(await api('/api/redeem', { code: code.value }));
        toast(`Claimed ${fmt(reply.reward)} coins.`);
        code.value = '';
        loadHistory();
      } catch (err) { fail(err); }
    };

    const history_ = el('div', { class: 'ledger' }, el('p', { class: 'note', text: 'Loading' }));
    function loadHistory() {
      api('/api/history').then((reply) => {
        const rows = reply.history.slice(0, 50).map((h) => el('div', { class: 'frow' },
          el('div', { class: 'grow' }, el('b', { text: h.why }), el('small', { text: new Date(h.t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) })),
          el('b', { class: h.d > 0 ? 'plus' : 'minus', text: (h.d > 0 ? '+' : '') + fmt(h.d) }),
          el('small', { class: 'bal', text: fmt(h.bal) })));
        history_.replaceChildren(...(rows.length ? rows : [el('p', { class: 'note', text: 'Nothing yet. Claim the daily reward to start.' })]));
      }).catch((err) => history_.replaceChildren(el('p', { class: 'rmsg', text: err.message })));
    }
    loadHistory();

    const current = field('Current password', 'password', 'current-password');
    const next = field('New password', 'password', 'new-password');
    const message = el('p', { class: 'rmsg', role: 'alert' });
    const passwordForm = el('form', {}, current, next, message, el('div', { class: 'row' }, el('button', { type: 'submit', class: 'btn alt', text: 'Change password' })));
    passwordForm.onsubmit = async (event) => {
      event.preventDefault();
      message.textContent = '';
      try {
        await api('/api/password', { current: current.value, next: next.value });
        current.value = next.value = '';
        toast('Password changed. Other devices were signed out.');
      } catch (err) { message.textContent = err.message; }
    };
    root.append(el('div', { class: 'twocol' },
      el('div', {}, profile, panel('Codes', codeForm), panel('Password', passwordForm)),
      el('div', {}, panel('Coin history', history_))));
    return null;
  };

  /* =============================================================== settings */

  function check(label, value, onchange) {
    const input = el('input', { type: 'checkbox', checked: value });
    input.onchange = () => onchange(input.checked);
    return el('label', { class: 'xcheck' }, input, ' ' + label);
  }

  pages.settings = (root) => {
    root.append(...heading('Settings', 'How Excalibur looks and sounds on this device.').filter(Boolean));
    const start = panel('Start screen',
      check('Play the intro when the site opens', !store.get('introOff', false), (on) => { store.set('introOff', !on); toast(on ? 'The intro will play when you open the site' : 'The intro is off'); }),
      el('div', { class: 'row' },
        button(null, 'Show the tour again', 'alt', () => { go('games'); setTimeout(tour, 350); }),
        button(null, 'Play the intro now', 'alt', () => intro(true))));
    const volume = el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(UISound.volume()), 'aria-label': 'Menu volume' });
    volume.oninput = () => UISound.setVolume(+volume.value);
    volume.onchange = () => UISound.play('nav');
    const sound = panel('Sound',
      el('label', { class: 'xcheck' }, 'Menu volume ', volume),
      check('Menu sounds', SFX.menuSounds(), (on) => SFX.setMenuSounds(on)),
      check('Game effects', !SFX.isMuted(), (on) => SFX.setMuted(!on)),
      check('Music in the worlds', !Music.isMuted(), (on) => Music.setMuted(!on)));
    let snow = true;
    try { snow = localStorage.getItem('excalibur.snow') !== 'off'; } catch { /* private mode */ }
    const worlds = panel('Worlds',
      check('Falling snow on the island', snow, (on) => { try { localStorage.setItem('excalibur.snow', on ? 'on' : 'off'); } catch { /* private mode */ } }),
      el('div', { class: 'row' }, button(null, 'Show the controls card next time', 'alt', async () => {
        if (needLogin('Sign in first.')) return;
        try {
          took(await api('/api/seen', { what: 'tutorial', reset: true }));
          toast('It will show the next time you enter a world.');
        } catch (err) { fail(err); }
      })));
    root.append(el('div', { class: 'stack' }, start, sound, worlds));
    return null;
  };

  /* ================================================================== intro */

  function intro(forced) {
    if (!forced && store.get('introOff', false)) { afterIntro(); return; }
    const seen = !forced && store.get('introSeen', false);
    const word = el('div', { class: 'word', 'aria-hidden': 'true' });
    [...'Excalibur'].forEach((letter, i) => {
      const span = el('span', { text: letter });
      span.style.animationDelay = (seen ? 0.1 : 0.35) + i * (seen ? 0.035 : 0.08) + 's';
      word.append(span);
    });
    const node = el('div', { class: 'xintro' + (seen ? ' quick' : ''), role: 'dialog', 'aria-label': 'Excalibur' },
      el('div', { class: 'glow' }),
      el('div', { class: 'stage' }, word, el('div', { class: 'rule' }),
        el('div', { class: 'press' }, el('i'), el('span', { text: matchMedia('(pointer:coarse)').matches ? 'Tap to start' : 'Press any button to start' }))));
    document.body.append(node);
    let open = true;
    const close = (event) => {
      if (!open || (event && event.type === 'keydown' && ['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(event.key))) return;
      open = false;
      if (event) { event.preventDefault(); event.stopPropagation(); }
      window.removeEventListener('keydown', close, true);
      store.set('introSeen', true);
      SFX.unlock();
      setTimeout(() => UISound.play('enter'), 30);
      node.classList.add('out');
      setTimeout(() => { node.remove(); if (!forced) afterIntro(); }, 600);
    };
    node.addEventListener('click', close);
    window.addEventListener('keydown', close, true);
    const pad = () => {
      if (!open) return;
      const gamepad = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(Boolean);
      if (gamepad && gamepad.buttons.some((b) => b.pressed)) close();
      else requestAnimationFrame(pad);
    };
    requestAnimationFrame(pad);
  }
  const tourSeen = () => (state.user ? !!state.user.seen.tour : store.get('tourDone', false));
  function afterIntro() {
    if (!tourSeen() && state.route === 'games') setTimeout(() => { if (state.route === 'games') tour(); }, 300);
  }

  /* =================================================================== tour */

  const STEPS = [
    { sel: '.xrow', title: 'Pick a game', text: 'Move along the row with the arrow keys or a controller, or tap a tile. The background shows where you are about to go.' },
    { sel: '.xplay', title: 'Play', text: 'Press Play or Enter. The Island and the Casino are shared worlds: other people are in there with you.' },
    { sel: '.xtabs', msel: '.xdock', title: 'Find your way around', text: 'Library lists every game. Shop has cosmetics and your own designs. Social has friends and chats. Rewards has the streak, quests and crates.' },
    { sel: '#coinsBtn', title: 'Coins', text: 'You earn them by playing and finishing quests, and spend them on cosmetics, games and the tables.' },
    { sel: '#meBtn', title: 'You', text: 'Your account, your look and the settings. You can replay this tour from Settings.' },
  ];
  let endTour = null;      // set while the tour is open
  function tour() {
    if (state.route !== 'games') go('games');
    document.querySelectorAll('.xtut').forEach((n) => n.remove());
    const hole = el('div', { class: 'hole' });
    const tip = el('div', { class: 'tip', role: 'dialog', 'aria-live': 'polite' });
    const node = el('div', { class: 'xtut' }, hole, tip);
    document.body.append(node);
    let i = 0;
    const end = () => {
      endTour = null;
      node.remove();
      store.set('tourDone', true);
      if (state.user && !state.user.seen.tour) api('/api/seen', { what: 'tour' }).then(took).catch(() => {});
      window.removeEventListener('resize', place);
      window.removeEventListener('keydown', keys, true);
    };
    function place() {
      const step = STEPS[i];
      const target = document.querySelector(window.innerWidth <= 820 && step.msel ? step.msel : step.sel);
      if (!target) return;
      const r = target.getBoundingClientRect();
      Object.assign(hole.style, { left: r.left - 8 + 'px', top: r.top - 8 + 'px', width: r.width + 16 + 'px', height: r.height + 16 + 'px' });
      const w = tip.offsetWidth || 360;
      const h = tip.offsetHeight || 190;
      let top = r.bottom + 18;
      if (top + h > window.innerHeight - 12) top = Math.max(12, r.top - h - 18);
      tip.style.top = top + 'px';
      tip.style.left = Math.min(window.innerWidth - w - 16, Math.max(16, r.left + r.width / 2 - w / 2)) + 'px';
    }
    const next = () => {
      i += 1;
      if (i >= STEPS.length) { end(); toast('Tour finished.'); return; }
      show();
    };
    function show() {
      const step = STEPS[i];
      const skip = el('button', { type: 'button', class: 'skip', text: 'Skip', onclick: end });
      const back = el('button', { type: 'button', class: 'btn alt', text: 'Back', hidden: i === 0, onclick: () => { i -= 1; show(); } });
      const forward = el('button', { type: 'button', class: 'btn gold', text: i === STEPS.length - 1 ? 'Done' : 'Next', onclick: next });
      tip.replaceChildren(el('small', { text: `Step ${i + 1} of ${STEPS.length}` }), el('h3', { text: step.title }), el('p', { text: step.text }),
        el('div', { class: 'acts' }, el('div', { class: 'dots grow' }, STEPS.map((_, k) => el('i', { class: k === i ? 'on' : '' }))), skip, back, forward));
      requestAnimationFrame(place);
      forward.focus({ preventScroll: true });
    }
    const keys = (event) => { if (event.key === 'Escape') { end(); event.stopPropagation(); } };
    window.addEventListener('resize', place);
    window.addEventListener('keydown', keys, true);
    show();
    endTour = end;
  }

  /* ================================================================ routing */

  const TITLES = { games: 'Home', library: 'Library', game: 'Game', shop: 'Shop', social: 'Social', rewards: 'Rewards', settings: 'Settings', account: 'Account' };
  const ALIASES = { store: 'shop', profile: 'account', login: 'account', friends: 'social' };

  function parse() {
    const [first = '', ...rest] = location.hash.replace(/^#\/?/, '').split('/');
    const name = ALIASES[first] || first;
    return [Object.prototype.hasOwnProperty.call(pages, name) ? name : 'games', rest.join('/')];
  }

  function render() {
    // the tour points at the home screen, so leaving it closes the tour
    if (endTour && state.route !== 'games') endTour();
    const scroll = view.scrollTop;
    const same = view.dataset.route === state.route + '/' + state.arg;
    if (cleanup) { cleanup(); cleanup = null; }
    view.replaceChildren();
    view.dataset.route = state.route + '/' + state.arg;
    document.body.classList.toggle('x-home', state.route === 'games');
    document.body.classList.toggle('x-full', state.route === 'game');
    cleanup = pages[state.route](view, state.arg) || null;
    view.scrollTop = same ? scroll : 0;
    if (!same) {
      view.classList.remove('vin');
      void view.offsetWidth;
      view.classList.add('vin');
    }
    const tab = state.route === 'game' ? 'games' : state.route;
    for (const node of document.querySelectorAll('.xtab, .xdock button')) {
      const on = node.dataset.v === tab;
      node.classList.toggle('on', on);
      if (on) node.setAttribute('aria-current', 'page');
      else node.removeAttribute('aria-current');
    }
    document.title = state.route === 'games' ? 'Excalibur' : `${TITLES[state.route]} - Excalibur`;
  }

  function onRoute() {
    const [name, arg] = parse();
    const before = state.route;
    state.route = name;
    state.arg = arg;
    if (name !== 'account') state.notice = '';
    openModals.slice().forEach((close) => close(true));
    document.querySelectorAll('.xmenu, .dmbox').forEach((n) => n.remove());
    document.querySelectorAll('.lockm .lx').forEach((n) => n.click());
    if (before !== name) UISound.play(name === 'games' ? 'back' : 'enter');
    render();
    if (name === 'games' || name === 'library') {
      api('/api/catalog').then((catalog) => { state.catalog = catalog; }).catch(() => {});
    }
  }
  function go(next) {
    if (location.hash === '#/' + next) onRoute();
    else location.hash = '#/' + next;
  }

  async function start() {
    frame();
    LiveUI.init({ send: (m) => state.socket && state.socket.send(m) });
    window.addEventListener('hashchange', onRoute);
    window.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || document.querySelector('.xtut, .xintro')) return;
      if (openModals.length) openModals[openModals.length - 1]();
      else if (document.querySelector('.lockm')) document.querySelector('.lockm .lx').click();
      else if (state.route === 'game' || state.route === 'settings' || state.route === 'account') history.back();
    });
    Wear.onDefs(() => { drawMe(); });
    try {
      setUser((await api('/api/me')).user);
      state.catalog = await api('/api/catalog');
    } catch (err) {
      view.replaceChildren(el('p', { class: 'sub', text: err.message }));
      return;
    }
    connect();
    [state.route, state.arg] = parse();
    render();
    badges();
    if (state.user) Social.load();
    intro(false);
    // keep "playing now" numbers and rewards current
    setInterval(() => {
      if (document.hidden) return;
      api('/api/catalog').then((catalog) => { state.catalog = catalog; }).catch(() => {});
    }, 20000);
    window.addEventListener('pageshow', (event) => { if (event.persisted) refresh(); });
  }

  return {
    state, pages, store, fmt, icon, button, heading, panel, toast, fail, modal, ask, person, myLook,
    setUser, took, refresh, render, go, needLogin, onMessage, badge, badges, claimDaily, start, field, ROLE_NAMES,
  };
})();
