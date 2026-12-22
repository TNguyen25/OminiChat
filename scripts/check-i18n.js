// RATCHET: complete multi-language support. Threshold = 0.
//  1. Vietnamese strings in public/*.js must go through tr('...') (except lines with an "i18n-ok" comment).
//  2. Every tr('...') key must have a translation in public/i18n-en.js.
//  3. Every Vietnamese error message returned by the server (error: '...') needs a translation too, because the app translates it in the browser.
//  Use --list to print the missing keys (JSON) when writing the dictionary.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { scan, hasVi } from './i18n-lib.js';

export const MAX_VIOLATIONS = 0;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['icon-set.js', 'i18n-en.js', 'i18n.js', 'sw.js']);
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'public/i18n-en.js'), 'utf8'), sandbox);
const EN = sandbox.window.EN || {};

const problems = [], missing = new Set(), used = new Set();
const lineOf = (text, line) => text.split('\n')[line - 1] || '';
const staticText = (l) => (l.kind === 't' ? l.parts.filter((p) => typeof p === 'string').join('') : l.raw);
const keyOf = (l) => (l.kind === 'q' ? new Function(`return ${l.quote}${l.raw}${l.quote}`)() : new Function('return `' + staticText(l) + '`')());

for (const file of fs.readdirSync(path.join(root, 'public')).filter((f) => f.endsWith('.js') && !SKIP.has(f))) {
  const text = fs.readFileSync(path.join(root, 'public', file), 'utf8');
  for (const l of scan(text)) {
    // Vietnamese words without diacritics ("Ghim", "Xong") must also go through tr(): detected from a list of common words.
    const plain = /(^|\s)(ghim|xong|xem|chia|quay|thoai|khach|luu|xoa|huy)(\s|$)/i.test(staticText(l));
    if (l.kind === 'r' || !(hasVi(staticText(l)) || plain)) continue;
    const ctx = l.ctx ?? text;
    const wrapped = /tr\($/.test(ctx.slice(Math.max(0, l.start - 3), l.start));
    if (!wrapped) {
      if (!/i18n-ok/.test(lineOf(text, l.line))) problems.push(`${file}:${l.line}  chuỗi tiếng Việt chưa qua tr(): ${staticText(l).slice(0, 50)}`);
      continue;
    }
    const key = keyOf(l);
    used.add(key);
    if (!(key in EN)) { missing.add(key); problems.push(`${file}:${l.line}  thiếu bản dịch: ${key.slice(0, 50)}`); }
  }
}

// Server errors
for (const file of fs.readdirSync(path.join(root, 'server')).filter((f) => f.endsWith('.js'))) {
  const text = fs.readFileSync(path.join(root, 'server', file), 'utf8');
  for (const m of text.matchAll(/(?:error:|new Error\()\s*(['"])((?:\\.|(?!\1).)*)\1/g)) {
    if (!hasVi(m[2]) || file === 'linkpreview.js') continue;
    const key = new Function(`return ${m[1]}${m[2]}${m[1]}`)();
    used.add(key);
    if (!(key in EN)) { missing.add(key); problems.push(`server/${file}  thiếu bản dịch lỗi: ${key.slice(0, 50)}`); }
  }
}

if (process.argv.includes('--list')) { console.log(JSON.stringify([...missing], null, 1)); process.exit(0); }
if (problems.length > MAX_VIOLATIONS) {
  console.error(`Ratchet "đa ngôn ngữ": ${problems.length} vi phạm (tối đa ${MAX_VIOLATIONS}):`);
  for (const v of problems.filter((p) => !p.includes("thiếu bản dịch")).concat(problems.filter((p) => p.includes("thiếu bản dịch"))).slice(0, Number(process.env.SHOW || 40))) console.error('  ✗', v);
  if (problems.length > 40) console.error(`  … và ${problems.length - 40} mục nữa`);
  process.exit(1);
}
const stale = Object.keys(EN).filter((k) => !used.has(k));
console.log(`Ratchet "đa ngôn ngữ": đạt (${used.size} khóa, ${Object.keys(EN).length} bản dịch${stale.length ? `, ${stale.length} bản dịch dư` : ''})`);
