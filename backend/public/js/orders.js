'use strict';
// ── sifarişlər ──────────────────────────────────────────────────────────────
const OV = { day: today(), status: 'pending', driver: '', zone: '', rows: [] };
const ostatus = o => S.done[o.id] && o.status === 'pending' ? 'completed' : o.status;
const itemsText = o => (o.items || []).map(i => `${i.name} × ${i.qty}`).join(', ') || (o.pickup ? 'Boş bidon götürmə' : '');
const BADGE = { pending: '<span class="badge wait">Gözləyir</span>', completed: `<span class="badge done">Çatdı</span>`, cancelled: '<span class="badge cancel">Ləğv</span>' };
const oid = o => o.id < 0 ? 'yeni' : '#' + o.id; // mənfi id — hələ serverə göndərilməyib
const LOCAL = '<span class="badge local">göndərilməyib</span>';
const orderCard = o => `
  <div class="order" data-act="order" data-arg="${o.id}">
    <div class="top"><div class="who">${esc(o.customer_name)} <span class="id num">${oid(o)}</span></div>${o.local ? LOCAL : ''}${BADGE[ostatus(o)]}</div>
    <div class="prod"><span>${esc(itemsText(o))}</span><b class="num">${m(o.total_amount)}</b></div>
    <div class="addr">${ic('pin')}<span>${esc(o.address || 'Ünvan yoxdur')}${P().orders ? ` · ${esc(o.driver_name || 'sürücü təyin edilməyib')} · ${esc(zn(o.zone_id))}` : ''}</span></div>
  </div>`;
views.orders = async (_, current) => {
  const d = pd(OV.day), mon = addDays(OV.day, -((d.getDay() + 6) % 7)), sun = addDays(mon, 6);
  if (!$('#app .days')) loading('Sifarişlər');
  const rows = await get(`orders?from=${mon}&to=${sun}${OV.driver ? '&driver=' + OV.driver : ''}${OV.zone ? '&zone=' + OV.zone : ''}`);
  if (!current()) return;
  OV.rows = rows;
  paintOrderWeek(mon, sun);
};

function paintOrderWeek(mon, sun) {
  const live = OV.rows.filter(o => ostatus(o) !== 'cancelled');
  const dayRows = OV.rows.filter(o => o.plan_date === OV.day);
  const cnt = st => dayRows.filter(o => ostatus(o) === st).length;
  const shown = dayRows.filter(o => ostatus(o) === OV.status);
  const dayLive = dayRows.filter(o => ostatus(o) !== 'cancelled');
  page({
    title: 'Sifarişlər',
    sub: `${esc(U().name)} · bu gün ${live.filter(o => o.plan_date === today()).length} sifariş`,
    body: `
      <div class="sec"><h2 class="num">${pd(mon).getMonth() === pd(sun).getMonth() ? pd(mon).getDate() + '–' + dlabel(sun) : dlabel(mon) + ' – ' + dlabel(sun)}</h2>
        <div class="weeknav"><button data-act="week" data-arg="-7" aria-label="Əvvəlki həftə">${ic('back', 'sm')}</button><button data-act="week" data-arg="7" aria-label="Növbəti həftə">${next}</button></div></div>
      <div class="days">${[0, 1, 2, 3, 4, 5, 6].map(i => { const day = addDays(mon, i), n = live.filter(o => o.plan_date === day).length; return `<button type="button" class="day${day === OV.day ? ' on' : ''}${day === today() ? ' today' : ''}" data-act="day" data-arg="${day}" aria-pressed="${day === OV.day}" aria-label="${overviewDate(day)}, ${n} sifariş"><small>${DOW[pd(day).getDay()]}</small><span class="d num">${pd(day).getDate()}</span><span class="n num">${n || ''}</span></button>`; }).join('')}</div>
      <div class="daysum"><span>Çatdırılan</span><b class="num">${cnt('completed')} / ${dayLive.length}</b><div class="progress"><i style="width:${dayLive.length ? cnt('completed') / dayLive.length * 100 : 0}%"></i></div><span>Yığılan</span><b class="num">${m(dayRows.reduce((s, o) => s + o.paid, 0))}</b></div>
      <div class="daysum" style="margin-top:4px"><span>Su</span><b class="num">${dayLive.reduce((s, o) => s + (o.items || []).reduce((n, i) => n + i.qty, 0), 0)} ədəd</b><i></i><span>Ünvan</span><b class="num">${new Set(dayLive.map(o => o.customer_id)).size}</b></div>
      ${P().orders ? `<div class="chips order-filters">${pickChip('fdriver', (S.boot.drivers.find(d => String(d.id) === String(OV.driver)) || {}).name, 'Bütün sürücülər', OV.driver)}${pickChip('fzone', zn(OV.zone), 'Bütün zonalar', OV.zone)}</div>` : ''}
      <div class="seg" aria-label="Sifariş statusu">${[['pending', 'Gözləyən'], ['completed', 'Çatdırılıb'], ['cancelled', 'Ləğv']].map(([k, l]) => `<button type="button" class="chip ${OV.status === k ? 'on' : ''}" data-act="status" data-arg="${k}" aria-pressed="${OV.status === k}"><span>${l}</span><span class="ct num">${cnt(k)}</span></button>`).join('')}</div>
      ${shown.length ? `<div class="card list">${shown.map(orderCard).join('')}</div>` : empty(OV.status === 'completed' ? 'check' : 'box', { pending: 'Gözləyən sifariş yoxdur', completed: 'Hələ çatdırılan yoxdur', cancelled: 'Ləğv edilən yoxdur' }[OV.status], `${overviewDate(OV.day)} üçün bu bölmə boşdur.`, OV.status === 'pending' ? `<button class="btn tonal sm" data-act="new">${ic('plus', 'sm')}Yeni sifariş</button>` : '')}`,
    fab: !P().orders ? '' : `<button class="topact" data-act="new" aria-label="Yeni sifariş">${ic('plus', 'sm')}<span>Yeni</span></button>`,
    a: {
      day: v => { OV.day = v; paintOrderWeek(mon, sun); }, week: v => { OV.day = addDays(OV.day, +v); render(); },
      status: v => { OV.status = v; paintOrderWeek(mon, sun); }, new: () => go('newOrder', {}),
      order: id => go('order', OV.rows.find(o => o.id === +id)),
      fdriver: async () => { const v = await choose('Sürücü', [{ id: '', name: 'Bütün sürücülər' }, ...S.boot.drivers], OV.driver); if (v !== undefined) { OV.driver = v; render(); } },
      fzone: async () => { const v = await choose('Zona', [{ id: '', name: 'Bütün zonalar' }, ...zonesActive()], OV.zone); if (v !== undefined) { OV.zone = v; render(); } },
    },
  });
}

views.noticeOrder = async (id, current) => {
  loading('Sifariş');
  const order = await get('orders/' + id);
  if (current()) views.order(order);
};

views.order = o => {
  const st = ostatus(o), canisters = (o.items || []).filter(i => i.is_canister).reduce((s, i) => s + i.qty, 0);
  const oldDebt = Math.max(0, st === 'pending' ? o.debt : o.debt - o.total_amount + o.paid);
  const X = views.order.x = views.order.x?.id === o.id ? views.order.x : { id: o.id, returned: o.pickup && !canisters ? o.canister_count || 1 : canisters, method: 'cash',
    date: o.plan_date, driver: o.driver_id || '', prices: {}, items: Object.fromEntries((o.items || []).map(i => [i.product_id, i.qty])) };
  const pending = st === 'pending', can = P(), mine = can.deliver || can.orders;
  const prods = S.boot.products.filter(p => p.active || X.items[p.id]);
  const keep = () => { if ($('#paid')) X.paid = $('#paid').value; if ($('#odate')) X.date = val('odate'); if ($('#odriver')) X.driver = val('odriver'); };
  const pr = p => +(X.prices[p.id] ?? (o.items || []).find(i => i.product_id === p.id)?.unit_price ?? p.price);
  const del = `<button class="btn danger" data-act="del">${ic('close', 'sm')}Sil</button>`;
  page({
    title: `Sifariş <b class="num">${oid(o)}</b>`,
    body: `
      <div class="card who-card"><div class="head"><div class="name">${esc(o.customer_name)}</div>${BADGE[st]}</div>
        <div class="sub">${esc(o.address || 'Ünvan yoxdur')}</div>
        <div class="row2">${o.phone ? `<button type="button" class="btn tonal sm" data-act="call">${ic('phone', 'sm')}Zəng</button>` : ''}
          <a class="btn ghost sm" href="${esc(mapUrl(o))}" target="_blank" rel="noopener">${ic('map', 'sm')}Yol göstər</a></div></div>
      <div class="card">
        ${(o.items || []).map(i => `<div class="line"><span class="k">${esc(i.name)} × ${i.qty}</span><span class="v num">${m(i.qty * i.unit_price)}</span></div>`).join('') || (o.pickup ? '<div class="line"><span class="k">Satışsız tapşırıq</span><span class="v">Boş bidon götürmə</span></div>' : '')}
        ${pending && (canisters || o.pickup) ? `<div class="line"><span class="k">${canisters ? 'Boş bidon qaytarıldı' : 'Götürülən boş bidon'}</span><span class="stepper"><button data-act="ret" data-arg="-1">−</button><b class="num">${X.returned}</b><button data-act="ret" data-arg="1">+</button></span></div>` : ''}
        ${oldDebt ? `<div class="line"><span class="k">Köhnə borc</span><span class="v debt num">+${m(oldDebt)}</span></div>` : ''}
        <div class="total"><span class="k">${pending ? 'Ödəniləcək' : 'Sifariş məbləği'}</span><span class="v num">${m(pending ? o.total_amount + oldDebt : o.total_amount)}</span></div>
        ${!pending && st !== 'cancelled' ? `<div class="line" style="margin-top:8px"><span class="k">Ödənilib</span><span class="v num">${m(o.paid)}</span></div>
          ${can.orders && o.paid_by ? `<div class="line"><span class="k">Ödənişi qəbul edən</span><span class="v">${esc(o.paid_by)}</span></div>` : ''}
          ${o.returned != null ? `<div class="line"><span class="k">Qaytarılan boş bidon</span><span class="v num">${o.returned}</span></div>` : ''}` : ''}
      </div>
      ${o.note ? `<div class="card"><div class="kv"><span>Qeyd</span><b>${esc(o.note)}</b></div></div>` : ''}
      ${pending && mine ? `
        <h2 class="group">Ödəniş</h2>
        ${field('coin', 'Alınan məbləğ (₼)', inp('paid', X.paid ?? o.total_amount, 'type="number" inputmode="decimal" min="0" step="0.01"'))}
        <div class="chips wrap" style="margin:0 0 10px">
          <span class="chip" data-act="amt" data-arg="${o.total_amount}">Sifariş: ${m(o.total_amount)}</span>
          ${oldDebt ? `<span class="chip" data-act="amt" data-arg="${o.total_amount + oldDebt}">Borcla: ${m(o.total_amount + oldDebt)}</span>` : ''}
          <span class="chip" data-act="amt" data-arg="0">Borc kimi yaz</span></div>
        <div class="seg">${[['cash', 'Nağd'], ['transfer', 'Köçürmə']].map(([k, l]) => `<button type="button" class="chip ${X.method === k ? 'on' : ''}" data-act="method" data-arg="${k}" aria-pressed="${X.method === k}">${l}</button>`).join('')}</div>
        <h2 class="group">Dəyişiklik</h2>
        ${prods.map(p => field('drop', m(pr(p)), `<b>${esc(p.name)}</b>`, `${priceBtn(p.id)}<span class="stepper"><button type="button" data-act="qty" data-arg="${p.id}:-1">−</button><b class="num">${X.items[p.id] || 0}</b><button type="button" data-act="qty" data-arg="${p.id}:1">+</button></span>`)).join('')}
        ${field('cal', 'Plan günü', inp('odate', X.date, 'type="date"'))}
        ${can.orders ? field('truck', 'Sürücü', sel('odriver', S.boot.drivers, X.driver, 'Təyin edilməyib'), chev) : ''}
        <div class="row2"><button class="btn ghost" data-act="save">Dəyişikliyi saxla</button>${can.orders ? `<button class="btn danger" data-act="cancel">Ləğv et</button>` : ''}</div>
        ${can.orders ? `<div class="row2" style="margin-top:8px">${del}</div>` : ''}` : ''}
      ${st === 'completed' && can.orders ? `<h2 class="group">İdarə</h2><div class="row2"><button class="btn ghost" data-act="cancel">Ləğv et</button>${del}</div>
        <p class="hint">Ləğv və ya silmə çatdırmanı geri qaytarır: bu sifarişin ödənişi silinir, bidon sayı əvvəlki halına qayıdır.</p>` : ''}
      ${st === 'cancelled' && can.orders ? `<div class="row2" style="margin-top:12px"><button class="btn ghost" data-act="reopen">Bərpa et</button>${del}</div>` : ''}`,
    foot: pending && mine ? `<button class="btn primary" data-act="deliver">${ic('check', 'sm')}${o.pickup && !canisters ? 'Bidon götürüldü' : 'Çatdırıldı'}</button>` : '',
    a: {
      call: () => callMenu(o.phone),
      ret: v => { keep(); X.returned = Math.max(0, X.returned + +v); render(); },
      qty: v => { keep(); const [id, d] = v.split(':'); X.items[id] = Math.max(0, (X.items[id] || 0) + +d); render(); },
      amt: v => { $('#paid').value = v; },
      method: v => { keep(); X.method = v; render(); },
      deliver: (_, el) => busy(el, async () => {
        const paid = parseFloat($('#paid').value || '0');
        if (!(paid >= 0)) return toast('Məbləğ səhvdir');
        const r = await send('POST', `orders/${o.id}/complete`, { paid, method: X.method, returned: X.returned, pay_uuid: uuid() }, true);
        views.order.x = null; haptic(1); if (r.queued) { S.done[o.id] = 1; kv.set('done', S.done); } else toast(o.pickup && !canisters ? 'Bidon götürüldü' : 'Sifariş tamamlandı');
        back();
      }),
      price: async v => { keep(); const p = prods.find(x => x.id === +v), n = await askPrice(p, pr(p)); if (n !== undefined) { X.prices[v] = n; render(); } },
      save: (_, el) => busy(el, async () => {
        keep();
        const items = Object.entries(X.items).filter(([, q]) => q > 0).map(([product_id, qty]) => ({ product_id: +product_id, qty, ...(X.prices[product_id] !== undefined ? { unit_price: X.prices[product_id] } : {}) }));
        if (!items.length && !o.pickup) return toast('Məhsul sayı 0-dır');
        await send('PUT', `orders/${o.id}`, { plan_date: X.date, items, ...(can.orders ? { driver_id: X.driver || null } : {}) });
        views.order.x = null; toast('Saxlanıldı'); back();
      }),
      cancel: async () => {
        const done = st === 'completed';
        if (!await ask('Sifariş ləğv edilsin?', done ? `Çatdırma geri qaytarılacaq${o.paid ? `, ${m(o.paid)} ödəniş silinəcək` : ''}. Sifarişi sonra bərpa etmək olar.` : 'Sifarişi sonra bərpa etmək olar.', 'Ləğv et', true)) return;
        await send('PUT', `orders/${o.id}`, { status: 'cancelled' }); views.order.x = null; back();
      },
      del: async () => {
        if (!await ask('Sifariş silinsin?', `${st === 'completed' ? `Çatdırma geri qaytarılacaq${o.paid ? `, ${m(o.paid)} ödəniş silinəcək` : ''}. ` : ''}Silinən sifariş bərpa olunmur.`, 'Sil', true)) return;
        await send('DELETE', `orders/${o.id}`); views.order.x = null; toast('Sifariş silindi'); back();
      },
      reopen: async () => { await send('PUT', `orders/${o.id}`, { status: 'pending' }); views.order.x = null; back(); },
    },
  });
};

views.newOrder = N => {
  if (N.addNew) { // "Yeni müştəri" formasından qayıdış
    const cu = views.custForm.last; N.addNew = false; views.custForm.last = null;
    if (cu?.id) { N.customer = cu; N.zone = undefined; N.prices = {}; }
  }
  N.items = N.items ?? Object.fromEntries(S.boot.products.filter(p => p.active).map((p, i) => [p.id, i === 0 ? 1 : 0]));
  N.date = N.date ?? today(); N.driver = N.driver ?? ''; N.note = N.note ?? ''; N.prices = N.prices ?? {};
  const c = N.customer, prods = S.boot.products.filter(p => p.active);
  const pr = p => priceOf(p, c, N.prices), total = prods.reduce((s, p) => s + pr(p) * (N.items[p.id] || 0), 0);
  const keep = () => { if ($('#ndate')) { N.date = val('ndate'); N.note = val('nnote'); N.pickup = $('#npick').checked; if ($('#ndriver')) N.driver = val('ndriver'); if ($('#nzone')) N.zone = val('nzone'); } };
  if (c && N.addrFor !== c.id) { N.addrFor = c.id; N.addr = 0; }
  if (c && N.zone === undefined) N.zone = c.zone_id || '';
  page({
    title: 'Yeni sifariş',
    body: `
      <h2 class="group">Müştəri</h2>
      <div data-act="pick">${field('user', 'Müştəri', `<b>${c ? `${esc(c.name)} · ${c.id}` : 'Müştəri seçin'}</b>`, `<span class="tag">${c ? 'dəyiş' : 'seç'}</span>`)}</div>
      ${P().customers_edit && !c ? `<button type="button" class="btn tonal sm" data-act="addcust" style="margin-bottom:10px">${ic('plus', 'sm')}Yeni müştəri yarat</button>` : ''}
      ${c?.addresses?.length ? `<h2 class="group">Ünvan</h2>${[{ address: c.address, zone_id: c.zone_id }, ...c.addresses].map((a, i) => `<div data-act="addr" data-arg="${i}">${field('pin', 'Ünvan ' + (i + 1), `<b>${esc(a.address || 'Ünvan yazılmayıb')}</b>`, N.addr === i ? `<span class="tag">${ic('check', 'sm')}</span>` : '')}</div>`).join('')}` : ''}
      ${c ? field('pin', 'Zona', sel('nzone', zonesActive(), N.zone, 'Zonasız'), c.zone_id && String(N.zone) === String(c.zone_id) ? '<span class="tag">avtomatik</span>' : chev, 'auto') : ''}
      <h2 class="group">Sifariş</h2>
      <div class="card" style="padding:2px 14px;margin-bottom:10px"><label class="check"><input type="checkbox" id="npick" ${N.pickup ? 'checked' : ''}>Satışsız — yalnız boş bidon götürmə</label></div>
      ${N.pickup ? '' : prods.map(p => field('drop', `${m(pr(p))}${pr(p) !== +p.price ? ' · xüsusi qiymət' : ''}`, `<b>${esc(p.name)}</b>`, `${priceBtn(p.id)}<span class="stepper"><button type="button" data-act="qty" data-arg="${p.id}:-1">−</button><b class="num">${N.items[p.id] || 0}</b><button type="button" data-act="qty" data-arg="${p.id}:1">+</button></span>`)).join('')}
      ${field('cal', 'Plan günü', inp('ndate', N.date, 'type="date"'))}
      ${P().orders ? `<h2 class="group">Sürücü</h2>${field('truck', 'Sürücü', sel('ndriver', S.boot.drivers.map(d => ({ id: d.id, name: `${d.name} · ${zns(d)}` })), N.driver, 'Avtomatik (zonaya görə)'), chev, N.driver ? '' : 'auto')}` : ''}
      ${field('note', 'Qeyd', inp('nnote', N.note, 'placeholder="İstəyə görə"'))}
      ${N.pickup ? '<p class="hint">Sürücü ünvana gedib boş bidonları götürür; satış və məbləğ yazılmır.</p>' : `<div class="total" style="margin:16px 0 4px"><span class="k">Yekun</span><span class="v num">${m(total)}</span></div>`}`,
    foot: `<button class="btn primary" data-act="create">${ic('check', 'sm')}${N.pickup ? 'Tapşırığı yarat' : P().orders ? 'Yarat və sürücüyə göndər' : 'Sifarişi yarat'}</button>`,
    a: {
      pick: () => { keep(); go('pick', N); },
      addcust: () => { keep(); N.addNew = true; views.custForm.last = null; go('custForm', null); },
      addr: v => { keep(); N.addr = +v; N.zone = ([{ zone_id: c.zone_id }, ...c.addresses][N.addr].zone_id) || ''; render(); },
      price: async v => { keep(); const p = prods.find(x => x.id === +v), n = await askPrice(p, pr(p)); if (n !== undefined) { N.prices[v] = n; render(); } },
      qty: v => { keep(); const [id, d] = v.split(':'); N.items[id] = Math.max(0, (N.items[id] || 0) + +d); render(); },
      create: (_, el) => busy(el, async () => {
        keep();
        if (!c) return toast('Müştəri seçin');
        const items = N.pickup ? [] : Object.entries(N.items).filter(([, q]) => q > 0).map(([product_id, qty]) => ({ product_id: +product_id, qty, ...(N.prices[product_id] !== undefined ? { unit_price: N.prices[product_id] } : {}) }));
        if (!items.length && !N.pickup) return toast('Məhsul sayı 0-dır');
        N.uuid = N.uuid ?? uuid();
        const r = await send('POST', 'orders', { client_uuid: N.uuid, customer_id: c.id, items, plan_date: N.date, zone_id: N.zone || null, address_n: N.addr || 0, driver_id: N.driver || null, note: N.note, ...(N.pickup ? { pickup: true } : {}) }, true);
        if (!r.queued) toast(r.driver_name ? `Yaradıldı — sürücü: ${r.driver_name}` : (r.driver_id ? 'Sifariş yaradıldı' : 'Yaradıldı — bu zonada sürücü yoxdur, əl ilə təyin edin'));
        back();
      }),
    },
  });
  if ($('#ndriver')) $('#ndriver').onchange = () => { keep(); render(); };
  $('#npick').onchange = () => { keep(); render(); };
};

// Müştəri seçimi (yeni sifariş üçün)
views.pick = N => {
  if (N.pickNew) { // yeni müştəri formasından qayıdış: yaradılıbsa birbaşa sifarişə düşür
    const cu = views.custForm.last; N.pickNew = false; views.custForm.last = null;
    if (cu?.id) { N.customer = cu; N.zone = undefined; N.prices = {}; return setTimeout(back); }
  }
  page({ title: 'Müştəri seç', body: `<div class="search">${ic('search', 'sm')}<input id="pq" placeholder="Ad, telefon və ya nömrə" autofocus></div>${P().customers_edit ? `<button class="btn tonal sm" data-act="add" style="margin-bottom:10px">${ic('plus', 'sm')}Yeni müştəri</button>` : ''}<div class="card list dense" id="plist"></div>`,
    a: { choose: id => { N.customer = views.pick.rows.find(c => c.id === +id); N.zone = undefined; N.prices = {}; back(); },
      add: () => { N.pickNew = true; views.custForm.last = null; go('custForm', null); } } });
  const search = async () => {
    const input = $('#pq'), query = input.value.trim();
    const { rows } = await get('customers?q=' + encodeURIComponent(query));
    if ($('#pq') !== input || input.value.trim() !== query) return;
    views.pick.rows = rows;
    $('#plist').innerHTML = rows.map(c => lrow(esc(initials(c.name)), c.name, `${phs(c.phone)} · ${zn(c.zone_id)}`, '', 'choose', c.id)).join('') || empty('search', 'Müştəri tapılmadı', 'Adı, telefonu və ya müştəri nömrəsini yoxlayın.');
  };
  $('#pq').oninput = () => { clearTimeout(views.pick.t); views.pick.t = setTimeout(() => search().catch(e => toast(e.message)), 300); };
  search().catch(() => {});
};
