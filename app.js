/* Azapak · Closed-Loop Instruction tool
   Instruction -> acknowledgement (read-back) -> completion report-back -> giver verifies and rates.
   Data lives in this browser (localStorage). Optional: Supabase cloud sync (see supabase/schema.sql)
   and the Melitta Hub bridge (postMessage) when opened inside the Hub's Performance Management module.
   WhatsApp messages open the user's own WhatsApp (wa.me link) with the message ready to send. */
(function () {
  'use strict';
  var KEY = 'azapak_clt_v1', SKEY = 'azapak_clt_session', ORG = 'azapak';
  /* Azapak cloud (Supabase project azapak-performance). The publishable key is public by design; data is protected by row-level security (members only). */
  var CLOUD = { url: 'https://wrwymkbpikuvdaqgechk.supabase.co', key: 'sb_publishable_XEPVuHDaarv1Zf4eA3-LTA_KNMYD1VF' };
  var STATUSES = ['Issued', 'Acknowledged', 'Escalated', 'Reported', 'Closed', 'Cancelled'];
  var DIMS = [
    ['ack', 'Acknowledgement / read-back', '1 none · 2 wrong read-back · 3 correct read-back · 4 correct and within 15 min · 5 correct within 5 min and clarified risks'],
    ['time', 'Timeliness', '1 late and had to be chased · 2 late · 3 on time · 4 well early (25%+ of the time left) · 5 very early (50%+)'],
    ['report', 'Report-back quality', '1 no report · 2 reported only when chased / incomplete · 3 complete report (result, standard, exceptions) · 4 plus evidence · 5 plus improvement suggestion'],
    ['outcome', 'Outcome quality', '1 not done / unsafe · 2 below standard, rework · 3 meets the standard · 4 above standard · 5 outstanding']
  ];
  var BANDS = ['', 'Unacceptable', 'Needs improvement', 'Meets requirement', 'Exceeds', 'Outstanding'];
  var ROLES = [['admin', 'Administrator'], ['supervisor', 'Supervisor / instruction giver'], ['employee', 'Employee / executor']];

  /* ---------- helpers ---------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function uid(p) { return (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function nowIso() { return new Date().toISOString(); }
  function fmt(iso) { if (!iso) return '—'; var d = new Date(iso); return isNaN(d) ? '—' : d.toLocaleString('en-ZA', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); }
  function hrs(a, b) { return (new Date(b) - new Date(a)) / 36e5; }
  function pct(a, b) { return b ? Math.round(100 * a / b) : null; }
  function toast(m) { var cm = document.getElementById('cf_msg'); if (cm && !cm.hidden && /ok/.test(cm.className)) { cm.className = 'banner'; cm.textContent = m; } var t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(function () { t.style.display = 'none'; }, 3500); }
  function localInput(iso) { var d = iso ? new Date(iso) : new Date(Date.now() + 4 * 36e5); d = new Date(d.getTime() - d.getTimezoneOffset() * 6e4); return d.toISOString().slice(0, 16); }
  function lvl(v) { return Math.max(1, Math.min(5, Math.floor(v + 0.25))); } /* 3.75+ = 4, 2.75+ = 3: a score must clearly pass a level */
  function band(v) { if (v == null) return ''; var r = lvl(v); return '<span class="chip r' + r + '">' + v.toFixed(1) + ' · ' + BANDS[r] + '</span>'; }

  /* ---------- state ---------- */
  function blank() { return { v: 1, org: { name: 'Azapak', site: '' }, users: [], ins: [], seq: 0, settings: { cloud: { url: CLOUD.url, key: CLOUD.key } }, updatedAt: null }; }
  var st = load();
  function load() { try { var s = JSON.parse(localStorage.getItem(KEY)); if (s && s.v) { s = Object.assign(blank(), s); s.settings = s.settings || {}; if (!s.settings.cloud || !s.settings.cloud.url) s.settings.cloud = { url: CLOUD.url, key: CLOUD.key }; return s; } } catch (e) { } return blank(); }
  function save(noSync) {
    st.updatedAt = nowIso();
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { toast('Could not save on this device: ' + e.message); }
    postToHub();
    if (!noSync) cloudPush();
  }
  function touch(rec) { rec.upd = nowIso(); return rec; }
  function user(id) { return st.users.filter(function (u) { return u.id === id; })[0]; }
  function uname(id) { var u = user(id); return u ? u.name : '(removed)'; }
  function ins(id) { return st.ins.filter(function (i) { return i.id === id || i.no === id; })[0]; }
  function log(i, what) { (i.log = i.log || []).push({ t: nowIso(), by: me() ? me().id : '', what: what }); touch(i); }

  /* ---------- session ---------- */
  var sess = (function () { try { return JSON.parse(localStorage.getItem(SKEY)) || {}; } catch (e) { return {}; } })();
  function setSess(s) { sess = s || {}; localStorage.setItem(SKEY, JSON.stringify(sess)); }
  function me() { return sess.uid ? user(sess.uid) : null; }
  function isAdmin() { var u = me(); return !!u && u.role === 'admin'; }
  function isGiver() { var u = me(); return !!u && (u.role === 'admin' || u.role === 'supervisor'); }
  async function sha(t) { var b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return Array.prototype.map.call(new Uint8Array(b), function (x) { return x.toString(16).padStart(2, '0'); }).join(''); }

  /* ---------- WhatsApp (user's own account via wa.me) ---------- */
  function normWa(n) { var d = String(n || '').replace(/\D/g, ''); if (!d) return ''; if (d.charAt(0) === '0') d = '27' + d.slice(1); return d; }
  function waUrl(num, text) { var n = normWa(num); return n ? 'https://wa.me/' + n + '?text=' + encodeURIComponent(text) : ''; }
  function link(i) { return location.origin + location.pathname + '#i/' + (i ? i.no : ''); }
  function msgFor(kind, i) {
    var g = uname(i.giverId), x = uname(i.execId), L = '\n' + link(i);
    switch (kind) {
      case 'issue': return '*Azapak instruction ' + i.no + '* from ' + g + '\n' + i.title + (i.detail ? '\n' + i.detail : '') + '\nStandard: ' + (i.standard || '—') + '\nDue: ' + fmt(i.dueAt) + (i.priority !== 'Normal' ? '\nPriority: ' + i.priority : '') + '\nPlease read it back (acknowledge) and report back when done:' + L;
      case 'ack': return '*' + i.no + ' acknowledged* by ' + x + '\nRead-back: "' + (i.readback || '') + '"' + L;
      case 'report': return '*' + i.no + ' completed* by ' + x + ' at ' + fmt(i.reportAt) + '\nResult: ' + (i.report || '') + (i.exceptions ? '\nExceptions: ' + i.exceptions : '') + '\nPlease verify and rate:' + L;
      case 'escalate': return '*' + i.no + ' ESCALATED* by ' + x + '\nCannot complete as instructed: ' + (i.escalation || '') + '\nPlease give direction:' + L;
      case 'chase': return '*Reminder ' + i.no + '*: ' + i.title + '\nDue ' + fmt(i.dueAt) + '. Please report back on the status.' + L;
      case 'rated': {
        var r = i.rating || {};
        return '*' + i.no + ' closed* — ' + i.title + '\nRating by ' + g + ': ' + DIMS.map(function (d) { return d[1].split(' /')[0] + ' ' + (r[d[0]] || '—'); }).join(', ') + '\nOverall: ' + (r.overall != null ? r.overall.toFixed(1) + ' (' + BANDS[lvl(r.overall)] + ')' : '—') + (i.feedback ? '\nFeedback: ' + i.feedback : '') + (i.remedial ? '\n*Remedial action:* ' + i.remedial + (i.remedialDue ? ' by ' + fmt(i.remedialDue) : '') : '\nNo remedial action required.') + L;
      }
    }
    return '';
  }
  function waPanel(i, list) {
    var rows = list.map(function (p) {
      var u = user(p[0]); var url = u ? waUrl(u.wa, msgFor(p[1], i)) : '';
      return '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #f1f5f9"><div><b>' + esc(u ? u.name : '?') + '</b> <span class="muted">' + esc(p[2]) + (u && u.wa ? ' · +' + normWa(u.wa) : ' · no WhatsApp number') + '</span></div>' +
        (url ? '<a class="btn wa sm" target="_blank" rel="noopener" href="' + esc(url) + '" data-a="wasent" data-id="' + i.id + '" data-k="' + p[1] + '">📲 Send on WhatsApp</a>' : '<span class="muted">add a number under People</span>') + '</div>';
    }).join('');
    return '<div class="card" style="background:#f0fdf4"><h3>📲 WhatsApp feedback</h3><div class="muted">Opens your own WhatsApp with the message ready. Tap Send in WhatsApp.</div>' + rows + '</div>';
  }

  /* ---------- rating logic ---------- */
  function suggest(i) {
    var s = {};
    if (!i.ackAt) s.ack = 1; else { var m = hrs(i.issuedAt, i.ackAt) * 60; s.ack = m <= 15 ? 4 : 3; }
    if (!i.reportAt) s.time = 1; else {
      var win = new Date(i.dueAt) - new Date(i.issuedAt), early = new Date(i.dueAt) - new Date(i.reportAt);
      if (early < 0) s.time = i.chased ? 1 : 2; else if (win > 0 && early / win >= 0.5) s.time = 5; else if (win > 0 && early / win >= 0.25) s.time = 4; else s.time = 3;
    }
    s.report = !i.reportAt ? 1 : (i.chased ? 2 : 3);
    s.outcome = 3;
    return s;
  }
  function overall(r) { var v = DIMS.map(function (d) { return +r[d[0]]; }).filter(function (x) { return x >= 1; }); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; }
  function inPeriod(i, P) { if (!P || P === 'all') return true; var d = new Date(i.issuedAt), n = new Date(); if (P === 'month') return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth(); if (P === 'quarter') return d.getFullYear() === n.getFullYear() && Math.floor(d.getMonth() / 3) === Math.floor(n.getMonth() / 3); if (P === 'year') return d.getFullYear() === n.getFullYear(); return true; }
  function isOverdue(i) { return ['Issued', 'Acknowledged', 'Escalated'].indexOf(i.status) >= 0 && new Date(i.dueAt) < new Date(); }
  function execScores(P) {
    return st.users.map(function (u) {
      var L = st.ins.filter(function (i) { return i.execId === u.id && i.status !== 'Cancelled' && inPeriod(i, P); });
      if (!L.length) return null;
      var ack = L.filter(function (i) { return i.ackAt; }).length, rep = L.filter(function (i) { return i.reportAt; });
      var due = L.filter(function (i) { return i.reportAt || new Date(i.dueAt) < new Date(); });
      var onT = rep.filter(function (i) { return new Date(i.reportAt) <= new Date(i.dueAt); }).length;
      var closedSelf = rep.filter(function (i) { return !i.chased; }).length;
      var rated = L.filter(function (i) { return i.rating && i.rating.overall != null; });
      var avg = function (k) { var v = rated.map(function (i) { return +i.rating[k]; }).filter(function (x) { return x >= 1; }); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; };
      var rb = L.filter(function (i) { return i.readbackOk != null; });
      return { id: u.id, name: u.name, empNo: u.empNo || '', dept: u.dept || '', n: L.length, closed: L.filter(function (i) { return i.status === 'Closed'; }).length,
        overdue: L.filter(isOverdue).length, escalations: L.filter(function (i) { return i.escalatedAt; }).length,
        ackRate: pct(ack, L.length), readbackAcc: pct(rb.filter(function (i) { return i.readbackOk; }).length, rb.length), onTime: pct(onT, rep.length), closure: pct(closedSelf, due.length),
        avgReportH: rep.length ? Math.round(10 * rep.reduce(function (a, i) { return a + hrs(i.issuedAt, i.reportAt); }, 0) / rep.length) / 10 : null,
        ack: avg('ack'), time: avg('time'), report: avg('report'), outcome: avg('outcome'), score: avg('overall') };
    }).filter(Boolean).sort(function (a, b) { return (b.score || 0) - (a.score || 0); });
  }
  function giverScores(P) {
    return st.users.map(function (u) {
      var L = st.ins.filter(function (i) { return i.giverId === u.id && i.status !== 'Cancelled' && inPeriod(i, P); });
      if (!L.length) return null;
      var closed = L.filter(function (i) { return i.status === 'Closed'; });
      var v24 = closed.filter(function (i) { return i.reportAt && hrs(i.reportAt, i.closedAt) <= 24; }).length;
      var waiting = L.filter(function (i) { return i.status === 'Reported'; }).length;
      return { id: u.id, name: u.name, dept: u.dept || '', issued: L.length, closed: closed.length, awaitingVerify: waiting, overdueOpen: L.filter(isOverdue).length, verify24: pct(v24, closed.length), remedials: closed.filter(function (i) { return i.remedial; }).length };
    }).filter(Boolean);
  }

  /* ---------- Hub bridge (Melitta Hub -> Performance Management) ---------- */
  var params = new URLSearchParams(location.search);
  var embedded = window.parent !== window && params.get('embed') === 'hub';
  var hubOk = embedded && (!location.ancestorOrigins || !location.ancestorOrigins.length || ['null', 'file://'].indexOf(location.ancestorOrigins[0]) >= 0);
  if (embedded) document.documentElement.classList.add('embed');
  if (hubOk) { var lastAct = 0; ['pointerdown', 'keydown', 'wheel', 'touchstart', 'input'].forEach(function (ev) { window.addEventListener(ev, function () { var n = Date.now(); if (n - lastAct < 10000) return; lastAct = n; try { window.parent.postMessage({ src: 'azapak-clt', type: 'activity' }, '*'); } catch (e) { } }, { passive: true, capture: true }); }); }
  function postToHub() {
    if (!hubOk) return;
    try { window.parent.postMessage({ src: 'azapak-clt', type: 'state', at: nowIso(), state: st, scores: { exec: execScores('all'), giver: giverScores('all'), month: execScores('month'), quarter: execScores('quarter') } }, '*'); } catch (e) { }
  }
  function mergeState(a, b) {
    var out = Object.assign({}, a); ['users', 'ins'].forEach(function (k) {
      var map = {}; (a[k] || []).forEach(function (r) { map[r.id] = r; });
      (b[k] || []).forEach(function (r) { var x = map[r.id]; if (!x || (r.upd || '') > (x.upd || '')) map[r.id] = r; });
      out[k] = Object.keys(map).map(function (id) { return map[id]; });
    });
    out.seq = Math.max(a.seq || 0, b.seq || 0); out.org = (b.updatedAt || '') > (a.updatedAt || '') ? b.org : a.org; return out;
  }
  var pendingPins = [];
  async function applyPins() { var L = pendingPins.splice(0); for (var k = 0; k < L.length; k++) { L[k][0].pinHash = await sha(L[k][0].id + ':' + L[k][1]); touch(L[k][0]); await memberUpsert(L[k][0], L[k][1]); } if (L.length) save(); }
  function mergeEmployees(list, src) {
    var added = 0, updated = 0;
    (list || []).forEach(function (p) {
      if (!p || !p.name) return;
      var name = String(p.name).trim(), no = String(p.empNo || p.empno || '').trim();
      var u = st.users.filter(function (x) { return (no && x.empNo === no) || x.name.toLowerCase() === name.toLowerCase(); })[0];
      if (u) { ['dept', 'wa', 'email', 'position'].forEach(function (f) { if (p[f]) u[f] = String(p[f]).trim(); }); if (no) u.empNo = no; touch(u); updated++; if (p.pin && /^\d{4,8}$/.test(String(p.pin).trim())) pendingPins.push([u, String(p.pin).trim()]); }
      else { st.users.push(touch({ id: uid('u'), name: name, empNo: no, dept: String(p.dept || '').trim(), position: String(p.position || '').trim(), role: /admin/i.test(p.role) ? 'admin' : (/super|manager|giver|lead/i.test(p.role) ? 'supervisor' : 'employee'), wa: String(p.wa || '').trim(), email: String(p.email || '').trim(), pinHash: '', src: src || 'import' })); added++; if (p.pin && /^\d{4,8}$/.test(String(p.pin).trim())) pendingPins.push([st.users[st.users.length - 1], String(p.pin).trim()]); }
    });
    return { added: added, updated: updated };
  }
  window.addEventListener('message', function (e) {
    var d = e.data; if (!hubOk || !d || d.src !== 'ms-hub' || e.source !== window.parent) return;
    if (d.type === 'restore' && d.state && d.state.v) { st = mergeState(st, d.state); save(true); render(); }
    if (d.type === 'employees') { var r = mergeEmployees(d.list, 'hub'); save(); toast('From the Hub: ' + r.added + ' added, ' + r.updated + ' updated'); render(); }
    if (d.type === 'ping') postToHub();
  });

  /* ---------- Supabase cloud sync (shared data across desktop, iPhone and Android) ---------- */
  function cfg() { return st.settings.cloud || {}; }
  function cloudReady() { var c = cfg(); return !!(c.url && c.key); }
  function cloudOn() { return cloudReady() && !!sess.token; }
  function base() { return cfg().url.replace(/\/$/, ''); }
  async function authCall(path, body, token) {
    var h = { apikey: cfg().key, 'Content-Type': 'application/json' }; if (token) h.Authorization = 'Bearer ' + token;
    var r = await fetch(base() + '/auth/v1/' + path, { method: body ? (path === 'user' ? 'PUT' : 'POST') : 'GET', headers: h, body: body ? JSON.stringify(body) : undefined });
    var j = {}; try { j = await r.json(); } catch (e) { }
    if (!r.ok) throw new Error(j.error_description || j.msg || j.message || ('Cloud error ' + r.status));
    return j;
  }
  function keepTokens(j, email) { if (j && j.access_token) setSess(Object.assign({}, sess, { token: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000, email: (email || (j.user && j.user.email) || sess.email || '').toLowerCase() })); }
  async function refreshTok() { if (!sess.refresh) return false; try { keepTokens(await authCall('token?grant_type=refresh_token', { refresh_token: sess.refresh })); return true; } catch (e) { return false; } }
  async function api(path, opts) {
    if (!cloudOn()) throw new Error('Not signed in to the cloud');
    if (sess.exp && Date.now() > sess.exp - 60000) await refreshTok();
    opts = opts || {}; var go2 = function () { return fetch(base() + '/rest/v1/' + path, { method: opts.method || 'GET', headers: Object.assign({ apikey: cfg().key, Authorization: 'Bearer ' + sess.token, 'Content-Type': 'application/json' }, opts.headers || {}), body: opts.body ? JSON.stringify(opts.body) : undefined }); };
    var r = await go2(); if (r.status === 401 && await refreshTok()) r = await go2();
    var t = await r.text(); var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { }
    if (!r.ok) throw new Error((j && (j.message || j.hint)) || ('Cloud error ' + r.status));
    return j;
  }
  var lastRemote = '';
  function typing() { var a = document.activeElement; if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.closest('#app,#modal')) return true; return ['new', 'settings'].indexOf(view) >= 0 && [].some.call(document.querySelectorAll('#app input[id]:not([type=file]):not([type=checkbox]),#app textarea[id]'), function (x) { return x.value && x.value !== x.defaultValue; }); }
  async function cloudPull(quiet) {
    if (!cloudOn()) return false;
    try {
      var j = await api('clt_docs?org=eq.' + ORG + '&select=state,updated_at');
      if (j && j[0] && j[0].state && j[0].state.v) { var sig = j[0].updated_at + '|' + JSON.stringify(j[0].state).length; if (sig === lastRemote) return true; lastRemote = sig; var before = JSON.stringify([st.users, st.ins]); var keep = st.settings; st = mergeState(st, j[0].state); st.settings = keep; if (JSON.stringify([st.users, st.ins]) === before) return true; save(true); if (!quiet && $('#modal').hidden && !typing()) render(); }
      return true;
    } catch (e) { return false; }
  }
  var pushing = null;
  async function cloudPush() {
    if (!cloudOn()) return; if (pushing) { pushing.again = true; return; }
    pushing = { again: false };
    try {
      await cloudPull(true);
      var copy = JSON.parse(JSON.stringify(st)); delete copy.settings;
      await api('clt_docs?on_conflict=org', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: { org: ORG, state: copy, updated_at: nowIso() } });
    } catch (e) { toast('Cloud sync failed — saved on this device. ' + e.message); }
    var again = pushing.again; pushing = null; if (again) cloudPush();
  }
  async function joinHash(email, pin) { return sha(String(email).toLowerCase() + ':' + pin); }
  async function memberUpsert(u, pin) {
    if (!cloudOn() || !isAdmin() || !u.email) return;
    var body = { email: u.email.toLowerCase(), role: u.role }; if (pin) { body.join_hash = await joinHash(u.email, pin); body.claim_fails = 0; }
    try { await api('clt_members?on_conflict=email', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: body }); }
    catch (e) { toast('Cloud member list not updated: ' + e.message); }
  }
  async function memberDelete(email) { if (!cloudOn() || !isAdmin() || !email) return; try { await api('clt_members?email=eq.' + encodeURIComponent(email.toLowerCase()), { method: 'DELETE' }); } catch (e) { } }
  async function cloudEnter(email) {
    await cloudPull(true);
    var cu = st.users.filter(function (x) { return (x.email || '').toLowerCase() === email; })[0];
    if (!cu) { setSess({}); throw new Error('Signed in, but no person in the People list has the email ' + email + '. Ask the administrator to add it.'); }
    setSess(Object.assign({}, sess, { uid: cu.id })); return cu;
  }
  setInterval(function () { cloudPull(); }, 15000);

  /* ---------- views ---------- */
  var view = 'home', sub = {}, flt = 'open', lastView = null;
  function go(h) { location.hash = h; }
  window.addEventListener('hashchange', route);
  function route() {
    if (/access_token=/.test(location.hash)) {
      var hp = new URLSearchParams(location.hash.slice(1)); keepTokens({ access_token: hp.get('access_token'), refresh_token: hp.get('refresh_token'), expires_in: +hp.get('expires_in') || 3600 });
      history.replaceState(null, '', location.pathname + location.search);
      if (hp.get('type') === 'recovery') { var np = prompt('Choose a new password (8+ characters):'); if (np && np.length >= 8) authCall('user', { password: np }, sess.token).then(function () { toast('Password changed. Sign in with the new password.'); setSess({}); render(); }).catch(function (e) { toast(e.message); }); else { setSess({}); } view = 'home'; render(); return; }
      authCall('user', null, sess.token).then(function (u) { return cloudEnter((u.email || '').toLowerCase()); }).then(function () { render(); }).catch(function (e) { setSess({}); toast(e.message); render(); });
      return;
    }
    var h = location.hash.replace(/^#/, '') || 'home';
    if (h.indexOf('i/') === 0) { if (me()) { view = me() && isGiver() ? 'dash' : 'mine'; render(); openIns(h.slice(2)); } else { sub.pendingIns = h.slice(2); view = 'home'; render(); } return; }
    view = h; render();
  }
  function nav() {
    var u = me(); var items = u ? [['dash', '📊 Dashboard', isGiver()], ['mine', '📥 My instructions', true], ['new', '➕ New instruction', isGiver()], ['scores', '🏅 Scores', isGiver()], ['people', '👥 People', isAdmin()], ['settings', '⚙️ Settings', isAdmin()], ['help', '❓ How it works', true]] : [['home', '🏠 Home', true], ['help', '❓ How it works', true]];
    $('#nav').innerHTML = items.filter(function (x) { return x[2]; }).map(function (x) { return '<a href="#' + x[0] + '" class="' + (view === x[0] ? 'on' : '') + '">' + x[1] + '</a>'; }).join('') + (u ? '<button data-a="signout" title="Sign out">🔓 ' + esc(u.name.split(' ')[0]) + '</button>' : '');
  }
  function render() {
    if (!me() && ['home', 'help'].indexOf(view) < 0) view = 'home';
    if (me() && view === 'home') view = isGiver() ? 'dash' : 'mine';
    nav();
    var V = { home: vHome, dash: vDash, mine: vMine, new: vNew, scores: vScores, people: vPeople, settings: vSettings, help: vHelp }[view] || vHome;
    if ((view === 'people' || view === 'settings') && !isAdmin()) V = vMine;
    if ((view === 'new' || view === 'scores' || view === 'dash') && !isGiver()) V = vMine;
    var keepVals = {}, focusId = null, selS = null, selE = null;
    if (lastView === view) {
      [].forEach.call(document.querySelectorAll('#app input[id],#app textarea[id],#app select[id]'), function (x) { if (x.type === 'file') return; keepVals[x.id] = x.type === 'checkbox' ? x.checked : x.value; });
      var ae = document.activeElement; if (ae && ae.id && keepVals.hasOwnProperty(ae.id)) { focusId = ae.id; try { selS = ae.selectionStart; selE = ae.selectionEnd; } catch (e) { } }
    }
    $('#app').innerHTML = V(); lastView = view;
    Object.keys(keepVals).forEach(function (k) { var x = document.getElementById(k); if (!x || !x.closest('#app')) return; if (x.type === 'checkbox') x.checked = keepVals[k]; else if (x.tagName !== 'SELECT' || [].some.call(x.options, function (o) { return o.value === keepVals[k]; })) x.value = keepVals[k]; });
    if (focusId) { var fx = document.getElementById(focusId); if (fx) { fx.focus(); try { if (selS != null) fx.setSelectionRange(selS, selE); } catch (e) { } } }
    after();
  }
  function after() {
    var f = $('#pplFile'); if (f) f.onchange = function () { var file = f.files[0]; if (!file) return; file.text().then(function (t) { var r = mergeEmployees(parseCsv(t), 'csv'); save(); applyPins(); (async function () { for (var q = 0; q < st.users.length; q++) if (st.users[q].email) await memberUpsert(st.users[q]); })(); toast(r.added + ' employees added, ' + r.updated + ' updated'); render(); }); };
    var j = $('#jsonFile'); if (j) j.onchange = function () { var file = j.files[0]; if (!file) return; file.text().then(function (t) { try { var s = JSON.parse(t); if (!s.v) throw 0; st = mergeState(st, s); save(); toast('Backup merged'); render(); } catch (e) { toast('That is not a valid backup file'); } }); };
  }

  function vHome() {
    var hero = '<section class="hero"><div><img src="assets/azapak-logo.png" alt="Azapak"><h1>Closed-Loop Instructions</h1><p>An instruction is only finished when the person who gave it hears that it is done. This tool closes the loop for every instruction at Azapak and measures it per person, feeding the Performance Management module.</p><p class="muted">Paper products manufacturing · every shift, every department</p></div><div class="card" style="margin:0">' + signInCard() + '</div></section>' +
      '<div class="steps"><div class="step"><b>1 · Instruct</b>What, who, by when and to what standard.</div><div class="step"><b>2 · Read back</b>The executor repeats the instruction to confirm it was understood.</div><div class="step"><b>3 · Report back</b>When done, the executor reports the result without being chased, or escalates early.</div><div class="step"><b>4 · Verify &amp; rate</b>The giver checks the result and rates 1–5 (3 = meets). WhatsApp feedback goes to both.</div></div>';
    return hero;
  }
  function signInCard() {
    var local = st.users.length ? '<details style="margin-top:12px"><summary class="muted">Sign in on this device only (no cloud)</summary><label>Your name</label><select id="si_user">' + st.users.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (u) { return '<option value="' + u.id + '">' + esc(u.name) + (u.empNo ? ' (' + esc(u.empNo) + ')' : '') + '</option>'; }).join('') + '</select><label>PIN</label><input id="si_pin" type="password" inputmode="numeric" autocomplete="current-password"><div style="margin-top:8px"><button class="btn o" data-a="signin">Sign in on this device</button></div></details>' : '';
    var setupLocal = !st.users.length ? '<details style="margin-top:12px"><summary class="muted">No internet? Set up on this device only</summary><label>Full name</label><input id="su_name"><label>Employee number</label><input id="su_no"><label>WhatsApp number</label><input id="su_wa" placeholder="e.g. 082 123 4567"><label>PIN (4–8 digits)</label><input id="su_pin" type="password" inputmode="numeric" autocomplete="new-password"><div style="margin-top:10px"><button class="btn o" data-a="setup">Create administrator on this device</button></div></details>' : '';
    if (!cloudReady()) return '<h2>Sign in</h2>' + (local || '') + setupLocal;
    return '<h2>Sign in</h2><label>Email</label><input id="si_email" type="email" autocomplete="username"><label>Password</label><input id="si_pw" type="password" autocomplete="current-password"><div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-a="cloudsignin">Sign in</button><button class="btn o" data-a="cloudforgot">Forgot password</button></div>' +
      '<details style="margin-top:12px"' + (sub.firstOpen ? ' open' : '') + '><summary><b>First time?</b> Set up with the PIN your administrator gave you</summary><div class="muted">Use the email on your People record. The first person ever to do this becomes the administrator.</div><label>Full name</label><input id="cf_name" autocomplete="name"><label>Email</label><input id="cf_email" type="email" autocomplete="username"><label>PIN from the administrator <span class="muted" style="font-weight:400">(4–8 digits; the first administrator chooses their own)</span></label><input id="cf_pin" type="text" inputmode="numeric" maxlength="8" autocomplete="off" style="-webkit-text-security:disc"><label>Choose a password (8+ characters)</label><input id="cf_pw" type="password" autocomplete="new-password"><div id="cf_msg" class="banner" style="margin-top:8px" hidden></div><div style="margin-top:8px"><button class="btn" data-a="cloudfirst">Set up and sign in</button></div></details>' + local + setupLocal;
  }
  function insRow(i, cols) {
    var r = i.rating && i.rating.overall != null ? band(i.rating.overall) : '';
    return '<tr><td><a href="#i/' + i.no + '"><b>' + i.no + '</b></a></td><td>' + esc(i.title) + (i.priority !== 'Normal' ? ' <span class="chip r1">' + esc(i.priority) + '</span>' : '') + '</td>' +
      (cols.indexOf('exec') >= 0 ? '<td>' + esc(uname(i.execId)) + '</td>' : '') + (cols.indexOf('giver') >= 0 ? '<td>' + esc(uname(i.giverId)) + '</td>' : '') +
      '<td class="' + (isOverdue(i) ? 'over' : '') + '">' + fmt(i.dueAt) + (isOverdue(i) ? ' ⚠' : '') + '</td><td><span class="chip s-' + esc(i.status) + '">' + esc(i.status) + '</span>' + (i.chased ? ' <span class="muted">chased</span>' : '') + '</td><td>' + (i.ackAt ? '✔ ' + fmt(i.ackAt) : '—') + '</td><td>' + (i.reportAt ? '✔ ' + fmt(i.reportAt) : '—') + '</td><td>' + r + '</td><td><button class="btn sm o" data-a="open" data-id="' + i.id + '">Open</button></td></tr>';
  }
  function insTable(L, cols) {
    if (!L.length) return '<div class="muted" style="padding:10px">Nothing here.</div>';
    return '<div class="tw"><table><thead><tr><th>No.</th><th>Instruction</th>' + (cols.indexOf('exec') >= 0 ? '<th>Executor</th>' : '') + (cols.indexOf('giver') >= 0 ? '<th>Given by</th>' : '') + '<th>Due</th><th>Status</th><th>Read back</th><th>Reported</th><th>Rating</th><th></th></tr></thead><tbody>' + L.map(function (i) { return insRow(i, cols); }).join('') + '</tbody></table></div>';
  }
  function vDash() {
    var u = me(), all = isAdmin() && sub.all;
    var L = st.ins.filter(function (i) { return all || i.giverId === u.id; });
    var K = [['open', 'Open', L.filter(function (i) { return ['Issued', 'Acknowledged', 'Escalated', 'Reported'].indexOf(i.status) >= 0; })],
      ['ack', 'Awaiting read-back', L.filter(function (i) { return i.status === 'Issued'; })],
      ['overdue', 'Overdue', L.filter(isOverdue)],
      ['esc', 'Escalated', L.filter(function (i) { return i.status === 'Escalated'; })],
      ['verify', 'To verify & rate', L.filter(function (i) { return i.status === 'Reported'; })],
      ['closed', 'Closed', L.filter(function (i) { return i.status === 'Closed'; })],
      ['all', 'All', L]];
    var cur = K.filter(function (k) { return k[0] === flt; })[0] || K[0];
    var rated = L.filter(function (i) { return i.rating && i.rating.overall != null; });
    var avg = rated.length ? rated.reduce(function (a, i) { return a + i.rating.overall; }, 0) / rated.length : null;
    return '<div class="card"><div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;align-items:center"><h2 style="margin:0">📊 Instruction giver dashboard</h2><div>' + (isAdmin() ? '<label style="display:inline;font-weight:400"><input type="checkbox" style="width:auto" data-a="toggleall" ' + (all ? 'checked' : '') + '> show all givers</label> ' : '') + '<a class="btn" href="#new">➕ New instruction</a></div></div><div class="muted">Status of the instructions you gave. Open one to chase, give direction, verify and rate it. Average rating given: ' + (avg != null ? band(avg) : '—') + '</div></div>' +
      '<div class="kpis">' + K.map(function (k) { return '<div class="kpi ' + (k[0] === flt ? 'on ' : '') + ((k[0] === 'overdue' || k[0] === 'esc') && k[2].length ? 'warn' : '') + '" data-a="flt" data-f="' + k[0] + '"><div class="v">' + k[2].length + '</div><div class="l">' + k[1] + '</div></div>'; }).join('') + '</div>' +
      '<div class="card"><h3>' + cur[1] + '</h3>' + insTable(cur[2].slice().sort(function (a, b) { return new Date(a.dueAt) - new Date(b.dueAt); }), all ? ['exec', 'giver'] : ['exec']) + '</div>';
  }
  function vMine() {
    var u = me(); var L = st.ins.filter(function (i) { return i.execId === u.id; });
    var open = L.filter(function (i) { return ['Issued', 'Acknowledged', 'Escalated'].indexOf(i.status) >= 0; }), done = L.filter(function (i) { return ['Reported', 'Closed'].indexOf(i.status) >= 0; });
    var sc = execScores('all').filter(function (s) { return s.id === u.id; })[0];
    return '<div class="card"><h2>📥 My instructions</h2><div class="muted">Read each new instruction back, do it to the standard, then report back. If you cannot complete it, escalate early.</div>' + (sc ? '<div style="margin-top:6px">My closed-loop score: ' + (sc.score != null ? band(sc.score) : '<span class="muted">not rated yet</span>') + ' · read-back ' + (sc.ackRate != null ? sc.ackRate + '%' : '—') + ' · on time ' + (sc.onTime != null ? sc.onTime + '%' : '—') + ' · reported without chasing ' + (sc.closure != null ? sc.closure + '%' : '—') + '</div>' : '') + '</div>' +
      '<div class="card"><h3>To do (' + open.length + ')</h3>' + insTable(open, ['giver']) + '</div><div class="card"><h3>Reported / closed</h3>' + insTable(done.reverse(), ['giver']) + '</div>';
  }
  function vNew() {
    var opts = st.users.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (u) { return '<option value="' + u.id + '">' + esc(u.name) + (u.dept ? ' · ' + esc(u.dept) : '') + '</option>'; }).join('');
    return '<div class="card"><h2>➕ New instruction</h2><div class="muted">Clear instructions get clear read-backs: say what, who, by when and to what standard.</div>' +
      '<label for="n_title">Instruction (what) <span class="req">*</span></label><div class="muted" style="margin:-1px 0 4px">Example: Change knife on slitter 2 and do a test cut</div><input id="n_title">' +
      '<label for="n_detail">Detail / context <span class="muted" style="font-weight:400">(optional)</span></label><div class="muted" style="margin:-1px 0 4px">Example: machine, order number, safety steps such as lockout before work</div><textarea id="n_detail"></textarea>' +
      '<div class="row"><div><label for="n_exec">Executor (who) <span class="req">*</span></label><select id="n_exec"><option value="">— choose a person —</option>' + opts + '</select></div><div><label for="n_due">Due (by when) <span class="req">*</span></label><input id="n_due" type="datetime-local" value="' + localInput() + '"></div><div><label>Priority</label><select id="n_pri"><option>Normal</option><option>High</option><option>Critical</option></select></div></div>' +
      '<label for="n_std">Standard / acceptance (to what standard) <span class="req">*</span></label><div class="muted" style="margin:-1px 0 4px">Example: Test cut within ±0.5 mm, LOTO removed, area clean</div><input id="n_std">' +
      '<div id="n_msg" class="banner" style="margin-top:10px" hidden></div><div class="muted" style="margin-top:6px"><span class="req">*</span> required</div><div style="margin-top:8px"><button class="btn" data-a="issue">Issue instruction</button></div></div>';
  }
  function pc(v) { return v == null ? '—' : v + '%'; }
  function sc1(v) { return v == null ? '—' : v.toFixed(1); }
  function vScores() {
    var P = sub.period || 'quarter';
    var E = execScores(P), G = giverScores(P);
    var per = '<div class="tabs">' + [['month', 'This month'], ['quarter', 'This quarter'], ['year', 'This year'], ['all', 'All time']].map(function (p) { return '<button class="' + (p[0] === P ? 'on' : '') + '" data-a="period" data-p="' + p[0] + '">' + p[1] + '</button>'; }).join('') + '</div>';
    return '<div class="card"><h2>🏅 Closed-loop scores per individual</h2><div class="muted">Score = average of the giver\'s ratings (1–5, 3 = meets the requirement, 4–5 overachieving). The percentages are the process indicators behind it. Targets: read-back 100%, on time ≥ 90%, reported without chasing ≥ 90%.</div>' + per +
      '<div class="tw"><table><thead><tr><th>Executor</th><th>Dept</th><th>Instr.</th><th>Closed</th><th>Overdue</th><th>Read-back %</th><th>Read-back accurate</th><th>On time %</th><th>Reported w/o chasing</th><th>Avg report time (h)</th><th>Escal.</th><th>Ack</th><th>Time</th><th>Report</th><th>Outcome</th><th>Closed-loop score</th></tr></thead><tbody>' +
      (E.length ? E.map(function (s) { return '<tr><td><b>' + esc(s.name) + '</b></td><td>' + esc(s.dept) + '</td><td>' + s.n + '</td><td>' + s.closed + '</td><td class="' + (s.overdue ? 'over' : '') + '">' + s.overdue + '</td><td>' + pc(s.ackRate) + '</td><td>' + pc(s.readbackAcc) + '</td><td>' + pc(s.onTime) + '</td><td>' + pc(s.closure) + '</td><td>' + (s.avgReportH == null ? '—' : s.avgReportH) + '</td><td>' + s.escalations + '</td><td>' + sc1(s.ack) + '</td><td>' + sc1(s.time) + '</td><td>' + sc1(s.report) + '</td><td>' + sc1(s.outcome) + '</td><td>' + (s.score != null ? band(s.score) : '<span class="muted">not rated</span>') + '</td></tr>'; }).join('') : '<tr><td colspan="16" class="muted">No instructions in this period.</td></tr>') +
      '</tbody></table></div><div style="margin-top:8px"><button class="btn o sm" data-a="csv" data-k="exec" data-p="' + P + '">⬇ Export executor scores (CSV)</button></div></div>' +
      '<div class="card"><h3>Instruction givers</h3><div class="muted">Closing the loop is also the giver\'s duty: verify and rate within 24 hours of the report-back.</div><div class="tw"><table><thead><tr><th>Giver</th><th>Dept</th><th>Issued</th><th>Closed</th><th>Waiting for you to verify</th><th>Overdue open</th><th>Verified within 24 h</th><th>Remedial actions set</th></tr></thead><tbody>' +
      (G.length ? G.map(function (s) { return '<tr><td><b>' + esc(s.name) + '</b></td><td>' + esc(s.dept) + '</td><td>' + s.issued + '</td><td>' + s.closed + '</td><td>' + s.awaitingVerify + '</td><td class="' + (s.overdueOpen ? 'over' : '') + '">' + s.overdueOpen + '</td><td>' + pc(s.verify24) + '</td><td>' + s.remedials + '</td></tr>'; }).join('') : '<tr><td colspan="8" class="muted">No instructions in this period.</td></tr>') + '</tbody></table></div><div style="margin-top:8px"><button class="btn o sm" data-a="csv" data-k="giver" data-p="' + P + '">⬇ Export giver scores (CSV)</button> <button class="btn o sm" data-a="csv" data-k="ins" data-p="' + P + '">⬇ Export instructions (CSV)</button></div></div>';
  }
  function vPeople() {
    return '<div class="card"><h2>👥 People</h2><div class="muted">Add people one by one, import a CSV file (Excel: Save As → CSV), or send them from the Hub. Columns: Name, Employee No, Department, Position, Role, WhatsApp, Email, PIN.</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0"><button class="btn" data-a="adduser">➕ Add person</button><button class="btn" data-a="typegrid">✍ Type several people</button><label class="btn o" style="margin:0">⬆ Import employees (CSV)<input id="pplFile" type="file" accept=".csv,text/csv" hidden></label><a class="btn o" href="samples/employees_template.csv" download>⬇ Template</a></div>' +
      '<div class="tw"><table><thead><tr><th>Name</th><th>Emp. no.</th><th>Department</th><th>Position</th><th>Role</th><th>WhatsApp</th><th>PIN</th><th></th></tr></thead><tbody>' +
      st.users.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (u) { return '<tr><td><b>' + esc(u.name) + '</b></td><td>' + esc(u.empNo) + '</td><td>' + esc(u.dept) + '</td><td>' + esc(u.position) + '</td><td>' + esc((ROLES.filter(function (r) { return r[0] === u.role; })[0] || ['', u.role])[1]) + '</td><td>' + (u.wa ? '+' + normWa(u.wa) : '<span class="muted">—</span>') + '</td><td>' + (u.pinHash ? '🔒 set' : '<span class="over">not set</span>') + '</td><td><button class="btn sm o" data-a="edituser" data-id="' + u.id + '">Edit</button></td></tr>'; }).join('') + '</tbody></table></div></div>';
  }
  function vSettings() {
    var c = st.settings.cloud || {};
    return '<div class="card"><h2>⚙️ Settings</h2><label>Organisation name</label><input id="s_org" value="' + esc(st.org.name) + '"><label>Site / plant</label><input id="s_site" value="' + esc(st.org.site) + '"><div style="margin-top:8px"><button class="btn" data-a="saveorg">Save</button></div></div>' +
      '<div class="card"><h3>💾 Backup</h3><div class="muted">Data is stored in this browser on this device. Export a backup regularly, or connect the cloud sync below so all devices share the same data.</div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn o" data-a="backup">⬇ Export backup (JSON)</button><label class="btn o" style="margin:0">⬆ Merge a backup<input id="jsonFile" type="file" accept=".json,application/json" hidden></label></div></div>' +
      '<div class="card"><h3>☁ Cloud sync (Supabase project azapak-performance)</h3><div class="muted">Connected by default, so every desktop, iPhone and Android device shares the same data. Only people on the member list can see it: give each person an email and a PIN under People; they set up once with “First time?” on the sign-in page. Never paste a service-role key here.</div><div style="margin:8px 0"><button class="btn o sm" data-a="syncmembers"' + (cloudOn() && isAdmin() ? '' : ' disabled') + '>⇅ Send all People emails to the member list</button></div><label>Project URL</label><input id="s_url" value="' + esc(c.url) + '" placeholder="https://xxxx.supabase.co"><label>Anon (public) key</label><input id="s_key" value="' + esc(c.key) + '"><div style="margin-top:8px"><button class="btn o" data-a="savecloud">Save cloud settings</button> <span class="muted">' + (cloudOn() ? '✅ signed in to the cloud' : 'not connected') + '</span></div></div>' +
      '<div class="card"><h3>🔗 Melitta Hub link</h3><div class="muted">' + (hubOk ? '✅ Running inside the Hub: every change is sent to the Performance Management module straight away.' : 'Open this tool from the Hub (Performance Management → 🔁 Closed-loop, or Peer Review → 🔁 Closed-loop) to send results into the Performance Management module live.') + '</div></div>';
  }
  function vHelp() {
    return '<div class="card"><h2>❓ How closed-loop instructions work</h2><ol><li><b>Instruction (call-out):</b> the giver states what, who, by when and to what standard.</li><li><b>Acknowledgement (check-back):</b> the executor reads the instruction back in their own words. The giver confirms that the read-back is correct.</li><li><b>Closure (report-back):</b> when done, the executor reports the result, the standard met and any exceptions, without being chased. If it cannot be done, the executor escalates before the due time.</li><li><b>Verification and rating:</b> the giver checks and rates four things 1–5 (3 = meets the requirement; 4–5 for overachieving): read-back, timeliness, report-back quality and outcome. A rating of 2 or less needs a remedial action. Both receive the result on WhatsApp.</li></ol>' +
      '<h3>Rating guide</h3><table><thead><tr><th>Dimension</th><th>Scale</th></tr></thead><tbody>' + DIMS.map(function (d) { return '<tr><td><b>' + d[1] + '</b></td><td>' + d[2] + '</td></tr>'; }).join('') + '</tbody></table>' +
      '<h3>Install on a phone or desktop</h3><p class="muted">Android (Chrome): menu ⋮ → Add to Home screen. iPhone (Safari): Share → Add to Home Screen. Desktop (Chrome/Edge): install icon in the address bar.</p></div>';
  }

  /* ---------- instruction modal ---------- */
  function openIns(id) {
    var i = ins(id); if (!i) { toast('Instruction not found on this device'); return; }
    var u = me(), giver = u && (u.id === i.giverId || isAdmin()), exec = u && u.id === i.execId;
    var h = '<div style="display:flex;justify-content:space-between;gap:8px"><h2 style="margin:0;color:var(--g)">' + i.no + ' · ' + esc(i.title) + '</h2><button class="btn o sm" data-a="close">✕</button></div>' +
      '<div style="margin:6px 0"><span class="chip s-' + esc(i.status) + '">' + esc(i.status) + '</span> ' + (i.priority !== 'Normal' ? '<span class="chip r1">' + esc(i.priority) + '</span>' : '') + (isOverdue(i) ? ' <span class="over">Overdue</span>' : '') + '</div>' +
      '<table><tbody><tr><th>Given by</th><td>' + esc(uname(i.giverId)) + ' · ' + fmt(i.issuedAt) + '</td></tr><tr><th>Executor</th><td>' + esc(uname(i.execId)) + '</td></tr><tr><th>Due</th><td>' + fmt(i.dueAt) + '</td></tr><tr><th>Standard</th><td>' + esc(i.standard || '—') + '</td></tr>' + (i.detail ? '<tr><th>Detail</th><td>' + esc(i.detail) + '</td></tr>' : '') +
      (i.readback ? '<tr><th>Read-back</th><td>"' + esc(i.readback) + '" · ' + fmt(i.ackAt) + (i.readbackOk === true ? ' ✅ confirmed' : i.readbackOk === false ? ' ❌ not correct' : '') + '</td></tr>' : '') +
      (i.escalation ? '<tr><th>Escalation</th><td>' + esc(i.escalation) + ' · ' + fmt(i.escalatedAt) + (i.direction ? '<br><b>Direction:</b> ' + esc(i.direction) : '') + '</td></tr>' : '') +
      (i.report ? '<tr><th>Report-back</th><td>' + esc(i.report) + (i.exceptions ? '<br><b>Exceptions:</b> ' + esc(i.exceptions) : '') + ' · ' + fmt(i.reportAt) + (i.chased ? ' <span class="muted">(after a reminder)</span>' : '') + '</td></tr>' : '') +
      (i.rating && i.rating.overall != null ? '<tr><th>Rating</th><td>' + DIMS.map(function (d) { return d[1] + ': <b>' + i.rating[d[0]] + '</b>'; }).join(' · ') + '<br>' + band(i.rating.overall) + (i.feedback ? '<br>' + esc(i.feedback) : '') + (i.remedial ? '<br><b>Remedial action:</b> ' + esc(i.remedial) + ' by ' + fmt(i.remedialDue) : '') + '</td></tr>' : '') +
      '</tbody></table>';
    var act = '';
    if (exec && i.status === 'Issued') act += '<div class="card"><h3>1 · Read back the instruction</h3><label>In your own words, what will you do, by when and to what standard?</label><textarea id="m_rb"></textarea><button class="btn" data-a="ack" data-id="' + i.id + '">✔ Acknowledge</button> <button class="btn red" data-a="escform" data-id="' + i.id + '">⚠ I cannot do this</button></div>';
    if (exec && (i.status === 'Acknowledged' || i.status === 'Escalated' && i.direction)) act += '<div class="card"><h3>2 · Report back</h3><label>Result (what was done, standard met)</label><textarea id="m_rep"></textarea><label>Exceptions / problems (optional)</label><input id="m_exc"><div style="margin-top:8px"><button class="btn" data-a="report" data-id="' + i.id + '">📨 Report back: done</button> <button class="btn red" data-a="escform" data-id="' + i.id + '">⚠ Escalate</button></div></div>';
    if (giver && i.status === 'Acknowledged' && i.readbackOk == null) act += '<div class="card"><h3>Confirm the read-back</h3><button class="btn sm" data-a="rbok" data-id="' + i.id + '" data-v="1">✅ Read-back is correct</button> <button class="btn sm red" data-a="rbok" data-id="' + i.id + '" data-v="0">❌ Not correct — re-brief</button></div>';
    if (giver && i.status === 'Escalated' && !i.direction) act += '<div class="card"><h3>Give direction</h3><label>Direction / decision</label><textarea id="m_dir"></textarea><label>New due time</label><input id="m_due" type="datetime-local" value="' + localInput(i.dueAt) + '"><div style="margin-top:8px"><button class="btn" data-a="direct" data-id="' + i.id + '">Send direction</button> <button class="btn o" data-a="cancel" data-id="' + i.id + '">Cancel instruction</button></div></div>';
    if (giver && ['Issued', 'Acknowledged'].indexOf(i.status) >= 0) act += '<div style="margin:8px 0"><button class="btn o sm" data-a="chase" data-id="' + i.id + '">🔔 Chase / remind' + (isOverdue(i) ? ' (overdue)' : '') + '</button> <button class="btn o sm" data-a="cancel" data-id="' + i.id + '">Cancel instruction</button></div>';
    if (giver && i.status === 'Reported') {
      var s = suggest(i);
      act += '<div class="card"><h3>Verify &amp; rate the outcome</h3><div class="muted">Suggested from the times recorded — change any rating. 3 = meets the requirement.</div>' + DIMS.map(function (d) { return '<label>' + d[1] + ' <span class="muted" style="font-weight:400">' + d[2] + '</span></label><div class="rate" data-dim="' + d[0] + '">' + [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" class="' + (n === s[d[0]] ? 'on' : '') + '" data-a="rate" data-n="' + n + '">' + n + '</button>'; }).join('') + '</div>'; }).join('') +
        '<label>Feedback to the executor</label><textarea id="m_fb"></textarea><label>Remedial action (required when a rating is 2 or less)</label><input id="m_rem"><label>Remedial action due</label><input id="m_remdue" type="datetime-local" value="' + localInput(new Date(Date.now() + 7 * 864e5).toISOString()) + '"><div style="margin-top:10px"><button class="btn" data-a="verify" data-id="' + i.id + '">✅ Verify, rate and close</button></div></div>';
    }
    var wa = '';
    if (sub.wa && sub.wa.id === i.id) wa = waPanel(i, sub.wa.list);
    else if (giver && i.status === 'Closed') wa = waPanel(i, [[i.execId, 'rated', 'executor'], [i.giverId, 'rated', 'giver (copy)']]);
    var lg = (i.log || []).slice().reverse().map(function (l) { return '<div>' + fmt(l.t) + ' · ' + esc(uname(l.by)) + ' · ' + esc(l.what) + '</div>'; }).join('');
    $('#modal-body').innerHTML = h + wa + act + '<div class="log"><b>History</b>' + lg + '</div>';
    $('#modal').hidden = false; $('#modal').dataset.id = i.id;
  }
  function closeModal() { $('#modal').hidden = true; sub.wa = null; if (/^#i\//.test(location.hash)) history.replaceState(null, '', '#' + view); render(); }
  function refreshModal(id, waList) { sub.wa = waList ? { id: id, list: waList } : null; save(); render(); openIns(id); }

  /* ---------- actions ---------- */
  document.addEventListener('click', async function (e) {
    var b = e.target.closest('[data-a]'); if (!b) return;
    if (e.target === $('#modal')) { closeModal(); return; }
    var a = b.dataset.a, id = b.dataset.id, i = id ? ins(id) : null, u = me();
    try {
      if (a === 'setup') {
        var nm = $('#su_name').value.trim(), pin = $('#su_pin').value.trim(); if (!nm || !/^\d{4,8}$/.test(pin)) return toast('Enter a name and a 4–8 digit PIN');
        var nu = touch({ id: uid('u'), name: nm, empNo: $('#su_no').value.trim(), dept: '', position: '', role: 'admin', wa: $('#su_wa').value.trim(), email: '', pinHash: '' });
        nu.pinHash = await sha(nu.id + ':' + pin); st.users.push(nu); save(); setSess({ uid: nu.id }); go('#people'); toast('Administrator created. Now add or import your people.');
      } else if (a === 'signin') {
        var su = user($('#si_user').value), p = $('#si_pin').value.trim(); if (!su) return;
        if (su.pinHash) { if ((await sha(su.id + ':' + p)) !== su.pinHash) return toast('Wrong PIN'); } else if (su.role !== 'employee') return toast('No PIN set for this person. Ask the administrator to set one.');
        setSess({ uid: su.id }); if (sub.pendingIns) { var pi = sub.pendingIns; sub.pendingIns = null; go('#i/' + pi); } else render();
      } else if (a === 'cloudsignin') {
        var em = $('#si_email').value.trim().toLowerCase(); if (!em || !$('#si_pw').value) return toast('Enter your email and password');
        setSess({}); keepTokens(await authCall('token?grant_type=password', { email: em, password: $('#si_pw').value }), em);
        await cloudEnter(em); toast('Signed in — data shared through the cloud'); if (sub.pendingIns) { var pj = sub.pendingIns; sub.pendingIns = null; go('#i/' + pj); } else render();
      } else if (a === 'cloudforgot') {
        var fe = ($('#si_email').value || '').trim().toLowerCase(); if (!fe) return toast('Type your email first');
        await authCall('recover?redirect_to=' + encodeURIComponent(location.origin + location.pathname), { email: fe }); toast('If the email is registered, a reset link is on its way.');
      } else if (a === 'cloudfirst') {
        var fn = $('#cf_name').value.trim(), ce = $('#cf_email').value.trim().toLowerCase(), cp = $('#cf_pin').value.trim(), pw = $('#cf_pw').value;
        var cfm = $('#cf_msg'); function cfErr(m) { cfm.hidden = false; cfm.className = 'banner'; cfm.textContent = m; toast(m); }
        if (!fn) return cfErr('Type your full name.');
        if (!/^\S+@\S+\.\S+$/.test(ce)) return cfErr('Type a valid email address.');
        if (!/^\d{4,8}$/.test(cp)) return cfErr('The PIN must be 4 to 8 digits (numbers only). Your browser may have filled in your password here — clear it and type a PIN.');
        if (pw.length < 8) return cfErr('The password must be at least 8 characters.');
        cfm.hidden = false; cfm.className = 'banner ok'; cfm.textContent = 'Setting up… please wait.'; b.disabled = true;
        setSess({});
        try { keepTokens(await authCall('signup', { email: ce, password: pw }), ce); } catch (er) { if (!/registered|exists/i.test(er.message)) throw er; keepTokens(await authCall('token?grant_type=password', { email: ce, password: pw }), ce); }
        if (!sess.token) { setSess({}); return toast('Check your email to confirm the address, then sign in.'); }
        var claimed = false; try { claimed = await api('rpc/clt_claim', { method: 'POST', body: { pin: cp } }); } catch (er2) { setSess({}); throw er2; }
        var boot = false;
        if (!claimed) { try { await api('clt_members', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: { email: ce, role: 'admin', claimed_at: nowIso() } }); boot = true; } catch (er3) { } }
        if (!claimed && !boot) { setSess({}); return toast('That email and PIN do not match the administrator\'s list. Ask the administrator to add you or set a new PIN.'); }
        await cloudPull(true);
        var me2 = st.users.filter(function (x) { return (x.email || '').toLowerCase() === ce; })[0];
        if (!me2 && boot) { var la = st.users.filter(function (x) { return x.role === 'admin' && !x.email; })[0]; if (la) { la.email = ce; touch(la); me2 = la; } else { me2 = touch({ id: uid('u'), name: fn, empNo: '', dept: '', position: '', role: 'admin', wa: '', email: ce, pinHash: '' }); st.users.push(me2); } me2.pinHash = await sha(me2.id + ':' + cp); save(); }
        if (!me2) { setSess({}); return toast('Your PIN is accepted, but your People record has no email yet. Ask the administrator.'); }
        setSess(Object.assign({}, sess, { uid: me2.id })); toast(boot ? 'You are the first administrator. Add your people and give each one a PIN.' : 'Welcome — you can now sign in with your email and password on any device.'); view = boot ? 'people' : 'home'; go('#' + view); render();
      } else if (a === 'signout') { setSess({}); view = 'home'; go('#home'); render(); }
      else if (a === 'open') { openIns(id); }
      else if (a === 'close') { closeModal(); }
      else if (a === 'flt') { flt = b.dataset.f; render(); }
      else if (a === 'toggleall') { sub.all = b.checked; render(); }
      else if (a === 'period') { sub.period = b.dataset.p; render(); }
      else if (a === 'issue') {
        var t = $('#n_title').value.trim(), ex = $('#n_exec').value, due = $('#n_due').value, sd = $('#n_std').value.trim(), miss = [];
        ['n_title', 'n_exec', 'n_due', 'n_std'].forEach(function (k) { $('#' + k).classList.remove('bad'); });
        if (!t) miss.push(['n_title', 'the instruction (what)']); if (!ex) miss.push(['n_exec', 'the executor (who)']); if (!due) miss.push(['n_due', 'the due date and time']); if (!sd) miss.push(['n_std', 'the standard (to what standard)']);
        if (due && new Date(due) < new Date(Date.now() - 6e4)) miss.push(['n_due', 'a due time that is not in the past']);
        if (miss.length) { miss.forEach(function (m) { $('#' + m[0]).classList.add('bad'); }); var nm = $('#n_msg'); nm.hidden = false; nm.textContent = 'Still needed: ' + miss.map(function (m) { return m[1]; }).join(', ') + '.'; $('#' + miss[0][0]).focus(); return; }
        st.seq = (st.seq || 0) + 1; var ni = { id: uid('i'), no: 'CLI-' + String(st.seq).padStart(4, '0'), title: t, detail: $('#n_detail').value.trim(), standard: $('#n_std').value.trim(), priority: $('#n_pri').value, giverId: u.id, execId: ex, dept: (user(ex) || {}).dept || '', issuedAt: nowIso(), dueAt: new Date(due).toISOString(), status: 'Issued', log: [] };
        log(ni, 'Issued to ' + uname(ex)); st.ins.push(ni); lastView = null; view = 'dash'; flt = 'open'; go('#dash'); refreshModal(ni.id, [[ex, 'issue', 'executor']]);
      } else if (a === 'ack') {
        var rb = $('#m_rb').value.trim(); if (rb.length < 5) return toast('Please read the instruction back in your own words');
        i.readback = rb; i.ackAt = nowIso(); i.status = 'Acknowledged'; log(i, 'Read back / acknowledged'); refreshModal(i.id, [[i.giverId, 'ack', 'giver']]);
      } else if (a === 'rbok') {
        i.readbackOk = b.dataset.v === '1'; log(i, i.readbackOk ? 'Read-back confirmed correct' : 'Read-back NOT correct — re-briefed'); if (!i.readbackOk) { i.status = 'Issued'; i.readback = ''; i.ackAt = null; } refreshModal(i.id, i.readbackOk ? null : [[i.execId, 'issue', 'executor (re-brief)']]);
      } else if (a === 'escform') {
        var r = prompt('Why can the instruction not be completed as given? (the giver will be asked for direction)'); if (!r) return;
        i.escalation = r; i.escalatedAt = nowIso(); i.direction = ''; i.status = 'Escalated'; log(i, 'Escalated: ' + r); refreshModal(i.id, [[i.giverId, 'escalate', 'giver']]);
      } else if (a === 'direct') {
        var dr = $('#m_dir').value.trim(); if (!dr) return toast('Write the direction');
        i.direction = dr; i.dueAt = new Date($('#m_due').value).toISOString(); i.status = i.ackAt ? 'Acknowledged' : 'Issued'; log(i, 'Direction given: ' + dr); refreshModal(i.id, [[i.execId, 'issue', 'executor (new direction)']]);
      } else if (a === 'report') {
        var rp = $('#m_rep').value.trim(); if (rp.length < 5) return toast('Describe the result');
        i.report = rp; i.exceptions = $('#m_exc').value.trim(); i.reportAt = nowIso(); i.status = 'Reported'; log(i, 'Reported back as done'); refreshModal(i.id, [[i.giverId, 'report', 'giver']]);
      } else if (a === 'chase') {
        i.chased = true; i.chasedAt = nowIso(); log(i, 'Chased / reminder sent'); refreshModal(i.id, [[i.execId, 'chase', 'executor']]);
      } else if (a === 'cancel') {
        if (!confirm('Cancel ' + i.no + '? It will not count in the scores.')) return; i.status = 'Cancelled'; log(i, 'Cancelled'); refreshModal(i.id);
      } else if (a === 'rate') {
        b.parentNode.querySelectorAll('button').forEach(function (x) { x.classList.remove('on'); }); b.classList.add('on');
      } else if (a === 'verify') {
        var rt = {}; document.querySelectorAll('.rate[data-dim]').forEach(function (d) { var on = d.querySelector('button.on'); rt[d.dataset.dim] = on ? +on.dataset.n : null; });
        if (DIMS.some(function (d) { return !rt[d[0]]; })) return toast('Rate all four dimensions');
        rt.overall = overall(rt); var low = DIMS.some(function (d) { return rt[d[0]] <= 2; }); var rem = $('#m_rem').value.trim();
        if (low && !rem) return toast('A rating of 2 or less needs a remedial action');
        i.rating = rt; i.feedback = $('#m_fb').value.trim(); i.remedial = rem; i.remedialDue = rem ? new Date($('#m_remdue').value).toISOString() : ''; i.closedAt = nowIso(); i.status = 'Closed';
        if (i.readbackOk == null) i.readbackOk = rt.ack >= 3;
        log(i, 'Verified and rated ' + rt.overall.toFixed(1) + (rem ? ' · remedial action set' : '')); refreshModal(i.id, [[i.execId, 'rated', 'executor'], [i.giverId, 'rated', 'giver (copy)']]);
      } else if (a === 'wasent') {
        if (i) { log(i, 'WhatsApp opened for ' + b.dataset.k + ' message'); save(); }
      } else if (a === 'adduser' || a === 'edituser') { userForm(id ? user(id) : null); }
      else if (a === 'saveuser') { await saveUser(id); }
      else if (a === 'typegrid') { typeGrid(); }
      else if (a === 'gridrow') { var tb = $('#gridBody'); tb.insertAdjacentHTML('beforeend', gridRow()); tb.lastElementChild.querySelector('input').focus(); }
      else if (a === 'savegrid') {
        var list = [].map.call(document.querySelectorAll('#gridBody tr'), function (tr) { var o = {}; [].forEach.call(tr.querySelectorAll('[data-f]'), function (x) { o[x.dataset.f] = x.value.trim(); }); return o; }).filter(function (o) { return o.name; });
        if (!list.length) return toast('Type at least one name');
        var rg = mergeEmployees(list, 'typed'); save(); applyPins(); (async function () { for (var q = 0; q < st.users.length; q++) if (st.users[q].email) await memberUpsert(st.users[q]); })(); $('#modal').hidden = true; render(); toast(rg.added + ' added, ' + rg.updated + ' updated. Set PINs for supervisors under Edit.');
      }
      else if (a === 'deluser') { if (confirm('Remove this person? Their instructions stay in the history.')) { var du = user(id); st.users = st.users.filter(function (x) { return x.id !== id; }); save(); if (du && du.email) memberDelete(du.email); $('#modal').hidden = true; render(); } }
      else if (a === 'saveorg') { st.org.name = $('#s_org').value.trim() || 'Azapak'; st.org.site = $('#s_site').value.trim(); save(); toast('Saved'); }
      else if (a === 'savecloud') { st.settings.cloud = { url: $('#s_url').value.trim() || CLOUD.url, key: $('#s_key').value.trim() || CLOUD.key }; save(true); toast('Cloud settings saved. Sign out and sign in with your email to connect.'); render(); }
      else if (a === 'syncmembers') { var nM = 0; for (var q = 0; q < st.users.length; q++) { if (st.users[q].email) { await memberUpsert(st.users[q]); nM++; } } toast(nM + ' people with an email sent to the cloud member list. Set a PIN for anyone who has not signed in yet.'); }
      else if (a === 'backup') { download('azapak-closed-loop-backup-' + nowIso().slice(0, 10) + '.json', JSON.stringify(st, null, 1), 'application/json'); }
      else if (a === 'csv') { exportCsv(b.dataset.k, b.dataset.p); }
    } catch (err) { toast(err.message || String(err)); var fm = $('#cf_msg'); if (a === 'cloudfirst' && fm) { fm.hidden = false; fm.className = 'banner'; fm.textContent = err.message || String(err); } }
    if (b && b.disabled && b.isConnected) b.disabled = false;
  });
  $('#modal').addEventListener('click', function (e) { if (e.target.id === 'modal') closeModal(); });

  function userForm(u) {
    u = u || { role: 'employee' };
    $('#modal-body').innerHTML = '<h2 style="color:var(--g);margin-top:0">' + (u.id ? 'Edit ' + esc(u.name) : 'Add person') + '</h2><div class="row"><div><label>Full name</label><input id="u_name" value="' + esc(u.name) + '"></div><div><label>Employee no.</label><input id="u_no" value="' + esc(u.empNo) + '"></div></div><div class="row"><div><label>Department</label><input id="u_dept" value="' + esc(u.dept) + '"></div><div><label>Position</label><input id="u_pos" value="' + esc(u.position) + '"></div></div>' +
      '<div class="row"><div><label>Role</label><select id="u_role">' + ROLES.map(function (r) { return '<option value="' + r[0] + '"' + (u.role === r[0] ? ' selected' : '') + '>' + r[1] + '</option>'; }).join('') + '</select></div><div><label>WhatsApp number</label><input id="u_wa" value="' + esc(u.wa) + '" placeholder="082 123 4567"></div></div>' +
      '<div class="row"><div><label>Email (for cloud sign-in)</label><input id="u_email" value="' + esc(u.email) + '"></div><div><label>' + (u.pinHash ? 'New PIN (leave empty to keep)' : 'PIN (4–8 digits)') + '</label><input id="u_pin" type="password" inputmode="numeric" autocomplete="new-password"></div></div>' +
      '<div style="margin-top:12px;display:flex;gap:8px"><button class="btn" data-a="saveuser" data-id="' + (u.id || '') + '">Save</button><button class="btn o" data-a="close">Close</button>' + (u.id && u.id !== (me() || {}).id ? '<button class="btn red" data-a="deluser" data-id="' + u.id + '">Remove</button>' : '') + '</div>';
    $('#modal').hidden = false;
  }
  function gridRow() {
    var c = 'style="padding:5px 6px;font-size:13px"';
    return '<tr><td><input data-f="name" ' + c + ' placeholder="Full name"></td><td><input data-f="empNo" ' + c + '></td><td><input data-f="dept" ' + c + '></td><td><input data-f="position" ' + c + '></td><td><select data-f="role" ' + c + '><option value="employee">Employee</option><option value="supervisor">Supervisor</option><option value="admin">Administrator</option></select></td><td><input data-f="wa" ' + c + ' placeholder="082…"></td><td><input data-f="email" type="email" ' + c + '></td><td><input data-f="pin" inputmode="numeric" ' + c + ' placeholder="4–8 digits"></td></tr>';
  }
  function typeGrid() {
    var rows = ''; for (var k = 0; k < 6; k++) rows += gridRow();
    $('#modal-body').innerHTML = '<h2 style="color:var(--g);margin-top:0">✍ Type employee details</h2><div class="muted">Type one person per row. Empty rows are skipped. An existing person (same employee number or name) is updated, not duplicated.</div>' +
      '<div class="tw" style="margin-top:8px"><table><thead><tr><th>Name</th><th>Emp. no.</th><th>Department</th><th>Position</th><th>Role</th><th>WhatsApp</th><th>Email (cloud sign-in)</th><th>PIN</th></tr></thead><tbody id="gridBody">' + rows + '</tbody></table></div>' +
      '<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn o" data-a="gridrow">➕ Another row</button><button class="btn" data-a="savegrid">Save all</button><button class="btn o" data-a="close">Close</button></div>';
    $('#modal').hidden = false;
  }
  async function saveUser(id) {
    var nm = $('#u_name').value.trim(); if (!nm) return toast('Name is required');
    var u = id ? user(id) : { id: uid('u'), pinHash: '' }; var pin = $('#u_pin').value.trim();
    if (pin && !/^\d{4,8}$/.test(pin)) return toast('PIN must be 4–8 digits');
    Object.assign(u, { name: nm, empNo: $('#u_no').value.trim(), dept: $('#u_dept').value.trim(), position: $('#u_pos').value.trim(), role: $('#u_role').value, wa: $('#u_wa').value.trim(), email: $('#u_email').value.trim() });
    if (pin) u.pinHash = await sha(u.id + ':' + pin);
    touch(u); if (!id) st.users.push(u); save(); await memberUpsert(u, pin); $('#modal').hidden = true; render(); toast(cloudOn() && u.email ? (pin ? 'Saved. ' + u.name.split(' ')[0] + ' can now set up on any device with this email and PIN.' : 'Saved. Set a PIN so ' + u.name.split(' ')[0] + ' can set up the cloud sign-in.') : 'Saved');
  }

  /* ---------- CSV ---------- */
  function parseCsv(text) {
    var rows = [], row = [], f = '', q = false; text = text.replace(/^﻿/, '');
    var sep = (text.split('\n')[0].split(';').length > text.split('\n')[0].split(',').length) ? ';' : ',';
    for (var k = 0; k < text.length; k++) {
      var c = text[k];
      if (q) { if (c === '"') { if (text[k + 1] === '"') { f += '"'; k++; } else q = false; } else f += c; }
      else if (c === '"') q = true; else if (c === sep) { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c;
    }
    if (f || row.length) { row.push(f); rows.push(row); }
    if (!rows.length) return [];
    var hd = rows[0].map(function (h) { return h.trim().toLowerCase(); });
    function col(re) { for (var x = 0; x < hd.length; x++) if (re.test(hd[x])) return x; return -1; }
    var C = { name: col(/^(full )?name|employee name|surname/), empNo: col(/emp|staff|number|no\.?$/), dept: col(/dep/), position: col(/position|job|title|designation/), role: col(/role|access/), wa: col(/whats|cell|mobile|phone/), email: col(/mail/), pin: col(/pin/) };
    return rows.slice(1).filter(function (r) { return r.join('').trim(); }).map(function (r) { var o = {}; Object.keys(C).forEach(function (k) { o[k] = C[k] >= 0 ? (r[C[k]] || '').trim() : ''; }); return o; });
  }
  function csvQ(v) { v = v == null ? '' : String(v); return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function download(name, text, type) { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
  function exportCsv(k, P) {
    var rows;
    if (k === 'exec') rows = [['Name', 'Emp no', 'Department', 'Instructions', 'Closed', 'Overdue', 'Read-back %', 'Read-back accurate %', 'On time %', 'Reported without chasing %', 'Avg report time h', 'Escalations', 'Ack', 'Time', 'Report', 'Outcome', 'Closed-loop score']].concat(execScores(P).map(function (s) { return [s.name, s.empNo, s.dept, s.n, s.closed, s.overdue, s.ackRate, s.readbackAcc, s.onTime, s.closure, s.avgReportH, s.escalations, sc1(s.ack), sc1(s.time), sc1(s.report), sc1(s.outcome), sc1(s.score)]; }));
    else if (k === 'giver') rows = [['Giver', 'Department', 'Issued', 'Closed', 'Awaiting verification', 'Overdue open', 'Verified within 24h %', 'Remedial actions']].concat(giverScores(P).map(function (s) { return [s.name, s.dept, s.issued, s.closed, s.awaitingVerify, s.overdueOpen, s.verify24, s.remedials]; }));
    else rows = [['No', 'Instruction', 'Standard', 'Priority', 'Given by', 'Executor', 'Issued', 'Due', 'Status', 'Read back at', 'Reported at', 'Chased', 'Ack', 'Time', 'Report', 'Outcome', 'Overall', 'Remedial action']].concat(st.ins.filter(function (i) { return inPeriod(i, P); }).map(function (i) { var r = i.rating || {}; return [i.no, i.title, i.standard, i.priority, uname(i.giverId), uname(i.execId), i.issuedAt, i.dueAt, i.status, i.ackAt || '', i.reportAt || '', i.chased ? 'yes' : '', r.ack || '', r.time || '', r.report || '', r.outcome || '', r.overall != null ? r.overall.toFixed(2) : '', i.remedial || '']; }));
    download('azapak-closed-loop-' + k + '-' + P + '.csv', '﻿' + rows.map(function (r) { return r.map(csvQ).join(','); }).join('\r\n'), 'text/csv');
  }

  /* ---------- start ---------- */
  window.AzapakCLT = { state: function () { return st; }, execScores: execScores, giverScores: giverScores, parseCsv: parseCsv, mergeEmployees: mergeEmployees, suggest: suggest, waUrl: waUrl };
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () { });
  route();
  if (hubOk) { window.parent.postMessage({ src: 'azapak-clt', type: 'ready' }, '*'); postToHub(); }
  cloudPull();
})();
