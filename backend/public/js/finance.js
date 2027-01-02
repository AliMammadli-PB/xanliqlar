'use strict';
// ── zəng mərkəzi ────────────────────────────────────────────────────────────
const RESULTS = ['Sifariş verəcək', 'Fikirləşəcək', 'Sonra zəng et', 'Bidonu qaytaracaq', 'İmtina etdi', 'Nömrə səhvdir', 'Digər'];
const CL = { skip: 0, talked: null, result: '' };
// one — müştəri kartından açılanda: yalnız həmin müştəriyə qeyd yazılır
views.calls = async (one, current) => {
  if (!$('#cnote')) { loading('Zəng mərkəzi'); CL.talked = null; CL.result = ''; }
  const r = one ? { customer: one } : await get('calls/next?skip=' + CL.skip), c = r.customer, d = c && daysAgo(c.last_order_at);
  if (!current()) return;
  const note = $('#cnote')?.value || '';
  page({
    title: 'Zəng mərkəzi',
    body: `${one ? '' : `<div class="daysum" style="margin-top:6px"><span>Bu gün zənglər</span><div class="progress"><i style="width:${Math.min(100, r.today / Math.max(1, r.limit) * 100)}%"></i></div><b class="num">${r.today} / ${r.limit}</b></div>`}
      ${!c ? empty('check', 'Siyahı bitdi', 'Zəng ediləcək passiv müştəri qalmayıb. Sabah siyahı yenilənəcək.') : `
      <h2 class="group">${one ? 'Müştəri' : 'Zəng ediləcək'}</h2>
      <div class="card who-card"><div class="head"><div class="name">${esc(c.name)}</div><span class="badge wait">${d == null ? 'sifarişsiz' : d + ' gün passiv'}</span></div>
        <div class="sub num">${esc(phs(c.phone))} · ${esc(zn(c.zone_id))} · bidon ${c.canister_count} · borc <span class="${c.debt > 0 ? 'debt' : ''}">${m(Math.max(0, c.debt))}</span></div>
        <div class="row2"><button type="button" class="btn primary sm" data-act="call">${ic('phone', 'sm')}Zəng et</button>${one ? '' : '<button class="btn ghost sm" data-act="skip">Keç</button>'}</div></div>
      <div class="seg">${[[1, 'Danışıldı'], [0, 'Danışılmadı']].map(([k, l]) => `<button type="button" class="chip ${CL.talked === k ? 'on' : ''}" data-act="talked" data-arg="${k}" aria-pressed="${CL.talked === k}">${l}</button>`).join('')}</div>
      <h2 class="group">Nəticə</h2>
      <div class="chips wrap" style="margin:0 0 10px">${RESULTS.map(x => `<span class="chip ${CL.result === x ? 'on' : ''}" data-act="result" data-arg="${x}">${x}</span>`).join('')}</div>
      ${field('note', 'Qeyd', inp('cnote', note, 'placeholder="Qısa qeyd"'))}
      <div class="row2"><button class="btn primary" data-act="save">Yadda saxla${one ? '' : ' · növbəti'}</button>${P().orders ? `<button class="btn ghost" data-act="order">Sifariş yarat</button>` : ''}</div>`}`,
    a: {
      skip: () => { CL.skip++; CL.talked = null; CL.result = ''; render(); },
      talked: v => { CL.talked = +v; render(); }, result: v => { CL.result = v; render(); },
      order: () => go('newOrder', { customer: c }), call: () => callMenu(c.phone, c.phone_names),
      save: (_, el) => busy(el, async () => {
        if (CL.talked == null) return toast('Danışıldı / danışılmadı seçin');
        await send('POST', 'calls', { customer_id: c.id, talked: !!CL.talked, result: CL.result, note: val('cnote') });
        if (CL.talked && CL.result === 'Bidonu qaytaracaq') await send('POST', 'site/followup/' + c.id, { action: 'pickup_request' }).catch(e => toast(e.message)); // artıq toplamadadırsa server deyir
        CL.talked = null; CL.result = '';
        if (one) { toast('Saxlanıldı'); return back(); }
        $('#cnote').value = ''; render();
      }),
    },
  });
};

// ── borclar ─────────────────────────────────────────────────────────────────
const DV = { zone: '' };
views.debts = async (_, current) => {
  loading('Borclar');
  const r = await get('debts?zone=' + DV.zone);
  if (!current()) return;
  page({
    title: 'Borclar',
    body: `${hero('Ümumi borc', `${num(r.total)}<small>₼</small>`, { stats: [['Borclu müştəri', num(r.count)], ['Orta borc', m(r.count ? Math.round(r.total / r.count) : 0)]] })}
      ${myZones().length ? '' : `<div class="chips">${pickChip('dzone', zn(DV.zone), 'Bütün zonalar', DV.zone)}</div>`}
      <div class="card list dense">${r.rows.map(c => { const d = daysAgo(c.last_order_at); return lrow(esc(initials(c.name)), c.name, `${zn(c.zone_id)}${d == null ? '' : ' · son sifariş ' + d + ' gün əvvəl'}`, `<span class="rt debt num">${m(c.debt)}</span>`, 'cust', c.id, 'bad'); }).join('') || empty('check', 'Borclu müştəri yoxdur', DV.zone ? 'Bu zonada bütün borclar bağlanıb.' : 'Bütün borclar bağlanıb.')}</div>`,
    a: { cust: id => go('customer', +id),
      dzone: async () => { const v = await choose('Zona', [{ id: '', name: 'Bütün zonalar' }, ...zonesActive()], DV.zone); if (v !== undefined) { DV.zone = v; render(); } } },
  });
};

// ── kassa və xərc ───────────────────────────────────────────────────────────
const KV = { staff: '', days: '', tab: 'in' };
// Kassa: yuxarıda düymələr (Ödənişlər · Xərclər · Təhvil · Hamısı) — basanda siyahı dəyişir; dövr seçimi, günlərə bölünmüş tam detal
// 30 gün — standart dövr və "cash" ünvanı (oflayn keş və növbə onu yeniləyir)
const KPER = [['0', 'Bu gün'], ['7', '7 gün'], ['', '30 gün'], ['all', 'Hamısı']];
const KTABS = [['in', 'Ödənişlər'], ['out', 'Xərclər'], ['hand', 'Təhvil'], ['all', 'Hamısı']];
const cashPath = () => 'cash' + (KV.staff || KV.days ? '?' + new URLSearchParams({ ...(KV.staff && { staff: KV.staff }), ...(KV.days && { days: KV.days }) }) : '');
const kindOf = x => x.kind === 'in' ? 'in' : x.title === 'təhvil' ? 'hand' : 'out';
const sumOf = xs => round2(xs.reduce((s, x) => s + (x.kind === 'in' ? +x.amount : -x.amount), 0)); // girən +, çıxan −
const sgn = v => (v > 0 ? '+' : v < 0 ? '−' : '') + m(Math.abs(v));
const moveRow = x => x.kind === 'in'
  ? lrow(ic('coin', 'sm'), x.title, [x.order_id ? `Sifariş #${x.order_id}` : 'Borc ödənişi', x.sub === 'cash' ? 'nağd' : 'köçürmə', tlabel(x.at), x.address, x.note].filter(Boolean).join(' · '), `<span class="rt num pos">+${m(x.amount)}</span>`, x.customer_id ? 'cust' : '', x.customer_id || '', 'on')
  : lrow(ic('wallet', 'sm'), x.title === 'təhvil' ? 'Şirkətə təhvil' : x.title, [tlabel(x.at), x.note, x.photo === true ? 'qəbz var' : x.photo === false ? 'qəbz yoxdur' : ''].filter(Boolean).join(' · '), `<span class="rt num">−${m(x.amount)}</span>`, x.photo ? 'rcpt' : P().admin && x.id ? 'edit' : '', x.id || '');
const byDay = rows => { // gün başlığı, günün yazı sayı və cəmi
  const days = {}; rows.forEach(x => (days[ymd(new Date(x.at))] ??= []).push(x));
  return Object.entries(days).map(([d, xs]) => `<div class="sec"><h2>${overviewDate(d)}</h2><span class="num">${xs.length} · ${sgn(sumOf(xs))}</span></div><div class="card list">${xs.map(moveRow).join('')}</div>`).join('');
};
views.cash = async (_, current) => {
  loading('Kassa');
  const [r, staff] = await Promise.all([get(cashPath(), true), P().admin ? get('staff').catch(() => S.boot.drivers) : []]);
  if (!current()) return;
  KV.tab ||= 'in';
  const of = k => r.moves.filter(x => k === 'all' || kindOf(x) === k), rows = of(KV.tab);
  const who = (staff.find?.(s => String(s.id) === String(KV.staff)) || {}).name;
  page({
    title: 'Kassa', sub: KV.staff ? esc(who || '') : '',
    body: `${P().admin ? `<div class="chips" style="margin-top:2px">${pickChip('kstaff', who, 'Mənim kassam', KV.staff)}</div>` : ''}
      ${hero('Cibdə olan pul', `${num(r.balance)}<small>₼</small>`, { stats: [['Bu günün gəliri', '+' + m(r.collected_today), 'pos'], ['Bu gün xərc', '−' + m(r.spent_today)]] })}
      ${KV.staff ? '' : `<div class="row2" style="margin-top:10px"><button class="btn tonal sm" data-act="expense">${ic('plus', 'sm')}Xərc əlavə et</button><button class="btn ghost sm" data-act="hand">${ic('wallet', 'sm')}Təhvil ver</button></div>`}
      ${P().admin ? `<button class="btn ghost sm" style="margin-top:8px" data-act="rcpts">${ic('map', 'sm')}Qəbzlər xəritədə</button>` : ''}
      <div class="seg ktabs" style="margin-top:14px" role="tablist">${KTABS.map(([k, l]) => `<button type="button" role="tab" class="chip ${KV.tab === k ? 'on' : ''}" data-act="ktab" data-arg="${k}" aria-selected="${KV.tab === k}">${l}<small class="num">${sgn(sumOf(of(k)))}</small></button>`).join('')}</div>
      <div class="chips" style="margin:10px 0 0" aria-label="Dövr">${KPER.map(([k, l]) => `<button type="button" class="chip ${KV.days === k ? 'on' : ''}" data-act="days" data-arg="${k}" aria-pressed="${KV.days === k}">${l}</button>`).join('')}</div>
      <div class="sec"><h2>${rows.length} yazı</h2><span class="num ${sumOf(rows) > 0 ? 'pos' : ''}">${sgn(sumOf(rows))}</span></div>
      ${byDay(rows) || `<div class="card">${empty('wallet', 'Bu dövrdə yazı yoxdur')}</div>`}
      ${r.moves.length >= 3000 ? '<p class="hint">Ən son 3000 yazı göstərilir — daha qısa dövr seçin.</p>' : ''}`,
    a: { edit: id => go('expense', { edit: r.moves.find(x => x.kind === 'out' && String(x.id) === id) }), rcpt: id => showReceipt(id).catch(e => toast(e.message)), rcpts: () => go('receipts'), expense: () => go('expense', {}), hand: () => go('expense', { hand: true, balance: r.balance }),
      cust: id => go('customer', +id), days: v => { KV.days = v; render(); }, ktab: v => { KV.tab = v; render(); },
      kstaff: async () => { const v = await choose('Kassa', [{ id: '', name: 'Mənim kassam' }, ...staff.filter(s => s.active !== false && s.id !== U().id)], KV.staff); if (v !== undefined) { KV.staff = v; render(); } } },
  });
};
// ── qəbz: yerində kamera ilə şəkil + telefonun yeri ─────────────────────────
const noRcpt = c => /maaş|avans/i.test(c); // işçi öz maaşını və avansını götürəndə qəbz olmur (serverdə də eyni qayda)
const gpsOnce = o => new Promise((ok, no) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }), no, o) : no({ code: 2 }));
// Dəqiq yer 12 saniyəyə tapılmasa təxmini yer götürülür; icazə yoxdursa { denied }, tapılmasa {}
const whereAmI = () => Promise.race([
  gpsOnce({ enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }).catch(e => e.code === 1 ? { denied: true } : gpsOnce({ enableHighAccuracy: false, timeout: 6000, maximumAge: 60000 }).catch(() => ({}))),
  new Promise(ok => setTimeout(ok, 30000, {}))]);
// Qalereya qəsdən yoxdur: köhnə və ya başqasının qəbzi əlavə olunmasın
async function takeReceipt() {
  let at;
  const src = await snapPhoto('Qəbzin şəklini çək', () => { at = whereAmI(); }).catch(() => { toast('Kamera açılmadı — telefonun ayarlarında kameraya icazə verin'); });
  if (!src) return;
  const taken_at = Date.now(), data = await shrink(src);
  toast('Yer təyin olunur…');
  const { denied, ...ll } = await at;
  if (denied && !P().admin) { toast('Yer icazəsi verilməyib — telefonun ayarlarında icazə verib yenidən çəkin'); return; }
  return { data, taken_at, ...ll };
}
const accText = x => x.lat == null ? 'Yer tapılmadı' : `Yer xəritədə qeyd olundu${x.acc ? ` · dəqiqlik ${num(x.acc)} m` : ''}`;
async function showReceipt(id) {
  const r = await get(`expenses/${id}/photo`);
  const d = sheet(`<h2>${esc(r.category)} — ${m(r.amount)}</h2><p class="hint" style="margin-top:0">${esc([r.staff, 'çəkilib ' + tlabel(r.taken_at), r.note].filter(Boolean).join(' · '))}</p>
    <img src="data:image/jpeg;base64,${esc(r.data)}" alt="Qəbzin şəkli" style="width:100%;border-radius:12px">
    ${r.lat == null ? '' : '<div id="rcmap" class="mapframe" style="height:220px;min-height:0;margin-top:12px"></div>'}<p class="hint">${accText(r)}</p>
    <div class="row2">${r.lat == null ? '' : `<a class="btn ghost" href="https://www.google.com/maps/search/?api=1&query=${+r.lat},${+r.lng}" target="_blank" rel="noopener">${ic('map', 'sm')}Google Maps</a>`}${P().admin ? '<button class="btn ghost" data-r="edit">Düzəlt</button>' : ''}<button class="btn primary" data-r="ok">Bağla</button></div>`,
    v => v && go('expense', { edit: { id: +id, title: r.category, amount: r.amount, sub: r.note || '' } }));
  d.addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b) d.shut(b.dataset.r === 'edit'); });
  if (r.lat == null) return;
  await loadLeaflet().catch(e => toast(e.message));
  if (!window.L || !d.isConnected) return;
  const map = mkMap('rcmap', null).setView([r.lat, r.lng], 16);
  L.marker([r.lat, r.lng], { icon: L.divIcon({ className: '', iconSize: [24, 24], iconAnchor: [12, 12], html: '<div class="smark">₼</div>' }) }).addTo(map);
  setTimeout(() => d.isConnected && map.invalidateSize(), 350);
}
// Bütün işçilərin qəbzləri: xəritə + siyahı (boss və super admin)
const RC = { days: '' };
views.receipts = async (_, current) => {
  if (!$('#rcall')) loading('Qəbzlər');
  const [rows] = await Promise.all([get('receipts' + (RC.days ? '?days=' + RC.days : '')), loadLeaflet().catch(e => toast(e.message))]);
  if (!current()) return;
  const on = rows.filter(x => x.lat != null), none = rows.filter(x => x.photo === false).length;
  page({
    title: 'Qəbzlər', sub: `${rows.length} xərc${none ? ` · ${none} qəbzsiz` : ''}`,
    body: `<div class="chips" style="margin-top:2px" aria-label="Dövr">${KPER.map(([k, l]) => `<button type="button" class="chip ${RC.days === k ? 'on' : ''}" data-act="days" data-arg="${k}" aria-pressed="${RC.days === k}">${l}</button>`).join('')}</div>
      <div id="rcall" class="mapframe" style="margin-top:10px"></div>
      <div class="card list" style="margin-top:12px">${rows.map(x => lrow(ic(x.lat != null ? 'pin' : 'wallet', 'sm'), `${x.staff || 'Silinmiş işçi'} — ${x.category}`, [tlabel(x.spent_at), x.note, x.photo === false ? 'qəbz yoxdur' : x.photo && x.lat == null ? 'yer tapılmadı' : ''].filter(Boolean).join(' · '),
        `<span class="rt num">−${m(x.amount)}</span>`, x.photo ? 'rcpt' : 'edit', x.id, x.photo ? 'on' : '')).join('') || empty('wallet', 'Bu dövrdə xərc yoxdur')}</div>`,
    a: { days: v => { RC.days = v; render(); }, rcpt: id => showReceipt(id).catch(e => toast(e.message)),
      edit: id => { const x = rows.find(r => String(r.id) === id); go('expense', { edit: { id: x.id, title: x.category, amount: x.amount, sub: x.note } }); } },
  });
  if (!window.L) return;
  const map = mkMap('rcall', null);
  const pts = on.map(x => L.marker([x.lat, x.lng], { icon: L.divIcon({ className: '', iconSize: [24, 24], iconAnchor: [12, 12], html: '<div class="smark">₼</div>' }) }).addTo(map).on('click', () => showReceipt(x.id).catch(e => toast(e.message))));
  if (pts.length) map.fitBounds(L.featureGroup(pts).getBounds().pad(.15), { maxZoom: 16 });
};
const EXP_CATS = ['Yanacaq', 'Təmir', 'Yemək', 'Cərimə', 'Daşınma', 'Digər'];
// Kateqoriyaları boss və super admin dəyişir (settings.expense_cats); siyahı boşdursa ilkin dəst
const expCats = () => S.boot.settings.expense_cats?.length ? S.boot.settings.expense_cats : EXP_CATS;
views.expense = X => {
  const E = X.edit, cats = expCats();
  X.cat = X.cat ?? (E ? E.title : X.hand ? 'təhvil' : cats[0]); X.uuid = X.uuid ?? uuid();
  const hand = X.cat === 'təhvil', admin = P().admin && !hand;
  const tpls = E || hand ? [] : S.boot.expense_templates || [], tpl = tpls.find(t => t.id === X.tpl);
  const reboot = async () => { S.boot = await get('bootstrap'); };
  const redraw = () => { const a = $('#eamount').value, n = $('#enote').value; render(); $('#eamount').value = a; $('#enote').value = n; };
  const setCats = async list => { await send('PUT', 'settings', { expense_cats: list }); S.boot = await get('bootstrap', true); };
  page({
    title: E ? (hand ? 'Təhvili düzəlt' : 'Xərci düzəlt') : hand ? 'Şirkətə təhvil ver' : 'Xərc əlavə et',
    body: `${E || hand ? '' : `<h2 class="group">Şablonlar</h2>
      ${tpls.length ? `<div class="chips wrap" style="margin:0 0 10px">${tpls.map(t => `<button type="button" class="chip ${X.tpl === t.id ? 'on' : ''}" data-act="tpl" data-arg="${t.id}">${esc([t.note || t.category, +t.amount ? m(t.amount) : ''].filter(Boolean).join(' · '))}</button>`).join('')}</div>` : '<p class="hint">Tez-tez yazılan xərci aşağıda doldurub şablon kimi saxlayın — növbəti dəfə bir toxunuşla dolacaq.</p>'}
      ${tpl && (P().admin || tpl.staff_id === U().id) ? `<button type="button" class="btn ghost sm" data-act="deltpl" style="margin-bottom:10px">${ic('close', 'sm')}Seçilmiş şablonu sil</button>` : ''}`}
      <h2 class="group">Kassa əməliyyatı</h2>
      ${hand ? '' : `<div class="chips wrap" style="margin:0 0 12px">${[...new Set([...cats, X.cat])].map(c => `<span class="chip ${X.cat === c ? 'on' : ''}" data-act="cat" data-arg="${esc(c)}">${esc(c)}</span>`).join('')}</div>`}
      ${admin ? `<div class="row2" style="margin:-4px 0 12px"><button class="btn ghost sm" data-act="addcat">${ic('plus', 'sm')}Yeni kateqoriya</button><button class="btn ghost sm" data-act="delcat">«${esc(X.cat)}» sil</button></div>` : ''}
      ${field('coin', 'Məbləğ (₼)', inp('eamount', E ? E.amount : X.hand && X.balance > 0 ? X.balance : '', 'inputmode="decimal"'))}
      ${field('note', 'Qeyd', inp('enote', E ? E.sub : '', 'placeholder="İstəyə görə"'))}
      ${E || hand ? '' : `<h2 class="group">Qəbz</h2>
      ${X.shot ? `<img src="data:image/jpeg;base64,${X.shot.data}" alt="Qəbzin şəkli" style="display:block;width:100%;max-height:260px;object-fit:contain;border-radius:12px;background:var(--sunken)"><p class="hint">${accText(X.shot)}</p>` : `<p class="hint">${noRcpt(X.cat) ? 'Maaş və avansda qəbz lazım deyil. ' : P().admin ? 'İstəyə görə. ' : 'Mütləqdir. '}Şəkil yalnız kamera ilə çəkilir, çəkildiyi yer xəritədə saxlanır.</p>`}
      <button type="button" class="btn ${X.shot ? 'ghost' : 'tonal'}" style="margin-bottom:14px" data-act="shot">${ic('video', 'sm')}${X.shot ? 'Yenidən çək' : 'Qəbzin şəklini çək'}</button>
      <button type="button" class="btn ghost sm" data-act="savetpl">${ic('plus', 'sm')}Şablon kimi saxla</button>`}
      ${E ? `<button class="btn danger" style="margin-top:10px" data-act="del">${hand ? 'Təhvili sil' : 'Xərci sil'}</button>` : ''}`,
    foot: `<button class="btn primary" data-act="save">${ic('check', 'sm')}Yadda saxla</button>`,
    a: {
      cat: v => { X.cat = v; redraw(); },
      shot: (_, el) => busy(el, async () => { const s = await takeReceipt(); if (!s) return; X.shot = s; if (currentView().arg === X) redraw(); }),
      tpl: v => { const t = tpls.find(x => x.id === +v); X.tpl = t.id; X.cat = t.category; render(); $('#eamount').value = +t.amount || ''; $('#enote').value = t.note; if (!+t.amount) $('#eamount').focus(); },
      savetpl: (_, el) => busy(el, async () => {
        const amount = parseFloat(val('eamount') || '0');
        if (!(amount >= 0)) return toast('Məbləğ səhvdir');
        if (tpls.some(t => t.category === X.cat && +t.amount === amount && t.note === val('enote'))) return toast('Belə şablon artıq var');
        const r = await send('POST', 'expense-templates', { category: X.cat, amount, note: val('enote') });
        await reboot(); X.tpl = r.id; redraw(); toast('Şablon saxlanıldı');
      }),
      deltpl: async () => { if (!await ask('Şablon silinsin?', 'Yazılmış xərclər dəyişmir.', 'Sil', true)) return; await send('DELETE', 'expense-templates/' + tpl.id); await reboot(); X.tpl = null; redraw(); },
      addcat: async () => { const n = await askText('Yeni kateqoriya'); if (!n) return; if (!cats.includes(n)) await setCats([...cats, n]); X.cat = n; redraw(); },
      delcat: async () => {
        if (!cats.includes(X.cat)) return toast('Bu kateqoriya artıq siyahıda yoxdur');
        if (cats.length < 2) return toast('Ən azı bir kateqoriya qalmalıdır');
        if (!await ask(`«${X.cat}» siyahıdan silinsin?`, 'Əvvəl yazılmış xərclər dəyişmir.', 'Sil', true)) return;
        await setCats(cats.filter(c => c !== X.cat)); X.cat = E ? E.title : expCats()[0]; redraw();
      },
      del: async () => { if (await ask(hand ? 'Təhvil silinsin?' : 'Xərc silinsin?', `${m(E.amount)} işçinin kassasına qayıdır.`, 'Sil', true)) { await send('DELETE', 'expenses/' + E.id); toast('Silindi'); back(); } },
      save: (_, el) => busy(el, async () => {
        const amount = parseFloat(val('eamount'));
        if (!(amount > 0)) return toast('Məbləğ daxil edin');
        if (E) { await send('PUT', 'expenses/' + E.id, { category: X.cat, amount, note: val('enote') }); toast('Saxlanıldı'); return back(); }
        if (!hand && !X.shot && !P().admin && !noRcpt(X.cat)) return toast('Əvvəlcə qəbzin şəklini çəkin');
        const r = await send('POST', 'expenses', { client_uuid: X.uuid, category: X.cat, amount, note: val('enote'), ...(hand ? {} : X.shot) }, true);
        haptic(1); if (!r.queued) toast('Yazıldı'); back();
      }),
    },
  });
};

// ── anbar ───────────────────────────────────────────────────────────────────
// Anbar yazıları internetsiz də növbəyə düşür (client_uuid təkrarı önləyir); qalıq siyahısı onlayn olanda təzələnir
const SV = { days: 0 };
const STOCK_DAYS = [[0, 'Bu gün'], [6, '7 gün'], [29, '30 gün']];
views.stock = async (_, current) => {
  if (!$('#app .hero')) loading('Anbar');
  const r = await get('stock?days=' + SV.days, true);
  if (!current()) return;
  const admin = P().admin, total = r.products.reduce((s, p) => s + p.stock, 0);
  const loads = r.loads || [], per = STOCK_DAYS.find(([d]) => d === SV.days)[1]; // loads internetsiz açılan köhnə nüsxədə yoxdur
  const move = x => x.kind === 'load' ? [ic('truck', 'sm'), `${x.driver} ${x.qty < 0 ? 'götürdü' : 'qaytardı'} — ${x.product}`, (x.qty > 0 ? '+' : '−') + Math.abs(x.qty)] : x.kind === 'empties'
    ? [ic('rotate', 'sm'), x.qty < 0 ? 'Boş bidon göndərildi' : `Boş bidon — ${x.driver || 'sürücüsüz'}`, (x.qty > 0 ? '+' : '−') + Math.abs(x.qty)]
    : [ic(x.kind === 'in' ? 'box' : 'edit', 'sm'), `${x.kind === 'in' ? 'Mal qəbulu' : 'Sayım düzəlişi'} — ${x.product || 'Boş bidon'}`, (x.qty > 0 ? '+' : '−') + Math.abs(x.qty)];
  page({
    title: 'Anbar',
    body: `${hero('Anbarda satışa hazır', `${num(total)}<small>ədəd</small>`, { stats: [['Anbardakı boş bidon', r.empties], ['Müştərilərdə', r.at_customers], ['Sürücülərdə', r.drivers.reduce((s, d) => s + Math.max(0, d.left), 0)]] })}
      <div class="row2" style="margin-top:10px"><button class="btn tonal sm" data-act="load">${ic('truck', 'sm')}Sürücü su götürür</button><button class="btn ghost sm" data-act="recv">${ic('plus', 'sm')}Mal qəbulu</button><button class="btn ghost sm" data-act="emp">${ic('rotate', 'sm')}Boş bidon qəbulu</button><button class="btn ghost sm" data-act="out">${ic('truck', 'sm')}Boş bidon göndər</button></div>
      <div class="sec"><h2>Qalıq</h2></div>
      <div class="card list">${r.products.map(p => lrow(ic('drop', 'sm'), p.name, p.tracked ? 'Sürücü götürəndə azalır (yazılmayıbsa, satışda)' : 'Hələ qəbul yazılmayıb', `<span class="rt num">${p.stock} ədəd</span>`, admin ? 'adjust' : '', p.id)).join('')}${lrow(ic('rotate', 'sm'), 'Boş bidon', 'Sürücülər təhvil verəndə artır, doluma göndəriləndə azalır', `<span class="rt num">${r.empties} ədəd</span>`, admin ? 'adjemp' : '', '')}</div>
      ${admin ? '<p class="hint">Sayım fərqi varsa məhsula toxunub faktiki qalığı yazın.</p>' : ''}
      <div class="sec"><h2>Sürücülərin götürdüyü su</h2></div>
      <div class="chips" style="margin-top:0">${STOCK_DAYS.map(([d, l]) => `<span class="chip ${SV.days === d ? 'on' : ''}" data-act="days" data-arg="${d}">${l}</span>`).join('')}</div>
      <div class="card list">${loads.map(d => lrow(ic('truck', 'sm'), d.name, `Götürüb ${d.taken} · satıb ${d.sold}`,
        `<span class="rt num">${d.van == null ? 'qeyd yoxdur' : d.van < 0 ? `${-d.van} artıq satıb` : `maşında ${d.van}`}</span>`, 'loadd', d.id, d.van >= 0 && d.van != null ? 'on' : '')).join('') || empty('truck', 'Sürücü yoxdur')}</div>
      ${loads.some(d => d.van < 0) ? '<p class="hint">«Artıq satıb» — sürücünün götürdüyü suyun bir hissəsi yazılmayıb.</p>' : ''}
      <div class="sec"><h2>Sürücülərin boş bidonları · ${per}</h2></div>
      <div class="card list">${r.drivers.map(d => { return lrow(ic('truck', 'sm'), d.name, `Müştəridən götürüb ${d.collected} · anbara verib ${d.handed}`,
        `<span class="rt num">${d.left > 0 ? `${d.left} təhvil verməyib` : d.left < 0 ? `${-d.left} artıq` : 'tam'}</span>`, 'empd', d.id ?? '', d.left ? '' : 'on'); }).join('') || empty('truck', 'Sürücü yoxdur')}</div>
      <div class="sec"><h2>Hərəkətlər</h2></div>
      <div class="card list">${r.moves.map(x => { const [i, t, q] = move(x); return lrow(i, t, `${x.note ? x.note + ' · ' : ''}${x.staff || ''} · ${tlabel(x.created_at)}`, `<span class="rt num">${q}</span>`, admin ? 'del' : '', x.id); }).join('')
        || empty('box', 'Anbar hərəkəti yoxdur', 'Mal qəbulu, sürücülərin götürdüyü su və boş bidon təhvilləri burada sıralanacaq.')}</div>
      ${admin && r.moves.length ? '<p class="hint">Səhv yazılmış hərəkəti silmək üçün ona toxunun.</p>' : ''}`,
    a: {
      load: () => go('stockForm', { kind: 'load', products: r.products }), loadd: id => go('stockForm', { kind: 'load', products: r.products, driver: id }),
      recv: () => go('stockForm', { kind: 'in', products: r.products }),
      emp: () => go('stockForm', { kind: 'empties' }), empd: id => go('stockForm', { kind: 'empties', driver: id }),
      out: () => go('stockForm', { kind: 'empties', out: true, have: r.empties }), adjemp: () => go('stockForm', { kind: 'adjust', empties: true, have: r.empties }),
      adjust: id => go('stockForm', { kind: 'adjust', products: r.products, product: +id }),
      days: v => { SV.days = +v; render(); },
      del: async id => { const x = r.moves.find(m => String(m.id) === id), [, t, q] = move(x); if (await ask('Hərəkət silinsin?', `${t}: ${q}. Qalıq əvvəlki halına qayıdır.`, 'Sil', true)) { await send('DELETE', 'stock/' + id); toast('Silindi'); render(); } },
    },
  });
};
views.stockForm = X => {
  X.uuid = X.uuid ?? uuid();
  const emp = X.kind === 'empties', adj = X.kind === 'adjust', load = X.kind === 'load', cur = () => X.empties ? X.have : X.products.find(p => p.id === +val('sprod'))?.stock ?? 0;
  page({
    title: load ? 'Sürücünün götürdüyü su' : X.out ? 'Boş bidon göndər' : emp ? 'Boş bidon qəbulu' : adj ? 'Sayım düzəlişi' : 'Mal qəbulu',
    body: `${load ? `<div class="seg">${[[0, 'Götürür'], [1, 'Satılmayanı qaytarır']].map(([k, l]) => `<button type="button" class="chip ${+!!X.ret === k ? 'on' : ''}" data-act="ret" data-arg="${k}" aria-pressed="${+!!X.ret === k}">${l}</button>`).join('')}</div>
      ${field('truck', 'Sürücü', sel('sdrv', S.boot.drivers, X.driver, 'Seçin'), chev)}` : ''}
      <h2 class="group">${load ? (X.ret ? 'Maşından anbara qayıdan dolu bidon' : 'Satış üçün anbardan çıxan dolu bidon') : X.out ? `Doluma və ya zavoda gedən (anbarda ${X.have} ədəd var)` : emp ? 'Sürücü anbara təhvil verir' : adj ? 'Anbarda faktiki sayılan' : 'Anbara daxil olan mal'}</h2>
      ${X.out || X.empties ? '' : emp ? field('truck', 'Sürücü', sel('sdrv', S.boot.drivers, X.driver, 'Sürücüsüz (müştəri özü gətirib)'), chev)
        : field('drop', 'Məhsul', sel('sprod', X.products, X.product ?? X.products[0]?.id), chev)}
      ${field('box', emp ? 'Boş bidon sayı' : adj ? 'Faktiki qalıq (ədəd)' : 'Say (ədəd)', inp('sqty', X.n ?? '', 'type="number" inputmode="numeric" min="0" step="1"'))}
      ${field('note', 'Qeyd', inp('snote', X.note ?? '', 'placeholder="İstəyə görə"'))}
      ${adj ? '<p class="hint">Sistemdəki qalıqla fərq düzəliş kimi yazılır.</p>' : ''}`,
    foot: `<button class="btn primary" data-act="save">${ic('check', 'sm')}Yadda saxla</button>`,
    a: {
      ret: v => { Object.assign(X, { ret: +v, driver: val('sdrv'), product: +val('sprod'), n: val('sqty'), note: val('snote') }); render(); },
      save: (_, el) => busy(el, async () => {
        const n = parseInt(val('sqty'), 10);
        if (load && !val('sdrv')) return toast('Sürücünü seçin');
        if (!(n >= 0) || (!adj && !n)) return toast('Sayı daxil edin');
        if (X.out && n > X.have) return toast(`Anbarda ${X.have} boş bidon var`);
        const qty = adj ? n - cur() : X.out || (load && !X.ret) ? -n : n;
        if (!qty) return toast('Qalıq onsuz da belədir');
        const r = await send('POST', 'stock', { client_uuid: X.uuid, kind: X.kind, qty, note: val('snote'), ...(X.empties ? { empties: true } : X.out ? {} : emp ? { driver_id: val('sdrv') || null } : { product_id: +val('sprod'), ...(load ? { driver_id: val('sdrv') } : {}) }) }, true);
        haptic(1); if (!r.queued) toast('Yazıldı'); back();
      }),
    },
  });
};
