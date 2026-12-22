// UI smoke test: drives a locally installed Chrome/Edge (headless, throwaway profile) over the DevTools protocol.
// No extra dependencies. Run with `npm run test:ui`; set BROWSER=<path> if the browser is somewhere unusual.
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const PASSWORD = 'ui-test-password-1';

const browserPath = [process.env.BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && fs.existsSync(p));
if (!browserPath) { console.log('Bỏ qua: không tìm thấy Chrome/Edge (đặt biến BROWSER).'); process.exit(0); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'omnichat-ui-'));
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, stdio: 'ignore',
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: path.join(tmp, 'data'), ADMIN_PASSWORD: PASSWORD, TRUST_PROXY: '1' } });
const browser = spawn(browserPath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${path.join(tmp, 'profile')}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio', '--lang=vi', 'about:blank'], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch { /* not ready yet */ }
    if (Date.now() > end) throw new Error('Chờ quá lâu: ' + what);
    await sleep(100);
  }
}

/** One DevTools page connection. */
async function openPage(debugPort) {
  const target = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let seq = 0;
  const waiting = new Map(), errors = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id) { const p = waiting.get(m.id); waiting.delete(m.id); if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  };
  const cdp = (method, params = {}) => new Promise((resolve, reject) => { waiting.set(++seq, { resolve, reject }); ws.send(JSON.stringify({ id: seq, method, params })); });
  await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('Network.enable');
  const js = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const q = (s) => JSON.stringify(s);
  return {
    cdp, js, errors,
    goto: async (url) => { await cdp('Page.bringToFront'); await js(`window.__old = true`); await cdp('Page.navigate', { url }); await until(() => js(`!window.__old && document.readyState === 'complete'`), url); },
    see: (selector, ms) => until(() => js(`[...document.querySelectorAll(${q(selector)})].some((e) => e.offsetParent !== null)`), 'thấy ' + selector, ms),
    click: async (selector) => {
      await until(() => js(`[...document.querySelectorAll(${q(selector)})].some((e) => e.offsetParent !== null)`), 'bấm ' + selector);
      await js(`[...document.querySelectorAll(${q(selector)})].find((e) => e.offsetParent !== null).click()`);
    },
    type: (selector, text) => js(`(() => { const e = document.querySelector(${q(selector)}); e.value = ${q(text)}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`),
    text: (selector) => js(`document.querySelector(${q(selector)})?.textContent || ''`),
    count: (selector) => js(`document.querySelectorAll(${q(selector)}).length`),
  };
}

let passed = 0;
const ok = (name) => { passed++; console.log('  ✓', name); };
const pages = [];
/** An independent check: record the failure and carry on with the next one. */
let failed = 0;
async function check(name, fn) {
  try { await fn(); ok(name); } catch (e) { failed++; process.exitCode = 1; console.log('  ✗', name, '—', e.message.split('\n')[0]); }
}

try {
  await until(async () => (await fetch(BASE + '/')).ok, 'server');
  const portFile = path.join(tmp, 'profile', 'DevToolsActivePort');
  const debugPort = await until(() => fs.existsSync(portFile) && fs.readFileSync(portFile, 'utf8').split('\n')[0], 'trình duyệt', 20000);

  const gz = await fetch(BASE + '/app.js', { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(gz.headers.get('content-encoding'), 'gzip');
  ok('tệp tĩnh được nén gzip');

  const page = await openPage(debugPort);
  pages.push(page);
  await page.goto(BASE + '/');
  await page.type('#login-user', 'admin');
  await page.type('#login-pass', PASSWORD);
  await page.click('button[type=submit]');
  await page.see('.rail-btn');
  ok('đăng nhập');

  // ---- customer side ----
  const channelKey = await page.js(`fetch('/api/channels').then((r) => r.json()).then((d) => d.channels.find((c) => c.type === 'web').key)`);
  const widget = await openPage(debugPort);
  pages.push(widget);
  await widget.goto(`${BASE}/w/${channelKey}`);
  await widget.type('#ta', 'Xin chào từ khách');
  await widget.click('#form button[type=submit]');
  await widget.see('form.contact');
  ok('khách gửi tin và được mời để lại thông tin');

  await page.see('.conv .name');
  await page.click('.conv');
  await page.see('#ta');
  await page.type('#ta', 'Chào bạn, mình hỗ trợ ngay');
  await page.click('#sendbtn');
  await until(() => widget.js(`[...document.querySelectorAll('.b.agent')].some((b) => b.textContent.includes('mình hỗ trợ ngay'))`), 'khách nhận trả lời');
  ok('nhân viên trả lời, khách nhận được');

  await widget.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await widget.type('#ta', 'tin lúc mất mạng');
  await widget.click('#form button[type=submit]');
  await widget.see('.b.waiting');
  await widget.cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await widget.js(`window.dispatchEvent(new Event('online'))`);
  await until(async () => (await widget.count('.b.waiting')) === 0, 'gửi lại khi có mạng', 15000);
  await until(() => page.js(`[...document.querySelectorAll('#msgs .bubble')].filter((b) => b.textContent.includes('tin lúc mất mạng')).length === 1`), 'tin tới đúng một lần');
  ok('khung chat khách gửi lại khi có mạng, không trùng');

  // ---- contacts and customer info, phone layout ----
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await page.goto(BASE + '/contacts');
  await page.see('.contacts .srow.link');
  await page.click('.navbar .icon-btn');
  await page.see('#contact-search');
  await page.type('#contact-search', 'khong-co-ai-ten-nay');
  await until(async () => (await page.count('.contacts .srow.link')) === 0, 'lọc danh bạ');
  await page.click('.navbar .navback');
  await page.see('.contacts .srow.link');
  ok('danh bạ: tìm và đóng tìm');

  await page.click('.contacts .srow.link');
  await page.see('.info .info-actions');
  await page.click('.info [data-g="root"] .slist .srow.link');
  await page.see('#cu-email');
  await page.js('history.back()');
  await page.see('.info .info-actions');
  ok('điện thoại: Back ở trang chi tiết về danh sách cụm');

  await page.click('.info-actions .btn:not(.ghost)');
  await page.see('#ta');
  await page.js('history.back()');
  await page.see('.info .info-actions');
  await page.js('history.back()');
  await page.see('.contacts .srow.link');
  ok('danh bạ → thông tin → hội thoại, Back đúng thứ tự');

  // ---- paging ----
  for (let i = 0; i < 70; i++) {
    const res = await fetch(`${BASE}/public/${channelKey}/send`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.0.${i}.1` },
      body: JSON.stringify({ visitor: crypto.randomBytes(18).toString('base64url'), text: 'khách số ' + i }) });
    assert.equal(res.status, 200);
  }
  await page.cdp('Emulation.clearDeviceMetricsOverride');
  await page.goto(BASE + '/');
  await until(async () => (await page.count('#convs .conv')) === 60, 'trang đầu 60 hội thoại');
  assert.match(await page.js('document.title'), /^\(7\d\)/, 'số chưa đọc tính cả phần chưa tải');
  await page.js(`(() => { const b = document.getElementById('convs'); b.scrollTop = b.scrollHeight; b.dispatchEvent(new Event('scroll')); })()`);
  await until(async () => (await page.count('#convs .conv')) === 71, 'tải thêm khi cuộn xuống');
  ok('phân trang danh sách, số chưa đọc đúng');

  // ---- dashboard, settings ----
  await page.goto(BASE + '/overview');
  await page.see('.tile');
  await page.goto(BASE + '/settings');
  await page.see('.srow');
  ok('trang Tổng quan và Cài đặt dựng được');

  // ---- edge cases found while auditing ----
  const desktop = async () => { await page.cdp('Emulation.clearDeviceMetricsOverride'); await page.goto(BASE + '/'); await page.see('#convs .conv'); };
  await check('số chưa đọc không đổi theo bộ lọc', async () => {
    await desktop();
    const before = await page.js('document.title');
    await page.js(`[...document.querySelectorAll('#chips .chip')].at(-1).click()`); // "closed": an empty list
    await until(async () => (await page.count('#convs .conv')) === 0, 'lọc đã đóng');
    await page.js(`updateBadge()`);
    assert.equal(await page.js('document.title'), before);
  });
  await check('mở thẳng hội thoại cũ nằm ngoài trang đầu', async () => {
    await desktop();
    const oldest = await page.js(`fetch('/api/conversations?limit=1000').then((r) => r.json()).then((d) => d.conversations.at(-1))`);
    await page.goto(`${BASE}/chat/${oldest.id}`);
    await until(async () => (await page.text('#head .who')).includes(oldest.customer_name), 'tên khách trên đầu khung chat');
    await page.type('#ta', 'trả lời khách cũ');
    await page.click('#sendbtn');
    await until(() => page.js(`[...document.querySelectorAll('#msgs .bubble')].some((b) => b.textContent.includes('trả lời khách cũ'))`), 'gửi được');
  });
  await check('điện thoại: cuộn thật xuống cuối thì tải thêm', async () => {
    await page.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await page.goto(BASE + '/');
    await until(async () => (await page.count('#convs .conv')) === 60, 'trang đầu');
    await page.js(`[...document.querySelectorAll('#convs .conv')].at(-1).scrollIntoView()`);
    await until(async () => (await page.count('#convs .conv')) === 71, 'tải thêm');
  });
  await check('hộp thoại chồng nhau: Tab ở hộp trên, Esc chỉ đóng hộp trên', async () => {
    await desktop();
    await page.js(`openModal('duoi', h('input', { name: 'a', id: 'm-a', autocomplete: 'off' })); openModal('tren', h('input', { name: 'b', id: 'm-b', autocomplete: 'off' })); true`);
    const key = async (k, code) => { for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: code }); };
    for (let i = 0; i < 4; i++) {
      await key('Tab', 9);
      assert.equal(await page.js(`document.activeElement.closest('.modal')?.querySelector('.modal-head b').textContent`), 'tren');
    }
    const at = new Set();
    for (let i = 0; i < 4; i++) { await key('Tab', 9); at.add(await page.js('document.activeElement.tagName')); }
    assert.equal(at.size, 2, 'Tab đi qua cả nút và ô nhập');
    await key('Escape', 27);
    assert.equal(await page.count('.modal'), 1);
  });
  await check('khách: tin bị máy chủ từ chối được trả lại ô nhập', async () => {
    await widget.goto(`${BASE}/w/${channelKey}`);
    await widget.see('.b.me');
    await widget.js(`window.__f = window.fetch; window.fetch = (u, o) => String(u).endsWith('/send') ? Promise.resolve(new Response('{}', { status: 400 })) : window.__f(u, o)`);
    await widget.type('#ta', 'tin bị từ chối');
    await widget.click('#form button[type=submit]');
    await until(() => widget.js(`document.getElementById('ta').value === 'tin bị từ chối'`), 'chữ quay lại ô nhập', 4000);
    assert.equal(await widget.js(`[...document.querySelectorAll('.b.me')].filter((b) => b.textContent === 'tin bị từ chối').length`), 0);
  });
  await check('khách: tin đã tới nhưng mất phản hồi không hiện hai lần khi mở lại', async () => {
    await widget.goto(`${BASE}/w/${channelKey}`);
    await widget.see('.b.me');
    await widget.js(`window.__f = window.fetch; window.fetch = async (u, o) => { const r = await window.__f(u, o); if (String(u).endsWith('/send')) throw new TypeError('lost'); return r; }`);
    await widget.type('#ta', 'tin mất phản hồi');
    await widget.click('#form button[type=submit]');
    await widget.see('.b.waiting');
    await widget.goto(`${BASE}/w/${channelKey}`);
    await widget.see('.b.me');
    await sleep(1500);
    assert.equal(await widget.js(`[...document.querySelectorAll('.b.me')].filter((b) => b.textContent === 'tin mất phản hồi').length`), 1);
  });

  await page.cdp('Network.setBlockedURLs', { urls: ['*/api/channels*'] });
  await page.goto(BASE + '/');
  await page.see('#root > .empty');
  await page.cdp('Network.setBlockedURLs', { urls: [] });
  await page.see('#convs .conv', 15000);
  ok('tải lỗi lúc khởi động thì tự thử lại, không màn trắng');

  assert.deepEqual(pages.flatMap((p) => p.errors), []);
  ok('không có lỗi JavaScript trên trang');
  console.log(failed ? `\n${passed} đạt, ${failed} KHÔNG đạt.` : `\nTất cả ${passed} kiểm tra giao diện đạt.`);
} catch (e) {
  console.error('\nTHẤT BẠI:', e.message);
  for (const p of pages) for (const err of p.errors) console.error('  lỗi trang:', err);
  if (process.env.UI_SHOT && pages[0]) {
    fs.writeFileSync(process.env.UI_SHOT, Buffer.from((await pages[0].cdp('Page.captureScreenshot')).data, 'base64'));
    console.error('  trang:', await pages[0].js('location.pathname + " | " + document.querySelector("#root").innerHTML.slice(0, 700)'));
  }
  process.exitCode = 1;
} finally {
  browser.kill();
  server.kill();
  await sleep(800);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* the browser may still hold a file */ }
  process.exit(process.exitCode || 0);
}
