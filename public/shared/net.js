/* Talking to the server: JSON requests and one self-reconnecting WebSocket. */
window.Net = (() => {
  'use strict';

  // GET when there is no body, otherwise POST. Throws the server's message.
  async function api(path, body) {
    let reply;
    try {
      reply = await fetch(path, body === undefined ? {} : {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
    } catch {
      throw new Error('Could not reach the server.');
    }
    const data = await reply.json().catch(() => ({}));
    if (!reply.ok) {
      const err = new Error(data.error || 'Something went wrong.');
      err.status = reply.status;
      throw err;
    }
    return data;
  }

  /*
   * connect({ place, query, message(msg), down(), gone(code, reason) })
   * Reconnects by itself unless the server closed us on purpose.
   */
  function connect(options) {
    let ws = null;
    let delay = 1000;
    let closed = false;
    let farewell = '';

    function open() {
      const query = new URLSearchParams({ place: options.place, ...(options.query || {}) });
      const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?${query}`);
      ws = socket;
      socket.onmessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.t === 'welcome') delay = 1000;
        if (message.t === 'bye') farewell = message.reason;
        else options.message(message);
      };
      socket.onclose = (event) => {
        if (ws !== socket) return;
        ws = null;
        if (closed) return;
        if (event.code >= 4001 && event.code <= 4005) {
          closed = true;
          if (options.gone) options.gone(event.code, farewell);
          return;
        }
        if (options.down) options.down();
        retry();
      };
    }

    function retry() {
      setTimeout(async () => {
        delay = Math.min(8000, delay * 1.6);
        try {
          const { user } = await api('/api/me');
          if (!user) { if (options.gone) options.gone(4003, ''); return; }
          open();
        } catch {
          retry();
        }
      }, delay);
    }

    open();
    return {
      send(message) { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message)); },
      close() { closed = true; if (ws) ws.close(); },
    };
  }

  // Small helper for building page elements. Text is always added safely.
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else if (key in node) node[key] = value;
      else node.setAttribute(key, value);
    }
    node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
    return node;
  }

  // A canvas sized in CSS pixels but sharp on dense screens.
  function picture(width, height, paint) {
    const node = el('canvas', { width: width * 2, height: height * 2 });
    node.style.width = width + 'px';
    node.style.height = height + 'px';
    const context = node.getContext('2d');
    context.scale(2, 2);
    if (paint) paint(context);
    return node;
  }

  // The drawn gold coin, used everywhere coins are shown.
  const coin = (size = 18) => picture(size, size, (c) => Art.coin(c, size / 2, size / 2, size / 2 - 1.5));
  const coins = (amount, size = 18) => el('span', { class: 'coins' }, coin(size), el('span', { text: Number(amount).toLocaleString('en-US') }));

  return { api, connect, el, picture, coin, coins };
})();
