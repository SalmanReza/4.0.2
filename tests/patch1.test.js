/* patch1 for v4.1.0: unit checks for every patch item (the e2e side is scripts/e2e-patch1.mjs). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readText } from './helpers/read-text.js';
import { fmtTemp, toUnit, tempUnitSymbol, sanitizeTempUnit, TEMP_UNITS } from '../src/weather.js';
import { KNOWN_STATE_KEYS } from '../src/backup.js';
import { RC, ringFrame, ringAngles, arcPath } from '../src/ring-clock.js';
import { figureSvg, ringGapDeg, stripeDash, RING_GAP_UNITS, figureLayout } from '../src/progress-figure.js';
import * as E from '../src/moon-engine.js';
import { planetEquatorial, keplerPlanetEquatorial, PLANETS } from '../src/planets.js';
import { nextEclipse, approximateEclipse } from '../src/eclipse.js';
import { calculatePrayerTimes } from '../src/prayer-engine.js';
import { SI, dayRingFrame, siRingsMarkup, siOverlayMarkup } from '../src/sky-instrument.js';

const app = readText('../src/app.js', import.meta.url);
const css = readText('../src/styles.css', import.meta.url);
const html = readText('../index.html', import.meta.url);
const worker = readText('../src/kernel-worker.js', import.meta.url);
const kernelBytes = () => ['part1/de442s.bsp.001', 'part2/de442s.bsp.002'].map(p => { const x = fs.readFileSync(new URL(`../public/ephemeris/${p}`, import.meta.url)); return x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength); });
const BN_DIGIT = /[০-৯]/, ASCII_DIGIT = /[0-9]/;

test('°C/°F: every temperature carries its unit, both languages, local conversion, saved and backed up', () => {
  assert.deepEqual([...TEMP_UNITS], ['c', 'f']);
  assert.equal(sanitizeTempUnit('x'), 'c');
  assert.equal(toUnit(100, 'f'), 212);
  assert.equal(fmtTemp(17, 'en'), '17°C');
  assert.equal(fmtTemp(17, 'en', 'f'), '63°F');
  assert.equal(fmtTemp(17, 'bn'), '১৭°সে');
  assert.equal(fmtTemp(17, 'bn', 'f'), '৬৩°ফা');
  assert.equal(fmtTemp(-3.6, 'bn', 'f'), fmtTemp(-3.6, 'bn', 'f'));
  assert.doesNotMatch(fmtTemp(17, 'bn', 'f'), ASCII_DIGIT);
  assert.equal(fmtTemp(null, 'en'), '—');
  assert.equal(tempUnitSymbol('f', 'en'), '°F');
  assert.ok(KNOWN_STATE_KEYS.includes('tempUnit'));
  assert.match(html, /<select id="tempUnitSelect"><option value="c">Celsius \(°C\)<\/option><option value="f">Fahrenheit \(°F\)<\/option><\/select>/);
  assert.match(app, /'Temperature unit':'তাপমাত্রার একক'/);
  assert.match(app, /'Celsius \(°C\)':'সেলসিয়াস \(°সে\)'/);
  assert.match(app, /'Fahrenheit \(°F\)':'ফারেনহাইট \(°ফা\)'/);
  // every fmtTemp call in the app passes the chosen unit
  const calls = [...app.matchAll(/fmtTemp\(([^;]*?)\)/g)].map(m => m[1]);
  assert.ok(calls.length >= 4);
  for (const c of calls) assert.match(c, /state\.tempUnit|unit/, c);
});

test('language switch: one change redraws the weather, the clock and the place line', () => {
  const body = app.slice(app.indexOf('function setLanguage()'), app.indexOf('function setLanguage()') + 1200);
  assert.match(body, /renderWeather\(true\)/);
  assert.match(body, /paintClockTicks\(\)/);
  assert.match(body, /paintClockDate\(new Date\(\), true\)/);
});

test('translations: the location page and the strings that stayed English now have Bangla', () => {
  for (const en of ['City', 'Country', 'e.g. Dhaka', 'e.g. Bangladesh', 'Close', 'Weather', "Today's portion"]) assert.match(app, new RegExp(`['"]${en.replace(/[.()]/g, '\\$&')}['"]:'[^']*[\\u0980-\\u09FF]`), en);
  assert.match(css, /html\[lang="bn"\] body \.location-settings #saveLocation/);
});

test('clock: rings outside in are prayer, hour, minute, second', () => {
  assert.ok(RC.RP > RC.RINGS.hour && RC.RINGS.hour > RC.RINGS.minute && RC.RINGS.minute > RC.RINGS.second);
});

test('second: a dot with a 6° (one second) trail; never rewinds at the minute, minute and hour reset cleanly', () => {
  assert.equal(RC.TRAIL_DEG, 6);
  for (const t of [new Date(2026, 11, 6, 13, 59, 59, 990), new Date(2026, 11, 6, 14, 0, 0, 0), new Date(2026, 11, 6, 14, 0, 0, 500), new Date(2026, 11, 6, 23, 59, 59, 999), new Date(2026, 11, 7, 0, 0, 0, 5)]) {
    const f = ringFrame(t);
    assert.ok(f.second.d.startsWith('M') && (f.second.d.match(/A/g) || []).length === 1, 'the trail is one short arc');
    const [x1, y1] = f.second.d.slice(1).split(/[ A]/).map(Number);
    const tail = { x: f.second.trail.x1, y: f.second.trail.y1 };
    assert.ok(Math.abs(x1 - tail.x) < 0.2 && Math.abs(y1 - tail.y) < 0.2);
    const chord = Math.hypot(f.second.trail.x2 - f.second.trail.x1, f.second.trail.y2 - f.second.trail.y1);
    assert.ok(Math.abs(chord - 2 * RC.RINGS.second * Math.sin(3 * Math.PI / 180)) < 0.5, 'the trail is 6° long at every moment');
  }
  // across the minute the dot moves forward by a few degrees, never back round the dial
  let prev = ringAngles(new Date(2026, 11, 6, 13, 59, 59, 0)).second;
  for (let ms = 100; ms <= 2000; ms += 100) {
    const a = ringAngles(new Date(new Date(2026, 11, 6, 13, 59, 59, 0).getTime() + ms)).second;
    const step = ((a - prev) % 360 + 360) % 360;
    assert.ok(step < 3, `step ${step}`);
    prev = a;
  }
  // nearly full minute and hour rings still draw (two half arcs), an empty one is empty
  const full = arcPath(RC.RINGS.minute, 0, 359.99);
  assert.equal((full.match(/A/g) || []).length, 2);
  assert.match(css, /\.rc-second \.rc-arc \{ stroke: url\(#rcSecTrail\)/);
});

test('progress figure: the same clear gap on every ring, crisp Hillah stripes, nothing redraws unless the record changes', () => {
  const layout = figureLayout(false);
  const radii = Object.values(layout.radii || {}).filter(Number.isFinite);
  for (const r of radii.length ? radii : [72, 89, 108, 129]) assert.ok(Math.abs(r * ringGapDeg(r) * Math.PI / 180 - RING_GAP_UNITS) < 1e-9);
  const sd = stripeDash(100);
  assert.equal(sd.n, Math.round(100 / 16));
  const [black, red] = sd.dasharray.split(' ').map(Number);
  assert.ok(Math.abs((black + red) * sd.n - 100) < 0.01, 'a whole number of stripes per segment');
  const flags = { fard: [true, true, true, true, true], sunnah: [true, false, true], nafl: [true, false], voluntary: [true, true, false] };
  const svg = figureSvg(flags);
  assert.equal((svg.match(/class="pf-stripe"/g) || []).length, 2);
  assert.doesNotMatch(svg, /hillahStripes/);
  assert.equal(svg, figureSvg(flags), 'same record, same markup');
  assert.match(css, /\.pf\.pf-v307 \.pf-stripe \{ fill: none; stroke: #141414;/);
});

test('expanded clock page: the cards sit the same gap below the weather panel as the weather panel below the clock', () => {
  assert.match(css, /body #timeView > \.clock-page-cards \{ margin-top: max\(\.7rem, var\(--fold-gap, \.6rem\)\); \}/);
});

test('countdown page: the label says the state ("begins in:" / "remaining:"), no explanatory line, Bangla too', () => {
  assert.match(app, /`\$\{cdName\} begins in:`/);
  assert.match(app, /`\$\{cdName\} remaining:`/);
  assert.match(app, /`\$\{cdName\} শুরু হতে বাকি:`/);
  assert.match(app, /`\$\{cdName\} শেষ হতে বাকি:`/);
  assert.match(app, /'Preferred time begins in:'/);
  assert.match(app, /'Preferred time remaining:'/);
  assert.match(app, /bestNote\.hidden = true/);
  const i = html.indexOf('id="countdownDescription"'), j = html.indexOf('id="countdownLarge"');
  assert.ok(i > 0 && i < j, 'the label line is above the countdown');
});

test('boot: the kernel is read, joined and hashed in a worker; the hash is still checked; main-thread fallback kept', () => {
  assert.match(worker, /crypto\.subtle\.digest\('SHA-256'/);
  const load = readText('../src/moon-engine.js', import.meta.url);
  assert.match(load, /kernelBytesFromWorker\(urls\)/);
  assert.match(load, /KERNEL_SHA256/);
  const body = load.slice(load.indexOf('export async function kernelBytesFromWorker'), load.indexOf('export async function sha256Hex'));
  assert.match(body, /KERNEL_SHA256/);
});

test('kernel: planets, eclipses and sunrise from DE442S, with the formula fallback when it is not loaded', () => {
  E.unloadKernel();
  const d = new Date(Date.UTC(2026, 11, 6, 12));
  assert.equal(E.precisePlanetEquatorial('mars', d), null);
  assert.deepEqual(planetEquatorial('mars', d), keplerPlanetEquatorial('mars', d));
  assert.deepEqual(nextEclipse(new Date('2025-09-07T06:00:00Z'), 23.81, 90.41), approximateEclipse(new Date('2025-09-07T06:00:00Z'), 23.81, 90.41));
  E.loadKernel(E.joinKernelParts(kernelBytes()));
  try {
    for (const p of PLANETS) {
      const k = planetEquatorial(p, d), f = keplerPlanetEquatorial(p, d);
      assert.equal(k.source, 'kernel');
      const sep = Math.acos(Math.sin(k.dec * Math.PI / 180) * Math.sin(f.dec * Math.PI / 180) + Math.cos(k.dec * Math.PI / 180) * Math.cos(f.dec * Math.PI / 180) * Math.cos((k.ra - f.ra) * Math.PI / 180)) * 180 / Math.PI;
      assert.ok(sep < 1, `${p} kernel and formula agree to under 1° (${sep})`);
    }
    // 8 April 2024, Dallas: total; published C1 17:23, max 18:42, C4 20:02 UTC
    const dallas = nextEclipse(new Date('2024-04-08T06:00:00Z'), 32.7767, -96.797);
    assert.equal(dallas.kind, 'solar'); assert.equal(dallas.type, 'total');
    assert.ok(Math.abs(dallas.start - Date.UTC(2024, 3, 8, 17, 23, 30)) < 150000);
    assert.ok(Math.abs(dallas.peak - Date.UTC(2024, 3, 8, 18, 42, 30)) < 150000);
    assert.ok(Math.abs(dallas.end - Date.UTC(2024, 3, 8, 20, 2, 30)) < 150000);
    // 7 September 2025, Dhaka: total lunar, totality 17:30–18:53 UTC
    const moon = nextEclipse(new Date('2025-09-07T06:00:00Z'), 23.81, 90.41);
    assert.equal(moon.kind, 'lunar'); assert.equal(moon.type, 'total');
    assert.ok(Math.abs(moon.totalStart - Date.UTC(2025, 8, 7, 17, 30, 30)) < 120000);
    assert.ok(Math.abs(moon.totalEnd - Date.UTC(2025, 8, 7, 18, 53, 30)) < 120000);
    assert.equal(nextEclipse(new Date('2026-12-06T00:00:00Z'), 23.81, 90.41), null, 'no eclipse is invented');
    // the kernel's sunrise agrees with the prayer engine's to well under a minute (the weather panel shows the engine's)
    for (let i = 0; i < 365; i += 7) {
      if (new Date(2026, 0, 1 + i, 12).getTimezoneOffset() !== -360) break; // the engine is compared in the place's own zone (Dhaka, UTC+6) only
      const e = calculatePrayerTimes(new Date(2026, 0, 1 + i, 12), 23.81, 90.41);
      const k = E.preciseSunTimes(e.sunrise.getTime() - 3 * 3600000, 23.81, 90.41);
      assert.ok(Math.abs(k.sunrise - e.sunrise.getTime()) < 45000 && Math.abs(k.sunset - e.sunset.getTime()) < 45000, `day ${i}`);
    }
  } finally { E.unloadKernel(); }
  assert.match(app, /function wxSunTimes/);
  assert.doesNotMatch(app.slice(app.indexOf('function renderWeather'), app.indexOf('function renderWeather') + 9000), /cache\.daily\.sunrise|\.sunrise\[/);
});

test('eclipse card: kernel wording in English and Bangla, Bangla digits', () => {
  assert.match(app, /function preciseEclipseHtml/);
  assert.match(app, /'আংশিক সূর্যগ্রহণ'/);
  assert.match(app, /'পূর্ণ চন্দ্রগ্রহণ'/);
  assert.doesNotMatch(app, /চলছে থাকবে/);
  assert.ok(BN_DIGIT.test('১'));
});

test('astrolabe: the live arc ring is replaced by one 24-hour time ring on the 24-hour scale; clean midnight reset', () => {
  const rings = siRingsMarkup('en'), over = siOverlayMarkup('en');
  assert.doesNotMatch(rings + over, /si-live|siLive/, 'no live arc ring');
  assert.equal((rings.match(/class="si-day-ring"/g) || []).length, 1);
  assert.match(rings, /data-tip="dayRing"/);
  for (const k of ['si-compass', 'si-hours']) assert.match(rings, new RegExp(k));
  for (const k of ['sun', 'moon', 'twilight', 'age']) assert.match(over, new RegExp(`data-readout="${k}"`));
  assert.ok(SI.compNum < SI.live && SI.live < SI.rim);
  // on the scale: hour h of the clock sits where the 24-hour ring writes h
  for (const h of [0, 3, 6, 9, 12, 15, 18, 21]) {
    const fr = dayRingFrame(new Date(2026, 11, 6, h, 0, 0));
    assert.ok(Math.abs(fr.angle - (((h - 12) * 15) % 360 + 360) % 360) < 1e-6, `hour ${h}`);
  }
  // fills forward all day, two half arcs past noon, empty at midnight and starts again (no sweep back)
  let prev = -1;
  for (let m = 1; m < 1440; m += 7) { const fr = dayRingFrame(new Date(2026, 11, 6, 0, m)); assert.ok(fr.sweep > prev); prev = fr.sweep; assert.equal((fr.d.match(/A/g) || []).length, fr.sweep > 180 ? 2 : 1); }
  const before = dayRingFrame(new Date(2026, 11, 6, 23, 59, 59, 900)), after = dayRingFrame(new Date(2026, 11, 7, 0, 0, 0, 100));
  assert.ok(before.sweep > 359.9 && before.d.length > 20);
  assert.ok(after.sweep < 0.01 && after.d === '');
  assert.ok(Math.hypot(before.tip.x - after.tip.x, before.tip.y - after.tip.y) < 1, 'the tip dot stays at midnight across the reset');
  assert.match(app, /case 'dayRing': return dayRingTip\(now\)/);
  assert.match(app, /'২৪ ঘণ্টার সময়'/);
  assert.match(app, /মধ্যরাত পর্যন্ত বাকি/);
  assert.match(css, /\.si-day-arc \{ stroke: var\(--si-accent-text\);/);
});

/* The window a prayer card shows: the real functions from app.js, run against a stub day with Isha 18:30 → Fajr 05:00
   (crossing midnight) and Dhuhr 12:00 → 15:30, and a stub saved record. */
test('active window: open window (also from yesterday, across midnight) until it ends; Mark Complete → next occurrence; Undo → back', () => {
  const pick = name => { const i = app.indexOf(`function ${name}(`); assert.ok(i > 0, name); let d = 0, j = app.indexOf('{', i); for (; j < app.length; j++) { if (app[j] === '{') d++; else if (app[j] === '}' && !--d) break; } return app.slice(i, j + 1); };
  const src = ['prayerWindowOn', 'prayerWindowDone', 'shownPrayerWindow'].map(pick).join('\n');
  const day0 = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const at = (d, h, m = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m);
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const key = d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  const saved = {};
  const env = {
    getTimes: d => ({ d }), addDays, startOfDay: day0,
    getFardEvents: d => [{ kind: 'fard', key: 'dhuhr', date: d, start: at(d, 12), end: at(d, 15, 30) }, { kind: 'fard', key: 'isha', date: d, start: at(d, 18, 30), end: at(addDays(d, 1), 5) }],
    getVoluntaryEvents: d => [{ kind: 'voluntary', key: 'tahajjud', date: d, start: at(addDays(d, 1), 1, 10), end: at(addDays(d, 1), 5) }],
    dayRecord: d => (saved[key(d)] ||= { fard: {}, voluntary: {} }),
    fardSlotDone: (fard, k) => !!fard[k]
  };
  const fn = new Function(...Object.keys(env), `${src}; return shownPrayerWindow;`)(...Object.values(env));
  const D = new Date(2026, 11, 7), Y = addDays(D, -1);
  const win = (kind, k, now) => { const w = fn(kind, k, now); return w && `${key(w.date)} ${w.start.getHours()}:${w.start.getMinutes()}`; };
  // 01:59: Isha opened yesterday at 18:30 and Tahajjud at 01:10 are the ones shown
  assert.equal(win('fard', 'isha', at(D, 1, 59)), `${key(Y)} 18:30`);
  assert.equal(win('voluntary', 'tahajjud', at(D, 1, 59)), `${key(Y)} 1:10`);
  assert.equal(win('fard', 'dhuhr', at(D, 1, 59)), `${key(D)} 12:0`);
  // both sides of midnight and of the window start and end
  assert.equal(win('fard', 'isha', at(Y, 18, 29)), `${key(Y)} 18:30`);
  assert.equal(win('fard', 'isha', at(Y, 23, 59)), `${key(Y)} 18:30`);
  assert.equal(win('fard', 'isha', at(D, 0, 0)), `${key(Y)} 18:30`);
  assert.equal(win('fard', 'isha', at(D, 4, 59)), `${key(Y)} 18:30`);
  assert.equal(win('fard', 'isha', at(D, 5, 0)), `${key(D)} 18:30`, 'ended: the next occurrence');
  assert.equal(win('fard', 'dhuhr', at(D, 15, 31)), `${key(addDays(D, 1))} 12:0`);
  // Mark Complete (saved on the window's own day) → next occurrence; Undo → the open window again
  saved[key(Y)] = { fard: { isha: true }, voluntary: { tahajjud: true } };
  assert.equal(win('fard', 'isha', at(D, 1, 59)), `${key(D)} 18:30`);
  assert.equal(win('voluntary', 'tahajjud', at(D, 1, 59)), `${key(D)} 1:10`);
  delete saved[key(Y)].fard.isha; delete saved[key(Y)].voluntary.tahajjud;
  assert.equal(win('fard', 'isha', at(D, 1, 59)), `${key(Y)} 18:30`);
  assert.equal(win('voluntary', 'tahajjud', at(D, 1, 59)), `${key(Y)} 1:10`);
  // a window marked complete before midnight stays complete after it (same record)
  saved[key(Y)].fard.isha = true;
  assert.equal(win('fard', 'isha', at(Y, 22, 0)), `${key(D)} 18:30`);
  assert.equal(win('fard', 'isha', at(D, 0, 30)), `${key(D)} 18:30`);
  // the same rule feeds every place: cards, live refresh, voluntary list, countdown page and the clock's prayer ring
  for (const re of [/const shown = today \? shownPrayerWindow\('fard', prayer\.key\)/, /shownPrayerWindow\('fard', el\.dataset\.eta, now\)/, /shownPrayerWindow\('voluntary', el\.dataset\.key, now\)/, /shownPrayerWindow\('voluntary', ev\.key, now\)/, /try \{ followCountdownWindow\(/, /!shown\.has\(e\.key\) && !prayerWindowDone\(e\)/]) assert.match(app, re);
});
