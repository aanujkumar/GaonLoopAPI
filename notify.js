import { query } from './db.js';
import { sendWhatsApp } from './whatsapp.js';

const SITE = () => process.env.CLIENT_URL || 'http://localhost:5173';

// In-app notification + WhatsApp message (only if the user added a phone and opted in). Never throws.
export async function notify(userId, { title, body = '', link = '' }) {
  if (!userId) return;
  try {
    await query('INSERT INTO Notifications(UserId,Title,Body,Link) VALUES(@u,@t,@b,@l)', { u: userId, t: title, b: body, l: link });
    const [u] = await query('SELECT Phone,WaOptIn FROM Users WHERE Id=@u', { u: userId });
    if (u?.WaOptIn && u.Phone) await sendWhatsApp(u.Phone, `*${title}*\n${body}\n${SITE()}${link}`);
  } catch (e) { console.warn('notify failed:', e.message); }
}
export async function notifyStaff(payload) {
  const staff = await query(`SELECT Id FROM Users WHERE Role IN ('admin','moderator')`);
  await Promise.all(staff.map((s) => notify(s.Id, payload)));
}
