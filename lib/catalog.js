'use strict';
/* Everything that is listed or sold. Edit names and prices here. */
const { PORTAL_GAMES } = require('../public/shared/maps.js');

const portal = (id) => PORTAL_GAMES.find((g) => g.id === id);
const soon = (id, blurb, category, price) => ({
  id, name: portal(id).name, color: portal(id).color, blurb, category, price, href: null,
});
const casino = (id, name, color, blurb) => ({
  id, name, color, blurb, category: 'casino', price: 0, href: `/casino/?game=${id}`,
});

const GAMES = [
  { id: 'hub', name: 'Hub World', color: '#6bdc7a', blurb: 'Walk the island, chat and meet people.', category: 'social', price: 0, href: '/hub/' },
  { id: 'casino', name: 'Lucky Casino', color: '#ffc933', blurb: 'Tables, slots, arcade and a dance floor.', category: 'casino', price: 0, href: '/casino/' },
  casino('slots', 'Slots', '#c07cff', 'Match three on the reels.'),
  casino('blackjack', 'Blackjack', '#3fbf7a', 'Get closer to 21 than the dealer.'),
  casino('roulette', 'Roulette', '#ff6b6b', 'Pick your numbers and spin the wheel.'),
  casino('crash', 'Crash', '#ff8a4c', 'Cash out before the climb crashes.'),
  casino('plinko', 'Plinko', '#45c2ff', 'Drop a ball through twelve rows of pegs.'),
  casino('mines', 'Mines', '#7fd45a', 'Clear squares and dodge the mines.'),
  soon('turbo-karts', 'Bumpy little karts on looping tracks.', 'action', 0),
  soon('balloon-pop', 'Pop them all before they float away.', 'action', 0),
  soon('goal-rush', 'Two goals, one very bouncy ball.', 'sports', 0),
  soon('snack-stack', 'Stack the tallest sandwich in town.', 'puzzle', 500),
  soon('snow-brawl', 'Snowball fights with forts and friends.', 'action', 800),
  soon('mini-golf', 'Eighteen silly holes.', 'sports', 1200),
];

const CATEGORIES = [
  { id: 'all', name: 'All' }, { id: 'social', name: 'Social' }, { id: 'casino', name: 'Casino' },
  { id: 'action', name: 'Action' }, { id: 'sports', name: 'Sports' }, { id: 'puzzle', name: 'Puzzle' },
];

// Cosmetics, id -> price. A price of 0 means everyone has it.
const COLORS = {
  '#ff6b6b': 0, '#ffd43b': 0, '#6bdc7a': 0, '#58a8ff': 0,
  '#ffa447': 150, '#43d6c5': 150, '#a07cff': 150, '#ff84c1': 150,
  '#f4f6ff': 400, '#4a4f6e': 400, '#f2b84b': 1000,
};
const HATS = { none: 0, cap: 0, party: 200, flower: 200, beanie: 300, headphones: 400, viking: 500, tophat: 600, crown: 1500 };
const TRAILS = { none: 0, dots: 250, snow: 300, bubbles: 400, hearts: 500, stars: 600, confetti: 800, rainbow: 1200 };
const SHOP = { color: COLORS, hat: HATS, trail: TRAILS };

const QUICK_CHAT = ['Hi!', 'Follow me!', 'Nice hat!', 'Good game!', 'Thanks!', 'Over here!', 'Casino?', 'Bye!'];

const FORTUNES = [
  'Plink. Your next hat will suit you very well.',
  'Splash. Someone nice is about to say hi.',
  'The coin spins twice. Today is a good day for a walk.',
  'Plop. The snowmen say hello.',
  'Ripples spell it out: ring the bell by the sea.',
  'The well says thank you. Very politely.',
];

module.exports = { GAMES, CATEGORIES, SHOP, QUICK_CHAT, FORTUNES };
