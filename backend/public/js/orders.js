'use strict';
// ── sifarişlər ──────────────────────────────────────────────────────────────
const OV = { day: today(), status: 'pending', driver: '', zone: '', rows: [], from: '', to: '', hst: 'all', n: 100 }; // from/to — seçilmiş tarix aralığı; hst, n — tarixçənin statusu və göstərilən sayı
const ostatus = o => S.done[o.id] && o.status === 'pending' ? 'completed' : o.status;
const itemsText = o => (o.items || []).map(i => `${i.name} × ${i.qty}`).join(', ') || (o.pickup ? 'Boş bidon götürmə' + (o.returned ? ` × ${o.returned}` : '') : '');
const BADGE = { pending: '<span class="badge wait">Gözləyir</span>', completed: `<span class="badge done">Çatdı</span>`, cancelled: '<span class="badge cancel">Ləğv</span>' };
const oid = o => o.id < 0 ? 'yeni' : '#' + o.id; // mənfi id — hələ serverə göndərilməyib
const LOCAL = '<span class="badge local">göndərilməyib</span>';
const dfull = s => dlabel(s) + (s.slice(0, 4) === today().slice(0, 4) ? '' : ' ' + s.slice(0, 4)); // başqa ildirsə il də yazılır
const orderCard = (o, dated) => `
  <div class="order" data-act="order" data-arg="${o.id}">
    <div class="top"><div class="who">${esc(o.customer_name)} <span class="id num">${oid(o)}</span></div>${o.local ? LOCAL : ''}${BADGE[ostatus(o)]}</div>
    <div class="prod"><span>${dated === true ? `<b class="num">${dfull(o.plan_date)}</b> · ` : ''}${esc(itemsText(o))}</span><b class="num">${m(o.total_amount)}</b></div>
    <div class="addr">${ic('pin')}<span>${esc(o.address || 'Ünvan yoxdur')}${P().orders ? ` · ${esc(o.driver_name || 'sürücü təyin edilməyib')} · ${esc(zn(o.zone_id))}` : ''}</span></div>${o.note ? `
    <div class="addr">${ic('note')}<span>${esc(o.note)}</span></div>` : ''}
  </div>`;
views.orders = async (_, current) => {
  if (OV.q || OV.from) return orderHistory(current);
  const d = pd(OV.day), mon = addDays(OV.day, -((d.getDay() + 6) % 7)), sun = addDays(mon, 6);
  if (!$('#app .days')) loading('Sifarişlər');
  const [rows, late, reqs] = await Promise.all([get(`orders?from=${mon}&to=${sun}${OV.driver ? '&driver=' + OV.driver : ''}${OV.zone ? '&zone=' + OV.zone : ''}`),
    get('orders?overdue=1').catch(() => []), P().orders ? get('requests').catch(() => []) : []]);
  if (!current()) return;
  OV.rows = rows; OV.late = late; OV.reqs = reqs;
  paintOrderWeek(mon, sun);
};

// Axtarış paneli: yazılan ad, telefon, ünvan və ya nömrə bütün günlər (və ya seçilmiş aralıq) üzrə axtarılır
const orderSearchBox = () => `<div class="search">${ic('search', 'sm')}<input id="oq" type="search" placeholder="Ad, telefon, ünvan və ya nömrə…" value="${esc(OV.q || '')}" autocomplete="off"></div>`;
const bindOrderSearch = () => { // yazarkən fokus itməsin
  const i = $('#oq'); if (!i) return; let t;
  if (OV.qf) { OV.qf = false; i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  i.oninput = () => { clearTimeout(t); t = setTimeout(() => { OV.q = i.value.trim(); OV.qf = true; OV.hst = 'all'; OV.n = 100; render(); }, 350); };
};
const waterQty = rows => rows.reduce((s, o) => s + (o.items || []).reduce((n, i) => n + i.qty, 0), 0);
const addrCount = rows => new Set(rows.map(o => o.customer_id + '|' + (o.address || ''))).size; // bir müştərinin iki ünvanı — iki ünvan
// Seçilmiş günün sifarişləri sürücülər üzrə; sətrə toxunanda siyahıda yalnız o sürücü qalır
function driverTotals(rows) {
  const by = new Map();
  rows.forEach(o => { const k = o.driver_id || ''; by.has(k) ? by.get(k).push(o) : by.set(k, [o]); });
  const list = [...by].sort((a, b) => !a[0] - !b[0] || b[1].length - a[1].length);
  return !list.length ? '' : `<div class="sec"><h2>Sürücülər üzrə</h2></div>
      <div class="card drvsum" role="table" aria-label="Sürücülər üzrə sifarişlər"><div class="hd" role="row"><span role="columnheader">Sürücü</span><span role="columnheader">Sifariş</span><span role="columnheader">Ədəd</span><span role="columnheader">Ünvan</span></div>${list.map(([id, os]) => `<div role="row" ${id ? `data-act="drv" data-arg="${esc(id)}"` : ''}${id && id === OV.driver ? ' class="on"' : ''}><span role="cell">${esc(id ? os[0].driver_name || 'Sürücü' : 'Sürücüsüz')}</span><b class="num" role="cell">${os.length}</b><b class="num" role="cell">${waterQty(os)}</b><b class="num" role="cell">${addrCount(os)}</b></div>`).join('')}</div>`;
}
// Tarix aralığı: iki tarix; tərs yazılıbsa yerləri dəyişir
const rangeText = () => OV.from === OV.to ? dfull(OV.from) : `${dfull(OV.from)} – ${dfull(OV.to)}`;
const rangeChips = () => `<div class="chips" style="margin-top:0">${pickChip('range', OV.from && rangeText(), OV.q ? 'Bütün tarixlər' : 'Tarix aralığı', OV.from)}${OV.from ? `<button type="button" class="chip" style="padding-right:7px" data-act="rangex" aria-label="Tarix aralığını ləğv et">${ic('close', 'sm')}</button>` : ''}</div>`;
const setRange = (from = '', to = '') => { Object.assign(OV, { from, to, hst: 'all', n: 100 }); if (from) loading('Sifarişlər'); render(); };
const rangeActs = {
  rangex: () => setRange(),
  range: () => {
    const d = sheet(`<h2>Tarix aralığı</h2><form>${field('cal', 'Başlanğıc', inp('rfrom', OV.from || today().slice(0, 8) + '01', 'type="date" required'))}${field('cal', 'Son', inp('rto', OV.to || today(), 'type="date" required'))}<div class="row2" style="margin-top:14px"><button type="button" class="btn ghost" data-r="0">Ləğv et</button><button class="btn primary">Göstər</button></div></form>`, r => r && setRange(...r));
    d.querySelector('form').onsubmit = e => { e.preventDefault(); d.shut([val('rfrom'), val('rto')].sort()); };
    d.addEventListener('click', e => { if (e.target.closest('[data-r]')) d.shut(); });
  },
};
const filterChips = () => P().orders ? `<div class="chips order-filters">${pickChip('fdriver', (S.boot.drivers.find(d => String(d.id) === String(OV.driver)) || {}).name, 'Bütün sürücülər', OV.driver)}${pickChip('fzone', zn(OV.zone), 'Bütün zonalar', OV.zone)}</div>` : '';
const filterActs = {
  drv: id => { OV.driver = OV.driver === id ? '' : id; render(); },
  fdriver: async () => { const v = await choose('Sürücü', [{ id: '', name: 'Bütün sürücülər' }, ...S.boot.drivers], OV.driver); if (v !== undefined) { OV.driver = v; render(); } },
  fzone: async () => { const v = await choose('Zona', [{ id: '', name: 'Bütün zonalar' }, ...zonesActive()], OV.zone); if (v !== undefined) { OV.zone = v; render(); } },
};
const liveOnly = rows => rows.filter(o => ostatus(o) !== 'cancelled');
const daySums = rows => {
  const live = liveOnly(rows), done = live.filter(o => ostatus(o) === 'completed').length;
  return `<div class="daysum"><span>Çatdırılan</span><b class="num">${done} / ${live.length}</b><div class="progress"><i style="width:${live.length ? done / live.length * 100 : 0}%"></i></div><span>Gəlir</span><b class="num">${m(rows.reduce((s, o) => s + o.paid, 0))}</b></div>
      <div class="daysum" style="margin-top:4px"><span>Su</span><b class="num">${waterQty(live)} ədəd</b><i></i><span>Ünvan</span><b class="num">${addrCount(live)}</b></div>`;
};
// Tarixçə: axtarışda sifarişlər müştəri üzrə, tarix aralığında gün üzrə qruplaşır; ən yenisi əvvəl
async function orderHistory(current) {
  if (!$('#oq')) loading('Sifarişlər');
  const q = OV.q; // axtarışda sürücü və zona süzgəci işləmir: adamın bütün alışları görünsün
  const got = await get('orders?' + new URLSearchParams({ q: q || '', from: OV.from, to: OV.to, ...(q ? {} : { driver: OV.driver, zone: OV.zone }) }));
  if (!current()) return;
  OV.len = got.length;
  const rows = q ? got : [...got].reverse().sort((a, b) => b.plan_date.localeCompare(a.plan_date));
  const paint = () => {
    const shown = OV.hst === 'all' ? rows : rows.filter(o => ostatus(o) === OV.hst), by = new Map();
    shown.forEach(o => { const k = q ? o.customer_id : o.plan_date; by.has(k) ? by.get(k).push(o) : by.set(k, [o]); });
    let left = OV.n;
    const list = [...by].map(([k, os]) => {
      const part = os.slice(0, Math.max(0, left)), sum = liveOnly(os).length ? liveOnly(os) : os; left -= os.length;
      return part.length ? `<div class="sec"><h2>${q ? esc(os[0].customer_name) : overviewDate(k) + (k.slice(0, 4) === today().slice(0, 4) ? '' : ' · ' + k.slice(0, 4))}</h2><span class="num">${sum.length} sifariş · ${waterQty(sum)} ədəd · ${m(sum.reduce((s, o) => s + +o.total_amount, 0))}</span></div><div class="card list">${part.map(o => orderCard(o, !!q)).join('')}</div>` : '';
    }).join('');
    page({ title: 'Sifarişlər', sub: `${q ? `«${esc(q)}» · ` : ''}${rows.length}${q && rows.length >= 500 ? '+' : ''} sifariş`,
      body: `${orderSearchBox()}${rangeChips()}
        ${netOff() ? '<p class="hint">İnternetsiz yalnız son 14 günün sifarişləri görünür.</p>' : ''}
        ${rows.length ? daySums(rows) : ''}
        ${q ? '' : (P().orders ? driverTotals(liveOnly(rows)) : '') + filterChips()}
        ${rows.length ? `<div class="seg" aria-label="Sifariş statusu">${[['all', 'Hamısı'], ['pending', 'Gözləyən'], ['completed', 'Çatdırılıb'], ['cancelled', 'Ləğv']].map(([k, l]) => `<button type="button" class="chip ${OV.hst === k ? 'on' : ''}" data-act="hst" data-arg="${k}" aria-pressed="${OV.hst === k}"><span>${l}</span><span class="ct num">${k === 'all' ? rows.length : rows.filter(o => ostatus(o) === k).length}</span></button>`).join('')}</div>` : ''}
        ${list || empty('search', rows.length ? 'Bu bölmə boşdur' : q ? 'Heç nə tapılmadı' : 'Bu aralıqda sifariş yoxdur', rows.length ? '' : q ? `Ad, telefon, ünvan və ya sifariş nömrəsini yoxlayın.${OV.from ? ' Axtarış yalnız seçilmiş tarixlər üzrədir.' : ''}` : 'Başqa tarix seçin.')}
        ${left < 0 ? `<div style="padding-block:10px 4px"><button type="button" class="btn ghost sm" data-act="more">Daha çox göstər (${-left})</button></div>` : ''}`,
      a: { ...rangeActs, ...filterActs, order: id => go('order', rows.find(o => o.id === +id)), hst: v => { OV.hst = v; OV.n = 100; paint(); }, more: () => { OV.n += 100; paint(); } } });
    bindOrderSearch();
  };
  paint();
}
function paintOrderWeek(mon, sun) {
  const live = OV.rows.filter(o => ostatus(o) !== 'cancelled');
  const dayRows = OV.rows.filter(o => o.plan_date === OV.day);
  const cnt = st => dayRows.filter(o => ostatus(o) === st).length;
  const shown = dayRows.filter(o => ostatus(o) === OV.status);
  const dayLive = dayRows.filter(o => ostatus(o) !== 'cancelled');
  page({
    title: 'Sifarişlər',
    sub: `${esc(U().name)} · bu gün ${live.filter(o => o.plan_date === today()).length} sifariş`,
    body: `${orderSearchBox()}${rangeChips()}
      <div class="sec"><h2 class="num">${pd(mon).getMonth() === pd(sun).getMonth() ? pd(mon).getDate() + '–' + dlabel(sun) : dlabel(mon) + ' – ' + dlabel(sun)}</h2>
        <div class="weeknav"><button data-act="week" data-arg="-7" aria-label="Əvvəlki həftə">${ic('back', 'sm')}</button><button data-act="week" data-arg="7" aria-label="Növbəti həftə">${next}</button></div></div>
      <div class="days">${[0, 1, 2, 3, 4, 5, 6].map(i => { const day = addDays(mon, i), n = live.filter(o => o.plan_date === day).length; return `<button type="button" class="day${day === OV.day ? ' on' : ''}${day === today() ? ' today' : ''}" data-act="day" data-arg="${day}" aria-pressed="${day === OV.day}" aria-label="${overviewDate(day)}, ${n} sifariş"><small>${DOW[pd(day).getDay()]}</small><span class="d num">${pd(day).getDate()}</span><span class="n num">${n || ''}</span></button>`; }).join('')}</div>
      ${daySums(dayRows)}
      ${P().orders ? driverTotals(dayLive) : ''}
      ${OV.reqs?.length ? `<button type="button" class="banner" data-act="reqs">${ic('box', 'sm')}<b>Saytdan ${OV.reqs.length} yeni sifariş</b>${next}</button>` : ''}
      ${OV.late?.length ? `<button type="button" class="banner warn" data-act="late">${ic('alert', 'sm')}<b>${OV.late.length} gecikmiş sifariş — keçmiş günə planlı, çatdırılmayıb</b>${next}</button>` : ''}
      ${shown.filter(o => orderLL(o)).length > 1 && OV.status === 'pending' ? `<button type="button" class="banner" data-act="route">${ic('map', 'sm')}<b>Marşrut: ${shown.filter(o => orderLL(o)).length} ünvan, ən qısa sıra</b>${next}</button>` : ''}
      ${filterChips()}
      <div class="seg" aria-label="Sifariş statusu">${[['pending', 'Gözləyən'], ['completed', 'Çatdırılıb'], ['cancelled', 'Ləğv']].map(([k, l]) => `<button type="button" class="chip ${OV.status === k ? 'on' : ''}" data-act="status" data-arg="${k}" aria-pressed="${OV.status === k}"><span>${l}</span><span class="ct num">${cnt(k)}</span></button>`).join('')}</div>
      ${shown.length ? `<div class="card list">${shown.map(orderCard).join('')}</div>` : empty(OV.status === 'completed' ? 'check' : 'box', { pending: 'Gözləyən sifariş yoxdur', completed: 'Hələ çatdırılan yoxdur', cancelled: 'Ləğv edilən yoxdur' }[OV.status], `${overviewDate(OV.day)} üçün bu bölmə boşdur.`, OV.status === 'pending' ? `<button class="btn tonal sm" data-act="new">${ic('plus', 'sm')}Yeni sifariş</button>` : '')}`,
    fab: !P().orders ? '' : `<button class="topact" data-act="new" aria-label="Yeni sifariş">${ic('plus', 'sm')}<span>Yeni</span></button>`,
    a: {
      day: v => { OV.day = v; paintOrderWeek(mon, sun); }, week: v => { OV.day = addDays(OV.day, +v); render(); },
      status: v => { OV.status = v; paintOrderWeek(mon, sun); }, new: () => go('newOrder', {}),
      reqs: () => go('requests'), route: () => go('route'),
      late: () => { const o = OV.late[0]; OV.day = o.plan_date; OV.status = 'pending'; render(); toast(`${OV.late.length} gecikmiş: ən köhnəsi ${dlabel(o.plan_date)}`); },
      order: id => go('order', OV.rows.find(o => o.id === +id)),
      ...rangeActs, ...filterActs,
    },
  });
  bindOrderSearch();
}

views.noticeOrder = async (id, current) => {
  loading('Sifariş');
  const order = await get('orders/' + id);
  if (current()) views.order(order);
};

views.order = o => {
  const st = ostatus(o), canisters = (o.items || []).filter(i => i.is_canister).reduce((s, i) => s + i.qty, 0);
  const oldDebt = round2(Math.max(0, st === 'pending' ? +o.debt + +o.paid : o.debt - o.total_amount + o.paid)); // gözləyən satışda o.paid — qabaqcadan alınan pul, borcdan artıq çıxılıb
  const X = views.order.x = views.order.x?.id === o.id ? views.order.x : { id: o.id, returned: canisters, adj: 0, method: 'cash',
    date: o.plan_date, driver: o.driver_id || '', prices: {}, address: o.address || '', url: o.address_url || '', note: o.note || '', items: Object.fromEntries((o.items || []).map(i => [i.product_id, i.qty])) };
  const pending = st === 'pending', can = P(), mine = can.deliver || can.orders;
  const prods = S.boot.products.filter(p => p.active || X.items[p.id]);
  const keep = () => { if ($('#paid')) X.paid = $('#paid').value; if ($('#oaddr')) { X.address = $('#oaddr').value; X.url = $('#ourl').value; X.note = $('#onote').value; } if ($('#ptaken')) X.taken = $('#ptaken').value; if ($('#odate')) X.date = val('odate'); if ($('#odriver')) X.driver = val('odriver'); };
  // müştəridə qalacaq bidon: indiki + verilən − qaytarılan (+ sürücünün əl düzəlişi); qaytarılan artanda özü azalır
  const bidons = () => Math.max(0, +o.canister_count + prods.filter(p => p.is_canister).reduce((s, p) => s + (X.items[p.id] || 0), 0) - X.returned + X.adj);
  const given = () => prods.filter(p => p.is_canister).reduce((s, p) => s + (X.items[p.id] || 0), 0); // bidon götürmə sifarişində su da verilibsə, müştəridə yalnız o qalır
  const pr = p => +(X.prices[p.id] ?? (o.items || []).find(i => i.product_id === p.id)?.unit_price ?? p.price);
  // Say və ya qiymət dəyişəndə məbləğ dərhal yenilənir; saxlanmamış dəyişiklik çatdıranda özü yazılır
  const lines = pending && mine ? prods.filter(p => X.items[p.id] > 0).map(p => ({ product_id: p.id, name: p.name, qty: X.items[p.id], unit_price: pr(p), is_canister: p.is_canister })) : o.items || [];
  const changed = pending && mine && JSON.stringify(lines.map(i => [i.product_id, i.qty, +i.unit_price])) !== JSON.stringify((o.items || []).map(i => [i.product_id, i.qty, +i.unit_price]));
  const total = changed ? round2(lines.reduce((s, i) => s + i.qty * i.unit_price, 0) + +(o.deposit_amount || 0)) : +o.total_amount;
  const rest = round2(Math.max(0, total - o.paid)), due = round2(rest + oldDebt);
  const edits = () => { // yalnız dəyişən sahələr göndərilir
    const items = lines.map(i => ({ product_id: i.product_id, qty: i.qty, ...(X.prices[i.product_id] !== undefined ? { unit_price: X.prices[i.product_id] } : {}) }));
    const url = (/https?:\/\/\S+/.exec(X.url) || [X.url.trim()])[0], addr = X.address.trim();
    return { ...(changed ? { items } : {}), ...(addr !== (o.address || '') || url !== (o.address_url || '') ? { address: addr, address_url: url } : {}), ...(X.note.trim() !== (o.note || '') ? { note: X.note.trim() } : {}) };
  };
  const del = `<button class="btn danger" data-act="del">${ic('close', 'sm')}Sil</button>`;
  page({
    title: `Sifariş <b class="num">${oid(o)}</b>`,
    body: `
      <div class="card who-card"><div class="head"><div class="name">${esc(o.customer_name)}</div>${BADGE[st]}</div>
        <div class="sub">${esc(o.address || 'Ünvan yoxdur')}</div>
        <div class="row2">${o.phone ? `<button type="button" class="btn tonal sm" data-act="call">${ic('phone', 'sm')}Zəng</button>` : ''}
          <a class="btn ghost sm" href="${esc(mapUrl(o))}" target="_blank" rel="noopener">${ic('map', 'sm')}Yol göstər</a></div></div>
      ${o.note ? `<div class="card"><div class="kv"><span>Qeyd</span><b>${esc(o.note)}</b></div></div>` : ''}
      <div class="card">
        ${lines.map(i => `<div class="line"><span class="k">${esc(i.name)} × ${i.qty}</span><span class="v num">${m(i.qty * i.unit_price)}</span></div>`).join('')}${+o.deposit ? `<div class="line"><span class="k">Bidon girovu × ${o.deposit}</span><span class="v num">${m(o.deposit_amount)}</span></div>` : ''}${'' || (o.pickup ? '<div class="line"><span class="k">Satışsız tapşırıq</span><span class="v">Boş bidon götürmə</span></div>' : '')}
        ${o.pickup && st !== 'cancelled' ? `<div class="line"><span class="k">${pending ? 'Müştəridə yazılan bidon' : 'Təhvil alınan bidon'}</span><span class="v num">${(pending ? o.canister_count : o.returned) || 0}</span></div>` : ''}
        ${pending && canisters && !o.pickup ? `<div class="line"><span class="k">Müştəridə bidon</span><span class="stepper"><button data-act="tot" data-arg="-1" aria-label="Azalt">−</button><b class="num">${bidons()}</b><button data-act="tot" data-arg="1" aria-label="Artır">+</button></span></div>` : ''}
        ${oldDebt ? `<div class="line"><span class="k">Köhnə borc</span><span class="v debt num">+${m(oldDebt)}</span></div>` : ''}
        ${pending && +o.paid ? `<div class="line"><span class="k">Qabaqcadan ödənilib</span><span class="v num">−${m(o.paid)}</span></div>` : ''}
        <div class="total"><span class="k">${pending ? 'Ödəniləcək' : 'Sifariş məbləği'}</span><span class="v num">${m(pending ? due : o.total_amount)}</span></div>
        ${changed ? `<p class="hint" style="margin:6px 0 0">Say dəyişib: sifariş ${m(o.total_amount)} → <b class="num">${m(total)}</b></p>` : ''}
        ${!pending && st !== 'cancelled' ? `<div class="line" style="margin-top:8px"><span class="k">Ödənilib</span><span class="v num">${m(o.paid)}</span></div>
          ${can.orders && o.paid_by ? `<div class="line"><span class="k">Ödənişi qəbul edən</span><span class="v">${esc(o.paid_by)}</span></div>` : ''}
          ${st === 'completed' ? `<div class="line"><span class="k">Müştəridə indi bidon</span><span class="v num">${o.canister_count}</span></div>` : ''}` : ''}
      </div>
      ${o.id > 0 && (mine || o.has_photo) ? `<div class="row2" style="margin:10px 0">${o.has_photo ? `<button class="btn ghost sm" data-act="photo">${ic('eye', 'sm')}Şəkli göstər</button>` : ''}
        ${mine && st !== 'cancelled' ? `<button class="btn ghost sm" data-act="cam">${ic('video', 'sm')}${o.has_photo ? 'Yeni şəkil' : 'Şəkil çək'}</button><button class="btn ghost sm" data-act="gal">${ic('dl', 'sm')}Qalereyadan</button>` : ''}</div>` : ''}
      ${pending && mine && o.pickup ? `
        <h2 class="group">Təhvil alınan boş bidon</h2>
        ${field('drop', 'Neçə bidon təhvil aldınız?', inp('ptaken', X.taken ?? '', 'type="number" inputmode="numeric" min="1" step="1" placeholder="Sayı yazın"'), +o.canister_count > 0 ? `<button type="button" class="tag" data-act="takeall" style="border:0;font:inherit">hamısı: ${o.canister_count}</button>` : '')}
        <p class="hint" style="margin-top:0">Təsdiqdən sonra müştəridə bidon ${given()} olacaq.</p>` : ''}
      ${pending && mine ? `
        <h2 class="group">Ödəniş</h2>
        ${field('coin', 'Alınan məbləğ (₼)', inp('paid', X.paid ?? rest, 'inputmode="decimal"'))}
        <div class="chips wrap" style="margin:0 0 10px">
          <span class="chip" data-act="amt" data-arg="${rest}">Sifariş: ${m(rest)}</span>
          ${oldDebt ? `<span class="chip" data-act="amt" data-arg="${due}">Borcla: ${m(due)}</span>` : ''}
          <span class="chip" data-act="amt" data-arg="0">Borc kimi yaz</span></div>
        <div class="seg">${[['cash', 'Nağd'], ['transfer', 'Köçürmə']].map(([k, l]) => `<button type="button" class="chip ${X.method === k ? 'on' : ''}" data-act="method" data-arg="${k}" aria-pressed="${X.method === k}">${l}</button>`).join('')}</div>
        <h2 class="group">Dəyişiklik</h2>
        ${prods.map(p => field('drop', m(pr(p)), `<b>${esc(p.name)}</b>`, `${priceBtn(p.id)}<span class="stepper"><button type="button" data-act="qty" data-arg="${p.id}:-1">−</button><b class="num">${X.items[p.id] || 0}</b><button type="button" data-act="qty" data-arg="${p.id}:1">+</button></span>`)).join('')}
        ${field('note', 'Qeyd', `<textarea id="onote" rows="2" maxlength="2000" placeholder="İstəyə görə">${esc(X.note)}</textarea>`)}
        ${field('cal', 'Plan günü', inp('odate', X.date, 'type="date"'))}
        ${field('pin', 'Ünvan', `<textarea id="oaddr" rows="2">${esc(X.address)}</textarea>`)}
        ${field('map', 'Ünvan linki (xəritə keçidi)', inp('ourl', X.url, 'inputmode="url" placeholder="Waze və ya Google Maps linki"'))}
        ${can.orders ? field('truck', 'Sürücü', sel('odriver', S.boot.drivers, X.driver, 'Təyin edilməyib'), chev) : ''}
        <div class="row2"><button class="btn ghost" data-act="save">Dəyişikliyi saxla</button>${can.orders ? `<button class="btn danger" data-act="cancel">Ləğv et</button>` : ''}</div>
        ${can.orders ? `<div class="row2" style="margin-top:8px">${del}</div>` : ''}` : ''}
      ${st === 'completed' && can.orders ? `<h2 class="group">İdarə</h2><div class="row2"><button class="btn ghost" data-act="cancel">Ləğv et</button>${del}</div>
        <p class="hint">Ləğv və ya silmə çatdırmanı geri qaytarır: bu sifarişin ödənişi silinir, bidon sayı əvvəlki halına qayıdır.</p>` : ''}
      ${st === 'cancelled' && can.orders ? `<div class="row2" style="margin-top:12px"><button class="btn ghost" data-act="reopen">Bərpa et</button>${del}</div>` : ''}`,
    foot: pending && mine ? `<button class="btn primary" data-act="deliver">${ic('check', 'sm')}${o.pickup && !canisters ? 'Bidon götürüldü' : 'Çatdırıldı'}</button>` : '',
    a: {
      call: () => callMenu(o.phone, o.phone_names),
      photo: () => showPhoto(o).catch(e => toast(e.message)), cam: () => orderPhoto(o, 'cam').catch(e => toast(e.message)), gal: () => orderPhoto(o, 'gal').catch(e => toast(e.message)),
      // qaytarılan boş bidon ekranda yoxdur (anbar sayır): müştəridəki say dəyişəndə o da arxada uyğun dəyişir
      tot: v => { keep(); if (bidons() + +v < 0) return; if (v < 0) X.adj > 0 ? X.adj-- : X.returned++; else if (X.returned > 0) X.returned--; else X.adj++; render(); },
      qty: v => { // alınan məbləğə və qaytarılan bidona əl dəyməyibsə, onlar da sayla birlikdə dəyişir
        keep(); if (+X.paid === rest) delete X.paid;
        const [id, d] = v.split(':'), was = X.items[id] || 0; X.items[id] = Math.max(0, was + +d);
        if (prods.find(p => p.id === +id)?.is_canister) X.returned = Math.max(0, X.returned + X.items[id] - was);
        render();
      },
      takeall: () => { $('#ptaken').value = o.canister_count; },
      amt: v => { $('#paid').value = v; },
      method: v => { keep(); X.method = v; render(); },
      deliver: (_, el) => busy(el, async () => {
        const paid = parseFloat($('#paid').value || '0');
        if (!(paid >= 0)) return toast('Məbləğ səhvdir');
        keep(); const e = edits();
        if (e.items && !e.items.length && !o.pickup) return toast('Məhsul sayı 0-dır');
        const taken = o.pickup ? parseInt(X.taken, 10) : 0;
        if (o.pickup && !(taken > 0)) { $('#ptaken').focus(); return toast('Neçə bidon təhvil aldığınızı yazın'); }
        if (taken && taken < o.canister_count && !await ask(`${taken} bidon təhvil alındı?`, `Müştəridə ${o.canister_count} bidon yazılıb. Təsdiqdən sonra müştəridəki say ${given()} olacaq.`, 'Təsdiqlə')) return;
        if (Object.keys(e).length) await send('PUT', `orders/${o.id}`, e, true);
        const r = await send('POST', `orders/${o.id}/complete`, { paid, method: X.method, returned: o.pickup ? taken : X.returned, ...(o.pickup ? { canister_total: given() } : X.adj ? { canister_total: bidons() } : {}), pay_uuid: uuid() }, true);
        views.order.x = null; haptic(1); if (r.queued) { S.done[o.id] = 1; kv.set('done', S.done); } else toast(o.pickup && !canisters ? 'Bidon götürüldü' : 'Sifariş tamamlandı');
        back();
      }),
      price: async v => { keep(); if (+X.paid === rest) delete X.paid; const p = prods.find(x => x.id === +v), n = await askPrice(p, pr(p)); if (n !== undefined) { X.prices[v] = n; render(); } },
      save: (_, el) => busy(el, async () => {
        keep();
        const e = edits();
        if (e.items && !e.items.length && !o.pickup) return toast('Məhsul sayı 0-dır');
        await send('PUT', `orders/${o.id}`, { plan_date: X.date, ...e, ...(can.orders ? { driver_id: X.driver || null } : {}) });
        views.order.x = null; toast('Saxlanıldı'); back();
      }),
      cancel: async () => {
        const done = st === 'completed';
        if (!await ask('Sifariş ləğv edilsin?', done ? `Çatdırma geri qaytarılacaq${o.paid ? `, ${m(o.paid)} ödəniş silinəcək` : ''}. Sifarişi sonra bərpa etmək olar.` : `${+o.paid ? `Qabaqcadan alınan ${m(o.paid)} ödəniş silinəcək. ` : ''}Sifarişi sonra bərpa etmək olar.`, 'Ləğv et', true)) return;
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

// Yeni satış: hamısı bir ekranda. Müştəri yazıla-yazıla axtarılır; siyahıdan seçilməsə, yazılan ad yeni müştəri kimi yaradılır.
// Dəyişdirilən ünvan, xəritə keçidi, telefon və bidon sayı müştərinin kartına da düşür (müştəri dəyişmək icazəsi olanda).
views.newOrder = N => {
  N.items = N.items ?? Object.fromEntries(S.boot.products.filter(p => p.active).map((p, i) => [p.id, i === 0 ? 1 : 0]));
  N.date = N.date ?? today(); N.driver = N.driver ?? ''; N.note = N.note ?? ''; N.prices = N.prices ?? {}; N.method = N.method ?? 'cash'; N.paid = N.paid ?? ''; N.dep = N.dep ?? 0;
  const c = N.customer, prods = S.boot.products.filter(p => p.active), edit = P().customers_edit;
  const addrs = c ? [{ address: c.address, address_url: c.address_url, zone_id: c.zone_id }, ...(c.addresses || [])] : [];
  const useAddr = i => { const a = addrs[i] || {}; Object.assign(N, { addr: i, address: a.address || '', url: a.address_url || '', zone: '' }); }; // zona həmişə «Avtomatik» açılır, lazım olsa əl ilə seçilir
  const cphone = phones(c?.phone).map(ph).join(', ');
  if (N.filled !== (c?.id ?? 0)) { // müştəri seçiləndə (və ya dəyişəndə) xanalar kartdan dolur
    N.filled = c?.id ?? 0; N.phone = cphone; N.names = c?.phone_names || {}; N.can = c?.canister_count ?? 0; useAddr(0);
  }
  const depPrice = +S.boot.settings.canister_price || 15;
  const pr = p => priceOf(p, c, N.prices), total = () => N.pickup ? 0 : round2(prods.reduce((s, p) => s + pr(p) * (N.items[p.id] || 0), 0) + N.dep * depPrice);
  const keep = () => {
    if (!$('#ndate')) return;
    Object.assign(N, { date: val('ndate'), note: val('nnote'), pickup: $('#npick').checked, phone: phValue(), names: phNames(), address: val('naddr'), url: val('nurl'), can: val('ncan'), zone: val('nzone') });
    if ($('#ncust')) N.name = val('ncust');
    if ($('#npaid')) N.paid = val('npaid');
    if ($('#ndriver')) N.driver = val('ndriver');
  };
  const ro = edit ? '' : 'readonly';
  page({
    title: 'Yeni satış',
    body: `<div class="sale">
      <section class="sale-a"><h2 class="group">Müştəri</h2>
        ${c ? `<div data-act="unpick">${field('user', 'Müştəri', `<b>${esc(c.name)}${c.id > 0 ? ` · ${c.id}` : ''}</b>`, '<span class="tag">dəyiş</span>')}</div>
          ${+c.debt > 0 ? `<p class="hint">Köhnə borc: <b class="num">${m(c.debt)}</b></p>` : ''}`
    : `${field('user', 'Müştəri', inp('ncust', N.name, `autocomplete="off" placeholder="${edit ? 'Ad və ya telefon yazın' : 'Ad, telefon və ya nömrə'}"`))}
          <div class="card list dense sale-hits" id="nhits" hidden></div><p class="hint" id="nnew" hidden></p>`}
        ${phFields(N.phone, N.names, !edit)}
        ${field('note', 'Qeyd (sürücü də görür)', `<textarea id="nnote" rows="2" maxlength="2000" placeholder="İstədiyiniz sözü yazın">${esc(N.note)}</textarea>`)}
      </section>
      <section class="sale-b"><h2 class="group">Məhsul</h2>
        ${N.pickup ? '<p class="hint">Sürücü ünvana gedib boş bidonları götürür; satış və məbləğ yazılmır.</p>' : prods.map(p => field('drop', `<span data-line="${p.id}"></span>`, `<b>${esc(p.name)}</b>`, `${priceBtn(p.id)}<span class="stepper"><button type="button" data-act="qty" data-arg="${p.id}:-1" aria-label="Azalt">−</button><input class="num" data-qty="${p.id}" type="number" inputmode="numeric" min="0" max="999" value="${N.items[p.id] || 0}" aria-label="${esc(p.name)} — miqdar"><button type="button" data-act="qty" data-arg="${p.id}:1" aria-label="Artır">+</button></span>`)).join('')}
        ${N.pickup ? '' : field('drop', `<span id="ndepl">Bidon girovu · ${m(depPrice)} / bidon</span>`, '<b>Yeni bidon verilir (müştərinin boşu yoxdur)</b>', `<span class="stepper"><button type="button" data-act="dep" data-arg="-1" aria-label="Azalt">−</button><b class="num" id="ndep">${N.dep}</b><button type="button" data-act="dep" data-arg="1" aria-label="Artır">+</button></span>`)}
        <div class="card" style="padding:2px 14px;margin-bottom:10px"><label class="check"><input type="checkbox" id="npick" ${N.pickup ? 'checked' : ''}>Satışsız — yalnız boş bidon götürmə</label></div>
      </section>
      <section class="sale-c">
        ${N.pickup ? '' : `<div class="total" style="margin:6px 0 10px"><span class="k">Cəm qiymət</span><span class="v num" id="ntotal"></span></div>
        ${P().payments ? `${field('coin', 'İndi ödənilən məbləğ (₼)', inp('npaid', N.paid, 'inputmode="decimal" placeholder="0 — çatdıranda alınacaq"'), '<button type="button" class="tag" data-act="full" style="border:0;font:inherit">tam</button>')}
          <div class="seg">${[['cash', 'Nağd'], ['transfer', 'Köçürmə']].map(([k, l]) => `<button type="button" class="chip ${N.method === k ? 'on' : ''}" data-act="method" data-arg="${k}" aria-pressed="${N.method === k}">${l}</button>`).join('')}</div>` : ''}`}
        ${field('cal', 'Tarix', inp('ndate', N.date, 'type="date"'))}
        ${addrs.length > 1 ? `<h2 class="group">Çatdırılacaq ünvan</h2>${addrs.map((a, i) => `<div data-act="addr" data-arg="${i}">${field('pin', 'Ünvan ' + (i + 1), `<b>${esc(a.address || 'Ünvan yazılmayıb')}</b>`, N.addr === i ? `<span class="tag">${ic('check', 'sm')}</span>` : '')}</div>`).join('')}` : ''}
        ${field('pin', 'Ünvan', `<textarea id="naddr" rows="2" placeholder="Küçə, bina, mənzil">${esc(N.address)}</textarea>`)}
        ${field('map', 'Ünvan URL (xəritə keçidi)', inp('nurl', N.url, 'inputmode="url" placeholder="Waze və ya Google Maps linki"'))}
        ${c && edit ? '<p class="hint">Ünvan və keçid dəyişsə, müştərinin kartına da yazılır.</p>' : ''}
        ${field('pin', 'Zona', sel('nzone', zonesActive(), N.zone, 'Avtomatik — ünvandan'), chev, 'auto')}
        ${P().orders ? field('truck', 'Sürücü', sel('ndriver', S.boot.drivers.map(d => ({ id: d.id, name: `${d.name} · ${zns(d)}` })), N.driver, 'Avtomatik (zonaya görə)'), chev, N.driver ? '' : 'auto') : ''}
        ${field('drop', 'Bidon sayı (hazırda müştəridə olan)', inp('ncan', N.can, `type="number" inputmode="numeric" min="0" ${ro}`))}
      </section></div>`,
    foot: `<button class="btn primary" data-act="create">${ic('check', 'sm')}${N.pickup ? 'Tapşırığı yarat' : 'Satışı yarat'}</button>`,
    a: {
      addph: phAdd,
      unpick: () => { keep(); N.customer = null; N.name = ''; N.prices = {}; render(); $('#ncust')?.focus(); },
      pickc: id => { keep(); N.customer = hits.find(x => x.id === +id); N.prices = {}; render(); },
      addr: v => { keep(); useAddr(+v); render(); },
      method: v => { keep(); N.method = v; render(); },
      full: () => { $('#npaid').value = total(); },
      price: async v => { keep(); const p = prods.find(x => x.id === +v), n = await askPrice(p, pr(p)); if (n !== undefined) { N.prices[v] = n; render(); } },
      dep: v => { N.dep = Math.max(0, Math.min(50, N.dep + +v)); $('#ndep').textContent = N.dep; paint(); },
      qty: v => { const [id, d] = v.split(':'), i = $(`[data-qty="${id}"]`); i.value = N.items[id] = Math.max(0, Math.min(999, (N.items[id] || 0) + +d)); paint(); },
      create: (_, el) => busy(el, async () => {
        if (phLost()) return;
        keep();
        const items = N.pickup ? [] : Object.entries(N.items).filter(([, q]) => q > 0).map(([product_id, qty]) => ({ product_id: +product_id, qty, ...(N.prices[product_id] !== undefined ? { unit_price: N.prices[product_id] } : {}) }));
        if (!items.length && !N.pickup) return toast('Məhsul sayı 0-dır');
        const paid = N.pickup ? 0 : parseFloat(N.paid || '0');
        if (!(paid >= 0)) return toast('Ödənilən məbləğ səhvdir');
        const url = (/https?:\/\/\S+/.exec(N.url) || [N.url])[0], can = Math.max(0, parseInt(N.can, 10) || 0);
        let cu = c, own = null; // own — ünvan karta yazılıb, satışa ayrıca yazmaq lazım deyil
        if (!cu) {
          if (!N.name) return toast('Müştərini yazın');
          if (!edit) return toast('Müştərini siyahıdan seçin');
          if (!/\p{L}/u.test(N.name)) return toast('Yeni müştərinin adını yazın və ya siyahıdan seçin');
          const same = new Map(); // yazılan nömrələr artıq olan müştərilər: birini seçmək və ya eyni nömrə ilə ayrıca müştəri yaratmaq olar
          for (const p of phones(N.phone)) for (const x of (await get('customers?q=' + encodeURIComponent(p))).rows.slice(0, 8)) same.set(x.id, x);
          if (same.size) {
            const v = await choose('Bu nömrə artıq var', [...[...same.values()].map(x => ({ id: x.id, name: `Satışı buna yaz: ${x.name}`, sub: x.address || zn(x.zone_id), icon: 'user' })),
              { id: 'new', name: `Ayrıca müştəri yarat: ${N.name}`, sub: 'Nömrə eyni qalır; ünvan, satış, borc və bidon ayrı yazılır', icon: 'plus' }]);
            if (v === undefined) return;
            if (v !== 'new') { N.customer = same.get(v); N.prices = {}; return render(); }
          }
          const body = { name: N.name, phone: N.phone, phone_names: N.names, address: N.address, address_url: url, zone_id: N.zone || null, canister_count: can, note: '', addresses: [], opening_debt: 0 };
          const r = await send('POST', 'customers', body, true), id = r.id ?? kv.get('snap')?.customers.findLast(x => x.local && x.name === body.name)?.id;
          if (!id) { toast('Müştəri yaradıldı, satış üçün onu siyahıdan seçin'); return; }
          cu = N.customer = { ...body, id, zone_id: r.zone_id ?? (+body.zone_id || null), debt: 0 }; N.filled = id; N.addr = 0; own = true; // satış alınmasa təkrar basanda müştəri ikinci dəfə yaranmır
        } else if (edit) {
          const ch = {};
          if (N.phone !== cphone) ch.phone = N.phone;
          const flat = x => JSON.stringify(Object.entries(x || {}).sort());
          if (flat(N.names) !== flat(c.phone_names)) ch.phone_names = N.names;
          if (can !== (c.canister_count ?? 0)) ch.canister_count = can;
          // seçilmiş ünvan (əsas və ya əlavə) kartda dəyişir; boşaldılmış xana kartdakı ünvanı, mətn dəyişməyibsə keçidi də silmir
          const old = addrs[N.addr || 0] || {}, adr = N.address || old.address || '', link = url || (adr === (old.address || '') ? old.address_url || '' : '');
          const moved = adr !== (old.address || '') || link !== (old.address_url || '');
          if (moved && !N.addr) Object.assign(ch, { address: adr, address_url: link });
          if (moved || Object.keys(ch).length) {
            const f = await get('customers/' + c.id); // qeyd və dəyişmə vaxtı siyahı sətrində yoxdur
            if (moved && N.addr) ch.addresses = (f.addresses || []).map((a, i) => i === N.addr - 1 ? { address: adr, address_url: link } : a);
            await send('PUT', 'customers/' + c.id, { name: f.name, phone: f.phone, address: f.address, address_url: f.address_url, note: f.note, canister_count: f.canister_count, zone_id: moved && !N.addr ? N.zone || (!old.address || adr.startsWith(old.address) ? f.zone_id : null) : f.zone_id, /* başqa ünvan → zona yenidən tapılır */ base_updated_at: f.updated_at, ...ch }, true);
            cu = N.customer = { ...c, ...ch };
          }
        }
        const base = own ? null : [{ address: cu.address, address_url: cu.address_url }, ...(cu.addresses || [])][N.addr || 0];
        const typed = base && N.address && (N.address !== (base.address || '') || url !== (base.address_url || ''));
        N.uuid = N.uuid ?? uuid();
        const r = await send('POST', 'orders', { client_uuid: N.uuid, customer_id: cu.id, items, plan_date: N.date, zone_id: N.zone || null, address_n: N.addr || 0, driver_id: N.driver || null, note: N.note,
          ...(typed ? { address: N.address, address_url: url } : {}), ...(paid ? { paid, method: N.method } : {}), ...(N.pickup ? { pickup: true } : N.dep ? { deposit: N.dep } : {}) }, true);
        if (N.request && r.id) await send('PUT', 'requests/' + N.request, { status: 'done', order_id: r.id }).catch(() => {});
        if (!r.queued) toast(r.driver_name ? `Yaradıldı — sürücü: ${r.driver_name}` : (r.driver_id ? 'Satış yaradıldı' : 'Yaradıldı — sürücü təyin edilməyib'));
        back();
      }),
    },
  });
  let hits = [];
  const paint = () => {
    prods.forEach(p => { const l = $(`[data-line="${p.id}"]`); if (l) l.textContent = `${m(pr(p))}${pr(p) !== +p.price ? ' (xüsusi)' : ''} × ${N.items[p.id] || 0} = ${m(round2(pr(p) * (N.items[p.id] || 0)))}`; });
    if ($('#ntotal')) $('#ntotal').textContent = m(total());
  };
  paint();
  document.querySelectorAll('[data-qty]').forEach(i => { i.oninput = () => { N.items[i.dataset.qty] = Math.max(0, Math.min(999, parseInt(i.value, 10) || 0)); paint(); }; i.onfocus = () => i.select(); });
  if ($('#ndriver')) $('#ndriver').onchange = () => { keep(); render(); };
  $('#npick').onchange = () => { keep(); render(); };
  $('#naddr').onchange = () => { // xəritə keçidi yalnız əl ilə silinir
    const old = addrs[N.addr || 0], now = val('naddr');
    if (!old?.address || now.startsWith(old.address)) return;
    if (old.address_url && val('nurl') === old.address_url) toast('Ünvan dəyişdi — xəritə keçidi köhnə ünvanındır, lazımdırsa dəyişin');
  };
  const q = $('#ncust');
  if (!q) return;
  const search = async () => {
    const text = q.value.trim(), box = $('#nhits'), hint = $('#nnew');
    if (text.length < 2) { box.hidden = hint.hidden = true; return; }
    const { rows } = await get('customers?q=' + encodeURIComponent(text));
    if ($('#ncust') !== q || q.value.trim() !== text) return;
    hits = rows.slice(0, 8);
    box.hidden = !hits.length; hint.hidden = !edit && hits.length > 0;
    box.innerHTML = hits.map(x => lrow(esc(initials(x.name)), x.name, `${phs(x.phone)} · ${x.address || zn(x.zone_id)}`, '', 'pickc', x.id)).join('');
    hint.textContent = !edit ? 'Müştəri tapılmadı' : /\p{L}/u.test(text) ? `Siyahıdan seçməsəniz, «${text}» yeni müştəri kimi yaradılacaq.` : hits.length ? '' : 'Bu nömrə ilə müştəri yoxdur. Yeni müştəri üçün adını yazın.';
  };
  q.oninput = () => { clearTimeout(views.newOrder.t); views.newOrder.t = setTimeout(() => search().catch(e => toast(e.message)), 250); };
  if (q.value) search().catch(() => {});
};
