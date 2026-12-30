'use strict';
const helpers = require('./lib/helpers');

function loadBaileys() {
  return require('@whiskeysockets/baileys');
}

/**
 * Create a WhatsApp socket.
 * Extra primacy options (stripped before passing to Baileys):
 *   primacy: { viewOnceCapture: true | {cache,max,onCapture,download,viewOnceOnly} }
 * The socket gains sock.primacy = { ...helpers bound to sock, vvCache }.
 */
function makeWASocket(config = {}) {
  const { primacy, ...baileysConfig } = config || {};
  const baileys = loadBaileys();
  const make = baileys.default || baileys.makeWASocket;
  if (typeof make !== 'function') throw new Error('Baileys makeWASocket not found');
  const sock = make(baileysConfig);
  sock.primacy = {
    sendSticker: (jid, sticker, opts) => helpers.sendSticker(sock, jid, sticker, opts),
    react: (jid, key, text) => helpers.react(sock, jid, key, text),
    setGroupWallpaper: (jid, image, opts) => helpers.setGroupWallpaper(sock, jid, image, opts),
    resetGroupWallpaper: (jid) => helpers.resetGroupWallpaper(sock, jid),
    sendGroupStatus: (jid, content, audience) => helpers.sendGroupStatus(sock, jid, content, audience)
  };
  if (primacy?.viewOnceCapture) {
    const opts = primacy.viewOnceCapture === true ? {} : primacy.viewOnceCapture;
    const capture = helpers.attachViewOnceCapture(sock, opts);
    sock.primacy.vvCache = capture.cache;
    sock.primacy.getCaptured = capture.get;
  }
  return sock;
}

module.exports = {
  makeWASocket,
  default: makeWASocket,
  loadBaileys,
  ...helpers,
  // Lazy pass-throughs so `const { useMultiFileAuthState } = require('primacy-baileys')` works.
  get useMultiFileAuthState() { return loadBaileys().useMultiFileAuthState; },
  get DisconnectReason() { return loadBaileys().DisconnectReason; },
  get downloadMediaMessage() { return loadBaileys().downloadMediaMessage; },
  get fetchLatestBaileysVersion() { return loadBaileys().fetchLatestBaileysVersion; }
};
