import dns from 'node:dns/promises';
import net from 'node:net';

/* Xem trước liên kết (tiêu đề, mô tả, ảnh) khi nhân viên dán link.
   Phòng SSRF: chỉ http(s), cổng 80/443, phân giải DNS rồi từ chối mọi địa chỉ nội bộ/loopback/link-local,
   tự đi theo chuyển hướng (tối đa 3) và kiểm tra lại từng chặng, giới hạn thời gian + dung lượng. */

const MAX_HTML = 400 * 1024, MAX_IMG = 200 * 1024, TIMEOUT = 5000;
const cache = new Map(); // url → { at, data }

function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return privateIp(v.slice(7));
  return v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb') || v.startsWith('ff');
}

async function assertPublic(u) {
  if (!/^https?:$/.test(u.protocol)) throw new Error('giao thức');
  if (u.port && !['80', '443'].includes(u.port)) throw new Error('cổng');
  if (u.username || u.password) throw new Error('thông tin đăng nhập trong link');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => privateIp(a.address))) throw new Error('địa chỉ nội bộ');
}

async function safeFetch(url, accept, maxBytes) {
  let u = new URL(url);
  for (let hop = 0; hop < 4; hop++) {
    await assertPublic(u);
    const res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OminiChatLinkPreview/1.0)', Accept: accept, 'Accept-Language': 'vi,en;q=0.8' } });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { u = new URL(res.headers.get('location'), u); continue; }
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const type = (res.headers.get('content-type') || '').toLowerCase();
    const chunks = []; let size = 0;
    for await (const c of res.body) { size += c.length; chunks.push(c); if (size >= maxBytes) break; }
    return { type, buf: Buffer.concat(chunks).subarray(0, maxBytes), url: u.href };
  }
  throw new Error('quá nhiều chuyển hướng');
}

const decode = (s) => String(s || '').replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (m, e) => {
  const t = e.toLowerCase();
  if (t === 'amp') return '&'; if (t === 'lt') return '<'; if (t === 'gt') return '>'; if (t === 'quot') return '"'; if (t === 'apos') return "'"; if (t === 'nbsp') return ' ';
  const n = t[1] === 'x' ? parseInt(t.slice(2), 16) : parseInt(t.slice(1), 10);
  return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
}).replace(/\s+/g, ' ').trim();

function meta(html, ...names) {
  for (const n of names) {
    for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
      const tag = m[0];
      const key = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
      if (key !== n) continue;
      const v = /content\s*=\s*"([^"]*)"|content\s*=\s*'([^']*)'/i.exec(tag);
      if (v) return decode(v[1] ?? v[2]);
    }
  }
  return '';
}

export async function linkPreview(rawUrl) {
  const hit = cache.get(rawUrl);
  if (hit && Date.now() - hit.at < 3600e3) return hit.data;
  const page = await safeFetch(rawUrl, 'text/html,application/xhtml+xml', MAX_HTML);
  if (!page.type.includes('html')) throw new Error('không phải trang web');
  const html = page.buf.toString('utf8');
  const title = meta(html, 'og:title', 'twitter:title') || decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]);
  const description = meta(html, 'og:description', 'twitter:description', 'description');
  const site = meta(html, 'og:site_name') || new URL(page.url).hostname.replace(/^www\./, '');
  let image = '';
  const imgUrl = meta(html, 'og:image', 'twitter:image');
  if (imgUrl) {
    try {
      const img = await safeFetch(new URL(imgUrl, page.url).href, 'image/*', MAX_IMG);
      const t = img.type.split(';')[0];
      if (/^image\/(png|jpeg|webp|gif)$/.test(t) && img.buf.length < MAX_IMG) image = `data:${t};base64,${img.buf.toString('base64')}`;
    } catch { /* không có ảnh thì thôi */ }
  }
  const data = { url: page.url, domain: new URL(page.url).hostname.replace(/^www\./, ''), site: site.slice(0, 80), title: title.slice(0, 160), description: description.slice(0, 300), image };
  if (!data.title && !data.description) throw new Error('không có thông tin');
  cache.set(rawUrl, { at: Date.now(), data });
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  return data;
}
