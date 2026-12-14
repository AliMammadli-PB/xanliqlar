'use strict';
// ── zəng mərkəzi ────────────────────────────────────────────────────────────
const RESULTS = ['Sifariş verəcək', 'Fikirləşəcək', 'Sonra zəng', 'İmtina', 'Nömrə səhvdir', 'Bidon qaytaracaq', 'Digər'];
const CL = { skip: 0, talked: null, result: '' };
views.calls = async (_, current) => {
  if (!$('#cnote')) loading('Zəng mərkəzi');
  const r = await get('calls/next?skip=' + CL.skip), c = r.customer, d = c && daysAgo(c.last_order_at);
  if (!current()) return;
  const note = $('#cnote')?.value || '';
  page({
    title: 'Zəng mərkəzi',
    body: `<div class="daysum" style="margin-top:6px"><span>Bu gün zənglər</span><div class="progress"><i style="width:${Math.min(100, r.today / Math.max(1, r.limit) * 100)}%"></i></div><b class="num">${r.today} / ${r.limit}</b></div>
      ${!c ? empty('check', 'Siyahı bitdi', 'Zəng ediləcək passiv müştəri qalmayıb. Sabah siyahı yenilənəcək.') : `
      <h2 class="group">Zəng ediləcək</h2>
      <div class="card who-card"><div class="head"><div class="name">${esc(c.name)}</div><span class="badge wait">${d == null ? 'sifarişsiz' : d + ' gün passiv'}</span></div>
        <div class="sub num">${esc(phs(c.phone))} · ${esc(zn(c.zone_id))} · bidon ${c.canister_count} · borc <span class="${c.debt > 0 ? 'debt' : ''}">${m(Math.max(0, c.debt))}</span></div>
        <div class="row2"><button type="button" class="btn primary sm" data-act="call">${ic('phone', 'sm')}Zəng et</button><button class="btn ghost sm" data-act="skip">Keç</button></div></div>
      <div class="seg">${[[1, 'Danışıldı'], [0, 'Danışılmadı']].map(([k, l]) => `<button type="button" class="chip ${CL.talked === k ? 'on' : ''}" data-act="talked" data-arg="${k}" aria-pressed="${CL.talked === k}">${l}</button>`).join('')}</div>
      <h2 class="group">Nəticə</h2>
      <div class="chips wrap" style="margin:0 0 10px">${RESULTS.map(x => `<span class="chip ${CL.result === x ? 'on' : ''}" data-act="result" data-arg="${x}">${x}</span>`).join('')}</div>
      ${field('note', 'Qeyd', inp('cnote', note, 'placeholder="Qısa qeyd"'))}
      <div class="row2"><button class="btn primary" data-act="save">Yadda saxla · növbəti</button>${P().orders ? `<button class="btn ghost" data-act="order">Sifariş yarat</button>` : ''}</div>`}`,
    a: {
      skip: () => { CL.skip++; CL.talked = null; CL.result = ''; render(); },
      talked: v => { CL.talked = +v; render(); }, result: v => { CL.result = v; render(); },
      order: () => go('newOrder', { customer: c }), call: () => callMenu(c.phone),
      save: (_, el) => busy(el, async () => {
        if (CL.talked == null) return toast('Danışıldı / danışılmadı seçin');
        await send('POST', 'calls', { customer_id: c.id, talked: !!CL.talked, result: CL.result, note: val('cnote') });
        CL.talked = null; CL.result = ''; $('#cnote').value = ''; render();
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
const KV = { staff: '' };
views.cash = async (_, current) => {
  loading('Kassa hesabatı');
  const r = await get('cash' + (KV.staff ? '?staff=' + KV.staff : ''), true);
  if (!current()) return;
  page({
    title: 'Kassa hesabatı',
    body: `${P().admin ? `<div class="chips" style="margin-top:2px">${pickChip('kstaff', (S.boot.drivers.find(d => String(d.id) === String(KV.staff)) || {}).name, 'Mənim kassam', KV.staff)}</div>` : ''}
      ${hero('Cibdə olan pul', `${num(r.balance)}<small>₼</small>`, { stats: [['Bu gün yığılan', '+' + m(r.collected_today), 'pos'], ['Bu gün xərc', '−' + m(r.spent_today)]] })}
      ${KV.staff ? '' : `<div class="row2" style="margin-top:10px"><button class="btn tonal sm" data-act="expense">${ic('plus', 'sm')}Xərc əlavə et</button><button class="btn ghost sm" data-act="hand">${ic('wallet', 'sm')}Təhvil ver</button></div>`}
      <div class="sec"><h2>Hərəkətlər</h2></div>
      <div class="card list">${r.moves.map(x => x.kind === 'in'
        ? lrow(ic('coin', 'sm'), `${x.title} — ödəniş`, `${x.sub === 'cash' ? 'Nağd' : 'Köçürmə'} · ${tlabel(x.at)}`, `<span class="rt num pos">+${m(x.amount)}</span>`, '', '', 'on')
        : lrow(ic('wallet', 'sm'), x.title === 'təhvil' ? 'Şirkətə təhvil' : x.title, `${x.sub ? x.sub + ' · ' : ''}${tlabel(x.at)}`, `<span class="rt num">−${m(x.amount)}</span>`, P().admin && x.id ? 'edit' : '', x.id)).join('') || empty('wallet', 'Kassa hərəkəti yoxdur', 'Alınan ödənişlər və xərclər burada sıralanacaq.')}</div>`,
    a: { edit: id => go('expense', { edit: r.moves.find(x => x.kind === 'out' && String(x.id) === id) }), expense: () => go('expense', {}), hand: () => go('expense', { hand: true, balance: r.balance }),
      kstaff: async () => { const v = await choose('Kassa', [{ id: '', name: 'Mənim kassam' }, ...S.boot.drivers], KV.staff); if (v !== undefined) { KV.staff = v; render(); } } },
  });
};
const EXP_CATS = ['Yanacaq', 'Təmir', 'Yemək', 'Cərimə', 'Daşınma', 'Digər'];
// Kateqoriyaları boss və super admin dəyişir (settings.expense_cats); siyahı boşdursa ilkin dəst
const expCats = () => S.boot.settings.expense_cats?.length ? S.boot.settings.expense_cats : EXP_CATS;
views.expense = X => {
  const E = X.edit, cats = expCats();
  X.cat = X.cat ?? (E ? E.title : X.hand ? 'təhvil' : cats[0]); X.uuid = X.uuid ?? uuid();
  const hand = X.cat === 'təhvil', admin = P().admin && !hand;
  const redraw = () => { const a = $('#eamount').value, n = $('#enote').value; render(); $('#eamount').value = a; $('#enote').value = n; };
  const setCats = async list => { await send('PUT', 'settings', { expense_cats: list }); S.boot = await get('bootstrap', true); };
  page({
    title: E ? (hand ? 'Təhvili düzəlt' : 'Xərci düzəlt') : hand ? 'Şirkətə təhvil ver' : 'Xərc əlavə et',
    body: `<h2 class="group">Kassa əməliyyatı</h2>
      ${hand ? '' : `<div class="chips wrap" style="margin:0 0 12px">${[...new Set([...cats, X.cat])].map(c => `<span class="chip ${X.cat === c ? 'on' : ''}" data-act="cat" data-arg="${esc(c)}">${esc(c)}</span>`).join('')}</div>`}
      ${admin ? `<div class="row2" style="margin:-4px 0 12px"><button class="btn ghost sm" data-act="addcat">${ic('plus', 'sm')}Yeni kateqoriya</button><button class="btn ghost sm" data-act="delcat">«${esc(X.cat)}» sil</button></div>` : ''}
      ${field('coin', 'Məbləğ (₼)', inp('eamount', E ? E.amount : X.hand && X.balance > 0 ? X.balance : '', 'type="number" inputmode="decimal" min="0" step="0.01"'))}
      ${field('note', 'Qeyd', inp('enote', E ? E.sub : '', 'placeholder="İstəyə görə"'))}
      ${E ? `<button class="btn danger" style="margin-top:10px" data-act="del">${hand ? 'Təhvili sil' : 'Xərci sil'}</button>` : ''}`,
    foot: `<button class="btn primary" data-act="save">${ic('check', 'sm')}Yadda saxla</button>`,
    a: {
      cat: v => { X.cat = v; redraw(); },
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
        const r = await send('POST', 'expenses', { client_uuid: X.uuid, category: X.cat, amount, note: val('enote') }, true);
        haptic(1); if (!r.queued) toast('Yazıldı'); back();
      }),
    },
  });
};
