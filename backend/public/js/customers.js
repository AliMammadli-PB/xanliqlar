'use strict';
// ── müştərilər ──────────────────────────────────────────────────────────────
const CV = { q: '', filter: '', zone: '', rows: [], counts: {} };
const debtCell = d => d > 0 ? `<span class="rt debt num">${m(d)}<small>borc</small></span>` : next;
const custRow = c => lrow(esc(initials(c.name)), c.name, `${c.local ? 'göndərilməyib · ' : ''}${c.phone || 'telefon yoxdur'} · ${zn(c.zone_id)}`, debtCell(c.debt), 'cust', c.id);
function fillCustomers() {
  const el = $('#clist');
  if (el) el.innerHTML = (CV.rows.map(custRow).join('') || '<div class="empty">Müştəri tapılmadı</div>') + (CV.end ? '' : `<button class="btn ghost sm" data-act="more" style="margin:10px 0 12px">Daha çox göstər</button>`);
  focusActions(el);
}
async function loadCustomers(more, current) {
  const request = CV.request = (CV.request || 0) + 1;
  const r = await get(`customers?q=${encodeURIComponent(CV.q)}&filter=${CV.filter}&zone=${CV.zone}&offset=${more ? CV.rows.length : 0}`);
  if (!current() || request !== CV.request) return;
  CV.rows = more ? CV.rows.concat(r.rows) : r.rows; CV.counts = r.counts; CV.end = r.rows.length < 50;
  fillCustomers();
  return true;
}
views.customers = async (_, current) => {
  if (!$('#clist')) loading('Müştərilər');
  if (!await loadCustomers(false, current)) return;
  page({
    title: 'Müştərilər',
    body: `<div class="search">${ic('search', 'sm')}<input id="cq" placeholder="Ad və ya telefon axtar…" value="${esc(CV.q)}"></div>
      <div class="seg" aria-label="Müştəri statusu">${[['', 'Hamısı', CV.counts.total], ['debt', 'Borclu', CV.counts.debt], ['paid', 'Borcsuz', CV.counts.total - CV.counts.debt], ['inactive', 'Passiv', CV.counts.inactive]].map(([k, l, n]) => `<button type="button" class="chip ${CV.filter === k ? 'on' : ''}" data-act="filter" data-arg="${k}" aria-pressed="${CV.filter === k}"><span>${l}</span><span class="ct num">${n ?? ''}</span></button>`).join('')}</div>
      ${U().role === 'driver' && U().zone_id ? '' : `<div class="filters">${sel('czone', zonesActive(), CV.zone, 'Bütün zonalar')}</div>`}
      <div class="card list" id="clist"></div>`,
    fab: P().customers_edit ? `<button class="topact" data-act="add" aria-label="Yeni müştəri">${ic('plus', 'sm')}<span>Yeni</span></button>` : '',
    a: { filter: v => { CV.filter = v; render(); }, more: (_, el) => busy(el, () => loadCustomers(true, current)), add: () => go('custForm', null), cust: id => go('customer', +id) },
  });
  fillCustomers();
  $('#cq').oninput = e => { CV.q = e.target.value.trim(); clearTimeout(CV.t); CV.t = setTimeout(() => { if (current()) loadCustomers(false, current).catch(er => toast(er.message)); }, 300); };
  if ($('#czone')) $('#czone').onchange = e => { CV.zone = e.target.value; render(); };
};

views.customer = async (id, current) => {
  loading('Müştəri');
  const c = await get('customers/' + id);
  if (!current()) return;
  const d = daysAgo(c.last_order_at);
  page({
    title: 'Müştəri',
    body: `
      <div class="card who-card"><div class="head"><div class="name">${esc(c.name)} <span class="num" style="color:var(--faint);font-weight:500;font-size:.86rem">${c.id < 0 ? 'göndərilməyib' : '#' + c.id}</span></div>
          <span class="badge ${c.debt > 0 ? 'cancel' : 'done'}">${c.debt > 0 ? 'Borclu' : 'Borcsuz'}</span></div>
        <div class="sub">${esc(c.address || 'Ünvan yoxdur')}</div>
        <div class="row2"><a class="btn tonal sm" href="tel:${esc(c.phone)}">${ic('phone', 'sm')}${esc(c.phone || 'Zəng')}</a>
          <a class="btn ghost sm" href="${esc(mapUrl(c))}" target="_blank" rel="noopener">${ic('map', 'sm')}Xəritə</a></div></div>
      <div class="statg" style="margin-top:11px">
        <div class="st ${c.debt > 0 ? 'debt' : ''}"><div class="l">${ic('coin', 'sm')}Borc</div><div class="n num">${m(Math.max(0, c.debt))}</div></div>
        <div class="st"><div class="l">${ic('drop', 'sm')}Bidon</div><div class="n num">${c.canister_count}</div></div>
        <div class="st"><div class="l">${ic('pin', 'sm')}Zona</div><div class="n">${esc(zn(c.zone_id))}</div></div>
        <div class="st"><div class="l">${ic('clock', 'sm')}Son sifariş</div><div class="n">${d == null ? '—' : d + ' gün əvvəl'}</div></div>
      </div>
      ${c.note ? `<div class="card" style="margin-top:10px"><div class="kv"><span>Qeyd</span><b>${esc(c.note)}</b></div></div>` : ''}
      <div class="row2" style="margin-top:12px">
        ${P().orders || P().deliver ? `<button class="btn primary sm" data-act="order">${ic('plus', 'sm')}Sifariş</button>` : ''}
        ${P().payments ? `<button class="btn ghost sm" data-act="pay">Ödəniş</button>` : ''}
        ${P().customers_edit ? `<button class="btn ghost sm" data-act="edit">Redaktə</button>` : ''}</div>
      <div class="sec"><h2>Sifarişlər</h2></div>
      <div class="card list">${c.orders.map(o => lrow(ic('box', 'sm'), `${oid(o)} · ${itemsText(o)}`, `${dlabel(o.plan_date)} · ${o.driver_name || 'sürücüsüz'}`, `<span class="rt num">${m(o.total_amount)}<small>${{ pending: 'gözləyir', completed: 'çatdı', cancelled: 'ləğv' }[o.status]}</small></span>`)).join('') || '<div class="empty">Sifariş yoxdur</div>'}</div>
      <div class="sec"><h2>Ödənişlər</h2></div>
      <div class="card list">${c.payments.map(p => lrow(ic('coin', 'sm'), m(p.amount), `${tlabel(p.paid_at)} · ${p.method === 'cash' ? 'Nağd' : 'Köçürmə'} · ${p.staff_name || ''}`, '', '', '', 'on')).join('') || '<div class="empty">Ödəniş yoxdur</div>'}</div>`,
    a: { order: () => go('newOrder', { customer: c }), pay: () => go('pay', c), edit: () => go('custForm', c) },
  });
};

views.pay = c => {
  const X = views.pay.x = views.pay.x?.id === c.id ? views.pay.x : { id: c.id, method: 'cash', uuid: uuid() };
  page({
    title: 'Ödəniş al',
    body: `<dl class="ledger"><div><dt>Müştəri</dt><dd>${esc(c.name)}</dd></div><div><dt>Borc</dt><dd class="num ${c.debt > 0 ? 'debt' : ''}">${m(Math.max(0, c.debt))}</dd></div></dl>
      <h2 class="group">Ödəniş</h2>
      ${field('coin', 'Məbləğ (₼)', inp('pamount', c.debt > 0 ? c.debt : '', 'type="number" inputmode="decimal" min="0" step="0.01"'))}
      <div class="seg">${[['cash', 'Nağd'], ['transfer', 'Köçürmə']].map(([k, l]) => `<button type="button" class="chip ${X.method === k ? 'on' : ''}" data-act="method" data-arg="${k}" aria-pressed="${X.method === k}">${l}</button>`).join('')}</div>
      ${field('callout', 'Qeyd', inp('pnote', '', 'placeholder="İstəyə görə"'))}`,
    foot: `<button class="btn primary" data-act="save">${ic('check', 'sm')}Ödənişi yaz</button>`,
    a: {
      method: v => { const a = $('#pamount').value, n = $('#pnote').value; X.method = v; render(); $('#pamount').value = a; $('#pnote').value = n; },
      save: (_, el) => busy(el, async () => {
        const amount = parseFloat(val('pamount'));
        if (!(amount > 0)) return toast('Məbləğ daxil edin');
        const r = await send('POST', 'payments', { client_uuid: X.uuid, customer_id: c.id, amount, method: X.method, note: val('pnote') }, true);
        views.pay.x = null; haptic(1); if (!r.queued) toast('Ödəniş yazıldı'); back();
      }),
    },
  });
};

views.custForm = c => {
  page({
    title: c ? 'Müştərini redaktə et' : 'Yeni müştəri',
    body: `<h2 class="group">Məlumat</h2>
      ${field('user', 'Ad, soyad', inp('fname', c?.name, 'required'))}
      ${field('phone', 'Telefon', inp('fphone', c?.phone, 'type="tel" inputmode="tel"'))}
      ${field('pin', 'Ünvan', inp('faddr', c?.address))}
      ${field('map', 'Xəritə keçidi', inp('furl', c?.address_url, 'placeholder="Google Maps linki (istəyə görə)"'))}
      ${field('pin', 'Zona', sel('fzone', zonesActive(), c?.zone_id, 'Avtomatik — ünvandan'), chev, 'auto')}
      ${field('drop', 'Bidon sayı', inp('fcan', c?.canister_count ?? 0, 'type="number" inputmode="numeric" min="0"'))}
      ${c ? '' : field('coin', 'Açılış borcu (₼)', inp('fdebt', 0, 'type="number" inputmode="decimal" step="0.01"'))}
      ${field('callout', 'Qeyd', inp('fnote', c?.note))}
      ${c ? `<button class="btn danger" style="margin-top:8px" data-act="del">Müştərini sil</button>` : ''}`,
    foot: `<button class="btn primary" data-act="save">${ic('check', 'sm')}Yadda saxla</button>`,
    a: {
      save: (_, el) => busy(el, async () => {
        const body = { name: val('fname'), phone: val('fphone'), address: val('faddr'), address_url: val('furl'), zone_id: val('fzone') || null, canister_count: val('fcan'), note: val('fnote'), opening_debt: c ? undefined : val('fdebt') };
        if (!body.name) return toast('Ad boş ola bilməz');
        if (c) body.base_updated_at = c.updated_at; // oflayn dəyişiklik köhnə nüsxə üzərindədirsə server toqquşmanı görür
        const r = await send(c ? 'PUT' : 'POST', c ? 'customers/' + c.id : 'customers', body, true);
        if (!r.queued) toast('Saxlanıldı'); back();
      }),
      del: async () => { if (await ask('Müştəri silinsin?', 'Bu əməliyyat geri qaytarılmır.', 'Sil', true)) { await send('DELETE', 'customers/' + c.id); history.go(-2); S.stack.pop(); } },
    },
  });
};
