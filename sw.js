// Réseau d'abord, copie locale si hors ligne : une mise à jour sur GitHub arrive donc toute seule.
const C = 'bulle-3';
const F = ['./', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(F)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).hostname === 'ntfy.sh') return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok || r.type === 'opaque') { const k = r.clone(); e.waitUntil(caches.open(C).then(c => c.put(e.request, k))); }
    return r;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || (e.request.mode === 'navigate' ? caches.match('./') : Response.error())));
});
// Rappel envoyé par GitHub : Bulle peut être fermée. Un iPhone exige qu'une notification s'affiche à chaque envoi.
self.addEventListener('push', e => e.waitUntil((async () => {
  let d = {}, s = {};
  try { d = e.data.json(); } catch {}
  try { s = await (await (await caches.open('bulle-etat')).match('etat')).json(); } catch {}
  const L = ml => (ml / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + ' L', t = Date.now(), jour = t < s.fin;
  const M = ['Une gorgée ?', 'Pause eau, juste un petit verre.', 'Un verre pour toi, un aquarium pour moi.'];
  const nom = s.nom || 'Bulle', body = d.essai ? 'Ça marche : je peux te prévenir même quand je suis fermé.'
    : jour && s.ml >= s.but ? 'Objectif atteint, bravo ! Rien à rattraper.'
    : jour && t - s.bu < 12e5 ? 'Bien joué pour ton dernier verre. ' + L(s.ml) + ' sur ' + L(s.but) + '.'
    : M[Math.floor(Math.random() * M.length)] + (s.but ? ' ' + L(jour ? s.ml : 0) + ' sur ' + L(s.but) + '.' : '');
  const h = new Date(), bilan = !d.essai && h.getDay() === 0 && h.getHours() >= 18 ? ' Ton bilan de la semaine est prêt.' : '';
  await self.registration.showNotification(d.essai ? nom + ' : essai réussi' : nom + " t'attend", { body: body + bilan, icon: 'icon-192.png', tag: 'eau', renotify: true });
})()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window' }).then(l => l[0] ? l[0].focus() : clients.openWindow('./')));
});
