'use strict';
const helpers=require('./lib/helpers');
function loadBaileys(){ return require('@whiskeysockets/baileys'); }
function makeWASocket(config={}){
  const {primacy,...baileysConfig}=config||{};
  const baileys=loadBaileys();
  const make=baileys.default||baileys.makeWASocket;
  if(typeof make!=='function') throw new helpers.UnsupportedError('makeWASocket','peer @whiskeysockets/baileys does not export it');
  const sock=make(baileysConfig);
  let capture=null, sxtagAuto=null;
  sock.primacy={
    sendSticker:(jid,sticker,opts)=>helpers.sendSticker(sock,jid,sticker,opts),
    react:(jid,key,text,opts)=>helpers.react(sock,jid,key,text,opts),
    removeReaction:(jid,key,opts)=>helpers.removeReaction(sock,jid,key,opts),
    setGroupWallpaper:(jid,image,opts)=>helpers.setGroupWallpaper(sock,jid,image,opts),
    resetGroupWallpaper:(jid,opts)=>helpers.resetGroupWallpaper(sock,jid,opts),
    sendGroupStatus:(jid,content,audience,opts)=>helpers.sendGroupStatus(sock,jid,content,audience,opts),
    sendChatTheme:(jid,theme,opts)=>helpers.sendChatTheme(sock,jid,theme,opts),
    resetChatTheme:(jid,opts)=>helpers.resetChatTheme(sock,jid,opts),
    sendForm:(jid,form,opts)=>helpers.sendForm(sock,jid,form,opts),
    sendPaymentLink:(jid,link,opts)=>helpers.sendPaymentLink(sock,jid,link,opts),
    sendQuiz:(jid,quiz,opts)=>helpers.sendQuiz(sock,jid,quiz,opts),
    // Native @all tagging: each member sees their own name, no list.
    sendXtag:(groupJid,text,opts)=>helpers.sendXtag(sock,groupJid,text,opts),
    sendSxtag:(groupJid,sticker,opts)=>helpers.sendSxtag(sock,groupJid,sticker,opts),
    stickerHash:helpers.stickerHash,
    isMentionAll:helpers.isMentionAll,
    // Set-sticker auto-tag is OFF by default; enable explicitly.
    attachSxtagAuto:(opts={})=>{
      if(sxtagAuto) sxtagAuto.dispose();
      sxtagAuto=helpers.attachSxtagAuto(sock,opts);
      sock.primacy.sxtagStore=sxtagAuto.store;
      return sxtagAuto;
    },
    capabilities:()=>helpers.capabilities(loadBaileys()),
    // View-once capture is OFF by default; enable explicitly.
    attachViewOnceCapture:(opts={})=>{
      if(capture) capture.dispose();
      capture=helpers.attachViewOnceCapture(sock,opts);
      sock.primacy.vvCache=capture.cache;
      sock.primacy.getCaptured=capture.get;
      return capture;
    },
    detach:()=>{ if(capture)capture.detach(); if(sxtagAuto)sxtagAuto.detach(); },
    dispose:()=>{ if(capture)capture.dispose(); capture=null; sock.primacy.vvCache=null; sock.primacy.getCaptured=null;
      if(sxtagAuto)sxtagAuto.dispose(); sxtagAuto=null; sock.primacy.sxtagStore=null; }
  };
  if(primacy?.viewOnceCapture){
    const opts=primacy.viewOnceCapture===true?{}:primacy.viewOnceCapture;
    sock.primacy.attachViewOnceCapture(opts);
  }
  if(primacy?.sxtagAuto){
    const opts=primacy.sxtagAuto===true?{}:primacy.sxtagAuto;
    sock.primacy.attachSxtagAuto(opts);
  }
  return sock;
}
module.exports={makeWASocket,default:makeWASocket,loadBaileys,...helpers,
  get useMultiFileAuthState(){return loadBaileys().useMultiFileAuthState;},
  get DisconnectReason(){return loadBaileys().DisconnectReason;},
  get downloadMediaMessage(){return loadBaileys().downloadMediaMessage;},
  get fetchLatestBaileysVersion(){return loadBaileys().fetchLatestBaileysVersion;},
  get openSqliteAuthStore(){return loadBaileys().openSqliteAuthStore;},
  get openPostgresAuthStore(){return loadBaileys().openPostgresAuthStore;},
  get getChatThemeChange(){return loadBaileys().getChatThemeChange;},
  get getInteractiveResponse(){return loadBaileys().getInteractiveResponse;}};
