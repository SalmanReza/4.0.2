// patch1 for v4.1.0: browser checks for every patch item, each in English and Bangla (and a live language switch).
// Weather comes from the saved Open-Meteo response in tests/fixtures (no network).
//   PRAYER_E2E_URL=http://127.0.0.1:1490/ node scripts/e2e-patch1.mjs
import { launch, open as openRaw, sleep, latin } from './lib.mjs';
import fs from 'node:fs';

process.env.TZ = 'Asia/Dhaka';
const FIXTURE = fs.readFileSync(new URL('../tests/fixtures/open-meteo-dhaka-2026-12-06.json', import.meta.url), 'utf8');
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const run = id => !ONLY.length || ONLY.includes(id);
const b = await launch();
let pass = 0, fail = 0;
const ok = (id, name, cond, info = '') => { (cond ? pass++ : fail++); console.log(`${cond ? 'PASS' : 'FAIL'} [${id}] ${name}${info && !cond ? '  — ' + String(info).replace(/\s+/g, ' ').slice(0, 500) : ''}`); };
const noErrors = (p, id, tag) => ok(id, `${tag}: no page errors`, p.errs.length === 0, p.errs.slice(0, 3).join(' | '));
const wx = async p => {
  await p.setRequestInterception(true);
  p.wxRequests = 0;
  p.on('request', r => { if (!r.url().startsWith('https://api.open-meteo.com/')) return r.continue(); p.wxRequests++; r.respond({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: FIXTURE }); });
  await p.evaluateOnNewDocument(() => { if (!sessionStorage.getItem('wxinit')) { sessionStorage.setItem('wxinit', '1'); localStorage.removeItem('prayer-times-weather'); } });
};
const open = (o = {}) => openRaw(b, { setup: wx, at: '2026-12-06T19:30:10+06:00', ...o, data: { theme: 'Obsidian', ...(o.data || {}) } });
const setSelect = (p, id, v) => p.evaluate((id, v) => { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, id, v);
const openClockPage = async p => { await p.click('#analogClockButton'); await sleep(900); };
const BN = /[\u0980-\u09FF]/, ASCII_D = /[0-9]/;
const temps = p => p.evaluate(() => { const t = []; for (const root of document.querySelectorAll('#weatherPane')) { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); while (w.nextNode()) { const v = w.currentNode.nodeValue; if (v.includes('°')) t.push(v.trim()); } } return t; });

/* T. °C / °F */
if (run('T')) for (const lang of ['en', 'bn']) {
  const p = await open({ lang });
  await sleep(600);
  const u = lang === 'bn' ? ['°সে', '°ফা'] : ['°C', '°F'];
  let t = await temps(p);
  ok('T', `${lang}: card temperatures carry ${u[0]} (default)`, t.length > 0 && t.every(x => x.includes(u[0])), JSON.stringify(t));
  const req = p.wxRequests;
  await setSelect(p, 'tempUnitSelect', 'f'); await sleep(300);
  t = await temps(p);
  ok('T', `${lang}: switching to Fahrenheit converts locally with ${u[1]} and no new request`, t.length > 0 && t.every(x => x.includes(u[1])) && p.wxRequests === req, JSON.stringify(t));
  if (lang === 'bn') ok('T', 'bn: temperatures use Bangla digits only', t.every(x => !ASCII_D.test(x)), JSON.stringify(t));
  await openClockPage(p);
  t = await temps(p);
  ok('T', `${lang}: expanded view (now, feels like, high/low, 24 h, 7 days) all in ${u[1]}`, t.length >= 20 && t.every(x => x.includes(u[1])), `${t.length} ${JSON.stringify(t.slice(0, 8))}`);
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('prayer-times-data')).tempUnit);
  ok('T', `${lang}: the choice is saved`, saved === 'f', saved);
  await p.reload({ waitUntil: 'networkidle0' }); await sleep(1200);
  t = await temps(p);
  ok('T', `${lang}: still Fahrenheit after a restart`, t.length > 0 && t.every(x => x.includes(u[1])), JSON.stringify(t.slice(0, 4)));
  noErrors(p, 'T', lang);
  await p.close();
}

/* L. live language switch: weather (card and expanded), clock, date, place line redraw at once; Bangla digits */
if (run('L')) for (const [from, to] of [['en', 'bn'], ['bn', 'en']]) {
  const p = await open({ lang: from });
  await sleep(800);
  for (const where of ['main', 'expanded']) {
    if (where === 'expanded') { await setSelect(p, 'languageSelect', from); await sleep(200); await openClockPage(p); }
    await setSelect(p, 'languageSelect', to); await sleep(250);
    const s = await p.evaluate(() => ({
      wx: document.getElementById('weatherPane')?.innerText || '',
      clock: [...document.querySelectorAll('#analogSvg text')].map(t => t.textContent).join(' '),
      labels: [...document.querySelectorAll('#clockPrayerRing .rc-label')].map(t => t.textContent).join(' '),
      live: document.getElementById('liveClock')?.textContent || '',
      lang: document.documentElement.lang
    }));
    const wxWords = s.wx.replace(/[°\d.:%–\-·\s]|km\/h|mm|AM|PM/g, '');
    if (to === 'bn') {
      ok('L', `${from}→bn ${where}: weather text is Bangla at once`, BN.test(s.wx) && !/[A-Za-z]{3,}/.test(s.wx.replace(/Dhaka|BD|Pallabi|Savar|[A-Z][a-z]+, [A-Z]{2}/g, '')) && !ASCII_D.test(s.wx), s.wx.slice(0, 300));
      ok('L', `${from}→bn ${where}: clock time, seconds, date and prayer labels are Bangla with Bangla digits`, BN.test(s.labels) && !/[A-Za-z]{3,}/.test(s.labels) && !ASCII_D.test(s.clock) && BN.test(s.clock), `${s.labels} | ${s.clock}`);
    } else {
      ok('L', `${from}→en ${where}: weather text is English at once`, !BN.test(s.wx) && /[A-Za-z]{3,}/.test(wxWords), s.wx.slice(0, 300));
      ok('L', `${from}→en ${where}: clock and prayer labels are English with Latin digits`, !BN.test(s.labels + s.clock) && ASCII_D.test(s.clock), `${s.labels} | ${s.clock}`);
    }
  }
  noErrors(p, 'L', `${from}→${to}`);
  await p.close();
}

/* B. Bangla wording: the location page and the location buttons */
if (run('B')) {
  const p = await open({ lang: 'bn' });
  await p.evaluate(() => { const s = document.querySelector('[data-view="settings"], #settingsButton, #openSettings'); if (s) s.click(); });
  await sleep(700);
  const left = await latin(p);
  const KEYS = ['Use a Google Maps share link', 'City', 'Country', 'gazetteer', 'e.g. Dhaka', 'e.g. Bangladesh', 'Temperature unit', 'Celsius', 'Fahrenheit'];
  const bad = left.filter(t => KEYS.some(k => t === k || t.includes(k) && k.length > 8));
  ok('B', 'bn: no English left on the location page strings that were reported', bad.length === 0, JSON.stringify(bad));
  const fs = await p.evaluate(() => ['saveLocation', 'parseMapLink'].map(id => { const e = document.getElementById(id); return e ? parseFloat(getComputedStyle(e).fontSize) : 0; }));
  ok('B', 'bn: Save location / Use link text is readable (≥ 11.5 px)', fs.every(v => v >= 11.5), JSON.stringify(fs));
  noErrors(p, 'B', 'bn');
  await p.close();
}

/* C. clock: rings outside in prayer, hour, minute, second; the second is a dot with a 6° trail; no rewind at the minute */
if (run('C')) for (const lang of ['en', 'bn']) {
  // the page clock is shifted so that the sampling below straddles 14:00:00 whatever the load time
  let p = await open({ lang, at: '2026-12-06T13:59:58+06:00' });
  const lag = await p.evaluate(() => Date.now() - new Date(2026, 11, 6, 13, 59, 58).getTime());
  await p.close();
  p = await open({ lang, at: new Date(new Date('2026-12-06T13:59:58+06:00').getTime() - lag - 500).toISOString() });
  const startClock = await p.evaluate(() => new Date().toTimeString().slice(0, 8));
  const radius = d => { const m = d.match(/A([\d.]+) /); return m ? Number(m[1]) : null; };
  const rd = await p.evaluate(() => ['hour', 'minute', 'second'].map(k => document.querySelector(`#analogSvg .rc-${k} .rc-arc`)?.getAttribute('d') || ''));
  const [rh, rm, rs] = rd.map(radius);
  const rp = await p.evaluate(() => { const t = document.querySelector('#analogSvg .rc-prayer-track'); return t ? Number(t.getAttribute('r')) : null; });
  ok('C', `${lang}: order outside in is prayer ${rp}, hour ${rh}, minute ${rm}, second ${rs}`, rp > rh && rh > rm && rm > rs, JSON.stringify(rd.map(x => x.slice(0, 40))));
  const samples = [];
  const t0 = Date.now();
  while (Date.now() - t0 < 4200) { samples.push(await p.evaluate(() => { const s = document.querySelector('#analogSvg .rc-second'); const d = s.querySelector('.rc-arc').getAttribute('d'); const tip = s.querySelector('.rc-tip').getAttribute('transform') || ''; return { d, tip, m: document.querySelector('#analogSvg .rc-minute .rc-arc').getAttribute('d') }; })); await sleep(90); }
  const ang = d => { const m = d.match(/A[\d.]+ [\d.]+ 0 0 1 ([\d.-]+) ([\d.-]+)\s*$/); if (!m) return null; const x = Number(m[1]) - 500, y = Number(m[2]) - 500; return ((Math.atan2(x, -y) * 180 / Math.PI) + 360) % 360; };
  const angs = samples.map(s => ang(s.d)).filter(a => a != null);
  let worst = 0; for (let i = 1; i < angs.length; i++) { const st = ((angs[i] - angs[i - 1]) % 360 + 360) % 360; worst = Math.max(worst, st > 180 ? 360 - st : 0, st); }
  const oneArc = samples.every(s => (s.d.match(/A/g) || []).length === 1);
  const endClock = await p.evaluate(() => new Date().toTimeString().slice(0, 8));
  ok('C', `${lang}: sampling ran ${startClock}–${endClock}, across 14:00:00`, startClock < '14:00:00' && endClock >= '14:00:00', `${startClock} ${endClock}`);
  ok('C', `${lang}: across 14:00:00 the second dot only moves forward a little each frame (worst step ${worst.toFixed(1)}°), its trail is one short arc`, angs.length > 20 && worst < 8 && oneArc, JSON.stringify(angs.slice(0, 50).map(a => a.toFixed(0))));
  const mins = samples.map(s => (s.m ? ang(s.m) ?? 0 : 0));
  let drops = 0, bad = false; for (let i = 1; i < mins.length; i++) { if (mins[i] < mins[i - 1] - 0.01) { drops++; if (mins[i] > 2 || mins[i - 1] < 358) bad = true; } }
  const noTransition = await p.evaluate(() => ['minute', 'hour', 'second'].every(k => { const e = document.querySelector(`#analogSvg .rc-${k} .rc-arc`); const t = getComputedStyle(e).transitionDuration; return !t || t.split(',').every(x => parseFloat(x) === 0); }));
  ok('C', `${lang}: the minute ring empties in one step at 14:00 (no reverse sweep, no transition on the arcs)`, drops === 1 && !bad && noTransition, JSON.stringify({ drops, bad, noTransition, mins: mins.map(a => a.toFixed(1)).filter((v, i, a) => v !== a[i - 1]) }));
  noErrors(p, 'C', lang);
  await p.close();
}

/* P. Today's progress figure: no redraws, even gaps, crisp stripes; every theme EN/BN */
if (run('P')) {
  const HIST = { '2026-12-06': { fard: { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true }, sunnah: { fajr_before: true, dhuhr_before: true }, nafl: { isha_nafl: true }, voluntary: { duha: true } } };
  for (const lang of ['en', 'bn']) for (const theme of ['Obsidian', 'Porcelain', 'Pearl Mint', 'Deep Plum']) {
    const p = await open({ lang, at: '2026-12-06T21:30:00+06:00', data: { theme, history: HIST } });
    const r = await p.evaluate(async () => {
      let k = 0; const fig = document.getElementById('progressFigure');
      const mo = new MutationObserver(m => { k += m.length; }); mo.observe(fig, { subtree: true, childList: true, attributes: true, characterData: true });
      await new Promise(res => setTimeout(res, 3000)); mo.disconnect();
      const segs = [...fig.querySelectorAll('.pf-ring')].map(g => ({ layer: g.dataset.layer, n: g.querySelectorAll('.pf-seg, .pf-track').length }));
      return { k, stripes: fig.querySelectorAll('.pf-stripe').length, pattern: !!fig.querySelector('[stroke="url(#hillahStripes)"]'), segs };
    });
    ok('P', `${lang} ${theme}: the figure does not redraw while nothing changes (mutations ${r.k}); Hillah stripes are crisp dashes`, r.k === 0 && r.stripes > 0 && !r.pattern, JSON.stringify(r));
    noErrors(p, 'P', `${lang} ${theme}`);
    await p.close();
  }
}

/* G. expanded clock page: cards below the weather panel get the clock→weather gap at every width */
if (run('G')) for (const lang of ['en', 'bn']) for (const w of [1920, 1440, 1100, 900, 760, 700, 560, 420]) {
  const p = await open({ lang, w, h: 900 });
  await openClockPage(p);
  const g = await p.evaluate(() => { const r = id => document.getElementById(id).getBoundingClientRect(); const h = r('clockHero'), x = r('clockWeatherSlot'), c = r('timeCards'); return { a: x.top - h.bottom, b: c.top - x.bottom }; });
  ok('G', `${lang} ${w}px: weather→cards gap ${g.b.toFixed(1)} equals clock→weather gap ${g.a.toFixed(1)}`, Math.abs(g.a - g.b) < 0.75 && g.a > 4, JSON.stringify(g));
  await p.close();
}

/* S. expanded weather sunrise/sunset are the app's own (same as the clock page timing list), even with no weather cache */
if (run('S')) for (const lang of ['en', 'bn']) for (const offline of [false, true]) {
  const p = await openRaw(b, { lang, at: '2026-12-06T10:30:10+06:00', data: { theme: 'Obsidian' }, setup: async q => { await q.setRequestInterception(true); q.on('request', r => { if (!r.url().startsWith('https://api.open-meteo.com/')) return r.continue(); if (offline) r.abort('internetdisconnected'); else r.respond({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: FIXTURE }); }); await q.evaluateOnNewDocument(() => { if (!sessionStorage.getItem('wxinit')) { sessionStorage.setItem('wxinit', '1'); localStorage.removeItem('prayer-times-weather'); } }); } });
  await openClockPage(p);
  const s = await p.evaluate(bn => {
    const tiles = [...document.querySelectorAll('#weatherPane .wx-tile')].map(t => [t.querySelector('.wx-tile-label')?.textContent, t.querySelector('.wx-tile-value')?.textContent]);
    const rise = tiles.find(t => t[0] === (bn ? 'সূর্যোদয়' : 'Sunrise'))?.[1] || null, set = tiles.find(t => t[0] === (bn ? 'সূর্যাস্ত' : 'Sunset'))?.[1] || null;
    const list = [...document.querySelectorAll('#clockHeroLeft li, #clockHeroRight li, .clock-hero li')].map(li => [li.querySelector('span')?.textContent, li.querySelector('strong')?.textContent]);
    const appRise = list.find(t => /Sunrise|সূর্যোদয়/.test(t[0] || ''))?.[1] || null;
    return { rise, set, appRise };
  }, lang === 'bn');
  ok('S', `${lang}${offline ? ' (no weather cache, offline)' : ''}: weather sunrise ${s.rise} equals the app's ${s.appRise}; sunset shown ${s.set}`, !!s.rise && s.rise === s.appRise && !!s.set && (lang !== 'bn' || !ASCII_D.test(s.rise + s.set)), JSON.stringify(s));
  await p.close();
}

/* E. eclipse card from the kernel (7–8 September 2025 total lunar eclipse, Dhaka), both languages */
if (run('E')) for (const lang of ['en', 'bn']) {
  const p = await open({ lang, at: '2025-09-07T20:00:00+06:00' });
  await p.waitForFunction(() => { const c = document.getElementById('eclipseCard'); return c && !c.hidden && /DE442S/.test(c.textContent); }, { timeout: 30000 }).catch(() => {});
  const t = await p.evaluate(() => document.getElementById('eclipseCard')?.innerText || '');
  if (lang === 'en') ok('E', 'en: "Total lunar eclipse" with shadow and totality times, magnitude and the DE442S note', /Total lunar eclipse/.test(t) && /total \d/.test(t) && /magnitude 1\.3\d/.test(t) && /DE442S/.test(t) && !/Approximate only/.test(t), t);
  else ok('E', 'bn: "পূর্ণ চন্দ্রগ্রহণ" in Bangla with Bangla digits', /পূর্ণ চন্দ্রগ্রহণ/.test(t) && /পূর্ণগ্রাস/.test(t) && /মাত্রা ১\.৩/.test(t) && !ASCII_D.test(t.replace('DE442S', '')), t);
  // live switch redraws the card
  await setSelect(p, 'languageSelect', lang === 'en' ? 'bn' : 'en'); await sleep(300);
  const t2 = await p.evaluate(() => document.getElementById('eclipseCard')?.innerText || '');
  ok('E', `${lang}: switching language redraws the eclipse card`, lang === 'en' ? /পূর্ণ চন্দ্রগ্রহণ/.test(t2) : /Total lunar eclipse/.test(t2), t2);
  noErrors(p, 'E', lang);
  await p.close();
  const q = await open({ lang, at: '2026-12-06T20:00:00+06:00' });
  await sleep(2500);
  ok('E', `${lang}: no eclipse, no card`, await q.evaluate(() => document.getElementById('eclipseCard').hidden));
  await q.close();
}

/* D. countdown page: "<Event> begins in:" before the window, "<Event> remaining:" inside it, no extra line; Bangla too */
if (run('D')) for (const lang of ['en', 'bn']) for (const at of ['2026-12-06T19:30:10+06:00', '2026-12-07T03:30:10+06:00', '2026-12-06T12:10:10+06:00']) {
  const p = await open({ lang, at });
  const buttons = await p.$$eval('#liveEvents [data-event-countdown]', els => els.map((e, i) => i));
  const seen = [];
  for (const i of buttons.length ? buttons : [-1]) {
    if (i < 0) await p.click('#nextCountdownOpen'); else await p.evaluate(i => document.querySelectorAll('#liveEvents [data-event-countdown]')[i].click(), i);
    await sleep(700);
    const s = await p.evaluate(() => {
      const v = document.getElementById('countdownView');
      const d = document.getElementById('countdownDescription'), big = document.getElementById('countdownLarge');
      const best = document.getElementById('bestLabel'), note = document.getElementById('bestNote');
      const vis = e => !!(e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
      return { open: !v.hidden, desc: d?.textContent || '', above: d && big ? d.getBoundingClientRect().bottom <= big.getBoundingClientRect().top + 1 : false, best: vis(best) ? best.textContent : null, note: vis(note) ? note.textContent : '' };
    });
    seen.push(s);
    await p.evaluate(() => document.getElementById('countdownBack')?.click()); await sleep(400);
  }
  const re = lang === 'bn' ? /^.+ (শুরু হতে বাকি|শেষ হতে বাকি):$/ : /^.+ (begins in|remaining):$/;
  const bestRe = lang === 'bn' ? /^উত্তম সময় (শুরু হতে বাকি|শেষ হতে বাকি):$/ : /^Preferred time (begins in|remaining):$/;
  ok('D', `${lang} ${at.slice(11, 16)}: every event countdown page says "<Event> begins in:" or "<Event> remaining:" above the countdown (${seen.length} pages)`, seen.length > 0 && seen.every(s => s.open && re.test(s.desc) && s.above), JSON.stringify(seen.map(s => s.desc)));
  if (process.env.SHOW) console.log(JSON.stringify(seen.map(s => [s.desc, s.best])));
  ok('D', `${lang} ${at.slice(11, 16)}: the preferred-time card says its state and has no explanatory line`, seen.every(s => s.best == null || bestRe.test(s.best)) && seen.every(s => !s.note), JSON.stringify(seen.map(s => [s.best, s.note])));
  if (lang === 'bn') ok('D', `bn ${at.slice(11, 16)}: no English on the countdown label`, seen.every(s => !/[A-Za-z]{3,}/.test(s.desc)), JSON.stringify(seen.map(s => s.desc)));
  // the next-prayer countdown (a window that has not started) says "begins in:"
  await p.click('#nextCountdownOpen'); await sleep(700);
  const nx = await p.evaluate(() => ({ open: !document.getElementById('countdownView').hidden, desc: document.getElementById('countdownDescription')?.textContent || '' }));
  const beginRe = lang === 'bn' ? /^.+ শুরু হতে বাকি:$/ : /^.+ begins in:$/;
  ok('D', `${lang} ${at.slice(11, 16)}: the next prayer's countdown page says "${nx.desc}"`, nx.open && beginRe.test(nx.desc), JSON.stringify(nx));
  await p.evaluate(() => document.getElementById('countdownBack')?.click()); await sleep(300);
  noErrors(p, 'D', `${lang} ${at}`);
  await p.close();
}

/* R. astrolabe: one 24-hour time ring in place of the live arc ring — live, clean at midnight, hover EN/BN, every theme */
if (run('R')) {
  const ALL = ['Obsidian', 'Midnight', 'Forest', 'Burgundy', 'Graphite', 'Porcelain', 'Ivory', 'Mist Blue', 'Sage', 'Rose', 'Desert Night', 'Indigo Dusk', 'Emerald Night', 'Charcoal Copper', 'Deep Plum', 'Sandstone', 'Pearl Mint', 'Linen', 'Dawn Peach', 'Sky Lilac'];
  const RGB = `window.__rgb = c => { const k = document.createElement('canvas').getContext('2d'); k.fillStyle = '#000'; k.fillStyle = c; k.fillRect(0,0,1,1); const d = k.getImageData(0,0,1,1).data; return [d[0], d[1], d[2]]; };`;
  const lum = ([r, g, bl]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bl); };
  const cr = (a, c) => { const x = lum(a), y = lum(c); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  for (const lang of ['en', 'bn']) for (const theme of ALL) {
    const p = await open({ lang, data: { theme } });
    await p.evaluate(RGB); await sleep(1200);
    const r = await p.evaluate(() => {
      const svg = document.getElementById('skySvg');
      const ring = svg.querySelector('.si-day-ring'), arc = svg.querySelector('.si-day-arc');
      return { live: svg.querySelectorAll('.si-live-ring, #siLive, .si-live-arc').length, rings: svg.querySelectorAll('.si-day-ring').length, d: arc?.getAttribute('d') || '', hours: Number(ring?.dataset.hours),
        arc: __rgb(getComputedStyle(arc).stroke), face: __rgb(getComputedStyle(svg.querySelector('.si-face')).fill), dot: __rgb(getComputedStyle(svg.querySelector('.si-day-tip-dot')).fill),
        kept: ['.si-compass', '.si-hours', '.si-readout-sun', '.si-readout-moon', '.si-readout-twilight', '.si-readout-age'].every(s => svg.querySelector(s)) };
    });
    const c = cr(r.arc, r.face);
    ok('R', `${lang} ${theme}: no live arc ring, one 24-hour time ring at ${r.hours.toFixed(2)} h, compass/24-hour/readouts kept, accent ${c.toFixed(2)}:1 on the face`, r.live === 0 && r.rings === 1 && r.hours >= 19.5 && r.hours - 19.5 < 0.06 && r.d.length > 20 && r.kept && c >= 3, JSON.stringify(r));
    noErrors(p, 'R', `${lang} ${theme}`);
    await p.close();
  }
  for (const lang of ['en', 'bn']) {
    // midnight: shift the page clock so the samples straddle 00:00:00
    let p = await open({ lang, at: '2026-12-06T23:59:57+06:00' });
    const lag = await p.evaluate(() => Date.now() - new Date(2026, 11, 6, 23, 59, 57).getTime());
    await p.close();
    p = await open({ lang, at: new Date(new Date('2026-12-06T23:59:57+06:00').getTime() - lag - 500).toISOString() });
    const s = [];
    const t0 = Date.now();
    while (Date.now() - t0 < 4500) { s.push(await p.evaluate(() => { const r = document.querySelector('#skySvg .si-day-ring'); return { h: Number(r.dataset.hours), d: r.querySelector('.si-day-arc').getAttribute('d'), now: new Date().toTimeString().slice(0, 8) }; })); await sleep(250); }
    let drops = 0, badDrop = false; for (let i = 1; i < s.length; i++) if (s[i].h < s[i - 1].h) { drops++; if (s[i].h > 0.01 || s[i - 1].h < 23.99) badDrop = true; }
    const noTr = await p.evaluate(() => { const t = getComputedStyle(document.querySelector('.si-day-arc')).transitionDuration; return !t || t.split(',').every(x => parseFloat(x) === 0); });
    ok('R', `${lang}: across midnight (${s[0].now}–${s.at(-1).now}) the ring empties in one step and starts again, no sweep back`, s[0].now < '23:59:59' && s.at(-1).now.startsWith('00:00') && drops === 1 && !badDrop && noTr, JSON.stringify(s.map(x => [x.now, x.h.toFixed(4)])));
    // hover on the large page, in view, Bangla digits; live language switch redraws the tip text
    await p.click('#astroStage'); await sleep(1500);
    const pt = await p.evaluate(() => { const e = document.querySelector('.si-day-tip-dot'); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await p.mouse.move(pt.x, pt.y); await sleep(300);
    const tipText = () => p.evaluate(() => { const t = document.getElementById('siTip'); if (!t || t.hidden) return ''; const r = t.getBoundingClientRect(); return (r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight ? '' : 'OUTSIDE ') + t.innerText.replace(/\s+/g, ' '); });
    const t1 = await tipText();
    const want = lang === 'bn' ? /^২৪ ঘণ্টার সময় এখন [০-৯:]+ আজ পেরিয়েছে [০-৯]+ ঘণ্টা [০-৯]+ মিনিট \([০-৯]+%\) মধ্যরাত পর্যন্ত বাকি [০-৯]+ ঘণ্টা [০-৯]+ মিনিট$/ : /^24-hour time Now [\d:]+ Passed today: \d+ h \d+ min \(\d+%\) Left until midnight: \d+ h \d+ min$/i;
    ok('R', `${lang}: hover on the 24-hour time ring shows the time, the share of today passed and the time left, in view`, want.test(t1), t1);
    noErrors(p, 'R', `${lang} midnight + hover`);
    await p.close();
  }
}

/* F. astrolabe Flip: a true left-right mirror of the instrument (every ring, scale, body, line, label position and hit
   area), with every word and number still reading normally; the corner readouts and buttons do not move. */
if (run('F')) {
  const ALL = process.env.QUICK ? ['Obsidian', 'Porcelain'] : ['Obsidian', 'Midnight', 'Forest', 'Burgundy', 'Graphite', 'Porcelain', 'Ivory', 'Mist Blue', 'Sage', 'Rose', 'Desert Night', 'Indigo Dusk', 'Emerald Night', 'Charcoal Copper', 'Deep Plum', 'Sandstone', 'Pearl Mint', 'Linen', 'Dawn Peach', 'Sky Lilac'];
  const snap = p => p.evaluate(() => {
    // positions in the instrument's own 400-unit drawing (measured on screen, then mapped back through the svg's
    // screen matrix), so a page scroll or a panel resizing does not count; 0 is the centre line
    const svg = document.getElementById('skySvg'); const S = svg.getScreenCTM().inverse();
    const pt = (el, x, y) => { const m = el.getScreenCTM(); const X = m.a * x + m.c * y + m.e, Y = m.b * x + m.d * y + m.f; return { x: S.a * X + S.c * Y + S.e - 200, y: S.b * X + S.d * Y + S.f }; };
    const cx = 0;
    const out = {};
    let i = 0;
    for (const el of svg.querySelectorAll('#avBody *')) {
      if (!(el instanceof SVGGraphicsElement) || el.closest('defs, clipPath')) continue;
      let p;
      if (el.tagName === 'text' && el.classList.contains('av-star-label')) { p = pt(el, -3.4, 3); } // a star's name is tied to its star and sits on its reading side
      else if (el.tagName === 'text') { p = pt(el, Number(el.getAttribute('x') || 0), Number(el.getAttribute('y') || 0)); }
      else if (['circle', 'path', 'line', 'ellipse', 'rect', 'polyline', 'polygon'].includes(el.tagName)) { let b; try { b = el.getBBox(); } catch { continue; } if (!b.width && !b.height) continue; p = pt(el, b.x + b.width / 2, b.y + b.height / 2); }
      else continue;
      out[`${i++}:${el.tagName}:${el.getAttribute('class') || ''}`] = p;
    }
    const texts = [...svg.querySelectorAll('#avBody text')].filter(t => t.getClientRects().length && t.textContent.trim());
    const backwards = texts.filter(t => { const m = t.getScreenCTM(); return m.a * m.d - m.b * m.c < 0; }).map(t => t.textContent);
    const corners = [...svg.querySelectorAll('#avOverlay .si-readout-face')].map(e => { const b = e.getBBox(); const q = pt(e, b.x + b.width / 2, b.y + b.height / 2); return [Math.round(q.x), Math.round(q.y)]; });
    const st = document.getElementById('astroStage').getBoundingClientRect();
    const tools = [...document.querySelectorAll('#astroTools .astro-tool')].map(e => { const r = e.getBoundingClientRect(); return [Math.round((r.left + r.width / 2 - st.left) / st.width * 100), Math.round((r.top - st.top) / st.width * 100)]; });
    const tick = t => { const e = [...svg.querySelectorAll('.si-cnum')].find(x => x.textContent === t); return e ? pt(e, Number(e.getAttribute('x')), Number(e.getAttribute('y'))).x : null; };
    const card = t => { const e = [...svg.querySelectorAll('#skyPlate text')].find(x => x.textContent.trim() === t); return e ? pt(e, Number(e.getAttribute('x')), Number(e.getAttribute('y'))).x : null; };
    return { pts: out, backwards, corners, tools, e90: tick('90') ?? tick('৯০'), w270: tick('270') ?? tick('২৭০'), E: card('E') ?? card('পূ'), W: card('W') ?? card('প') };
  });
  const compare = (a, c) => { let worst = 0, n = 0, miss = 0, bad = []; for (const [k, v] of Object.entries(a.pts)) { const w = c.pts[k]; if (!w) { miss++; continue; } n++; const e = Math.hypot(v.x + w.x, v.y - w.y); if (e > worst) worst = e; if (e > 0.25 && bad.length < 4) bad.push(`${k} ${v.x.toFixed(1)},${v.y.toFixed(1)} → ${w.x.toFixed(1)},${w.y.toFixed(1)}`); } return { worst, n, miss, bad }; };
  for (const lang of ['en', 'bn']) for (const theme of ALL) for (const angle of [0, 37]) {
    const big = theme === 'Obsidian' || theme === 'Pearl Mint';
    const p = await open({ lang, data: { theme, astro: { angle, flipped: false } } });
    await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await sleep(900);
    if (big) { await p.click('#astroStage'); await sleep(1500); }
    await p.evaluate(() => document.fonts.ready); await sleep(150); // star names are placed from their measured size: wait for the fonts
    await p.waitForFunction(() => new Date().getSeconds() < 35, { timeout: 40000, polling: 200 }); // the sky moves on each minute: keep the snapshots inside one minute
    const a = await snap(p);
    await p.click('#astroFlipBtn'); await sleep(200); await p.waitForFunction(() => !document.getElementById('astroStage').classList.contains('is-flipping'), { timeout: 5000 }); await sleep(250);
    const c = await snap(p);
    const cmp = compare(a, c);
    const tag = `${lang} ${theme} ${angle ? `rotated ${angle}°` : 'not rotated'}${big ? ' (large page)' : ''}`;
    ok('F', `${tag}: every one of ${cmp.n} parts lands on its exact mirror (worst ${cmp.worst.toFixed(3)} of 400 units)`, cmp.n > 200 && cmp.miss === 0 && cmp.worst <= 0.25, JSON.stringify(cmp.bad));
    ok('F', `${tag}: no text reads backwards when flipped`, c.backwards.length === 0 && a.backwards.length === 0, JSON.stringify(c.backwards.slice(0, 6)));
    if (!angle) ok('F', `${tag}: compass 90 and 270 and the E and W letters swap sides`, Math.sign(a.e90) === -Math.sign(c.e90) && Math.sign(a.w270) === -Math.sign(c.w270) && Math.sign(a.E) === -Math.sign(c.E) && Math.sign(a.W) === -Math.sign(c.W) && a.e90 && a.E, JSON.stringify([a.e90, c.e90, a.w270, c.w270, a.E, c.E, a.W, c.W]));
    ok('F', `${tag}: the corner readouts and the Flip/Rotate buttons stay where they are`, JSON.stringify(a.corners) === JSON.stringify(c.corners) && a.tools.every((t, k) => Math.abs(t[0] - c.tools[k][0]) <= 1.5 && Math.abs(t[1] - c.tools[k][1]) <= 1.5), JSON.stringify([a.corners, c.corners, a.tools, c.tools]));
    if (big) {
      // hit areas follow: hovering the mirrored sun and the mirrored 24-hour ring tip shows their tips
      const tipAt = async sel => { const q = await p.evaluate(s => { const e = document.querySelector(s); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel); await p.mouse.move(q.x, q.y); await sleep(200); return p.evaluate(() => { const t = document.getElementById('siTip'); return t && !t.hidden ? t.innerText.replace(/\s+/g, ' ') : ''; }); };
      const sunTip = await tipAt('#skySun .si-sun-disc'), dayTip = await tipAt('.si-day-tip-dot');
      ok('F', `${tag}: hover follows the mirrored parts (sun, 24-hour ring)`, (lang === 'bn' ? /^সূর্য/.test(sunTip) && /^২৪ ঘণ্টার সময়/.test(dayTip) : /^Sun/.test(sunTip) && /^24-hour time/i.test(dayTip)), `${sunTip} | ${dayTip}`);
      await p.mouse.move(5, 5);
    }
    // flip back restores every position
    await p.click('#astroFlipBtn'); await sleep(200); await p.waitForFunction(() => !document.getElementById('astroStage').classList.contains('is-flipping'), { timeout: 5000 }); await sleep(250);
    const d = await snap(p);
    let back = 0; for (const [k, v] of Object.entries(a.pts)) { const w = d.pts[k]; if (w) back = Math.max(back, Math.hypot(v.x - w.x, v.y - w.y)); }
    ok('F', `${tag}: flipping back restores everything (worst ${back.toFixed(3)} units)`, back <= 0.25, '');
    noErrors(p, 'F', tag);
    await p.close();
  }
  // drag-to-rotate follows the hand when flipped: a clockwise drag turns the drawing clockwise on screen
  for (const flipped of [false, true]) {
    const p = await open({ lang: 'en', data: { theme: 'Obsidian', astro: { angle: 0, flipped } } });
    await p.click('#astroStage'); await sleep(1500);
    const zero = () => p.evaluate(() => { const e = [...document.querySelectorAll('.si-cnum')].find(x => x.textContent === '0'); const r = e.getBoundingClientRect(); const s = document.getElementById('skySvg').getBoundingClientRect(); return Math.atan2(r.left + r.width / 2 - (s.left + s.width / 2), -(r.top + r.height / 2 - (s.top + s.height / 2))) * 180 / Math.PI; });
    const a0 = await zero();
    await p.click('#astroRotateBtn'); await sleep(200);
    const box = await (await p.$('#skySvg')).boundingBox(); const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await p.mouse.move(cx, cy - box.width * 0.35); await p.mouse.down();
    for (let k = 1; k <= 10; k++) { const t = k / 10 * Math.PI / 2; await p.mouse.move(cx + Math.sin(t) * box.width * 0.35, cy - Math.cos(t) * box.width * 0.35); await sleep(30); }
    const a1 = await zero(); // read while the hand still holds it (after release the dial coasts on)
    await p.mouse.up(); await sleep(300);
    const turned = ((a1 - a0) % 360 + 540) % 360 - 180;
    ok('F', `${flipped ? 'flipped' : 'not flipped'}: a quarter-turn clockwise drag turns the face clockwise (${turned.toFixed(1)}°)`, turned > 60 && turned < 120, `${a0} → ${a1}`);
    noErrors(p, 'F', `drag ${flipped}`);
    await p.close();
  }
  // saved flipped at start, and a language switch while flipped: still an exact mirror, nothing reads backwards
  for (const lang of ['en', 'bn']) {
    const p0 = await open({ lang, data: { theme: 'Obsidian', astro: { angle: 0, flipped: false } } }); await sleep(900); await p0.evaluate(() => document.fonts.ready);
    const a = await snap(p0); await p0.close();
    const p = await open({ lang, data: { theme: 'Obsidian', astro: { angle: 0, flipped: true } } }); await sleep(900); await p.evaluate(() => document.fonts.ready);
    const c = await snap(p);
    const cmp = compare(a, c);
    ok('F', `${lang}: flipped when the app starts (saved) — exact mirror (worst ${cmp.worst.toFixed(3)} units), nothing backwards`, cmp.worst <= 0.25 && cmp.miss === 0 && c.backwards.length === 0, JSON.stringify([cmp.bad, c.backwards.slice(0, 5)]));
    await setSelect(p, 'languageSelect', lang === 'en' ? 'bn' : 'en'); await sleep(700);
    const d = await snap(p);
    ok('F', `${lang}→${lang === 'en' ? 'bn' : 'en'} while flipped: the redrawn words stay readable and mirrored in place`, d.backwards.length === 0 && Math.sign(d.E) === Math.sign(c.E) && Math.sign(d.e90) === Math.sign(c.e90), JSON.stringify([d.backwards.slice(0, 5), c.E, d.E, c.e90, d.e90]));
    noErrors(p, 'F', `${lang} saved flip`);
    await p.close();
  }
}

/* W. every prayer card shows its open window (even one that opened yesterday evening) with the time left in it; after it
   ends, or once it is marked complete, the next occurrence; Undo brings the open window back. EN/BN, restart-safe. */
if (run('W')) {
  const cards = p => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#prayerGrid .prayer-card, #voluntaryList .voluntary-item[data-card-info]')].map(e => {
    const eta = e.querySelector('.prayer-eta'); const range = e.querySelector('.prayer-time, .voluntary-summary-main small');
    return [e.getAttribute('data-card-info'), { range: range?.textContent.trim() || '', eta: eta && !eta.hidden ? eta.textContent.trim() : '', current: !!eta?.classList.contains('is-current') }];
  })));
  const ENDS = { en: /^ends in (\d+h )?\d+m$|^ends in \d+h$/, bn: /^([০-৯]+ ঘণ্টা ?)?([০-৯]+ মিনিট)?(য়|ে) শেষ$/ };
  const IN = { en: /^in (\d+h )?\d+m$|^in \d+h$/, bn: /^([০-৯]+ ঘণ্টা ?)?([০-৯]+ মিনিট)? পরে$/ };
  const mins = t => { const d = t.replace(/[০-৯]/g, x => String('০১২৩৪৫৬৭৮৯'.indexOf(x))); const h = /(\d+)\s*(h|ঘণ্টা)/.exec(d), m = /(\d+)\s*(m\b|মিনিট)/.exec(d); return (h ? Number(h[1]) * 60 : 0) + (m ? Number(m[1]) : 0); };
  const digits = (lang, t) => lang === 'bn' ? t.replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]) : t;
  for (const lang of ['en', 'bn']) {
    const R = (a, b) => `${digits(lang, a)} – ${digits(lang, b)}`;
    // a) 01:59 on 7 Dec: Isha, Qiyam al-Layl and Witr opened yesterday at 18:31 and Tahajjud at 01:08, all open until 05:07
    let p = await open({ lang, at: '2026-12-07T01:59:00+06:00' });
    let c = await cards(p);
    for (const k of ['isha', 'qiyam', 'witr', 'tahajjud']) ok('W', `${lang} 01:59: ${k} shows its open window ${c[k]?.range} and "${c[k]?.eta}" (time left)`, c[k] && ENDS[lang].test(c[k].eta) && c[k].current && Math.abs(mins(c[k].eta) - 188) <= 1 && c[k].range === R(k === 'tahajjud' ? '01:08' : '18:31', '05:07'), JSON.stringify(c[k]));
    for (const k of ['fajr', 'dhuhr', 'asr', 'maghrib', 'duha', 'awwabin']) ok('W', `${lang} 01:59: ${k} not open yet: "${c[k]?.eta}"`, c[k] && IN[lang].test(c[k].eta), JSON.stringify(c[k]));
    // b) Mark Complete on the open Tahajjud (live card): its card moves to tomorrow's window at once
    const ok1 = await p.evaluate(() => { const b = document.querySelector('#liveEvents [data-mark-complete="voluntary"][data-mark-key="tahajjud"]'); if (b) b.click(); return !!b; });
    await sleep(400); c = await cards(p);
    ok('W', `${lang}: after Mark Complete Tahajjud counts to its next window ("${c.tahajjud?.eta}", ${c.tahajjud?.range}); Witr still open`, ok1 && IN[lang].test(c.tahajjud.eta) && Math.abs(mins(c.tahajjud.eta) - (23 * 60 + 9)) <= 2 && ENDS[lang].test(c.witr.eta), JSON.stringify([c.tahajjud, c.witr]));
    const ringTip = await p.evaluate(() => [...document.querySelectorAll('#clockPrayerRing .rc-dot > title')].map(t => t.textContent).join(' | '));
    ok('W', `${lang}: the clock's prayer ring no longer marks Tahajjud open`, !/(Tahajjud|তাহাজ্জুদ)[^|]*(open now|এখন খোলা)/.test(ringTip), ringTip);
    // c) Mark Complete on the open Isha: Isha counts to this evening's window
    const ok2 = await p.evaluate(() => { const b = document.querySelector('#liveEvents [data-mark-complete="fard"][data-mark-key="isha"]'); if (b) b.click(); return !!b; });
    await sleep(400); c = await cards(p);
    ok('W', `${lang}: after Mark Complete Isha counts to tonight's window ("${c.isha?.eta}", ${c.isha?.range})`, ok2 && IN[lang].test(c.isha.eta) && Math.abs(mins(c.isha.eta) - (16 * 60 + 32)) <= 2 && c.isha.range.startsWith(digits(lang, '18:31 – ')), JSON.stringify(c.isha));
    // d) restart: the same, from the saved record
    await p.reload({ waitUntil: 'networkidle0' }); await sleep(1500); c = await cards(p);
    ok('W', `${lang}: after a restart Tahajjud and Isha still count to their next windows`, IN[lang].test(c.tahajjud.eta) && IN[lang].test(c.isha.eta) && ENDS[lang].test(c.witr.eta), JSON.stringify([c.tahajjud, c.isha, c.witr]));
    // e) Undo (Prayer record of 6 Dec): straight back to the time left in the open window
    const undo = async (layer, key) => { await p.evaluate(() => document.querySelector('[data-week-date="2026-12-06"]')?.click()); await sleep(700); const okU = await p.evaluate((l, k) => { const b = document.querySelector(`[data-week-undo="${l}"][data-week-key="${k}"]`); if (b && !b.disabled) b.click(); return !!b && !b.disabled; }, layer, key); await sleep(300); await p.evaluate(() => document.getElementById('weeklyDayBack')?.click()); await sleep(600); return okU; };
    const u1 = await undo('voluntary', 'tahajjud'); c = await cards(p);
    ok('W', `${lang}: after Undo Tahajjud shows the time left in its open window again ("${c.tahajjud?.eta}")`, u1 && ENDS[lang].test(c.tahajjud.eta) && c.tahajjud.range === R('01:08', '05:07'), JSON.stringify(c.tahajjud));
    const u2 = await undo('prayer', 'isha'); c = await cards(p);
    ok('W', `${lang}: after Undo Isha shows the time left in its open window again ("${c.isha?.eta}")`, u2 && ENDS[lang].test(c.isha.eta) && c.isha.range === R('18:31', '05:07'), JSON.stringify(c.isha));
    noErrors(p, 'W', `${lang} mark/undo`);
    await p.close();
    // f) the countdown page follows: Mark Complete there moves it to the next window, Undo brings it back
    p = await open({ lang, at: '2026-12-07T01:59:00+06:00' });
    await p.evaluate(() => [...document.querySelectorAll('#liveEvents [data-event-countdown]')].find(b => b.dataset.key === 'tahajjud')?.click()); await sleep(800);
    const cd = () => p.evaluate(() => ({ d: document.getElementById('countdownDescription').textContent, s: document.getElementById('countdownStart').textContent, open: !document.getElementById('countdownView').hidden, card: !!document.getElementById('eventPrayerCard')?.hidden }));
    const c0 = await cd();
    await p.evaluate(() => document.querySelector('#countdownView [data-mark-complete]')?.click()); await sleep(1300);
    const c1 = await cd();
    const remRe = lang === 'bn' ? /শেষ হতে বাকি:$/ : /remaining:$/, begRe = lang === 'bn' ? /শুরু হতে বাকি:$/ : /begins in:$/;
    ok('W', `${lang}: countdown page "${c0.d}" → after Mark Complete "${c1.d}" (${c1.s})`, c0.open && remRe.test(c0.d) && !c0.card && c1.open && begRe.test(c1.d) && c1.card, JSON.stringify([c0, c1]));
    noErrors(p, 'W', `${lang} countdown page`);
    await p.close();
    // g) boundaries: window start, just before and after Fajr, midnight, after Isha
    const at = async (when, expect) => { const q = await open({ lang, at: when }); const cc = await cards(q); for (const [k, re, rng] of expect) ok('W', `${lang} ${when.slice(5, 16)}: ${k} "${cc[k]?.eta}" ${cc[k]?.range}`, cc[k] && re.test(cc[k].eta) && (!rng || cc[k].range === R(...rng)), JSON.stringify(cc[k])); noErrors(q, 'W', when); await q.close(); };
    await at('2026-12-06T18:31:40+06:00', [['isha', ENDS[lang], ['18:31', '05:07']], ['maghrib', IN[lang]], ['witr', ENDS[lang], ['18:31', '05:07']]]);
    await at('2026-12-06T23:59:40+06:00', [['isha', ENDS[lang], ['18:31', '05:07']], ['tahajjud', IN[lang]]]);
    await at('2026-12-07T00:00:20+06:00', [['isha', ENDS[lang], ['18:31', '05:07']], ['qiyam', ENDS[lang], ['18:31', '05:07']], ['tahajjud', IN[lang]]]);
    await at('2026-12-07T05:06:20+06:00', [['isha', ENDS[lang]], ['fajr', IN[lang]], ['tahajjud', ENDS[lang]]]);
    await at('2026-12-07T05:08:30+06:00', [['fajr', ENDS[lang]], ['isha', IN[lang]], ['tahajjud', IN[lang]], ['witr', IN[lang]]]);
    await at('2026-12-06T12:00:00+06:00', [['dhuhr', ENDS[lang]], ['fajr', IN[lang]], ['duha', IN[lang]]]);
  }
}

await b.close();
console.log(`\npatch1 e2e: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
