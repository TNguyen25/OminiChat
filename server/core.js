import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { db, now, tx } from './db.js';

export const bus = new EventEmitter();

/* ---------- Passwords and sessions ---------- */

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export function verifyPassword(pw, stored) {
  const [saltHex, hashHex] = String(stored).split(':');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const SESSION_MS = 30 * 24 * 3600 * 1000;

export function createSession(userId, ttlMs = SESSION_MS) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)').run(
    sha(token), userId, now() + ttlMs);
  return token;
}

export function userFromToken(token) {
  if (!token) return null;
  const row = db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`).get(sha(token), now());
  return row ? publicUser(row) : null;
}

export function destroySession(token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token));
}

export function publicUser(u) {
  return { id: u.id, username: u.username, name: u.name, role: u.role, active: !!u.active,
    status: u.status || 'ready', max_load: u.max_load || 0, totp: !!u.totp_secret };
}

/* ---------- General settings, audit log ---------- */

export const SETTING_DEFAULTS = {
  auto_assign: { on: false },
  survey: { on: false },
  greeting: { on: false, text: 'Xin chào {tên khách}! Cảm ơn bạn đã nhắn tin. Nhân viên sẽ phản hồi ngay ạ.' },
  after_hours: { on: false, text: 'Hiện shop đã ngoài giờ làm việc. Chúng tôi sẽ phản hồi {tên khách} ngay khi mở cửa lại ạ.', start: '08:00', end: '21:00' },
  sla_minutes: 15,
  edit_minutes: 15,
  recall_minutes: 10,
  webhook_url: '',
  hide_phone_roles: [],
};
export function getSettings() {
  const out = { ...SETTING_DEFAULTS };
  for (const r of db.prepare('SELECT key, value FROM settings').all()) {
    if (r.key in out) { try { out[r.key] = JSON.parse(r.value); } catch { /* keep the default */ } }
  }
  return out;
}
export function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
}
/** Write an audit entry. changes = [{ label, from, to }] so it can be opened to see "what changed: from → to"; convId to jump to the conversation. */
const short = (v) => String(v ?? '').slice(0, 300);
export function audit(userId, action, detail = '', changes = [], convId = 0) {
  const ch = changes.filter((c) => short(c.from) !== short(c.to)).slice(0, 20).map((c) => ({ label: c.label, from: short(c.from), to: short(c.to) }));
  db.prepare('INSERT INTO audit (at, user_id, action, detail, changes, conv_id) VALUES (?,?,?,?,?,?)').run(Date.now(), userId, action, String(detail).slice(0, 300), JSON.stringify(ch), convId || 0);
}
export const phoneHidden = (user) => getSettings().hide_phone_roles.includes(user.role);
/** Hide email under the same policy as phone numbers. */
export const maskEmail = (e) => (e ? e.replace(/^(.)[^@]*/, '$1•••') : e);
export function maskPhone(p) {
  const s = String(p || '');
  return s.length > 5 ? s.slice(0, 3) + '••••' + s.slice(-2) : s ? '••••' : '';
}

export function userChannelIds(userId) {
  return db.prepare('SELECT channel_id FROM user_channels WHERE user_id = ?').all(userId).map((r) => r.channel_id);
}

/* ---------- Users ---------- */

export function createUser({ username, name, password, role }) {
  const r = db.prepare('INSERT INTO users (username, name, password_hash, role, created_at) VALUES (?,?,?,?,?)')
    .run(username, name, hashPassword(password), role, now());
  return Number(r.lastInsertRowid);
}

/* ---------- Conversation visibility ---------- */

/**
 * Admin/Manager: see everything.
 * Agent: sees conversations assigned to them, or unassigned ones on channels they are allowed.
 */
export function canSee(user, conv, allowedChannels) {
  if (user.role === 'admin' || user.role === 'manager') return true;
  if (conv.assignee_id === user.id) return true;
  if (conv.assignee_id == null) {
    const list = allowedChannels ?? userChannelIds(user.id);
    return list.includes(conv.channel_id);
  }
  return false;
}

/* ---------- Customers / Conversations / Messages ---------- */

const CONV_SELECT = `
  SELECT c.id, c.channel_id, c.customer_id, c.assignee_id, c.status, c.tags, c.unread,
         c.last_text, c.last_message_at, c.created_at, c.first_reply_at, c.pinned, c.snooze_until, c.pinned_msg, c.pins,
         (SELECT text FROM messages pm WHERE pm.id = c.pinned_msg) AS pinned_text,
         (SELECT direction FROM messages x WHERE x.conversation_id = c.id AND x.direction IN ('in','out') AND x.status != 'failed' AND (x.direction = 'in' OR x.user_id IS NOT NULL)
            ORDER BY x.id DESC LIMIT 1) AS last_dir,
         (SELECT MIN(w.created_at) FROM messages w WHERE w.conversation_id = c.id AND w.direction = 'in' AND w.id >
            COALESCE((SELECT MAX(o.id) FROM messages o WHERE o.conversation_id = c.id AND o.direction = 'out' AND o.status != 'failed' AND o.user_id IS NOT NULL), 0)) AS waiting_since,
         (SELECT MAX(i.created_at) FROM messages i WHERE i.conversation_id = c.id AND i.direction = 'in') AS last_in_at,
         c.last_sender, ls.name AS last_sender_name,
         cu.name AS customer_name, cu.phone AS phone, cu.phone_self AS phone_self, cu.email AS email, cu.note AS note, cu.stage AS stage, cu.fields AS fields, cu.avatar_color AS avatar_color,
         ch.name AS channel_name, ch.type AS channel_type,
         u.name AS assignee_name
  FROM conversations c
  JOIN customers cu ON cu.id = c.customer_id
  JOIN channels ch ON ch.id = c.channel_id
  LEFT JOIN users u ON u.id = c.assignee_id
  LEFT JOIN users ls ON ls.id = c.last_sender`;

export const MAX_PINS = 5;
const pinStmt = () => (pinStmt.s ||= db.prepare('SELECT m.id, m.text, m.created_at, m.direction, m.attachments, u.name AS user_name FROM messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.id = ? AND m.recalled_at IS NULL'));
function shapeConv(r) {
  let ids = JSON.parse(r.pins || '[]');
  if (!ids.length && r.pinned_msg) ids = [r.pinned_msg]; // old data only has a single pinned message
  const pins = ids.map((id) => pinStmt().get(id)).filter(Boolean).map((m) => ({ id: m.id, text: m.text, at: m.created_at, from: m.direction === 'in' ? 'customer' : 'staff', user_name: m.user_name || '', files: JSON.parse(m.attachments || '[]').length }));
  return { ...r, tags: JSON.parse(r.tags || '[]'), fields: JSON.parse(r.fields || '{}'), pins };
}

export function getConversation(id) {
  const r = db.prepare(`${CONV_SELECT} WHERE c.id = ?`).get(id);
  return r ? shapeConv(r) : null;
}

/** Normalise for search that ignores case and Vietnamese diacritics ("ngoc" matches "Ngọc"). */
export function norm(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

export function listConversations(user, { filter = 'all', q = '', channel = null, assignee = '', tag = '', days = 0, limit = 300, hidePhone = false, contacts = false, unreadIds = null } = {}) {
  const rows = db.prepare(`${CONV_SELECT} ORDER BY c.last_message_at DESC LIMIT ${contacts ? -1 : 1000}`).all().map(shapeConv);
  const allowed = userChannelIds(user.id);
  const needle = norm(q).trim();
  const since = days > 0 ? Date.now() - days * DAY : 0;
  const t0 = Date.now();
  return rows.filter((c) => {
    if (!canSee(user, c, allowed)) return false;
    // the badge counts every unread conversation, whatever the filters and the loaded page
    if (unreadIds && c.unread && !(c.snooze_until > t0)) unreadIds.push(c.id);
    if (filter === 'mine' && c.assignee_id !== user.id) return false;
    if (filter === 'unassigned' && c.assignee_id != null) return false;
    if (filter === 'unread' && !c.unread) return false;
    if (filter === 'waiting' && !(c.status === 'open' && c.last_dir === 'in')) return false;
    if (filter === 'closed' ? c.status !== 'closed' : c.status === 'closed' && filter !== 'all') return false;
    if (channel && c.channel_id !== channel) return false;
    if (assignee === 'none' && c.assignee_id != null) return false;
    if (assignee && assignee !== 'none' && c.assignee_id !== Number(assignee)) return false;
    if (tag && !c.tags.includes(tag)) return false;
    if (since && c.last_message_at < since) return false;
    if (!contacts && c.snooze_until > t0) return false; // snoozed: temporarily hidden from every list
    if (needle && !norm(`${c.customer_name} ${hidePhone ? '' : `${c.phone || ''} ${c.email || ''}`} ${contacts ? '' : c.last_text || ''} ${c.tags.join(' ')}`).includes(needle)) return false;
    return true;
  }).sort((a, b) => (b.pinned - a.pinned)
    // "Needs reply": the longest-waiting customer first. Other lists: newest message first.
    || (filter === 'waiting' ? a.waiting_since - b.waiting_since : b.last_message_at - a.last_message_at)).slice(0, limit);
}

/** Search message content. convId = null: search every conversation the user may see. */
export function searchMessages(user, q, { convId = null, limit = 40 } = {}) {
  const words = norm(q).match(/[\p{L}\p{N}]+/gu);
  if (!words || words.join('').length < 2) return [];
  const match = `"${words.join(' ')}"*`; // consecutive words; the last word matches as a prefix
  const rows = db.prepare(`SELECT m.id, m.conversation_id, m.direction, m.text, m.created_at, m.user_id, su.name AS user_name FROM msg_fts JOIN messages m ON m.id = msg_fts.rowid
    LEFT JOIN users su ON su.id = m.user_id
    WHERE msg_fts MATCH ? ${convId ? 'AND m.conversation_id = ?' : ''} ORDER BY m.id DESC LIMIT 600`).all(...(convId ? [match, convId] : [match]));
  const allowed = userChannelIds(user.id);
  const convCache = new Map();
  const conv = (id) => { if (!convCache.has(id)) { const c = getConversation(id); convCache.set(id, c && canSee(user, c, allowed) ? c : null); } return convCache.get(id); };
  const out = [];
  for (const m of rows) {
    const c = conv(m.conversation_id);
    if (!c) continue;
    out.push({ id: m.id, conversation_id: m.conversation_id, direction: m.direction, created_at: m.created_at,
      text: m.text, user_id: m.user_id, user_name: m.user_name, customer_name: c.customer_name, channel_type: c.channel_type, avatar_color: c.avatar_color });
    if (out.length >= limit) break;
  }
  return out;
}

const COLORS = 8;
export function getOrCreateConversation(channel, externalId, name) {
  return tx(() => {
    let cu = db.prepare('SELECT * FROM customers WHERE channel_id = ? AND external_id = ?').get(channel.id, externalId);
    if (!cu) {
      const r = db.prepare('INSERT INTO customers (channel_id, external_id, name, avatar_color, created_at) VALUES (?,?,?,?,?)')
        .run(channel.id, externalId, name || 'Khách mới', Math.floor(Math.random() * COLORS), now());
      cu = db.prepare('SELECT * FROM customers WHERE id = ?').get(r.lastInsertRowid);
    } else if (name && cu.name !== name && /^Khách/.test(cu.name)) {
      db.prepare('UPDATE customers SET name = ? WHERE id = ?').run(name, cu.id);
    }
    let conv = db.prepare('SELECT id FROM conversations WHERE customer_id = ?').get(cu.id);
    if (!conv) {
      const r = db.prepare('INSERT INTO conversations (channel_id, customer_id, last_message_at, created_at) VALUES (?,?,?,?)')
        .run(channel.id, cu.id, now(), now());
      conv = { id: Number(r.lastInsertRowid) };
    }
    return conv.id;
  });
}

const MSG_SELECT = `
  SELECT m.id, m.conversation_id, m.direction, m.user_id, m.text, m.status, m.created_at,
         m.attachments, m.reply_to, m.edited_at, m.reactions, m.seen_at, m.recalled_at, m.client_id, u.name AS user_name,
         r.text AS reply_text, r.direction AS reply_dir, r.attachments AS reply_att, ru.name AS reply_user
  FROM messages m
  LEFT JOIN users u ON u.id = m.user_id
  LEFT JOIN messages r ON r.id = m.reply_to
  LEFT JOIN users ru ON ru.id = r.user_id`;

export function getMessage(id) {
  const r = db.prepare(`${MSG_SELECT} WHERE m.id = ?`).get(id);
  return r ? shapeMsg(r) : null;
}

function shapeMsg(r) {
  const { reply_text, reply_dir, reply_att, reply_user, attachments, ...m } = r;
  m.attachments = JSON.parse(attachments || '[]');
  m.reactions = JSON.parse(m.reactions || '{}');
  if (m.recalled_at) { m.text = ''; m.attachments = []; }
  if (m.reply_to) {
    const att = JSON.parse(reply_att || '[]');
    m.reply = { id: m.reply_to, direction: reply_dir, user_name: reply_user,
      text: reply_text || (att.length ? attLabel(att) : '') };
  }
  return m;
}

export function attLabel(att) {
  if (!att.length) return '';
  if (att.every((a) => a.audio)) return '[Tin thoại]';
  return att.every((a) => a.image) ? '[Hình ảnh]' : `[Tệp] ${att[0].name}`;
}

export function addMessage(convId, { direction, text = '', userId = null, status = 'sent', attachments = [], replyTo = null, auto = false }) {
  const t = now();
  const preview = (text || attLabel(attachments)).slice(0, 200);
  const m = tx(() => {
    const r = db.prepare(`INSERT INTO messages (conversation_id, direction, user_id, text, status, created_at, attachments, reply_to)
      VALUES (?,?,?,?,?,?,?,?)`).run(convId, direction, userId, text, status, t, JSON.stringify(attachments), replyTo);
    if (direction === 'in') {
      db.prepare(`UPDATE conversations SET last_text = ?, last_sender = NULL, last_message_at = ?, unread = unread + 1,
        status = 'open', snooze_until = 0, survey_pending = 0 WHERE id = ?`).run(preview, t, convId);
    } else if (direction === 'out' && auto) {
      db.prepare('UPDATE conversations SET last_text = ?, last_sender = 0, last_message_at = ?, last_auto_at = ? WHERE id = ?').run(preview, t, t, convId);
    } else if (direction === 'out') {
      db.prepare(`UPDATE conversations SET last_text = ?, last_sender = ?, last_message_at = ?, unread = 0,
        first_reply_at = COALESCE(first_reply_at, ?) WHERE id = ?`).run(preview, userId ?? 0, t, status === 'failed' ? null : t, convId);
    }
    return shapeMsg(db.prepare(`${MSG_SELECT} WHERE m.id = ?`).get(r.lastInsertRowid));
  });
  bus.emit('message', { conversationId: convId, message: m });
  if (direction === 'in') bus.emit('inbound', { conversationId: convId, message: m });
  return m;
}

export function listMessages(convId, beforeId = null, limit = 60) {
  const rows = beforeId
    ? db.prepare(`${MSG_SELECT} WHERE m.conversation_id = ? AND m.id < ? ORDER BY m.id DESC LIMIT ?`).all(convId, beforeId, limit)
    : db.prepare(`${MSG_SELECT} WHERE m.conversation_id = ? ORDER BY m.id DESC LIMIT ?`).all(convId, limit);
  return rows.reverse().map(shapeMsg);
}

export function messageInConversation(msgId, convId) {
  return !!db.prepare('SELECT 1 FROM messages WHERE id = ? AND conversation_id = ?').get(msgId, convId);
}

export function setMessageStatus(id, status) {
  db.prepare('UPDATE messages SET status = ? WHERE id = ?').run(status, id);
}

export function touchConversation(convId) {
  bus.emit('conversation', { conversationId: convId });
}

/** Receive a message from a customer (shared by all channels). */
export function receiveInbound(channel, externalId, customerName, text, attachments = []) {
  const convId = getOrCreateConversation(channel, externalId, customerName);
  const message = addMessage(convId, { direction: 'in', text, attachments });
  return { convId, message };
}

/* ---------- Statistics (Dashboard) ---------- */

const DAY = 24 * 3600 * 1000;
const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

/**
 * Each "waiting turn": from the customer's first unanswered message to a staff reply.
 * Automated and failed messages do not count as replies. first = the conversation's first turn.
 */
export function replyWaits(after = 0) {
  const rows = db.prepare(`SELECT conversation_id, direction, user_id, created_at FROM messages
    WHERE (direction = 'in' OR (direction = 'out' AND user_id IS NOT NULL AND status != 'failed'))
      AND conversation_id IN (SELECT conversation_id FROM messages WHERE created_at >= ? AND direction = 'out' AND user_id IS NOT NULL)
    ORDER BY conversation_id, id`).all(after);
  const out = [];
  let conv = null, since = null, first = true;
  for (const m of rows) {
    if (m.conversation_id !== conv) { conv = m.conversation_id; since = null; first = true; }
    if (m.direction === 'in') since ??= m.created_at;
    else if (since != null) {
      out.push({ conversation_id: conv, user_id: m.user_id, at: m.created_at, wait: m.created_at - since, first });
      since = null; first = false;
    }
  }
  return out;
}

/**
 * Figures within the conversations the user may see.
 * Admin/Manager see everything; an agent only sees their own.
 */
export function computeStats(user) {
  const t = now();
  const today0 = startOfDay(t);
  const week0 = today0 - 6 * DAY;
  const convs = listConversations(user, { filter: 'all', limit: 1000 });
  const ids = new Set(convs.map((c) => c.id));
  const open = convs.filter((c) => c.status === 'open');

  const msgs = db.prepare(`SELECT conversation_id, direction, user_id, created_at FROM messages
    WHERE created_at >= ? AND direction IN ('in','out') ORDER BY id`).all(week0).filter((m) => ids.has(m.conversation_id));

  const days = Array.from({ length: 7 }, (_, i) => ({ day: week0 + i * DAY, inbound: 0, outbound: 0 }));
  const byAgent = new Map();
  const byChannel = new Map();
  const convById = new Map(convs.map((c) => [c.id, c]));
  let inToday = 0, outToday = 0;
  for (const m of msgs) {
    const d = days[Math.min(6, Math.floor((m.created_at - week0) / DAY))];
    if (m.direction === 'in') d.inbound++; else d.outbound++;
    if (m.created_at >= today0) {
      if (m.direction === 'in') inToday++; else outToday++;
    }
    if (m.direction === 'out' && m.user_id) byAgent.set(m.user_id, (byAgent.get(m.user_id) || 0) + 1);
    const c = convById.get(m.conversation_id);
    if (c && m.direction === 'in') byChannel.set(c.channel_name, (byChannel.get(c.channel_name) || 0) + 1);
  }

  const scores = db.prepare('SELECT conversation_id, score FROM ratings WHERE at >= ?').all(Date.now() - 30 * DAY).filter((r) => ids.has(r.conversation_id));

  // Turns answered in the last 7 days: the first turn separately, and all turns.
  const recent = replyWaits(week0).filter((w) => w.at >= week0 && ids.has(w.conversation_id));
  const mid = (list) => (list.length ? list.map((w) => w.wait).sort((a, b) => a - b)[Math.floor(list.length / 2)] : null);
  const firsts = recent.filter((w) => w.first);

  const agents = db.prepare('SELECT id, name, role FROM users WHERE active = 1').all()
    .filter((u) => user.role !== 'agent' || u.id === user.id)
    .map((u) => ({
      id: u.id, name: u.name, role: u.role,
      open: open.filter((c) => c.assignee_id === u.id).length,
      waiting: open.filter((c) => c.assignee_id === u.id && c.last_dir === 'in').length,
      replies7d: byAgent.get(u.id) || 0,
    }));

  return {
    scope: user.role === 'agent' ? 'mine' : 'all',
    open: open.length,
    unassigned: open.filter((c) => c.assignee_id == null).length,
    waiting: open.filter((c) => c.last_dir === 'in').length,
    inToday, outToday,
    newToday: convs.filter((c) => c.created_at >= today0).length,
    medianFirstReplyMs: mid(firsts),
    repliedCount: firsts.length,
    medianReplyMs: mid(recent),
    turnCount: recent.length,
    ratingCount: scores.length,
    ratingAvg: scores.length ? Math.round((scores.reduce((a, r) => a + r.score, 0) / scores.length) * 10) / 10 : null,
    days,
    agents,
    channels: [...byChannel].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
  };
}

/* ---------- Channels ---------- */

export function getChannelByKey(key) {
  const r = db.prepare('SELECT * FROM channels WHERE key = ? AND active = 1').get(key);
  return r ? { ...r, config: JSON.parse(r.config || '{}') } : null;
}

/** Find a channel by a config field (page_id, oa_id), used by the app-wide shared webhook. */
export function getChannelByConfig(type, field, value) {
  if (!['page_id', 'oa_id'].includes(field) || value == null) return null;
  const r = db.prepare(`SELECT * FROM channels WHERE type = ? AND active = 1 AND json_extract(config, '$.${field}') = ?`).get(type, String(value));
  return r ? { ...r, config: JSON.parse(r.config || '{}') } : null;
}

export function getChannel(id) {
  const r = db.prepare('SELECT * FROM channels WHERE id = ?').get(id);
  return r ? { ...r, config: JSON.parse(r.config || '{}') } : null;
}

export function newKey() {
  return crypto.randomBytes(12).toString('base64url');
}
