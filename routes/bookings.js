// Bookings: request, accept / reject, cancel, complete. Each change notifies the other side.
import { Router } from 'express';
import { query } from '../db.js';
import { h, requireAuth, limiter } from '../middleware/auth.js';
import { notify } from '../notify.js';
import { isBlockedBetween, clip } from '../lib.js';
import { BOOKABLE_TYPES } from '../catalog.js';

const r = Router();
const STATUSES = ['pending', 'accepted', 'rejected', 'cancelled', 'completed'];

r.post('/listings/:id/bookings', requireAuth, limiter(20, 3600000), h(async (req, res) => {
  const [l] = await query(`SELECT l.Id, l.Name, l.Type, l.Status, l.CreatedBy, e.BookingMode, e.Availability FROM Listings l LEFT JOIN ListingExtra e ON e.ListingId=l.Id WHERE l.Id=@id`, { id: req.params.id });
  if (!l || l.Status !== 'approved') return res.status(404).json({ error: 'Listing not found' });
  if (!BOOKABLE_TYPES.includes(l.Type)) return res.status(400).json({ error: 'This listing cannot be booked' });
  if (!l.CreatedBy) return res.status(400).json({ error: 'This listing has no account owner. Please contact them directly.' });
  if (l.BookingMode === 'contact') return res.status(400).json({ error: 'This provider takes enquiries by direct contact only' });
  if (l.Availability === 'unavailable') return res.status(400).json({ error: 'This provider is currently unavailable' });
  if (l.CreatedBy === req.user.id) return res.status(400).json({ error: 'You cannot book your own service' });
  if (await isBlockedBetween(l.CreatedBy, req.user.id)) return res.status(403).json({ error: 'You cannot book this provider' });
  const date = String(req.body.date || ''), time = String(req.body.time || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return res.status(400).json({ error: 'Choose a valid date' });
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return res.status(400).json({ error: 'Choose a valid time' });
  const today = new Date().toISOString().slice(0, 10);
  if (date < today) return res.status(400).json({ error: 'Choose today or a future date' });
  if ((await query(`SELECT 1 x FROM Bookings WHERE ListingId=@l AND RequesterId=@u AND BookingDate=@d AND Status IN ('pending','accepted')`, { l: l.Id, u: req.user.id, d: date })).length)
    return res.status(409).json({ error: 'You already have an open booking for this service on that date' });
  const [b] = await query(`INSERT INTO Bookings(ListingId,RequesterId,ProviderId,BookingDate,StartTime,Note) OUTPUT INSERTED.Id VALUES(@l,@u,@p,@d,@t,@n)`,
    { l: l.Id, u: req.user.id, p: l.CreatedBy, d: date, t: time || null, n: clip(req.body.note, 300) || null });
  notify(l.CreatedBy, { title: 'New booking request', body: `${req.user.name} · ${l.Name} · ${date}${time ? ' ' + time : ''}`, link: '/bookings' });
  res.json({ ok: true, id: b.Id });
}));

const MAP = (x) => ({ id: x.Id, listingId: x.ListingId, listingName: x.ListingName, type: x.Type, date: x.BookingDate, time: x.StartTime || '', note: x.Note || '', status: x.Status,
  statusNote: x.StatusNote || '', createdAt: x.CreatedAt, otherName: x.OtherName, otherId: x.OtherId });
// box=sent (my bookings) | received (bookings for my services)
r.get('/bookings', requireAuth, h(async (req, res) => {
  const received = req.query.box === 'received';
  const status = STATUSES.includes(req.query.status) ? req.query.status : '';
  const rows = await query(`SELECT b.*, l.Name ListingName, l.Type, o.Name OtherName, o.Id OtherId FROM Bookings b JOIN Listings l ON l.Id=b.ListingId
    JOIN Users o ON o.Id=${received ? 'b.RequesterId' : 'b.ProviderId'} WHERE ${received ? 'b.ProviderId' : 'b.RequesterId'}=@u AND (@s='' OR b.Status=@s) ORDER BY b.BookingDate DESC, b.Id DESC`, { u: req.user.id, s: status });
  res.json(rows.map(MAP));
}));

// Allowed moves: provider  pending->accepted|rejected, accepted->completed ; requester  pending|accepted->cancelled ; provider may also cancel an accepted booking
r.patch('/bookings/:id', requireAuth, h(async (req, res) => {
  const to = req.body.status;
  if (!['accepted', 'rejected', 'cancelled', 'completed'].includes(to)) return res.status(400).json({ error: 'Invalid status' });
  const [b] = await query('SELECT b.*, l.Name ListingName FROM Bookings b JOIN Listings l ON l.Id=b.ListingId WHERE b.Id=@id', { id: req.params.id });
  if (!b) return res.status(404).json({ error: 'Not found' });
  const isProvider = b.ProviderId === req.user.id, isRequester = b.RequesterId === req.user.id;
  if (!isProvider && !isRequester) return res.status(403).json({ error: 'Not your booking' });
  const ok = (isProvider && b.Status === 'pending' && ['accepted', 'rejected'].includes(to))
    || (isProvider && b.Status === 'accepted' && ['completed', 'cancelled'].includes(to))
    || (isRequester && ['pending', 'accepted'].includes(b.Status) && to === 'cancelled');
  if (!ok) return res.status(400).json({ error: `Cannot change a ${b.Status} booking to ${to}` });
  if (to === 'accepted') {
    const clash = b.StartTime ? await query(`SELECT 1 x FROM Bookings WHERE ListingId=@l AND BookingDate=@d AND StartTime=@t AND Status='accepted' AND Id<>@id`, { l: b.ListingId, d: b.BookingDate, t: b.StartTime, id: b.Id }) : [];
    if (clash.length) return res.status(409).json({ error: 'You already accepted another booking at that date and time' });
  }
  if (to === 'completed' && new Date(b.BookingDate) > new Date(Date.now() + 86400000)) return res.status(400).json({ error: 'A future booking cannot be marked completed yet' });
  await query('UPDATE Bookings SET Status=@s, StatusNote=@n, UpdatedAt=SYSUTCDATETIME() WHERE Id=@id', { s: to, n: clip(req.body.note, 300) || null, id: b.Id });
  const other = isProvider ? b.RequesterId : b.ProviderId;
  const label = { accepted: '✅ Booking accepted', rejected: 'Booking declined', cancelled: 'Booking cancelled', completed: '🎉 Booking completed. You can now leave a verified review' }[to];
  notify(other, { title: label, body: `${b.ListingName} · ${String(b.BookingDate).slice(0, 10)}`, link: to === 'completed' ? `/listing/${b.ListingId}` : '/bookings' });
  res.json({ ok: true, status: to });
}));
export default r;
