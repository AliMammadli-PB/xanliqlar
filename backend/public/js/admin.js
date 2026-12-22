'use strict';
// ── daha çox, idarəetmə ─────────────────────────────────────────────────────
views.more = () => {
  const p = P(), items = [];
  if (p.debts) items.push(['debts', 'alert', 'Borclar', 'Borclu müştərilər və məbləğlər']);
  if (p.calls) items.push(['calls', 'phone', 'Zəng mərkəzi', 'Passiv müştərilərə zəng']);
  if (p.orders) items.push(['requests', 'box', 'Saytdan sifarişlər', 'Onlayn formadan gələn sifarişlər']);
  if (p.calls || p.orders) items.push(['due', 'clock', 'Vaxtı çatanlar', 'Suyu bitmək üzrə olan müştərilər, WhatsApp']);
  if (p.customers) items.push(['cmap', 'pin', 'Müştərilər xəritədə', 'Kim harada, hansı ərazi boşdur']);
  if (p.deliver || p.admin) items.push(['dayend', 'wallet', 'Gün sonu', 'Çatdırma, pul, boş bidon — bir ekranda']);
  if (p.calls) items.push(['followups', 'rotate', 'Zəng planı və bidon toplama', 'Günlük plan, qeydlər, toplama siyahısı']);
  if (p.gps) items.push(['gps', 'map', 'Canlı xəritə', 'Maşınların yeri (Wialon)']);
  items.push(['talk', 'video', 'Daxili zəng', 'İşçilərlə səsli və görüntülü zəng']);
  items.push(['cash', 'wallet', 'Kassa', 'Cibdə olan pul, xərclər']);
  if (p.stock) items.push(['stock', 'box', 'Anbar', 'Mal qəbulu, qalıq, boş bidonlar']);
  if (p.reports) items.push(['reports', 'chart', 'Hesabatlar', 'Satış, sürücü və zona üzrə']);
  if (p.admin) items.push(['staff', 'shield', 'İşçilər', 'Sürücü, satıcı və anbardar hesabları'], ['zones', 'pin', 'Zonalar', 'Rayonlar və ərazilər'], ['products', 'drop', 'Məhsullar', 'Məhsul və qiymətlər'], ['siteContent', 'edit', 'Sayt məzmunu', 'Elan, kampaniya, bidon xəbərdarlığı'], ['dupes', 'users', 'Təkrar müştərilər', 'Eyni telefonlu kartları birləşdir'], ['audit', 'shield', 'Dəyişikliklər jurnalı', 'Kim nəyi silib, dəyişib']);
  items.push(['sync', 'rotate', 'Sinxronizasiya', SYNC_TEXT[syncState()][0] + (S.outbox.length ? ` · ${S.outbox.length} əməliyyat` : ' · oflayn nüsxə və növbə')]);
  items.push(['settings', 'gear', 'Ayarlar', 'Parametrlər və tətbiq yeniləməsi']);
  page({
    title: 'Daha çox',
    body: `<header class="prof"><span class="pav">${esc(initials(U().name))}</span><div class="pt"><h2>${esc(U().name)}</h2><small>${ROLE[U().role]} · ${esc(U().login)}${zoneIds(U()).length ? ' · ' + esc(zns(U())) : ''}</small></div></header>
      <div class="card list">${items.map(([id, icon, t, sub]) => lrow(ART[id] ? art(ART[id]) : ic(icon, 'sm'), t, sub, next, 'open', id, ART[id] ? 'pic' : 'pri')).join('')}</div>
      <button class="btn danger" style="margin-top:16px" data-act="logout">Çıxış</button>`,
    a: { open: id => go(id), logout: async () => { if (!await ask('Hesabdan çıxılsın?', S.outbox.length ? `${S.outbox.length} göndərilməmiş əməliyyat var — yenidən daxil olanda göndəriləcək.` : '', 'Çıxış', true)) return; await http('POST', 'logout').catch(() => {}); logoutLocal(); } },
  });
};

views.staff = async (_, current) => {
  loading('İşçilər');
  const rows = await get('staff');
  if (!current()) return;
  page({
    title: 'İşçilər',
    body: `<h2 class="group">Səsli mesaj</h2>
      ${field('users', 'Kimə', `<select id="sayto">${rows.filter(s => s.active && s.id !== U().id).map(s => `<option value="${s.id}">${esc(s.name)} · ${ROLE[s.role]}</option>`).join('')}</select>`)}
      ${field('chat', 'Telefonda səsli oxunacaq mətn', '<textarea id="saytext" rows="2" maxlength="500"></textarea>')}
      <button class="btn tonal" data-act="say">${ic('speaker', 'sm')}Göndər və oxut</button>
      <p class="hint">İşçinin telefonu (1.7.4 və yenisi) səsi sona qədər açıb mətni oxuyur.</p>
      <h2 class="group">İşçilər</h2>
      <div class="card list">${rows.map(s => lrow(ic(s.role === 'driver' ? 'truck' : s.role === 'seller' ? 'user' : s.role === 'warehouse' ? 'box' : 'shield', 'sm'), s.name, `${ROLE[s.role]} · ${s.login}${zoneIds(s).length ? ' · ' + zns(s) : ''}${s.work_hours ? ' · ' + s.work_hours : ''}`, s.active ? '' : '<span class="badge cancel">deaktiv</span>', staffRight(s) || s.id === U().id ? 'edit' : '', s.id)).join('')}</div>
      ${U().role === 'boss' ? '' : '<p class="hint">Super admin və boss hesablarını yalnız boss dəyişə və silə bilər.</p>'}`,
    fab: `<button class="topact" data-act="add">${ic('plus', 'sm')}Yeni</button>`,
    a: {
      say: (_, el) => busy(el, async () => {
        const text = $('#saytext').value.trim();
        if (!text) return toast('Mətni yazın');
        const r = await send('POST', 'say', { to: $('#sayto').value, text });
        $('#saytext').value = '';
        toast(r.online ? 'Göndərildi — telefonda oxunur' : 'Göndərildi, amma telefon indi onlayn deyil');
      }),
      add: () => go('staffForm', { role: 'seller', permissions: {}, active: true }), edit: id => go('staffForm', { ...rows.find(s => s.id === id) }) },
  });
};
views.staffForm = s => {
  s.zone_ids = s.zones ?? zoneIds(s); s.zones = s.zone_ids; // seçilmiş zonalar (bir neçə ola bilər)
  const keep = () => { if ($('#sname')) Object.assign(s, { name: val('sname'), login: val('slogin'), password: $('#spass').value, phone: val('sphone'), wialon_unit_id: val('swialon'), work_hours: val('sh1') && val('sh2') ? val('sh1') + '-' + val('sh2') : null }); document.querySelectorAll('[data-perm]').forEach(c => { s.permissions[c.dataset.perm] = c.checked; }); };
  const has = p => p in s.permissions ? s.permissions[p] : (ROLE_DEFAULTS[s.role] || []).includes(p);
  page({
    title: s.id ? 'İşçini redaktə et' : 'Yeni işçi',
    body: `<h2 class="group">Məlumat</h2>
      ${field('user', 'Ad, soyad', inp('sname', s.name))}
      ${field('at', 'Giriş (login)', inp('slogin', s.login, 'autocapitalize="none" autocomplete="off"'))}
      ${field('lock', s.id ? 'Yeni parol (dəyişmək üçün)' : 'Parol (ən azı 6 simvol)', inp('spass', s.password, 'type="text" autocomplete="off"'))}
      ${field('phone', 'Telefon', inp('sphone', s.phone, 'type="tel"'))}
      <h2 class="group">Rol</h2>
      ${s.role === 'boss' ? '<p class="hint">Boss — əsas hesab. Rolu dəyişmir.</p>' : s.id === U().id ? '' : `<div class="seg">${[['driver', 'Sürücü'], ['seller', 'Satıcı'], ['warehouse', 'Anbardar'], ...(U().role === 'boss' ? [['super', 'Super admin']] : [])].map(([k, l]) => `<button type="button" class="chip ${s.role === k ? 'on' : ''}" data-act="role" data-arg="${k}" aria-pressed="${s.role === k}">${l}</button>`).join('')}</div>`}
      <h2 class="group">Zonalar</h2>
      <div class="chips wrap" style="margin:0 0 4px">${zonesActive().map(z => `<span class="chip ${s.zones.includes(z.id) ? 'on' : ''}" data-act="szone" data-arg="${z.id}" role="button" aria-pressed="${s.zones.includes(z.id)}">${esc(z.name)}</span>`).join('')}</div>
      <p class="hint" style="margin-top:0">Bir neçə zona seçmək olar. Bu zonaların yeni sifarişləri avtomatik ona təyin olunur; sürücü yalnız ona təyin olunmuş sifarişlərin müştərilərini görür.</p>
      ${field('map', 'Wialon maşını', inp('swialon', s.wialon_unit_id, 'placeholder="Siyahıdan seçin və ya adını yazın" list="wunits" autocomplete="off"'))}<datalist id="wunits"></datalist>
      ${s.role === 'super' || s.role === 'boss' ? `<p class="hint">${ROLE[s.role]} bütün icazələrə malikdir.</p>` : `<h2 class="group">İcazələr</h2><div class="card" style="padding:2px 14px">${Object.entries(PERM_LABEL).map(([k, l]) => `<label class="check"><input type="checkbox" data-perm="${k}" ${has(k) ? 'checked' : ''}>${l}</label>`).join('')}</div>`}
      <h2 class="group">İş vaxtı</h2>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${field('clock', 'Başlayır', inp('sh1', (s.work_hours || '').slice(0, 5), 'type="time"'))}${field('clock', 'Bitir', inp('sh2', (s.work_hours || '').slice(6), 'type="time"'))}</div>
      <p class="hint" style="margin-top:4px">Bu vaxtdan kənarda telefonda bildirişlər səssiz gəlir. Boş qalsa, həmişə səslidir.</p>
      <div class="card" style="padding:2px 14px;margin-top:10px"><label class="check"><input type="checkbox" id="sactive" ${s.active ? 'checked' : ''}>Hesab aktivdir</label></div>
      ${s.id && s.id !== U().id && staffRight(s) ? `<button class="btn danger" style="margin-top:10px" data-act="del">İşçini sil</button>` : ''}`,
    foot: `<button class="btn primary" data-act="save">${ic('check', 'sm')}${s.id ? 'Yadda saxla' : 'İşçini yarat'}</button>`,
    a: {
      role: v => { keep(); s.role = v; s.permissions = {}; render(); },
      del: async () => {
        if (!await ask(`${s.name} silinsin?`, 'Hesab siyahıdan çıxır və daha daxil ola bilmir. Onun sifariş və ödəniş tarixçəsi qalır, gözləyən sifarişləri sürücüsüz olur.', 'Sil', true)) return;
        await send('DELETE', 'staff/' + s.id); S.boot = await get('bootstrap', true); toast('İşçi silindi'); back();
      },
      szone: v => { keep(); const i = s.zones.indexOf(+v); i < 0 ? s.zones.push(+v) : s.zones.splice(i, 1); render(); },
      save: (_, el) => busy(el, async () => {
        keep();
        const body = { ...s, active: $('#sactive').checked, zone_id: s.zones[0] || null, zone_ids: s.zones, permissions: s.role === 'super' || s.role === 'boss' ? {} : s.permissions };
        if (!body.name || !body.login) return toast('Ad və login boş ola bilməz');
        if (!s.id && (body.password || '').length < 6) return toast('Parol ən azı 6 simvol olmalıdır');
        await send(s.id ? 'PUT' : 'POST', s.id ? 'staff/' + s.id : 'staff', body);
        S.boot = await get('bootstrap', true); toast('Saxlanıldı'); back();
      }),
    },
  });
  if (P().gps) get('gps', true).then(r => { const d = $('#wunits'); if (d) d.innerHTML = (r.units || []).map(u => `<option value="${esc(u.name)}">${esc(u.staff_name ? u.staff_name + ' · ' : '')}${esc(u.name)}</option>`).join(''); }).catch(() => {}); // Wialon maşınları
};

views.zones = () => {
  page({
    title: 'Zonalar',
    body: `<div class="card list">${S.boot.zones.map(z => lrow(ic('pin', 'sm'), z.name, z.active ? 'Aktiv' : 'Deaktiv', `<button type="button" class="tag" data-act="toggle" data-arg="${z.id}">${z.active ? 'Söndür' : 'Aktiv et'}</button>`, 'rename', z.id, z.active ? 'pri' : '')).join('') || empty('pin', 'Zona yoxdur', 'Zonalar müştəriləri və sürücüləri ərazi üzrə bölür.', `<button class="btn tonal sm" data-act="add">${ic('plus', 'sm')}Zona əlavə et</button>`)}</div>`,
    fab: `<button class="topact" data-act="add" >${ic('plus', 'sm')}Yeni</button>`,
    a: {
      add: async () => { const name = await askText('Yeni zona'); if (name) { await send('POST', 'zones', { name }); await reboot(); } },
      rename: async id => { const z = S.boot.zones.find(z => z.id === +id), name = await askText('Zonanın adı', z.name); if (name && name !== z.name) { await send('PUT', 'zones/' + id, { name, active: z.active }); await reboot(); } },
      toggle: async (id, el) => { el.dataset.act = ''; const z = S.boot.zones.find(z => z.id === +id); await send('PUT', 'zones/' + id, { name: z.name, active: !z.active }); await reboot(); },
    },
  });
};
async function reboot() { S.boot = await get('bootstrap', true); render(); }

views.products = () => {
  page({
    title: 'Məhsullar',
    body: `<div class="card list">${S.boot.products.map(p => lrow(art('bottle'), p.name, p.active ? (p.is_canister ? 'Bidonlu məhsul' : 'Aktiv') : 'Deaktiv', `<span class="rt num">${m(p.price)}</span>`, 'edit', p.id, 'pic')).join('') || empty('drop', 'Məhsul yoxdur', 'Sifariş yaratmaq üçün ən azı bir məhsul lazımdır.', `<button class="btn tonal sm" data-act="add">${ic('plus', 'sm')}Məhsul əlavə et</button>`)}</div>`,
    fab: `<button class="topact" data-act="add" >${ic('plus', 'sm')}Yeni</button>`,
    a: { add: () => go('productForm', { is_canister: true, active: true }), edit: id => go('productForm', { ...S.boot.products.find(p => p.id === +id) }) },
  });
};
views.productForm = p => {
  page({
    title: p.id ? 'Məhsulu redaktə et' : 'Yeni məhsul',
    body: `${field('drop', 'Ad', inp('pname', p.name))}${field('coin', 'Qiymət (₼)', inp('pprice', p.price ?? '', 'type="number" inputmode="decimal" min="0" step="0.01"'))}
      <div class="card" style="padding:2px 14px"><label class="check"><input type="checkbox" id="pcan" ${p.is_canister ? 'checked' : ''}>Bidonlu məhsul (müştərinin bidon sayına təsir edir)</label>
      <label class="check"><input type="checkbox" id="pact" ${p.active ? 'checked' : ''}>Aktivdir</label></div>`,
    foot: `<button class="btn primary" data-act="save">${ic('check', 'sm')}Yadda saxla</button>`,
    a: { save: (_, el) => busy(el, async () => { await send(p.id ? 'PUT' : 'POST', p.id ? 'products/' + p.id : 'products', { name: val('pname'), price: val('pprice'), is_canister: $('#pcan').checked, active: $('#pact').checked }); S.boot = await get('bootstrap', true); toast('Saxlanıldı'); back(); }) },
  });
};

// ── ayarlar + tətbiq yeniləməsi ─────────────────────────────────────────────
const shell = () => window.XanApp ? { code: XanApp.versionCode(), name: XanApp.versionName() } : null;
views.settings = async (_, current) => {
  loading('Ayarlar');
  const rel = await get('app/version', true).catch(() => S.boot.release || {}), sh = shell(), st = S.boot.settings;
  if (!current()) return;
  const newer = rel.versionCode && sh && rel.versionCode > sh.code;
  page({
    title: 'Ayarlar',
    body: `      ${P().admin ? `<h2 class="group">Parametrlər</h2>
      ${field('drop', 'Bidon dəyəri (₼)', inp('s_canister_price', st.canister_price, 'type="number" inputmode="decimal" min="0"'))}
      ${field('phone', 'Günlük zəng limiti', inp('s_daily_call_limit', st.daily_call_limit, 'type="number" inputmode="numeric" min="0"'))}
      ${field('clock', 'Passiv müştəri müddəti (gün)', inp('s_inactive_days', st.inactive_days, 'type="number" inputmode="numeric" min="1"'))}
      <button class="btn ghost" data-act="saveSettings">Parametrləri saxla</button>
      <p class="hint">Məhsul qiymətləri: Daha çox → Məhsullar. Zonalar: Daha çox → Zonalar.</p>` : ''}
      <h2 class="group">Tətbiq yeniləməsi</h2>
      ${newer ? `<div class="card" style="margin-bottom:8px"><div class="lrow" style="padding-top:0"><span class="av pri">${ic('dl', 'sm')}</span><div class="mn"><b>Yeni versiya hazırdır</b><small class="num">v${esc(sh.name)} → v${esc(rel.version)} · xanliqlar.az</small></div></div>
          ${rel.notes ? `<p class="hint" style="white-space:pre-line;margin-top:0">${esc(rel.notes)}</p>` : ''}
          <a class="btn primary" href="${esc(rel.apkUrl)}">${ic('dl', 'sm')}İndi yenilə</a></div>` : ''}
      ${field('info', 'Cari versiya', `<b class="num">${sh ? esc(sh.name) : 'Veb'}</b>`, `<button type="button" class="tag" data-act="check">${newer ? 'Yeniləmə var' : 'Yoxla'}</button>`)}
      ${!sh && rel.apkUrl ? `<a class="btn ghost" href="${esc(rel.apkUrl)}">${ic('dl', 'sm')}Android tətbiqi · v${esc(rel.version)}</a>` : ''}
      ${P().admin ? `<h2 class="group">Ehtiyat nüsxə</h2>
        <div class="card"><p class="hint" style="margin-top:0">Bütün baza (müştərilər, sifarişlər, ödənişlər, kassa, anbar) və saytın panel məlumatı bir faylda. Telefona və ya kompüterə yüklənir, ayda bir dəfə saxlayın. Faylda müştərilərin telefonları var — başqasına verməyin.</p>
          <button class="btn ghost" data-act="backup">${ic('dl', 'sm')}Ehtiyat nüsxəni yüklə</button></div>` : ''}
      ${P().admin ? `<h2 class="group">Yeni versiya dərc et</h2>
        <div class="card"><p class="hint" style="margin-top:0">Hazırkı: ${rel.version ? `v${esc(rel.version)} (kod ${rel.versionCode})` : 'yoxdur'}</p>
          <input type="file" id="rfile" accept=".apk" style="font-size:.86rem;margin-bottom:12px;max-width:100%">
          <div class="row2" style="margin-bottom:8px">${field('info', 'Versiya', inp('rver', '', 'placeholder="1.0.1"'))}${field('info', 'Kod', inp('rcode', '', 'type="number" placeholder="2"'))}</div>
          ${field('note', 'Yeniliklər', inp('rnotes', '', 'placeholder="Qısa təsvir"'))}
          <button class="btn ghost" data-act="publish">${ic('dl', 'sm')}Dərc et</button></div>` : ''}
      ${EMBED ? '' : '<button class="btn danger" style="margin-top:14px" data-act="logout">Çıxış</button>'}`,
    a: {
      check: () => { render(); toast('Yoxlanıldı'); },
      backup: (_, el) => busy(el, async () => { const r = await send('POST', 'backup'); Object.assign(document.createElement('a'), { href: r.url, download: '' }).click(); toast('Yüklənir… (fayl hazırlanır, bir neçə saniyə)'); }),
      saveSettings: async () => { await send('PUT', 'settings', Object.fromEntries(['canister_price', 'daily_call_limit', 'inactive_days'].map(k => [k, val('s_' + k)]))); S.boot = await get('bootstrap', true); toast('Saxlanıldı'); },
      publish: (_, el) => busy(el, async () => {
        const f = $('#rfile').files[0];
        if (!f) return toast('APK faylı seçin');
        await http('PUT', `app/release?version=${encodeURIComponent(val('rver'))}&code=${encodeURIComponent(val('rcode'))}&notes=${encodeURIComponent(val('rnotes'))}`, f, true);
        toast('Yeni versiya dərc edildi'); render();
      }),
      logout: async () => { await http('POST', 'logout').catch(() => {}); logoutLocal(); },
    },
  });
};
