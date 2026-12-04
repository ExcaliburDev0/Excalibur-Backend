'use strict';
/*
 * The games list, quick chat and the wishing well. Cosmetics and their prices
 * are in public/shared/items.js.
 * long / how / facts feed the game's own page.
 */
const place = (id, name, hue, category, desc, long, how, facts, extra = {}) => ({
  id, name, hue, category, desc, long, how, facts, price: 0, href: `/${id}/`, ...extra,
});
const table = (id, name, hue, desc, how) => ({
  id, name, hue, category: 'casino', desc, long: desc, how, facts: [['dice', 'Casino floor'], ['coin', 'Bets from 5 coins']], price: 0, href: `/casino/?game=${id}`,
});
const arcade = (id, name, hue, category, desc, long, how, price = 0) => ({
  id, name, hue, category, desc, long, how, price, href: `/games/${id}/dist/`, arcade: true,
  facts: [['pad', 'Single player'], ['trophy', 'Leaderboard'], ['coin', 'Coins for score']],
});

const GAMES = [
  place('hub', 'The Island', 135, 'social', 'The main lobby. Walk, talk, find something to do.',
    'Town square, portal plaza, the slot row and the way into the casino. This is where everyone ends up.',
    ['WASD or click to move, Shift to sprint.', 'E uses whatever has a prompt over it.', 'Portals up north lead to the arcade games.'],
    [['users', 'Shared world'], ['chat', 'Chat and emotes']], { href: '/hub/' }),
  place('casino', 'The Casino', 42, 'casino', 'Table floor, high limit, sports bar, rooftop.',
    'Several rooms, live tables with other players at them, a cashier, a high limit room behind a rope, and a terrace on the roof.',
    ['Walk to a table and press E.', 'The High Limit room needs 5,000 coins to get in.', 'The ATM in the lobby pays your daily reward.'],
    [['users', 'Shared world'], ['dice', '9 games']]),
  arcade('siege', 'Neon Siege', 280, 'action', 'Twin-stick shooter. Waves keep coming.',
    'Hold the middle of the arena while the waves get meaner. Pick up weapon drops and do not stand still.',
    ['WASD to move, mouse to aim and fire.', 'On touch: left thumb moves, right thumb aims.', 'Every fifth wave brings something large.']),
  arcade('rooftop', 'Rooftop Run', 18, 'action', 'Endless runner. The city does not wait.',
    'Jump the gaps, slide under the signs, keep your speed. One mistake ends the run.',
    ['Space or up to jump, twice for a double jump.', 'Down to slide.', 'Coins on the roofs add to your score.']),
  arcade('beatline', 'Beat Line', 200, 'rhythm', 'Four lanes. Hit the notes, keep the streak.',
    'A track generated on the spot that gets denser as it goes. Streaks multiply your score.',
    ['D F J K for the four lanes, or tap them.', 'Hit when the note crosses the line.', 'Too many misses ends the set.']),
  arcade('gridlock', 'Gridlock', 160, 'puzzle', 'Fit the shapes, clear the lines.',
    'Drop pieces on a 9 by 9 board. Full rows, columns and boxes clear. Combos pay.',
    ['Drag a piece onto the board.', 'Clear several at once for a combo.', 'The run ends when nothing fits.']),
  arcade('lastline', 'Last Line', 90, 'strategy', 'Tower defence. Spend well, leak nothing.',
    'Build along the road, upgrade what works, sell what does not.',
    ['Pick a tower, click an empty plot.', 'Click a tower to upgrade or sell it.', 'Twenty leaks and it is over.'], 500),
  table('slots', 'Slots', 285, 'Three reels. The row outside never closes.', ['Pick a bet and spin.', 'Three of a kind pays the table.']),
  table('blackjack', 'Blackjack', 145, 'Closer to 21 than the dealer.', ['Hit, stand or double.', 'Dealer hits soft 17.']),
  table('roulette', 'Roulette', 0, 'Chips down, wheel spins.', ['Place chips on numbers or groups.', 'Spin.']),
  table('crash', 'Crash', 24, 'Cash out before it drops.', ['Place a bet.', 'Cash out before the line crashes.']),
  table('plinko', 'Plinko', 205, 'Twelve rows of pegs. Gravity decides.', ['Pick a risk level.', 'Drop the ball.']),
  table('mines', 'Mines', 100, 'Open squares. Do not open the wrong one.', ['Choose how many mines.', 'Cash out whenever you like.']),
  table('dice', 'Dice', 250, 'Call your own odds.', ['Pick a target.', 'Roll under it to win.']),
  table('wheel', 'Money Wheel', 55, 'One spin, one segment.', ['Place a bet.', 'Spin the wheel.']),
];

const CATEGORIES = ['social', 'action', 'rhythm', 'puzzle', 'strategy', 'casino'];

const QUICK_CHAT = ['Yo.', 'On my way.', 'Nice fit.', 'GG.', 'Appreciated.', 'Over here.', 'Casino?', 'Later.'];

const FORTUNES = [
  'The well accepts your coin and offers nothing legally binding.',
  'Someone nearby has a worse outfit than you. Cherish it.',
  'Next spin: who knows. That is rather the point.',
  'A snowman has opinions about you. Mostly fine ones.',
  'You will sprint into a bench today.',
  'The well says walk away while you are up.',
  'Great things await. Unrelated: ring the bell by the sea.',
  'The dealer likes you. The cards do not care.',
];

module.exports = { GAMES, CATEGORIES, QUICK_CHAT, FORTUNES };
