# Excalibur

A games website: a console-style site, a multiplayer hub island, a large casino,
five arcade games, a cosmetics shop with a maker for player designs, and staff
tools. Everything is drawn and every sound is made in code. No image files, no
audio files, no frameworks.

## Run it

You need Node.js 18 or newer.

```
cd excalibur
npm install
npm start
```

Then open http://localhost:3000 and sign up. Stop the server with Ctrl+C.

Another port:

```
PORT=8080 npm start                    # macOS, Linux
$env:PORT=8080; npm start              # Windows PowerShell
```

Upgrading: copy your old `data` folder into this one before the first start,
and keep a copy of it somewhere else.

## Make yourself the owner

**New install:** the first account created is the owner. Sign up before anyone
else can reach the server.

**Any other account:** sign up with it, stop the server (Ctrl+C), then run:

```
node server.js --make-owner YourName
npm start
```

The previous owner becomes an admin. The command refuses to run while the server
is running on the same port. If you use another port or `DATA_DIR`, set the same
values for this command.

**Co-owners:** open the staff panel, find the player and set their role. Only the
owner can make a co-owner.

## Staff tools

The staff panel is at http://localhost:3000/admin/ (also in the profile menu).

| Can do | mod | admin | co-owner | owner |
|---|---|---|---|---|
| Look up players and inventories, ban list, read chat | yes | yes | yes | yes |
| Kick, mute, freeze, delete messages | yes | yes | yes | yes |
| Ban, unban, word filter, announcements, polls, stats, audit log | | yes | yes | yes |
| Review Community Shop designs and reports | | yes | yes | yes |
| Coins, redeem codes, roles, treasury and payouts | | | yes | yes |
| Double coins, coin rain, drops, jackpot hour | | | yes | yes |
| Owner Vault and in-world tools | | | yes | yes |

Nobody can act on someone of their own rank or higher, and a co-owner can never
act on the owner. The server checks every action. The table is at the top of
`lib/admin.js`.

### The Owner Vault

1. Walk into the casino and find the room called **The Vault**.
2. Stand at the floor hatch and press E. It only opens for the owner and
   co-owners.
3. Inside: the Mod Menu desk (the whole staff panel), the ban hammer, the ban
   board and the treasury. The ladder takes you back up.

While you are in there, players below co-owner are sent nothing about you. A
toolbar in the casino gives teleport, players, effects and speed (V opens the
player list). Floor vents move you around the building. Vault actions are
written to the audit log.

## Coins

Only the server changes a balance, and only in `lib/coins.js`. Each change checks
the balance, saves it, writes a line to the history and tells your open pages.
Coins cannot be bought or cashed out.

| Way to earn | Amount |
|---|---|
| Daily reward | 50, 75, 100, 150, 200, 250, 400 over a week; day 7 adds a crate |
| Daily quests and level rewards | shown on the Rewards page |
| Arcade games | by score, up to 150 a run and 600 a day |
| Community designs you made | 30% of each sale |
| Casino wins | whatever the game pays |
| Live events, gifts, redeem codes | set by the owner |

A new account starts with 0, so collect the daily reward first.

## The casino

Every result comes from the server's secure random generator. The crash point
stays on the server until the round is over. Long-run payback at the default
setting:

| Slots | Jackpot | Roulette | Blackjack | Crash | Plinko | Mines | Dice | Wheel |
|---|---|---|---|---|---|---|---|---|
| 97.3% | 97.9% | 97.3% | about 98.7% | 98% | 97.6 to 98.0% | 98% | 98% | 97.5% |

Blackjack reaches that figure only with the best choices. There is no split.
The treasury can set each game from 80% to 102% **of the figures above**; a
setting above 100% can pay out more than it takes in. The High Limit room needs
5,000 coins to enter. If the server stops in the middle of a round, the stake is
refunded on restart.

## Arcade games

Neon Siege, Rooftop Run, Beat Line, Gridlock and Last Line (500 coins to unlock).
Each lives in `public/games/<name>/dist/`, shares `public/games/kit.js`, and has
its own leaderboard.

## The Cosmetic Maker

Shop, then Maker. Draw a hat, face piece, top, back item or pet on a 24 by 24
grid, save drafts, then submit with a price from 100 to 2,000 coins. Up to five
designs can wait for review. Approved designs appear under Community.
Rejecting a design that was already on sale refunds the people who bought it.

## World controls

| Key | Does |
|---|---|
| WASD or arrows, or click | walk |
| Shift | sprint |
| Space | hop |
| E | use the thing with the bubble over it |
| Q | quick-chat wheel |
| X | emote |
| M | full map |
| Enter | chat |
| Esc | close |

On a phone, tap to walk and tap the bubble. Sprint and hop need a keyboard.

## Files

```
server.js                   web server, API, static files
lib/accounts.js             sign up, log in, sessions, roles
lib/coins.js                the only place coins change
lib/progress.js             XP, quests, crates, shop buying and equipping
lib/casino.js               the casino games
lib/arcade.js               arcade runs, leaderboards, rewards
lib/community.js            drafts, submissions, review, community sales
lib/social.js               friends, direct messages, group chats
lib/live.js                 WebSocket: walking, chat, polls, events
lib/admin.js                staff actions and who may use them
lib/vault.js                Owner Vault and in-world staff actions
lib/catalog.js              game list and quick chat
lib/store.js, util.js       saving to disk, small helpers

public/index.html           the site
public/site/                app.js, rewards.js, social.js, shop.js, maker.js,
                            icons.js, sound.js, site.css
public/hub/                 the hub island
public/casino/              casino world, game panels, vault.js
public/games/               arcade games
public/admin/               the staff panel
public/shared/art.js        world and character art (global: Art)
public/shared/wear.js       drawing cosmetics on the character
public/shared/items.js      every cosmetic, its price and rarity
public/shared/covers.js     game cover art
public/shared/maps.js       both maps, used by the browser and the server
public/shared/world.js      walking engine shared by hub and casino
public/shared/sfx.js, music.js, net.js, live-ui.js

data/                       created when you run it; keep it private
```

## Changing things

- Cosmetics and prices: `public/shared/items.js`. Their drawings: `wear.js`.
- Maps: `public/shared/maps.js`.
- Daily reward: `STREAK` in `lib/coins.js`. Arcade rewards: `lib/arcade.js`.
- Casino limits and paytables: `lib/casino.js`. Changing a paytable changes the
  payback.
- Music: the track table in `public/shared/music.js`.

## Before you put it online

- This is plain HTTP. Put it behind HTTPS first.
- Back up the `data` folder.
- Arcade scores are reported by the browser. The server limits how fast a score
  can grow and how much it pays, but a determined person can still fake one.
- Player designs, names and chat need someone to moderate them.
- Simulated casino games can affect age ratings and are restricted in some
  places, even without real money. Check the rules that apply to your audience,
  and get proper advice before ever selling coins.
