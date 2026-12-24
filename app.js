'use strict';
const $ = s => document.querySelector(s);
const view = $('#view');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => Math.round(v || 0).toLocaleString('en-US');
const hrs = v => (Math.round((v || 0) * 100) / 100).toString();
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const title = k => MONTHS[+k.slice(5) - 1] + ' ' + k.slice(0, 4);
const ROLES = { reception: 'استقبال', field: 'ميداني', tea: 'شاي وكافتيريا', admin: 'إداري', temp: 'خارجي مؤقت' };
const LEAVES = ['إجازة مرضية', 'إذن مدفوع', 'إذن غير مدفوع', 'إضافة ساعات', 'خصم ساعات'];
const store = { get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
let device = store.get('alons_device'), adminToken = '', stream = null, idle = 0, busy = false, clockTimer = 0, screen = 0;

function toast(m) { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(t._h); t._h = setTimeout(() => t.style.display = 'none', 4500); }

async function api(action, data = {}) {
  busy = true; document.body.classList.add('busy');
  try {
    let res;
    try {
      const r = await fetch(window.ALONS_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, device, adminToken, ...data }) });
      res = await r.json();
    } catch { throw new Error('تعذر الاتصال. تأكد من الإنترنت ثم أعد المحاولة. لم يُسجَّل شيء مؤكد.'); }
    if (!res.ok) { const e = new Error(res.error); e.code = res.code; throw e; }
    return res.data;
  } finally { busy = false; document.body.classList.remove('busy'); }
}
function handle(e) {
  if (e.code === 'DEVICE') { device = ''; return activate(); }
  if (e.code === 'ADMIN') { adminToken = ''; home(); }
  toast(e.message);
}
const run = fn => async (...a) => { if (busy) return; try { await fn(...a); } catch (e) { handle(e); } };

function show(html, seconds = 60) {
  stopCamera(); clearInterval(clockTimer); clearTimeout(idle); screen++;
  view.innerHTML = html; window.scrollTo(0, 0);
  if (seconds) { const arm = () => { clearTimeout(idle); idle = setTimeout(home, seconds * 1000); }; view.onpointerdown = view.oninput = arm; arm(); }
  else view.onpointerdown = view.oninput = null;
}
function on(sel, fn) { view.querySelectorAll(sel).forEach(el => el.onclick = run(() => fn(el))); }
const back = t => `<div class="top"><h1>${t}</h1><button class="btn ghost" data-home>رجوع</button></div>`;
const wireBack = () => on('[data-home]', home);

function home() {
  adminToken = ''; $('#print').innerHTML = '';
  if (!device) return activate();
  show(`<img class="logo" src="logo.png" alt="الأنس"><div><div class="clock" id="clk"></div><div class="center muted" id="day"></div></div>
  <div class="big"><button class="tile main" id="in">تسجيل الحضور والانصراف<small>بوجهك أو ببطاقتك</small></button>
  <button class="tile" id="st">كشفي الخاص<small>ساعاتي وأيامي</small></button></div>
  <div class="links"><button class="link" id="ex">موظف إضافي / خارجي</button><button class="link" id="ad">الإدارة</button></div>`, 0);
  const tick = () => { const d = new Date(); $('#clk').textContent = d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Aden', hour12: false }); $('#day').textContent = d.toLocaleDateString('ar-u-nu-latn', { timeZone: 'Asia/Aden', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); };
  tick(); clockTimer = setInterval(tick, 1000);
  on('#in', () => faceScan(info => actions({ ticket: info.ticket }, info), () => scanner('امسح بطاقتك', punchScreen)));
  on('#st', () => faceScan(info => statement({ ticket: info.ticket }), () => scanner('امسح بطاقتك لعرض كشفك', token => statement({ token }))));
  on('#ex', temps);
  on('#ad', adminLogin);
}

function activate() {
  show(`<img class="logo" src="logo.png" alt="الأنس"><form class="card stack narrow" id="f"><h2>تفعيل هذا الجهاز</h2>
  <p class="muted">مرة واحدة فقط، برمز الإدارة.</p><input id="p" type="password" inputmode="numeric" autocomplete="off" required><button class="btn">تفعيل</button></form>`, 0);
  $('#f').onsubmit = e => { e.preventDefault(); run(async () => { device = (await api('activate', { pin: $('#p').value })).device; store.set('alons_device', device); home(); })(); };
}

/* ---------- الكاميرا ---------- */
function stopCamera() { if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; } }
async function openCamera(video) {
  const mine = screen;
  const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } } });
  if (mine !== screen) { s.getTracks().forEach(t => t.stop()); return false; }
  stream = s; video.srcObject = s; await video.play(); return true;
}
function snapshot() {
  const v = $('video');
  if (!v || !v.videoWidth) return '';
  const c = document.createElement('canvas'); c.width = 320; c.height = Math.round(320 * v.videoHeight / v.videoWidth);
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', .6);
}
async function scanner(text, then) {
  show(`${back(text)}<div class="cam"><video playsinline muted></video></div><p class="center muted">ضع رمز البطاقة داخل الإطار</p>`);
  wireBack();
  const video = $('video'), mine = screen;
  try { if (!await openCamera(video)) return; } catch { return toast('لم تُفتح الكاميرا. اسمح للمتصفح باستخدامها.'); }
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true });
  const loop = () => {
    if (mine !== screen) return;
    if (video.videoWidth) {
      const w = 640, h = Math.round(w * video.videoHeight / video.videoWidth);
      canvas.width = w; canvas.height = h; g.drawImage(video, 0, 0, w, h);
      const code = jsQR(g.getImageData(0, 0, w, h).data, w, h);
      if (code && code.data.startsWith('ALONS-')) { run(then)(code.data); setTimeout(() => { if (mine === screen) loop(); }, 3000); return; }
    }
    setTimeout(loop, 160);
  };
  loop();
}

/* ---------- التعرف على الوجه ---------- */
let faceReady = null;
function loadFace() {
  return faceReady || (faceReady = new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = 'face-api.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s);
  }).then(() => Promise.all([faceapi.nets.tinyFaceDetector, faceapi.nets.faceLandmark68Net, faceapi.nets.faceRecognitionNet].map(n => n.loadFromUri('./'))))
    .catch(e => { faceReady = null; throw e; }));
}
/* وجه واحد واضح في الإطار، مع اتجاه الرأس: سالب = يمين الشخص */
async function readFace(video) {
  const all = await faceapi.detectAllFaces(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: .6 })).withFaceLandmarks().withFaceDescriptors();
  if (all.length !== 1 || all[0].detection.box.width < video.videoWidth * .2) return null;
  const p = all[0].landmarks.positions, mid = ids => ids.reduce((a, i) => a + p[i].x, 0) / ids.length;
  const l = mid([36, 37, 38, 39, 40, 41]), r = mid([42, 43, 44, 45, 46, 47]);
  return { yaw: (p[30].x - l) / (r - l) - .5, d: Array.from(all[0].descriptor) };
}
const sameFace = (a, b) => Math.hypot(...a.map((v, i) => v - b[i])) < .55;

/* تحدي الحيوية: انظر للأمام، ثم التفت في اتجاهين بترتيب عشوائي، ثم للأمام */
async function liveFace(video, say, mine) {
  const first = Math.random() < .5 ? 'r' : 'l';
  const steps = ['c', first, first === 'r' ? 'l' : 'r', 'c'];
  const words = { c: 'انظر إلى الكاميرا', r: 'التفت إلى يمينك قليلاً', l: 'التفت إلى يسارك قليلاً' };
  let i = 0, start = null, base = 0, lost = Date.now(), began = Date.now();
  while (mine === screen) {
    say(words[steps[i]]);
    const f = video.videoWidth ? await readFace(video) : null;
    if (mine !== screen) return null;
    if (f) {
      lost = Date.now();
      if (start && !sameFace(start, f.d) && Math.abs(f.yaw) < .14) { i = 0; start = null; continue; }
      const s = steps[i], ok = s === 'c' ? Math.abs(f.yaw) < .14 : s === 'r' ? f.yaw - base < -.18 : f.yaw - base > .18;
      if (ok) {
        if (i === 0) { start = f.d; base = f.yaw; }
        if (++i === steps.length) return f.d;
      }
    } else if (Date.now() - lost > 1500) { i = 0; start = null; }
    if (Date.now() - began > 30000) return null;
    await new Promise(z => setTimeout(z, 90));
  }
  return null;
}
async function faceScan(then, useCard) {
  show(`${back('انظر إلى الكاميرا')}<div class="cam"><video playsinline muted></video></div><h2 class="center" id="say">جارٍ التجهيز…</h2>
  <div class="row" style="justify-content:center"><button class="btn ghost" id="card">استخدم البطاقة</button></div>`);
  wireBack();
  const mine = screen, video = $('video'), say = t => { const el = $('#say'); if (el && mine === screen) el.textContent = t; };
  $('#card').onclick = () => useCard();
  try {
    if (!await openCamera(video)) return;
    await loadFace();
    const d = await liveFace(video, say, mine);
    if (mine !== screen) return;
    if (!d) return say('لم يكتمل التحقق. ارجع وحاول مرة أخرى أو استخدم البطاقة.');
    say('جارٍ التعرف…');
    const info = await api('face', { descriptor: d });
    if (mine === screen) await then(info);
  } catch (e) {
    if (mine !== screen) return;
    if (e.code === 'DEVICE') return handle(e);
    say(e.message && /[\u0600-\u06FF]/.test(e.message) ? e.message : 'تعذر تشغيل التعرف على الوجه. استخدم البطاقة.');
  }
}
async function enrollFace(d, emp) {
  show(`${back('بصمة وجه ' + esc(emp.name))}<div class="cam"><video playsinline muted></video></div><h2 class="center" id="say">جارٍ التجهيز…</h2>
  <div class="row" style="justify-content:center"><button class="btn" id="take" disabled>التقاط (0 من 5)</button></div>`, 600);
  on('[data-home]', () => admin('emps', d.period));
  const video = $('video'), mine = screen, samples = [];
  const hints = ['وجهك للأمام', 'التفت قليلاً إلى اليمين', 'التفت قليلاً إلى اليسار', 'بالنظارة أو بدونها', 'بالطاقية أو بدونها'];
  if (!await openCamera(video)) return;
  await loadFace();
  if (mine !== screen) return;
  const btn = $('#take'); btn.disabled = false; $('#say').textContent = hints[0];
  btn.onclick = run(async () => {
    btn.disabled = true;
    const f = await readFace(video);
    btn.disabled = false;
    if (!f) return toast('لم يظهر وجه واحد بوضوح. اقترب من الكاميرا.');
    if (samples.length && !sameFace(samples[0], f.d)) return toast('اللقطة لا تطابق الأولى. أعدها.');
    samples.push(f.d);
    btn.textContent = `التقاط (${samples.length} من 5)`;
    if (samples.length < 5) { $('#say').textContent = hints[samples.length]; return; }
    await api('enrollFace', { id: emp.id, samples }); toast('حُفظت بصمة الوجه'); await admin('emps', d.period);
  });
}

/* ---------- التحضير ---------- */
async function punchScreen(token) {
  const info = await api('scan', { token });
  actions({ token }, info);
}
function actions(who, info, fixedRole) {
  const rec = info.role === 'reception';
  let buttons = '';
  if (info.state === 'out') {
    buttons = `<button class="btn" data-k="in">تسجيل حضور${fixedRole ? ' · ' + ROLES[fixedRole] : ''}</button>`;
    if (info.role !== 'temp') buttons += `<button class="btn ghost" id="cover">أحضّر بدلاً عن زميل</button>
      <button class="btn ghost" data-extra="reception">استقبال إضافي (موسم)</button>${info.role === 'field' ? '<button class="btn ghost" data-extra="field">ميداني إضافي (موسم)</button>' : ''}`;
  } else if (info.state === 'in') {
    buttons = `<button class="btn ghost" data-k="break">خروج مؤقت</button><button class="btn" data-k="out">انصراف نهائي</button>`;
  } else {
    buttons = `<button class="btn gold" data-k="back">عدت من الخروج المؤقت</button><button class="btn ghost" data-k="out">لن أعود · انصراف نهائي</button>`;
  }
  const state = info.state === 'in' ? `حاضر منذ ${info.since}` : info.state === 'break' ? 'في خروج مؤقت' : 'لم تسجل حضورك';
  const busyNote = info.receptionBusy && info.state === 'out' && rec ? `<p class="center bad">الاستقبال مسجل الآن لـ ${esc(info.receptionBusy)}</p>` : '';
  show(`${back(esc(info.name))}<div class="cam" style="max-width:220px"><video playsinline muted></video></div>
  <p class="center muted">${esc(info.roleName)} · ${state}</p>${busyNote}<div class="stack narrow" id="box">${buttons}</div>`, 30);
  wireBack();
  openCamera($('video')).catch(() => {});
  const send = async (data) => {
    const body = { ...who, ...data, photo: snapshot() };
    try { done(await api('punch', body)); }
    catch (e) {
      if (e.code !== 'BUSY') throw e;
      askPin(e.message + ' أو تنهي الإدارة دوامه برمزها.', adminPin => send({ ...data, adminPin }));
    }
  };
  on('[data-k]', el => send({ kind: el.dataset.k, role: fixedRole }));
  on('[data-extra]', el => askPin('تأكيد الإدارة للموظف الإضافي', adminPin => send({ kind: 'in', mode: 'extra', role: el.dataset.extra, adminPin })));
  on('#cover', () => {
    $('#box').innerHTML = '<h2 class="center">بدلاً عن من؟</h2>' + info.colleagues.map(c => `<button class="btn ghost" data-c="${esc(c.id)}">${esc(c.name)} · ${c.roleName}</button>`).join('');
    on('[data-c]', el => send({ kind: 'in', mode: 'cover', coverFor: el.dataset.c }));
  });
}
function askPin(text, then) {
  $('#box').innerHTML = `<form class="stack" id="pf"><p class="center">${esc(text)}</p><input id="ap" type="password" inputmode="numeric" autocomplete="off" placeholder="رمز الإدارة" required><button class="btn">تأكيد</button></form>`;
  $('#pf').onsubmit = e => { e.preventDefault(); run(then)($('#ap').value); };
}
function done(r) {
  const word = { in: 'سُجل حضورك', out: 'سُجل انصرافك', break: 'سُجل خروجك المؤقت', back: 'أهلاً بعودتك' }[r.kind];
  show(`<div class="done"><div class="mark">✓</div><h1>${word}</h1><p>${esc(r.name)}</p><div class="clock">${r.time}</div></div>`, 4);
  view.onpointerdown = home;
}

/* ---------- الإضافي والخارجي ---------- */
async function temps() {
  const list = await api('temps');
  show(`${back('موظف إضافي / خارجي')}<div class="card stack" id="box"><h2>اختر اسمك</h2>
  ${list.map(t => `<button class="btn ghost" data-t="${esc(t.id)}">${esc(t.name)}${t.inside ? ' · حاضر' : ''}</button>`).join('') || '<p class="muted">لا يوجد مسجلون بعد</p>'}
  <button class="btn" id="new">تسجيل شخص لأول مرة</button></div>`);
  wireBack();
  on('[data-t]', el => tempActions(el.dataset.t));
  on('#new', () => {
    $('#box').innerHTML = `<form class="stack" id="rf"><h2>تسجيل لأول مرة</h2><label>الاسم رباعياً<input id="n" required></label><label>رقم الجوال<input id="ph" inputmode="tel" required></label>
    <label>رمز الإدارة<input id="ap" type="password" inputmode="numeric" autocomplete="off" required></label><button class="btn">حفظ</button></form>`;
    $('#rf').onsubmit = e => { e.preventDefault(); run(async () => { const r = await api('tempRegister', { name: $('#n').value, phone: $('#ph').value, adminPin: $('#ap').value }); await tempActions(r.id); })(); };
  });
}
async function tempActions(tempId) {
  const info = await api('scan', { tempId });
  if (info.state !== 'out') return actions({ tempId }, info);
  show(`${back(esc(info.name))}<div class="stack narrow"><h2 class="center">سيعمل كـ</h2><button class="btn" data-r="reception">موظف استقبال</button><button class="btn ghost" data-r="field">موظف ميداني</button><button class="btn ghost" data-r="tea">شاي وكافتيريا</button></div>`);
  wireBack();
  on('[data-r]', el => {
    actions({ tempId }, info, el.dataset.r);
    const b = view.querySelector('[data-k="in"]');
    b.onclick = () => askPin('تأكيد الإدارة', run(async adminPin => done(await api('punch', { tempId, kind: 'in', role: el.dataset.r, adminPin, photo: snapshot() }))));
  });
}

/* ---------- كشفي ---------- */
function dayTable(days) {
  return `<div class="scroll"><table><tr><th>اليوم</th><th>الحضور</th><th>الانصراف</th><th>خروج مؤقت</th><th>الساعات</th><th>التأخير</th><th>ملاحظة</th></tr>
  ${days.map(d => `<tr><td>${d.date}</td><td>${d.in}</td><td>${d.out || '—'}</td><td dir="ltr">${esc(d.breaks)}</td><td>${hrs(d.hours)}</td>
  <td class="${d.lateCounted ? 'bad' : ''}">${d.late ? d.late + ' د' : ''}</td><td>${[d.coverFor ? 'بدل ' + esc(d.coverFor) : '', d.extra ? 'إضافي' : '', d.closeCredit ? 'احتسب حتى 1:00' : '', d.open ? 'جارٍ' : '', esc(d.flag)].filter(Boolean).join(' · ')}</td></tr>`).join('') || '<tr><td colspan="7">لا يوجد حضور في هذه الفترة</td></tr>'}</table></div>`;
}
async function statement(who, pin, period) {
  let s;
  try { s = await api('statement', { ...who, pin, period }); }
  catch (e) {
    if (e.code !== 'PIN' && e.code !== 'NEWPIN') throw e;
    show(`${back('كشفي الخاص')}<form class="card stack narrow" id="f"><h2>${e.message}</h2>${e.code === 'NEWPIN' ? '<p class="muted">ستحتاجه كل مرة تفتح فيها كشفك</p>' : ''}
    <input id="p" type="password" inputmode="numeric" maxlength="4" pattern="\\d{4}" autocomplete="off" required><button class="btn">عرض الكشف</button></form>`);
    wireBack(); $('#p').focus();
    $('#f').onsubmit = ev => { ev.preventDefault(); run(statement)(who, $('#p').value); };
    return;
  }
  const r = s.row;
  const bal = r ? r.hours - (s.ended ? r.required : r.requiredToDate) : 0;
  show(`${back(esc(s.name))}<div class="row"><select id="per" style="max-width:240px">${s.periods.map(k => `<option value="${k}" ${k === s.period ? 'selected' : ''}>${title(k)}</option>`).join('')}</select>
  <span class="muted">من ${s.from} إلى ${s.to}</span>${s.approved ? '<span class="tag">معتمد</span>' : ''}</div>
  ${r ? `<div class="stats"><div class="stat"><b>${hrs(r.hours)}</b><span>ساعاتك</span></div><div class="stat"><b>${hrs(r.required)}</b><span>المطلوب للفترة</span></div>
  <div class="stat"><b class="${bal < 0 ? 'bad' : 'good'}">${bal > 0 ? '+' : ''}${hrs(bal)}</b><span>${s.ended ? 'الرصيد' : 'رصيدك حتى أمس'}</span></div>
  <div class="stat"><b>${r.attendDays}</b><span>أيام الحضور</span></div><div class="stat"><b>${r.lateMin}</b><span>دقائق التأخير</span></div>
  ${s.ended && !r.missingSalary ? `<div class="stat"><b>${num(r.total)}</b><span>${s.approved ? 'المستحق المعتمد' : 'المستحق قبل الاعتماد'}</span></div>` : ''}</div>
  ${dayTable(r.days)}${r.adjustments.length ? `<div class="scroll"><table><tr><th>التاريخ</th><th>النوع</th><th>الساعات</th><th>السبب</th></tr>${r.adjustments.map(a => `<tr><td>${a.date}</td><td>${a.type}</td><td>${a.hours}</td><td>${esc(a.note)}</td></tr>`).join('')}</table></div>` : ''}`
    : '<p class="muted center">لا توجد بيانات لهذه الفترة</p>'}`, 90);
  wireBack();
  $('#per').onchange = e => run(statement)(who, pin, e.target.value);
}

/* ---------- الإدارة ---------- */
function adminLogin() {
  show(`${back('الإدارة')}<form class="card stack narrow" id="f"><input id="p" type="password" inputmode="numeric" autocomplete="off" placeholder="رمز الإدارة" required><button class="btn">دخول</button></form>`);
  wireBack();
  $('#f').onsubmit = e => { e.preventDefault(); run(async () => { adminToken = (await api('login', { pin: $('#p').value })).adminToken; await admin('emps'); })(); };
}
async function admin(tab, period) {
  const d = await api('adminData', { period });
  const fixed = d.employees.filter(e => e.role !== 'temp');
  const opts = (list, sel) => list.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(sel) ? 'selected' : ''}>${esc(t)}</option>`).join('');
  const tabs = [['emps', 'الموظفون'], ['pay', 'الرواتب'], ['log', 'السجل'], ['adj', 'إجازات وساعات'], ['board', 'التميز'], ['set', 'الإعدادات']];
  let body = '';
  if (tab === 'emps') body = `<div class="row"><button class="btn" data-edit="">موظف جديد</button><button class="btn ghost" id="cards">طباعة البطاقات</button></div>
    <div class="scroll"><table><tr><th>الاسم</th><th>الوظيفة</th><th>الراتب</th><th>الحالة</th><th>الوجه</th><th></th></tr>${d.employees.map(e => `<tr><td>${esc(e.name)}</td><td>${ROLES[e.role]}</td>
    <td>${e.salary ? num(e.salary) : e.role === 'temp' ? '—' : e.role === 'admin' ? num(e.hourRate) + ' /ساعة' : '<span class="bad">لم يُدخل</span>'}</td><td>${e.active ? 'على رأس العمل' : 'موقوف'}</td><td>${e.hasFace ? '✓' : '—'}</td>
    <td><button class="btn ghost sm" data-edit="${esc(e.id)}">تعديل</button></td></tr>`).join('')}</table></div>`;
  if (tab === 'pay') body = `<div class="scroll"><table><tr><th>الموظف</th><th>الساعات</th><th>المطلوب</th><th>الأساسي</th><th>الإضافي</th><th>الخصم</th><th>الصافي</th></tr>
    ${d.rows.map(r => `<tr><td>${esc(r.name)} ${r.missingSalary ? '<span class="bad">(بلا راتب)</span>' : ''}</td><td>${hrs(r.hours)}</td><td>${hrs(r.required)}</td><td>${num(r.base)}</td><td class="good">${num(r.overtime)}</td><td class="bad">${num(r.deduction)}</td><td><b>${num(r.total)}</b></td></tr>`).join('')}</table></div>
    <p class="muted">${d.approved ? 'هذه الفترة معتمدة. القيم المعتمدة محفوظة في الشيت.' : 'أثناء الفترة: الإضافي والخصم محسوبان حتى أمس. الاعتماد بعد يوم 27.'}</p>${d.approved ? '' : '<button class="btn gold" id="appr">اعتماد رواتب الفترة</button>'}`;
  if (tab === 'log') { const all = d.rows.flatMap(r => r.days.map(x => ({ ...x, name: r.name }))).sort((a, b) => (b.date + b.in).localeCompare(a.date + a.in));
    body = `<button class="btn" data-ses="">إضافة سجل</button><div class="scroll"><table><tr><th>اليوم</th><th>الاسم</th><th>الحضور</th><th>الانصراف</th><th>خروج مؤقت</th><th>مراجعة</th><th></th></tr>${all.map(x => `<tr><td>${x.date}</td><td>${esc(x.name)}</td><td>${x.in}</td><td>${x.out || '—'}</td><td dir="ltr">${esc(x.breaks)}</td><td class="bad">${esc(x.flag)}</td><td><button class="btn ghost sm" data-ses="${esc(x.id)}">تعديل</button></td></tr>`).join('')}</table></div>`; }
  if (tab === 'adj') body = `<form class="card stack" id="af"><div class="grid2"><label>الموظف<select id="e">${opts(fixed.filter(e => e.active).map(e => [e.id, e.name]))}</select></label>
    <label>النوع<select id="ty">${opts(LEAVES.map(x => [x, x]))}</select></label><label>التاريخ<input id="dt" type="date" value="${d.today}" required></label><label>الساعات<input id="h" type="number" step="0.25" min="0.25" value="9" required></label></div>
    <label>السبب<input id="nt" required></label><button class="btn">حفظ</button></form>
    <p class="muted">الإجازة المرضية ${d.settings.sickPaid === 'نعم' ? 'مدفوعة' : 'غير مدفوعة'} حسب الإعدادات.</p>`;
  if (tab === 'board') body = [['الأكثر انضباطاً', d.boards.punctual], ['الأكثر ساعات إضافية', d.boards.overtime], ['الأكثر حضوراً', d.boards.attendance]]
    .map(([t, l]) => `<div class="card stack"><h2>${t}</h2>${l.map((x, i) => `<div class="top"><span>${i === 0 ? '★' : i + 1} ${esc(x.name)}</span><span class="muted">${x.value}</span></div>`).join('') || '<p class="muted">لا توجد بيانات</p>'}</div>`).join('');
  if (tab === 'set') { const s = d.settings; body = `<form class="card stack" id="sf"><div class="grid2">
    <label>بدء النظام<input name="startDate" type="date" value="${s.startDate}"></label><label>سماح التأخير (دقيقة)<input name="graceMin" type="number" value="${s.graceMin}"></label>
    <label>ورديات الاستقبال<select name="receptionShifts">${opts([[2, 'ورديتان'], [3, 'ثلاث ورديات']], s.receptionShifts)}</select></label><label>بداية المسائية (ورديتان)<input name="eveningStart" type="time" value="${s.eveningStart}"></label>
    <label>بداية الميداني<input name="fieldStart" type="time" value="${s.fieldStart}"></label><label>بداية الشاي<input name="teaStart" type="time" value="${s.teaStart}"></label>
    <label>الإجازة المرضية مدفوعة<select name="sickPaid">${opts([['نعم', 'نعم'], ['لا', 'لا']], s.sickPaid)}</select></label></div><button class="btn">حفظ</button></form>`; }

  show(`${back('الإدارة')}<div class="tabs">${tabs.map(([k, t]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${t}</button>`).join('')}</div>
    <div class="row"><select id="per" style="max-width:240px">${d.periods.map(k => `<option value="${k}" ${k === d.period ? 'selected' : ''}>${title(k)}</option>`).join('')}</select><span class="muted">من ${d.from} إلى ${d.to}</span></div>${body}`, 600);
  wireBack();
  $('#per').onchange = e => run(admin)(tab, e.target.value);
  on('[data-tab]', el => admin(el.dataset.tab, d.period));
  on('[data-edit]', el => editEmployee(d, d.employees.find(e => e.id === el.dataset.edit)));
  on('[data-ses]', el => { const x = d.rows.flatMap(r => r.days).find(y => y.id === el.dataset.ses); editSession(d, x); });
  on('#cards', () => printCards(d.employees.filter(e => e.active && e.token && e.role !== 'temp')));
  on('#appr', async () => { if (!confirm('اعتماد رواتب ' + title(d.period) + '؟')) return; await api('approve', { period: d.period }); toast('تم الاعتماد'); await admin('pay', d.period); });
  if (tab === 'adj') $('#af').onsubmit = e => { e.preventDefault(); run(async () => { await api('adjust', { empId: $('#e').value, type: $('#ty').value, date: $('#dt').value, hours: $('#h').value, note: $('#nt').value }); toast('تم الحفظ'); await admin('adj', d.period); })(); };
  if (tab === 'set') $('#sf').onsubmit = e => { e.preventDefault(); run(async () => { await api('saveSettings', { settings: Object.fromEntries(new FormData(e.target)) }); toast('تم الحفظ'); await admin('set', d.period); })(); };
}
function editEmployee(d, e) {
  const v = e || { id: '', name: '', role: 'reception', phone: '', salary: '', hoursReq: '', hourRate: '', closeCredit: true, active: true, start: d.today, end: '' };
  const sel = (id, list, cur) => `<select id="${id}">${list.map(([k, t]) => `<option value="${k}" ${String(k) === String(cur) ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  show(`${back(e ? 'تعديل موظف' : 'موظف جديد')}<form class="card stack" id="f"><div class="grid2">
  <label>الاسم<input id="name" value="${esc(v.name)}" required></label><label>الوظيفة${sel('role', Object.entries(ROLES), v.role)}</label>
  <label>الجوال<input id="phone" value="${esc(v.phone)}" inputmode="tel"></label><label>الراتب الشهري<input id="salary" type="number" value="${v.salary || ''}"></label>
  <label>الراتب الجديد يسري من (اختياري)<input id="salaryFrom" type="date"></label><label>ساعات الشهر (ميداني / شاي)<input id="hoursReq" type="number" value="${v.hoursReq}"></label>
  <label>أجر الساعة (إداري)<input id="hourRate" type="number" value="${v.hourRate}"></label><label>احتساب 12–1 عند الانصراف${sel('closeCredit', [['1', 'نعم'], ['', 'لا']], v.closeCredit ? '1' : '')}</label>
  <label>الحالة${sel('active', [['1', 'على رأس العمل'], ['', 'موقوف / انتهى عمله']], v.active ? '1' : '')}</label><label>تاريخ البدء<input id="start" type="date" value="${v.start}"></label>
  <label>تاريخ الانتهاء<input id="end" type="date" value="${v.end}"></label></div><button class="btn">حفظ</button></form>
  ${e && e.role !== 'temp' ? `<div class="row"><button class="btn gold" id="face">${e.hasFace ? 'إعادة تسجيل بصمة الوجه' : 'تسجيل بصمة الوجه'}</button>${e.hasFace ? '<button class="btn ghost" id="noface">حذف البصمة</button>' : ''}</div>` : ''}
  ${e && e.token ? '<div class="row"><button class="btn ghost" id="card">طباعة بطاقته</button><button class="btn ghost" data-new="token">بطاقة جديدة (إلغاء القديمة)</button><button class="btn ghost" data-new="pin">تصفير رمز الكشف</button></div>' : ''}`, 600);
  on('[data-home]', () => admin('emps', d.period));
  on('#card', () => printCards([e]));
  on('#face', () => enrollFace(d, e));
  on('#noface', async () => { if (!confirm('حذف بصمة الوجه؟')) return; await api('enrollFace', { id: e.id, samples: [] }); await admin('emps', d.period); });
  on('[data-new]', async el => { if (!confirm(el.textContent + '؟')) return; await api('newCard', { id: e.id, what: el.dataset.new }); toast('تم'); await admin('emps', d.period); });
  $('#f').onsubmit = ev => {
    ev.preventDefault();
    const emp = { id: v.id };
    ['name', 'role', 'phone', 'salary', 'salaryFrom', 'hoursReq', 'hourRate', 'start', 'end'].forEach(k => emp[k] = $('#' + k).value);
    emp.closeCredit = !!$('#closeCredit').value; emp.active = !!$('#active').value;
    run(async () => { await api('saveEmployee', { emp }); toast('تم الحفظ'); await admin('emps', d.period); })();
  };
}
function editSession(d, x) {
  const v = x || { id: '', in: '', out: '', breaks: '' };
  show(`${back(x ? 'تعديل سجل ' + x.date : 'إضافة سجل')}<form class="card stack" id="f">${x ? '' : `<div class="grid2"><label>الموظف<select id="e">${d.employees.filter(e => e.active).map(e => `<option value="${esc(e.id)}" data-r="${e.role}">${esc(e.name)}</option>`).join('')}</select></label><label>يوم العمل<input id="dt" type="date" value="${d.today}" required></label></div>`}
  <div class="grid2"><label>الحضور<input id="in" type="time" value="${v.in}" required></label><label>الانصراف<input id="out" type="time" value="${v.out}"></label></div>
  <label>الخروج المؤقت (مثال 14:00-14:30)<input id="br" dir="ltr" value="${esc(v.breaks)}"></label><button class="btn">حفظ</button>${x ? '<button type="button" class="btn ghost" id="rm">حذف السجل</button>' : ''}</form>`, 600);
  on('[data-home]', () => admin('log', d.period));
  on('#rm', async () => { if (!confirm('حذف هذا السجل نهائياً؟')) return; await api('saveSession', { session: { id: v.id, remove: true } }); await admin('log', d.period); });
  $('#f').onsubmit = ev => {
    ev.preventDefault();
    const session = { id: v.id, in: $('#in').value, out: $('#out').value, breaks: $('#br').value };
    if (!x) { const o = $('#e').selectedOptions[0]; session.empId = o.value; session.role = o.dataset.r; session.date = $('#dt').value; }
    run(async () => { await api('saveSession', { session }); toast('تم الحفظ'); await admin('log', d.period); })();
  };
}
function printCards(list) {
  const logo = new URL('logo.png', location.href).href;
  $('#print').innerHTML = list.map(e => { const q = qrcode(0, 'M'); q.addData(e.token); q.make();
    return `<div class="idcard"><img class="l" src="${logo}">${q.createSvgTag({ cellSize: 4, margin: 0, scalable: true })}<div><b>${esc(e.name)}</b><br><small>${ROLES[e.role]}</small></div></div>`; }).join('');
  setTimeout(() => window.print(), 300);
}
home();
