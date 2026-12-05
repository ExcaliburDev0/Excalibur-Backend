'use strict';
/*
 * Arcade scores, leaderboards and rewards. The games run in the browser, so a
 * score cannot be proven. What the server does check: you started a run, enough
 * time passed for that score, and rewards are capped per run and per day.
 */
const store = require('./store');
const coins = require('./coins');
const progress = require('./progress');
const { HttpError, whole, newId, dayKey } = require('./util');

// perSecond = the fastest a score can honestly grow; per = points per coin
const GAMES = {
  siege: { perSecond: 140, per: 40, minSeconds: 8 },
  rooftop: { perSecond: 60, per: 15, minSeconds: 5 },
  beatline: { perSecond: 260, per: 120, minSeconds: 15 },
  gridlock: { perSecond: 90, per: 25, minSeconds: 8 },
  lastline: { perSecond: 80, per: 30, minSeconds: 15 },
};
const RUN_CAP = 150;
const DAY_CAP = 600;

const runs = new Map(); // user key -> {id, game, at}

function start(user, game) {
  if (!Object.prototype.hasOwnProperty.call(GAMES, game)) throw new HttpError(404, 'No such game.');
  const run = { id: newId(), game, at: Date.now() };
  runs.set(user.name.toLowerCase(), run);
  return { run: run.id };
}

const boards = () => (store.content.boards = store.content.boards || {});

function top(game, user) {
  const list = boards()[game] || [];
  const mine = user ? list.find((e) => e.name === user.name) : null;
  return {
    top: list.slice(0, 10),
    best: mine ? mine.score : 0,
    today: user ? (user.arcade && user.arcade.day === dayKey() ? user.arcade.coins : 0) : 0,
    cap: DAY_CAP,
  };
}

function finish(user, body) {
  const key = user.name.toLowerCase();
  const run = runs.get(key);
  if (!run || run.id !== body.run) throw new HttpError(409, 'That run is not open.');
  runs.delete(key);
  const rules = GAMES[run.game];
  const score = whole(body.score, 0, 10_000_000, 'score');
  const seconds = (Date.now() - run.at) / 1000;
  if (score > rules.perSecond * (seconds + 3)) throw new HttpError(400, 'That score is not possible in that time.');

  let reward = 0;
  if (seconds >= rules.minSeconds && score > 0) {
    if (!user.arcade || user.arcade.day !== dayKey()) user.arcade = { day: dayKey(), coins: 0 };
    reward = Math.min(RUN_CAP, Math.floor(score / rules.per), DAY_CAP - user.arcade.coins) * coins.boost();
    reward = Math.max(0, reward);
    user.stats.plays += 1;
    progress.bump(user, 'arcade2');
    progress.bump(user, 'arcade1k', score);
    if (reward) {
      user.arcade.coins += reward / coins.boost();
      coins.earn(user, reward, `${run.game}: score ${score}`);
    } else store.saveSoon();
  }

  const list = (boards()[run.game] = boards()[run.game] || []);
  const mine = list.find((e) => e.name === user.name);
  const best = !mine || score > mine.score;
  if (score > 0 && best) {
    if (mine) list.splice(list.indexOf(mine), 1);
    list.push({ name: user.name, score, t: Date.now() });
    list.sort((a, b) => b.score - a.score);
    list.length = Math.min(list.length, 200);
    store.saveContent();
  }
  return { reward, record: best && score > 0, ...top(run.game, user) };
}

module.exports = { GAMES, start, finish, top };
