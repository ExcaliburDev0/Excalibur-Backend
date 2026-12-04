/*
 * The shop: today's featured picks, the weekly bundle, every cosmetic with a
 * preview on your own character, the Community Shop, and the equip screen.
 * Prices and ownership are decided by the server.
 */
(() => {
  'use strict';

  const { el, api } = Net;
  const S = Site;
  const { thumb, info, rarity } = Rewards;
  let slotFilter = 'hat';
  let communitySort = 'new';

  const BASE_SLOTS = ['color', 'hat', 'trail']; // always have a value
  const owned = (slot, id) => {
    const user = S.state.user;
    if (id === 'none') return true;
    if (id.startsWith('c:')) return !!user && (user.owned.custom || []).includes(id.slice(2));
    const item = Items.get(slot, id);
    if (item && item.price === 0) return true;
    return !!user && (user.owned[slot] || []).includes(id);
  };
  const worn = (slot) => {
    const user = S.state.user;
    if (!user) return slot === 'color' ? '#58a8ff' : 'none';
    return BASE_SLOTS.includes(slot) ? user[slot] : user.wear[slot] || 'none';
  };
  const featuredPrice = (item) => {
    const deal = S.state.catalog.featured.items.find((f) => f.slot === item.slot && f.id === item.id);
    return deal ? deal.price : item.price;
  };
  const lookWith = (changes) => {
    const look = S.myLook();
    look.wear = { ...look.wear };
    for (const [slot, id] of Object.entries(changes)) {
      if (BASE_SLOTS.includes(slot)) look[slot] = id;
      else if (id === 'none') delete look.wear[slot];
      else look.wear[slot] = id;
    }
    return look;
  };

  /* ---------------------------------------------------------- walking preview */

  // Draws the person walking on the spot until the canvas leaves the page.
  function stage(getLook, { named = true } = {}) {
    const canvas = el('canvas', { width: 480, height: 520 });
    const c = canvas.getContext('2d');
    const born = performance.now();
    let attached = false;
    let playing = null; // { kind: 'emote'|'entrance', id, at }
    function frame(now) {
      if (canvas.isConnected) attached = true;
      else if (attached) return;
      const t = (now - born) / 1000;
      const look = getLook();
      const wear = look.wear || {};
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, 480, 520);
      c.scale(2, 2);
      c.translate(120, 205);
      c.scale(1.9, 1.9);
      if (look.trail && look.trail !== 'none') {
        for (let i = 0; i < 7; i++) {
          const age = ((t * 0.9 + i / 7) % 1);
          Art.trailPiece(c, look.trail, -14 - age * 46, -2 + Math.sin(i * 2.3) * 4, age, i * 5 + 2, look.color);
        }
      }
      const shift = wear.pet ? -8 : 0;
      const kind = playing && playing.kind === 'entrance' ? (now - playing.at) / Wear.ENTRANCE_MS : 1;
      if (kind >= 0.35) Wear.avatar(c, shift, 0, look, { t, walk: t * 9, moving: true, lookX: 0.55, lookY: 0.3 });
      if (playing) {
        const age = (now - playing.at) / (playing.kind === 'emote' ? 2000 : Wear.ENTRANCE_MS);
        if (age >= 1) playing = null;
        else if (playing.kind === 'emote') Wear.emote(c, shift, -62, playing.id, age);
        else Wear.entrance(c, shift, 0, playing.id, age);
      }
      const title = Wear.titleText(wear.title);
      if (named && S.state.user) {
        c.textAlign = 'center';
        c.font = '700 11px Fredoka, sans-serif';
        c.lineWidth = 3;
        c.strokeStyle = '#1b1636';
        const y = title ? -78 : -70;
        c.strokeText(S.state.user.name, shift, y);
        c.fillStyle = Wear.nameColor(wear.namecolor, t);
        c.fillText(S.state.user.name, shift, y);
        if (title) {
          c.font = '600 8px Fredoka, sans-serif';
          c.strokeText(title, shift, -68);
          c.fillStyle = '#f2b84b';
          c.fillText(title, shift, -68);
        }
      }
      const bubble = wear.bubble && Wear.bubbleStyle(wear.bubble);
      if (bubble) {
        c.fillStyle = bubble.bg;
        c.strokeStyle = '#1b1636';
        c.lineWidth = 2;
        c.beginPath();
        if (c.roundRect) c.roundRect(shift + 14, -100, 34, 17, bubble.square ? 2 : 8);
        else c.rect(shift + 14, -100, 34, 17);
        c.fill();
        c.stroke();
        c.fillStyle = bubble.fg;
        c.font = '700 9px Fredoka, sans-serif';
        c.textAlign = 'center';
        c.fillText('gg', shift + 31, -88.5);
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    const play = (kind, id) => { playing = { kind, id, at: performance.now() }; };
    return { canvas, play };
  }

  /* ------------------------------------------------------------------ buying */

  async function equip(slot, id, name) {
    try {
      S.took(await api('/api/equip', { [slot]: id }));
      S.toast(id === 'none' ? `${Items.SLOTS[slot]} cleared.` : `Equipped ${name}.`);
      return true;
    } catch (err) {
      S.fail(err);
      return false;
    }
  }
  async function purchase(kind, id, name) {
    try {
      S.took(await api('/api/buy', { kind, id }));
      S.toast(`Bought ${name}.`);
      return true;
    } catch (err) {
      S.fail(err);
      return false;
    }
  }
  function shortOf(price) {
    if (S.state.user.coins >= price) return false;
    S.fail(new Error(`You need ${S.fmt(price - S.state.user.coins)} more coins.`));
    return true;
  }

  // Try it on first; buy or equip from the same window.
  function preview(slot, id, extra) {
    const community = !!extra;
    const key = community ? 'c:' + extra.id : id;
    if (community) Wear.define(extra);
    const item = community ? { slot, id: key, name: extra.name, price: extra.price, rarity: 1, desc: '' } : info(slot, id);
    S.modal((box, close) => {
      const body = el('div', {});
      const view = stage(() => lookWith({ [slot]: key }));
      const replay = () => view.play(slot, key);
      if (slot === 'emote' || slot === 'entrance') setTimeout(replay, 200);
      function draw() {
        const have = community ? owned(slot, key) || (S.state.user && extra.by === S.state.user.name) : owned(slot, id);
        const on = worn(slot) === key;
        const price = community ? extra.price : featuredPrice(item);
        const label = el('p', { class: 'note' });
        label.textContent = community ? `Community ${Items.SLOTS[slot].toLowerCase()} by ${extra.by}` : `${rarity(item).name} ${Items.SLOTS[slot].toLowerCase()}`;
        label.style.color = rarity(item).color;
        const actions = el('div', { class: 'row end' });
        if (slot === 'emote' || slot === 'entrance') actions.append(S.button('refresh', 'Replay', 'alt', replay));
        if (community && !have) actions.append(S.button('alert', 'Report', 'alt', () => { close(true); report(extra); }));
        actions.append(S.button(null, 'Close', 'alt', () => close()));
        if (!S.state.user) {
          actions.append(S.button('login', 'Sign in to buy', 'gold', () => { close(true); S.go('account'); }));
        } else if (!have) {
          const buyButton = S.button('coin', `Buy for ${S.fmt(price)}`, 'gold', async () => {
            if (shortOf(price)) return;
            buyButton.disabled = true;
            if (await purchase(community ? 'community' : slot, community ? extra.id : id, item.name)) { S.render(); draw(); }
            else buyButton.disabled = false;
          });
          actions.append(buyButton);
        } else if (on && slot !== 'color') {
          actions.append(S.button('x', 'Take off', 'alt', async () => { if (await equip(slot, 'none', item.name)) { S.render(); draw(); } }));
        } else if (!on) {
          actions.append(S.button('check', 'Equip', 'gold', async () => { if (await equip(slot, key, item.name)) { S.render(); draw(); } }));
        }
        body.replaceChildren(el('h2', { text: item.name }), label,
          item.desc ? el('p', { class: 'note', text: item.desc }) : '',
          el('p', { class: 'note', text: on ? 'You are wearing this.' : have ? 'You own this.' : !community && price < item.price ? `Today ${S.fmt(price)} coins, usually ${S.fmt(item.price)}.` : `${S.fmt(price)} coins.` }),
          actions);
      }
      draw();
      box.classList.add('try');
      box.append(el('div', { class: 'lprev' }, view.canvas), body);
    });
  }

  function report(item) {
    S.modal((box, close) => {
      const reason = el('input', { class: 'num wide', placeholder: 'What is wrong with it?', maxLength: 200, 'aria-label': 'Reason' });
      const form = el('form', {}, el('h2', { text: `Report ${item.name}` }), reason,
        el('div', { class: 'row end' }, S.button(null, 'Cancel', 'alt', () => close()), el('button', { type: 'submit', class: 'btn danger', text: 'Send report' })));
      form.onsubmit = async (event) => {
        event.preventDefault();
        try {
          await api('/api/community/report', { id: item.id, reason: reason.value });
          close(true);
          S.toast('Report sent.');
        } catch (err) { S.fail(err); }
      };
      box.append(form);
    });
  }

  /* ------------------------------------------------------------------- store */

  function card(item, price, was, onclick) {
    const have = owned(item.slot, item.id);
    const on = worn(item.slot) === item.id;
    const node = el('button', { type: 'button', class: 'icard' + (on ? ' on' : ''), onclick },
      el('div', { class: 'ipic' }, thumb(item, 84)), el('strong', { text: item.name }),
      el('span', { class: 'itier', text: rarity(item).name }),
      el('span', { class: 'iprice' }, on ? 'Equipped' : have ? 'Owned' : [was && was > price ? el('s', { text: S.fmt(was) }) : null, S.icon('coin', 's'), S.fmt(price)]));
    node.style.setProperty('--tc', rarity(item).color);
    return node;
  }

  function countdown(ends) {
    const node = el('small', { class: 'count-down' });
    const tick = () => {
      const left = Math.max(0, ends - Date.now());
      const days = Math.floor(left / 86400000);
      const hours = Math.floor((left % 86400000) / 3600000);
      const minutes = Math.floor((left % 3600000) / 60000);
      node.textContent = days ? `New in ${days} d ${hours} h` : `New in ${hours} h ${minutes} min`;
    };
    tick();
    const timer = setInterval(() => { if (!node.isConnected) clearInterval(timer); else tick(); }, 30000);
    return node;
  }

  function store(root) {
    const { featured, bundle } = S.state.catalog;
    if (featured.items.length) {
      root.append(el('div', { class: 'shead' }, el('h2', { text: 'Featured today' }), countdown(featured.ends)),
        el('div', { class: 'igrid featured' }, featured.items.map((f) => {
          const item = info(f.slot, f.id);
          return card(item, f.price, f.was, () => preview(f.slot, f.id));
        })));
    }
    if (bundle.items.length) {
      const items = bundle.items.map((b) => info(b.slot, b.id));
      const complete = bundle.items.every((b) => owned(b.slot, b.id));
      const view = stage(() => lookWith(Object.fromEntries(bundle.items.map((b) => [b.slot, b.id]))));
      const buyButton = complete
        ? S.button('check', 'You have all of it', 'alt')
        : S.button('coin', `Buy the set for ${S.fmt(bundle.price)}`, 'gold', async () => {
          if (S.needLogin('Sign in to buy.')) return;
          if (shortOf(bundle.price)) return;
          S.ask('Buy the weekly bundle?', `${S.fmt(bundle.price)} coins for everything in it you do not have.`, 'Buy', async () => {
            if (await purchase('bundle', bundle.id, 'the weekly bundle')) S.render();
          });
        });
      buyButton.disabled = complete;
      root.append(el('div', { class: 'shead' }, el('h2', { text: 'Weekly bundle' }), countdown(bundle.ends)),
        el('section', { class: 'panel bundle' }, el('div', { class: 'lprev' }, view.canvas),
          el('div', {}, el('div', { class: 'igrid' }, items.map((item) => card(item, item.price, 0, () => preview(item.slot, item.id)))),
            el('p', { class: 'note', text: complete ? 'Nothing left to buy this week.' : `${S.fmt(bundle.was)} coins if bought separately.` }),
            el('div', { class: 'row' }, buyButton))));
    }
    const grid = el('div', { class: 'igrid' });
    const chips = el('div', { class: 'chips' });
    const fill = () => {
      grid.replaceChildren(...Items.inSlot(slotFilter).filter((i) => i.id !== 'none').sort((a, b) => a.price - b.price)
        .map((item) => card(item, featuredPrice(item), item.price, () => preview(item.slot, item.id))));
      for (const chip of chips.children) chip.classList.toggle('on', chip.dataset.slot === slotFilter);
    };
    for (const [slot, label] of Object.entries(Items.SLOTS)) {
      const chip = el('button', { type: 'button', class: 'chip', text: label, onclick: () => { slotFilter = slot; fill(); } });
      chip.dataset.slot = slot;
      chips.append(chip);
    }
    fill();
    root.append(el('div', { class: 'shead' }, el('h2', { text: 'Everything' }), el('small', { text: `${Items.forSale().length} items` })), chips, grid);
  }

  /* --------------------------------------------------------------- community */

  function community(root) {
    const chips = el('div', { class: 'chips' }, [['new', 'New'], ['popular', 'Popular'], ['top', 'Top this week']].map(([id, label]) =>
      el('button', { type: 'button', class: 'chip' + (communitySort === id ? ' on' : ''), text: label, onclick: () => { communitySort = id; S.render(); } })));
    const grid = el('div', { class: 'igrid' }, el('p', { class: 'note', text: 'Loading' }));
    const mine = el('div', {});
    root.append(chips, grid, mine);
    api('/api/community/shop?sort=' + communitySort).then((reply) => {
      reply.items.forEach((item) => Wear.define(item));
      reply.mine.forEach((item) => Wear.define(item));
      const cards = reply.items.map((c) => {
        const key = 'c:' + c.id;
        const item = { slot: c.slot, id: key, name: c.name, price: c.price, rarity: 1 };
        const have = owned(c.slot, key);
        const own = S.state.user && c.by === S.state.user.name;
        const node = el('button', { type: 'button', class: 'icard' + (worn(c.slot) === key ? ' on' : ''), onclick: () => preview(c.slot, key, c) },
          el('div', { class: 'ipic' }, thumb(item, 84)), el('strong', { text: c.name }),
          el('span', { class: 'itier', text: `by ${c.by}` }),
          el('span', { class: 'iprice' }, own ? 'Yours' : have ? 'Owned' : [S.icon('coin', 's'), S.fmt(c.price)]),
          el('span', { class: 'itier', text: communitySort === 'top' ? `${c.week} sold this week` : `${c.sales} sold` }));
        node.style.setProperty('--tc', '#4f9bff');
        return node;
      });
      grid.replaceChildren(...(cards.length ? cards : [el('p', { class: 'note', text: 'Nothing here yet. Approved player designs show up in this tab.' })]));
      if (reply.mine.length) {
        mine.replaceChildren(el('div', { class: 'shead' }, el('h2', { text: 'Your submissions' })),
          S.panel(null, reply.mine.map((m) => el('div', { class: 'frow' },
            el('div', { class: 'face' }, thumb({ slot: m.slot, id: 'c:' + m.id }, 44)),
            el('div', { class: 'grow' }, el('b', { text: m.name }),
              el('small', { text: m.status === 'approved' ? `Live, ${m.sales} sold. You get ${Math.round(reply.limits.cut * 100)}% of each sale.` : m.status === 'pending' ? 'Waiting for review' : `Rejected: ${m.reason}` })),
            m.status === 'approved' ? S.button('shirt', worn(m.slot) === 'c:' + m.id ? 'Take off' : 'Wear', 'alt', async () => {
              if (await equip(m.slot, worn(m.slot) === 'c:' + m.id ? 'none' : 'c:' + m.id, m.name)) S.render();
            }) : null))));
      }
    }).catch((err) => grid.replaceChildren(el('p', { class: 'rmsg', text: err.message })));
  }

  /* -------------------------------------------------------------------- page */

  S.pages.shop = (root, section) => {
    const maker = window.Maker;
    const name = section === 'community' ? 'community' : section === 'maker' && maker ? 'maker' : 'store';
    const tabs = [['store', 'Store', 'shop'], ['community', 'Community', 'shop/community']];
    if (maker) tabs.push(['maker', 'Maker', 'shop/maker']);
    root.append(el('h1', { text: 'Shop' }), el('p', {
      class: 'sub',
      text: name === 'community' ? 'Designs made by players, checked by staff.' : name === 'maker' ? 'Draw your own gear and put it up for sale.' : 'Everything here goes on your character and shows to everyone.',
    }), el('div', { class: 'shopbar' },
      el('div', { class: 'seg' }, tabs.map(([id, label, route]) => el('button', { type: 'button', class: name === id ? 'on' : '', text: label, onclick: () => S.go(route) }))),
      S.button('shirt', 'Equip screen', 'alt', () => locker())));
    if (name === 'community') community(root);
    else if (name === 'maker') return maker.render(root);
    else store(root);
    return null;
  };

  /* ------------------------------------------------------------------ locker */

  let lockerSlot = 'hat';
  function locker(slot) {
    if (S.needLogin('Sign in to change your look.')) return;
    if (document.querySelector('.lockm')) return;
    if (slot) lockerSlot = slot;
    const view = stage(() => S.myLook(), { named: false });
    const chips = el('div', { class: 'chips' });
    const items = el('div', { class: 'litems' });
    const close = () => { wrap.remove(); UISound.play('close'); S.render(); };
    const x = el('button', { type: 'button', class: 'lx', 'aria-label': 'Close', 'data-quiet': '1', onclick: close }, S.icon('x'));
    const wrap = el('div', { class: 'lockm', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Cosmetics' },
      el('div', { class: 'lin' }, x, el('div', { class: 'locker' },
        el('div', { class: 'lprev' }, view.canvas, el('div', { class: 'lname', text: S.state.user.name })),
        el('div', { class: 'lright' }, el('h2', { text: 'Cosmetics' }), chips, items))));
    wrap.addEventListener('pointerdown', (event) => { if (event.target === wrap) close(); });

    function entry(item, label, on, onclick) {
      const pic = item.id === 'none' ? el('div', { class: 'cic' }, S.icon('ban')) : el('div', { class: 'cic big' }, thumb(item, 56));
      const node = el('button', { type: 'button', class: 'citem' + (on ? ' on' : ''), onclick }, pic, el('strong', { text: item.name }), el('span', { text: label }));
      return node;
    }
    async function wear(item) {
      if (await equip(lockerSlot, item.id, item.name)) {
        if (lockerSlot === 'emote' || lockerSlot === 'entrance') view.play(lockerSlot, item.id);
        draw();
      }
    }
    function draw() {
      for (const chip of chips.children) chip.classList.toggle('on', chip.dataset.slot === lockerSlot);
      const current = worn(lockerSlot);
      let list = Items.inSlot(lockerSlot);
      if (lockerSlot !== 'color' && !list.some((i) => i.id === 'none')) list = [{ slot: lockerSlot, id: 'none', name: 'Nothing', price: 0, rarity: 0 }, ...list];
      const custom = (S.state.user.owned.custom || []).map((id) => info(lockerSlot, 'c:' + id)).filter((i) => {
        const design = Wear.defs.get(i.id.slice(2));
        return design && design.slot === lockerSlot;
      });
      const have = list.filter((i) => owned(lockerSlot, i.id));
      const rest = list.filter((i) => !owned(lockerSlot, i.id)).sort((a, b) => a.price - b.price);
      items.replaceChildren(
        ...[...have, ...custom].map((item) => entry(item, current === item.id ? 'Equipped' : 'Equip', current === item.id, () => wear(item))),
        ...rest.map((item) => entry(item, `${S.fmt(featuredPrice(item))} coins`, false, () => preview(lockerSlot, item.id))));
    }
    for (const [id, label] of Object.entries(Items.SLOTS)) {
      const chip = el('button', { type: 'button', class: 'chip', text: label, onclick: () => { lockerSlot = id; draw(); } });
      chip.dataset.slot = id;
      chips.append(chip);
    }
    document.body.append(wrap);
    UISound.play('open');
    draw();
    x.focus();
    // redraw when a purchase from the preview window changes what is owned
    const watch = new MutationObserver(() => { if (!document.querySelector('.gmodal') && wrap.isConnected) draw(); if (!wrap.isConnected) watch.disconnect(); });
    watch.observe(document.body, { childList: true });
    (S.state.user.owned.custom || []).forEach((id) => Wear.need(id));
    const off = Wear.onDefs(() => { if (wrap.isConnected) draw(); else off(); });
  }

  window.Shop = { locker, preview, stage, owned, worn };
})();
