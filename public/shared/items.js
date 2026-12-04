/*
 * Every cosmetic in the game: data only. The server (prices, ownership) and the
 * browser (shop, drawing) both read this file. Add an item by adding a line.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Items = api;
})(this, function () {
  'use strict';

  // slot: [label, ids that are free for everyone]
  const SLOTS = {
    color: 'Body colour', hat: 'Hat', hair: 'Hair', face: 'Face', top: 'Top', bottom: 'Bottoms',
    shoes: 'Shoes', back: 'Back', trail: 'Trail', pet: 'Pet', emote: 'Emote', namecolor: 'Name colour',
    bubble: 'Chat bubble', title: 'Title', entrance: 'Entrance',
  };
  const CUSTOM_SLOTS = ['hat', 'face', 'top', 'back', 'pet']; // what the Cosmetic Maker can make
  const RARITIES = [
    { id: 'common', name: 'Common', color: '#cfd6e6' },
    { id: 'rare', name: 'Rare', color: '#4f9bff' },
    { id: 'epic', name: 'Epic', color: '#b46bff' },
    { id: 'legendary', name: 'Legendary', color: '#ffb43a' },
  ];
  const rarityOf = (price) => (price >= 2000 ? 3 : price >= 750 ? 2 : price >= 300 ? 1 : 0);

  const list = [];
  const byKey = new Map(); // "slot:id" -> item
  function add(slot, id, name, price, style, c1, c2, desc) {
    const item = { slot, id, name, price, style: style || id, c1: c1 || null, c2: c2 || null, desc: desc || '', rarity: rarityOf(price) };
    list.push(item);
    byKey.set(slot + ':' + id, item);
  }
  // rows: [id, name, price, style, colour, second colour, description]
  const many = (slot, rows) => rows.forEach((r) => add(slot, ...r));

  /* body colours (the character itself never changes) */
  many('color', [
    ['#ff6b6b', 'Brick', 0], ['#ffd43b', 'Mustard', 0], ['#6bdc7a', 'Lime', 0], ['#58a8ff', 'Cobalt', 0],
    ['#ffa447', 'Ember', 150], ['#43d6c5', 'Teal', 150], ['#a07cff', 'Violet', 150], ['#ff84c1', 'Magenta', 150],
    ['#f4f6ff', 'Chalk', 400], ['#4a4f6e', 'Slate', 400], ['#f2b84b', 'Bullion', 1000],
    ['#2b2f38', 'Onyx', 800], ['#7a1f2b', 'Oxblood', 600], ['#1f5c4a', 'Pine', 600],
  ]);

  many('hat', [
    ['none', 'No hat', 0],
    ['cap', 'Red Cap', 0, 'cap'], ['party', 'Leftover Party Hat', 200], ['flower', 'Flower Crown', 200], ['beanie', 'Teal Beanie', 300],
    ['headphones', 'Headset', 400], ['viking', 'Viking Helm', 500], ['tophat', 'Top Hat', 600], ['crown', 'Crown', 2500, 'crown', null, null, 'Heavy is the head. Worth it.'],
    ['cap-black', 'Blackout Cap', 180, 'snapback', '#23252c', '#f2b84b'], ['cap-olive', 'Surplus Cap', 150, 'snapback', '#5c6b3a', '#d8cfa8'],
    ['beanie-black', 'Night Shift Beanie', 220, 'knit', '#23252c', '#3a3d47'], ['beanie-rust', 'Dockhand Beanie', 220, 'knit', '#a4482b', '#7d3420'],
    ['bucket', 'Bucket Hat', 250, 'bucket', '#3d5a73', '#2c4358'], ['fedora', 'Alibi Fedora', 650, 'fedora', '#4b3a2f', '#1c1612'],
    ['cowboy', 'Out Of Town', 700, 'cowboy', '#8a5a32', '#3a2413'], ['hardhat', 'Foreman', 350, 'hardhat', '#f0b323', '#a97b0e'],
    ['racer', 'Racing Lid', 900, 'helmet', '#c8323c', '#f4f6ff'], ['stealth', 'Stealth Lid', 1100, 'helmet', '#1b1d24', '#3dd7ff'],
    ['horns', 'Bad Influence', 1200, 'horns', '#b3202e'], ['halo', 'Plausible Innocence', 1400, 'halo', '#ffe27a'],
    ['pirate', 'Repossessor', 950, 'pirate', '#17181d', '#f4f6ff'], ['wizardhat', 'Probably A Wizard', 1600, 'wizard', '#33307a', '#ffd43b'],
    ['flamecrown', 'Burning Question', 3200, 'flamecrown', '#ff7a1a', '#ffd43b'],
  ]);

  many('hair', [
    ['none', 'No hair', 0],
    ['spikes-black', 'Spikes, Black', 150, 'spikes', '#1d1b22'], ['spikes-blond', 'Spikes, Bleached', 200, 'spikes', '#f1d36b'],
    ['mohawk-red', 'Mohawk, Red', 350, 'mohawk', '#d8343f'], ['mohawk-cyan', 'Mohawk, Voltage', 450, 'mohawk', '#24d3e8'],
    ['curls-brown', 'Curls, Brown', 200, 'curls', '#6b4329'], ['curls-ginger', 'Curls, Ginger', 200, 'curls', '#c96a2b'],
    ['sweep-black', 'Side Sweep', 150, 'sweep', '#24212b'], ['sweep-silver', 'Silver Sweep', 600, 'sweep', '#cfd5e2'],
    ['long-black', 'Long, Black', 300, 'long', '#201c26'], ['long-purple', 'Long, Violet', 500, 'long', '#7b4fd0'],
    ['bun-brown', 'Top Knot', 250, 'bun', '#573722'], ['pony-red', 'Ponytail', 300, 'pony', '#a33528'],
    ['afro-black', 'Afro', 400, 'afro', '#1f1a1c'], ['flame-hair', 'Heatwave', 2200, 'flamehair', '#ff6a1f', '#ffd43b'],
  ]);

  many('face', [
    ['none', 'Bare face', 0],
    ['shades', 'Standard Shades', 250, 'shades', '#14151a'], ['shades-gold', 'Gold Frames', 900, 'shades', '#3a2a08', '#f2b84b'],
    ['aviators', 'Aviators', 400, 'aviators', '#3b4a63', '#f2d27a'], ['round', 'Wire Rounds', 150, 'round', '#2b2d36'],
    ['visor-red', 'Red Visor', 700, 'visor', '#ff3d52'], ['visor-cyan', 'Cyan Visor', 700, 'visor', '#31e0ff'],
    ['eyepatch', 'Eyepatch', 300, 'eyepatch', '#17181d'], ['monocle', 'Monocle', 550, 'monocle', '#f2b84b'],
    ['bandana-red', 'Bandana, Red', 350, 'bandana', '#b3262f'], ['bandana-black', 'Bandana, Black', 350, 'bandana', '#1c1e25'],
    ['stache', 'Convincing Moustache', 200, 'stache', '#3b2619'], ['stubble', 'Long Week', 100, 'stubble', '#2b2330'],
    ['warpaint', 'War Paint', 250, 'warpaint', '#d8343f'], ['starshades', 'Star Shades', 800, 'starshades', '#ffd43b'],
    ['threed', '3D Glasses', 450, 'threed'], ['cyber', 'Cyber Eye', 2100, 'cyber', '#ff2d55'],
  ]);

  many('top', [
    ['none', 'No top', 0],
    ['hoodie-black', 'Black Hoodie', 300, 'hoodie', '#22242c', '#4a4e5c'], ['hoodie-grey', 'Grey Hoodie', 250, 'hoodie', '#7d818c', '#5a5e69'],
    ['hoodie-red', 'Red Hoodie', 300, 'hoodie', '#a8262f', '#6f1920'], ['tee-white', 'White Tee', 100, 'tee', '#eef0f4'],
    ['tee-black', 'Black Tee', 100, 'tee', '#1d1f26'], ['tee-band', 'Tour Tee', 200, 'logotee', '#1d1f26', '#f2b84b'],
    ['jersey-home', 'Home Jersey', 350, 'jersey', '#1f4fa8', '#f4f6ff'], ['jersey-away', 'Away Jersey', 350, 'jersey', '#f4f6ff', '#c8323c'],
    ['leather', 'Leather Jacket', 800, 'jacket', '#2a211d', '#c9c2b8'], ['varsity', 'Varsity Jacket', 700, 'varsity', '#1f3d34', '#e8e0cc'],
    ['bomber', 'Bomber', 650, 'jacket', '#4d5a33', '#e07a2b'], ['suit', 'Closing Suit', 1500, 'suit', '#20263a', '#b3202e'],
    ['tux', 'Tuxedo', 2400, 'suit', '#101116', '#101116', 'For when you intend to lose politely.'],
    ['vest', 'Dealer Vest', 450, 'vest', '#5a1620', '#f2b84b'], ['flannel', 'Flannel', 300, 'flannel', '#8c2f2f', '#2b2320'],
    ['track', 'Track Jacket', 500, 'track', '#14161d', '#f4f6ff'], ['armor', 'Plate Armour', 2800, 'armor', '#aeb6c8', '#f2b84b'],
    ['hivis', 'Hi-Vis', 200, 'hivis', '#e6ff3d', '#c9ced8'],
  ]);

  many('bottom', [
    ['none', 'No bottoms', 0],
    ['jeans', 'Jeans', 150, 'pants', '#35548a'], ['jeans-black', 'Black Jeans', 180, 'pants', '#1f2129'],
    ['cargo', 'Cargos', 300, 'cargo', '#6a6a45', '#4d4d31'], ['shorts', 'Gym Shorts', 120, 'shorts', '#2b2e38', '#f4f6ff'],
    ['camo', 'Camo', 450, 'camo', '#58633a', '#2f3a22'], ['joggers', 'Joggers', 250, 'joggers', '#6e737f', '#f4f6ff'],
    ['slacks', 'Slacks', 350, 'pants', '#2a2f40'], ['plaid', 'Plaid', 400, 'plaid', '#7d2630', '#1d1f26'],
    ['goldpants', 'Bad Taste, Expensive', 2000, 'pants', '#d9a62f'], ['greaves', 'Greaves', 1200, 'greaves', '#9aa3b8', '#f2b84b'],
  ]);

  many('shoes', [
    ['none', 'Barefoot', 0],
    ['kicks-white', 'White Sneakers', 200, 'sneaker', '#f4f6ff', '#c8323c'], ['kicks-black', 'Black Sneakers', 200, 'sneaker', '#1d1f26', '#f4f6ff'],
    ['kicks-red', 'Red Sneakers', 250, 'sneaker', '#c8323c', '#f4f6ff'], ['kicks-blue', 'Blue Sneakers', 250, 'sneaker', '#2f66c9', '#f4f6ff'],
    ['boots', 'Work Boots', 300, 'boot', '#8a5a2b', '#3a2413'], ['combat', 'Combat Boots', 450, 'boot', '#23252c', '#0f1014'],
    ['hightop', 'High Tops', 600, 'hightop', '#f4f6ff', '#1d1f26'], ['slides', 'Slides With Socks', 150, 'slides', '#23252c', '#f4f6ff'],
    ['skates', 'Skates', 900, 'skate', '#7a1f2b', '#f2b84b'], ['goldkicks', 'Gold Kicks', 2300, 'sneaker', '#f2b84b', '#fff2c2'],
    ['moon', 'Moon Boots', 800, 'boot', '#cfd5e2', '#31e0ff'], ['neonkicks', 'Neon Runners', 1000, 'sneaker', '#17181d', '#39ff88'],
  ]);

  many('back', [
    ['none', 'Nothing', 0],
    ['pack-green', 'Backpack', 200, 'pack', '#3f6b45', '#2b4a30'], ['pack-black', 'Stealth Pack', 300, 'pack', '#22242c', '#4a4e5c'],
    ['cape-red', 'Red Cape', 700, 'cape', '#a8262f'], ['cape-black', 'Black Cape', 800, 'cape', '#16171d'], ['cape-royal', 'Royal Cape', 1800, 'cape', '#3a2a86', '#f2b84b'],
    ['wings-white', 'White Wings', 2600, 'wings', '#f4f6ff'], ['wings-bat', 'Bat Wings', 2200, 'batwings', '#3a1f4a'],
    ['jetpack', 'Jetpack', 1700, 'jetpack', '#aeb6c8', '#ff7a1a'], ['katana', 'Katana', 1400, 'katana', '#c8323c'],
    ['guitar', 'Guitar', 600, 'guitar', '#a4482b'], ['shield', 'Round Shield', 750, 'shield', '#2f66c9', '#f2b84b'],
    ['duffel', 'Unmarked Duffel', 900, 'duffel', '#2b3026'],
  ]);

  many('trail', [
    ['none', 'No trail', 0],
    ['dots', 'Footprints', 250], ['snow', 'Cold Front', 300], ['bubbles', 'Bubbles', 400], ['hearts', 'Heartbreaker', 500],
    ['stars', 'Stars', 600], ['confetti', 'Confetti', 800], ['rainbow', 'Spectrum', 1200], ['fire', 'Scorched', 1500],
    ['sparks', 'Short Circuit', 900], ['coins', 'Loose Change', 2000], ['bolts', 'Static', 1300], ['leaves', 'Autumn', 450],
    ['smoke', 'Smoke', 350], ['pixels', 'Low Res', 700],
  ]);

  many('pet', [
    ['none', 'No pet', 0],
    ['slime', 'Slime', 600, 'slime', '#6bdc7a'], ['cat', 'Alley Cat', 1100, 'cat', '#4a4f5e'], ['cat-orange', 'Orange Menace', 1100, 'cat', '#e08a34'],
    ['dog', 'Good Dog', 1100, 'dog', '#a9713f'], ['duck', 'Duck', 800, 'duck', '#ffd43b'], ['ghost', 'Roommate', 1600, 'ghost', '#e8ecf8'],
    ['drone', 'Surveillance', 1500, 'drone', '#39404f', '#ff2d55'], ['bot', 'Scrap Bot', 1800, 'bot', '#aeb6c8', '#31e0ff'],
    ['bat', 'Bat', 900, 'bat', '#43305c'], ['dragon', 'Small Dragon', 4500, 'dragon', '#c8323c', '#f2b84b'], ['cube', 'The Cube', 3000, 'cube', '#31e0ff'],
  ]);

  many('emote', [
    ['none', 'No emote', 0],
    ['wave', 'Wave', 0], ['gg', 'GG', 150], ['laugh', 'Laugh', 200], ['shrug', 'Shrug', 200], ['sleep', 'Bored', 250],
    ['heart', 'Respect', 300], ['rage', 'Tilted', 350], ['flex', 'Flex', 500], ['dance', 'Two Step', 800], ['money', 'Make It Rain', 1500],
    ['skull', 'Dead', 400], ['crown', 'Bow Down', 2000],
  ]);

  many('namecolor', [
    ['none', 'White', 0],
    ['gold', 'Gold', 600, 'solid', '#ffcc4d'], ['red', 'Red', 300, 'solid', '#ff6b6b'], ['blue', 'Blue', 300, 'solid', '#6fb4ff'],
    ['green', 'Green', 300, 'solid', '#6fe08a'], ['purple', 'Purple', 300, 'solid', '#c09bff'], ['pink', 'Pink', 300, 'solid', '#ff93cf'],
    ['cyan', 'Cyan', 400, 'solid', '#52e8ff'], ['ice', 'Ice', 900, 'pulse', '#ffffff', '#7fd4ff'], ['fire', 'Fire', 1800, 'pulse', '#ffd43b', '#ff4d1f'],
    ['rainbow', 'Spectrum', 3500, 'rainbow'],
  ]);

  many('bubble', [
    ['none', 'Plain', 0],
    ['dark', 'Dark Mode', 200, 'solid', '#1d1f2b', '#f4f6ff'], ['gold', 'Gold Leaf', 900, 'solid', '#f2b84b', '#231500'],
    ['neon', 'Neon', 700, 'glow', '#0e0f18', '#39ff88'], ['royal', 'Royal', 600, 'solid', '#3a2a86', '#ffffff'],
    ['danger', 'Warning', 400, 'solid', '#c8323c', '#ffffff'], ['ice', 'Frost', 400, 'solid', '#d8f1ff', '#103452'],
    ['pixel', 'Terminal', 800, 'square', '#07130a', '#5cff7a'], ['glitch', 'Glitch', 2100, 'glitch', '#14101f', '#ffffff'],
  ]);

  many('title', [
    ['none', 'No title', 0],
    ['rookie', 'Rookie', 0], ['regular', 'Regular', 200], ['nightowl', 'Night Owl', 250], ['lurker', 'Professional Lurker', 250],
    ['unbothered', 'Unbothered', 400], ['menace', 'Menace', 500], ['lastplace', 'Proudly Last', 150], ['cardshark', 'Card Shark', 800],
    ['highroller', 'High Roller', 1500], ['housefav', 'House Favourite', 900], ['main', 'Main Character', 1200], ['certified', 'Certified', 700],
    ['whale', 'Whale', 5000], ['legend', 'Living Legend', 3000], ['itsfine', "It's Fine", 300],
  ]);

  many('entrance', [
    ['none', 'Walk in', 0],
    ['smoke', 'Smoke Bomb', 500], ['confetti', 'Party Pop', 400], ['lightning', 'Lightning', 1500], ['flames', 'Backdraft', 1800],
    ['portal', 'Rift', 2200], ['coins', 'Big Spender', 2500], ['meteor', 'Impact', 3500], ['spotlight', 'Headliner', 1000],
  ]);

  const get = (slot, id) => byKey.get(slot + ':' + id) || null;
  const inSlot = (slot) => list.filter((i) => i.slot === slot);
  const freeIn = (slot) => inSlot(slot).filter((i) => i.price === 0).map((i) => i.id);
  const forSale = () => list.filter((i) => i.price > 0);

  return { SLOTS, CUSTOM_SLOTS, RARITIES, rarityOf, list, get, inSlot, freeIn, forSale };
});
