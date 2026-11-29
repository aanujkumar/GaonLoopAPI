// Village community feed: news, announcements, events, local updates, lost & found, general posts. Photos / videos, likes, comments, save, report.
import { Router } from 'express';
import { query } from '../db.js';
import { h, requireAuth, requireRole, isStaff, limiter } from '../middleware/auth.js';
import { notify } from '../notify.js';
import { videoUpload, hasValidSignature, isBlockedBetween, isVillageRep, clip, validUrlPath } from '../lib.js';
import { POST_KINDS } from '../catalog.js';

const r = Router();
const SEL = `SELECT p.Id, p.UserId, p.Kind, p.Village, p.Title, p.Body, p.EventDate, p.Status, p.CreatedAt, p.UpdatedAt, u.Name AuthorName, u.PhotoUrl AuthorPhoto,
  u.PhoneVerified AMob, u.IdentityVerified AId, u.ProviderVerified AProv, u.ShowBadges AShow,
  (SELECT COUNT(*) FROM PostLikes WHERE PostId=p.Id) Likes, (SELECT COUNT(*) FROM PostComments WHERE PostId=p.Id AND Status='published') Comments,
  CASE WHEN @me IS NOT NULL AND EXISTS (SELECT 1 FROM PostLikes WHERE PostId=p.Id AND UserId=@me) THEN 1 ELSE 0 END LikedByMe,
  CASE WHEN @me IS NOT NULL AND EXISTS (SELECT 1 FROM PostSaves WHERE PostId=p.Id AND UserId=@me) THEN 1 ELSE 0 END SavedByMe
  FROM Posts p JOIN Users u ON u.Id=p.UserId`;
const VIS = `(p.Status='published' OR p.UserId=@me OR @staff=1)
  AND (@me IS NULL OR NOT EXISTS (SELECT 1 FROM UserBlocks b WHERE (b.BlockerId=@me AND b.BlockedId=p.UserId) OR (b.BlockerId=p.UserId AND b.BlockedId=@me)))`;

async function shape(rows, me) {
  if (!rows.length) return [];
  const ids = rows.map((x) => x.Id);
  const media = await query(`SELECT PostId, Url, MediaType FROM PostMedia WHERE PostId IN (${ids.map((_, i) => `@i${i}`).join(',')}) ORDER BY Id`, Object.fromEntries(ids.map((v, i) => [`i${i}`, v])));
  return rows.map((x) => ({ id: x.Id, kind: x.Kind, village: x.Village || '', title: x.Title || '', body: x.Body, eventDate: x.EventDate, status: x.Status, createdAt: x.CreatedAt, updatedAt: x.UpdatedAt,
    author: { id: x.UserId, name: x.AuthorName, photoUrl: x.AuthorPhoto || '', badges: x.AShow === false ? null : { mobile: !!x.AMob, identity: !!x.AId, provider: !!x.AProv } },
    likes: x.Likes, comments: x.Comments, liked: !!x.LikedByMe, saved: !!x.SavedByMe, mine: x.UserId === me,
    media: media.filter((m) => m.PostId === x.Id).map((m) => ({ url: m.Url, type: m.MediaType })) }));
}
const ctx = (req) => ({ me: req.user?.id ?? null, staff: isStaff(req.user) ? 1 : 0 });

// GET /api/posts?village=&kind=&q=&mine=1&saved=1&page=&pageSize=
r.get('/posts', h(async (req, res) => {
  const q = req.query, page = Math.max(1, parseInt(q.page, 10) || 1), size = Math.min(30, Math.max(1, parseInt(q.pageSize, 10) || 10));
  const c = ctx(req), text = String(q.q || '').trim();
  const p = { ...c, village: q.village || '', kind: POST_KINDS[q.kind] ? q.kind : '', q: text, like: `%${text.replace(/[%_[]/g, (x) => `[${x}]`)}%`,
    mine: q.mine === '1' && c.me ? 1 : 0, saved: q.saved === '1' && c.me ? 1 : 0 };
  const where = `${VIS} AND (@village='' OR p.Village=@village) AND (@kind='' OR p.Kind=@kind) AND (@q='' OR p.Title LIKE @like OR p.Body LIKE @like)
    AND (@mine=0 OR p.UserId=@me) AND (@saved=0 OR EXISTS (SELECT 1 FROM PostSaves s WHERE s.PostId=p.Id AND s.UserId=@me))`;
  const [{ n }] = await query(`SELECT COUNT(*) n FROM Posts p WHERE ${where}`, p);
  const rows = await query(`${SEL} WHERE ${where} ORDER BY p.Id DESC OFFSET @off ROWS FETCH NEXT @size ROWS ONLY`, { ...p, off: (page - 1) * size, size });
  res.json({ items: await shape(rows, c.me), total: n, page, pages: Math.max(1, Math.ceil(n / size)) });
}));
r.get('/posts/:id', h(async (req, res) => {
  const c = ctx(req);
  const rows = await query(`${SEL} WHERE p.Id=@id AND ${VIS}`, { ...c, id: req.params.id });
  if (!rows.length) return res.status(404).json({ error: 'Post not found' });
  const [post] = await shape(rows, c.me);
  const comments = await query(`SELECT c.Id id, c.UserId userId, u.Name name, u.PhotoUrl photoUrl, c.Body body, c.CreatedAt createdAt FROM PostComments c JOIN Users u ON u.Id=c.UserId
    WHERE c.PostId=@id AND c.Status='published' AND (@me IS NULL OR NOT EXISTS (SELECT 1 FROM UserBlocks b WHERE b.BlockerId=@me AND b.BlockedId=c.UserId)) ORDER BY c.Id`, { id: req.params.id, me: c.me });
  res.json({ ...post, commentList: comments.map((x) => ({ ...x, mine: x.userId === c.me })) });
}));

const mediaType = (u) => (/\.(mp4|webm)$/i.test(u) ? 'video' : 'image');
async function checkPost(req, existingKind) {
  const b = req.body, kind = b.kind || existingKind || 'general', body = clip(b.body, 2000);
  if (!POST_KINDS[kind]) return { error: 'Choose a post type' };
  if (body.length < 5) return { error: 'Write at least 5 characters' };
  const village = clip(b.village, 100);
  if (kind === 'announcement' && !isStaff(req.user) && !(await isVillageRep(req.user.id, village))) return { error: 'Only staff or the approved village representative can post announcements' };
  const eventDate = b.eventDate ? new Date(b.eventDate) : null;
  if (kind === 'event' && !eventDate) return { error: 'Choose the event date' };
  if (eventDate && Number.isNaN(eventDate.getTime())) return { error: 'Invalid date' };
  const media = (Array.isArray(b.media) ? b.media : []).map((m) => m?.url).filter(validUrlPath).slice(0, 6);
  return { kind, body, village: village || null, title: clip(b.title, 200) || null, eventDate, media };
}
const saveMedia = async (postId, media) => { await query('DELETE FROM PostMedia WHERE PostId=@id', { id: postId }); for (const u of media) await query('INSERT INTO PostMedia(PostId,Url,MediaType) VALUES(@id,@u,@t)', { id: postId, u, t: mediaType(u) }); };

r.post('/posts', requireAuth, limiter(20, 3600000), h(async (req, res) => {
  const v = await checkPost(req); if (v.error) return res.status(400).json({ error: v.error });
  const [ins] = await query('INSERT INTO Posts(UserId,Kind,Village,Title,Body,EventDate) OUTPUT INSERTED.Id VALUES(@u,@k,@v,@t,@b,@e)', { u: req.user.id, k: v.kind, v: v.village, t: v.title, b: v.body, e: v.eventDate });
  await saveMedia(ins.Id, v.media);
  res.json({ id: ins.Id });
}));
r.put('/posts/:id', requireAuth, h(async (req, res) => {
  const [p] = await query('SELECT * FROM Posts WHERE Id=@id', { id: req.params.id });
  if (!p) return res.status(404).json({ error: 'Not found' });
  if (p.UserId !== req.user.id && !isStaff(req.user)) return res.status(403).json({ error: 'Not your post' });
  const v = await checkPost(req, p.Kind); if (v.error) return res.status(400).json({ error: v.error });
  await query('UPDATE Posts SET Kind=@k,Village=@v,Title=@t,Body=@b,EventDate=@e,UpdatedAt=SYSUTCDATETIME() WHERE Id=@id', { id: p.Id, k: v.kind, v: v.village, t: v.title, b: v.body, e: v.eventDate });
  if (req.body.media !== undefined) await saveMedia(p.Id, v.media);
  res.json({ ok: true });
}));
r.delete('/posts/:id', requireAuth, h(async (req, res) => {
  const [p] = await query('SELECT UserId FROM Posts WHERE Id=@id', { id: req.params.id });
  if (!p) return res.status(404).json({ error: 'Not found' });
  if (p.UserId !== req.user.id && !isStaff(req.user)) return res.status(403).json({ error: 'Not your post' });
  await query('DELETE FROM Posts WHERE Id=@id', { id: req.params.id });
  res.json({ ok: true });
}));
r.patch('/admin/posts/:id/status', requireRole('admin', 'moderator'), h(async (req, res) => {
  if (!['published', 'hidden'].includes(req.body.status)) return res.status(400).json({ error: 'Invalid status' });
  await query('UPDATE Posts SET Status=@s WHERE Id=@id', { s: req.body.status, id: req.params.id });
  res.json({ ok: true });
}));

// like / save toggles (return the new state)
const toggle = (table, key) => h(async (req, res) => {
  const [p] = await query(`SELECT Id, UserId FROM Posts WHERE Id=@id AND Status='published'`, { id: req.params.id });
  if (!p) return res.status(404).json({ error: 'Post not found' });
  const a = { id: p.Id, u: req.user.id };
  const has = (await query(`SELECT 1 x FROM ${table} WHERE PostId=@id AND UserId=@u`, a)).length > 0;
  await query(has ? `DELETE FROM ${table} WHERE PostId=@id AND UserId=@u` : `INSERT INTO ${table}(PostId,UserId) VALUES(@id,@u)`, a);
  const [{ n }] = await query('SELECT COUNT(*) n FROM PostLikes WHERE PostId=@id', a);
  res.json({ [key]: !has, likes: n });
});
r.post('/posts/:id/like', requireAuth, toggle('PostLikes', 'liked'));
r.post('/posts/:id/save', requireAuth, toggle('PostSaves', 'saved'));

// comments
r.post('/posts/:id/comments', requireAuth, limiter(40, 3600000), h(async (req, res) => {
  const body = clip(req.body.body, 500);
  if (body.length < 2) return res.status(400).json({ error: 'Write a comment' });
  const [p] = await query(`SELECT Id, UserId FROM Posts WHERE Id=@id AND Status='published'`, { id: req.params.id });
  if (!p) return res.status(404).json({ error: 'Post not found' });
  if (await isBlockedBetween(p.UserId, req.user.id)) return res.status(403).json({ error: 'You cannot comment on this post' });
  const [c] = await query('INSERT INTO PostComments(PostId,UserId,Body) OUTPUT INSERTED.Id VALUES(@p,@u,@b)', { p: p.Id, u: req.user.id, b: body });
  if (p.UserId !== req.user.id) notify(p.UserId, { title: '💬 New comment on your post', body: `${req.user.name}: ${body.slice(0, 80)}`, link: `/feed/${p.Id}` });
  res.json({ id: c.Id });
}));
r.delete('/comments/:id', requireAuth, h(async (req, res) => {
  const [c] = await query('SELECT c.UserId, p.UserId PostOwner FROM PostComments c JOIN Posts p ON p.Id=c.PostId WHERE c.Id=@id', { id: req.params.id });
  if (!c) return res.status(404).json({ error: 'Not found' });
  if (c.UserId !== req.user.id && c.PostOwner !== req.user.id && !isStaff(req.user)) return res.status(403).json({ error: 'Not allowed' });
  await query('DELETE FROM PostComments WHERE Id=@id', { id: req.params.id });
  res.json({ ok: true });
}));

// video upload (images use the existing POST /api/upload)
r.post('/upload/video', requireAuth, limiter(10, 3600000), videoUpload('video'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file received' });
  if (!hasValidSignature(req.file)) return res.status(400).json({ error: 'File is not a valid MP4 / WEBM video' });
  res.json({ url: `/uploads/${req.file.filename}` });
});
export default r;
