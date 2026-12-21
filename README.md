# OminiChat – a shared inbox as a PWA

[Tiếng Việt](README.vi.md) · **English**

OminiChat gathers messages from several channels (website chat, Facebook Messenger, Zalo OA) into **one app** with a Zalo-style interface, mobile-first, with staff roles and permissions. Install it on a phone like a native app (PWA).

> Status: it runs and has automated tests. **It has not been tried with real Facebook / Zalo OA accounts**, it has not been deployed over HTTPS, and the phone layout has only been checked by reading the code (see [Known limitations](#known-limitations)).

## Quick start

Requires **Node.js ≥ 22.5** (uses `node:sqlite`; developed on Node 24).

```bash
npm install
npm start            # http://127.0.0.1:3000
npm test             # ratchets + end-to-end smoke tests
npm run dev          # restart on server changes
npm run icons        # regenerate the icon set and PWA logo
```

On first run the app creates an `admin` account. A random password is written to `data/admin-credentials.txt`
(**change the password, then delete that file**). You can set it up front with the `ADMIN_PASSWORD` environment variable.

Environment variables: `PORT`, `HOST` (default `127.0.0.1`; use `0.0.0.0` for LAN access),
`BASE_URL` (public URL, used to show webhook links), `TRUST_PROXY=1` (when behind Nginx/Caddy), `DATA_DIR`.

## Putting it on a phone

A PWA **requires HTTPS** (except on localhost). Deploy to a VPS behind Caddy or Nginx with HTTPS, for example with Caddy:

```
chat.example.com {
  encode gzip
  reverse_proxy 127.0.0.1:3000
}
```

Run with `TRUST_PROXY=1 BASE_URL=https://chat.example.com`. Open the link on the phone and choose "Add to Home Screen".
Push notifications: Settings → turn on "New message notifications". iPhone needs iOS 16.4+ and the app must be added to the Home Screen.
The server **does not compress responses itself**; enable compression in the proxy, as in the example above.

## Roles

| Role | Can do |
|---|---|
| Admin | Everything: staff, channels, templates, automation settings, audit log, see and assign every conversation |
| Manager | See every conversation, assign work, write templates, rules and macros, reports |
| Agent | Only sees conversations **assigned to them**, or **unassigned ones on channels they are allowed** |

Customer phone numbers can be hidden per role (Settings → Automation); the server masks them in the API, in search and over WebSocket.

## Connecting channels (Settings → Channels, admin only)

Only official APIs are used, so accounts are not at risk of being blocked.

- **Website chat**: works out of the box. The chat link looks like `/w/<key>`; embed it with an `<iframe>` or send it to customers.
- **Facebook Messenger (Page)**: create a Meta app → add Messenger → Webhook URL = the link shown in the app,
  Verify Token = the value shown in the app; subscribe to `messages`; paste the Page Access Token and App Secret.
  Note the 24-hour reply window (extendable to 7 days with the Human Agent tag, for manual replies by staff only). The app does not yet warn when the window closes.
- **Zalo OA**: create a Zalo OA application → Webhook URL = the link shown in the app (event `user_send_text`);
  paste the OA Access Token, App ID and OA Secret Key. Zalo access tokens expire periodically and must be refreshed.
- WhatsApp, Line, Kakao, Instagram, TikTok: no connector yet. Add one in `server/channels.js`
  (webhook in → `receiveInbound`, message out → `sendOut`).

## Features

**Inbox**
- Conversation list with filters (Needs reply / Unread / Mine …), **pin**, **snooze** (1 hour, 3 hours, tomorrow morning, 3 days), mark unread, swipe on touch screens, right-click or long-press for a menu.
- **Search** ignores diacritics (`ngoc` matches `Ngọc`, `d` matches `đ`): by customer or phone number and by **message content** using a SQLite FTS5 full-text index (1–6 ms over about 118,000 messages), plus a search bar inside the open conversation. It matches consecutive words, and the last word as a prefix.
- Chat view: older messages load as you scroll up (only the new chunk is inserted, the list is not rebuilt), a "jump to latest" button with a new-message count, sending always scrolls to the bottom, runs of system lines are collapsed, **middle-click autoscroll** on desktop.
- Composer: two rows on desktop (toolbar plus input), one row on phones; type `/` to pick a template; paste images or drag and drop files; **link preview** when you paste a URL (and inside message bubbles).

**Messages**
- Message menu (right-click / long-press): Reply, Forward, Copy, Pin, Turn into internal note, View details, Edit, Recall. A reply / forward / more row appears on hover; the 👍 button adds a reaction (internal only, not sent to the channel).
- **Multiple pinned messages** (up to 5): a pin bar under the header, a floating "+N pinned" list, and a **conversation board** (All / Pinned / Notes).
- **Edit / recall sent messages:** website channel only, while the customer has not received the message and within the allowed time (defaults: edit 15 min, recall 10 min). Facebook and Zalo OA are off because no officially verified API was found.
- Staff messages show **"Sent by <name>"** underneath (internal only, customers never see it).

**Customer panel (right side)**
Stage (new / quoted / deposit / won / lost), trip details, internal notes, tags, follow-up reminders, bookings (CSV export), quick actions (macros), and conversations from the same phone number on other channels.

**Automation and administration** (Settings)
- Round-robin auto-assign to staff who are online, "Ready" and under their load limit; greeting message; after-hours message; SLA alerts for managers; keyword rules → add tag / set stage / assign; one-click **macros**; template variables `{tên khách}`, `{tên}`, `{sđt}`, `{nhân viên}`; outbound webhook.
- `@username` mentions in notes; reminders; per-agent reports (CSV); audit log; daily backups (`data/backups`, last 7 kept); two-factor authentication (TOTP); work status and "do not disturb".
- Desktop shortcuts: `J`/`K` next / previous conversation, `E` close / reopen, `/` focus the composer, `Ctrl+K` search.

## Project layout

```
server/   index.js (HTTP, WebSocket, webhooks, widget) · core.js (business logic, permissions, search)
          features.js (automation, rules, reminders, bookings, reports, 2FA, edit/recall, link preview route)
          linkpreview.js (fetches page title/image, SSRF-safe) · channels.js (channel connectors)
          files.js (uploads) · db.js (SQLite + FTS5) · push.js (Web Push)
public/   index.html · app.js (UI core) · features.js (business-feature UI) · app.css · tokens.css
          sw.js (service worker) · widget.* (customer chat widget) · icon-set.js (generated) · icons/
scripts/  smoke-test.js (45 end-to-end checks) · check-*.js (ratchets) · build-icons.js
data/     chat.db, uploads/, backups/, vapid.json — NEVER commit, and back it up
```

There is no build step: the UI is plain JavaScript. `features.js` is a second classic script that shares the globals of `app.js`.
**When you change a file in `public/`, bump `VERSION` in `public/sw.js`** so browsers load the new version (service worker cache).

## Security

scrypt password hashing · HttpOnly / SameSite cookies · CSRF protection by Origin check (WebSocket too) · rate limits on login, sending and uploads ·
Facebook / Zalo webhook signature verification · channel secrets masked in the UI · CSP, `nosniff`, framing blocked ·
upload type check by extension and file signature · deactivating a staff member revokes sessions immediately · the outbound webhook and link preview block internal addresses (SSRF) ·
CSV formula-injection guard · user content always goes through `textContent` (never `innerHTML`).

## Quality rules (ratchets, run automatically by `npm test`)

Every ratchet has a threshold of **0 violations**; it may go down, never up. Run them alone with `npm run check`.

| Ratchet | Rule |
|---|---|
| `check-fields.js` | Every `input` / `textarea` needs an `id` or `name` and `autocomplete`; native `<select>` is banned, use the app's `dropdown()` |
| `check-icons.js` | Icons come only from the Lucide set through `icon-set.js`; no hand-drawn SVG; each icon matches the original in `lucide-static` |
| `check-radius.js` | Border radius uses only the `--r-xs / --r-s / --r-m / --r-full` scale (Windows 11 style: 8px for large blocks, 4px for controls) |
| `check-images.js` | Images with `loading="lazy"` must have `width` and `height` (no layout shift) |

Need a new icon: add its Lucide name to `USED` in `scripts/build-icons.js`, then run `npm run icons`.

## Interface

- Two colour tiers: `--bg` (chat area, pages) and `--panel` (header, composer, list, info panel); light and dark follow the device, switchable in Settings.
- Mobile (≤760px) has its own Zalo-style layout: underlined tabs, large avatars, a bottom navigation bar, menus as bottom sheets.
- The login cookie is named after the port (`sid_<PORT>`), so several servers on `127.0.0.1` do not overwrite each other's session.

## Known limitations

- **Not tried with real Facebook / Zalo OA accounts**, and not deployed over HTTPS (needed for PWA install and push notifications).
- The **phone** interface (touch, swipe, long-press, on-screen keyboard) and dark mode have not been checked on real devices.
- Sending images or files out to Facebook / Zalo needs a public HTTPS `BASE_URL`; Zalo only sends and receives images, other files go out as links.
- No warning yet when the Messenger (24 hour) or Zalo reply window closes; no Human Agent tag support.
- Not built: auto-translation, AI reply suggestions, satisfaction surveys, ZNS, voice messages, an offline send queue, "two agents replying to the same customer" detection.
- The unread count is shared by the whole team. Reactions are internal only. There are no automated UI tests.
- Link preview does not defend against DNS rebinding (an IP change between two lookups).

## Third-party licences

Lucide Icons © Lucide Icons and Contributors, ISC License.
