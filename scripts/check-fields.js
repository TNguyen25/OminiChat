// RATCHET: every field (input/select/textarea) must have an id or name.
// Chrome DevTools reports "A form field element should have an id or name attribute" and the browser
// cannot autofill forms correctly without it. Allowed threshold = 0; it may only go down, never up.
//
// Scans: (1) tags in .html files  (2) h('input'|'select'|'textarea', {...}) calls in public/*.js
// (3) document.createElement('input'|...) (must assign .name/.id right after, otherwise it is reported).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAX_VIOLATIONS = 0;

const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const FIELD = '(?:input|select|textarea)';
const violations = [];
const acViolations = [];
const nativeSelect = [];
const NO_AC_TYPES = /type\s*[:=]\s*['"](checkbox|radio|file|hidden|submit|button|range|color)['"]/;
const lineOf = (text, idx) => text.slice(0, idx).split('\n').length;

/** Return only the "top level" of an object literal (nested content and strings removed) to find the id/name keys precisely. */
function topLevel(text, start) {
  let depth = 0, out = '', i = start, quote = null;
  for (; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (quote === '`' && ch === '$' && text[i + 1] === '{') { // ${...} inside a template string
        let d = 1; i += 2;
        while (i < text.length && d) { if (text[i] === '{') d++; else if (text[i] === '}') d--; i++; }
        i--; continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; if (depth === 1) out += ' '; continue; }
    if ('{[('.includes(ch)) { depth++; if (depth > 1) { out += ' '; continue; } }
    else if ('}])'.includes(ch)) { depth--; if (depth === 0) break; if (depth >= 1) { out += ' '; continue; } }
    if (depth === 1) out += ch;
  }
  return out;
}

const hasIdOrName = (flat) => /(^|[\s,{])(id|name)\s*:/.test(flat);

for (const file of fs.readdirSync(pub)) {
  const full = path.join(pub, file);
  if (!fs.statSync(full).isFile() || !/\.(html|js)$/.test(file)) continue;
  const text = fs.readFileSync(full, 'utf8');

  if (file !== 'sw.js') {
    for (const m of text.matchAll(/<select\b|h\(\s*'select'|createElement\(\s*'select'/g)) nativeSelect.push(`${file}:${lineOf(text, m.index)}  ${m[0]}`);
  }

  if (file.endsWith('.html')) {
    for (const m of text.matchAll(new RegExp(`<${FIELD}\\b[^>]*>`, 'gi'))) {
      if (!/\s(id|name)\s*=/.test(m[0])) violations.push(`${file}:${lineOf(text, m.index)}  ${m[0].slice(0, 70)}`);
      if (!NO_AC_TYPES.test(m[0]) && !/\sautocomplete\s*=/.test(m[0])) acViolations.push(`${file}:${lineOf(text, m.index)}  ${m[0].slice(0, 70)}`);
    }
  }

  if (file.endsWith('.js') && file !== 'sw.js') {
    for (const m of text.matchAll(new RegExp(`\\bh\\(\\s*'${FIELD}'\\s*([,)])`, 'g'))) {
      const at = m.index + m[0].length - 1;
      let bad = true;
      if (m[1] === ',') {
        const brace = text.indexOf('{', at);
        const between = text.slice(at + 1, brace).trim();
        if (between === '') {
          bad = !hasIdOrName(topLevel(text, brace));
          const raw = text.slice(brace, brace + 400);
          if (!NO_AC_TYPES.test(raw.slice(0, raw.indexOf('}') + 1)) && !/(^|[\s,{])autocomplete\s*:/.test(topLevel(text, brace))) acViolations.push(`${file}:${lineOf(text, m.index)}  ${text.slice(m.index, m.index + 70).split('\n')[0]}`);
        }
      }
      if (bad) violations.push(`${file}:${lineOf(text, m.index)}  ${text.slice(m.index, m.index + 70).split('\n')[0]}`);
    }
    for (const m of text.matchAll(new RegExp(`createElement\\(\\s*'${FIELD}'\\s*\\)`, 'g'))) {
      const after = text.slice(m.index, m.index + 300);
      if (!/\.(id|name)\s*=|setAttribute\(\s*'(id|name)'/.test(after)) violations.push(`${file}:${lineOf(text, m.index)}  ${m[0]}`);
    }
  }
}

if (violations.length > MAX_VIOLATIONS) {
  console.error(`Ratchet "ô nhập phải có id/name": ${violations.length} vi phạm (tối đa ${MAX_VIOLATIONS}):`);
  for (const v of violations) console.error('  ✗', v);
  process.exit(1);
}
if (nativeSelect.length > MAX_VIOLATIONS) {
  console.error(`Ratchet "không dùng <select> gốc, dùng dropdown() của app": ${nativeSelect.length} vi phạm (tối đa ${MAX_VIOLATIONS}):`);
  for (const v of nativeSelect) console.error('  ✗', v);
  process.exit(1);
}
console.log(`Ratchet "không dùng <select> gốc, dùng dropdown() của app": đạt (${nativeSelect.length}/${MAX_VIOLATIONS} vi phạm)`);
if (acViolations.length > MAX_VIOLATIONS) {
  console.error(`Ratchet "ô nhập phải có autocomplete": ${acViolations.length} vi phạm (tối đa ${MAX_VIOLATIONS}):`);
  for (const v of acViolations) console.error('  ✗', v);
  process.exit(1);
}
console.log(`Ratchet "ô nhập phải có autocomplete": đạt (${acViolations.length}/${MAX_VIOLATIONS} vi phạm)`);
console.log(`Ratchet "ô nhập phải có id/name": đạt (${violations.length}/${MAX_VIOLATIONS} vi phạm)`);
