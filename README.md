# @supreme_prime/primacy-baileys

PRIMACY WhatsApp socket library by **Karl Brahm**, built on
[`@whiskeysockets/baileys`](https://github.com/WhiskeySockets/Baileys) **7.4.0**
with PRIMACY helpers on top. Upstream Baileys does the WhatsApp protocol work;
this package adds the helpers PRIMACY bots use every day and pins a tested
Baileys version so updates are deliberate, not surprise breakage.

## Install

```bash
npm install @supreme_prime/primacy-baileys @whiskeysockets/baileys
```

Until it is published to npm, install from GitHub:

```bash
npm install github:Karl-tech665/PRIMACY-BAILEYS
```

## Quick start

```js
const { makeWASocket, useMultiFileAuthState } = require('@supreme_prime/primacy-baileys');

const { state, saveCreds } = await useMultiFileAuthState('./auth');
const sock = makeWASocket({
  auth: state,
  // view-once capture is OFF by default; opt in:
  primacy: { viewOnceCapture: true }
});
sock.ev.on('creds.update', saveCreds);
```

Everything from Baileys still works — `sock.sendMessage`, `sock.ev`, pairing
codes, groups, etc. Pass any normal Baileys config to `makeWASocket`.

## PRIMACY helpers

Bound on the socket as `sock.primacy`, or import them directly:
`const { sendSticker, react } = require('@supreme_prime/primacy-baileys')`.

```js
// Sticker (Buffer, file path, or URL)
await sock.primacy.sendSticker(jid, './sticker.webp');

// Reaction
await sock.primacy.react(jid, msg.key, '🔥');

// Group / chat wallpaper (custom image) and reset
await sock.primacy.setGroupWallpaper(groupJid, './wall.jpg');
await sock.primacy.resetGroupWallpaper(groupJid);

// Group status (audience defaults to all group participants)
await sock.primacy.sendGroupStatus(groupJid, { text: 'Hello group' });
await sock.primacy.sendGroupStatus(groupJid, { image: buffer, caption: 'Hi' });
```

#### Baileys 7.4.0 helpers (0.2.0)

```js
await sock.primacy.sendChatTheme(groupJid, { colorScheme: 'Emerald' });
await sock.primacy.resetChatTheme(groupJid);
await sock.primacy.sendForm(jid, { button: 'Open form', steps: [
  { type: 'choice', id: 'pick', label: 'Pick one',
    options: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] }
]});
await sock.primacy.sendPaymentLink(jid, { url: 'https://example.com/pay', total: 5000, currency: 'KES' });
await sock.primacy.sendQuiz(groupJid, { name: '2+2?', values: ['3', '4'], correctAnswer: '4' });
sock.primacy.capabilities(); // { chatTheme, form, paymentButtons, quizPoll, sqliteAuthStore, ... }
```

Payment-link buttons only open your own payment page; they do not collect
money. Chat themes/forms render per WhatsApp client rollout — a resolved
send is not proof every phone showed it.

#### xtag / sxtag — native @all tagging

Tag everyone in a group with WhatsApp's native mention-all: each member
sees **their own name** tagged, and no member list is shown. This is the
exact lowercase `@all` token plus `mentionAll: true` — and nothing else.
Upper-casing the token (`@ALL`) makes it plain text, and adding a hidden
`mentions` list alongside `mentionAll` is not the native form; both break
own-name rendering, so these helpers never do either. There is no admin
check in the library — who may tag is your bot's policy.

```js
// Text xtag (optional note after the token)
await sock.primacy.sendXtag(groupJid, 'wake up');   // "@all wake up"
await sock.primacy.sendXtag(groupJid);              // "@all"

// Sticker xtag: looks like just a sticker, tags everyone
await sock.primacy.sendSxtag(groupJid, './sticker.webp');

// Set-sticker auto-tag: set one sticker per group; whenever ANY member
// sends that same sticker there, it is re-sent tagged — no command,
// no forwarding. OFF by default; enable explicitly:
const auto = sock.primacy.attachSxtagAuto();
auto.set(groupJid, quotedStickerMessage); // or a sticker hash
auto.clear(groupJid);
// or at socket creation: primacy: { sxtagAuto: true }
```

Honest limits: the tag lives on the tagged **message**, not in the sticker
file — saving the sticker to a pack and sending it yourself loses the tag
(forwarding the tagged message kept it in PRIMACY's live test). With
auto-tag the member's original sticker still shows, then the tagged copy
follows; already-tagged copies never re-fire, and a per-group cooldown
(default 5s) prevents spam loops. Persist `auto.store` yourself if the
set sticker must survive restarts.

## View-once capture

WhatsApp strips URL/mediaKey from quoted view-once copies, so media must be
saved **when it arrives**. Enable capture and read the saved buffer by
message ID:

```js
const sock = makeWASocket({ auth: state, primacy: { viewOnceCapture: true } });

// later, when someone replies .vv to a view-once:
const entry = sock.primacy.getCaptured(quotedStanzaId);
if (entry?.buffer) await sock.sendMessage(jid, { image: entry.buffer });
```

Each entry: `{ id, chat, participant, fromMe, viewOnce, type, hasUrl,
hasDirectPath, hasMediaKey, buffer, error, message, at }`.
Options: `{ cache, max, onCapture, download, viewOnceOnly }`.

Honest limits: if WhatsApp delivers the media already stripped (no URL,
directPath or mediaKey at arrival — seen on some business/companion
identities), no library can recover it. The `hasUrl/hasDirectPath/hasMediaKey`
flags tell you which case you are in. Wallpaper `chatTheme` also rolls out
per-account; an ack does not prove every phone applied it.

## Updating Baileys

1. Bump `@whiskeysockets/baileys` in `package.json`.
2. `npm install && npm test`
3. Test pairing + send/receive on a test number.
4. Bump this package's version and publish.

## License

MIT. Built on Baileys (MIT, WhiskeySockets). Not affiliated with WhatsApp/Meta.

## Limitations (read before publishing/using)

- **Version 0.2.0 — early.** Helpers are mock-tested, not live-proven on every
  WhatsApp client/account type.
- **Peer dependency:** install `@whiskeysockets/baileys` yourself
  (`npm install @supreme_prime/primacy-baileys @whiskeysockets/baileys`). Node >= 20.
- **View-once capture is OFF by default.** Enable only with
  `primacy: { viewOnceCapture: true }` or `sock.primacy.attachViewOnceCapture()`.
  Cache is bounded (entries, total bytes, per-entry bytes, TTL); call
  `sock.primacy.dispose()` on shutdown/reconnect to detach and clear it.
  Stripped-at-arrival media (no URL/directPath/mediaKey) cannot be recovered.
- **Wallpaper / group status** depend on WhatsApp client rollout. An ack does
  not prove phones applied it. Pass `{ requireSupported: true }` to throw
  `UnsupportedError` instead of attempting when support cannot be verified,
  or set `sock.primacyCapabilities = { chatTheme: false, groupStatus: false }`.
- **Stickers** must be WebP and are size-capped (default 2 MB); downloads and
  sends are time-bounded. Temp files passed with `{ tempPath }` /
  `{ cleanupTemp: true }` are deleted after sending.
- **Reactions:** `react(jid, key, '')` or `removeReaction(jid, key)` removes.
- Not affiliated with WhatsApp/Meta. Respect WhatsApp terms; view-once capture
  is for your own account/bot operations.
