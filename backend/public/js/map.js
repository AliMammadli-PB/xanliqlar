'use strict';
// ── canlı xəritə (Wialon / Gurtam Maps) ─────────────────────────────────────
const GV = { map: null, markers: {}, units: [], sel: null };
const ago = sec => { const mn = Math.max(0, Math.round(sec / 60)); return mn < 60 ? `${mn} dəq` : `${Math.floor(mn / 60)} saat ${mn % 60} dəq`; };
const glOk = () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } };
const mapStyle = () => `vendor/map-${document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'}.json`;
function loadLeaflet() { // xəritə kitabxanası yalnız bu ekran açılanda yüklənir
  if (loadLeaflet.p) return loadLeaflet.p;
  loadLeaflet.p = new Promise((ok, fail) => {
    document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="vendor/leaflet.css">');
    const sc = document.createElement('script'); sc.src = 'vendor/leaflet.js';
    sc.onerror = () => { loadLeaflet.p = null; fail(new Error('Xəritə yüklənmədi — internet yoxdur')); };
    // vektor xəritə (binalar, hamar yaxınlaşma) əlavədir: yüklənməsə köhnə şəkil xəritəsi işləyir
    const add = (src, next) => { const x = document.createElement('script'); x.src = src; x.onload = next; x.onerror = ok; document.head.append(x); };
    sc.onload = () => { if (!glOk()) return ok();
      document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="vendor/maplibre-gl.css">');
      add('vendor/maplibre-gl.js', () => add('vendor/leaflet-maplibre-gl.js', ok)); };
    document.head.append(sc);
  });
  return loadLeaflet.p;
}
// Maşının vəziyyəti: hərəkətdə / dayanıb / siqnal yoxdur (15 dəq-dən köhnə)
function unitState(u, now) {
  if (u.lat == null) return { key: 'off', color: 'var(--faint)', text: 'yer məlumatı yoxdur' };
  if (now - u.time > 900) return { key: 'off', color: 'var(--faint)', text: `siqnal yoxdur · ${ago(now - u.time)}` };
  if (u.speed > 3) return { key: 'go', color: 'var(--ok)', text: `${u.speed} km/s` };
  return { key: 'stop', color: 'var(--amber)', text: `dayanıb${u.stopped_since && now - u.stopped_since > 90 ? ' · ' + ago(now - u.stopped_since) : ''}` };
}
const unitTitle = u => u.staff_name ? `${u.staff_name} · ${u.name}` : u.name;
// Xəritə: əsas qat Wialon-un öz xəritəsi (Gurtam Maps, {z} = 17 − zoom), ehtiyat OpenStreetMap.
// buttons: [[ikon, başlıq, fn]] — sağ aşağıda əlavə düymələr; tam ekran həmişə var.
function mkMap(id, tiles, buttons = [], sheet = false) {
  const el = $('#' + id), map = L.map(id, { scrollWheelZoom: false, zoomControl: false, maxZoom: 19 }).setView([40.4093, 49.8671], 11);
  // əsas xəritə: OpenFreeMap vektor plitələri, Apple Maps-ə bənzər üslub (tools/map-style.py)
  map.vec = window.maplibregl && L.maplibreGL ? L.maplibreGL({ style: mapStyle(), attribution: '© OpenFreeMap · OpenMapTiles · OpenStreetMap' }) : null;
  const retheme = () => map.vec?.getMaplibreMap()?.setStyle(mapStyle());
  addEventListener('xan-theme', retheme); map.on('unload', () => removeEventListener('xan-theme', retheme));
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' });
  map.gurtam = tiles ? L.tileLayer(tiles, { maxZoom: 17, minZoom: 4, zoomReverse: true, attribution: 'Gurtam Maps · Wialon' }) : null;
  // alt vərəqli ekranda aşağı künclər örtülür — idarələr yuxarıda qalır
  L.control.zoom({ position: sheet ? 'topright' : 'bottomleft' }).addTo(map);
  if (!sheet) L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
  const bases = { ...(map.vec && { 'Xəritə': map.vec }), ...(map.gurtam && { 'Wialon xəritəsi': map.gurtam }), 'OpenStreetMap': osm };
  (bases[load('basemap', '')] || map.vec || map.gurtam || osm).addTo(map);   // seçilmiş xəritə yadda qalır
  map.on('baselayerchange', e => store('basemap', e.name));
  if (Object.keys(bases).length > 1) L.control.layers(bases, null, { position: 'topright' }).addTo(map);
  const full = () => { // CSS ilə tam ekran — WebView-da da işləyir
    const on = el.classList.toggle('full');
    map.scrollWheelZoom[on ? 'enable' : 'disable']();
    setTimeout(() => map.invalidateSize(), 60);
  };
  map.exitFull = () => el.classList.contains('full') && (full(), true);
  const bar = L.control({ position: 'topleft' });
  bar.onAdd = () => {
    const d = L.DomUtil.create('div', 'leaflet-bar mapbtns');
    for (const [icon, title, fn] of [['expand', 'Tam ekran', full], ...buttons]) {
      const b = L.DomUtil.create('a', '', d);
      b.innerHTML = ic(icon, 'sm'); b.title = title; b.href = '#'; b.setAttribute('role', 'button'); b.setAttribute('aria-label', title);
      L.DomEvent.on(b, 'click', e => { L.DomEvent.stop(e); fn(b); });
    }
    L.DomEvent.disableClickPropagation(d);
    return d;
  };
  bar.addTo(map);
  return map;
}
const ARROW = '<svg viewBox="0 0 24 24"><path d="M12 2.5 19.5 20 12 16.2 4.5 20z"/></svg>', PARK = '<svg viewBox="0 0 24 24"><rect x="7.5" y="7.5" width="9" height="9" rx="2.5"/></svg>';
const carIcon = (u, st, label, sel) => L.divIcon({
  className: 'umk', iconSize: [34, 34], iconAnchor: [17, 17], popupAnchor: [0, -20],
  html: `<div class="unit-pin${sel ? ' sel' : ''}" style="--c:${st.color};--a:${Number(u.course) || 0}deg"><span class="dot">${st.key === 'go' ? ARROW : PARK}</span>${label ? `<span class="plate">${esc(label)}</span>` : ''}</div>`,
});
// Alt vərəqin dayanacaqları (px, aşağı sürüşmə): 0 — tam açıq, orta, yığılmış
const gSnaps = () => { const h = $('#gsheet').offsetHeight; return [0, Math.round(h * .46), h - 112]; };
function gSnap(i) { const el = $('#gsheet'); if (!el) return; GV.snap = i; el.dataset.snap = i; if (i) el.querySelector('.gsheet-body').scrollTop = 0; el.style.setProperty('--y', gSnaps()[i] + 'px'); }
// Maşını xəritənin görünən (vərəqdən yuxarı) hissəsinin ortasına gətir
function centerOn(ll, zoom) {
  const el = $('#gsheet'), full = $('#gmap').classList.contains('full');
  const cover = el && !full ? Math.max(0, el.offsetHeight - gSnaps()[GV.snap]) : 0;
  GV.map.setView(GV.map.unproject(GV.map.project(ll, zoom).add([0, cover / 2]), zoom), zoom, { animate: true });
}
function paintSel() {
  const el = $('#gsel'), u = GV.units.find(x => x.id === GV.sel);
  if (!el) return;
  if (!u) { el.innerHTML = ''; return; }
  const st = unitState(u, GV.now);
  el.innerHTML = `<div class="gsel"><div class="name"><span>${esc(unitTitle(u))}</span><span class="badge ${st.key}">${esc(st.text)}</span></div>
    <p>${esc(u.address || 'ünvan tapılmadı')}<br>Son siqnal: ${tlabel(u.time * 1000)}</p>
    <div class="row2"><button class="btn primary sm" data-act="unit" data-arg="${esc(u.id)}">Günlük yol</button><a class="btn ghost sm" href="https://www.google.com/maps/search/?api=1&query=${u.lat},${u.lon}" target="_blank" rel="noopener">Google Maps</a><button class="btn ghost sm" style="flex:0 0 48px" data-act="unsel" aria-label="Seçimi bağla">${ic('close', 'sm')}</button></div></div>`;
}
// Maşına yaxınlaş, məlumatını vərəqdə göstər və izləməyə başla
function focusUnit(id) {
  const u = GV.units.find(x => x.id === id);
  if (!u || u.lat == null) return toast('Bu maşının yer məlumatı yoxdur');
  GV.sel = id; haptic();
  gSnap(1); $('.gsheet-body').scrollTop = 0;
  drawUnits(); centerOn([u.lat, u.lon], Math.max(GV.map.getZoom(), 16));
}
const fitUnits = () => { const pts = GV.units.filter(u => u.lat != null).map(u => [u.lat, u.lon]); GV.sel = null; gSnap(2); drawUnits(); if (pts.length) GV.map.fitBounds(pts, { paddingTopLeft: [40, 60], paddingBottomRight: [40, 150], maxZoom: 15 }); };
function drawUnits(r) {
  if (r) { GV.units = r.units; GV.now = r.now; }
  const pts = [], count = { go: 0, stop: 0, off: 0 };
  $('#gmap').classList.toggle('glide', Boolean(r && GV.fitted)); // yalnız yeniləmədə sürüşsün
  for (const u of GV.units) {
    const st = unitState(u, GV.now); count[st.key]++;
    if (u.lat == null) continue;
    const ll = [u.lat, u.lon], icon = carIcon(u, st, u.staff_name || u.name, GV.sel === u.id);
    pts.push(ll);
    const mk = GV.markers[u.id] || L.marker(ll, { icon }).addTo(GV.map);
    GV.markers[u.id] = mk;
    if (!mk._xan) { mk._xan = true; mk.on('click', () => focusUnit(u.id)); }
    mk.setLatLng(ll).setIcon(icon).setZIndexOffset(GV.sel === u.id ? 600 : 0);
    if (r && GV.sel === u.id && GV.follow) centerOn(ll, GV.map.getZoom()); // seçilmiş maşın izlənir
  }
  if (!GV.fitted && pts.length) { GV.map.fitBounds(pts, { paddingTopLeft: [40, 60], paddingBottomRight: [40, 150], maxZoom: 15 }); GV.fitted = true; }
  $('#gcount').textContent = `${GV.units.length} maşın · Wialon`;
  $('#gsum').textContent = [[count.go, 'hərəkətdə'], [count.stop, 'dayanıb'], [count.off, 'siqnalsız']].filter(x => x[0]).map(x => x.join(' ')).join(' · ');
  $('#glist').innerHTML = GV.units.map(u => { const st = unitState(u, GV.now);
    return `<div class="lrow" data-act="focus" data-arg="${esc(u.id)}"><span class="av ${st.key === 'go' ? 'on' : st.key === 'stop' ? 'warn' : ''}">${ic('truck', 'sm')}</span><div class="mn"><div class="hd"><b>${esc(unitTitle(u))}</b><span class="badge ${st.key}">${esc(st.text)}</span></div>
      <small>${esc([u.address || (u.zone_id ? zn(u.zone_id) : 'ünvan tapılmadı'), u.ignition != null ? (u.ignition ? 'mühərrik işləyir' : 'mühərrik sönülü') : '', u.voltage != null ? u.voltage + ' V' : ''].filter(Boolean).join(' · '))}</small></div></div>`; }).join('') || '<div class="empty">Maşın tapılmadı</div>';
  paintSel();
  focusActions($('#gsheet'));
}
views.gps = async (_, current) => {
  loading('Canlı xəritə', true);
  const r = await get('gps');
  if (!current()) return;
  if (!r.configured) return page({ title: 'Canlı xəritə', body: `<div class="state">${ic('map')}<b>Xəritə qoşulmayıb</b><p>Wialon tokeni serverdə qurulmayıb.</p></div>` });
  await loadLeaflet();
  if (!current()) return;
  page({
    title: 'Canlı xəritə', sub: '<span id="gcount"></span>', flush: true,
    body: `<div id="gmap" class="mapframe fill"></div>
      <section class="gsheet" id="gsheet" aria-label="Maşınlar">
        <div class="grab" role="button" tabindex="0" aria-label="Siyahını aç və ya yığ"></div>
        <div class="gsheet-head"><h2>Maşınlar</h2><span id="gsum"></span></div>
        <div class="gsheet-body"><div id="gsel"></div><div id="glist"></div>
          <p class="hint">Hər 15 saniyədən bir yenilənir. Maşına toxunun — xəritə ona yaxınlaşır və izləyir. Xəritəyə iki dəfə toxunmaq yaxınlaşdırır.</p></div>
      </section>`,
    a: { unit: id => go('unit', id), focus: focusUnit, unsel: () => { GV.sel = null; drawUnits(); } },
  });
  GV.map?.remove();
  GV.follow = true;
  GV.map = mkMap('gmap', r.tiles, [
    ['map', 'Bütün maşınları göstər', fitUnits],
    ['pin', 'Seçilmiş maşını izlə (açıq/bağlı)', b => { GV.follow = !GV.follow; b.classList.toggle('off', !GV.follow); toast(GV.follow ? 'İzləmə açıqdır — seçilmiş maşın mərkəzdə saxlanır' : 'İzləmə bağlıdır'); }],
  ], true); GV.gurtam = GV.map.gurtam;
  GV.markers = {}; GV.fitted = false; GV.sel = null;
  // vərəq: tutacaq və başlıq dartılır; toxunuş yığılmış ↔ orta arasında dəyişir
  const el = $('#gsheet'), drag = { min: () => 0, max: () => gSnaps()[2], start: () => gSnaps()[GV.snap],
    end: (y, v) => { const sn = gSnaps(), from = sn[GV.snap];
      if (Math.abs(y - from) < 5) return gSnap(GV.snap === 2 ? 1 : 2);
      const i = Math.abs(v) > .4 ? Math.max(0, Math.min(2, GV.snap + (v > 0 ? 1 : -1))) : sn.indexOf(sn.reduce((a, b) => Math.abs(b - y) < Math.abs(a - y) ? b : a));
      gSnap(i); haptic(); } };
  dragY(el.querySelector('.grab'), el, drag); dragY(el.querySelector('.gsheet-head'), el, drag);
  el.querySelector('.grab').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); gSnap(GV.snap === 2 ? 1 : 2); } };
  gSnap(2);
  drawUnits(r);
  // Yalnız nişanlar və siyahı yenilənir — səhifə və xəritə yenidən çəkilmir
  timer = setInterval(async () => {
    try {
      const n = await get('gps');
      if (!current() || !$('#gmap')) return;
      if (GV.gurtam && n.tiles && n.tiles !== GV.gurtam._url) GV.gurtam.setUrl(n.tiles); // Wialon sessiyası yeniləndi
      drawUnits(n);
    } catch { /* növbəti cəhddə */ }
  }, 15000);
};

// ── maşın detalı: günlük yol, səfərlər, dayanacaqlar, göstəricilər ──────────
const UV = { map: null, date: null, layer: null };
const dur = sec => { const mn = Math.round(sec / 60); return mn < 60 ? `${mn} dəq` : `${Math.floor(mn / 60)} s ${mn % 60} dəq`; };
const hm = t => new Date(t * 1000).toLocaleTimeString('az', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Baku' });
const stat = (icon, label, value, cls = '') => `<div class="st ${cls}"><div class="l">${ic(icon, 'sm')}${label}</div><div class="n num">${value}</div></div>`;
const kvRow = (k, v) => v == null || v === '' ? '' : `<div class="kv"><span>${k}</span><b class="num">${esc(v)}</b></div>`;
views.unit = async (id, current) => {
  if (!UV.date || UV.unit !== id) { UV.date = today(); UV.unit = id; }
  loading('Maşın');
  const [r] = await Promise.all([get(`gps/day?unit=${encodeURIComponent(id)}&date=${UV.date}`), loadLeaflet()]);
  if (!current()) return;
  const u = r.unit, d = r.day, st = unitState(u, r.now), isToday = UV.date === today();
  // Səfər və dayanacaqlar bir zaman xəttində
  const line = [...d.stops.map((x, i) => ({ ...x, stop: i + 1 })), ...d.trips].sort((a, b) => a.from - b.from);
  page({
    title: esc(unitTitle(u)),
    sub: `<span style="color:${st.color}">${esc(st.text)}</span> · ${esc(u.address || 'ünvan tapılmadı')}`,
    body: `<div class="sec"><h2>Günlük yol</h2><input type="date" id="udate" value="${UV.date}" max="${today()}" class="dateinp" aria-label="Gün"></div>
      <div id="umap" class="mapframe"></div>
      ${d.track.length > 1 ? `<div class="card play"><button class="iconbtn" id="pbtn" aria-label="Oynat">${ic('play', 'sm')}</button>
        <div class="track"><svg viewBox="0 0 100 44" preserveAspectRatio="none" aria-hidden="true"><path d="M0,44 ${d.track.map((p, i) => `L${(i / (d.track.length - 1) * 100).toFixed(2)},${(44 - p[3] / Math.max(1, d.maxSpeed) * 40).toFixed(1)}`).join(' ')} L100,44Z"/></svg>
          <input type="range" id="pos" min="0" max="${d.track.length - 1}" value="${d.track.length - 1}" aria-label="Günün vaxtı"></div><b class="num" id="pinfo"></b></div>` : ''}
      <div class="statg" style="margin-top:12px">
        ${stat('truck', 'Gedilən yol', d.km + ' km')}
        ${stat('clock', 'Hərəkətdə', dur(d.moveSec))}
        ${stat('pin', 'Dayanacaq', `${d.stops.length} · ${dur(d.stopSec)}`)}
        ${stat('alert', 'Maks. sürət', d.maxSpeed + ' km/s', d.maxSpeed > 110 ? 'debt' : '')}
        ${u.ignParam ? stat('rotate', 'Mühərrik işləyib', dur(d.engineSec)) + stat('coin', 'Boş işləmə', dur(d.idleSec), d.idleSec > 3600 ? 'debt' : '') : ''}
      </div>
      <div class="sec"><h2>${isToday ? 'Bu gün' : dlabel(UV.date)} — yol xətti</h2><span>${d.points} siqnal</span></div>
      ${line.length ? `<div class="card tl">${line.map(x => x.stop
        ? `<div class="stopn" data-act="stop" data-arg="${x.stop - 1}"><span class="node num">${x.stop}</span><div class="mn"><b class="num">${hm(x.from)} – ${hm(x.to)} · dayanıb ${dur(x.to - x.from)}</b><small>${esc(x.address || 'ünvan tapılmadı')}</small></div></div>`
        : `<div class="trip"><span class="node">${next}</span><div class="mn"><b class="num">${hm(x.from)} – ${hm(x.to)} · ${x.km} km</b><small>yolda ${dur(x.to - x.from)} · maks. ${x.maxSpeed} km/s</small></div></div>`).join('')}</div>`
        : `<div class="state">${ic('map')}<b>Məlumat yoxdur</b><p>Bu gün üçün Wialon-da yol məlumatı yoxdur.</p></div>`}
      <div class="sec"><h2>Maşının göstəriciləri</h2><span>Wialon</span></div>
      <div class="card list">
        ${kvRow('Dövlət nömrəsi', u.name)}${kvRow('Marka', u.model)}${kvRow('Sürücü', u.staff_name)}${kvRow('Zona', u.zone_id ? zn(u.zone_id) : '')}
        ${kvRow('Mühərrik (açar)', u.ignition == null ? '' : u.ignition ? 'işləyir' : 'sönülü')}
        ${kvRow('Akkumulyator', u.voltage != null ? u.voltage + ' V' + (u.voltage < 11.8 ? ' — zəifdir' : '') : '')}
        ${kvRow('Yürüş (odometr)', u.odometer != null ? u.odometer.toLocaleString('az') + ' km' : '')}
        ${kvRow('Motosaat', u.engineHours != null ? u.engineHours.toLocaleString('az') + ' saat' : '')}
        ${kvRow('GPS peykləri', u.sats)}${kvRow('GSM siqnalı', u.gsm)}${kvRow('Hündürlük', u.alt != null ? u.alt + ' m' : '')}
        ${kvRow('Son siqnal', u.time ? tlabel(u.time * 1000) : '')}
      </div>`,
    a: { stop: i => { const x = d.stops[i]; UV.map.setView([x.lat, x.lon], 16); UV.stops[i].openPopup(); $('#umap').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } },
  });
  $('#udate').onchange = e => { if (e.target.value) { UV.date = e.target.value; render(); } };
  UV.map?.remove(); UV.play = null;
  UV.map = mkMap('umap', r.tiles, [['map', 'Bütün yolu göstər', () => UV.fit()]]);
  const green = getComputedStyle(document.documentElement).getPropertyValue('--pri').trim() || '#0e7442';
  const ll = p => [p[0], p[1]]; // iz nöqtəsi [enlik, uzunluq, vaxt, sürət] — Leaflet yalnız ilk ikisini qəbul edir
  if (d.track.length > 1) L.polyline(d.track.map(ll), { color: green, weight: 4, opacity: .85 }).addTo(UV.map);
  UV.stops = d.stops.map((x, i) => L.marker([x.lat, x.lon], { icon: L.divIcon({ className: '', iconSize: [24, 24], iconAnchor: [12, 12], popupAnchor: [0, -10], html: `<div class="smark">${i + 1}</div>` }) })
    .addTo(UV.map).bindPopup(`<b>Dayanacaq ${i + 1}</b><br>${hm(x.from)} – ${hm(x.to)} · ${dur(x.to - x.from)}<br>${esc(x.address || '')}`));
  if (u.lat != null && isToday) L.marker([u.lat, u.lon], { zIndexOffset: 500, icon: carIcon(u, st, u.name) }).addTo(UV.map);
  // Yolun oynadılması: sürgü günün istənilən anındakı yeri və sürəti göstərir
  if (d.track.length > 1) {
    const ghost = L.marker(ll(d.track[d.track.length - 1]), { zIndexOffset: 400, icon: carIcon({ course: 0 }, st, '') }).addTo(UV.map), pos = $('#pos');
    const bearing = (a, b) => (Math.atan2((b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180), b[0] - a[0]) * 180 / Math.PI + 360) % 360;
    const show = () => { const i = +pos.value, p = d.track[i], q = d.track[Math.max(i - 1, 0)];
      ghost.setLatLng(ll(p)).setIcon(carIcon({ course: i ? bearing(q, p) : 0 }, st, ''));
      $('#pinfo').textContent = `${hm(p[2])} · ${p[3]} km/s`;
      if (UV.play && !UV.map.getBounds().contains(ll(p))) UV.map.panTo(ll(p)); };
    pos.oninput = show; show();
    $('#pbtn').onclick = () => {
      if (UV.play) { clearInterval(UV.play); UV.play = null; } else {
        if (+pos.value >= d.track.length - 1) pos.value = 0;
        UV.play = timer = setInterval(() => { if (!$('#pos') || +pos.value >= d.track.length - 1) { clearInterval(UV.play); UV.play = null; $('#pbtn') && ($('#pbtn').innerHTML = ic('play', 'sm')); return; } pos.value = +pos.value + 1; show(); }, 120);
      }
      $('#pbtn').innerHTML = ic(UV.play ? 'pause' : 'play', 'sm');
    };
  }
  const pts = d.track.length ? d.track : u.lat != null ? [[u.lat, u.lon]] : [];
  UV.fit = () => pts.length && UV.map.fitBounds(pts.map(p => [p[0], p[1]]), { padding: [30, 30], maxZoom: 16 });
  UV.fit();
};
