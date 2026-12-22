// Bộ quét chuỗi tiếng Việt trong mã JS (bỏ qua chú thích, regex). Dùng cho scripts/i18n-wrap.js và scripts/check-i18n.js.
export const VI = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ]/;

/** Trả về các literal chuỗi/template: { start, end, kind: 'q'|'t', raw, parts? , line, inCall } */
export function scan(src) {
  const out = [];
  let i = 0, line = 1, prev = '';
  const regexOk = () => prev === '' || /[(,=:[!&|?{};+\-*%<>~^]/.test(prev) || /(return|typeof|case|in|of)$/.test(prevWord);
  let prevWord = '';
  const lines = (s) => { for (const c of s) if (c === '\n') line++; };
  function readTemplate(start) {
    // trả về { end, parts: [text|{expr}] }
    let j = start + 1, text = '', parts = [];
    while (j < src.length) {
      const c = src[j];
      if (c === '\\') { text += src.slice(j, j + 2); j += 2; continue; }
      if (c === '`') { parts.push(text); return { end: j + 1, parts }; }
      if (c === '$' && src[j + 1] === '{') {
        parts.push(text); text = '';
        let depth = 1, k = j + 2;
        while (k < src.length && depth) {
          const d = src[k];
          if (d === '{') depth++;
          else if (d === '}') depth--;
          else if (d === '`') { k = readTemplate(k).end; continue; }
          else if (d === '"' || d === "'") { k++; while (src[k] !== d) { if (src[k] === '\\') k++; k++; } }
          k++;
        }
        parts.push({ expr: src.slice(j + 2, k - 1) });
        j = k; continue;
      }
      text += c; j++;
    }
    throw new Error('template không đóng');
  }
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); lines(src.slice(i, e)); i = e + 2; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (src[j] !== c) { if (src[j] === '\\') j++; j++; }
      out.push({ start: i, end: j + 1, kind: 'q', raw: src.slice(i + 1, j), line, quote: c });
      i = j + 1; prev = 'x'; prevWord = ''; continue;
    }
    if (c === '`') {
      const { end, parts } = readTemplate(i);
      const lit = { start: i, end, kind: 't', parts, line, raw: src.slice(i + 1, end - 1) };
      out.push(lit);
      // các biểu thức lồng nhau cũng có thể chứa chuỗi
      for (const p of parts) if (typeof p !== 'string') for (const inner of scan(p.expr)) out.push({ ...inner, nested: true, ctx: inner.ctx ?? p.expr, line: line + inner.line - 1 });
      lines(src.slice(i, end)); i = end; prev = 'x'; prevWord = ''; continue;
    }
    if (c === '/') {
      if (regexOk()) { // regex literal
        let j = i + 1, cls = false;
        while (j < src.length && (src[j] !== '/' || cls)) { if (src[j] === '\\') j++; else if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false; j++; }
        out.push({ start: i, end: j + 1, kind: 'r', raw: src.slice(i, j + 1), line });
        i = j + 1; while (/[a-z]/.test(src[i] || '')) i++; prev = 'x'; prevWord = ''; continue;
      }
      prev = '/'; i++; continue;
    }
    if (/[A-Za-z_$0-9]/.test(c)) { let j = i; while (/[A-Za-z_$0-9]/.test(src[j] || '')) j++; prevWord = src.slice(i, j); prev = 'x'; i = j; continue; }
    prev = c; prevWord = ''; i++;
  }
  return out;
}

export const hasVi = (s) => VI.test(s);
