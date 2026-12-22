import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { db, now, tx, DATA_DIR } from './db.js';
import { installFeatures, verifyTotp } from './features.js';
import * as core from './core.js';
import { sendOut, webHub, verifyFacebookSignature, verifyZaloSignature, maskConfig, telegramApi } from './channels.js';
import { installConnect, getPlatform, refreshZaloTokens } from './connect.js';
import { vapidPublicKey, saveSubscription, removeSubscription, pushToUsers } from './push.js';
import { gzipResponses, gzipStatic } from './compress.js';
import { saveFile, getFile, resolveAttachments, ingestRemote, MAX_BYTES } from './files.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
// Cookies do not distinguish ports between servers on one host (e.g. 127.0.0.1), so name them after the port to avoid overwriting each other's session.
const COOKIE = `sid_${PORT}`;

/* ---------- First-run setup ---------- */

function seed() {
  if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
    const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
    core.createUser({ username: 'admin', name: 'Quản trị viên', password, role: 'admin' });
    const f = path.join(DATA_DIR, 'admin-credentials.txt');
    fs.writeFileSync(f, `Tài khoản: admin\nMật khẩu: ${password}\n(Hãy đổi mật khẩu sau khi đăng nhập và xóa file này)\n`, { mode: 0o600 });
    console.log(`[setup] Đã tạo tài khoản admin. Thông tin đăng nhập nằm trong: ${f}`);
  }
  if (!db.prepare('SELECT 1 FROM channels LIMIT 1').get()) {
    db.prepare('INSERT INTO channels (type, name, key, created_at) VALUES (?,?,?,?)')
      .run('web', 'Chat trên website', core.newKey(), now());
  }
  if (!db.prepare('SELECT 1 FROM templates LIMIT 1').get()) {
    const ins = db.prepare('INSERT INTO templates (title, text) VALUES (?,?)');
    ins.run('Chào khách', 'Xin chào anh/chị, em có thể hỗ trợ gì cho mình ạ?');
    ins.run('Cảm ơn', 'Cảm ơn anh/chị đã liên hệ. Chúc anh/chị một ngày tốt lành!');
    ins.run('Xin thông tin', 'Anh/chị vui lòng cho em xin tên và số điện thoại để em tư vấn kỹ hơn ạ.');
  }
}
seed();

/* ---------- HTTP utilities ---------- */

const app = express();
app.use(gzipResponses);
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', 1);

app.use(express.json({
  limit: '256kb',
  verify: (req, _res, buf) => { req.rawBody = buf.toString('utf8'); },
}));

app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'same-origin');
  const embeddable = req.path.startsWith('/w/');
  if (!embeddable) res.set('X-Frame-Options', 'DENY');
  res.set('Content-Security-Policy', [
    "default-src 'self'", "img-src 'self' data: blob:", "style-src 'self' 'unsafe-inline'",
    "script-src 'self'", "connect-src 'self' ws: wss:", "object-src 'none'", "base-uri 'self'",
    embeddable ? 'frame-ancestors *' : "frame-ancestors 'none'",
  ].join('; '));
  next();
});

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

/** maxAgeSec = null → session cookie (ends when the browser closes). */
function setSessionCookie(req, res, token, maxAgeSec) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.append('Set-Cookie',
    `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax${maxAgeSec == null ? '' : `; Max-Age=${maxAgeSec}`}${secure ? '; Secure' : ''}`);
}

/** Block write requests from other sites (CSRF) with an Origin check. */
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host !== req.headers.host) return res.status(403).json({ error: 'Nguồn không hợp lệ' });
    } catch { return res.status(403).json({ error: 'Nguồn không hợp lệ' }); }
  }
  next();
});

const attempts = new Map();
function throttled(key, max, windowMs) {
  const t = now();
  const rec = (attempts.get(key) || []).filter((x) => t - x < windowMs);
  rec.push(t);
  attempts.set(key, rec);
  return rec.length > max;
}
setInterval(() => { const t = now(); for (const [k, v] of attempts) if (!v.some((x) => t - x < 3600e3)) attempts.delete(k); }, 600e3).unref();

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function auth(req, res, next) {
  const user = core.userFromToken(parseCookies(req.headers.cookie)[COOKIE]);
  if (!user) return res.status(401).json({ error: 'Chưa đăng nhập' });
  req.user = user;
  if (core.phoneHidden(user)) { const j = res.json.bind(res); res.json = (o) => j(maskDeep(o)); }
  next();
}
/** Mask phone numbers (…) for restricted roles: applied to every JSON response and realtime event. */
function maskDeep(o) {
  if (Array.isArray(o)) return o.map(maskDeep);
  if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, k === 'phone' && typeof v === 'string' ? core.maskPhone(v) : k === 'email' && typeof v === 'string' ? core.maskEmail(v) : maskDeep(v)]));
  return o;
}
const need = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Bạn không có quyền thực hiện' });

const str = (v, max) => String(v ?? '').trim().slice(0, max);

/* ---------- Sign-in ---------- */

app.post('/api/login', (req, res) => {
  const username = str(req.body.username, 60);
  const password = String(req.body.password ?? '');
  const key = `login:${req.ip}:${username.toLowerCase()}`;
  if (throttled(key, 8, 10 * 60e3)) return res.status(429).json({ error: 'Thử quá nhiều lần, vui lòng đợi 10 phút' });
  const u = db.prepare('SELECT * FROM users WHERE username = ? AND active = 1').get(username);
  if (!u || !core.verifyPassword(password, u.password_hash)) {
    return res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu' });
  }
  if (u.totp_secret) {
    const code = String(req.body.code ?? '').trim();
    if (!code) return res.status(401).json({ error: 'Nhập mã 6 số từ ứng dụng xác thực', need_code: true });
    if (!verifyTotp(u.totp_secret, code)) return res.status(401).json({ error: 'Mã xác thực không đúng', need_code: true });
  }
  attempts.delete(key);
  // "Keep me signed in" (default): 30 days. Unticked: a short 12-hour session, and the cookie is dropped when the browser closes.
  const remember = req.body.remember !== false;
  const token = core.createSession(u.id, remember ? undefined : 12 * 3600 * 1000);
  setSessionCookie(req, res, token, remember ? 30 * 24 * 3600 : null);
  res.json({ user: core.publicUser(u) });
});

app.post('/api/logout', (req, res) => {
  core.destroySession(parseCookies(req.headers.cookie)[COOKIE]);
  setSessionCookie(req, res, '', 0);
  res.json({ ok: true });
});

app.get('/api/me', auth, (req, res) => {
  const s = core.getSettings();
  res.json({ user: req.user, channel_ids: core.userChannelIds(req.user.id), limits: { sla_minutes: s.sla_minutes, edit_minutes: s.edit_minutes, recall_minutes: s.recall_minutes } });
});

app.post('/api/me/password', auth, (req, res) => {
  const { old_password, new_password } = req.body;
  if (String(new_password || '').length < 8) return res.status(400).json({ error: 'Mật khẩu mới tối thiểu 8 ký tự' });
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!core.verifyPassword(String(old_password || ''), u.password_hash)) {
    return res.status(400).json({ error: 'Mật khẩu hiện tại không đúng' });
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(core.hashPassword(new_password), u.id);
  res.json({ ok: true });
});

/* ---------- Conversations ---------- */

function loadConv(req, res) {
  const conv = core.getConversation(Number(req.params.id));
  if (!conv || !core.canSee(req.user, conv)) { res.status(404).json({ error: 'Không tìm thấy hội thoại' }); return null; }
  return conv;
}

// Contacts: every customer the user may see (including closed or snoozed conversations). Phone numbers are masked by role like other APIs.
app.get('/api/contacts', auth, (req, res) => {
  const list = core.listConversations(req.user, { contacts: true, limit: 5000, hidePhone: core.phoneHidden(req.user), q: String(req.query.q || '').slice(0, 100) });
  res.json({ contacts: list.map((c) => ({ id: c.id, customer_name: c.customer_name, phone: c.phone, email: c.email, stage: c.stage, tags: c.tags,
    channel_type: c.channel_type, channel_name: c.channel_name, avatar_color: c.avatar_color, snoozed: c.snooze_until > Date.now() })) });
});

app.get('/api/conversations', auth, (req, res) => {
  const filter = ['all', 'mine', 'unassigned', 'unread', 'waiting', 'closed'].includes(req.query.filter) ? req.query.filter : 'all';
  const qs = req.query;
  const limit = Math.max(1, Math.min(1000, Number(qs.limit) || 300)), unreadIds = [];
  const list = core.listConversations(req.user, { filter, hidePhone: core.phoneHidden(req.user), q: String(qs.q || '').slice(0, 100),
    channel: qs.channel ? Number(qs.channel) : null, assignee: String(qs.assignee || '').slice(0, 10),
    tag: String(qs.tag || '').slice(0, 40), days: Math.min(Number(qs.days) || 0, 365), limit: limit + 1, unreadIds });
  res.json({ conversations: list.slice(0, limit), more: list.length > limit, unread_ids: unreadIds });
});

app.get('/api/search', auth, (req, res) => {
  res.json({ messages: core.searchMessages(req.user, String(req.query.q || '').slice(0, 100)) });
});

app.get('/api/conversations/:id/search', auth, (req, res) => {
  const conv = loadConv(req, res); if (!conv) return;
  res.json({ messages: core.searchMessages(req.user, String(req.query.q || '').slice(0, 100), { convId: conv.id, limit: 200 }) });
});

app.get('/api/conversations/:id/messages', auth, (req, res) => {
  const conv = loadConv(req, res); if (!conv) return;
  const before = req.query.before ? Number(req.query.before) : null;
  res.json({ conversation: conv, messages: core.listMessages(conv.id, before) });
});

const sendingNow = new Set();
async function postMessage(req, res) {
  const conv = loadConv(req, res); if (!conv) return;
  const cid = str(req.body.client_id, 40);
  if (cid) {
    const old = db.prepare('SELECT id FROM messages WHERE conversation_id = ? AND user_id = ? AND client_id = ?').get(conv.id, req.user.id, cid);
    if (old) return res.json({ message: core.getMessage(old.id) });
  }
  const text = str(req.body.text, 2000);
  const attachments = resolveAttachments(req.body.attachments, `u:${req.user.id}`);
  if (!text && !attachments.length) return res.status(400).json({ error: 'Tin nhắn trống' });
  const replyTo = req.body.reply_to ? Number(req.body.reply_to) : null;
  if (replyTo && !core.messageInConversation(replyTo, conv.id)) return res.status(400).json({ error: 'Tin nhắn được trích dẫn không hợp lệ' });

  if (req.body.note) {
    const message = core.addMessage(conv.id, { direction: 'note', text, userId: req.user.id, attachments, replyTo });
    if (cid) db.prepare('UPDATE messages SET client_id = ? WHERE id = ?').run(cid, message.id);
    return res.json({ message });
  }
  if (conv.channel_type !== 'web' && throttled(`send:${req.user.id}`, 60, 60e3)) {
    return res.status(429).json({ error: 'Gửi quá nhanh, vui lòng chậm lại' });
  }
  const channel = core.getChannel(conv.channel_id);
  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(conv.customer_id);
  const result = await sendOut(channel, customer, text, attachments, baseUrl(req), { human: true, lastInAt: conv.last_in_at });
  const message = core.addMessage(conv.id, {
    direction: 'out', text, userId: req.user.id, status: result.ok ? 'sent' : 'failed', attachments, replyTo,
  });
  if (cid) db.prepare('UPDATE messages SET client_id = ? WHERE id = ?').run(cid, message.id);
  if (result.ids?.length) { message.ext_ids = JSON.stringify(result.ids); db.prepare('UPDATE messages SET ext_ids = ? WHERE id = ?').run(message.ext_ids, message.id); }
  if (conv.assignee_id == null) {
    db.prepare('UPDATE conversations SET assignee_id = ? WHERE id = ?').run(req.user.id, conv.id);
  }
  core.touchConversation(conv.id);
  res.json({ message, error: result.ok ? undefined : result.error });
}
app.post('/api/conversations/:id/messages', auth, wrap(async (req, res) => {
  const cid = str(req.body.client_id, 40), key = `${req.user.id}:${cid}`;
  if (!cid) return postMessage(req, res);
  if (sendingNow.has(key)) return res.status(429).json({ error: 'Tin này đang được gửi' });
  sendingNow.add(key);
  try { await postMessage(req, res); } finally { sendingNow.delete(key); }
}));

app.post('/api/conversations/:id/read', auth, (req, res) => {
  const conv = loadConv(req, res); if (!conv) return;
  db.prepare('UPDATE conversations SET unread = 0 WHERE id = ?').run(conv.id);
  core.touchConversation(conv.id);
  res.json({ ok: true });
});

app.post('/api/conversations/:id/assign', auth, (req, res) => {
  const conv = loadConv(req, res); if (!conv) return;
  const target = req.body.user_id == null ? null : Number(req.body.user_id);
  const isMgr = req.user.role !== 'agent';
  if (!isMgr) {
    const mine = conv.assignee_id === req.user.id;
    const claim = conv.assignee_id == null && target === req.user.id;
    if (!mine && !claim) return res.status(403).json({ error: 'Bạn chỉ có thể nhận hội thoại chưa giao hoặc chuyển hội thoại của mình' });
  }
  let targetUser = null;
  if (target != null) {
    targetUser = db.prepare('SELECT id, name FROM users WHERE id = ? AND active = 1').get(target);
    if (!targetUser) return res.status(400).json({ error: 'Nhân viên không tồn tại' });
  }
  db.prepare('UPDATE conversations SET assignee_id = ? WHERE id = ?').run(target, conv.id);
  const text = targetUser
    ? (target === req.user.id ? `${req.user.name} đã nhận hội thoại` : `${req.user.name} đã chuyển hội thoại cho ${targetUser.name}`)
    : `${req.user.name} đã bỏ giao hội thoại`;
  core.addMessage(conv.id, { direction: 'system', text, userId: req.user.id });
  core.audit(req.user.id, 'assign', conv.customer_name, [{ label: 'Người phụ trách', from: conv.assignee_name || '(chưa giao)', to: targetUser ? targetUser.name : '(chưa giao)' }], conv.id);
  core.touchConversation(conv.id);
  res.json({ conversation: core.getConversation(conv.id) });
});

app.patch('/api/conversations/:id', auth, (req, res) => {
  const conv = loadConv(req, res); if (!conv) return;
  if (Array.isArray(req.body.tags)) {
    const tags = [...new Set(req.body.tags.map((t) => str(t, 30)).filter(Boolean))].slice(0, 10);
    db.prepare('UPDATE conversations SET tags = ? WHERE id = ?').run(JSON.stringify(tags), conv.id);
  }
  if (['open', 'closed'].includes(req.body.status)) {
    db.prepare('UPDATE conversations SET status = ? WHERE id = ?').run(req.body.status, conv.id);
    if (req.body.status === 'closed' && conv.status !== 'closed') core.bus.emit('closed', conv.id);
    if (req.body.status === 'open') db.prepare('UPDATE conversations SET survey_pending = 0 WHERE id = ?').run(conv.id);
  }
  if (req.body.pin_message !== undefined) {
    const id = Number(req.body.pin_message) || 0;
    if (id && !core.messageInConversation(id, conv.id)) return res.status(400).json({ error: 'Tin nhắn không thuộc hội thoại này' });
    let pins = (conv.pins || []).map((p) => p.id);
    if (!id) pins = []; // pin_message: 0 = remove all
    else pins = [id, ...pins.filter((x) => x !== id)].slice(0, core.MAX_PINS); // newest pin first; beyond the limit drop the oldest pin
    db.prepare('UPDATE conversations SET pins = ?, pinned_msg = ? WHERE id = ?').run(JSON.stringify(pins), pins[0] || 0, conv.id);
  }
  if (req.body.unpin_message !== undefined) {
    const id = Number(req.body.unpin_message) || 0;
    const pins = (conv.pins || []).map((p) => p.id).filter((x) => x !== id);
    db.prepare('UPDATE conversations SET pins = ?, pinned_msg = ? WHERE id = ?').run(JSON.stringify(pins), pins[0] || 0, conv.id);
  }
  if (['open', 'closed'].includes(req.body.status) && req.body.status !== conv.status) core.audit(req.user.id, 'status', conv.customer_name, [{ label: 'Trạng thái', from: conv.status === 'closed' ? 'Đã đóng' : 'Đang mở', to: req.body.status === 'closed' ? 'Đã đóng' : 'Đang mở' }], conv.id);
  if (typeof req.body.pinned === 'boolean') db.prepare('UPDATE conversations SET pinned = ? WHERE id = ?').run(req.body.pinned ? 1 : 0, conv.id);
  if (req.body.mark_unread === true) db.prepare('UPDATE conversations SET unread = MAX(unread, 1) WHERE id = ?').run(conv.id);
  if (req.body.snooze_until !== undefined) {
    const t = Number(req.body.snooze_until) || 0;
    db.prepare('UPDATE conversations SET snooze_until = ? WHERE id = ?').run(t > Date.now() ? Math.min(t, Date.now() + 90 * 86400000) : 0, conv.id);
  }
  core.touchConversation(conv.id);
  res.json({ conversation: core.getConversation(conv.id) });
});

app.patch('/api/customers/:id', auth, (req, res) => {
  const row = db.prepare('SELECT id FROM conversations WHERE customer_id = ?').get(Number(req.params.id));
  const conv = row && core.getConversation(row.id);
  if (!conv || !core.canSee(req.user, conv)) return res.status(404).json({ error: 'Không tìm thấy khách hàng' });
  const name = str(req.body.name, 80) || conv.customer_name;
  let phone = str(req.body.phone, 30);
  if (phone.includes('•')) phone = conv.phone; // the number is hidden from this role: do not overwrite it
  if (phone !== conv.phone || req.body.phone_verified === true) db.prepare('UPDATE customers SET phone_self = 0 WHERE id = ?').run(conv.customer_id);
  db.prepare('UPDATE customers SET name = ?, phone = ?, note = ? WHERE id = ?')
    .run(name, phone, str(req.body.note, 1000), conv.customer_id);
  if (req.body.email !== undefined) {
    const email = str(req.body.email, 120);
    if (!email.includes('•')) db.prepare('UPDATE customers SET email = ? WHERE id = ?').run(email, conv.customer_id);
  }
  if (['new', 'quote', 'deposit', 'won', 'lost'].includes(req.body.stage)) db.prepare('UPDATE customers SET stage = ? WHERE id = ?').run(req.body.stage, conv.customer_id);
  if (req.body.fields && typeof req.body.fields === 'object') {
    const f = {}; for (const k of ['people', 'date', 'budget', 'destination']) f[k] = str(req.body.fields[k], 60);
    db.prepare('UPDATE customers SET fields = ? WHERE id = ?').run(JSON.stringify(f), conv.customer_id);
  }
  core.touchConversation(conv.id);
  res.json({ conversation: core.getConversation(conv.id) });
});

/* ---------- Attachments and Dashboard ---------- */

const rawBody = express.raw({ type: () => true, limit: MAX_BYTES });

app.post('/api/upload', auth, rawBody, (req, res) => {
  if (throttled(`upload:${req.user.id}`, 40, 60e3)) return res.status(429).json({ error: 'Tải lên quá nhanh' });
  try {
    const name = decodeURIComponent(String(req.headers['x-filename'] || 'tep'));
    res.json({ file: saveFile(req.body, name, `u:${req.user.id}`) });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// File URLs are random and hard to guess, so external channels (Facebook/Zalo) and customers can download them.
app.get('/files/:id', (req, res) => {
  const f = getFile(req.params.id);
  if (!f || !fs.existsSync(f.path)) return res.sendStatus(404);
  const inline = f.mime.startsWith('image/') || f.mime.startsWith('audio/');
  res.set({
    'Content-Type': f.mime,
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    'Cache-Control': 'public, max-age=604800, immutable',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cross-Origin-Resource-Policy': 'cross-origin',
  });
  res.sendFile(path.basename(f.path), { root: path.dirname(f.path) }); // supports Range so voice messages can be scrubbed
});

app.get('/api/stats', auth, (req, res) => res.json(core.computeStats(req.user)));

/* ---------- Staff ---------- */

app.get('/api/users', auth, (req, res) => {
  const rows = db.prepare('SELECT * FROM users ORDER BY active DESC, name').all();
  if (req.user.role === 'agent') {
    return res.json({ users: rows.filter((u) => u.active).map((u) => ({ id: u.id, name: u.name, role: u.role })) });
  }
  res.json({ users: rows.map((u) => ({ ...core.publicUser(u), channel_ids: core.userChannelIds(u.id) })) });
});

function setUserChannels(userId, ids) {
  tx(() => {
    db.prepare('DELETE FROM user_channels WHERE user_id = ?').run(userId);
    const ins = db.prepare('INSERT OR IGNORE INTO user_channels (user_id, channel_id) VALUES (?,?)');
    for (const id of ids || []) if (db.prepare('SELECT 1 FROM channels WHERE id = ?').get(Number(id))) ins.run(userId, Number(id));
  });
}

app.post('/api/users', auth, need('admin'), (req, res) => {
  const username = str(req.body.username, 40).toLowerCase();
  const name = str(req.body.name, 60);
  const password = String(req.body.password || '');
  const role = ['admin', 'manager', 'agent'].includes(req.body.role) ? req.body.role : 'agent';
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) return res.status(400).json({ error: 'Tên đăng nhập 3-40 ký tự (chữ thường, số, . _ -)' });
  if (!name) return res.status(400).json({ error: 'Vui lòng nhập họ tên' });
  if (password.length < 8) return res.status(400).json({ error: 'Mật khẩu tối thiểu 8 ký tự' });
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return res.status(409).json({ error: 'Tên đăng nhập đã tồn tại' });
  const id = core.createUser({ username, name, password, role });
  setUserChannels(id, req.body.channel_ids);
  res.json({ id });
});

app.patch('/api/users/:id', auth, need('admin'), (req, res) => {
  const id = Number(req.params.id);
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!u) return res.status(404).json({ error: 'Không tìm thấy nhân viên' });
  const b = req.body;
  const role = b.role !== undefined ? (['admin', 'manager', 'agent'].includes(b.role) ? b.role : u.role) : u.role;
  const active = b.active !== undefined ? (b.active ? 1 : 0) : u.active;
  if (id === req.user.id && (role !== 'admin' || !active)) {
    return res.status(400).json({ error: 'Bạn không thể tự hạ quyền hoặc khóa chính mình' });
  }
  const maxLoad = b.max_load !== undefined ? Math.max(0, Math.min(500, Number(b.max_load) || 0)) : u.max_load;
  db.prepare('UPDATE users SET name = ?, role = ?, active = ?, max_load = ? WHERE id = ?').run(str(b.name, 60) || u.name, role, active, maxLoad, id);
  const nm = str(b.name, 60) || u.name, RN = { admin: 'Quản trị viên', manager: 'Quản lý', agent: 'Nhân viên' };
  core.audit(req.user.id, 'user.edit', u.username, [{ label: 'Họ tên', from: u.name, to: nm }, { label: 'Vai trò', from: RN[u.role], to: RN[role] }, { label: 'Trạng thái', from: u.active ? 'Hoạt động' : 'Bị khóa', to: active ? 'Hoạt động' : 'Bị khóa' }, { label: 'Hội thoại mở tối đa', from: u.max_load, to: maxLoad }]);
  if (b.password) {
    if (String(b.password).length < 8) return res.status(400).json({ error: 'Mật khẩu tối thiểu 8 ký tự' });
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(core.hashPassword(String(b.password)), id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  }
  if (!active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  if (Array.isArray(b.channel_ids)) setUserChannels(id, b.channel_ids);
  res.json({ ok: true });
});

/* ---------- Channels ---------- */

function baseUrl(req) {
  if (process.env.BASE_URL) return process.env.BASE_URL.replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto'] || req.protocol;
  return `${proto}://${req.headers.host}`;
}

function shapeChannel(req, c, full) {
  const out = { id: c.id, type: c.type, name: c.name, active: !!c.active };
  if (!full) return out;
  const cfg = JSON.parse(c.config || '{}');
  out.config = maskConfig(cfg);
  out.key = c.key;
  out.connected = !!(cfg.page_id || cfg.oa_id || cfg.bot_username);
  out.url = c.type === 'web' ? `${baseUrl(req)}/w/${c.key}` : `${baseUrl(req)}/webhook/${c.type}/${c.key}`;
  return out;
}

app.get('/api/channels', auth, (req, res) => {
  const rows = db.prepare('SELECT * FROM channels ORDER BY id').all();
  res.json({ channels: rows.map((c) => shapeChannel(req, c, req.user.role !== 'agent')) });
});

function createChannel(type, name, cfg = {}) {
  return Number(db.prepare('INSERT INTO channels (type, name, key, config, created_at) VALUES (?,?,?,?,?)')
    .run(type, name, core.newKey(), JSON.stringify(cfg), now()).lastInsertRowid);
}

app.post('/api/channels', auth, need('admin'), (req, res) => {
  const type = req.body.type;
  if (!['web', 'facebook', 'zalo'].includes(type)) return res.status(400).json({ error: 'Loại kênh không hợp lệ' });
  const name = str(req.body.name, 60);
  if (!name) return res.status(400).json({ error: 'Vui lòng nhập tên kênh' });
  const cfg = cleanConfig(type, req.body.config, {});
  if (type === 'facebook' && !cfg.verify_token) cfg.verify_token = crypto.randomBytes(8).toString('hex');
  res.json({ id: createChannel(type, name, cfg) });
});

/** Telegram: check the token with getMe, create the channel, then register the webhook (Telegram requires HTTPS). */
async function telegramConnect(req, token) {
  if (!/^\d{5,}:[\w-]{20,}$/.test(token)) throw new Error('Token không đúng dạng (ví dụ 123456789:AAH…). Lấy từ @BotFather.');
  const me = await telegramApi(token, 'getMe');
  const exists = db.prepare("SELECT config FROM channels WHERE type = 'telegram'").all().some((r) => JSON.parse(r.config).bot_id === me.id);
  if (exists) throw new Error('Bot này đã được kết nối');
  const secret = crypto.randomBytes(16).toString('hex');
  const name = `Telegram @${me.username}`;
  const id = createChannel('telegram', name, { bot_token: token, bot_id: me.id, bot_username: me.username, webhook_secret: secret });
  try {
    const key = db.prepare('SELECT key FROM channels WHERE id = ?').get(id).key;
    await telegramApi(token, 'setWebhook', { url: `${baseUrl(req)}/webhook/telegram/${key}`, secret_token: secret, allowed_updates: ['message'] });
  } catch (e) {
    db.prepare('DELETE FROM channels WHERE id = ?').run(id);
    throw new Error(/https/i.test(e.message) ? 'Telegram chỉ gửi tin về địa chỉ HTTPS công khai. Hãy triển khai HTTPS và đặt BASE_URL.' : e.message);
  }
  return { id, name };
}
installConnect(app, { auth, need, str, baseUrl, createChannel, telegramConnect });
setInterval(() => refreshZaloTokens().catch(() => {}), 10 * 60 * 1000).unref();
refreshZaloTokens().catch(() => {});

const CONFIG_FIELDS = {
  web: [],
  facebook: ['page_token', 'verify_token', 'app_secret'],
  zalo: ['access_token', 'app_id', 'oa_secret'],
  telegram: [],
};
function cleanConfig(type, input = {}, existing) {
  const out = { ...existing };
  for (const f of CONFIG_FIELDS[type]) {
    if (input[f] === undefined) continue;
    const v = str(input[f], 600);
    if (v.startsWith('••••')) continue; // keep the masked value as it was
    out[f] = v;
  }
  return out;
}

app.patch('/api/channels/:id', auth, need('admin'), (req, res) => {
  const c = db.prepare('SELECT * FROM channels WHERE id = ?').get(Number(req.params.id));
  if (!c) return res.status(404).json({ error: 'Không tìm thấy kênh' });
  const cfg = cleanConfig(c.type, req.body.config, JSON.parse(c.config || '{}'));
  db.prepare('UPDATE channels SET name = ?, active = ?, config = ? WHERE id = ?')
    .run(str(req.body.name, 60) || c.name, req.body.active === undefined ? c.active : (req.body.active ? 1 : 0), JSON.stringify(cfg), c.id);
  res.json({ ok: true });
});

app.delete('/api/channels/:id', auth, need('admin'), (req, res) => {
  const c = core.getChannel(Number(req.params.id));
  if (c?.type === 'telegram' && c.config.bot_token) telegramApi(c.config.bot_token, 'deleteWebhook').catch(() => {});
  db.prepare('DELETE FROM channels WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

/* ---------- Message templates ---------- */

// Shortcut typed as "/chao" in the composer: lowercase without diacritics, a-z 0-9 _ -, up to 20 characters.
const slug = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9_-]+/g, '').slice(0, 20);
function freeShortcut(base, exceptId = 0) {
  const taken = new Set(db.prepare('SELECT shortcut FROM templates WHERE id != ?').all(exceptId).map((r) => r.shortcut));
  let c = base || 'mau', n = 1;
  while (taken.has(c)) c = (base || 'mau').slice(0, 17) + (++n);
  return c;
}

for (const t of db.prepare("SELECT id, title FROM templates WHERE shortcut = ''").all()) {
  db.prepare('UPDATE templates SET shortcut = ? WHERE id = ?').run(freeShortcut(slug(t.title), t.id), t.id);
}
app.get('/api/templates', auth, (_req, res) => {
  res.json({ templates: db.prepare('SELECT * FROM templates ORDER BY title').all() });
});
app.post('/api/templates', auth, need('admin', 'manager'), (req, res) => {
  const title = str(req.body.title, 60), text = str(req.body.text, 2000);
  if (!title || !text) return res.status(400).json({ error: 'Nhập đủ tiêu đề và nội dung' });
  const wanted = slug(req.body.shortcut);
  if (wanted && db.prepare('SELECT 1 FROM templates WHERE shortcut = ?').get(wanted)) return res.status(400).json({ error: 'Phím tắt /{shortcut} đã có, hãy chọn tên khác', params: { shortcut: wanted } });
  const r = db.prepare('INSERT INTO templates (title, text, shortcut) VALUES (?,?,?)').run(title, text, wanted || freeShortcut(slug(title)));
  res.json({ id: Number(r.lastInsertRowid) });
});
app.patch('/api/templates/:id', auth, need('admin', 'manager'), (req, res) => {
  const id = Number(req.params.id);
  const cur = db.prepare('SELECT * FROM templates WHERE id = ?').get(id);
  if (!cur) return res.status(404).json({ error: 'Không tìm thấy mẫu' });
  const title = req.body.title === undefined ? cur.title : str(req.body.title, 60);
  const text = req.body.text === undefined ? cur.text : str(req.body.text, 2000);
  if (!title || !text) return res.status(400).json({ error: 'Nhập đủ tiêu đề và nội dung' });
  let shortcut = cur.shortcut;
  if (req.body.shortcut !== undefined) {
    const wanted = slug(req.body.shortcut);
    if (wanted && db.prepare('SELECT 1 FROM templates WHERE shortcut = ? AND id != ?').get(wanted, id)) return res.status(400).json({ error: 'Phím tắt /{shortcut} đã có, hãy chọn tên khác', params: { shortcut: wanted } });
    shortcut = wanted || freeShortcut(slug(title), id);
  }
  db.prepare('UPDATE templates SET title = ?, text = ?, shortcut = ? WHERE id = ?').run(title, text, shortcut, id);
  res.json({ template: db.prepare('SELECT * FROM templates WHERE id = ?').get(id) });
});
app.delete('/api/templates/:id', auth, need('admin', 'manager'), (req, res) => {
  db.prepare('DELETE FROM templates WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

/* ---------- Push notifications ---------- */

app.get('/api/push/key', auth, (_req, res) => res.json({ key: vapidPublicKey }));
app.post('/api/push/subscribe', auth, (req, res) => {
  const s = req.body.subscription;
  if (!s?.endpoint || !s?.keys?.p256dh || !s?.keys?.auth) return res.status(400).json({ error: 'Đăng ký không hợp lệ' });
  saveSubscription(req.user.id, s);
  res.json({ ok: true });
});
app.post('/api/push/unsubscribe', auth, (req, res) => {
  if (req.body.endpoint) removeSubscription(String(req.body.endpoint));
  res.json({ ok: true });
});

/* ---------- Chat widget embedded on a website (no sign-in for customers) ---------- */

const VISITOR_RE = /^[A-Za-z0-9_-]{16,64}$/;

function publicChannel(req, res) {
  const ch = core.getChannelByKey(req.params.key);
  if (!ch || ch.type !== 'web') { res.status(404).json({ error: 'Kênh không tồn tại' }); return null; }
  return ch;
}

app.get('/w/:key', (req, res) => {
  const ch = core.getChannelByKey(req.params.key);
  if (!ch || ch.type !== 'web') return res.status(404).send('Không tìm thấy');
  res.sendFile(path.join(root, 'public', 'widget.html'));
});

app.get('/public/:key/info', (req, res) => {
  const ch = publicChannel(req, res); if (!ch) return;
  res.json({ name: ch.name });
});

app.post('/public/:key/upload', rawBody, (req, res) => {
  const ch = publicChannel(req, res); if (!ch) return;
  const visitor = String(req.query.visitor || '');
  if (!VISITOR_RE.test(visitor)) return res.status(400).json({ error: 'Dữ liệu không hợp lệ' });
  if (throttled(`pubup:${req.ip}`, 10, 60e3)) return res.status(429).json({ error: 'Bạn tải lên quá nhanh' });
  try {
    const name = decodeURIComponent(String(req.headers['x-filename'] || 'anh.jpg'));
    res.json({ file: saveFile(req.body, name, `v:${visitor}`, { imageOnly: true, allowAudio: true, maxBytes: 5 * 1024 * 1024 }) });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.post('/public/:key/send', (req, res) => {
  const ch = publicChannel(req, res); if (!ch) return;
  const visitor = String(req.body.visitor || '');
  const text = str(req.body.text, 2000);
  const attachments = resolveAttachments(req.body.attachments, `v:${visitor}`);
  if (!VISITOR_RE.test(visitor) || (!text && !attachments.length)) return res.status(400).json({ error: 'Dữ liệu không hợp lệ' });
  if (throttled(`pub:${req.ip}`, 30, 60e3)) return res.status(429).json({ error: 'Bạn gửi quá nhanh' });
  const name = str(req.body.name, 60) || `Khách ${visitor.slice(0, 4)}`;
  const cid = str(req.body.client_id, 40);
  if (cid && db.prepare(`SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN customers cu ON cu.id = c.customer_id
    WHERE cu.channel_id = ? AND cu.external_id = ? AND m.direction = 'in' AND m.client_id = ?`).get(ch.id, visitor, cid)) return res.json({ ok: true });
  const { message } = core.receiveInbound(ch, visitor, name, text, attachments);
  if (cid) db.prepare('UPDATE messages SET client_id = ? WHERE id = ?').run(cid, message.id);
  res.json({ ok: true });
});

// Contact details left by the customer (optional). Only fills EMPTY fields; never overwrites what staff entered.
app.post('/public/:key/contact', (req, res) => {
  const ch = publicChannel(req, res); if (!ch) return;
  const visitor = String(req.body.visitor || '');
  if (!VISITOR_RE.test(visitor)) return res.status(400).json({ error: 'Dữ liệu không hợp lệ' });
  if (throttled(`pubc:${req.ip}`, 10, 60e3)) return res.status(429).json({ error: 'Bạn gửi quá nhanh' });
  const name = str(req.body.name, 60), email = str(req.body.email, 120), phone = str(req.body.phone, 30);
  if ((email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) || (phone && !/^[+\d][\d\s().-]{6,}$/.test(phone))) return res.status(400).json({ error: 'Dữ liệu không hợp lệ' });
  const cu = db.prepare('SELECT * FROM customers WHERE channel_id = ? AND external_id = ?').get(ch.id, visitor);
  if (!cu) return res.status(404).json({ error: 'Không tìm thấy khách hàng' });
  if (!cu.phone && phone) db.prepare('UPDATE customers SET phone_self = 1 WHERE id = ?').run(cu.id);
  db.prepare('UPDATE customers SET name = ?, email = ?, phone = ? WHERE id = ?')
    .run(name && cu.name === `Khách ${visitor.slice(0, 4)}` ? name : cu.name, cu.email || email, cu.phone || phone, cu.id);
  const conv = db.prepare('SELECT id FROM conversations WHERE customer_id = ?').get(cu.id);
  if (conv) core.touchConversation(conv.id);
  res.json({ ok: true });
});

app.post('/public/:key/rate', (req, res) => {
  const ch = publicChannel(req, res); if (!ch) return;
  const visitor = String(req.body.visitor || ''), score = Number(req.body.score);
  if (!VISITOR_RE.test(visitor) || !Number.isInteger(score) || score < 1 || score > 5) return res.status(400).json({ error: 'Dữ liệu không hợp lệ' });
  const conv = db.prepare(`SELECT c.id, c.assignee_id FROM conversations c JOIN customers cu ON cu.id = c.customer_id
    WHERE cu.channel_id = ? AND cu.external_id = ? AND c.survey_pending = 1`).get(ch.id, visitor);
  if (!conv) return res.status(404).json({ error: 'Không có khảo sát nào đang chờ' });
  db.prepare('UPDATE conversations SET survey_pending = 0 WHERE id = ?').run(conv.id);
  db.prepare('INSERT INTO ratings (conversation_id, user_id, score, at) VALUES (?,?,?,?)').run(conv.id, conv.assignee_id, score, Date.now());
  core.addMessage(conv.id, { direction: 'system', text: `Khách đánh giá: ${score}/5` });
  core.touchConversation(conv.id);
  res.json({ ok: true });
});

app.get('/public/:key/messages', (req, res) => {
  const ch = publicChannel(req, res); if (!ch) return;
  const visitor = String(req.query.visitor || '');
  if (!VISITOR_RE.test(visitor)) return res.json({ messages: [] });
  const cu = db.prepare('SELECT id FROM customers WHERE channel_id = ? AND external_id = ?').get(ch.id, visitor);
  const conv = cu && db.prepare('SELECT id FROM conversations WHERE customer_id = ?').get(cu.id);
  const messages = conv ? core.listMessages(conv.id, null, 100)
    .filter((m) => m.direction === 'in' || m.direction === 'out')
    .filter((m) => !m.recalled_at)
    .map((m) => ({ cid: m.direction === 'in' ? m.client_id || undefined : undefined, id: m.id, from: m.direction === 'in' ? 'me' : 'agent', text: m.text, attachments: m.attachments, at: m.created_at, edited: !!m.edited_at })) : [];
  if (conv) db.prepare("UPDATE messages SET seen_at = ? WHERE conversation_id = ? AND direction = 'out' AND seen_at IS NULL").run(Date.now(), conv.id);
  res.json({ messages, survey: !!(conv && db.prepare('SELECT survey_pending AS p FROM conversations WHERE id = ?').get(conv.id).p) });
});

app.get('/public/:key/stream', (req, res) => {
  const ch = publicChannel(req, res); if (!ch) return;
  const visitor = String(req.query.visitor || '');
  if (!VISITOR_RE.test(visitor)) return res.status(400).end();
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  res.write('retry: 3000\n\n');
  const event = `${ch.key}:${visitor}`;
  const onMsg = (m) => res.write(`data: ${JSON.stringify(m)}\n\n`);
  webHub.on(event, onMsg);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { clearInterval(ping); webHub.off(event, onMsg); });
});

/* ---------- Facebook / Zalo OA webhooks ---------- */

async function fetchName(url, headers, pick) {
  try {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
    return pick(await r.json());
  } catch { return null; }
}

async function refineName(channel, externalId, convId) {
  const conv = core.getConversation(convId);
  if (!conv || !/^Khách/.test(conv.customer_name)) return;
  let name = null;
  if (channel.type === 'facebook' && channel.config.page_token) {
    name = await fetchName(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(externalId)}?fields=name&access_token=${encodeURIComponent(channel.config.page_token)}`, {}, (d) => d?.name);
  } else if (channel.type === 'zalo' && channel.config.access_token) {
    name = await fetchName(
      `https://openapi.zalo.me/v3.0/oa/user/detail?data=${encodeURIComponent(JSON.stringify({ user_id: externalId }))}`,
      { access_token: channel.config.access_token }, (d) => d?.data?.display_name);
  }
  if (name) {
    db.prepare('UPDATE customers SET name = ? WHERE id = ?').run(str(name, 80), conv.customer_id);
    core.touchConversation(convId);
  }
}

app.get('/webhook/facebook/:key', (req, res) => {
  const ch = core.getChannelByKey(req.params.key);
  if (ch?.type === 'facebook' && req.query['hub.mode'] === 'subscribe'
      && ch.config.verify_token && req.query['hub.verify_token'] === ch.config.verify_token) {
    return res.type('text/plain').send(String(req.query['hub.challenge'] ?? ''));
  }
  res.sendStatus(403);
});

/** Download the files customers send (images/files) and store them locally, because Facebook/Zalo links expire. */
async function ingestAll(urls, ch) {
  const out = [];
  for (const u of urls.slice(0, 5)) {
    const f = await ingestRemote(u, `c:${ch.id}`);
    if (f) out.push(f);
  }
  return out;
}

async function processFacebook(ch, entry) {
  for (const ev of entry.messaging || []) {
    if (!ev.message || ev.message.is_echo || !ev.sender?.id) continue;
    const text = str(ev.message.text, 2000);
    const urls = (ev.message.attachments || []).map((a) => a?.payload?.url).filter(Boolean);
    const attachments = await ingestAll(urls, ch);
    if (!text && !attachments.length) continue;
    const { convId } = core.receiveInbound(ch, String(ev.sender.id), 'Khách Facebook', text, attachments);
    refineName(ch, String(ev.sender.id), convId);
  }
}

async function processZalo(ch, b) {
  let text = '', attachments = [];
  if (b.event_name === 'user_send_text' && b.message?.text) {
    text = str(b.message.text, 2000);
  } else if (['user_send_image', 'user_send_file'].includes(b.event_name)) {
    const urls = (b.message?.attachments || []).map((a) => a?.payload?.url || a?.payload?.thumbnail).filter(Boolean);
    attachments = await ingestAll(urls, ch);
    text = str(b.message?.text, 2000);
  } else return;
  if (!text && !attachments.length) return;
  const { convId } = core.receiveInbound(ch, String(b.sender.id), 'Khách Zalo', text, attachments);
  refineName(ch, String(b.sender.id), convId);
}

// Manually created channels: each has its own webhook URL (with a key).
app.post('/webhook/facebook/:key', (req, res) => {
  const ch = core.getChannelByKey(req.params.key);
  if (!ch || ch.type !== 'facebook') return res.sendStatus(404);
  if (!verifyFacebookSignature(req.rawBody, req.headers['x-hub-signature-256'], ch.config.app_secret)) return res.sendStatus(403);
  res.sendStatus(200);
  (async () => { for (const entry of req.body?.entry || []) await processFacebook(ch, entry); })().catch((e) => console.error('facebook webhook', e));
});

app.post('/webhook/zalo/:key', (req, res) => {
  const ch = core.getChannelByKey(req.params.key);
  if (!ch || ch.type !== 'zalo') return res.sendStatus(404);
  if (!verifyZaloSignature(req.rawBody, req.headers['x-zevent-signature'], ch.config, req.body?.timestamp)) return res.sendStatus(403);
  res.sendStatus(200);
  const b = req.body || {};
  if (!b.sender?.id) return;
  processZalo(ch, b).catch((e) => console.error('zalo webhook', e));
});

// Channels connected by signing in: one webhook for the whole app; the channel is found by Page / OA id.
app.get('/webhook/facebook', (req, res) => {
  const vt = getPlatform('facebook').verify_token;
  if (vt && req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === vt) return res.type('text/plain').send(String(req.query['hub.challenge'] ?? ''));
  res.sendStatus(403);
});

app.post('/webhook/facebook', (req, res) => {
  const secret = getPlatform('facebook').app_secret;
  if (!secret || !verifyFacebookSignature(req.rawBody, req.headers['x-hub-signature-256'], secret)) return res.sendStatus(403);
  res.sendStatus(200);
  (async () => {
    for (const entry of req.body?.entry || []) {
      const ch = core.getChannelByConfig('facebook', 'page_id', entry.id);
      if (ch) await processFacebook(ch, entry);
    }
  })().catch((e) => console.error('facebook webhook', e));
});

app.post('/webhook/zalo', (req, res) => {
  const p = getPlatform('zalo');
  // The shared webhook receives every OA, so a signature is REQUIRED (verifyZaloSignature skips by default when there is no OA Secret Key).
  if (!p.oa_secret || !p.app_id) return res.sendStatus(403);
  if (!verifyZaloSignature(req.rawBody, req.headers['x-zevent-signature'], { app_id: p.app_id, oa_secret: p.oa_secret }, req.body?.timestamp)) return res.sendStatus(403);
  res.sendStatus(200);
  const b = req.body || {};
  const ch = b.sender?.id && core.getChannelByConfig('zalo', 'oa_id', b.recipient?.id ?? b.oa_id);
  if (ch) processZalo(ch, b).catch((e) => console.error('zalo webhook', e));
});

app.post('/webhook/telegram/:key', (req, res) => {
  const ch = core.getChannelByKey(req.params.key);
  if (!ch || ch.type !== 'telegram') return res.sendStatus(404);
  const got = Buffer.from(String(req.headers['x-telegram-bot-api-secret-token'] || ''));
  const want = Buffer.from(ch.config.webhook_secret || '');
  if (!want.length || got.length !== want.length || !crypto.timingSafeEqual(got, want)) return res.sendStatus(403);
  res.sendStatus(200);
  const m = req.body?.message;
  if (!m?.chat?.id || m.chat.type !== 'private') return; // only private chats with the bot
  (async () => {
    const fileId = m.photo?.length ? m.photo[m.photo.length - 1].file_id : m.document?.file_id;
    let attachments = [];
    if (fileId) {
      const f = await telegramApi(ch.config.bot_token, 'getFile', { file_id: fileId }).catch(() => null);
      if (f?.file_path) attachments = await ingestAll([`https://api.telegram.org/file/bot${ch.config.bot_token}/${f.file_path}`], ch);
    }
    const text = str(m.text ?? m.caption, 2000);
    if (!text && !attachments.length) return;
    const name = str([m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ') || (m.from?.username ? '@' + m.from.username : ''), 80) || 'Khách Telegram';
    core.receiveInbound(ch, String(m.chat.id), name, text, attachments);
  })().catch((e) => console.error('telegram webhook', e));
});

/* ---------- Static files (PWA) ---------- */

const staticHeaders = (res, file) => {
  if (/sw\.js$|manifest\.webmanifest$|index\.html$/.test(file)) res.set('Cache-Control', 'no-cache');
  else if (/[\\/]fonts[\\/].*\.woff2$/.test(file)) res.set('Cache-Control', 'public, max-age=31536000, immutable');
  else if (!res.get('Cache-Control')) res.set('Cache-Control', 'public, max-age=0');
};
app.use(gzipStatic(path.join(root, 'public'), staticHeaders));
app.use(express.static(path.join(root, 'public'), { setHeaders: staticHeaders }));

// The app screens have their own addresses (see the router in public/app.js): all return the same page.
app.get(/^\/(chat|contacts|overview|settings)(\/[^/]*)?$/, (_req, res) => {
  res.set('Cache-Control', 'no-cache').sendFile(path.join(root, 'public', 'index.html'));
});

/* ---------- Internal notes: edit / delete (author, or admin/manager) ---------- */

function loadNote(req, res) {
  const msg = core.getMessage(Number(req.params.id));
  const conv = msg && core.getConversation(msg.conversation_id);
  if (!msg || !conv || !core.canSee(req.user, conv)) { res.status(404).json({ error: 'Không tìm thấy ghi chú' }); return null; }
  if (msg.direction !== 'note') { res.status(400).json({ error: 'Chỉ sửa hoặc xóa được ghi chú nội bộ' }); return null; }
  if (msg.user_id !== req.user.id && !['admin', 'manager'].includes(req.user.role)) { res.status(403).json({ error: 'Bạn chỉ sửa được ghi chú của mình' }); return null; }
  return { msg, conv };
}
/* Quick reactions on messages: internal to staff, never sent to the customer's channel. */
const EMOJI = ['👍', '❤️', '😆', '😮', '😢', '😡'];
app.post('/api/messages/:id/reaction', auth, (req, res) => {
  const msg = core.getMessage(Number(req.params.id));
  const conv = msg && core.getConversation(msg.conversation_id);
  if (!msg || !conv || !core.canSee(req.user, conv)) return res.status(404).json({ error: 'Không tìm thấy tin nhắn' });
  const emoji = String(req.body.emoji || '');
  if (emoji && !EMOJI.includes(emoji)) return res.status(400).json({ error: 'Cảm xúc không hợp lệ' });
  const r = { ...msg.reactions };
  if (emoji && r[req.user.id] !== emoji) r[req.user.id] = emoji; else delete r[req.user.id]; // pressing the same reaction again removes it
  db.prepare('UPDATE messages SET reactions = ? WHERE id = ?').run(JSON.stringify(r), msg.id);
  const message = core.getMessage(msg.id);
  broadcast(conv, { type: 'message_update', conversation: conv, message });
  res.json({ message });
});
app.patch('/api/messages/:id', auth, (req, res) => {
  const f = loadNote(req, res); if (!f) return;
  const text = str(req.body.text, 2000);
  if (!text) return res.status(400).json({ error: 'Ghi chú trống' });
  db.prepare('UPDATE messages SET text = ?, edited_at = ? WHERE id = ?').run(text, Date.now(), f.msg.id);
  const message = core.getMessage(f.msg.id);
  broadcast(f.conv, { type: 'message_update', conversation: f.conv, message });
  res.json({ message });
});
app.delete('/api/messages/:id', auth, (req, res) => {
  const f = loadNote(req, res); if (!f) return;
  db.prepare('DELETE FROM messages WHERE id = ?').run(f.msg.id);
  broadcast(f.conv, { type: 'message_deleted', conversation: f.conv, id: f.msg.id });
  res.json({ ok: true });
});

const clients = new Set(); // { ws, user }
installFeatures({ app, auth, need, wrap, str, clients, sendOut, broadcast, webHub });
app.use('/api', (_req, res) => res.status(404).json({ error: 'Không tìm thấy' }));
app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Dữ liệu không hợp lệ' });
  console.error(err);
  res.status(500).json({ error: 'Lỗi máy chủ' });
});

/* ---------- Realtime (WebSocket for staff) ---------- */

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

server.on('upgrade', (req, socket, head) => {
  if (!req.url.startsWith('/ws')) return socket.destroy();
  const origin = req.headers.origin;
  if (origin) {
    try { if (new URL(origin).host !== req.headers.host) return socket.destroy(); } catch { return socket.destroy(); }
  }
  const user = core.userFromToken(parseCookies(req.headers.cookie)[COOKIE]);
  if (!user) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); return socket.destroy(); }
  wss.handleUpgrade(req, socket, head, (ws) => {
    const client = { ws, user, alive: true, viewing: null, typingUntil: 0 };
    clients.add(client);
    ws.on('pong', () => { client.alive = true; });
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(String(raw)); } catch { return; }
      if (msg.type === 'view') {
        const prev = client.viewing;
        let next = null;
        if (Number.isInteger(msg.id)) {
          const conv = core.getConversation(msg.id);
          if (conv && core.canSee(client.user, conv)) next = conv.id;
        }
        client.viewing = next; client.typingUntil = 0;
        if (prev && prev !== next) sendPresence(prev);
        if (next) sendPresence(next);
      } else if (msg.type === 'typing' && client.viewing) {
        client.typingUntil = now() + 4000;
        sendPresence(client.viewing);
        setTimeout(() => sendPresence(client.viewing), 4100).unref?.();
      }
    });
    const leave = () => { clients.delete(client); if (client.viewing) sendPresence(client.viewing); };
    ws.on('close', leave);
    ws.on('error', leave);
  });
});

/** Tell everyone with a conversation open who is viewing / typing (so two people do not both reply). */
function sendPresence(convId) {
  if (!convId) return;
  const t = now();
  const seen = new Map();
  for (const c of clients) {
    if (c.viewing !== convId) continue;
    const typing = c.typingUntil > t;
    const prev = seen.get(c.user.id);
    seen.set(c.user.id, { id: c.user.id, name: c.user.name, typing: typing || !!prev?.typing });
  }
  const payload = JSON.stringify({ type: 'presence', conversationId: convId, users: [...seen.values()] });
  for (const c of clients) if (c.viewing === convId && c.ws.readyState === 1) c.ws.send(payload);
}

setInterval(() => {
  for (const c of clients) {
    if (!c.alive) { c.ws.terminate(); clients.delete(c); continue; }
    c.alive = false;
    c.ws.ping();
  }
}, 30000).unref();

function broadcast(conv, payload) {
  const text = JSON.stringify(payload);
  let masked = null;
  for (const c of clients) {
    if (c.ws.readyState !== 1 || !core.canSee(c.user, conv)) continue;
    if (core.phoneHidden(c.user)) c.ws.send(masked ??= JSON.stringify(maskDeep(payload)));
    else c.ws.send(text);
  }
}

core.bus.on('message', ({ conversationId, message }) => {
  const conv = core.getConversation(conversationId);
  if (!conv) return;
  broadcast(conv, { type: 'message', conversation: conv, message });
  // Customer website chat: push staff messages (including automated ones) with their id; someone having the chat open = the customer received it
  if (message.direction === 'out' && message.status !== 'failed' && conv.channel_type === 'web') {
    const ch = core.getChannel(conv.channel_id), cu = db.prepare('SELECT external_id FROM customers WHERE id = ?').get(conv.customer_id);
    const event = `${ch.key}:${cu.external_id}`;
    if (webHub.listenerCount(event) > 0) db.prepare('UPDATE messages SET seen_at = ? WHERE id = ?').run(Date.now(), message.id);
    webHub.emit(event, { id: message.id, text: message.text, attachments: message.attachments, at: message.created_at });
  }
  if (message.direction === 'in') notifyInbound(conv, message);
});

core.bus.on('conversation', ({ conversationId }) => {
  const conv = core.getConversation(conversationId);
  if (conv) broadcast(conv, { type: 'conversation', conversation: conv });
});

function notifyInbound(conv, message) {
  const users = db.prepare('SELECT id, role FROM users WHERE active = 1').all()
    .filter((u) => (conv.assignee_id != null ? u.id === conv.assignee_id : core.canSee(u, conv)))
    .map((u) => u.id);
  pushToUsers(users, {
    title: conv.customer_name,
    body: (message.text || core.attLabel(message.attachments)).slice(0, 120),
    conversationId: conv.id,
    tag: `conv-${conv.id}`,
  }).catch(() => {});
}

setInterval(() => db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now()), 3600e3).unref();
/* Snooze expired: the conversation reappears in the list and every device is told. */
setInterval(() => {
  const due = db.prepare('SELECT id FROM conversations WHERE snooze_until > 0 AND snooze_until <= ?').all(Date.now());
  for (const r of due) { db.prepare('UPDATE conversations SET snooze_until = 0, unread = MAX(unread, 1) WHERE id = ?').run(r.id); core.touchConversation(r.id); }
}, 20000).unref();

server.listen(PORT, HOST, () => {
  console.log(`OminiChat đang chạy: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
});

export { server };
