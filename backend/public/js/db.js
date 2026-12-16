'use strict';
// ── yerli baza (IndexedDB) ──────────────────────────────────────────────────
// Biznes məlumatı (müştərilər, sifarişlər, keş, göndərilməmiş əməliyyatlar) IndexedDB-də saxlanır və hər hesab üçün
// ayrıdır: açar = "<istifadəçi id>|<ad>". Yaddaşda güzgü var ki, oxuma sinxron olsun; hər yazı dərhal bazaya gedir.
// Göndərilməmiş əməliyyatlar əlavə olaraq localStorage-dakı jurnala da yazılır (net.js, saveOutbox): iki müstəqil anbar.
// localStorage-da bundan başqa yalnız cihaz ayarları var (tema, xəritə növü, son istifadəçinin id-si).
const DB = { mem: new Map(), idb: null, failed: false, chain: Promise.resolve() };
function openDb() {
  return new Promise(resolve => {
    let req;
    try { req = indexedDB.open('xanliqlar', 1); } catch { return resolve(null); }
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onerror = req.onblocked = () => resolve(null); // baza açılmadı (məxfi rejim, yer yoxdur)
    req.onsuccess = () => {
      const d = req.result;
      d.onclose = d.onversionchange = () => { d.close(); if (DB.idb === d) DB.idb = null; }; // sistem bazanı bağladı → növbəti yazıda yenidən açılır
      resolve(d);
    };
  });
}
DB.ready = openDb().then(d => new Promise(resolve => {
  if (!(DB.idb = d)) return resolve();
  const tx = d.transaction('kv'), st = tx.objectStore('kv'), keys = st.getAllKeys(), vals = st.getAll();
  tx.oncomplete = () => { keys.result.forEach((k, i) => DB.mem.set(k, vals.result[i])); resolve(); };
  tx.onerror = tx.onabort = () => resolve();
}));
const dbPut = (k, v) => new Promise((ok, fail) => {
  const tx = DB.idb.transaction('kv', 'readwrite', { durability: 'strict' }), st = tx.objectStore('kv');
  v === undefined ? st.delete(k) : st.put(v, k);
  tx.oncomplete = ok; tx.onerror = tx.onabort = () => fail(tx.error || new Error('yazılmadı'));
});
// Yazılar sıra ilə gedir və nəticəsi yoxlanır (tranzaksiya diskə düşənədək). Alınmasa baza yenidən açılıb bir dəfə təkrarlanır;
// yenə alınmasa false qaytarır və DB.onfail çağırılır — heç bir yazı xətası səssiz keçmir.
DB.write = (k, v) => DB.chain = DB.chain.then(async () => {
  for (let i = 0; i < 2; i++) {
    try {
      if (!DB.idb && !(DB.idb = await openDb())) throw new Error('baza açılmır');
      await dbPut(k, v); DB.failed = false; return true;
    } catch (e) { console.warn('db', e); try { DB.idb?.close(); } catch { /* artıq bağlıdır */ } DB.idb = null; }
  }
  DB.failed = true; DB.onfail?.(k);
  return false;
});
const kv = {
  key: k => (S.uid || '-') + '|' + k,
  get: (k, d) => { const v = DB.mem.get(kv.key(k)); return v === undefined ? d : v; },
  set: (k, v) => { DB.mem.set(kv.key(k), v); return DB.write(kv.key(k), v); },
  del: k => { DB.mem.delete(kv.key(k)); return DB.write(kv.key(k)); },
};

// Giriş açarı (token): APK-da Android Keystore ilə şifrələnmiş anbarda, brauzerdə localStorage-da
const Secure = {
  native: () => { try { return typeof window.XanApp?.secureGet === 'function'; } catch { return false; } },
  get() {
    if (EMBED) return sessionStorage.panelToken || ''; // /app/-da ayrıca giriş edən hesaba toxunmur
    if (!this.native()) return localStorage.token || '';
    const old = localStorage.token; // köhnə versiyadan köçürmə
    if (old) { XanApp.secureSet('token', old); localStorage.removeItem('token'); }
    return XanApp.secureGet('token') || '';
  },
  set(t) {
    if (EMBED) t ? sessionStorage.panelToken = t : sessionStorage.removeItem('panelToken');
    else if (this.native()) XanApp.secureSet('token', t || '');
    else if (t) localStorage.token = t; else localStorage.removeItem('token');
  },
};

// 1.0.x versiyaları məlumatı localStorage-da saxlayırdı → bir dəfə bazaya köçürülür (göndərilməmiş əməliyyatlar itmir)
function migrateLegacy() {
  try {
    const boot = JSON.parse(localStorage.boot || 'null');
    if (boot?.user?.id) {
      S.uid = boot.user.id; store('uid', S.uid);
      kv.set('c:bootstrap', boot);
      const old = JSON.parse(localStorage.outbox || '[]');
      if (old.length) kv.set('outbox', old.map(o => ({ ...o, id: uuid(), at: new Date().toISOString(), state: 'pending', tries: 0, label: 'Köhnə versiyadan qalan əməliyyat' })));
    }
  } catch { /* zədəli köhnə məlumat — atılır */ }
  for (const k of Object.keys(localStorage)) if (k === 'boot' || k === 'outbox' || k === 'done' || k.startsWith('c:')) localStorage.removeItem(k);
}
