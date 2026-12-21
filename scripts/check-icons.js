// RATCHET: icon chỉ được đến từ MỘT bộ có nguồn rõ ràng (Lucide, ISC) qua public/icon-set.js.
// Quy tắc (ngưỡng vi phạm = 0):
//  1. Không có hình vẽ SVG thủ công (<path>, <circle>, <rect>, <polygon>, <line>, <polyline>, <ellipse>) trong
//     app.js / widget.js / *.html. Chỉ icon-set.js (tệp sinh tự động) mới chứa nét vẽ.
//  2. Mọi tên icon được gọi (icon('x'), svg('x'), btn(.., 'x'), data-icon="x") phải có trong bộ.
//  3. Mỗi icon trong icon-set.js phải GIỐNG HỆT tệp gốc của lucide-static trong node_modules (không ai sửa tay).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const MAX_VIOLATIONS = 0;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const problems = [];

// Nạp bộ icon
const setSrc = fs.readFileSync(path.join(pub, 'icon-set.js'), 'utf8');
if (!/^\/\* TỆP SINH TỰ ĐỘNG bởi scripts\/build-icons\.js từ lucide-static/.test(setSrc)) {
  problems.push('icon-set.js: thiếu dòng chú thích "TỆP SINH TỰ ĐỘNG" (chạy npm run icons)');
}
const sandbox = { window: {} };
vm.runInNewContext(setSrc, sandbox);
const ICONS = sandbox.window.ICONS || {};

// Quy tắc 3: so với nguồn Lucide
const normalize = (svg) => svg.match(/<svg[^>]*>([\s\S]*?)<\/svg>/)[1].replace(/\s+/g, ' ').replace(/> </g, '><').trim();
for (const [name, body] of Object.entries(ICONS)) {
  const file = path.join(root, 'node_modules', 'lucide-static', 'icons', `${name}.svg`);
  if (!fs.existsSync(file)) { problems.push(`icon-set.js: "${name}" không có trong lucide-static (icon tự bịa?)`); continue; }
  if (normalize(fs.readFileSync(file, 'utf8')) !== body) problems.push(`icon-set.js: "${name}" khác bản gốc Lucide (đã bị sửa tay)`);
}

const lineOf = (text, idx) => text.slice(0, idx).split('\n').length;
for (const file of fs.readdirSync(pub)) {
  const full = path.join(pub, file);
  if (!fs.statSync(full).isFile() || file === 'icon-set.js' || file === 'sw.js') continue;
  const isJs = file.endsWith('.js'), isHtml = file.endsWith('.html');
  if (!isJs && !isHtml) continue;
  const text = fs.readFileSync(full, 'utf8');

  // Quy tắc 1
  for (const m of text.matchAll(/<(path|circle|rect|polygon|polyline|line|ellipse)\b/g)) {
    problems.push(`${file}:${lineOf(text, m.index)}  hình vẽ SVG thủ công <${m[1]}> (hãy dùng icon Lucide)`);
  }
  if (isHtml) {
    for (const m of text.matchAll(/<svg\b/g)) problems.push(`${file}:${lineOf(text, m.index)}  <svg> viết tay trong HTML (dùng data-icon="tên-lucide")`);
  }

  // Quy tắc 2
  const used = [];
  for (const m of text.matchAll(/\b(?:icon|svg)\(\s*'([a-z0-9-]+)'/g)) used.push([m[1], m.index]);
  for (const m of text.matchAll(/\bbtn\(\s*'[a-z]+'\s*,\s*'([a-z0-9-]+)'/g)) used.push([m[1], m.index]);
  for (const m of text.matchAll(/data-icon="([a-z0-9-]+)"/g)) used.push([m[1], m.index]);
  for (const [name, idx] of used) {
    if (!ICONS[name]) problems.push(`${file}:${lineOf(text, idx)}  icon "${name}" không có trong bộ Lucide đã sinh (thêm vào USED rồi chạy npm run icons)`);
  }
}

if (problems.length > MAX_VIOLATIONS) {
  console.error(`Ratchet "icon chỉ từ bộ Lucide": ${problems.length} vi phạm (tối đa ${MAX_VIOLATIONS}):`);
  for (const p of problems) console.error('  ✗', p);
  process.exit(1);
}
console.log(`Ratchet "icon chỉ từ bộ Lucide": đạt (${Object.keys(ICONS).length} icon, ${problems.length}/${MAX_VIOLATIONS} vi phạm)`);
