'use strict';
// ── icmal və hesabatlar ─────────────────────────────────────────────────────
// Sütun qrafiki: toxunanda və ya barmağı sürüşdürəndə seçilmiş günün dəyəri yuxarıda görünür
function chart(series) {
  const max = Math.max(0, ...series.map(s => +s.sales));
  if (!max) return '<div class="card"><div class="empty">Bu dövrdə satış qeydə alınmayıb.</div></div>';
  let on = series.findIndex(s => s.day === today()); if (on < 0) on = series.length - 1;
  return `<div class="chart${series.length > 12 ? ' dense' : ''}"><div class="chart-read"><b class="num" id="chart-v">${m(series[on].sales)}</b><span id="chart-d">${dlabel(series[on].day)}</span></div>
    <div class="chart-plot" style="--n:${series.length}">${series.map((s, i) => `<button type="button" class="chart-bar num${i === on ? ' on' : ''}" data-v="${esc(m(s.sales))}" data-d="${esc(dlabel(s.day))}" aria-label="${dlabel(s.day)} · ${m(s.sales)}" aria-pressed="${i === on}" style="--i:${Math.min(i, 9)}"><i style="--h:${Math.round(s.sales / max * 100)}%"></i><span>${pd(s.day).getDate()}</span></button>`).join('')}</div></div>`;
}
function chartWire() {
  const plot = $('.chart-plot');
  if (!plot) return;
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
  if (!$('#app .ledger')) loading('İcmal');
  const r = await get('dashboard', true);
  if (!current()) return;
  page({
    title: 'İcmal', sub: overviewDate(today()),
    body: `
      <dl class="ledger">
        <div class="lead"><dt>Bu gün yığılan</dt><dd class="num">${num(r.revenue)}<small>₼</small></dd></div>
        <div class="wrap"><dt>Çatdırılan sifariş</dt><dd class="num">${num(r.completed)} / ${num(r.orders)}</dd><div class="progress"><i style="width:${r.orders ? r.completed / r.orders * 100 : 0}%"></i></div></div>
        <div><dt>Ümumi borc</dt><dd class="num debt">${m(r.debt)}${P().debts ? next : ''}</dd>${P().debts ? '<button type="button" class="go" data-act="debts" aria-label="Borclara bax"></button>' : ''}</div>
      </dl>
      <div class="sec"><h2>Son 7 gün satış</h2><button type="button" class="tag" data-act="reports">Hesabatlar</button></div>
      ${chart(r.week)}
      <div class="sec"><h2>Sürücülər bu gün</h2>${P().gps ? '<button type="button" class="tag" data-act="gps">Canlı xəritə</button>' : ''}</div>
      <div class="card list">${r.drivers.map(d => `<div class="lrow"><span class="av pic">${art('transit')}</span><div class="mn"><b>${esc(d.name)}</b><small>${esc(zn(d.zone_id))}</small><div class="meter"><i style="width:${d.total ? d.done / d.total * 100 : 0}%"></i></div></div><span class="rt num">${d.done} / ${d.total}</span></div>`).join('') || '<div class="empty">Sürücü yoxdur</div>'}</div>`,
    a: { reports: () => go('reports'), gps: () => go('gps'), debts: () => go('debts') },
  });
  chartWire();
};
const RV = { period: 'week' };
views.reports = async (_, current) => {
  loading('Hesabatlar');
  const r = await get('reports?period=' + RV.period);
  if (!current()) return;
  const list = (rows, unit) => { const top = Math.max(1, ...rows.map(x => +x.sales)); return rows.map(x => `<div class="lrow"><div class="mn"><b>${esc(x.name)}</b><small>${x.orders} ${unit}</small><div class="rank"><i style="width:${Math.round(x.sales / top * 100)}%"></i></div></div><span class="rt num">${m(x.sales)}</span></div>`).join('') || '<div class="empty">Məlumat yoxdur</div>'; };
  page({
    title: 'Hesabatlar',
    body: `<div class="seg" style="margin-top:4px">${[['day', 'Gün'], ['week', 'Həftə'], ['month', 'Ay'], ['year', 'İl']].map(([k, l]) => `<button type="button" class="chip ${RV.period === k ? 'on' : ''}" data-act="period" data-arg="${k}" aria-pressed="${RV.period === k}">${l}</button>`).join('')}</div>
      <dl class="ledger">
        <div class="lead"><dt>Satış</dt><dd class="num">${num(r.sales)}<small>₼</small></dd></div>
        <div><dt>Sifariş</dt><dd class="num">${r.orders}</dd></div>
        <div><dt>Yığılan</dt><dd class="num pos">${m(r.collected)}</dd></div>
        <div><dt>Xərc</dt><dd class="num">${m(r.expenses)}</dd></div>
      </dl>
      ${r.series.length > 1 ? `<div class="sec"><h2>Günlər üzrə</h2></div>${chart(r.series)}` : ''}
      <div class="sec"><h2>Sürücü üzrə</h2></div><div class="card list">${list(r.byDriver, 'sifariş')}</div>
      <div class="sec"><h2>Zona üzrə</h2></div><div class="card list">${list(r.byZone, 'sifariş')}</div>
      <div class="sec"><h2>Məhsul üzrə</h2></div><div class="card list">${list(r.byProduct, 'ədəd')}</div>
      <button class="btn ghost" style="margin-top:16px" data-act="csv">${ic('dl', 'sm')}Excel üçün ixrac et (CSV)</button>`,
    a: {
      period: v => { RV.period = v; render(); },
      csv: async () => { const b = await http('GET', `reports?period=${RV.period}&format=csv`); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `xanliqlar-hesabat-${today()}.csv`; a.click(); },
    },
  });
  chartWire();
};
