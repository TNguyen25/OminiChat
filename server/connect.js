import crypto from 'node:crypto';
import { db, now } from './db.js';
import * as core from './core.js';

/**
 * Connect a channel by signing in (like Bizfly): pick a platform → go to Facebook/Zalo → agree to share → come back and pick the Page/OA.
 *
 * ONE-time setup: create an app (Meta for Developers / Zalo for Developers), then enter App ID + App Secret in
 * Settings → Channels. After that, adding a Page or OA is just signing in.
 * An app in development mode works right away for its own admins/testers; letting outsiders
 * (other customers) connect requires App Review by Meta / Zalo.
 */

const FB_VERSION = 'v21.0';
const FB_SCOPES = 'pages_show_list,pages_messaging,pages_manage_metadata,pages_read_engagement';
const TTL = 10 * 60 * 1000;

/* ---------- Platform app credentials ---------- */

const ENV = {
  facebook: { app_id: 'FB_APP_ID', app_secret: 'FB_APP_SECRET' },
  zalo: { app_id: 'ZALO_APP_ID', app_secret: 'ZALO_APP_SECRET', oa_secret: 'ZALO_OA_SECRET' },
};

export function getPlatform(type) {
  const row = db.prepare('SELECT config FROM platform_apps WHERE type = ?').get(type);
  const cfg = row ? JSON.parse(row.config) : {};
  for (const [k, name] of Object.entries(ENV[type] || {})) if (process.env[name]) cfg[k] = process.env[name];
  return cfg;
}

function savePlatform(type, cfg) {
  db.prepare('INSERT INTO platform_apps (type, config) VALUES (?,?) ON CONFLICT(type) DO UPDATE SET config = excluded.config')
    .run(type, JSON.stringify(cfg));
}

const isReady = (type, cfg) => !!(cfg.app_id && cfg.app_secret);

/* ---------- Temporary state (OAuth state, Pages awaiting selection) ---------- */

const pending = new Map(); // id → { kind: 'state'|'pick', userId, ... , exp }
function put(obj) {
  const id = crypto.randomBytes(18).toString('base64url');
  pending.set(id, { ...obj, exp: Date.now() + TTL });
  return id;
}
function take(id, kind, { keep = false } = {}) {
  const p = pending.get(String(id));
  if (!p || p.kind !== kind || p.exp < Date.now()) { pending.delete(String(id)); return null; }
  if (!keep) pending.delete(String(id));
  return p;
}
setInterval(() => { for (const [k, v] of pending) if (v.exp < Date.now()) pending.delete(k); }, 60000).unref();

/* ---------- API calls ---------- */

async function getJson(url, init = {}) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

const fbErr = (r) => r.data?.error?.message || `Facebook trả về ${r.status}`;

/** Subscribe the Page's messages to the app webhook. */
export async function subscribePage(pageId, pageToken) {
  const r = await getJson(`https://graph.facebook.com/${FB_VERSION}/${encodeURIComponent(pageId)}/subscribed_apps`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ subscribed_fields: 'messages', access_token: pageToken }),
  });
  return r.ok && r.data.success !== false ? null : fbErr(r);
}

/* ---------- Zalo: periodic token refresh ---------- */

async function zaloToken(form) {
  const p = getPlatform('zalo');
  const r = await getJson('https://oauth.zaloapp.com/v4/oa/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', secret_key: p.app_secret || '' },
    body: new URLSearchParams({ app_id: p.app_id || '', ...form }),
  });
  if (!r.data.access_token) throw new Error(r.data.error_description || r.data.message || r.data.error_name || `Zalo trả về ${r.status}`);
  return { access_token: r.data.access_token, refresh_token: r.data.refresh_token, expires_at: now() + (Number(r.data.expires_in) || 3600) * 1000 };
}

/** Zalo access tokens are short-lived; refresh tokens are single-use, so save the new one immediately. */
export async function refreshZaloTokens() {
  const rows = db.prepare("SELECT id, config FROM channels WHERE type = 'zalo' AND active = 1").all();
  for (const row of rows) {
    const cfg = JSON.parse(row.config || '{}');
    if (!cfg.refresh_token || !cfg.expires_at || cfg.expires_at - now() > 30 * 60 * 1000) continue;
    try {
      const t = await zaloToken({ grant_type: 'refresh_token', refresh_token: cfg.refresh_token });
      db.prepare('UPDATE channels SET config = ? WHERE id = ?').run(JSON.stringify({ ...cfg, ...t }), row.id);
    } catch (e) {
      console.error(`[zalo] không làm mới được token kênh #${row.id}: ${e.message}`);
    }
  }
}

/* ---------- HTTP routes ---------- */

export function installConnect(app, { auth, need, str, baseUrl, createChannel, telegramConnect }) {
  const secretMask = (v) => (v ? '••••' + String(v).slice(-4) : '');

  /** Values to paste into the Meta/Zalo console (shown for copying). */
  app.get('/api/platforms', auth, need('admin'), (req, res) => {
    const base = baseUrl(req);
    const out = {};
    for (const type of ['facebook', 'zalo']) {
      const c = getPlatform(type);
      out[type] = {
        ready: isReady(type, c), app_id: c.app_id || '', app_secret: secretMask(c.app_secret),
        redirect_uri: `${base}/oauth/${type}/callback`, webhook_url: `${base}/webhook/${type}`,
        https: /^https:\/\//.test(base),
        ...(type === 'facebook' ? { verify_token: c.verify_token || '' } : { oa_secret: secretMask(c.oa_secret) }),
      };
    }
    res.json({ platforms: out });
  });

  app.put('/api/platforms/:type', auth, need('admin'), (req, res) => {
    const type = req.params.type;
    if (!ENV[type]) return res.status(404).json({ error: 'Nền tảng không hợp lệ' });
    const cur = JSON.parse(db.prepare('SELECT config FROM platform_apps WHERE type = ?').get(type)?.config || '{}');
    for (const f of Object.keys(ENV[type])) {
      if (req.body[f] === undefined) continue;
      const v = str(req.body[f], 200);
      if (v.startsWith('••••')) continue;
      cur[f] = v;
    }
    if (type === 'facebook' && !cur.verify_token) cur.verify_token = crypto.randomBytes(12).toString('hex');
    savePlatform(type, cur);
    core.audit(req.user.id, 'platform.save', type === 'facebook' ? 'Ứng dụng Facebook' : 'Ứng dụng Zalo',
      [{ label: 'App ID', from: '', to: cur.app_id || '' }]);
    res.json({ ok: true });
  });

  /** Step 1: build the platform's sign-in URL. The browser is redirected there. */
  app.post('/api/connect/:type/start', auth, need('admin'), (req, res) => {
    const type = req.params.type;
    if (!['facebook', 'zalo'].includes(type)) return res.status(400).json({ error: 'Nền tảng này không kết nối bằng đăng nhập' });
    const p = getPlatform(type);
    if (!isReady(type, p)) return res.status(400).json({ error: 'Chưa nhập App ID / App Secret' });
    const redirect = `${baseUrl(req)}/oauth/${type}/callback`;
    if (!/^https:\/\//.test(redirect)) return res.status(400).json({ error: '{platform} chỉ cho đăng nhập qua địa chỉ HTTPS công khai. Hãy triển khai HTTPS và đặt BASE_URL.', params: { platform: type === 'facebook' ? 'Facebook' : 'Zalo' } });
    const verifier = crypto.randomBytes(32).toString('base64url');
    const state = put({ kind: 'state', type, userId: req.user.id, verifier });
    let url;
    if (type === 'facebook') {
      url = `https://www.facebook.com/${FB_VERSION}/dialog/oauth?${new URLSearchParams({ client_id: p.app_id, redirect_uri: redirect, state, scope: FB_SCOPES, response_type: 'code' })}`;
    } else {
      const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
      url = `https://oauth.zaloapp.com/v4/oa/permission?${new URLSearchParams({ app_id: p.app_id, redirect_uri: redirect, code_challenge: challenge, state })}`;
    }
    res.json({ url });
  });

  /** Step 2: the platform calls back with a code. Exchange it for a token, then return to the app to pick the Page/OA. */
  const back = (res, q) => res.redirect(`/?${new URLSearchParams(q)}`);
  const callback = (type, run) => app.get(`/oauth/${type}/callback`, async (req, res) => {
    const st = take(req.query.state, 'state');
    if (!st || st.type !== type) return back(res, { connect_error: 'Phiên kết nối đã hết hạn, hãy thử lại' });
    if (req.query.error || !req.query.code) return back(res, { connect_error: 'Bạn đã hủy hoặc không cấp quyền' });
    try {
      const items = await run(req, st);
      if (!items.length) return back(res, { connect_error: type === 'facebook' ? 'Không tìm thấy Trang nào bạn quản lý (hoặc chưa tích chọn Trang khi cấp quyền)' : 'Không lấy được thông tin OA' }); // i18n: both keys are in the dictionary
      back(res, { connect: put({ kind: 'pick', type, userId: st.userId, items }) });
    } catch (e) {
      console.error(`[${type}] kết nối lỗi:`, e.message);
      back(res, { connect_error: String(e.message || e).slice(0, 200) });
    }
  });

  callback('facebook', async (req) => {
    const p = getPlatform('facebook');
    const redirect = `${baseUrl(req)}/oauth/facebook/callback`;
    const g = (path, params) => getJson(`https://graph.facebook.com/${FB_VERSION}/${path}?${new URLSearchParams(params)}`);
    const short = await g('oauth/access_token', { client_id: p.app_id, client_secret: p.app_secret, redirect_uri: redirect, code: req.query.code });
    if (!short.data.access_token) throw new Error(fbErr(short));
    // Exchange for a long-lived token: Page tokens obtained from it do not expire.
    const long = await g('oauth/access_token', { grant_type: 'fb_exchange_token', client_id: p.app_id, client_secret: p.app_secret, fb_exchange_token: short.data.access_token });
    const userToken = long.data.access_token || short.data.access_token;
    const items = [];
    let next = `https://graph.facebook.com/${FB_VERSION}/me/accounts?${new URLSearchParams({ fields: 'id,name,access_token', limit: '50', access_token: userToken })}`;
    for (let i = 0; next && i < 5; i++) {
      const r = await getJson(next);
      if (!r.ok) throw new Error(fbErr(r));
      for (const pg of r.data.data || []) if (pg.access_token) items.push({ id: String(pg.id), name: pg.name, token: pg.access_token });
      next = r.data.paging?.next || null;
    }
    return items;
  });

  callback('zalo', async (req, st) => {
    const t = await zaloToken({ code: String(req.query.code), grant_type: 'authorization_code', code_verifier: st.verifier });
    const oaId = String(req.query.oa_id || '');
    const info = await getJson('https://openapi.zalo.me/v2.0/oa/getoa', { headers: { access_token: t.access_token } });
    const id = oaId || String(info.data?.data?.oa_id || '');
    if (!id) throw new Error('Zalo không trả về mã OA');
    return [{ id, name: info.data?.data?.name || `Zalo OA ${id}`, ...t }];
  });

  /** Step 3a: the app asks what is awaiting selection (tokens are never sent to the browser). */
  app.get('/api/connect/pending/:id', auth, need('admin'), (req, res) => {
    const p = take(req.params.id, 'pick', { keep: true });
    if (!p || p.userId !== req.user.id) return res.status(404).json({ error: 'Phiên kết nối đã hết hạn, hãy thử lại' });
    const have = new Set(db.prepare('SELECT config FROM channels WHERE type = ?').all(p.type).map((r) => String(JSON.parse(r.config || '{}')[p.type === 'facebook' ? 'page_id' : 'oa_id'])));
    res.json({ type: p.type, items: p.items.map((i) => ({ id: i.id, name: i.name, connected: have.has(i.id) })) });
  });

  /** Step 3b: create (or update) channels for the chosen Pages/OAs. */
  app.post('/api/connect/pending/:id', auth, need('admin'), async (req, res) => {
    const p = take(req.params.id, 'pick', { keep: true });
    if (!p || p.userId !== req.user.id) return res.status(404).json({ error: 'Phiên kết nối đã hết hạn, hãy thử lại' });
    const ids = new Set((req.body.ids || []).map(String));
    const chosen = p.items.filter((i) => ids.has(i.id));
    if (!chosen.length) return res.status(400).json({ error: 'Chưa chọn mục nào' });
    pending.delete(String(req.params.id));
    const idKey = p.type === 'facebook' ? 'page_id' : 'oa_id';
    const results = [];
    for (const it of chosen) {
      const cfg = p.type === 'facebook'
        ? { page_id: it.id, page_token: it.token }
        : { oa_id: it.id, access_token: it.access_token, refresh_token: it.refresh_token, expires_at: it.expires_at };
      const existing = db.prepare('SELECT id, config FROM channels WHERE type = ?').all(p.type)
        .find((r) => String(JSON.parse(r.config || '{}')[idKey]) === it.id);
      if (existing) db.prepare('UPDATE channels SET config = ?, active = 1 WHERE id = ?').run(JSON.stringify({ ...JSON.parse(existing.config), ...cfg }), existing.id);
      else createChannel(p.type, str(it.name, 60), cfg);
      const warn = p.type === 'facebook' ? await subscribePage(it.id, it.token) : null;
      core.audit(req.user.id, 'channel.connect', it.name, [{ label: 'Kênh', from: existing ? 'Kết nối lại' : '(chưa có)', to: p.type === 'facebook' ? 'Facebook Messenger' : 'Zalo OA' }]);
      results.push({ name: it.name, warn });
    }
    res.json({ results });
  });

  /** Telegram: paste the bot token (BotFather); the app registers the webhook itself. */
  app.post('/api/connect/telegram', auth, need('admin'), async (req, res) => {
    try {
      const out = await telegramConnect(req, str(req.body.token, 200));
      core.audit(req.user.id, 'channel.connect', out.name, [{ label: 'Kênh', from: '(chưa có)', to: 'Telegram' }]);
      res.json(out);
    } catch (e) { res.status(400).json({ error: String(e.message || e) }); }
  });
}
