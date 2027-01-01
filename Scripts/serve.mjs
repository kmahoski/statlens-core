import { createServer } from 'node:http'
import { createReadStream, statSync } from 'node:fs'
import { resolve, extname } from 'node:path'
const dir = resolve('out')
const types = {
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.txt': 'text/plain',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
}
createServer((req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    const path = resolve(dir, '.' + (pathname === '/' ? '/index.html' : pathname))
    if (!path.startsWith(dir + '/') || !statSync(path).isFile()) throw Error()
    res.writeHead(200, {
      'Content-Type': types[extname(path)] ?? 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'",
    })
    createReadStream(path).pipe(res)
  } catch {
    res.writeHead(404)
    res.end('Not found')
  }
}).listen(Number(process.env.PORT || 3000), '0.0.0.0', () => console.log('StatLens Core is ready'))
