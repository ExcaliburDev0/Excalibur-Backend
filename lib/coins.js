'use strict';
/*
 * THE ONLY PLACE COINS CHANGE. Every change checks the balance, applies it,
 * saves it to disk and tells the owner's open pages the new balance.
 */
const store = require('./store');
const { HttpError, DAY } = require('./util');

const MAX_COINS = 1e12;
const STREAK = [50, 75, 100, 150, 200, 250, 400]; // days 1 to 7, then round again. Day 7 adds a crate.
const WISH_COST = 1;

let notify = () => {};      // set by live.js: push the new balance to open pages
const onChange = (fn) => { notify = fn; };
let earnedHook = () => {};  // set by progress.js: XP and quests
const onEarned = (fn) => { earnedHook = fn; };

function change(user, delta, why, by) {
  if (!Number.isSafeInteger(delta)) throw new HttpError(400, 'Coins come in whole numbers.');
  if (user.coins + delta < 0) throw new HttpError(400, 'Not enough coins.');
  const before = user.coins;
  user.coins = Math.min(MAX_COINS, user.coins + delta);
  try {
    store.saveUsers();
  } catch (err) {
    user.coins = before;    // could not save, so it did not happen
    throw err;
  }
  const entry = { t: Date.now(), u: user.name.toLowerCase(), d: user.coins - before, bal: user.coins, why };
  if (by) entry.by = by;
  store.addLedger(entry);
  notify(user, { t: 'coins', coins: user.coins, delta: entry.d, why });
  return user.coins;
}

// Coins won by playing: they also count towards XP and quests.
function earn(user, amount, why) {
  change(user, amount, why);
  earnedHook(user, amount);
  return user.coins;
}

// Live events can double rewards. Never used for casino payouts or purchases.
function boost() {
  const e = store.content.event;
  return e && e.type === 'double' && e.endsAt > Date.now() ? 2 : 1;
}

function dailyInfo(user, now = Date.now()) {
  const { last = 0, streak = 0 } = user.daily || {};
  const nextAt = last ? last + DAY : 0;
  const kept = last && now - last < 2 * DAY;
  const nextStreak = kept ? streak + 1 : 1;
  return {
    ready: now >= nextAt,
    nextAt,
    streak: kept ? streak : 0,
    reward: STREAK[(nextStreak - 1) % 7] * boost(),
    nextStreak,
  };
}

function claimDaily(user) {
  const info = dailyInfo(user);
  if (!info.ready) throw new HttpError(409, 'Already collected. Come back later.');
  const before = user.daily;
  const crate = info.nextStreak % 7 === 0;
  user.daily = { last: Date.now(), streak: info.nextStreak };
  if (crate) user.crates += 1;
  try {
    earn(user, info.reward, `daily reward, day ${info.nextStreak}`);
  } catch (err) {
    user.daily = before;
    if (crate) user.crates -= 1;
    throw err;
  }
  return { reward: info.reward, streak: info.nextStreak, crate };
}

module.exports = { change, earn, onChange, onEarned, boost, dailyInfo, claimDaily, STREAK, WISH_COST, MAX_COINS };
