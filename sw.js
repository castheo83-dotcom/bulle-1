// Réseau d'abord, copie locale si hors ligne : une mise à jour sur GitHub arrive donc toute seule.
const C = 'bulle-10';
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
// Rappel envoyé par le serveur : Bulle peut être fermée. Un iPhone exige qu'une notification s'affiche à chaque envoi.
self.addEventListener('push', e => e.waitUntil((async () => {
  let d = {}, s = {};
  try { d = e.data.json(); } catch {}
  try { s = await (await (await caches.open('bulle-etat')).match('etat')).json(); } catch {}
  const L = ml => (ml / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + ' L', t = Date.now(), jour = t < s.fin;
  const M = ['Une gorgée ?', 'Pause eau, juste un petit verre.', 'Un verre pour toi, un aquarium pour moi.'], nom = s.nom || 'Bulle';
  const h = new Date(), bilan = h.getDay() === 0 && h.getHours() >= 18 ? ' Ton bilan de la semaine est prêt.' : '';
  const ici = h.getHours() * 60 + h.getMinutes() + h.getSeconds() / 60, we = h.getDay() % 6 === 0;
  const petit = d.q === 0 && (s.petits || []).filter(r => { const [a, b] = r.t.split(':'), e = ici - (a * 60 + +b); return (r.j === 'tous' || we === (r.j === 'we')) && e > -.2 && e < 2.5; }).map(r => r.n).join(', ');
  const [titre, body, tag, va] = petit ? ['Petit rappel', petit, 'petit', 'accueil'] : d.q === 9 ? [nom + ' : essai réussi', 'Ça marche : je peux te prévenir même quand je suis fermé.', 'eau', 'accueil']
    : d.q === 1 ? ['Ta journée', "Tu t'es resservi·e aujourd'hui ?", 'soir', 'accueil-assiette']
    : d.q === 2 ? ['Pause terminée', 'La pause est finie. Tu as encore faim ?', 'faim', 'accueil-assiette']
    : [nom + " t'attend", (jour && s.ml >= s.but ? 'Objectif atteint, bravo ! Rien à rattraper.'
      : jour && t - s.bu < 12e5 ? 'Bien joué pour ton dernier verre. ' + L(s.ml) + ' sur ' + L(s.but) + '.'
      : M[Math.floor(Math.random() * M.length)] + (s.but ? ' ' + L(jour ? s.ml : 0) + ' sur ' + L(s.but) + '.' : '')) + bilan, 'eau', 'accueil'];
  await self.registration.showNotification(titre, { body, icon: 'icon-192.png', tag, renotify: true, data: { va } });
})()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const va = e.notification.data?.va || 'accueil';
  e.waitUntil(clients.matchAll({ type: 'window' }).then(l => { if (!l[0]) return clients.openWindow('./#' + va); l[0].postMessage({ va }); return l[0].focus(); }));
});
