'use strict';
/*
 * The Owner Vault's powers. Every one of them is checked here against the
 * account's role, rate limited and written to the audit log. A co-owner can
 * never act on the owner (admin.target refuses).
 */
const live = require('./live');
const admin = require('./admin');
const Maps = require('../public/shared/maps.js');
const { HttpError, cleanText } = require('./util');

const SIZES = [0.5, 1, 1.7, 2.6];
const FX = ['fireworks', 'storm', 'snow'];
const HATCH_REACH = 90;
const VENT_REACH = 80;
const PER_MINUTE = 90;

const used = new Map();   // user -> { count, reset }
function throttle(user) {
  const now = Date.now();
  let e = used.get(user);
  if (!e || e.reset < now) used.set(user, (e = { count: 0, reset: now + 60000 }));
  if (++e.count > PER_MINUTE) throw new HttpError(429, 'Slow down for a moment.');
}

const worldOf = (place) => (place === 'hub' ? Maps.hub() : Maps.casino());
const near = (body, point, reach) => !!point && Math.hypot(body.x - point.x, body.y - point.y) <= reach;

// The actor must be standing in a world.
function me(actor) {
  const c = live.bodyOf(actor);
  if (!c) throw new HttpError(409, 'You need to be in the hub or the casino for that.');
  if (c.hidden) throw new HttpError(409, 'You are still in the vents.');
  return c;
}
// Somebody you are allowed to use a power on, who is in a world right now.
function them(actor, name, { self = false } = {}) {
  const user = admin.target(actor, String(name || ''));
  if (!self) admin.notSelf(actor, user);
  const c = live.bodyOf(user);
  if (!c || c.hidden) throw new HttpError(409, `${user.name} is not in a world right now.`);
  return c;
}

function enter(c) {
  const world = Maps.casino();
  live.warp(c, world.vaultSpawn.x, world.vaultSpawn.y, 'drop', true);
}

const ACTIONS = {
  enter(actor) {
    const c = me(actor);
    const world = Maps.casino();
    if (c.place !== 'casino' || c.vault || !near(c.body, world.hatch, HATCH_REACH)) {
      throw new HttpError(409, 'Stand at the hatch.');
    }
    enter(c);
    return { note: 'entered the vault' };
  },
  exit(actor) {
    const c = me(actor);
    if (!c.vault) throw new HttpError(409, 'You are not in the vault.');
    const out = Maps.casino().vaultExit;
    live.warp(c, out.x, out.y, 'exit', false);
    return { note: 'left the vault' };
  },
  warp(actor, body) {
    const c = me(actor);
    const spot = (worldOf(c.place).spots || []).find((s) => s.id === body.spot);
    if (!spot) throw new HttpError(404, 'No such spot here.');
    live.warp(c, spot.x, spot.y, 'warp', !!spot.vault);
    return { note: 'teleported', detail: spot.name };
  },
  goto(actor, body) {
    const c = me(actor);
    const other = live.bodyOf(admin.find(String(body.name || '')));
    if (!other || other === c || other.hidden) throw new HttpError(409, 'They are not in a world right now.');
    if (other.place !== c.place) {
      // the page moves itself to the other world, then asks again
      return { note: null, place: other.place };
    }
    live.warp(c, other.body.x, other.body.y, 'warp', other.vault);
    return { note: 'went to a player', target: other.user.name };
  },
  bring(actor, body) {
    const c = me(actor);
    const other = them(actor, body.name);
    if (other.place !== c.place) throw new HttpError(409, `${other.user.name} is in the ${other.place}.`);
    if (c.vault && !live.isBoss(other.user)) throw new HttpError(409, 'Only owners can be brought into the vault.');
    live.warp(other, c.body.x, c.body.y, 'bring', c.vault);
    return { note: 'brought a player', target: other.user.name };
  },
  vent(actor, body) {
    const c = me(actor);
    const vents = worldOf(c.place).vents || [];
    const from = vents.find((v) => v.id === body.from);
    if (!from || !near(c.body, from, VENT_REACH)) throw new HttpError(409, 'Stand on a vent.');
    const others = vents.filter((v) => v !== from);
    const to = body.to === 'random' ? others[Math.floor(Math.random() * others.length)] : others.find((v) => v.id === body.to);
    if (!to) throw new HttpError(404, 'No such vent.');
    live.vent(c, from, to);
    return { note: 'used a vent', detail: `${from.name} to ${to.name}` };
  },
  size(actor, body) {
    if (!SIZES.includes(body.size)) throw new HttpError(400, 'Sizes are 0.5, 1, 1.7 and 2.6.');
    const c = them(actor, body.name, { self: true });
    live.setSize(c.user, body.size);
    return { note: 'resized', target: c.user.name, detail: body.size + 'x' };
  },
  speed(actor, body) {
    live.setBoost(me(actor), !!body.on);
    return { note: body.on ? 'turned speed boost on' : 'turned speed boost off' };
  },
  hammer(actor, body) {
    live.setHammer(me(actor), !!body.on);
    return { note: body.on ? 'picked up the ban hammer' : 'put the ban hammer down' };
  },
  slam(actor, body) {
    const c = me(actor);
    if (!c.hammer) throw new HttpError(409, 'You are not holding the hammer.');
    let { x, y } = body;
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.hypot(x - c.body.x, y - c.body.y) > 800) ({ x, y } = c.body);
    live.bodyCast(c, { t: 'slam', id: c.id, x: Math.round(x), y: Math.round(y) }, true);
    return { note: 'swung the ban hammer' };
  },
  smite(actor, body) {
    const caster = me(actor);
    const c = them(actor, body.name);
    if (c.vault && !caster.vault) throw new HttpError(409, 'They are in the vault.');
    live.bodyCast(c, { t: 'smite', id: c.id }, true);
    const user = c.user;
    setTimeout(() => live.kick(user, 'Struck by lightning. You can log back in.'), 1400).unref();
    return { note: 'smote', target: user.name };
  },
  fx(actor, body) {
    const c = me(actor);
    if (!FX.includes(body.kind)) throw new HttpError(400, 'Unknown effect.');
    // from inside the vault the effect stays inside it
    if (c.vault) live.bodyCast(c, { t: 'fx', kind: body.kind }, true);
    else live.broadcast({ t: 'fx', kind: body.kind }, c.place);
    return { note: 'started a world effect', detail: body.kind };
  },
};

function run(actor, action, body) {
  if (!live.isBoss(actor)) throw new HttpError(403, 'Owners only.');
  if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) throw new HttpError(404, 'No such action.');
  throttle(actor);
  const { note, target = '', detail = '', ...result } = ACTIONS[action](actor, body);
  if (note) admin.log(actor, 'vault: ' + note, cleanText(target, 24), cleanText(detail, 80));
  return { ok: true, ...result };
}

module.exports = { run, SIZES, FX };
