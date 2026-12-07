/* v4.1.0 weather (Open-Meteo: open data, no account or key). Pure helpers (no DOM, no network) so every rule is
   unit-tested: the request URL for the app's own coordinates, a compact cache of the next 7 days, and what to show
   now — Live (fresh readings), Forecast (the saved forecast for this hour, when offline or a refresh failed) or
   nothing with an honest note when no forecast has been saved yet. English and Bangla (Bangla digits). */

export const WEATHER_HOST = 'https://api.open-meteo.com';
export const REFRESH_MS = 15 * 60000;         // Open-Meteo updates current conditions every 15 minutes
export const LIVE_MAX_AGE_MS = 30 * 60000;    // readings older than this are no longer called Live
export const CACHE_KEY = 'prayer-times-weather';

const CURRENT = 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m';
const HOURLY = 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,cloud_cover,visibility,wind_speed_10m,uv_index,pressure_msl,is_day';
const DAILY = 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_sum,precipitation_probability_max';

export function weatherUrl(lat, lon) {
  if (lat == null || lon == null || lat === '' || lon === '') return null;
  const la = Number(lat), lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return null;
  const q = new URLSearchParams({
    latitude: la.toFixed(4), longitude: lo.toFixed(4), current: CURRENT, hourly: HOURLY, daily: DAILY,
    timezone: 'auto', forecast_days: '7', wind_speed_unit: 'kmh', temperature_unit: 'celsius', precipitation_unit: 'mm'
  });
  return `${WEATHER_HOST}/v1/forecast?${q.toString()}`;
}

/* Open-Meteo local times ("2026-12-06T19:00") are in the place's own zone; utc_offset_seconds turns them into instants. */
export function localToMs(text, offsetSeconds = 0) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(String(text || ''));
  if (!m) return NaN;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) - offsetSeconds * 1000;
}

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Compact cache from an Open-Meteo response; null when the response is not usable. */
export function normalizeWeather(json, { lat, lon, fetchedAt = Date.now() } = {}) {
  if (!json || typeof json !== 'object' || !json.hourly || !Array.isArray(json.hourly.time)) return null;
  const off = Number(json.utc_offset_seconds) || 0;
  const h = json.hourly;
  const hourly = h.time.map((t, i) => ({
    t: localToMs(t, off), temp: num(h.temperature_2m?.[i]), rh: num(h.relative_humidity_2m?.[i]), feels: num(h.apparent_temperature?.[i]),
    pop: num(h.precipitation_probability?.[i]), precip: num(h.precipitation?.[i]), code: num(h.weather_code?.[i]), cloud: num(h.cloud_cover?.[i]),
    vis: num(h.visibility?.[i]), wind: num(h.wind_speed_10m?.[i]), uv: num(h.uv_index?.[i]), pressure: num(h.pressure_msl?.[i]), day: h.is_day?.[i] === 1
  })).filter(x => Number.isFinite(x.t));
  const d = json.daily || {};
  const daily = (d.time || []).map((t, i) => ({
    t: localToMs(t, off), date: String(t).slice(0, 10), code: num(d.weather_code?.[i]), max: num(d.temperature_2m_max?.[i]), min: num(d.temperature_2m_min?.[i]),
    sunrise: localToMs(d.sunrise?.[i], off), sunset: localToMs(d.sunset?.[i], off), uv: num(d.uv_index_max?.[i]),
    precip: num(d.precipitation_sum?.[i]), pop: num(d.precipitation_probability_max?.[i])
  }));
  const c = json.current || null;
  const current = c ? {
    t: localToMs(c.time, off), temp: num(c.temperature_2m), rh: num(c.relative_humidity_2m), feels: num(c.apparent_temperature),
    precip: num(c.precipitation), code: num(c.weather_code), cloud: num(c.cloud_cover), pressure: num(c.pressure_msl),
    wind: num(c.wind_speed_10m), windDir: num(c.wind_direction_10m), day: c.is_day === 1
  } : null;
  if (!hourly.length) return null;
  return { v: 1, fetchedAt, lat: Number(lat), lon: Number(lon), offset: off, current, hourly, daily };
}

/** The saved forecast belongs to this place (within about 5 km). */
export function cacheMatches(cache, lat, lon) {
  return !!cache && Math.abs(cache.lat - Number(lat)) < 0.05 && Math.abs(cache.lon - Number(lon)) < 0.05;
}

const hourOf = (cache, ms) => {
  let best = null;
  for (const x of cache.hourly) { if (x.t <= ms) best = x; else break; }
  return best && ms - best.t < 3600000 ? best : null;
};
const dayOf = (cache, ms) => {
  const local = new Date(ms + cache.offset * 1000).toISOString().slice(0, 10);
  return cache.daily.find(x => x.date === local) || null;
};

/**
 * What the card shows at `now`. online: whether the system reports a connection. Returns
 * { mode: 'live'|'forecast'|'none', reason?, now: {...}, today: {...}|null, hours: [...], days: [...], updatedAt, ageMin }.
 */
export function weatherNow(cache, now = Date.now(), { online = true, hoursAhead = 6 } = {}) {
  if (!cache || !Array.isArray(cache.hourly) || !cache.hourly.length) return { mode: 'none', reason: 'never' };
  const hour = hourOf(cache, now);
  if (!hour) return { mode: 'none', reason: 'expired', updatedAt: cache.fetchedAt };
  const age = now - cache.fetchedAt;
  const live = online && cache.current && age <= LIVE_MAX_AGE_MS && Number.isFinite(cache.current.t);
  const src = live ? cache.current : hour;
  const today = dayOf(cache, now);
  const start = cache.hourly.findIndex(x => x === hour);
  const hours = cache.hourly.slice(start + 1, start + 1 + hoursAhead);
  const days = cache.daily.filter(x => x.date >= (today ? today.date : '')).slice(0, 7);
  return {
    mode: live ? 'live' : 'forecast',
    now: { temp: src.temp, feels: src.feels, rh: src.rh, wind: src.wind, code: src.code, day: src.day, cloud: src.cloud, pressure: src.pressure, precip: src.precip, pop: hour.pop, vis: hour.vis, uv: hour.uv },
    today, hours, days, hour,
    updatedAt: cache.fetchedAt, ageMin: Math.max(0, Math.floor(age / 60000))
  };
}

/** The next 24 hours from the hour now (for the expanded view). */
export function next24(cache, now = Date.now()) {
  if (!cache) return [];
  const hour = hourOf(cache, now);
  if (!hour) return [];
  const i = cache.hourly.indexOf(hour);
  return cache.hourly.slice(i, i + 24);
}

/* ---------- WMO weather codes → words and an icon kind ---------- */
const WMO = [
  [[0], 'clear', ['Clear', 'পরিষ্কার']],
  [[1], 'mostly-clear', ['Mostly clear', 'প্রায় পরিষ্কার']],
  [[2], 'partly', ['Partly cloudy', 'আংশিক মেঘলা']],
  [[3], 'cloudy', ['Overcast', 'মেঘাচ্ছন্ন']],
  [[45, 48], 'fog', ['Fog', 'কুয়াশা']],
  [[51, 53, 55], 'drizzle', ['Drizzle', 'গুঁড়ি গুঁড়ি বৃষ্টি']],
  [[56, 57], 'drizzle', ['Freezing drizzle', 'হিমশীতল গুঁড়ি বৃষ্টি']],
  [[61], 'rain', ['Light rain', 'হালকা বৃষ্টি']],
  [[63], 'rain', ['Rain', 'বৃষ্টি']],
  [[65], 'rain', ['Heavy rain', 'ভারী বৃষ্টি']],
  [[66, 67], 'rain', ['Freezing rain', 'হিমশীতল বৃষ্টি']],
  [[71, 73, 75, 77], 'snow', ['Snow', 'তুষারপাত']],
  [[80, 81], 'showers', ['Rain showers', 'ঝরো বৃষ্টি']],
  [[82], 'showers', ['Heavy showers', 'প্রবল ঝরো বৃষ্টি']],
  [[85, 86], 'snow', ['Snow showers', 'তুষার ঝড়']],
  [[95], 'thunder', ['Thunderstorm', 'বজ্রঝড়']],
  [[96, 99], 'thunder', ['Thunderstorm with hail', 'শিলাসহ বজ্রঝড়']]
];
export function weatherKind(code) {
  const row = WMO.find(r => r[0].includes(Number(code)));
  return row ? row[1] : 'cloudy';
}
export function weatherText(code, lang = 'en', day = true) {
  const row = WMO.find(r => r[0].includes(Number(code)));
  if (!row) return lang === 'bn' ? 'অজানা' : 'Unknown';
  if (!day && row[1] === 'clear') return lang === 'bn' ? 'পরিষ্কার রাত' : 'Clear night';
  if (!day && row[1] === 'mostly-clear') return lang === 'bn' ? 'রাতে প্রায় পরিষ্কার' : 'Mostly clear night';
  return row[2][lang === 'bn' ? 1 : 0];
}

const BN = '০১২৩৪৫৬৭৮৯';
export const bnDigits = s => String(s).replace(/[0-9]/g, d => BN[d]);
export function fmtNum(v, lang = 'en', digits = 0) {
  if (v == null || !Number.isFinite(v)) return '—';
  const t = (Math.round(v * 10 ** digits) / 10 ** digits).toFixed(digits).replace(/^-0(\.0+)?$/, '0');
  return lang === 'bn' ? bnDigits(t) : t;
}
/* [patch1 v4.1.0] Temperatures carry their unit: °C (Bangla °সে) or °F (Bangla °ফা). The cache is always Celsius, so a
   change of unit converts locally with no new request. */
export const TEMP_UNITS = Object.freeze(['c', 'f']);
export function sanitizeTempUnit(u) { return u === 'f' ? 'f' : 'c'; }
export function toUnit(celsius, unit = 'c') { return celsius == null || !Number.isFinite(celsius) ? null : (sanitizeTempUnit(unit) === 'f' ? celsius * 9 / 5 + 32 : celsius); }
export function tempUnitSymbol(unit = 'c', lang = 'en') { const f = sanitizeTempUnit(unit) === 'f'; return lang === 'bn' ? (f ? '°ফা' : '°সে') : (f ? '°F' : '°C'); }
export function fmtTemp(v, lang = 'en', unit = 'c') { const t = toUnit(v, unit); return t == null ? '—' : `${fmtNum(t, lang)}${tempUnitSymbol(unit, lang)}`; }

/** "Updated just now / 1 min ago / 2 h ago" (ticks live). */
export function updatedText(ageMin, lang = 'en') {
  const bn = lang === 'bn';
  if (!(ageMin >= 1)) return bn ? 'এইমাত্র হালনাগাদ' : 'Updated just now';
  if (ageMin < 60) return bn ? `${bnDigits(ageMin)} মিনিট আগে হালনাগাদ` : `Updated ${ageMin} min ago`;
  const h = Math.floor(ageMin / 60);
  if (h < 48) return bn ? `${bnDigits(h)} ঘণ্টা আগে হালনাগাদ` : `Updated ${h} h ago`;
  const d = Math.floor(h / 24);
  return bn ? `${bnDigits(d)} দিন আগে হালনাগাদ` : `Updated ${d} days ago`;
}

/** Small line-art icons (24×24) per kind; colours come from CSS (currentColor). */
export function weatherIcon(kind, day = true) {
  const sun = '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>';
  const moon = '<path d="M15.5 3.6a8.2 8.2 0 1 0 4.9 12.2 6.6 6.6 0 0 1-4.9-12.2Z"/>';
  const cloud = '<path d="M7 18.5h10.2a4 4 0 0 0 .4-8 5.6 5.6 0 0 0-10.8 1.3A3.4 3.4 0 0 0 7 18.5Z"/>';
  const small = (d) => `<g transform="translate(-3 -3) scale(.62)">${d}</g>`;
  const drops = '<path d="M8.5 20.5l-1 2M12.5 20.5l-1 2M16.5 20.5l-1 2"/>';
  const flakes = '<path d="M8.5 21.3h.01M12.5 22h.01M16.5 21.3h.01"/>';
  const bolt = '<path d="M12.8 17.5l-2 3.4h2.6l-1.6 2.8"/>';
  const fog = '<path d="M4 9.5h16M3 13h18M5 16.5h14"/>';
  const lit = day ? sun : moon;
  const svg = inner => `<svg class="wx-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${inner}</svg>`;
  switch (kind) {
    case 'clear': return svg(lit);
    case 'mostly-clear': case 'partly': return svg(small(lit) + cloud);
    case 'cloudy': return svg(cloud);
    case 'fog': return svg(fog);
    case 'drizzle': case 'rain': case 'showers': return svg(`<g transform="translate(0 -2.5)">${cloud}</g>${drops}`);
    case 'snow': return svg(`<g transform="translate(0 -2.5)">${cloud}</g>${flakes}`);
    case 'thunder': return svg(`<g transform="translate(0 -2.5)">${cloud}</g>${bolt}`);
    default: return svg(cloud);
  }
}
