'use strict';
/*
 * Excalibur server: static files, accounts, coins and the hub's live multiplayer.
 * The server is the only thing that ever changes a coin balance. Browsers send
 * where they are and what they want to do; the server decides what happens.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'users.json');
const COOKIE = 'xcal_session';
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

/* ------------------------------------------------------------------ rules */

const TILE = 40;
const HUB_W = 140 * TILE;           // must match W and H in public/hub/hub.js
const HUB_H = 128 * TILE;
const SPAWN = { x: 70.5 * TILE, y: 69.5 * TILE };
const SPEED = 210;                  // walking speed, world pixels per second
const PICKUP_RADIUS = 30;
const GEM_VALUE = 5;
const GEM_RESPAWN_MS = 90 * 1000;
const WISH_COST = 1;

const COLORS = ['#ff6b6b', '#ffa447', '#ffd43b', '#6bdc7a', '#43d6c5', '#58a8ff', '#a07cff', '#ff84c1'];
const HATS = ['none', 'crown', 'wizard', 'party', 'cap', 'viking', 'flower', 'tophat'];

const GAMES = [
  { id: 'dragon-dash', name: 'Dragon Dash', color: '#ff6b5e', blurb: 'Race baby dragons through rings of cloud.' },
  { id: 'gem-heist', name: 'Gem Heist', color: '#45d3ff', blurb: 'Tiptoe past sleepy golems and grab the loot.' },
  { id: 'castle-clash', name: 'Castle Clash', color: '#ffc53d', blurb: 'Stack a keep, then topple your rival\'s.' },
  { id: 'potion-panic', name: 'Potion Panic', color: '#72e06a', blurb: 'Brew every order before a cauldron blows.' },
  { id: 'sky-anglers', name: 'Sky Anglers', color: '#a98bff', blurb: 'Fish for star-fish off the edge of the world.' },
  { id: 'joust-jam', name: 'Joust Jam', color: '#ff86cf', blurb: 'Wobbly lances. Very serious honour.' },
];

// The 40 gem spots, in tiles. The hub keeps these places clear of decorations.
const GEM_SPOTS = [
  [58, 56], [82, 56], [58, 72], [82, 72],                                 // Pommel Square
  [54, 25], [86, 25], [62, 14], [78, 14],                                 // Sword Gate Terrace
  [14, 52], [25, 38], [33, 43], [20, 58], [31, 57], [23, 48],             // Glowcap Hollow
  [108, 40], [122, 38], [125, 50], [114, 56], [103, 52], [117, 33],       // Prism Quarry
  [22, 88], [30, 85], [42, 86], [24, 100], [36, 105], [47, 97],           // Pumpkin Acres
  [96, 86], [118, 86], [123, 96], [100, 104], [104, 92], [108, 83],       // Pebblewake Cove
  [70, 40], [47, 64], [93, 64], [70, 88], [70, 111], [40, 22], [100, 20], [70, 6], // out and about
];

const FORTUNES = [
  'The well ripples: a gem is waiting somewhere you have not looked.',
  'Splash. Your next hat will suit you very well.',
  'A tiny voice says: be kind to the next blob you meet.',
  'The water glows: big adventures come through small portals.',
  'You hear a faint "clang". The sword is not ready yet. Soon.',
  'Plip. The scarecrow knows more than it lets on.',
  'Ripples spell it out: ring the bell by the sea.',
];

/* ---------------------------------------------------------------- storage */

const users = new Map();    // lowercase name -> user record
const sessions = new Map(); // sha256(token)  -> { key, expires }

function loadData() {
  let text;
  try {
    text = fs.readFileSync(DATA_FILE, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return;
    throw err;
  }
  // A damaged file stops the server here, so it is never silently overwritten.
  const data = JSON.parse(text);
  for (const u of data.users || []) users.set(u.name.toLowerCase(), u);
  for (const s of data.sessions || []) {
    if (s.expires > Date.now()) sessions.set(s.id, { key: s.key, expires: s.expires });
  }
}

let saveTimer = null;
function save() {
  if (!saveTimer) saveTimer = setTimeout(flush, 400);
}
function flush() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const data = {
    users: [...users.values()],
    sessions: [...sessions].map(([id, s]) => ({ id, key: s.key, expires: s.expires })),
  };
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DATA_FILE + '.tmp', JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(DATA_FILE + '.tmp', DATA_FILE); // swap in one step: no half-written file
  } catch (err) {
    console.error('Could not save data:', err.message);
    saveTimer = setTimeout(flush, 5000);
  }
}

/* --------------------------------------------------------------- accounts */

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const hashPassword = (password, salt) => new Promise((resolve, reject) => {
  crypto.scrypt(password, salt, 64, (err, key) => (err ? reject(err) : resolve(key)));
});
const pendingNames = new Set();
const DUMMY_SALT = crypto.randomBytes(16);
const publicUser = (u) => ({ name: u.name, coins: u.coins, color: u.color, hat: u.hat });

async function register(name, password) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9_]{3,16}$/.test(name)) {
    throw new HttpError(400, 'Names are 3 to 16 letters, numbers or underscores.');
  }
  if (typeof password !== 'string' || password.length < 6 || password.length > 100) {
    throw new HttpError(400, 'Passwords need 6 to 100 characters.');
  }
  const key = name.toLowerCase();
  if (users.has(key) || pendingNames.has(key)) throw new HttpError(409, 'That name is taken.');
  pendingNames.add(key);
  try {
    const salt = crypto.randomBytes(16);
    const hash = await hashPassword(password, salt);
    const user = {
      name,
      salt: salt.toString('hex'),
      hash: hash.toString('hex'),
      coins: 0,
      color: COLORS[crypto.randomInt(COLORS.length)],
      hat: 'none',
      created: new Date().toISOString(),
    };
    users.set(key, user);
    flush();
    return user;
  } finally {
    pendingNames.delete(key);
  }
}

async function login(name, password) {
  const fail = () => new HttpError(401, 'Wrong name or password.');
  if (typeof name !== 'string' || typeof password !== 'string' || password.length > 100) throw fail();
  const user = users.get(name.toLowerCase());
  // Hash even when the name is unknown, so timing does not reveal which names exist.
  const hash = await hashPassword(password, user ? Buffer.from(user.salt, 'hex') : DUMMY_SALT);
  if (!user || !crypto.timingSafeEqual(hash, Buffer.from(user.hash, 'hex'))) throw fail();
  return user;
}

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

function readToken(req) {
  const match = /(?:^|;\s*)xcal_session=([a-f0-9]{64})/.exec(req.headers.cookie || '');
  return match ? match[1] : null;
}

function userFor(req) {
  const token = readToken(req);
  if (!token) return null;
  const session = sessions.get(sha256(token));
  if (!session || session.expires < Date.now()) return null;
  return users.get(session.key) || null;
}

function cookie(req, value, maxAgeSeconds) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure}`;
}

function startSession(req, res, user) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(sha256(token), { key: user.name.toLowerCase(), expires: Date.now() + SESSION_MS });
  save();
  res.setHeader('Set-Cookie', cookie(req, token, SESSION_MS / 1000));
}

/* ------------------------------------------------------------------- HTTP */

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
      if (size > 4096) {
        reject(new HttpError(413, 'That is too big.'));
        req.destroy();
      } else {
        chunks.push(chunk);
      }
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
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

// Slows down password guessing: 30 sign-ups or log-ins per address per minute.
const attempts = new Map();
function throttle(req) {
  const ip = req.socket.remoteAddress;
  const now = Date.now();
  let entry = attempts.get(ip);
  if (!entry || entry.reset < now) attempts.set(ip, (entry = { count: 0, reset: now + 60000 }));
  if (++entry.count > 30) throw new HttpError(429, 'Too many tries. Wait a minute.');
}
setInterval(() => {
  for (const [ip, entry] of attempts) if (entry.reset < Date.now()) attempts.delete(ip);
}, 60000).unref();

async function api(req, res, route) {
  if (req.method === 'GET' && route === '/api/config') {
    return sendJson(res, 200, { games: GAMES, colors: COLORS, hats: HATS });
  }
  if (req.method === 'GET' && route === '/api/me') {
    const user = userFor(req);
    return sendJson(res, 200, { user: user ? publicUser(user) : null });
  }
  if (req.method !== 'POST') throw new HttpError(404, 'Not found.');
  if (!sameOrigin(req)) throw new HttpError(403, 'Wrong origin.');
  const body = await readJson(req);

  if (route === '/api/register' || route === '/api/login') {
    throttle(req);
    const action = route === '/api/register' ? register : login;
    const user = await action(body.name, body.password);
    startSession(req, res, user);
    return sendJson(res, 200, { user: publicUser(user) });
  }
  if (route === '/api/logout') {
    const user = userFor(req);
    const token = readToken(req);
    if (token) sessions.delete(sha256(token));
    save();
    const player = user && playerFor(user);
    if (player) {
      removePlayer(player);
      player.ws.close(4003, 'logged out');
    }
    res.setHeader('Set-Cookie', cookie(req, '', 0));
    return sendJson(res, 200, { ok: true });
  }

  const user = userFor(req);
  if (!user) throw new HttpError(401, 'Please log in.');

  if (route === '/api/look') {
    if (!COLORS.includes(body.color) || !HATS.includes(body.hat)) throw new HttpError(400, 'Unknown look.');
    user.color = body.color;
    user.hat = body.hat;
    save();
    const player = playerFor(user);
    if (player) broadcast({ t: 'look', id: player.id, color: user.color, hat: user.hat });
    return sendJson(res, 200, { user: publicUser(user) });
  }
  throw new HttpError(404, 'Not found.');
}

function serveStatic(req, res, urlPath) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'Method not allowed');
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return sendText(res, 400, 'Bad request');
  }
  if (decoded.includes('\0')) return sendText(res, 400, 'Bad request');
  // Normalising from "/" strips any "..", so requests cannot leave /public.
  let file = path.join(PUBLIC_DIR, path.normalize('/' + decoded));
  if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) return sendText(res, 404, 'Not found');

  fs.stat(file, (statErr, stats) => {
    if (statErr) return sendText(res, 404, 'Not found');
    if (stats.isDirectory()) {
      if (!urlPath.endsWith('/')) {
        res.writeHead(302, { Location: '/' + urlPath.replace(/^\/+/, '') + '/' });
        return res.end();
      }
      file = path.join(file, 'index.html');
    }
    fs.readFile(file, (readErr, data) => {
      if (readErr) return sendText(res, 404, 'Not found');
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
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
      if (!res.headersSent) {
        sendJson(res, err.status || 500, { error: err.status ? err.message : 'Something went wrong.' });
      }
    });
  } else {
    serveStatic(req, res, urlPath);
  }
});

/* ---------------------------------------------------------- hub (sockets) */

const players = new Map(); // id -> connected player
let nextId = 1;
const gems = GEM_SPOTS.map(([tx, ty], id) => ({ id, x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE, on: true }));

function send(ws, message) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}

function broadcast(message, exceptId) {
  const text = JSON.stringify(message);
  for (const p of players.values()) {
    if (p.id !== exceptId && p.ws.readyState === WebSocket.OPEN) p.ws.send(text);
  }
}

function playerFor(user) {
  for (const p of players.values()) if (p.user === user) return p;
  return null;
}

const describe = (p) => ({
  id: p.id, name: p.user.name, color: p.user.color, hat: p.user.hat,
  x: p.x, y: p.y, fx: p.fx, fy: p.fy,
});

function removePlayer(p) {
  if (players.delete(p.id)) broadcast({ t: 'leave', id: p.id });
}

function addPlayer(ws, user) {
  // One body per account: a newer window takes over from the older one.
  const old = playerFor(user);
  if (old) {
    removePlayer(old);
    old.ws.close(4001, 'signed in elsewhere');
  }
  const now = Date.now();
  const p = {
    id: nextId++,
    ws,
    user,
    x: SPAWN.x + crypto.randomInt(-80, 81),
    y: SPAWN.y + crypto.randomInt(-30, 31),
    fx: 0,
    fy: 1,
    moving: false,
    dirty: false,
    alive: true,
    budget: SPEED * 0.5, // distance this player is currently allowed to cover
    lastMove: now,
    tokens: 80,          // message rate limit
    tokenTime: now,
    chats: [],
    lastWish: 0,
    lastEmote: 0,
  };
  players.set(p.id, p);

  send(ws, {
    t: 'welcome',
    id: p.id,
    speed: SPEED,
    you: { ...describe(p), coins: user.coins },
    players: [...players.values()].filter((o) => o !== p).map(describe),
    gems,
    games: GAMES,
    colors: COLORS,
    hats: HATS,
  });
  broadcast({ t: 'join', p: describe(p) }, p.id);

  ws.on('pong', () => { p.alive = true; });
  ws.on('error', () => {});
  ws.on('close', () => removePlayer(p));
  ws.on('message', (raw) => {
    if (players.get(p.id) !== p) return;
    const time = Date.now();
    p.tokens = Math.min(80, p.tokens + ((time - p.tokenTime) / 1000) * 40);
    p.tokenTime = time;
    if (p.tokens < 1) return;
    p.tokens -= 1;
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    if (!message || typeof message !== 'object') return;
    if (message.t === 'move') onMove(p, message);
    else if (message.t === 'chat') onChat(p, message);
    else if (message.t === 'wish') onWish(p);
    else if (message.t === 'emote') onEmote(p, message);
  });
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

// Gems are picked up only here, from movement the server has already accepted.
function collectGems(p, ax, ay, bx, by) {
  for (const gem of gems) {
    if (!gem.on || distanceToSegment(gem.x, gem.y, ax, ay, bx, by) > PICKUP_RADIUS) continue;
    gem.on = false;
    p.user.coins += GEM_VALUE;
    save();
    send(p.ws, { t: 'coins', coins: p.user.coins, gained: GEM_VALUE });
    broadcast({ t: 'gem', id: gem.id });
    setTimeout(() => {
      gem.on = true;
      broadcast({ t: 'gemBack', id: gem.id });
    }, GEM_RESPAWN_MS).unref();
  }
}

function onMove(p, message) {
  const { x, y } = message;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const now = Date.now();
  p.budget = Math.min(SPEED * 1.5, p.budget + ((now - p.lastMove) / 1000) * SPEED * 1.15);
  p.lastMove = now;
  const distance = Math.hypot(x - p.x, y - p.y);
  if (x < 0 || y < 0 || x > HUB_W || y > HUB_H || distance > p.budget) {
    send(p.ws, { t: 'correct', x: p.x, y: p.y }); // too far, too fast: snap back
    return;
  }
  p.budget -= distance;
  collectGems(p, p.x, p.y, x, y);
  p.x = x;
  p.y = y;
  const unit = (n) => (Number.isFinite(n) ? Math.round(Math.max(-1, Math.min(1, n)) * 100) / 100 : 0);
  p.fx = unit(message.fx);
  p.fy = unit(message.fy);
  p.moving = !!message.m;
  p.dirty = true;
}

function onChat(p, message) {
  if (typeof message.text !== 'string') return;
  const cleaned = message.text
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ') // control and invisible characters
    .replace(/\s+/g, ' ')
    .trim();
  const text = Array.from(cleaned).slice(0, 120).join('');
  if (!text) return;
  const now = Date.now();
  p.chats = p.chats.filter((time) => now - time < 8000);
  if (p.chats.length >= 5) {
    send(p.ws, { t: 'notice', text: 'Easy there. Wait a moment before chatting again.' });
    return;
  }
  p.chats.push(now);
  broadcast({ t: 'chat', id: p.id, text });
}

function onWish(p) {
  const now = Date.now();
  if (now - p.lastWish < 1000) return;
  p.lastWish = now;
  if (p.user.coins < WISH_COST) {
    send(p.ws, { t: 'wish', ok: false, text: 'A wish costs 1 coin. Floating gems are full of them.' });
    return;
  }
  p.user.coins -= WISH_COST;
  save();
  send(p.ws, { t: 'coins', coins: p.user.coins, gained: -WISH_COST });
  send(p.ws, { t: 'wish', ok: true, text: FORTUNES[crypto.randomInt(FORTUNES.length)] });
}

function onEmote(p, message) {
  const now = Date.now();
  if (!['hop', 'bell', 'chime'].includes(message.kind) || now - p.lastEmote < 400) return;
  p.lastEmote = now;
  broadcast({ t: 'emote', id: p.id, kind: message.kind }, p.id);
}

const wss = new WebSocketServer({ noServer: true, maxPayload: 2048 });

server.on('upgrade', (req, socket, head) => {
  socket.on('error', () => {});
  if (req.url.split('?')[0] !== '/ws' || !sameOrigin(req)) {
    socket.destroy();
    return;
  }
  const user = userFor(req);
  if (!user) {
    socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => addPlayer(ws, user));
});

// Share everyone's movement 15 times a second.
setInterval(() => {
  const moved = [];
  for (const p of players.values()) {
    if (!p.dirty) continue;
    p.dirty = false;
    moved.push([p.id, Math.round(p.x), Math.round(p.y), p.fx, p.fy, p.moving ? 1 : 0]);
  }
  if (moved.length) broadcast({ t: 'state', p: moved });
}, 66);

// Drop connections that have silently died.
setInterval(() => {
  for (const p of players.values()) {
    if (!p.alive) {
      p.ws.terminate();
      continue;
    }
    p.alive = false;
    p.ws.ping();
  }
}, 30000);

/* ------------------------------------------------------------------ start */

loadData();
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') console.error(`Port ${PORT} is busy. Try another: PORT=3001 npm start`);
  else console.error(err);
  process.exit(1);
});
server.listen(PORT, () => console.log(`Excalibur is running at http://localhost:${PORT}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    flush();
    process.exit(0);
  });
}
