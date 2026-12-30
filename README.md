# primacy-baileys

PRIMACY WhatsApp socket library by **Karl Brahm**, built on
[`@whiskeysockets/baileys`](https://github.com/WhiskeySockets/Baileys) **7.3.1**
with PRIMACY helpers on top. Upstream Baileys does the WhatsApp protocol work;
this package adds the helpers PRIMACY bots use every day and pins a tested
Baileys version so updates are deliberate, not surprise breakage.

## Install

```bash
npm install primacy-baileys
```

Until it is published to npm, install from GitHub:

```bash
npm install github:Karl-tech665/PRIMACY-BAILEYS
```

## Quick start

```js
const { makeWASocket, useMultiFileAuthState } = require('primacy-baileys');

const { state, saveCreds } = await useMultiFileAuthState('./auth');
const sock = makeWASocket({
  auth: state,
  primacy: { viewOnceCapture: true } // capture media buffers at arrival
});
sock.ev.on('creds.update', saveCreds);
```

Everything from Baileys still works — `sock.sendMessage`, `sock.ev`, pairing
codes, groups, etc. Pass any normal Baileys config to `makeWASocket`.

## PRIMACY helpers

Bound on the socket as `sock.primacy`, or import them directly:
`const { sendSticker, react } = require('primacy-baileys')`.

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

### View-once capture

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
