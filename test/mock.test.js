'use strict';
const test = require('node:test');
const assert = require('node:assert');
const h = require('../lib/helpers');
const pkg = require('../index');

function mockSock() {
  const sent = [];
  const listeners = {};
  return {
    sent, listeners,
    ev: { on: (name, fn) => { listeners[name] = fn; } },
    sendMessage: async (jid, content, opts) => { sent.push({ jid, content, opts }); return { key: { id: 'OUT1' } }; },
    groupMetadata: async () => ({ participants: [{ id: '111@s.whatsapp.net' }, { id: '222@s.whatsapp.net' }] })
  };
}

test('exports makeWASocket + helpers', () => {
  assert.strictEqual(typeof pkg.makeWASocket, 'function');
  for (const name of ['sendSticker','react','setGroupWallpaper','resetGroupWallpaper','sendGroupStatus','attachViewOnceCapture'])
    assert.strictEqual(typeof pkg[name], 'function', name);
  assert.strictEqual(require('../package.json').name, '@supreme_prime/primacy-baileys');
  assert.ok(require('../package.json').peerDependencies['@whiskeysockets/baileys']);
});

test('sticker + reaction', async () => {
  const sock = mockSock();
  await h.sendSticker(sock, '123@g.us', Buffer.concat([Buffer.from('RIFFxxxxWEBP'), Buffer.from('x')]));
  assert.ok(Buffer.isBuffer(sock.sent[0].content.sticker));
  await h.react(sock, '123@g.us', { id: 'ABC', remoteJid: '123@g.us' }, '🔥');
  assert.deepStrictEqual(sock.sent[1].content.react.text, '🔥');
  assert.strictEqual(sock.sent[1].content.react.key.id, 'ABC');
});

test('wallpaper set + reset', async () => {
  const sock = mockSock();
  await h.setGroupWallpaper(sock, '123@g.us', Buffer.from('jpg'));
  assert.strictEqual(sock.sent[0].content.chatTheme.wallpaper.type, 'custom');
  assert.ok(Buffer.isBuffer(sock.sent[0].content.chatTheme.wallpaper.image));
  await h.resetGroupWallpaper(sock, '123@g.us');
  assert.strictEqual(sock.sent[1].content.chatTheme, false);
});

test('group status audience from metadata', async () => {
  const sock = mockSock();
  await h.sendGroupStatus(sock, '123@g.us', { text: 'hi' });
  assert.strictEqual(sock.sent[0].opts.groupStatus, true);
  assert.deepStrictEqual(sock.sent[0].opts.statusJidList, ['111@s.whatsapp.net', '222@s.whatsapp.net']);
  await assert.rejects(() => h.sendGroupStatus(sock, '111@s.whatsapp.net', { text: 'x' }), /group JID/);
});

test('view-once capture at arrival, unwrap deviceSent/viewOnceV2', async () => {
  const sock = mockSock();
  const capture = h.attachViewOnceCapture(sock, { download: async () => Buffer.from('img') });
  const msg = {
    key: { id: 'VO1', remoteJid: '123@g.us', participant: '111@s.whatsapp.net', fromMe: false },
    message: { deviceSentMessage: { message: { viewOnceMessageV2: { message: {
      imageMessage: { url: 'https://x', directPath: '/v/x', mediaKey: Buffer.from('k'), viewOnce: true }
    } } } } }
  };
  assert.strictEqual(h.isViewOnce(msg.message), true);
  await sock.listeners['messages.upsert']({ messages: [msg] });
  const entry = capture.get('VO1');
  assert.ok(entry);
  assert.strictEqual(entry.viewOnce, true);
  assert.strictEqual(entry.hasMediaKey, true);
  assert.strictEqual(entry.buffer.toString(), 'img');
});

test('package: peer dep, version, engines, files', () => {
  const p = require('../package.json');
  assert.strictEqual(p.version, '0.2.0');
  assert.strictEqual(p.peerDependencies['@whiskeysockets/baileys'], '^7.4.0');
  assert.ok(p.peerDependencies['@whiskeysockets/baileys']);
  assert.ok(!p.dependencies);
  assert.strictEqual(p.engines.node, '>=20');
  assert.ok(p.files.includes('lib') && p.files.includes('index.js'));
});
test('reaction remove + validation + unsupported', async () => {
  const sock = mockSock();
  await h.removeReaction(sock, '123@g.us', { id: 'ABC' });
  assert.strictEqual(sock.sent[0].content.react.text, '');
  await assert.rejects(() => h.react(sock, 'bad', { id: 'x' }), /JID/);
  sock.primacyCapabilities = { chatTheme: false, groupStatus: false };
  await assert.rejects(() => h.setGroupWallpaper(sock, '123@g.us', Buffer.from('x')),
    (e) => e.name === 'UnsupportedError' && e.code === 'ERR_PRIMACY_UNSUPPORTED');
  await assert.rejects(() => h.sendGroupStatus(sock, '123@g.us', { text: 'x' }), /not supported/);
});
test('sticker caps + webp validation', async () => {
  const sock = mockSock();
  const webp = Buffer.concat([Buffer.from('RIFFxxxxWEBP'), Buffer.from('data')]);
  await h.sendSticker(sock, '123@g.us', webp);
  await assert.rejects(() => h.sendSticker(sock, '123@g.us', Buffer.from('notwebp')), /WebP/);
  await assert.rejects(() => h.sendSticker(sock, '123@g.us', webp, { maxBytes: 4 }), /maxBytes/);
});
test('vv capture bounded + dispose/detach', async () => {
  const sock = mockSock(); let off = null;
  sock.ev.off = (name, fn) => { off = [name, fn]; };
  const cap = h.attachViewOnceCapture(sock, { max: 1, download: async () => Buffer.from('img') });
  const mk = (id) => ({ key: { id, remoteJid: '123@g.us' },
    message: { imageMessage: { url: 'https://x', mediaKey: Buffer.from('k') } } });
  await sock.listeners['messages.upsert']({ messages: [mk('A'), mk('B')] });
  assert.strictEqual(cap.cache.size, 1);
  assert.strictEqual(cap.get('A'), null);
  cap.dispose();
  assert.strictEqual(cap.cache.size, 0);
  assert.strictEqual(off[0], 'messages.upsert');
  await sock.listeners['messages.upsert']({ messages: [mk('C')] });
  assert.strictEqual(cap.cache.size, 0);
});

test('7.4 helpers: theme, form, payment link, quiz, capabilities', async () => {
  const sock = mockSock();
  await h.sendChatTheme(sock, '123@g.us', { colorScheme: 'Emerald' });
  assert.deepStrictEqual(sock.sent[0].content.chatTheme, { colorScheme: 'Emerald' });
  await h.resetChatTheme(sock, '123@g.us');
  assert.strictEqual(sock.sent[1].content.chatTheme, false);
  await h.sendForm(sock, '123@g.us', { button: 'Open', steps: [
    { type: 'choice', id: 'pick', label: 'Pick one', options: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] }
  ] }, { body: 'PRIMACY FORM', footer: '> PRIMACY v2.1.2' });
  assert.strictEqual(sock.sent[2].content.interactive.form.button, 'Open');
  assert.strictEqual(sock.sent[2].content.interactive.form.steps[0].options.length, 2);
  await h.sendPaymentLink(sock, '123@g.us', { url: 'https://example.com/pay', total: 5000, currency: 'KES' });
  const btn = sock.sent[3].content.interactive.nativeFlow.buttons[0];
  assert.strictEqual(btn.type, 'review_and_pay');
  assert.deepStrictEqual(btn.methods, [{ type: 'payment_link', url: 'https://example.com/pay' }]);
  assert.strictEqual(btn.total, 5000);
  await assert.rejects(() => h.sendPaymentLink(sock, '123@g.us', 'http://insecure.example'), /https/);
  await h.sendQuiz(sock, '123@g.us', { name: '2+2?', values: ['3', '4'], correctAnswer: '4' });
  assert.strictEqual(sock.sent[4].content.poll.correctAnswer, '4');
  assert.strictEqual(sock.sent[4].content.poll.selectableCount, 1);
  await assert.rejects(() => h.sendQuiz(sock, '123@g.us', { name: 'x', values: ['a', 'b'], correctAnswer: 'c' }), /correctAnswer/);
  const caps = h.capabilities({ getChatThemeChange: () => {}, openSqliteAuthStore: () => {} });
  assert.strictEqual(caps.chatTheme, true);
  assert.strictEqual(caps.sqliteAuthStore, true);
  assert.strictEqual(caps.postgresAuthStore, false);
  assert.ok(h.CHAT_THEME_SCHEMES.includes('Emerald'));
});

test('xtag: exact lowercase @all, mentionAll only, no mentions list', async () => {
  const sock = mockSock();
  await h.sendXtag(sock, '123@g.us');
  assert.deepStrictEqual(sock.sent[0].content, { text: '@all', mentionAll: true });
  await h.sendXtag(sock, '123@g.us', 'hello all');
  assert.strictEqual(sock.sent[1].content.text, '@all hello all');
  assert.strictEqual(sock.sent[1].content.mentionAll, true);
  assert.ok(!('mentions' in sock.sent[1].content));
  // a caller-supplied token (even upper-case) is normalised, never duplicated
  await h.sendXtag(sock, '123@g.us', '@ALL wake up');
  assert.strictEqual(sock.sent[2].content.text, '@all wake up');
  await assert.rejects(() => h.sendXtag(sock, '111@s.whatsapp.net', 'hi'), /group JID/);
  assert.strictEqual(typeof pkg.sendXtag, 'function');
  assert.strictEqual(h.capabilities({}).xtag, true);
});

test('sxtag: sticker carries mentionAll only', async () => {
  const sock = mockSock();
  const webp = Buffer.concat([Buffer.from('RIFFxxxxWEBP'), Buffer.from('data')]);
  await h.sendSxtag(sock, '123@g.us', webp);
  assert.ok(Buffer.isBuffer(sock.sent[0].content.sticker));
  assert.strictEqual(sock.sent[0].content.mentionAll, true);
  assert.ok(!('mentions' in sock.sent[0].content));
  await assert.rejects(() => h.sendSxtag(sock, '111@s.whatsapp.net', webp), /group JID/);
  await assert.rejects(() => h.sendSxtag(sock, '123@g.us', Buffer.from('notwebp')), /WebP/);
  assert.strictEqual(h.sendStickerXtag, h.sendSxtag);
});

test('sxtag auto: set sticker re-sent tagged for any member, no loop', async () => {
  const sock = mockSock();
  const webp = Buffer.concat([Buffer.from('RIFFxxxxWEBP'), Buffer.from('data')]);
  const hash = Buffer.from('sticker-hash-1');
  const auto = h.attachSxtagAuto(sock, { cooldownMs: 0, download: async () => webp });
  const stickerMsg = (id, extra = {}) => ({
    key: { id, remoteJid: '123@g.us', participant: '999@s.whatsapp.net', fromMe: false },
    message: { stickerMessage: { fileSha256: hash, ...extra } }
  });
  assert.strictEqual(auto.get('123@g.us'), null);
  auto.set('123@g.us', stickerMsg('SET1'));
  assert.strictEqual(auto.get('123@g.us'), hash.toString('base64'));
  assert.strictEqual(h.stickerHash(stickerMsg('X')), hash.toString('base64'));
  // non-admin member sends the set sticker -> tagged copy
  await sock.listeners['messages.upsert']({ messages: [stickerMsg('M1')] });
  assert.strictEqual(sock.sent.length, 1);
  assert.strictEqual(sock.sent[0].content.mentionAll, true);
  assert.ok(Buffer.isBuffer(sock.sent[0].content.sticker));
  // already-tagged copy never re-fires
  const tagged = stickerMsg('M2', { contextInfo: { nonJidMentions: 1 } });
  assert.strictEqual(h.isMentionAll(tagged), true);
  await sock.listeners['messages.upsert']({ messages: [tagged] });
  assert.strictEqual(sock.sent.length, 1);
  // a different sticker does nothing; clear stops it entirely
  const other = { key: { id: 'M3', remoteJid: '123@g.us' },
    message: { stickerMessage: { fileSha256: Buffer.from('other') } } };
  await sock.listeners['messages.upsert']({ messages: [other] });
  assert.strictEqual(sock.sent.length, 1);
  assert.strictEqual(auto.clear('123@g.us'), true);
  await sock.listeners['messages.upsert']({ messages: [stickerMsg('M4')] });
  assert.strictEqual(sock.sent.length, 1);
  auto.dispose();
  assert.strictEqual(auto.disposed, true);
});
