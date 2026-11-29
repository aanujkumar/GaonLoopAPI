// Ratings & reviews (1-5 overall + quality / behaviour / timeliness / pricing), distribution, verified interaction, moderation.
import { Router } from 'express';
import { query } from '../db.js';
import { h, requireAuth, requireRole, isStaff, limiter } from '../middleware/auth.js';
import { notify } from '../notify.js';
import { isBlockedBetween, clip } from '../lib.js';
import { REVIEWABLE_TYPES } from '../catalog.js';

const r = Router();
const star = (v, req) => { if (v === undefined || v === null || v === '') return req ? NaN : null; const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 5 ? n : NaN; };

async function summary(listingId) {
  const [s] = await query(`SELECT COUNT(*) cnt, AVG(CAST(Overall AS FLOAT)) overall, AVG(CAST(Quality AS FLOAT)) quality, AVG(CAST(Behaviour AS FLOAT)) behaviour,
    AVG(CAST(Timeliness AS FLOAT)) timeliness, AVG(CAST(Pricing AS FLOAT)) pricing, SUM(CASE WHEN VerifiedInteraction=1 THEN 1 ELSE 0 END) verifiedCount
    FROM ListingReviews WHERE ListingId=@id AND Status='published'`, { id: listingId });
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const d of await query(`SELECT Overall o, COUNT(*) n FROM ListingReviews WHERE ListingId=@id AND Status='published' GROUP BY Overall`, { id: listingId })) dist[d.o] = d.n;
  const rd = (v) => (v == null ? null : Math.round(v * 10) / 10);
  return { count: s.cnt, overall: rd(s.overall), quality: rd(s.quality), behaviour: rd(s.behaviour), timeliness: rd(s.timeliness), pricing: rd(s.pricing), verifiedCount: s.verifiedCount || 0, distribution: dist };
}

// A review is a "verified interaction" when the reviewer has a COMPLETED booking with this listing, or the owner accepted their contact request.
async function isVerifiedInteraction(listingId, userId) {
  const b = await query(`SELECT TOP 1 Id FROM Bookings WHERE ListingId=@l AND RequesterId=@u AND Status='completed'`, { l: listingId, u: userId });
  if (b.length) return { ok: true, bookingId: b[0].Id };
  const a = await query(`SELECT TOP 1 Id FROM Responses WHERE ListingId=@l AND UserId=@u AND Status='accepted'`, { l: listingId, u: userId });
  return { ok: a.length > 0 };
}

r.get('/listings/:id/reviews', h(async (req, res) => {
  const [l] = await query('SELECT Type, Status, CreatedBy FROM Listings WHERE Id=@id', { id: req.params.id });
  if (!l || (l.Status !== 'approved' && l.CreatedBy !== req.user?.id && !isStaff(req.user))) return res.status(404).json({ error: 'Listing not found' });
  const rows = await query(`SELECT v.Id id, v.UserId userId, u.Name name, u.PhotoUrl photoUrl, v.Overall overall, v.Quality quality, v.Behaviour behaviour, v.Timeliness timeliness,
    v.Pricing pricing, v.Body body, v.VerifiedInteraction verified, v.CreatedAt createdAt, v.Status status
    FROM ListingReviews v JOIN Users u ON u.Id=v.UserId
    WHERE v.ListingId=@id AND (v.Status='published' OR (@staff=1)) AND (@u IS NULL OR NOT EXISTS (SELECT 1 FROM UserBlocks b WHERE b.BlockerId=@u AND b.BlockedId=v.UserId))
    ORDER BY v.VerifiedInteraction DESC, v.Id DESC OFFSET 0 ROWS FETCH NEXT 50 ROWS ONLY`, { id: req.params.id, staff: isStaff(req.user) ? 1 : 0, u: req.user?.id ?? null });
  let mine = null, canReview = false, reason = '';
  if (req.user) {
    mine = rows.find((x) => x.userId === req.user.id) || (await query('SELECT Id id, Overall overall, Quality quality, Behaviour behaviour, Timeliness timeliness, Pricing pricing, Body body, Status status FROM ListingReviews WHERE ListingId=@l AND UserId=@u', { l: req.params.id, u: req.user.id }))[0] || null;
    if (!REVIEWABLE_TYPES.includes(l.Type)) reason = 'Reviews are not available for this type';
    else if (l.CreatedBy === req.user.id) reason = 'You cannot review your own listing';
    else if (l.Status !== 'approved') reason = 'Listing is not public yet';
    else canReview = true;
  }
  res.json({ summary: await summary(req.params.id), items: rows.map((x) => ({ ...x, verified: !!x.verified, mine: x.userId === req.user?.id })), mine, canReview, reason });
}));

// Create or edit my review (one per user per listing: the UNIQUE constraint backs this up)
const save = h(async (req, res) => {
  const [l] = await query('SELECT Id, Type, Name, Status, CreatedBy FROM Listings WHERE Id=@id', { id: req.params.id });
  if (!l || l.Status !== 'approved') return res.status(404).json({ error: 'Listing not found' });
  if (!REVIEWABLE_TYPES.includes(l.Type)) return res.status(400).json({ error: 'Reviews are not available for this type' });
  if (l.CreatedBy === req.user.id) return res.status(400).json({ error: 'You cannot review your own listing' });
  if (l.CreatedBy && (await isBlockedBetween(l.CreatedBy, req.user.id))) return res.status(403).json({ error: 'You cannot review this listing' });
  const b = req.body, overall = star(b.overall, true);
  const sub = { quality: star(b.quality), behaviour: star(b.behaviour), timeliness: star(b.timeliness), pricing: star(b.pricing) };
  if (Number.isNaN(overall) || Object.values(sub).some(Number.isNaN)) return res.status(400).json({ error: 'Ratings must be whole numbers from 1 to 5' });
  const body = clip(b.body, 1000);
  if (body && body.length < 5) return res.status(400).json({ error: 'Write at least a few words, or leave the review text empty' });
  const v = await isVerifiedInteraction(l.Id, req.user.id);
  const p = { l: l.Id, u: req.user.id, o: overall, q: sub.quality, b: sub.behaviour, t: sub.timeliness, p: sub.pricing, body: body || null, v: v.ok ? 1 : 0 };
  const [ex] = await query('SELECT Id FROM ListingReviews WHERE ListingId=@l AND UserId=@u', p);
  if (ex && req.method === 'POST') return res.status(409).json({ error: 'You already reviewed this. Edit your review instead.' });
  if (ex) await query(`UPDATE ListingReviews SET Overall=@o,Quality=@q,Behaviour=@b,Timeliness=@t,Pricing=@p,Body=@body,VerifiedInteraction=@v,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id`, { ...p, id: ex.Id });
  else {
    await query('INSERT INTO ListingReviews(ListingId,UserId,Overall,Quality,Behaviour,Timeliness,Pricing,Body,VerifiedInteraction) VALUES(@l,@u,@o,@q,@b,@t,@p,@body,@v)', p);
    if (l.CreatedBy) notify(l.CreatedBy, { title: `New ${overall}★ review`, body: l.Name, link: `/listing/${l.Id}` });
  }
  res.json({ ok: true, verified: v.ok });
});
r.post('/listings/:id/reviews', requireAuth, limiter(20, 3600000), save);
r.put('/listings/:id/reviews', requireAuth, limiter(20, 3600000), save);
r.delete('/listings/:id/reviews', requireAuth, h(async (req, res) => { await query('DELETE FROM ListingReviews WHERE ListingId=@l AND UserId=@u', { l: req.params.id, u: req.user.id }); res.json({ ok: true }); }));

// Moderation: staff hide / restore / delete a review
r.patch('/reviews/:id/status', requireRole('admin', 'moderator'), h(async (req, res) => {
  if (!['published', 'hidden'].includes(req.body.status)) return res.status(400).json({ error: 'Invalid status' });
  await query('UPDATE ListingReviews SET Status=@s WHERE Id=@id', { s: req.body.status, id: req.params.id });
  res.json({ ok: true });
}));
r.delete('/reviews/:id', requireRole('admin', 'moderator'), h(async (req, res) => { await query('DELETE FROM ListingReviews WHERE Id=@id', { id: req.params.id }); res.json({ ok: true }); }));
export default r;
