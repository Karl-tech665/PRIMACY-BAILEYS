'use strict';
const fs = require('fs');

class UnsupportedError extends Error {
  constructor(feature, detail) {
    super(`${feature} is not supported by the installed Baileys/WhatsApp client${detail ? `: ${detail}` : ''}`);
    this.name = 'UnsupportedError';
    this.code = 'ERR_PRIMACY_UNSUPPORTED';
    this.feature = feature;
  }
}
class ValidationError extends TypeError {
  constructor(message) { super(message); this.name='ValidationError'; this.code='ERR_PRIMACY_VALIDATION'; }
}
function assertSock(sock){ if(!sock||typeof sock.sendMessage!=='function') throw new ValidationError('sock.sendMessage is required'); }
function assertJid(jid, group=false){
  if(typeof jid!=='string'||!/^[0-9A-Za-z._-]+@(s\.whatsapp\.net|g\.us|lid|newsletter|broadcast)$/.test(jid))
    throw new ValidationError('valid WhatsApp JID is required');
  if(group && !jid.endsWith('@g.us')) throw new ValidationError('groupJid must be a group JID');
  return jid;
}
function positive(n, fallback, name){
  if(n===undefined) return fallback;
  if(!Number.isFinite(n)||n<=0) throw new ValidationError(`${name} must be a positive number`);
  return n;
}
async function withTimeout(promise, timeoutMs, label='operation'){
  let timer;
  try{
    return await Promise.race([Promise.resolve(promise), new Promise((_,rej)=>{
      timer=setTimeout(()=>{ const e=new Error(`${label} timed out after ${timeoutMs}ms`); e.code='ERR_PRIMACY_TIMEOUT'; rej(e); }, timeoutMs);
      if(timer.unref) timer.unref();
    })]);
  } finally { clearTimeout(timer); }
}
async function fetchBuffer(url, maxBytes, timeoutMs){
  const ctrl = typeof AbortController!=='undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(()=>ctrl.abort(), timeoutMs) : null;
  try{
    const res = await fetch(url, ctrl?{signal:ctrl.signal}:undefined);
    if(!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
    const len = Number(res.headers?.get?.('content-length')||0);
    if(len>maxBytes) throw new ValidationError(`download exceeds maxBytes (${maxBytes})`);
    if(res.body?.getReader){
      const reader=res.body.getReader(); const chunks=[]; let total=0;
      for(;;){ const {done,value}=await reader.read(); if(done)break; total+=value.length;
        if(total>maxBytes){ try{await reader.cancel();}catch(_){} throw new ValidationError(`download exceeds maxBytes (${maxBytes})`); }
        chunks.push(Buffer.from(value)); }
      return Buffer.concat(chunks,total);
    }
    const buf=Buffer.from(await res.arrayBuffer());
    if(buf.length>maxBytes) throw new ValidationError(`download exceeds maxBytes (${maxBytes})`);
    return buf;
  } finally { if(timer) clearTimeout(timer); }
}
async function toBuffer(input, opts={}){
  const maxBytes=positive(opts.maxBytes, 5*1024*1024,'maxBytes');
  const timeoutMs=positive(opts.timeoutMs, 30000,'timeoutMs');
  let buf;
  if(Buffer.isBuffer(input)) buf=input;
  else if(typeof input==='string' && /^https?:\/\//i.test(input)) buf=await fetchBuffer(input,maxBytes,timeoutMs);
  else if(typeof input==='string'){
    const st=await fs.promises.stat(input);
    if(!st.isFile()) throw new ValidationError('file path must be a file');
    if(st.size>maxBytes) throw new ValidationError(`file exceeds maxBytes (${maxBytes})`);
    buf=await withTimeout(fs.promises.readFile(input),timeoutMs,'file read');
  }
  else if(input && typeof input==='object' && input.url) return toBuffer(input.url,opts);
  else if(input && typeof input==='object' && input.path) return toBuffer(input.path,opts);
  else throw new ValidationError('expected Buffer, file path, or http(s) URL');
  if(!buf.length) throw new ValidationError('empty media buffer');
  if(buf.length>maxBytes) throw new ValidationError(`media exceeds maxBytes (${maxBytes})`);
  return buf;
}
async function cleanupTemp(input, opts){
  const p = opts?.tempPath || (input&&typeof input==='object'&&(input.tempPath||(opts?.cleanupTemp&&input.path)));
  if(p) { try{ await fs.promises.unlink(p); }catch(_){} }
}
function assertSupported(sock, feature, opts={}){
  const caps = sock?.primacyCapabilities || opts.capabilities;
  if(caps && caps[feature]===false) throw new UnsupportedError(feature);
  if(opts.requireSupported && !(caps && caps[feature]===true)){
    // Try proto feature-detect; absence of proof is not proof when required.
    let detected=false;
    try{
      const b=require('@whiskeysockets/baileys');
      const fields=b.proto?.Message?.fields||b.proto?.WebMessageInfo?.fields||{};
      detected = feature==='chatTheme' ? !!fields.chatTheme : feature==='groupStatus' ? !!fields.groupStatusMessageV2 : false;
    }catch(_){}
    if(!detected) throw new UnsupportedError(feature,'support could not be verified; pass capabilities:{'+feature+':true} only after live testing');
  }
}
async function sendSticker(sock,jid,sticker,opts={}){
  assertSock(sock); assertJid(jid, !!opts.mentionAll);
  const timeoutMs=positive(opts.timeoutMs,30000,'timeoutMs');
  try{
    const buf=await toBuffer(sticker,{maxBytes:positive(opts.maxBytes,2*1024*1024,'maxBytes'),timeoutMs});
    const isWebp=buf.length>12&&buf.toString('ascii',0,4)==='RIFF'&&buf.toString('ascii',8,12)==='WEBP';
    if(!isWebp && !opts.allowNonWebp) throw new ValidationError('sticker must be WebP (RIFF/WEBP); pass allowNonWebp to override');
    const content={sticker:buf,...(opts.mentionAll?{mentionAll:true}:{})};
    return await withTimeout(sock.sendMessage(jid,content,opts.quoted?{quoted:opts.quoted}:{}),timeoutMs,'sendSticker');
  } finally { await cleanupTemp(sticker,opts); }
}
async function react(sock,jid,key,text='❤️',opts={}){
  assertSock(sock); assertJid(jid);
  if(!key||typeof key!=='object'||!key.id) throw new ValidationError('message key with id is required');
  if(text===null) text='';
  if(typeof text!=='string'||text.length>16) throw new ValidationError('reaction text must be a short emoji string, or empty to remove');
  return withTimeout(sock.sendMessage(jid,{react:{text,key}}),positive(opts.timeoutMs,30000,'timeoutMs'),'react');
}
const sendReaction=react;
const removeReaction=(sock,jid,key,opts)=>react(sock,jid,key,'',opts);

async function setGroupWallpaper(sock,jid,image,opts={}){
  assertSock(sock); assertJid(jid); assertSupported(sock,'chatTheme',opts);
  const timeoutMs=positive(opts.timeoutMs,30000,'timeoutMs');
  if(opts.dim!==undefined && (!Number.isFinite(opts.dim)||opts.dim<0||opts.dim>1)) throw new ValidationError('dim must be between 0 and 1');
  try{
    const buf=await toBuffer(image,{maxBytes:positive(opts.maxBytes,5*1024*1024,'maxBytes'),timeoutMs});
    return await withTimeout(sock.sendMessage(jid,{chatTheme:{
      colorScheme:opts.colorScheme||'Default-Blue@Minimal',
      wallpaper:{type:'custom',image:buf,dim:opts.dim??0}
    }}),timeoutMs,'setGroupWallpaper');
  } finally { await cleanupTemp(image,opts); }
}
async function resetGroupWallpaper(sock,jid,opts={}){
  assertSock(sock); assertJid(jid); assertSupported(sock,'chatTheme',opts);
  return withTimeout(sock.sendMessage(jid,{chatTheme:false}),positive(opts.timeoutMs,30000,'timeoutMs'),'resetGroupWallpaper');
}
const setChatWallpaper=setGroupWallpaper, resetChatWallpaper=resetGroupWallpaper;

async function sendGroupStatus(sock,groupJid,content,participantJids=[],opts={}){
  assertSock(sock); assertJid(groupJid,true); assertSupported(sock,'groupStatus',opts);
  if(!content||typeof content!=='object'||Array.isArray(content)||!Object.keys(content).length)
    throw new ValidationError('group status content object is required');
  if(!Array.isArray(participantJids)) throw new ValidationError('participantJids must be an array');
  const timeoutMs=positive(opts.timeoutMs,30000,'timeoutMs');
  let audience=[...new Set(participantJids.filter(Boolean).map(j=>assertJid(j)))];
  if(!audience.length && typeof sock.groupMetadata==='function'){
    const meta=await withTimeout(sock.groupMetadata(groupJid),timeoutMs,'groupMetadata');
    audience=[...new Set((meta.participants||[]).map(p=>p.id||p.jid).filter(Boolean))];
  }
  if(audience.length>positive(opts.maxAudience,1024,'maxAudience')) throw new ValidationError('group status audience exceeds maxAudience');
  return withTimeout(sock.sendMessage(groupJid,content,{groupStatus:true,statusJidList:audience}),timeoutMs,'sendGroupStatus');
}
function unwrapMessage(message){
  let m=message||{};
  for(let i=0;i<8;i++){
    const inner=m.deviceSentMessage?.message||m.ephemeralMessage?.message||m.viewOnceMessage?.message||
      m.viewOnceMessageV2?.message||m.viewOnceMessageV2Extension?.message||m.documentWithCaptionMessage?.message;
    if(!inner)break; m=inner;
  } return m;
}
function isViewOnce(message){
  const m=message||{};
  if(m.viewOnceMessage||m.viewOnceMessageV2||m.viewOnceMessageV2Extension)return true;
  const inner=unwrapMessage(m); const media=inner.imageMessage||inner.videoMessage||inner.audioMessage;
  return !!(media&&media.viewOnce);
}
function findMedia(message){
  const inner=unwrapMessage(message);
  for(const type of ['imageMessage','videoMessage','audioMessage','documentMessage','stickerMessage'])
    if(inner[type])return{type,node:inner[type],message:inner};
  return null;
}
/** Off by default: only attaches when explicitly called / primacy.viewOnceCapture set. Bounded entries/bytes/TTL. */
function attachViewOnceCapture(sock,opts={}){
  if(!sock?.ev?.on) throw new ValidationError('sock.ev.on is required');
  const cache=opts.cache||new Map();
  const max=Math.floor(positive(opts.max,200,'max'));
  const maxBytes=positive(opts.maxBytes,50*1024*1024,'maxBytes');
  const maxEntryBytes=positive(opts.maxEntryBytes,16*1024*1024,'maxEntryBytes');
  const ttlMs=positive(opts.ttlMs,30*60*1000,'ttlMs');
  const timeoutMs=positive(opts.timeoutMs,30000,'timeoutMs');
  let disposed=false,totalBytes=0;
  const entryBytes=e=>e?.buffer?.length||0;
  function prune(now=Date.now()){
    for(const [id,e] of cache){ if(now-(e.at||0)>ttlMs){ totalBytes-=entryBytes(e); cache.delete(id); } }
    while(cache.size>max||totalBytes>maxBytes){
      const first=cache.keys().next().value; if(first===undefined)break;
      totalBytes-=entryBytes(cache.get(first)); cache.delete(first);
    }
    if(totalBytes<0)totalBytes=0;
  }
  const handler=async(event)=>{
    if(disposed)return;
    const messages=event?.messages||(Array.isArray(event)?event:[]);
    for(const msg of messages){
      if(disposed)break;
      try{
        if(!msg?.key?.id||!msg.message)continue;
        const media=findMedia(msg.message); if(!media)continue;
        const vo=isViewOnce(msg.message);
        if(opts.viewOnceOnly&&!vo)continue;
        let buffer=null,error=null;
        try{
          const dl = typeof opts.download==='function' ? opts.download(msg,media)
            : require('@whiskeysockets/baileys').downloadMediaMessage(msg,'buffer',{},
                {logger:undefined,reuploadRequest:sock.updateMediaMessage?.bind(sock)});
          buffer=await withTimeout(dl,timeoutMs,'view-once download');
          if(buffer&&buffer.length>maxEntryBytes){ error=new ValidationError('captured media exceeds maxEntryBytes'); buffer=null; }
        }catch(e){error=e;}
        const entry={id:msg.key.id,chat:msg.key.remoteJid,participant:msg.key.participant||null,
          fromMe:!!msg.key.fromMe,viewOnce:vo,type:media.type,hasUrl:!!media.node.url,
          hasDirectPath:!!media.node.directPath,hasMediaKey:!!media.node.mediaKey,
          buffer,error,message:msg,at:Date.now()};
        if(cache.has(entry.id)) totalBytes-=entryBytes(cache.get(entry.id));
        cache.set(entry.id,entry); totalBytes+=entryBytes(entry); prune();
        if(typeof opts.onCapture==='function')opts.onCapture(entry);
      }catch(_){}
    }
  };
  sock.ev.on('messages.upsert',handler);
  function detach(){
    if(disposed)return; disposed=true;
    try{ sock.ev.off?.('messages.upsert',handler); }catch(_){}
    try{ sock.ev.removeListener?.('messages.upsert',handler); }catch(_){}
  }
  function dispose(){ detach(); cache.clear(); totalBytes=0; }
  return {cache,handler,detach,dispose,
    get:(id)=>{ prune(); return cache.get(id)||null; },
    get disposed(){return disposed;}};
}

/* ---- Baileys 7.4.0 helpers (primacy-baileys 0.2.0) ----
 * chatTheme, in-chat forms, payment buttons and quiz polls are
 * native in Baileys 7.4.0. Every helper validates input, bounds
 * the send with a timeout, and never claims WhatsApp applied
 * anything beyond the send resolving. On older Baileys the
 * unknown content may resolve without rendering, so callers
 * that need proof should feature-detect with capabilities(). */
function capabilities(baileys) {
  let b = baileys;
  if (!b) { try { b = require('@whiskeysockets/baileys'); } catch (_) { b = {}; } }
  return {
    chatTheme: typeof b.getChatThemeChange === 'function',
    form: true, // interactive form content; rendering is client-side
    paymentButtons: true,
    quizPoll: true,
    rawMessage: true,
    sqliteAuthStore: typeof b.openSqliteAuthStore === 'function',
    postgresAuthStore: typeof b.openPostgresAuthStore === 'function',
    mentionAll: true,
    xtag: true, // native @all + mentionAll; own-name rendering is client-side
    sxtag: true
  };
}
const CHAT_THEME_SCHEMES = ['Default','WhatsApp-Green','Royal-Blue','Pearl-Indigo','Dark-Cerulean',
  'Tyrian-Purple','Dune-Mono','Sunset-Orange','Charcoal-Green','Merino-Teal','Persian-Plum',
  'Brown','Cream','Emerald','Lemon','Lime','Pink','Red','Sunrise-Orange','Warm-Yellow',
  'Sky-Blue','Default-Mono'];
async function sendChatTheme(sock, jid, theme, opts = {}) {
  assertSock(sock); assertJid(jid); assertSupported(sock, 'chatTheme', opts);
  if (theme !== false && (!theme || typeof theme !== 'object' || (!theme.colorScheme && !theme.wallpaper)))
    throw new ValidationError('chatTheme needs colorScheme and/or wallpaper, or false to reset');
  return withTimeout(sock.sendMessage(jid, { chatTheme: theme }),
    positive(opts.timeoutMs, 30000, 'timeoutMs'), 'sendChatTheme');
}
const resetChatTheme = (sock, jid, opts) => sendChatTheme(sock, jid, false, opts);
/* In-chat form (Baileys 7.4 interactive form). steps follow
 * FormOptions: 1-3 steps of choice/pills/text. */
async function sendForm(sock, jid, form, opts = {}) {
  assertSock(sock); assertJid(jid);
  if (!form || typeof form !== 'object' || !Array.isArray(form.steps) || !form.steps.length || form.steps.length > 3)
    throw new ValidationError('form.steps must hold 1 to 3 steps');
  const body = String(opts.body || form.body || 'PRIMACY FORM').slice(0, 1024);
  const button = String(form.button || 'Open form').slice(0, 64);
  return withTimeout(sock.sendMessage(jid, {
    interactive: { body, ...(opts.footer ? { footer: String(opts.footer).slice(0, 256) } : {}),
      form: { button, steps: form.steps } }
  }), positive(opts.timeoutMs, 30000, 'timeoutMs'), 'sendForm');
}
/* Payment-link button (Baileys 7.4 review_and_pay / payment_link).
 * This only shows a button opening the owner's own payment page;
 * it does not collect or move money itself. */
async function sendPaymentLink(sock, jid, link, opts = {}) {
  assertSock(sock); assertJid(jid);
  const url = String(link?.url || link || '');
  if (!/^https:\/\/[^\s]+$/i.test(url)) throw new ValidationError('payment link must be an https URL');
  const total = link?.total ?? opts.total;
  if (total !== undefined && (!Number.isInteger(total) || total <= 0))
    throw new ValidationError('total must be a positive integer in hundredths (4990 = 49.90)');
  const currency = String(link?.currency || opts.currency || 'KES').toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new ValidationError('currency must be a 3-letter code');
  const button = { type: 'review_and_pay', methods: [{ type: 'payment_link', url }], currency,
    ...(total !== undefined ? { total } : {}),
    ...(link?.note || opts.note ? { note: String(link?.note || opts.note).slice(0, 256) } : {}) };
  return withTimeout(sock.sendMessage(jid, {
    interactive: { body: String(opts.body || 'PRIMACY PAYMENT').slice(0, 1024),
      ...(opts.footer ? { footer: String(opts.footer).slice(0, 256) } : {}),
      nativeFlow: { buttons: [button] } }
  }), positive(opts.timeoutMs, 30000, 'timeoutMs'), 'sendPaymentLink');
}
/* Quiz poll: correctAnswer must match one of values exactly. */
async function sendQuiz(sock, jid, quiz, opts = {}) {
  assertSock(sock); assertJid(jid);
  const name = String(quiz?.name || quiz?.question || '').trim();
  const values = (quiz?.values || quiz?.options || []).map(v => String(v).trim()).filter(Boolean);
  const correctAnswer = String(quiz?.correctAnswer || '').trim();
  if (!name) throw new ValidationError('quiz question is required');
  if (values.length < 2 || values.length > 12) throw new ValidationError('quiz needs 2 to 12 options');
  if (new Set(values.map(v => v.toLowerCase())).size !== values.length)
    throw new ValidationError('quiz options must be different');
  if (!values.includes(correctAnswer)) throw new ValidationError('correctAnswer must match one option exactly');
  return withTimeout(sock.sendMessage(jid, { poll: { name, values, selectableCount: 1, correctAnswer } }),
    positive(opts.timeoutMs, 30000, 'timeoutMs'), 'sendQuiz');
}

/* ---- xtag / sxtag: native @all tagging (PRIMACY fix116-123) ----
 * WhatsApp's native mention-all is the exact lowercase token
 * `@all` plus `mentionAll:true` (Baileys sets
 * contextInfo.nonJidMentions). Each member then sees their OWN
 * name/tag; there is no member list. Two things break it, both
 * learned live in PRIMACY: upper-casing the token (`@ALL` is
 * plain text) and sending a hidden `mentions` list alongside
 * mentionAll (not the native form). These helpers therefore
 * send mentionAll ONLY — never a mentions array — and never
 * transform the token. No admin check lives here: who may tag
 * is the caller's policy (PRIMACY allows every member). */
async function sendXtag(sock, groupJid, text, opts = {}) {
  assertSock(sock); assertJid(groupJid, true);
  if (text && typeof text === 'object') { opts = text; text = opts.text || ''; }
  let note = String(text || '').trim();
  note = note.replace(/^@all\b\s*/i, '').trim(); // token is added exactly once, lowercase
  if (note.length > 4096) throw new ValidationError('xtag text is too long');
  const content = { text: note ? `@all ${note}` : '@all', mentionAll: true };
  return withTimeout(sock.sendMessage(groupJid, content, opts.quoted ? { quoted: opts.quoted } : {}),
    positive(opts.timeoutMs, 30000, 'timeoutMs'), 'sendXtag');
}
/* Sticker xtag: looks like just a sticker, tags everyone.
 * The tag lives on this message, not in the sticker file:
 * saving to a pack and re-sending loses it, forwarding the
 * tagged message kept it in PRIMACY's live test. */
async function sendSxtag(sock, groupJid, sticker, opts = {}) {
  assertSock(sock); assertJid(groupJid, true);
  return sendSticker(sock, groupJid, sticker, { ...opts, mentionAll: true });
}
const sendStickerXtag = sendSxtag;
/* Normalise a sticker fileSha256 (Buffer/Uint8Array/base64/
 * {type:'Buffer',data:[...]}) to a base64 string, or null. */
function normalizeHash(value) {
  if (!value) return null;
  if (Buffer.isBuffer(value)) return value.length ? value.toString('base64') : null;
  if (value instanceof Uint8Array) return value.length ? Buffer.from(value).toString('base64') : null;
  if (Array.isArray(value)) return value.length ? Buffer.from(value).toString('base64') : null;
  if (typeof value === 'object' && Array.isArray(value.data)) return normalizeHash(value.data);
  if (typeof value === 'string' && value.trim()) return value.trim();
  return null;
}
/* Hash identifying a sticker, from a full message, a message
 * body, a sticker node, or a raw hash. Used to recognise the
 * same sticker when it is sent again (set-sticker auto-tag). */
function stickerHash(input) {
  if (!input) return null;
  const direct = normalizeHash(input);
  if (direct && typeof input !== 'object') return direct;
  const body = unwrapMessage(input.message || input);
  const node = body.stickerMessage || input.stickerMessage || input;
  return normalizeHash(node?.fileSha256 || node?.fileSha256Hash || input.fileSha256);
}
function isMentionAll(message) {
  const body = unwrapMessage(message?.message || message);
  for (const node of Object.values(body || {})) {
    const ctx = node && typeof node === 'object' ? node.contextInfo : null;
    if (!ctx) continue;
    const v = ctx.nonJidMentions;
    if (v === true || (typeof v === 'number' && v !== 0) || (Array.isArray(v) && v.length)) return true;
    if (Array.isArray(ctx.mentionedJid) && ctx.mentionedJid.some(j => j === 'all' || j === '@all')) return true;
  }
  return false;
}
/* Set-sticker auto-tag (PRIMACY .setsxtag): set one sticker per
 * group; whenever ANY member sends that same sticker in the
 * group, it is re-sent with native mentionAll — no command, no
 * forwarding. The original sticker still shows; the tagged copy
 * follows. Loop guards: already-tagged copies never re-fire,
 * own sent ids are remembered (bounded), per-group cooldown.
 * opts: { store:Map, cooldownMs=5000, download(msg)->Buffer,
 *         onTrigger({groupJid,msg,result}), onError(err,msg) } */
function attachSxtagAuto(sock, opts = {}) {
  if (!sock?.ev?.on) throw new ValidationError('sock.ev.on is required');
  assertSock(sock);
  const store = opts.store || new Map();
  const cooldownMs = opts.cooldownMs === undefined ? 5000 : opts.cooldownMs;
  if (!Number.isFinite(cooldownMs) || cooldownMs < 0) throw new ValidationError('cooldownMs must be >= 0');
  const timeoutMs = positive(opts.timeoutMs, 30000, 'timeoutMs');
  const lastFire = new Map(), sentIds = new Set();
  let disposed = false;
  const set = (groupJid, messageOrHash) => {
    assertJid(groupJid, true);
    const hash = stickerHash(messageOrHash);
    if (!hash) throw new ValidationError('could not read sticker hash; reply to a sticker');
    store.set(groupJid, hash); return hash;
  };
  const clear = (groupJid) => { assertJid(groupJid, true); return store.delete(groupJid); };
  const get = (groupJid) => store.get(groupJid) || null;
  const handler = async (event) => {
    if (disposed) return;
    const messages = event?.messages || (Array.isArray(event) ? event : []);
    for (const msg of messages) {
      if (disposed) break;
      try {
        const groupJid = msg?.key?.remoteJid;
        if (!groupJid?.endsWith('@g.us') || !msg.message) continue;
        const wanted = store.get(groupJid);
        if (!wanted) continue;
        const hash = stickerHash(msg);
        if (!hash || hash !== wanted) continue;
        if (isMentionAll(msg) || sentIds.has(msg.key.id)) continue; // never re-fire a tagged copy
        const now = Date.now();
        if (now - (lastFire.get(groupJid) || 0) < cooldownMs) continue;
        lastFire.set(groupJid, now);
        const dl = typeof opts.download === 'function' ? opts.download(msg)
          : require('@whiskeysockets/baileys').downloadMediaMessage(msg, 'buffer', {},
              { logger: undefined, reuploadRequest: sock.updateMediaMessage?.bind(sock) });
        const buffer = await withTimeout(dl, timeoutMs, 'sxtag sticker download');
        const result = await sendSxtag(sock, groupJid, buffer, { timeoutMs });
        if (result?.key?.id) {
          sentIds.add(result.key.id);
          if (sentIds.size > 200) sentIds.delete(sentIds.values().next().value);
        }
        if (typeof opts.onTrigger === 'function') opts.onTrigger({ groupJid, msg, result });
      } catch (e) { if (typeof opts.onError === 'function') opts.onError(e, msg); }
    }
  };
  sock.ev.on('messages.upsert', handler);
  function detach() {
    if (disposed) return; disposed = true;
    try { sock.ev.off?.('messages.upsert', handler); } catch (_) {}
    try { sock.ev.removeListener?.('messages.upsert', handler); } catch (_) {}
  }
  function dispose() { detach(); lastFire.clear(); sentIds.clear(); }
  return { store, handler, set, clear, get, detach, dispose, get disposed() { return disposed; } };
}

module.exports={UnsupportedError,ValidationError,sendSticker,react,sendReaction,removeReaction,
  sendXtag,sendSxtag,sendStickerXtag,stickerHash,isMentionAll,attachSxtagAuto,
  capabilities,CHAT_THEME_SCHEMES,sendChatTheme,resetChatTheme,sendForm,sendPaymentLink,sendQuiz,
  setGroupWallpaper,resetGroupWallpaper,setChatWallpaper,resetChatWallpaper,sendGroupStatus,
  unwrapMessage,isViewOnce,findMedia,attachViewOnceCapture,toBuffer,withTimeout,assertJid};
