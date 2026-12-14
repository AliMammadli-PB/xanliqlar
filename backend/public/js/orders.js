'use strict';
// ── sifarişlər ──────────────────────────────────────────────────────────────
const OV = { day: today(), status: 'pending', driver: '', zone: '', rows: [] };
const ostatus = o => S.done[o.id] && o.status === 'pending' ? 'completed' : o.status;
const itemsText = o => (o.items || []).map(i => `${i.name} × ${i.qty}`).join(', ');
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
      ${P().orders ? `<div class="chips">${pickChip('fdriver', (S.boot.drivers.find(d => String(d.id) === String(OV.driver)) || {}).name, 'Bütün sürücülər', OV.driver)}${pickChip('fzone', zn(OV.zone), 'Bütün zonalar', OV.zone)}</div>` : ''}
      <div class="seg" aria-label="Sifariş statusu">${[['pending', 'Gözləyən'], ['completed', 'Çatdırılıb'], ['cancelled', 'Ləğv']].map(([k, l]) => `<button type="button" class="chip ${OV.status === k ? 'on' : ''}" data-act="status" data-arg="${k}" aria-pressed="${OV.status === k}"><span>${l}</span><span class="ct num">${cnt(k)}</span></button>`).join('')}</div>
      ${shown.length ? `<div class="card list">${shown.map(orderCard).join('')}</div>` : empty(OV.status === 'completed' ? 'check' : 'box', { pending: 'Gözləyən sifariş yoxdur', completed: 'Hələ çatdırılan yoxdur', cancelled: 'Ləğv edilən yoxdur' }[OV.status], `${overviewDate(OV.day)} üçün bu bölmə boşdur.`, OV.status === 'pending' ? `<button class="btn tonal sm" data-act="new">${ic('plus', 'sm')}Yeni sifariş</button>` : '')}`,
    fab: `<button class="topact" data-act="new" aria-label="Yeni sifariş">${ic('plus', 'sm')}<span>Yeni</span></button>`,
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
  const X = views.order.x = views.order.x?.id === o.id ? views.order.x : { id: o.id, returned: canisters, method: 'cash' };
  const pending = st === 'pending';
  page({
    title: `Sifariş <b class="num">${oid(o)}</b>`,
    body: `
      <div class="card who-card"><div class="head"><div class="name">${esc(o.customer_name)}</div>${BADGE[st]}</div>
        <div class="sub">${esc(o.address || 'Ünvan yoxdur')}</div>
        <div class="row2"><a class="btn tonal sm" href="tel:${esc(o.phone)}">${ic('phone', 'sm')}Zəng</a>
          <a class="btn ghost sm" href="${esc(mapUrl(o))}" target="_blank" rel="noopener">${ic('map', 'sm')}Yol göstər</a></div></div>
      <div class="card">
        ${(o.items || []).map(i => `<div class="line"><span class="k">${esc(i.name)} × ${i.qty}</span><span class="v num">${m(i.qty * i.unit_price)}</span></div>`).join('')}
        ${pending && canisters ? `<div class="line"><span class="k">Boş bidon qaytarıldı</span><span class="stepper"><button data-act="ret" data-arg="-1">−</button><b class="num">${X.returned}</b><button data-act="ret" data-arg="1">+</button></span></div>` : ''}
        ${oldDebt ? `<div class="line"><span class="k">Köhnə borc</span><span class="v debt num">+${m(oldDebt)}</span></div>` : ''}
        <div class="total"><span class="k">${pending ? 'Ödəniləcək' : 'Sifariş məbləği'}</span><span class="v num">${m(pending ? o.total_amount + oldDebt : o.total_amount)}</span></div>
        ${!pending && st !== 'cancelled' ? `<div class="line" style="margin-top:8px"><span class="k">Ödənilib</span><span class="v num">${m(o.paid)}</span></div>` : ''}
      </div>
      ${o.note ? `<div class="card"><div class="kv"><span>Qeyd</span><b>${esc(o.note)}</b></div></div>` : ''}
      ${pending && (P().deliver || P().orders) ? `
        <h2 class="group">Ödəniş</h2>
        ${field('coin', 'Alınan məbləğ (₼)', inp('paid', o.total_amount, 'type="number" inputmode="decimal" min="0" step="0.01"'))}
        <div class="chips wrap" style="margin:0 0 10px">
          <span class="chip" data-act="amt" data-arg="${o.total_amount}">Sifariş: ${m(o.total_amount)}</span>
          ${oldDebt ? `<span class="chip" data-act="amt" data-arg="${o.total_amount + oldDebt}">Borcla: ${m(o.total_amount + oldDebt)}</span>` : ''}
          <span class="chip" data-act="amt" data-arg="0">Borc kimi yaz</span></div>
        <div class="seg">${[['cash', 'Nağd'], ['transfer', 'Köçürmə']].map(([k, l]) => `<button type="button" class="chip ${X.method === k ? 'on' : ''}" data-act="method" data-arg="${k}" aria-pressed="${X.method === k}">${l}</button>`).join('')}</div>` : ''}
      ${pending && P().orders ? `
        <h2 class="group">İdarə</h2>
        ${field('truck', 'Sürücü', sel('odriver', S.boot.drivers, o.driver_id, 'Təyin edilməyib'), chev)}
        ${field('cal', 'Plan günü', inp('odate', o.plan_date, 'type="date"'))}
        <div class="row2"><button class="btn ghost" data-act="save">Dəyişikliyi saxla</button><button class="btn danger" data-act="cancel">Ləğv et</button></div>` : ''}
      ${st === 'cancelled' && P().orders ? `<button class="btn ghost" data-act="reopen" style="margin-top:12px">Sifarişi bərpa et</button>` : ''}`,
    foot: pending && (P().deliver || P().orders) ? `<button class="btn primary" data-act="deliver">${ic('check', 'sm')}Çatdırıldı</button>` : '',
    a: {
      ret: v => { const keep = $('#paid')?.value; X.returned = Math.max(0, X.returned + +v); render(); if (keep != null) $('#paid').value = keep; },
      amt: v => { $('#paid').value = v; },
      method: v => { const keep = $('#paid').value; X.method = v; render(); $('#paid').value = keep; },
      deliver: (_, el) => busy(el, async () => {
        const paid = parseFloat($('#paid').value || '0');
        if (!(paid >= 0)) return toast('Məbləğ səhvdir');
        const r = await send('POST', `orders/${o.id}/complete`, { paid, method: X.method, returned: X.returned, pay_uuid: uuid() }, true);
        haptic(1); if (r.queued) { S.done[o.id] = 1; kv.set('done', S.done); } else toast('Sifariş tamamlandı');
        back();
      }),
      save: async () => { await send('PUT', `orders/${o.id}`, { driver_id: val('odriver') || null, plan_date: val('odate') }); toast('Saxlanıldı'); back(); },
      cancel: async () => { if (await ask('Sifariş ləğv edilsin?', 'Sifarişi sonra bərpa etmək olar.', 'Ləğv et', true)) { await send('PUT', `orders/${o.id}`, { status: 'cancelled' }); back(); } },
      reopen: async () => { await send('PUT', `orders/${o.id}`, { status: 'pending' }); back(); },
    },
  });
};

views.newOrder = N => {
  N.items = N.items ?? Object.fromEntries(S.boot.products.filter(p => p.active).map((p, i) => [p.id, i === 0 ? 1 : 0]));
  N.date = N.date ?? today(); N.driver = N.driver ?? ''; N.note = N.note ?? '';
  const c = N.customer, prods = S.boot.products.filter(p => p.active);
  const total = prods.reduce((s, p) => s + p.price * (N.items[p.id] || 0), 0);
  const keep = () => { if ($('#ndate')) { N.date = val('ndate'); N.note = val('nnote'); if ($('#ndriver')) N.driver = val('ndriver'); if ($('#nzone')) N.zone = val('nzone'); } };
  if (c && N.zone === undefined) N.zone = c.zone_id || '';
  page({
    title: 'Yeni sifariş',
    body: `
      <h2 class="group">Müştəri</h2>
      <div data-act="pick">${field('user', 'Müştəri', `<b>${c ? `${esc(c.name)} · ${c.id}` : 'Müştəri seçin'}</b>`, `<span class="tag">${c ? 'dəyiş' : 'seç'}</span>`)}</div>
      ${c ? field('pin', 'Zona', sel('nzone', zonesActive(), N.zone, 'Zonasız'), c.zone_id && String(N.zone) === String(c.zone_id) ? '<span class="tag">avtomatik</span>' : chev, 'auto') : ''}
      <h2 class="group">Sifariş</h2>
      ${prods.map(p => field('drop', `${m(p.price)}`, `<b>${esc(p.name)}</b>`, `<span class="stepper"><button type="button" data-act="qty" data-arg="${p.id}:-1">−</button><b class="num">${N.items[p.id] || 0}</b><button type="button" data-act="qty" data-arg="${p.id}:1">+</button></span>`)).join('')}
      ${field('cal', 'Plan günü', inp('ndate', N.date, 'type="date"'))}
      ${P().orders ? `<h2 class="group">Sürücü</h2>${field('truck', 'Sürücü', sel('ndriver', S.boot.drivers.map(d => ({ id: d.id, name: `${d.name} · ${zn(d.zone_id)}` })), N.driver, 'Avtomatik (zonaya görə)'), chev, N.driver ? '' : 'auto')}` : ''}
      ${field('note', 'Qeyd', inp('nnote', N.note, 'placeholder="İstəyə görə"'))}
      <div class="total" style="margin:16px 0 4px"><span class="k">Yekun</span><span class="v num">${m(total)}</span></div>`,
    foot: `<button class="btn primary" data-act="create">${ic('check', 'sm')}${P().orders ? 'Yarat və sürücüyə göndər' : 'Sifarişi yarat'}</button>`,
    a: {
      pick: () => { keep(); go('pick', N); },
      qty: v => { keep(); const [id, d] = v.split(':'); N.items[id] = Math.max(0, (N.items[id] || 0) + +d); render(); },
      create: (_, el) => busy(el, async () => {
        keep();
        if (!c) return toast('Müştəri seçin');
        const items = Object.entries(N.items).filter(([, q]) => q > 0).map(([product_id, qty]) => ({ product_id: +product_id, qty }));
        if (!items.length) return toast('Məhsul sayı 0-dır');
        N.uuid = N.uuid ?? uuid();
        const r = await send('POST', 'orders', { client_uuid: N.uuid, customer_id: c.id, items, plan_date: N.date, zone_id: N.zone || null, driver_id: N.driver || null, note: N.note }, true);
        if (!r.queued) toast(r.driver_name ? `Yaradıldı — sürücü: ${r.driver_name}` : (r.driver_id ? 'Sifariş yaradıldı' : 'Yaradıldı — bu zonada sürücü yoxdur, əl ilə təyin edin'));
        back();
      }),
    },
  });
  if ($('#ndriver')) $('#ndriver').onchange = () => { keep(); render(); };
};

// Müştəri seçimi (yeni sifariş üçün)
views.pick = N => {
  page({ title: 'Müştəri seç', body: `<div class="search">${ic('search', 'sm')}<input id="pq" placeholder="Ad, telefon və ya nömrə" autofocus></div><div class="card list dense" id="plist"></div>`,
    a: { choose: id => { N.customer = views.pick.rows.find(c => c.id === +id); N.zone = undefined; back(); } } });
  const search = async () => {
    const input = $('#pq'), query = input.value.trim();
    const { rows } = await get('customers?q=' + encodeURIComponent(query));
    if ($('#pq') !== input || input.value.trim() !== query) return;
    views.pick.rows = rows;
    $('#plist').innerHTML = rows.map(c => lrow(esc(initials(c.name)), c.name, `${c.phone || ''} · ${zn(c.zone_id)}`, '', 'choose', c.id)).join('') || empty('search', 'Müştəri tapılmadı', 'Adı, telefonu və ya müştəri nömrəsini yoxlayın.');
  };
  $('#pq').oninput = () => { clearTimeout(views.pick.t); views.pick.t = setTimeout(() => search().catch(e => toast(e.message)), 300); };
  search().catch(() => {});
};
