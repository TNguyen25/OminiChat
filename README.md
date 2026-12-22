# OminiChat – a shared inbox as a PWA

[Tiếng Việt](README.vi.md) · **English**

OminiChat gathers messages from several channels (website chat, Facebook Messenger, Zalo OA, Telegram) into **one app** with a Zalo-style interface, mobile-first, with staff roles and permissions. Install it on a phone like a native app (PWA).

> Status: it runs and has automated tests. **Facebook / Zalo OA / Telegram sign-in has not been tried against the real services** (it needs a public HTTPS address), it has not been deployed over HTTPS, and the phone layout has only been checked in a desktop browser at phone width (see [Known limitations](#known-limitations)).

## Quick start

Requires **Node.js ≥ 22.5** (uses `node:sqlite`; developed on Node 24).

```bash
npm install
npm start            # http://127.0.0.1:3000
npm run test:ui      # UI tests in a locally installed Chrome/Edge (headless, temporary data)
npm test             # ratchets + end-to-end smoke tests
npm run dev          # restart on server changes
npm run icons        # regenerate the icon set and PWA logo
npm run fonts        # re-copy the self-hosted fonts from node_modules (dev dependencies)
npm run reset-password -- admin   # reset a password from the server (locked-out admin); prints a new random one
```

On first run the app creates an `admin` account. A random password is written to `data/admin-credentials.txt`
(**change the password, then delete that file**). You can set it up front with the `ADMIN_PASSWORD` environment variable.

Environment variables: `PORT`, `HOST` (default `127.0.0.1`; use `0.0.0.0` for LAN access),
`BASE_URL` (public URL: webhook links and OAuth callbacks), `TRUST_PROXY=1` (when behind Nginx/Caddy), `DATA_DIR`.
Optional app credentials (otherwise enter them in the app): `FB_APP_ID`, `FB_APP_SECRET`, `ZALO_APP_ID`, `ZALO_APP_SECRET`, `ZALO_OA_SECRET`.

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
The server gzips text and JSON itself; a proxy may compress further, as in the example above.

## Roles

| Role | Can do |
|---|---|
| Admin | Everything: staff, channels, templates, automation settings, audit log, see and assign every conversation |
| Manager | See every conversation, assign work, write templates, rules and macros, reports |
| Agent | Only sees conversations **assigned to them**, or **unassigned ones on channels they are allowed** |

Customer phone numbers and emails can be hidden per role (Settings → Automation); the server masks them in the API, in search and over WebSocket.

## Connecting channels (Settings → Channels, admin only)

Only official APIs are used, so accounts are not at risk of being blocked. **Add channel** shows a platform picker (like Bizfly Live): pick a platform → you are sent to Facebook / Zalo to sign in and agree to share → you come back and tick the Pages / OAs you want.

- **Website chat**: works out of the box. The chat link looks like `/w/<key>`; embed it with an `<iframe>` or send it to customers.
- **Facebook Messenger / Zalo OA, sign-in flow**: one-time setup per platform. Create a Meta app (type Business, add Messenger and Facebook Login for Business) or a Zalo app (enable the Official Account API), then paste **App ID / App Secret** (and, for Zalo, the OA Secret Key) in the app. The dialog shows the *OAuth redirect URI* and *Webhook URL* to copy into the Meta / Zalo console. After that, adding a Page or OA is just signing in. Needs a **public HTTPS `BASE_URL`**. A Meta/Zalo app in development mode works for the app's own admins and testers; letting other people connect their Pages needs App Review. The app exchanges for long-lived Facebook Page tokens, subscribes the Page to `messages`, and refreshes Zalo tokens every 10 minutes (Zalo refresh tokens are single-use).
  All Pages / OAs of one app share one webhook (`/webhook/facebook`, `/webhook/zalo`); the channel is found by Page id / OA id. The shared Facebook webhook requires the App Secret signature, and the shared Zalo webhook requires the OA Secret Key (otherwise it answers 403).
  Note the 24-hour reply window (extendable to 7 days with the Human Agent tag, for manual replies by staff only). The chat view shows the time left (Zalo OA: 48 free hours, 7 days at most); staff messages sent to Messenger after 24 hours carry the Human Agent tag (the Meta app must be approved for it).
- **Telegram**: create a bot with @BotFather, paste its token; the app checks it with `getMe` and registers the webhook with a secret token. Needs a public HTTPS `BASE_URL`. Only private chats with the bot are received.
- The older manual setup (one webhook link per channel, tokens pasted by hand) still works for existing Facebook / Zalo channels.
- WhatsApp, Line, Kakao, Instagram, TikTok: no connector yet. Add one in `server/channels.js`
  (webhook in → `receiveInbound`, message out → `sendOut`).

## Languages and appearance

- **English (default) and Vietnamese.** The language chosen on the sign-in page (flag buttons) is the language inside the app; the customer chat window follows the visitor's browser language. Text keys are the Vietnamese sentences: `tr('câu tiếng Việt', {params})`, English lives in `public/i18n-en.js`. Server error messages are translated in the browser. Add a language by adding a dictionary and an entry to `LANGS` in `public/i18n.js`.
- **Settings → Appearance**: light / dark / automatic, accent colour (5), chat background (6) and font (system, Inter, Be Vietnam Pro, Nunito, Lexend; self-hosted, SIL OFL), plus language. Each section has its own preview and **Apply** button. The choices are stored **in this browser** (localStorage), not per account.
- **Addresses for every screen** (`/`, `/chat/<id>`, `/contacts`, `/overview`, `/settings`, `/settings/<page>`): the browser Back button and links work, and the server returns the same page for them.
- Sign-in page: show/hide password, "Keep me signed in" (30 days; unticked = 12-hour session cookie), forgot-password help, Caps Lock warning, per-field errors, and a limit on wrong attempts (kept in memory, so a restart clears it).

## Features

**Inbox**
- Conversation list with filters (Needs reply / Unread / Mine …), **pin**, **snooze** (1 hour, 3 hours, tomorrow morning, 3 days), mark unread, swipe on touch screens, right-click or long-press for a menu.
- The list loads 60 conversations and fetches more as you scroll; the unread count in the title includes the ones not loaded and does not depend on the filter.
- **Needs reply** puts the longest-waiting customer first and shows the wait. Automatic messages (greeting, after-hours) and failed messages **do not count as a reply**.
- **Contacts**: every customer you may see (including closed or snoozed), grouped by letter, searchable by name / phone / email / tag; tap one to see their details, then open the conversation.
- **Search** ignores diacritics (`ngoc` matches `Ngọc`, `d` matches `đ`): by customer or phone number and by **message content** using a SQLite FTS5 full-text index (1–6 ms over about 118,000 messages), plus a search bar inside the open conversation. It matches consecutive words, and the last word as a prefix.
- Chat view: older messages load as you scroll up (only the new chunk is inserted, the list is not rebuilt), a "jump to latest" button with a new-message count, sending always scrolls to the bottom, runs of system lines are collapsed, **middle-click autoscroll** on desktop.
- Composer: two rows on desktop (toolbar plus input), one row on phones; type `/` to pick a template; paste images or drag and drop files; **link preview** when you paste a URL (and inside message bubbles).

**Messages**
- Message menu (right-click / long-press): Reply, Forward, Copy, Pin, Turn into internal note, View details, Edit, Recall. A reply / forward / more row appears on hover; the 👍 button adds a reaction (internal only, not sent to the channel).
- **Multiple pinned messages** (up to 5): a pin bar under the header, a floating "+N pinned" list, and a **conversation board** (All / Pinned / Notes).
- **Edit / recall sent messages:** website channel (while the customer has not received the message) and Telegram, within the allowed time (defaults: edit 15 min, recall 10 min). Facebook and Zalo OA are off because no officially verified API was found.
- **Voice messages** (staff and website visitors, up to 3 minutes; needs HTTPS and microphone permission; an embedding `<iframe>` needs `allow="microphone"`).
- **Retry when offline:** unsent messages stay in the staff browser and are resent in order, without duplicates.
- The customer widget also keeps unsent text messages (dimmed) and resends them without duplicates.
- **Accessibility:** dialogs keep keyboard focus, screen readers hear new messages, secondary text meets 4.5:1 contrast.
- Staff messages show **"Sent by <name>"** underneath (internal only, customers never see it).

**Customer panel**
Split into groups that open a detail page: customer details (name, phone, email, note), classification (assignee, tags), stage and trip, bookings (CSV export), reminders, internal notes. The first screen also has quick actions (macros) and conversations from the same phone number on other channels.

The website chat widget invites visitors to leave a name / email / phone number after their first message (**optional**). It only fills empty fields; a phone number typed by the visitor is marked **unverified** until staff confirm or change it.

**Automation and administration** (Settings)
- **Satisfaction survey** (off by default): closing a website conversation asks the visitor to rate 1–5; the 30-day average is on the dashboard.
- Round-robin auto-assign to staff who are online, "Ready" and under their load limit; greeting message; after-hours message; SLA alerts for managers; keyword rules → add tag / set stage / assign; one-click **macros**; template variables `{tên khách}`, `{tên}`, `{sđt}`, `{nhân viên}`; outbound webhook.
- `@username` mentions in notes; reminders; per-agent reports (first response and wait per turn, CSV); audit log; daily backups (`data/backups`, last 7 kept); two-factor authentication (TOTP); work status and "do not disturb".
- Desktop shortcuts: `J`/`K` next / previous conversation, `E` close / reopen, `/` focus the composer, `Ctrl+K` search.

## Project layout

```
server/   index.js (HTTP, WebSocket, webhooks, widget) · core.js (business logic, permissions, search)
          connect.js (sign-in connection for Facebook / Zalo, token refresh, platform app credentials)
          features.js (automation, rules, reminders, bookings, reports, 2FA, edit/recall, link preview route)
          linkpreview.js (fetches page title/image, SSRF-safe) · channels.js (channel connectors)
          files.js (uploads) · compress.js (gzip) · db.js (SQLite + FTS5) · push.js (Web Push)
public/   index.html · app.js (UI core) · features.js (business-feature UI) · app.css · tokens.css
          i18n.js + i18n-en.js (languages) · fonts.css + fonts/ (generated, self-hosted fonts) · flags/
          sw.js (service worker) · widget.* (customer chat widget) · icon-set.js (generated) · icons/
scripts/  smoke-test.js (57 end-to-end checks) · ui-test.js (18 UI checks) · check-*.js (ratchets) · build-icons.js · build-fonts.js · reset-password.js
data/     chat.db, uploads/, backups/, vapid.json — NEVER commit, and back it up
```

There is no build step: the UI is plain JavaScript. `features.js` is a second classic script that shares the globals of `app.js`.
**When you change a file in `public/`, bump `VERSION` in `public/sw.js`** so browsers load the new version (service worker cache).

## Security

scrypt password hashing · HttpOnly / SameSite cookies · CSRF protection by Origin check (WebSocket too) · rate limits on login, sending and uploads ·
Facebook / Zalo webhook signature verification (mandatory on the shared webhooks), Telegram secret token · OAuth state is single-use, expires after 10 minutes and is tied to the admin who started it · platform App Secrets and tokens never go back to the browser (masked) · channel secrets masked in the UI · CSP, `nosniff`, framing blocked ·
upload type check by extension and file signature · deactivating a staff member revokes sessions immediately · the outbound webhook and link preview block internal addresses (SSRF) ·
CSV formula-injection guard · user content always goes through `textContent` (never `innerHTML`).

## Quality rules (ratchets, run automatically by `npm test`)

Every ratchet has a threshold of **0 violations**; it may go down, never up. Run them alone with `npm run check`.

| Ratchet | Rule |
|---|---|
| `check-fields.js` | Every `input` / `textarea` needs an `id` or `name` and `autocomplete`; native `<select>` is banned, use the app's `dropdown()` |
| `check-icons.js` | Icons come only from the Lucide set through `icon-set.js`; no hand-drawn SVG; each icon matches the original in `lucide-static` |
| `check-radius.js` | Border radius uses only the `--r-xs / --r-s / --r-m / --r-full` scale (Windows 11 style: 8px for large blocks, 4px for controls). `--r-m` is only for top-level surfaces on an allow-list; blocks nested inside a card use `--r-s` so the corners stay concentric |
| `check-font.js` | Font sizes use only the `--fs-*` scale in `tokens.css`, never raw px |
| `check-css.js` | `app.css` has balanced braces and still defines the main layout rules (a deleted rule line once made the whole page scroll) |
| `check-contrast.js` | Secondary text reaches 4.5:1 contrast on the main backgrounds (light and dark), as does the widget greeting |
| `check-images.js` | Images with `loading="lazy"` must have `width` and `height` (no layout shift) |
| `check-i18n.js` | Every Vietnamese string in `public/*.js` goes through `tr()`, every key has an English translation, and every Vietnamese server error message is translated. A line marked `// i18n-ok` is exempt |

Code comments are written in **English**. UI strings still use the Vietnamese sentence as the translation key.

Need a new icon: add its Lucide name to `USED` in `scripts/build-icons.js`, then run `npm run icons`.

## Interface

- Two colour tiers: `--bg` (chat area, pages) and `--panel` (header, composer, list, info panel); light and dark follow the device by default; accent, chat background and font are set in Settings → Appearance (colours are derived from `--blue` with `color-mix`).
- Mobile (≤760px) has its own Zalo-style layout: underlined tabs, large avatars, a bottom navigation bar, menus as bottom sheets.
- The login cookie is named after the port (`sid_<PORT>`), so several servers on `127.0.0.1` do not overwrite each other's session.

## Known limitations

- **The sign-in connection for Facebook / Zalo / Telegram has not been tried against the real services**: the tests use fakes. It needs a public HTTPS address and, for people outside your own app, Meta / Zalo app review. Not deployed over HTTPS yet (also needed for PWA install and push notifications).
- The **phone** interface (touch, swipe, long-press, on-screen keyboard) and dark mode have not been checked on real devices.
- Only English and Vietnamese. Appearance choices are per browser. Wrong-password attempts are counted in memory (a restart clears them). Accent colours orange, purple and rose have only been looked at in dark mode in a quick pass.
- Sending images or files out to Facebook / Zalo needs a public HTTPS `BASE_URL`; Zalo only sends and receives images, other files go out as links.
- The Messenger Human Agent tag has not been approved by Meta or tried with a real send.
- Telegram edit/recall and voice recording have not been tried with the real service or a real microphone.
- Not built: auto-translation, AI reply suggestions, ZNS, "two agents replying to the same customer" detection.
- The unread count is shared by the whole team. Reactions are internal only. UI tests cover the main flows, not voice recording or the survey.
- The customer widget does not queue images, files or voice messages while offline (a just-recorded voice message is lost). The unread count only covers the newest 1,000 conversations.
- Link preview does not defend against DNS rebinding (an IP change between two lookups).

## Third-party licences

Lucide Icons © Lucide Icons and Contributors, ISC License.

Fonts (self-hosted in `public/fonts/`, licences in `public/fonts/licenses/`): Inter, Nunito, Lexend and Be Vietnam Pro, all SIL Open Font License 1.1, via Fontsource. The two flag images in `public/flags/` are drawn by hand for this project.
