/*
 * The wardrobe (wear what you own) and Mara's shop (buy colors, hats and
 * trails). The page only asks; the server checks the price and takes the coins.
 */
window.Shop = (() => {
  'use strict';

  const { el, api, picture } = Net;
  const KINDS = [['color', 'Colors'], ['hat', 'Hats'], ['trail', 'Trails']];
  const COLOR_NAMES = {
    '#ff6b6b': 'Berry', '#ffd43b': 'Lemon', '#6bdc7a': 'Mint', '#58a8ff': 'Sky', '#ffa447': 'Tangerine', '#43d6c5': 'Teal',
    '#a07cff': 'Grape', '#ff84c1': 'Bubblegum', '#f4f6ff': 'Snow', '#4a4f6e': 'Charcoal', '#f2b84b': 'Gold',
  };
  const title = (kind, id) => (kind === 'color' ? COLOR_NAMES[id] || id : id === 'none' ? 'None' : id[0].toUpperCase() + id.slice(1));

  let catalog = null;

  async function open(world, mode) {
    let user;
    try {
      const [me, list] = await Promise.all([api('/api/me'), catalog ? null : api('/api/catalog')]);
      user = me.user;
      if (list) catalog = list;
    } catch (err) {
      world.toast(err.message);
      return;
    }
    if (!user) return;

    const shop = mode === 'shop';
    let kind = 'color';
    let picked = null;       // item being previewed in the shop
    let working = false;
    const note = el('p', { class: 's-note', role: 'status' });
    const preview = el('canvas', { class: 's-preview', width: 300, height: 260 });
    preview.style.width = '150px';
    preview.style.height = '130px';
    const action = el('div', { class: 'w-buttons' });
    const tabs = el('div', { class: 's-tabs' });
    const grid = el('div', { class: 's-grid' });

    const look = () => {
      const now = { color: user.color, hat: user.hat, trail: user.trail };
      if (picked) now[kind] = picked;
      return now;
    };

    // The preview walks on the spot, trail and all.
    function paint(t) {
      const c = preview.getContext('2d');
      const now = look();
      c.setTransform(3.4, 0, 0, 3.4, 0, 0); // the preview is drawn close up
      c.clearRect(0, 0, 89, 77);
      if (now.trail !== 'none') {
        for (let i = 4; i >= 0; i--) {
          const age = (i + ((t * 5) % 1)) / 5;
          Art.trailPiece(c, now.trail, 40 - age * 36, 68, age, (i + Math.floor(t * 5)) % 50, now.color);
        }
      }
      Art.character(c, 57, 71, { color: now.color, hat: now.hat, t, walk: t * 11, moving: true, lookX: 0.8, lookY: 0.1 });
    }

    function thumbnail(id) {
      return picture(56, 56, (c) => {
        if (kind === 'color') {
          Art.character(c, 28, 52, { color: id, t: 1 });
        } else if (kind === 'hat') {
          c.save();
          c.translate(28, 55);
          c.scale(0.82, 0.82);
          Art.character(c, 0, 0, { color: user.color, hat: id, t: 1 });
          c.restore();
        } else if (id !== 'none') {
          for (let i = 2; i >= 0; i--) Art.trailPiece(c, id, 14 + i * 14, 38, 0.1 + (2 - i) * 0.18, 3 + i * 7, user.color);
        }
      });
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
    const wear = (id) => run(() => api('/api/equip', { [kind]: id }), 'select');
    const buy = (id) => run(async () => {
      await api('/api/buy', { kind, id });
      return api('/api/equip', { [kind]: id });
    }, 'spend');

    function draw() {
      tabs.replaceChildren(...KINDS.map(([id, name]) => el('button', {
        type: 'button', class: 'w-button' + (kind === id ? '' : ' quiet'), text: name,
        onclick: () => { kind = id; picked = null; note.textContent = ''; SFX.play('hover'); draw(); },
      })));

      const prices = catalog.shop[kind];
      const ids = Object.keys(prices).filter((id) => shop || user.owned[kind].includes(id) || prices[id] === 0);
      grid.replaceChildren(...ids.map((id) => {
        const owned = prices[id] === 0 || user.owned[kind].includes(id);
        const worn = user[kind] === id;
        const item = el('button', { type: 'button', class: 's-item' + (worn ? ' worn' : '') + (picked === id ? ' picked' : '') },
          thumbnail(id), el('span', { text: title(kind, id) }),
          worn ? el('span', { text: 'Wearing' }) : owned ? el('span', { text: 'Owned' }) : Net.coins(prices[id], 14));
        item.onclick = () => {
          note.textContent = '';
          if (owned) { if (!worn) wear(id); else { picked = null; draw(); } return; }
          picked = id;
          SFX.play('hover');
          draw();
        };
        return item;
      }));

      if (picked) {
        const price = prices[picked];
        const short = price - user.coins;
        action.replaceChildren(el('button', {
          type: 'button', class: 'w-button green', disabled: short > 0,
          text: short > 0 ? `You need ${short.toLocaleString('en-US')} more coins` : `Buy ${title(kind, picked)} for ${price.toLocaleString('en-US')}`,
          onclick: () => buy(picked),
        }));
      } else {
        const hint = shop ? 'Pick something to try it on.' : 'Click something you own to wear it. Mara sells more in the Town Square.';
        action.replaceChildren(el('p', { text: hint }));
      }
    }

    draw();
    world.openPanel(shop ? "Mara's Shop" : 'Your look', [
      el('div', { class: 's-top' }, preview), action, note, tabs, grid,
    ], { wide: true, paint });
  }

  return { shop: (world) => open(world, 'shop'), wardrobe: (world) => open(world, 'wardrobe') };
})();
