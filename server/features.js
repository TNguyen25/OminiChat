import { telegramApi } from './channels.js';
/* Business features: auto-assignment, automated messages, rules, macros, reminders, bookings, audit log,
   reports, SLA, webhook, backup, two-factor. Installed into the app with installFeatures(deps). */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, DATA_DIR } from './db.js';
import * as core from './core.js';
import { pushToUsers } from './push.js';

const DAY = 86400000;
export const STAGES = [['new', 'Mới'], ['quote', 'Đã báo giá'], ['deposit', 'Đã cọc'], ['won', 'Đã chốt'], ['lost', 'Không chốt']];
const STAGE_KEYS = STAGES.map(([k]) => k);
const BOOKING_STATUS = ['hold', 'deposit', 'paid', 'cancelled'];

/* ----- Variables in templates / automated messages ----- */
export function fillVars(text, { customerName = '', phone = '', agentName = '' } = {}) {
  const first = String(customerName).trim().split(/\s+/).slice(-1)[0] || '';
  const map = { 'tên khách': customerName, 'ten khach': customerName, 'tên': first, 'ten': first, 'sđt': phone, 'sdt': phone, 'nhân viên': agentName, 'nhan vien': agentName };
  return String(text).replace(/\{([^{}]{1,20})\}/g, (m, k) => (k.toLowerCase() in map ? map[k.toLowerCase()] : m));
}

/* ----- Business hours (Vietnam time) ----- */
function vnMinutes(t = Date.now()) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(t));
  return (Number(p.find((x) => x.type === 'hour').value) % 24) * 60 + Number(p.find((x) => x.type === 'minute').value);
}
const toMin = (s) => { const [h, m] = String(s || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
export function isAfterHours(cfg, t = Date.now()) {
  const n = vnMinutes(t), a = toMin(cfg.start), b = toMin(cfg.end);
  return a <= b ? !(n >= a && n < b) : !(n >= a || n < b);
}

/* ----- Two-factor authentication (TOTP, RFC 6238) ----- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const newTotpSecret = () => {
  const b = crypto.randomBytes(20); let bits = '', out = '';
  for (const x of b) bits += x.toString(2).padStart(8, '0');
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
};
function b32decode(s) {
  let bits = '';
  for (const c of s.replace(/=+$/, '').toUpperCase()) bits += B32.indexOf(c).toString(2).padStart(5, '0');
  const out = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}
function totpAt(secret, counter) {
  const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', b32decode(secret)).update(buf).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
export function verifyTotp(secret, code, t = Date.now()) {
  const c = Math.floor(t / 30000), s = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(s)) return false;
  return [-1, 0, 1].some((d) => crypto.timingSafeEqual(Buffer.from(totpAt(secret, c + d)), Buffer.from(s)));
}
export const totpNow = (secret) => totpAt(secret, Math.floor(Date.now() / 30000));

/* ----- Outbound webhook (http/https only, never internal addresses) ----- */
export function safeWebhookUrl(u) {
  try {
    const x = new URL(u);
    if (!/^https?:$/.test(x.protocol)) return false;
    const h = x.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || h === '[::1]') return false;
    if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return false;
    return true;
  } catch { return false; }
}

const csvCell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // guard against formula injection when opened in Excel
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (rows) => '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

import { linkPreview } from './linkpreview.js';

export function installFeatures({ app, auth, need, wrap, str, clients, sendOut, broadcast, webHub }) {
  const sendToUser = (userId, payload) => {
    const t = JSON.stringify(payload);
    for (const c of clients) if (c.user.id === userId && c.ws.readyState === 1) c.ws.send(t);
  };
  const convOf = (req, res, id) => {
    const conv = core.getConversation(Number(id));
    if (!conv || !core.canSee(req.user, conv)) { res.status(404).json({ error: 'Không tìm thấy hội thoại' }); return null; }
    return conv;
  };

  /* ----- Settings ----- */
  app.get('/api/settings', auth, need('admin', 'manager'), (_req, res) => res.json({ settings: core.getSettings() }));
  app.put('/api/settings', auth, need('admin'), (req, res) => {
    const b = req.body || {}, cur = core.getSettings();
    const time = (v, d) => (/^\d{1,2}:\d{2}$/.test(String(v)) ? String(v) : d);
    const mins = (v, d) => Math.max(0, Math.min(1440, Number(v) >= 0 ? Math.round(Number(v)) : d));
    if (b.auto_assign) core.setSetting('auto_assign', { on: !!b.auto_assign.on });
    if (b.survey) core.setSetting('survey', { on: !!b.survey.on });
    if (b.greeting) core.setSetting('greeting', { on: !!b.greeting.on, text: str(b.greeting.text, 500) || cur.greeting.text });
    if (b.after_hours) core.setSetting('after_hours', { on: !!b.after_hours.on, text: str(b.after_hours.text, 500) || cur.after_hours.text, start: time(b.after_hours.start, cur.after_hours.start), end: time(b.after_hours.end, cur.after_hours.end) });
    if (b.sla_minutes !== undefined) core.setSetting('sla_minutes', Math.max(1, Math.min(1440, Number(b.sla_minutes) || 15)));
    if (b.edit_minutes !== undefined) core.setSetting('edit_minutes', mins(b.edit_minutes, 15));
    if (b.recall_minutes !== undefined) core.setSetting('recall_minutes', mins(b.recall_minutes, 10));
    if (b.webhook_url !== undefined) {
      const u = str(b.webhook_url, 300);
      if (u && !safeWebhookUrl(u)) return res.status(400).json({ error: 'Webhook phải là địa chỉ http(s) công khai (không dùng localhost/mạng nội bộ)' });
      core.setSetting('webhook_url', u);
    }
    if (Array.isArray(b.hide_phone_roles)) core.setSetting('hide_phone_roles', b.hide_phone_roles.filter((r) => ['manager', 'agent'].includes(r)));
    const now2 = core.getSettings(), L = { survey: 'Khảo sát hài lòng', auto_assign: 'Tự chia hội thoại', greeting: 'Tin chào', after_hours: 'Tin ngoài giờ', sla_minutes: 'Cảnh báo chờ quá (phút)', edit_minutes: 'Cho sửa tin (phút)', recall_minutes: 'Cho thu hồi tin (phút)', webhook_url: 'Webhook', hide_phone_roles: 'Ẩn số điện thoại với' };
    const hideUrl = (u) => { try { return u ? new URL(u).origin + '/…' : '(trống)'; } catch { return '(đã đặt)'; } }; // a webhook URL may contain a secret: the log records only the domain
    const show = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? `${v.on ? 'Bật' : 'Tắt'}${v.start ? ` (${v.start}–${v.end})` : ''}${v.text ? ' · ' + v.text : ''}` : Array.isArray(v) ? v.join(', ') || '(không)' : v === '' ? '(trống)' : v);
    core.audit(req.user.id, 'settings', Object.keys(b).map((k) => L[k] || k).join(', '), Object.keys(L).filter((k) => JSON.stringify(cur[k]) !== JSON.stringify(now2[k])).map((k) => ({ label: L[k], from: k === 'webhook_url' ? hideUrl(cur[k]) : show(cur[k]), to: k === 'webhook_url' ? hideUrl(now2[k]) : show(now2[k]) })));
    res.json({ settings: core.getSettings() });
  });

  /* ----- Link preview ----- */
  const lpHits = new Map();
  app.get('/api/link-preview', auth, wrap(async (req, res) => {
    const url = str(req.query.url, 500);
    if (!/^https?:\/\//i.test(url)) return res.status(400).json({ error: 'Link không hợp lệ' });
    const t = Date.now(), rec = (lpHits.get(req.user.id) || []).filter((x) => t - x < 60e3);
    rec.push(t); lpHits.set(req.user.id, rec);
    if (rec.length > 30) return res.status(429).json({ error: 'Xem trước quá nhanh' });
    try { res.json({ preview: await linkPreview(url) }); } catch { res.status(404).json({ error: 'Không xem trước được link này' }); }
  }));

  /* ----- Edit / recall messages sent by staff -----
     Website channel (the customer sees the change) and Telegram. Facebook/Zalo OA: no verified official API, so not allowed. */
  function loadOwnOut(req, res, kind) {
    const msg = core.getMessage(Number(req.params.id));
    const conv = msg && core.getConversation(msg.conversation_id);
    if (!msg || !conv || !core.canSee(req.user, conv)) { res.status(404).json({ error: 'Không tìm thấy tin nhắn' }); return null; }
    if (msg.direction !== 'out' || msg.recalled_at) { res.status(400).json({ error: 'Chỉ sửa/thu hồi được tin nhân viên đã gửi' }); return null; }
    const mine = msg.user_id === req.user.id, mgr = ['admin', 'manager'].includes(req.user.role);
    if (!mine && !(kind === 'recall' && mgr)) { res.status(403).json({ error: 'Bạn chỉ sửa được tin của mình' }); return null; }
    if (conv.channel_type !== 'web' && !(conv.channel_type === 'telegram' && msg.ext_ids)) { res.status(400).json({ error: 'Kênh này chưa hỗ trợ sửa/thu hồi tin đã gửi cho khách' }); return null; }
    const lim = core.getSettings()[kind === 'edit' ? 'edit_minutes' : 'recall_minutes'];
    if (!lim || Date.now() - msg.created_at > lim * 60000) { res.status(400).json({ error: 'Đã quá {minutes} phút cho phép', params: { minutes: lim || 0 } }); return null; }
    if (msg.seen_at) { res.status(400).json({ error: 'Khách đã nhận tin này, không thể thay đổi' }); return null; }
    return { msg, conv };
  }
  const toWidget = (conv, payload) => {
    const ch = core.getChannel(conv.channel_id), cu = db.prepare('SELECT external_id FROM customers WHERE id = ?').get(conv.customer_id);
    webHub.emit(`${ch.key}:${cu.external_id}`, payload);
  };
  // Telegram: change it on the channel first; if the channel refuses, keep the message in the app unchanged.
  async function onTelegram(res, f, method, extra = {}) {
    if (f.conv.channel_type !== 'telegram') return true;
    const token = core.getChannel(f.conv.channel_id).config.bot_token;
    const chat_id = db.prepare('SELECT external_id FROM customers WHERE id = ?').get(f.conv.customer_id).external_id;
    try {
      for (const message_id of JSON.parse(f.msg.ext_ids)) await telegramApi(token, method, { chat_id, message_id, ...extra });
      return true;
    } catch (e) { res.status(502).json({ error: 'Telegram từ chối yêu cầu này' }); return false; }
  }
  app.post('/api/messages/:id/edit', auth, wrap(async (req, res) => {
    const f = loadOwnOut(req, res, 'edit'); if (!f) return;
    const text = str(req.body.text, 2000);
    if (!text) return res.status(400).json({ error: 'Tin nhắn trống' });
    if (f.msg.attachments?.length) return res.status(400).json({ error: 'Tin có ảnh/tệp không sửa được, hãy thu hồi' });
    if (!await onTelegram(res, f, 'editMessageText', { text })) return;
    db.prepare('UPDATE messages SET text = ?, edited_at = ? WHERE id = ?').run(text, Date.now(), f.msg.id);
    const message = core.getMessage(f.msg.id);
    toWidget(f.conv, { type: 'edit', id: f.msg.id, text });
    broadcast(f.conv, { type: 'message_update', conversation: f.conv, message });
    core.audit(req.user.id, 'message.edit', `#${f.msg.id} · ${f.conv.customer_name}`, [{ label: 'Nội dung tin', from: f.msg.text, to: text }], f.conv.id);
    res.json({ message });
  }));
  app.post('/api/messages/:id/recall', auth, wrap(async (req, res) => {
    const f = loadOwnOut(req, res, 'recall'); if (!f) return;
    if (!await onTelegram(res, f, 'deleteMessage')) return;
    db.prepare('UPDATE messages SET recalled_at = ? WHERE id = ?').run(Date.now(), f.msg.id);
    const message = core.getMessage(f.msg.id);
    toWidget(f.conv, { type: 'recall', id: f.msg.id });
    broadcast(f.conv, { type: 'message_update', conversation: f.conv, message });
    core.audit(req.user.id, 'message.recall', `#${f.msg.id} · ${f.conv.customer_name}`, [{ label: 'Tin nhắn', from: f.msg.text, to: '(đã thu hồi)' }], f.conv.id);
    res.json({ message });
  }));

  /* ----- Staff status ----- */
  app.patch('/api/me/status', auth, (req, res) => {
    if (!['ready', 'busy', 'off'].includes(req.body.status)) return res.status(400).json({ error: 'Trạng thái không hợp lệ' });
    db.prepare('UPDATE users SET status = ? WHERE id = ?').run(req.body.status, req.user.id);
    res.json({ status: req.body.status });
  });

  /* ----- Auto-assignment: round-robin over staff who are online, ready and have capacity ----- */
  const lastAssigned = new Map();
  function pickAgent(conv) {
    const online = new Set([...clients].filter((c) => c.ws.readyState === 1).map((c) => c.user.id));
    const rows = db.prepare("SELECT * FROM users WHERE active = 1 AND role = 'agent' AND status = 'ready'").all();
    const loads = new Map(db.prepare("SELECT assignee_id AS id, COUNT(*) AS n FROM conversations WHERE status = 'open' AND assignee_id IS NOT NULL GROUP BY assignee_id").all().map((r) => [r.id, r.n]));
    const ok = rows.filter((u) => online.has(u.id) && core.userChannelIds(u.id).includes(conv.channel_id)
      && !(u.max_load > 0 && (loads.get(u.id) || 0) >= u.max_load));
    ok.sort((a, b) => ((loads.get(a.id) || 0) - (loads.get(b.id) || 0)) || ((lastAssigned.get(a.id) || 0) - (lastAssigned.get(b.id) || 0)));
    return ok[0] || null;
  }

  /* ----- Send automated messages (not counted as a staff first reply) ----- */
  async function autoReply(conv, text) {
    const channel = core.getChannel(conv.channel_id);
    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(conv.customer_id);
    const body = fillVars(text, { customerName: conv.customer_name, phone: conv.phone });
    let ok = false;
    try { ok = (await sendOut(channel, customer, body, [], process.env.BASE_URL || '')).ok; } catch { ok = false; }
    core.addMessage(conv.id, { direction: 'out', text: body, userId: null, status: ok ? 'sent' : 'failed', auto: true });
  }

  /* ----- Actions shared by rules and macros ----- */
  function applyAction(conv, action, value, userId = null) {
    if (action === 'tag' && value) {
      const tags = [...new Set([...conv.tags, String(value).slice(0, 30)])].slice(0, 10);
      db.prepare('UPDATE conversations SET tags = ? WHERE id = ?').run(JSON.stringify(tags), conv.id);
    } else if (action === 'stage' && STAGE_KEYS.includes(value)) {
      db.prepare('UPDATE customers SET stage = ? WHERE id = ?').run(value, conv.customer_id);
    } else if (action === 'assign' && value) {
      const u = db.prepare('SELECT id, name FROM users WHERE id = ? AND active = 1').get(Number(value));
      if (u) {
        db.prepare('UPDATE conversations SET assignee_id = ? WHERE id = ?').run(u.id, conv.id);
        core.addMessage(conv.id, { direction: 'system', text: `Hệ thống giao hội thoại cho ${u.name}` });
      }
    } else if (action === 'assign_me' && userId) {
      db.prepare('UPDATE conversations SET assignee_id = ? WHERE id = ?').run(userId, conv.id);
    } else if (action === 'close') {
      db.prepare("UPDATE conversations SET status = 'closed' WHERE id = ?").run(conv.id);
      if (conv.status !== 'closed') core.bus.emit('closed', conv.id);
    }
  }

  /* ----- Website conversation closed: invite the customer to rate it (only if staff replied since the last rating) ----- */
  core.bus.on('closed', (id) => {
    const conv = core.getConversation(id);
    if (!core.getSettings().survey.on || !conv || conv.channel_type !== 'web') return;
    const replied = db.prepare(`SELECT 1 FROM messages WHERE conversation_id = ? AND direction = 'out' AND user_id IS NOT NULL
      AND created_at > COALESCE((SELECT MAX(at) FROM ratings WHERE conversation_id = ?), 0)`).get(id, id);
    if (!replied) return;
    db.prepare('UPDATE conversations SET survey_pending = 1 WHERE id = ?').run(id);
    const ch = core.getChannel(conv.channel_id), cu = db.prepare('SELECT external_id FROM customers WHERE id = ?').get(conv.customer_id);
    webHub.emit(`${ch.key}:${cu.external_id}`, { type: 'survey' });
  });

  /* ----- On a customer message: keyword rules, auto-assign, automated messages, webhook ----- */
  core.bus.on('inbound', async ({ conversationId, message }) => {
    try {
      let conv = core.getConversation(conversationId);
      if (!conv) return;
      const cfg = core.getSettings();
      const first = db.prepare("SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND direction = 'in'").get(conv.id).n === 1;
      const hay = core.norm(message.text || '');
      for (const r of db.prepare('SELECT * FROM rules WHERE active = 1').all()) {
        if ((r.channel_id === 0 || r.channel_id === conv.channel_id) && hay && hay.includes(core.norm(r.keyword))) {
          if (r.action === 'assign' && conv.assignee_id != null) continue;
          applyAction(conv, r.action, r.value); conv = core.getConversation(conv.id);
        }
      }
      if (cfg.auto_assign.on && conv.assignee_id == null && conv.status === 'open') {
        const u = pickAgent(conv);
        if (u) {
          db.prepare('UPDATE conversations SET assignee_id = ? WHERE id = ?').run(u.id, conv.id);
          lastAssigned.set(u.id, Date.now());
          core.addMessage(conv.id, { direction: 'system', text: `Hệ thống tự giao hội thoại cho ${u.name}` });
        }
      }
      core.touchConversation(conv.id);
      const after = cfg.after_hours.on && isAfterHours(cfg.after_hours);
      if (after && Date.now() - conv.last_auto_at > 6 * 3600e3) await autoReply(conv, cfg.after_hours.text);
      else if (!after && cfg.greeting.on && first) await autoReply(conv, cfg.greeting.text);
      if (cfg.webhook_url && safeWebhookUrl(cfg.webhook_url)) {
        const event = first ? 'conversation.new' : 'message.in';
        fetch(cfg.webhook_url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OminiChat-Event': event },
          body: JSON.stringify({ event, at: Date.now(), conversation_id: conv.id, channel: conv.channel_type,
            customer: { name: conv.customer_name, phone: conv.phone }, text: message.text || '' }),
          signal: AbortSignal.timeout(5000), redirect: 'error' }).catch(() => {});
      }
    } catch (e) { console.error('inbound hook:', e.message); }
  });

  /* ----- Mentions (@username) in internal notes ----- */
  core.bus.on('message', ({ conversationId, message }) => {
    if (message.direction !== 'note' || !message.text) return;
    const names = [...message.text.matchAll(/@([a-z0-9._-]{3,40})/gi)].map((m) => m[1].toLowerCase());
    if (!names.length) return;
    const conv = core.getConversation(conversationId);
    for (const u of db.prepare('SELECT id, username, role FROM users WHERE active = 1').all()) {
      if (!names.includes(u.username.toLowerCase()) || u.id === message.user_id || !core.canSee(u, conv)) continue;
      sendToUser(u.id, { type: 'mention', conversation: conv, by: message.user_name, text: message.text.slice(0, 120) });
      pushToUsers([u.id], { title: `${message.user_name || 'Đồng nghiệp'} nhắc bạn`, body: `${conv.customer_name}: ${message.text.slice(0, 100)}`, conversationId: conv.id, tag: `mention-${conv.id}` }).catch(() => {});
    }
  });

  /* ----- Rules and macros ----- */
  app.get('/api/rules', auth, need('admin', 'manager'), (_req, res) => res.json({ rules: db.prepare('SELECT * FROM rules ORDER BY id').all() }));
  app.post('/api/rules', auth, need('admin', 'manager'), (req, res) => {
    const keyword = str(req.body.keyword, 60), action = req.body.action, value = str(req.body.value, 60);
    if (!keyword) return res.status(400).json({ error: 'Nhập từ khóa' });
    if (!['tag', 'stage', 'assign'].includes(action)) return res.status(400).json({ error: 'Hành động không hợp lệ' });
    if (!value) return res.status(400).json({ error: 'Chọn giá trị cho hành động' });
    const r = db.prepare('INSERT INTO rules (keyword, channel_id, action, value) VALUES (?,?,?,?)').run(keyword, Number(req.body.channel_id) || 0, action, value);
    core.audit(req.user.id, 'rule.add', keyword, [{ label: 'Quy tắc mới', from: '', to: `Có chữ "${keyword}" → ${action}: ${value}` }]);
    res.json({ id: Number(r.lastInsertRowid) });
  });
  app.delete('/api/rules/:id', auth, need('admin', 'manager'), (req, res) => {
    db.prepare('DELETE FROM rules WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  const cleanActions = (list) => (Array.isArray(list) ? list : [])
    .map((a) => ({ type: String(a.type), text: str(a.text, 1000), value: str(a.value, 60) }))
    .filter((a) => ['reply', 'tag', 'stage', 'assign_me', 'close'].includes(a.type)).slice(0, 8);
  app.get('/api/macros', auth, (_req, res) => res.json({ macros: db.prepare('SELECT * FROM macros ORDER BY id').all().map((m) => ({ ...m, actions: JSON.parse(m.actions) })) }));
  app.post('/api/macros', auth, need('admin', 'manager'), (req, res) => {
    const name = str(req.body.name, 40), actions = cleanActions(req.body.actions);
    if (!name || !actions.length) return res.status(400).json({ error: 'Cần tên và ít nhất một hành động' });
    const r = db.prepare('INSERT INTO macros (name, actions) VALUES (?,?)').run(name, JSON.stringify(actions));
    res.json({ id: Number(r.lastInsertRowid) });
  });
  app.delete('/api/macros/:id', auth, need('admin', 'manager'), (req, res) => {
    db.prepare('DELETE FROM macros WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });
  app.post('/api/conversations/:id/macro/:mid', auth, wrap(async (req, res) => {
    const conv = convOf(req, res, req.params.id); if (!conv) return;
    const m = db.prepare('SELECT * FROM macros WHERE id = ?').get(Number(req.params.mid));
    if (!m) return res.status(404).json({ error: 'Không tìm thấy macro' });
    for (const a of JSON.parse(m.actions)) {
      if (a.type === 'reply' && a.text) {
        const channel = core.getChannel(conv.channel_id), customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(conv.customer_id);
        const body = fillVars(a.text, { customerName: conv.customer_name, phone: conv.phone, agentName: req.user.name });
        const r = await sendOut(channel, customer, body, [], process.env.BASE_URL || '', { human: true, lastInAt: conv.last_in_at });
        core.addMessage(conv.id, { direction: 'out', text: body, userId: req.user.id, status: r.ok ? 'sent' : 'failed' });
      } else applyAction(core.getConversation(conv.id), a.type, a.value, req.user.id);
    }
    core.audit(req.user.id, 'macro', `${m.name} · ${conv.customer_name}`, [], conv.id);
    core.touchConversation(conv.id);
    res.json({ conversation: core.getConversation(conv.id) });
  }));

  /* ----- Reminders ----- */
  app.get('/api/conversations/:id/reminders', auth, (req, res) => {
    const conv = convOf(req, res, req.params.id); if (!conv) return;
    res.json({ reminders: db.prepare('SELECT * FROM reminders WHERE conversation_id = ? AND done = 0 ORDER BY due_at').all(conv.id) });
  });
  app.post('/api/conversations/:id/reminders', auth, (req, res) => {
    const conv = convOf(req, res, req.params.id); if (!conv) return;
    const due = Number(req.body.due_at);
    if (!due || due < Date.now() - 60000) return res.status(400).json({ error: 'Chọn thời điểm trong tương lai' });
    const r = db.prepare('INSERT INTO reminders (conversation_id, user_id, due_at, text, created_at) VALUES (?,?,?,?,?)')
      .run(conv.id, req.user.id, due, str(req.body.text, 200) || 'Gọi lại khách', Date.now());
    res.json({ id: Number(r.lastInsertRowid) });
  });
  app.get('/api/reminders', auth, (req, res) => {
    res.json({ reminders: db.prepare(`SELECT r.*, cu.name AS customer_name FROM reminders r JOIN conversations c ON c.id = r.conversation_id
      JOIN customers cu ON cu.id = c.customer_id WHERE r.user_id = ? AND r.done = 0 ORDER BY r.due_at`).all(req.user.id) });
  });
  app.patch('/api/reminders/:id', auth, (req, res) => {
    const r = db.prepare('SELECT * FROM reminders WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
    if (!r) return res.status(404).json({ error: 'Không tìm thấy nhắc việc' });
    db.prepare('UPDATE reminders SET done = 1 WHERE id = ?').run(r.id);
    res.json({ ok: true });
  });
  setInterval(() => {
    for (const r of db.prepare('SELECT * FROM reminders WHERE done = 0 AND notified = 0 AND due_at <= ?').all(Date.now())) {
      db.prepare('UPDATE reminders SET notified = 1 WHERE id = ?').run(r.id);
      const conv = core.getConversation(r.conversation_id); if (!conv) continue;
      sendToUser(r.user_id, { type: 'reminder', reminder: r, conversation: conv });
      pushToUsers([r.user_id], { title: 'Nhắc việc', body: `${conv.customer_name}: ${r.text}`, conversationId: conv.id, tag: `rem-${r.id}` }).catch(() => {});
    }
  }, 15000).unref();

  /* ----- Bookings ----- */
  const bookingBody = (b, cur = {}) => ({
    tour: str(b.tour ?? cur.tour, 120), depart_date: str(b.depart_date ?? cur.depart_date, 20),
    people: Math.max(1, Math.min(999, Number(b.people ?? cur.people ?? 1) || 1)),
    amount: Math.max(0, Math.min(1e11, Math.round(Number(b.amount ?? cur.amount ?? 0) || 0))),
    deposit: Math.max(0, Math.min(1e11, Math.round(Number(b.deposit ?? cur.deposit ?? 0) || 0))),
    status: BOOKING_STATUS.includes(b.status) ? b.status : (cur.status || 'hold'), note: str(b.note ?? cur.note, 300),
  });
  app.get('/api/conversations/:id/bookings', auth, (req, res) => {
    const conv = convOf(req, res, req.params.id); if (!conv) return;
    res.json({ bookings: db.prepare('SELECT * FROM bookings WHERE conversation_id = ? ORDER BY id DESC').all(conv.id) });
  });
  app.post('/api/conversations/:id/bookings', auth, (req, res) => {
    const conv = convOf(req, res, req.params.id); if (!conv) return;
    const b = bookingBody(req.body);
    if (!b.tour) return res.status(400).json({ error: 'Nhập tên tour' });
    const r = db.prepare('INSERT INTO bookings (conversation_id, tour, depart_date, people, amount, deposit, status, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(conv.id, b.tour, b.depart_date, b.people, b.amount, b.deposit, b.status, b.note, req.user.id, Date.now());
    core.audit(req.user.id, 'booking.add', `${b.tour} · ${conv.customer_name}`, [{ label: 'Tour', from: '', to: b.tour }, { label: 'Tổng tiền', from: '', to: b.amount }], conv.id);
    res.json({ id: Number(r.lastInsertRowid) });
  });
  function loadBooking(req, res) {
    const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(Number(req.params.id));
    const conv = b && core.getConversation(b.conversation_id);
    if (!b || !conv || !core.canSee(req.user, conv)) { res.status(404).json({ error: 'Không tìm thấy booking' }); return null; }
    return { b, conv };
  }
  app.patch('/api/bookings/:id', auth, (req, res) => {
    const f = loadBooking(req, res); if (!f) return;
    const n = bookingBody(req.body, f.b);
    db.prepare('UPDATE bookings SET tour=?, depart_date=?, people=?, amount=?, deposit=?, status=?, note=? WHERE id = ?')
      .run(n.tour || f.b.tour, n.depart_date, n.people, n.amount, n.deposit, n.status, n.note, f.b.id);
    core.audit(req.user.id, 'booking.edit', `#${f.b.id} ${f.b.tour}`, [['tour', 'Tên tour'], ['depart_date', 'Ngày đi'], ['people', 'Số người'], ['amount', 'Tổng tiền'], ['deposit', 'Đã cọc'], ['status', 'Trạng thái'], ['note', 'Ghi chú']].map(([k, label]) => ({ label, from: f.b[k], to: k === 'tour' ? n.tour || f.b.tour : n[k] })), f.conv.id);
    res.json({ ok: true });
  });
  app.delete('/api/bookings/:id', auth, (req, res) => {
    const f = loadBooking(req, res); if (!f) return;
    db.prepare('DELETE FROM bookings WHERE id = ?').run(f.b.id);
    core.audit(req.user.id, 'booking.delete', `#${f.b.id} ${f.b.tour}`);
    res.json({ ok: true });
  });
  app.get('/api/bookings.csv', auth, need('admin', 'manager'), (req, res) => {
    const rows = db.prepare(`SELECT b.*, cu.name AS customer, cu.phone, u.name AS staff FROM bookings b
      JOIN conversations c ON c.id = b.conversation_id JOIN customers cu ON cu.id = c.customer_id
      LEFT JOIN users u ON u.id = c.assignee_id ORDER BY b.id DESC`).all();
    const st = { hold: 'Giữ chỗ', deposit: 'Đã cọc', paid: 'Đã thanh toán', cancelled: 'Đã hủy' };
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="booking.csv"');
    res.send(csv([['Khách', 'Điện thoại', 'Tour', 'Ngày đi', 'Số người', 'Tổng tiền', 'Đã cọc', 'Trạng thái', 'Nhân viên', 'Ghi chú'],
      ...rows.map((b) => [b.customer, core.phoneHidden(req.user) ? core.maskPhone(b.phone) : b.phone, b.tour, b.depart_date, b.people, b.amount, b.deposit, st[b.status] || b.status, b.staff || '', b.note])]));
  });

  /* ----- Audit log ----- */
  app.get('/api/audit', auth, need('admin'), (_req, res) => {
    res.json({ items: db.prepare('SELECT a.*, u.name AS user_name FROM audit a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 200').all().map((a) => ({ ...a, changes: JSON.parse(a.changes || '[]') })) });
  });

  /* ----- Per-agent report ----- */
  function agentReport(days) {
    const since = Date.now() - days * DAY;
    const users = db.prepare("SELECT id, name FROM users WHERE active = 1").all();
    const waits = core.replyWaits(since).filter((w) => w.at >= since); // credited to whoever replied, not the current assignee
    const minutes = (list) => (list.length ? Math.round(list.reduce((a, w) => a + w.wait, 0) / list.length / 60000) : null);
    const convs = db.prepare('SELECT id, assignee_id, status, last_message_at FROM conversations WHERE assignee_id IS NOT NULL').all();
    const outMap = new Map(db.prepare("SELECT user_id, COUNT(*) AS n FROM messages WHERE direction = 'out' AND user_id IS NOT NULL AND created_at >= ? GROUP BY user_id").all(since).map((r) => [r.user_id, r.n]));
    return users.map((u) => {
      const mine = convs.filter((c) => c.assignee_id === u.id);
      const own = waits.filter((w) => w.user_id === u.id);
      return { id: u.id, name: u.name, open: mine.filter((c) => c.status === 'open').length,
        closed: mine.filter((c) => c.status === 'closed' && c.last_message_at >= since).length, sent: outMap.get(u.id) || 0,
        avg_first_reply_min: minutes(own.filter((w) => w.first)), avg_reply_min: minutes(own) };
    });
  }
  app.get('/api/reports/agents', auth, need('admin', 'manager'), (req, res) => {
    const days = Math.min(365, Number(req.query.days) || 30);
    res.json({ days, agents: agentReport(days) });
  });
  app.get('/api/reports/agents.csv', auth, need('admin', 'manager'), (req, res) => {
    const days = Math.min(365, Number(req.query.days) || 30);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="bao-cao-nhan-vien.csv"');
    res.send(csv([['Nhân viên', 'Đang mở', `Đã đóng (${days} ngày)`, `Tin đã gửi (${days} ngày)`, 'Phản hồi đầu TB (phút)', 'Chờ mỗi lượt TB (phút)'],
      ...agentReport(days).map((a) => [a.name, a.open, a.closed, a.sent, a.avg_first_reply_min ?? '', a.avg_reply_min ?? ''])]));
  });

  /* ----- SLA alerts for managers (one alert per customer turn) ----- */
  setInterval(() => {
    const sla = core.getSettings().sla_minutes;
    const rows = db.prepare(`SELECT c.id FROM conversations c WHERE c.status = 'open' AND c.snooze_until < ? AND c.last_message_at < ?
      AND c.last_message_at > c.sla_alerted
      AND (SELECT direction FROM messages x WHERE x.conversation_id = c.id AND x.direction IN ('in','out') AND x.status != 'failed' AND (x.direction = 'in' OR x.user_id IS NOT NULL) ORDER BY x.id DESC LIMIT 1) = 'in'`)
      .all(Date.now(), Date.now() - sla * 60000);
    for (const r of rows) {
      db.prepare('UPDATE conversations SET sla_alerted = ? WHERE id = ?').run(Date.now(), r.id);
      const conv = core.getConversation(r.id); if (!conv) continue;
      const mgr = db.prepare("SELECT id FROM users WHERE active = 1 AND role IN ('admin','manager')").all().map((u) => u.id);
      for (const id of mgr) sendToUser(id, { type: 'sla', conversation: conv });
      pushToUsers(mgr, { title: 'Khách chờ quá lâu', body: `${conv.customer_name} đang chờ trả lời quá ${sla} phút`, conversationId: conv.id, tag: `sla-${conv.id}` }).catch(() => {});
    }
  }, 60000).unref();

  /* ----- Related conversations (same phone number) ----- */
  app.get('/api/conversations/:id/related', auth, (req, res) => {
    const conv = convOf(req, res, req.params.id); if (!conv) return;
    if (!conv.phone || core.phoneHidden(req.user)) return res.json({ related: [] });
    const allowed = core.userChannelIds(req.user.id);
    const rows = db.prepare('SELECT c.id FROM conversations c JOIN customers cu ON cu.id = c.customer_id WHERE cu.phone = ? AND c.id != ?').all(conv.phone, conv.id);
    res.json({ related: rows.map((r) => core.getConversation(r.id)).filter((c) => c && core.canSee(req.user, c, allowed))
      .map((c) => ({ id: c.id, customer_name: c.customer_name, channel_type: c.channel_type, channel_name: c.channel_name, unverified: !!(c.phone_self || conv.phone_self), last_text: c.last_text, last_message_at: c.last_message_at })) });
  });

  /* ----- Two-factor authentication (TOTP) ----- */
  app.post('/api/me/2fa/setup', auth, (req, res) => {
    const secret = newTotpSecret();
    db.prepare('UPDATE users SET totp_pending = ? WHERE id = ?').run(secret, req.user.id);
    res.json({ secret, uri: `otpauth://totp/OminiChat:${encodeURIComponent(req.user.username)}?secret=${secret}&issuer=OminiChat` });
  });
  app.post('/api/me/2fa/enable', auth, (req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!u.totp_pending || !verifyTotp(u.totp_pending, req.body.code)) return res.status(400).json({ error: 'Mã không đúng, thử lại' });
    db.prepare("UPDATE users SET totp_secret = totp_pending, totp_pending = '' WHERE id = ?").run(u.id);
    core.audit(u.id, '2fa.on', '');
    res.json({ ok: true });
  });
  app.post('/api/me/2fa/disable', auth, (req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!core.verifyPassword(String(req.body.password || ''), u.password_hash)) return res.status(400).json({ error: 'Mật khẩu không đúng' });
    db.prepare("UPDATE users SET totp_secret = '', totp_pending = '' WHERE id = ?").run(u.id);
    core.audit(u.id, '2fa.off', '');
    res.json({ ok: true });
  });

  /* ----- Automatic backup (one per day, keep 7) ----- */
  function backup() {
    try {
      const dir = path.join(DATA_DIR, 'backups'); fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `chat-${new Date().toISOString().slice(0, 10)}.db`);
      if (!fs.existsSync(file)) db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
      const all = fs.readdirSync(dir).filter((f) => /^chat-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
      for (const f of all.slice(0, Math.max(0, all.length - 7))) fs.rmSync(path.join(dir, f), { force: true });
    } catch (e) { console.error('Sao lưu lỗi:', e.message); }
  }
  backup();
  setInterval(backup, 6 * 3600e3).unref();
}
