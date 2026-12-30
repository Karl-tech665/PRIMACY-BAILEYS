'use strict';
const fs = require('fs');

function assertSock(sock) {
  if (!sock || typeof sock.sendMessage !== 'function') throw new TypeError('sock.sendMessage is required');
}
async function toBuffer(input) {
  if (Buffer.isBuffer(input)) return input;
  if (typeof input === 'string' && /^https?:\/\//i.test(input)) {
    const res = await fetch(input);
    if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
  if (typeof input === 'string') return fs.promises.readFile(input);
  if (input && typeof input === 'object' && input.url) return toBuffer(input.url);
  throw new TypeError('expected Buffer, file path, or http(s) URL');
}

async function sendSticker(sock, jid, sticker, opts = {}) {
  assertSock(sock);
  const buf = await toBuffer(sticker);
  return sock.sendMessage(jid, { sticker: buf }, opts.quoted ? { quoted: opts.quoted } : {});
}

async function react(sock, jid, key, text = '❤️') {
  assertSock(sock);
  if (!key || !key.id) throw new TypeError('message key with id is required');
  return sock.sendMessage(jid, { react: { text, key } });
}
const sendReaction = react;

async function setGroupWallpaper(sock, jid, image, opts = {}) {
  assertSock(sock);
  const buf = await toBuffer(image);
  // Official chatTheme content. Some WhatsApp clients roll this out per-account;
  // the returned ack does not prove every phone applied it.
  return sock.sendMessage(jid, {
    chatTheme: {
      colorScheme: opts.colorScheme || 'Default-Blue@Minimal',
      wallpaper: { type: 'custom', image: buf, dim: opts.dim ?? 0 }
    }
  });
}
async function resetGroupWallpaper(sock, jid) {
  assertSock(sock);
  return sock.sendMessage(jid, { chatTheme: false });
}
const setChatWallpaper = setGroupWallpaper;
const resetChatWallpaper = resetGroupWallpaper;

async function sendGroupStatus(sock, groupJid, content, participantJids = []) {
  assertSock(sock);
  if (!/@g\.us$/.test(groupJid || '')) throw new TypeError('groupJid must be a group JID');
  let audience = participantJids;
  if (!audience.length && typeof sock.groupMetadata === 'function') {
    const meta = await sock.groupMetadata(groupJid);
    audience = (meta.participants || []).map(p => p.id || p.jid).filter(Boolean);
  }
  return sock.sendMessage(groupJid, content, { groupStatus: true, statusJidList: audience });
}

function unwrapMessage(message) {
  let m = message || {};
  for (let i = 0; i < 8; i++) {
    const inner =
      m.deviceSentMessage?.message ||
      m.ephemeralMessage?.message ||
      m.viewOnceMessage?.message ||
      m.viewOnceMessageV2?.message ||
      m.viewOnceMessageV2Extension?.message ||
      m.documentWithCaptionMessage?.message;
    if (!inner) break;
    m = inner;
  }
  return m;
}
function isViewOnce(message) {
  const m = message || {};
  if (m.viewOnceMessage || m.viewOnceMessageV2 || m.viewOnceMessageV2Extension) return true;
  const inner = unwrapMessage(m);
  const media = inner.imageMessage || inner.videoMessage || inner.audioMessage;
  return !!(media && media.viewOnce);
}
function findMedia(message) {
  const inner = unwrapMessage(message);
  for (const type of ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage']) {
    if (inner[type]) return { type, node: inner[type], message: inner };
  }
  return null;
}

/**
 * Capture media at arrival (view-once quoted copies are stripped by WhatsApp,
 * so the buffer must be saved when the original arrives).
 * opts: { cache=Map, max=200, onCapture(entry), download(msg)->Buffer, viewOnceOnly=false }
 */
function attachViewOnceCapture(sock, opts = {}) {
  if (!sock?.ev?.on) throw new TypeError('sock.ev.on is required');
  const cache = opts.cache || new Map();
  const max = opts.max || 200;
  const handler = async (event) => {
    const messages = event?.messages || (Array.isArray(event) ? event : []);
    for (const msg of messages) {
      try {
        if (!msg?.key?.id || !msg.message) continue;
        const media = findMedia(msg.message);
        if (!media) continue;
        const vo = isViewOnce(msg.message);
        if (opts.viewOnceOnly && !vo) continue;
        let buffer = null, error = null;
        try {
          if (typeof opts.download === 'function') buffer = await opts.download(msg, media);
          else {
            const baileys = require('@whiskeysockets/baileys');
            buffer = await baileys.downloadMediaMessage(
              msg, 'buffer', {},
              { logger: undefined, reuploadRequest: sock.updateMediaMessage?.bind(sock) }
            );
          }
        } catch (e) { error = e; }
        const entry = {
          id: msg.key.id, chat: msg.key.remoteJid, participant: msg.key.participant || null,
          fromMe: !!msg.key.fromMe, viewOnce: vo, type: media.type,
          hasUrl: !!media.node.url, hasDirectPath: !!media.node.directPath,
          hasMediaKey: !!media.node.mediaKey, buffer, error, message: msg, at: Date.now()
        };
        cache.set(entry.id, entry);
        while (cache.size > max) cache.delete(cache.keys().next().value);
        if (typeof opts.onCapture === 'function') opts.onCapture(entry);
      } catch (_) { /* capture must never break message handling */ }
    }
  };
  sock.ev.on('messages.upsert', handler);
  return { cache, handler, get: (id) => cache.get(id) || null };
}

module.exports = {
  sendSticker, react, sendReaction,
  setGroupWallpaper, resetGroupWallpaper, setChatWallpaper, resetChatWallpaper,
  sendGroupStatus, unwrapMessage, isViewOnce, findMedia, attachViewOnceCapture, toBuffer
};
