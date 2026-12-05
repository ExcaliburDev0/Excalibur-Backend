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
  place('hub', 'The Island', 135, 'social', 'The main lobby. Walk around, chat and start games.',
    'Town square, game portals, the outdoor slot row and the entrance to the casino. A shared world.',
    ['WASD or click to move, Shift to sprint.', 'E uses whatever has a prompt over it.', 'Portals up north lead to the arcade games.'],
    [['users', 'Shared world'], ['chat', 'Chat and emotes']], { href: '/hub/' }),
  place('casino', 'The Casino', 42, 'casino', 'Table floor, High Limit, lounge and rooftop.',
    'Several connected areas with shared tables, a cashier, a High Limit room and a rooftop terrace.',
    ['Walk to a table and press E.', 'The High Limit room needs 5,000 coins to get in.', 'The ATM in the lobby pays your daily reward.'],
    [['users', 'Shared world'], ['dice', '9 games']]),
  arcade('siege', 'Neon Siege', 280, 'action', 'Twin-stick shooter with endless waves.',
    'Survive wave after wave in a closed arena. Weapon drops change how you shoot.',
    ['WASD to move, mouse to aim and fire.', 'On touch: left thumb moves, right thumb aims.', 'Every fifth wave includes a large enemy.']),
  arcade('rooftop', 'Rooftop Run', 18, 'action', 'Endless runner across city rooftops.',
    'Jump gaps and slide under signs as the speed builds. One mistake ends the run.',
    ['Space or up to jump, twice for a double jump.', 'Down to slide.', 'Coins on the roofs add to your score.']),
  arcade('beatline', 'Beat Line', 200, 'rhythm', 'Four lanes. Hit the notes, keep the streak.',
    'A track generated on the spot that gets denser as it goes. Streaks multiply your score.',
    ['D F J K for the four lanes, or tap them.', 'Hit when the note crosses the line.', 'Too many misses ends the set.']),
  arcade('gridlock', 'Gridlock', 160, 'puzzle', 'Fit the shapes, clear the lines.',
    'Place pieces on a 9 by 9 board. Full rows, columns and boxes clear, and combos score more.',
    ['Drag a piece onto the board.', 'Clear several at once for a combo.', 'The run ends when nothing fits.']),
  arcade('lastline', 'Last Line', 90, 'strategy', 'Tower defence along a winding road.',
    'Build towers beside the road, upgrade them, or sell them to rebuild.',
    ['Pick a tower, click an empty plot.', 'Click a tower to upgrade or sell it.', 'The run ends after twenty enemies get through.'], 500),
  table('slots', 'Slots', 285, 'Three reels, indoors or on the row outside.', ['Pick a bet and spin.', 'Three of a kind pays the table.']),
  table('blackjack', 'Blackjack', 145, 'Get closer to 21 than the dealer.', ['Hit, stand or double.', 'Dealer hits soft 17.']),
  table('roulette', 'Roulette', 0, 'Place chips and spin the wheel.', ['Place chips on numbers or groups.', 'Spin.']),
  table('crash', 'Crash', 24, 'Cash out before the line crashes.', ['Place a bet.', 'Cash out before the line crashes.']),
  table('plinko', 'Plinko', 205, 'Drop a ball through twelve rows of pegs.', ['Pick a risk level.', 'Drop the ball.']),
  table('mines', 'Mines', 100, 'Open squares and avoid the mines.', ['Choose how many mines.', 'Cash out whenever you like.']),
  table('dice', 'Dice', 250, 'Choose your own odds.', ['Pick a target.', 'Roll under it to win.']),
  table('wheel', 'Money Wheel', 55, 'One spin, one segment.', ['Place a bet.', 'Spin the wheel.']),
];

const CATEGORIES = ['social', 'action', 'rhythm', 'puzzle', 'strategy', 'casino'];

const QUICK_CHAT = ['Hello.', 'On my way.', 'Nice outfit.', 'GG.', 'Thanks.', 'Over here.', 'Casino?', 'Bye.'];

const FORTUNES = [
  'The coin sinks. Good luck.',
  'A good day to try a game you have not played.',
  'Say hello to someone in the square.',
  'The bell by the sea is worth a visit.',
  'Check your quests before you leave.',
  'Patience helps on the Mines table.',
  'The rooftop has the best view in the casino.',
  'Your next run could be your best one.',
];

module.exports = { GAMES, CATEGORIES, QUICK_CHAT, FORTUNES };
