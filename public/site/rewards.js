/*
 * Rewards: the daily streak, today's quests, mystery crates and the level road.
 * The server rolls every crate; the reel only shows what it already decided.
 */
(() => {
  'use strict';

  const { el, api } = Net;
  const S = Site;

  /* ------------------------------------------------------------ item pictures */

  // One cosmetic on its own, for shop cards, the locker and the crate reel.
  function thumb(item, size = 74) {
    const { slot, id } = item;
    if (slot === 'title') return el('span', { class: 'tword', text: Wear.titleText(id) || 'None' });
    return Net.picture(size, size, (c) => Wear.thumb(c, item, size));
  }

  const info = (slot, id) => {
    if (id.startsWith('c:')) {
      const design = Wear.defs.get(id.slice(2));
      if (!design) Wear.need(id.slice(2));
      return { slot, id, name: (design && design.name) || 'Community item', price: 0, rarity: 1 };
    }
    return Items.get(slot, id) || { slot, id, name: id, price: 0, rarity: 0 };
  };
  const rarity = (item) => Items.RARITIES[item.rarity] || Items.RARITIES[0];

  /* ------------------------------------------------------------------- crates */

  function crateShow(won) {
    const pool = Items.forSale().filter((i) => i.slot !== 'color');
    const strip = el('div', { class: 'cstrip' });
    const count = 40;
    const winner = count - 5;
    const winItem = info(won.slot, won.id);
    for (let i = 0; i < count; i++) {
      const item = i === winner ? winItem : pool[Math.floor(Math.random() * pool.length)];
      const cell = el('div', { class: 'ccell' }, thumb(item, 64));
      cell.style.setProperty('--tc', rarity(item).color);
      strip.append(cell);
    }
    const result = el('div', { class: 'cres', 'aria-live': 'polite' });
    const reel = el('div', { class: 'creel' }, strip);
    const node = el('div', { class: 'crate', role: 'dialog', 'aria-label': 'Mystery crate' },
      el('div', { class: 'chd', text: 'Mystery Crate' }), reel, result);
    document.body.append(node);
    const close = () => { node.remove(); S.render(); };
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const offset = winner * 92 + 10 + 40 - reel.clientWidth / 2 + (Math.random() * 40 - 20);
      strip.style.transform = `translateX(${-offset}px)`;
    }));
    let last = 92;
    const started = performance.now();
    const ticking = () => {
      if (!node.isConnected || performance.now() - started > 3200) return;
      const x = -new DOMMatrixReadOnly(getComputedStyle(strip).transform).m41;
      if (x - last >= 92) { last = x; UISound.play('tick'); }
      requestAnimationFrame(ticking);
    };
    requestAnimationFrame(ticking);
    setTimeout(() => {
      if (!node.isConnected) return;
      strip.children[winner].classList.add('cwin');
      UISound.play('trophy');
      const tier = el('div', { class: 'ctier', text: `${rarity(winItem).name} ${Items.SLOTS[winItem.slot].toLowerCase()}` });
      tier.style.color = rarity(winItem).color;
      const equip = S.button('shirt', 'Equip it', 'gold', async () => {
        try {
          S.took(await api('/api/equip', { [winItem.slot]: winItem.id }));
          S.toast(`Equipped ${winItem.name}.`);
        } catch (err) { S.fail(err); }
        close();
      });
      result.replaceChildren(tier, el('div', { class: 'cname', text: winItem.name }),
        el('div', { class: 'row center' }, equip, S.button(null, 'Close', 'alt', close)));
      equip.focus();
    }, 3300);
  }

  let opening = false;
  async function openCrate(free) {
    if (opening) return;
    opening = true;
    try {
      const reply = S.took(await api('/api/crate', { free }));
      crateShow(reply.item);
    } catch (err) {
      S.fail(err);
    }
    opening = false;
  }

  /* -------------------------------------------------------------------- page */

  function streakPanel(user) {
    const daily = user.daily;
    const streak = daily.streak || 0;
    const lit = daily.ready ? streak % 7 : ((streak - 1) % 7) + 1;
    const days = el('div', { class: 'sdays' }, user.rewards.streakRewards.map((amount, i) =>
      el('div', { class: 'sday' + (i < lit ? ' got' : daily.ready && i === streak % 7 ? ' today' : '') },
        el('small', { text: `Day ${i + 1}` }), el('b', { text: S.fmt(amount) }))));
    const wait = Math.max(0, daily.nextAt - Date.now());
    const minutes = Math.ceil(wait / 60000);
    const note = daily.ready
      ? `Day ${(streak % 7) + 1} is ready: ${S.fmt(daily.reward)} coins.`
      : `Next one in ${Math.floor(minutes / 60)} h ${minutes % 60} min. Streak: ${streak}.`;
    const claim = S.button('gift', daily.ready ? 'Claim reward' : 'Collected', 'gold', S.claimDaily);
    claim.disabled = !daily.ready;
    return S.panel('Daily streak', days, el('p', { class: 'note', text: note + ' Day seven comes with a free crate.' }), el('div', { class: 'row' }, claim));
  }

  function questPanel(user) {
    const rows = user.rewards.quests.map((q, index) => {
      const ready = !q.claimed && q.n >= q.goal;
      const bar = el('i');
      bar.style.width = Math.min(100, (q.n / q.goal) * 100) + '%';
      const claim = S.button(null, q.claimed ? 'Done' : ready ? 'Claim' : 'Not yet', ready ? 'gold' : 'alt', async () => {
        try {
          const reply = S.took(await api('/api/quest', { index }));
          UISound.play('trophy');
          S.toast(`Claimed ${S.fmt(reply.reward)} coins.${reply.bonus ? ' All three done: free crate.' : ''}`);
          S.render();
        } catch (err) { S.fail(err); }
      });
      claim.disabled = !ready;
      return el('div', { class: 'qrow' }, el('div', { class: 'qic' }, S.icon(q.icon)),
        el('div', { class: 'grow' }, el('b', { text: q.label }), el('div', { class: 'qbar' }, bar),
          el('small', { text: `${S.fmt(q.n)} / ${S.fmt(q.goal)}  ·  ${q.reward} coins` })),
        claim);
    });
    const midnight = new Date();
    midnight.setUTCHours(24, 0, 0, 0);
    const hours = Math.max(1, Math.ceil((midnight - Date.now()) / 3600000));
    return S.panel('Today’s quests', rows, el('p', { class: 'note', text: `New quests in about ${hours} h. Finish all three for a free crate.` }));
  }

  function cratePanel(user) {
    const r = user.rewards;
    const tiers = el('div', { class: 'tiers' }, [60, 28, 10, 2].map((odds, i) => {
      const tag = el('span', { class: 'ttag', text: `${Items.RARITIES[i].name} ${odds}%` });
      tag.style.color = Items.RARITIES[i].color;
      return tag;
    }));
    const paid = S.button('box', `Open for ${r.cratePrice}`, 'alt', () => openCrate(false));
    paid.disabled = user.coins < r.cratePrice;
    const free = S.button('gift', `Open free crate (${r.crates})`, 'gold', () => openCrate(true));
    free.disabled = !r.crates;
    return S.panel('Mystery crates',
      el('p', { class: 'note', text: 'One random cosmetic you do not own yet. The odds are below.' }), tiers, el('div', { class: 'row' }, free, paid));
  }

  function roadPanel(user) {
    const r = user.rewards;
    const first = Math.max(0, Math.floor(r.levelClaimed / 5) - 2);
    const steps = [];
    for (let i = first; i < first + 12; i++) {
      const level = (i + 1) * 5;
      const got = level <= r.levelClaimed;
      const ready = level === r.levelReady;
      const step = el('button', { type: 'button', class: 'rstep ' + (got ? 'got' : ready ? 'ready' : 'lock'), disabled: !ready },
        el('b', { text: `Lv ${level}` }), el('small', { text: got ? 'Claimed' : `${S.fmt(level * 100)} + crate` }));
      step.onclick = async () => {
        try {
          const reply = S.took(await api('/api/level', { level }));
          UISound.play('trophy');
          S.toast(`Claimed ${S.fmt(reply.reward)} coins and a crate.`);
          S.render();
        } catch (err) { S.fail(err); }
      };
      steps.push(step);
    }
    return S.panel('Level road',
      el('p', { class: 'note', text: `Level ${r.level}. ${S.fmt(r.levelEnd - r.xp)} XP to level ${r.level + 1}. XP comes from coins you earn by playing.` }),
      el('div', { class: 'road' }, steps));
  }

  S.pages.rewards = (root) => {
    const user = S.state.user;
    root.append(el('h1', { text: 'Rewards' }), el('p', { class: 'sub', text: 'Streak, quests, crates and levels.' }));
    if (!user) {
      root.append(S.panel('Sign in first', el('p', { class: 'note', text: 'Rewards are saved to your account.' }),
        el('div', { class: 'row' }, S.button('login', 'Sign in', 'gold', () => S.go('account')))));
      return null;
    }
    const panels = [streakPanel(user), questPanel(user), cratePanel(user), roadPanel(user)];
    panels.forEach((p) => p.classList.add('rpan'));
    root.append(el('div', { class: 'rgrid' }, panels));
    S.refresh(false).then(() => {
      // redraw once if quest progress moved since the page data was fetched
      const now = JSON.stringify(S.state.user && S.state.user.rewards);
      if (S.state.route === 'rewards' && now !== JSON.stringify(user.rewards)) S.render();
    });
    return null;
  };

  window.Rewards = { thumb, info, rarity, openCrate };
})();
