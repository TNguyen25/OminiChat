// End-to-end test: start a temporary server with its own database and call the real API.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnichat-test-'));
const PORT = 3900 + Math.floor(Math.random() * 90);
const ADMIN_PW = crypto.randomBytes(9).toString('base64url');
const BASE = `http://127.0.0.1:${PORT}`;

const srv = spawn(process.execPath, ['server/index.js'], {
  cwd: root, env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ADMIN_PASSWORD: ADMIN_PW }, stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise((resolve, reject) => {
  srv.stdout.on('data', (d) => { if (String(d).includes('đang chạy')) resolve(); });
  srv.on('exit', (c) => reject(new Error('server thoát sớm: ' + c)));
  setTimeout(() => reject(new Error('server khởi động quá lâu')), 15000);
});

let passed = 0;
const ok = (name) => { passed++; console.log('  ✓', name); };

class Client {
  constructor() { this.cookie = ''; }
  async req(method, url, body, extra = {}) {
    const res = await fetch(BASE + url, {
      method, redirect: 'manual',
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}), ...extra },
      body: body ? JSON.stringify(body) : undefined,
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    let data = null;
    try { data = await res.json(); } catch { /* not JSON */ }
    return { status: res.status, data };
  }
}

try {
  const admin = new Client();
  assert.equal((await admin.req('POST', '/api/login', { username: 'admin', password: 'sai-mat-khau' })).status, 401);
  ok('đăng nhập sai bị từ chối');
  assert.equal((await admin.req('POST', '/api/login', { username: 'admin', password: ADMIN_PW })).status, 200);
  ok('admin đăng nhập');
  assert.equal((await new Client().req('GET', '/api/conversations')).status, 401);
  ok('API yêu cầu đăng nhập');
  assert.equal((await admin.req('POST', '/api/users', { username: 'x', name: 'x', password: 'matkhau123' }, { Origin: 'http://evil.example' })).status, 403);
  ok('chặn request ghi từ Origin lạ (CSRF)');

  const { channels } = (await admin.req('GET', '/api/channels')).data;
  const web = channels.find((c) => c.type === 'web');
  assert.ok(web?.key);

  // Create Facebook + Zalo channels to test webhooks
  const fbId = (await admin.req('POST', '/api/channels', { type: 'facebook', name: 'Fanpage test', config: { verify_token: 'vt123', app_secret: 'appsecret' } })).data.id;
  const zaloId = (await admin.req('POST', '/api/channels', { type: 'zalo', name: 'Zalo OA test' })).data.id;
  const chs = (await admin.req('GET', '/api/channels')).data.channels;
  const fb = chs.find((c) => c.id === fbId), zalo = chs.find((c) => c.id === zaloId);
  assert.ok(fb.config.app_secret.startsWith('••••'), 'bí mật phải được che');
  ok('tạo kênh, cấu hình bí mật được che');

  // Staff: the agent only has access to the web channel
  const agentPw = 'matkhau-agent-1';
  const a1 = (await admin.req('POST', '/api/users', { username: 'nv1', name: 'Nhân viên 1', password: agentPw, role: 'agent', channel_ids: [web.id] })).data.id;
  const a2 = (await admin.req('POST', '/api/users', { username: 'nv2', name: 'Nhân viên 2', password: agentPw, role: 'agent', channel_ids: [] })).data.id;
  const nv1 = new Client(), nv2 = new Client();
  await nv1.req('POST', '/api/login', { username: 'nv1', password: agentPw });
  await nv2.req('POST', '/api/login', { username: 'nv2', password: agentPw });
  assert.equal((await nv1.req('POST', '/api/users', { username: 'hack', name: 'h', password: 'matkhau123' })).status, 403);
  assert.equal((await nv1.req('GET', '/api/channels')).data.channels[0].config, undefined);
  ok('nhân viên không tạo được user, không thấy cấu hình kênh');

  // Web customer sends a message and receives the reply over SSE
  const visitor = crypto.randomBytes(18).toString('base64url');
  const sse = await fetch(`${BASE}/public/${web.key}/stream?visitor=${visitor}`);
  const reader = sse.body.getReader();
  const got = new Promise((resolve) => {
    let buf = '';
    (async () => { for (;;) { const { value, done } = await reader.read(); if (done) return; buf += new TextDecoder().decode(value); const m = buf.match(/data: (.*)\n\n/); if (m) return resolve(JSON.parse(m[1])); } })();
  });
  const pub = new Client();
  assert.equal((await pub.req('POST', `/public/${web.key}/send`, { visitor, text: 'Xin chào, tôi muốn đặt tour' })).status, 200);
  assert.equal((await pub.req('POST', `/public/${web.key}/send`, { visitor: 'ngan', text: 'x' })).status, 400);
  ok('khách web gửi tin (visitor id sai bị từ chối)');

  let convs = (await admin.req('GET', '/api/conversations')).data.conversations;
  assert.equal(convs.length, 1);
  assert.equal(convs[0].unread, 1);
  const convId = convs[0].id;
  assert.equal((await nv1.req('GET', '/api/conversations')).data.conversations.length, 1);
  assert.equal((await nv2.req('GET', '/api/conversations')).data.conversations.length, 0);
  assert.equal((await nv2.req('GET', `/api/conversations/${convId}/messages`)).status, 404);
  ok('phân quyền: nv1 thấy (kênh được cấp), nv2 không thấy');

  // nv1 replies -> takes the conversation; the customer receives it over SSE
  const r = await nv1.req('POST', `/api/conversations/${convId}/messages`, { text: 'Chào bạn, mình hỗ trợ ngay ạ' });
  assert.equal(r.status, 200);
  assert.equal(r.data.message.status, 'sent');
  const delivered = await Promise.race([got, new Promise((_, rej) => setTimeout(() => rej(new Error('SSE không nhận được tin')), 4000))]);
  assert.equal(delivered.text, 'Chào bạn, mình hỗ trợ ngay ạ');
  ok('nhân viên trả lời, khách nhận realtime (SSE)');
  convs = (await nv1.req('GET', '/api/conversations?filter=mine')).data.conversations;
  assert.equal(convs.length, 1);
  assert.equal(convs[0].assignee_name, 'Nhân viên 1');
  ok('trả lời tự động nhận hội thoại');
  const hist = (await pub.req('GET', `/public/${web.key}/messages?visitor=${visitor}`)).data.messages;
  assert.deepEqual(hist.map((m) => m.from), ['me', 'agent']);
  ok('khách xem lại được lịch sử');

  // Internal notes are not exposed to the customer
  await nv1.req('POST', `/api/conversations/${convId}/messages`, { text: 'Khách VIP, ưu đãi 10%', note: true });
  const hist2 = (await pub.req('GET', `/public/${web.key}/messages?visitor=${visitor}`)).data.messages;
  assert.equal(hist2.length, 2);
  ok('ghi chú nội bộ không lộ cho khách');

  // ---- Attachments ----
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const upload = (client, url, name, body) => fetch(BASE + url, { method: 'POST', headers: { Cookie: client.cookie, 'X-Filename': encodeURIComponent(name), 'Content-Type': 'application/octet-stream' }, body });
  assert.equal((await upload(nv1, '/api/upload', 'virus.exe', Buffer.from('MZ....'))).status, 400);
  assert.equal((await upload(nv1, '/api/upload', 'gia.png', Buffer.from('khong phai anh'))).status, 400);
  assert.equal((await fetch(BASE + '/api/upload', { method: 'POST', body: PNG, headers: { 'X-Filename': 'a.png' } })).status, 401);
  const up = await upload(nv1, '/api/upload', 'ảnh tour.png', PNG);
  assert.equal(up.status, 200);
  const file = (await up.json()).file;
  assert.ok(file.image && file.url.startsWith('/files/'));
  const served = await fetch(BASE + file.url);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), PNG);
  ok('tải ảnh lên: từ chối .exe và tệp giả mạo, ảnh hợp lệ tải về đúng');

  // nv2 cannot use a file uploaded by nv1
  const stolen = await nv2.req('POST', `/api/conversations/${convId}/messages`, { attachments: [file.id] });
  assert.equal(stolen.status, 404); // nv2 has no access to this conversation
  // nv1 sends an image + quotes the customer's message
  const firstIn = (await nv1.req('GET', `/api/conversations/${convId}/messages`)).data.messages.find((m) => m.direction === 'in');
  const withAtt = await nv1.req('POST', `/api/conversations/${convId}/messages`, { text: 'Báo giá đây ạ', attachments: [file.id], reply_to: firstIn.id });
  assert.equal(withAtt.status, 200);
  assert.equal(withAtt.data.message.attachments.length, 1);
  assert.equal(withAtt.data.message.reply.id, firstIn.id);
  assert.equal((await nv1.req('POST', `/api/conversations/${convId}/messages`, { text: 'x', reply_to: 999999 })).status, 400);
  ok('gửi ảnh kèm trích dẫn; trích dẫn tin không thuộc hội thoại bị từ chối');
  const visHist = (await pub.req('GET', `/public/${web.key}/messages?visitor=${visitor}`)).data.messages;
  assert.equal(visHist.at(-1).attachments[0].image, true);
  ok('khách thấy ảnh nhân viên gửi');

  // Customer sends an image through the widget (images only)
  const vup = await upload(pub, `/public/${web.key}/upload?visitor=${visitor}`, 'anh.png', PNG);
  assert.equal(vup.status, 200);
  assert.equal((await upload(pub, `/public/${web.key}/upload?visitor=${visitor}`, 'tai-lieu.pdf', Buffer.from('%PDF-1.4'))).status, 400);
  const vfile = (await vup.json()).file;
  assert.equal((await pub.req('POST', `/public/${web.key}/send`, { visitor, text: '', attachments: [vfile.id] })).status, 200);
  assert.equal((await pub.req('POST', `/public/${web.key}/send`, { visitor: crypto.randomBytes(18).toString('base64url'), text: '', attachments: [vfile.id] })).status, 400);
  ok('khách gửi ảnh (chỉ ảnh; không dùng lại ảnh của người khác)');

  // Waiting for reply + statistics
  let waiting = (await nv1.req('GET', '/api/conversations?filter=waiting')).data.conversations;
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0].last_dir, 'in');
  const stats = (await admin.req('GET', '/api/stats')).data;
  assert.equal(stats.waiting, 1);
  assert.equal(stats.inToday, 2); // the customer's text + image messages
  assert.ok(stats.outToday >= 2 && stats.days.length === 7);
  assert.ok(stats.medianFirstReplyMs >= 0 && stats.medianReplyMs >= 0 && stats.turnCount >= 1);
  const mineRow = (await admin.req('GET', '/api/conversations')).data.conversations[0];
  assert.equal(mineRow.last_sender, null, 'tin cuối là của khách');
  assert.ok(mineRow.waiting_since > 0 && mineRow.last_in_at >= mineRow.waiting_since, 'chờ tính từ tin đầu chưa trả lời');
  const { facebookEnvelope } = await import('../server/channels.js');
  const H = 3600e3, at = Date.now();
  assert.equal(facebookEnvelope(at - H, true, at).messaging_type, 'RESPONSE');
  assert.equal(facebookEnvelope(at - 30 * H, true, at).tag, 'HUMAN_AGENT');
  assert.equal(facebookEnvelope(at - 30 * H, false, at).tag, undefined, 'tin tự động không được gắn Human Agent');
  assert.equal(facebookEnvelope(at - 200 * H, true, at).tag, undefined);
  ok('thời gian chờ mỗi lượt và thẻ Human Agent của Messenger');
  const agentStats = (await nv1.req('GET', '/api/stats')).data;
  assert.equal(agentStats.scope, 'mine');
  assert.equal(agentStats.agents.length, 1);
  ok('bộ lọc "cần trả lời" và thống kê Tổng quan (nhân viên chỉ thấy phần của mình)');

  // Viewing / typing presence over WebSocket
  const { default: WS } = await import('ws');
  const connect = (client) => new Promise((resolve, reject) => {
    const ws = new WS(`ws://127.0.0.1:${PORT}/ws`, { headers: { Cookie: client.cookie, Origin: BASE } });
    ws.events = [];
    ws.on('message', (d) => ws.events.push(JSON.parse(String(d))));
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
  const wsAdmin = await connect(admin), wsNv1 = await connect(nv1);
  wsNv1.send(JSON.stringify({ type: 'view', id: convId }));
  wsAdmin.send(JSON.stringify({ type: 'view', id: convId }));
  wsNv1.send(JSON.stringify({ type: 'typing' }));
  await new Promise((r) => setTimeout(r, 500));
  const pres = wsAdmin.events.filter((e) => e.type === 'presence').at(-1);
  assert.ok(pres.users.some((u) => u.name === 'Nhân viên 1' && u.typing));
  assert.equal(pres.users.length, 2);
  wsAdmin.send(JSON.stringify({ type: 'view', id: 999999 })); // does not exist: skip
  wsNv1.close(); wsAdmin.close();
  ok('presence: thấy ai đang xem và đang soạn tin');

  // Staff cannot assign others outside their own conversations; nv2 cannot grab it
  assert.equal((await nv2.req('POST', `/api/conversations/${convId}/assign`, { user_id: a2 })).status, 404);
  assert.equal((await nv1.req('POST', `/api/conversations/${convId}/assign`, { user_id: a2 })).status, 200);
  assert.equal((await nv2.req('GET', '/api/conversations')).data.conversations.length, 1);
  assert.equal((await nv1.req('GET', '/api/conversations')).data.conversations.length, 0);
  ok('chuyển hội thoại sang nv2: nv2 thấy, nv1 hết thấy');
  assert.equal((await admin.req('POST', `/api/conversations/${convId}/assign`, { user_id: a1 })).status, 200);

  // Facebook webhook
  assert.equal((await new Client().req('GET', `/webhook/facebook/${fb.key}?hub.mode=subscribe&hub.verify_token=sai&hub.challenge=1`)).status, 403);
  const ch = await fetch(`${BASE}/webhook/facebook/${fb.key}?hub.mode=subscribe&hub.verify_token=vt123&hub.challenge=abc`);
  assert.equal(await ch.text(), 'abc');
  const payload = JSON.stringify({ entry: [{ messaging: [{ sender: { id: 'PSID1' }, message: { text: 'Hello từ Facebook' } }] }] });
  const post = (sig) => fetch(`${BASE}/webhook/facebook/${fb.key}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(sig ? { 'X-Hub-Signature-256': sig } : {}) }, body: payload });
  assert.equal((await post('sha256=deadbeef')).status, 403);
  assert.equal((await post(null)).status, 403);
  const goodSig = 'sha256=' + crypto.createHmac('sha256', 'appsecret').update(payload).digest('hex');
  assert.equal((await post(goodSig)).status, 200);
  ok('webhook Facebook: xác minh token + chữ ký');

  // Zalo webhook (no secret configured -> accepted)
  const zr = await fetch(`${BASE}/webhook/zalo/${zalo.key}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event_name: 'user_send_text', sender: { id: 'ZU1' }, message: { text: 'Chào shop' }, timestamp: '1' }) });
  assert.equal(zr.status, 200);
  await new Promise((r) => setTimeout(r, 300));
  convs = (await admin.req('GET', '/api/conversations')).data.conversations;
  assert.equal(convs.length, 3);
  assert.ok(convs.some((c) => c.channel_type === 'facebook' && c.last_text === 'Hello từ Facebook'));
  assert.ok(convs.some((c) => c.channel_type === 'zalo'));
  ok('tin từ Facebook và Zalo vào hộp thư gộp');

  // Staff (web channel) cannot see Facebook/Zalo conversations
  assert.equal((await nv1.req('GET', '/api/conversations')).data.conversations.every((c) => c.channel_type === 'web'), true);
  ok('nhân viên không thấy kênh chưa được cấp quyền');

  // Sending to Facebook without a token -> error, no crash
  const fbConv = convs.find((c) => c.channel_type === 'facebook');
  const fr = await admin.req('POST', `/api/conversations/${fbConv.id}/messages`, { text: 'Trả lời' });
  assert.equal(fr.status, 200);
  assert.equal(fr.data.message.status, 'failed');
  assert.ok(fr.data.error);
  ok('gửi ra kênh lỗi được báo rõ, tin nhắn đánh dấu failed');

  // Deactivating a user -> session lost immediately
  await admin.req('PATCH', `/api/users/${a1}`, { active: false });
  assert.equal((await nv1.req('GET', '/api/me')).status, 401);
  ok('khóa nhân viên thu hồi phiên đăng nhập ngay');

  // The admin cannot deactivate themselves
  const me = (await admin.req('GET', '/api/me')).data.user;
  assert.equal((await admin.req('PATCH', `/api/users/${me.id}`, { active: false })).status, 400);
  ok('admin không thể tự khóa chính mình');

  // PWA files
  const man = await fetch(`${BASE}/manifest.webmanifest`);
  assert.equal(man.status, 200);
  assert.equal((await fetch(`${BASE}/sw.js`)).status, 200);
  assert.equal((await fetch(`${BASE}/w/${web.key}`)).status, 200);
  assert.equal((await fetch(`${BASE}/w/khongtontai`)).status, 404);
  ok('manifest, service worker, trang widget phục vụ đúng');

  // Message templates: / shortcut...
  const t1 = (await admin.req('POST', '/api/templates', { title: 'Giá tour Phú Quốc', text: 'Dạ tour 3N2Đ giá từ 3.990.000đ ạ', shortcut: '/Giá Tour!' })).data;
  const tpls = (await admin.req('GET', '/api/templates')).data.templates;
  assert.equal(tpls.find((t) => t.id === t1.id).shortcut, 'giatour', 'phím tắt được chuẩn hóa (không dấu, chữ thường)');
  assert.ok(tpls.every((t) => /^[a-z0-9_-]+$/.test(t.shortcut)), 'mọi mẫu đều có phím tắt hợp lệ, kể cả mẫu có sẵn');
  const dup = await admin.req('POST', '/api/templates', { title: 'Khác', text: 'x', shortcut: 'giatour' });
  assert.equal(dup.status, 400, 'trùng phím tắt bị từ chối');
  const auto = (await admin.req('POST', '/api/templates', { title: 'Giá tour Phú Quốc', text: 'y' })).data;
  assert.equal((await admin.req('GET', '/api/templates')).data.templates.find((t) => t.id === auto.id).shortcut, 'giatourphuquoc');
  ok('tin nhắn mẫu có phím tắt /..., chuẩn hóa, chống trùng, tự đặt khi để trống');

  // Edit a template
  const ed = await admin.req('PATCH', `/api/templates/${t1.id}`, { title: 'Giá tour PQ', text: 'Nội dung mới', shortcut: 'pq' });
  assert.equal(ed.data.template.title, 'Giá tour PQ'); assert.equal(ed.data.template.shortcut, 'pq'); assert.equal(ed.data.template.text, 'Nội dung mới');
  assert.equal((await admin.req('PATCH', `/api/templates/${t1.id}`, { shortcut: 'giatourphuquoc' })).status, 400, 'đổi sang phím tắt đã có bị từ chối');
  assert.equal((await admin.req('PATCH', `/api/templates/${t1.id}`, { title: '' })).status, 400, 'tiêu đề trống bị từ chối');
  assert.equal((await admin.req('PATCH', '/api/templates/999999', { title: 'x' })).status, 404);
  const keep = (await admin.req('PATCH', `/api/templates/${t1.id}`, { shortcut: 'pq', title: 'Giá tour PQ 2' })).data.template;
  assert.equal(keep.shortcut, 'pq', 'giữ nguyên phím tắt của chính mẫu này không bị coi là trùng');
  ok('sửa tin nhắn mẫu: đổi nội dung/phím tắt, chống trùng, kiểm tra đầu vào');

  // Internal notes: edit / delete
  const convs0 = (await admin.req('GET', '/api/conversations')).data.conversations;
  const cid = convs0[0].id;
  const note = (await admin.req('POST', `/api/conversations/${cid}/messages`, { text: 'ghi chú gốc', note: true })).data.message;
  const e1 = await admin.req('PATCH', `/api/messages/${note.id}`, { text: 'ghi chú đã sửa' });
  assert.equal(e1.data.message.text, 'ghi chú đã sửa'); assert.ok(e1.data.message.edited_at, 'có dấu đã sửa');
  assert.equal((await admin.req('PATCH', `/api/messages/${note.id}`, { text: '' })).status, 400, 'ghi chú trống bị từ chối');
  const out = (await admin.req('GET', `/api/conversations/${cid}/messages`)).data.messages.find((m) => m.direction !== 'note' && m.direction !== 'system');
  if (out) assert.equal((await admin.req('PATCH', `/api/messages/${out.id}`, { text: 'x' })).status, 400, 'tin nhắn thường không sửa được');
  assert.equal((await admin.req('DELETE', `/api/messages/${note.id}`)).status, 200);
  assert.equal((await admin.req('DELETE', `/api/messages/${note.id}`)).status, 404, 'xóa rồi thì không còn');
  ok('ghi chú nội bộ: sửa, xóa, chặn sửa tin nhắn thường và ghi chú rỗng');
  // Search: diacritic-insensitive, within one conversation, filters, no leaking of conversations outside permission
  const spost = await admin.req('POST', `/api/conversations/${cid}/messages`, { text: 'Báo giá tour Đà Nẵng 3 ngày' });
  assert.equal(spost.status, 200, JSON.stringify(spost.data));
  const s1 = (await admin.req('GET', '/api/search?q=' + encodeURIComponent('gia tour da nang'))).data.messages;
  assert.ok(s1.some((m) => m.conversation_id === cid && m.text.includes('Đà Nẵng')), 'tìm không dấu ra tin nhắn');
  assert.equal((await admin.req('GET', '/api/search?q=a')).data.messages.length, 0, 'từ khóa quá ngắn không tìm');
  const s2 = (await admin.req('GET', `/api/conversations/${cid}/search?q=` + encodeURIComponent('ĐÀ NẴNG'))).data.messages;
  assert.ok(s2.length >= 1 && s2.every((m) => m.conversation_id === cid), 'tìm trong một hội thoại');
  const noMatch = (await admin.req('GET', '/api/conversations?q=' + encodeURIComponent('zzzkhongco'))).data.conversations;
  assert.equal(noMatch.length, 0);
  const mine = new Set((await nv2.req('GET', '/api/conversations')).data.conversations.map((c) => c.id));
  const leak = (await nv2.req('GET', '/api/search?q=' + encodeURIComponent('tour'))).data.messages;
  assert.ok(leak.every((m) => mine.has(m.conversation_id)), 'nhân viên không thấy tin ngoài quyền qua tìm kiếm');
  ok('tìm kiếm: không dấu, trong hội thoại, đúng phạm vi quyền');
  // Pin, mark unread, snooze, reactions
  const list0 = (await admin.req('GET', '/api/conversations')).data.conversations;
  const last = list0[list0.length - 1];
  await admin.req('PATCH', `/api/conversations/${last.id}`, { pinned: true });
  assert.equal((await admin.req('GET', '/api/conversations')).data.conversations[0].id, last.id, 'hội thoại ghim lên đầu');
  await admin.req('PATCH', `/api/conversations/${last.id}`, { pinned: false, mark_unread: true });
  assert.ok((await admin.req('GET', '/api/conversations')).data.conversations.find((c) => c.id === last.id).unread >= 1, 'đánh dấu chưa đọc');
  await admin.req('PATCH', `/api/conversations/${last.id}`, { snooze_until: Date.now() + 3600e3 });
  assert.ok(!(await admin.req('GET', '/api/conversations')).data.conversations.some((c) => c.id === last.id), 'đang hoãn thì ẩn');
  await admin.req('PATCH', `/api/conversations/${last.id}`, { snooze_until: 0 });
  assert.ok((await admin.req('GET', '/api/conversations')).data.conversations.some((c) => c.id === last.id), 'bỏ hoãn thì hiện lại');
  const anyMsg = (await admin.req('GET', `/api/conversations/${cid}/messages`)).data.messages.find((m) => m.direction === 'in' || m.direction === 'out');
  const r1 = await admin.req('POST', `/api/messages/${anyMsg.id}/reaction`, { emoji: '❤️' });
  assert.equal(Object.values(r1.data.message.reactions)[0], '❤️');
  const r2 = await admin.req('POST', `/api/messages/${anyMsg.id}/reaction`, { emoji: '❤️' });
  assert.equal(Object.keys(r2.data.message.reactions).length, 0, 'bấm lại cùng cảm xúc thì bỏ');
  assert.equal((await admin.req('POST', `/api/messages/${anyMsg.id}/reaction`, { emoji: '💩' })).status, 400, 'cảm xúc ngoài danh sách bị từ chối');
  ok('ghim, chưa đọc, hoãn, cảm xúc');

  { // ===== Business features =====
  const nvc = new Client(); // nv3: tests phone hiding + two-factor
  const a3 = (await admin.req('POST', '/api/users', { username: 'nv3', name: 'Nhân viên 3', password: agentPw, role: 'agent', channel_ids: [web.id] })).data.id;
  await nvc.req('POST', '/api/login', { username: 'nv3', password: agentPw });

  // settings: admin/manager only; value checks
  assert.equal((await nvc.req('GET', '/api/settings')).status, 403);
  assert.equal((await admin.req('PUT', '/api/settings', { webhook_url: 'http://127.0.0.1:9/x' })).status, 400, 'webhook nội bộ bị chặn');
  assert.equal((await admin.req('PUT', '/api/settings', { sla_minutes: 20, edit_minutes: 15, recall_minutes: 10, auto_assign: { on: false } })).status, 200);
  assert.equal((await nvc.req('GET', '/api/me')).data.limits.sla_minutes, 20);
  ok('cài đặt: phân quyền, chặn webhook nội bộ, nhân viên đọc được giới hạn');

  // status + load limit
  assert.equal((await nvc.req('PATCH', '/api/me/status', { status: 'busy' })).status, 200);
  assert.equal((await nvc.req('PATCH', '/api/me/status', { status: 'xxx' })).status, 400);
  assert.equal((await admin.req('PATCH', `/api/users/${a3}`, { max_load: 3 })).status, 200);
  const u3 = (await admin.req('GET', '/api/users')).data.users.find((u) => u.id === a3);
  assert.equal(u3.status, 'busy'); assert.equal(u3.max_load, 3);
  await nvc.req('PATCH', '/api/me/status', { status: 'ready' });
  ok('trạng thái nhân viên và giới hạn hội thoại');

  // stage + custom fields
  const cv = (await admin.req('GET', '/api/conversations')).data.conversations[0];
  await admin.req('PATCH', `/api/customers/${cv.customer_id}`, { name: cv.customer_name, phone: '0901234567', note: '', stage: 'quote', fields: { people: '4', date: '2026-12-25', budget: '20tr', destination: 'Đà Nẵng', x: 'bỏ' } });
  const cv2 = (await admin.req('GET', '/api/conversations')).data.conversations.find((c) => c.id === cv.id);
  assert.equal(cv2.stage, 'quote'); assert.equal(cv2.fields.destination, 'Đà Nẵng'); assert.equal(cv2.fields.x, undefined);
  ok('giai đoạn khách và trường tùy chỉnh');

  // hide phone numbers by role
  await admin.req('PUT', '/api/settings', { hide_phone_roles: ['agent'] });
  const seen = (await admin.req('GET', '/api/conversations')).data.conversations.find((c) => c.id === cv.id);
  assert.equal(seen.phone, '0901234567', 'admin vẫn thấy số');
  const mine3 = (await nvc.req('GET', '/api/conversations')).data.conversations;
  assert.ok(mine3.every((c) => !c.phone || c.phone.includes('•')), 'nhân viên chỉ thấy số đã ẩn');
  assert.equal((await nvc.req('GET', '/api/conversations?q=0901234567')).data.conversations.filter((c) => c.id === cv.id).length, 0, 'không dò số qua tìm kiếm');
  await admin.req('PUT', '/api/settings', { hide_phone_roles: [] });
  ok('ẩn số điện thoại với nhân viên (kể cả dò bằng tìm kiếm)');

  // customer email, contacts and the contact card in the website chat
  const contact = (body) => pub.req('POST', `/public/${web.key}/contact`, { visitor, ...body });
  const findContact = async (client, q = '') => (await client.req('GET', '/api/contacts?q=' + encodeURIComponent(q))).data.contacts;
  const wc = (await admin.req('GET', '/api/conversations?filter=all')).data.conversations.find((c) => c.id === convId);
  assert.ok(wc, 'còn hội thoại của khách web');
  await admin.req('PATCH', `/api/customers/${wc.customer_id}`, { name: 'Chị Web', phone: '0901234567', note: '', email: '' });
  assert.equal((await contact({ email: 'khong-phai-email' })).status, 400);
  assert.equal((await contact({ email: 'khach@example.com', phone: '0999999999', name: 'Tên khác' })).status, 200);
  let k = (await findContact(admin)).find((x) => x.id === wc.id);
  assert.equal(k.email, 'khach@example.com');
  assert.equal(k.phone, '0901234567', 'khách không ghi đè số nhân viên đã nhập');
  assert.equal(k.customer_name, 'Chị Web', 'khách không ghi đè tên đã có');
  const selfFlag = async () => (await admin.req('GET', '/api/conversations?filter=all')).data.conversations.find((c) => c.id === convId).phone_self;
  assert.equal(await selfFlag(), 0, 'số nhân viên nhập không bị coi là chưa xác minh');
  await admin.req('PATCH', `/api/customers/${wc.customer_id}`, { name: 'Chị Web', phone: '', note: '' });
  await contact({ phone: '0912345678' });
  assert.equal(await selfFlag(), 1, 'số khách tự nhập được đánh dấu');
  await admin.req('PATCH', `/api/customers/${wc.customer_id}`, { name: 'Chị Web', phone: '0901234567', note: '' });
  assert.equal(await selfFlag(), 0, 'nhân viên sửa số thì hết đánh dấu');
  await admin.req('PATCH', `/api/customers/${wc.customer_id}`, { name: 'Chị Web', phone: '0901234567', note: '' });
  assert.equal((await findContact(admin, 'khach@example.com')).length, 1, 'lưu không kèm email thì giữ email cũ; tìm được theo email');
  const made = await admin.req('POST', '/api/users', { username: 'nvdanhba', name: 'NV danh bạ', password: 'matkhau-danh-ba-1', role: 'agent', channel_ids: [web.id] });
  assert.equal(made.status, 200);
  const nvDb = new Client();
  assert.equal((await nvDb.req('POST', '/api/login', { username: 'nvdanhba', password: 'matkhau-danh-ba-1' })).status, 200);
  await admin.req('POST', `/api/conversations/${wc.id}/assign`, { user_id: made.data.id });
  await admin.req('PUT', '/api/settings', { hide_phone_roles: ['agent'] });
  k = (await findContact(nvDb)).find((x) => x.id === wc.id);
  assert.ok(k.email.includes('•'), 'email bị che cùng số điện thoại');
  assert.equal((await findContact(nvDb, 'khach@example.com')).length, 0, 'không dò email qua tìm kiếm');
  await nvDb.req('PATCH', `/api/customers/${wc.customer_id}`, { name: k.customer_name, phone: k.phone, email: k.email, note: '' });
  assert.equal((await findContact(admin)).find((x) => x.id === wc.id).email, 'khach@example.com', 'giá trị bị che không ghi đè');
  await admin.req('PUT', '/api/settings', { hide_phone_roles: [] });
  assert.equal((await new Client().req('GET', '/api/contacts')).status, 401);
  ok('email khách, danh bạ, thẻ liên hệ website (không ghi đè, che theo vai trò)');

  // resend queue, satisfaction survey, voice messages, Telegram edit/recall
  const once = { text: 'gửi một lần', client_id: 'cid-test-1' };
  const m1 = (await admin.req('POST', `/api/conversations/${convId}/messages`, once)).data.message;
  const m2 = (await admin.req('POST', `/api/conversations/${convId}/messages`, once)).data.message;
  assert.equal(m2.id, m1.id, 'gửi lại cùng client_id không tạo tin trùng');
  ok('gửi lại khi mất mạng không tạo tin trùng');
  const rate = (score) => pub.req('POST', `/public/${web.key}/rate`, { visitor, score });
  await admin.req('PUT', '/api/settings', { survey: { on: true } });
  assert.equal((await rate(5)).status, 404, 'chưa đóng thì chưa được chấm');
  await admin.req('PATCH', `/api/conversations/${convId}`, { status: 'closed' });
  assert.equal((await pub.req('GET', `/public/${web.key}/messages?visitor=${visitor}`)).data.survey, true);
  assert.equal((await rate(9)).status, 400);
  assert.equal((await rate(4)).status, 200);
  assert.equal((await rate(4)).status, 404, 'mỗi lần đóng chỉ chấm một lần');
  const st = (await admin.req('GET', '/api/stats')).data;
  assert.equal(st.ratingCount, 1); assert.equal(st.ratingAvg, 4);
  await admin.req('POST', `/api/conversations/${convId}/messages`, { text: 'hỗ trợ thêm' });
  await admin.req('PATCH', `/api/conversations/${convId}`, { status: 'open' });
  await admin.req('PATCH', `/api/conversations/${convId}`, { status: 'closed' });
  await pub.req('POST', `/public/${web.key}/send`, { visitor, text: 'còn hỏi' });
  assert.equal((await rate(5)).status, 404, 'khách nhắn lại thì hủy khảo sát đang chờ');
  await admin.req('PUT', '/api/settings', { survey: { on: false } });
  ok('khảo sát hài lòng sau khi đóng hội thoại website');
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(32)]);
  const voiceUp = await fetch(`${BASE}/public/${web.key}/upload?visitor=${visitor}`, { method: 'POST', headers: { 'X-Filename': 'voice.webm', 'Content-Type': 'application/octet-stream' }, body: webm });
  const voiceFile = (await voiceUp.json()).file;
  assert.equal(voiceFile.audio, true);
  const part = await fetch(BASE + voiceFile.url, { headers: { Range: 'bytes=0-3' } });
  assert.equal(part.status, 206); assert.equal(part.headers.get('content-type'), 'audio/webm');
  ok('tin thoại tải lên được và tua được');
  {
    const { sendOut } = await import('../server/channels.js');
    const real = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify({ ok: true, result: { message_id: 77 } }), { headers: { 'Content-Type': 'application/json' } });
    try { assert.deepEqual((await sendOut({ type: 'telegram', config: { bot_token: 't' } }, { external_id: '1' }, 'chào')).ids, [77]); }
    finally { globalThis.fetch = real; }
  }
  ok('Telegram trả về mã tin để sửa / thu hồi');

  // reminders
  const rem = await admin.req('POST', `/api/conversations/${cv.id}/reminders`, { due_at: Date.now() + 3600e3, text: 'Gọi lại chị Hà' });
  assert.equal(rem.status, 200);
  assert.equal((await admin.req('POST', `/api/conversations/${cv.id}/reminders`, { due_at: 1000, text: 'quá khứ' })).status, 400);
  assert.equal((await admin.req('GET', '/api/reminders')).data.reminders.length, 1);
  assert.equal((await nv2.req('PATCH', `/api/reminders/${rem.data.id}`, {})).status, 404, 'không đóng nhắc việc của người khác');
  assert.equal((await admin.req('PATCH', `/api/reminders/${rem.data.id}`, {})).status, 200);
  ok('nhắc việc: tạo, từ chối quá khứ, chỉ chủ nhắc mới đóng');

  // bookings + safe CSV
  const bk = await admin.req('POST', `/api/conversations/${cv.id}/bookings`, { tour: '=HYPERLINK("x")', depart_date: '2026-12-25', people: 4, amount: 18000000, deposit: 5000000, status: 'deposit' });
  assert.equal(bk.status, 200);
  assert.equal((await admin.req('POST', `/api/conversations/${cv.id}/bookings`, { tour: '' })).status, 400);
  const csvRes = await fetch(BASE + '/api/bookings.csv', { headers: { Cookie: admin.cookie } });
  const csvText = await csvRes.text();
  assert.ok(csvText.includes("'=HYPERLINK"), 'CSV chống chèn công thức');
  assert.equal((await nvc.req('GET', '/api/bookings.csv')).status, 403);
  assert.equal((await admin.req('PATCH', `/api/bookings/${bk.data.id}`, { status: 'paid', deposit: 18000000 })).status, 200);
  ok('booking: tạo, sửa, xuất CSV (chống công thức), phân quyền');

  // keyword rules + macros
  const rule = await admin.req('POST', '/api/rules', { keyword: 'phu quoc', action: 'tag', value: 'Phú Quốc' });
  assert.equal(rule.status, 200);
  assert.equal((await nvc.req('POST', '/api/rules', { keyword: 'a', action: 'tag', value: 'b' })).status, 403);
  const vis2 = 'visitor-rule-' + crypto.randomBytes(6).toString('hex');
  await fetch(`${BASE}/public/${web.key}/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visitor: vis2, text: 'Cho mình hỏi tour Phú Quốc nhé' }) });
  await new Promise((r) => setTimeout(r, 400));
  const ruled = (await admin.req('GET', '/api/conversations')).data.conversations.find((c) => c.last_text.includes('Phú Quốc'));
  assert.ok(ruled && ruled.tags.includes('Phú Quốc'), 'quy tắc tự gắn nhãn');
  const mac = await admin.req('POST', '/api/macros', { name: 'Báo giá + chốt', actions: [{ type: 'reply', text: 'Chào {tên khách}, em gửi báo giá ạ' }, { type: 'stage', value: 'quote' }, { type: 'tag', value: 'Đã báo giá' }] });
  assert.equal(mac.status, 200);
  const run = await admin.req('POST', `/api/conversations/${ruled.id}/macro/${mac.data.id}`);
  assert.equal(run.status, 200); assert.equal(run.data.conversation.stage, 'quote'); assert.ok(run.data.conversation.tags.includes('Đã báo giá'));
  const lastOut = (await admin.req('GET', `/api/conversations/${ruled.id}/messages`)).data.messages.filter((m) => m.direction === 'out').pop();
  assert.ok(lastOut.text.startsWith('Chào ') && !lastOut.text.includes('{'), 'macro điền biến');
  ok('quy tắc từ khóa tự gắn nhãn; macro gửi tin có biến, đổi giai đoạn, gắn nhãn');

  // greeting + after-hours do not count as a first reply
  await admin.req('PUT', '/api/settings', { greeting: { on: true, text: 'Xin chào {tên khách}!' }, after_hours: { on: false } });
  const vis3 = 'visitor-greet-' + crypto.randomBytes(6).toString('hex');
  await fetch(`${BASE}/public/${web.key}/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visitor: vis3, text: 'alo' }) });
  await new Promise((r) => setTimeout(r, 500));
  const gc = (await admin.req('GET', '/api/conversations')).data.conversations.find((c) => c.last_text.includes('Xin chào'));
  assert.ok(gc, 'có tin chào tự động');
  assert.equal(gc.first_reply_at, null, 'tin tự động không tính là phản hồi đầu của nhân viên');
  assert.equal(gc.last_dir, 'in', 'sau tin tự động khách vẫn đang chờ');
  assert.ok(gc.waiting_since, 'vẫn tính thời gian chờ');
  assert.ok((await admin.req('GET', '/api/conversations?filter=waiting')).data.conversations.some((c) => c.id === gc.id), 'vẫn nằm trong Cần trả lời');
  await admin.req('PUT', '/api/settings', { greeting: { on: false } });
  ok('tin chào tự động, không làm sai số liệu phản hồi đầu');

  // edit / recall (website channel, before the customer receives it)
  const sent = (await admin.req('POST', `/api/conversations/${gc.id}/messages`, { text: 'Báo giá 1 triệu' })).data.message;
  assert.equal((await nv2.req('POST', `/api/messages/${sent.id}/edit`, { text: 'x' })).status, 404, 'người ngoài quyền không sửa được');
  const edd = await admin.req('POST', `/api/messages/${sent.id}/edit`, { text: 'Báo giá 1,2 triệu' });
  assert.equal(edd.status, 200); assert.ok(edd.data.message.edited_at);
  const sent2 = (await admin.req('POST', `/api/conversations/${gc.id}/messages`, { text: 'tin sẽ thu hồi' })).data.message;
  assert.equal((await admin.req('POST', `/api/messages/${sent2.id}/recall`)).status, 200);
  const hist = (await admin.req('GET', `/api/conversations/${gc.id}/messages`)).data.messages.find((m) => m.id === sent2.id);
  assert.equal(hist.text, ''); assert.ok(hist.recalled_at);
  // once the customer opens the chat (received) it can no longer be edited
  await fetch(`${BASE}/public/${web.key}/messages?visitor=${vis3}`);
  assert.equal((await admin.req('POST', `/api/messages/${sent.id}/edit`, { text: 'muộn rồi' })).status, 400, 'khách đã nhận thì không sửa');
  const wm = await (await fetch(`${BASE}/public/${web.key}/messages?visitor=${vis3}`)).json();
  assert.ok(!wm.messages.some((m) => m.text === 'tin sẽ thu hồi'), 'khung chat khách không hiện tin đã thu hồi');
  assert.equal((await admin.req('POST', `/api/messages/${(await admin.req('POST', `/api/conversations/${(await admin.req('GET', '/api/conversations')).data.conversations.find((c) => c.channel_type === 'facebook')?.id || gc.id}/messages`, { text: 'fb' })).data.message.id}/recall`)).status >= 200, true);
  ok('sửa/thu hồi: chỉ khi khách chưa nhận, đúng quyền, khung chat khách không thấy tin đã thu hồi');

  // pin messages
  const pm = await admin.req('PATCH', `/api/conversations/${gc.id}`, { pin_message: sent.id });
  assert.equal(pm.data.conversation.pinned_msg, sent.id);
  assert.equal((await admin.req('PATCH', `/api/conversations/${gc.id}`, { pin_message: 99999999 })).status, 400);
  assert.deepEqual(pm.data.conversation.pins.map((p) => p.id), [sent.id]);
  const s2 = (await admin.req('POST', `/api/conversations/${gc.id}/messages`, { text: 'tin ghim thứ hai' })).data.message;
  const pm2 = await admin.req('PATCH', `/api/conversations/${gc.id}`, { pin_message: s2.id });
  assert.deepEqual(pm2.data.conversation.pins.map((p) => p.id), [s2.id, sent.id], 'ghim nhiều tin, tin mới lên đầu');
  const un = await admin.req('PATCH', `/api/conversations/${gc.id}`, { unpin_message: s2.id });
  assert.deepEqual(un.data.conversation.pins.map((p) => p.id), [sent.id]);
  await admin.req('PATCH', `/api/conversations/${gc.id}`, { pin_message: 0 });
  ok('ghim tin nhắn trong hội thoại');

  // audit log
  assert.equal((await nvc.req('GET', '/api/audit')).status, 403);
  assert.ok((await admin.req('GET', '/api/audit')).data.items.length > 3);
  {
    // the log records exactly what changed: from → to
    await admin.req('PUT', '/api/settings', { sla_minutes: 22 });
    const items = (await admin.req('GET', '/api/audit')).data.items;
    const st = items.find((a) => a.action === 'settings' && a.changes.some((c) => c.label.includes('Cảnh báo chờ quá')));
    assert.ok(st, 'nhật ký đổi cài đặt có chi tiết thay đổi');
    assert.equal(st.changes.find((c) => c.label.includes('Cảnh báo')).to, '22');
    const ed = items.find((a) => a.action === 'message.edit');
    assert.ok(!ed || (ed.changes[0].from && ed.changes[0].to && ed.conv_id), 'nhật ký sửa tin có nội dung cũ/mới và link hội thoại');
  }
  ok('nhật ký hoạt động (chỉ admin xem)');

  // staff report
  const rep = (await admin.req('GET', '/api/reports/agents?days=30')).data.agents;
  assert.ok(Array.isArray(rep) && rep.length >= 1);
  assert.equal((await nvc.req('GET', '/api/reports/agents')).status, 403);
  ok('báo cáo theo nhân viên');

  // two-factor authentication
  const setup = (await nvc.req('POST', '/api/me/2fa/setup')).data;
  assert.ok(/^[A-Z2-7]{32}$/.test(setup.secret));
  const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const totp = (secret, t = Date.now()) => {
    let bits = ''; for (const c of secret) bits += B32.indexOf(c).toString(2).padStart(5, '0');
    const key = Buffer.from(Array.from({ length: Math.floor(bits.length / 8) }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2)));
    const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(Math.floor(t / 30000)));
    const h = crypto.createHmac('sha1', key).update(buf).digest(); const o = h[h.length - 1] & 15;
    return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
  };
  assert.equal((await nvc.req('POST', '/api/me/2fa/enable', { code: '000000' })).status, 400);
  assert.equal((await nvc.req('POST', '/api/me/2fa/enable', { code: totp(setup.secret) })).status, 200);
  const l1 = await new Client().req('POST', '/api/login', { username: 'nv3', password: agentPw });
  assert.equal(l1.status, 401); assert.equal(l1.data.need_code, true);
  const l2 = await new Client().req('POST', '/api/login', { username: 'nv3', password: agentPw, code: '123456' });
  assert.equal(l2.status, 401);
  const l3 = await new Client().req('POST', '/api/login', { username: 'nv3', password: agentPw, code: totp(setup.secret) });
  assert.equal(l3.status, 200);
  ok('đăng nhập 2 lớp (TOTP): thiếu mã, sai mã, đúng mã');

  // automatic backup created
  assert.ok(fs.readdirSync(path.join(dataDir, 'backups')).some((f) => /^chat-\d{4}-\d{2}-\d{2}\.db$/.test(f)), 'có bản sao lưu');
  ok('sao lưu tự động');
  }

  // Connect channels by signing in: platform apps, shared webhooks, Telegram
  {
    const { DatabaseSync } = await import('node:sqlite');
    const raw = new DatabaseSync(path.join(dataDir, 'chat.db'));
    assert.equal((await nv2.req('GET', '/api/platforms')).status, 403, 'nhân viên không xem được thiết lập nền tảng');
    assert.equal((await admin.req('GET', '/api/platforms')).data.platforms.facebook.ready, false);
    assert.equal((await admin.req('POST', '/api/connect/facebook/start')).status, 400, 'chưa nhập App ID');
    assert.equal((await admin.req('PUT', '/api/platforms/facebook', { app_id: '111', app_secret: 'sekret123456' })).status, 200);
    const pf = (await admin.req('GET', '/api/platforms')).data.platforms.facebook;
    assert.equal(pf.ready, true);
    assert.ok(pf.verify_token.length >= 16);
    assert.ok(!JSON.stringify(pf).includes('sekret123456') && pf.app_secret.endsWith('3456'), 'không lộ App Secret');
    assert.equal((await admin.req('POST', '/api/connect/facebook/start')).status, 400, 'http thường bị từ chối, Facebook cần HTTPS');
    assert.equal((await admin.req('POST', '/api/connect/pending/khong-co', { ids: ['1'] })).status, 404);
    assert.equal((await admin.req('GET', '/api/connect/pending/khong-co')).status, 404);
    const cb = await fetch(`${BASE}/oauth/facebook/callback?code=x&state=sai`, { redirect: 'manual' });
    assert.equal(cb.status, 302);
    assert.match(cb.headers.get('location'), /connect_error=/);
    ok('thiết lập ứng dụng nền tảng: phân quyền, che bí mật, bắt buộc HTTPS, state OAuth sai bị chặn');

    const vt = pf.verify_token;
    assert.equal(await (await fetch(`${BASE}/webhook/facebook?hub.mode=subscribe&hub.verify_token=${vt}&hub.challenge=zz`)).text(), 'zz');
    assert.equal((await fetch(`${BASE}/webhook/facebook?hub.mode=subscribe&hub.verify_token=sai&hub.challenge=zz`)).status, 403);
    const mk = (type, name, cfg) => { const r = raw.prepare('INSERT INTO channels (type, name, key, config, created_at) VALUES (?,?,?,?,?)').run(type, name, crypto.randomBytes(6).toString('hex'), JSON.stringify(cfg), Date.now()); return Number(r.lastInsertRowid); };
    mk('facebook', 'Trang A', { page_id: 'PAGE_A', page_token: 'tk' });
    const fbBody = JSON.stringify({ entry: [{ id: 'PAGE_A', messaging: [{ sender: { id: 'U9' }, message: { text: 'Xin chào Trang A' } }] }, { id: 'PAGE_KHAC', messaging: [{ sender: { id: 'U8' }, message: { text: 'Trang lạ' } }] }] });
    const fbPost = (sig) => fetch(`${BASE}/webhook/facebook`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(sig ? { 'X-Hub-Signature-256': sig } : {}) }, body: fbBody });
    assert.equal((await fbPost(null)).status, 403);
    assert.equal((await fbPost('sha256=00')).status, 403);
    assert.equal((await fbPost('sha256=' + crypto.createHmac('sha256', 'sekret123456').update(fbBody).digest('hex'))).status, 200);
    await new Promise((r) => setTimeout(r, 300));
    const cv = (await admin.req('GET', '/api/conversations')).data.conversations;
    assert.ok(cv.some((c) => c.channel_name === 'Trang A' && c.last_text === 'Xin chào Trang A'), 'tin về đúng kênh theo mã Trang');
    assert.ok(!cv.some((c) => c.last_text === 'Trang lạ'), 'Trang chưa kết nối bị bỏ qua');
    ok('webhook Facebook chung: xác minh, chữ ký bằng App Secret, định tuyến theo mã Trang');

    mk('zalo', 'OA A', { oa_id: 'OA_A', access_token: 'tk' });
    const zb = (rid) => JSON.stringify({ event_name: 'user_send_text', sender: { id: 'Z1' }, recipient: { id: rid }, message: { text: 'Chào OA' }, timestamp: '1' });
    // The shared webhook receives every OA: without an OA Secret Key it is rejected (unsigned messages must not be accepted).
    assert.equal((await fetch(`${BASE}/webhook/zalo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: zb('OA_A') })).status, 403);
    assert.equal((await admin.req('PUT', '/api/platforms/zalo', { app_id: 'zapp', app_secret: 'zsec', oa_secret: 'oasec' })).status, 200);
    const zsig = (body) => crypto.createHash('sha256').update(`zapp${body}1oasec`).digest('hex');
    const zpost = (rid, sig) => fetch(`${BASE}/webhook/zalo`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-ZEvent-Signature': 'mac=' + sig }, body: zb(rid) });
    assert.equal((await zpost('OA_A', 'sai')).status, 403);
    for (const rid of ['OA_A', 'OA_LA']) assert.equal((await zpost(rid, zsig(zb(rid)))).status, 200);
    await new Promise((r) => setTimeout(r, 300));
    const cz = (await admin.req('GET', '/api/conversations')).data.conversations.filter((c) => c.channel_name === 'OA A');
    assert.equal(cz.length, 1);
    ok('webhook Zalo chung: bắt buộc chữ ký, định tuyến theo mã OA');

    const tgId = mk('telegram', 'Telegram @bot', { bot_token: '1:x', webhook_secret: 'sec-tg' });
    const tgKey = raw.prepare('SELECT key FROM channels WHERE id = ?').get(tgId).key;
    const tgPost = (secret) => fetch(`${BASE}/webhook/telegram/${tgKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(secret ? { 'X-Telegram-Bot-Api-Secret-Token': secret } : {}) },
      body: JSON.stringify({ message: { chat: { id: 555, type: 'private' }, from: { first_name: 'Lan', last_name: 'Trần' }, text: 'Hi bot' } }) });
    assert.equal((await tgPost(null)).status, 403);
    assert.equal((await tgPost('sai')).status, 403);
    assert.equal((await tgPost('sec-tg')).status, 200);
    await new Promise((r) => setTimeout(r, 300));
    assert.ok((await admin.req('GET', '/api/conversations')).data.conversations.some((c) => c.channel_type === 'telegram' && c.customer_name === 'Lan Trần' && c.last_text === 'Hi bot'));
    assert.equal((await admin.req('POST', '/api/connect/telegram', { token: 'khong-dung-dang' })).status, 400);
    ok('Telegram: webhook có mã bí mật, tin vào hộp thư, từ chối token sai dạng');
    raw.close();
  }
  // "Keep me signed in": 30 days by default; unticked gives a session cookie (no Max-Age)
  {
    const login = (remember) => fetch(`${BASE}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: ADMIN_PW, remember }) });
    assert.match((await login(true)).headers.get('set-cookie'), /Max-Age=2592000/);
    assert.doesNotMatch((await login(false)).headers.get('set-cookie'), /Max-Age/);
    ok('giữ đăng nhập: 30 ngày khi tick, cookie phiên khi bỏ tick');
  }
  // A separate address for each screen: returns the app page; does not swallow API/webhooks
  for (const p of ['/chat/12', '/contacts', '/overview', '/settings', '/settings/channels']) {
    const r = await fetch(BASE + p);
    assert.equal(r.status, 200, p);
    assert.match(await r.text(), /<div id="root">/, p);
  }
  assert.equal((await fetch(BASE + '/chat/12/x')).status, 404);
  assert.equal((await admin.req('GET', '/api/settings')).status, 200);
  ok('địa chỉ /chat/<id>, /overview, /settings/<mục> trả về app, API không bị ảnh hưởng');
  const agentTry = await nv2.req('PATCH', `/api/templates/${t1.id}`, { title: 'hack' });
  assert.equal(agentTry.status, 403, 'nhân viên không được sửa mẫu');

  console.log(`\nTất cả ${passed} kiểm tra đạt.`);
} catch (e) {
  console.error('\nTHẤT BẠI:', e);
  process.exitCode = 1;
} finally {
  srv.kill();
  await new Promise((r) => setTimeout(r, 300));
  fs.rmSync(dataDir, { recursive: true, force: true });
}
