import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

/**
 * Each channel has 2 parts:
 * - Inbound: the webhook calls core.receiveInbound(...)
 * - Outbound: sendOut() below
 *
 * Only OFFICIAL APIs are used (Facebook Page, Zalo OA, web chat). No unofficial connections
 * to personal accounts, to avoid account bans.
 */

/** Realtime bridge for the chat widget embedded on a website (SSE). */
export const webHub = new EventEmitter();
webHub.setMaxListeners(0);

const FETCH_TIMEOUT = 15000;

async function postJson(url, body, headers = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(FETCH_TIMEOUT),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

/** Call the Telegram Bot API. Throws an error with a readable message. */
export async function telegramApi(token, method, body = {}) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(FETCH_TIMEOUT),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw new Error(data.description || `Telegram trả về ${res.status}`);
  return data.result;
}

/**
 * Messenger send type: within 24 hours of the customer's last message it is a standard reply; from 24 hours to 7 days,
 * a reply written by STAFF carries the Human Agent tag (Meta forbids it for automated messages).
 */
export function facebookEnvelope(lastInAt, human, at = Date.now()) {
  const age = lastInAt ? at - lastInAt : 0;
  return human && age > 24 * 3600e3 && age <= 7 * 24 * 3600e3
    ? { messaging_type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' }
    : { messaging_type: 'RESPONSE' };
}

/**
 * Send a message out to the channel. Returns { ok, error? }.
 */
export async function sendOut(channel, customer, text, attachments = [], baseUrl = '', { human = false, lastInAt = null } = {}) {
  try {
    const abs = (a) => ({ ...a, abs: `${baseUrl}${a.url}` });
    const files = attachments.map(abs);
    if (channel.type === 'web') {
      return { ok: true }; // messages to the website chat are pushed once saved (they have an id), see server/index.js
    }
    if (files.length && !/^https:\/\//.test(baseUrl)) {
      return { ok: false, error: 'Gửi ảnh/tệp ra Facebook/Zalo cần địa chỉ HTTPS công khai (đặt BASE_URL)' };
    }
    if (channel.type === 'facebook') {
      const token = channel.config.page_token;
      if (!token) return { ok: false, error: 'Chưa nhập Page Access Token' };
      const url = `https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(token)}`;
      const recipient = { id: customer.external_id };
      const bodies = [];
      if (text) bodies.push({ text });
      for (const f of files) bodies.push({ attachment: { type: f.image ? 'image' : f.audio ? 'audio' : 'file', payload: { url: f.abs, is_reusable: false } } });
      for (const message of bodies) {
        const r = await postJson(url, { recipient, ...facebookEnvelope(lastInAt, human), message });
        if (!r.ok) return { ok: false, error: r.data?.error?.message || `Facebook trả về ${r.status}` };
      }
      return { ok: true };
    }
    if (channel.type === 'zalo') {
      const token = channel.config.access_token;
      if (!token) return { ok: false, error: 'Chưa nhập Access Token của Zalo OA' };
      const url = 'https://openapi.zalo.me/v3.0/oa/message/cs';
      const recipient = { user_id: customer.external_id };
      const bodies = [];
      const links = files.filter((f) => !f.image).map((f) => `${f.name}: ${f.abs}`);
      const textAll = [text, ...links].filter(Boolean).join('\n');
      if (textAll) bodies.push({ text: textAll });
      for (const f of files.filter((x) => x.image)) {
        bodies.push({ attachment: { type: 'template', payload: { template_type: 'media', elements: [{ media_type: 'image', url: f.abs }] } } });
      }
      for (const message of bodies) {
        const r = await postJson(url, { recipient, message }, { access_token: token });
        if (!(r.ok && (r.data.error === 0 || r.data.error === undefined))) return { ok: false, error: r.data?.message || `Zalo trả về ${r.status}` };
      }
      return { ok: true };
    }
    if (channel.type === 'telegram') {
      const token = channel.config.bot_token;
      if (!token) return { ok: false, error: 'Chưa có token của bot Telegram' };
      const chat_id = customer.external_id;
      const ids = [];
      if (text) ids.push((await telegramApi(token, 'sendMessage', { chat_id, text }))?.message_id);
      for (const f of files) ids.push((await telegramApi(token, f.image ? 'sendPhoto' : 'sendDocument', { chat_id, [f.image ? 'photo' : 'document']: f.abs }))?.message_id);
      return { ok: true, ids: ids.filter(Boolean) };
    }
    return { ok: false, error: 'Loại kênh không hỗ trợ' };
  } catch (e) {
    return { ok: false, error: e.name === 'TimeoutError' ? 'Hết thời gian chờ kênh' : String(e.message || e) };
  }
}

/** Verify the Facebook webhook signature (X-Hub-Signature-256) when an App Secret is configured. */
export function verifyFacebookSignature(rawBody, header, appSecret) {
  if (!appSecret) return true;
  if (!header || !rawBody) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(header));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Verify the Zalo OA webhook signature: sha256(appId + body + timestamp + secretKey). */
export function verifyZaloSignature(rawBody, header, cfg, timestamp) {
  if (!cfg.oa_secret || !cfg.app_id) return true;
  if (!header) return false;
  const expected = crypto.createHash('sha256')
    .update(`${cfg.app_id}${rawBody}${timestamp}${cfg.oa_secret}`).digest('hex');
  const got = String(header).replace(/^mac=/, '');
  const a = Buffer.from(expected);
  const b = Buffer.from(got);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Mask secret fields before returning channel config to the UI. */
export function maskConfig(config) {
  const out = {};
  for (const [k, v] of Object.entries(config || {})) {
    out[k] = /token|secret/i.test(k) && v ? '••••' + String(v).slice(-4) : v;
  }
  return out;
}
