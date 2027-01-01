// Notification chiffrée pour un téléphone (Web Push : RFC 8291 et 8292)
const te = new TextEncoder();
export const un = s => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
const b = x => btoa(String.fromCharCode(...new Uint8Array(x))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const joint = (...l) => { const o = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of l) { o.set(x, i); i += x.length; } return o; };
const hkdf = async (sel, cle, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: sel, info }, await crypto.subtle.importKey('raw', cle, 'HKDF', false, ['deriveBits']), n * 8));

export async function chiffrer(texte, p256dh, auth) {
  const lui = un(p256dh), courbe = { name: 'ECDH', namedCurve: 'P-256' };
  const k = await crypto.subtle.generateKey(courbe, true, ['deriveBits']);
  const moi = new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey)), sel = crypto.getRandomValues(new Uint8Array(16));
  const commun = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', lui, courbe, false, []) }, k.privateKey, 256));
  const ikm = await hkdf(un(auth), commun, joint(te.encode('WebPush: info\0'), lui, moi), 32);
  const cle = await crypto.subtle.importKey('raw', await hkdf(sel, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(sel, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cle, joint(te.encode(texte), new Uint8Array([2]))));
  return joint(sel, new Uint8Array([0, 0, 16, 0, 65]), moi, c);
}

export async function envoyer(tel, corps, ttl = 1800) {
  const [d, x, y] = tel.k, cle = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d, x, y }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const t = b(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))) + '.' + b(te.encode(JSON.stringify({ aud: new URL(tel.e).origin, exp: Math.floor(Date.now() / 1000) + 6 * 3600, sub: tel.ici })));
  const sig = b(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, cle, te.encode(t)));
  const r = await fetch(tel.e, {
    method: 'POST', body: await chiffrer(JSON.stringify(corps), tel.p, tel.a), redirect: 'manual',
    headers: { Authorization: `vapid t=${t}.${sig}, k=${b(joint(new Uint8Array([4]), un(x), un(y)))}`, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(ttl), Urgency: 'high', Topic: 'bulle' + corps.q },
  });
  await r.body?.cancel();
  return r.status;
}
