/*
 * Console-style menu sounds for the site, synthesised on the spot: soft glassy
 * ticks for moving, a rising pair for confirming, a falling pair for going back.
 * Also the sound button in the top bar.
 */
window.UISound = (() => {
  'use strict';

  const KEY = 'excalibur.uivolume';
  let volume = 0.7;
  try { volume = Math.max(0, Math.min(1, +(localStorage.getItem(KEY) ?? 0.7))); } catch { /* private mode */ }
  const last = {};
  let heard = false;      // browsers only allow sound after a press

  // One soft bell: a sine with a quieter octave above it.
  function bell(ctx, out, freq, at, length, level, to) {
    for (const [mult, share] of [[1, 1], [2.01, 0.22]]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * mult, at);
      if (to) osc.frequency.exponentialRampToValueAtTime(to * mult, at + length);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(level * share, at + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
      osc.connect(gain);
      gain.connect(out);
      osc.start(at);
      osc.stop(at + length + 0.03);
    }
  }
  function air(ctx, out, at, length, level, from, to) {
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = SFX.noise();
    filter.type = 'bandpass';
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + length);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + length * 0.3);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    source.start(at);
    source.stop(at + length);
  }

  const SOUNDS = {
    nav: (c, o, t) => { bell(c, o, 1180, t, 0.09, 0.16); air(c, o, t, 0.04, 0.05, 5000, 3000); },
    enter: (c, o, t) => { bell(c, o, 660, t, 0.16, 0.2); bell(c, o, 990, t + 0.065, 0.3, 0.2); air(c, o, t, 0.2, 0.06, 900, 4200); },
    back: (c, o, t) => { bell(c, o, 740, t, 0.14, 0.18); bell(c, o, 494, t + 0.06, 0.22, 0.18); air(c, o, t, 0.16, 0.05, 3200, 800); },
    prompt: (c, o, t) => { bell(c, o, 587, t, 0.35, 0.14); bell(c, o, 880, t + 0.02, 0.4, 0.12); },
    promptEnter: (c, o, t) => { bell(c, o, 784, t, 0.12, 0.18); bell(c, o, 1175, t + 0.07, 0.36, 0.18); },
    promptBack: (c, o, t) => { bell(c, o, 523, t, 0.2, 0.15); bell(c, o, 392, t + 0.06, 0.24, 0.13); },
    open: (c, o, t) => { air(c, o, t, 0.22, 0.09, 600, 3600); bell(c, o, 880, t + 0.05, 0.24, 0.12); },
    close: (c, o, t) => { air(c, o, t, 0.18, 0.07, 3200, 600); bell(c, o, 587, t, 0.18, 0.1); },
    trophy: (c, o, t) => [784, 988, 1175, 1568].forEach((f, i) => bell(c, o, f, t + i * 0.085, 0.5, 0.18)),
    error: (c, o, t) => { bell(c, o, 220, t, 0.18, 0.24); bell(c, o, 207, t + 0.09, 0.22, 0.24); },
    tick: (c, o, t) => air(c, o, t, 0.03, 0.2, 6000, 4000),
  };

  const enabled = () => SFX.menuSounds() && volume > 0;

  function play(name) {
    if (!enabled() || !heard || !SOUNDS[name]) return;
    const now = performance.now();
    if (now - (last[name] || 0) < 45) return;
    last[name] = now;
    const ctx = SFX.context();
    if (!ctx || ctx.state !== 'running') return;
    const out = ctx.createGain();
    out.gain.value = volume;
    out.connect(ctx.destination);
    SOUNDS[name](ctx, out, ctx.currentTime + 0.005);
  }

  for (const type of ['pointerdown', 'keydown', 'touchstart']) {
    window.addEventListener(type, () => { heard = true; SFX.unlock(); }, { capture: true, passive: true });
  }

  function setVolume(next) {
    volume = Math.max(0, Math.min(1, next));
    try { localStorage.setItem(KEY, String(volume)); } catch { /* private mode */ }
  }

  // The speaker button and its panel.
  function button(slot) {
    const { el } = Net;
    const opener = el('button', { class: 'xico audbtn', type: 'button', 'aria-label': 'Sound' });
    const panel = el('div', { class: 'audpanel', hidden: true });
    const slider = el('input', { type: 'range', min: '0', max: '1', step: '0.05' });
    const box = (label, get, set) => {
      const input = el('input', { type: 'checkbox' });
      input.onchange = () => { set(input.checked); sync(); };
      return { input, get, node: el('label', { class: 'chk' }, input, ' ' + label) };
    };
    const boxes = [
      box('Menu sounds', () => SFX.menuSounds(), (on) => SFX.setMenuSounds(on)),
      box('Game effects', () => !SFX.isMuted(), (on) => SFX.setMuted(!on)),
      box('Music', () => !Music.isMuted(), (on) => Music.setMuted(!on)),
    ];
    slider.oninput = () => { setVolume(+slider.value); sync(); };
    slider.onchange = () => play('nav');
    panel.append(el('label', {}, 'Menu volume', slider), ...boxes.map((b) => b.node));
    function sync() {
      slider.value = String(volume);
      for (const b of boxes) b.input.checked = b.get();
      opener.innerHTML = Icons.ic(enabled() || !SFX.isMuted() || !Music.isMuted() ? 'vol' : 'volx');
    }
    opener.onclick = (event) => {
      event.stopPropagation();
      panel.hidden = !panel.hidden;
      sync();
      play(panel.hidden ? 'close' : 'open');
    };
    window.addEventListener('pointerdown', (event) => {
      if (!panel.hidden && !panel.contains(event.target) && !opener.contains(event.target)) { panel.hidden = true; play('close'); }
    }, true);
    sync();
    slot.append(opener);
    document.body.append(panel);
    return { sync };
  }

  return { play, button, volume: () => volume, setVolume };
})();
