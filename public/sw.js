// Guarda solo los archivos de la propia app. Las llamadas a Google nunca pasan por aquí.
const CACHE = 'cad-v1'
self.addEventListener('install', (e) => {
  self.skipWaiting()
  e.waitUntil((async () => {
    const c = await caches.open(CACHE)
    const html = await (await fetch('./', { cache: 'no-store' })).text()
    const recursos = [...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map((m) => m[1])
    await c.addAll(['./', './config.json', ...recursos])
  })())
})
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())))
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  const fijo = url.pathname.includes('/assets/') // llevan huella en el nombre: no cambian
  e.respondWith((async () => {
    const c = await caches.open(CACHE)
    if (fijo) { const g = await c.match(e.request); if (g) return g }
    try {
      const r = await fetch(e.request)
      if (r.ok) c.put(e.request, r.clone())
      return r
    } catch (err) {
      const g = await c.match(e.request, { ignoreSearch: true }) ?? (e.request.mode === 'navigate' ? await c.match('./') : null)
      if (g) return g
      throw err
    }
  })())
})
