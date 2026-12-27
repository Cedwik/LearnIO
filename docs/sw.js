// Learn I/O hors connexion : garde une copie des fichiers du site dans ce navigateur.
// Seuls les fichiers du site lui-même sont gardés ; rien d'autre n'est demandé à internet.
// Le numéro change à chaque version : l'ancienne copie est alors effacée.
const VERSION = '0.31.0';
const CACHE = 'learnio-' + VERSION;
const BASE = ['./', 'index.html', 'app.js?v=' + VERSION, 'theme.js?v=' + VERSION, 'learnio_core.wasm?v=' + VERSION, 'manifest.webmanifest', 'icone-192.png', 'icone-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE)));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('learnio-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// La page demande d'activer la nouvelle version (bouton « Mettre à jour »)
self.addEventListener('message', (e) => { if (e.data === 'activer') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== self.location.origin) return;
  // Court-Jus loge dans un dossier du site en attendant le sien : ce gardien ne garde que Learn I/O et le laisse passer.
  // (Sans cela, ouvrir Court-Jus remplacerait la copie hors connexion de la page de Learn I/O.)
  if (u.pathname.indexOf('/courtjus/') >= 0) return;
  if (r.mode === 'navigate') {
    // La page : d'abord internet (pour avoir la dernière version), la copie seulement hors connexion
    e.respondWith(fetch(r).then((res) => {
      if (res.ok) { const cp = res.clone(); caches.open(CACHE).then((c) => c.put('index.html', cp)); }
      return res;
    }).catch(() => caches.match('index.html')));
    return;
  }
  // Les autres fichiers : la copie si elle existe, sinon internet (et on la garde)
  e.respondWith(caches.match(r).then((hit) => hit || fetch(r).then((res) => {
    if (res.ok && res.type === 'basic') { const cp = res.clone(); caches.open(CACHE).then((c) => c.put(r, cp)); }
    return res;
  })));
});
