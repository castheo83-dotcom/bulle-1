import { DurableObject } from 'cloudflare:workers';
import { envoyer, un } from './push.js';

const MIN = 60000, SEMAINE = 7 * 24 * 60 * MIN;
// Seuls les vrais services de notification sont acceptés (Apple, Google, Mozilla, Microsoft)
const SERVICES = /^(web\.push\.apple\.com|fcm\.googleapis\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)+notify\.windows\.com)$/;
const ENTETES = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Max-Age': '86400' };
const json = (o, status = 200) => Response.json(o, { status, headers: ENTETES });

function verifier(q, env) {
  if (!/^[\w-]{32,64}$/.test(q?.id || '')) return false;
  if (q.stop || !q.e) return true;
  try {
    const u = new URL(q.e);
    return ((u.protocol === 'https:' && SERVICES.test(u.hostname) && !u.port) || (env.ESSAI_LOCAL && q.e.startsWith(env.ESSAI_LOCAL)))
      && un(q.p).length === 65 && un(q.a).length === 16 && q.k.length === 3 && q.k.every(x => un(x).length === 32)
      && Array.isArray(q.l) && q.l.length <= 1500 && q.l.every(x => (x.length === 2 || (x.length === 3 && x[2] === 1)) && Number.isSafeInteger(x[0]) && [0, 1, 2].includes(x[1]));
  } catch { return false; }
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: ENTETES });
    const ici = new URL(req.url).origin;
    if (req.method !== 'POST') return new Response(page(ici), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex' } });
    const t = await req.text();
    let q; try { if (t.length < 60000) q = JSON.parse(t); } catch {}
    if (!verifier(q, env)) return json({ bulle: 1, erreur: 'demande incomprise' }, 400);
    return json(await env.TELEPHONES.get(env.TELEPHONES.idFromName(q.id)).regler(q, ici));
  },
};

// Un par téléphone. l = prochains rappels [heure, genre] : 0 boire, 1 question du soir, 2 fin de la pause faim, 9 essai
export class Telephone extends DurableObject {
  async regler(q, ici) {
    const S = this.ctx.storage;
    if (q.stop) { await S.deleteAlarm(); await S.deleteAll(); return { bulle: 1, efface: true }; }
    let d = await S.get('tel');
    if (q.e) {
      const meme = d?.e === q.e;
      d = { e: q.e, p: q.p, a: q.a, k: q.k, ici, vu: Date.now(), perdu: meme && !!d.perdu, dernier: d?.dernier || null, rate: 0, l: [...q.l, ...(d?.l || []).filter(x => x[1] === 9)].sort((x, y) => x[0] - y[0]) };
    }
    if (!d) return { bulle: 1, inconnu: true };
    if (q.essai) d.l = [[Date.now() + 10000, 9], ...d.l.filter(x => x[1] !== 9)].sort((x, y) => x[0] - y[0]);
    await this.garder(d);
    return { bulle: 1, perdu: d.perdu, dernier: d.dernier, prochain: d.perdu ? null : d.l[0]?.[0] || null };
  }

  async garder(d) {
    await this.ctx.storage.put('tel', d);
    if (d.l.length && !d.perdu) await this.ctx.storage.setAlarm(Math.max(d.l[0][0], Date.now() + 500)); else await this.ctx.storage.deleteAlarm();
  }

  async alarm() {
    const S = this.ctx.storage, d = await S.get('tel'), t = Date.now();
    if (!d || d.perdu) return;
    if (t - d.vu > 120 * 24 * 60 * MIN) return S.deleteAll(); // Bulle n'a pas été ouverte depuis 4 mois
    const du = d.l.filter(x => x[0] <= t + 1000);
    d.l = d.l.filter(x => x[0] > t + 1000);
    // Chaque rappel passé revient la semaine suivante : ils continuent même si Bulle n'est pas rouverte
    for (const x of du) if (x[1] < 2 && !x[2]) d.l.push([x[0] + SEMAINE, x[1]]);
    d.l.sort((x, y) => x[0] - y[0]);
    await this.garder(d); // avant l'envoi, pour ne jamais envoyer deux fois
    for (const q of new Set(du.filter(x => t - x[0] < 30 * MIN).map(x => x[1]))) {
      let code = 0; try { code = await envoyer(d, { q }); } catch {}
      const a = await S.get('tel'); if (!a || a.e !== d.e) return; // changé pendant l'envoi
      a.dernier = { t: Date.now(), code, q };
      if (code === 404 || code === 410) a.perdu = true;
      else if (code >= 200 && code < 300) a.rate = 0;
      else if ((code === 0 || code === 429 || code >= 500) && a.rate < 3) { a.rate++; a.l = [[Date.now() + MIN * a.rate, q, 1], ...a.l].sort((x, y) => x[0] - y[0]); }
      await this.garder(a);
    }
  }
}

const page = ici => `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Serveur de Bulle</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#064b57;color:#f2fdfd;font:18px/1.5 system-ui,sans-serif}main{max-width:420px;padding:24px}h1{font-size:30px;line-height:1.2;margin:0 0 12px}code{display:block;background:#f2fdfd;color:#06363f;border-radius:12px;padding:14px;word-break:break-all;user-select:all;-webkit-user-select:all}button{margin-top:16px;width:100%;min-height:52px;border:0;border-radius:14px;background:#ffd83d;color:#43290a;font:800 18px system-ui,sans-serif}</style>
<main><h1>Ton serveur est prêt</h1><p>Copie cette adresse, ouvre Bulle depuis son icône, puis colle-la à l'étape 2.</p><code id="a">${ici}</code><button id="c">Copier l'adresse</button><p>Garde-la pour toi.</p></main>
<script>c.onclick=async()=>{try{await navigator.clipboard.writeText(a.textContent);c.textContent='Adresse copiée'}catch{getSelection().selectAllChildren(a);c.textContent='Appuie longtemps sur l\\'adresse pour la copier'}}</script></html>`;
