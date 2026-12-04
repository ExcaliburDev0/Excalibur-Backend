/*
 * What every page shows live: announcement banners, the voting card and the
 * event countdown. Pages pass their socket messages to LiveUI.handle().
 */
window.LiveUI = (() => {
  'use strict';

  const { el } = Net;
  const EVENT_NAMES = { double: 'Double coins', rain: 'Coin rain in the hub', party: 'Party in the hub', drop: 'Surprise coin drop in the hub', jackpot: 'Jackpot hour in the casino' };
  let send = () => {};
  let onEvent = () => {};
  let root = null;
  let banners = null;
  let pill = null;
  let pollCard = null;
  let event = null;
  let endsAt = 0;
  let hiddenPoll = null;
  let pollTimer = null;

  function init(options = {}) {
    send = options.send || send;
    onEvent = options.onEvent || onEvent;
    if (root) return;
    banners = el('div', { class: 'lx-banners', role: 'status' });
    pill = el('div', { class: 'lx-event', hidden: true });
    pollCard = el('div', { class: 'lx-poll', hidden: true });
    root = el('div', { class: 'lx' }, banners, pill, pollCard);
    document.body.append(root);
    setInterval(tick, 250);
  }

  function announce(id, text) {
    const banner = el('div', { class: 'lx-banner' },
      el('span', { class: 'lx-tag', text: 'Announcement' }),
      el('span', { text }),
      el('button', { class: 'lx-x', type: 'button', text: 'x', 'aria-label': 'Dismiss', onclick: () => banner.remove() }));
    banner.dataset.id = id;
    banners.append(banner);
    if (window.SFX) SFX.play('announce');
    setTimeout(() => banner.classList.add('lx-out'), 11000);
    setTimeout(() => banner.remove(), 11600);
  }

  function showPoll(poll, ended = false) {
    clearTimeout(pollTimer);
    if (!poll || (!ended && poll.id === hiddenPoll)) { pollCard.hidden = true; return; }
    const voted = poll.myVote !== null || ended;
    const rows = poll.options.map((option, i) => {
      const share = poll.total ? Math.round((poll.counts[i] / poll.total) * 100) : 0;
      const row = el('button', { class: 'lx-option' + (poll.myVote === i ? ' mine' : ''), type: 'button', disabled: voted },
        el('span', { class: 'lx-fill' }), el('span', { class: 'lx-label', text: option }),
        el('span', { class: 'lx-share', text: voted ? `${share}%` : '' }));
      row.firstChild.style.width = voted ? share + '%' : '0';
      row.onclick = () => send({ t: 'vote', option: i });
      return row;
    });
    pollCard.replaceChildren(
      el('div', { class: 'lx-head' }, el('span', { class: 'lx-tag', text: ended ? 'Poll closed' : 'Poll' }),
        el('button', { class: 'lx-x', type: 'button', text: 'x', 'aria-label': 'Hide poll', onclick: () => { hiddenPoll = poll.id; pollCard.hidden = true; } })),
      el('div', { class: 'lx-question', text: poll.question }),
      ...rows,
      el('div', { class: 'lx-total', text: `${poll.total} vote${poll.total === 1 ? '' : 's'}` }));
    pollCard.hidden = false;
    if (ended) pollTimer = setTimeout(() => { pollCard.hidden = true; }, 8000);
  }

  function tick() {
    if (!event) return;
    const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    const time = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    pill.textContent = `${EVENT_NAMES[event.type]}  ${time}`;
  }

  function setEvent(next) {
    const fresh = next && (!event || event.id !== next.id);
    event = next;
    pill.hidden = !next;
    if (next) {
      endsAt = Date.now() + next.left;
      tick();
      if (fresh && window.SFX) SFX.play('announce');
    }
    onEvent(next);
  }

  // Returns true when the message was one of ours.
  function handle(m) {
    if (m.t === 'announce') announce(m.id, m.text);
    else if (m.t === 'announceDelete') banners.querySelectorAll(`[data-id="${CSS.escape(m.id)}"]`).forEach((n) => n.remove());
    else if (m.t === 'poll') showPoll(m.poll);
    else if (m.t === 'pollEnd') { hiddenPoll = null; showPoll(m.poll, true); }
    else if (m.t === 'event') setEvent(m.event);
    else return false;
    return true;
  }

  return { init, handle, current: () => event };
})();
