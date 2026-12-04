/*
 * The site pages: games, library, store, profile, settings and log in.
 * It only shows what the server says. Coins are never worked out here.
 */
(() => {
  'use strict';

  const { el, api, picture } = Net;
  const view = document.getElementById('view');
  const accountBox = document.getElementById('account');
  const ROUTES = ['games', 'library', 'store', 'profile', 'settings', 'login'];
  const PRIVATE = ['library', 'profile', 'settings'];

  let user = null;
  let catalog = { games: [], categories: [], shop: {}, counts: {} };
  let socket = null;
  let route = 'games';
  let category = 'all';
  let search = '';
  let after = 'games';           // where to go once logged in
  let loginMode = 'register';
  let loginNotice = '';
  let modal = null;
  let balance = null;

  const fmt = (n) => Number(n).toLocaleString('en-US');
  const owns = (game) => !game.price || (!!user && user.owned.game.includes(game.id));

  /* ================================================================ sounds */

  let lastHover = null;
  const clickable = 'a, button, .game';
  document.addEventListener('pointerover', (event) => {
    const target = event.target.closest(clickable);
    if (target && target !== lastHover && !target.disabled) SFX.play('hover');
    lastHover = target;
  });
  document.addEventListener('click', (event) => {
    const target = event.target.closest(clickable);
    if (target && !target.dataset.quiet) SFX.play(target.dataset.back ? 'back' : 'select');
  }, { capture: true });
  for (const type of ['pointerdown', 'keydown']) {
    window.addEventListener(type, () => { SFX.unlock(); Music.start(); }, { capture: true });
  }

  /* ================================================================ header */

  const avatarPicture = (size) => picture(size, size, (c) => {
    c.save();
    c.translate(size / 2, size * 0.98);
    c.scale(size / 56, size / 56);
    Art.character(c, 0, 0, { color: user.color, hat: user.hat, t: 1 });
    c.restore();
  });

  function drawAccount() {
    if (!user) {
      balance = null;
      accountBox.replaceChildren(el('a', { class: 'btn', href: '#/login', text: 'Log in' }));
      return;
    }
    balance = el('span', { text: fmt(user.coins) });
    const menu = el('div', { class: 'menu', hidden: true },
      el('strong', { text: user.name }),
      el('a', { href: '#/profile', text: 'Profile' }),
      el('a', { href: '#/settings', text: 'Settings' }),
      user.role !== 'player' ? el('a', { href: '/admin/', text: 'Staff panel' }) : null,
      el('button', { type: 'button', text: 'Log out', onclick: logout }));
    const avatar = el('button', { type: 'button', class: 'avatar', 'aria-label': 'Your menu', 'aria-expanded': 'false' }, avatarPicture(40));
    avatar.onclick = (event) => {
      event.stopPropagation();
      menu.hidden = !menu.hidden;
      avatar.setAttribute('aria-expanded', String(!menu.hidden));
    };
    menu.onclick = () => { menu.hidden = true; };
    accountBox.replaceChildren(el('a', { class: 'balance', href: '#/profile', title: 'Your coins' }, Net.coin(24), balance), avatar, menu);
  }
  document.addEventListener('click', () => {
    const menu = accountBox.querySelector('.menu');
    if (menu) menu.hidden = true;
  });

  function setUser(next) {
    user = next;
    drawAccount();
  }

  async function logout() {
    try {
      await api('/api/logout', {});
    } catch (err) {
      showMessage('Could not log out', err.message);
      return;
    }
    leave('');
  }

  function leave(notice) {
    if (socket) socket.close();
    socket = null;
    loginNotice = notice;
    loginMode = 'login';
    setUser(null);
    go('login');
  }

  /* =============================================================== modals */

  function closeModal() {
    if (!modal) return;
    modal.remove();
    modal = null;
  }

  function openModal(...content) {
    closeModal();
    const box = el('div', { role: 'dialog', 'aria-modal': 'true' }, content);
    modal = el('div', { class: 'modal' }, box);
    modal.addEventListener('pointerdown', (event) => { if (event.target === modal) { closeModal(); SFX.play('back'); } });
    document.body.append(modal);
    const first = box.querySelector('button:not(:disabled), a');
    if (first) first.focus();
  }

  const closer = (text = 'Close') => el('button', { type: 'button', class: 'btn ghost', 'data-back': '1', text, onclick: closeModal });

  function showMessage(title, text) {
    openModal(el('div', { class: 'inside' }, el('h2', { text: title }), el('p', { text }), el('div', { class: 'row' }, closer('OK'))));
  }

  /* ================================================================ cards */

  const coverArt = (game) => {
    const canvas = el('canvas', { width: 640, height: 360, 'aria-hidden': 'true' });
    Art.cover(canvas.getContext('2d'), 640, 360, game.id, game.color);
    return canvas;
  };

  const countText = (game) => {
    const n = catalog.counts[game.id] || 0;
    return `${n} playing`;
  };

  function start(game) {
    if (!user) {
      after = route;
      loginNotice = 'Log in or sign up to play.';
      go('login');
    } else if (game.href && owns(game)) {
      location.href = game.href;
    } else {
      detail(game);
    }
  }

  function detail(game) {
    const note = el('p', { class: 'note', role: 'status' });
    const owned = owns(game);
    const buyButton = !owned ? el('button', {
      type: 'button', class: 'btn', onclick: () => buy(game, buyButton, note),
    }, user && user.coins < game.price ? `You need ${fmt(game.price - user.coins)} more coins` : `Buy for ${fmt(game.price)}`) : null;
    if (buyButton && (!user || user.coins < game.price)) buyButton.disabled = true;
    openModal(
      Object.assign(coverArt(game), { className: 'cover' }),
      el('div', { class: 'inside' },
        el('h2', { text: game.name }),
        el('p', { text: game.blurb }),
        !game.href ? el('p', { text: 'This game is still being built. Coming soon.' }) : null,
        !game.href && owned && game.price ? el('p', { text: 'It is in your library, ready for when it opens.' }) : null,
        !owned ? el('p', {}, 'Price: ', el('span', { class: 'price' }, Net.coin(18), fmt(game.price))) : null,
        note,
        el('div', { class: 'row' }, closer(), buyButton)));
  }

  async function buy(game, button, note) {
    button.disabled = true;
    try {
      const reply = await api('/api/buy', { kind: 'game', id: game.id });
      setUser(reply.user);
      SFX.play('spend');
      closeModal();
      render();
      showMessage(`${game.name} is yours`, 'You can find it in your Library.');
    } catch (err) {
      SFX.play('error');
      button.disabled = false;
      if (note) { note.textContent = err.message; note.className = 'note bad'; } else showMessage('Not bought', err.message);
    }
  }

  function card(game, kind) {
    const owned = owns(game);
    const meta = el('div', { class: 'meta' });
    if (kind === 'store') {
      const price = el('span', { class: 'price' }, Net.coin(20), fmt(game.price));
      const action = user && owned
        ? el('span', { class: 'tag gold', text: 'Owned' })
        : el('button', { type: 'button', class: 'btn', text: 'Buy', onclick: (event) => { event.stopPropagation(); if (user) detail(game); else start(game); } });
      meta.append(price, action);
    } else {
      const n = catalog.counts[game.id] || 0;
      const players = el('span', {}, el('span', { class: 'dot' + (n ? ' on' : '') }), el('span', { class: 'players', text: countText(game) }));
      players.dataset.game = game.id;
      const tag = !owned ? el('span', { class: 'price' }, Net.coin(16), fmt(game.price))
        : game.href ? el('span', { class: 'tag gold', text: 'Play' }) : el('span', { class: 'tag', text: 'Coming soon' });
      meta.append(players, tag);
    }
    const open = el('button', { type: 'button', class: 'card-open', text: game.name, 'data-quiet': '1' });
    const node = el('article', { class: 'game' },
      coverArt(game),
      el('div', { class: 'body' }, el('h3', {}, open), el('p', { text: game.blurb }), meta));
    node.onclick = () => {
      for (const other of view.querySelectorAll('.game.selected')) other.classList.remove('selected');
      node.classList.add('selected');
      if (kind === 'store' && user && !owned) detail(game);
      else start(game);
    };
    return node;
  }

  // Keep the "playing" numbers fresh without redrawing the cards.
  async function refreshCounts() {
    try {
      const next = await api('/api/catalog');
      catalog.counts = next.counts;
    } catch {
      return;
    }
    for (const node of view.querySelectorAll('[data-game]')) {
      const n = catalog.counts[node.dataset.game] || 0;
      node.querySelector('.players').textContent = `${n} playing`;
      node.querySelector('.dot').classList.toggle('on', n > 0);
    }
  }

  /* ================================================================ pages */

  function dailyStrip() {
    if (!user || !user.daily.ready) return null;
    const note = el('p', { text: `Your daily reward is ready: ${fmt(user.daily.reward)} coins.` });
    const button = el('button', { type: 'button', class: 'btn', text: 'Claim' });
    const strip = el('div', { class: 'panel strip' }, el('div', { class: 'row' }, Net.coin(28), note), button);
    button.onclick = async () => {
      button.disabled = true;
      try {
        const reply = await api('/api/daily', {});
        setUser(reply.user);
        SFX.play('bigwin');
        note.textContent = `You got ${fmt(reply.reward)} coins. Day ${reply.streak} of your streak.`;
        button.remove();
      } catch (err) {
        note.textContent = err.message;
      }
    };
    return strip;
  }

  function gamesPage() {
    const grid = el('div', { class: 'grid' });
    const fill = () => {
      const words = search.trim().toLowerCase();
      const list = catalog.games.filter((g) => (category === 'all' || g.category === category)
        && (!words || `${g.name} ${g.blurb}`.toLowerCase().includes(words)));
      grid.replaceChildren(...(list.length ? list.map((g) => card(g, 'games')) : [el('p', { class: 'empty', text: 'No games match that.' })]));
    };
    const chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Categories' }, catalog.categories.map((c) => {
      const chip = el('button', { type: 'button', class: 'chip', text: c.name, 'aria-pressed': String(category === c.id) });
      chip.onclick = () => {
        category = c.id;
        for (const other of chips.children) other.setAttribute('aria-pressed', String(other === chip));
        fill();
      };
      return chip;
    }));
    const box = el('input', { type: 'search', class: 'search', placeholder: 'Search games', value: search, 'aria-label': 'Search games' });
    box.addEventListener('input', () => { search = box.value; fill(); });
    fill();
    return [dailyStrip(), el('div', { class: 'filters' }, chips, box), grid];
  }

  function libraryPage() {
    const mine = catalog.games.filter(owns);
    return [
      el('h1', { text: 'Your library' }),
      el('p', { class: 'sub', text: `${mine.length} games. Free games are always yours.` }),
      el('div', { class: 'grid' }, mine.map((g) => card(g, 'library'))),
    ];
  }

  function redeemPanel() {
    const note = el('p', { class: 'note', role: 'status' });
    const input = el('input', { maxLength: 24, placeholder: 'Enter a code', autocomplete: 'off', 'aria-label': 'Redeem code' });
    const form = el('form', { class: 'row' }, input, el('button', { type: 'submit', class: 'btn', text: 'Redeem' }));
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!input.value.trim()) return;
      try {
        const reply = await api('/api/redeem', { code: input.value.trim() });
        setUser(reply.user);
        input.value = '';
        note.textContent = `You got ${fmt(reply.reward)} coins.`;
        note.className = 'note good';
        SFX.play('bigwin');
      } catch (err) {
        note.textContent = err.message;
        note.className = 'note bad';
        SFX.play('error');
      }
    });
    return el('section', { class: 'panel', style: 'margin-top: 28px' }, el('h2', { text: 'Redeem a code' }), form, note);
  }

  function storePage() {
    const forSale = catalog.games.filter((g) => g.price);
    return [
      el('h1', { text: 'Store' }),
      el('p', { class: 'sub', text: 'Games that cost coins. Colors, hats and trails are sold by Mara in the hub.' }),
      el('div', { class: 'grid' }, forSale.map((g) => card(g, 'store'))),
      user ? redeemPanel() : null,
    ];
  }

  function lookPicker() {
    const note = el('p', { class: 'note bad', role: 'status' });
    const section = el('section', { class: 'panel' });
    const wear = async (kind, id) => {
      try {
        setUser((await api('/api/equip', { [kind]: id })).user);
        draw();
        const hello = view.querySelector('.hello canvas');
        if (hello) hello.replaceWith(bigAvatar());
      } catch (err) {
        note.textContent = err.message;
      }
    };
    function draw() {
      const row = (kind, title) => [
        el('div', { text: title }),
        el('div', { class: 'looks' }, user.owned[kind].map((id) => el('button', {
          type: 'button', class: 'look', title: id, 'aria-label': `${title}: ${id}`, 'aria-pressed': String(user[kind] === id), onclick: () => wear(kind, id),
        }, picture(54, 58, (c) => {
          if (kind === 'color') Art.character(c, 27, 54, { color: id, t: 1 });
          else if (kind === 'hat') {
            c.translate(27, 56);
            c.scale(0.82, 0.82);
            Art.character(c, 0, 0, { color: user.color, hat: id, t: 1 });
          } else if (id === 'none') {
            Art.label(c, 'None', 27, 30, { size: 13 });
          } else {
            for (let i = 2; i >= 0; i--) Art.trailPiece(c, id, 13 + i * 14, 40, 0.1 + (2 - i) * 0.18, 3 + i * 7, user.color);
          }
        })))),
      ];
      section.replaceChildren(el('h2', { text: 'Your look' }), ...row('color', 'Color'), ...row('hat', 'Hat'), ...row('trail', 'Trail'),
        el('p', { class: 'sub', text: 'Mara in the hub sells more.' }), note);
    }
    draw();
    return section;
  }

  const bigAvatar = () => picture(130, 140, (c) => {
    c.translate(65, 130);
    c.scale(2, 2);
    Art.character(c, 0, 0, { color: user.color, hat: user.hat, t: 1 });
  });

  function profilePage() {
    const history = el('div', { class: 'scroll' }, el('p', { class: 'sub', text: 'Loading' }));
    api('/api/history').then((reply) => {
      if (!reply.history.length) {
        history.replaceChildren(el('p', { class: 'sub', text: 'No coin changes yet. Claim your daily reward to begin.' }));
        return;
      }
      history.replaceChildren(el('table', {},
        el('thead', {}, el('tr', {}, el('th', { text: 'When' }), el('th', { text: 'What' }), el('th', { class: 'num', text: 'Coins' }), el('th', { class: 'num', text: 'Balance' }))),
        el('tbody', {}, reply.history.map((h) => el('tr', {},
          el('td', { text: new Date(h.t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) }),
          el('td', { text: h.why }),
          el('td', { class: 'num ' + (h.d > 0 ? 'plus' : 'minus'), text: (h.d > 0 ? '+' : '') + fmt(h.d) }),
          el('td', { class: 'num', text: fmt(h.bal) }))))));
    }).catch((err) => history.replaceChildren(el('p', { class: 'note bad', text: err.message })));

    const daily = user.daily;
    const wait = Math.max(0, daily.nextAt - Date.now());
    return [
      dailyStrip(),
      el('section', { class: 'panel hello' },
        bigAvatar(),
        el('div', {},
          el('h1', {}, user.name, user.role !== 'player' ? el('span', { class: 'badge', text: user.role }) : null),
          el('p', { class: 'sub', text: `Member since ${new Date(user.created).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}` }),
          el('div', { class: 'stats' },
            el('div', {}, el('b', { text: fmt(user.coins) }), el('span', { text: 'coins' })),
            el('div', {}, el('b', { text: fmt(user.stats.plays) }), el('span', { text: 'rounds played' })),
            el('div', {}, el('b', { text: fmt(user.stats.wins) }), el('span', { text: 'rounds won' })),
            el('div', {}, el('b', { text: String(daily.streak) }), el('span', { text: 'day streak' }))),
          daily.ready ? null : el('p', { class: 'note', text: `Next daily reward in about ${Math.floor(wait / 3600000)}h ${Math.floor(wait / 60000) % 60}m.` }))),
      lookPicker(),
      el('section', { class: 'panel' }, el('h2', { text: 'Coin history' }), history),
    ];
  }

  function settingsPage() {
    const toggle = (title, detailText, get, set) => {
      const button = el('button', { type: 'button', class: 'toggle', role: 'switch', 'aria-checked': String(get()), 'aria-label': title });
      button.onclick = () => {
        set(!get());
        button.setAttribute('aria-checked', String(get()));
      };
      return el('div', { class: 'setting' }, el('div', {}, title, el('small', { text: detailText })), button);
    };
    const snow = () => { try { return localStorage.getItem('excalibur.snow') !== 'off'; } catch { return true; } };

    const note = el('p', { class: 'note', role: 'status' });
    const current = el('input', { type: 'password', autocomplete: 'current-password', required: true });
    const next = el('input', { type: 'password', autocomplete: 'new-password', required: true, minLength: 6, maxLength: 100 });
    const form = el('form', {},
      el('label', {}, 'Current password', current),
      el('label', {}, 'New password (6 characters or more)', next),
      el('button', { type: 'submit', class: 'btn', text: 'Change password' }), note);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        await api('/api/password', { current: current.value, next: next.value });
        form.reset();
        note.textContent = 'Password changed. Other devices were logged out.';
        note.className = 'note good';
      } catch (err) {
        note.textContent = err.message;
        note.className = 'note bad';
        SFX.play('error');
      }
    });

    return el('div', { class: 'narrow', style: 'max-width: 560px' },
      el('h1', { text: 'Settings' }),
      el('p', { class: 'sub', text: 'Sound and picture choices are remembered on this device.' }),
      el('section', { class: 'panel' },
        toggle('Sound effects', 'Clicks, coins and footsteps', () => !SFX.isMuted(), (on) => SFX.setMuted(!on)),
        toggle('Menu sounds', 'Soft sounds on hover, select and back', () => SFX.menuSounds(), (on) => SFX.setMenuSounds(on)),
        toggle('Music', 'A different tune in each place', () => !Music.isMuted(), (on) => Music.setMuted(!on)),
        toggle('Snow in the hub', 'Gentle falling snowflakes', snow, (on) => { try { localStorage.setItem('excalibur.snow', on ? 'on' : 'off'); } catch { /* private mode */ } })),
      el('section', { class: 'panel' }, el('h2', { text: 'Password' }), form),
      el('section', { class: 'panel' }, el('h2', { text: 'Account' }), el('button', { type: 'button', class: 'btn ghost', text: 'Log out', onclick: logout })));
  }

  function loginPage() {
    const register = loginMode === 'register';
    const note = el('p', { class: 'note bad', role: 'alert', text: loginNotice });
    const name = el('input', { name: 'username', required: true, minLength: 3, maxLength: 16, autocomplete: 'username', spellcheck: false, autocapitalize: 'off' });
    const password = el('input', { name: 'password', type: 'password', required: true, minLength: 6, maxLength: 100, autocomplete: register ? 'new-password' : 'current-password' });
    const submit = el('button', { type: 'submit', class: 'btn wide', 'data-quiet': '1', text: register ? 'Create account' : 'Log in' });
    const form = el('form', {}, el('label', {}, 'Username', name), el('label', {}, 'Password', password), submit, note);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      submit.disabled = true;
      note.textContent = '';
      try {
        const reply = await api(register ? '/api/register' : '/api/login', { name: name.value.trim(), password: password.value });
        SFX.play('win');
        loginNotice = '';
        setUser(reply.user);
        connect();
        const target = after;
        after = 'games';
        go(target === 'login' ? 'games' : target);
      } catch (err) {
        note.textContent = err.message;
        SFX.play('error');
        submit.disabled = false;
      }
    });
    const mode = (id, text) => el('button', {
      type: 'button', class: 'chip', text, 'aria-pressed': String(loginMode === id),
      onclick: () => { loginMode = id; loginNotice = ''; render(); },
    });
    return el('div', { class: 'narrow' },
      el('section', { class: 'panel' },
        el('h1', { text: register ? 'Join Excalibur' : 'Welcome back' }),
        el('p', { class: 'sub', text: 'A friendly little island, a casino and games to come.' }),
        el('div', { class: 'switch' }, mode('register', 'Sign up'), mode('login', 'Log in')),
        form,
        el('p', { class: 'sub', text: 'Names use letters, numbers and underscores.' })));
  }

  /* =============================================================== routing */

  const PAGES = { games: gamesPage, library: libraryPage, store: storePage, profile: profilePage, settings: settingsPage, login: loginPage };
  const TITLES = { games: 'Games', library: 'Library', store: 'Store', profile: 'Profile', settings: 'Settings', login: 'Log in' };

  function render() {
    view.replaceChildren(...[PAGES[route]()].flat().filter(Boolean));
    document.title = `${TITLES[route]} - Excalibur`;
    for (const tab of document.querySelectorAll('[data-tab]')) {
      if (tab.dataset.tab === route) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    }
  }

  function onRoute() {
    let next = location.hash.replace(/^#\/?/, '');
    if (!ROUTES.includes(next)) next = 'games';
    if (!user && PRIVATE.includes(next)) {
      after = next;
      location.replace('#/login');
      return;
    }
    if (user && next === 'login') {
      location.replace('#/games');
      return;
    }
    if (route === 'login' && next !== 'login') loginNotice = '';
    route = next;
    closeModal();
    render();
    window.scrollTo(0, 0);
    if (route === 'games' || route === 'library') refreshCounts();
  }

  function go(next) {
    if (location.hash === '#/' + next) onRoute();
    else location.hash = '#/' + next;
  }

  window.addEventListener('hashchange', onRoute);
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (modal) { closeModal(); SFX.play('back'); }
      else if (route === 'profile' || route === 'settings') { SFX.play('back'); history.back(); }
      return;
    }
    // arrow keys move between game cards, like a console menu
    if (!/^Arrow/.test(event.key) || modal || /INPUT|SELECT|TEXTAREA/.test(event.target.tagName)) return;
    const cards = [...view.querySelectorAll('.game')];
    const at = cards.findIndex((c) => c.contains(document.activeElement));
    if (at < 0) return;
    const columns = cards.filter((c) => c.offsetTop === cards[0].offsetTop).length;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
    const target = cards[at + step];
    if (!target) return;
    event.preventDefault();
    target.querySelector('.card-open').focus();
    SFX.play('hover');
  });

  /* ================================================================= live */

  // Announcements, polls, events and coin changes arrive while you browse.
  function connect() {
    if (socket) socket.close();
    LiveUI.init({ send: (m) => socket && socket.send(m) });
    socket = Net.connect({
      place: 'site',
      message(m) {
        if (LiveUI.handle(m)) return;
        if (!user) return;
        if (m.t === 'coins') {
          user.coins = m.coins;
          if (balance) balance.textContent = fmt(m.coins);
        } else if (m.t === 'role') {
          user.role = m.role;
          drawAccount();
        } else if (m.t === 'notice') {
          showMessage('Notice', m.text);
        }
      },
      gone(code, reason) {
        socket = null;
        if (code === 4005) leave(reason || 'This account is banned.');
        else if (code === 4003) leave('You were logged out.');
        else if (code === 4004) showMessage('Removed', reason || 'A staff member removed you.');
      },
    });
  }

  /* ================================================================= start */

  // Coming back with the browser's back button: coins may have changed.
  window.addEventListener('pageshow', async (event) => {
    if (!event.persisted) return;
    try { setUser((await api('/api/me')).user); } catch { return; }
    if (user) connect();
    onRoute();
  });

  (async () => {
    Music.play('home');
    try {
      const [list, session] = await Promise.all([api('/api/catalog'), api('/api/me')]);
      catalog = list;
      setUser(session.user);
    } catch (err) {
      view.replaceChildren(el('p', { class: 'empty', text: err.message }));
      return;
    }
    if (user) connect();
    onRoute();
    setInterval(() => {
      if (!document.hidden && (route === 'games' || route === 'library')) refreshCounts();
    }, 10000);
  })();
})();
