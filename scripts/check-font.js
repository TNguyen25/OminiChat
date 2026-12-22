// RATCHET: cỡ chữ toàn app theo MỘT thang (public/tokens.css). Cấm viết số px trực tiếp cho font-size / font.
// Cho phép: var(--fs-*), inherit. Ngưỡng = 0.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const violations = [];
for (const file of fs.readdirSync(pub)) {
  const full = path.join(pub, file);
  if (!fs.statSync(full).isFile() || file === 'tokens.css' || !/\.(css|html|js)$/.test(file) || file === 'icon-set.js' || file === 'sw.js') continue;
  fs.readFileSync(full, 'utf8').split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/(?<![-\w])(font-size|font)\s*:\s*([^;}"'`]+)/g)) {
      const value = m[2].replace('!important', '').trim();
      const bad = m[1] === 'font-size' ? !/^(var\(--fs-[a-z0-9]+\)|inherit|0)$/.test(value) : /\d(px|pt|rem)\b/.test(value);
      if (bad) violations.push(`${file}:${i + 1}  ${m[0].trim().slice(0, 70)}`);
    }
  });
}
if (violations.length) {
  console.error(`Ratchet "cỡ chữ theo thang --fs-*": ${violations.length} vi phạm (tối đa 0):`);
  for (const v of violations) console.error('  ✗', v);
  process.exit(1);
}
console.log('Ratchet "cỡ chữ theo thang --fs-*": đạt (0/0 vi phạm)');
