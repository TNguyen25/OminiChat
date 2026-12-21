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
if (violations.length > MAX_VIOLATIONS) {
  console.error(`Ratchet "bo góc theo thang --r-*": ${violations.length} vi phạm (tối đa ${MAX_VIOLATIONS}):`);
  for (const v of violations) console.error('  ✗', v);
  process.exit(1);
}
console.log(`Ratchet "bo góc theo thang --r-*": đạt (${violations.length}/${MAX_VIOLATIONS} vi phạm)`);
