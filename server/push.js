import fs from 'node:fs';
import path from 'node:path';
import webpush from 'web-push';
import { db, DATA_DIR } from './db.js';

const file = path.join(DATA_DIR, 'vapid.json');
let keys;
if (fs.existsSync(file)) {
  keys = JSON.parse(fs.readFileSync(file, 'utf8'));
} else {
  keys = webpush.generateVAPIDKeys();
  fs.writeFileSync(file, JSON.stringify(keys), { mode: 0o600 });
}
webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@localhost.invalid', keys.publicKey, keys.privateKey);

export const vapidPublicKey = keys.publicKey;

export function saveSubscription(userId, sub) {
  db.prepare(`INSERT INTO push_subs (endpoint, user_id, sub) VALUES (?,?,?)
    ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, sub = excluded.sub`)
    .run(sub.endpoint, userId, JSON.stringify(sub));
}

export function removeSubscription(endpoint) {
  db.prepare('DELETE FROM push_subs WHERE endpoint = ?').run(endpoint);
}

export async function pushToUsers(userIds, payload) {
  if (!userIds.length) return;
  const marks = userIds.map(() => '?').join(',');
  const rows = db.prepare(`SELECT endpoint, sub FROM push_subs WHERE user_id IN (${marks})`).all(...userIds);
  const body = JSON.stringify(payload);
  await Promise.all(rows.map(async (r) => {
    try {
      await webpush.sendNotification(JSON.parse(r.sub), body, { TTL: 3600 });
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) removeSubscription(r.endpoint);
    }
  }));
}
