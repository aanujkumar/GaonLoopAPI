// Profile photo + privacy, mobile OTP, identity / provider verification, public profiles, reports, blocks, password change.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { query } from '../db.js';
import { h, requireAuth, requireRole, isStaff, limiter, publicUser } from '../middleware/auth.js';
import { notify, notifyStaff } from '../notify.js';
import { sendWhatsApp } from '../whatsapp.js';
import { imageUpload, docUpload, hasValidSignature, badgesOf, digits10, clip, PRIVATE_DIR } from '../lib.js';
import { REPORT_REASONS } from '../catalog.js';

const r = Router();
const reload = async (id) => publicUser((await query('SELECT * FROM Users WHERE Id=@id', { id }))[0]);

// ---------- profile photo, bio, privacy ----------
r.post('/profile/photo', requireAuth, imageUpload('image'), h(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file received' });
  if (!hasValidSignature(req.file)) return res.status(400).json({ error: 'File is not a valid image' });
  await query('UPDATE Users SET PhotoUrl=@u WHERE Id=@id', { u: `/uploads/${req.file.filename}`, id: req.user.id });
  res.json(await reload(req.user.id));
}));
r.put('/profile/extras', requireAuth, h(async (req, res) => {
  const p = req.body.privacy || {};
  await query(`UPDATE Users SET Bio=@b, ShowVillage=@sv, ShowBadges=@sb, ProfilePublic=@pp WHERE Id=@id`,
    { b: clip(req.body.bio, 300) || null, sv: p.showVillage === false ? 0 : 1, sb: p.showBadges === false ? 0 : 1, pp: p.profilePublic === false ? 0 : 1, id: req.user.id });
  res.json(await reload(req.user.id));
}));
r.post('/account/password', requireAuth, limiter(8, 600000), h(async (req, res) => {
  const { current = '', next = '' } = req.body;
  if (next.length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters' });
  const [u] = await query('SELECT PasswordHash FROM Users WHERE Id=@id', { id: req.user.id });
  if (!bcrypt.compareSync(current, u.PasswordHash)) return res.status(400).json({ error: 'Current password is wrong' });
  await query('UPDATE Users SET PasswordHash=@p WHERE Id=@id', { p: bcrypt.hashSync(next, 10), id: req.user.id });
  res.json({ ok: true });
}));

// ---------- mobile OTP ----------
// Delivery: WhatsApp Cloud API (existing integration) -> optional SMS_WEBHOOK_URL -> server console (development only).
// The OTP is NEVER returned in the API response.
async function deliverOtp(phone, code) {
  const text = `GaonLoop verification code: ${code}. Valid for 10 minutes. Do not share it with anyone.`;
  if (process.env.SMS_WEBHOOK_URL) {
    const resp = await fetch(process.env.SMS_WEBHOOK_URL, { method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(process.env.SMS_WEBHOOK_TOKEN ? { Authorization: `Bearer ${process.env.SMS_WEBHOOK_TOKEN}` } : {}) },
      body: JSON.stringify({ to: phone, message: text }) });
    if (!resp.ok) throw new Error('SMS gateway rejected the request');
    return 'sms';
  }
  if (process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID) { await sendWhatsApp(phone, text); return 'whatsapp'; }
  console.log(`[OTP - no SMS/WhatsApp provider configured] ${phone}: ${code}`);
  return 'console';
}
r.post('/verify/mobile/request', requireAuth, limiter(6, 3600000), h(async (req, res) => {
  const phone = digits10(req.user.phone);
  if (phone.length !== 10) return res.status(400).json({ error: 'Add a 10 digit mobile number in your profile first' });
  if (req.user.phoneVerified) return res.status(400).json({ error: 'Your mobile is already verified' });
  const [last] = await query('SELECT TOP 1 CreatedAt FROM OtpCodes WHERE UserId=@u ORDER BY Id DESC', { u: req.user.id });
  if (last && Date.now() - new Date(last.CreatedAt).getTime() < 60000) return res.status(429).json({ error: 'Please wait a minute before asking for another code' });
  const code = String(crypto.randomInt(100000, 1000000));
  await query('UPDATE OtpCodes SET ConsumedAt=SYSUTCDATETIME() WHERE UserId=@u AND ConsumedAt IS NULL', { u: req.user.id });
  await query('INSERT INTO OtpCodes(UserId,Phone,CodeHash,ExpiresAt) VALUES(@u,@p,@h,DATEADD(MINUTE,10,SYSUTCDATETIME()))', { u: req.user.id, p: phone, h: bcrypt.hashSync(code, 8) });
  let channel;
  try { channel = await deliverOtp(phone, code); } catch (e) { return res.status(502).json({ error: `Could not send the code: ${e.message}` }); }
  res.json({ sent: true, channel });
}));
r.post('/verify/mobile/confirm', requireAuth, limiter(15, 3600000), h(async (req, res) => {
  const code = String(req.body.code || '').trim();
  const [o] = await query('SELECT TOP 1 * FROM OtpCodes WHERE UserId=@u AND ConsumedAt IS NULL ORDER BY Id DESC', { u: req.user.id });
  if (!o || new Date(o.ExpiresAt) < new Date()) return res.status(400).json({ error: 'Code expired. Ask for a new one.' });
  if (o.Attempts >= 5) return res.status(429).json({ error: 'Too many wrong attempts. Ask for a new code.' });
  if (o.Phone !== digits10(req.user.phone)) return res.status(400).json({ error: 'Your number changed. Ask for a new code.' });
  if (!/^\d{6}$/.test(code) || !bcrypt.compareSync(code, o.CodeHash)) {
    await query('UPDATE OtpCodes SET Attempts=Attempts+1 WHERE Id=@id', { id: o.Id });
    return res.status(400).json({ error: 'Wrong code' });
  }
  await query('UPDATE OtpCodes SET ConsumedAt=SYSUTCDATETIME() WHERE Id=@id', { id: o.Id });
  await query('UPDATE Users SET PhoneVerified=1, PhoneVerifiedAt=SYSUTCDATETIME() WHERE Id=@id', { id: req.user.id });
  res.json(await reload(req.user.id));
}));

// ---------- identity / service-provider verification (documents stay private) ----------
r.get('/verify/mine', requireAuth, h(async (req, res) => {
  const rows = await query('SELECT Id id, Kind kind, DocType docType, Status status, ReviewNote reviewNote, CreatedAt createdAt FROM Verifications WHERE UserId=@u ORDER BY Id DESC', { u: req.user.id });
  res.json(rows);
}));
r.post('/verify/request', requireAuth, limiter(10, 3600000), docUpload('document'), h(async (req, res) => {
  const kind = req.body.kind;
  if (!['identity', 'provider'].includes(kind)) return res.status(400).json({ error: 'Unknown verification type' });
  if (req.file && !hasValidSignature(req.file)) return res.status(400).json({ error: 'File is not a valid JPG, PNG or PDF' });
  const drop = () => req.file && fs.unlink(req.file.path, () => {});
  if (kind === 'identity' && !req.file) return res.status(400).json({ error: 'Upload a photo or PDF of your ID document' });
  if (kind === 'provider' && clip(req.body.note, 500).length < 10) { drop(); return res.status(400).json({ error: 'Tell us what service you provide (10+ characters)' }); }
  if ((await query(`SELECT 1 x FROM Verifications WHERE UserId=@u AND Kind=@k AND Status='pending'`, { u: req.user.id, k: kind })).length) { drop(); return res.status(409).json({ error: 'You already have a pending request' }); }
  await query('INSERT INTO Verifications(UserId,Kind,DocType,DocFile,Note) VALUES(@u,@k,@d,@f,@n)',
    { u: req.user.id, k: kind, d: clip(req.body.docType, 40) || null, f: req.file?.filename || null, n: clip(req.body.note, 500) || null });
  notifyStaff({ title: kind === 'identity' ? 'Identity verification request' : 'Service provider request', body: req.user.name, link: '/admin/verifications' });
  res.json({ ok: true });
}));

// staff review. Identity documents: admin only. Provider requests: admin or moderator.
r.get('/admin/verifications', requireRole('admin', 'moderator'), h(async (req, res) => {
  const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
  const rows = await query(`SELECT v.Id id, v.Kind kind, v.DocType docType, v.Note note, v.Status status, v.CreatedAt createdAt, CASE WHEN v.DocFile IS NULL THEN 0 ELSE 1 END hasDoc,
    u.Id userId, u.Name name, u.Email email, u.Village village FROM Verifications v JOIN Users u ON u.Id=v.UserId
    WHERE v.Status=@s AND (@admin=1 OR v.Kind='provider') ORDER BY v.Id DESC`, { s: status, admin: req.user.role === 'admin' ? 1 : 0 });
  res.json(rows.map((x) => ({ ...x, hasDoc: !!x.hasDoc })));
}));
r.get('/admin/verifications/:id/document', requireRole('admin', 'moderator'), h(async (req, res) => {
  const [v] = await query('SELECT Kind, DocFile FROM Verifications WHERE Id=@id', { id: req.params.id });
  if (!v || !v.DocFile) return res.status(404).json({ error: 'No document' });
  if (v.Kind === 'identity' && req.user.role !== 'admin') return res.status(403).json({ error: 'Only admin can open identity documents' });
  const file = path.join(PRIVATE_DIR, path.basename(v.DocFile));
  res.setHeader('Cache-Control', 'private, no-store');
  res.sendFile(file, (e) => { if (e && !res.headersSent) res.status(404).json({ error: 'File missing' }); });
}));
r.patch('/admin/verifications/:id', requireRole('admin', 'moderator'), h(async (req, res) => {
  const { status } = req.body;
  if (!['approved', 'rejected'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const [v] = await query('SELECT * FROM Verifications WHERE Id=@id', { id: req.params.id });
  if (!v) return res.status(404).json({ error: 'Not found' });
  if (v.Kind === 'identity' && req.user.role !== 'admin') return res.status(403).json({ error: 'Only admin can decide identity verification' });
  if (v.Status !== 'pending') return res.status(409).json({ error: 'Already decided' });
  await query('UPDATE Verifications SET Status=@s, ReviewedBy=@by, ReviewNote=@n, ReviewedAt=SYSUTCDATETIME() WHERE Id=@id', { s: status, by: req.user.id, n: clip(req.body.note, 300) || null, id: v.Id });
  if (status === 'approved') await query(`UPDATE Users SET ${v.Kind === 'identity' ? 'IdentityVerified' : 'ProviderVerified'}=1 WHERE Id=@u`, { u: v.UserId });
  // The ID document is no longer needed once decided: remove it from disk
  if (v.DocFile) { fs.unlink(path.join(PRIVATE_DIR, path.basename(v.DocFile)), () => {}); await query('UPDATE Verifications SET DocFile=NULL WHERE Id=@id', { id: v.Id }); }
  notify(v.UserId, { title: status === 'approved' ? `✅ ${v.Kind === 'identity' ? 'Identity' : 'Service provider'} verified` : `Verification not approved`, body: clip(req.body.note, 200), link: '/profile' });
  res.json({ ok: true });
}));

// ---------- public profile (respects privacy settings) ----------
r.get('/users/:id/public', h(async (req, res) => {
  const [u] = await query('SELECT * FROM Users WHERE Id=@id', { id: req.params.id });
  if (!u) return res.status(404).json({ error: 'User not found' });
  const self = req.user?.id === u.Id || isStaff(req.user);
  if (u.ProfilePublic === false && !self) return res.json({ id: u.Id, name: u.Name, photoUrl: u.PhotoUrl || '', private: true });
  const [c] = await query(`SELECT (SELECT COUNT(*) FROM Listings WHERE CreatedBy=@id AND Status='approved') listings,
    (SELECT COUNT(*) FROM ListingReviews WHERE UserId=@id AND Status='published') reviews`, { id: u.Id });
  res.json({ id: u.Id, name: u.Name, photoUrl: u.PhotoUrl || '', bio: u.Bio || '', village: u.ShowVillage === false && !self ? '' : u.Village || '',
    badges: u.ShowBadges === false && !self ? null : badgesOf(u), memberSince: u.CreatedAt, listings: c.listings, reviews: c.reviews,
    blockedByMe: req.user ? (await query('SELECT 1 x FROM UserBlocks WHERE BlockerId=@a AND BlockedId=@b', { a: req.user.id, b: u.Id })).length > 0 : false });
}));

// ---------- blocks ----------
r.get('/blocks', requireAuth, h(async (req, res) => res.json(await query(`SELECT u.Id id, u.Name name, u.PhotoUrl photoUrl FROM UserBlocks b JOIN Users u ON u.Id=b.BlockedId WHERE b.BlockerId=@u`, { u: req.user.id }))));
r.post('/blocks/:userId', requireAuth, h(async (req, res) => {
  const id = Number(req.params.userId);
  if (id === req.user.id) return res.status(400).json({ error: 'You cannot block yourself' });
  const [t] = await query('SELECT Role FROM Users WHERE Id=@id', { id });
  if (!t) return res.status(404).json({ error: 'User not found' });
  if (['admin', 'moderator'].includes(t.Role)) return res.status(400).json({ error: 'Staff accounts cannot be blocked. Use Report instead.' });
  if (!(await query('SELECT 1 x FROM UserBlocks WHERE BlockerId=@a AND BlockedId=@b', { a: req.user.id, b: id })).length) await query('INSERT INTO UserBlocks(BlockerId,BlockedId) VALUES(@a,@b)', { a: req.user.id, b: id });
  res.json({ ok: true });
}));
r.delete('/blocks/:userId', requireAuth, h(async (req, res) => { await query('DELETE FROM UserBlocks WHERE BlockerId=@a AND BlockedId=@b', { a: req.user.id, b: req.params.userId }); res.json({ ok: true }); }));

// ---------- reports (user, listing, review, post, comment) + staff queue ----------
const TARGETS = { user: 'SELECT Id FROM Users WHERE Id=@id', listing: 'SELECT Id FROM Listings WHERE Id=@id', review: 'SELECT Id FROM ListingReviews WHERE Id=@id',
  post: 'SELECT Id FROM Posts WHERE Id=@id', comment: 'SELECT Id FROM PostComments WHERE Id=@id' };
r.post('/reports', requireAuth, limiter(20, 3600000), h(async (req, res) => {
  const { targetType, targetId, reason, details } = req.body;
  if (!TARGETS[targetType] || !REPORT_REASONS.includes(reason)) return res.status(400).json({ error: 'Choose what you are reporting and a reason' });
  if (!(await query(TARGETS[targetType], { id: targetId })).length) return res.status(404).json({ error: 'Item not found' });
  if (targetType === 'user' && Number(targetId) === req.user.id) return res.status(400).json({ error: 'You cannot report yourself' });
  if ((await query('SELECT 1 x FROM Reports WHERE TargetType=@t AND TargetId=@i AND ReporterId=@u', { t: targetType, i: targetId, u: req.user.id })).length) return res.status(409).json({ error: 'You already reported this' });
  await query('INSERT INTO Reports(TargetType,TargetId,ReporterId,Reason,Details) VALUES(@t,@i,@u,@r,@d)', { t: targetType, i: targetId, u: req.user.id, r: reason, d: clip(details, 500) || null });
  notifyStaff({ title: `New report: ${targetType}`, body: reason, link: '/admin/reports' });
  res.json({ ok: true });
}));
r.get('/admin/reports', requireRole('admin', 'moderator'), h(async (req, res) => {
  const status = req.query.status === 'closed' ? 'closed' : 'open';
  const rows = await query(`SELECT p.Id id, p.TargetType targetType, p.TargetId targetId, p.Reason reason, p.Details details, p.Status status, p.CreatedAt createdAt, u.Name reporter,
    CASE p.TargetType WHEN 'user' THEN (SELECT Name FROM Users WHERE Id=p.TargetId) WHEN 'listing' THEN (SELECT Name FROM Listings WHERE Id=p.TargetId)
      WHEN 'review' THEN (SELECT LEFT(ISNULL(Body,'(rating only)'),120) FROM ListingReviews WHERE Id=p.TargetId)
      WHEN 'post' THEN (SELECT LEFT(Body,120) FROM Posts WHERE Id=p.TargetId) WHEN 'comment' THEN (SELECT LEFT(Body,120) FROM PostComments WHERE Id=p.TargetId) END preview
    FROM Reports p JOIN Users u ON u.Id=p.ReporterId WHERE (@s='open' AND p.Status='open') OR (@s='closed' AND p.Status<>'open') ORDER BY p.Id DESC`, { s: status });
  res.json(rows);
}));
r.patch('/admin/reports/:id', requireRole('admin', 'moderator'), h(async (req, res) => {
  const { action } = req.body; // dismiss | hide
  if (!['dismiss', 'hide'].includes(action)) return res.status(400).json({ error: 'Invalid action' });
  const [p] = await query('SELECT * FROM Reports WHERE Id=@id', { id: req.params.id });
  if (!p) return res.status(404).json({ error: 'Not found' });
  if (action === 'hide') {
    const tbl = { review: 'ListingReviews', post: 'Posts', comment: 'PostComments' }[p.TargetType];
    if (!tbl) return res.status(400).json({ error: 'Only reviews, posts and comments can be hidden here. Use Admin > Listings or Users for the rest.' });
    await query(`UPDATE ${tbl} SET Status='hidden' WHERE Id=@i`, { i: p.TargetId });
  }
  await query(`UPDATE Reports SET Status=@s, ResolvedBy=@by, ResolvedAt=SYSUTCDATETIME() WHERE Id=@id`, { s: action === 'hide' ? 'actioned' : 'dismissed', by: req.user.id, id: p.Id });
  res.json({ ok: true });
}));
export default r;
