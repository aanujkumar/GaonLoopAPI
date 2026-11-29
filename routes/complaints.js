// Village problem reporting with tracking. GaonLoop does NOT forward these to any government system: statuses are set by GaonLoop staff / the village representative.
import { Router } from 'express';
import { query } from '../db.js';
import { h, requireAuth, isStaff, limiter } from '../middleware/auth.js';
import { notify, notifyStaff } from '../notify.js';
import { clip, validUrlPath } from '../lib.js';
import { COMPLAINT_CATEGORIES, COMPLAINT_STATUSES } from '../catalog.js';

const r = Router();
const ref = (id) => `GL-C-${String(id).padStart(6, '0')}`;
const SEL = `SELECT c.*, u.Name ReporterName, (SELECT TOP 1 Url FROM ComplaintImages WHERE ComplaintId=c.Id ORDER BY Id) Cover, (SELECT COUNT(*) FROM ComplaintImages WHERE ComplaintId=c.Id) ImgCount
  FROM Complaints c JOIN Users u ON u.Id=c.UserId`;
const shape = (x, user) => ({ id: x.Id, ref: ref(x.Id), village: x.Village, category: x.Category, title: x.Title, description: x.Description || '', locationText: x.LocationText || '', lat: x.Lat, lng: x.Lng,
  status: x.Status, createdAt: x.CreatedAt, updatedAt: x.UpdatedAt, cover: x.Cover || '', imageCount: x.ImgCount, mine: x.UserId === user?.id, reporter: isStaff(user) ? x.ReporterName : undefined });
async function canUpdate(user, c) {
  if (isStaff(user)) return true;
  if (!user) return false;
  return (await query(`SELECT 1 x FROM VillageInfo i JOIN Listings l ON l.Id=i.ListingId WHERE l.Type='villages' AND l.Name=@v AND i.RepresentativeId=@u`, { v: c.Village, u: user.id })).length > 0;
}

r.post('/complaints', requireAuth, limiter(15, 3600000), h(async (req, res) => {
  const b = req.body, village = clip(b.village, 100), title = clip(b.title, 200), desc = clip(b.description, 2000);
  if (!COMPLAINT_CATEGORIES[b.category]) return res.status(400).json({ error: 'Choose the problem type' });
  if (village.length < 3) return res.status(400).json({ error: 'Choose the village' });
  if (title.length < 5) return res.status(400).json({ error: 'Write a short title (5+ characters)' });
  if (desc.length < 10) return res.status(400).json({ error: 'Describe the problem (10+ characters)' });
  const lat = b.lat === '' || b.lat == null ? null : Number(b.lat), lng = b.lng === '' || b.lng == null ? null : Number(b.lng);
  if ((lat != null && (Number.isNaN(lat) || Math.abs(lat) > 90)) || (lng != null && (Number.isNaN(lng) || Math.abs(lng) > 180))) return res.status(400).json({ error: 'Invalid location' });
  const [c] = await query('INSERT INTO Complaints(UserId,Village,Category,Title,Description,LocationText,Lat,Lng) OUTPUT INSERTED.Id VALUES(@u,@v,@c,@t,@d,@l,@lat,@lng)',
    { u: req.user.id, v: village, c: b.category, t: title, d: desc, l: clip(b.locationText, 300) || null, lat, lng });
  for (const url of (Array.isArray(b.images) ? b.images : []).filter(validUrlPath).slice(0, 4)) await query('INSERT INTO ComplaintImages(ComplaintId,Url) VALUES(@c,@u)', { c: c.Id, u: url });
  await query(`INSERT INTO ComplaintUpdates(ComplaintId,Status,Note,ByUserId) VALUES(@c,'submitted','Complaint submitted on GaonLoop',@u)`, { c: c.Id, u: req.user.id });
  notifyStaff({ title: `New village problem: ${COMPLAINT_CATEGORIES[b.category].en}`, body: `${village} · ${title}`, link: `/complaints/${c.Id}` });
  res.json({ id: c.Id, ref: ref(c.Id) });
}));

// Public list shows the problem and its status, never the reporter's name (staff see it)
r.get('/complaints', h(async (req, res) => {
  const q = req.query, page = Math.max(1, parseInt(q.page, 10) || 1), size = Math.min(30, Math.max(1, parseInt(q.pageSize, 10) || 12));
  const p = { village: q.village || '', cat: COMPLAINT_CATEGORIES[q.category] ? q.category : '', st: COMPLAINT_STATUSES.includes(q.status) ? q.status : '', me: req.user?.id ?? null, mine: q.mine === '1' && req.user ? 1 : 0 };
  const where = `(@village='' OR c.Village=@village) AND (@cat='' OR c.Category=@cat) AND (@st='' OR c.Status=@st) AND (@mine=0 OR c.UserId=@me)`;
  const [{ n }] = await query(`SELECT COUNT(*) n FROM Complaints c WHERE ${where}`, p);
  const rows = await query(`${SEL} WHERE ${where} ORDER BY c.Id DESC OFFSET @off ROWS FETCH NEXT @size ROWS ONLY`, { ...p, off: (page - 1) * size, size });
  const [s] = await query(`SELECT SUM(CASE WHEN Status IN ('submitted','under_review','in_progress') THEN 1 ELSE 0 END) open, SUM(CASE WHEN Status='resolved' THEN 1 ELSE 0 END) resolved FROM Complaints c WHERE (@village='' OR c.Village=@village)`, p);
  res.json({ items: rows.map((x) => shape(x, req.user)), total: n, page, pages: Math.max(1, Math.ceil(n / size)), open: s.open || 0, resolved: s.resolved || 0 });
}));
r.get('/complaints/:id', h(async (req, res) => {
  const [x] = await query(`${SEL} WHERE c.Id=@id`, { id: req.params.id });
  if (!x) return res.status(404).json({ error: 'Complaint not found' });
  const images = (await query('SELECT Url url FROM ComplaintImages WHERE ComplaintId=@id ORDER BY Id', { id: x.Id })).map((i) => i.url);
  const timeline = await query(`SELECT u.Status status, u.Note note, u.CreatedAt createdAt, CASE WHEN s.Role IN ('admin','moderator') THEN 'GaonLoop staff' WHEN u.ByUserId=@owner THEN 'Reporter' ELSE 'Village representative' END by
    FROM ComplaintUpdates u LEFT JOIN Users s ON s.Id=u.ByUserId WHERE u.ComplaintId=@id ORDER BY u.Id`, { id: x.Id, owner: x.UserId });
  res.json({ ...shape(x, req.user), images, timeline, canUpdate: await canUpdate(req.user, x) });
}));
r.patch('/complaints/:id/status', requireAuth, h(async (req, res) => {
  const { status } = req.body, note = clip(req.body.note, 500);
  if (!COMPLAINT_STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const [c] = await query('SELECT * FROM Complaints WHERE Id=@id', { id: req.params.id });
  if (!c) return res.status(404).json({ error: 'Not found' });
  if (!(await canUpdate(req.user, c))) return res.status(403).json({ error: 'Only GaonLoop staff or the village representative can update status' });
  if (status === 'rejected' && note.length < 5) return res.status(400).json({ error: 'Give a short reason when rejecting' });
  await query('UPDATE Complaints SET Status=@s, UpdatedAt=SYSUTCDATETIME() WHERE Id=@id', { s: status, id: c.Id });
  await query('INSERT INTO ComplaintUpdates(ComplaintId,Status,Note,ByUserId) VALUES(@c,@s,@n,@u)', { c: c.Id, s: status, n: note || null, u: req.user.id });
  if (c.UserId !== req.user.id) notify(c.UserId, { title: `Your complaint ${ref(c.Id)}: ${status.replace('_', ' ')}`, body: c.Title, link: `/complaints/${c.Id}` });
  res.json({ ok: true });
}));
// the reporter can add a follow-up note, or withdraw a complaint nobody has looked at yet
r.post('/complaints/:id/notes', requireAuth, h(async (req, res) => {
  const note = clip(req.body.note, 500);
  const [c] = await query('SELECT * FROM Complaints WHERE Id=@id', { id: req.params.id });
  if (!c || c.UserId !== req.user.id) return res.status(404).json({ error: 'Not found' });
  if (note.length < 3) return res.status(400).json({ error: 'Write your note' });
  await query('INSERT INTO ComplaintUpdates(ComplaintId,Status,Note,ByUserId) VALUES(@c,@s,@n,@u)', { c: c.Id, s: c.Status, n: note, u: req.user.id });
  res.json({ ok: true });
}));
r.delete('/complaints/:id', requireAuth, h(async (req, res) => {
  const [c] = await query('SELECT * FROM Complaints WHERE Id=@id', { id: req.params.id });
  if (!c) return res.status(404).json({ error: 'Not found' });
  if (!(c.UserId === req.user.id && c.Status === 'submitted') && req.user.role !== 'admin') return res.status(403).json({ error: 'Only an unreviewed complaint can be withdrawn by its reporter' });
  await query('DELETE FROM Complaints WHERE Id=@id', { id: c.Id });
  res.json({ ok: true });
}));
export default r;
