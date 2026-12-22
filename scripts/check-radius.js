// RATCHET: bo góc toàn app theo MỘT thang (public/tokens.css). Cấm viết số px trực tiếp cho border-radius.
// Cho phép: var(--r-xs|s|m|full), 0, 50% (hình tròn), inherit. Ngưỡng = 0.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAX_VIOLATIONS = 0;
const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const violations = [];
const lineOf = (t, i) => t.slice(0, i).split('\n').length;

for (const file of fs.readdirSync(pub)) {
  const full = path.join(pub, file);
  if (!fs.statSync(full).isFile() || file === 'tokens.css' || !/\.(css|html|js)$/.test(file) || file === 'icon-set.js' || file === 'sw.js') continue;
  const text = fs.readFileSync(full, 'utf8');
  for (const m of text.matchAll(/border(?:-[a-z]+)*-radius\s*:\s*([^;}"'`]+)/g)) {
    const bad = m[1].trim().split(/\s+/).filter((t) => !(/^var\(--r-(xs|s|m|full)\)$/.test(t) || t === '0' || t === '50%' || t === 'inherit'));
    if (bad.length) violations.push(`${file}:${lineOf(text, m.index)}  ${m[0].trim().slice(0, 70)}`);
  }
}

// Bo góc LỒNG NHAU: khối nằm trong thẻ/hộp thoại (đã bo --r-m) phải bo nhỏ hơn (--r-s), nếu không hai lớp bo bằng nhau trông lệch
// (quy tắc đồng tâm: bo trong = bo ngoài - khoảng đệm). Chỉ các "bề mặt cấp trên" dưới đây mới được dùng --r-m.
// Thêm bề mặt mới dùng --r-m = thêm vào danh sách này một cách có chủ ý (nó KHÔNG được nằm trong thẻ khác).
const TOP_LEVEL_SURFACES = new Set(['.brand-row img', '.login-logo img', '.card', '.bubble', '.mode button', '.compose-row textarea', '.nochat img', '.conn', '.tile',
  '.profile', '.slist', '.logout', '.att-img', '.composer.note-on .compose-row', '.dd-menu.sheet', '.dd-menu', '.modal-box', '.dmsg .bubble', '.bcard', '.pinpanel',
  '.linkcard', '.demo-msg']);
const appCss = fs.readFileSync(path.join(pub, 'app.css'), 'utf8');
for (const m of appCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  if (!/border-radius\s*:\s*var\(--r-m\)/.test(m[2])) continue;
  for (const sel of m[1].split(',').map((x) => x.trim().replace(/\s+/g, ' '))) {
    if (!TOP_LEVEL_SURFACES.has(sel)) violations.push(`app.css:${lineOf(appCss, m.index)}  "${sel}" dùng --r-m nhưng không phải bề mặt cấp trên: nếu nằm trong thẻ/hộp thoại hãy dùng --r-s`);
  }
}
if (violations.length > MAX_VIOLATIONS) {
  console.error(`Ratchet "bo góc theo thang --r-*": ${violations.length} vi phạm (tối đa ${MAX_VIOLATIONS}):`);
  for (const v of violations) console.error('  ✗', v);
  process.exit(1);
}
console.log(`Ratchet "bo góc theo thang --r-*": đạt (${violations.length}/${MAX_VIOLATIONS} vi phạm)`);
