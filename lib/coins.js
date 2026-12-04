'use strict';
/*
 * THE ONLY PLACE COINS CHANGE. Every change checks the balance, applies it,
 * saves it to disk and tells the owner's open pages the new balance.
 */
const store = require('./store');
const { HttpError, DAY } = require('./util');

const MAX_COINS = 1e12;
const DAILY_BASE = 100;
const DAILY_STEP = 25;      // extra per day of streak
const DAILY_STEPS = 6;      // the streak bonus stops growing after 7 days
const WISH_COST = 1;

let notify = () => {};      // set by live.js: push the new balance to open pages
const onChange = (fn) => { notify = fn; };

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

// Live events can double rewards. Never used for casino payouts or purchases.
function boost() {
  const e = store.content.event;
  return e && e.type === 'double' && e.endsAt > Date.now() ? 2 : 1;
}

function dailyInfo(user, now = Date.now()) {
  const { last = 0, streak = 0 } = user.daily || {};
  const nextAt = last ? last + DAY : 0;
  const nextStreak = last && now - last < 2 * DAY ? streak + 1 : 1;
  return {
    ready: now >= nextAt,
    nextAt,
    streak: last && now - last < 2 * DAY ? streak : 0,
    reward: (DAILY_BASE + Math.min(nextStreak - 1, DAILY_STEPS) * DAILY_STEP) * boost(),
    nextStreak,
  };
}

function claimDaily(user) {
  const info = dailyInfo(user);
  if (!info.ready) throw new HttpError(409, 'You already collected today. Come back later.');
  const before = user.daily;
  user.daily = { last: Date.now(), streak: info.nextStreak };
  try {
    change(user, info.reward, `daily reward, day ${info.nextStreak}`);
  } catch (err) {
    user.daily = before;
    throw err;
  }
  return { reward: info.reward, streak: info.nextStreak };
}

/*
 * For the portal games, once they exist: call this from the game's server code
 * when a round ends. Never call it because a browser says so.
 */
function gameReward(user, gameName, won) {
  user.stats.plays += 1;
  if (won) user.stats.wins += 1;
  return change(user, (won ? 25 : 5) * boost(), `${won ? 'won' : 'played'} ${gameName}`);
}

module.exports = { change, onChange, boost, dailyInfo, claimDaily, gameReward, WISH_COST, MAX_COINS };
