'use strict';
// Ünvandan zona tapma. Əvvəl zona adının özü, sonra qəsəbə/metro açar sözləri (uzun açar birinci) yoxlanılır.
// ponytail: sadə açar söz uyğunluğu; səhv düşən müştərinin zonası əl ilə dəyişdirilir. Geokodlaşdırma lazım olsa sonra.
const fold = s => (s || '').toLocaleLowerCase('az').replace(/[əıöüşçğ]/g, c => ({ ə: 'e', ı: 'i', ö: 'o', ü: 'u', ş: 's', ç: 'c', ğ: 'g' })[c]);
const ALIASES = {
  'Abşeron': ['masazir', 'saray', 'novxani', 'mehdiabad', 'ceyranbatan', 'mehemmedli', 'hokmeli', 'qobu'],
  'Xətai': ['hezi aslanov', 'hezi', 'ehmedli', 'gunesli', 'nzs', 'ag seher'],
  'Suraxanı': ['yeni gunesli', 'hovsan', 'zig', 'qaracuxur', 'emircan'],
  'Nizami': ['neftciler', 'xalqlar', 'qara qarayev', 'qarayev', 'kesle', '8-ci km', '8 km'],
  'Binəqədi': ['bileceri', 'dernegul', 'capayev', 'resulzade', 'azadliq', '9-cu mikrorayon', '9 mkr', '9-cu mkr'],
  'Nərimanov': ['genclik'],
  'Nəsimi': ['28 may', 'ecemi', 'kubinka', '4-cu mikrorayon', '4 mkr', '4-cu mkr'],
  'Xəzər': ['bine', 'merdekan', 'buzovna', 'suvelan'],
  'Sabunçu': ['ramana', 'bakixanov', 'razin', 'rayzin', 'zabrat', 'mastaga', 'mestaga', 'balaxani', 'bilgeh', 'kurdexani'],
  'Səbail': ['badamdar', 'bayil'],
  'Qaradağ': ['lokbatan'],
};
// zones: [{id, name}] → zona id və ya null
function matchZone(address, zones) {
  const a = ' ' + fold(address).replace(/[.,;:()"/]+/g, ' ').replace(/\s+/g, ' ') + ' ';
  const byName = zones.find(z => a.includes(fold(z.name)));
  if (byName) return byName.id;
  const keys = Object.entries(ALIASES).flatMap(([zone, ks]) => ks.map(k => [k, zone])).sort((x, y) => y[0].length - x[0].length);
  for (const [k, zone] of keys)
    if (a.includes(' ' + k)) { const z = zones.find(z => z.name === zone); if (z) return z.id; } // söz əvvəlindən uyğunluq
  return null;
}
module.exports = { fold, matchZone };

if (require.main === module) { // özünü-yoxlama: node zones.js
  const assert = require('assert'), Z = Object.keys(ALIASES).concat('Yasamal').map((name, i) => ({ id: i + 1, name }));
  const zone = addr => (Z.find(z => z.id === matchZone(addr, Z)) || {}).name || null;
  assert.equal(zone('Nerimanov, Təbriz küç. 14'), 'Nərimanov');
  assert.equal(zone('Yeni Günəşli D massivi'), 'Suraxanı');   // uzun açar "günəşli"dən əvvəl
  assert.equal(zone('Günəşli, bina 5'), 'Xətai');
  assert.equal(zone('Yeni Yasamal 2'), 'Yasamal');
  assert.equal(zone('Binə qəs.'), 'Xəzər');
  assert.equal(zone('Binəqədi şossesi 12'), 'Binəqədi');
  assert.equal(zone('yaşayış binası 4'), null);               // "bina" ≠ "binə"
  assert.equal(zone('Həzi Aslanov m.'), 'Xətai');
  assert.equal(zone(''), null);
  console.log('zones ok');
}
