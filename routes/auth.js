import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query } from '../db.js';
import { sign, publicUser, h, requireAuth, limiter } from '../middleware/auth.js';

const r = Router();
const EMAIL = /^\S+@\S+\.\S+$/;

r.post('/signup', limiter(10, 600000), h(async (req, res) => {
  const { name = '', email = '', password = '', village = '' } = req.body;
  if (name.trim().length < 3 || !EMAIL.test(email) || password.length < 6) return res.status(400).json({ error: 'Name (3+), valid email and password (6+) are required' });
  if ((await query('SELECT Id FROM Users WHERE Email=@e', { e: email.trim() })).length) return res.status(409).json({ error: 'Email already registered' });
  const [u] = await query(`INSERT INTO Users(Name,Email,PasswordHash,Role,Village) OUTPUT INSERTED.* VALUES(@n,@e,@p,'villager',@v)`,
    { n: name.trim(), e: email.trim(), p: bcrypt.hashSync(password, 10), v: village.trim() });
  res.json({ token: sign(u), user: publicUser(u) });
}));

r.post('/login', limiter(15, 600000), h(async (req, res) => {
  const [u] = await query('SELECT * FROM Users WHERE Email=@e', { e: (req.body.email || '').trim() });
  if (!u || !bcrypt.compareSync(req.body.password || '', u.PasswordHash)) return res.status(401).json({ error: 'Wrong email or password' });
  res.json({ token: sign(u), user: publicUser(u) });
}));

r.get('/me', requireAuth, (req, res) => res.json(req.user));
r.put('/me', requireAuth, h(async (req, res) => {
  const name = (req.body.name || '').trim(), phone = String(req.body.phone || '').trim(), wa = !!req.body.waOptIn;
  if (name.length < 3) return res.status(400).json({ error: 'Name must be at least 3 characters' });
  if (phone && !/^[+\d][\d\s-]{6,17}$/.test(phone)) return res.status(400).json({ error: 'Enter a valid phone number' });
  if (wa && !phone) return res.status(400).json({ error: 'Add your phone number to get WhatsApp alerts' });
  // Changing the number clears Mobile Verified (the new number must be verified again)
  const [u] = await query(`UPDATE Users SET Name=@n, Village=@v, Phone=@p, WaOptIn=@w,
    PhoneVerified=CASE WHEN ISNULL(Phone,'')<>ISNULL(@p,'') THEN 0 ELSE PhoneVerified END OUTPUT INSERTED.* WHERE Id=@id`,
    { n: name, v: (req.body.village || '').trim(), p: phone || null, w: wa ? 1 : 0, id: req.user.id });
  res.json(publicUser(u));
}));
export default r;
