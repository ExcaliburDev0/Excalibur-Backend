'use strict';
/*
 * Everything that is saved, as plain files in DATA_DIR:
 *   users.json    accounts and sessions
 *   content.json  announcements, poll, codes, word filter, live event
 *   ledger.jsonl  one line per coin change
 *   audit.jsonl   one line per staff action
 */
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const file = (name) => path.join(DATA_DIR, name);

const users = new Map();     // lowercase name -> user record
const sessions = new Map();  // sha256(token)  -> { key, expires }
const content = { announcements: [], poll: null, codes: [], filter: [], event: null };
const ledger = new Map();    // lowercase name -> latest coin changes
const audit = [];            // latest staff actions
const LEDGER_KEEP = 100;
const AUDIT_KEEP = 2000;

function readJson(name) {
  let text;
  try {
    text = fs.readFileSync(file(name), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  // A damaged file stops the server here, so it is never silently overwritten.
  return JSON.parse(text);
}

function readLines(name, each) {
  let text;
  try {
    text = fs.readFileSync(file(name), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return;
    throw err;
  }
  for (const line of text.split('\n')) {
    if (!line) continue;
    try { each(JSON.parse(line)); } catch { /* skip a half-written last line */ }
  }
}

// Write to a temporary file, then swap it in: there is never a half-written file.
function writeJson(name, data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(file(name) + '.tmp', JSON.stringify(data), { mode: 0o600 });
  fs.renameSync(file(name) + '.tmp', file(name));
}

function appendLine(name, data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.appendFileSync(file(name), JSON.stringify(data) + '\n', { mode: 0o600 });
}

function remember(key, entry) {
  if (!ledger.has(key)) ledger.set(key, []);
  const list = ledger.get(key);
  list.push(entry);
  if (list.length > LEDGER_KEEP) list.shift();
}

function load() {
  const data = readJson('users.json');
  if (data) {
    // Keep a copy of a step 1 data file before it is upgraded.
    if (!data.version && !fs.existsSync(file('users.v1-backup.json'))) {
      fs.copyFileSync(file('users.json'), file('users.v1-backup.json'));
    }
    for (const u of data.users || []) users.set(u.name.toLowerCase(), u);
    for (const s of data.sessions || []) {
      if (s.expires > Date.now()) sessions.set(s.id, { key: s.key, expires: s.expires });
    }
  }
  Object.assign(content, readJson('content.json') || {});
  readLines('ledger.jsonl', (e) => remember(e.u, e));
  readLines('audit.jsonl', (e) => {
    audit.push(e);
    if (audit.length > AUDIT_KEEP) audit.shift();
  });
}

let timer = null;
function saveUsers() {
  clearTimeout(timer);
  timer = null;
  writeJson('users.json', {
    version: 2,
    users: [...users.values()],
    sessions: [...sessions].map(([id, s]) => ({ id, key: s.key, expires: s.expires })),
  });
}
// For things that can wait a moment (last seen, play time). Coins never use this.
function saveSoon() {
  if (!timer) timer = setTimeout(saveUsers, 1000);
}
const saveContent = () => writeJson('content.json', content);
let contentTimer = null;
// Running totals (house takings) can wait a second.
function saveContentSoon() {
  if (!contentTimer) contentTimer = setTimeout(() => { contentTimer = null; saveContent(); }, 1000);
}

function addLedger(entry) {
  remember(entry.u, entry);
  appendLine('ledger.jsonl', entry);
}
function addAudit(entry) {
  audit.push(entry);
  if (audit.length > AUDIT_KEEP) audit.shift();
  appendLine('audit.jsonl', entry);
}

module.exports = {
  DATA_DIR, users, sessions, content, ledger, audit,
  load, saveUsers, saveSoon, saveContent, saveContentSoon, addLedger, addAudit,
};
