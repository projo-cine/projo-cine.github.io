// Prévient Pablo (notification) quand quelqu'un se connecte à Projo pour la première fois
import admin from 'firebase-admin';
import webpush from 'web-push';

if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SA)) });
const db = admin.firestore();
webpush.setVapidDetails('https://projo-cine.github.io/', 'BEXcRTvtcAJRRnsstdM6ze0jiAlpyMeEJG_ei2y8gw0EXTUBVbgTZHRAtGSobU62gDDyTbhziX5OLOZPIX36uYE', process.env.VAPID_PRIVATE);

const OWNER_CODE = 'HWKM3A'; // code ami de Pablo : sert à retrouver son compte
const owner = (await db.doc(`codes/${OWNER_CODE}`).get()).data()?.uid;

// tous les comptes Google (les comptes de test anonymes ne comptent pas)
const users = [];
let page;
do {
  const r = await admin.auth().listUsers(1000, page);
  for (const u of r.users) if (u.providerData.length) users.push(u);
  page = r.pageToken;
} while (page);

const stateRef = db.doc('admin/users');
const state = (await stateRef.get()).data();
const known = new Set(state?.known || []);
const fresh = users.filter((u) => !known.has(u.uid) && u.uid !== owner);

if (!state) {
  // premier passage : on mémorise l'existant sans prévenir
  await stateRef.set({ known: users.map((u) => u.uid), count: users.length, at: Date.now() });
  console.log(`nouveaux utilisateurs : liste initiale, ${users.length} comptes`);
  process.exit(0);
}
if (fresh.length && owner) {
  const subs = Object.entries((await db.doc(`push/${owner}`).get()).data()?.subs || {}).filter(([, v]) => v?.endpoint);
  const names = fresh.map((u) => (u.displayName || 'Quelqu\'un').split(' ')[0]);
  const title = fresh.length === 1 ? `${names[0]} a rejoint Projo` : `${fresh.length} nouveaux sur Projo`;
  const body = `${fresh.length > 1 ? names.join(', ') + ' · ' : ''}${users.length} personnes inscrites au total`;
  for (const [, sub] of subs) {
    try { await webpush.sendNotification(sub, JSON.stringify({ title, body, url: 'https://projo-cine.github.io/', tag: 'newuser' }), { TTL: 86400 }); }
    catch (e) { console.warn('envoi', e.statusCode); }
  }
}
// chiffres pour le Profil de Pablo : téléphones (anonymes) et comptes
const devs = (await db.collection('devices').get()).docs.map((d) => d.data());
const weekAgo = Date.now() - 7 * 86400000;
await db.doc('admin/stats').set({
  devices: devs.length,
  week: devs.filter((d) => d.last >= weekAgo).length,
  installed: devs.filter((d) => d.installed).length,
  ios: devs.filter((d) => d.os === 'ios').length,
  android: devs.filter((d) => d.os === 'android').length,
  accounts: users.length,
  at: Date.now()
});
if (fresh.length) await stateRef.set({ known: [...known, ...fresh.map((u) => u.uid)], count: users.length, at: Date.now() });
console.log(`nouveaux utilisateurs : ${fresh.length} (total ${users.length})`);
