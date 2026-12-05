/*
 * The Owner Vault, as the page sees it: the hatch, the stations, the owner
 * toolbar, the ban hammer and the vents. Nothing here decides anything. Every
 * button asks the server, and the server checks the account's role again.
 */
window.VaultUI = (() => {
  'use strict';

  const { el, api } = Net;
  const SIZES = [[0.5, '0.5x'], [1, '1x'], [1.7, '1.7x'], [2.6, '2.6x']];
  let world = null;
  let boss = false;
  let speeding = false;
  let bar = null;
  let frame = null;              // the Mod Menu's frame, while it is open
  let bans = [];
  let bansAsked = 0;

  const fail = (err) => world.toast(err.message, 3.5);

  // Ask the vault to do something. Returns the reply, or null if it was refused.
  async function ask(action, body = {}) {
    try {
      return await api('/api/vault/' + action, body);
    } catch (err) {
      fail(err);
      return null;
    }
  }
  async function staff(action, body, done) {
    try {
      const reply = await api('/api/admin/' + action, body);
      if (done) world.toast(done, 2.5);
      return reply;
    } catch (err) {
      fail(err);
      return null;
    }
  }

  const button = (text, onclick, extra = '') => el('button', {
    type: 'button', class: 'w-button ' + extra, text,
    onclick: () => { SFX.play('select'); onclick(); },
  });
  const close = () => button('Close', () => world.closePanel(), 'quiet');

  /* ============================================================ teleporting */

  async function goTo(name) {
    const reply = await ask('goto', { name });
    if (!reply) return;
    world.closePanel();
    // they are in the other world: go there, and arrive next to them
    if (reply.place) location.href = `/${reply.place}/?goto=${encodeURIComponent(name)}`;
  }

  function spotsPanel() {
    const spots = world.map.spots.map((spot) => button(spot.name, async () => {
      if (await ask('warp', { spot: spot.id })) world.closePanel();
    }, spot.vault ? 'green' : 'quiet'));
    world.openPanel('Teleport', [el('div', { class: 'v-grid' }, spots), el('div', { class: 'w-buttons' }, close())]);
  }

  /* ================================================================ players */

  function sizeChoice(name, current) {
    const select = el('select', { class: 'v-select', 'aria-label': `Size of ${name}` },
      SIZES.map(([value, text]) => el('option', { value: String(value), text })));
    select.value = String(current || 1);
    select.addEventListener('change', async () => {
      if (await ask('size', { name, size: Number(select.value) })) world.toast(`${name}: ${select.value}x`, 2);
    });
    return select;
  }

  async function playersPanel() {
    const list = el('div', { class: 'v-people' }, el('p', { class: 'w-note', text: 'Loading' }));
    world.openPanel('Players', [list, el('div', { class: 'w-buttons' }, button('Refresh', fill, 'quiet'), close())], { wide: true });

    async function fill() {
      const reply = await staff('live', {});
      if (!reply) return;
      const me = world.me;
      const sizeOf = (name) => {
        if (name === me.name) return me.size;
        const body = [...world.others.values()].find((p) => p.name === name);
        return body ? body.size : 1;
      };
      list.replaceChildren(...reply.people.map((p) => {
        const self = p.name === me.name;
        const inWorld = p.place === 'hub' || p.place === 'casino';
        const where = p.vault ? 'Owner Vault' : p.place === 'hub' ? 'Island' : p.place === 'casino' ? 'Casino' : 'Site';
        return el('div', { class: 'v-person' },
          el('div', { class: 'v-who' }, el('b', { text: p.name + (self ? ' (you)' : '') }), el('small', { text: `${where}, ${p.role}${p.frozen ? ', frozen' : ''}` })),
          el('div', { class: 'v-acts' },
            !self && inWorld ? button('Go to', () => goTo(p.name), 'quiet') : null,
            !self && inWorld ? button('Bring', async () => { if (await ask('bring', { name: p.name })) world.toast(`Brought ${p.name}.`, 2); }, 'quiet') : null,
            !self ? button(p.frozen ? 'Unfreeze' : 'Freeze', async () => {
              if (await staff('freeze', { name: p.name, on: !p.frozen }, p.frozen ? 'Unfrozen.' : 'Frozen.')) fill();
            }, 'quiet') : null,
            !self && inWorld ? button('Smite', async () => { if (await ask('smite', { name: p.name })) world.closePanel(); }, 'quiet') : null,
            inWorld ? sizeChoice(p.name, sizeOf(p.name)) : null));
      }));
    }
    fill();
  }

  /* ================================================================ effects */

  function effectsPanel() {
    const go = (kind) => async () => { if (await ask('fx', { kind })) world.closePanel(); };
    world.openPanel('World effects', [
      el('p', { class: 'w-note', text: 'Everyone in this world sees it. From inside the vault it stays in the vault.' }),
      el('div', { class: 'v-grid' }, button('Fireworks', go('fireworks'), 'quiet'), button('Storm', go('storm'), 'quiet'), button('Snow burst', go('snow'), 'quiet')),
      el('div', { class: 'w-buttons' }, close()),
    ]);
  }

  async function toggleSpeed() {
    if (!(await ask('speed', { on: !speeding }))) return;
    speeding = !speeding;
    renderBar();
  }

  /* ================================================================ toolbar */

  function renderBar() {
    if (!boss) {
      if (bar) bar.remove();
      bar = null;
      return;
    }
    if (!bar) {
      bar = el('div', { class: 'v-bar', role: 'toolbar', 'aria-label': 'Owner tools' });
      document.body.append(bar);
    }
    const tool = (text, run, on = false) => el('button', {
      type: 'button', text, class: on ? 'on' : '',
      onclick: (event) => { event.currentTarget.blur(); SFX.play('select'); if (!world.isPanelOpen()) run(); },
    });
    bar.replaceChildren(
      el('span', { text: 'Owner' }),
      tool('Teleport', spotsPanel),
      tool('Players (V)', playersPanel),
      tool('Effects', effectsPanel),
      tool(speeding ? 'Speed on' : 'Speed off', toggleSpeed, speeding));
  }

  /* =============================================================== Mod Menu */

  function modMenu(tab) {
    frame = el('iframe', { class: 'v-frame', src: `/admin/?embed=1#${tab}`, title: 'Mod Menu' });
    world.openPanel('Mod Menu', [
      el('div', { class: 'v-modbar' }, button('Teleport', spotsPanel, 'quiet'), button('Players here', playersPanel, 'quiet'), button('Effects', effectsPanel, 'quiet')),
      frame,
    ], { full: true, onClose: () => { frame = null; bansAsked = 0; } });
  }

  window.addEventListener('message', (event) => {
    if (!frame || event.origin !== location.origin || event.source !== frame.contentWindow || !event.data) return;
    if (event.data.vault === 'close') world.closePanel();
    else if (event.data.vault === 'goto') goTo(String(event.data.name));
  });

  /* ================================================================== vents */

  function ventPanel(from) {
    const send = (to) => async () => {
      world.closePanel();
      await ask('vent', { from, to });
    };
    const others = world.map.vents.filter((v) => v.id !== from);
    world.openPanel('Vents', [
      el('div', { class: 'v-grid' }, others.map((v) => button(v.name, send(v.id), 'quiet')), button('Random', send('random'), 'green')),
      el('div', { class: 'w-buttons' }, close()),
    ]);
  }

  /* ================================================================== hatch */

  function dropIn() {
    const me = world.me;
    if (me.vent) return;
    me.vent = { phase: 'in', at: world.time };   // sink through the hatch
    SFX.play('vent');
    setTimeout(async () => {
      if (!(await ask('enter'))) me.vent = null;
    }, 650);
  }

  /* ============================================================= ban hammer */

  const holding = () => !!world && !!world.me && world.me.hammer;

  function sentence(name) {
    const reason = el('input', { class: 'v-input', maxLength: 200, placeholder: 'Reason (the player sees this)', 'aria-label': 'Reason' });
    const ban = (extra) => async () => {
      if (!reason.value.trim()) { reason.focus(); world.toast('Give a reason first.', 2.5); return; }
      if (await staff('ban', { name, reason: reason.value, ...extra }, `${name} is banned.`)) {
        bansAsked = 0;
        world.closePanel();
      }
    };
    reason.addEventListener('keydown', (event) => event.stopPropagation());
    world.openPanel(name, [
      reason,
      el('div', { class: 'v-grid' },
        button('Kick', async () => { if (await staff('kick', { name }, `${name} was kicked.`)) world.closePanel(); }, 'quiet'),
        button('Ban 1 hour', ban({ minutes: 60 }), 'quiet'),
        button('Ban 1 day', ban({ minutes: 1440 }), 'quiet'),
        button('Ban 1 week', ban({ minutes: 10080 }), 'quiet'),
        button('Ban forever', ban({ forever: true }), 'quiet')),
      el('div', { class: 'w-buttons' }, close()),
    ]);
  }

  // A click while holding the hammer: on a player it swings and opens the menu.
  function click(x, y) {
    if (!holding()) return false;
    let hit = null;
    for (const p of world.others.values()) {
      const size = p.size || 1;
      if (Math.abs(x - p.x) < 26 * size && y > p.y - 62 * size && y < p.y + 8 && (!hit || p.y > hit.y)) hit = p;
    }
    if (!hit) return false;
    const name = hit.name;
    ask('slam', { x: hit.x, y: hit.y }).then((reply) => {
      if (reply) setTimeout(() => sentence(name), 420);
    });
    return true;
  }

  /* ================================================================== using */

  async function use(thing) {
    const { action } = thing;
    if (!boss) {
      world.toast('Locked.', 2);
      return;
    }
    if (action === 'hatch') dropIn();
    else if (action === 'vaultexit') ask('exit');
    else if (action === 'modmenu') modMenu('players');
    else if (action === 'treasury') modMenu('treasury');
    else if (action === 'banboard') modMenu('bans');
    else if (action === 'vent') ventPanel(thing.vent);
    else if (action === 'hammer') {
      const on = !world.me.hammer;
      if (await ask('hammer', { on })) world.toast(on ? 'Ban hammer in hand. Click a player to use it.' : 'Hammer back on the stand.', 3);
    }
  }

  /* ============================================================ ban board */

  async function readBans() {
    bansAsked = Date.now();
    try {
      bans = (await api('/api/admin/bans', {})).bans;
    } catch { /* not staff any more */ }
  }

  function drawBans(g, o) {
    if (!boss) return;
    if (Date.now() - bansAsked > 10000) readBans();
    if (!bans.length) {
      Art.label(g, 'Nobody', o.x, o.y - 62, { size: 12, fill: '#c8b0b4', outline: 0 });
      return;
    }
    bans.slice(0, 4).forEach((ban, i) => {
      Art.label(g, ban.name, o.x - 55, o.y - 78 + i * 16, { size: 11, align: 'left', fill: '#ffffff', outline: 0 });
      Art.label(g, ban.until ? 'timed' : 'forever', o.x + 55, o.y - 78 + i * 16, { size: 10, align: 'right', fill: '#c8a0a4', outline: 0 });
    });
    if (bans.length > 4) Art.label(g, `and ${bans.length - 4} more`, o.x, o.y - 17, { size: 9, fill: '#c8a0a4', outline: 0 });
  }

  /* ================================================================= hooks */

  return {
    init(engine) { world = engine; },
    welcome(m) {
      boss = !!m.boss;
      speeding = false;
      renderBar();
    },
    role(isBoss) {
      boss = isBoss;
      if (!boss) speeding = false;
      if (!boss && frame) world.closePanel();
      renderBar();
    },
    warped(m) {
      const me = world.me;
      me.vent = null;
      if (m.reason === 'ventOut') {
        me.vent = { phase: 'out', at: world.time };
      } else if (m.reason === 'vent') {
        me.vent = { phase: 'in', at: world.time };
      } else if (m.reason === 'drop') {
        me.drop = world.time;
        const wipe = el('div', { class: 'v-wipe' });
        document.body.append(wipe);
        setTimeout(() => wipe.remove(), 900);
        setTimeout(() => {
          SFX.play('slam', 0.7);
          world.shake(7, 0.35);
          world.burst(me.x, me.y - 4, '#a89890', 14);
        }, 520);
      } else {
        SFX.play('area');
      }
    },
    key(event) {
      if (!boss || event.code !== 'KeyV' || event.repeat) return false;
      playersPanel();
      return true;
    },
    click,
    use,
    drawBans,
    hammerTaken: () => !!world && !!world.me && (world.me.hammer || [...world.others.values()].some((p) => p.hammer)),
  };
})();
