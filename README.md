# Excalibur

Original browser games: a black-and-gold site, a multiplayer hub island, a
walkable casino and a staff panel. Everything is drawn and every sound is made
in code. No image files, no audio files, no frameworks.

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

## Make yourself the owner

**New install:** the first account created is the owner. Sign up before anyone
else can reach the server.

**Upgrading from step 1:** copy your old `data` folder into this one. On the
first start, the oldest account becomes the owner and a copy of the old file is
kept as `data/users.v1-backup.json`.

**Any other account:** sign up with it, stop the server (Ctrl+C), then run:

```
node server.js --make-owner YourName
npm start
```

The previous owner becomes an admin. The command refuses to run while the server
is running on the same port. If you use another port or `DATA_DIR`, set the same
values for this command.

Once you are the owner, open the avatar menu and choose **Staff panel**, or go to
http://localhost:3000/admin/. In the worlds, staff also get a shield button in
the top-right toolbar.

## Staff roles

| Can do | mod | admin | owner |
|---|---|---|---|
| Look up players, see who is online, read chat | yes | yes | yes |
| Kick, mute, freeze, teleport, delete messages | yes | yes | yes |
| Ban and unban, kick all guests, edit the word filter | | yes | yes |
| Announcements, polls, party event, stats, audit log | | yes | yes |
| Give or take coins, redeem codes, change roles | | | yes |
| Double coins, coin rain, surprise drop | | | yes |

- Mods and admins cannot act on someone of their own rank or higher.
- A "guest" is anyone without a staff role.
- Teleport opens the world in a new tab. One account can only be in one world at
  a time, so another world tab of yours is closed.
- The server checks every action. The table lives at the top of `lib/admin.js`.

## Coins

Only the server changes a balance, and only in `lib/coins.js`. Each change checks
the balance, saves it, writes a line to the history and tells your open pages.

| Way to earn | Amount |
|---|---|
| Daily reward | 100, plus 25 for each day in a row, up to 250 |
| Casino wins | whatever the game pays |
| Coin rain | 5 per coin |
| Surprise drop | the pile you choose, split into coins |
| Owner gifts and redeem codes | any amount |

A new account starts with 0, so collect the daily reward first. **Double coins**
doubles the daily reward (and rewards from future portal games). It does not
change casino payouts, which would otherwise pay back more than they take.

Coins are for fun only. There is no way to buy them or cash them out.

## The casino

Every result comes from the server's secure random generator. The crash point
stays on the server until the round is over. Long-run payback:

| Slots | Jackpot | Roulette | Blackjack | Crash | Plinko | Mines |
|---|---|---|---|---|---|---|
| 97.3% | 97.9% | 97.3% | about 98.7% | 98% | 97.6 to 98.0% | 98% |

Blackjack reaches that figure only with the best choices. There is no split.
If the server stops in the middle of a round, the stake is refunded on restart.

## Controls

| Key | Does |
|---|---|
| WASD or arrows, or click | walk |
| Shift | sprint |
| Space | hop |
| E | use the thing with the bubble over it |
| Q | quick-chat wheel |
| M | full map |
| Enter | chat |
| Esc | close |

On a phone you can tap to walk and tap the bubble. Sprint and hop need a keyboard.

## Files

```
server.js                 web server, API, static files
lib/accounts.js           sign up, log in, sessions, roles
lib/coins.js              the only place coins change
lib/casino.js             the casino games
lib/live.js               WebSocket: walking, chat, polls, events
lib/admin.js              staff actions and who may use them
lib/catalog.js            game list, shop prices, quick chat
lib/store.js              saving to disk
lib/util.js               small helpers

public/index.html         the site (games, library, store, profile, settings)
public/site/              site.css, app.js
public/hub/               the hub island
public/casino/            the casino world and its game panels
public/admin/             the staff panel
public/shared/art.js      the one art kit (global: Art)
public/shared/maps.js     both maps, used by the browser and the server
public/shared/world.js    walking engine shared by hub and casino (+ world.css)
public/shared/shop.js     cosmetics shop and wardrobe
public/shared/sfx.js      sound effects
public/shared/music.js    live background music
public/shared/net.js      API and WebSocket helpers
public/shared/live-ui.js  announcement banners, poll card, event timer (+ ui.css)

data/                     created when you run it; keep it private
```

## Changing things

- Games, cosmetics and prices: `lib/catalog.js`. A new hat also needs drawing in
  `Art.hat`.
- Maps and portals: `public/shared/maps.js`.
- Daily reward and game rewards: top of `lib/coins.js`.
- Casino bet limits and paytables: `lib/casino.js`. Changing a paytable changes
  the payback.
- A new portal game: call `coins.gameReward` from its server code when a round
  ends. Never because a browser says it won.
- Music: the track table in `public/shared/music.js`.

## Before you put it online

- This is plain HTTP. Put it behind HTTPS first.
- Back up the `data` folder.
- Simulated casino games can affect age ratings and are restricted in some
  places, even without real money. Check the rules that apply to your audience,
  and get proper advice before ever selling coins.
