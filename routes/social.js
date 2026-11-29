// Contact requests (responses), in-app notifications
import { Router } from 'express';
import { query } from '../db.js';
import { h, requireAuth, isStaff } from '../middleware/auth.js';
import { notify, notifyStaff } from '../notify.js';
import { isBlockedBetween } from '../lib.js';

const r = Router();
const TITLES = { jobs: 'New job application', help: 'Someone can help you', marketplace: 'A buyer is interested', problems: 'Someone responded to your report' };

// Send a contact request (apply / I can help / I am interested). The sender shares their mobile with the listing owner only.
r.post('/listings/:id/respond', requireAuth, h(async (req, res) => {
  const { name = '', mobile = '', message = '' } = req.body;
  if (name.trim().length < 3 || !/^\d{10}$/.test(mobile)) return res.status(400).json({ error: 'Name (3+ letters) and a 10 digit mobile are required' });
  const [l] = await query(`SELECT * FROM Listings WHERE Id=@id AND Status='approved'`, { id: req.params.id });
  if (!l) return res.status(404).json({ error: 'Listing not found' });
  if (l.CreatedBy === req.user.id) return res.status(400).json({ error: 'This is your own listing' });
  if ((await query('SELECT 1 x FROM ListingExtra WHERE ListingId=@l AND IsClosed=1', { l: l.Id })).length) return res.status(400).json({ error: 'This requirement is closed' });
  if (l.CreatedBy && (await isBlockedBetween(l.CreatedBy, req.user.id))) return res.status(403).json({ error: 'You cannot contact this user' });
  if ((await query('SELECT 1 x FROM Responses WHERE ListingId=@l AND UserId=@u', { l: l.Id, u: req.user.id })).length) return res.status(409).json({ error: 'You already sent a request for this listing' });
  await query('INSERT INTO Responses(ListingId,UserId,Name,Mobile,Message) VALUES(@l,@u,@n,@m,@msg)',
    { l: l.Id, u: req.user.id, n: name.trim(), m: mobile, msg: message.trim().slice(0, 300) });
  const payload = { title: TITLES[l.Type] || 'New enquiry', body: `${name.trim()} · ${l.Name}`, link: '/inbox' };
  if (l.CreatedBy) notify(l.CreatedBy, payload); else notifyStaff(payload);
  res.json({ ok: true, status: 'pending' });
}));

// box=received (requests to my listings) | sent (my requests)
r.get('/responses', requireAuth, h(async (req, res) => {
  if (req.query.box === 'sent') {
    const rows = await query(`SELECT s.Id, s.Status, s.Message, s.CreatedAt, l.Id ListingId, l.Name ListingName, l.Type,
      CASE WHEN s.Status='accepted' THEN COALESCE(l.Phone, o.Phone) END ContactPhone
      FROM Responses s JOIN Listings l ON l.Id=s.ListingId LEFT JOIN Users o ON o.Id=l.CreatedBy WHERE s.UserId=@u ORDER BY s.Id DESC`, { u: req.user.id });
    return res.json(rows.map((x) => ({ id: x.Id, status: x.Status, message: x.Message, createdAt: x.CreatedAt, listingId: x.ListingId, listingName: x.ListingName, type: x.Type, contactPhone: x.ContactPhone || '' })));
  }
  const rows = await query(`SELECT s.Id, s.Status, s.Message, s.Name, s.Mobile, s.CreatedAt, l.Id ListingId, l.Name ListingName, l.Type
    FROM Responses s JOIN Listings l ON l.Id=s.ListingId
    WHERE l.CreatedBy=@u OR (@staff=1 AND l.CreatedBy IS NULL) ORDER BY s.Id DESC`, { u: req.user.id, staff: isStaff(req.user) ? 1 : 0 });
  res.json(rows.map((x) => ({ id: x.Id, status: x.Status, message: x.Message, name: x.Name, mobile: x.Mobile, createdAt: x.CreatedAt, listingId: x.ListingId, listingName: x.ListingName, type: x.Type })));
}));

// Owner accepts (unlocks contact for the sender) or declines
r.patch('/responses/:id', requireAuth, h(async (req, res) => {
  const status = req.body.status;
  if (!['accepted', 'declined'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const [s] = await query(`SELECT s.*, l.CreatedBy OwnerId, l.Name ListingName FROM Responses s JOIN Listings l ON l.Id=s.ListingId WHERE s.Id=@id`, { id: req.params.id });
  if (!s) return res.status(404).json({ error: 'Not found' });
  if (s.OwnerId !== req.user.id && !(s.OwnerId == null && isStaff(req.user))) return res.status(403).json({ error: 'Not your listing' });
  await query('UPDATE Responses SET Status=@s WHERE Id=@id', { s: status, id: s.Id });
  notify(s.UserId, status === 'accepted'
    ? { title: '🤝 Request accepted: contact unlocked', body: s.ListingName, link: `/listing/${s.ListingId}` }
    : { title: 'Request declined', body: s.ListingName, link: '/inbox' });
  res.json({ ok: true, status });
}));

r.get('/notifications', requireAuth, h(async (req, res) => {
  const items = await query('SELECT TOP 40 Id id, Title title, Body body, Link link, IsRead isRead, CreatedAt createdAt FROM Notifications WHERE UserId=@u ORDER BY Id DESC', { u: req.user.id });
  const [{ n }] = await query('SELECT COUNT(*) n FROM Notifications WHERE UserId=@u AND IsRead=0', { u: req.user.id });
  res.json({ items: items.map((x) => ({ ...x, isRead: !!x.isRead })), unread: n });
}));
r.post('/notifications/read', requireAuth, h(async (req, res) => {
  await query('UPDATE Notifications SET IsRead=1 WHERE UserId=@u AND (@id IS NULL OR Id=@id)', { u: req.user.id, id: req.body.id ?? null });
  res.json({ ok: true });
}));
export default r;
