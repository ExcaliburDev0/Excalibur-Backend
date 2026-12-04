'use strict';
/*
 * The Cosmetic Maker and the Community Shop. A design is a 24 x 24 pixel grid in
 * layers, so there is nothing to upload and nothing that can run. Staff approve
 * every design before anyone else sees it. The creator gets 30% of each sale.
 */
const store = require('./store');
const coins = require('./coins');
const progress = require('./progress');
const Items = require('../public/shared/items.js');
const { HttpError, DAY, cleanText, whole, newId } = require('./util');

const SIZE = 24;
const MIN_PRICE = 100;
const MAX_PRICE = 2000;
const MAX_PENDING = 5;
const MAX_DRAFTS = 20;
const MAX_LAYERS = 4;
const CUT = 0.3;

let push = () => {};
const onPush = (fn) => { push = fn; };

const all = () => (store.content.community = store.content.community || []);
const key = (user) => user.name.toLowerCase();

// Checks a design and returns a clean copy of it.
function design(body) {
  const slot = body.slot;
  if (!Items.CUSTOM_SLOTS.includes(slot)) throw new HttpError(400, 'Pick what kind of item it is.');
  const palette = body.palette;
  if (!Array.isArray(palette) || !palette.length || palette.length > 16 || !palette.every((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c))) {
    throw new HttpError(400, 'The palette needs 1 to 16 colours.');
  }
  const layers = body.layers;
  const cell = new RegExp(`^[.0-9a-f]{${SIZE * SIZE}}$`);
  if (!Array.isArray(layers) || !layers.length || layers.length > MAX_LAYERS || !layers.every((l) => typeof l === 'string' && cell.test(l))) {
    throw new HttpError(400, `A design has 1 to ${MAX_LAYERS} layers.`);
  }
  for (const layer of layers) {
    for (const ch of layer) if (ch !== '.' && parseInt(ch, 16) >= palette.length) throw new HttpError(400, 'A pixel uses a colour that is not in the palette.');
  }
  const filled = layers.reduce((n, l) => n + l.replace(/\./g, '').length, 0);
  if (filled < 8) throw new HttpError(400, 'Draw something first.');
  return { slot, palette: palette.map((c) => c.toLowerCase()), layers };
}

const itemName = (value) => {
  const name = cleanText(value, 28);
  if (name.length < 3) throw new HttpError(400, 'Names need at least 3 characters.');
  const lower = name.toLowerCase();
  if ((store.content.filter || []).some((w) => lower.includes(w))) throw new HttpError(400, 'Pick a different name.');
  return name;
};

function saveDraft(user, body) {
  user.drafts = user.drafts || [];
  const art = design(body);
  const name = cleanText(body.name, 28) || 'Untitled';
  let draft = user.drafts.find((d) => d.id === body.id);
  if (!draft) {
    if (user.drafts.length >= MAX_DRAFTS) throw new HttpError(400, `You can keep ${MAX_DRAFTS} drafts. Delete one first.`);
    draft = { id: newId() };
    user.drafts.push(draft);
  }
  Object.assign(draft, art, { name, t: Date.now() });
  store.saveUsers();
  return { id: draft.id, drafts: user.drafts };
}

function deleteDraft(user, id) {
  user.drafts = (user.drafts || []).filter((d) => d.id !== id);
  store.saveUsers();
  return { drafts: user.drafts };
}

function submit(user, body) {
  const art = design(body);
  const name = itemName(body.name);
  const price = whole(body.price, MIN_PRICE, MAX_PRICE, 'price');
  if (all().filter((c) => c.creator === key(user) && c.status === 'pending').length >= MAX_PENDING) {
    throw new HttpError(409, `You already have ${MAX_PENDING} designs waiting for review.`);
  }
  if (all().length >= 3000) throw new HttpError(400, 'The Community Shop is full.');
  const entry = { id: newId(), ...art, name, price, creator: key(user), by: user.name, status: 'pending', t: Date.now(), sales: [], reports: [] };
  all().push(entry);
  progress.give(user, 'custom', entry.id); // yours to keep, wearable once approved
  store.saveContent();
  store.saveUsers();
  return { id: entry.id };
}

const publicItem = (c) => ({ id: c.id, slot: c.slot, name: c.name, price: c.price, by: c.by, palette: c.palette, layers: c.layers });

// For drawing other players: only approved designs (or your own).
function defs(user, ids) {
  return all()
    .filter((c) => ids.includes(c.id) && (c.status === 'approved' || (user && c.creator === key(user))))
    .map(publicItem);
}

function shop(user, sort) {
  const week = Date.now() - 7 * DAY;
  const list = all().filter((c) => c.status === 'approved');
  const weekly = (c) => c.sales.filter((t) => t > week).length;
  if (sort === 'popular') list.sort((a, b) => b.sales.length - a.sales.length || b.t - a.t);
  else if (sort === 'top') list.sort((a, b) => weekly(b) - weekly(a) || b.t - a.t);
  else list.sort((a, b) => (b.approved || b.t) - (a.approved || a.t));
  return {
    items: list.slice(0, 80).map((c) => ({ ...publicItem(c), sales: c.sales.length, week: weekly(c) })),
    mine: user ? all().filter((c) => c.creator === key(user)).reverse().map((c) => ({ ...publicItem(c), status: c.status, reason: c.reason || '', sales: c.sales.length })) : [],
    limits: { min: MIN_PRICE, max: MAX_PRICE, pending: MAX_PENDING, size: SIZE, layers: MAX_LAYERS, drafts: MAX_DRAFTS, cut: CUT },
  };
}

function buy(user, id) {
  const item = all().find((c) => c.id === id && c.status === 'approved');
  if (!item) throw new HttpError(404, 'That item is not for sale.');
  if (progress.owns(user, 'custom', item.id)) throw new HttpError(409, 'You own that already.');
  progress.purchase(user, item.price, `bought community item ${item.name}`, [['custom', item.id]]);
  item.sales.push(Date.now());
  store.saveContent();
  const creator = store.users.get(item.creator);
  if (creator && creator !== user) {
    const share = Math.floor(item.price * CUT);
    coins.change(creator, share, `sale of ${item.name}`);
    push(creator, { t: 'toast', text: `${item.name} sold. +${share} coins.` });
  }
}

function reportItem(user, id, reason) {
  const item = all().find((c) => c.id === id && c.status === 'approved');
  if (!item) throw new HttpError(404, 'No such item.');
  if (item.reports.some((r) => r.by === user.name)) throw new HttpError(409, 'You already reported it.');
  item.reports.push({ by: user.name, reason: cleanText(reason, 200) || 'No reason given', t: Date.now() });
  store.saveContent();
}

/* ------------------------------------------------------------------ staff */

function queue() {
  return {
    pending: all().filter((c) => c.status === 'pending').map(publicItem),
    reported: all().filter((c) => c.status === 'approved' && c.reports.length).map((c) => ({ ...publicItem(c), reports: c.reports })),
    chats: (store.content.reports || []).filter((r) => r.open),
  };
}

function review(actor, id, approve, reason) {
  const item = all().find((c) => c.id === id);
  if (!item) throw new HttpError(404, 'No such design.');
  if (!approve && !cleanText(reason, 200)) throw new HttpError(400, 'Say why you are rejecting it.');
  item.status = approve ? 'approved' : 'rejected';
  item.reason = approve ? '' : cleanText(reason, 200);
  item.reviewedBy = actor.name;
  item.approved = approve ? Date.now() : 0;
  item.reports = [];
  const creator = store.users.get(item.creator);
  if (!approve) {
    // take it off anyone wearing it, and give buyers their coins back
    for (const u of store.users.values()) {
      for (const [slot, value] of Object.entries(u.wear || {})) if (value === 'c:' + item.id) delete u.wear[slot];
      if (u.hat === 'c:' + item.id) u.hat = 'none';
      const owned = (u.owned && u.owned.custom) || [];
      const at = owned.indexOf(item.id);
      if (at >= 0 && u !== creator) {
        owned.splice(at, 1);
        coins.change(u, item.price, `refund: ${item.name} was removed`);
      }
    }
    store.saveUsers();
  }
  store.saveContent();
  if (creator) push(creator, { t: 'toast', text: approve ? `${item.name} is live in the Community Shop.` : `${item.name} was rejected: ${item.reason}` });
  return item.name;
}

function closeReport(id) {
  const report = (store.content.reports || []).find((r) => r.id === id);
  if (!report) throw new HttpError(404, 'No such report.');
  report.open = false;
  store.saveContent();
}

module.exports = { onPush, saveDraft, deleteDraft, submit, defs, shop, buy, reportItem, queue, review, closeReport };
