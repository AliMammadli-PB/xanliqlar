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
    body: `<dl class="ledger"><div class="wrap"><dt>Bu gün zənglər</dt><dd class="num">${r.today} / ${r.limit}</dd><div class="progress"><i style="width:${Math.min(100, r.today / Math.max(1, r.limit) * 100)}%"></i></div></div></dl>
      ${!c ? `<div class="state">${ic('check')}<b>Siyahı bitdi</b><p>Zəng ediləcək passiv müştəri qalmayıb.</p></div>` : `
      <h2 class="group">Zəng ediləcək</h2>
      <div class="card who-card"><div class="head"><div class="name">${esc(c.name)}</div><span class="badge wait">${d == null ? 'sifarişsiz' : d + ' gün passiv'}</span></div>
        <div class="sub num">${esc(c.phone)} · ${esc(zn(c.zone_id))} · bidon ${c.canister_count} · borc <span class="${c.debt > 0 ? 'debt' : ''}">${m(Math.max(0, c.debt))}</span></div>
        <div class="row2"><a class="btn primary sm" href="tel:${esc(c.phone)}">${ic('phone', 'sm')}Zəng et</a><button class="btn ghost sm" data-act="skip">Keç</button></div></div>
      <div class="seg">${[[1, 'Danışıldı'], [0, 'Danışılmadı']].map(([k, l]) => `<button type="button" class="chip ${CL.talked === k ? 'on' : ''}" data-act="talked" data-arg="${k}" aria-pressed="${CL.talked === k}">${l}</button>`).join('')}</div>
      <h2 class="group">Nəticə</h2>
      <div class="chips wrap" style="margin:0 0 10px">${RESULTS.map(x => `<span class="chip ${CL.result === x ? 'on' : ''}" data-act="result" data-arg="${x}">${x}</span>`).join('')}</div>
      ${field('callout', 'Qeyd', inp('cnote', note, 'placeholder="Qısa qeyd"'))}
      <div class="row2"><button class="btn primary" data-act="save">Yadda saxla · növbəti</button>${P().orders ? `<button class="btn ghost" data-act="order">Sifariş yarat</button>` : ''}</div>`}`,
    a: {
      skip: () => { CL.skip++; CL.talked = null; CL.result = ''; render(); },
      talked: v => { CL.talked = +v; render(); }, result: v => { CL.result = v; render(); },
      order: () => go('newOrder', { customer: c }),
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
    body: `<dl class="ledger"><div class="lead"><dt>Ümumi borc</dt><dd class="num debt">${num(r.total)}<small>₼</small></dd></div><div><dt>Borclu müştəri</dt><dd class="num">${r.count}</dd></div></dl>
      ${U().role === 'driver' && U().zone_id ? '' : `<div class="filters" style="margin-top:12px">${sel('dzone', zonesActive(), DV.zone, 'Bütün zonalar')}</div>`}
      <div class="card list" style="margin-top:12px">${r.rows.map(c => { const d = daysAgo(c.last_order_at); return lrow(esc(initials(c.name)), c.name, `${zn(c.zone_id)}${d == null ? '' : ' · son sifariş ' + d + ' gün əvvəl'}`, `<span class="rt debt num">${m(c.debt)}</span>`, 'cust', c.id, 'bad'); }).join('') || '<div class="empty">Borclu müştəri yoxdur</div>'}</div>`,
    a: { cust: id => go('customer', +id) },
  });
  if ($('#dzone')) $('#dzone').onchange = e => { DV.zone = e.target.value; render(); };
};

// ── kassa və xərc ───────────────────────────────────────────────────────────
const KV = { staff: '' };
views.cash = async (_, current) => {
  loading('Kassa hesabatı');
  const r = await get('cash' + (KV.staff ? '?staff=' + KV.staff : ''), true);
  if (!current()) return;
  page({
    title: 'Kassa hesabatı',
    body: `${U().role === 'super' ? `<div class="filters">${sel('kstaff', S.boot.drivers, KV.staff, 'Mənim kassam')}</div>` : ''}
      <dl class="ledger"><div class="lead"><dt>Cibdə olan pul</dt><dd class="num">${num(r.balance)}<small>₼</small></dd></div>
        <div><dt>Bu gün yığılan</dt><dd class="num pos">+${m(r.collected_today)}</dd></div><div><dt>Bu gün xərc</dt><dd class="num">−${m(r.spent_today)}</dd></div></dl>
      ${KV.staff ? '' : `<div class="row2" style="margin-top:12px"><button class="btn ghost sm" data-act="expense">${ic('plus', 'sm')}Xərc əlavə et</button><button class="btn ghost sm" data-act="hand">${ic('wallet', 'sm')}Təhvil ver</button></div>`}
      <div class="sec"><h2>Hərəkətlər</h2></div>
      <div class="card list">${r.moves.map(x => x.kind === 'in'
        ? lrow(ic('coin', 'sm'), `${x.title} — ödəniş`, `${x.sub === 'cash' ? 'Nağd' : 'Köçürmə'} · ${tlabel(x.at)}`, `<span class="rt num pos">+${m(x.amount)}</span>`, '', '', 'on')
        : lrow(ic('wallet', 'sm'), x.title === 'təhvil' ? 'Şirkətə təhvil' : x.title, `${x.sub ? x.sub + ' · ' : ''}${tlabel(x.at)}`, `<span class="rt num">−${m(x.amount)}</span>`)).join('') || '<div class="empty">Hərəkət yoxdur</div>'}</div>`,
    a: { expense: () => go('expense', {}), hand: () => go('expense', { hand: true, balance: r.balance }) },
  });
  if ($('#kstaff')) $('#kstaff').onchange = e => { KV.staff = e.target.value; render(); };
};
const EXP_CATS = ['Yanacaq', 'Təmir', 'Yemək', 'Cərimə', 'Daşınma', 'Digər'];
views.expense = X => {
  X.cat = X.cat ?? (X.hand ? 'təhvil' : EXP_CATS[0]); X.uuid = X.uuid ?? uuid();
  page({
    title: X.hand ? 'Şirkətə təhvil ver' : 'Xərc əlavə et',
    body: `<h2 class="group">Kassa əməliyyatı</h2>
      ${X.hand ? '' : `<div class="chips wrap" style="margin:0 0 12px">${EXP_CATS.map(c => `<span class="chip ${X.cat === c ? 'on' : ''}" data-act="cat" data-arg="${c}">${c}</span>`).join('')}</div>`}
      ${field('coin', 'Məbləğ (₼)', inp('eamount', X.hand && X.balance > 0 ? X.balance : '', 'type="number" inputmode="decimal" min="0" step="0.01"'))}
      ${field('callout', 'Qeyd', inp('enote', '', 'placeholder="İstəyə görə"'))}`,
    foot: `<button class="btn primary" data-act="save">${ic('check', 'sm')}Yadda saxla</button>`,
    a: {
      cat: v => { const a = $('#eamount').value, n = $('#enote').value; X.cat = v; render(); $('#eamount').value = a; $('#enote').value = n; },
      save: (_, el) => busy(el, async () => {
        const amount = parseFloat(val('eamount'));
        if (!(amount > 0)) return toast('Məbləğ daxil edin');
        const r = await send('POST', 'expenses', { client_uuid: X.uuid, category: X.cat, amount, note: val('enote') }, true);
        haptic(1); if (!r.queued) toast('Yazıldı'); back();
      }),
    },
  });
};
