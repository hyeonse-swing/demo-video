(() => {
  if (window !== window.top || window.__demo) return;
  const isolateCaptionText = window.__demoIsolateCaptionText === true;

  // The caption is an inverted card: brand fg as its surface, brand bg as its text, primary as its accent.
  const css = `
    #__demo-root, #__demo-root * { box-sizing: border-box; }
    #__demo-root { position: fixed; inset: 0; z-index: 2147483647; pointer-events: none; font-family: var(--demo-font, system-ui), system-ui, sans-serif; }
    #__demo-cursor { position: absolute; left: 0; top: 0; width: 22px; height: 22px; margin: -3px 0 0 -3px; transition: none; filter: drop-shadow(0 1px 2px rgba(0,0,0,.4)); }
    #__demo-cursor::before { content: ''; position: absolute; left: -19px; top: -19px; width: 44px; height: 44px; border-radius: 50%; background: color-mix(in srgb, var(--demo-primary, #2563eb) 35%, transparent); }
    #__demo-cursor svg { position: relative; }
    #__demo-cursor path { fill: var(--demo-fg, #111); stroke: var(--demo-bg, #fff); stroke-width: 1.5; }
    .__demo-ripple { position: absolute; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; border: 3px solid var(--demo-primary, #2563eb); animation: __demo-ripple 600ms ease-out forwards; }
    @keyframes __demo-ripple { to { transform: scale(4); opacity: 0; } }
    #__demo-ring { position: absolute; border: 4px solid var(--demo-primary, #2563eb); border-radius: 8px; box-shadow: 0 0 0 6px color-mix(in srgb, var(--demo-primary, #2563eb) 30%, transparent), 0 0 18px color-mix(in srgb, var(--demo-primary, #2563eb) 45%, transparent); opacity: 0; transition: opacity 200ms; }
    #__demo-caption { position: absolute; left: 50%; top: 16px; transform: translateX(-50%) translateY(-12px); width: max-content; max-width: 70%; padding: 16px clamp(16px, 4vw, 28px) 18px; overflow-wrap: anywhere; word-break: keep-all; border-radius: 14px; background: var(--demo-fg, #111); color: var(--demo-bg, #fff); border-left: 8px solid var(--demo-primary, #2563eb); box-shadow: 0 10px 32px rgba(0,0,0,.35); opacity: 0; transition: opacity 250ms, transform 250ms; }
    #__demo-caption.bottom { top: auto; bottom: 36px; transform: translateX(-50%) translateY(12px); }
    #__demo-caption.on { opacity: 1; transform: translateX(-50%); }
    #__demo-caption i { display: block; margin-bottom: 4px; font-style: normal; font-size: 13px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: var(--demo-primary, #2563eb); }
    #__demo-caption b { display: block; font-size: clamp(18px, 5vw, 26px); font-weight: 700; }
    #__demo-caption span { display: block; margin-top: 6px; font-size: 16px; opacity: .8; }
    #__demo-caption [data-demo-caption]::after { content: attr(data-demo-caption); }
  `;

  const el = (tag, id, parent) => {
    const n = document.createElement(tag);
    if (id) n.id = id;
    parent.appendChild(n);
    return n;
  };

  let root, cursor, ring, card, tracked = null;
  const pos = { x: -50, y: -50 };

  function mount() {
    if (root || !document.documentElement) return;
    const style = document.createElement('style');
    style.textContent = css;
    root = document.createElement('div');
    root.id = '__demo-root';
    if (isolateCaptionText) root.inert = true;
    for (const [k, v] of Object.entries(window.__demoBrand || {})) root.style.setProperty(`--demo-${k}`, v);
    root.appendChild(style);
    cursor = el('div', '__demo-cursor', root);
    cursor.innerHTML = '<svg viewBox="0 0 22 22" width="22" height="22"><path d="M3 2l15 9-6.5 1.5L8 19z"/></svg>';
    ring = el('div', '__demo-ring', root);
    card = el('div', '__demo-caption', root);
    document.documentElement.appendChild(root);
    place(pos.x, pos.y);
    requestAnimationFrame(tick);
  }

  function place(x, y) {
    pos.x = x;
    pos.y = y;
    if (cursor) cursor.style.transform = `translate(${x}px, ${y}px)`;
  }

  function ripple(x, y) {
    if (!root) return;
    const r = el('div', null, root);
    r.className = '__demo-ripple';
    r.style.left = x + 'px';
    r.style.top = y + 'px';
    setTimeout(() => r.remove(), 700);
  }

  // Each frame: keep the ring on a tracked element through scrolls and zooms, and park the caption
  // in the top slot unless the ring sits in it and the bottom slot is clear.
  function tick() {
    if (tracked) {
      if (tracked.isConnected) setRing(tracked.getBoundingClientRect());
      else { tracked = null; ring.style.opacity = 0; }
    }
    if (card) {
      const r = ring.style.opacity === '1' ? ring.getBoundingClientRect() : null;
      const h = card.offsetHeight + 16;
      const inTop = r && r.top < h + 16;
      const inBottom = r && r.bottom > window.innerHeight - h - 36;
      card.classList.toggle('bottom', !!inTop && !inBottom);
    }
    requestAnimationFrame(tick);
  }

  function setRing(r, pad = 6) {
    Object.assign(ring.style, {
      left: r.x - pad + 'px', top: r.y - pad + 'px',
      width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px', opacity: 1,
    });
  }

  // target: CSS selector, Element, or {x, y, width, height}; null clears the ring.
  function highlight(target) {
    if (!ring) return;
    tracked = null;
    if (!target) { ring.style.opacity = 0; return; }
    const node = typeof target === 'string' ? document.querySelector(target) : target;
    if (node && node.getBoundingClientRect) { tracked = node; setRing(node.getBoundingClientRect()); return; }
    if (target.width === undefined) { ring.style.opacity = 0; return; }
    setRing(target);
  }

  function caption(title, subtitle, eyebrow) {
    if (!card) return;
    if (!title) { card.classList.remove('on'); return; }
    card.innerHTML = '';
    function addText(tag, text) {
      const node = el(tag, null, card);
      // Keep the caption out of the app's text locators during QA replay.
      if (isolateCaptionText) node.dataset.demoCaption = text;
      else node.textContent = text;
    }
    if (eyebrow) addText('i', eyebrow);
    addText('b', title);
    if (subtitle) addText('span', subtitle);
    card.classList.add('on');
  }

  // Scales the page so the target fills ~80% of the viewport; null zooms back out. Works mid-flow and
  // from one target straight to another. The body's own transform rides along as a suffix about its own
  // origin, so the zoom lands on target and zooming out returns to the original look before the saved
  // inline styles are restored.
  const EASE = 'transform 700ms cubic-bezier(.65,0,.35,1)';
  let saved = null, base = '', settle = 0;
  const at = (tx, ty, s) => `translate(${tx}px, ${ty}px) scale(${s}) ${base}`;

  function zoom(target, scale) {
    const body = document.body;
    if (!body) return;
    const run = ++settle;
    if (!target) {
      if (!saved) return;
      highlight(null);
      body.style.transform = at(0, 0, 1);
      setTimeout(() => {
        if (run !== settle || !saved) return;
        Object.assign(body.style, saved);
        saved = null;
      }, 750);
      return;
    }
    const node = typeof target === 'string' ? document.querySelector(target) : target;
    if (!node) return;
    if (!saved) {
      saved = { transform: body.style.transform, transformOrigin: body.style.transformOrigin, transition: body.style.transition };
      const cs = getComputedStyle(body);
      const [ox, oy] = cs.transformOrigin.split(' ');
      base = cs.transform === 'none' ? '' : `translate(${ox}, ${oy}) ${cs.transform} translate(-${ox}, -${oy})`;
    }
    // Measure the layout box bare and the target as originally drawn, then put the current transform
    // back in the same frame so nothing jumps.
    const current = body.style.transform;
    body.style.transition = 'none';
    body.style.transformOrigin = '0 0';
    body.style.transform = 'none';
    const b = body.getBoundingClientRect();
    body.style.transform = at(0, 0, 1);
    const r = node.getBoundingClientRect();
    body.style.transform = current && current !== saved.transform ? current : at(0, 0, 1);
    void body.offsetWidth;
    body.style.transition = EASE;
    const s = Math.min(scale ?? 3, (window.innerWidth * 0.8) / r.width, (window.innerHeight * 0.8) / r.height);
    const tx = window.innerWidth / 2 - b.x - s * (r.x + r.width / 2 - b.x);
    const ty = window.innerHeight / 2 - b.y - s * (r.y + r.height / 2 - b.y);
    body.style.transform = at(tx, ty, s);
    highlight(node);
  }

  // Capture phase on window so pages that stopPropagation still move the cursor.
  window.addEventListener('mousemove', (e) => place(e.clientX, e.clientY), true);
  window.addEventListener('mousedown', (e) => ripple(e.clientX, e.clientY), true);

  window.__demo = { place, highlight, caption, ripple, zoom };

  if (document.documentElement) mount();
  else document.addEventListener('readystatechange', mount);
  document.addEventListener('DOMContentLoaded', mount);
})();
