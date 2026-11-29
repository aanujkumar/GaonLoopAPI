// Farmer Corner. Live data only from real providers: weather (Open-Meteo, no key) and mandi prices (data.gov.in / Agmarknet, needs a free API key).
// Nothing here is invented: if a provider is unreachable or not configured the API says so.
import { Router } from 'express';
import { query } from '../db.js';
import { h, requireRole, limiter } from '../middleware/auth.js';
import { clip } from '../lib.js';

const r = Router();
const cache = new Map();
const cached = async (key, ttlMs, fn) => {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < ttlMs) return hit.v;
  const v = await fn(); cache.set(key, { t: Date.now(), v });
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  return v;
};
const getJson = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(9000), headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Provider returned ${res.status}`);
  return res.json();
};

// place search -> coordinates (Open-Meteo geocoding)
r.get('/farmer/geocode', limiter(40, 600000), h(async (req, res) => {
  const name = String(req.query.q || '').trim();
  if (name.length < 3) return res.status(400).json({ error: 'Type at least 3 letters' });
  try {
    const j = await cached(`geo:${name.toLowerCase()}`, 3600000, () => getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=6&language=en&format=json&countryCode=IN`));
    res.json((j.results || []).map((x) => ({ name: x.name, admin1: x.admin1 || '', admin2: x.admin2 || '', lat: x.latitude, lng: x.longitude })));
  } catch (e) { res.status(502).json({ error: `Place search is unavailable right now (${e.message})` }); }
}));

r.get('/farmer/weather', limiter(60, 600000), h(async (req, res) => {
  const lat = Number(req.query.lat), lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return res.status(400).json({ error: 'Valid lat and lng are required' });
  const key = `wx:${lat.toFixed(2)},${lng.toFixed(2)}`;
  try {
    const j = await cached(key, 900000, () => getJson(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,weather_code`
      + `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max&timezone=auto&forecast_days=7`));
    res.json({ source: 'Open-Meteo (open-meteo.com)', fetchedAt: new Date().toISOString(), current: j.current, currentUnits: j.current_units, daily: j.daily, dailyUnits: j.daily_units });
  } catch (e) { res.status(502).json({ error: `Weather service is unavailable right now (${e.message})` }); }
}));

// Mandi prices: Agmarknet daily prices through data.gov.in. Set DATA_GOV_API_KEY (free key from data.gov.in).
const MANDI_RESOURCE = process.env.MANDI_RESOURCE_ID || '9ef84268-d588-465a-a308-a864a43d0070';
const nk = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.toLowerCase().replace(/_x0020_/g, '_'), v]));
r.get('/farmer/mandi', limiter(40, 600000), h(async (req, res) => {
  const key = process.env.DATA_GOV_API_KEY;
  if (!key) return res.json({ configured: false, message: 'Live mandi prices need a free data.gov.in API key (DATA_GOV_API_KEY in server/.env). No prices are shown without it.' });
  const f = { state: clip(req.query.state, 60), district: clip(req.query.district, 60), commodity: clip(req.query.commodity, 60) };
  const qs = new URLSearchParams({ 'api-key': key, format: 'json', limit: '60' });
  if (f.state) qs.set('filters[state.keyword]', f.state);
  if (f.district) qs.set('filters[district.keyword]', f.district);
  if (f.commodity) qs.set('filters[commodity]', f.commodity);
  try {
    const j = await cached(`mandi:${qs.toString().replace(key, '')}`, 1800000, () => getJson(`https://api.data.gov.in/resource/${MANDI_RESOURCE}?${qs.toString()}`));
    const items = (j.records || []).map(nk).map((x) => ({ state: x.state, district: x.district, market: x.market, commodity: x.commodity, variety: x.variety, date: x.arrival_date,
      min: Number(x.min_price), max: Number(x.max_price), modal: Number(x.modal_price) }));
    res.json({ configured: true, source: 'Agmarknet via data.gov.in (Government of India). Prices are Rs per quintal.', items, total: j.total ?? items.length });
  } catch (e) { res.status(502).json({ configured: true, error: `Mandi price service is unavailable right now (${e.message})` }); }
}));

// Staff-curated tips / crop notes. Every entry must name its source.
r.get('/farmer/content', h(async (req, res) => {
  const kind = ['tip', 'crop'].includes(req.query.kind) ? req.query.kind : '';
  res.json(await query(`SELECT Id id, Kind kind, Title title, Body body, Crop crop, Season season, SourceName sourceName, SourceUrl sourceUrl, CreatedAt createdAt FROM FarmerContent WHERE (@k='' OR Kind=@k) ORDER BY Id DESC`, { k: kind }));
}));
r.post('/farmer/content', requireRole('admin', 'moderator'), h(async (req, res) => {
  const b = req.body, title = clip(b.title, 200), body = clip(b.body, 2000), src = clip(b.sourceName, 150);
  if (!['tip', 'crop'].includes(b.kind) || title.length < 5 || body.length < 10) return res.status(400).json({ error: 'Type, title (5+) and text (10+) are required' });
  if (src.length < 3) return res.status(400).json({ error: 'Name the source (for example ICAR, State Agriculture University, KVK)' });
  if (b.sourceUrl && !/^https?:\/\/\S+$/.test(b.sourceUrl)) return res.status(400).json({ error: 'Source link must start with http:// or https://' });
  await query('INSERT INTO FarmerContent(Kind,Title,Body,Crop,Season,SourceName,SourceUrl,CreatedBy) VALUES(@k,@t,@b,@c,@s,@sn,@su,@u)',
    { k: b.kind, t: title, b: body, c: clip(b.crop, 60) || null, s: clip(b.season, 30) || null, sn: src, su: b.sourceUrl || null, u: req.user.id });
  res.json({ ok: true });
}));
r.delete('/farmer/content/:id', requireRole('admin', 'moderator'), h(async (req, res) => { await query('DELETE FROM FarmerContent WHERE Id=@id', { id: req.params.id }); res.json({ ok: true }); }));
export default r;
