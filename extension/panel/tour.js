// The tiger's tour: a spotlight on one part of the panel at a time, with the tiger
// explaining it in a speech bubble. Steps come from panel.js:
//   { target: () => Element | null, title, text, before?(), after?() }
// A step without a target is shown in the middle; a step whose target is missing or
// hidden is skipped. While the tour is open it takes over the keyboard (arrows, Enter,
// Space, Esc) so the panel's shortcuts don't fire underneath.

const visible = (el) => !!el && el.isConnected && el.getClientRects().length > 0 && !el.closest('[hidden]');

export function createTour({ steps, mascot, onEnd, calm = () => false }) {
  let i = -1;
  let layer = null;
  let spot = null;
  let bubble = null;
  let cleanup = null;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function build() {
    layer = el('div', 'tour');
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', 'Tour of Zìmù');
    spot = el('div', 'tour-spot');
    bubble = el('div', 'tour-bubble');
    const face = el('div', 'tour-tiger');
    if (mascot) face.append(mascot.cloneNode(true));
    const say = el('div', 'tour-say');
    say.append(el('div', 'tour-title'), el('div', 'tour-text'));
    const foot = el('div', 'tour-foot');
    const count = el('span', 'tour-count');
    const back = el('button', 'tour-back', 'Back');
    const next = el('button', 'tour-next', 'Next');
    back.addEventListener('click', () => go(i - 1, -1));
    next.addEventListener('click', () => go(i + 1, 1));
    foot.append(count, back, next);
    say.append(foot);
    const skip = el('button', 'tour-skip', 'Skip tour');
    skip.addEventListener('click', () => end(false));
    bubble.append(face, say, skip);
    layer.append(spot, bubble);
    document.body.append(layer);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', place);
  }

  function onKey(e) {
    if (!layer) return;
    const keys = { ArrowRight: 1, Enter: 1, ' ': 1, ArrowLeft: -1, Escape: 0 };
    if (!(e.key in keys)) { if (!['Tab', 'Shift'].includes(e.key)) { e.stopPropagation(); e.preventDefault(); } return; }
    e.stopPropagation();
    e.preventDefault();
    if (e.key === 'Escape') end(false);
    else go(i + keys[e.key], keys[e.key]);
  }

  /** Show step n (skipping steps whose target isn't on screen), moving in direction dir. */
  function go(n, dir) {
    if (cleanup) { cleanup(); cleanup = null; }
    while (n >= 0 && n < steps.length) {
      const s = steps[n];
      if (s.before) s.before();
      const t = s.target ? s.target() : null;
      if (!s.target || visible(t)) break;
      if (s.after) s.after();
      n += dir;
    }
    if (n < 0) n = Math.max(0, i);
    if (n >= steps.length) { end(true); return; }
    i = n;
    const s = steps[i];
    cleanup = s.after || null;
    bubble.querySelector('.tour-title').textContent = typeof s.title === 'function' ? s.title() : s.title;
    bubble.querySelector('.tour-text').textContent = typeof s.text === 'function' ? s.text() : s.text;
    bubble.querySelector('.tour-count').textContent = `${i + 1} of ${steps.length}`;
    bubble.querySelector('.tour-back').hidden = i === 0;
    bubble.querySelector('.tour-next').textContent = i === steps.length - 1 ? (s.done || 'Let’s go') : 'Next';
    // Let the step's changes (tab switch, opened card) lay out before measuring.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const t = s.target ? s.target() : null;
      if (t) t.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' });
      place();
      setTimeout(place, 320); // after a smooth scroll settles
      if (!calm() && bubble.animate) {
        bubble.querySelector('.tour-tiger').animate(
          [{ transform: 'translateY(0) rotate(0)' }, { transform: 'translateY(-5px) rotate(-6deg)' }, { transform: 'translateY(0) rotate(0)' }],
          { duration: 420, easing: 'ease-out' },
        );
      }
      bubble.querySelector('.tour-next').focus({ preventScroll: true });
    }));
  }

  /** Put the spotlight on the target and the bubble next to it (below if it fits, else above). */
  function place() {
    if (!layer || i < 0) return;
    const s = steps[i];
    const t = s.target ? s.target() : null;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    bubble.style.maxWidth = `${Math.min(360, vw - 24)}px`;
    const bw = bubble.offsetWidth;
    const bh = bubble.offsetHeight;
    if (!t || !visible(t)) {
      spot.classList.add('none');
      bubble.style.left = `${Math.round((vw - bw) / 2)}px`;
      bubble.style.top = `${Math.round(Math.max(12, (vh - bh) / 2))}px`;
      return;
    }
    spot.classList.remove('none');
    const pad = 6;
    const r = t.getBoundingClientRect();
    const top = Math.max(4, r.top - pad);
    const bottom = Math.min(vh - 4, r.bottom + pad);
    Object.assign(spot.style, { left: `${Math.max(4, r.left - pad)}px`, top: `${top}px`, width: `${Math.min(vw - 8, r.width + pad * 2)}px`, height: `${Math.max(0, bottom - top)}px` });
    const below = bottom + 12;
    const above = top - 12 - bh;
    let y = below + bh <= vh - 8 ? below : above >= 8 ? above : Math.max(8, vh - bh - 8);
    const x = Math.min(Math.max(12, r.left + r.width / 2 - bw / 2), vw - bw - 12);
    bubble.style.left = `${Math.round(x)}px`;
    bubble.style.top = `${Math.round(y)}px`;
  }

  function end(finished) {
    if (cleanup) { cleanup(); cleanup = null; }
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', place);
    if (layer) layer.remove();
    layer = null;
    i = -1;
    onEnd(finished);
  }

  return {
    start() { if (!layer) { build(); go(0, 1); } },
    get open() { return !!layer; },
    end: () => end(false),
  };
}
