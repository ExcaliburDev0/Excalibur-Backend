'use strict';
/*
 * Excalibur: one Node.js server for the site, the worlds, the casino and the
 * staff panel. The server is the only thing that ever changes a coin balance.
 *
 *   npm start                          run it
 *   node server.js --make-owner NAME   make an existing account the owner
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const store = require('./lib/store');
const coins = require('./lib/coins');
const accounts = require('./lib/accounts');
const live = require('./lib/live');
const casino = require('./lib/casino');
const admin = require('./lib/admin');
const catalog = require('./lib/catalog');
const progress = require('./lib/progress');
const social = require('./lib/social');
const community = require('./lib/community');
const arcade = require('./lib/arcade');
const vault = require('./lib/vault');
const { HttpError, cleanText } = require('./lib/util');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

casino.onPush(live.sendUser);
casino.wire({ inHighRoom: live.inHighRoom, bigWin: live.bigWin });
progress.onPush(live.sendUser);
community.onPush(live.sendUser);
social.wire({ push: live.sendUser, isOnline: live.isOnline, filtered: live.filtered });

/* ------------------------------------------------------------------ helpers */

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
function sendText(res, status, text) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    if (!/^application\/json/.test(req.headers['content-type'] || '')) {
      reject(new HttpError(415, 'Send JSON.'));
      return;
    }
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 8192) {
        reject(new HttpError(413, 'That is too big.'));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString() || '{}');
        resolve(value && typeof value === 'object' ? value : {});
      } catch {
        reject(new HttpError(400, 'Bad JSON.'));
      }
    });
    req.on('error', reject);
  });
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

// Counts tries per key, to slow down guessing.
const attempts = new Map();
function throttle(key, limit) {
  const now = Date.now();
  let entry = attempts.get(key);
  if (!entry || entry.reset < now) attempts.set(key, (entry = { count: 0, reset: now + 60000 }));
  if (++entry.count > limit) throw new HttpError(429, 'Too many tries. Wait a minute.');
}
setInterval(() => {
  for (const [key, entry] of attempts) if (entry.reset < Date.now()) attempts.delete(key);
}, 60000).unref();

/* ------------------------------------------------------------------ codes */

function redeem(user, body) {
  throttle('code:' + user.name, 10);
  const code = cleanText(body.code, 24).toUpperCase();
  const entry = store.content.codes.find((c) => c.code === code);
  const key = user.name.toLowerCase();
  if (!entry || (entry.expires && entry.expires < Date.now())) throw new HttpError(404, 'That code does not work.');
  if (entry.usedBy.includes(key)) throw new HttpError(409, 'You already used that code.');
  if (entry.usedBy.length >= entry.maxUses) throw new HttpError(409, 'That code is used up.');
  entry.usedBy.push(key);
  store.saveContent();           // marked used before paying, so it can never pay twice
  coins.change(user, entry.coins, `redeemed code ${entry.code}`);
  return entry.coins;
}

/* ------------------------------------------------------------------ games */

const gameOf = (id) => catalog.GAMES.find((g) => g.id === id);

function buyGame(user, id) {
  const game = gameOf(id);
  if (!game || !game.price) throw new HttpError(400, 'That is not for sale.');
  if (user.owned.game.includes(id)) throw new HttpError(409, 'You own that already.');
  progress.purchase(user, game.price, `bought ${game.name}`, [['game', id]]);
}

function requireGame(user, id) {
  const game = gameOf(id);
  if (!game) throw new HttpError(404, 'No such game.');
  if (game.price && !user.owned.game.includes(id)) throw new HttpError(403, 'Buy this game in the Shop first.');
}

/* ---------------------------------------------------------------------- API */

async function api(req, res, route) {
  const user = accounts.userFor(req);
  const me = () => ({ user: accounts.publicUser(user) });

  if (req.method === 'GET') {
    const query = new URL(req.url, 'http://x').searchParams;
    if (route === '/api/me') return sendJson(res, 200, { user: user ? accounts.publicUser(user) : null });
    if (route === '/api/catalog') {
      return sendJson(res, 200, {
        games: catalog.GAMES, categories: catalog.CATEGORIES, counts: live.counts(),
        featured: progress.featured(), bundle: progress.bundle(user),
      });
    }
    if (route === '/api/community/shop') return sendJson(res, 200, community.shop(user, query.get('sort')));
    if (route === '/api/community/defs') {
      return sendJson(res, 200, { items: community.defs(user, String(query.get('ids') || '').split(',').slice(0, 60)) });
    }
    if (route === '/api/arcade/top') {
      const game = query.get('game');
      if (!Object.prototype.hasOwnProperty.call(arcade.GAMES, game)) throw new HttpError(404, 'No such game.');
      return sendJson(res, 200, arcade.top(game, user));
    }
    if (!user) throw new HttpError(401, 'Please log in.');
    if (route === '/api/history') {
      return sendJson(res, 200, { history: [...(store.ledger.get(user.name.toLowerCase()) || [])].reverse() });
    }
    if (route === '/api/casino/state') return sendJson(res, 200, casino.state(user));
    if (route === '/api/social') return sendJson(res, 200, social.view(user));
    if (route === '/api/drafts') return sendJson(res, 200, { drafts: user.drafts });
    throw new HttpError(404, 'Not found.');
  }

  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
  if (!sameOrigin(req)) throw new HttpError(403, 'Wrong origin.');
  const body = await readJson(req);

  if (route === '/api/register' || route === '/api/login') {
    throttle('ip:' + req.socket.remoteAddress, 30);
    const action = route === '/api/register' ? accounts.register : accounts.login;
    const account = await action(body.name, body.password);
    accounts.startSession(req, res, account);
    return sendJson(res, 200, { user: accounts.publicUser(account) });
  }
  if (route === '/api/logout') {
    accounts.endSession(req, res);
    if (user) live.logout(user);
    return sendJson(res, 200, { ok: true });
  }

  // Everything below needs a login. It is looked up again after reading the body,
  // so someone banned a moment ago cannot slip a request through.
  const current = accounts.userFor(req);
  if (!current || current !== user) throw new HttpError(401, 'Please log in.');

  if (route === '/api/password') {
    throttle('pw:' + user.name, 10);
    await accounts.changePassword(user, body.current, body.next, accounts.readToken(req));
    return sendJson(res, 200, { ok: true });
  }
  if (route === '/api/daily') return sendJson(res, 200, { ...coins.claimDaily(user), ...me() });
  if (route === '/api/redeem') return sendJson(res, 200, { reward: redeem(user, body), ...me() });
  if (route === '/api/buy') {
    if (body.kind === 'game') buyGame(user, body.id);
    else if (body.kind === 'bundle') progress.buyBundle(user, body.id);
    else if (body.kind === 'community') community.buy(user, body.id);
    else progress.buyItem(user, body.kind, body.id);
    return sendJson(res, 200, me());
  }
  if (route === '/api/equip') {
    progress.equip(user, body);
    live.lookChanged(user);
    return sendJson(res, 200, me());
  }
  if (route === '/api/quest') return sendJson(res, 200, { ...progress.claimQuest(user, body.index), ...me() });
  if (route === '/api/level') return sendJson(res, 200, { ...progress.claimLevel(user, body.level), ...me() });
  if (route === '/api/crate') {
    throttle('crate:' + user.name, 40);
    return sendJson(res, 200, { item: progress.openCrate(user, !!body.free), ...me() });
  }
  if (route === '/api/seen') {
    if (['tutorial', 'tour', 'casinoTip'].includes(body.what)) {
      if (body.reset) delete user.seen[body.what];
      else user.seen[body.what] = true;
      store.saveSoon();
    }
    return sendJson(res, 200, me());
  }
  if (route.startsWith('/api/social/')) {
    throttle('social:' + user.name, 90);
    const action = route.slice('/api/social/'.length);
    if (action === 'friend') social.friend(user, body.action, body.name);
    else if (action === 'history') return sendJson(res, 200, social.history(user, body.target));
    else if (action === 'send') return sendJson(res, 200, social.send(user, body.target, body.text));
    else if (action === 'group') return sendJson(res, 200, social.groupMake(user, body.name, body.members));
    else if (action === 'leave') social.groupLeave(user, body.id);
    else if (action === 'report') social.report(user, body.target, body.reason);
    else throw new HttpError(404, 'Not found.');
    return sendJson(res, 200, social.view(user));
  }
  if (route.startsWith('/api/community/')) {
    throttle('make:' + user.name, 30);
    const action = route.slice('/api/community/'.length);
    if (action === 'draft') return sendJson(res, 200, community.saveDraft(user, body));
    if (action === 'deleteDraft') return sendJson(res, 200, community.deleteDraft(user, body.id));
    if (action === 'submit') return sendJson(res, 200, { ...community.submit(user, body), ...me() });
    if (action === 'report') {
      community.reportItem(user, body.id, body.reason);
      return sendJson(res, 200, { ok: true });
    }
    throw new HttpError(404, 'Not found.');
  }
  if (route === '/api/arcade/start') {
    throttle('run:' + user.name, 30);
    requireGame(user, body.game);
    return sendJson(res, 200, arcade.start(user, body.game));
  }
  if (route === '/api/arcade/finish') return sendJson(res, 200, { ...arcade.finish(user, body), coins: user.coins });
  if (route.startsWith('/api/vault/')) {
    return sendJson(res, 200, vault.run(user, route.slice('/api/vault/'.length), body));
  }
  if (route === '/api/wish') {
    throttle('wish:' + user.name, 40);
    if (user.coins < coins.WISH_COST) throw new HttpError(400, 'A wish costs 1 coin. Try your daily reward.');
    coins.change(user, -coins.WISH_COST, 'tossed a coin in the well');
    progress.bump(user, 'wish');
    return sendJson(res, 200, { text: catalog.FORTUNES[Math.floor(Math.random() * catalog.FORTUNES.length)], ...me() });
  }
  if (route.startsWith('/api/casino/')) {
    const game = route.slice('/api/casino/'.length);
    const result = casino.play(user, game, body);
    const c = live.bodyOf(user);
    if (c && c.place === 'casino') c.game = game;
    return sendJson(res, 200, result);
  }
  if (route.startsWith('/api/admin/')) {
    const action = route.slice('/api/admin/'.length);
    if (action === 'me') {
      if (accounts.RANK[user.role] < accounts.RANK.mod) throw new HttpError(403, 'Staff only.');
      return sendJson(res, 200, { role: user.role, name: user.name, allowed: admin.allowed(user.role) });
    }
    throttle('staff:' + user.name, 600);
    return sendJson(res, 200, admin.run(user, action, body));
  }
  throw new HttpError(404, 'Not found.');
}

/* ------------------------------------------------------------- static files */

function serveStatic(req, res, urlPath) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'Method not allowed');
  let decoded;
  try { decoded = decodeURIComponent(urlPath); } catch { return sendText(res, 400, 'Bad request'); }
  if (decoded.includes('\0')) return sendText(res, 400, 'Bad request');
  // Normalising from "/" strips any "..", so requests cannot leave /public.
  const relative = path.normalize('/' + decoded);
  // Windows reads "admin." and "admin::$..." as "admin", which would slip past the staff check.
  if (/:|[. ]([\\/]|$)/.test(relative)) return sendText(res, 404, 'Not found');
  let file = path.join(PUBLIC_DIR, relative);
  if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) return sendText(res, 404, 'Not found');

  // Paid games are only served to people who own them.
  const paid = /^[\\/]+games[\\/]+([a-z]+)([\\/]|$)/i.exec(relative);
  const game = paid && gameOf(paid[1].toLowerCase());
  if (game && game.price) {
    const user = accounts.userFor(req);
    if (!user || !user.owned.game.includes(game.id)) {
      res.writeHead(302, { Location: '/#/shop' });
      return res.end();
    }
  }

  // The staff panel is only served to staff.
  if (/^[\\/]+admin([\\/]|$)/i.test(relative)) {
    const user = accounts.userFor(req);
    if (!user || accounts.RANK[user.role] < accounts.RANK.mod) {
      res.writeHead(302, { Location: '/' });
      return res.end();
    }
  }

  fs.stat(file, (statErr, stats) => {
    if (statErr) return sendText(res, 404, 'Not found');
    if (stats.isDirectory()) {
      if (!urlPath.endsWith('/')) {
        const query = req.url.slice(urlPath.length);
        res.writeHead(302, { Location: '/' + urlPath.replace(/^\/+/, '') + '/' + query });
        return res.end();
      }
      file = path.join(file, 'index.html');
    }
    fs.readFile(file, (readErr, data) => {
      if (readErr) return sendText(res, 404, 'Not found');
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        // the staff panel may be framed by our own pages (the Owner Vault); nothing else may be framed
        'X-Frame-Options': /^\/admin\//.test(urlPath) ? 'SAMEORIGIN' : 'DENY',
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    });
  });
}

const server = http.createServer((req, res) => {
  const urlPath = req.url.split('?')[0];
  if (urlPath.startsWith('/api/')) {
    api(req, res, urlPath).catch((err) => {
      if (!(err instanceof HttpError)) console.error(err);
      if (!res.headersSent) sendJson(res, err.status || 500, { error: err.status ? err.message : 'Something went wrong.' });
    });
  } else {
    serveStatic(req, res, urlPath);
  }
});

/* -------------------------------------------------------------------- start */

function makeOwner(name) {
  store.load();
  const user = name && store.users.get(name.toLowerCase());
  if (!user) {
    console.error(name ? `There is no account called "${name}". Sign up first.` : 'Usage: node server.js --make-owner NAME');
    process.exit(1);
  }
  for (const other of store.users.values()) if (other.role === 'owner') other.role = 'coowner';
  user.role = 'owner';
  user.ban = null;
  store.saveUsers();
  store.addAudit({ t: Date.now(), by: 'command line', action: 'changed role', target: user.name, detail: 'owner' });
  console.log(`${user.name} is now the owner. Start the server again with: npm start`);
  process.exit(0);
}

function portBusy() {
  console.error(`Port ${PORT} is busy. Is Excalibur already running? Stop it, or use another port: PORT=3001 npm start`);
  process.exit(1);
}

const flag = process.argv.indexOf('--make-owner');
if (flag >= 0) {
  // A running server keeps accounts in memory and would undo the change.
  const probe = http.createServer();
  probe.on('error', portBusy);
  probe.listen(PORT, () => probe.close(() => makeOwner(process.argv[flag + 1])));
} else {
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') portBusy();
    console.error(err);
    process.exit(1);
  });
  server.listen(PORT, () => {
    store.load();
    accounts.upgradeAll();
    live.attach(server, sameOrigin);
    console.log(`Excalibur is running at http://localhost:${PORT}`);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      store.saveUsers();
      process.exit(0);
    });
  }
}
