'use strict';
// ── müştərilər ──────────────────────────────────────────────────────────────
const CV = { q: '', filter: '', zone: '', rows: [], counts: {} };
const debtCell = d => d > 0 ? `<span class="rt debt num">${m(d)}<small>borc</small></span>` : next;
const custRow = c => lrow(esc(initials(c.name)), c.name, `${c.local ? 'göndərilməyib · ' : ''}${phs(c.phone) || 'telefon yoxdur'} · ${zn(c.zone_id)} · ${+c.canister_count || 0} bidon`, debtCell(c.debt), 'cust', c.id);
const custList = () => (CV.rows.map(custRow).join('') || empty(CV.q ? 'search' : 'users', 'Müştəri tapılmadı', CV.q ? 'Adı və ya telefonu başqa cür yazıb yoxlayın.' : 'Bu süzgəcə uyğun müştəri yoxdur.', P().customers_edit && !CV.q && !CV.filter && !CV.zone ? `<button class="btn tonal sm" data-act="add">${ic('plus', 'sm')}Yeni müştəri</button>` : '')) + (CV.end || !CV.rows.length ? '' : `<div style="padding-block:10px 4px"><button class="btn ghost sm" data-act="more">Daha çox göstər</button></div>`);
const custCounts = () => [CV.counts.total, CV.counts.debt, CV.counts.total - CV.counts.debt, CV.counts.inactive, CV.counts.incomplete];
function fillCustomers() {
  const el = $('#clist'), html = custList();
  if (!el) return;
  if (el.html !== html) { el.innerHTML = el.html = html; focusActions(el); }
  document.querySelectorAll('#cseg .ct').forEach((x, i) => { x.textContent = custCounts()[i] ?? ''; });
}
async function loadCustomers(more, current) {
  const request = CV.request = (CV.request || 0) + 1;
  // eyni siyahı yenilənəndə (canlı hadisə, geri qayıtmaq) açılmış sətirlərin hamısı qalır, ilk 50-yə qayıtmır
  const key = `customers?q=${encodeURIComponent(CV.q)}&filter=${CV.filter}&zone=${CV.zone}`, n = !more && key === CV.key ? Math.max(50, CV.rows.length) : 50;
  const r = await get(`${key}&offset=${more ? CV.rows.length : 0}${n > 50 ? '&limit=' + n : ''}`);
  if (!current() || request !== CV.request) return;
  CV.rows = more ? CV.rows.concat(r.rows) : r.rows; CV.key = key; CV.counts = r.counts; CV.end = r.rows.length < n;
  fillCustomers();
  return true;
}
views.customers = async (_, current) => {
  if (!$('#clist')) loading('Müştərilər');
  if (!await loadCustomers(false, current)) return;
  page({
    title: 'Müştərilər',
    body: `<div class="search">${ic('search', 'sm')}<input id="cq" placeholder="Ad və ya telefon axtar…" value="${esc(CV.q)}"></div>
      <div class="seg" id="cseg" aria-label="Müştəri statusu">${[['', 'Hamısı'], ['debt', 'Borclu'], ['paid', 'Borcsuz'], ['inactive', 'Passiv'], ['incomplete', 'Natamam']].map(([k, l], i) => `<button type="button" class="chip ${CV.filter === k ? 'on' : ''}" data-act="filter" data-arg="${k}" aria-pressed="${CV.filter === k}"><span>${l}</span><span class="ct num">${custCounts()[i] ?? ''}</span></button>`).join('')}</div>
      ${myZones().length ? '' : `<div class="chips" style="margin-top:0">${pickChip('czone', zn(CV.zone), 'Bütün zonalar', CV.zone)}</div>`}
      <div class="card list dense" id="clist">${custList()}</div>`,
    fab: P().customers_edit ? `<button class="topact" data-act="add" aria-label="Yeni müştəri">${ic('plus', 'sm')}<span>Yeni</span></button>` : '',
    a: { filter: v => { CV.filter = v; render(); }, more: (_, el) => busy(el, () => loadCustomers(true, current)), add: () => go('custForm', null), cust: id => go('customer', +id),
      czone: async () => { const v = await choose('Zona', [{ id: '', name: 'Bütün zonalar' }, ...zonesActive()], CV.zone); if (v !== undefined) { CV.zone = v; render(); } } },
  });
  $('#cq').oninput = e => { CV.q = e.target.value.trim(); clearTimeout(CV.t); CV.t = setTimeout(() => { if (current()) loadCustomers(false, current).catch(er => toast(er.message)); }, 300); };
};

views.customer = async (id, current) => {
  loading('Müştəri');
  const c = await get('customers/' + id);
  if (!current()) return;
  const d = daysAgo(c.last_order_at), can = P();
  const qa = (tag, attrs, icon, label, main) => `<${tag} class="qa${main ? ' main' : ''}" ${attrs}><span class="qi">${ic(icon)}</span><span>${label}</span></${tag}>`;
  const ST = { pending: ['wait', 'Gözləyir'], completed: ['done', 'Çatdı'], cancelled: ['cancel', 'Ləğv'] };
  page({
    title: 'Müştəri',
    body: `
      <header class="prof"><span class="pav">${esc(initials(c.name))}</span><div class="pt"><h2>${esc(c.name)}</h2>
        <small class="num">${c.id < 0 ? 'göndərilməyib' : '#' + c.id} · ${esc(zn(c.zone_id))}</small>
        <span class="badge ${c.debt > 0 ? 'cancel' : 'done'}">${c.debt > 0 ? 'Borclu' : 'Borcsuz'}</span></div></header>
      <div class="quick">
        ${c.phone ? qa('button', 'type="button" data-act="call"', 'phone', 'Zəng') : ''}
        ${can.orders ? qa('button', 'type="button" data-act="order"', 'plus', 'Sifariş', true) : ''}
        ${can.payments ? qa('button', 'type="button" data-act="pay"', 'coin', 'Ödəniş') : ''}
        ${qa('a', `href="${esc(mapUrl(c))}" target="_blank" rel="noopener"`, 'map', 'Xəritə')}
        ${can.customers_edit ? qa('button', 'type="button" data-act="edit"', 'edit', 'Redaktə') : ''}
      </div>
      <div class="statg">
        <div class="st ${c.debt > 0 ? 'debt' : ''}"><div class="l">${ic('coin', 'sm')}Borc</div><div class="n num">${m(Math.max(0, c.debt))}</div></div>
        <div class="st"><div class="l">${ic('drop', 'sm')}Bidon</div><div class="n num">${c.canister_count}</div></div>
        <div class="st"><div class="l">${ic('clock', 'sm')}Son sifariş</div><div class="n">${d == null ? 'Olmayıb' : d === 0 ? 'Bu gün' : d + ' gün əvvəl'}</div></div>
        <div class="st"><div class="l">${ic('box', 'sm')}Sifariş sayı</div><div class="n num">${c.orders.length}${c.orders.length >= 20 ? '+' : ''}</div></div>
      </div>
      <div class="info">
        ${phones(c.phone).map((p, i) => `<button type="button" data-act="copy" data-arg="${esc(p)}">${ic('phone', 'sm')}<div><small>Telefon${i ? ' ' + (i + 1) : ''}${pname(c.phone_names, p) ? ' · ' + esc(pname(c.phone_names, p)) : ''}</small><span class="num">${esc(ph(p))}</span></div></button>`).join('')}
        ${[{ address: c.address, address_url: c.address_url }, ...(c.addresses || [])].map((a, i, all) => `<a href="${esc(mapUrl(a))}" target="_blank" rel="noopener">${ic('pin', 'sm')}<div><small>Ünvan${all.length > 1 ? ' ' + (i + 1) : ''}</small>${esc(a.address || 'Ünvan yazılmayıb')}</div></a>`).join('')}
        ${c.note ? `<div>${ic('note', 'sm')}<div><small>Qeyd</small>${esc(c.note)}</div></div>` : ''}
        ${+c.deposit_count ? `<div>${ic('drop', 'sm')}<div><small>Girovlu bidon</small>${c.deposit_count} bidon · ${m(c.deposit_count * (+S.boot.settings.canister_price || 15))}${can.payments ? ` <button type="button" class="tag" data-act="refund" style="border:0;font:inherit">girovu qaytar</button>` : ''}</div></div>` : ''}
        ${c.repeat_days ? `<div>${ic('clock', 'sm')}<div><small>Daimi sifariş</small>hər ${c.repeat_days} gündə ${c.repeat_qty || 1} bidon</div></div>` : ''}
      </div>
      <div class="sec"><h2>Sifarişlər</h2></div>
      <div class="card list">${c.orders.map(o => lrow(ic('box', 'sm'), `${oid(o)} · ${itemsText(o)}`, `${dlabel(o.plan_date)} · ${o.driver_name || 'sürücüsüz'}`, `<span class="rt num">${m(o.total_amount)}<small><span class="badge ${ST[o.status][0]}">${ST[o.status][1]}</span></small></span>`)).join('')
        || empty('box', 'Hələ sifariş yoxdur', 'Bu müştərinin ilk sifarişini indi yarada bilərsiniz.', can.orders ? `<button class="btn tonal sm" data-act="order">${ic('plus', 'sm')}Sifariş yarat</button>` : '')}</div>
      <div class="sec"><h2>Ödənişlər</h2></div>
      <div class="card list">${c.payments.map(p => lrow(ic('coin', 'sm'), m(p.amount), `${tlabel(p.paid_at)} · ${p.method === 'cash' ? 'Nağd' : 'Köçürmə'} · ${p.staff_name || ''}`, '', '', '', 'on')).join('')
        || empty('coin', 'Ödəniş qeydi yoxdur', c.debt > 0 ? 'Borc ödəniləndə qeydlər burada görünəcək.' : '')}</div>
      ${can.calls ? `<div class="sec"><h2>Zənglər</h2><button class="btn ghost sm" style="flex:none;width:auto" data-act="callnote">${ic('plus', 'sm')}Zəng qeydi</button></div>
      <button class="btn tonal sm" data-act="fu" style="margin-bottom:10px">${ic('rotate', 'sm')}Zəng statusu və bidon toplama</button>
      <div class="card list">${(c.calls || []).map(k => lrow(ic('phone', 'sm'), k.result || (k.talked ? 'Danışıldı' : 'Danışılmadı'), [tlabel(k.created_at), k.staff_name, k.note].filter(Boolean).join(' · '), '', '', '', k.talked ? 'on' : '')).join('')
        || empty('phone', 'Zəng qeydi yoxdur')}</div>` : ''}`,
    a: { refund: async () => { const n = parseInt(await askText('Neçə bidonun girovu qaytarılır?', String(c.deposit_count), 'Bidon sayı', 'inputmode="numeric"'), 10); if (!(n > 0)) return; const r = await send('POST', `customers/${c.id}/deposit-refund`, { count: n }); toast(`${m(r.amount)} kassanızdan qaytarıldı`); render(); },
      fu: (_, el) => busy(el, async () => { const r = await get('site/customers?id=' + c.id); r.customers[0] ? await fuMenu(r.customers[0], r.settings) : toast('Müştəri tapılmadı'); }), callnote: () => go('calls', c), order: () => go('newOrder', { customer: c }), pay: () => go('pay', c), edit: () => go('custForm', c), call: () => callMenu(c.phone, c.phone_names),
      copy: async v => { try { await navigator.clipboard.writeText(v); toast('Nömrə kopyalandı'); } catch { toast(v); } } },
  });
};

views.pay = c => {
  const X = views.pay.x = views.pay.x?.id === c.id ? views.pay.x : { id: c.id, method: 'cash', uuid: uuid() };
  page({
    title: 'Ödəniş al',
    body: `${hero(esc(c.name), `${num(Math.max(0, c.debt))}<small>₼ borc</small>`)}
      <h2 class="group">Ödəniş</h2>
      ${field('coin', 'Məbləğ (₼)', inp('pamount', c.debt > 0 ? c.debt : '', 'inputmode="decimal"'))}
      <div class="seg">${[['cash', 'Nağd'], ['transfer', 'Köçürmə']].map(([k, l]) => `<button type="button" class="chip ${X.method === k ? 'on' : ''}" data-act="method" data-arg="${k}" aria-pressed="${X.method === k}">${l}</button>`).join('')}</div>
      ${field('note', 'Qeyd', inp('pnote', '', 'placeholder="İstəyə görə"'))}`,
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

const addrBox = a => `<div class="card xaddr" style="padding:2px 14px;margin-bottom:10px">${field('pin', 'Əlavə ünvan', `<input class="xa" value="${esc(a?.address)}">`, `<button type="button" class="iconbtn" data-act="deladdr" aria-label="Ünvanı sil">${ic('close', 'sm')}</button>`)}
  ${field('map', 'Xəritə keçidi', `<input class="xu" value="${esc(a?.address_url)}" placeholder="Waze və ya Google Maps linki">`)}</div>`;
// Telefon xanaları: müştəri kartında və yeni satışda eynidir; hər nömrə öz xanasında, boş xana sayılmır
const phField = (v, attrs = '') => field('phone', 'Telefon', `<input class="fph" value="${esc(v)}" type="tel" inputmode="tel" autocomplete="off" placeholder="50 123 45 67" ${attrs}>`);
// Əlavə nömrə: altında kimə aid olduğu (ad) yazılır. Birinci nömrə müştərinin özününküdür, ona ad xanası yoxdur.
const phExtra = (v = '', name = '', attrs = '') => `<div class="xph">${phField(v, attrs)}${field('user', 'Ad — bu nömrə kimindir', `<input class="fpn" value="${esc(name)}" maxlength="80" autocomplete="off" placeholder="Ad" ${attrs}>`)}</div>`;
const phFields = (value, names, ro) => (phones(value).length ? phones(value) : ['']).map((p, i) => i || pname(names, p) ? phExtra(ph(p), pname(names, p), ro ? 'readonly' : '') : phField(ph(p), ro ? 'readonly' : '')).join('')
  + (ro ? '' : `<button type="button" class="btn ghost sm" id="addph" data-act="addph" style="margin-bottom:10px">${ic('plus', 'sm')}Daha bir nömrə</button>`);
const phAdd = () => { $('#addph').insertAdjacentHTML('beforebegin', phExtra()); $('#addph').previousElementSibling.querySelector('input').focus(); };
const phValue = () => phones([...document.querySelectorAll('.fph')].map(i => i.value).join(',')).filter((p, i, all) => all.findIndex(x => intl(x) === intl(p)) === i).join(', ');
const phNames = () => Object.fromEntries([...document.querySelectorAll('.xph')].map(x => [intl(phones(x.querySelector('.fph').value)[0]), x.querySelector('.fpn').value.trim()]).filter(([p, n]) => p && n));
// ad yazılıb, nömrəsi boşdur → ad itməsin
const phLost = () => { const x = [...document.querySelectorAll('.xph')].find(x => x.querySelector('.fpn').value.trim() && !/\d/.test(x.querySelector('.fph').value)); if (x) { x.querySelector('.fph').focus(); toast(`«${x.querySelector('.fpn').value.trim()}» üçün nömrə yazın`); } return !!x; };
views.custForm = c => {
  page({
    title: c ? 'Müştərini redaktə et' : 'Yeni müştəri',
    body: `<h2 class="group">Məlumat</h2>
      ${field('user', 'Ad, soyad', inp('fname', c?.name, 'required'))}
      ${phFields(c?.phone, c?.phone_names)}
      ${field('pin', 'Ünvan', inp('faddr', c?.address))}
      ${field('map', 'Xəritə keçidi', inp('furl', c?.address_url, 'placeholder="Waze və ya Google Maps linki"'))}
      ${field('pin', 'Zona', sel('fzone', zonesActive(), c?.zone_id, 'Avtomatik — ünvandan'), chev, 'auto')}
      <div id="extras">${(c?.addresses || []).map(addrBox).join('')}</div>
      <button type="button" class="btn ghost sm" data-act="addaddr" style="margin-bottom:10px">${ic('plus', 'sm')}Daha bir ünvan</button>
      ${field('drop', 'Bidon sayı', inp('fcan', c?.canister_count ?? 0, 'type="number" inputmode="numeric" min="0"'))}
      <h2 class="group">Daimi sifariş</h2>
      <div class="row2">${field('clock', 'Hər neçə gündən bir', inp('frep', c?.repeat_days ?? '', 'type="number" inputmode="numeric" min="1" max="90" placeholder="yoxdur"'))}${field('drop', 'Neçə bidon', inp('frepq', c?.repeat_qty ?? '', 'type="number" inputmode="numeric" min="1" max="50" placeholder="1"'))}</div>
      <p class="hint" style="margin-top:0">Yazılsa, son sifarişdən bu qədər gün keçəndə sifariş özü yaranır və zonanın sürücüsünə düşür. Boş qoysanız söndürülür.</p>
      ${c ? '' : field('coin', 'Açılış borcu (₼)', inp('fdebt', 0, 'inputmode="decimal"'))}
      ${field('note', 'Qeyd', inp('fnote', c?.note))}
      ${c ? `<button class="btn danger" style="margin-top:8px" data-act="del">Müştərini sil</button>` : ''}`,
    foot: `<button class="btn primary" data-act="save">${ic('check', 'sm')}Yadda saxla</button>`,
    a: {
      addaddr: () => { $('#extras').insertAdjacentHTML('beforeend', addrBox()); $('#extras').lastElementChild.querySelector('input').focus(); },
      deladdr: (_, el) => el.closest('.xaddr').remove(),
      addph: phAdd,
      save: (_, el) => busy(el, async () => {
        if (phLost()) return;
        const body = { name: val('fname'), phone: phValue(), phone_names: phNames(), address: val('faddr'),
          address_url: (/https?:\/\/\S+/.exec(val('furl')) || [val('furl')])[0], /* paylaşılan mətn bütöv yapışdırılıbsa yalnız keçid qalır */ zone_id: val('fzone') || null, canister_count: val('fcan'), note: val('fnote'), repeat_days: val('frep') || null, repeat_qty: val('frepq') || null,
          addresses: [...document.querySelectorAll('.xaddr')].map(x => ({ address: x.querySelector('.xa').value.trim(), address_url: (/https?:\/\/\S+/.exec(x.querySelector('.xu').value) || [x.querySelector('.xu').value.trim()])[0] })).filter(a => a.address),
          opening_debt: c ? undefined : val('fdebt') };
        if (!body.name) return toast('Ad boş ola bilməz');
        if (c) body.base_updated_at = c.updated_at; // oflayn dəyişiklik köhnə nüsxə üzərindədirsə server toqquşmanı görür
        const r = await send(c ? 'PUT' : 'POST', c ? 'customers/' + c.id : 'customers', body, true);
        if (!r.queued) toast('Saxlanıldı'); back();
      }),
      del: async () => { if (await ask('Müştəri silinsin?', 'Bu əməliyyat geri qaytarılmır.', 'Sil', true)) { await send('DELETE', 'customers/' + c.id); history.go(-2); S.stack.pop(); } },
    },
  });
  $('#faddr').onchange = () => { if (c && val('faddr') !== (c.address || '')) $('#fzone').value = ''; }; // ünvan dəyişdi → zona yenidən ünvandan tapılır (əl ilə seçmək olar)
};
