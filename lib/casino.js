'use strict';
/*
 * The casino games. Every result is made here with crypto random numbers; the
 * browser only ever asks and animates. Payback over time:
 *   slots 97.3%   jackpot 97.9%   roulette 97.3%   crash 98%   mines 98%
 *   plinko 97.6 to 98.0%   blackjack about 98.7% with the best choices
 */
const crypto = require('crypto');
const coins = require('./coins');
const store = require('./store');
const progress = require('./progress');
const { HttpError, whole, random, newId } = require('./util');

const MIN_BET = 5;
const MAX_BET = 1000;
const MAX_TABLE = 2000;      // roulette: all chips together
// High Limit room: bigger bets for people standing in it.
const HIGH = { entry: 5000, min: 100, max: 10000, table: 20000 };

let inHighRoom = () => false;
let bigWin = () => {};
const wire = (hooks) => ({ inHighRoom = inHighRoom, bigWin = bigWin } = hooks);

// Staff can turn a game's winnings down or slightly up (percent, 100 = as designed).
const factor = (game) => ((store.content.payouts || {})[game] || 100) / 100;
const jackpotHour = () => {
  const e = store.content.event;
  return !!e && e.type === 'jackpot' && e.endsAt > Date.now();
};

// Books for the treasury, quests, XP and the big-wins ticker.
function record(user, game, stake, payout) {
  const house = (store.content.house = store.content.house || {});
  const row = (house[game] = house[game] || { rounds: 0, staked: 0, paid: 0 });
  row.rounds += 1;
  row.staked += stake;
  row.paid += payout;
  store.saveContentSoon();
  progress.bump(user, 'casino3');
  if (payout > stake) {
    progress.bump(user, 'casinowin');
    progress.earned(user, payout - stake);
    if (payout - stake >= 500 || (payout >= stake * 10 && payout >= 100)) bigWin(user, game, payout);
  }
}

let notify = () => {};
const onPush = (fn) => { notify = fn; };

// bet x multiplier in whole coins. The leftover fraction becomes a fair chance of
// one more coin, so rounding never shifts the payback rate.
function winnings(bet, multiplier) {
  const exact = bet * multiplier;
  const base = Math.floor(exact);
  return base + (random() < exact - base ? 1 : 0);
}

function betOf(user, body, min = MIN_BET) {
  if (!body.high) return whole(body.bet, min, MAX_BET, 'bet');
  if (!inHighRoom(user)) throw new HttpError(403, 'High limit bets are only taken in the High Limit room.');
  return whole(body.bet, HIGH.min, HIGH.max, 'bet');
}
function canPay(user, amount) {
  if (user.coins < amount) throw new HttpError(400, 'Not enough coins for that bet.');
}
function count(user, won) {
  user.stats.plays += 1;
  if (won) user.stats.wins += 1;
}

// One-step games settle in a single balance change.
function settle(user, game, stake, payout) {
  canPay(user, stake);
  count(user, payout > stake);
  coins.change(user, payout - stake, `${game}: bet ${stake}, paid ${payout}`);
  record(user, game, stake, payout);
}

// Longer games take the stake first. It is noted in "escrow" so it is refunded
// if the server stops before the round ends.
function takeStake(user, game, stake) {
  canPay(user, stake);
  const before = user.escrow[game];
  user.escrow[game] = (before || 0) + stake;
  try {
    coins.change(user, -stake, `${game}: bet ${stake}`);
  } catch (err) {
    if (before) user.escrow[game] = before; else delete user.escrow[game];
    throw err;
  }
}
function endStake(user, game, payout, stake) {
  delete user.escrow[game];
  count(user, payout > stake);
  if (payout > 0) coins.change(user, payout, `${game}: paid ${payout}`);
  else store.saveUsers();
  record(user, game, stake, payout);
}

/* ------------------------------------------------------------------ slots */

const MACHINES = {
  slots: {
    min: MIN_BET,
    weights: { cherry: 7, lemon: 7, melon: 6, bell: 5, star: 4, seven: 3 },
    triple: { cherry: 15, lemon: 15, melon: 20, bell: 30, star: 50, seven: 110 },
    pair: { symbol: 'cherry', pays: 2 },
  },
  jackpot: {
    min: 25,
    weights: { cherry: 9, bell: 7, bar: 5, seven: 3, crown: 2 },
    triple: { cherry: 5, bell: 10, bar: 20, seven: 60, crown: 500 },
    pair: { symbol: 'crown', pays: 7 },
  },
};

function drawSymbol(weights) {
  const entries = Object.entries(weights);
  let roll = crypto.randomInt(entries.reduce((sum, [, w]) => sum + w, 0));
  for (const [symbol, w] of entries) {
    roll -= w;
    if (roll < 0) return symbol;
  }
  return entries[0][0];
}

function slotMultiplier(machine, reels) {
  const m = MACHINES[machine];
  if (reels[0] === reels[1] && reels[1] === reels[2]) return m.triple[reels[0]];
  return reels.filter((r) => r === m.pair.symbol).length === 2 ? m.pair.pays : 0;
}

function spin(machine, user, body) {
  const bet = betOf(user, body, MACHINES[machine].min);
  canPay(user, bet);
  const reels = [0, 1, 2].map(() => drawSymbol(MACHINES[machine].weights));
  const mult = slotMultiplier(machine, reels);
  const hour = jackpotHour() && reels[0] === reels[1] && reels[1] === reels[2] ? 2 : 1;
  const payout = winnings(bet, mult * factor(machine) * hour);
  settle(user, machine, bet, payout);
  return { reels, mult: mult * hour, payout, bet };
}

/* --------------------------------------------------------------- roulette */

const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const ROULETTE = {
  straight: { pays: 36, valid: (v) => Number.isInteger(v) && v >= 0 && v <= 36, wins: (n, v) => n === v },
  red: { pays: 2, wins: (n) => RED.has(n) },
  black: { pays: 2, wins: (n) => n > 0 && !RED.has(n) },
  odd: { pays: 2, wins: (n) => n % 2 === 1 },
  even: { pays: 2, wins: (n) => n > 0 && n % 2 === 0 },
  low: { pays: 2, wins: (n) => n >= 1 && n <= 18 },
  high: { pays: 2, wins: (n) => n >= 19 },
  dozen: { pays: 3, valid: (v) => [1, 2, 3].includes(v), wins: (n, v) => n > 0 && Math.ceil(n / 12) === v },
  column: { pays: 3, valid: (v) => [1, 2, 3].includes(v), wins: (n, v) => n > 0 && ((n - 1) % 3) + 1 === v },
};

function roulette(user, body) {
  if (!Array.isArray(body.bets) || !body.bets.length || body.bets.length > 50) {
    throw new HttpError(400, 'Put at least one chip on the table.');
  }
  const bets = body.bets.map((b) => {
    const kind = b && Object.prototype.hasOwnProperty.call(ROULETTE, b.type) ? ROULETTE[b.type] : null;
    if (!kind || (kind.valid && !kind.valid(b.value))) throw new HttpError(400, 'That is not a roulette bet.');
    return { kind, value: b.value, amount: whole(b.amount, 1, body.high ? HIGH.max : MAX_BET, 'chip') };
  });
  const stake = bets.reduce((sum, b) => sum + b.amount, 0);
  if (body.high && !inHighRoom(user)) throw new HttpError(403, 'High limit bets are only taken in the High Limit room.');
  const low = body.high ? HIGH.min : MIN_BET;
  const most = body.high ? HIGH.table : MAX_TABLE;
  if (stake < low || stake > most) throw new HttpError(400, `Total bets must be ${low} to ${most} coins.`);
  canPay(user, stake);
  const number = crypto.randomInt(37);
  const raw = bets.reduce((sum, b) => sum + (b.kind.wins(number, b.value) ? b.amount * b.kind.pays : 0), 0);
  const payout = winnings(raw, factor('roulette'));
  settle(user, 'roulette', stake, payout);
  return { number, color: number === 0 ? 'green' : RED.has(number) ? 'red' : 'black', payout, bet: stake };
}

/* -------------------------------------------------------------- blackjack */

const hands = new Map(); // user key -> running hand
const card = () => ({ r: 1 + crypto.randomInt(13), s: crypto.randomInt(4) }); // an endless deck

function total(cards) {
  let sum = 0;
  let ace = false;
  for (const c of cards) {
    sum += Math.min(c.r, 10);
    if (c.r === 1) ace = true;
  }
  if (ace && sum + 10 <= 21) return { value: sum + 10, soft: true };
  return { value: sum, soft: false };
}
const natural = (cards) => cards.length === 2 && total(cards).value === 21;

function handView(hand) {
  const over = !!hand.result;
  return {
    active: !over, bet: hand.bet, player: hand.player,
    dealer: over ? hand.dealer : [hand.dealer[0]],
    playerTotal: total(hand.player).value,
    dealerTotal: total(over ? hand.dealer : [hand.dealer[0]]).value,
    canDouble: !over && hand.player.length === 2,
    result: hand.result || null, payout: hand.payout || 0,
  };
}

function finishHand(user, hand) {
  const mine = total(hand.player).value;
  if (mine <= 21 && !natural(hand.player) && !natural(hand.dealer)) {
    // the dealer draws to 17 and also hits a soft 17
    for (let t = total(hand.dealer); t.value < 17 || (t.value === 17 && t.soft); t = total(hand.dealer)) {
      hand.dealer.push(card());
    }
  }
  const theirs = total(hand.dealer).value;
  let result;
  let mult;
  if (mine > 21) [result, mult] = ['bust', 0];
  else if (natural(hand.player) && !natural(hand.dealer)) [result, mult] = ['blackjack', 2.5];
  else if (natural(hand.dealer) && !natural(hand.player)) [result, mult] = ['lose', 0];
  else if (theirs > 21 || mine > theirs) [result, mult] = ['win', 2];
  else if (mine === theirs) [result, mult] = ['push', 1];
  else [result, mult] = ['lose', 0];
  hand.result = result;
  hand.payout = winnings(hand.bet, mult > 1 ? mult * factor('blackjack') : mult);
  hands.delete(user.name.toLowerCase());
  endStake(user, 'blackjack', hand.payout, hand.bet);
}

function blackjack(user, body) {
  const key = user.name.toLowerCase();
  let hand = hands.get(key);
  if (body.action === 'deal') {
    if (hand) return handView(hand);
    const bet = betOf(user, body);
    takeStake(user, 'blackjack', bet);
    hand = { bet, player: [card(), card()], dealer: [card(), card()] };
    hands.set(key, hand);
    if (natural(hand.player) || natural(hand.dealer)) finishHand(user, hand);
    return handView(hand);
  }
  if (!hand) throw new HttpError(409, 'There is no hand in play.');
  if (body.action === 'hit') {
    hand.player.push(card());
    if (total(hand.player).value >= 21) finishHand(user, hand);
  } else if (body.action === 'stand') {
    finishHand(user, hand);
  } else if (body.action === 'double') {
    if (hand.player.length !== 2) throw new HttpError(400, 'You can only double on two cards.');
    takeStake(user, 'blackjack', hand.bet);
    hand.bet *= 2;
    hand.player.push(card());
    finishHand(user, hand);
  } else {
    throw new HttpError(400, 'Unknown move.');
  }
  return handView(hand);
}

/* ----------------------------------------------------------------- plinko */

const PLINKO = {
  low: [8, 3, 1.6, 1.3, 1.1, 1, 0.5, 1, 1.1, 1.3, 1.6, 3, 8],
  medium: [25, 9, 4, 2, 1.2, 0.6, 0.2, 0.6, 1.2, 2, 4, 9, 25],
  high: [141, 25, 8, 2, 0.7, 0.2, 0.2, 0.2, 0.7, 2, 8, 25, 141],
};

function plinko(user, body) {
  const bet = betOf(user, body);
  if (!Object.prototype.hasOwnProperty.call(PLINKO, body.risk)) throw new HttpError(400, 'Pick low, medium or high.');
  canPay(user, bet);
  const path = Array.from({ length: 12 }, () => crypto.randomInt(2)); // left or right at each peg
  const bucket = path.reduce((a, b) => a + b, 0);
  const mult = PLINKO[body.risk][bucket];
  const payout = winnings(bet, mult * factor('plinko'));
  settle(user, 'plinko', bet, payout);
  return { path, bucket, mult, payout, bet };
}

/* ------------------------------------------------------------------ crash */

const GROWTH = 0.00015;   // multiplier = e^(GROWTH x milliseconds)
const CRASH_CAP = 1000;
const rounds = new Map(); // user key -> running round
const lastCrash = new Map();

const timeFor = (mult) => Math.log(mult) / GROWTH;
const multiplierAt = (ms) => Math.floor(Math.exp(GROWTH * ms) * 100) / 100;

// P(point >= m) = 0.98 / m, so every cash-out target pays back 98%. 0 = instant bust.
function crashPoint() {
  const point = Math.floor(98 / (1 - random())) / 100;
  return point < 1 ? 0 : point;
}

function endRound(user, mult) {
  const key = user.name.toLowerCase();
  const round = rounds.get(key);
  if (!round) return null;
  rounds.delete(key);
  clearTimeout(round.timer);
  const payout = mult ? winnings(round.bet, mult > 1 ? mult * factor('crash') : mult) : 0;
  const result = {
    active: false, id: round.id, bet: round.bet, won: !!mult, mult: mult || 0, payout,
    point: Math.max(1, round.point),
  };
  lastCrash.set(key, result);
  endStake(user, 'crash', payout, round.bet);
  return result;
}

function crashView(round) {
  return { active: true, id: round.id, bet: round.bet, auto: round.auto, elapsed: Date.now() - round.start, growth: GROWTH };
}

function crash(user, body) {
  const key = user.name.toLowerCase();
  const round = rounds.get(key);
  if (body.action === 'start') {
    if (round) return crashView(round);
    const bet = betOf(user, body);
    let auto = CRASH_CAP;
    if (body.auto) {
      if (!Number.isFinite(body.auto) || body.auto < 1.01 || body.auto > CRASH_CAP) {
        throw new HttpError(400, 'Auto cash out must be from 1.01 to 1000.');
      }
      auto = Math.floor(body.auto * 100) / 100;
    }
    takeStake(user, 'crash', bet);
    const next = { id: newId(), bet, auto: body.auto ? auto : 0, point: crashPoint(), start: Date.now() };
    rounds.set(key, next);
    const cashes = auto <= next.point;
    next.timer = setTimeout(() => {
      const result = endRound(user, cashes ? auto : 0);
      if (result) notify(user, { t: 'crash', ...result });
    }, cashes ? timeFor(auto) : next.point ? timeFor(next.point) : 0);
    return crashView(next);
  }
  if (body.action === 'cashout') {
    if (!round) {
      const last = lastCrash.get(key);
      if (!last) throw new HttpError(409, 'There is no round running.');
      return last;
    }
    const mult = multiplierAt(Date.now() - round.start);
    return endRound(user, mult <= round.point ? mult : 0);
  }
  throw new HttpError(400, 'Unknown move.');
}

/* ------------------------------------------------------------------ mines */

const fields = new Map(); // user key -> running board
const MINES_CAP = 10000;  // the board cashes out by itself before going past this

function minesMultiplier(mines, picks) {
  let m = 0.98;
  for (let i = 0; i < picks; i++) m *= (25 - i) / (25 - mines - i);
  return m;
}
function maxPicks(mines) {
  let k = 1;
  while (k < 25 - mines && minesMultiplier(mines, k + 1) <= MINES_CAP) k++;
  return k;
}

function fieldView(f, over = null) {
  const picks = f.opened.length;
  return {
    active: !over, bet: f.bet, mines: f.mines, opened: f.opened,
    mult: picks ? minesMultiplier(f.mines, picks) : 1,
    next: minesMultiplier(f.mines, picks + 1),
    board: over ? f.board : null,
    result: over ? over.result : null, payout: over ? over.payout : 0,
  };
}

function endField(user, f, result, mult) {
  const payout = mult ? winnings(f.bet, mult * factor('mines')) : 0;
  fields.delete(user.name.toLowerCase());
  endStake(user, 'mines', payout, f.bet);
  return fieldView(f, { result, payout });
}

function mines(user, body) {
  const key = user.name.toLowerCase();
  let f = fields.get(key);
  if (body.action === 'start') {
    if (f) return fieldView(f);
    const bet = betOf(user, body);
    const count_ = whole(body.mines, 1, 24, 'number of mines');
    takeStake(user, 'mines', bet);
    const cells = Array.from({ length: 25 }, (_, i) => i);
    const board = [];
    for (let i = 0; i < count_; i++) board.push(cells.splice(crypto.randomInt(cells.length), 1)[0]);
    f = { bet, mines: count_, board, opened: [] };
    fields.set(key, f);
    return fieldView(f);
  }
  if (!f) throw new HttpError(409, 'There is no board in play.');
  if (body.action === 'pick') {
    const cell = whole(body.cell, 0, 24, 'square');
    if (f.opened.includes(cell)) return fieldView(f);
    if (f.board.includes(cell)) return { ...endField(user, f, 'boom', 0), hit: cell };
    f.opened.push(cell);
    if (f.opened.length >= maxPicks(f.mines)) {
      return endField(user, f, 'cleared', minesMultiplier(f.mines, f.opened.length));
    }
    return fieldView(f);
  }
  if (body.action === 'cashout') {
    if (!f.opened.length) throw new HttpError(400, 'Open at least one square first.');
    return endField(user, f, 'cashout', minesMultiplier(f.mines, f.opened.length));
  }
  throw new HttpError(400, 'Unknown move.');
}

/* ------------------------------------------------------------------- dice */

// Roll 0 to 99.99 and win if it lands under your target. Pays 98%.
function dice(user, body) {
  const bet = betOf(user, body);
  const target = whole(body.target, 2, 95, 'target');
  canPay(user, bet);
  const roll = crypto.randomInt(10000) / 100;
  const mult = 98 / target;
  const payout = roll < target ? winnings(bet, mult * factor('dice')) : 0;
  settle(user, 'dice', bet, payout);
  return { roll, target, mult: Math.round(mult * 100) / 100, payout, bet };
}

/* ------------------------------------------------------------------ wheel */

// 40 segments; the numbers are what the segment pays back. Average 0.975.
const WHEEL = [0, 2, 0, 1, 0, 2, 0, 3, 0, 1, 0, 2, 0, 3, 0, 1, 0, 2, 0, 3,
  0, 2, 0, 1, 0, 2, 0, 3, 0, 1, 0, 10, 0, 0, 0, 0, 0, 0, 0, 0];

function wheel(user, body) {
  const bet = betOf(user, body);
  canPay(user, bet);
  const index = crypto.randomInt(WHEEL.length);
  const mult = WHEEL[index];
  const payout = winnings(bet, mult * factor('wheel'));
  settle(user, 'wheel', bet, payout);
  return { index, mult, payout, bet };
}

/* ----------------------------------------------------------------- routes */

const GAMES = {
  slots: (u, b) => spin('slots', u, b),
  jackpot: (u, b) => spin('jackpot', u, b),
  roulette, blackjack, plinko, crash, mines, dice, wheel,
};
const NAMES = Object.keys(GAMES);

const buckets = new Map(); // user key -> rate limit
function play(user, game, body) {
  if (!Object.prototype.hasOwnProperty.call(GAMES, game)) throw new HttpError(404, 'No such game.');
  const key = user.name.toLowerCase();
  const now = Date.now();
  const b = buckets.get(key) || { tokens: 12, at: now };
  b.tokens = Math.min(12, b.tokens + ((now - b.at) / 1000) * 6);
  b.at = now;
  buckets.set(key, b);
  if (b.tokens < 1) throw new HttpError(429, 'Slow down a little.');
  b.tokens -= 1;
  return { ...GAMES[game](user, body), coins: user.coins };
}

// Rounds still in progress, so a reopened panel can carry on.
function state(user) {
  const key = user.name.toLowerCase();
  return {
    blackjack: hands.has(key) ? handView(hands.get(key)) : null,
    crash: rounds.has(key) ? crashView(rounds.get(key)) : null,
    mines: fields.has(key) ? fieldView(fields.get(key)) : null,
    paytables: { slots: MACHINES.slots, jackpot: MACHINES.jackpot, plinko: PLINKO, wheel: WHEEL },
    limits: { min: MIN_BET, max: MAX_BET, jackpotMin: MACHINES.jackpot.min, table: MAX_TABLE },
    high: HIGH,
  };
}

module.exports = {
  play, state, onPush, wire, NAMES, HIGH, WHEEL,
  // exported for tests
  MACHINES, PLINKO, slotMultiplier, minesMultiplier, maxPicks, crashPoint, total,
};
