'use strict';
// ── sinxronizasiya ekranı ───────────────────────────────────────────────────
// Cihazda gözləyən və alınmayan əməliyyatlar. Alınmayan əməliyyat səssiz silinmir: istifadəçi yenidən cəhd edir,
// toqquşmada öz variantını yazdırır və ya ləğv edir.
const SYNC_TEXT = {
  online: ['Onlayn', 'Bütün dəyişikliklər serverə göndərilib.'], offline: ['Oflayn', 'İnternet yoxdur. Dəyişikliklər cihazda saxlanır və bağlantı qayıdanda özü göndəriləcək.'],
  syncing: ['Göndərilir', 'Gözləyən əməliyyatlar serverə göndərilir…'], pending: ['Gözləyir', 'Göndərilməmiş əməliyyat var.'],
  failed: ['Alınmadı', 'Bəzi əməliyyatları server qəbul etmədi — aşağıda qərar verin.'],
};
views.sync = () => {
  const st = syncState(), snap = kv.get('snap'), failed = S.outbox.filter(o => o.state === 'failed');
  page({
    title: 'Sinxronizasiya',
    body: `
      <div class="card syncst s-${st}"><span class="dot"></span><div><b>${SYNC_TEXT[st][0]}</b><p>${SYNC_TEXT[st][1]}</p></div></div>
      ${DB.failed ? `<div class="card syncst s-failed" style="margin-top:12px"><span class="dot"></span><div><b>Yaddaş xətası</b><p>Cihazın bazasına yazmaq alınmır. Göndərilməmiş əməliyyatlar ehtiyat jurnalda saxlanır; telefonda yer boşaldın.</p></div></div>` : ''}
      <dl class="ledger" style="margin-top:12px">
        <div><dt>Gözləyən əməliyyat</dt><dd class="num">${S.outbox.length - failed.length}</dd></div>
        <div><dt>Alınmayan əməliyyat</dt><dd class="num ${failed.length ? 'debt' : ''}">${failed.length}</dd></div>
        <div><dt>Cihazdakı nüsxə</dt><dd>${snap ? `${snap.customers.length} müştəri · ${snap.orders.length} sifariş` : 'hələ yoxdur'}</dd></div>
        <div><dt>Son yenilənmə</dt><dd>${snap ? esc(tlabel(snap.at)) : '—'}</dd></div>
      </dl>
      <button class="btn tonal" data-act="now" style="margin-top:12px">${ic('rotate', 'sm')}İndi sinxronlaşdır</button>
      ${S.outbox.length ? `<h2 class="group">Əməliyyatlar</h2><div class="card list">${S.outbox.map(o => `
        <div class="lrow oprow"><span class="av ${o.state === 'failed' ? 'bad' : 'warn'}">${ic(o.state === 'failed' ? 'alert' : 'rotate', 'sm')}</span>
          <div class="mn"><b>${esc(o.label || o.method + ' ' + o.path)}</b><small>${esc(tlabel(o.at))}${o.state === 'failed' ? ' · ' + esc(o.error || 'alınmadı') : o.tries ? ` · ${o.tries} cəhd` : ' · gözləyir'}</small>
          ${o.state === 'failed' ? `<div class="opacts">
            <button class="btn ghost sm" data-act="retry" data-arg="${o.id}">Yenidən cəhd</button>
            ${o.conflict && /^customers\//.test(o.path) ? `<button class="btn ghost sm" data-act="force" data-arg="${o.id}">Mənim variantımı yaz</button>` : ''}
            <button class="btn danger sm" data-act="drop" data-arg="${o.id}">Ləğv et</button></div>` : ''}</div></div>`).join('')}</div>` : ''}`,
    a: {
      now: (_, el) => busy(el, async () => {
        S.outbox.forEach(o => { if (o.state === 'failed' && !o.conflict) o.state = 'pending'; }); saveOutbox();
        await flush(); await syncDown(true);
        toast(netOff() ? 'İnternet yoxdur — sonra özü göndəriləcək' : S.outbox.length ? 'Hələ göndərilməyən əməliyyat var' : 'Hamısı sinxronlaşdırıldı'); render();
      }),
      retry: async id => { const o = S.outbox.find(x => x.id === id); o.state = 'pending'; saveOutbox(); await flush(); render(); },
      force: async id => { const o = S.outbox.find(x => x.id === id); o.body.force = true; o.state = 'pending'; saveOutbox(); await flush(); render(); },
      drop: async id => {
        if (!await ask('Əməliyyat ləğv edilsin?', 'Bu dəyişiklik serverə göndərilməyəcək.', 'Ləğv et', true)) return;
        S.outbox = S.outbox.filter(x => x.id !== id); saveOutbox(); paintSync();
        await syncDown(true); render(); // nüsxə serverdəki həqiqi vəziyyətə qayıdır
      },
    },
  });
};
