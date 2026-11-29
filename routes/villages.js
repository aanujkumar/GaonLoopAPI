// Village management: add / search / duplicate check, profile info, gallery, nearby, corrections, claims, verification, local directory.
// A village is still a Listings row (Type='villages'), so every existing page keeps working. Extra data lives in VillageInfo.
import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { query } from '../db.js';
import { h, requireAuth, requireRole, isStaff } from '../middleware/auth.js';
import { notify, notifyStaff } from '../notify.js';
import { SELECT_COLS, JOINS, serialize, viewerCtx } from './listings.js';
import { imageUpload, hasValidSignature, clip, validUrlPath, UPLOAD_DIR } from '../lib.js';
import { STATES } from '../catalog.js';

const r = Router();
const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ');
const CORR_FIELDS = ['name', 'state', 'district', 'tehsil', 'pincode', 'population', 'location', 'about', 'other'];

async function getVillage(id) {
  const [v] = await query(`SELECT l.*, i.State, i.District, i.Tehsil, i.Pincode, i.Population, i.About, i.VerifiedAt, i.RepresentativeId, i.UpdatedAt InfoUpdated
    FROM Listings l LEFT JOIN VillageInfo i ON i.ListingId=l.Id WHERE l.Id=@id AND l.Type='villages'`, { id });
  return v;
}
const canManage = (u, v) => isStaff(u) || (u && v.RepresentativeId === u.id);

// Known states + districts + tehsils that already exist in the database (used for cascading selects; free text is also allowed)
r.get('/villages/meta', h(async (_q, res) => {
  const rows = await query(`SELECT DISTINCT i.State state, i.District district, i.Tehsil tehsil FROM VillageInfo i JOIN Listings l ON l.Id=i.ListingId WHERE l.Status='approved' AND i.State IS NOT NULL`);
  res.json({ states: STATES, places: rows });
}));

async function findDuplicates({ name, state, district, tehsil }) {
  const p = { n: norm(name).toLowerCase(), st: norm(state).toLowerCase(), d: norm(district).toLowerCase(), t: norm(tehsil).toLowerCase() };
  return query(`SELECT TOP 10 l.Id id, l.Name name, l.Status status, i.State state, i.District district, i.Tehsil tehsil FROM Listings l LEFT JOIN VillageInfo i ON i.ListingId=l.Id
    WHERE l.Type='villages' AND l.Status<>'rejected' AND LOWER(l.Name)=@n AND (
      (i.ListingId IS NOT NULL AND (@d='' OR LOWER(ISNULL(i.District,''))=@d OR i.District IS NULL) AND (@st='' OR LOWER(ISNULL(i.State,''))=@st OR i.State IS NULL)
        AND (@t='' OR i.Tehsil IS NULL OR LOWER(i.Tehsil)=@t))
      OR (i.ListingId IS NULL AND (@d='' OR LOWER(ISNULL(l.Detail,'')) LIKE '%' + @d + '%')))`, p);
}
r.get('/villages/check', h(async (req, res) => {
  const name = norm(req.query.name);
  if (name.length < 3) return res.json({ duplicates: [], similar: [] });
  const duplicates = await findDuplicates({ name, state: req.query.state, district: req.query.district, tehsil: req.query.tehsil });
  const similar = await query(`SELECT TOP 8 Id id, Name name, Detail detail FROM Listings WHERE Type='villages' AND Status='approved' AND Name LIKE @like ORDER BY Name`,
    { like: `${name.replace(/[%_[]/g, (c) => `[${c}]`)}%` });
  res.json({ duplicates, similar });
}));

r.post('/villages', requireAuth, h(async (req, res) => {
  const b = req.body, name = norm(b.name), state = norm(b.state), district = norm(b.district), tehsil = norm(b.tehsil);
  if (name.length < 3) return res.status(400).json({ error: 'Village name must be at least 3 characters' });
  if (!STATES.includes(state)) return res.status(400).json({ error: 'Select the state' });
  if (district.length < 3) return res.status(400).json({ error: 'Enter the district' });
  if (tehsil.length < 3) return res.status(400).json({ error: 'Enter the tehsil' });
  const pop = b.population === '' || b.population == null ? null : parseInt(b.population, 10);
  if (pop != null && (Number.isNaN(pop) || pop < 0 || pop > 5e6)) return res.status(400).json({ error: 'Enter a valid population' });
  const lat = b.lat === '' || b.lat == null ? null : Number(b.lat), lng = b.lng === '' || b.lng == null ? null : Number(b.lng);
  if ((lat != null && (Number.isNaN(lat) || Math.abs(lat) > 90)) || (lng != null && (Number.isNaN(lng) || Math.abs(lng) > 180))) return res.status(400).json({ error: 'Invalid map location' });
  if (b.pincode && !/^\d{6}$/.test(String(b.pincode))) return res.status(400).json({ error: 'Pincode must be 6 digits' });
  const dup = await findDuplicates({ name, state, district, tehsil });
  if (dup.length) return res.status(409).json({ error: `${dup[0].name} already exists${dup[0].district ? ' in ' + dup[0].district : ''}. Open it and use "Suggest a correction" or "Claim" instead.`, duplicate: dup[0] });
  const staff = isStaff(req.user);
  const detail = `${tehsil}, ${district} ${state}${pop != null ? ` · ${pop} people` : ''}`.slice(0, 300);
  const img = validUrlPath(b.img) || /^[a-z]+$/.test(b.img || '') ? b.img : 'village';
  const [ins] = await query(`INSERT INTO Listings(Type,Name,NameHi,Village,Detail,Tag,Img,Status,CreatedBy,Lat,Lng) OUTPUT INSERTED.Id VALUES('villages',@n,@h,@n,@d,'',@i,@s,@u,@lat,@lng)`,
    { n: name, h: clip(b.nameHi, 200) || null, d: detail, i: img, s: staff ? 'approved' : 'pending', u: req.user.id, lat, lng });
  await query(`INSERT INTO VillageInfo(ListingId,State,District,Tehsil,Pincode,Population,About) VALUES(@id,@st,@d,@t,@pin,@pop,@a)`,
    { id: ins.Id, st: state, d: district, t: tehsil, pin: b.pincode || null, pop, a: clip(b.about, 2000) || null });
  if (!staff) notifyStaff({ title: 'New village waiting for approval', body: `${name}, ${district}`, link: '/admin/listings' });
  res.json({ id: ins.Id, status: staff ? 'approved' : 'pending' });
}));

// Full village page payload
r.get('/villages/:id/info', h(async (req, res) => {
  const v = await getVillage(req.params.id);
  if (!v || (v.Status !== 'approved' && v.CreatedBy !== req.user?.id && !isStaff(req.user))) return res.status(404).json({ error: 'Village not found' });
  const uid = req.user?.id ?? null;
  const photos = await query(`SELECT p.Id id, p.Url url, p.Caption caption, p.Status status, u.Name uploader FROM VillagePhotos p JOIN Users u ON u.Id=p.UserId
    WHERE p.ListingId=@id AND (p.Status='approved' OR p.UserId=@u) ORDER BY p.Id DESC`, { id: v.Id, u: uid });
  let nearby = [];
  if (v.Lat != null && v.Lng != null) {
    nearby = await query(`SELECT TOP 8 x.Id id, x.Name name, x.Detail detail, x.Img img, x.d distanceKm FROM (
        SELECT l.Id, l.Name, l.Detail, l.Img, 12742*ASIN(SQRT(CASE WHEN hv.v>1 THEN 1 ELSE hv.v END)) d FROM Listings l
        CROSS APPLY (SELECT POWER(SIN(RADIANS(l.Lat-@lat)/2),2)+COS(RADIANS(@lat))*COS(RADIANS(l.Lat))*POWER(SIN(RADIANS(l.Lng-@lng)/2),2) v) hv
        WHERE l.Type='villages' AND l.Status='approved' AND l.Id<>@id AND l.Lat IS NOT NULL AND l.Lng IS NOT NULL) x WHERE x.d<=50 ORDER BY x.d`, { id: v.Id, lat: v.Lat, lng: v.Lng });
  }
  let nearbyBasis = nearby.length ? 'distance' : '';
  if (!nearby.length && v.District) {
    nearby = await query(`SELECT TOP 8 l.Id id, l.Name name, l.Detail detail, l.Img img FROM Listings l JOIN VillageInfo i ON i.ListingId=l.Id
      WHERE l.Type='villages' AND l.Status='approved' AND l.Id<>@id AND i.District=@d AND ISNULL(i.State,'')=ISNULL(@s,'') ORDER BY l.Name`, { id: v.Id, d: v.District, s: v.State });
    if (nearby.length) nearbyBasis = 'district';
  }
  let myClaim = null;
  if (uid) myClaim = (await query('SELECT Status status FROM VillageClaims WHERE ListingId=@l AND UserId=@u', { l: v.Id, u: uid }))[0]?.status || null;
  const [counts] = await query(`SELECT (SELECT COUNT(*) FROM Listings WHERE Village=@n AND Status='approved' AND Type IN ('directory','health','education')) directory,
    (SELECT COUNT(*) FROM Posts WHERE Village=@n AND Status='published') posts, (SELECT COUNT(*) FROM Complaints WHERE Village=@n) complaints`, { n: v.Name });
  res.json({ id: v.Id, name: v.Name, nameHi: v.NameHi || '', status: v.Status, verified: v.Tag === 'Verified', verifiedAt: v.VerifiedAt || null, state: v.State || '', district: v.District || '', tehsil: v.Tehsil || '',
    pincode: v.Pincode || '', population: v.Population, about: v.About || '', lat: v.Lat, lng: v.Lng, hasInfo: v.State != null || v.District != null, updatedAt: v.InfoUpdated || v.CreatedAt,
    hasRepresentative: !!v.RepresentativeId, isRepresentative: !!uid && v.RepresentativeId === uid, canManage: canManage(req.user, { RepresentativeId: v.RepresentativeId }),
    photos, nearby, nearbyBasis, myClaim, counts });
}));

r.put('/villages/:id/info', requireAuth, h(async (req, res) => {
  const v = await getVillage(req.params.id);
  if (!v) return res.status(404).json({ error: 'Village not found' });
  if (!canManage(req.user, v)) return res.status(403).json({ error: 'Only staff or the approved village representative can edit this. Suggest a correction instead.' });
  const b = req.body, pop = b.population === '' || b.population == null ? null : parseInt(b.population, 10);
  if (pop != null && (Number.isNaN(pop) || pop < 0)) return res.status(400).json({ error: 'Enter a valid population' });
  const lat = b.lat === '' || b.lat == null ? v.Lat : Number(b.lat), lng = b.lng === '' || b.lng == null ? v.Lng : Number(b.lng);
  if ((lat != null && (Number.isNaN(lat) || Math.abs(lat) > 90)) || (lng != null && (Number.isNaN(lng) || Math.abs(lng) > 180))) return res.status(400).json({ error: 'Invalid map location' });
  if (b.state && !STATES.includes(b.state)) return res.status(400).json({ error: 'Select a valid state' });
  if (b.pincode && !/^\d{6}$/.test(String(b.pincode))) return res.status(400).json({ error: 'Pincode must be 6 digits' });
  const p = { id: v.Id, st: norm(b.state) || null, d: norm(b.district) || null, t: norm(b.tehsil) || null, pin: b.pincode || null, pop, a: clip(b.about, 2000) || null };
  await query(`IF EXISTS (SELECT 1 FROM VillageInfo WHERE ListingId=@id) UPDATE VillageInfo SET State=@st,District=@d,Tehsil=@t,Pincode=@pin,Population=@pop,About=@a,UpdatedAt=SYSUTCDATETIME() WHERE ListingId=@id
    ELSE INSERT INTO VillageInfo(ListingId,State,District,Tehsil,Pincode,Population,About) VALUES(@id,@st,@d,@t,@pin,@pop,@a)`, p);
  await query('UPDATE Listings SET Lat=@lat, Lng=@lng WHERE Id=@id', { id: v.Id, lat, lng });
  res.json({ ok: true });
}));

// ---- gallery (uploads wait for staff / representative approval unless uploaded by them)
r.post('/villages/:id/photos', requireAuth, imageUpload('image'), h(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file received' });
  if (!hasValidSignature(req.file)) return res.status(400).json({ error: 'File is not a valid image' });
  const v = await getVillage(req.params.id);
  if (!v || v.Status !== 'approved') { fs.unlink(req.file.path, () => {}); return res.status(404).json({ error: 'Village not found' }); }
  const auto = canManage(req.user, v);
  await query('INSERT INTO VillagePhotos(ListingId,UserId,Url,Caption,Status) VALUES(@l,@u,@url,@c,@s)', { l: v.Id, u: req.user.id, url: `/uploads/${req.file.filename}`, c: clip(req.body.caption, 200) || null, s: auto ? 'approved' : 'pending' });
  if (!auto) notifyStaff({ title: 'Village photo waiting for approval', body: v.Name, link: '/admin/villages' });
  res.json({ ok: true, status: auto ? 'approved' : 'pending' });
}));
r.delete('/villages/photos/:photoId', requireAuth, h(async (req, res) => {
  const [p] = await query('SELECT p.*, i.RepresentativeId FROM VillagePhotos p LEFT JOIN VillageInfo i ON i.ListingId=p.ListingId WHERE p.Id=@id', { id: req.params.photoId });
  if (!p) return res.status(404).json({ error: 'Not found' });
  if (p.UserId !== req.user.id && !canManage(req.user, p)) return res.status(403).json({ error: 'Not allowed' });
  await query('DELETE FROM VillagePhotos WHERE Id=@id', { id: p.Id });
  res.json({ ok: true });
}));

// ---- corrections & claims
r.post('/villages/:id/corrections', requireAuth, h(async (req, res) => {
  const field = req.body.field, text = clip(req.body.suggestion, 500);
  if (!CORR_FIELDS.includes(field) || text.length < 3) return res.status(400).json({ error: 'Choose what is wrong and write the correct information' });
  const v = await getVillage(req.params.id);
  if (!v) return res.status(404).json({ error: 'Village not found' });
  await query('INSERT INTO VillageCorrections(ListingId,UserId,Field,Suggestion) VALUES(@l,@u,@f,@s)', { l: v.Id, u: req.user.id, f: field, s: text });
  notifyStaff({ title: 'Village correction suggested', body: `${v.Name}: ${field}`, link: '/admin/villages' });
  res.json({ ok: true });
}));
r.post('/villages/:id/claims', requireAuth, h(async (req, res) => {
  const v = await getVillage(req.params.id);
  if (!v || v.Status !== 'approved') return res.status(404).json({ error: 'Village not found' });
  if (v.RepresentativeId) return res.status(409).json({ error: 'This village already has an approved representative' });
  const msg = clip(req.body.message, 500);
  if (msg.length < 10) return res.status(400).json({ error: 'Tell us who you are (for example sarpanch, ward member, teacher) in 10+ characters' });
  if ((await query('SELECT 1 x FROM VillageClaims WHERE ListingId=@l AND UserId=@u', { l: v.Id, u: req.user.id })).length) return res.status(409).json({ error: 'You already sent a claim for this village' });
  await query('INSERT INTO VillageClaims(ListingId,UserId,Message) VALUES(@l,@u,@m)', { l: v.Id, u: req.user.id, m: msg });
  notifyStaff({ title: 'Village claim request', body: `${req.user.name} → ${v.Name}`, link: '/admin/villages' });
  res.json({ ok: true });
}));

// ---- verification (staff): toggles the existing "Verified" tag on the village
r.patch('/villages/:id/verify', requireRole('admin', 'moderator'), h(async (req, res) => {
  const v = await getVillage(req.params.id);
  if (!v) return res.status(404).json({ error: 'Village not found' });
  const on = req.body.verified !== false;
  await query(`UPDATE Listings SET Tag=@t WHERE Id=@id`, { t: on ? 'Verified' : '', id: v.Id });
  await query(`IF EXISTS (SELECT 1 FROM VillageInfo WHERE ListingId=@id) UPDATE VillageInfo SET VerifiedAt=@at, VerifiedBy=@by WHERE ListingId=@id
    ELSE INSERT INTO VillageInfo(ListingId,VerifiedAt,VerifiedBy) VALUES(@id,@at,@by)`, { id: v.Id, at: on ? new Date() : null, by: on ? req.user.id : null });
  res.json({ ok: true, verified: on });
}));

// ---- staff review queue
r.get('/admin/village-queue', requireRole('admin', 'moderator'), h(async (_q, res) => {
  res.json({
    photos: await query(`SELECT p.Id id, p.Url url, p.Caption caption, l.Name village, u.Name uploader FROM VillagePhotos p JOIN Listings l ON l.Id=p.ListingId JOIN Users u ON u.Id=p.UserId WHERE p.Status='pending' ORDER BY p.Id`),
    corrections: await query(`SELECT c.Id id, c.Field field, c.Suggestion suggestion, l.Name village, l.Id villageId, u.Name by FROM VillageCorrections c JOIN Listings l ON l.Id=c.ListingId JOIN Users u ON u.Id=c.UserId WHERE c.Status='pending' ORDER BY c.Id`),
    claims: await query(`SELECT c.Id id, c.Message message, l.Name village, l.Id villageId, u.Name by, u.Email email FROM VillageClaims c JOIN Listings l ON l.Id=c.ListingId JOIN Users u ON u.Id=c.UserId WHERE c.Status='pending' ORDER BY c.Id`),
  });
}));
const decide = (table, after) => h(async (req, res) => {
  const st = req.body.status;
  if (!['approved', 'rejected'].includes(st)) return res.status(400).json({ error: 'Invalid status' });
  const [row] = await query(`SELECT * FROM ${table} WHERE Id=@id AND Status='pending'`, { id: req.params.id });
  if (!row) return res.status(404).json({ error: 'Not found or already decided' });
  await query(`UPDATE ${table} SET Status=@s${table === 'VillagePhotos' ? '' : ', ReviewedBy=@by'} WHERE Id=@id`, { s: st, by: req.user.id, id: row.Id });
  if (after) await after(row, st, req);
  res.json({ ok: true });
});
r.patch('/admin/village-photos/:id', requireRole('admin', 'moderator'), decide('VillagePhotos', (row, st) => st === 'rejected' && fs.unlink(path.join(UPLOAD_DIR, path.basename(row.Url)), () => {})));
r.patch('/admin/village-corrections/:id', requireRole('admin', 'moderator'), decide('VillageCorrections', (row, st) =>
  notify(row.UserId, { title: st === 'approved' ? '✅ Your village correction was accepted' : 'Village correction not accepted', link: `/village/${row.ListingId}` })));
r.patch('/admin/village-claims/:id', requireRole('admin', 'moderator'), decide('VillageClaims', async (row, st) => {
  if (st === 'approved') {
    await query(`IF EXISTS (SELECT 1 FROM VillageInfo WHERE ListingId=@l) UPDATE VillageInfo SET RepresentativeId=@u WHERE ListingId=@l ELSE INSERT INTO VillageInfo(ListingId,RepresentativeId) VALUES(@l,@u)`, { l: row.ListingId, u: row.UserId });
    await query(`UPDATE VillageClaims SET Status='rejected' WHERE ListingId=@l AND Status='pending' AND Id<>@id`, { l: row.ListingId, id: row.Id });
  }
  notify(row.UserId, { title: st === 'approved' ? '✅ You are now the village representative' : 'Village claim not approved', link: `/village/${row.ListingId}` });
}));

// ---- local directory: approved directory / health / education listings of this village, grouped on the client by category
r.get('/villages/:id/directory', h(async (req, res) => {
  const v = await getVillage(req.params.id);
  if (!v) return res.status(404).json({ error: 'Village not found' });
  const rows = await query(`SELECT ${SELECT_COLS} FROM Listings l ${JOINS} WHERE l.Village=@n AND l.Status='approved' AND l.Type IN ('directory','health','education') ORDER BY ISNULL(e.Category,'zz'), l.Name`, { n: v.Name });
  const ctx = await viewerCtx(req.user);
  res.json(rows.map((x) => ({ ...serialize(x, ctx), verified: x.Tag === 'Verified' })));
}));
export default r;
