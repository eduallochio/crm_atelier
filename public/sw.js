const CACHE_NAME = 'meu-atelier-v3'

// Recursos estáticos para cache offline
const STATIC_ASSETS = [
  '/login',
  '/favicon-32x32.png',
  '/logo-192.png',
  '/logo-512.png',
  '/apple-icon.png',
  '/manifest.json',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS))
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  )
  self.clients.claim()
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)

  // Não cachear API routes, recursos externos nem pedidos parciais (vídeos
  // pedem pedaços com Range e recebem 206, que o Cache não aceita).
  // Navegação de página inteira (request.mode === 'navigate') também fica de
  // fora: um Service Worker interceptando via fetch() programático uma
  // navegação que envolve um redirect com Set-Cookie (login por senha, ou o
  // /auth/callback do Google trocando o code OAuth por sessão) é um padrão
  // conhecido de perda silenciosa desses cookies — foi exatamente a causa do
  // bug "PKCE code verifier not found" mesmo com o Supabase confirmando
  // sucesso. Cache de assets estáticos (JS/CSS/imagens) continua ativo.
  if (
    request.method !== 'GET' ||
    request.headers.has('range') ||
    request.destination === 'video' ||
    request.destination === 'audio' ||
    request.mode === 'navigate' ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/_next/') ||
    url.origin !== self.location.origin
  ) {
    return
  }

  // Estratégia network-first: tenta rede, cai para cache se offline
  event.respondWith(
    fetch(request)
      .then((response) => {
        // Cacheia respostas bem-sucedidas de páginas
        if (response.status === 200 && response.type === 'basic') {
          const clone = response.clone()
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone))
        }
        return response
      })
      .catch(() => caches.match(request).then((cached) => {
        if (cached) return cached
        // Fallback para offline: redireciona para login
        return caches.match('/login')
      }))
  )
})
