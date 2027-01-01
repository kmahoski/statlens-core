import { readdirSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
const assets = readdirSync('out', { recursive: true })
  .filter((p) => /\.(js|css|woff2|ttf|svg|webmanifest|png)$/.test(p) && p !== 'sw.js')
  .map((p) => '/' + p)
assets.push('/', '/index.html')
writeFileSync(
  'out/sw.js',
  `
const key='statlens-${randomUUID()}'
const assets=${JSON.stringify(assets)}
self.addEventListener('install',event=>event.waitUntil(caches.open(key).then(cache=>cache.addAll(assets)).then(()=>self.skipWaiting())))
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('statlens-')&&k!==key).map(k=>caches.delete(k)))).then(()=>self.clients.claim())))
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url)
 if(event.request.method==='GET'&&url.origin===self.location.origin&&assets.includes(url.pathname))event.respondWith(caches.open(key).then(cache=>cache.match(url.pathname)).then(r=>r||fetch(event.request)))
})
`,
)
console.log('Offline cache manifest:', assets.length, 'files')
