'use strict';
// ── yerli baza (IndexedDB) ──────────────────────────────────────────────────
// Biznes məlumatı (müştərilər, sifarişlər, keş, göndərilməmiş əməliyyatlar) IndexedDB-də saxlanır və hər hesab üçün
// ayrıdır: açar = "<istifadəçi id>|<ad>". Yaddaşda güzgü var ki, oxuma sinxron olsun; hər yazı dərhal bazaya gedir,
// ona görə tətbiq bağlananda və ya telefon yenidən başlayanda heç nə itmir.
// localStorage yalnız cihaz ayarları üçündür (tema, xəritə növü, son istifadəçinin id-si).
const DB = { mem: new Map(), idb: null };
DB.ready = new Promise(resolve => {
  let req;
  try { req = indexedDB.open('xanliqlar', 1); } catch { return resolve(); }
  req.onupgradeneeded = () => req.result.createObjectStore('kv');
  req.onerror = () => resolve(); // baza açılmadı (məxfi rejim) → yalnız yaddaşda işləyir
  req.onsuccess = () => {
    DB.idb = req.result;
    const tx = DB.idb.transaction('kv'), st = tx.objectStore('kv'), keys = st.getAllKeys(), vals = st.getAll();
    tx.oncomplete = () => { keys.result.forEach((k, i) => DB.mem.set(k, vals.result[i])); resolve(); };
    tx.onerror = tx.onabort = () => resolve();
  };
});
DB.write = (k, v) => {
  try {
    const st = DB.idb?.transaction('kv', 'readwrite', { durability: 'strict' }).objectStore('kv');
    if (st) v === undefined ? st.delete(k) : st.put(v, k);
  } catch (e) { console.warn('db', e); }
};
const kv = {
  key: k => (S.uid || '-') + '|' + k,
  get: (k, d) => { const v = DB.mem.get(kv.key(k)); return v === undefined ? d : v; },
  set: (k, v) => { DB.mem.set(kv.key(k), v); DB.write(kv.key(k), v); },
  del: k => { DB.mem.delete(kv.key(k)); DB.write(kv.key(k)); },
};

// Giriş açarı (token): APK-da Android Keystore ilə şifrələnmiş anbarda, brauzerdə localStorage-da
const Secure = {
  native: () => { try { return typeof window.XanApp?.secureGet === 'function'; } catch { return false; } },
  get() {
    if (!this.native()) return localStorage.token || '';
    const old = localStorage.token; // köhnə versiyadan köçürmə
    if (old) { XanApp.secureSet('token', old); localStorage.removeItem('token'); }
    return XanApp.secureGet('token') || '';
  },
  set(t) {
    if (this.native()) XanApp.secureSet('token', t || '');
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
