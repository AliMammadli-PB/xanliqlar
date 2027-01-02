'use strict';
// ── zəng planı, bidon toplama, sayt məzmunu ─────────────────────────────────
// Məlumat saytın panelindəkinin özüdür (server site/* sorğularını sayta ötürür), yalnız onlayn dəyişir.
const FV = { view: 'plan', q: '', rows: [] };
const FU_VIEWS = [['plan', 'Bugünkü plan'], ['pickup', 'Bidon toplama'], ['risk', 'Bidon riski'], ['today', 'Günlük danışılan'], ['notes', 'Qeydlər'], ['inactive', 'Aktiv olmayan']];
const FU_ACT = {
  talked: ['phone', 'Danışıldı'], not_talked: ['phone', 'Danışılmadı'], note: ['note', 'Qeyd yaz'], untalk: ['back', 'Danışıldıdan çıxar'],
  pickup_done: ['check', 'Bidon götürüldü'], pickup_cancel: ['close', 'Toplamanı ləğv et'], pickup_request: ['rotate', 'Bidon toplamaya göndər'],
  removed: ['close', 'Siyahıdan çıxar'], restore: ['back', 'Geri qaytar'], mark_inactive: ['clock', 'Passiv et'], mark_active: ['check', 'Aktiv et'],
};
const fuStatus = f => [f.pickup && 'Toplamada', f.active ? f.risk && 'Bidon riski' : 'Passiv', { talked: 'danışılıb', removed: 'çıxarılıb', not_talked: 'danışılmayıb' }[f.status]].filter(Boolean).join(' · ') || 'Aktiv';
// Saytdakı düymələrin eyni şərtləri (son sözü onsuz da server deyir)
function fuActions(f, bidon) {
  const calls = f.status === 'talked' ? ['untalk', 'note'] : ['talked', 'not_talked', 'note'];
  return [...(f.pickup && bidon ? ['pickup_done', 'pickup_cancel'] : []),
    ...(!f.active && f.status === 'removed' ? ['restore', 'note'] : !f.active || f.risk ? calls : []),
    ...(bidon && !f.pickup && f.bidons > 0 ? ['pickup_request'] : []),
    ...(f.active ? ['mark_inactive'] : f.status === 'removed' ? [] : ['removed']), ...(f.reason === 'manual' ? ['mark_active'] : [])];
}
async function fuMenu(c, settings) {
  const f = c.followup, action = await choose(`${c.name} — ${fuStatus(f)}`, fuActions(f, settings.bidonFeatures).map(id => ({ id, name: FU_ACT[id][1], icon: FU_ACT[id][0] })));
  if (!action) return;
  const talked = action === 'talked', done = action === 'pickup_done';
  const body = await new Promise(res => {
    const d = sheet(`<h2>${FU_ACT[action][1]}</h2><p class="msg">${esc(c.name)} · bidon ${f.bidons}</p><form>
      ${talked ? field('phone', 'Danışığın nəticəsi', sel('furesult', RESULTS.filter(r => settings.bidonFeatures || r !== 'Bidonu qaytaracaq').map(r => ({ id: r, name: r })), '', 'Seçin'), chev) : ''}
      ${done ? field('drop', 'Götürülən bidon sayı', inp('fucount', Math.max(1, f.bidons), `type="number" inputmode="numeric" min="1" step="1"`)) : ''}
      ${field('note', talked ? 'Danışığın məzmunu' : action === 'note' ? 'Qeyd' : 'Qeyd (istəyə görə)', '<textarea id="funote" rows="3" maxlength="1000"></textarea>')}
      <div class="row2" style="margin-top:14px"><button type="button" class="btn ghost" data-r="0">Ləğv et</button><button class="btn primary">Saxla</button></div></form>`, res);
    d.addEventListener('click', e => { if (e.target.closest('[data-r]')) d.shut(); });
    d.querySelector('form').onsubmit = e => {
      e.preventDefault();
      const note = d.querySelector('#funote').value.trim(), result = d.querySelector('#furesult')?.value, count = parseInt(d.querySelector('#fucount')?.value, 10);
      if (talked && !result) return toast('Danışığın nəticəsini seçin');
      if ((talked || action === 'note') && !note) return toast('Qeydi yazın');
      if (done && !(count > 0)) return toast('Bidon sayını yazın');
      d.shut({ action, note, ...(talked && { result }), ...(done && { count }) });
    };
  });
  if (!body) return;
  await send('POST', 'site/followup/' + c.id, body);
  haptic(1); toast('Saxlanıldı'); render();
}
views.followups = async (_, current) => {
  if (!$('#fulist')) loading('Zəng planı');
  const url = page => `site/customers?view=${FV.view}&limit=50&page=${page}&q=${encodeURIComponent(FV.q)}`;
  // eyni siyahı yenilənəndə açılmış səhifələrin hamısı qalır
  const key = FV.view + '|' + FV.q, n = key === FV.key ? Math.max(1, Math.ceil(FV.rows.length / 50)) : 1;
  const all = await Promise.all(Array.from({ length: n }, (_, i) => get(url(i + 1)))), r = all[0];
  if (!current()) return;
  FV.key = key; FV.rows = all.flatMap(x => x.customers);
  const bidon = r.settings.bidonFeatures;
  const sub = c => { const f = c.followup; return [phs(c.phone) || 'telefon yoxdur', `bidon ${f.bidons}`, fuStatus(f), f.daysIdle == null ? '' : f.daysIdle + ' gün əməliyyatsız', f.pickup?.note || f.note].filter(Boolean).join(' · '); };
  const list = () => (FV.rows.map(c => lrow(esc(initials(c.name)), c.name, sub(c), `<button type="button" class="tag" data-act="menu" data-arg="${c.id}">Seç</button>`, 'cust', c.id)).join('') || empty('check', 'Siyahı boşdur')) + (FV.rows.length < r.total ? '<div style="padding-block:10px 4px"><button class="btn ghost sm" data-act="more">Daha çox göstər</button></div>' : '');
  const fill = () => { $('#fulist').innerHTML = list(); focusActions($('#fulist')); };
  page({
    title: 'Zəng planı',
    body: `<div class="daysum" style="margin-top:6px"><span>Bu gün əlaqə</span><div class="progress"><i style="width:${Math.min(100, r.todayContacts / Math.max(1, r.dailyLimit) * 100)}%"></i></div><b class="num">${r.todayContacts} / ${r.dailyLimit}</b></div>
      <div class="search">${ic('search', 'sm')}<input id="fuq" placeholder="Ad, telefon və ya ünvan…" value="${esc(FV.q)}"></div>
      <div class="chips">${FU_VIEWS.filter(([k]) => bidon || !['pickup', 'risk'].includes(k)).map(([k, l]) => `<span class="chip ${FV.view === k ? 'on' : ''}" data-act="view" data-arg="${k}">${l}${k === 'pickup' ? ` (${r.pickupCustomers})` : ''}</span>`).join('')}</div>
      <p class="hint num">${r.total} müştəri${FV.view === 'pickup' ? ` · ${r.pickupBidons} bidon` : ''}</p>
      <div class="card list" id="fulist">${list()}</div>`,
    a: {
      view: v => { FV.view = v; render(); }, cust: id => go('customer', +id), menu: id => fuMenu(FV.rows.find(c => c.id === +id), r.settings),
      more: (_, el) => busy(el, async () => { const n = await get(url(Math.floor(FV.rows.length / 50) + 1)); if (current()) { FV.rows = FV.rows.concat(n.customers); fill(); } }),
    },
  });
  $('#fuq').onchange = e => { FV.q = e.target.value.trim(); e.target.blur(); render(); };
};

// ── sayt məzmunu (elan, kampaniya, bidon xəbərdarlığı) ──────────────────────
const SITE_FORM = [
  ['announcement', 'Yuxarı elan', [['text', 'Mətn', 3], ['link', 'Link']]],
  ['campaign', 'Kampaniya bloku', [['eyebrow', 'Kiçik başlıq'], ['titleHtml', 'Başlıq', 2], ['body', 'Təsvir', 4], ['priceLabel', 'Qiymət etiketi'], ['price', 'Qiymət'], ['bullets', 'Siyahı (hər sətir bir bənd)', 4], ['cta', 'Düymə mətni'], ['note', 'Qeyd', 2]]],
  ['bidonWarning', 'WhatsApp bidon xəbərdarlığı', [['title', 'Başlıq'], ['text', 'Mətn', 4], ['fine', 'Cərimə mətni'], ['seconds', 'Müddət (2–15 saniyə)']]],
];
views.siteContent = async (_, current) => {
  loading('Sayt məzmunu');
  const s = await get('site/content', true);
  if (!current()) return;
  const id = (g, k) => `sc_${g}_${k}`, str = v => Array.isArray(v) ? v.join('\n') : v ?? '';
  page({
    title: 'Sayt məzmunu',
    body: SITE_FORM.map(([g, title, fields]) => `<h2 class="group">${title}</h2>
      <div class="card" style="padding:2px 14px;margin-bottom:10px"><label class="check"><input type="checkbox" id="${id(g, 'enabled')}" ${s[g].enabled ? 'checked' : ''}>Saytda göstər</label></div>
      ${fields.map(([k, l, rows]) => field('note', l, rows ? `<textarea id="${id(g, k)}" rows="${rows}">${esc(str(s[g][k]))}</textarea>` : inp(id(g, k), str(s[g][k])))).join('')}`).join(''),
    foot: `<button class="btn primary" data-act="save">${ic('check', 'sm')}Yadda saxla</button>`,
    a: {
      save: (_, el) => busy(el, async () => {
        const body = Object.fromEntries(SITE_FORM.map(([g, , fields]) => [g, { enabled: $('#' + id(g, 'enabled')).checked, ...Object.fromEntries(fields.map(([k]) => [k, k === 'bullets' ? val(id(g, k)).split('\n').map(x => x.trim()).filter(Boolean) : val(id(g, k))])) }]));
        await send('POST', 'site/content', body); toast('Saytda yeniləndi'); back();
      }),
    },
  });
};
