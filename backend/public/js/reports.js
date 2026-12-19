'use strict';
// ── icmal və hesabatlar ─────────────────────────────────────────────────────
// Sütun qrafiki. Toxunanda və ya barmağı sürüşdürəndə seçilmiş sütunun dəyəri yuxarıda görünür;
// şkala yuvarlaq rəqəmə qədər qalxır, nöqtəli xətt dövrün orta göstəricisidir.
const niceTop = v => { const p = 10 ** Math.floor(Math.log10(v)), n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };
const short = v => v >= 1000 ? num(Math.round(v / 100) / 10) + 'k' : num(v);
const chartPoints = series => series.map(s => ({ v: +s.sales, tip: dlabel(s.day), lb: series.length <= 7 ? DOW[pd(s.day).getDay()] : pd(s.day).getDate(), now: s.day === today() }));
function chart(series) {
  const pts = chartPoints(series), n = pts.length, sum = pts.reduce((s, p) => s + p.v, 0), max = Math.max(0, ...pts.map(p => p.v));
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
    ${max && n > 1 ? `<p class="chart-key">Orta: <span class="num">${m(Math.round(sum / n))}</span></p>` : `<p class="hint" style="margin:6px 2px 4px">${max ? '' : 'Bu dövrdə çatdırılmış sifariş yoxdur. İlk çatdırılmadan sonra sütunlar burada görünəcək.'}</p>`}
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
      ${hero('Bu gün yığılan', `${num(r.revenue)}<small>₼</small>`, { bar: ['Çatdırılan', +r.completed, +r.orders] })}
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
const RV = { period: 'week' };
views.reports = async (_, current) => {
  loading('Hesabatlar');
  const r = await get('reports?period=' + RV.period);
  if (!current()) return;
  const list = (rows, unit, icon) => { const top = Math.max(1, ...rows.map(x => +x.sales)); return rows.map(x => `<div class="lrow"><div class="mn"><b>${esc(x.name)}</b><small>${x.orders} ${unit}</small><div class="rank"><i style="width:${Math.round(x.sales / top * 100)}%"></i></div></div><span class="rt num">${m(x.sales)}</span></div>`).join('') || empty(icon, 'Məlumat yoxdur', 'Seçilmiş dövrdə satış qeydə alınmayıb.'); };
  page({
    title: 'Hesabatlar',
    body: `<div class="seg" style="margin-top:4px" aria-label="Dövr">${[['day', 'Gün'], ['week', 'Həftə'], ['month', 'Ay'], ['year', 'İl']].map(([k, l]) => `<button type="button" class="chip ${RV.period === k ? 'on' : ''}" data-act="period" data-arg="${k}" aria-pressed="${RV.period === k}">${l}</button>`).join('')}</div>
      ${hero('Satış', `${num(r.sales)}<small>₼</small>`, { stats: [['Sifariş', r.orders], ['Yığılan', m(r.collected), 'pos'], ['Xərc', m(r.expenses)]] })}
      <div class="statg" style="margin-top:8px"><div class="st"><div class="l">${ic('coin', 'sm')}Satış − xərc</div><div class="n num ${r.sales - r.expenses < 0 ? 'debt' : ''}">${m(r.sales - r.expenses)}</div></div>
        <div class="st"><div class="l">${ic('users', 'sm')}Alan müştəri · yeni</div><div class="n num">${r.buyers} · ${r.new_customers}</div></div></div>
      ${r.series.length > 1 ? `<div class="sec"><h2>Günlər üzrə</h2></div>${chart(r.series)}` : ''}
      <div class="sec"><h2>Satışı yazan üzrə</h2></div><div class="card list">${list(r.byStaff, 'sifariş', 'user')}</div>
      <div class="sec"><h2>Sürücü üzrə</h2></div><div class="card list">${list(r.byDriver, 'sifariş', 'truck')}</div>
      <div class="sec"><h2>Zona üzrə</h2></div><div class="card list">${list(r.byZone, 'sifariş', 'pin')}</div>
      <div class="sec"><h2>Məhsul üzrə</h2></div><div class="card list">${list(r.byProduct, 'ədəd', 'drop')}</div>
      <button class="btn ghost" style="margin-top:16px" data-act="csv">${ic('dl', 'sm')}Excel üçün ixrac (CSV)</button>`,
    a: {
      period: v => { RV.period = v; render(); },
      csv: async () => { const b = await http('GET', `reports?period=${RV.period}&format=csv`); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `xanliqlar-hesabat-${today()}.csv`; a.click(); },
    },
  });
  chartWire();
};
