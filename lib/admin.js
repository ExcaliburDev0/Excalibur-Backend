'use strict';
/*
 * The staff panel's actions. Every request is checked here on the server:
 * your role must be high enough, and you cannot act on someone of your own
 * rank or higher (the owner can act on anyone).
 */
const crypto = require('crypto');
const store = require('./store');
const coins = require('./coins');
const accounts = require('./accounts');
const casino = require('./casino');
const community = require('./community');
const Items = require('../public/shared/items.js');
const live = require('./live');
const { HttpError, DAY, cleanText, whole, newId, dayKey } = require('./util');

const { RANK } = accounts;

// The lowest role allowed to use each action. Change who can do what here.
// Anything that creates coins is for the owner only.
const NEEDS = {
  players: 'mod', player: 'mod', kick: 'mod', mute: 'mod', unmute: 'mod',
  live: 'mod', freeze: 'mod', chat: 'mod', deleteMessage: 'mod',
  ban: 'admin', unban: 'admin', kickGuests: 'admin', filterAdd: 'admin', filterRemove: 'admin',
  announcements: 'admin', announce: 'admin', announceDelete: 'admin',
  poll: 'admin', pollStart: 'admin', pollEnd: 'admin',
  event: 'admin', eventStart: 'admin', eventEnd: 'admin', stats: 'admin', audit: 'admin',
  inventory: 'mod', bans: 'mod', queue: 'admin', review: 'admin', closeReport: 'admin',
  coins: 'coowner', coinsAll: 'coowner', role: 'coowner', codes: 'coowner', codeCreate: 'coowner', codeDelete: 'coowner',
  treasury: 'coowner', payout: 'coowner',
};
const COIN_EVENTS = ['double', 'rain', 'drop', 'jackpot']; // these create coins: owners only
const isOwner = (actor) => RANK[actor.role] >= RANK.coowner;

function log(actor, action, target = '', detail = '') {
  store.addAudit({ t: Date.now(), by: actor.name, action, target, detail });
}

function find(name) {
  const user = typeof name === 'string' ? store.users.get(name.toLowerCase()) : null;
  if (!user) throw new HttpError(404, 'No such player.');
  return user;
}
// You can only act on people below you. A co-owner can never act on the owner.
function target(actor, name) {
  const user = find(name);
  if (user !== actor && actor.role !== 'owner' && RANK[user.role] >= RANK[actor.role]) {
    throw new HttpError(403, 'You cannot do that to someone of your rank or higher.');
  }
  return user;
}
function notSelf(actor, user) {
  if (actor === user) throw new HttpError(400, 'You cannot do that to yourself.');
}

const summary = (u) => ({
  name: u.name, coins: u.coins, role: u.role, created: u.created, lastSeen: u.lastSeen,
  online: !!live.online().find((p) => p.name === u.name),
  muted: u.mutedUntil > Date.now() ? u.mutedUntil : 0,
  ban: accounts.activeBan(u), frozen: u.frozen,
});

const minutes = (value) => whole(value, 1, 60 * 24 * 365, 'number of minutes');

const ACTIONS = {
  players(actor, body) {
    const q = cleanText(body.query, 16).toLowerCase();
    const all = [...store.users.values()].filter((u) => u.name.toLowerCase().includes(q));
    all.sort((a, b) => String(b.lastSeen).localeCompare(String(a.lastSeen)));
    const names = new Set(live.online().map((p) => p.name));
    return {
      total: all.length,
      players: all.slice(0, 60).map((u) => ({ name: u.name, role: u.role, coins: u.coins, online: names.has(u.name), banned: !!accounts.activeBan(u) })),
    };
  },
  player(actor, body) {
    const u = find(body.name);
    return { player: summary(u), history: [...(store.ledger.get(u.name.toLowerCase()) || [])].reverse() };
  },
  coins(actor, body) {
    const u = target(actor, body.name);
    const amount = whole(body.amount, -1e9, 1e9, 'amount');
    if (!amount) throw new HttpError(400, 'Enter an amount.');
    const delta = Math.max(amount, -u.coins); // taking stops at zero
    coins.change(u, delta, amount > 0 ? 'gift from staff' : 'removed by staff', actor.name);
    log(actor, delta > 0 ? 'gave coins' : 'took coins', u.name, String(Math.abs(delta)));
    return { player: summary(u) };
  },
  coinsAll(actor, body) {
    const amount = whole(body.amount, 1, 1e6, 'amount');
    const names = new Set(live.online().map((p) => p.name)
      .filter((n) => actor.role === 'owner' || n === actor.name || find(n).role !== 'owner'));
    for (const name of names) coins.change(find(name), amount, 'gift to everyone online', actor.name);
    log(actor, 'gave coins to everyone online', `${names.size} players`, String(amount));
    return { count: names.size };
  },
  role(actor, body) {
    const u = target(actor, body.name);
    notSelf(actor, u);
    const choices = actor.role === 'owner' ? ['player', 'mod', 'admin', 'coowner'] : ['player', 'mod', 'admin'];
    if (!choices.includes(body.role)) throw new HttpError(400, `Choose one of: ${choices.join(', ')}.`);
    u.role = body.role;
    store.saveUsers();
    live.roleChanged(u);
    live.lookChanged(u);
    live.sendUser(u, { t: 'role', role: u.role });
    log(actor, 'changed role', u.name, body.role);
    return { player: summary(u) };
  },
  kick(actor, body) {
    const u = target(actor, body.name);
    notSelf(actor, u);
    live.kick(u);
    log(actor, 'kicked', u.name);
    return { player: summary(u) };
  },
  kickGuests(actor) {
    // "Guests" are everyone without a staff role.
    const guests = live.online().filter((p) => p.role === 'player');
    for (const p of guests) live.kick(find(p.name));
    log(actor, 'kicked all guests', `${guests.length} players`);
    return { count: guests.length };
  },
  mute(actor, body) {
    const u = target(actor, body.name);
    notSelf(actor, u);
    const length = minutes(body.minutes);
    u.mutedUntil = Date.now() + length * 60000;
    store.saveUsers();
    live.sendUser(u, { t: 'notice', text: `You have been muted for ${length} minutes.` });
    log(actor, 'muted', u.name, `${length} min`);
    return { player: summary(u) };
  },
  unmute(actor, body) {
    const u = target(actor, body.name);
    notSelf(actor, u);
    u.mutedUntil = 0;
    store.saveUsers();
    live.sendUser(u, { t: 'notice', text: 'You can chat again.' });
    log(actor, 'unmuted', u.name);
    return { player: summary(u) };
  },
  ban(actor, body) {
    const u = target(actor, body.name);
    notSelf(actor, u);
    if (u.role === 'owner') throw new HttpError(403, 'The owner cannot be banned.');
    const length = body.forever ? 0 : minutes(body.minutes);
    const reason = cleanText(body.reason, 200);
    if (!reason) throw new HttpError(400, 'Give a reason.');
    u.ban = { until: length ? Date.now() + length * 60000 : 0, reason, by: actor.name, at: Date.now() };
    live.ban(u);
    accounts.endSessions(u);
    store.saveUsers();
    log(actor, 'banned', u.name, `${length ? length + ' min' : 'forever'}: ${reason}`);
    return { player: summary(u) };
  },
  unban(actor, body) {
    const u = target(actor, body.name);
    notSelf(actor, u);
    u.ban = null;
    store.saveUsers();
    log(actor, 'unbanned', u.name);
    return { player: summary(u) };
  },
  live(actor) {
    // people in the Owner Vault do not show up for anyone below co-owner
    return { people: live.online().filter((p) => !p.vault || isOwner(actor)) };
  },
  inventory(actor, body) {
    const u = find(body.name);
    const items = [];
    for (const slot of Object.keys(Items.SLOTS)) {
      for (const id of u.owned[slot] || []) {
        const item = Items.get(slot, id);
        if (item && item.price) items.push({ slot, name: item.name });
      }
    }
    const custom = (store.content.community || []).filter((c) => (u.owned.custom || []).includes(c.id)).map((c) => ({ slot: c.slot, name: c.name + ' (community)' }));
    return {
      name: u.name, crates: u.crates, xp: u.xp, games: u.owned.game, items: [...items, ...custom],
      wearing: { color: u.color, hat: u.hat, trail: u.trail, ...u.wear },
    };
  },
  bans() {
    return {
      bans: [...store.users.values()].filter((u) => accounts.activeBan(u))
        .map((u) => ({ name: u.name, until: u.ban.until, reason: u.ban.reason, by: u.ban.by })),
    };
  },
  queue() {
    return community.queue();
  },
  review(actor, body) {
    const name = community.review(actor, body.id, !!body.approve, body.reason);
    log(actor, body.approve ? 'approved a design' : 'rejected a design', name, cleanText(body.reason, 200));
    return community.queue();
  },
  closeReport(actor, body) {
    community.closeReport(body.id);
    log(actor, 'closed a chat report', String(body.id));
    return community.queue();
  },
  treasury() {
    const list = [...store.users.values()];
    const house = store.content.house || {};
    const payouts = store.content.payouts || {};
    return {
      circulation: list.reduce((sum, u) => sum + u.coins, 0),
      accounts: list.length,
      biggest: [...list].sort((a, b) => b.coins - a.coins).slice(0, 10).map((u) => ({ name: u.name, coins: u.coins })),
      games: casino.NAMES.map((game) => {
        const row = house[game] || { rounds: 0, staked: 0, paid: 0 };
        return { game, rounds: row.rounds, staked: row.staked, paid: row.paid, profit: row.staked - row.paid, setting: payouts[game] || 100 };
      }),
    };
  },
  payout(actor, body) {
    if (!casino.NAMES.includes(body.game)) throw new HttpError(404, 'No such game.');
    const percent = whole(body.percent, 80, 102, 'payout setting');
    store.content.payouts = { ...(store.content.payouts || {}), [body.game]: percent };
    store.saveContent();
    log(actor, 'changed a payout', body.game, percent + '%');
    return ACTIONS.treasury();
  },
  freeze(actor, body) {
    const u = target(actor, body.name);
    notSelf(actor, u);
    live.freeze(u, !!body.on);
    log(actor, body.on ? 'froze' : 'unfroze', u.name);
    return { player: summary(u) };
  },
  chat(actor) {
    return { messages: live.chatLog.filter((m) => !m.vault || isOwner(actor)).slice(-120), filter: store.content.filter };
  },
  deleteMessage(actor, body) {
    const entry = live.deleteMessage(body.mid);
    log(actor, 'deleted a message', entry.name, entry.text);
    return {};
  },
  filterAdd(actor, body) {
    const word = cleanText(body.word, 30).toLowerCase();
    if (word.length < 2) throw new HttpError(400, 'Words need at least 2 characters.');
    if (store.content.filter.length >= 500) throw new HttpError(400, 'The filter list is full.');
    if (!store.content.filter.includes(word)) store.content.filter.push(word);
    store.saveContent();
    log(actor, 'added a filter word', '', word);
    return { filter: store.content.filter };
  },
  filterRemove(actor, body) {
    store.content.filter = store.content.filter.filter((w) => w !== body.word);
    store.saveContent();
    log(actor, 'removed a filter word', '', String(body.word));
    return { filter: store.content.filter };
  },
  announcements() {
    return { announcements: [...store.content.announcements].reverse() };
  },
  announce(actor, body) {
    const text = cleanText(body.text, 200);
    if (!text) throw new HttpError(400, 'Write something first.');
    const now = Date.now();
    const at = body.at ? whole(body.at, 0, now + 365 * DAY, 'time') : now;
    live.announce(text, Math.max(at, now), actor.name);
    log(actor, at > now ? 'scheduled an announcement' : 'announced', '', text);
    return ACTIONS.announcements();
  },
  announceDelete(actor, body) {
    const gone = live.deleteAnnouncement(body.id);
    log(actor, 'deleted an announcement', '', gone.text);
    return ACTIONS.announcements();
  },
  poll() {
    return { poll: live.pollView(null), last: store.content.lastPoll ? live.pollView(null, store.content.lastPoll) : null };
  },
  pollStart(actor, body) {
    const question = cleanText(body.question, 120);
    const options = Array.isArray(body.options) ? body.options.map((o) => cleanText(o, 60)).filter(Boolean) : [];
    if (!question || options.length < 2 || options.length > 4) throw new HttpError(400, 'A poll needs a question and 2 to 4 options.');
    live.startPoll(question, options);
    log(actor, 'started a poll', '', question);
    return ACTIONS.poll();
  },
  pollEnd(actor) {
    live.endPoll();
    log(actor, 'ended the poll');
    return ACTIONS.poll();
  },
  event() {
    return { event: live.eventView() };
  },
  eventStart(actor, body) {
    if (COIN_EVENTS.includes(body.type) && !isOwner(actor)) {
      throw new HttpError(403, 'Only the owner can start events that hand out coins.');
    }
    const length = whole(body.seconds, 30, 3600, 'length in seconds');
    const extra = body.type === 'drop' ? { x: body.x, y: body.y, total: whole(body.total, 10, 100000, 'pile size') } : {};
    live.startEvent(body.type, length, actor.name, extra);
    log(actor, 'started an event', body.type, `${length}s${extra.total ? `, ${extra.total} coins` : ''}`);
    return ACTIONS.event();
  },
  eventEnd(actor) {
    const e = live.eventView();
    if (e && COIN_EVENTS.includes(e.type) && !isOwner(actor)) throw new HttpError(403, 'Only the owner can end that event.');
    live.endEvent();
    log(actor, 'ended an event', e ? e.type : '');
    return ACTIONS.event();
  },
  codes() {
    return { codes: [...store.content.codes].reverse().map(({ usedBy, ...c }) => ({ ...c, uses: usedBy.length })) };
  },
  codeCreate(actor, body) {
    let code = cleanText(body.code, 24).toUpperCase();
    if (!code) {
      const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      code = Array.from({ length: 10 }, () => letters[crypto.randomInt(letters.length)]).join('');
    }
    if (!/^[A-Z0-9-]{4,24}$/.test(code)) throw new HttpError(400, 'Codes are 4 to 24 letters, numbers or dashes.');
    if (store.content.codes.some((c) => c.code === code)) throw new HttpError(409, 'That code exists already.');
    const entry = {
      id: newId(), code,
      coins: whole(body.coins, 1, 1e6, 'coin amount'),
      maxUses: whole(body.maxUses, 1, 1e6, 'number of uses'),
      expires: body.hours ? Date.now() + whole(body.hours, 1, 24 * 365, 'number of hours') * 3600000 : 0,
      created: Date.now(), by: actor.name, usedBy: [],
    };
    store.content.codes.push(entry);
    store.saveContent();
    log(actor, 'created a code', code, `${entry.coins} coins, ${entry.maxUses} uses`);
    return { ...ACTIONS.codes(), created: code };
  },
  codeDelete(actor, body) {
    const index = store.content.codes.findIndex((c) => c.id === body.id);
    if (index < 0) throw new HttpError(404, 'No such code.');
    const [gone] = store.content.codes.splice(index, 1);
    store.saveContent();
    log(actor, 'deleted a code', gone.code);
    return ACTIONS.codes();
  },
  stats() {
    const list = [...store.users.values()];
    const week = Array.from({ length: 7 }, (_, i) => dayKey(Date.now() - i * DAY));
    const active = list
      .map((u) => ({ name: u.name, minutes: Math.round(week.reduce((sum, d) => sum + (u.activity[d] || 0), 0) / 60) }))
      .filter((u) => u.minutes > 0)
      .sort((a, b) => b.minutes - a.minutes)
      .slice(0, 10);
    const midnight = new Date().setHours(0, 0, 0, 0);
    return {
      online: live.online().length,
      accounts: list.length,
      newToday: list.filter((u) => Date.parse(u.created) >= midnight).length,
      coins: list.reduce((sum, u) => sum + u.coins, 0),
      active,
    };
  },
  audit(actor) {
    // what happens in the vault is only visible to those who can go there
    const entries = store.audit.filter((e) => isOwner(actor) || !String(e.action).startsWith('vault:'));
    return { entries: entries.slice(-200).reverse() };
  },
};

function run(actor, action, body) {
  if (!Object.prototype.hasOwnProperty.call(NEEDS, action)) throw new HttpError(404, 'No such action.');
  if (RANK[actor.role] < RANK[NEEDS[action]]) throw new HttpError(403, 'Your role does not allow that.');
  return ACTIONS[action](actor, body);
}

// Which actions and coin events this role may use, so the panel can hide the rest.
function allowed(role) {
  return Object.keys(NEEDS).filter((action) => RANK[role] >= RANK[NEEDS[action]]);
}

module.exports = { run, allowed, find, target, notSelf, log };
