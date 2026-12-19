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
      order: () => go('newOrder', { customer: c }), call: () => callMenu(c.phone),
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
      ${field('coin', 'Məbləğ (₼)', inp('eamount', E ? E.amount : X.hand && X.balance > 0 ? X.balance : '', 'type="number" inputmode="decimal" min="0" step="0.01"'))}
      ${field('note', 'Qeyd', inp('enote', E ? E.sub : '', 'placeholder="İstəyə görə"'))}
      ${E || hand ? '' : `<button type="button" class="btn ghost sm" data-act="savetpl">${ic('plus', 'sm')}Şablon kimi saxla</button>`}
      ${E ? `<button class="btn danger" style="margin-top:10px" data-act="del">${hand ? 'Təhvili sil' : 'Xərci sil'}</button>` : ''}`,
    foot: `<button class="btn primary" data-act="save">${ic('check', 'sm')}Yadda saxla</button>`,
    a: {
      cat: v => { X.cat = v; redraw(); },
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
        const r = await send('POST', 'expenses', { client_uuid: X.uuid, category: X.cat, amount, note: val('enote') }, true);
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
  const move = x => x.kind === 'empties'
    ? [ic('rotate', 'sm'), x.qty < 0 ? 'Boş bidon göndərildi' : `Boş bidon — ${x.driver || 'sürücüsüz'}`, (x.qty > 0 ? '+' : '−') + Math.abs(x.qty)]
    : [ic(x.kind === 'in' ? 'box' : 'edit', 'sm'), `${x.kind === 'in' ? 'Mal qəbulu' : 'Sayım düzəlişi'} — ${x.product || 'Boş bidon'}`, (x.qty > 0 ? '+' : '−') + Math.abs(x.qty)];
  page({
    title: 'Anbar',
    body: `${hero('Anbarda satışa hazır', `${num(total)}<small>ədəd</small>`, { stats: [['Anbardakı boş bidon', r.empties], ['Müştərilərdə', r.at_customers], ['Sürücülərdə', r.drivers.reduce((s, d) => s + Math.max(0, d.left), 0)]] })}
      <div class="row2" style="margin-top:10px"><button class="btn tonal sm" data-act="recv">${ic('plus', 'sm')}Mal qəbulu</button><button class="btn ghost sm" data-act="emp">${ic('rotate', 'sm')}Boş bidon qəbulu</button><button class="btn ghost sm" data-act="out">${ic('truck', 'sm')}Boş bidon göndər</button></div>
      <div class="sec"><h2>Qalıq</h2></div>
      <div class="card list">${r.products.map(p => lrow(ic('drop', 'sm'), p.name, p.tracked ? 'Satış tamamlananda azalır' : 'Hələ qəbul yazılmayıb', `<span class="rt num">${p.stock} ədəd</span>`, admin ? 'adjust' : '', p.id)).join('')}${lrow(ic('rotate', 'sm'), 'Boş bidon', 'Sürücülər təhvil verəndə artır, doluma göndəriləndə azalır', `<span class="rt num">${r.empties} ədəd</span>`, admin ? 'adjemp' : '', '')}</div>
      ${admin ? '<p class="hint">Sayım fərqi varsa məhsula toxunub faktiki qalığı yazın.</p>' : ''}
      <div class="sec"><h2>Sürücülərin boş bidonları</h2></div>
      <div class="chips" style="margin-top:0">${STOCK_DAYS.map(([d, l]) => `<span class="chip ${SV.days === d ? 'on' : ''}" data-act="days" data-arg="${d}">${l}</span>`).join('')}</div>
      <div class="card list">${r.drivers.map(d => { return lrow(ic('truck', 'sm'), d.name, `Müştəridən götürüb ${d.collected} · anbara verib ${d.handed}`,
        `<span class="rt num">${d.left > 0 ? `${d.left} təhvil verməyib` : d.left < 0 ? `${-d.left} artıq` : 'tam'}</span>`, 'empd', d.id ?? '', d.left ? '' : 'on'); }).join('') || empty('truck', 'Sürücü yoxdur')}</div>
      <div class="sec"><h2>Hərəkətlər</h2></div>
      <div class="card list">${r.moves.map(x => { const [i, t, q] = move(x); return lrow(i, t, `${x.note ? x.note + ' · ' : ''}${x.staff || ''} · ${tlabel(x.created_at)}`, `<span class="rt num">${q}</span>`, admin ? 'del' : '', x.id); }).join('')
        || empty('box', 'Anbar hərəkəti yoxdur', 'Mal qəbulu və boş bidon təhvilləri burada sıralanacaq.')}</div>
      ${admin && r.moves.length ? '<p class="hint">Səhv yazılmış hərəkəti silmək üçün ona toxunun.</p>' : ''}`,
    a: {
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
  const emp = X.kind === 'empties', adj = X.kind === 'adjust', cur = () => X.empties ? X.have : X.products.find(p => p.id === +val('sprod'))?.stock ?? 0;
  page({
    title: X.out ? 'Boş bidon göndər' : emp ? 'Boş bidon qəbulu' : adj ? 'Sayım düzəlişi' : 'Mal qəbulu',
    body: `<h2 class="group">${X.out ? `Doluma və ya zavoda gedən (anbarda ${X.have} ədəd var)` : emp ? 'Sürücü anbara təhvil verir' : adj ? 'Anbarda faktiki sayılan' : 'Anbara daxil olan mal'}</h2>
      ${X.out || X.empties ? '' : emp ? field('truck', 'Sürücü', sel('sdrv', S.boot.drivers, X.driver, 'Sürücüsüz (müştəri özü gətirib)'), chev)
        : field('drop', 'Məhsul', sel('sprod', X.products, X.product ?? X.products[0]?.id), chev)}
      ${field('box', emp ? 'Boş bidon sayı' : adj ? 'Faktiki qalıq (ədəd)' : 'Say (ədəd)', inp('sqty', '', 'type="number" inputmode="numeric" min="0" step="1"'))}
      ${field('note', 'Qeyd', inp('snote', '', 'placeholder="İstəyə görə"'))}
      ${adj ? '<p class="hint">Sistemdəki qalıqla fərq düzəliş kimi yazılır.</p>' : ''}`,
    foot: `<button class="btn primary" data-act="save">${ic('check', 'sm')}Yadda saxla</button>`,
    a: {
      save: (_, el) => busy(el, async () => {
        const n = parseInt(val('sqty'), 10);
        if (!(n >= 0) || (!adj && !n)) return toast('Sayı daxil edin');
        if (X.out && n > X.have) return toast(`Anbarda ${X.have} boş bidon var`);
        const qty = adj ? n - cur() : X.out ? -n : n;
        if (!qty) return toast('Qalıq onsuz da belədir');
        const r = await send('POST', 'stock', { client_uuid: X.uuid, kind: X.kind, qty, note: val('snote'), ...(X.empties ? { empties: true } : X.out ? {} : emp ? { driver_id: val('sdrv') || null } : { product_id: +val('sprod') }) }, true);
        haptic(1); if (!r.queued) toast('Yazıldı'); back();
      }),
    },
  });
};
