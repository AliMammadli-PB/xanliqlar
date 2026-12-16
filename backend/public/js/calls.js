'use strict';
// ── daxili zəng: işçilər arası səsli və görüntülü (WebRTC) ──────────────────
// Səs/görüntü cihazlar arasında birbaşa gedir; server yalnız siqnalları ötürür (rtc/poll, rtc/signal).
// ponytail: yalnız STUN — iki tərəf də sərt mobil NAT arxasındadırsa bağlantı qurulmaya bilər; onda serverə TURN (coturn) əlavə olunmalıdır.
// ICE serverləri serverdən gəlir (rtc/ice): STUN + qurulubsa müvəqqəti parollu TURN. Alınmasa yalnız STUN.
let ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const loadIce = () => get('rtc/ice').then(r => { if (r.iceServers?.length) ICE = r.iceServers; }).catch(() => {});
const RTC = { call: null, pc: null, local: null, remote: null, pending: [], looping: false, d: Math.random().toString(36).slice(2, 10) }; // d — bu pəncərənin nişanı: eyni hesabın hər cihazı öz növbəsini alır
const shellSpeaker = n => { try { window.XanApp?.speaker?.(n); } catch { /* köhnə qabıq */ } }; // 1 dinamik, 0 qulaqlıq, -1 zəng bitdi
const sig = (type, data) => http('POST', 'rtc/signal', { to: RTC.call.peer, call: RTC.call.id, type, data, d: RTC.d }).catch(() => ({}));
async function rtcLoop() {
  if (RTC.looping) return;
  RTC.looping = true;
  while (S.token) {
    const ac = RTC.poll = new AbortController(), t = setTimeout(() => ac.abort(), 40000); // server ən çox 25 san saxlayır
    try { for (const e of (await http('GET', 'rtc/poll?d=' + RTC.d, undefined, false, null, ac.signal)).events) e.type === 'data' ? onData(e) : await rtcEvent(e).catch(err => console.warn('rtc', err)); }
    catch { if (!RTC.kick) await new Promise(r => setTimeout(r, 5000)); }
    finally { clearTimeout(t); RTC.kick = false; }
  }
  RTC.looping = false;
}
function ring(on, incoming) {
  clearInterval(RTC.ringT); RTC.ringT = null; navigator.vibrate?.(0);
  if (!on || (incoming && document.hidden && nativeBg())) return; // tətbiq görünmür → sistemin zəng melodiyası çalır (LinkService)
  const beep = () => { try {
    const ctx = RTC.ac || (RTC.ac = new AudioContext()), o = ctx.createOscillator(), g = ctx.createGain();
    ctx.resume(); o.frequency.value = incoming ? 880 : 440; g.gain.value = .15; o.connect(g).connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + (incoming ? .35 : .9));
  } catch { /* səs yoxdur */ } if (incoming) navigator.vibrate?.([300, 150, 300]); };
  beep(); RTC.ringT = setInterval(beep, incoming ? 1300 : 3000);
}
const mediaErr = e => { const sh = shell();
  if (sh && sh.code < 5) return 'Zəng üçün tətbiqi yeniləyin: Ayarlar → İndi yenilə';
  return e.name === 'NotAllowedError' ? 'Mikrofon/kamera icazəsi verilməyib — telefonun ayarlarından icazə verin' : 'Mikrofon və ya kamera açılmadı'; };
async function media(video) {
  RTC.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: video ? { facingMode: RTC.facing = 'user', width: { ideal: 640 } } : false });
  RTC.spk = video; shellSpeaker(video ? 1 : 0);
}
function mkPc() {
  const pc = RTC.pc = new RTCPeerConnection({ iceServers: ICE });
  RTC.local.getTracks().forEach(t => pc.addTrack(t, RTC.local));
  pc.ontrack = e => { RTC.remote = e.streams[0]; if ($('#rv')) $('#rv').srcObject = RTC.remote; };
  pc.onicecandidate = e => e.candidate && sig('ice', e.candidate);
  pc.onconnectionstatechange = () => {
    if (!RTC.call || RTC.pc !== pc) return;
    if (pc.connectionState === 'connected' && RTC.call.state !== 'active') { RTC.call.state = 'active'; RTC.call.t0 = Date.now(); callUI(); }
    if (pc.connectionState === 'failed') { sig('end'); callClose('Bağlantı qurulmadı — şəbəkə birbaşa əlaqəyə imkan vermir'); }
  };
}
const drainIce = async () => { for (const c of RTC.pending.splice(0)) await RTC.pc.addIceCandidate(c).catch(() => {}); };
async function callStart(peer, name, video) {
  if (RTC.call) return toast('Artıq zəngdəsiniz');
  RTC.call = { id: uuid(), peer, name, video, out: true, state: 'calling' };
  callUI();
  try { await media(video); } catch (e) { return callClose(mediaErr(e)); }
  callUI();
  const r = await sig('invite', { video });
  if (!RTC.call) return;
  if (r.online === false) return callClose(`${name} hazırda əlçatan deyil — ona buraxılmış zəng kimi görünəcək`);
  ring(true, false);
  RTC.noAns = setTimeout(() => { sig('end'); callClose('Cavab verilmədi'); }, 40000);
}
async function rtcEvent(e) {
  const c = RTC.call;
  if (e.type === 'invite') {
    if (c) return http('POST', 'rtc/signal', { to: e.from, call: e.call, type: 'busy' }).catch(() => {});
    RTC.call = { id: e.call, peer: e.from, name: e.name, video: !!e.data?.video, out: false, state: 'ringing' };
    ring(true, true); callUI(); sig('ringing');
    if (document.hidden && !nativeBg()) shellNotify('Zəng gəlir', e.name + (e.data?.video ? ' · görüntülü zəng' : ' · səsli zəng'), 'call');
    RTC.noAns = setTimeout(() => callClose('Buraxılmış zəng: ' + e.name), 45000);
    return;
  }
  if (!c || e.call !== c.id) return;
  if (e.type === 'ringing') { if ($('#cstate')) $('#cstate').textContent = 'Zəng çalır…'; }
  else if (e.type === 'accept') {
    clearTimeout(RTC.noAns); ring(false); c.state = 'connecting'; callUI(); mkPc();
    const offer = await RTC.pc.createOffer(); await RTC.pc.setLocalDescription(offer); sig('offer', offer);
  } else if (e.type === 'offer' && RTC.pc) {
    await RTC.pc.setRemoteDescription(e.data); await drainIce();
    const answer = await RTC.pc.createAnswer(); await RTC.pc.setLocalDescription(answer); sig('answer', answer);
  } else if (e.type === 'answer' && RTC.pc) { await RTC.pc.setRemoteDescription(e.data); await drainIce(); }
  else if (e.type === 'ice') { if (RTC.pc?.remoteDescription) await RTC.pc.addIceCandidate(e.data).catch(() => {}); else RTC.pending.push(e.data); }
  else if (e.type === 'decline') callClose(e.from === U().id ? 'Zəngə başqa cihazda cavab verildi' : 'Zəng rədd edildi');
  else if (e.type === 'busy') callClose(c.name + ' başqa zəngdədir');
  else if (e.type === 'end') callClose(c.state === 'ringing' ? 'Buraxılmış zəng: ' + c.name : 'Zəng bitdi');
}
function callClose(msg) {
  clearTimeout(RTC.noAns); clearInterval(RTC.tick); ring(false);
  RTC.local?.getTracks().forEach(t => t.stop()); RTC.pc?.close(); shellSpeaker(-1);
  Object.assign(RTC, { call: null, pc: null, local: null, remote: null, pending: [] });
  callUI();
  if (msg) toast(msg);
  if ((S.stack[S.stack.length - 1] || {}).name === 'talk') render();
}
const callActs = {
  accept: async () => {
    const c = RTC.call; clearTimeout(RTC.noAns); ring(false); c.state = 'connecting'; callUI();
    try { await media(c.video); } catch (e) { sig('decline'); return callClose(mediaErr(e)); }
    mkPc(); callUI(); sig('accept');
  },
  decline: () => { sig('decline'); callClose(); },
  hang: () => { sig('end'); callClose('Zəng bitdi'); },
  mute: () => { const t = RTC.local?.getAudioTracks()[0]; if (t) { t.enabled = !t.enabled; callUI(); } },
  cam: () => { const t = RTC.local?.getVideoTracks()[0]; if (t) { t.enabled = !t.enabled; callUI(); } },
  speaker: () => { RTC.spk = !RTC.spk; shellSpeaker(RTC.spk ? 1 : 0); callUI(); },
  flip: async () => { // ön/arxa kamera
    try {
      const ns = await navigator.mediaDevices.getUserMedia({ video: { facingMode: RTC.facing = RTC.facing === 'user' ? 'environment' : 'user', width: { ideal: 640 } } });
      const nt = ns.getVideoTracks()[0], old = RTC.local.getVideoTracks()[0];
      await RTC.pc?.getSenders().find(x => x.track?.kind === 'video')?.replaceTrack(nt);
      RTC.local.removeTrack(old); old.stop(); RTC.local.addTrack(nt); callUI();
    } catch { toast('Kamera dəyişdirilmədi'); }
  },
};
function callUI() {
  let el = $('#call'); const c = RTC.call;
  clearInterval(RTC.tick);
  if (!c) {
    if (!el) return;
    el.querySelectorAll('video').forEach(video => { video.srcObject = null; });
    el.classList.add('closing');
    applyTheme(); // sistem panelləri tətbiqin temasına qayıdır
    setTimeout(() => { if (el.classList.contains('closing')) el.remove(); }, 180);
    return;
  }
  if (!el) {
    el = document.createElement('div'); el.id = 'call'; document.body.append(el);
    try { window.XanApp?.theme?.(1); } catch { /* köhnə qabıq */ } // zəng ekranı tünddür — sistem panelləri də
    el.addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) Promise.resolve(callActs[b.dataset.c]()).catch(err => toast(err.message)); });
  }
  const label = { calling: 'Zəng edilir…', ringing: c.video ? 'Görüntülü zəng gəlir' : 'Səsli zəng gəlir', connecting: 'Qoşulur…', active: '00:00' }[c.state];
  const micOn = RTC.local?.getAudioTracks()[0]?.enabled !== false, camOn = RTC.local?.getVideoTracks()[0]?.enabled !== false;
  const btn = (act, icon, text, cls = '') => `<button data-c="${act}" class="${cls}" aria-label="${text}">${ic(icon)}<small>${text}</small></button>`;
  el.className = (c.video ? 'video ' : '') + c.state;
  el.innerHTML = `<video id="rv" autoplay playsinline></video><video id="lv" autoplay playsinline muted></video>
    <div class="cinfo"><div class="cav">${esc(initials(c.name))}</div><b>${esc(c.name)}</b><span id="cstate">${label}</span></div>
    <div class="cbtns">${c.state === 'ringing'
      ? btn('decline', 'hangup', 'Rədd et', 'red') + btn('accept', c.video ? 'video' : 'phone', 'Cavab ver', 'green')
      : btn('mute', 'mic', micOn ? 'Mikrofon' : 'Səssiz', micOn ? '' : 'off')
        + (window.XanApp?.speaker ? btn('speaker', 'speaker', 'Dinamik', RTC.spk ? 'on' : '') : '')
        + (c.video ? btn('cam', 'video', camOn ? 'Kamera' : 'Kamera bağlı', camOn ? '' : 'off') + btn('flip', 'rotate', 'Çevir') : '')
        + btn('hang', 'hangup', 'Bitir', 'red')}</div>`;
  $('#rv').srcObject = RTC.remote; $('#lv').srcObject = c.video ? RTC.local : null;
  if (c.state === 'active') RTC.tick = setInterval(() => { const n = Math.floor((Date.now() - c.t0) / 1000); if ($('#cstate')) $('#cstate').textContent = `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; }, 1000);
}
views.talk = async (_, current) => {
  loading('Daxili zəng');
  const r = await get('rtc/peers');
  if (!current()) return;
  const name = id => (r.peers.find(p => p.id === id) || r.history.find(h => h.peer_id === id) || {}).name || (r.history.find(h => h.peer_id === id) || {}).peer_name;
  const status = h => h.status === 'answered' ? `danışıq ${Math.floor(h.seconds / 60)}:${String(h.seconds % 60).padStart(2, '0')}` : h.status === 'declined' ? 'rədd edildi' : h.status === 'busy' ? 'məşğul idi' : h.outgoing ? 'cavab verilmədi' : 'buraxılmış';
  const cbtn = (act, icon, id, label) => `<button class="iconbtn cbtn" data-act="${act}" data-arg="${esc(id)}" aria-label="${label}">${ic(icon)}</button>`;
  page({
    title: 'Daxili zəng',
    body: `<div class="sec"><h2>İşçilər</h2><span>${r.peers.filter(p => p.online).length} nəfər əlçatandır</span></div>
      <div class="card list">${r.peers.map(p => lrow(esc(initials(p.name)), p.name, `${ROLE[p.role]} · ${p.online ? 'əlçatandır' : 'əlçatan deyil'}`,
        cbtn('audio', 'phone', p.id, 'Səsli zəng') + cbtn('video', 'video', p.id, 'Görüntülü zəng') + (p.phone ? `<a class="iconbtn cbtn" href="tel:${esc(p.phone)}" aria-label="Telefonla zəng">${ic('callout')}</a>` : ''),
        '', '', p.online ? 'on' : '')).join('') || empty('users', 'Başqa işçi yoxdur', 'Zəng etmək üçün "İşçilər" bölməsindən hesab əlavə edin.')}</div>
      <div class="sec"><h2>Son zənglər</h2></div>
      <div class="card list">${r.history.map(h => lrow(ic(h.video ? 'video' : 'phone', 'sm'), h.peer_name, `${h.outgoing ? 'Gedən' : 'Gələn'} · ${status(h)} · ${tlabel(h.created_at)}`, next,
        h.video ? 'video' : 'audio', h.peer_id, h.status === 'missed' && !h.outgoing ? 'bad' : '')).join('') || empty('phone', 'Hələ zəng olmayıb', 'Gələn, gedən və buraxılmış zənglər burada görünəcək.')}</div>
      <p class="hint">Zəng internet üzərindən gedir və pulsuzdur. Qarşı tərəfin tətbiqi bağlı olsa da zəng ona çatır (Android tətbiqi, hesaba giriş edilib). Telefonu sönülü və ya internetsizdirsə, zəng buraxılmış kimi görünür.</p>`,
    a: { audio: id => callStart(id, name(id), false), video: id => callStart(id, name(id), true) },
  });
};
