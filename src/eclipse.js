/* Eclipse watch. [patch1 v4.1.0] With the bundled JPL DE442S kernel loaded, eclipses are computed for the saved
   location: a solar eclipse from the Sun's and Moon's apparent discs seen from the place (contacts, greatest eclipse,
   magnitude and the share of the Sun covered, only while the Sun is up); a lunar eclipse from the Moon's distance to the
   Earth's shadow (penumbral, partial or total, with the umbral magnitude; the same moments everywhere, shown when the
   Moon is up at the place). Until the kernel is loaded the old approximate watch below is used and says so: it only
   notices when the Moon is near a node at new or full moon, and the Sun or Moon is above the local horizon. */

import { moonPhase, moonPosition, sunPosition, julianDay } from './sky.js';
import { eclipseGeometry, ephemerisReady } from './moon-engine.js';

const RAD = Math.PI / 180;
const norm = deg => ((deg % 360) + 360) % 360;

export function moonEclipticLatitude(date) {
  const d = julianDay(date) - 2451545.0;
  const F = norm(93.272 + 13.229350 * d);
  return 5.128 * Math.sin(F * RAD);
}

function solarCandidate(date, latitude, longitude) {
  const phase = moonPhase(date);
  const elongation = phase.elongation;
  const nearNew = elongation <= 14 || elongation >= 346;
  if (!nearNew || Math.abs(moonEclipticLatitude(date)) > 1.55) return false;
  return sunPosition(date, latitude, longitude).altitude > 0;
}

function lunarCandidate(date, latitude, longitude) {
  const elongation = moonPhase(date).elongation;
  if (Math.abs(elongation - 180) > 14 || Math.abs(moonEclipticLatitude(date)) > 1.55) return false;
  return moonPosition(date, latitude, longitude).altitude > 0;
}

/** The first approximate local eclipse contact inside the next `hours`, or null. */
export function nextEclipse(from, latitude, longitude, hours = 24) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (ephemerisReady()) { // [patch1 v4.1.0] the kernel answers; the approximation is only the fallback
    const precise = preciseEclipse(from, latitude, longitude, hours);
    if (precise !== undefined) return precise;
  }
  return approximateEclipse(from, latitude, longitude, hours);
}
export function approximateEclipse(from, latitude, longitude, hours = 24) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  const start = from.getTime();
  const end = start + hours * 3600000;
  for (let t = start; t <= end; t += 10 * 60000) {
    const date = new Date(t);
    if (solarCandidate(date, latitude, longitude)) {
      return { kind: 'solar', at: date, approximate: true };
    }
    if (lunarCandidate(date, latitude, longitude)) {
      return { kind: 'lunar', at: date, approximate: true };
    }
  }
  return null;
}

/* ---------- [patch1 v4.1.0] eclipses from the kernel ---------- */
const STEP = 5 * 60000;
/** Area of the Sun's disc covered by the Moon's (0..1), discs of radius rs and rm at centre distance d. */
export function obscuration(rs, rm, d) {
  if (d >= rs + rm) return 0;
  if (d <= Math.abs(rm - rs)) return rm >= rs ? 1 : (rm * rm) / (rs * rs);
  const a = rs * rs * Math.acos((d * d + rs * rs - rm * rm) / (2 * d * rs));
  const b = rm * rm * Math.acos((d * d + rm * rm - rs * rs) / (2 * d * rm));
  const c = 0.5 * Math.sqrt((-d + rs + rm) * (d + rs - rm) * (d - rs + rm) * (d + rs + rm));
  return Math.max(0, Math.min(1, (a + b - c) / (Math.PI * rs * rs)));
}
const SUN_UP = -0.8333; // the Sun's upper limb on the horizon (the prayer engine's sunrise and sunset)
/* Root of f between t0 (f<0 side unknown) and t1 by bisection to about a second. */
function refine(f, t0, t1) {
  let lo = t0, hi = t1, flo = f(lo);
  for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2, fm = f(m); if ((fm < 0) === (flo < 0)) { lo = m; flo = fm; } else hi = m; }
  return Math.round((lo + hi) / 2);
}
function goldenMin(f, a, b) {
  const g = (Math.sqrt(5) - 1) / 2;
  let c = b - g * (b - a), d = a + g * (b - a), fc = f(c), fd = f(d);
  for (let i = 0; i < 40; i++) { if (fc < fd) { b = d; d = c; fd = fc; c = b - g * (b - a); fc = f(c); } else { a = c; c = d; fc = fd; d = a + g * (b - a); fd = f(d); } }
  return Math.round((a + b) / 2);
}
/* Intervals in [from, to] where f < 0, contacts refined; an interval already under way at `from` is followed backwards. */
function negativeSpans(f, from, to, back) {
  const spans = [];
  let t = from - back, prev = f(t), start = prev < 0 ? null : undefined;
  if (prev < 0) { // under way at the earliest sample: walk further back to its start
    let s = t; while (f(s) < 0 && from - s < 12 * 3600000) s -= STEP;
    start = refine(f, s, s + STEP);
  }
  for (t += STEP; t <= to + STEP * 80; t += STEP) {
    const v = f(t);
    if (prev >= 0 && v < 0) start = refine(f, t - STEP, t);
    if (prev < 0 && v >= 0) { spans.push([start, refine(f, t - STEP, t)]); start = undefined; if (t > to) break; }
    if (t > to && start === undefined) break;
    prev = v;
  }
  return spans;
}
const memo = new Map();
/**
 * The eclipse that is under way or begins inside the next `hours` at the place, from the kernel; null when there is none;
 * undefined when the kernel cannot answer. Solar: { kind:'solar', type:'partial'|'annular'|'total', start, peak, end,
 * magnitude, obscuration, sunriseCut, sunsetCut } — the times are the part seen from the place while the Sun is up.
 * Lunar: { kind:'lunar', type:'penumbral'|'partial'|'total', start, peak, end, umbralStart, umbralEnd, totalStart,
 * totalEnd, magnitude (umbral), penumbralMagnitude, visibleFrom, visibleTo }.
 */
export function preciseEclipse(from, lat, lon, hours = 24) {
  const now = from.getTime();
  const key = `${Math.floor(now / 600000)}|${lat}|${lon}|${hours}`;
  if (memo.has(key)) return memo.get(key);
  if (memo.size > 8) memo.clear();
  let out;
  try { out = searchEclipse(now, lat, lon, hours); } catch { out = undefined; }
  memo.set(key, out);
  return out;
}
function searchEclipse(now, lat, lon, hours) {
  const to = now + hours * 3600000;
  const G = ms => eclipseGeometry(new Date(ms), lat, lon);
  const g0 = G(now);
  if (!g0) return undefined;
  // quick test: eclipses happen only within about a day of new or full moon
  const g1 = G(to);
  if (!g1) return undefined;
  const nearNew = Math.min(g0.solarSep, g1.solarSep) < 25;
  const nearFull = Math.min(g0.shadowSep, g1.shadowSep) < 25;
  const found = [];
  if (nearNew) {
    const contact = ms => { const g = G(ms); return g.solarSep - (g.sunR + g.moonR); };
    for (const [a, b] of negativeSpans(contact, now, to, 4 * 3600000)) {
      // the part with the Sun above the local horizon
      const up = ms => -(G(ms).sunAlt - SUN_UP);
      const startUp = G(a).sunAlt > SUN_UP, endUp = G(b).sunAlt > SUN_UP;
      let s = a, e = b;
      if (!startUp || !endUp) {
        // sample the span for the Sun being up
        const ups = [];
        for (let t = a; t <= b; t += 60000) if (G(t).sunAlt > SUN_UP) ups.push(t);
        if (!ups.length) continue; // not seen from this place
        s = startUp ? a : refine(up, ups[0] - 60000, ups[0]);
        e = endUp ? b : refine(up, ups[ups.length - 1], ups[ups.length - 1] + 60000);
      }
      if (e < now || s > to) continue;
      const peakGlobal = goldenMin(ms => G(ms).solarSep, a, b);
      const peak = Math.min(e, Math.max(s, peakGlobal));
      const gp = G(peak);
      const magnitude = (gp.sunR + gp.moonR - gp.solarSep) / (2 * gp.sunR);
      const type = gp.solarSep <= Math.abs(gp.moonR - gp.sunR) ? (gp.moonR >= gp.sunR ? 'total' : 'annular') : 'partial';
      found.push({ kind: 'solar', type, start: new Date(s), peak: new Date(peak), end: new Date(e), at: new Date(Math.max(s, now)), magnitude, obscuration: obscuration(gp.sunR, gp.moonR, gp.solarSep), sunriseCut: !startUp, sunsetCut: !endUp, approximate: false });
    }
  }
  if (nearFull) {
    const pen = ms => { const g = G(ms); return g.shadowSep - (g.penumbra + g.moonRg); };
    for (const [a, b] of negativeSpans(pen, now, to, 6 * 3600000)) {
      const peak = goldenMin(ms => G(ms).shadowSep, a, b);
      const gp = G(peak);
      const magnitude = (gp.umbra + gp.moonRg - gp.shadowSep) / (2 * gp.moonRg);
      const penumbralMagnitude = (gp.penumbra + gp.moonRg - gp.shadowSep) / (2 * gp.moonRg);
      const umb = ms => { const g = G(ms); return g.shadowSep - (g.umbra + g.moonRg); };
      const tot = ms => { const g = G(ms); return g.shadowSep - (g.umbra - g.moonRg); };
      const type = magnitude >= 1 ? 'total' : magnitude > 0 ? 'partial' : 'penumbral';
      const umbralStart = magnitude > 0 ? refine(umb, a, peak) : null, umbralEnd = magnitude > 0 ? refine(umb, peak, b) : null;
      const totalStart = magnitude >= 1 ? refine(tot, umbralStart, peak) : null, totalEnd = magnitude >= 1 ? refine(tot, peak, umbralEnd) : null;
      // seen from the place while the Moon is up
      const ups = [];
      for (let t = a; t <= b; t += 120000) if (G(t).moonAlt > -0.8333) ups.push(t);
      if (!ups.length) continue;
      const visibleFrom = ups[0], visibleTo = ups[ups.length - 1];
      if (visibleTo < now || visibleFrom > to) continue;
      found.push({ kind: 'lunar', type, start: new Date(a), peak: new Date(peak), end: new Date(b), at: new Date(Math.max(visibleFrom, now)),
        umbralStart: umbralStart && new Date(umbralStart), umbralEnd: umbralEnd && new Date(umbralEnd), totalStart: totalStart && new Date(totalStart), totalEnd: totalEnd && new Date(totalEnd),
        magnitude, penumbralMagnitude, visibleFrom: new Date(visibleFrom), visibleTo: new Date(visibleTo), approximate: false });
    }
  }
  found.sort((x, y) => x.start - y.start);
  return found[0] || null;
}
