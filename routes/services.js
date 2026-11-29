// Catalog (vocabularies), Service Finder with advanced filters, listing details (gallery), availability, requirement closing and provider matching.
import { Router } from 'express';
import { query } from '../db.js';
import { h, requireAuth, isStaff } from '../middleware/auth.js';
import { notify } from '../notify.js';
import { SELECT_COLS, JOINS, serialize, viewerCtx } from './listings.js';
import * as C from '../catalog.js';

const r = Router();

r.get('/catalog', (_q, res) => res.json({
  serviceCategories: C.SERVICE_CATEGORIES, sellCategories: C.SELL_CATEGORIES, directoryCategories: C.DIRECTORY_CATEGORIES, complaintCategories: C.COMPLAINT_CATEGORIES,
  postKinds: C.POST_KINDS, priceUnits: C.PRICE_UNITS, availability: C.AVAILABILITY, conditions: C.CONDITIONS, contactPrefs: C.CONTACT_PREFS,
  reportReasons: C.REPORT_REASONS, states: C.STATES, reviewableTypes: C.REVIEWABLE_TYPES, bookableTypes: C.BOOKABLE_TYPES,
}));

// ---- Service Finder: GET /api/finder?q=&types=directory,agriculture&category=&subcategory=&village=&minPrice=&maxPrice=&minRating=&availability=&verified=1&lat=&lng=&radius=&sort=&page=&pageSize=
r.get('/finder', h(async (req, res) => {
  const q = req.query;
  const page = Math.max(1, parseInt(q.page, 10) || 1), size = Math.min(48, Math.max(1, parseInt(q.pageSize, 10) || 12));
  const types = String(q.types || '').split(',').filter((t) => C.SERVICE_TYPES.includes(t));
  const useTypes = types.length ? types : C.SERVICE_TYPES;
  const lat = Number(q.lat), lng = Number(q.lng), hasLoc = q.lat !== undefined && q.lng !== undefined && q.lat !== '' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const text = String(q.q || '').trim();
  const p = { uid: req.user?.id ?? null, q: text, like: `%${text.replace(/[%_[]/g, (c) => `[${c}]`)}%`, category: q.category || '', sub: q.subcategory || '', village: q.village || '',
    minPrice: q.minPrice !== undefined && q.minPrice !== '' ? Number(q.minPrice) : null, maxPrice: q.maxPrice !== undefined && q.maxPrice !== '' ? Number(q.maxPrice) : null,
    minRating: Number(q.minRating) || 0, avail: C.AVAILABILITY.includes(q.availability) ? q.availability : '', verified: q.verified === '1' ? 1 : 0,
    hasLoc: hasLoc ? 1 : 0, lat: hasLoc ? lat : null, lng: hasLoc ? lng : null, radius: hasLoc && Number(q.radius) > 0 ? Number(q.radius) : null };
  if ((p.minPrice != null && Number.isNaN(p.minPrice)) || (p.maxPrice != null && Number.isNaN(p.maxPrice))) return res.status(400).json({ error: 'Invalid price' });
  useTypes.forEach((t, i) => { p[`t${i}`] = t; });
  const FROM = `FROM Listings l ${JOINS}
    CROSS APPLY (SELECT CASE WHEN @hasLoc=1 AND l.Lat IS NOT NULL AND l.Lng IS NOT NULL THEN 12742*ASIN(SQRT(CASE WHEN hv.v>1 THEN 1 ELSE hv.v END)) END d
      FROM (SELECT POWER(SIN(RADIANS(l.Lat-@lat)/2),2)+COS(RADIANS(@lat))*COS(RADIANS(l.Lat))*POWER(SIN(RADIANS(l.Lng-@lng)/2),2) v) hv) dd`;
  const WHERE = `l.Type IN (${useTypes.map((_, i) => `@t${i}`).join(',')}) AND l.Status='approved'
    AND (@uid IS NULL OR l.CreatedBy IS NULL OR NOT EXISTS (SELECT 1 FROM UserBlocks b WHERE b.BlockerId=@uid AND b.BlockedId=l.CreatedBy))
    AND (@q='' OR l.Name LIKE @like OR l.NameHi LIKE @like OR l.Village LIKE @like OR l.Detail LIKE @like OR e.Description LIKE @like OR e.Subcategory LIKE @like)
    AND (@category='' OR e.Category=@category) AND (@sub='' OR e.Subcategory=@sub) AND (@village='' OR l.Village=@village)
    AND (@minPrice IS NULL OR e.Price>=@minPrice) AND (@maxPrice IS NULL OR e.Price<=@maxPrice)
    AND (@minRating=0 OR COALESCE(rs.Avg, l.Rating)>=@minRating) AND (@avail='' OR ISNULL(e.Availability,'available')=@avail)
    AND (@verified=0 OR u.ProviderVerified=1) AND (@radius IS NULL OR dd.d<=@radius)`;
  const ORDER = { distance: 'CASE WHEN dd.d IS NULL THEN 1 ELSE 0 END, dd.d, l.Id DESC', rating: 'CASE WHEN COALESCE(rs.Avg,l.Rating) IS NULL THEN 1 ELSE 0 END, COALESCE(rs.Avg,l.Rating) DESC, rs.Cnt DESC, l.Id DESC',
    price_low: 'CASE WHEN e.Price IS NULL THEN 1 ELSE 0 END, e.Price ASC, l.Id DESC', price_high: 'CASE WHEN e.Price IS NULL THEN 1 ELSE 0 END, e.Price DESC, l.Id DESC',
    updated: 'ISNULL(e.UpdatedAt,l.CreatedAt) DESC, l.Id DESC', newest: 'l.Id DESC' }[q.sort] || (hasLoc ? 'CASE WHEN dd.d IS NULL THEN 1 ELSE 0 END, dd.d, l.Id DESC' : 'l.Id DESC');
  const [{ n }] = await query(`SELECT COUNT(*) n ${FROM} WHERE ${WHERE}`, p);
  const rows = await query(`SELECT ${SELECT_COLS}, dd.d DistanceKm ${FROM} WHERE ${WHERE} ORDER BY ${ORDER} OFFSET @off ROWS FETCH NEXT @size ROWS ONLY`, { ...p, off: (page - 1) * size, size });
  const ctx = await viewerCtx(req.user);
  res.json({ items: rows.map((x) => serialize(x, ctx)), total: n, page, pageSize: size, pages: Math.max(1, Math.ceil(n / size)) });
}));

// ---- gallery + visibility check for one listing
r.get('/listings/:id/details', h(async (req, res) => {
  const [l] = await query('SELECT Status, CreatedBy FROM Listings WHERE Id=@id', { id: req.params.id });
  if (!l || (l.Status !== 'approved' && l.CreatedBy !== req.user?.id && !isStaff(req.user))) return res.status(404).json({ error: 'Listing not found' });
  const images = await query('SELECT Url url FROM ListingImages WHERE ListingId=@id ORDER BY SortOrder, Id', { id: req.params.id });
  res.json({ images: images.map((i) => i.url) });
}));

const ownerOrStaff = async (req, res) => {
  const [l] = await query('SELECT Id, Type, Name, CreatedBy FROM Listings WHERE Id=@id', { id: req.params.id });
  if (!l) { res.status(404).json({ error: 'Not found' }); return null; }
  if (l.CreatedBy !== req.user.id && !isStaff(req.user)) { res.status(403).json({ error: 'Not your listing' }); return null; }
  return l;
};
// quick availability switch (available / busy / unavailable / sold) without sending the listing back for approval
r.patch('/listings/:id/availability', requireAuth, h(async (req, res) => {
  const v = req.body.availability;
  if (![...C.AVAILABILITY, 'sold'].includes(v)) return res.status(400).json({ error: 'Invalid availability' });
  const l = await ownerOrStaff(req, res); if (!l) return;
  await query(`IF EXISTS (SELECT 1 FROM ListingExtra WHERE ListingId=@id) UPDATE ListingExtra SET Availability=@v, UpdatedAt=SYSUTCDATETIME() WHERE ListingId=@id
    ELSE INSERT INTO ListingExtra(ListingId,Availability) VALUES(@id,@v)`, { id: l.Id, v });
  res.json({ ok: true, availability: v });
}));
// close / reopen a requirement ("help" listing). Pending responders are told.
r.patch('/listings/:id/closed', requireAuth, h(async (req, res) => {
  const l = await ownerOrStaff(req, res); if (!l) return;
  if (l.Type !== 'help') return res.status(400).json({ error: 'Only requirements can be closed' });
  const closed = req.body.closed === false ? 0 : 1;
  await query(`IF EXISTS (SELECT 1 FROM ListingExtra WHERE ListingId=@id) UPDATE ListingExtra SET IsClosed=@c, UpdatedAt=SYSUTCDATETIME() WHERE ListingId=@id
    ELSE INSERT INTO ListingExtra(ListingId,IsClosed) VALUES(@id,@c)`, { id: l.Id, c: closed });
  if (closed) for (const x of await query(`SELECT UserId FROM Responses WHERE ListingId=@id AND Status='pending'`, { id: l.Id })) notify(x.UserId, { title: 'Requirement closed', body: l.Name, link: `/listing/${l.Id}` });
  res.json({ ok: true, closed: !!closed });
}));

// ---- open requirements that match the categories I serve (providers use this to respond)
r.get('/requirements/for-me', requireAuth, h(async (req, res) => {
  const rows = await query(`SELECT ${SELECT_COLS} FROM Listings l ${JOINS}
    WHERE l.Type='help' AND l.Status='approved' AND ISNULL(e.IsClosed,0)=0 AND (l.CreatedBy IS NULL OR l.CreatedBy<>@u)
      AND e.Category IN (SELECT x.Category FROM ListingExtra x JOIN Listings m ON m.Id=x.ListingId WHERE m.CreatedBy=@u AND m.Type IN ('directory','agriculture') AND x.Category IS NOT NULL)
      AND (l.CreatedBy IS NULL OR NOT EXISTS (SELECT 1 FROM UserBlocks b WHERE (b.BlockerId=@u AND b.BlockedId=l.CreatedBy) OR (b.BlockerId=l.CreatedBy AND b.BlockedId=@u)))
    ORDER BY l.Id DESC OFFSET 0 ROWS FETCH NEXT 30 ROWS ONLY`, { u: req.user.id });
  const ctx = await viewerCtx(req.user);
  res.json(rows.map((x) => serialize(x, ctx)));
}));
export default r;
