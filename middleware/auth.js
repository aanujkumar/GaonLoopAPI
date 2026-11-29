import jwt from 'jsonwebtoken';
import { query } from '../db.js';

const SECRET = process.env.JWT_SECRET || 'dev-secret';
export const sign = (u) => jwt.sign({ id: u.Id }, SECRET, { expiresIn: '7d' });
export const publicUser = (u) => ({ id: u.Id, name: u.Name, email: u.Email, role: u.Role, village: u.Village, phone: u.Phone || '', waOptIn: !!u.WaOptIn,
  // Added by migration 001 (additive fields; older clients ignore them)
  photoUrl: u.PhotoUrl || '', bio: u.Bio || '', phoneVerified: !!u.PhoneVerified, identityVerified: !!u.IdentityVerified, providerVerified: !!u.ProviderVerified,
  privacy: { showVillage: u.ShowVillage !== false, showBadges: u.ShowBadges !== false, profilePublic: u.ProfilePublic !== false } });
export const isStaff = (u) => ['admin', 'moderator'].includes(u?.role);
export const h = (fn) => (req, res, next) => fn(req, res, next).catch(next); // async error wrapper

// Loads the user from the DB on every request, so role changes apply immediately
export async function attachUser(req, _res, next) {
  const hdr = req.headers.authorization || '';
  if (hdr.startsWith('Bearer ')) {
    try {
      const { id } = jwt.verify(hdr.slice(7), SECRET);
      const [u] = await query('SELECT * FROM Users WHERE Id=@id', { id });
      req.user = u ? publicUser(u) : null;
    } catch { req.user = null; }
  }
  next();
}
export const requireAuth = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Please login first' }));
export const requireRole = (...roles) => (req, res, next) => (req.user && roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Not allowed for your role' }));

// Tiny in-memory rate limiter (per IP): limiter(10, 10*60*1000)
const hits = new Map();
export const limiter = (max, windowMs) => (req, res, next) => {
  const key = `${req.path}|${req.ip}`, now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length >= max) return res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
  arr.push(now); hits.set(key, arr); next();
};
