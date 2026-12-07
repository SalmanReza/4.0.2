/* v4.1.0 astrolabe: Sky display + design 2's four outer rings, corner readouts, planets, constellations, themed. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SI, LIVE_ARCS, siRingsMarkup, siPlateMarkup, siReteMarkup, siOverlayMarkup, siPlanetMarkup, siSunMarkup, siMoonMarkup, CONSTELLATIONS, CON_STARS, compassPoint, gaugePath } from '../src/sky-instrument.js';
import { PLANETS, planetEquatorial, altAzOf, nextCrossing } from '../src/planets.js';
import { astroPalette, contrast } from '../src/theme-contrast.js';
import { localSiderealDegrees } from '../src/astrolabe.js';
import { readText } from './helpers/read-text.js';

const app = readText('../src/app.js', import.meta.url);
const html = readText('../index.html', import.meta.url);
const THEMES = [...app.matchAll(/\['([^']+)', '(dark|light)', '(#[0-9a-f]{6})', '(#[0-9a-f]{6})', '(#[0-9a-f]{6})'\]/g)].map(m => [m[1], m[2], m[3], m[4], m[5]]);
const NOW = new Date('2026-12-06T19:30:00+06:00');

test('four outer rings in order outside the plate: ecliptic, 24-hour, compass, [changed in patch1 v4.1.0] 24-hour time ring', () => {
  assert.ok(SI.plate < SI.ecl0 && SI.ecl1 < SI.hour0 && SI.hourNum < SI.comp0 && SI.compNum < SI.live && SI.live < SI.rim);
  const rings = siRingsMarkup('en');
  for (let d = 0; d < 360; d += 10) assert.match(rings, new RegExp(`>${d}</text>`), `compass ${d}`);
  for (let h = 0; h < 24; h++) assert.match(rings, new RegExp(`>${String(h).padStart(2, '0')}</text>`), `hour ${h}`);
  assert.equal((siReteMarkup().match(/si-ecl-ring/g) || []).length, 1);
  assert.equal(Object.keys(LIVE_ARCS).length, 4);
  const all = rings + siPlateMarkup(23.81, 'en') + siReteMarkup() + siOverlayMarkup('en');
  assert.doesNotMatch(all, /\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b/, 'no month names');
});

test('corner readouts: Sun, Moon, Twilight, Moon age — round, inside the frame, clear of the rings', () => {
  const o = siOverlayMarkup('en');
  for (const k of ['sun', 'moon', 'twilight', 'age']) assert.match(o, new RegExp(`data-readout="${k}"`));
  for (const [x, y] of Object.values(SI.corner.at)) {
    assert.ok(x - SI.corner.r >= 0 && y - SI.corner.r >= 0 && x + SI.corner.r <= 400 && y + SI.corner.r <= 400);
    assert.ok(Math.hypot(x - 200, y - 200) - SI.corner.r > SI.rim + 2);
  }
  assert.match(siOverlayMarkup('bn'), /সূর্য[\s\S]*চাঁদ[\s\S]*গোধূলি[\s\S]*চাঁদের বয়স/);
  assert.match(gaugePath(30, -140, 140, 0.5, 36, 36), /^M.*A30 30 0 0 1/);
});

test('hover info on every part, in both languages', () => {
  const all = siRingsMarkup('bn') + siPlateMarkup(23.81, 'bn') + siReteMarkup() + siOverlayMarkup('bn') + siSunMarkup() + siMoonMarkup(6) + PLANETS.map(p => siPlanetMarkup(p, p)).join('');
  for (const kind of ['face', /* [changed in patch1 v4.1.0: the live arc ring became the 24-hour time ring] */ 'dayRing', 'compass', 'hours', 'ground', 'sky', 'altitude', 'azimuth', 'circle', 'twilightLine', 'meridian', 'horizon', 'cardinal', 'noon', 'midnight', 'ecliptic', 'constellation', 'star', 'eclipticRing', 'planet', 'readout', 'sun', 'moon']) {
    assert.match(all, new RegExp(`data-tip="${kind}"`), kind);
    assert.match(app, new RegExp(`case '${kind}'`), `tip text for ${kind}`);
  }
  assert.doesNotMatch(siRingsMarkup('bn').replace(/<[^>]+>/g, ''), /[0-9A-Za-z]/, 'Bangla rings use Bangla digits');
  assert.doesNotMatch(siPlateMarkup(23.81, 'bn').replace(/<[^>]+>/g, ''), /[A-Za-z0-9]/);
});

test('constellation lines join real stars; 11 figures', () => {
  assert.equal(Object.keys(CONSTELLATIONS).length, 11);
  for (const c of Object.values(CONSTELLATIONS)) for (const [a, b] of c.segs) assert.ok(CON_STARS[a] && CON_STARS[b], `${a}-${b}`);
});

test('planets: Venus, Mars, Jupiter, Saturn at their places (6 Dec 2026 19:30 Dhaka)', () => {
  const lst = localSiderealDegrees(NOW, 90.41);
  const at = Object.fromEntries(PLANETS.map(p => { const e = planetEquatorial(p, NOW); return [p, { ...e, ...altAzOf(e.ra, e.dec, lst, 23.81) }]; }));
  assert.ok(Math.abs(at.saturn.alt - 66.9) < 0.3 && Math.abs(at.saturn.az - 181) < 1 && Math.abs(at.saturn.dist - 8.98) < 0.02);
  assert.ok(at.venus.alt < 0 && at.mars.alt < 0 && at.jupiter.alt < 0);
  const set = nextCrossing(ms => { const d = new Date(ms); const e = planetEquatorial('saturn', d); return altAzOf(e.ra, e.dec, localSiderealDegrees(d, 90.41), 23.81).alt; }, NOW.getTime(), 30 * 3600000, -0.57, false);
  assert.equal(new Date(set).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour: '2-digit', minute: '2-digit' }), '01:31');
});

test('fully themed and always readable: text ≥ 4.5:1, marks ≥ 3:1 on every sky colour, all 20 themes', () => {
  assert.equal(THEMES.length, 20);
  for (const t of THEMES) {
    const p = astroPalette(t);
    const bgs = [p.skyNightZen, p.skyNightHor, p.skyDayZen, p.skyDayHor, p.ground, p.face, p.band];
    for (const k of ['text', 'muted', 'goldText', 'silverText', 'accentText']) for (const b of bgs) assert.ok(contrast(p[k], b) >= 4.5, `${t[0]} ${k}`);
    for (const k of ['grid', 'gridFine', 'horizon', 'twilight', 'con', 'star', 'sun', 'moon', 'venus', 'mars', 'jupiter', 'saturn']) for (const b of bgs.slice(0, 6)) assert.ok(contrast(p[k], b) >= 3, `${t[0]} ${k}`);
  }
  assert.match(app, /astroPalette\(theme\)/);
});

test('wired in: the same instrument keeps rotate, flip, star pointers and live sun and moon; planets and tips added', () => {
  for (const re of [/siRingsMarkup\(lang\(\)\)/, /siPlateMarkup\(state\.lat, lang\(\)\)/, /updateSkyInstrument\(now, sun, moon\)/, /function initSkyTips\(/, /function flipAstrolabe\(/, /function setAstroRotate\(/, /function placeStarLabels\(/]) assert.match(app, re);
  assert.match(html, /<g id="avPlanets"><\/g>/);
  assert.match(html, /id="astroRotateBtn"/); assert.match(html, /id="astroFlipBtn"/);
  assert.equal(compassPoint(257, 'en'), 'WSW');
  assert.equal(compassPoint(181, 'bn'), 'দ');
});
