// RATCHET: lazy images (loading=lazy) must have explicit width and height to avoid layout shift (CLS). Threshold = 0.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAX_VIOLATIONS = 0;
const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const violations = [];
const lineOf = (t, i) => t.slice(0, i).split('\n').length;
for (const file of fs.readdirSync(pub)) {
  if (!/\.(js|html)$/.test(file) || file === 'icon-set.js') continue;
  const text = fs.readFileSync(path.join(pub, file), 'utf8');
  // the h('img', {...loading: 'lazy'...}) form and the img.loading = 'lazy' form
  for (const m of text.matchAll(/h\('img',\s*\{[^}]*loading:\s*'lazy'[^}]*\}|<img[^>]*loading="lazy"[^>]*>/g))
    if (!/width/.test(m[0]) || !/height/.test(m[0])) violations.push(`${file}:${lineOf(text, m.index)}  ${m[0].slice(0, 70)}`);
  for (const m of text.matchAll(/(\w+)\.loading\s*=\s*'lazy'/g)) {
    const v = m[1], near = text.slice(Math.max(0, m.index - 400), m.index + 400);
    if (!new RegExp(`${v}\\.width\\s*=`).test(near) || !new RegExp(`${v}\\.height\\s*=`).test(near)) violations.push(`${file}:${lineOf(text, m.index)}  ${m[0]}`);
  }
}
if (violations.length > MAX_VIOLATIONS) {
  console.error(`Ratchet "ảnh lazy phải có width/height": ${violations.length} vi phạm (tối đa ${MAX_VIOLATIONS}):`);
  for (const v of violations) console.error('  ✗', v);
  process.exit(1);
}
console.log(`Ratchet "ảnh lazy phải có width/height": đạt (0/${MAX_VIOLATIONS} vi phạm)`);
