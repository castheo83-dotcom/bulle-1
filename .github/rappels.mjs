// Rappels de Bulle. Le secret BULLE, créé par l'app, contient l'adresse du téléphone, sa clé et les horaires.
// Le journal des exécutions est public : il ne dit jamais si un rappel est parti.
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
const un = s => Buffer.from(s, 'base64url'), b = x => Buffer.from(x).toString('base64url');

// Un rappel est-il prévu à cette minute ? h = [lever, coucher, lever week-end, coucher week-end, intervalle, arrêt avant coucher, fuseau]
export function prevu(ms, h, eveil = false) {
  const p = {};
  for (const { type, value } of new Intl.DateTimeFormat('en-US', { timeZone: h[6], weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(ms)) p[type] = value;
  const min = s => { const [a, c] = s.split(':'); return +a * 60 + +c; };
  const g = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), m = +p.hour * 60 + +p.minute;
  const dans = (j, t) => {
    const w = min(j === 0 || j === 6 ? h[2] : h[0]), c = min(j === 5 || j === 6 ? h[3] : h[1]), fin = (c <= w ? c + 1440 : c) ;
    return t >= w && (eveil ? t < fin : t <= fin - h[5] && (t - w) % h[4] === 0);
  };
  return dans(g, m) || dans((g + 6) % 7, m + 1440);
}
// Au moins un rappel prévu depuis la dernière exécution ? Au-delà de 90 minutes, on ne rattrape pas.
export function du(avant, maintenant, h) {
  const M = 60000, fin = Math.floor(maintenant / M);
  if (!prevu(maintenant, h, true)) return false; // jamais pendant le sommeil, même si GitHub est en retard
  for (let t = Math.max(Math.floor(avant / M) + 1, fin - 90); t <= fin; t++) if (prevu(t * M, h)) return true;
  return false;
}
// Chiffrement Web Push (RFC 8291, aes128gcm)
export function chiffrer(texte, p256dh, auth, { ecdh = crypto.createECDH('prime256v1'), priv, sel = crypto.randomBytes(16) } = {}) {
  if (priv) ecdh.setPrivateKey(priv); else ecdh.generateKeys();
  const moi = ecdh.getPublicKey(), lui = un(p256dh), hk = (sl, k, i, n) => Buffer.from(crypto.hkdfSync('sha256', k, sl, i, n));
  const ikm = hk(un(auth), ecdh.computeSecret(lui), Buffer.concat([Buffer.from('WebPush: info\0'), lui, moi]), 32);
  const c = crypto.createCipheriv('aes-128-gcm', hk(sel, ikm, 'Content-Encoding: aes128gcm\0', 16), hk(sel, ikm, 'Content-Encoding: nonce\0', 12));
  const taille = Buffer.alloc(4); taille.writeUInt32BE(4096);
  return Buffer.concat([sel, taille, Buffer.from([moi.length]), moi, c.update(Buffer.concat([Buffer.from(texte), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}
export function requete(s, corps, sub) {
  const [d, x, y] = s.k, key = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d, x, y }, format: 'jwk' });
  const t = b(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' + b(JSON.stringify({ aud: new URL(s.e).origin, exp: Math.floor(Date.now() / 1000) + 3600 * 6, sub }));
  const jwt = t + '.' + b(crypto.sign('sha256', Buffer.from(t), { key, dsaEncoding: 'ieee-p1363' }));
  return { method: 'POST', body: chiffrer(JSON.stringify(corps), s.p, s.a), headers: { Authorization: `vapid t=${jwt}, k=${b(Buffer.concat([Buffer.from([4]), un(x), un(y)]))}`, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '900', Urgency: 'high', Topic: 'eau' } };
}
async function main() {
  const E = process.env, essai = E.GITHUB_EVENT_NAME === 'workflow_dispatch', stop = m => { console.log('::error::' + m); process.exitCode = 1; };
  if (!E.BULLE?.trim()) { if (essai) return stop("Le secret BULLE n'existe pas encore. Fais les étapes 1 et 2 dans Bulle."); return console.log('Terminé.'); }
  let s;
  try { s = JSON.parse(Buffer.from(E.BULLE.trim(), 'base64').toString()); if (!/^https:/.test(s.e) || s.h.length !== 7) throw 0; } catch { return stop('Le code BULLE est incomplet. Copie-le de nouveau depuis Bulle.'); }
  if (!essai) {
    const api = async u => { const r = await fetch(`${E.GITHUB_API_URL}/repos/${E.GITHUB_REPOSITORY}/actions/${u}`, { headers: { Authorization: 'Bearer ' + E.GH_TOKEN } }); if (!r.ok) throw Error('GitHub ' + r.status); return r.json(); };
    const moi = Date.parse((await api('runs/' + E.GITHUB_RUN_ID)).run_started_at);
    const l = (await api('workflows/rappels.yml/runs?event=schedule&status=success&per_page=5')).workflow_runs.filter(r => r.id !== +E.GITHUB_RUN_ID).map(r => Date.parse(r.run_started_at)).filter(t => t < moi);
    if (!du(l.length ? Math.max(...l) : moi - 15 * 60000, moi, s.h)) return console.log('Terminé.');
  }
  const r = await fetch(s.e, requete(s, { essai }, 'https://github.com/' + E.GITHUB_REPOSITORY));
  if (r.ok) return console.log('Terminé.');
  stop(r.status === 404 || r.status === 410 ? 'Ce téléphone ne reçoit plus les rappels. Recrée le code dans Bulle et remplace BULLE.' : "L'envoi a été refusé (" + r.status + ').');
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
