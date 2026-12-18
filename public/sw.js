// Keep all records and authenticated responses network-only.
self.addEventListener('fetch', event => {
  if (event.request.mode === 'navigate' && new URL(event.request.url).pathname === '/') {
    event.respondWith(fetch(event.request).catch(() => new Response(
      '<meta name="viewport" content="width=device-width,initial-scale=1"><title>HSF Group OS</title><main style="font:18px system-ui;padding:8vw"><h1>HSF Group OS</h1><p>Connect to the internet to load your records.</p><a href="/">Try again</a></main>',
      {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})));
  }
});