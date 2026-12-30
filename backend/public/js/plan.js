'use strict';
// ── 1.7.0: marşrut, müştəri xəritəsi, vaxtı çatanlar, gün sonu, jurnal, təkrar müştərilər, saytdan sifarişlər, şəkil ─────

// Marşrut: ən yaxın qonşu + 2-opt. Başlanğıc — ən qərbdəki ünvan (Bakı mərkəzinə ən yaxın tərəf).
// ponytail: düz xətt məsafəsi; yol məsafəsi lazım olsa xəritə xidmətinin marşrut API-si
const dist = (a, b) => Math.hypot(a.ll[0] - b.ll[0], (a.ll[1] - b.ll[1]) * 0.76);
function routeOrder(stops) {
  if (stops.length < 3) return stops;
  const left = [...stops], path = [left.splice(left.reduce((m, s, i) => s.ll[1] < left[m].ll[1] ? i : m, 0), 1)[0]];
  while (left.length) { const last = path[path.length - 1]; let k = 0; left.forEach((s, i) => { if (dist(last, s) < dist(last, left[k])) k = i; }); path.push(left.splice(k, 1)[0]); }
  for (let better = true, n = 0; better && n < 50; n++) {
    better = false;
    for (let i = 0; i < path.length - 2; i++) for (let j = i + 2; j < path.length - 1; j++) {
      if (dist(path[i], path[j]) + dist(path[i + 1], path[j + 1]) < dist(path[i], path[i + 1]) + dist(path[j], path[j + 1]) - 1e-9) {
        path.splice(i + 1, j - i, ...path.slice(i + 1, j + 1).reverse()); better = true;
      }
    }
  }
  return path;
}
const orderLL = o => coords(o.address_url) || (o.lat != null ? [+o.lat, +o.lng] : null);
// Google Maps-də sıra ilə: başlanğıc — telefonun öz yeri, ən çox 9 ara nöqtə + son nöqtə (bir keçiddə 10 ünvan)
const gmapsUrl = list => `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${list.at(-1).ll.join(',')}${list.length > 1 ? '&waypoints=' + encodeURIComponent(list.slice(0, -1).map(s => s.ll.join(',')).join('|')) : ''}`;
views.route = async (_, current) => {
  await loadLeaflet().catch(e => toast(e.message));
  if (!current()) return;
  const day = OV.rows.filter(o => o.plan_date === OV.day && ostatus(o) === 'pending');
  const stops = day.map(o => ({ o, ll: orderLL(o) })).filter(s => s.ll), none = day.filter(o => !orderLL(o));
  const path = routeOrder(stops), parts = [];
  for (let i = 0; i < path.length; i += 10) parts.push(path.slice(i, i + 10));
  page({
    title: 'Marşrut', sub: `${overviewDate(OV.day)} · ${path.length} ünvan`,
    body: `${window.L ? '<div id="rmap" class="mapframe"></div>' : ''}
      <div class="row2" style="margin:10px 0">${parts.map((p, i) => `<a class="btn ${i ? 'ghost' : 'primary'} sm" href="${esc(gmapsUrl(p))}" target="_blank" rel="noopener">${ic('map', 'sm')}Google Maps${parts.length > 1 ? ` · ${i * 10 + 1}–${i * 10 + p.length}` : ''}</a>`).join('')}</div>
      <div class="card list">${path.map((s, i) => lrow(`<b class="num">${i + 1}</b>`, s.o.customer_name, s.o.address || '', `<span class="rt num">${m(s.o.total_amount)}</span>`, 'order', s.o.id)).join('') || empty('map', 'Xəritədə yeri olan sifariş yoxdur')}</div>
      ${none.length ? `<div class="sec"><h2>Xəritə linki olmayanlar</h2></div><div class="card list">${none.map(o => lrow(ic('pin', 'sm'), o.customer_name, o.address || 'Ünvan yoxdur', next, 'order', o.id)).join('')}</div>` : ''}
      <p class="hint">Sıra düz xətt məsafəsinə görə qurulur, Google Maps yolu sizin yerinizdən başlayır. Sifariş kartında Waze linki olan ünvanlar xəritəyə düşür.</p>`,
    a: { order: id => go('order', OV.rows.find(o => o.id === +id)) },
  });
  if (!window.L || !path.length) return;
  const map = mkMap('rmap', null);
  const pts = path.map((s, i) => L.marker(s.ll, { icon: L.divIcon({ className: '', iconSize: [24, 24], iconAnchor: [12, 12], html: `<div class="smark">${i + 1}</div>` }) }).addTo(map).bindPopup(`<b>${i + 1}. ${esc(s.o.customer_name)}</b><br>${esc(s.o.address || '')}`));
  L.polyline(path.map(s => s.ll), { color: getComputedStyle(document.documentElement).getPropertyValue('--pri').trim() || '#0e7442', weight: 3, opacity: .7, dashArray: '6 6' }).addTo(map);
  map.fitBounds(L.featureGroup(pts).getBounds().pad(.15));
};

// Müştərilər xəritədə: borclu — qırmızı, passiv (60+ gün sifarişsiz) — boz, qalanlar — yaşıl
const MV = { zone: '' };
views.cmap = async (_, current) => {
  loading('Müştərilər xəritədə', true);
  const [rows] = await Promise.all([get('customers-map', true), loadLeaflet()]);
  if (!current()) return;
  const shown = rows.filter(c => !MV.zone || c.zone_id === +MV.zone), days = S.boot.settings.inactive_days || 60;
  const kind = c => +c.debt > 0 ? 'debt' : !c.last_order_at || daysAgo(c.last_order_at) > days ? 'idle' : 'ok';
  const n = k => shown.filter(c => kind(c) === k).length;
  page({
    title: 'Müştərilər xəritədə', sub: `${num(shown.length)} müştəri`,
    body: `<div class="chips" style="margin-top:2px">${pickChip('mzone', zn(MV.zone), 'Bütün zonalar', MV.zone)}</div>
      <div id="cmapv" class="mapframe" style="height:62vh"></div>
      <p class="hint"><span class="dotk ok"></span>aktiv ${n('ok')} · <span class="dotk idle"></span>${days}+ gün sifarişsiz ${n('idle')} · <span class="dotk debt"></span>borclu ${n('debt')}. Yalnız Waze/Google linki olan müştərilər görünür.</p>`,
    a: { mzone: async () => { const v = await choose('Zona', [{ id: '', name: 'Bütün zonalar' }, ...zonesActive()], MV.zone); if (v !== undefined) { MV.zone = v; render(); } } },
  });
  const map = mkMap('cmapv', null), canvas = L.canvas({ padding: .3 }), css = getComputedStyle(document.documentElement);
  const col = { ok: css.getPropertyValue('--ok').trim() || '#1a8f4c', idle: '#8a8f98', debt: css.getPropertyValue('--red').trim() || '#c0392b' };
  const pts = shown.map(c => L.circleMarker([c.lat, c.lng], { renderer: canvas, radius: 5, weight: 1, color: '#fff', fillColor: col[kind(c)], fillOpacity: .9 })
    .addTo(map).bindPopup(`<b>${esc(c.name)}</b><br>${esc(zn(c.zone_id))} · bidon ${c.canister_count}${+c.debt > 0 ? ` · borc ${m(c.debt)}` : ''}<br><a href="#" data-cust="${c.id}">Kartı aç</a>`));
  map.on('popupopen', e => e.popup.getElement()?.querySelector('[data-cust]')?.addEventListener('click', ev => { ev.preventDefault(); go('customer', +ev.target.dataset.cust); }));
  if (pts.length) map.fitBounds(L.featureGroup(pts).getBounds().pad(.05));
};

// Vaxtı çatanlar: adi aralığı keçmiş və ya 2 gün içində keçəcək, gözləyən sifarişi olmayan müştərilər
const waText = c => `Salam${c.name ? ', ' + c.name.replace(/^\d+\s*/, '') : ''}! Xanlıqlar Su. Suyunuz bitmək üzrədir, bu gün və ya sabah gətirək?`;
views.due = async (_, current) => {
  loading('Vaxtı çatanlar');
  const rows = await get('due?days=2');
  if (!current()) return;
  const when = c => { const d = Math.round((pd(c.due) - pd(today())) / 864e5); return d < 0 ? `${-d} gün gecikib` : d ? `${d} gün sonra` : 'bu gün'; };
  page({
    title: 'Vaxtı çatanlar', sub: `${rows.length} müştəri`,
    body: `<div class="card list">${rows.map(c => `<div class="lrow"><span class="av ${pd(c.due) < pd(today()) ? 'bad' : ''}">${esc(initials(c.name))}</span>
        <div class="mn" data-act="cust" data-arg="${c.id}"><b>${esc(c.name)}</b><small>${esc(when(c))} · hər ${c.every} gündə${c.repeat_days ? ' (daimi)' : ''} · son ${dlabel(c.last)} · ${esc(zn(c.zone_id))}</small></div>
        <span class="rt">${c.phone ? `<a class="iconbtn cbtn" href="https://wa.me/${intl(phones(c.phone)[0])}?text=${encodeURIComponent(waText(c))}" target="_blank" rel="noopener" aria-label="WhatsApp">${ic('chat')}</a>` : ''}
          ${P().orders ? `<button class="iconbtn cbtn" data-act="order" data-arg="${c.id}" aria-label="Sifariş yarat">${ic('plus')}</button>` : ''}</span></div>`).join('')
      || empty('check', 'Vaxtı çatan müştəri yoxdur', 'Ən azı iki çatdırılmış sifarişi olan və ya daimi sifariş günü yazılan müştərilər burada görünür.')}</div>
      <p class="hint">Aralıq müştərinin öz sifarişləri arasındakı orta gündür. Müştəri kartında "Daimi sifariş" yazılsa, sifariş vaxtında özü yaranır.</p>`,
    a: { cust: id => go('customer', +id), order: async id => { const c = await get('customers/' + id), r = rows.find(x => x.id === +id), p = S.boot.products.find(x => x.active && x.is_canister); go('newOrder', { customer: c, ...(p ? { items: { [p.id]: r.repeat_qty || 1 } } : {}) }); } },
  });
};

// Gün sonu
const DE = { date: '' };
views.dayend = async (_, current) => {
  loading('Gün sonu');
  DE.date = DE.date || today();
  const rows = await get('dayend?date=' + DE.date, true);
  if (!current()) return;
  const card = r => `<div class="card" style="margin-bottom:10px"><div class="kv" style="margin-bottom:6px"><b>${esc(r.name)}</b><span>${ROLE[r.role] || ''}</span></div>
    ${[['Çatdırılan sifariş', r.delivered], ['Verilən dolu bidon', r.full_out], ['Götürülən boş bidon', r.empties_in], ['Anbara verilən boş bidon', r.empties_handed],
       ['Nağd gəlir', m(r.cash)], ['Köçürmə', m(r.transfer)], ['Xərc', m(r.spent)], ['Şirkətə təhvil', m(r.handed)], ['Gözləyən sifariş', r.pending]]
      .map(([k, v]) => `<div class="line"><span class="k">${k}</span><span class="v num">${v}</span></div>`).join('')}
    <div class="total"><span class="k">Cibdə qalan (ümumi)</span><span class="v num">${m(r.balance)}</span></div>
    ${r.empties_in - r.empties_handed > 0 ? `<p class="hint" style="margin:6px 0 0">${r.empties_in - r.empties_handed} boş bidon anbara verilməyib.</p>` : ''}</div>`;
  page({
    title: 'Gün sonu',
    body: `${field('cal', 'Tarix', inp('dedate', DE.date, 'type="date"'))}${rows.map(card).join('') || empty('truck', 'Sürücü yoxdur')}`,
  });
  $('#dedate').onchange = e => { if (e.target.value) { DE.date = e.target.value; render(); } };
};

// Dəyişikliklər jurnalı (yalnız boss/super admin)
const AUDIT_LABEL = {
  'POST /api/orders': 'Sifariş yaradıldı', 'PUT /api/orders/:id': 'Sifariş dəyişdi', 'DELETE /api/orders/:id': 'Sifariş silindi', 'POST /api/orders/:id/complete': 'Sifariş çatdırıldı',
  'POST /api/customers': 'Müştəri yaradıldı', 'PUT /api/customers/:id': 'Müştəri dəyişdi', 'DELETE /api/customers/:id': 'Müştəri silindi', 'POST /api/customers/:id/merge': 'Müştərilər birləşdirildi',
  'POST /api/payments': 'Ödəniş', 'POST /api/expenses': 'Xərc', 'PUT /api/expenses/:id': 'Xərc dəyişdi', 'DELETE /api/expenses/:id': 'Xərc silindi',
  'POST /api/stock': 'Anbar', 'DELETE /api/stock/:id': 'Anbar hərəkəti silindi', 'POST /api/staff': 'İşçi yaradıldı', 'PUT /api/staff/:id': 'İşçi dəyişdi', 'DELETE /api/staff/:id': 'İşçi silindi',
  'POST /api/products': 'Məhsul yaradıldı', 'PUT /api/products/:id': 'Məhsul / qiymət dəyişdi', 'PUT /api/settings': 'Ayarlar dəyişdi', 'POST /api/zones': 'Zona yaradıldı', 'PUT /api/zones/:id': 'Zona dəyişdi',
  'POST /api/calls': 'Zəng qeydi', 'POST /api/site/followup/:id': 'Zəng planı', 'POST /api/site/content': 'Sayt məzmunu', 'POST /api/orders/:id/photo': 'Sifarişə şəkil',
  'POST /api/panel/requests': 'Saytdan sifariş', 'PUT /api/requests/:id': 'Sayt sifarişi baxıldı', 'POST /api/panel/followups': 'Panel: zəng qeydi', 'POST /api/expense-templates': 'Xərc şablonu',
};
const AV = { days: 1, q: '' };
const auditText = x => {
  const d = x.detail || {}, b = d.body || {}, w = d.before || {}, bits = [];
  if (d.id) bits.push('#' + d.id);
  const name = w.customer_name || w.name || b.name; if (name) bits.push(name);
  if (b.amount) bits.push(m(b.amount));
  if (b.items) bits.push(b.items.map(i => `${i.qty} əd.${i.unit_price !== undefined ? ' × ' + m(i.unit_price) : ''}`).join(', '));
  if (b.price !== undefined) bits.push(`qiymət ${w.price !== undefined ? m(w.price) + ' → ' : ''}${m(b.price)}`);
  if (b.canister_count !== undefined && w.canister_count !== undefined && +b.canister_count !== +w.canister_count) bits.push(`bidon ${w.canister_count} → ${b.canister_count}`);
  if (b.status) bits.push(b.status === 'cancelled' ? 'ləğv' : b.status);
  if (b.from) bits.push('birləşən #' + b.from);
  if (w.total_amount !== undefined && x.action.startsWith('DELETE')) bits.push(m(w.total_amount));
  if (b.note) bits.push(b.note);
  return bits.join(' · ');
};
views.audit = async (_, current) => {
  loading('Jurnal');
  const rows = await get('audit?days=' + AV.days, true);
  if (!current()) return;
  const q = lower(AV.q), shown = rows.filter(x => !q || lower(`${x.staff_name} ${AUDIT_LABEL[x.action] || x.action} ${auditText(x)}`).includes(q));
  page({
    title: 'Dəyişikliklər jurnalı', sub: `${shown.length} qeyd`,
    body: `<div class="search">${ic('search', 'sm')}<input id="aq" placeholder="İşçi, müştəri, əməliyyat…" value="${esc(AV.q)}"></div>
      <div class="chips">${[[1, 'Bu gün'], [7, '7 gün'], [30, '30 gün']].map(([d, l]) => `<span class="chip ${AV.days === d ? 'on' : ''}" data-act="days" data-arg="${d}">${l}</span>`).join('')}</div>
      <div class="card list dense">${shown.map(x => lrow(ic(x.action.startsWith('DELETE') ? 'close' : x.action.startsWith('PUT') ? 'edit' : 'plus', 'sm'), AUDIT_LABEL[x.action] || x.action,
        `${x.staff_name || '—'} · ${tlabel(x.at)}${auditText(x) ? ' · ' + auditText(x) : ''}`, '', '', '', x.action.startsWith('DELETE') ? 'bad' : '')).join('') || empty('shield', 'Qeyd yoxdur')}</div>
      <p class="hint">Silinən sifariş və müştərinin silinmədən əvvəlki məlumatı da yazılır. Qeydlər 1 il saxlanır.</p>`,
    a: { days: v => { AV.days = +v; render(); } },
  });
  $('#aq').onchange = e => { AV.q = e.target.value.trim(); render(); };
};

// Təkrar müştərilər (eyni telefon): hansı kartın qalacağını seçib birləşdirmək
views.dupes = async (_, current) => {
  loading('Təkrar müştərilər');
  const rows = await get('customers-dupes', true);
  if (!current()) return;
  const groups = Object.values(rows.reduce((g, c) => ((g[c.k] ??= []).push(c), g), {}));
  page({
    title: 'Təkrar müştərilər', sub: `${groups.length} qrup`,
    body: `<p class="hint" style="margin-top:4px">Eyni telefon nömrəsi ilə bir neçə kart. Qalacaq kartı seçin: o birinin sifarişləri, ödənişləri, zəngləri, ünvanları və bidonları ona keçir, özü passiv olur.</p>
      ${groups.map(g => `<div class="card" style="margin-bottom:10px">${g.map((c, i) => `<label class="check" style="align-items:flex-start"><input type="radio" name="k${c.k}" value="${c.id}" ${i === 0 ? 'checked' : ''}>
          <span><b>#${c.id} ${esc(c.name)}</b><br><small>${esc(phs(c.phone))} · ${esc(c.address || 'ünvansız')} · bidon ${c.canister_count} · ${c.orders} sifariş${+c.debt ? ' · borc ' + m(c.debt) : ''}${c.note ? ' · ' + esc(c.note) : ''}</small></span></label>`).join('')}
        <button class="btn tonal sm" data-act="merge" data-arg="${g[0].k}">Birləşdir</button></div>`).join('') || empty('check', 'Təkrar müştəri yoxdur')}`,
    a: {
      merge: async (k, el) => {
        const g = groups.find(x => x[0].k === k), keep = +document.querySelector(`input[name="k${k}"]:checked`).value, others = g.filter(c => c.id !== keep);
        if (!await ask(`#${keep} saxlanılsın?`, `${others.map(c => '#' + c.id).join(', ')} bu karta birləşəcək və passiv olacaq. Geri qaytarmaq olmur.`, 'Birləşdir')) return;
        await busy(el, async () => { for (const c of others) await send('POST', `customers/${keep}/merge`, { from: c.id }); });
        toast('Birləşdirildi'); render();
      },
    },
  });
};

// Saytdan gələn sifarişlər
views.requests = async (_, current) => {
  loading('Saytdan sifarişlər');
  const rows = await get('requests');
  if (!current()) return;
  page({
    title: 'Saytdan sifarişlər', sub: `${rows.length} yeni`,
    body: `<div class="card list">${rows.map(r => `<div class="lrow"><span class="av pri">${esc(initials(r.name))}</span><div class="mn"><b>${esc(r.name)} · ${r.qty} bidon</b>
        <small>${esc(phs(r.phone))} · ${esc(r.address || 'ünvan yazılmayıb')}${r.note ? ' · ' + esc(r.note) : ''} · ${tlabel(r.created_at)}</small></div>
        <span class="rt"><button class="iconbtn cbtn" data-act="call" data-arg="${r.id}" aria-label="Zəng">${ic('phone')}</button><button class="iconbtn cbtn" data-act="make" data-arg="${r.id}" aria-label="Satış yarat">${ic('plus')}</button><button class="iconbtn cbtn" data-act="drop" data-arg="${r.id}" aria-label="Sil">${ic('close')}</button></span></div>`).join('')
      || empty('check', 'Yeni sorğu yoxdur', 'Saytdakı "Onlayn sifariş" formasından gələn sifarişlər burada görünür.')}</div>`,
    a: {
      call: id => callMenu(rows.find(r => r.id === +id).phone),
      make: id => { const r = rows.find(x => x.id === +id), p = S.boot.products.find(x => x.active && x.is_canister);
        go('newOrder', { name: r.name, phone: phs(r.phone), address: r.address || '', url: '', filled: 0, note: r.note || '', request: r.id, ...(p ? { items: { [p.id]: r.qty } } : {}) }); },
      drop: async id => { if (!await ask('Sorğu silinsin?', 'Satış yaradılmayacaq.', 'Sil', true)) return; await send('PUT', 'requests/' + id, { status: 'rejected' }); render(); },
    },
  });
};

// Sifarişin şəkli: kamera (getUserMedia — brauzerdə və APK-da) və ya qalereya; ən çox 1280 px JPEG
async function shrink(src) {
  const img = await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });
  const k = Math.min(1, 1280 / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height)), c = document.createElement('canvas');
  c.width = Math.round((img.naturalWidth || img.width) * k); c.height = Math.round((img.naturalHeight || img.height) * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  for (let q = .72; q > .3; q -= .12) { const d = c.toDataURL('image/jpeg', q).split(',')[1]; if (d.length < 900000) return d; }
  throw new Error('Şəkil çox böyükdür');
}
async function snapPhoto(title = 'Şəkil çək', onOpen) { // kamera görüntüsündən bir kadr
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 } } });
  try {
    onOpen?.();
    return await new Promise(res => {
      const d = sheet(`<h2>${esc(title)}</h2><video id="snapv" autoplay playsinline muted style="display:block;width:100%;max-height:58vh;object-fit:contain;border-radius:12px;background:#000"></video>
        <div class="row2" style="margin-top:12px"><button class="btn ghost" data-r="0">Ləğv et</button><button class="btn primary" data-r="1">${ic('check', 'sm')}Çək</button></div>`, res);
      const v = d.querySelector('#snapv'); v.srcObject = stream;
      d.addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (!b) return;
        if (b.dataset.r !== '1') return d.shut();
        const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0); d.shut(c.toDataURL('image/jpeg', .9)); });
    });
  } finally { stream.getTracks().forEach(t => t.stop()); }
}
async function orderPhoto(o, how) {
  let src;
  if (how === 'cam') src = await snapPhoto().catch(() => { toast('Kamera açılmadı — qalereyadan seçin'); });
  else src = await new Promise(res => { const i = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' }); i.onchange = () => { const f = i.files[0]; if (!f) return res(); const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); }; i.click(); });
  if (!src) return;
  await send('POST', `orders/${o.id}/photo`, { data: await shrink(src) });
  o.has_photo = true; toast('Şəkil saxlanıldı'); render();
}
async function showPhoto(o) {
  const r = await get(`orders/${o.id}/photo`, true);
  if (!r.data) return toast('Şəkil yoxdur');
  const d = sheet(`<h2>Sifariş ${oid(o)} — şəkil</h2><img src="data:image/jpeg;base64,${r.data}" alt="" style="width:100%;border-radius:12px"><p class="hint">${esc(r.staff || '')} · ${tlabel(r.at)}</p>`);
  d.querySelector('img').onclick = () => d.shut();
}
