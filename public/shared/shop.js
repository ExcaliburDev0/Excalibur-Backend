/*
 * The wardrobe (wear what you own) and Mara's shop (buy any cosmetic) as panels
 * inside the worlds. The page only asks; the server checks the price and takes
 * the coins.
 */
window.Shop = (() => {
  'use strict';

  const { el, api, picture } = Net;
  const BASE = ['color', 'hat', 'trail']; // stored on the account itself

  let slot = 'hat';

  async function open(world, mode) {
    let user;
    try {
      user = (await api('/api/me')).user;
    } catch (err) {
      world.toast(err.message);
      return;
    }
    if (!user) return;

    const shop = mode === 'shop';
    let picked = null; // item being tried on
    let working = false;
    let emote = null;  // { kind, id, at }
    const note = el('p', { class: 's-note', role: 'status' });
    const preview = el('canvas', { class: 's-preview', width: 300, height: 280 });
    preview.style.width = '150px';
    preview.style.height = '140px';
    const action = el('div', { class: 'w-buttons' });
    const tabs = el('div', { class: 's-tabs' });
    const grid = el('div', { class: 's-grid' });

    const worn = (where) => (BASE.includes(where) ? user[where] : user.wear[where] || 'none');
    const owns = (item) => {
      if (item.id === 'none') return true;
      if (item.id.startsWith('c:')) return (user.owned.custom || []).includes(item.id.slice(2));
      return item.price === 0 || (user.owned[item.slot] || []).includes(item.id);
    };
    const look = () => {
      const now = { color: user.color, hat: user.hat, trail: user.trail, wear: { ...user.wear } };
      if (picked) {
        if (BASE.includes(picked.slot)) now[picked.slot] = picked.id;
        else now.wear[picked.slot] = picked.id;
      }
      return now;
    };

    // The preview walks on the spot, trail and all.
    function paint(t) {
      const c = preview.getContext('2d');
      const now = look();
      c.setTransform(3.1, 0, 0, 3.1, 0, 0);
      c.clearRect(0, 0, 97, 91);
      if (now.trail && now.trail !== 'none') {
        for (let i = 4; i >= 0; i--) {
          const age = (i + ((t * 5) % 1)) / 5;
          Art.trailPiece(c, now.trail, 40 - age * 36, 82, age, (i + Math.floor(t * 5)) % 50, now.color);
        }
      }
      const shift = now.wear.pet && now.wear.pet !== 'none' ? 44 : 52;
      Wear.avatar(c, shift, 85, now, { t, walk: t * 11, moving: true, lookX: 0.6, lookY: 0.1 });
      if (emote) {
        const age = (performance.now() - emote.at) / (emote.kind === 'emote' ? 2000 : Wear.ENTRANCE_MS);
        if (age >= 1) emote = null;
        else if (emote.kind === 'emote') Wear.emote(c, shift, 25, emote.id, age);
        else Wear.entrance(c, shift, 85, emote.id, age);
      }
    }

    async function run(task, sound) {
      if (working) return;
      working = true;
      note.textContent = '';
      try {
        user = (await task()).user;
        picked = null;
        SFX.play(sound);
      } catch (err) {
        note.textContent = err.message;
        SFX.play('error');
      }
      working = false;
      draw();
    }
    const wear = (item) => run(() => api('/api/equip', { [item.slot]: item.id }), 'select');
    const buy = (item) => run(async () => {
      await api('/api/buy', { kind: item.slot, id: item.id });
      return api('/api/equip', { [item.slot]: item.id });
    }, 'spend');

    function list() {
      let items = Items.inSlot(slot).filter((i) => i.id !== 'none');
      if (!shop) {
        const custom = (user.owned.custom || []).map((id) => {
          const design = Wear.defs.get(id);
          if (!design) { Wear.need(id); return null; }
          return design.slot === slot ? { slot, id: 'c:' + id, name: design.name || 'Community item', price: 0 } : null;
        }).filter(Boolean);
        items = [...items.filter(owns), ...custom];
      }
      items.sort((a, b) => owns(b) - owns(a) || a.price - b.price);
      if (slot !== 'color') items.unshift({ slot, id: 'none', name: 'Nothing', price: 0 });
      return items;
    }

    function draw() {
      tabs.replaceChildren(...Object.entries(Items.SLOTS).map(([id, name]) => el('button', {
        type: 'button', class: 'w-button' + (slot === id ? '' : ' quiet'), text: name,
        onclick: () => { slot = id; picked = null; note.textContent = ''; SFX.play('hover'); draw(); },
      })));

      grid.replaceChildren(...list().map((item) => {
        const on = worn(slot) === item.id;
        const have = owns(item);
        const node = el('button', { type: 'button', class: 's-item' + (on ? ' worn' : '') + (picked && picked.id === item.id ? ' picked' : '') },
          item.id === 'none' ? el('span', { class: 's-none', text: '-' }) : picture(56, 56, (c) => Wear.thumb(c, item, 56)),
          el('span', { text: item.name }),
          on ? el('span', { text: 'Wearing' }) : have ? el('span', { text: 'Owned' }) : Net.coins(item.price, 14));
        node.onclick = () => {
          note.textContent = '';
          if (slot === 'emote' || slot === 'entrance') emote = { kind: slot, id: item.id, at: performance.now() };
          if (have) { if (!on) wear(item); else { picked = null; draw(); } return; }
          picked = item;
          SFX.play('hover');
          draw();
        };
        return node;
      }));

      if (picked) {
        const deal = featured.find((f) => f.slot === picked.slot && f.id === picked.id);
        const price = deal ? deal.price : picked.price;
        const short = price - user.coins;
        const item = picked;
        action.replaceChildren(el('button', {
          type: 'button', class: 'w-button green', disabled: short > 0,
          text: short > 0 ? `You need ${short.toLocaleString('en-US')} more coins` : `Buy ${item.name} for ${price.toLocaleString('en-US')}`,
          onclick: () => buy(item),
        }));
      } else {
        action.replaceChildren(el('p', { text: shop ? 'Pick something to try it on.' : 'Click something to wear it.' }));
      }
    }

    let featured = [];
    api('/api/catalog').then((catalog) => { featured = catalog.featured.items; if (picked) draw(); }).catch(() => {});
    draw();
    world.openPanel(shop ? "Mara's Shop" : 'Your look', [
      el('div', { class: 's-top' }, preview), action, note, tabs, grid,
    ], { wide: true, paint });
  }

  return { shop: (world) => open(world, 'shop'), wardrobe: (world) => open(world, 'wardrobe') };
})();
