'use strict';
const crypto = require('crypto');
const store = require('./store');
const coins = require('./coins');
const Items = require('../public/shared/items.js');
const progress = require('./progress');
const { HttpError, dayKey, DAY } = require('./util');

const COOKIE = 'xcal_session';
const SESSION_MS = 30 * DAY;
const RANK = { player: 0, mod: 1, admin: 2, coowner: 3, owner: 4 };
const isOwnerRank = (user) => RANK[user.role] >= RANK.coowner; // the Owner Vault

const hashPassword = (password, salt) => new Promise((resolve, reject) => {
  crypto.scrypt(password, salt, 64, (err, key) => (err ? reject(err) : resolve(key)));
});
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');
const DUMMY_SALT = crypto.randomBytes(16);
const pendingNames = new Set();

const freeItems = (slot) => Items.freeIn(slot);

// Fills in anything a record is missing, so older data files keep working.
function normalise(u) {
  if (!RANK.hasOwnProperty(u.role)) u.role = 'player';
  if (!Number.isSafeInteger(u.coins) || u.coins < 0) u.coins = 0;
  if (u.hat === 'wizard') u.hat = 'beanie';
  const known = (slot, id) => typeof id === 'string' && (id.startsWith('c:') || !!Items.get(slot, id));
  if (!known('hat', u.hat)) u.hat = 'none';
  if (!known('color', u.color)) u.color = freeItems('color')[0];
  if (!known('trail', u.trail)) u.trail = 'none';
  u.wear = u.wear || {};
  const owned = u.owned || {};
  u.owned = { game: owned.game || [], custom: owned.custom || [] };
  for (const slot of Object.keys(Items.SLOTS)) {
    const current = slot === 'color' ? u.color : slot === 'hat' ? u.hat : slot === 'trail' ? u.trail : u.wear[slot];
    const had = [...(owned[slot] || []), ...freeItems(slot)];
    if (current && !current.startsWith('c:')) had.push(current);   // whatever you were wearing stays yours
    u.owned[slot] = [...new Set(had)];
  }
  u.lastSeen = u.lastSeen || u.created;
  u.daily = u.daily || { last: 0, streak: 0 };
  u.mutedUntil = u.mutedUntil || 0;
  u.ban = u.ban || null;
  u.frozen = !!u.frozen;
  u.activity = u.activity || {};
  u.stats = u.stats || { plays: 0, wins: 0 };
  u.escrow = u.escrow || {};
  u.xp = u.xp || 0;
  u.crates = u.crates || 0;
  u.levelClaimed = u.levelClaimed || 0;
  u.seen = u.seen || {};   // one-time things: tutorial, tour
  u.drafts = u.drafts || [];
  return u;
}

// Games that no longer exist are paid back to whoever bought them.
const REMOVED_GAMES = { 'snack-stack': 500, 'snow-brawl': 800, 'mini-golf': 1200 };

function upgradeAll() {
  for (const u of store.users.values()) normalise(u);
  const list = [...store.users.values()];
  if (list.length && !list.some((u) => u.role === 'owner')) {
    list.sort((a, b) => String(a.created).localeCompare(String(b.created)))[0].role = 'owner';
  }
  // Stakes of rounds that were still running when the server stopped go back.
  for (const u of list) {
    for (const [game, stake] of Object.entries(u.escrow)) {
      delete u.escrow[game];
      coins.change(u, stake, `refund: unfinished ${game} round`);
    }
  }
  for (const u of list) {
    for (const [game, price] of Object.entries(REMOVED_GAMES)) {
      const at = u.owned.game.indexOf(game);
      if (at < 0) continue;
      u.owned.game.splice(at, 1);
      coins.change(u, price, `refund: ${game} was removed`);
    }
  }
  if (list.length) store.saveUsers();
}

function activeBan(u) {
  if (!u.ban) return null;
  if (u.ban.until && u.ban.until <= Date.now()) {
    u.ban = null;
    store.saveSoon();
    return null;
  }
  return u.ban;
}

function banMessage(ban) {
  const until = ban.until ? `until ${new Date(ban.until).toLocaleString('en-US')}` : 'permanently';
  return `This account is banned ${until}. Reason: ${ban.reason}`;
}

async function register(name, password) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9_]{3,16}$/.test(name)) {
    throw new HttpError(400, 'Names are 3 to 16 letters, numbers or underscores.');
  }
  checkPassword(password);
  const key = name.toLowerCase();
  if (store.users.has(key) || pendingNames.has(key)) throw new HttpError(409, 'That name is taken.');
  pendingNames.add(key);
  try {
    const salt = crypto.randomBytes(16);
    const hash = await hashPassword(password, salt);
    const free = freeItems('color');
    const user = normalise({
      name,
      salt: salt.toString('hex'),
      hash: hash.toString('hex'),
      coins: 0,
      color: free[crypto.randomInt(free.length)],
      hat: 'none',
      created: new Date().toISOString(),
      lastSeen: new Date().toISOString(),
    });
    if (store.users.size === 0) user.role = 'owner';   // the first account runs the place
    store.users.set(key, user);
    store.saveUsers();
    return user;
  } finally {
    pendingNames.delete(key);
  }
}

function checkPassword(password) {
  if (typeof password !== 'string' || password.length < 6 || password.length > 100) {
    throw new HttpError(400, 'Passwords need 6 to 100 characters.');
  }
}

async function verify(user, password) {
  if (typeof password !== 'string' || password.length > 100) return false;
  // Hash even when the name is unknown, so timing does not reveal which names exist.
  const hash = await hashPassword(password, user ? Buffer.from(user.salt, 'hex') : DUMMY_SALT);
  return !!user && crypto.timingSafeEqual(hash, Buffer.from(user.hash, 'hex'));
}

async function login(name, password) {
  const user = typeof name === 'string' ? store.users.get(name.toLowerCase()) : undefined;
  if (!(await verify(user, password))) throw new HttpError(401, 'Wrong name or password.');
  const ban = activeBan(user);
  if (ban) throw new HttpError(403, banMessage(ban));
  return user;
}

async function changePassword(user, current, next, keepToken) {
  if (!(await verify(user, current))) throw new HttpError(403, 'Your current password is wrong.');
  checkPassword(next);
  const salt = crypto.randomBytes(16);
  user.hash = (await hashPassword(next, salt)).toString('hex');
  user.salt = salt.toString('hex');
  endSessions(user, keepToken);   // sign out everywhere else
  store.saveUsers();
}

function readToken(req) {
  const match = /(?:^|;\s*)xcal_session=([a-f0-9]{64})/.exec(req.headers.cookie || '');
  return match ? match[1] : null;
}

function userFor(req) {
  const token = readToken(req);
  if (!token) return null;
  const session = store.sessions.get(sha256(token));
  if (!session || session.expires < Date.now()) return null;
  const user = store.users.get(session.key);
  if (!user || activeBan(user)) return null;
  return user;
}

function cookie(req, value, maxAgeSeconds) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure}`;
}

function startSession(req, res, user) {
  const token = crypto.randomBytes(32).toString('hex');
  store.sessions.set(sha256(token), { key: user.name.toLowerCase(), expires: Date.now() + SESSION_MS });
  user.lastSeen = new Date().toISOString();
  store.saveUsers();
  res.setHeader('Set-Cookie', cookie(req, token, SESSION_MS / 1000));
}

function endSession(req, res) {
  const token = readToken(req);
  if (token) store.sessions.delete(sha256(token));
  store.saveSoon();
  res.setHeader('Set-Cookie', cookie(req, '', 0));
}

function endSessions(user, keepToken) {
  const key = user.name.toLowerCase();
  const keep = keepToken ? sha256(keepToken) : null;
  for (const [id, s] of store.sessions) if (s.key === key && id !== keep) store.sessions.delete(id);
}

// What a player may know about their own account.
const publicUser = (u) => ({
  name: u.name, coins: u.coins, role: u.role, color: u.color, hat: u.hat, trail: u.trail,
  owned: u.owned, wear: u.wear, created: u.created, mutedUntil: u.mutedUntil, stats: u.stats,
  daily: coins.dailyInfo(u), rewards: progress.view(u), seen: u.seen,
});

// Called once a minute for everyone online.
function countActivity(user, seconds) {
  const today = dayKey();
  user.activity[today] = (user.activity[today] || 0) + seconds;
  for (const day of Object.keys(user.activity)) if (day < dayKey(Date.now() - 8 * DAY)) delete user.activity[day];
  user.lastSeen = new Date().toISOString();
  store.saveSoon();
}

module.exports = {
  RANK, isOwnerRank, register, login, changePassword, userFor, readToken, startSession, endSession, endSessions,
  publicUser, upgradeAll, activeBan, banMessage, countActivity,
};
