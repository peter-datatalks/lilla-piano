// On-screen piano: rendering, multi-touch with glissando, computer keys, highlight states.
import { isBlack, noteName, pc } from './music.js';

// Computer keys -> semitone offset from the C at or below the lowest key.
const COMPUTER_KEYS = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11,
  k: 12, o: 13, l: 14, p: 15, 'ö': 16, ';': 16, 'ä': 17, "'": 17 };

export class Keyboard {
  constructor(el, { onDown, onUp }) {
    this.el = el;
    this.inner = document.createElement('div');
    this.inner.className = 'keys';
    el.append(this.inner);
    this.onDown = onDown;
    this.onUp = onUp;
    this.keys = new Map();
    this.downCount = new Map();
    this.pointers = new Map(); // pointerId -> midi
    this.lo = 60;
    this.hi = 72;

    // Fingers: touch events, one per finger (each changedTouch), so several keys pressed at once all
    // sound in the same moment. Touch events arrive before pointer events and, with preventDefault,
    // keep iOS from waiting to see whether two fingers are a zoom or scroll gesture.
    const touchStart = (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) this.pointerDown(`t${t.identifier}`, t.clientX, t.clientY);
    };
    const touchMove = (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) this.pointerMove(`t${t.identifier}`, t.clientX, t.clientY);
    };
    const touchEnd = (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) this.pointerUp(`t${t.identifier}`);
    };
    el.addEventListener('touchstart', touchStart, { passive: false });
    el.addEventListener('touchmove', touchMove, { passive: false });
    el.addEventListener('touchend', touchEnd, { passive: false });
    el.addEventListener('touchcancel', touchEnd, { passive: false });
    el.addEventListener('gesturestart', (e) => e.preventDefault()); // iOS pinch

    // Mouse and pen (touch is handled above).
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      e.preventDefault();
      this.pointerDown(`p${e.pointerId}`, e.clientX, e.clientY);
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'touch') this.pointerMove(`p${e.pointerId}`, e.clientX, e.clientY);
    });
    const end = (e) => { if (e.pointerType !== 'touch') this.pointerUp(`p${e.pointerId}`); };
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => el.addEventListener(t, end));
    el.addEventListener('contextmenu', (e) => e.preventDefault());

    const typing = (e) => e.target.closest?.('input, textarea, [contenteditable]');
    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e)) return;
      const off = COMPUTER_KEYS[e.key.toLowerCase()];
      if (off == null) return;
      const m = this.lo - pc(this.lo) + off;
      if (m < this.lo || m > this.hi) return;
      this.press(m, `k${e.key.toLowerCase()}`);
    });
    window.addEventListener('keyup', (e) => {
      const off = COMPUTER_KEYS[e.key.toLowerCase()];
      if (off == null) return;
      const m = this.lo - pc(this.lo) + off;
      if (this.keys.has(m)) this.lift(m, `k${e.key.toLowerCase()}`);
    });
  }

  pointerDown(id, x, y) {
    const m = this.keyAt(x, y);
    this.pointers.set(id, m);
    if (m != null) this.press(m, id);
  }

  // Sliding a finger across the keys (glissando).
  pointerMove(id, x, y) {
    if (!this.pointers.has(id)) return;
    const m = this.keyAt(x, y);
    const old = this.pointers.get(id);
    if (m === old) return;
    if (old != null) this.lift(old, id);
    this.pointers.set(id, m);
    if (m != null) this.press(m, id);
  }

  pointerUp(id) {
    if (!this.pointers.has(id)) return;
    const m = this.pointers.get(id);
    this.pointers.delete(id);
    if (m != null) this.lift(m, id);
  }

  keyAt(x, y) {
    const k = document.elementFromPoint(x, y)?.closest('.key');
    return k && this.el.contains(k) ? Number(k.dataset.midi) : null;
  }

  press(m, src) {
    this.onDown(m, src); // sound first, then the key's look
    this.setDown(m, 1);
  }

  lift(m, src) {
    this.setDown(m, -1);
    this.onUp(m, src);
  }

  setDown(m, delta) {
    const n = Math.max(0, (this.downCount.get(m) || 0) + delta);
    this.downCount.set(m, n);
    this.keys.get(m)?.classList.toggle('down', n > 0);
  }

  setRange(lo, hi, force = false) {
    if (!force && lo === this.lo && hi === this.hi && this.keys.size) return;
    this.lo = lo;
    this.hi = hi;
    this.inner.innerHTML = '';
    this.keys.clear();
    this.downCount.clear();
    let whites = 0;
    for (let m = lo; m <= hi; m++) if (!isBlack(m)) whites++;
    const ww = 100 / whites;
    let wi = -1;
    for (let m = lo; m <= hi; m++) {
      const k = document.createElement('div');
      k.dataset.midi = m;
      k.style.setProperty('--kc', `var(--c${pc(m)})`);
      if (isBlack(m)) {
        const bw = ww * 0.6;
        k.className = 'key black';
        k.style.left = `${(wi + 1) * ww - bw / 2}%`;
        k.style.width = `${bw}%`;
      } else {
        wi++;
        k.className = 'key white';
        const pad = document.createElement('span');
        pad.className = 'pad';
        pad.textContent = noteName(m);
        k.append(pad);
      }
      const badge = document.createElement('span');
      badge.className = 'hand-badge';
      k.append(badge);
      this.inner.append(k);
      this.keys.set(m, k);
    }
    this.el.dataset.whites = whites;
    if (this.split != null) this.setSplit(this.split);
  }

  // Horizontal position of a key relative to `refEl`, in CSS px.
  keySpan(m, refEl) {
    const k = this.keys.get(m);
    if (!k) return null;
    const r = k.getBoundingClientRect();
    const ref = refEl.getBoundingClientRect();
    return { x: r.left - ref.left, w: r.width, black: isBlack(m) };
  }

  setGuided(on) { this.el.classList.toggle('guided', on); }

  // Keys below `midi` belong to the left hand (different instrument): tint them. null = no split.
  setSplit(midi) {
    this.split = midi;
    for (const [m, k] of this.keys) k.classList.toggle('lh-zone', midi != null && m < midi);
  }

  // Re-render (e.g. after the note-name language changed).
  relabel() { this.setRange(this.lo, this.hi, true); }

  // showHands: { L: 'L', R: 'R' } badge labels, or null to hide hand badges.
  setTargets(notes, showHands) {
    for (const k of this.keys.values()) {
      k.classList.remove('target', 'hit', 'hand-L', 'hand-R');
      k.querySelector('.hand-badge').textContent = '';
    }
    for (const n of notes) {
      const k = this.keys.get(n.midi);
      if (!k) continue;
      k.classList.add('target', `hand-${n.hand}`);
      if (showHands) k.querySelector('.hand-badge').textContent = showHands[n.hand];
    }
  }

  markHit(m) { this.keys.get(m)?.classList.add('hit'); }

  nudge(notes) {
    for (const n of notes) {
      const k = this.keys.get(n.midi);
      if (!k) continue;
      k.classList.remove('wiggle');
      void k.offsetWidth; // restart the animation
      k.classList.add('wiggle');
    }
  }

  setPlaying(m, on) { this.keys.get(m)?.classList.toggle('playing', on); }

  clearPlaying() { for (const k of this.keys.values()) k.classList.remove('playing'); }
}
