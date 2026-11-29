import { Router } from 'express';
import multer from 'multer';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { query } from '../db.js';
import { searchPlaces } from '../places.js';
import { h, requireAuth, requireRole, limiter } from '../middleware/auth.js';

const r = Router();
export const UPLOAD_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ---- image upload (JPG/PNG/WEBP/GIF, max 3 MB) ----
const upload = multer({
  storage: multer.diskStorage({ destination: UPLOAD_DIR, filename: (_q, f, cb) => cb(null, crypto.randomBytes(8).toString('hex') + path.extname(f.originalname).toLowerCase()) }),
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: (_q, f, cb) => (/^image\/(jpeg|png|webp|gif)$/.test(f.mimetype) && /\.(jpe?g|png|webp|gif)$/i.test(f.originalname) ? cb(null, true) : cb(new Error('Only JPG, PNG, WEBP or GIF images up to 3 MB'))),
});
r.post('/upload', requireAuth, (req, res, next) => upload.single('image')(req, res, (e) => (e ? res.status(400).json({ error: e.message }) : next())),
  (req, res) => (req.file ? res.json({ url: `/uploads/${req.file.filename}` }) : res.status(400).json({ error: 'No file received' })));

// ---- map search for autofill ----
r.get('/places/search', requireAuth, limiter(40, 600000), h(async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 3) return res.status(400).json({ error: 'Type at least 3 letters' });
  try { res.json(await searchPlaces(q)); } catch (e) { res.status(502).json({ error: e.message }); }
}));

// ---- saved items ----
r.get('/saved', requireAuth, h(async (req, res) => res.json((await query('SELECT ListingId FROM SavedItems WHERE UserId=@u', { u: req.user.id })).map((x) => x.ListingId))));
r.post('/saved/:id', requireAuth, h(async (req, res) => {
  const p = { u: req.user.id, l: req.params.id };
  if ((await query('SELECT 1 x FROM SavedItems WHERE UserId=@u AND ListingId=@l', p)).length) await query('DELETE FROM SavedItems WHERE UserId=@u AND ListingId=@l', p);
  else await query('INSERT INTO SavedItems(UserId,ListingId) VALUES(@u,@l)', p);
  res.json((await query('SELECT ListingId FROM SavedItems WHERE UserId=@u', { u: req.user.id })).map((x) => x.ListingId));
}));

// ---- users (admin only) ----
const U = 'SELECT Id id, Name name, Email email, Role role, Village village, Phone phone FROM Users';
r.get('/users', requireRole('admin'), h(async (_q, res) => res.json(await query(`${U} ORDER BY Id`))));
r.patch('/users/:id/role', requireRole('admin'), h(async (req, res) => {
  if (!['admin', 'moderator', 'business', 'villager'].includes(req.body.role)) return res.status(400).json({ error: 'Invalid role' });
  if (Number(req.params.id) === req.user.id) return res.status(400).json({ error: 'You cannot change your own role' });
  await query('UPDATE Users SET Role=@r WHERE Id=@id', { r: req.body.role, id: req.params.id });
  res.json({ ok: true });
}));
r.delete('/users/:id', requireRole('admin'), h(async (req, res) => {
  if (Number(req.params.id) === req.user.id) return res.status(400).json({ error: 'You cannot delete yourself' });
  await query('UPDATE Listings SET CreatedBy=NULL WHERE CreatedBy=@id; DELETE FROM Responses WHERE UserId=@id; DELETE FROM Users WHERE Id=@id', { id: req.params.id });
  res.json({ ok: true });
}));
export default r;
