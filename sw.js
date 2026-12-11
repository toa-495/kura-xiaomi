'use strict';
const BASE=self.registration.scope;
const CACHE='kura-test:'+BASE+':2.0.0';
const assets=['index.html','style.css','app.js','storage.js','media.js','vault.js','app.webmanifest','icon.png','icon512.png'].map(p=>new URL(p,BASE).href);
self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(assets.map(p=>new Request(p,{cache:'reload'})));await self.skipWaiting()})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('kura-test:'+BASE+':')&&k!==CACHE)await caches.delete(k);await self.clients.claim()})()));
async function play(e,token){
 const client=e.clientId&&await self.clients.get(e.clientId);if(!client)return new Response(null,{status:403});
 const channel=new MessageChannel();
 const msg=await new Promise(resolve=>{const timer=setTimeout(()=>{channel.port1.close();resolve({status:408})},8000);
 channel.port1.onmessage=ev=>{clearTimeout(timer);channel.port1.close();resolve(ev.data)};
 client.postMessage({kind:'media',token,range:e.request.headers.get('Range')},[channel.port2])});
 return new Response(msg.stream||null,{status:msg.status,headers:msg.headers||{'Cache-Control':'no-store'}});
}
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET'||!e.request.url.startsWith(BASE))return;
 const rel=e.request.url.slice(BASE.length);
 if(/^__play\/[0-9a-f-]+$/.test(rel)){e.respondWith(play(e,rel.slice(7)));return}
 const path=e.request.mode==='navigate'?assets[0]:e.request.url;
 if(assets.includes(path))e.respondWith(caches.open(CACHE).then(async c=>await c.match(path)||Response.error()));
});
