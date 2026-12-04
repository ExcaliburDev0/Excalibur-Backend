/*
 * Friends, direct messages and group chats. Everything goes through the server,
 * which checks friendship, mutes and the word filter.
 */
(() => {
  'use strict';

  const { el, api } = Net;
  const S = Site;
  let tab = 'friends';
  let drawer = null; // { target, id, box, log, input }

  async function load() {
    if (!S.state.user) return;
    try {
      S.state.social = await api('/api/social');
    } catch (err) {
      if (err.status !== 401) S.fail(err);
      return;
    }
    S.badges();
    if (S.state.route === 'social') redraw();
  }
  function redraw() {
    const typing = document.activeElement && document.activeElement.id === 'addname';
    const value = typing ? document.activeElement.value : '';
    S.render();
    if (typing) {
      const input = document.querySelector('#addname');
      if (input) { input.value = value; input.focus(); }
    }
  }

  async function act(action, name, done) {
    try {
      S.state.social = await api('/api/social/friend', { action, name });
      if (done) S.toast(done);
      S.badges();
      S.render();
      return true;
    } catch (err) {
      S.fail(err);
      return false;
    }
  }

  /* ------------------------------------------------------------------ drawer */

  const chatId = (target) => (target.dm
    ? 'dm:' + [S.state.user.name.toLowerCase(), target.dm.toLowerCase()].sort().join('|')
    : 'gc:' + target.group);

  function closeDrawer() {
    if (!drawer) return;
    drawer.box.remove();
    drawer = null;
  }

  function show(messages) {
    const me = S.state.user && S.state.user.name;
    const nodes = messages.map((m) => el('div', { class: 'dmm' + (m.from === me ? ' me' : '') },
      el('div', { class: 'dmt', text: m.text }),
      el('small', { text: `${m.from === me ? 'You' : m.from}  ·  ${new Date(m.t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` })));
    drawer.log.replaceChildren(...(nodes.length ? nodes : [el('p', { class: 'note', text: 'No messages yet.' })]));
    drawer.log.scrollTop = drawer.log.scrollHeight;
  }

  async function fetchHistory() {
    const mine = drawer;
    try {
      const reply = await api('/api/social/history', { target: mine.target });
      if (drawer !== mine) return;
      show(reply.messages);
      load();
    } catch (err) {
      S.fail(err);
      closeDrawer();
    }
  }

  function openChat(target, title, extra = []) {
    closeDrawer();
    const log = el('div', { class: 'dmlog', 'aria-live': 'polite' });
    const input = el('input', { class: 'dmin', placeholder: 'Message', maxLength: 300, 'aria-label': 'Message' });
    const form = el('form', { class: 'dmrow' }, input, el('button', { type: 'submit', class: 'btn gold dmsend', 'aria-label': 'Send' }, S.icon('send')));
    form.onsubmit = async (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      try {
        const reply = await api('/api/social/send', { target, text });
        if (drawer && drawer.target === target) show(reply.messages);
      } catch (err) {
        input.value = text;
        S.fail(err);
      }
    };
    const close = el('button', { type: 'button', class: 'dmx', 'aria-label': 'Close chat', onclick: closeDrawer }, S.icon('x'));
    const report = el('button', { type: 'button', class: 'btn alt', onclick: () => reportChat(target) }, S.icon('alert'), el('span', { text: 'Report' }));
    const box = el('div', { class: 'dmbox', role: 'dialog', 'aria-label': title },
      el('div', { class: 'dmhead' }, el('b', { text: title }), el('div', { class: 'dmhb' }, ...extra, report, close)),
      log, form);
    box.addEventListener('keydown', (event) => { if (event.key === 'Escape') { closeDrawer(); event.stopPropagation(); } });
    document.body.append(box);
    drawer = { target, id: chatId(target), box, log, input };
    UISound.play('open');
    input.focus();
    fetchHistory();
  }

  function reportChat(target) {
    S.modal((box, close) => {
      const reason = el('input', { class: 'num wide', placeholder: 'What happened?', maxLength: 200, 'aria-label': 'Reason' });
      const form = el('form', {}, el('h2', { text: 'Report this chat' }),
        el('p', { class: 'note', text: 'Staff will see the last 20 messages. They do not read chats otherwise.' }), reason,
        el('div', { class: 'row end' }, S.button(null, 'Cancel', 'alt', () => close()), el('button', { type: 'submit', class: 'btn danger', text: 'Send report' })));
      form.onsubmit = async (event) => {
        event.preventDefault();
        try {
          await api('/api/social/report', { target, reason: reason.value });
          close(true);
          S.toast('Report sent.');
        } catch (err) { S.fail(err); }
      };
      box.append(form);
    });
  }

  function newGroup() {
    const friends = (S.state.social && S.state.social.friends) || [];
    if (!friends.length) { S.fail(new Error('Add a friend first.')); return; }
    S.modal((box, close) => {
      const name = el('input', { class: 'num wide', placeholder: 'Group name', maxLength: 30, 'aria-label': 'Group name' });
      const picks = friends.map((f) => {
        const input = el('input', { type: 'checkbox', value: f.name });
        return el('label', { class: 'gcpr' }, input, el('span', { text: f.name }));
      });
      const form = el('form', {}, el('h2', { text: 'New group chat' }), name, el('div', { class: 'gcpick' }, picks),
        el('div', { class: 'row end' }, S.button(null, 'Cancel', 'alt', () => close()), el('button', { type: 'submit', class: 'btn gold', text: 'Create' })));
      form.onsubmit = async (event) => {
        event.preventDefault();
        const members = [...form.querySelectorAll('input[type=checkbox]:checked')].map((i) => i.value);
        try {
          const reply = await api('/api/social/group', { name: name.value, members });
          close(true);
          await load();
          const group = S.state.social.groups.find((g) => g.id === reply.id);
          if (group) openGroup(group);
        } catch (err) { S.fail(err); }
      };
      box.append(form);
    });
  }

  function openGroup(group) {
    const leave = el('button', { type: 'button', class: 'btn alt', onclick: () => S.ask(`Leave ${group.name}?`, 'You will stop getting its messages.', 'Leave', async () => {
      try {
        S.state.social = await api('/api/social/leave', { id: group.id });
        closeDrawer();
        S.badges();
        S.render();
      } catch (err) { S.fail(err); }
    }, true) }, S.icon('door'), el('span', { text: 'Leave' }));
    openChat({ group: group.id }, group.name, [leave]);
  }

  /* -------------------------------------------------------------------- page */

  function row(name, note, online, look, ...buttons) {
    return el('div', { class: 'frow' },
      look ? el('div', { class: 'face' }, S.person(40, 46, look, { pet: false })) : null,
      online === null ? null : el('span', { class: 'fdot' + (online ? ' on' : ''), title: online ? 'Online' : 'Offline' }),
      el('div', { class: 'grow' }, el('b', { text: name }), note ? el('small', { text: note }) : null),
      ...buttons);
  }
  const withBadge = (btn, n) => {
    if (n) btn.append(el('span', { class: 'count', text: n > 9 ? '9+' : String(n) }));
    return btn;
  };

  function friendsPanel(data) {
    const input = el('input', { class: 'num', id: 'addname', placeholder: 'Username', maxLength: 16, 'aria-label': 'Username', autocapitalize: 'off', spellcheck: false });
    const form = el('form', { class: 'row' }, input, el('button', { type: 'submit', class: 'btn gold' }, S.icon('userplus'), el('span', { text: 'Add friend' })));
    form.onsubmit = async (event) => {
      event.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      if (await act('add', name, 'Request sent.')) {
        const again = document.querySelector('#addname');
        if (again) again.value = '';
      }
    };
    const parts = [form];
    if (data.incoming.length) {
      parts.push(el('h3', { text: 'Requests' }), ...data.incoming.map((name) => row(name, 'Wants to be friends', null, null,
        S.button(null, 'Accept', 'gold', () => act('accept', name, `You and ${name} are friends.`)),
        S.button(null, 'Decline', 'alt', () => act('remove', name)))));
    }
    const online = data.friends.filter((f) => f.online).length;
    const friends = [...data.friends].sort((a, b) => b.online - a.online || a.name.localeCompare(b.name));
    parts.push(el('h3', { text: `Friends (${online} online)` }));
    if (!friends.length) parts.push(el('p', { class: 'note', text: 'Nobody yet. Add someone by their username.' }));
    parts.push(...friends.map((f) => row(f.name, f.online ? 'Online' : 'Offline', f.online, f.look,
      withBadge(S.button('chat', 'Message', 'alt', () => openChat({ dm: f.name }, f.name)), f.unread),
      S.button('x', null, 'alt icon', () => S.ask(`Remove ${f.name}?`, 'You can add them again later.', 'Remove', () => act('remove', f.name), true)),
      S.button('ban', null, 'alt icon', () => S.ask(`Block ${f.name}?`, 'They will not be able to message you or send requests.', 'Block', () => act('block', f.name), true)))));
    if (data.outgoing.length) {
      parts.push(el('h3', { text: 'Sent requests' }), ...data.outgoing.map((name) => row(name, 'Waiting', null, null,
        S.button(null, 'Cancel', 'alt', () => act('remove', name)))));
    }
    if (data.blocked.length) {
      parts.push(el('h3', { text: 'Blocked' }), ...data.blocked.map((name) => row(name, '', null, null,
        S.button(null, 'Unblock', 'alt', () => act('unblock', name)))));
    }
    return S.panel(null, ...parts);
  }

  function groupsPanel(data) {
    const rows = data.groups.map((g) => row(g.name, g.members.join(', '), null, null,
      withBadge(S.button('chat', 'Open', 'alt', () => openGroup(g)), g.unread)));
    return S.panel(null,
      el('div', { class: 'row first' }, S.button('plus', 'New group', 'gold', newGroup)),
      rows.length ? rows : el('p', { class: 'note', text: 'No group chats yet.' }));
  }

  S.pages.social = (root) => {
    root.append(el('h1', { text: 'Social' }), el('p', { class: 'sub', text: 'Friends, direct messages and group chats.' }));
    if (!S.state.user) {
      root.append(S.panel('Sign in first', el('p', { class: 'note', text: 'You need an account to add friends.' }),
        el('div', { class: 'row' }, S.button('login', 'Sign in', 'gold', () => S.go('account')))));
      return null;
    }
    const data = S.state.social;
    if (!data) {
      root.append(el('p', { class: 'note', text: 'Loading' }));
      load();
      return null;
    }
    const unreadGroups = data.groups.reduce((n, g) => n + g.unread, 0);
    const segment = (id, text) => el('button', { type: 'button', class: tab === id ? 'on' : '', text, onclick: () => { tab = id; S.render(); } });
    root.append(el('div', { class: 'seg' }, segment('friends', 'Friends'), segment('groups', unreadGroups ? `Group chats (${unreadGroups})` : 'Group chats')),
      tab === 'friends' ? friendsPanel(data) : groupsPanel(data));
    return null;
  };

  S.onMessage((m) => {
    if (m.t !== 'social') return;
    if (drawer && m.chat === drawer.id) { fetchHistory(); return; }
    if (m.chat && m.from && m.from !== (S.state.user && S.state.user.name)) S.toast(`New message from ${m.from}`);
    load();
  });
  window.addEventListener('hashchange', () => { drawer = null; });

  window.Social = { load, openChat, close: closeDrawer };
})();
