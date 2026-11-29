// Shared helpers for the enhancement routes: uploads, file signature checks, badges, block checks.
import multer from 'multer';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { query } from './db.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const UPLOAD_DIR = path.join(HERE, 'uploads');           // public (served at /uploads)
export const PRIVATE_DIR = path.join(HERE, 'private_uploads'); // NEVER served statically: identity / provider documents
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(PRIVATE_DIR, { recursive: true });

const rand = (f) => crypto.randomBytes(12).toString('hex') + path.extname(f.originalname).toLowerCase();
const wrap = (mw) => (req, res, next) => mw(req, res, (e) => (e ? res.status(400).json({ error: e.message }) : next()));

// Public images (same rules as the existing /upload: JPG/PNG/WEBP/GIF, 3 MB)
export const imageUpload = (field) => wrap(multer({ storage: multer.diskStorage({ destination: UPLOAD_DIR, filename: (_q, f, cb) => cb(null, rand(f)) }),
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: (_q, f, cb) => (/^image\/(jpeg|png|webp|gif)$/.test(f.mimetype) && /\.(jpe?g|png|webp|gif)$/i.test(f.originalname) ? cb(null, true) : cb(new Error('Only JPG, PNG, WEBP or GIF images up to 3 MB'))) }).single(field));
// Short videos for community posts (MP4 / WEBM, 25 MB)
export const videoUpload = (field) => wrap(multer({ storage: multer.diskStorage({ destination: UPLOAD_DIR, filename: (_q, f, cb) => cb(null, rand(f)) }),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_q, f, cb) => (/^video\/(mp4|webm)$/.test(f.mimetype) && /\.(mp4|webm)$/i.test(f.originalname) ? cb(null, true) : cb(new Error('Only MP4 or WEBM video up to 25 MB'))) }).single(field));
// Private documents (JPG / PNG / PDF, 5 MB) stored outside the public folder
export const docUpload = (field) => wrap(multer({ storage: multer.diskStorage({ destination: PRIVATE_DIR, filename: (_q, f, cb) => cb(null, rand(f)) }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_q, f, cb) => (/^(image\/(jpeg|png)|application\/pdf)$/.test(f.mimetype) && /\.(jpe?g|png|pdf)$/i.test(f.originalname) ? cb(null, true) : cb(new Error('Only JPG, PNG or PDF up to 5 MB'))) }).single(field));

// The declared MIME type is client controlled, so also check the real file signature. Deletes the file when it does not match.
const SIGS = { jpg: [[0xff, 0xd8, 0xff]], png: [[0x89, 0x50, 0x4e, 0x47]], gif: [[0x47, 0x49, 0x46, 0x38]], pdf: [[0x25, 0x50, 0x44, 0x46]],
  webp: [[0x52, 0x49, 0x46, 0x46]], mp4: [[0, 0, 0, null, 0x66, 0x74, 0x79, 0x70]], webm: [[0x1a, 0x45, 0xdf, 0xa3]] };
export function hasValidSignature(file) {
  try {
    const ext = path.extname(file.path).slice(1).toLowerCase().replace('jpeg', 'jpg');
    const fd = fs.openSync(file.path, 'r'); const buf = Buffer.alloc(12); fs.readSync(fd, buf, 0, 12, 0); fs.closeSync(fd);
    const ok = (SIGS[ext] || []).some((sig) => sig.every((b, i) => b === null || buf[i] === b));
    if (!ok) fs.unlink(file.path, () => {});
    return ok;
  } catch { return false; }
}

export const digits10 = (p = '') => String(p).replace(/\D/g, '').slice(-10);

// Verification badges. Three separate flags, never merged.
export const badgesOf = (u) => ({ mobile: !!u.PhoneVerified, identity: !!u.IdentityVerified, provider: !!u.ProviderVerified });

export async function isBlockedBetween(a, b) {
  if (!a || !b) return false;
  return (await query('SELECT 1 x FROM UserBlocks WHERE (BlockerId=@a AND BlockedId=@b) OR (BlockerId=@b AND BlockedId=@a)', { a, b })).length > 0;
}
// An approved village representative (claim approved by staff) may post announcements for that village
export async function isVillageRep(userId, villageName) {
  if (!userId || !villageName) return false;
  return (await query(`SELECT 1 x FROM VillageClaims c JOIN Listings l ON l.Id=c.ListingId
    WHERE c.UserId=@u AND c.Status='approved' AND l.Type='villages' AND l.Name=@v`, { u: userId, v: villageName })).length > 0;
}
export const clip = (s, n) => String(s ?? '').trim().slice(0, n);
export const validUrlPath = (u) => /^\/uploads\/[\w.-]+$/.test(String(u || ''));
