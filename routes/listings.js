import { Router } from 'express';
import { query } from '../db.js';
import { h, requireAuth, isStaff } from '../middleware/auth.js';
import { notify, notifyStaff } from '../notify.js';
import { ENTITIES } from '../seed.js';
import { parseExtra, saveExtra } from '../extras.js';

const r = Router();
const TYPES = Object.keys(ENTITIES);
const PERSONAL = ['jobs', 'help', 'marketplace', 'problems']; // posted by individuals: their contact is private until they accept a request
const STATUSES = ['approved', 'pending', 'rejected'];
const COLS = { name: 'Name', nameHi: 'NameHi', village: 'Village', detail: 'Detail', tag: 'Tag', img: 'Img', phone: 'Phone',
  address: 'Address', lat: 'Lat', lng: 'Lng', rating: 'Rating', reviews: 'Reviews', placeId: 'PlaceId' };
// Extra columns come from migration 001 (ListingExtra + review statistics); all joins are 1:1 so row counts never change.
export const SELECT_COLS = `l.*, u.Phone OwnerPhone, u.Name OwnerName, u.PhotoUrl OwnerPhoto, u.PhoneVerified OwnerMobileV, u.IdentityVerified OwnerIdV,
  u.ProviderVerified OwnerProvV, u.ShowBadges OwnerShowBadges, e.Category XCategory, e.Subcategory XSub, e.Description XDesc, e.Price XPrice, e.PriceUnit XUnit,
  e.Availability XAvail, e.ItemCondition XCond, e.BookingMode XBook, e.Budget XBudget, e.NeededBy XNeeded, e.ContactPref XPref, e.IsClosed XClosed, e.UpdatedAt XUpdated,
  rs.Avg RAvg, rs.Cnt RCnt`;
export const JOINS = `LEFT JOIN Users u ON u.Id=l.CreatedBy LEFT JOIN ListingExtra e ON e.ListingId=l.Id
  LEFT JOIN (SELECT ListingId, AVG(CAST(Overall AS FLOAT)) Avg, COUNT(*) Cnt FROM ListingReviews WHERE Status='published' GROUP BY ListingId) rs ON rs.ListingId=l.Id`;
const BASE = `SELECT ${SELECT_COLS} FROM Listings l ${JOINS}`;
const OWNER_PUBLIC = ['marketplace', 'directory', 'agriculture', 'health', 'education']; // types where the seller / provider profile is shown
const VISIBLE = `(@staff=1 OR l.Status='approved' OR l.CreatedBy=@uid)`;

// What this viewer has sent/unlocked, used to decide who sees which contact number
export async function viewerCtx(user) {
  const ctx = { user, unlocked: new Set(), responses: new Map() };
  if (user) for (const x of await query('SELECT ListingId,Status FROM Responses WHERE UserId=@u', { u: user.id })) {
    ctx.responses.set(x.ListingId, x.Status);
    if (x.Status === 'accepted') ctx.unlocked.add(x.ListingId);
  }
  return ctx;
}

// PRIVACY: contact numbers are only returned to the owner, staff, or someone the owner accepted.
export function serialize(x, ctx) {
  const mine = !!ctx.user && x.CreatedBy === ctx.user.id, staff = isStaff(ctx.user);
  const real = x.Phone || x.OwnerPhone || '';
  const restricted = PERSONAL.includes(x.Type) && x.CreatedBy != null;
  let phone = '', phoneLocked = '';
  if (mine || staff) phone = real;
  else if (!ctx.user) phoneLocked = real || restricted ? 'login' : '';
  else if (!restricted) phone = real;
  else if (ctx.unlocked.has(x.Id)) phone = real;
  else phoneLocked = 'request';
  return { id: x.Id, type: x.Type, name: x.Name, nameHi: x.NameHi || '', village: x.Village || '', detail: x.Detail || '', tag: x.Tag || '',
    img: x.Img || 'field', status: x.Status, mine, phone, phoneLocked, address: x.Address || '', lat: x.Lat, lng: x.Lng,
    rating: x.Rating, reviews: x.Reviews, placeId: x.PlaceId || '', myResponse: ctx.responses.get(x.Id) || null, createdAt: x.CreatedAt,
    // ---- additive fields (migration 001) ----
    category: x.XCategory || '', subcategory: x.XSub || '', description: x.XDesc || '', price: x.XPrice != null ? Number(x.XPrice) : null, priceUnit: x.XUnit || '',
    availability: x.XAvail || '', condition: x.XCond || '', bookingMode: x.XBook || '', budget: x.XBudget != null ? Number(x.XBudget) : null,
    neededBy: x.XNeeded || null, contactPref: x.XPref || '', closed: !!x.XClosed, updatedAt: x.XUpdated || x.CreatedAt,
    avgRating: x.RAvg != null ? Math.round(x.RAvg * 10) / 10 : null, reviewCount: x.RCnt || 0, distanceKm: x.DistanceKm != null ? Math.round(x.DistanceKm * 10) / 10 : null,
    owner: x.CreatedBy && OWNER_PUBLIC.includes(x.Type) ? { id: x.CreatedBy, name: x.OwnerName, photoUrl: x.OwnerPhoto || '',
      badges: x.OwnerShowBadges === false ? null : { mobile: !!x.OwnerMobileV, identity: !!x.OwnerIdV, provider: !!x.OwnerProvV } } : null };
}
async function fetchOne(id, user) {
  const [x] = await query(`${BASE} WHERE l.Id=@id`, { id });
  return x ? serialize(x, await viewerCtx(user)) : null;
}

function clean(b) {
  const o = {};
  for (const k of Object.keys(COLS)) {
    if (b[k] === undefined) continue;
    let v = b[k];
    if (['lat', 'lng', 'rating'].includes(k)) v = v === '' || v === null ? null : Number(v);
    else if (k === 'reviews') v = v === '' || v === null ? null : parseInt(v, 10);
    else v = String(v ?? '').trim();
    o[k] = Number.isNaN(v) ? null : v;
  }
  return o;
}
function validate(d, full) {
  if ((full || d.name !== undefined) && (!d.name || d.name.length < 3)) return 'Name must be at least 3 characters';
  if (d.phone && !/^[+\d][\d\s-]{6,17}$/.test(d.phone)) return 'Enter a valid phone number';
  if (d.rating != null && (d.rating < 0 || d.rating > 5)) return 'Rating must be between 0 and 5';
  if (d.img && !/^([a-z]+|\/uploads\/[\w.-]+)$/.test(d.img)) return 'Invalid image';
  return null;
}

// Bulk list for home widgets / dashboards (latest 400 visible rows)
r.get('/', h(async (req, res) => {
  const rows = await query(`${BASE} WHERE ${VISIBLE} ORDER BY CASE WHEN l.Type='villages' THEN l.Id END ASC, l.Id DESC OFFSET 0 ROWS FETCH NEXT 400 ROWS ONLY`,
    { staff: isStaff(req.user) ? 1 : 0, uid: req.user?.id ?? null });
  const ctx = await viewerCtx(req.user);
  res.json(rows.map((x) => serialize(x, ctx)));
}));

// Server-side search: ?type=&q=&tag=&village=&minRating=&sort=newest|oldest|name|rating|reviews&page=&pageSize=&status=&mine=1
r.get('/search', h(async (req, res) => {
  const q = req.query, staff = isStaff(req.user);
  const page = Math.max(1, parseInt(q.page, 10) || 1), size = Math.min(48, Math.max(1, parseInt(q.pageSize, 10) || 12));
  let status = STATUSES.includes(q.status) || q.status === 'all' ? q.status : 'approved';
  if (!staff && q.mine !== '1') status = 'approved';
  const text = String(q.q || '').trim();
  const order = { newest: 'l.Id DESC', oldest: 'l.Id ASC', name: 'l.Name ASC, l.Id DESC', reviews: 'l.Reviews DESC, l.Id DESC',
    rating: 'CASE WHEN l.Rating IS NULL THEN 1 ELSE 0 END, l.Rating DESC, l.Reviews DESC, l.Id DESC' }[q.sort] || 'l.Id DESC';
  const where = `l.Type=@type AND ${VISIBLE} AND (@status='all' OR l.Status=@status)
    AND (@q='' OR l.Name LIKE @like OR l.NameHi LIKE @like OR l.Village LIKE @like OR l.Detail LIKE @like)
    AND (@tag='' OR l.Tag=@tag) AND (@village='' OR l.Village=@village) AND (@minRating=0 OR l.Rating>=@minRating) AND (@mine=0 OR l.CreatedBy=@uid)`;
  const p = { type: q.type || '', staff: staff ? 1 : 0, uid: req.user?.id ?? null, status, q: text, like: `%${text.replace(/[%_[]/g, (c) => `[${c}]`)}%`,
    tag: q.tag || '', village: q.village || '', minRating: Number(q.minRating) || 0, mine: q.mine === '1' && req.user ? 1 : 0 };
  const [{ n }] = await query(`SELECT COUNT(*) n FROM Listings l WHERE ${where}`, p);
  const rows = await query(`${BASE} WHERE ${where} ORDER BY ${order} OFFSET @off ROWS FETCH NEXT @size ROWS ONLY`, { ...p, off: (page - 1) * size, size });
  const ctx = await viewerCtx(req.user);
  res.json({ items: rows.map((x) => serialize(x, ctx)), total: n, page, pageSize: size, pages: Math.max(1, Math.ceil(n / size)) });
}));

r.get('/:id', h(async (req, res) => {
  const row = await fetchOne(req.params.id, req.user);
  if (!row || (row.status !== 'approved' && !row.mine && !isStaff(req.user))) return res.status(404).json({ error: 'Listing not found' });
  res.json(row);
}));

r.post('/', requireAuth, h(async (req, res) => {
  const { type } = req.body, staff = isStaff(req.user);
  if (!TYPES.includes(type)) return res.status(400).json({ error: 'Unknown type' });
  if (!staff && !(PERSONAL.includes(type) || (req.user.role === 'business' && type === 'directory') || (['directory', 'agriculture'].includes(type) && req.user.providerVerified))) return res.status(403).json({ error: 'Only admin or moderator can add this type' });
  const d = clean(req.body), err = validate(d, true);
  if (err) return res.status(400).json({ error: err });
  const px = parseExtra(req.body, type);
  if (px.error) return res.status(400).json({ error: px.error });
  const status = staff ? (STATUSES.includes(req.body.status) ? req.body.status : 'approved') : 'pending';
  const keys = Object.keys(d);
  const [ins] = await query(`INSERT INTO Listings(Type,Status,CreatedBy,${keys.map((k) => COLS[k])}) OUTPUT INSERTED.Id
    VALUES(@type,@status,@cb,${keys.map((k) => '@' + k)})`, { type, status, cb: req.user.id, ...d });
  if (px.extra || px.images) await saveExtra(ins.Id, px);
  if (status === 'pending') notifyStaff({ title: 'New listing waiting for approval', body: `${d.name} (${type}) by ${req.user.name}`, link: '/admin/listings' });
  res.json(await fetchOne(ins.Id, req.user));
}));

r.put('/:id', requireAuth, h(async (req, res) => {
  const [cur] = await query('SELECT * FROM Listings WHERE Id=@id', { id: req.params.id });
  const staff = isStaff(req.user);
  if (!cur) return res.status(404).json({ error: 'Not found' });
  if (!staff && cur.CreatedBy !== req.user.id) return res.status(403).json({ error: 'Not your listing' });
  const d = clean(req.body), err = validate(d, false);
  if (err) return res.status(400).json({ error: err });
  const px = parseExtra(req.body, cur.Type);
  if (px.error) return res.status(400).json({ error: px.error });
  // Staff decides status; edits by owners go back to "pending" for re-approval
  const status = staff ? (STATUSES.includes(req.body.status) ? req.body.status : cur.Status) : 'pending';
  const keys = Object.keys(d);
  await query(`UPDATE Listings SET Status=@status${keys.map((k) => `,${COLS[k]}=@${k}`).join('')} WHERE Id=@id`, { id: req.params.id, status, ...d });
  await saveExtra(req.params.id, px); // also refreshes "last updated"
  if (staff && status !== cur.Status && cur.CreatedBy && cur.CreatedBy !== req.user.id) {
    notify(cur.CreatedBy, { title: status === 'approved' ? '✅ Your listing is approved' : status === 'rejected' ? '❌ Your listing was rejected' : 'Listing status changed',
      body: d.name || cur.Name, link: status === 'approved' ? `/listing/${cur.Id}` : '/my-requests' });
  }
  if (!staff) notifyStaff({ title: 'Listing edited, needs re-approval', body: d.name || cur.Name, link: '/admin/listings' });
  res.json(await fetchOne(req.params.id, req.user));
}));

r.delete('/:id', requireAuth, h(async (req, res) => {
  const [cur] = await query('SELECT CreatedBy FROM Listings WHERE Id=@id', { id: req.params.id });
  if (!cur) return res.status(404).json({ error: 'Not found' });
  if (req.user.role !== 'admin' && cur.CreatedBy !== req.user.id) return res.status(403).json({ error: 'Only admin can delete this' });
  await query('DELETE FROM Listings WHERE Id=@id', { id: req.params.id });
  res.json({ ok: true });
}));
export default r;
