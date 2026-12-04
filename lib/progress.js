'use strict';
/*
 * Rewards and the shop: XP and levels, the daily streak, daily quests, crates,
 * the level road, today's featured items, the weekly bundle, buying and equipping.
 * Coins still only ever change through coins.js.
 */
const crypto = require('crypto');
const store = require('./store');
const coins = require('./coins');
const Items = require('../public/shared/items.js');
const { HttpError, DAY, dayKey } = require('./util');

const STREAK = coins.STREAK;
const CRATE_PRICE = 300;
const levelOf = (xp) => Math.floor(Math.sqrt(xp / 40)) + 1;

// id: [goal, label, reward, icon]
const QUESTS = {
  casino3: [3, 'Play 3 casino rounds', 80, 'dice'],
  casinowin: [1, 'Win a casino round', 120, 'trophy'],
  arcade2: [2, 'Finish 2 arcade runs', 100, 'pad'],
  arcade1k: [1000, 'Score 1,000 points in the arcade', 150, 'target'],
  coins300: [300, 'Earn 300 coins', 100, 'coin'],
  time10: [10, 'Spend 10 minutes in the worlds', 120, 'clock'],
  chat3: [3, 'Say 3 things in a world', 60, 'chat'],
  wish: [1, 'Toss a coin in the well', 60, 'gift'],
  casinovisit: [1, 'Walk into the casino', 50, 'door'],
  crate: [1, 'Open a crate', 60, 'box'],
};

function quests(user) {
  const today = dayKey();
  if (!user.quests || user.quests.day !== today) {
    const pool = Object.keys(QUESTS);
    const seed = crypto.createHash('sha256').update(today + user.name.toLowerCase()).digest();
    const list = [];
    for (let i = 0; i < 3; i++) list.push({ id: pool.splice(seed[i] % pool.length, 1)[0], n: 0, claimed: false });
    user.quests = { day: today, list, bonus: false };
    store.saveSoon();
  }
  return user.quests;
}

let notify = () => {};
const onPush = (fn) => { notify = fn; };

function bump(user, id, n = 1) {
  for (const q of quests(user).list) {
    const [goal, label] = QUESTS[q.id];
    if (q.id !== id || q.n >= goal) continue;
    q.n = Math.min(goal, q.n + n);
    if (q.n >= goal) notify(user, { t: 'toast', text: `Quest done: ${label}. Collect it in Rewards.` });
    store.saveSoon();
  }
}

// XP comes from coins you earned by playing, never from gifts or refunds.
function earned(user, amount) {
  if (amount <= 0) return;
  const before = levelOf(user.xp);
  user.xp += amount;
  bump(user, 'coins300', amount);
  const after = levelOf(user.xp);
  if (after > before) notify(user, { t: 'toast', text: `Level ${after}.` });
  store.saveSoon();
}
coins.onEarned(earned);

function claimQuest(user, index) {
  const set = quests(user);
  const q = set.list[index];
  if (!q || q.claimed || q.n < QUESTS[q.id][0]) throw new HttpError(409, 'That quest is not ready.');
  const reward = QUESTS[q.id][2] * coins.boost();
  q.claimed = true;
  coins.change(user, reward, 'quest reward');
  earned(user, reward);
  if (!set.bonus && set.list.every((x) => x.claimed)) {
    set.bonus = true;
    user.crates += 1;
    store.saveUsers();
  }
  return { reward, bonus: set.bonus };
}

function nextLevelReward(user) {
  const next = user.levelClaimed + 5;
  return next <= levelOf(user.xp) ? next : 0;
}

function claimLevel(user, level) {
  if (level !== nextLevelReward(user) || !level) throw new HttpError(409, 'That level reward is not ready.');
  user.levelClaimed = level;
  user.crates += 1;
  const reward = level * 100;
  coins.change(user, reward, `level ${level} reward`);
  return { reward };
}

/* ----------------------------------------------------------- owning items */

const owns = (user, slot, id) => (user.owned[slot] || []).includes(id);

function give(user, slot, id) {
  if (!user.owned[slot]) user.owned[slot] = [];
  if (!owns(user, slot, id)) user.owned[slot].push(id);
}

function openCrate(user, free) {
  if (free && user.crates < 1) throw new HttpError(409, 'You have no free crates.');
  if (!free && user.coins < CRATE_PRICE) throw new HttpError(400, `A crate costs ${CRATE_PRICE} coins.`);
  const left = Items.forSale().filter((i) => !owns(user, i.slot, i.id));
  if (!left.length) throw new HttpError(409, 'You already own everything. Respect.');
  const roll = crypto.randomInt(100);
  const want = roll < 2 ? 3 : roll < 12 ? 2 : roll < 40 ? 1 : 0;
  let pool = [];
  for (let r = want; r >= 0 && !pool.length; r--) pool = left.filter((i) => i.rarity === r);
  if (!pool.length) pool = left;
  const item = pool[crypto.randomInt(pool.length)];
  give(user, item.slot, item.id);
  if (free) {
    user.crates -= 1;
    store.saveUsers();
  } else {
    coins.change(user, -CRATE_PRICE, `crate: ${item.name}`);
  }
  bump(user, 'crate');
  return { slot: item.slot, id: item.id };
}

/* -------------------------------------------------- featured and bundles */

// The same picks for everyone, changing with the date.
function pick(seedText, pool, count) {
  const out = [];
  const left = [...pool];
  let bytes = crypto.createHash('sha256').update(seedText).digest();
  for (let i = 0; i < count && left.length; i++) {
    if (i % 8 === 0) bytes = crypto.createHash('sha256').update(bytes).digest();
    out.push(left.splice(bytes.readUInt32BE((i % 8) * 4) % left.length, 1)[0]);
  }
  return out;
}

const discount = (price, off) => Math.max(1, Math.round((price * (1 - off)) / 10) * 10);

function featured(now = Date.now()) {
  const nextDay = new Date(now);
  nextDay.setHours(24, 0, 0, 0);
  return {
    ends: nextDay.getTime(),
    items: pick('featured ' + dayKey(now), Items.forSale().filter((i) => i.slot !== 'color'), 6)
      .map((i) => ({ slot: i.slot, id: i.id, price: discount(i.price, 0.2), was: i.price })),
  };
}

const weekNumber = (now) => Math.floor((now / DAY + 3) / 7); // weeks starting Monday

function bundle(user, now = Date.now()) {
  const week = weekNumber(now);
  const slots = pick('bundle slots ' + week, ['hat', 'face', 'top', 'bottom', 'shoes', 'back', 'trail', 'pet', 'hair'], 4);
  const items = slots.map((slot) => pick(`bundle ${week} ${slot}`, Items.inSlot(slot).filter((i) => i.price > 0 && i.price < 3000), 1)[0]);
  const missing = items.filter((i) => !user || !owns(user, i.slot, i.id));
  return {
    id: 'week-' + week,
    ends: ((week + 1) * 7 - 3) * DAY,
    items: items.map((i) => ({ slot: i.slot, id: i.id, price: i.price })),
    was: missing.reduce((sum, i) => sum + i.price, 0),
    price: missing.length ? discount(missing.reduce((sum, i) => sum + i.price, 0), 0.35) : 0,
  };
}

function priceOf(slot, id) {
  const item = Items.get(slot, id);
  if (!item || !item.price) throw new HttpError(400, 'That is not for sale.');
  const deal = featured().items.find((f) => f.slot === slot && f.id === id);
  return deal ? deal.price : item.price;
}

// Charge, then hand over. If saving the charge fails, nothing is given.
function purchase(user, price, why, items) {
  if (user.coins < price) throw new HttpError(400, 'Not enough coins.');
  const added = items.filter(([slot, id]) => !owns(user, slot, id));
  added.forEach(([slot, id]) => give(user, slot, id));
  try {
    coins.change(user, -price, why);
  } catch (err) {
    added.forEach(([slot, id]) => user.owned[slot].splice(user.owned[slot].indexOf(id), 1));
    throw err;
  }
}

function buyItem(user, slot, id) {
  if (!Object.prototype.hasOwnProperty.call(Items.SLOTS, slot)) throw new HttpError(400, 'That is not for sale.');
  const price = priceOf(slot, id);
  if (owns(user, slot, id)) throw new HttpError(409, 'You own that already.');
  purchase(user, price, `bought ${Items.get(slot, id).name}`, [[slot, id]]);
}

function buyBundle(user, id) {
  const b = bundle(user);
  if (id !== b.id) throw new HttpError(409, 'That bundle is gone.');
  if (!b.price) throw new HttpError(409, 'You own all of it already.');
  purchase(user, b.price, 'bought the weekly bundle', b.items.map((i) => [i.slot, i.id]));
}

/* --------------------------------------------------------------- equipping */

// look = { color, hat, ... }; any subset. Community items are "c:<id>".
function equip(user, look) {
  const next = {};
  for (const [slot, id] of Object.entries(look)) {
    if (!Object.prototype.hasOwnProperty.call(Items.SLOTS, slot) || typeof id !== 'string') continue;
    if (id.startsWith('c:')) {
      if (!owns(user, 'custom', id.slice(2)) || !(store.content.community || []).some((c) => c.id === id.slice(2) && c.slot === slot && c.status === 'approved')) {
        throw new HttpError(403, 'You do not own that yet.');
      }
    } else if (!owns(user, slot, id)) {
      throw new HttpError(403, 'You do not own that yet.');
    }
    next[slot] = id;
  }
  for (const [slot, id] of Object.entries(next)) {
    if (slot === 'color' || slot === 'hat' || slot === 'trail') user[slot] = id;
    else if (id === 'none') delete user.wear[slot];
    else user.wear[slot] = id;
  }
  store.saveUsers();
}

function view(user) {
  const set = quests(user);
  const level = levelOf(user.xp);
  return {
    xp: user.xp,
    level,
    levelStart: 40 * (level - 1) ** 2,
    levelEnd: 40 * level ** 2,
    streakRewards: STREAK,
    quests: set.list.map((q) => ({
      id: q.id, n: q.n, claimed: q.claimed, goal: QUESTS[q.id][0], label: QUESTS[q.id][1], reward: QUESTS[q.id][2], icon: QUESTS[q.id][3],
    })),
    crates: user.crates,
    cratePrice: CRATE_PRICE,
    levelClaimed: user.levelClaimed,
    levelReady: nextLevelReward(user),
  };
}

module.exports = {
  onPush, levelOf, bump, earned, quests, claimQuest, claimLevel, openCrate,
  featured, bundle, buyItem, buyBundle, purchase, owns, give, equip, view, QUESTS, CRATE_PRICE,
};
