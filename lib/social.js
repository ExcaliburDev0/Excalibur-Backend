'use strict';
/*
 * Friends, direct messages and group chats. Messages go through the word filter,
 * mutes apply, only friends can message each other, and a chat can be reported
 * to staff. Saved in content.json.
 */
const store = require('./store');
const { HttpError, cleanText, newId } = require('./util');

const KEEP = 120;          // messages kept per conversation
const MAX_FRIENDS = 200;
const MAX_GROUP = 12;

let push = () => {};       // set by server.js: send to a user's open pages
let isOnline = () => false;
let filtered = (t) => t;
const wire = (hooks) => ({ push, isOnline, filtered } = hooks);

const key = (user) => user.name.toLowerCase();
const chats = () => (store.content.chats = store.content.chats || {});
const groups = () => (store.content.groups = store.content.groups || []);
const dmKey = (a, b) => 'dm:' + [a, b].sort().join('|');

function social(user) {
  user.social = user.social || {};
  const s = user.social;
  s.friends = s.friends || [];
  s.in = s.in || [];
  s.out = s.out || [];
  s.blocked = s.blocked || [];
  s.read = s.read || {};
  return s;
}
function find(name) {
  const user = typeof name === 'string' ? store.users.get(name.toLowerCase()) : null;
  if (!user) throw new HttpError(404, 'No player by that name.');
  return user;
}
const drop = (list, value) => {
  const i = list.indexOf(value);
  if (i >= 0) list.splice(i, 1);
};
const ping = (user) => push(user, { t: 'social' });

function friend(user, action, name) {
  const other = find(name);
  if (other === user) throw new HttpError(400, 'That is you.');
  const me = social(user);
  const them = social(other);
  const a = key(user);
  const b = key(other);
  if (action === 'add') {
    if (me.friends.includes(b)) throw new HttpError(409, 'Already friends.');
    if (me.in.includes(b)) return friend(user, 'accept', name);
    // someone who blocked you looks exactly like someone who has not answered
    if (!me.out.includes(b)) {
      if (me.out.length >= 50) throw new HttpError(400, 'Too many requests waiting.');
      me.out.push(b);
      drop(me.blocked, b);
      if (!them.blocked.includes(a)) them.in.push(a);
    }
  } else if (action === 'accept') {
    if (!me.in.includes(b)) throw new HttpError(409, 'No request from them.');
    if (me.friends.length >= MAX_FRIENDS || them.friends.length >= MAX_FRIENDS) throw new HttpError(400, 'Friend list is full.');
    drop(me.in, b);
    drop(them.out, a);
    drop(me.out, b);
    drop(them.in, a);
    me.friends.push(b);
    them.friends.push(a);
  } else if (action === 'remove' || action === 'block') {
    drop(me.friends, b);
    drop(them.friends, a);
    drop(me.in, b);
    drop(them.out, a);
    drop(me.out, b);
    drop(them.in, a);
    if (action === 'block' && !me.blocked.includes(b)) me.blocked.push(b);
  } else if (action === 'unblock') {
    drop(me.blocked, b);
  } else {
    throw new HttpError(400, 'Unknown action.');
  }
  store.saveUsers();
  ping(user);
  ping(other);
  return undefined;
}

// Which conversation is this, and who is in it? Checks that you belong.
function conversation(user, target) {
  const a = key(user);
  if (target && typeof target.dm === 'string') {
    const other = find(target.dm);
    if (!social(user).friends.includes(key(other))) throw new HttpError(403, 'You can only message friends.');
    return { id: dmKey(a, key(other)), members: [user, other] };
  }
  const group = groups().find((g) => target && g.id === target.group);
  if (!group || !group.members.includes(a)) throw new HttpError(404, 'No such chat.');
  return { id: 'gc:' + group.id, members: group.members.map((m) => store.users.get(m)).filter(Boolean), group };
}

function history(user, target) {
  const c = conversation(user, target);
  social(user).read[c.id] = Date.now();
  store.saveSoon();
  return { messages: (chats()[c.id] || []).slice(-60) };
}

const rate = new Map();
function send(user, target, text) {
  const c = conversation(user, target);
  if (user.mutedUntil > Date.now()) throw new HttpError(403, 'You are muted.');
  const clean = cleanText(text, 300);
  if (!clean) throw new HttpError(400, 'Write something first.');
  const now = Date.now();
  const recent = (rate.get(key(user)) || []).filter((t) => now - t < 10000);
  if (recent.length >= 8) throw new HttpError(429, 'Slow down a little.');
  recent.push(now);
  rate.set(key(user), recent);
  const message = { id: newId(), from: user.name, text: filtered(clean), t: now };
  const list = (chats()[c.id] = chats()[c.id] || []);
  list.push(message);
  if (list.length > KEEP) list.shift();
  social(user).read[c.id] = now;
  store.saveContent();
  for (const member of c.members) push(member, { t: 'social', chat: c.id, from: user.name });
  return { messages: list.slice(-60) };
}

function groupMake(user, name, members) {
  const title = cleanText(name, 30);
  if (!title) throw new HttpError(400, 'Name the group.');
  if (!Array.isArray(members) || !members.length || members.length >= MAX_GROUP) throw new HttpError(400, `Pick 1 to ${MAX_GROUP - 1} friends.`);
  const mine = social(user).friends;
  const list = [...new Set(members.map((m) => String(m).toLowerCase()))];
  if (!list.every((m) => mine.includes(m))) throw new HttpError(403, 'You can only add friends.');
  if (groups().filter((g) => g.members.includes(key(user))).length >= 20) throw new HttpError(400, 'You are in too many groups.');
  const group = { id: newId(), name: filtered(title), members: [key(user), ...list] };
  groups().push(group);
  store.saveContent();
  group.members.forEach((m) => ping(store.users.get(m)));
  return { id: group.id };
}

function groupLeave(user, id) {
  const group = groups().find((g) => g.id === id);
  if (!group || !group.members.includes(key(user))) throw new HttpError(404, 'No such group.');
  drop(group.members, key(user));
  if (!group.members.length) {
    store.content.groups = groups().filter((g) => g !== group);
    delete chats()['gc:' + id];
  }
  store.saveContent();
  ping(user);
  group.members.forEach((m) => ping(store.users.get(m)));
}

// Puts the latest messages of a chat in front of staff.
function report(user, target, reason) {
  const c = conversation(user, target);
  const reports = (store.content.reports = store.content.reports || []);
  if (reports.filter((r) => r.by === user.name && r.open).length >= 3) throw new HttpError(429, 'Your earlier reports are still waiting.');
  reports.push({
    id: newId(), kind: 'chat', by: user.name, t: Date.now(), open: true,
    about: c.members.filter((m) => m !== user).map((m) => m.name).join(', '),
    reason: cleanText(reason, 200) || 'No reason given',
    messages: (chats()[c.id] || []).slice(-20),
  });
  store.content.reports = reports.slice(-100);
  store.saveContent();
}

function view(user) {
  const s = social(user);
  const person = (k) => store.users.get(k);
  const unread = (id) => (chats()[id] || []).filter((m) => m.t > (s.read[id] || 0) && m.from !== user.name).length;
  return {
    friends: s.friends.map(person).filter(Boolean).map((u) => ({
      name: u.name, online: !!isOnline(u), unread: unread(dmKey(key(user), key(u))),
      look: { color: u.color, hat: u.hat, wear: u.wear },
    })),
    incoming: s.in.map(person).filter(Boolean).map((u) => u.name),
    outgoing: s.out.map(person).filter(Boolean).map((u) => u.name),
    blocked: s.blocked.map(person).filter(Boolean).map((u) => u.name),
    groups: groups().filter((g) => g.members.includes(key(user))).map((g) => ({
      id: g.id, name: g.name, unread: unread('gc:' + g.id),
      members: g.members.map(person).filter(Boolean).map((u) => u.name),
    })),
  };
}

module.exports = { wire, friend, history, send, groupMake, groupLeave, report, view };
