'use strict';
// ── icmal və hesabatlar ─────────────────────────────────────────────────────
// Sütun qrafiki. Toxunanda və ya barmağı sürüşdürəndə seçilmiş sütunun dəyəri yuxarıda görünür;
// şkala yuvarlaq rəqəmə qədər qalxır, nöqtəli xətt dövrün orta göstəricisidir.
const niceTop = v => { const p = 10 ** Math.floor(Math.log10(v)), n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };
const short = v => v >= 1000 ? num(Math.round(v / 100) / 10) + 'k' : num(v);
const chartPoints = (series, byMonth) => series.map(s => byMonth ? { v: +s.sales, tip: `${FULLMON[pd(s.day).getMonth()]} ${s.day.slice(0, 4)}`, lb: MON[pd(s.day).getMonth()], now: s.day.slice(0, 7) === today().slice(0, 7) } : ({ v: +s.sales, tip: dlabel(s.day), lb: series.length <= 7 ? DOW[pd(s.day).getDay()] : pd(s.day).getDate(), now: s.day === today() }));
function chart(series, byMonth) {
  const pts = chartPoints(series, byMonth), n = pts.length, sum = pts.reduce((s, p) => s + p.v, 0), max = Math.max(0, ...pts.map(p => p.v));
  const top = max ? niceTop(max) : 0, dense = n > 14, step = Math.ceil(n / 6);
  let on = pts.findIndex(p => p.now); if (on < 0) on = n - 1;
  return `<figure class="chart${dense ? ' dense' : ''}${max ? '' : ' flat'}">
    <figcaption class="chart-read"><div><small id="chart-d">${esc(pts[on].tip)}</small><b class="num" id="chart-v">${max ? m(pts[on].v) : 'Satış yoxdur'}</b></div>
      <div class="r"><small>Dövr üzrə cəmi</small><b class="num">${m(sum)}</b></div></figcaption>
    <div class="chart-plot" style="--n:${n}">
      ${max ? `<span class="gl" style="--y:0px"><i class="num">${short(top)}</i></span><span class="gl" style="--y:60px"><i class="num">${short(top / 2)}</i></span>` : ''}<span class="gl base" style="--y:120px"></span>
      ${max && n > 1 ? `<span class="avg" style="--y:${(120 - sum / n / top * 120).toFixed(1)}px"></span>` : ''}
      ${pts.map((p, i) => `<button type="button" class="chart-bar num${i === on ? ' on' : ''}${!dense || i % step === 0 ? ' lb' : ''}" data-v="${esc(m(p.v))}" data-d="${esc(p.tip)}" aria-label="${esc(p.tip)} · ${m(p.v)}" aria-pressed="${i === on}" style="--i:${Math.min(i, 12)}"><i style="--h:${top ? Math.round(p.v / top * 100) : 0}%"></i><span>${p.lb}</span></button>`).join('')}
    </div>
    ${max && n > 1 ? `<p class="chart-key">Orta: <span class="num">${m(Math.round(sum / n))}</span></p>` : `<p class="hint" style="margin:6px 2px 4px">${max ? '' : 'Bu dövrdə çatdırılmış satış yoxdur. İlk çatdırılmadan sonra sütunlar burada görünəcək.'}</p>`}
  </figure>`;
}
function chartWire() {
  const plot = $('.chart-plot');
  if (!plot || plot.closest('.flat')) return;
  const pick = bar => {
    if (!bar || bar.classList.contains('on')) return;
    plot.querySelectorAll('.chart-bar').forEach(b => { b.classList.toggle('on', b === bar); b.setAttribute('aria-pressed', b === bar); });
    $('#chart-v').textContent = bar.dataset.v; $('#chart-d').textContent = bar.dataset.d; haptic();
  };
  const at = e => pick(document.elementFromPoint(e.clientX, plot.getBoundingClientRect().top + 30)?.closest('.chart-bar'));
  plot.onpointerdown = at; plot.onpointermove = e => { if (e.buttons || e.pointerType === 'touch') at(e); };
  plot.onfocusin = e => pick(e.target.closest('.chart-bar'));
}
views.dash = async (_, current) => {
  if (!$('#app .hero')) loading('İcmal');
  const r = await get('dashboard', true);
  if (!current()) return;
  page({
    title: 'İcmal', sub: overviewDate(today()),
    body: `
      ${hero('Bu günün gəliri', `${num(r.revenue)}<small>₼</small>`, { bar: ['Çatdırılan', +r.completed, +r.orders] })}
      <div class="statg" style="margin-top:8px">
        <${P().debts ? 'button type="button" data-act="debts"' : 'div'} class="st debt"><div class="l">${ic('alert', 'sm')}Ümumi borc${P().debts ? next : ''}</div><div class="n num">${m(r.debt)}</div></${P().debts ? 'button' : 'div'}>
        <${P().orders || P().deliver ? 'button type="button" data-act="orders"' : 'div'} class="st"><div class="l">${ic('box', 'sm')}Gözləyən sifariş${P().orders || P().deliver ? next : ''}</div><div class="n num">${num(r.orders - r.completed)}</div></${P().orders || P().deliver ? 'button' : 'div'}>
      </div>
      <div class="sec"><h2>Son 7 gün satış</h2><button type="button" class="tag" data-act="reports">Hesabatlar</button></div>
      ${chart(r.week)}
      <div class="sec"><h2>Sürücülər bu gün</h2>${P().gps ? '<button type="button" class="tag" data-act="gps">Canlı xəritə</button>' : ''}</div>
      <div class="card list">${r.drivers.map(d => `<div class="lrow"><span class="av${d.total && d.done === d.total ? ' on' : ''}">${esc(initials(d.name))}</span><div class="mn"><b>${esc(d.name)}</b><small>${esc(zns(d))}</small><div class="meter"><i style="width:${d.total ? d.done / d.total * 100 : 0}%"></i></div></div><span class="rt num">${d.done} / ${d.total}<small>çatdırılıb</small></span></div>`).join('')
        || empty('truck', 'Sürücü yoxdur', 'Sürücü hesabı əlavə edəndə günlük irəliləyişi burada görünəcək.', P().admin ? '<button class="btn tonal sm" data-act="staff">İşçi əlavə et</button>' : '')}</div>`,
    a: { reports: () => go('reports'), gps: () => go('gps'), debts: () => go('debts'), orders: () => setTab('orders'), staff: () => go('staff') },
  });
  chartWire();
};
// Hesabatın dövrü. Gün və həftə — seçilmiş tarix (həftə: o günlə bitən 7 gün), ay və il — təqvim üzrə, aralıq — istənilən tarix və saatdan istənilən tarix və saata.
const RV = { period: 'week', day: '', t1: '', t2: '', ym: '', y: '', a: '', b: '' };
const FULLMON = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'İyun', 'İyul', 'Avqust', 'Sentyabr', 'Oktyabr', 'Noyabr', 'Dekabr'];
const monthEnd = ym => { const [y, mo] = ym.split('-').map(Number); return ymd(new Date(y, mo, 0)); };
function reportSpan() {
  const now = today(), upto = d => d > now ? now : d; // cari ay və ildə gələcək günlər sayılmır
  if (RV.period === 'day') return { from: RV.day, to: RV.day, t1: RV.t1, t2: RV.t2, text: dfull(RV.day) + (RV.t1 || RV.t2 ? `, ${RV.t1 || '00:00'} – ${RV.t2 || '24:00'}` : '') };
  if (RV.period === 'week') { const from = addDays(RV.day, -6); return { from, to: RV.day, text: `${dfull(from)} – ${dfull(RV.day)}` }; }
  if (RV.period === 'month') return { from: RV.ym + '-01', to: upto(monthEnd(RV.ym)), text: `${FULLMON[RV.ym.slice(5) - 1]} ${RV.ym.slice(0, 4)}` };
  if (RV.period === 'year') return { from: RV.y + '-01-01', to: upto(RV.y + '-12-31'), text: RV.y + '-ci il' };
  const [from, h1] = RV.a.split('T'), [to, h2] = RV.b.split('T'), t1 = h1 === '00:00' ? '' : h1, t2 = h2 === '23:59' ? '' : h2; // tam günlər → saatsız
  return { from, to, t1, t2, text: `${dfull(from)}${t1 || t2 ? ' ' + h1 : ''} – ${dfull(to)}${t1 || t2 ? ' ' + h2 : ''}` };
}
const reportOk = p => /^20\d\d-/.test(p.from) && /^20\d\d-/.test(p.to) && `${p.from}T${p.t1 || '00:00'}` < `${p.to}T${p.t2 || '24:00'}`;
const reportQuery = p => `reports?from=${p.from}&to=${p.to}${p.t1 ? '&t1=' + p.t1 : ''}${p.t2 ? '&t2=' + p.t2 : ''}`;
function reportPick() {
  const now = today(), last = { day: RV.day >= now, week: RV.day >= now, month: RV.ym >= now.slice(0, 7), year: RV.y >= now.slice(0, 4) }[RV.period];
  const arrows = `<button type="button" class="iconbtn" data-act="step" data-arg="-1" aria-label="Əvvəlki">${ic('back', 'sm')}</button><button type="button" class="iconbtn" data-act="step" data-arg="1" aria-label="Növbəti" ${last ? 'disabled' : ''}>${ic('next', 'sm')}</button>`;
  const years = []; for (let y = +now.slice(0, 4); y >= 2026; y--) years.push({ id: y, name: y }); // sistemdə ilk satış 2026-cı ildədir
  const time = (id, label, v) => field('clock', label, inp(id, v, 'type="time"'));
  if (RV.period === 'day') return field('cal', 'Tarix', inp('rday', RV.day, `type="date" max="${now}"`), arrows) + `<div class="row2" style="margin-bottom:10px">${time('rt1', 'Saatdan', RV.t1)}${time('rt2', 'Saata qədər', RV.t2)}</div>`;
  if (RV.period === 'week') return field('cal', 'Bu günlə bitən 7 gün', inp('rday', RV.day, `type="date" max="${now}"`), arrows);
  if (RV.period === 'month') { const y = RV.ym.slice(0, 4); return field('cal', 'Ay', sel('rmon', FULLMON.map((name, i) => ({ id: String(i + 1).padStart(2, '0'), name })).filter(x => `${y}-${x.id}` <= now.slice(0, 7)), RV.ym.slice(5)), arrows) + field('cal', 'İl', sel('ryear', years, y), chev); }
  if (RV.period === 'year') return field('cal', 'İl', sel('ryear', years, RV.y), arrows);
  return field('cal', 'Başlanğıc: tarix və saat', inp('ra', RV.a, 'type="datetime-local"')) + field('cal', 'Son: tarix və saat', inp('rb', RV.b, 'type="datetime-local"'));
}
async function reportLoad(current) {
  const p = reportSpan(), n = RV.n = (RV.n || 0) + 1, out = $('#rout');
  if (!reportOk(p)) { out.innerHTML = '<p class="hint" role="status">Son vaxt başlanğıcdan sonra olmalıdır.</p>'; return; }
  out.setAttribute('aria-busy', 'true');
  const r = await get(reportQuery(p));
  if (n !== RV.n || !current() || !out.isConnected) return; // bu arada başqa dövr seçilib
  const list = (rows, unit, icon) => { const top = Math.max(1, ...rows.map(x => +x.sales)); return rows.map(x => `<div class="lrow"><div class="mn"><b>${esc(x.name)}</b><small>${x.orders} ${unit}</small><div class="rank"><i style="width:${Math.round(x.sales / top * 100)}%"></i></div></div><span class="rt num">${m(x.sales)}</span></div>`).join('') || empty(icon, 'Məlumat yoxdur', 'Seçilmiş dövrdə satış qeydə alınmayıb.'); };
  out.removeAttribute('aria-busy');
  out.innerHTML = `${hero(`Satış · ${p.text}`, `${num(r.sales)}<small>₼</small>`, { stats: [['Satış sayı', r.orders], ['Gəlir', m(r.collected), 'pos'], ['Xərc', m(r.expenses)]] })}
      ${p.t1 || p.t2 ? '<p class="hint">Saat seçiləndə satış çatdırıldığı, gəlir isə pulun alındığı vaxta görə sayılır.</p>' : ''}
      <div class="statg" style="margin-top:8px"><div class="st"><div class="l">${ic('coin', 'sm')}Satış − xərc</div><div class="n num ${r.sales - r.expenses < 0 ? 'debt' : ''}">${m(r.sales - r.expenses)}</div></div>
        <div class="st"><div class="l">${ic('users', 'sm')}Alan müştəri · yeni</div><div class="n num">${r.buyers} · ${r.new_customers}</div></div></div>
      ${r.series.length > 1 ? `<div class="sec"><h2>${r.by_month ? 'Aylar' : 'Günlər'} üzrə</h2></div>${chart(r.series, r.by_month)}` : ''}
      <div class="sec"><h2>Satışı yazan üzrə</h2></div><div class="card list">${list(r.byStaff, 'satış', 'user')}</div>
      <div class="sec"><h2>Sürücü üzrə</h2></div><div class="card list">${list(r.byDriver, 'satış', 'truck')}</div>
      <div class="sec"><h2>Zona üzrə</h2></div><div class="card list">${list(r.byZone, 'satış', 'pin')}</div>
      <div class="sec"><h2>Məhsul üzrə</h2></div><div class="card list">${list(r.byProduct, 'ədəd', 'drop')}</div>
      <button class="btn ghost" style="margin-top:16px" data-act="csv">${ic('dl', 'sm')}Excel üçün ixrac (CSV)</button>`;
  chartWire();
}
views.reports = async (_, current) => {
  const now = today();
  RV.day ||= now; RV.ym ||= now.slice(0, 7); RV.y ||= now.slice(0, 4); RV.a ||= now.slice(0, 8) + '01T00:00'; RV.b ||= now + 'T23:59';
  const old = $('#rout')?.innerHTML; // yeni dövr yüklənənə qədər əvvəlki rəqəmlər yerində qalır
  page({
    title: 'Hesabatlar',
    body: `<div class="seg" style="margin-top:4px" aria-label="Dövr">${[['day', 'Gün'], ['week', 'Həftə'], ['month', 'Ay'], ['year', 'İl'], ['range', 'Aralıq']].map(([k, l]) => `<button type="button" class="chip ${RV.period === k ? 'on' : ''}" data-act="period" data-arg="${k}" aria-pressed="${RV.period === k}">${l}</button>`).join('')}</div>
      ${reportPick()}<div id="rout" aria-live="polite">${old || `<div class="sk" role="status" aria-label="Yüklənir">${SK.dash}</div>`}</div>`,
    a: {
      period: v => { RV.period = v; render(); },
      step: v => {
        if (RV.period === 'month') { const [y, mo] = RV.ym.split('-').map(Number); RV.ym = ymd(new Date(y, mo - 1 + +v, 1)).slice(0, 7); }
        else if (RV.period === 'year') RV.y = String(+RV.y + +v);
        else RV.day = addDays(RV.day, RV.period === 'week' ? 7 * v : +v);
        if (RV.day > today()) RV.day = today();
        render();
      },
      csv: async () => { const p = reportSpan(), b = await http('GET', reportQuery(p) + '&format=csv'); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `xanliqlar-hesabat-${p.from}${p.to === p.from ? '' : '_' + p.to}.csv`; a.click(); },
    },
  });
  // tarix və saat xanaları: yalnız nəticə yenilənir, yazılan xana fokusunu itirmir
  const bind = (id, key) => { const el = $('#' + id); if (el) el.oninput = () => { if (!el.value && !/^t/.test(key)) return; RV[key] = el.value; clearTimeout(RV.w); RV.w = setTimeout(() => { if (current()) reportLoad(current).catch(e => toast(e.message)); }, 350); }; };
  bind('rday', 'day'); bind('rt1', 't1'); bind('rt2', 't2'); bind('ra', 'a'); bind('rb', 'b');
  if ($('#rmon')) $('#rmon').onchange = e => { RV.ym = RV.ym.slice(0, 5) + e.target.value; render(); };
  if ($('#ryear')) $('#ryear').onchange = e => { if (RV.period === 'year') RV.y = e.target.value; else { RV.ym = e.target.value + RV.ym.slice(4); if (RV.ym > today().slice(0, 7)) RV.ym = today().slice(0, 7); } render(); };
  await reportLoad(current);
};
