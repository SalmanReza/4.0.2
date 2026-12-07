/* v4.2.0 clock face: prayer ring outermost, then hour, then minute, then a one-second trail.
   The second mark is a dot with a trail one second long (6°), so it never snaps from a full circle to nothing
   when a minute ends. Marks at 12, 3, 6 and 9 (no numerals). The rolling 12-hour prayer ring is unchanged.
   Colours come from CSS variables (--rc-*). */

export const RC = Object.freeze({
  C: 500, RIM: 482, FACE: 462, TICK: 446,
  RP: 418, RW: 14,
  RINGS: Object.freeze({ hour: 374, minute: 338, second: 302 }), RING_W: 16,
  WINDOW_H: 12, FADE_H: 0.4
});

const HOUR = 3600000;
const f1 = v => v.toFixed(1);

export function polar(r, deg, c = RC.C) {
  const a = (deg * Math.PI) / 180;
  return { x: c + r * Math.sin(a), y: c - r * Math.cos(a) };
}

/** Clockwise arc from angle a0 to a1 (degrees from 12 o'clock); a1 may exceed 360. */
export function arcPath(r, a0, a1) {
  const sweep = a1 - a0;
  if (!(sweep > 0.05)) return '';
  if (sweep >= 359.95) { // a full circle as two halves
    const p = polar(r, a0), q = polar(r, a0 + 180);
    return `M${f1(p.x)} ${f1(p.y)}A${r} ${r} 0 1 1 ${f1(q.x)} ${f1(q.y)}A${r} ${r} 0 1 1 ${f1(p.x)} ${f1(p.y)}`;
  }
  const p = polar(r, a0), q = polar(r, a1);
  return `M${f1(p.x)} ${f1(p.y)}A${r} ${r} 0 ${sweep > 180 ? 1 : 0} 1 ${f1(q.x)} ${f1(q.y)}`;
}

/** Live angles: each ring fills from 12 o'clock (hour over 12 h, minute over 60 min, second over 60 s). */
export function ringAngles(now) {
  const h = now.getHours() % 12, m = now.getMinutes(), s = now.getSeconds() + now.getMilliseconds() / 1000;
  return { hour: (h + m / 60 + s / 3600) * 30, minute: (m + s / 60) * 6, second: s * 6 };
}

/** 12-hour clock angle of a moment (local time). */
export function clockAngle(date) {
  const d = date instanceof Date ? date : new Date(date);
  return ((d.getHours() % 12) + d.getMinutes() / 60 + d.getSeconds() / 3600) * 30;
}

/** Static face: rim, face, minute ticks, the four marks, the ring tracks. */
export function dialMarkup() {
  const { C, RIM, FACE, TICK, RP, RW, RINGS, RING_W } = RC;
  const out = [`<circle class="rc-rim" cx="${C}" cy="${C}" r="${RIM}"/>`, `<circle class="rc-face" cx="${C}" cy="${C}" r="${FACE}"/>`];
  for (let i = 0; i < 60; i++) {
    if (i % 15 === 0) continue;
    const major = i % 5 === 0;
    const a = polar(TICK - (major ? 12 : 5), i * 6), b = polar(TICK + 5, i * 6);
    out.push(`<path class="${major ? 'rc-tick' : 'rc-tick-minor'}" d="M${f1(a.x)} ${f1(a.y)}L${f1(b.x)} ${f1(b.y)}" stroke-width="${major ? 2.6 : 1.3}"/>`);
  }
  for (const [h, ri, ro, w] of [[12, 24, 8, 5.2], [3, 18, 6, 4], [6, 18, 6, 4], [9, 18, 6, 4]]) {
    const ang = (h % 12) * 30;
    const a = polar(TICK - ri, ang), b = polar(TICK + ro, ang);
    out.push(`<path class="rc-mark" data-mark="${h}" d="M${f1(a.x)} ${f1(a.y)}L${f1(b.x)} ${f1(b.y)}" stroke-width="${w}"/>`);
  }
  out.push(`<circle class="rc-track rc-prayer-track" cx="${C}" cy="${C}" r="${RP}" stroke-width="${RW}"/>`);
  for (const key of ['hour', 'minute', 'second']) out.push(`<circle class="rc-track" cx="${C}" cy="${C}" r="${RINGS[key]}" stroke-width="${RING_W}"/>`);
  return out.join('');
}

/** Markup for the three live rings. The second ring is a short trail behind a dot, not a filling ring. */
export function ringsMarkup() {
  return ['hour', 'minute', 'second'].map(key => {
    const tip = key === 'second' ? 7.2 : 11;
    const core = key === 'second' ? 3 : 4.6;
    const width = key === 'second' ? 8 : RC.RING_W;
    return `<g class="rc-ring rc-${key}" data-ring="${key}"><path class="rc-arc" d="" stroke-width="${width}"/><g class="rc-tip" filter="url(#rcGlow)"><circle class="rc-tip-dot" r="${tip}"/><circle class="rc-tip-core" r="${core}"/></g></g>`;
  }).join('');
}

/** Hour and minute fill from 12 o'clock. The second is a 6° trail ending at the dot. */
export function ringFrame(now) {
  const angles = ringAngles(now);
  const out = {};
  for (const key of ['hour', 'minute', 'second']) {
    const r = RC.RINGS[key];
    const a = angles[key];
    const d = key === 'second' ? arcPath(r, a - 6, a) : arcPath(r, 0, a);
    out[key] = { angle: a, d, tip: polar(r, a) };
  }
  return out;
}

export function defsMarkup() {
  return '<filter id="rcGlow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>';
}

/* ---------- rolling 12-hour prayer ring ---------- */

const PRIORITY = { next: 0, fard: 1, forbidden: 2, voluntary: 3 };

/**
 * ctx: { now: Date, events: [{ key, kind: 'fard'|'voluntary', start: Date }], forbidden: [{ key, start, end }],
 *        sun: [{ rise: Date, set: Date }] (daylight spans covering the window), nextKey, names: key → label }
 * Returns { seam, segments: [{ d, kind, opacity }], red: [{ d, key, opacity }], dots: [...] }.
 * A dot is { id, key, kind, at, angle, x, y, r, opacity, next, label, timeMs }.
 */
export function rollingRing(ctx) {
  const now = ctx.now.getTime();
  const end = now + RC.WINDOW_H * HOUR;
  const fadeFrom = end - RC.FADE_H * HOUR;
  const seam = clockAngle(ctx.now);
  const angleAt = t => seam + ((t - now) / HOUR) * 30; // unwrapped: seam .. seam + 360
  const opacityAt = t => (t <= fadeFrom ? 1 : Math.max(0.06, (end - t) / (RC.FADE_H * HOUR)));
  const isDay = t => (ctx.sun || []).some(s => t >= s.rise.getTime() && t < s.set.getTime());
  const segments = [];
  const step = HOUR / 30; // 2-minute steps
  let t = now;
  let run = null;
  const flush = () => { if (run && run.t1 > run.t0) segments.push({ d: arcPath(RC.RP, angleAt(run.t0), angleAt(run.t1)), kind: run.kind, opacity: run.op }); run = null; };
  while (t < end - 1) {
    const t2 = Math.min(t + step, end);
    const kind = isDay(t) ? 'day' : 'night';
    const op = Math.round(opacityAt(t2) * 20) / 20;
    if (!run || run.kind !== kind || run.op !== op) { flush(); run = { t0: t, t1: t2, kind, op }; } else run.t1 = t2;
    t = t2;
  }
  flush();
  const red = [];
  for (const f of ctx.forbidden || []) {
    const a = Math.max(now, f.start.getTime()), b = Math.min(end, f.end.getTime());
    if (b > a) red.push({ key: f.key, d: arcPath(RC.RP, angleAt(a), angleAt(b)), opacity: opacityAt(b) });
  }
  const dots = [];
  const push = (key, kind, at) => {
    const ms = at.getTime();
    if (!(ms > now && ms <= end)) return;
    dots.push({ id: `${kind}:${key}`, key, kind, timeMs: ms, angle: angleAt(ms) % 360, opacity: opacityAt(ms), next: kind === 'fard' && key === ctx.nextKey, label: (ctx.names && ctx.names[key]) || key });
  };
  for (const e of ctx.events || []) push(e.key, e.kind === 'fard' ? 'fard' : 'voluntary', e.start);
  for (const f of ctx.forbidden || []) push(f.key, 'forbidden', f.start);
  // events at (almost) the same moment share an angle: offset them radially so every dot stays visible
  dots.sort((a, b) => a.timeMs - b.timeMs || rank(a) - rank(b));
  const OFFSETS = [0, -24, 24, -46, 46, -68];
  let group = [];
  const place = () => { group.sort((a, b) => rank(a) - rank(b)).forEach((d, i) => { d.r = RC.RP + OFFSETS[Math.min(i, OFFSETS.length - 1)]; const p = polar(d.r, d.angle); d.x = p.x; d.y = p.y; }); group = []; };
  for (const d of dots) {
    if (group.length && d.timeMs - group[0].timeMs > 12 * 60000) place();
    group.push(d);
  }
  place();
  return { seam, segments, red, dots };
}
const rank = d => (d.next ? PRIORITY.next : PRIORITY[d.kind] ?? 9);

/**
 * Places labels next to their dots without collisions. opts: { measure(text) → width in user units, lineH (units),
 * bounds {x0,y0,x1,y1}, clearR (labels stay outside this radius, i.e. off the time rings) }.
 * Each label is tried just outside its dot along the radius, then a little further out, then nudged around the ring
 * with a short leader. A label that cannot be placed cleanly is left out (its dot keeps a hover title).
 * Returns { placed: [{ id, x, y, anchor, box, leader }], omitted: [id] }.
 */
export function layoutLabels(dots, opts) {
  const { measure, lineH, bounds, clearR = RC.RP + RC.RW / 2 + 4 } = opts;
  const pad = lineH * 0.18;
  const boxes = [];
  const placed = [], omitted = [];
  const order = [...dots].sort((a, b) => rank(a) - rank(b) || a.timeMs - b.timeMs);
  const C = RC.C;
  const free = box => box.x0 >= bounds.x0 && box.x1 <= bounds.x1 && box.y0 >= bounds.y0 && box.y1 <= bounds.y1
    && boxes.every(b => box.x1 + pad <= b.x0 || b.x1 + pad <= box.x0 || box.y1 + pad <= b.y0 || b.y1 + pad <= box.y0)
    && nearest(box) >= clearR;
  const nearest = box => {
    const nx = Math.max(box.x0, Math.min(C, box.x1)), ny = Math.max(box.y0, Math.min(C, box.y1));
    return Math.hypot(nx - C, ny - C);
  };
  // every dot itself is an obstacle for the other labels
  for (const d of dots) boxes.push({ x0: d.x - 12, x1: d.x + 12, y0: d.y - 12, y1: d.y + 12, dot: d.id });
  for (const d of order) {
    const w = measure(d.label);
    let done = null;
    outer:
    for (const nudge of [0, 6, -6, 12, -12, 18, -18, 26, -26]) {
      for (const out of [26, 44, 64, 86, 110, 140]) {
        const ang = d.angle + nudge;
        const r = Math.max(d.r, RC.RP) + out;
        const p = polar(r, ang);
        const s = Math.sin((ang * Math.PI) / 180), c = Math.cos((ang * Math.PI) / 180);
        const anchor = s > 0.34 ? 'start' : s < -0.34 ? 'end' : 'middle';
        const x0 = anchor === 'start' ? p.x : anchor === 'end' ? p.x - w : p.x - w / 2;
        // vertical: text above the point near the top, below near the bottom, centred at the sides
        const yMid = c > 0.5 ? p.y - lineH * 0.5 : c < -0.5 ? p.y + lineH * 0.5 : p.y;
        const box = { x0, x1: x0 + w, y0: yMid - lineH / 2, y1: yMid + lineH / 2 };
        const own = boxes.findIndex(b => b.dot === d.id);
        const saved = own >= 0 ? boxes.splice(own, 1)[0] : null;
        const ok = free(box);
        if (saved) boxes.splice(own, 0, saved);
        if (ok) { done = { box, anchor, x: anchor === 'start' ? x0 : anchor === 'end' ? x0 + w : x0 + w / 2, y: yMid, far: out > 26 || nudge !== 0 }; break outer; }
      }
    }
    if (!done) { omitted.push(d.id); continue; }
    boxes.push(done.box);
    let leader = null;
    if (done.far) {
      const bx = Math.max(done.box.x0, Math.min(d.x, done.box.x1)), by = Math.max(done.box.y0, Math.min(d.y, done.box.y1));
      const len = Math.hypot(bx - d.x, by - d.y);
      if (len > 16) leader = { x1: d.x + ((bx - d.x) * 9) / len, y1: d.y + ((by - d.y) * 9) / len, x2: bx, y2: by };
    }
    placed.push({ id: d.id, key: d.key, kind: d.kind, next: d.next, label: d.label, x: done.x, y: done.y, anchor: done.anchor, box: done.box, leader, opacity: d.opacity });
  }
  return { placed, omitted };
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Markup for the prayer ring layer (segments, red forbidden arcs, seam marker, dots, labels). */
export function prayerRingMarkup(ring, labels, { fontUnits, titles = {} } = {}) {
  const out = [];
  for (const s of ring.segments) out.push(`<path class="rc-seg rc-${s.kind}" d="${s.d}" stroke-width="${RC.RW}" opacity="${s.opacity}"/>`);
  for (const r of ring.red) out.push(`<path class="rc-red" data-forbidden="${r.key}" d="${r.d}" stroke-width="${RC.RW - 2}" opacity="${Math.min(0.92, r.opacity)}"/>`);
  const seam = polar(RC.RP, ring.seam);
  out.push(`<g class="rc-seam" filter="url(#rcGlow)"><circle class="rc-seam-dot" cx="${f1(seam.x)}" cy="${f1(seam.y)}" r="8"/><circle class="rc-seam-core" cx="${f1(seam.x)}" cy="${f1(seam.y)}" r="3.4"/></g>`);
  for (const l of labels.placed) if (l.leader) out.push(`<path class="rc-leader rc-leader-${l.kind}" d="M${f1(l.leader.x1)} ${f1(l.leader.y1)}L${f1(l.leader.x2)} ${f1(l.leader.y2)}" opacity="${(0.55 * l.opacity).toFixed(2)}"/>`);
  for (const d of ring.dots) {
    const title = `<title>${esc(titles[d.id] || d.label)}</title>`;
    const at = `cx="${f1(d.x)}" cy="${f1(d.y)}"`;
    const data = `data-dot="${d.id}" opacity="${d.opacity.toFixed(2)}"`;
    if (d.next) out.push(`<g class="rc-dot rc-dot-next" ${data}>${title}<circle class="rc-next-halo" ${at} r="13"/><circle class="rc-next-core" ${at} r="7.5"/></g>`);
    else if (d.kind === 'fard') out.push(`<g class="rc-dot rc-dot-fard" ${data}>${title}<circle ${at} r="7"/></g>`);
    else if (d.kind === 'forbidden') out.push(`<g class="rc-dot rc-dot-forbidden" ${data}>${title}<circle ${at} r="5.6"/></g>`);
    else out.push(`<g class="rc-dot rc-dot-vol" ${data}>${title}<circle ${at} r="5.2" stroke-width="2"/></g>`);
  }
  for (const l of labels.placed) {
    out.push(`<text class="rc-label rc-label-${l.next ? 'next' : l.kind}" data-label="${l.id}" x="${f1(l.x)}" y="${f1(l.y)}" text-anchor="${l.anchor}" dominant-baseline="central" font-size="${fontUnits.toFixed(1)}">${esc(l.label)}</text>`);
  }
  return out.join('');
}
