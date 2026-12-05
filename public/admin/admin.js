/*
 * The staff panel. Hiding a button here is only for tidiness: the server checks
 * every single action against your role. Names, reasons and chat are always
 * added to the page as plain text.
 */
(() => {
  'use strict';

  const { el, api } = Net;
  const view = document.getElementById('view');
  const flashBox = document.getElementById('flash');
  const tabBar = document.getElementById('tabs');

  let me = null;               // {name, role, allowed[]}
  let tab = '';
  let timer = null;
  let selected = '';           // the player being looked at
  // Inside the Owner Vault the panel is shown in a frame over the game.
  const embedded = new URLSearchParams(location.search).has('embed') && window.parent !== window;

  const can = (action) => me.allowed.includes(action);
  const call = (action, body = {}) => api('/api/admin/' + action, body);
  const fmt = (n) => Number(n).toLocaleString('en-US');
  const when = (t) => (t ? new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never');

  let flashTimer = null;
  function flash(text, mood = 'good') {
    flashBox.textContent = text;
    flashBox.className = 'note ' + mood;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { flashBox.textContent = ''; }, 5000);
  }
  const oops = (err) => flash(err.message, 'bad');

  // Runs an action, then says what happened.
  async function act(action, body, done, after) {
    try {
      const reply = await call(action, body);
      if (done) flash(typeof done === 'function' ? done(reply) : done);
      if (after) after(reply);
      return reply;
    } catch (err) {
      oops(err);
      return null;
    }
  }

  const button = (text, onclick, extra = '') => el('button', { type: 'button', class: 'btn ' + extra, text, onclick });

  // Asks for a second click before doing something drastic.
  function careful(text, run, extra = 'danger') {
    const node = button(text, () => {
      if (node.dataset.armed) {
        delete node.dataset.armed;
        node.textContent = text;
        run();
        return;
      }
      node.dataset.armed = '1';
      node.textContent = 'Click again to confirm';
      setTimeout(() => { delete node.dataset.armed; node.textContent = text; }, 3500);
    }, extra);
    return node;
  }

  const field = (label, input, extra = '') => el('label', { class: 'field ' + extra }, label, input);
  const input = (props) => el('input', { autocomplete: 'off', ...props });
  const choose = (options, value) => {
    const node = el('select', {}, options.map(([v, text]) => el('option', { value: v, text })));
    if (value !== undefined) node.value = value;
    return node;
  };
  const panel = (title, ...content) => el('section', { class: 'panel' }, title ? el('h2', { text: title }) : null, ...content);
  const block = (title, ...content) => el('div', { class: 'block' }, el('h3', { text: title }), ...content);
  function table(heads, rows, empty) {
    if (!rows.length) return el('p', { class: 'sub', text: empty });
    return el('div', { class: 'table-wrap' }, el('table', {},
      el('thead', {}, el('tr', {}, heads.map((h) => el('th', { text: h })))),
      el('tbody', {}, rows.map((cells) => el('tr', {}, cells.map((c) => el('td', {}, c)))))));
  }

  // Refresh a part of the page now and then, while its tab is open.
  function every(ms, run) {
    run().catch(oops);
    timer = setInterval(() => { if (!document.hidden) run().catch(() => {}); }, ms);
  }
  // Only rebuild when something changed, so buttons do not move under the mouse.
  function whenChanged(node, build) {
    let last = '';
    return (data) => {
      const text = JSON.stringify(data);
      if (text === last) return;
      last = text;
      node.replaceChildren(...[build(data)].flat().filter(Boolean));
    };
  }

  /* ================================================================ players */

  function players() {
    const search = input({ type: 'search', placeholder: 'Search by name', 'aria-label': 'Search players' });
    const total = el('p', { class: 'note' });
    const list = el('div', { class: 'people' });
    const detail = el('div', {}, panel('', el('p', { class: 'sub', text: 'Pick a player to see their account.' })));
    let ticket = 0;

    async function find() {
      const mine = ++ticket;
      const reply = await call('players', { query: search.value });
      if (mine !== ticket) return;
      total.textContent = `${fmt(reply.total)} account${reply.total === 1 ? '' : 's'}`;
      list.replaceChildren(...reply.players.map((p) => el('button', {
        type: 'button', class: 'person', 'aria-pressed': String(p.name === selected),
        onclick: (event) => {
          selected = p.name;
          for (const other of list.children) other.setAttribute('aria-pressed', String(other === event.currentTarget));
          show().catch(oops);
        },
      },
      el('span', {}, el('span', { class: 'dot' + (p.online ? ' on' : '') }), p.name, ' ',
        el('small', { text: [p.role !== 'player' ? p.role : '', p.banned ? 'banned' : ''].filter(Boolean).join(', ') })),
      el('small', { text: fmt(p.coins) }))));
    }

    async function show() {
      const { player: p, history } = await call('player', { name: selected });
      const self = p.name === me.name;
      const rank = { player: 0, mod: 1, admin: 2, coowner: 3, owner: 4 };
      const below = me.role === 'owner' || rank[p.role] < rank[me.role];
      const isBoss = rank[me.role] >= rank.coowner;
      const again = (reply) => {
        show().catch(oops);
        find().catch(oops);
        return reply;
      };
      const on = (action, body, done) => act(action, { name: p.name, ...body }, done, again);

      const blocks = [];
      if (can('coins') && (self || below)) {
        const amount = input({ type: 'number', min: 1, step: 1, class: 'short', value: 100 });
        const send = (sign) => on('coins', { amount: sign * Math.floor(Number(amount.value)) }, sign > 0 ? 'Coins given.' : 'Coins taken.');
        blocks.push(block('Coins', el('div', { class: 'row end' }, field('Amount', amount), button('Give', () => send(1)), button('Take', () => send(-1), 'ghost'))));
      }
      if (can('role') && !self && below && p.role !== 'owner') {
        const role = choose([['player', 'Player'], ['mod', 'Mod'], ['admin', 'Admin'], ...(me.role === 'owner' ? [['coowner', 'Co-owner']] : [])], p.role);
        blocks.push(block('Role', el('div', { class: 'row' }, role, button('Set role', () => on('role', { role: role.value }, 'Role changed.')))));
      }
      if (below && !self) {
        const length = choose([['5', '5 minutes'], ['15', '15 minutes'], ['60', '1 hour'], ['1440', '1 day'], ['10080', '1 week']], '15');
        blocks.push(block('Chat and presence', el('div', { class: 'row' },
          can('mute') ? length : null,
          can('mute') ? button('Mute', () => on('mute', { minutes: Number(length.value) }, 'Muted.'), 'ghost') : null,
          can('unmute') && p.muted ? button('Unmute', () => on('unmute', {}, 'Unmuted.'), 'ghost') : null,
          can('freeze') ? button(p.frozen ? 'Unfreeze' : 'Freeze', () => on('freeze', { on: !p.frozen }, p.frozen ? 'Unfrozen.' : 'Frozen.'), 'ghost') : null,
          can('kick') ? button('Kick', () => on('kick', {}, 'Kicked.'), 'danger') : null)));
        if (can('ban') && p.role !== 'owner') {
          const reason = input({ maxLength: 200, placeholder: 'Why?' });
          const howLong = choose([['60', '1 hour'], ['1440', '1 day'], ['10080', '1 week'], ['43200', '30 days'], ['forever', 'Forever']], '1440');
          blocks.push(block('Ban', el('div', { class: 'row end' },
            field('Reason (the player sees this)', reason, 'grow'), field('Length', howLong),
            careful('Ban', () => on('ban', howLong.value === 'forever' ? { forever: true, reason: reason.value } : { minutes: Number(howLong.value), reason: reason.value }, 'Banned.')),
            p.ban ? button('Unban', () => on('unban', {}, 'Unbanned.'), 'ghost') : null)));
        }
      }

      if (can('inventory')) {
        const shelf = el('div');
        blocks.push(block('Inventory', el('div', { class: 'row' }, button('View inventory', async () => {
          try {
            const inv = await call('inventory', { name: p.name });
            const wearing = Object.entries(inv.wearing).filter(([, v]) => v && v !== 'none')
              .map(([slot, v]) => `${(Items.SLOTS[slot] || slot).toLowerCase()}: ${(Items.get(slot, v) || { name: 'community design' }).name}`);
            shelf.replaceChildren(
              el('p', { class: 'sub', text: `${inv.items.length} item(s) bought, ${inv.crates || 0} crate(s), ${fmt(inv.xp || 0)} XP${inv.games && inv.games.length ? ', games: ' + inv.games.join(', ') : ''}` }),
              el('p', { class: 'note', text: 'Wearing ' + (wearing.join(', ') || 'nothing extra') }),
              el('div', { class: 'words' }, inv.items.map((i) => el('span', { class: 'word', text: `${i.name} (${(Items.SLOTS[i.slot] || i.slot).toLowerCase()})` }))));
          } catch (err) { oops(err); }
        }, 'ghost')), shelf));
      }

      detail.replaceChildren(
        panel('',
          el('h1', {}, p.name, el('span', { class: 'badge', text: p.role })),
          el('div', { class: 'facts' },
            el('span', {}, 'Coins ', el('b', { text: fmt(p.coins) })),
            el('span', {}, 'Joined ', el('b', { text: when(p.created) })),
            el('span', {}, 'Last seen ', el('b', { text: p.online ? 'online now' : when(p.lastSeen) })),
            p.muted ? el('span', {}, 'Muted until ', el('b', { text: when(p.muted) })) : null,
            p.frozen ? el('span', {}, el('b', { text: 'Frozen' })) : null,
            p.ban ? el('span', {}, 'Banned ', el('b', { text: p.ban.until ? 'until ' + when(p.ban.until) : 'forever' }), ` by ${p.ban.by}: ${p.ban.reason}`) : null),
          blocks),
        panel('Coin history', el('div', { class: 'scroll' }, table(['When', 'What', 'By', 'Change', 'Balance'],
          history.map((h) => [when(h.t), h.why, h.by || '', el('span', { class: h.d > 0 ? 'plus' : 'minus', text: (h.d > 0 ? '+' : '') + fmt(h.d) }), fmt(h.bal)]),
          'No coin changes yet.'))));
    }

    let wait = null;
    search.addEventListener('input', () => {
      clearTimeout(wait);
      wait = setTimeout(() => find().catch(oops), 250);
    });
    find().catch(oops);
    if (selected) show().catch(oops);

    let everyone = null;
    if (can('coinsAll')) {
      const amount = input({ type: 'number', min: 1, step: 1, class: 'short', value: 100 });
      everyone = panel('Everyone online', el('div', { class: 'row end' }, field('Coins each', amount),
        careful('Give to all', () => act('coinsAll', { amount: Math.floor(Number(amount.value)) }, (r) => `Gave coins to ${r.count} player(s).`, () => {
          find().catch(oops);
          if (selected) show().catch(oops);
        }), '')));
    }
    return el('div', { class: 'split' }, el('div', {}, panel('Players', search, total, list), everyone), detail);
  }

  /* =================================================================== live */

  function liveTab() {
    const body = el('div');
    const where = (p) => (p.place === 'hub' ? 'Hub' : p.place === 'casino' ? 'Casino' : p.place === 'admin' ? 'Staff panel' : 'Site pages') + (p.game ? `, playing ${p.game}` : '');
    const draw = whenChanged(body, ({ people }) => table(['Player', 'Role', 'Where', 'Actions'], people.map((p) => {
      const self = p.name === me.name;
      const actions = el('div', { class: 'row' });
      if (!self && can('freeze')) {
        actions.append(button(p.frozen ? 'Unfreeze' : 'Freeze', () => act('freeze', { name: p.name, on: !p.frozen }, p.frozen ? 'Unfrozen.' : 'Frozen.', refresh), 'ghost small'));
      }
      if (!self && (p.place === 'hub' || p.place === 'casino')) {
        actions.append(embedded
          ? button('Teleport to', () => window.parent.postMessage({ vault: 'goto', name: p.name }, location.origin), 'ghost small')
          : el('a', { class: 'btn ghost small', text: 'Teleport to', target: '_blank', rel: 'noopener', href: `/${p.place}/?goto=${encodeURIComponent(p.name)}` }));
      }
      if (!self && can('kick')) actions.append(button('Kick', () => act('kick', { name: p.name }, 'Kicked.', refresh), 'danger small'));
      return [p.name + (self ? ' (you)' : '') + (p.frozen ? ' (frozen)' : ''), p.role, where(p), actions];
    }), 'Nobody is online.'));
    async function refresh() { draw(await call('live')); }
    every(2000, refresh);
    return panel('Online right now', body, can('kickGuests') ? el('div', { class: 'block' },
      careful('Kick all guests', () => act('kickGuests', {}, (r) => `Kicked ${r.count} player(s).`, () => refresh().catch(oops))),
      el('p', { class: 'note', text: 'A guest is anyone without a staff role. They can come straight back unless you ban them.' })) : null);
  }

  /* =============================================================== announce */

  function announceTab() {
    const text = input({ maxLength: 200, placeholder: 'What should everyone see?' });
    const at = input({ type: 'datetime-local' });
    const list = el('div');
    const draw = whenChanged(list, ({ announcements }) => table(['Message', 'When', 'By', ''], announcements.map((a) => [
      a.text,
      a.sent ? 'Sent ' + when(a.at) : 'Scheduled for ' + when(a.at),
      a.by,
      button('Delete', () => act('announceDelete', { id: a.id }, 'Deleted.', draw), 'danger small'),
    ]), 'No announcements yet.'));
    const form = el('form', { class: 'row end' }, field('Message', text, 'grow'), field('Send later (leave empty for now)', at),
      el('button', { type: 'submit', class: 'btn', text: 'Announce' }));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const time = at.value ? new Date(at.value).getTime() : 0;
      act('announce', time ? { text: text.value, at: time } : { text: text.value }, time > Date.now() ? 'Scheduled.' : 'Announced.', (reply) => {
        form.reset();
        draw(reply);
      });
    });
    every(5000, async () => draw(await call('announcements')));
    return [panel('New announcement', form), panel('History', list)];
  }

  /* ================================================================== polls */

  function results(poll) {
    return [
      el('p', {}, el('b', { text: poll.question })),
      ...poll.options.map((option, i) => {
        const share = poll.total ? Math.round((poll.counts[i] / poll.total) * 100) : 0;
        const fill = el('i');
        fill.style.width = share + '%';
        return el('div', { class: 'bar' }, fill, el('span', {}, el('span', { text: option }), el('b', { text: `${poll.counts[i]} (${share}%)` })));
      }),
      el('p', { class: 'note', text: `${poll.total} vote${poll.total === 1 ? '' : 's'}` }),
    ];
  }

  function pollsTab() {
    const running = el('div');
    const last = el('div');
    const question = input({ maxLength: 120, required: true });
    const options = [1, 2, 3, 4].map((n) => input({ maxLength: 60, required: n < 3 }));
    const form = el('form', {},
      el('div', { class: 'row' }, field('Question', question, 'grow')),
      el('div', { class: 'row' }, options.map((o, i) => field(`Option ${i + 1}${i > 1 ? ' (optional)' : ''}`, o, 'grow'))),
      el('p', {}, el('button', { type: 'submit', class: 'btn', text: 'Start poll' })));
    const start = panel('New poll', form);

    const drawRunning = whenChanged(running, (poll) => (poll ? panel('Running now', results(poll),
      button('End poll', () => act('pollEnd', {}, 'Poll closed.', show), 'danger')) : null));
    const drawLast = whenChanged(last, (poll) => (poll ? panel('Last poll', results(poll)) : null));
    function show(reply) {
      drawRunning(reply.poll);
      drawLast(reply.last);
      start.hidden = !!reply.poll;
    }
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      act('pollStart', { question: question.value, options: options.map((o) => o.value) }, 'Poll started.', (reply) => {
        form.reset();
        show(reply);
      });
    });
    every(2000, async () => show(await call('poll')));
    return [running, start, last];
  }

  /* ============================================================ live events */

  const EVENTS = {
    double: ['Double coins', 'Daily rewards and game rewards pay twice. Casino payouts stay the same.', true],
    rain: ['Coin rain', 'Coins fall from the sky near people in the hub.', true],
    party: ['Hub party', 'Coloured lights and party music in the hub.', false],
    drop: ['Surprise drop', 'A pile of coins appears where you click on the map.', true],
    jackpot: ['Jackpot hour', 'Three of a kind on the slot machines pays double.', true],
  };

  // A small picture of the hub for choosing where a surprise drop lands.
  function dropPicker(onPick) {
    const map = Maps.hub();
    const k = 4; // pixels per tile
    const colors = [null, '#5f9a52', '#aaa49a', '#868b96', '#9e7048', '#dcc28c', '#3a7596', '#eef4fa', '#b9d8ee', '#8a2632'];
    const base = document.createElement('canvas');
    base.width = map.W * k;
    base.height = map.H * k;
    const b = base.getContext('2d');
    for (let ty = 0; ty < map.H; ty++) {
      for (let tx = 0; tx < map.W; tx++) {
        const type = map.get(tx, ty);
        if (!type) continue;
        b.fillStyle = colors[type];
        b.fillRect(tx * k, ty * k, k, k);
      }
    }
    for (const o of map.objects) {
      if (['house', 'barn', 'casinoDoor', 'gate', 'fountain', 'windmill', 'lighthouse', 'clocktower'].includes(o.kind)) {
        Art.dot(b, (o.x / map.T) * k, (o.y / map.T) * k - 3, o.kind === 'casinoDoor' ? 12 : 6, o.kind === 'casinoDoor' ? '#ffc933' : '#e0564a');
      }
    }
    const canvas = el('canvas', { class: 'drop-map', width: base.width, height: base.height, role: 'button', 'aria-label': 'Map of the hub. Click to choose where coins drop.' });
    const c = canvas.getContext('2d');
    c.drawImage(base, 0, 0);
    for (const spot of map.spots) Art.label(b, spot.name, (spot.x / map.T) * k, (spot.y / map.T) * k, { size: 13 });
    c.drawImage(base, 0, 0);
    canvas.addEventListener('click', (event) => {
      const box = canvas.getBoundingClientRect();
      const px = ((event.clientX - box.left) / box.width) * base.width;
      const py = ((event.clientY - box.top) / box.height) * base.height;
      const x = Math.round((px / k) * map.T);
      const y = Math.round((py / k) * map.T);
      c.drawImage(base, 0, 0);
      if (map.blocked(x, y, 15)) {
        onPick(null);
        return;
      }
      Art.glow(c, px, py, 22, '#ffd43b', 0.9);
      Art.coin(c, px, py, 8);
      onPick({ x, y });
    });
    return canvas;
  }

  function eventsTab() {
    const running = el('div');
    const owner = me.role === 'owner' || me.role === 'coowner';
    const length = choose([['60', '1 minute'], ['120', '2 minutes'], ['300', '5 minutes'], ['600', '10 minutes'], ['1800', '30 minutes'], ['3600', '1 hour']], '300');
    const starters = ['double', 'jackpot', 'rain', 'party'].filter((type) => owner || !EVENTS[type][2]);
    let spot = null;
    const chosen = el('p', { class: 'note', text: 'Click the map to choose a spot.' });
    const total = input({ type: 'number', min: 10, max: 100000, step: 10, class: 'short', value: 500 });
    const dropButton = button('Drop the coins', () => act('eventStart', { type: 'drop', seconds: Number(length.value), x: spot.x, y: spot.y, total: Math.floor(Number(total.value)) }, 'Coins dropped.', show));
    dropButton.disabled = true;
    const startPanel = panel('Start an event',
      el('div', { class: 'row end' }, field('How long', length)),
      starters.map((type) => block(EVENTS[type][0], el('div', { class: 'row' },
        button('Start', () => act('eventStart', { type, seconds: Number(length.value) }, `${EVENTS[type][0]} started.`, show)),
        el('span', { class: 'sub', text: EVENTS[type][1] })))),
      owner ? block(EVENTS.drop[0], el('p', { class: 'sub', text: EVENTS.drop[1] }),
        dropPicker((picked) => {
          spot = picked;
          dropButton.disabled = !spot;
          chosen.textContent = spot ? `Spot chosen (${Math.round(spot.x / 40)}, ${Math.round(spot.y / 40)}).` : 'Nobody can stand there. Pick open ground.';
        }),
        chosen, el('div', { class: 'row end' }, field('Coins in the pile', total), dropButton)) : el('p', { class: 'note', text: 'Events that hand out coins are for the owner.' }));

    let current = null;
    let endsAt = 0;
    const countdown = el('b');
    function tick() {
      const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      countdown.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    }
    function show(reply) {
      const event = reply.event;
      startPanel.hidden = !!event;
      if (event) endsAt = Date.now() + event.left;
      tick();
      if ((current && current.id) === (event && event.id)) return;
      current = event;
      running.replaceChildren(...(event ? [panel('Running now',
        el('p', {}, el('b', { text: EVENTS[event.type][0] }), ' ends in ', countdown),
        owner || !EVENTS[event.type][2] ? button('End early', () => act('eventEnd', {}, 'Event ended.', show), 'danger') : el('p', { class: 'note', text: 'Only the owner can end this one.' }))] : []));
    }
    every(1000, async () => show(await call('event')));
    return [running, startPanel];
  }

  /* =================================================================== chat */

  function chatTab() {
    const messages = el('div', { class: 'messages' });
    const words = el('div', { class: 'words' });
    const drawMessages = whenChanged(messages, (list) => {
      if (!list.length) return el('p', { class: 'sub', text: 'Nothing said since the server started.' });
      return list.map((m) => el('div', { class: 'message' + (m.deleted ? ' deleted' : '') },
        el('time', { text: new Date(m.t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) }),
        el('em', { text: m.place }),
        el('span', {}, el('b', { text: m.name + ': ' }), m.text),
        m.deleted ? null : button('Delete', () => act('deleteMessage', { mid: m.mid }, 'Message deleted.', () => refresh().catch(oops)), 'danger small')));
    });
    const drawWords = whenChanged(words, (filter) => (filter.length ? filter.map((word) => el('span', { class: 'word' }, word,
      can('filterRemove') ? el('button', { type: 'button', text: 'x', 'aria-label': `Remove ${word}`, onclick: () => act('filterRemove', { word }, 'Removed.', (r) => drawWords(r.filter)) }) : null))
      : el('span', { class: 'sub', text: 'No filtered words.' })));

    async function refresh() {
      const reply = await call('chat');
      const atBottom = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 30;
      drawMessages(reply.messages);
      drawWords(reply.filter);
      if (atBottom) messages.scrollTop = messages.scrollHeight;
    }

    const word = input({ maxLength: 30, placeholder: 'Word to hide' });
    const form = el('form', { class: 'row' }, word, el('button', { type: 'submit', class: 'btn', text: 'Add' }));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      act('filterAdd', { word: word.value }, 'Added.', (reply) => {
        form.reset();
        drawWords(reply.filter);
      });
    });
    const reports = el('div');
    const drawReports = whenChanged(reports, (list) => (list.length ? list.map((r) => el('details', { class: 'report' },
      el('summary', {}, el('b', { text: r.by }), ` reported a chat with ${r.about}: ${r.reason} (${when(r.t)})`),
      el('div', { class: 'messages' }, r.messages.map((m) => el('div', { class: 'message' }, el('time', { text: when(m.t) }), el('span', {}, el('b', { text: m.from + ': ' }), m.text)))),
      button('Close report', () => act('closeReport', { id: r.id }, 'Report closed.', (reply) => drawReports(reply.chats)), 'ghost small')))
      : el('p', { class: 'sub', text: 'No reported chats.' })));
    let beat = 0;
    every(2000, async () => {
      await refresh();
      if (can('queue') && beat++ % 3 === 0) drawReports((await call('queue')).chats);
    });
    return [panel('Live chat', messages), panel('Word filter', can('filterAdd') ? form : null, words,
      el('p', { class: 'note', text: 'Filtered words are replaced with stars in new messages.' })),
    can('queue') ? panel('Reported private chats', reports) : null].filter(Boolean);
  }

  /* ================================================================== codes */

  function codesTab() {
    const code = input({ maxLength: 24, placeholder: 'random' });
    const amount = input({ type: 'number', min: 1, class: 'short', value: 100, required: true });
    const uses = input({ type: 'number', min: 1, class: 'short', value: 10, required: true });
    const hours = input({ type: 'number', min: 1, class: 'short', placeholder: 'never' });
    const made = el('p', { class: 'note' });
    const list = el('div');
    const draw = whenChanged(list, ({ codes }) => table(['Code', 'Coins', 'Used', 'Expires', 'By', ''], codes.map((c) => [
      el('span', { class: 'code', text: c.code }), fmt(c.coins), `${c.uses} / ${fmt(c.maxUses)}`,
      c.expires ? (c.expires < Date.now() ? 'expired' : when(c.expires)) : 'never', c.by,
      button('Delete', () => act('codeDelete', { id: c.id }, 'Deleted.', draw), 'danger small'),
    ]), 'No codes yet.'));
    const form = el('form', { class: 'row end' }, field('Code (optional)', code), field('Coins', amount), field('Max uses', uses), field('Expires in hours', hours),
      el('button', { type: 'submit', class: 'btn', text: 'Create' }));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const body = { code: code.value, coins: Math.floor(Number(amount.value)), maxUses: Math.floor(Number(uses.value)) };
      if (hours.value) body.hours = Math.floor(Number(hours.value));
      act('codeCreate', body, 'Code created.', (reply) => {
        code.value = '';
        made.replaceChildren('New code: ', el('span', { class: 'code', text: reply.created }), '. Each player can use it once, in the Store.');
        draw(reply);
      });
    });
    every(5000, async () => draw(await call('codes')));
    return [panel('New redeem code', form, made), panel('Codes', list)];
  }

  /* ========================================================= stats and audit */

  function statsTab() {
    const body = el('div');
    const number = (value, text) => el('div', { class: 'panel' }, el('b', { text: fmt(value) }), el('span', { text }));
    const draw = whenChanged(body, (s) => [
      el('div', { class: 'big-numbers' }, number(s.online, 'online now'), number(s.accounts, 'accounts'), number(s.newToday, 'new today'), number(s.coins, 'coins in circulation')),
      panel('Most active this week', table(['Player', 'Time online'], s.active.map((p) => [p.name,
        p.minutes >= 60 ? `${Math.floor(p.minutes / 60)}h ${p.minutes % 60}m` : `${p.minutes}m`]), 'Nothing counted yet. Time is added once a minute.')),
    ]);
    every(5000, async () => draw(await call('stats')));
    return body;
  }

  function auditTab() {
    const body = el('div');
    const draw = whenChanged(body, ({ entries }) => table(['When', 'Who', 'Did', 'To', 'Details'],
      entries.map((e) => [when(e.t), e.by, e.action, e.target || '', e.detail || '']), 'No staff actions yet.'));
    every(5000, async () => draw(await call('audit')));
    return panel('Audit log (newest first)', body);
  }

  /* ============================================================== ban list */

  function bansTab() {
    const body = el('div');
    const draw = whenChanged(body, ({ bans }) => table(['Player', 'Until', 'Reason', 'By', ''], bans.map((b) => [
      b.name, b.until ? when(b.until) : 'forever', b.reason, b.by,
      can('unban') ? button('Unban', () => act('unban', { name: b.name }, 'Unbanned.', () => refresh().catch(oops)), 'ghost small') : '',
    ]), 'Nobody is banned.'));
    async function refresh() { draw(await call('bans')); }
    every(4000, refresh);
    return panel('Banned right now', body);
  }

  /* ========================================================== design review */

  function picture(item) {
    const id = 'c:' + item.id;
    Wear.define(item);
    const canvas = el('canvas', { width: 220, height: 130, class: 'design', role: 'img', 'aria-label': `${item.name} worn by a character` });
    const c = canvas.getContext('2d');
    const wear = { [item.slot]: id };
    c.save();
    c.translate(70, 112);
    c.scale(1.4, 1.4);
    Wear.avatar(c, 0, 0, { color: '#58a8ff', hat: item.slot === 'hat' ? id : 'none', wear }, { pet: item.slot === 'pet' });
    c.restore();
    Wear.pixels(c, item, 130, 28, 80, 80);
    return canvas;
  }

  function reviewTab() {
    const waiting = el('div', { class: 'designs' });
    const reported = el('div', { class: 'designs' });

    function card(item, flagged) {
      const reason = input({ maxLength: 200, placeholder: flagged ? 'Why remove it?' : 'Reason, if rejecting' });
      const send = (approve, done) => act('review', { id: item.id, approve, reason: reason.value }, done, show);
      return el('article', { class: 'design-card' },
        picture(item),
        el('b', { text: item.name }),
        el('small', { text: `${Items.SLOTS[item.slot] || item.slot} by ${item.by}, ${fmt(item.price)} coins` }),
        flagged ? el('ul', {}, item.reports.map((r) => el('li', { text: `${r.by}: ${r.reason}` }))) : null,
        reason,
        el('div', { class: 'row' },
          button(flagged ? 'Keep' : 'Approve', () => send(true, flagged ? 'Report cleared.' : 'Approved.'), 'small'),
          careful(flagged ? 'Remove' : 'Reject', () => send(false, flagged ? 'Removed and refunded.' : 'Rejected.'), 'danger small')));
    }
    const drawWaiting = whenChanged(waiting, (list) => (list.length ? list.map((i) => card(i, false)) : el('p', { class: 'sub', text: 'Nothing waiting for review.' })));
    const drawReported = whenChanged(reported, (list) => (list.length ? list.map((i) => card(i, true)) : el('p', { class: 'sub', text: 'No reported designs.' })));
    function show(reply) {
      drawWaiting(reply.pending);
      drawReported(reply.reported);
    }
    every(5000, async () => show(await call('queue')));
    return [panel('Waiting for review', waiting), panel('Reported', reported)];
  }

  /* =============================================================== treasury */

  const GAME_LABELS = { jackpot: 'Jackpot machine', wheel: 'Money wheel' };
  const gameName = (g) => GAME_LABELS[g] || g[0].toUpperCase() + g.slice(1);

  function treasuryTab() {
    const top = el('div');
    const games = el('div');
    const signed = (n) => el('span', { class: n >= 0 ? 'plus' : 'minus', text: (n >= 0 ? '+' : '') + fmt(n) });
    const number = (value, text) => el('div', { class: 'panel' }, el('b', { text: fmt(value) }), el('span', { text }));

    function show(data) {
      top.replaceChildren(
        el('div', { class: 'big-numbers' },
          number(data.circulation, 'coins in circulation'), number(data.accounts, 'accounts'),
          number(data.games.reduce((sum, g) => sum + g.profit, 0), 'house profit so far')),
        panel('Biggest balances', table(['Player', 'Coins'], data.biggest.map((p) => [p.name, fmt(p.coins)]), 'No accounts.')));
      // keep a number box that is being typed in
      if (games.contains(document.activeElement)) return;
      games.replaceChildren(table(['Game', 'Rounds', 'Staked', 'Paid out', 'House profit', 'Payout setting'], data.games.map((g) => {
        const percent = input({ type: 'number', min: 80, max: 102, step: 1, value: g.setting, class: 'percent', 'aria-label': `${gameName(g.game)} payout percent` });
        return [gameName(g.game), fmt(g.rounds), fmt(g.staked), fmt(g.paid), signed(g.profit),
          can('payout') ? el('div', { class: 'row' }, percent, el('span', { text: '%' }),
            button('Set', () => act('payout', { game: g.game, percent: Number(percent.value) }, `${gameName(g.game)} set to ${percent.value}%.`, (reply) => { percent.blur(); document.activeElement.blur(); show(reply); }), 'ghost small'))
            : g.setting + '%'];
      }), 'No games.'));
    }
    every(5000, async () => show(await call('treasury')));
    return [top, panel('Games', games, el('p', { class: 'note', text: '100% pays the standard odds. Lower keeps more for the house; above 100% pays players more. Allowed range 80 to 102.' }))];
  }

  /* =================================================================== tabs */

  // [id, label, the action you need to see it, builder]
  const TABS = [
    ['players', 'Players', 'players', players],
    ['live', 'Live', 'live', liveTab],
    ['announce', 'Announce', 'announcements', announceTab],
    ['polls', 'Polls', 'poll', pollsTab],
    ['events', 'Live events', 'event', eventsTab],
    ['chat', 'Moderation', 'chat', chatTab],
    ['bans', 'Ban list', 'bans', bansTab],
    ['review', 'Shop review', 'queue', reviewTab],
    ['codes', 'Codes', 'codes', codesTab],
    ['treasury', 'Treasury', 'treasury', treasuryTab],
    ['stats', 'Stats', 'stats', statsTab],
    ['audit', 'Audit log', 'audit', auditTab],
  ];

  function open(id) {
    const entry = TABS.find(([key, , need]) => key === id && can(need)) || TABS.find(([, , need]) => can(need));
    clearInterval(timer);
    tab = entry[0];
    if (location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab);
    for (const node of tabBar.children) {
      if (node.dataset.tab === tab) node.setAttribute('aria-current', 'page');
      else node.removeAttribute('aria-current');
    }
    flashBox.textContent = '';
    view.replaceChildren(...[entry[3]()].flat());
  }

  function stop(text) {
    clearInterval(timer);
    tabBar.replaceChildren();
    view.replaceChildren(el('p', { class: 'empty' }, text, ' ', el('a', { href: '/', text: 'Back to the site' })));
  }

  async function boot() {
    try {
      me = await call('me');
    } catch (err) {
      stop(err.message);
      return;
    }
    const badge = document.getElementById('role');
    badge.textContent = me.role;
    badge.hidden = false;
    tabBar.replaceChildren(...TABS.filter(([, , need]) => can(need)).map(([id, text]) => {
      const node = el('button', { type: 'button', text, onclick: () => { SFX.unlock(); SFX.play('select'); open(id); } });
      node.dataset.tab = id;
      return node;
    }));

    if (embedded) {
      document.body.classList.add('embed');
      window.addEventListener('hashchange', () => open(location.hash.slice(1)));
      window.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') window.parent.postMessage({ vault: 'close' }, location.origin);
      });
    } else {
      // staff see announcements and polls too
      let socket = null;
      LiveUI.init({ send: (m) => socket.send(m) });
      socket = Net.connect({
        place: 'admin',
        message(m) {
          if (LiveUI.handle(m)) return;
          if (m.t === 'role') location.reload();
        },
        gone(code, reason) { stop(reason || 'You were disconnected.'); },
      });
    }
    open(location.hash.slice(1));
  }

  boot();
})();
