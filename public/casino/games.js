/*
 * The casino panels. Every result comes from the server: these only send the
 * bet, then animate what came back.
 */
window.CasinoGames = (() => {
  'use strict';

  const { el, api, picture } = Net;
  const TITLES = {
    slots: 'Slots', jackpot: 'Jackpot Machine', roulette: 'Roulette', blackjack: 'Blackjack',
    crash: 'Crash', plinko: 'Plinko', mines: 'Mines', dice: 'Dice', wheel: 'Money Wheel', daily: 'Daily Reward',
  };
  const TAU = Math.PI * 2;

  let world = null;
  let current = null;           // the open game
  let lastBet = 25;
  const crashResults = new Map(); // round id -> result pushed by the server

  const fmt = (n) => Number(n).toLocaleString('en-US');
  const ease = (k) => 1 - (1 - k) ** 3;

  function init(engine) { world = engine; }

  /* ============================================================ shared bits */

  // A canvas of w x h CSS pixels that shrinks to fit and stays sharp.
  function stage(w, h) {
    const canvas = el('canvas', { class: 'g-stage', width: w * 2, height: h * 2 });
    canvas.style.width = w + 'px';
    const c = canvas.getContext('2d');
    return {
      canvas, w, h,
      begin() {
        c.setTransform(2, 0, 0, 2, 0, 0);
        c.clearRect(0, 0, w, h);
        return c;
      },
    };
  }

  const button = (text, onclick, extra = '') => el('button', { type: 'button', class: 'w-button ' + extra, text, onclick });

  function betControl(min, max, label = 'Bet') {
    const clamp = (v) => Math.max(min, Math.min(max, Math.floor(Number(v) || min)));
    const input = el('input', { type: 'number', min, max, step: 1, value: clamp(lastBet), inputMode: 'numeric', 'aria-label': label });
    const set = (v) => { input.value = clamp(v); lastBet = Number(input.value); SFX.play('chip'); };
    input.onchange = () => set(input.value);
    const small = [['Min', () => min], ['Half', () => input.value / 2], ['Double', () => input.value * 2],
      ['Max', () => Math.min(max, world.me.coins)]].map(([text, next]) => button(text, () => set(next()), 'quiet small'));
    const node = el('div', { class: 'g-bet' }, el('label', {}, el('span', { text: label }), Net.coin(18), input), el('div', {}, small));
    return {
      node,
      value() { input.value = clamp(input.value); lastBet = Number(input.value); return lastBet; },
      lock(on) { input.disabled = on; for (const b of small) b.disabled = on; },
    };
  }

  function statusLine() {
    const node = el('p', { class: 'g-status', role: 'status' });
    return {
      node,
      say(text, mood = '') { node.textContent = text; node.className = 'g-status ' + mood; },
    };
  }

  // "You win 40 coins" and friends, with the matching sound.
  function verdict(status, bet, payout, lead = '') {
    const start = lead ? lead + ' ' : '';
    if (payout > bet) {
      status.say(`${start}You win ${fmt(payout)} coins.`, 'good');
      SFX.play(payout >= bet * 10 ? 'bigwin' : 'win');
    } else if (payout === bet) {
      status.say(`${start}Your ${fmt(bet)} coins come back.`);
      SFX.play('coin');
    } else if (payout > 0) {
      status.say(`${start}${fmt(payout)} coins back.`);
      SFX.play('coin');
    } else {
      status.say(`${start}No win this time.`, 'bad');
      SFX.play('lose');
    }
  }

  function fail(status, err) {
    status.say(err.message, 'bad');
    SFX.play('error');
  }

  // At a High Limit table every bet says so; the server checks you are really in that room.
  const play = (game, body) => api('/api/casino/' + game, current && current.high ? { ...body, high: true } : body);
  const roundState = () => api('/api/casino/state');

  /* ================================================================== slots */

  function slots(game, machine, rules) {
    const reelNames = Object.keys(rules.weights);
    const view = stage(420, 170);
    const bet = betControl(rules.min, rules.max);
    const status = statusLine();
    const reels = [0, 1, 2].map((i) => ({ pos: i * 2, from: 0, to: 0, start: -10, time: 1, stopped: true }));
    let spinning = false;
    let flash = 0;
    let pending = null;
    const spinButton = button('Spin', spin, 'green big');

    const table = el('div', { class: 'g-paytable' });
    const line = (names, text) => el('div', {},
      picture(names.length * 30, 30, (c) => names.forEach((n, i) => Art.slotSymbol(c, n, 15 + i * 30, 15, 0.42))), el('b', { text }));
    table.append(
      ...reelNames.slice().reverse().map((n) => line([n, n, n], `x${rules.triple[n]}`)),
      line([rules.pair.symbol, rules.pair.symbol], `x${rules.pair.pays}`));

    async function spin() {
      if (spinning) return;
      spinning = true;
      const stake = bet.value();
      spinButton.disabled = true;
      bet.lock(true);
      status.say('Spinning...');
      world.holdCoins(true);
      let reply;
      try {
        reply = await play(machine, { bet: stake });
      } catch (err) {
        fail(status, err);
        finish();
        return;
      }
      if (!game.alive) return;
      const now = performance.now() / 1000;
      reels.forEach((reel, i) => {
        const n = reelNames.length;
        const target = reelNames.indexOf(reply.reels[i]);
        const from = ((reel.pos % n) + n) % n;
        reel.from = from;
        reel.to = from + n * (3 + i) + ((target - from + n) % n);
        reel.start = now;
        reel.time = 1 + i * 0.4;
        reel.stopped = false;
      });
      pending = reply;
    }

    function finish() {
      spinning = false;
      pending = null;
      spinButton.disabled = false;
      bet.lock(false);
      world.holdCoins(false);
    }

    function paint() {
      const now = performance.now() / 1000;
      const c = view.begin();
      Art.box(c, 8, 6, 404, 158, 22, machine === 'jackpot' ? '#c22f40' : '#7a3fc0', 3.5);
      let allStopped = true;
      reels.forEach((reel, i) => {
        if (!reel.stopped) {
          const k = Math.min(1, (now - reel.start) / reel.time);
          const next = reel.from + (reel.to - reel.from) * ease(k);
          if (Math.floor(next) !== Math.floor(reel.pos) && k > 0.35) SFX.play('reel', 0.7);
          reel.pos = next;
          if (k >= 1) { reel.stopped = true; reel.pos = reel.to; SFX.play('click'); } else allStopped = false;
        }
        const x = 24 + i * 128;
        Art.box(c, x, 20, 116, 130, 14, '#fff8e7', 3);
        c.save();
        Art.roundPath(c, x + 2, 22, 112, 126, 12);
        c.clip();
        const base = Math.floor(reel.pos);
        const part = reel.pos - base;
        for (let step = -1; step <= 2; step++) {
          const n = reelNames.length;
          const name = reelNames[(((base + step) % n) + n) % n];
          Art.slotSymbol(c, name, x + 58, 85 - (step - part) * 74, 1);
        }
        const shade = c.createLinearGradient(0, 20, 0, 150);
        shade.addColorStop(0, 'rgba(27,22,54,0.45)');
        shade.addColorStop(0.3, 'rgba(27,22,54,0)');
        shade.addColorStop(0.7, 'rgba(27,22,54,0)');
        shade.addColorStop(1, 'rgba(27,22,54,0.45)');
        c.fillStyle = shade;
        c.fillRect(x, 20, 116, 130);
        c.restore();
      });
      c.fillStyle = now < flash && Math.floor(now * 8) % 2 ? '#ffffff' : '#ffc933';
      c.fillRect(14, 83, 10, 4);
      c.fillRect(396, 83, 10, 4);
      if (pending && allStopped) {
        const reply = pending;
        if (reply.payout > reply.bet) flash = now + 1.6;
        verdict(status, reply.bet, reply.payout, reply.mult ? `x${reply.mult}!` : '');
        finish();
      }
    }

    status.say(machine === 'jackpot' ? 'Three crowns pays 500 times your bet.' : 'Match three to win.');
    game.paint = paint;
    return [view.canvas, status.node, bet.node, el('div', { class: 'w-buttons' }, spinButton), table];
  }

  /* =============================================================== roulette */

  const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
  const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
  const CHIPS = [1, 5, 25, 100, 500];
  const HIGH_CHIPS = [100, 500, 1000, 2500, 5000];
  const boards = { low: new Map(), high: new Map() }; // bet key -> {type, value, amount}, kept between visits
  const colorOf = (n) => (n === 0 ? '#2f9d5a' : RED.has(n) ? '#d6384c' : '#2a2c40');

  function roulette(game, limits) {
    const chips = game.high ? HIGH_CHIPS : CHIPS;
    const placed = boards[game.high ? 'high' : 'low'];
    const view = stage(250, 250);
    const status = statusLine();
    const total = el('b');
    let chip = chips[game.high ? 0 : 1];
    let history = [];
    let spinning = false;
    let angle = 0;
    let ball = -Math.PI / 2;
    let run = null;
    let winner = null;

    const sum = () => [...placed.values()].reduce((a, b) => a + b.amount, 0);
    const cells = new Map();

    function cell(type, value, text, extra = '') {
      const key = type + ':' + (value ?? '');
      const badge = el('i');
      const node = el('button', { type: 'button', class: 'g-cell ' + extra }, el('span', { text }), badge);
      node.onclick = () => {
        if (spinning) return;
        const bet = placed.get(key) || { type, value, amount: 0 };
        if (bet.amount + chip > limits.max || sum() + chip > limits.table) {
          status.say(`The most you can bet is ${fmt(limits.max)} on one spot and ${fmt(limits.table)} in total.`, 'bad');
          SFX.play('error');
          return;
        }
        bet.amount += chip;
        placed.set(key, bet);
        history.push([key, chip]);
        SFX.play('chip');
        refresh();
      };
      cells.set(key, { node, badge });
      return node;
    }

    const board = el('div', { class: 'g-roulette' });
    const zero = cell('straight', 0, '0', 'green');
    zero.style.gridArea = '1 / 1 / 4 / 2';
    board.append(zero);
    for (let n = 1; n <= 36; n++) {
      const node = cell('straight', n, String(n), RED.has(n) ? 'red' : 'black');
      node.style.gridArea = `${3 - ((n - 1) % 3)} / ${Math.ceil(n / 3) + 1}`;
      board.append(node);
    }
    for (let column = 1; column <= 3; column++) {
      const node = cell('column', column, '2:1');
      node.style.gridArea = `${4 - column} / 14`;
      board.append(node);
    }
    for (let dozen = 1; dozen <= 3; dozen++) {
      const node = cell('dozen', dozen, ['1st 12', '2nd 12', '3rd 12'][dozen - 1]);
      node.style.gridArea = `4 / ${2 + (dozen - 1) * 4} / 5 / ${6 + (dozen - 1) * 4}`;
      board.append(node);
    }
    [['low', '1-18'], ['even', 'Even'], ['red', 'Red', 'red'], ['black', 'Black', 'black'], ['odd', 'Odd'], ['high', '19-36']].forEach(([type, text, extra], i) => {
      const node = cell(type, null, text, extra);
      node.style.gridArea = `5 / ${2 + i * 2} / 6 / ${4 + i * 2}`;
      board.append(node);
    });

    const chipRow = el('div', { class: 'g-chips' });
    const chipButtons = chips.map((value) => el('button', {
      type: 'button', class: 'g-chip', text: String(value),
      onclick: () => { chip = value; SFX.play('click'); refresh(); },
    }));
    chipRow.append(el('span', { text: 'Chip' }), ...chipButtons);

    const spinButton = button('Spin', spin, 'green big');
    const undo = button('Undo', () => {
      const last = history.pop();
      if (!last || spinning) return;
      const bet = placed.get(last[0]);
      if (!bet) return;
      bet.amount -= last[1];
      if (bet.amount <= 0) placed.delete(last[0]);
      SFX.play('back');
      refresh();
    }, 'quiet');
    const clear = button('Clear', () => { if (spinning) return; placed.clear(); history = []; SFX.play('back'); refresh(); }, 'quiet');

    function refresh() {
      for (const [key, { node, badge }] of cells) {
        const bet = placed.get(key);
        badge.textContent = bet ? String(bet.amount) : '';
        badge.hidden = !bet;
        node.classList.toggle('won', !!winner && winner.has(key));
      }
      chipButtons.forEach((b, i) => b.classList.toggle('picked', chips[i] === chip));
      total.textContent = fmt(sum());
      spinButton.disabled = spinning || sum() < limits.min;
      undo.disabled = spinning;
      clear.disabled = spinning;
    }

    function winningKeys(n) {
      const keys = ['straight:' + n];
      if (n > 0) {
        keys.push(RED.has(n) ? 'red:' : 'black:', n % 2 ? 'odd:' : 'even:', n <= 18 ? 'low:' : 'high:',
          'dozen:' + Math.ceil(n / 12), 'column:' + (((n - 1) % 3) + 1));
      }
      return new Set(keys);
    }

    async function spin() {
      if (spinning || sum() < limits.min) return;
      spinning = true;
      winner = null;
      refresh();
      status.say('The wheel is spinning...');
      world.holdCoins(true);
      let reply;
      try {
        reply = await play('roulette', { bets: [...placed.values()] });
      } catch (err) {
        fail(status, err);
        spinning = false;
        world.holdCoins(false);
        refresh();
        return;
      }
      if (!game.alive) return;
      run = { reply, start: performance.now() / 1000, time: 3.6, wheelFrom: angle, ballFrom: ball };
      // finish with the ball resting in the winning pocket
      run.wheelTo = angle + TAU * 2 + Math.random() * TAU;
      const pocket = (WHEEL.indexOf(reply.number) / WHEEL.length) * TAU - Math.PI / 2;
      let target = run.wheelTo + pocket;
      while (target > ball - TAU * 5) target -= TAU;
      run.ballTo = target;
    }

    function paint() {
      const now = performance.now() / 1000;
      let radius = 78;
      if (run) {
        const k = Math.min(1, (now - run.start) / run.time);
        const before = ball;
        angle = run.wheelFrom + (run.wheelTo - run.wheelFrom) * ease(k);
        ball = run.ballFrom + (run.ballTo - run.ballFrom) * ease(k);
        radius = k < 0.6 ? 104 : 104 - 26 * ((k - 0.6) / 0.4) + Math.abs(Math.sin(k * 40)) * 7 * (1 - k);
        if (Math.floor((before / TAU) * 12) !== Math.floor((ball / TAU) * 12)) SFX.play('tick', 0.6);
        if (k >= 1) {
          const { reply } = run;
          run = null;
          spinning = false;
          winner = winningKeys(reply.number);
          const name = `${reply.number} ${reply.color}.`;
          verdict(status, reply.bet, reply.payout, name);
          world.holdCoins(false);
          refresh();
        }
      }
      const c = view.begin();
      c.save();
      c.translate(125, 125);
      Art.oval(c, 0, 0, 120, 120, '#8a5134', 4);
      Art.oval(c, 0, 0, 108, 108, '#d9a35c', 3);
      const slice = TAU / WHEEL.length;
      WHEEL.forEach((n, i) => {
        const a = angle - Math.PI / 2 + i * slice;
        c.beginPath();
        c.moveTo(0, 0);
        c.arc(0, 0, 96, a - slice / 2, a + slice / 2);
        c.closePath();
        c.fillStyle = colorOf(n);
        c.fill();
        c.strokeStyle = '#ffd76a';
        c.lineWidth = 1;
        c.stroke();
        c.save();
        c.rotate(a + Math.PI / 2);
        c.fillStyle = '#ffffff';
        c.font = `700 9px ${Art.FONT}`;
        c.textAlign = 'center';
        c.fillText(String(n), 0, -86);
        c.restore();
      });
      Art.oval(c, 0, 0, 62, 62, '#8a5134', 3);
      for (let i = 0; i < 4; i++) {
        const a = angle + (i * Math.PI) / 2;
        Art.beam(c, 0, 0, Math.cos(a) * 36, Math.sin(a) * 36, 6, '#ffc933');
      }
      Art.oval(c, 0, 0, 14, 14, '#ffc933', 3);
      if (!run && winner) Art.label(c, String([...winner][0].split(':')[1]), 0, 38, { size: 22 });
      Art.oval(c, Math.cos(ball) * radius, Math.sin(ball) * radius, 6, 6, '#ffffff', 2);
      c.restore();
    }

    status.say('Pick a chip, then click the board to place it.');
    refresh();
    game.paint = paint;
    return [view.canvas, status.node, board, chipRow,
      el('p', {}, 'Total bet: ', Net.coin(16), ' ', total),
      el('div', { class: 'w-buttons' }, undo, clear, spinButton)];
  }

  /* ============================================================== blackjack */

  const RESULTS = { bust: 'Bust.', blackjack: 'Blackjack!', win: 'You beat the dealer.', push: 'A tie.', lose: 'The dealer wins.' };

  function blackjack(game, limits) {
    const view = stage(520, 270);
    const status = statusLine();
    const bet = betControl(limits.min, limits.max);
    const deal = button('Deal', () => act('deal'), 'green big');
    const hit = button('Hit', () => act('hit'), 'big');
    const stand = button('Stand', () => act('stand'), 'big');
    const double = button('Double', () => act('double'), 'quiet big');
    let hand = null;
    let working = false;
    const born = new Map(); // card slot -> time it was dealt

    function buttons() {
      const playing = !!hand && hand.active;
      deal.hidden = playing;
      hit.hidden = stand.hidden = double.hidden = !playing;
      for (const b of [deal, hit, stand, double]) b.disabled = working;
      if (playing && (!hand.canDouble || world.me.coins < hand.bet)) double.disabled = true;
      bet.lock(playing || working);
    }

    function show(next, announce) {
      const now = performance.now() / 1000;
      const fresh = !hand || !hand.active;
      if (fresh && announce === 'deal') born.clear();
      hand = next;
      let delay = 0;
      for (const [row, cards] of [['p', hand.player], ['d', hand.active ? [hand.dealer[0], null] : hand.dealer]]) {
        cards.forEach((card, i) => {
          const key = row + i + (card ? '' : 'back');
          if (born.has(key)) return;
          born.set(key, announce ? now + delay : -10);
          delay += 0.16;
          if (announce) setTimeout(() => { if (game.alive) SFX.play('card'); }, delay * 1000);
        });
      }
      if (hand.active) {
        status.say(`You have ${hand.playerTotal}. Hit or stand?`);
        world.holdCoins(false);
        working = false;
        buttons();
        return;
      }
      working = true;
      buttons();
      setTimeout(() => {
        if (!game.alive) return;
        working = false;
        verdict(status, hand.bet, hand.payout, RESULTS[hand.result]);
        world.holdCoins(false);
        buttons();
      }, announce ? delay * 1000 + 350 : 0);
    }

    async function act(action) {
      if (working) return;
      working = true;
      buttons();
      world.holdCoins(true);
      try {
        const reply = await play('blackjack', action === 'deal' ? { action, bet: bet.value() } : { action });
        if (!game.alive) return;
        world.setCoins(reply.coins);
        show(reply, action);
      } catch (err) {
        working = false;
        world.holdCoins(false);
        fail(status, err);
        buttons();
      }
    }

    function paint() {
      const now = performance.now() / 1000;
      const c = view.begin();
      Art.box(c, 4, 4, 512, 262, 40, '#8a5134', 3.5);
      Art.box(c, 16, 16, 488, 238, 30, '#1f8a58', 3);
      Art.label(c, 'Dealer hits soft 17. Blackjack pays 3 to 2.', 260, 135, { size: 13, fill: '#d8ffe8' });
      Art.playingCard(c, 428, 30, null, 54, 76);
      if (hand) {
        const dealer = hand.active ? [hand.dealer[0], null] : hand.dealer;
        for (const [row, cards, y] of [['d', dealer, 36], ['p', hand.player, 156]]) {
          const step = Math.min(60, 280 / Math.max(1, cards.length));
          const start = 260 - ((cards.length - 1) * step + 60) / 2;
          cards.forEach((card, i) => {
            const dealt = born.get(row + i + (card ? '' : 'back')) ?? -10;
            const k = Math.max(0, Math.min(1, (now - dealt) / 0.28));
            if (now < dealt) return;
            const x = 428 + (start + i * step - 428) * ease(k);
            const cy = 30 + (y - 30) * ease(k);
            Art.playingCard(c, x, cy, card, 60, 84);
          });
        }
        Art.label(c, String(hand.dealerTotal), 52, 78, { size: 26 });
        Art.label(c, 'Dealer', 52, 54, { size: 13, fill: '#d8ffe8' });
        Art.label(c, String(hand.playerTotal), 52, 204, { size: 26, fill: '#ffe36b' });
        Art.label(c, 'You', 52, 180, { size: 13, fill: '#d8ffe8' });
        Art.coin(c, 446, 204, 13);
        Art.label(c, fmt(hand.bet), 466, 205, { size: 17, align: 'left', fill: '#ffe36b' });
      }
    }

    status.say('Place your bet and deal.');
    buttons();
    working = true;
    roundState().then((state) => {
      if (!game.alive) return;
      working = false;
      if (state.blackjack) show(state.blackjack, null);
      buttons();
    }).catch((err) => { working = false; fail(status, err); buttons(); });
    game.paint = paint;
    return [view.canvas, status.node, bet.node, el('div', { class: 'w-buttons' }, deal, hit, stand, double)];
  }

  /* ================================================================= plinko */

  const RISKS = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']];
  const ROWS = 12;
  let risk = 'medium';

  function plinko(game, limits, tables) {
    const view = stage(460, 380);
    const status = statusLine();
    const bet = betControl(limits.min, limits.max);
    const balls = [];
    const lit = new Array(ROWS + 1).fill(0);
    let asking = 0;
    const GAP = 33;
    const TOP = 36;
    const ROW = 24.5;

    const riskButtons = RISKS.map(([id, text]) => button(text, () => {
      if (balls.length || asking) return;
      risk = id;
      SFX.play('click');
      refresh();
    }, 'small'));
    const drop = button('Drop a ball', send, 'green big');

    function refresh() {
      riskButtons.forEach((b, i) => {
        b.classList.toggle('quiet', RISKS[i][0] !== risk);
        b.disabled = balls.length + asking > 0;
      });
    }

    async function send() {
      if (balls.length + asking >= 5) return;
      asking += 1;
      refresh();
      world.holdCoins(true);
      try {
        const reply = await play('plinko', { bet: bet.value(), risk });
        if (!game.alive) return;
        balls.push({ reply, start: performance.now() / 1000, row: -1, wobble: Math.random() * 6 - 3 });
      } catch (err) {
        fail(status, err);
      }
      asking -= 1;
      if (!balls.length && !asking) world.holdCoins(false);
      refresh();
    }

    const bucketColor = (mult) => (mult >= 8 ? '#ff5a6a' : mult >= 2 ? '#ffa447' : mult >= 1 ? '#ffd43b' : '#8f9bd0');

    function paint() {
      const now = performance.now() / 1000;
      const c = view.begin();
      Art.box(c, 4, 4, 452, 372, 24, '#232848', 3.5);
      for (let r = 0; r < ROWS; r++) {
        for (let j = 0; j < r + 3; j++) Art.dot(c, 230 + (j - (r + 2) / 2) * GAP, TOP + r * ROW, 4, '#ffffff');
      }
      tables.plinko[risk].forEach((mult, k) => {
        const x = 230 + (k - ROWS / 2) * GAP;
        const bump = Math.max(0, lit[k] - now) * 12;
        Art.box(c, x - 15.5, 334 + bump, 31, 26, 7, bucketColor(mult), 2.5);
        Art.label(c, String(mult), x, 347 + bump, { size: mult >= 100 ? 11 : 13, outline: 3 });
      });
      for (let i = balls.length - 1; i >= 0; i--) {
        const ball = balls[i];
        const steps = (now - ball.start) / 0.17;
        const r = Math.floor(steps);
        const { path, bucket } = ball.reply;
        if (r >= ROWS + 1) {
          balls.splice(i, 1);
          lit[bucket] = now + 0.5;
          verdict(status, ball.reply.bet, ball.reply.payout, `x${ball.reply.mult}.`);
          if (!balls.length && !asking) world.holdCoins(false);
          refresh();
          continue;
        }
        if (r !== ball.row) { ball.row = r; if (r < ROWS) SFX.play('plink', 0.7); }
        const at = (n) => 230 + (path.slice(0, n).reduce((a, b) => a + b, 0) - n / 2) * GAP;
        const part = steps - r;
        let x;
        let y;
        if (r === 0) {
          x = 230 + ball.wobble * (1 - part);
          y = 8 + (TOP - 14) * part * part;
        } else {
          // bounce from the peg in row r-1 down to the next one
          x = at(r - 1) + (at(r) - at(r - 1)) * part;
          y = TOP - 6 + (r - 1) * ROW + ROW * part - Math.sin(part * Math.PI) * 9;
          if (r === ROWS) y = TOP - 6 + (ROWS - 1) * ROW + (336 - TOP - (ROWS - 1) * ROW) * part;
        }
        Art.oval(c, x, y, 7.5, 7.5, '#ffc933', 2.5);
        Art.dot(c, x - 2.5, y - 2.5, 2, '#ffffff');
      }
    }

    status.say('Pick a risk level and drop a ball.');
    refresh();
    game.paint = paint;
    return [view.canvas, status.node, el('div', { class: 'g-row' }, el('span', { text: 'Risk' }), riskButtons),
      bet.node, el('div', { class: 'w-buttons' }, drop)];
  }

  /* ================================================================== crash */

  function crash(game, limits) {
    const view = stage(500, 260);
    const status = statusLine();
    const bet = betControl(limits.min, limits.max);
    const auto = el('input', { type: 'number', min: 1.01, max: 1000, step: 0.1, placeholder: 'off', inputMode: 'decimal', 'aria-label': 'Auto cash out multiplier' });
    const go = button('Start', start, 'green big');
    const out = button('Cash out', cashout, 'big');
    let round = null;      // running round
    let ended = null;      // last finished round
    let working = false;

    function buttons() {
      go.hidden = !!round;
      out.hidden = !round;
      go.disabled = working;
      out.disabled = working;
      bet.lock(!!round || working);
      auto.disabled = !!round || working;
    }

    const multiplier = () => Math.floor(Math.exp(round.growth * (round.elapsed + performance.now() - round.seen)) * 100) / 100;

    function begin(view_) {
      round = { ...view_, seen: performance.now() };
      ended = null;
      status.say(round.auto ? `Auto cash out at ${round.auto}x.` : 'Cash out before it crashes.');
      buttons();
      const early = crashResults.get(round.id);
      if (early) finish(early);
    }

    function finish(result) {
      if (!round || result.id !== round.id) return;
      crashResults.delete(result.id);
      round = null;
      ended = { ...result, at: performance.now() };
      if (result.won) verdict(status, result.bet, result.payout, `Out at ${result.mult.toFixed(2)}x.`);
      else {
        status.say(`Crashed at ${result.point.toFixed(2)}x.`, 'bad');
        SFX.play('boom');
      }
      buttons();
    }

    async function start() {
      if (working || round) return;
      const body = { action: 'start', bet: bet.value() };
      if (auto.value.trim()) body.auto = Number(auto.value);
      working = true;
      buttons();
      try {
        const reply = await play('crash', body);
        working = false;
        if (!game.alive) return;
        SFX.play('select');
        begin(reply);
      } catch (err) {
        working = false;
        fail(status, err);
        buttons();
      }
    }

    async function cashout() {
      if (working || !round) return;
      working = true;
      buttons();
      try {
        const reply = await play('crash', { action: 'cashout' });
        working = false;
        if (!game.alive) return;
        finish(reply);
      } catch (err) {
        working = false;
        fail(status, err);
      }
      buttons();
    }

    function paint() {
      const c = view.begin();
      Art.box(c, 4, 4, 492, 252, 24, '#1f2442', 3.5);
      let value = 1;
      let color = '#8f9bd0';
      if (round) { value = multiplier(); color = '#6dffa8'; }
      else if (ended) {
        value = ended.won ? ended.mult : ended.point;
        color = ended.won ? '#ffd43b' : '#ff6f7d';
      }
      const top = Math.max(2, value * 1.15);
      c.strokeStyle = 'rgba(255,255,255,0.12)';
      c.lineWidth = 1;
      for (let i = 1; i <= 4; i++) {
        const y = 232 - i * 45;
        c.beginPath();
        c.moveTo(24, y);
        c.lineTo(476, y);
        c.stroke();
      }
      if (round || ended) {
        const span = Math.log(Math.max(1.0001, value));
        const duration = Math.max(span, Math.log(2));
        c.beginPath();
        let x = 24;
        let y = 232;
        c.moveTo(x, y);
        for (let i = 1; i <= 60; i++) {
          const s = (span * i) / 60;
          x = 24 + (s / duration) * 420;
          y = 232 - ((Math.exp(s) - 1) / (top - 1)) * 190;
          c.lineTo(x, y);
        }
        c.strokeStyle = color;
        c.lineWidth = 6;
        c.lineCap = 'round';
        c.stroke();
        if (round) {
          // a little rocket riding the end of the curve
          Art.oval(c, x, y, 11, 11, '#ffc933', 3);
          Art.star(c, x - 14, y + 10, 7 + Math.random() * 3, '#ff8a4c');
        } else if (!ended.won) {
          Art.star(c, x, y, 22, '#ff6f7d');
          Art.star(c, x, y, 11, '#ffd43b');
        } else {
          Art.coin(c, x, y, 12);
        }
      }
      Art.label(c, value.toFixed(2) + 'x', 250, 90, { size: 54, fill: color });
      if (round) {
        Art.label(c, `Cash out now: ${fmt(Math.floor(round.bet * value))}`, 250, 135, { size: 17 });
      } else if (ended) {
        Art.label(c, ended.won ? 'Cashed out' : 'Crashed', 250, 135, { size: 19, fill: color });
      }
    }

    status.say('Bet, start, and cash out before the crash.');
    working = true;
    buttons();
    roundState().then((state) => {
      working = false;
      if (!game.alive) return;
      if (state.crash) begin(state.crash);
      buttons();
    }).catch((err) => { working = false; fail(status, err); buttons(); });
    game.paint = paint;
    game.crash = finish;
    return [view.canvas, status.node, bet.node,
      el('div', { class: 'g-bet' }, el('label', {}, el('span', { text: 'Auto cash out at' }), auto, el('span', { text: 'x' }))),
      el('div', { class: 'w-buttons' }, go, out)];
  }

  /* ================================================================== mines */

  let mineCount = 3;

  function drawSquare(canvas, kind) {
    const c = canvas.getContext('2d');
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.clearRect(0, 0, 44, 44);
    if (kind === 'star') {
      Art.star(c, 22, 22, 16, Art.OUTLINE);
      Art.star(c, 22, 22, 13, '#ffd43b');
    } else if (kind === 'mine') {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        Art.beam(c, 22, 24, 22 + Math.cos(a) * 15, 24 + Math.sin(a) * 15, 3.5, '#4a4f6e');
      }
      Art.oval(c, 22, 24, 11, 11, '#2a2c40', 2.5);
      Art.dot(c, 18, 20, 3, '#ffffff');
    }
  }

  function mines(game, limits) {
    const status = statusLine();
    const bet = betControl(limits.min, limits.max);
    const info = el('p', { class: 'g-mult' });
    const count = el('select', { 'aria-label': 'Number of mines' },
      Array.from({ length: 24 }, (_, i) => el('option', { value: i + 1, text: String(i + 1) })));
    count.value = mineCount;
    count.onchange = () => { mineCount = Number(count.value); SFX.play('click'); };
    let field = null;
    let working = false;

    const grid = el('div', { class: 'g-mines' });
    const squares = Array.from({ length: 25 }, (_, i) => {
      const canvas = el('canvas', { width: 88, height: 88 });
      const node = el('button', { type: 'button', 'aria-label': `Square ${i + 1}`, onclick: () => pick(i) }, canvas);
      grid.append(node);
      return { node, canvas };
    });
    const go = button('Start', () => act({ action: 'start', bet: bet.value(), mines: Number(count.value) }), 'green big');
    const out = button('Cash out', () => act({ action: 'cashout' }), 'big');

    function refresh(hit) {
      const playing = !!field && field.active;
      squares.forEach(({ node, canvas }, i) => {
        const opened = !!field && field.opened.includes(i);
        const mine = !!field && !!field.board && field.board.includes(i);
        const shown = opened || (!!field && !!field.board);
        drawSquare(canvas, mine ? 'mine' : shown ? 'star' : '');
        node.className = (opened ? 'open' : '') + (mine && i === hit ? ' hit' : '') + (shown && !opened ? ' faded' : '');
        node.disabled = !playing || opened || working;
      });
      go.hidden = playing;
      out.hidden = !playing;
      go.disabled = working;
      out.disabled = working || !field || !field.opened.length;
      count.disabled = playing || working;
      bet.lock(playing || working);
      if (playing) {
        const now = field.opened.length ? Math.floor(field.bet * field.mult) : 0;
        out.textContent = now ? `Cash out ${fmt(now)}` : 'Cash out';
        info.textContent = `${field.mines} mines. Now ${field.mult.toFixed(2)}x, next square ${field.next.toFixed(2)}x.`;
      } else {
        info.textContent = 'More mines, bigger multipliers.';
      }
    }

    function show(reply) {
      const before = field ? field.opened.length : 0;
      field = reply;
      if (reply.result === 'boom') {
        status.say('Boom! That was a mine.', 'bad');
        SFX.play('boom');
      } else if (reply.result) {
        verdict(status, reply.bet, reply.payout, reply.result === 'cleared' ? 'Board cleared!' : `${reply.mult.toFixed(2)}x.`);
      } else {
        if (reply.opened.length > before) SFX.play('safe');
        status.say(reply.opened.length ? 'Safe. Keep going or cash out.' : 'Pick a square.');
      }
    }

    async function act(body) {
      if (working) return;
      working = true;
      refresh();
      let hit;
      try {
        const reply = await play('mines', body);
        if (!game.alive) return;
        working = false;
        hit = reply.hit;
        show(reply);
      } catch (err) {
        working = false;
        fail(status, err);
      }
      refresh(hit);
    }
    const pick = (cell) => act({ action: 'pick', cell });

    status.say('Choose how many mines, then start.');
    refresh();
    roundState().then((state) => {
      if (!game.alive || !state.mines) return;
      show(state.mines);
      refresh();
    }).catch((err) => fail(status, err));
    return [grid, status.node, info,
      el('div', { class: 'g-bet' }, el('label', {}, el('span', { text: 'Mines' }), count)),
      bet.node, el('div', { class: 'w-buttons' }, go, out)];
  }

  /* =================================================================== dice */

  let diceTarget = 50;

  function dice(game, limits) {
    const view = stage(440, 150);
    const status = statusLine();
    const bet = betControl(limits.min, limits.max);
    const info = el('p', { class: 'g-mult' });
    const slider = el('input', { type: 'range', min: 2, max: 95, step: 1, value: diceTarget, class: 'g-slider', 'aria-label': 'Roll under' });
    let shown = 50;
    let run = null;
    let last = null;
    const roll = button('Roll', send, 'green big');

    function refresh() {
      diceTarget = Number(slider.value);
      info.textContent = `Win if the roll is under ${diceTarget}. Chance ${diceTarget}%, pays ${(98 / diceTarget).toFixed(2)}x.`;
    }
    slider.oninput = () => { last = null; refresh(); };

    async function send() {
      if (run) return;
      run = { start: performance.now() / 1000, reply: null };
      roll.disabled = slider.disabled = true;
      bet.lock(true);
      world.holdCoins(true);
      status.say('Rolling...');
      try {
        const reply = await play('dice', { bet: bet.value(), target: diceTarget });
        if (!game.alive) return;
        run.reply = reply;
      } catch (err) {
        fail(status, err);
        finish();
      }
    }

    function finish() {
      run = null;
      roll.disabled = slider.disabled = false;
      bet.lock(false);
      world.holdCoins(false);
    }

    function paint() {
      const now = performance.now() / 1000;
      if (run) {
        if (run.reply && now - run.start > 0.7) {
          last = run.reply;
          shown = last.roll;
          verdict(status, last.bet, last.payout, `Rolled ${last.roll.toFixed(2)}.`);
          finish();
        } else {
          shown = Math.random() * 100;
          if (Math.random() < 0.25) SFX.play('tick', 0.5);
        }
      }
      const c = view.begin();
      Art.box(c, 4, 4, 432, 142, 22, '#1d2b26', 3.5);
      const x = (n) => 30 + (n / 100) * 380;
      Art.box(c, 28, 96, 384, 20, 9, '#8c3440', 3);
      Art.box(c, 28, 96, Math.max(18, x(diceTarget) - 28), 20, 9, '#3c8c5c', 3);
      for (const n of [0, 25, 50, 75, 100]) Art.label(c, String(n), x(n), 132, { size: 11, fill: '#c8d8d0' });
      Art.box(c, x(shown) - 4, 88, 8, 36, 3, '#f4efe2', 2.5);
      const colour = !last || run ? '#ffffff' : last.payout > 0 ? '#8ee0a0' : '#ff8a90';
      Art.label(c, shown.toFixed(2), 220, 52, { size: 44, fill: colour });
    }

    status.say('Set your odds and roll.');
    refresh();
    game.paint = paint;
    return [view.canvas, status.node, el('div', { class: 'g-row' }, el('span', { text: 'Roll under' }), slider), info,
      bet.node, el('div', { class: 'w-buttons' }, roll)];
  }

  /* ================================================================== wheel */

  const SEGMENT = { 0: '#2c2a36', 1: '#5c6c8c', 2: '#3c7c5c', 3: '#9c6c34', 10: '#c4a23c' };

  function wheel(game, limits, tables) {
    const segments = tables.wheel;
    const view = stage(300, 300);
    const status = statusLine();
    const bet = betControl(limits.min, limits.max);
    const slice = TAU / segments.length;
    let angle = 0;
    let run = null;
    const spin = button('Spin', send, 'green big');

    async function send() {
      if (run) return;
      run = {};
      spin.disabled = true;
      bet.lock(true);
      world.holdCoins(true);
      status.say('Spinning...');
      let reply;
      try {
        reply = await play('wheel', { bet: bet.value() });
      } catch (err) {
        fail(status, err);
        finish();
        return;
      }
      if (!game.alive) return;
      // the pointer is at the top: turn until the winning segment sits under it
      const wanted = -(reply.index + 0.5) * slice;
      let to = wanted;
      while (to < angle + TAU * 4) to += TAU;
      run = { reply, from: angle, to, start: performance.now() / 1000, time: 3.4 };
    }

    function finish() {
      run = null;
      spin.disabled = false;
      bet.lock(false);
      world.holdCoins(false);
    }

    function paint() {
      const now = performance.now() / 1000;
      if (run && run.reply) {
        const k = Math.min(1, (now - run.start) / run.time);
        const before = Math.floor(angle / slice);
        angle = run.from + (run.to - run.from) * ease(k);
        if (Math.floor(angle / slice) !== before) SFX.play('tick', 0.6);
        if (k >= 1) {
          const { reply } = run;
          verdict(status, reply.bet, reply.payout, `${reply.mult}x.`);
          finish();
        }
      }
      const c = view.begin();
      Art.oval(c, 150, 152, 142, 142, '#8a6c30', 4);
      segments.forEach((mult, i) => {
        const a = angle - Math.PI / 2 + i * slice;
        c.beginPath();
        c.moveTo(150, 152);
        c.arc(150, 152, 130, a, a + slice);
        c.closePath();
        c.fillStyle = SEGMENT[mult] || SEGMENT[0];
        c.fill();
        c.strokeStyle = '#e0bc52';
        c.lineWidth = 1;
        c.stroke();
        c.save();
        c.translate(150, 152);
        c.rotate(a + slice / 2 + Math.PI / 2);
        c.fillStyle = '#ffffff';
        c.font = `700 11px ${Art.FONT}`;
        c.textAlign = 'center';
        c.fillText(String(mult), 0, -114);
        c.restore();
      });
      Art.oval(c, 150, 152, 34, 34, '#e0bc52', 3.5);
      Art.poly(c, [138, 4, 162, 4, 150, 34], '#d8404c', 3);
    }

    status.say('Place a bet and spin.');
    game.paint = paint;
    return [view.canvas, status.node,
      el('p', { class: 'g-mult', text: 'Segments pay 1x, 2x, 3x or 10x your bet. Dark segments pay nothing.' }),
      bet.node, el('div', { class: 'w-buttons' }, spin)];
  }

  /* ================================================================== daily */

  function daily(game) {
    const view = stage(260, 130);
    const status = statusLine();
    const claim = button('Claim', collect, 'green big');
    const streakLine = el('p');
    let info = null;
    let loadedAt = 0;
    let burstAt = -10;

    function show(next) {
      info = next;
      loadedAt = Date.now();
      claim.disabled = !info.ready;
      claim.textContent = info.ready ? `Claim ${fmt(info.reward)} coins` : 'Come back later';
      streakLine.textContent = info.streak
        ? `Streak: ${info.streak} day${info.streak === 1 ? '' : 's'} in a row.`
        : 'Come back every day to build a streak and earn more.';
    }

    async function collect() {
      claim.disabled = true;
      try {
        const reply = await api('/api/daily', {});
        if (!game.alive) return;
        burstAt = performance.now() / 1000;
        SFX.play('bigwin');
        show(reply.user.daily);
        status.say(`You got ${fmt(reply.reward)} coins. Day ${reply.streak} of your streak.`, 'good');
      } catch (err) {
        fail(status, err);
      }
    }

    async function load() {
      try {
        const { user } = await api('/api/me');
        if (game.alive) show(user.daily);
      } catch (err) {
        fail(status, err);
      }
    }

    function paint() {
      const now = performance.now() / 1000;
      const c = view.begin();
      for (let i = 0; i < 5; i++) {
        for (let j = 0; j <= i % 3 + 1; j++) Art.coin(c, 60 + i * 35, 108 - j * 9, 17);
      }
      const k = now - burstAt;
      if (k < 1.4) {
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * TAU;
          Art.coin(c, 130 + Math.cos(a) * k * 150, 70 + Math.sin(a) * k * 80 + k * k * 60, 9);
        }
      }
      if (info && !info.ready) {
        const left = Math.max(0, info.nextAt - Date.now());
        const h = Math.floor(left / 3600000);
        const m = Math.floor(left / 60000) % 60;
        const s = Math.floor(left / 1000) % 60;
        status.say(`Next reward in ${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s.`);
        if (!left && Date.now() - loadedAt > 3000) { loadedAt = Date.now(); load(); }
      }
    }

    claim.disabled = true;
    load();
    game.paint = paint;
    return [view.canvas, streakLine, status.node, el('div', { class: 'w-buttons' }, claim)];
  }

  /* ================================================================== open */

  let paytables = null;

  async function open(name, options = {}) {
    if (!TITLES[name]) return;
    const high = !!options.high && name !== 'daily' && name !== 'jackpot';
    let state = paytables;
    if (name !== 'daily' && !state) {
      try {
        state = paytables = await roundState();
      } catch (err) {
        world.toast(err.message);
        return;
      }
    }
    const game = { name, high, alive: true, paint: null, crash: null };
    const tables = state && state.paytables;
    const limits = state && (high ? state.high : state.limits);
    SFX.play('open');
    // The panel first: closing the old one must not touch the new game.
    world.openPanel(TITLES[name] + (high ? ' - High Limit' : ''), [], {
      wide: name !== 'daily' && name !== 'mines',
      paint: () => { if (game.paint) game.paint(); },
      onClose: () => {
        game.alive = false;
        if (current === game) current = null;
        world.send({ t: 'at', game: null });
      },
    });
    current = game;
    let content;
    if (name === 'slots') content = slots(game, 'slots', { ...tables.slots, ...(high ? { min: limits.min } : {}), max: limits.max });
    else if (name === 'dice') content = dice(game, limits);
    else if (name === 'wheel') content = wheel(game, limits, tables);
    else if (name === 'jackpot') content = slots(game, 'jackpot', { ...tables.jackpot, max: limits.max });
    else if (name === 'roulette') content = roulette(game, limits);
    else if (name === 'blackjack') content = blackjack(game, limits);
    else if (name === 'plinko') content = plinko(game, limits, tables);
    else if (name === 'crash') content = crash(game, limits);
    else if (name === 'mines') content = mines(game, limits);
    else content = daily(game);
    world.setPanel(content);
    if (name !== 'daily') world.send({ t: 'at', game: name });
  }

  // The server says a Crash round ended (it crashed, or auto cash out fired).
  function crashPushed(result) {
    crashResults.set(result.id, result);
    if (crashResults.size > 8) crashResults.delete(crashResults.keys().next().value);
    if (current && current.crash) current.crash(result);
  }

  return { init, open, crashPushed };
})();
