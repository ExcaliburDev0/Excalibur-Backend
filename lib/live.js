'use strict';
/*
 * Everything that happens live over the WebSocket: who is online and where,
 * walking in the two worlds, chat, announcements, polls and live events.
 *
 * Anything said about a body goes through bodyCast() or canSee(): people in the
 * Owner Vault are never described to anyone below co-owner.
 */
const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');
const Maps = require('../public/shared/maps.js');
const store = require('./store');
const coins = require('./coins');
const accounts = require('./accounts');
const catalog = require('./catalog');
const progress = require('./progress');
const casino = require('./casino');
const { HttpError, cleanText, newId } = require('./util');

const SPEED = 210;          // walking, world pixels per second
const SPRINT = 1.6;         // Shift multiplies the speed by this
const PICKUP_RADIUS = 32;
const WORLDS = { hub: Maps.hub, casino: Maps.casino };
const CASINO_GAMES = [...casino.NAMES];
const BOOST = 1.9;          // staff speed boost

const conns = new Map();    // id -> connection
const chatLog = [];         // latest messages, for the admin panel
const drops = new Map();    // id -> coin lying in the hub
const bigWins = [];         // latest big casino wins, for the screens and ticker
let nextId = 1;

/* ----------------------------------------------------------------- sending */

function send(c, message) {
  if (c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(message));
}
// place null means everyone online, on any page
function broadcast(message, place = null, exceptId = 0) {
  const text = JSON.stringify(message);
  for (const c of conns.values()) {
    if (c.id !== exceptId && (!place || c.place === place) && c.ws.readyState === WebSocket.OPEN) c.ws.send(text);
  }
}
const isBoss = (user) => accounts.RANK[user.role] >= accounts.RANK.coowner;
// May this connection be told anything about that body?
const canSee = (viewer, target) => viewer === target || (!target.hidden && (!target.vault || isBoss(viewer.user)));
function bodyCast(c, message, includeSelf = false) {
  const text = JSON.stringify(message);
  for (const o of conns.values()) {
    if (o.place !== c.place || (!includeSelf && o === c) || !canSee(o, c)) continue;
    if (o.ws.readyState === WebSocket.OPEN) o.ws.send(text);
  }
}
const inRect = (r, x, y) => !!r && x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1;
const zonesOf = (place) => (WORLDS[place] ? WORLDS[place]().zones || {} : {});
const mayEnterHigh = (user) => user.coins >= casino.HIGH.entry || isBoss(user);

const connsOf = (user) => [...conns.values()].filter((c) => c.user === user);
const sendUser = (user, message) => connsOf(user).forEach((c) => send(c, message));
const bodyOf = (user) => connsOf(user).find((c) => c.body) || null;
coins.onChange(sendUser);

const lookOf = (c) => ({
  id: c.id, role: c.user.role, color: c.user.color, hat: c.user.hat, trail: c.user.trail, wear: c.user.wear || {},
  size: c.size, hammer: c.hammer,
});
const describe = (c) => ({
  ...lookOf(c), name: c.user.name, x: c.body.x, y: c.body.y, fx: c.body.fx, fy: c.body.fy, frozen: c.user.frozen,
});

function lookChanged(user) {
  const c = bodyOf(user);
  if (c) bodyCast(c, { t: 'look', ...lookOf(c) }, true);
}

/* ------------------------------------------------------------- join, leave */

function remove(c) {
  if (!conns.delete(c.id)) return;
  c.user.lastSeen = new Date().toISOString();
  store.saveSoon();
  if (c.body && !c.hidden) bodyCast(c, { t: 'leave', id: c.id });
}

function closeConn(c, code, reason) {
  remove(c);
  c.ws.close(code, reason);
}

function spawnPoint(place, query, user) {
  const world = WORLDS[place]();
  const jitter = () => crypto.randomInt(-24, 25);
  // staff may arrive next to somebody ("teleport")
  const goto = query.get('goto');
  if (goto && accounts.RANK[user.role] >= accounts.RANK.mod) {
    const target = store.users.get(goto.toLowerCase());
    const c = target && bodyOf(target);
    if (c && c.place === place && !c.vault && !c.hidden) return { x: c.body.x, y: c.body.y };
  }
  const base = place === 'hub' && query.get('from') === 'casino' ? world.casinoExit : world.spawn;
  for (let i = 0; i < 20; i++) {
    const p = { x: base.x + jitter() * 2, y: base.y + jitter() };
    if (!world.blocked(p.x, p.y)) return p;
  }
  return { ...base };
}

function add(ws, user, place, query) {
  const world = WORLDS[place];
  if (world) {
    // One body per account: the newer window takes over.
    const old = bodyOf(user);
    if (old) closeConn(old, 4001, 'signed in elsewhere');
  } else {
    const mine = connsOf(user).filter((c) => !c.body);
    if (mine.length >= 8) closeConn(mine[0], 4001, 'too many windows');
  }
  const c = {
    id: nextId++, ws, user, place, game: null, body: null,
    alive: true, tokens: 80, tokenTime: Date.now(), chats: [], lastHop: 0, lastBell: 0, lastEmote: 0,
    vault: false, hidden: false, hammer: false, boost: false, size: user.size || 1, seconds: 0,
  };
  if (world) {
    c.body = { ...spawnPoint(place, query, user), fx: 0, fy: 1, moving: false, dirty: false, budget: SPEED, lastMove: Date.now() };
  }
  conns.set(c.id, c);

  ws.on('pong', () => { c.alive = true; });
  ws.on('error', () => {});
  ws.on('close', () => remove(c));
  ws.on('message', (raw) => receive(c, raw));

  const welcome = { t: 'welcome', id: c.id, place, coins: user.coins, role: user.role, quick: catalog.QUICK_CHAT };
  if (world) {
    Object.assign(welcome, {
      speed: SPEED, sprint: SPRINT,
      you: describe(c),
      players: [...conns.values()].filter((o) => o !== c && o.place === place && o.body && canSee(c, o)).map(describe),
      chat: chatLog.filter((m) => m.place === place && !m.deleted && !m.vault).slice(-12).map((m) => ({ mid: m.mid, name: m.name, text: m.text })),
      drops: place === 'hub' ? [...drops.values()] : [],
      wins: bigWins.slice(-8),
      tables: place === 'casino' ? tableCounts() : {},
      boss: isBoss(user),
    });
  }
  send(c, welcome);
  send(c, { t: 'event', event: eventView() });
  if (store.content.poll) send(c, { t: 'poll', poll: pollView(user) });
  if (world) bodyCast(c, { t: 'join', p: describe(c), fresh: true });
  if (place === 'casino') progress.bump(user, 'casinovisit');
}

/* ---------------------------------------------------------------- messages */

function receive(c, raw) {
  if (conns.get(c.id) !== c) return;
  const now = Date.now();
  c.tokens = Math.min(80, c.tokens + ((now - c.tokenTime) / 1000) * 40);
  c.tokenTime = now;
  if (c.tokens < 1) return;
  c.tokens -= 1;
  let m;
  try { m = JSON.parse(raw); } catch { return; }
  if (!m || typeof m !== 'object') return;
  try {
    if (m.t === 'vote') vote(c.user, m.option);
    else if (!c.body) return;
    else if (m.t === 'move') onMove(c, m);
    else if (m.t === 'chat') say(c, cleanText(m.text, 120));
    else if (m.t === 'quick') say(c, catalog.QUICK_CHAT[m.i] || '');
    else if (c.hidden) return;
    else if (m.t === 'hop') {
      if (now - c.lastHop < 400 || c.user.frozen) return;
      c.lastHop = now;
      bodyCast(c, { t: 'hop', id: c.id });
    } else if (m.t === 'emote') {
      if (now - c.lastEmote < 1500 || c.user.frozen || typeof m.id !== 'string' || !progress.owns(c.user, 'emote', m.id)) return;
      c.lastEmote = now;
      bodyCast(c, { t: 'emote', id: c.id, emote: m.id }, true);
    } else if (m.t === 'bell' && c.place === 'hub') {
      if (now - c.lastBell < 1500) return;
      c.lastBell = now;
      bodyCast(c, { t: 'bell', id: c.id });
    } else if (m.t === 'at' && c.place === 'casino') {
      c.game = CASINO_GAMES.includes(m.game) ? m.game : null;
    }
  } catch (err) {
    if (err instanceof HttpError) send(c, { t: 'notice', text: err.message });
    else console.error(err);
  }
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

// Is this a walk a normal browser could have made: not too fast, not through walls?
function walkable(world, b, x, y) {
  if (x < 0 || y < 0 || x > world.W * world.T || y > world.H * world.T) return false;
  if (world.blocked(b.x, b.y, 7)) return true;         // already wedged: let them out
  const steps = Math.ceil(Math.hypot(x - b.x, y - b.y) / 8);
  for (let i = 1; i < steps; i++) {
    if (world.blocked(b.x + ((x - b.x) * i) / steps, b.y + ((y - b.y) * i) / steps, 7)) return false;
  }
  return !world.blocked(x, y, 10);
}

function onMove(c, m) {
  const b = c.body;
  const { x, y } = m;
  if (!Number.isFinite(x) || !Number.isFinite(y) || c.hidden) return;
  const now = Date.now();
  const top = SPEED * SPRINT * (c.boost ? BOOST : 1);
  b.budget = Math.min(top * 1.2, b.budget + ((now - b.lastMove) / 1000) * top * 1.15);
  b.lastMove = now;
  const distance = Math.hypot(x - b.x, y - b.y);
  const zones = zonesOf(c.place);
  // Nobody walks into or out of the Owner Vault, and the High Limit door checks your balance.
  const wrongVault = zones.vault && inRect(zones.vault, x, y) !== c.vault;
  const wrongHigh = inRect(zones.high, x, y) && !inRect(zones.high, b.x, b.y) && !mayEnterHigh(c.user);
  if (wrongHigh) send(c, { t: 'notice', text: `High Limit: ${casino.HIGH.entry.toLocaleString('en-US')} coins to get in.` });
  if (wrongVault || wrongHigh || (c.user.frozen && distance > 1) || distance > b.budget || !walkable(WORLDS[c.place](), b, x, y)) {
    send(c, { t: 'correct', x: b.x, y: b.y });
    return;
  }
  b.budget -= distance;
  if (c.place === 'hub') collect(c, b.x, b.y, x, y);
  b.x = x;
  b.y = y;
  const unit = (n) => (Number.isFinite(n) ? Math.round(Math.max(-1, Math.min(1, n)) * 100) / 100 : 0);
  b.fx = unit(m.fx);
  b.fy = unit(m.fy);
  b.moving = !!m.m;
  b.dirty = true;
}

/* -------------------------------------------------------------------- chat */

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function filtered(text) {
  for (const word of store.content.filter) {
    text = text.replace(new RegExp(escapeRegex(word), 'giu'), (hit) => '*'.repeat(hit.length));
  }
  return text;
}

function say(c, text) {
  if (!text) return;
  const now = Date.now();
  if (c.user.mutedUntil > now) {
    const minutes = Math.ceil((c.user.mutedUntil - now) / 60000);
    throw new HttpError(403, `You are muted for ${minutes} more minute${minutes === 1 ? '' : 's'}.`);
  }
  c.chats = c.chats.filter((time) => now - time < 8000);
  if (c.chats.length >= 5) throw new HttpError(429, 'Easy there. Wait a moment before chatting again.');
  c.chats.push(now);
  const entry = { mid: newId(), t: now, name: c.user.name, place: c.place, text: filtered(text), deleted: false, vault: c.vault };
  chatLog.push(entry);
  if (chatLog.length > 200) chatLog.shift();
  bodyCast(c, { t: 'chat', mid: entry.mid, id: c.id, name: entry.name, text: entry.text }, true);
  progress.bump(c.user, 'chat3');
}

function deleteMessage(mid) {
  const entry = chatLog.find((m) => m.mid === mid);
  if (!entry || entry.deleted) throw new HttpError(404, 'That message is gone already.');
  entry.deleted = true;
  broadcast({ t: 'chatDelete', mid }, entry.place);
  return entry;
}

/* ----------------------------------------------------------- announcements */

function announce(text, at, by) {
  const a = { id: newId(), text, at, by, sent: false, created: Date.now() };
  store.content.announcements.push(a);
  store.content.announcements = store.content.announcements.slice(-50);
  sendDue();
  store.saveContent();
  return a;
}

function sendDue() {
  let changed = false;
  for (const a of store.content.announcements) {
    if (a.sent || a.at > Date.now()) continue;
    a.sent = true;
    changed = true;
    broadcast({ t: 'announce', id: a.id, text: a.text });
  }
  if (changed) store.saveContent();
}

function deleteAnnouncement(id) {
  const list = store.content.announcements;
  const index = list.findIndex((a) => a.id === id);
  if (index < 0) throw new HttpError(404, 'No such announcement.');
  const [gone] = list.splice(index, 1);
  store.saveContent();
  broadcast({ t: 'announceDelete', id });
  return gone;
}

/* ------------------------------------------------------------------- polls */

function pollView(user, poll = store.content.poll) {
  if (!poll) return null;
  const counts = poll.options.map(() => 0);
  for (const i of Object.values(poll.votes)) counts[i] += 1;
  const mine = user ? poll.votes[user.name.toLowerCase()] : undefined;
  return {
    id: poll.id, question: poll.question, options: poll.options, counts,
    total: counts.reduce((a, b) => a + b, 0), myVote: mine === undefined ? null : mine,
  };
}

const sendPoll = () => conns.forEach((c) => send(c, { t: 'poll', poll: pollView(c.user) }));

function startPoll(question, options) {
  if (store.content.poll) throw new HttpError(409, 'End the running poll first.');
  store.content.poll = { id: newId(), question, options, votes: {}, started: Date.now() };
  store.saveContent();
  sendPoll();
}

function vote(user, option) {
  const poll = store.content.poll;
  if (!poll) throw new HttpError(409, 'That poll has ended.');
  if (!Number.isInteger(option) || option < 0 || option >= poll.options.length) return;
  const key = user.name.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(poll.votes, key)) return; // one vote each
  poll.votes[key] = option;
  store.saveContent();
  sendPoll();
}

function endPoll() {
  const poll = store.content.poll;
  if (!poll) throw new HttpError(409, 'No poll is running.');
  store.content.poll = null;
  store.content.lastPoll = poll;
  store.saveContent();
  conns.forEach((c) => send(c, { t: 'pollEnd', poll: pollView(c.user, poll) }));
}

/* ------------------------------------------------------------- live events */

const EVENT_TYPES = ['double', 'rain', 'party', 'drop', 'jackpot'];

function eventView() {
  const e = store.content.event;
  return e && e.endsAt > Date.now() ? { id: e.id, type: e.type, left: e.endsAt - Date.now(), spot: e.spot || null } : null;
}

function addCoins(list) {
  for (const coin of list) drops.set(coin.id, coin);
  if (list.length) broadcast({ t: 'drop', coins: list }, 'hub');
}
function removeCoins(ids, by = 0) {
  const gone = ids.filter((id) => drops.delete(id));
  if (gone.length) broadcast({ t: 'dropGone', ids: gone, by }, 'hub');
}

// A random walkable point within `spread` pixels of (x, y), or null.
function openSpot(x, y, spread) {
  const world = Maps.hub();
  for (let i = 0; i < 30; i++) {
    const angle = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * spread;
    const p = { x: Math.round(x + Math.cos(angle) * r), y: Math.round(y + Math.sin(angle) * r) };
    if (!world.blocked(p.x, p.y, 15)) return p;
  }
  return null;
}

function startEvent(type, seconds, by, extra = {}) {
  if (!EVENT_TYPES.includes(type)) throw new HttpError(400, 'Unknown event.');
  if (eventView()) throw new HttpError(409, 'End the running event first.');
  let pile = [];
  if (type === 'drop') {
    const { x, y, total } = extra;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !openSpot(x, y, 60)) {
      throw new HttpError(400, 'Pick a spot where people can walk.');
    }
    const pieces = Math.min(60, Math.ceil(total / 5));
    for (let i = 0; i < pieces; i++) {
      const p = openSpot(x, y, 120) || openSpot(x, y, 60);
      const value = Math.floor(total / pieces) + (i < total % pieces ? 1 : 0);
      if (p) pile.push({ id: newId(), x: p.x, y: p.y, value, kind: 'drop' });
    }
  }
  store.content.event = {
    id: newId(), type, endsAt: Date.now() + seconds * 1000, by,
    spot: type === 'drop' ? { x: extra.x, y: extra.y } : null,
  };
  store.saveContent();
  broadcast({ t: 'event', event: eventView() });
  addCoins(pile);
}

function endEvent() {
  if (!store.content.event) throw new HttpError(409, 'No event is running.');
  store.content.event = null;
  store.saveContent();
  removeCoins([...drops.keys()]);
  broadcast({ t: 'event', event: null });
}

function rain() {
  const e = eventView();
  if (!e || e.type !== 'rain') return;
  const here = [...conns.values()].filter((c) => c.place === 'hub' && c.body && !c.vault && !c.hidden);
  if (!here.length || drops.size >= 60) return;
  const fresh = [];
  for (let i = 0; i < Math.min(4, 1 + Math.floor(here.length / 3)); i++) {
    const target = here[crypto.randomInt(here.length)].body;
    const p = openSpot(target.x, target.y, 420);
    if (p) fresh.push({ id: newId(), x: p.x, y: p.y, value: 5, kind: 'rain', expires: Date.now() + 20000 });
  }
  addCoins(fresh);
}

// Coins are picked up only here, from movement the server has already accepted.
function collect(c, ax, ay, bx, by) {
  for (const coin of drops.values()) {
    if (distanceToSegment(coin.x, coin.y, ax, ay, bx, by) > PICKUP_RADIUS) continue;
    coins.change(c.user, coin.value, coin.kind === 'rain' ? 'coin rain' : 'coin drop');
    removeCoins([coin.id], c.id);
  }
}

/* --------------------------------------------------------------- moderation */

function kick(user, reason = 'A staff member removed you.') {
  for (const c of connsOf(user)) {
    send(c, { t: 'bye', reason });
    closeConn(c, 4004, 'kicked');
  }
}
function ban(user) {
  for (const c of connsOf(user)) {
    send(c, { t: 'bye', reason: accounts.banMessage(user.ban) });
    closeConn(c, 4005, 'banned');
  }
}
const logout = (user) => connsOf(user).forEach((c) => closeConn(c, 4003, 'logged out'));

function freeze(user, on) {
  user.frozen = on;
  store.saveUsers();
  sendUser(user, { t: 'frozen', on });
  const c = bodyOf(user);
  if (c) bodyCast(c, { t: 'frozen', id: c.id, on });
}

// Where everybody is, for the admin panel and the player counts.
function online() {
  const people = new Map();
  for (const c of conns.values()) {
    if (!people.has(c.user)) people.set(c.user, { name: c.user.name, role: c.user.role, frozen: c.user.frozen, place: 'site', game: null, vault: false });
    const p = people.get(c.user);
    if (c.body) { p.place = c.place; p.game = c.game; p.vault = c.vault; } else if (c.place === 'admin' && p.place === 'site') p.place = 'admin';
  }
  return [...people.values()];
}

function counts() {
  const result = {};
  const people = online().filter((p) => !p.vault);
  result.online = people.length;
  for (const p of people) {
    if (p.place === 'hub' || p.place === 'casino') result[p.place] = (result[p.place] || 0) + 1;
    if (p.game) result[p.game] = (result[p.game] || 0) + 1;
  }
  result.slots = (result.slots || 0) + (result.jackpot || 0);
  return result;
}

/* -------------------------------------------------- tables, wins, the site */

// How many people are standing at each casino table right now.
function tableCounts() {
  const result = {};
  for (const table of WORLDS.casino().tables || []) {
    let n = 0;
    for (const c of conns.values()) {
      if (c.place === 'casino' && c.body && !c.vault && !c.hidden && Math.hypot(c.body.x - table.x, c.body.y - table.y) <= table.r) n += 1;
    }
    if (n) result[table.id] = n;
  }
  return result;
}

function inHighRoom(user) {
  const c = bodyOf(user);
  return !!c && c.place === 'casino' && inRect(zonesOf('casino').high, c.body.x, c.body.y);
}

// Announced a few seconds late, so it never spoils the reveal on screen.
function bigWin(user, game, payout) {
  const c = bodyOf(user);
  if (c && c.vault) return;
  setTimeout(() => {
    const win = { name: user.name, game, payout, t: Date.now() };
    bigWins.push(win);
    if (bigWins.length > 20) bigWins.shift();
    broadcast({ t: 'bigwin', win }, 'casino');
    broadcast({ t: 'bigwin', win }, 'hub');
  }, 3500).unref();
}

const isOnline = (user) => connsOf(user).length > 0;

/* --------------------------------------------- staff powers (see vault.js) */

// Move a body somewhere the server chooses, and tell its owner and everyone who may know.
function warp(c, x, y, reason, vault = false) {
  const wasVault = c.vault;
  const b = c.body;
  if (wasVault !== vault) {
    // whoever is about to lose sight of this body is told it left
    if (vault) {
      for (const o of conns.values()) if (o !== c && o.place === c.place && !isBoss(o.user)) send(o, { t: 'leave', id: c.id });
    }
    c.vault = vault;
    c.game = null;
  }
  Object.assign(b, { x, y, moving: false, dirty: false, budget: SPEED, lastMove: Date.now() });
  send(c, { t: 'warp', x, y, reason, vault });
  if (c.hidden) return;
  if (wasVault && !vault) {
    for (const o of conns.values()) {
      if (o !== c && o.place === c.place) send(o, isBoss(o.user) ? { t: 'moved', id: c.id, x, y } : { t: 'join', p: describe(c), fresh: false });
    }
  } else {
    bodyCast(c, { t: 'moved', id: c.id, x, y });
  }
}

// Into a floor vent: seen going in, gone for a moment, then out of another one.
function vent(c, from, to) {
  warp(c, from.x, from.y, 'vent', c.vault);
  bodyCast(c, { t: 'vent', id: c.id, x: from.x, y: from.y, phase: 'in' }, true);
  bodyCast(c, { t: 'leave', id: c.id });
  c.hidden = true;
  setTimeout(() => {
    if (conns.get(c.id) !== c) return;
    c.hidden = false;
    Object.assign(c.body, { x: to.x, y: to.y, budget: SPEED, lastMove: Date.now() });
    send(c, { t: 'warp', x: to.x, y: to.y, reason: 'ventOut', vault: c.vault });
    bodyCast(c, { t: 'join', p: describe(c), fresh: false });
    bodyCast(c, { t: 'vent', id: c.id, x: to.x, y: to.y, phase: 'out' }, true);
  }, 1800);
}

function setSize(user, size) {
  user.size = size;          // not saved: a restart puts everyone back
  const c = bodyOf(user);
  if (c) {
    c.size = size;
    lookChanged(user);
  }
}
function setBoost(c, on) {
  c.boost = on;
  send(c, { t: 'boost', mult: on ? BOOST : 1 });
}
function setHammer(c, on) {
  c.hammer = on;
  lookChanged(c.user);
}

// Called after a promotion or demotion.
function roleChanged(user) {
  for (const c of connsOf(user)) {
    if (!c.body || isBoss(user)) continue;
    c.hammer = false;
    if (c.boost) setBoost(c, false);
    if (c.vault) {
      const world = WORLDS[c.place]();
      const out = world.vaultExit || world.spawn;
      warp(c, out.x, out.y, 'ejected', false);
    }
  }
  // someone who has just become co-owner starts seeing who is already down there
  if (isBoss(user)) {
    for (const c of connsOf(user)) {
      if (!c.body) continue;
      for (const o of conns.values()) {
        if (o !== c && o.body && o.vault && !o.hidden && o.place === c.place) send(c, { t: 'join', p: describe(o), fresh: false });
      }
    }
  }
  // someone who lost co-owner must stop seeing whoever is in the vault
  if (!isBoss(user)) {
    for (const c of connsOf(user)) {
      for (const o of conns.values()) if (o !== c && o.body && o.vault && o.place === c.place) send(c, { t: 'leave', id: o.id });
    }
  }
}

/* ------------------------------------------------------------------ server */

function attach(server, sameOrigin) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048 });
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {});
    let url;
    try { url = new URL(req.url, 'http://x'); } catch { socket.destroy(); return; }
    if (url.pathname !== '/ws' || !sameOrigin(req)) { socket.destroy(); return; }
    const user = accounts.userFor(req);
    const place = url.searchParams.get('place') || 'site';
    if (!user || !['hub', 'casino', 'site', 'admin'].includes(place)) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => add(ws, user, place, url.searchParams));
  });

  // share everyone's movement 15 times a second
  setInterval(() => {
    for (const place of ['hub', 'casino']) {
      const open = [];       // everyone may know about these
      const all = [];        // plus the vault, for co-owners and the owner
      for (const c of conns.values()) {
        if (c.place !== place || !c.body || !c.body.dirty || c.hidden) continue;
        c.body.dirty = false;
        const row = [c.id, Math.round(c.body.x), Math.round(c.body.y), c.body.fx, c.body.fy, c.body.moving ? 1 : 0];
        all.push(row);
        if (!c.vault) open.push(row);
      }
      if (!all.length) continue;
      const forAll = JSON.stringify({ t: 'state', p: all });
      const forOpen = open.length ? JSON.stringify({ t: 'state', p: open }) : null;
      for (const c of conns.values()) {
        if (c.place !== place || c.ws.readyState !== WebSocket.OPEN) continue;
        const text = isBoss(c.user) ? forAll : forOpen;
        if (text) c.ws.send(text);
      }
    }
  }, 66);

  // the "players at this table" lights
  let lastTables = '{}';
  setInterval(() => {
    const n = tableCounts();
    const now = JSON.stringify(n);
    if (now === lastTables) return;
    lastTables = now;
    broadcast({ t: 'tables', n }, 'casino');
  }, 1500);

  setInterval(() => {
    sendDue();
    const e = store.content.event;
    if (e && e.endsAt <= Date.now()) endEvent();
    const old = [...drops.values()].filter((coin) => coin.expires && coin.expires < Date.now()).map((coin) => coin.id);
    removeCoins(old);
  }, 500);
  setInterval(rain, 600);

  // drop silent connections, and count play time
  setInterval(() => {
    for (const c of conns.values()) {
      if (!c.alive) { c.ws.terminate(); continue; }
      c.alive = false;
      c.ws.ping();
    }
    for (const user of new Set([...conns.values()].map((c) => c.user))) accounts.countActivity(user, 30);
    for (const c of conns.values()) {
      if (!c.body) continue;
      c.seconds += 30;
      if (c.seconds >= 60) {
        c.seconds -= 60;
        progress.bump(c.user, 'time10');
      }
    }
  }, 30000);

  // A coin drop cannot be restored after a restart, so it ends.
  if (store.content.event && store.content.event.type === 'drop') store.content.event = null;
}

module.exports = {
  attach, broadcast, sendUser, bodyOf, lookChanged, online, counts, chatLog,
  deleteMessage, announce, deleteAnnouncement, startPoll, endPoll, vote, pollView,
  startEvent, endEvent, eventView, kick, ban, logout, freeze, send,
  filtered, isOnline, inHighRoom, bigWin, roleChanged, warp, vent, setSize, setBoost, setHammer,
  bodyCast, canSee, inRect, isBoss,
};
