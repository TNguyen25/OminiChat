// Gzip without extra dependencies: text/JSON responses and the static text files of the PWA.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const MIN_BYTES = 1024;
const TEXTUAL = /json|text\/|javascript|svg|manifest/;
const STATIC_EXT = /\.(js|css|html|svg|webmanifest)$/;
const wantsGzip = (req) => /\bgzip\b/.test(req.headers['accept-encoding'] || '');

/** API responses: compress string bodies sent through res.send (res.json goes through it too). */
export function gzipResponses(req, res, next) {
  if (!wantsGzip(req)) return next();
  const send = res.send;
  res.send = function (body) {
    if (typeof body === 'string' && body.length >= MIN_BYTES && TEXTUAL.test(String(res.get('Content-Type') || '')) && !res.headersSent) {
      res.set('Content-Encoding', 'gzip');
      res.vary('Accept-Encoding');
      return send.call(this, zlib.gzipSync(body));
    }
    return send.call(this, body);
  };
  next();
}

/** Static files under `root`: compressed once and cached until the file changes. */
export function gzipStatic(root, setHeaders) {
  const cache = new Map(); // file -> { mtimeMs, body }
  return (req, res, next) => {
    if (req.method !== 'GET' || req.headers.range || !wantsGzip(req)) return next();
    const rel = req.path === '/' ? '/index.html' : req.path;
    if (!STATIC_EXT.test(rel)) return next();
    const file = path.join(root, path.normalize(rel));
    if (!file.startsWith(root + path.sep)) return next();
    let stat;
    try { stat = fs.statSync(file); } catch { return next(); }
    let hit = cache.get(file);
    if (!hit || hit.mtimeMs !== stat.mtimeMs) {
      hit = { mtimeMs: stat.mtimeMs, body: zlib.gzipSync(fs.readFileSync(file)) };
      cache.set(file, hit);
    }
    res.type(path.extname(file));
    res.set('Content-Encoding', 'gzip');
    res.vary('Accept-Encoding');
    setHeaders(res, file);
    res.send(hit.body); // express adds the ETag and answers 304
  };
}
