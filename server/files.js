import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, now, UPLOAD_DIR } from './db.js';

export const MAX_BYTES = 10 * 1024 * 1024;

// The server decides the file type from the extension + checks the file signature; the client's Content-Type is not trusted.
const TYPES = {
  png: { mime: 'image/png', image: true, magic: (b) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) },
  jpg: { mime: 'image/jpeg', image: true, magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  gif: { mime: 'image/gif', image: true, magic: (b) => b.subarray(0, 4).toString('latin1') === 'GIF8' },
  webp: { mime: 'image/webp', image: true, magic: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  webm: { mime: 'audio/webm', audio: true, magic: (b) => b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) },
  ogg: { mime: 'audio/ogg', audio: true, magic: (b) => b.subarray(0, 4).toString('latin1') === 'OggS' },
  m4a: { mime: 'audio/mp4', audio: true, magic: (b) => b.subarray(4, 8).toString('latin1') === 'ftyp' },
  pdf: { mime: 'application/pdf', magic: (b) => b.subarray(0, 4).toString('latin1') === '%PDF' },
  txt: { mime: 'text/plain; charset=utf-8', magic: () => true },
  csv: { mime: 'text/csv; charset=utf-8', magic: () => true },
  doc: { mime: 'application/msword', magic: (b) => b[0] === 0xd0 && b[1] === 0xcf },
  xls: { mime: 'application/vnd.ms-excel', magic: (b) => b[0] === 0xd0 && b[1] === 0xcf },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', magic: (b) => b[0] === 0x50 && b[1] === 0x4b },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', magic: (b) => b[0] === 0x50 && b[1] === 0x4b },
};
const EXT_ALIAS = { jpeg: 'jpg' };
const MIME_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'application/pdf': 'pdf' };

export function cleanName(name) {
  const n = String(name || 'tep').replace(/[\\/\0\r\n]+/g, '_').replace(/^\.+/, '').trim().slice(0, 100);
  return n || 'tep';
}

function extOf(name) {
  const e = path.extname(name).slice(1).toLowerCase();
  return EXT_ALIAS[e] || e;
}

export function describe(row) {
  return {
    id: row.id, name: row.name, size: row.size,
    image: row.mime.startsWith('image/'), audio: row.mime.startsWith('audio/'), url: `/files/${row.id}`,
  };
}

/** Save a file; returns its description or throws an error with a Vietnamese message. */
export function saveFile(buffer, rawName, owner, { imageOnly = false, allowAudio = false, maxBytes = MAX_BYTES } = {}) {
  if (!buffer?.length) throw new Error('Tệp trống');
  if (buffer.length > maxBytes) throw new Error(`Tệp quá lớn (tối đa ${Math.round(maxBytes / 1048576)} MB)`);
  const name = cleanName(rawName);
  const type = TYPES[extOf(name)];
  if (!type || (imageOnly && !type.image && !(allowAudio && type.audio))) throw new Error(imageOnly ? 'Chỉ gửi được hình ảnh (PNG, JPG, GIF, WebP)' : 'Định dạng tệp không được hỗ trợ');
  if (!type.magic(buffer)) throw new Error('Nội dung tệp không khớp với định dạng');
  const id = crypto.randomBytes(18).toString('base64url');
  fs.writeFileSync(path.join(UPLOAD_DIR, id), buffer, { mode: 0o600 });
  db.prepare('INSERT INTO files (id, name, mime, size, owner, created_at) VALUES (?,?,?,?,?,?)')
    .run(id, name, type.mime, buffer.length, owner, now());
  return describe({ id, name, mime: type.mime, size: buffer.length });
}

export function getFile(id) {
  if (!/^[A-Za-z0-9_-]{20,30}$/.test(id)) return null;
  const row = db.prepare('SELECT * FROM files WHERE id = ?').get(id);
  return row ? { ...row, path: path.join(UPLOAD_DIR, id) } : null;
}

/** Check the attachments the client wants to send: they must exist and have been uploaded by the sender. */
export function resolveAttachments(ids, owner) {
  const out = [];
  for (const id of (Array.isArray(ids) ? ids : []).slice(0, 5)) {
    const row = getFile(String(id));
    if (row && row.owner === owner) out.push(describe(row));
  }
  return out;
}

/* ---------- Download images/files from external channels (Facebook, Zalo) and store locally ---------- */

// Only download from Facebook/Zalo's own CDN domains so it cannot be abused to reach internal addresses (SSRF).
const REMOTE_HOSTS = [/(^|\.)fbcdn\.net$/, /(^|\.)fbsbx\.com$/, /(^|\.)facebook\.com$/, /(^|\.)zdn\.vn$/, /(^|\.)zadn\.vn$/, /(^|\.)zalo\.me$/, /(^|\.)zaloapp\.com$/, /(^|\.)telegram\.org$/];

export async function ingestRemote(url, owner) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !REMOTE_HOSTS.some((re) => re.test(u.hostname))) return null;
    const res = await fetch(u, { redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    const len = Number(res.headers.get('content-length') || 0);
    if (len > MAX_BYTES) return null;
    const chunks = [];
    let total = 0;
    for await (const chunk of res.body) {
      total += chunk.length;
      if (total > MAX_BYTES) return null;
      chunks.push(chunk);
    }
    const buf = Buffer.concat(chunks);
    const ctype = (res.headers.get('content-type') || '').split(';')[0].trim();
    let name = decodeURIComponent(path.basename(u.pathname)) || 'tep';
    if (!TYPES[extOf(name)]) name += '.' + (MIME_EXT[ctype] || 'jpg');
    return saveFile(buf, name, owner);
  } catch {
    return null;
  }
}
