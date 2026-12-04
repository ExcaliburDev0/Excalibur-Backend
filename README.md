# Excalibur

Original browser games with a shared multiplayer hub world.
Step 1: the foundation and the hub.

## Run it

You need Node.js 18 or newer.

```
cd excalibur
npm install
npm start
```

Then open http://localhost:3000, make an account and press "Enter the hub".
Stop the server with Ctrl+C.

Another port:

```
PORT=8080 npm start                    # macOS, Linux
$env:PORT=8080; npm start              # Windows PowerShell
```

## Try the multiplayer

Open a second window in private (incognito) mode and make a second account.
One account can only be in the hub once: a newer window takes over.

Other devices on your home network can join at `http://YOUR-COMPUTER-IP:3000`.
This is plain HTTP, so put it behind HTTPS before opening it to the internet.

## Files

```
server.js               static files, accounts, coins, hub multiplayer
public/index.html       home page: sign up, log in, pick your look
public/shared/art.js    the one art kit (global: Art)
public/shared/sfx.js    sound effects (global: SFX)
public/shared/music.js  live background music (global: Music)
public/hub/index.html   hub page
public/hub/hub.js       hub world
data/users.json         created when you run it; keep it private
```

## Who decides coins

Only the server changes coin balances. It notices a gem pickup from your
movement (5 coins, the gem returns after 90 seconds) and takes 1 coin for a wish.
It rejects movement faster than walking speed. It does not check walls, so a
modified browser could cross water, but no faster than anyone else.

## Changing things

- Games (portals and home page cards), gem spots, colours, hats, prices: top of `server.js`.
  A new hat also needs drawing in `Art.hat`.
- The map: `createWorld` in `public/hub/hub.js`. If you resize it, update `HUB_W` and `HUB_H` in `server.js`.
- Music: the `TRACKS` table in `public/shared/music.js`.
