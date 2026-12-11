'use strict';
const BASE=self.registration.scope;
const CACHE='kura-test:'+BASE+':1';
const assets=['index.html','style.css','app.js','vault.js','app.webmanifest','icon.png','icon512.png'].map(p=>new URL(p,BASE).href);
self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(assets);await self.skipWaiting()})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('kura-test:'+BASE+':')&&k!==CACHE)await caches.delete(k);await self.clients.claim()})()));
self.addEventListener('fetch',e=>{
 const url=e.request.url;
 if(e.request.method!=='GET'||!url.startsWith(BASE))return;
 const path=e.request.mode==='navigate'?assets[0]:url;
 if(!assets.includes(path))return;
 e.respondWith((async()=>{const cache=await caches.open(CACHE);const hit=await cache.match(path);return hit||Response.error()})());
});
