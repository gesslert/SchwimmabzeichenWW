'use strict';

/* ======================================================================
   Datenhaltung (lokal im Browser, localStorage)
   ====================================================================== */
const STORE_KEY = 'ww-abnahme-v1';
const $app = document.getElementById('app');
const $title = document.getElementById('pageTitle');
const $back = document.getElementById('backBtn');

let db = loadDb();
let examTab = 'c';          // 'c' = Prüflinge, 'd' = Disziplinen
let sw = null;              // Stoppuhr: { examId, discId, start, stoppedAt, finished: [] }
let swTimer = null;
let wakeLock = null;

function loadDb() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (d && Array.isArray(d.exams)) { d.settings = d.settings || {}; return d; }
    }
  } catch (e) { /* leer starten */ }
  return { settings: { examiner: '' }, exams: [] };
}

function saveDb() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(db)); }
  catch (e) { toast('Speichern fehlgeschlagen – Speicher voll oder blockiert.'); }
}

// Browser bitten, die Daten nicht automatisch zu löschen
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* ======================================================================
   Hilfsfunktionen
   ====================================================================== */
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g,
  (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const range = (n) => Array.from({ length: n }, (_, i) => i);

function today() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}
function fmtDate(iso, short) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return short ? `${d}.${m}.${y.slice(2)}` : `${d}.${m}.${y}`;
}
function fmtTime(sec, tenths = true) {
  if (sec == null) return '';
  sec = Math.round(sec * 10) / 10;
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  const ss = tenths ? s.toFixed(1).padStart(4, '0') : String(Math.floor(s)).padStart(2, '0');
  return `${m}:${ss}`;
}
function parseTime(str) {
  str = String(str || '').trim().replace(',', '.');
  if (!str) return null;
  let sec;
  if (str.includes(':')) {
    const [m, s] = str.split(':');
    sec = parseInt(m, 10) * 60 + parseFloat(s || '0');
  } else {
    sec = parseFloat(str);
  }
  return isFinite(sec) && sec >= 0 ? Math.round(sec * 10) / 10 : null;
}
function ageAt(birth, at) {
  if (!birth) return null;
  const b = new Date(birth), a = new Date(at || today());
  let age = a.getFullYear() - b.getFullYear();
  if (a.getMonth() < b.getMonth() || (a.getMonth() === b.getMonth() && a.getDate() < b.getDate())) age--;
  return age;
}
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, 2600);
}
// Eigener Bestätigungsdialog – window.confirm() wird in installierten PWAs/WebViews teils unterdrückt.
function ask(message, okLabel = 'OK', danger = false) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
      <p>${esc(message)}</p>
      <div class="row"><button class="btn grow" data-r="0">Abbrechen</button>
        <button class="btn grow ${danger ? 'primary' : 'blue'}" data-r="1">${esc(okLabel)}</button></div></div>`;
    wrap.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-r]');
      if (!btn && e.target !== wrap) return;
      wrap.remove();
      resolve(!!btn && btn.dataset.r === '1');
    });
    document.body.appendChild(wrap);
    wrap.querySelector('[data-r="1"]').focus();
  });
}
const buzz = () =>{ if (navigator.vibrate) navigator.vibrate(15); };
const fullName = (c) => [c.vorname, c.name].filter(Boolean).join(' ') || 'Ohne Namen';

const getExam = (id) => db.exams.find((e) => e.id === id);
const getCand = (ex, id) => ex && ex.candidates.find((c) => c.id === id);
const getDisc = (b, id) => b.disciplines.find((d) => d.id === id);

/* ---------- Prüfungsstatus ---------- */
const isOk = (c, d) => !!(c.results[d.id] && c.results[d.id].ok);
const countOk = (c, b) => b.disciplines.filter((d) => isOk(c, d)).length;
const discsOf = (b, group) => (group ? b.disciplines.filter((d) => d.group === group) : b.disciplines);
const groupDone = (c, b, group) => discsOf(b, group).every((d) => isOk(c, d));

// Erreichte (Teil-)Abzeichen als { label, img }
function achievedFull(c, b) {
  if (b.groups) {
    return Object.keys(b.groups).filter((g) => groupDone(c, b, g))
      .map((g) => ({ label: b.groups[g], img: (b.groupImg && b.groupImg[g]) || b.img }));
  }
  return groupDone(c, b) ? [{ label: b.name, img: b.img }] : [];
}
const achieved = (c, b) => achievedFull(c, b).map((a) => a.label);
const achievedPills = (c, b) => achievedFull(c, b)
  .map((a) => `<span class="pill ok"><img src="${a.img}" alt="">${esc(a.label)}</span>`).join(' ');
function lastDate(c) {
  return Object.values(c.results).filter((r) => r.ok && r.date).map((r) => r.date).sort().pop() || '';
}
function examiners(c) {
  return [...new Set(Object.values(c.results).filter((r) => r.ok && (r.by || r.lic)).map(examinerLabel))].join(', ');
}
function examinerLabel(r) {
  return [r.by, r.lic ? `LS ${r.lic}` : ''].filter(Boolean).join(' ');
}

/* ---------- Ergebnisse setzen ----------
   Jedes Ergebnis trägt in "at" den Zeitpunkt der letzten Änderung. Beim Zusammenführen
   der Daten mehrerer Prüfer gewinnt pro Prüfling und Disziplin die neueste Änderung.
   Ein zurückgenommenes Ergebnis bleibt deshalb als leerer Eintrag { at } stehen. */
const hasResult = (r) => !!(r && (r.ok || r.time != null || r.note));
const hasAnyResult = (c) => Object.values(c.results).some(hasResult);
function tidyResult(c, d) {
  const r = c.results[d.id];
  if (r && !hasResult(r)) c.results[d.id] = { at: r.at || Date.now() };
}
function setOk(c, d, ok) {
  const r = c.results[d.id] || {};
  if (ok) { r.ok = true; r.date = today(); r.by = db.settings.examiner || ''; r.lic = db.settings.license || ''; }
  else { r.ok = false; delete r.date; delete r.by; delete r.lic; }
  r.at = Date.now();
  c.results[d.id] = r;
  tidyResult(c, d);
}
function setTime(c, d, sec) {
  const r = c.results[d.id] || {};
  if (sec == null) {
    delete r.time;
    r.at = Date.now();
    c.results[d.id] = r;
    tidyResult(c, d);
    return;
  }
  r.time = sec;
  c.results[d.id] = r;
  setOk(c, d, !d.limit || sec <= d.limit);
  c.results[d.id].time = sec;
}

/* ======================================================================
   Router
   ====================================================================== */
function render() {
  const p = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  let view;
  const ex = p[0] === 'exam' ? getExam(p[1]) : null;
  const b = ex ? badgeById(ex.badgeId) : null;

  if (p[0] === 'new') view = viewExamForm(null, badgeById(p[1]) ? p[1] : null);
  else if (p[0] === 'settings') view = viewSettings();
  else if (p[0] === 'info') view = badgeById(p[1]) ? viewBadgeInfo(badgeById(p[1])) : viewHome('badges');
  else if (ex && b) {
    if (p[2] === 'edit') view = viewExamForm(ex);
    else if (p[2] === 'add') view = viewAddCandidates(ex);
    else if (p[2] === 'print') view = viewPrint(ex, b);
    else if (p[2] === 'c' && getCand(ex, p[3])) view = viewCandidate(ex, b, getCand(ex, p[3]));
    else if (p[2] === 'd' && getDisc(b, p[3])) view = viewDiscipline(ex, b, getDisc(b, p[3]));
    else view = viewExam(ex, b);
  } else view = viewHome('exams');

  $title.textContent = view.title;
  document.title = view.title === 'Abzeichen-Abnahme' ? 'Abzeichen-Abnahme' : `${view.title} – Abnahme`;
  $back.hidden = !view.back;
  $back.onclick = () => { location.hash = view.back; };
  $app.innerHTML = view.html;
  updateStopwatchDisplay();
}

window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

/* ======================================================================
   Ansichten
   ====================================================================== */
function viewHome(tab) {
  const exams = db.exams.filter((e) => badgeById(e.badgeId))
    .sort((a, b) => (b.von || '').localeCompare(a.von || '') || b.created - a.created);
  let html = '';
  if (!db.settings.examiner) {
    html += `<div class="card"><b>Willkommen!</b>
      <p class="small muted">Trage zuerst deinen Namen als Prüfer:in ein – er wird bei jeder abgehakten Disziplin gespeichert und in die Liste übernommen.</p>
      <a class="btn blue" href="#/settings">Prüfernamen eintragen</a></div>`;
  }
  html += `<div class="tabs">
    <button class="${tab === 'exams' ? 'active' : ''}" data-act="homeTab" data-to="#/">Prüfungen (${exams.length})</button>
    <button class="${tab === 'badges' ? 'active' : ''}" data-act="homeTab" data-to="#/info">Abzeichen (${BADGES.length})</button>
  </div>`;
  html += tab === 'badges' ? homeBadges() : homeExams(exams);
  return { title: 'Abzeichen-Abnahme', html };
}

function homeExams(exams) {
  let html = '';
  if (!exams.length) {
    html += `<div class="empty">Noch keine Prüfungen angelegt.<br>Wähle im Tab <a href="#/info" data-act="homeTab" data-to="#/info">„Abzeichen“</a> ein Abzeichen und tippe auf „+ Prüfung“.</div>`;
  } else {
    html += `<div class="list">${exams.map((ex) => {
      const b = badgeById(ex.badgeId);
      const done = ex.candidates.filter((c) => achieved(c, b).length).length;
      return `<a class="item" href="#/exam/${ex.id}">
        <img class="badge-img" src="${b.img}" alt="">
        <div class="grow"><div class="title">${esc(b.name)}</div>
          <div class="sub">${esc(ex.ort || 'ohne Ort')} · ${fmtDate(ex.von)} · ${ex.candidates.length} Prüfling(e)</div></div>
        <span class="pill ${done && done === ex.candidates.length ? 'ok' : ''}">${done}/${ex.candidates.length}</span>
        <span class="chev">›</span></a>`;
    }).join('')}</div>`;
  }
  html += `<div style="margin-top:12px">${importButton('📥 Prüfung von anderem Prüfer einspielen')}</div>`;
  return html;
}

/* ---------- Abzeichen: nachschlagen und Prüfung starten ---------- */
function badgeReqSummary(b) {
  const parts = [`${b.disciplines.length} Disziplinen`];
  parts.push(b.minAge ? `ab ${b.minAge} Jahren` : 'kein Mindestalter');
  return parts.join(' · ');
}

function homeBadges() {
  return `<p class="small muted" style="margin:0 4px 8px">Antippen zeigt Disziplinen und Voraussetzungen, „+ Prüfung“ legt direkt eine neue Prüfung an.</p>
    <div class="list">${BADGES.map((b) => `<div class="item split">
      <a class="row grow item-link" href="#/info/${b.id}">
        <img class="badge-img" src="${b.img}" alt="">
        <div class="grow"><div class="title">${esc(b.name)}</div>
          <div class="sub">${esc(badgeReqSummary(b))}</div></div></a>
      <a class="btn primary sm" href="#/new/${b.id}" aria-label="Neue Prüfung: ${esc(b.name)}">+ Prüfung</a></div>`).join('')}</div>`;
}

function viewBadgeInfo(b) {
  const timed = b.disciplines.filter((d) => d.limit).length;
  let html = `<div class="card">
    <div class="row"><img class="badge-img lg" src="${b.img}" alt="">
      <div class="grow"><b>${esc(b.name)}</b>
        <div class="small muted">${esc(b.title)}</div></div></div>
    <div class="row wrap" style="margin-top:12px">
      <span class="pill ${b.minAge ? 'bad' : ''}">${b.minAge ? `Mindestalter ${b.minAge} Jahre` : 'Kein Mindestalter'}</span>
      <span class="pill">${b.disciplines.length} Disziplinen</span>
      ${timed ? `<span class="pill">⏱ ${timed} mit Zeitvorgabe</span>` : ''}
    </div>
    <p class="small muted" style="margin-bottom:0">Für das Abzeichen müssen alle Disziplinen${b.groups ? ' des jeweiligen Teilabzeichens' : ''} erfüllt werden.</p>
  </div>`;

  const groups = b.groups ? Object.keys(b.groups) : [null];
  groups.forEach((g) => {
    if (g) html += `<div class="section-title">${esc(b.groups[g])}</div>`;
    html += `<div class="list">${discsOf(b, g).map((d) => `<div class="item" style="cursor:default;align-items:flex-start">
        <span class="muted small" style="width:20px;padding-top:2px">${b.disciplines.indexOf(d) + 1}</span>
        <div class="grow"><div class="title">${esc(d.label)}</div>
          <div class="sub">${esc(d.text)}</div>
          ${d.limit ? `<div style="margin-top:6px"><span class="pill">⏱ max. ${fmtTime(d.limit, false)} min</span></div>` : ''}</div></div>`).join('')}</div>`;
  });
  html += `<a class="btn primary block" style="margin-top:16px" href="#/new/${b.id}">Prüfung für dieses Abzeichen anlegen</a>`;
  return { title: b.name, back: '#/info', html };
}

function viewExamForm(ex, presetBadge) {
  const isNew = !ex;
  const e = ex || { badgeId: presetBadge || BADGES[0].id, ort: '', von: today(), bis: '', nr: '',
    leiter: db.settings.examiner || '', leiterLic: db.settings.license || '' };
  const locked = ex && ex.candidates.some(hasAnyResult);
  let html = `<div class="card">
    <div class="field"><span class="small muted">Abzeichen</span>
      <input type="hidden" id="f_badge" value="${esc(e.badgeId)}" ${locked ? 'disabled' : ''}>
      <div class="badge-grid">
        ${BADGES.filter((b) => !locked || b.id === e.badgeId).map((b) => `<button type="button"
          class="badge-tile ${b.id === e.badgeId ? 'active' : ''}" data-act="pickBadge" data-badge="${b.id}" ${locked ? 'disabled' : ''}>
          <img src="${b.img}" alt=""><span>${esc(b.name)}</span></button>`).join('')}
      </div></div>
    ${locked ? '<p class="small muted">Das Abzeichen kann nicht mehr geändert werden, weil bereits Ergebnisse erfasst sind.</p>' : ''}
    <label class="field"><span>Prüfungsort / Lehrgangsort</span>
      <input type="text" id="f_ort" value="${esc(e.ort)}" placeholder="z.B. Hallenbad Musterstadt"></label>
    <div class="grid2">
      <label class="field"><span>Datum / Lehrgang von</span><input type="date" id="f_von" value="${esc(e.von)}"></label>
      <label class="field"><span>Lehrgang bis (optional)</span><input type="date" id="f_bis" value="${esc(e.bis)}"></label>
    </div>
    <div class="grid2">
      <label class="field"><span>Karten- / Lehrgangsnummer</span><input type="text" id="f_nr" value="${esc(e.nr)}"></label>
      <label class="field"><span>Lehrgangsleiter:in</span><input type="text" id="f_leiter" value="${esc(e.leiter)}"></label>
    </div>
    <label class="field"><span>Lehrscheinnummer Lehrgangsleiter:in</span><input type="text" id="f_leiterLic" value="${esc(e.leiterLic)}"></label>
    <button class="btn primary block" data-act="saveExam" data-exam="${ex ? ex.id : ''}">${isNew ? 'Prüfung anlegen' : 'Speichern'}</button>
  </div>`;
  if (!isNew) html += `<button class="btn danger block" data-act="deleteExam" data-exam="${ex.id}">Prüfung löschen</button>`;
  return { title: isNew ? 'Neue Prüfung' : 'Prüfung bearbeiten', back: isNew ? (presetBadge ? `#/info/${presetBadge}` : '#/info') : `#/exam/${ex.id}`, html };
}

function viewExam(ex, b) {
  let html = `<div class="card">
    <div class="row"><img class="badge-img lg" src="${b.img}" alt="">
      <div class="grow"><b>${esc(b.name)}</b>
        <div class="small muted">${esc(ex.ort || 'ohne Ort')} · ${fmtDate(ex.von)}${ex.bis ? ' – ' + fmtDate(ex.bis) : ''}${ex.nr ? ' · Nr. ' + esc(ex.nr) : ''}</div></div>
      <a class="btn" href="#/exam/${ex.id}/edit">Bearbeiten</a></div>
    <a class="btn blue block" style="margin-top:12px" href="#/exam/${ex.id}/print">Prüfungsliste / PDF</a>
  </div>`;

  if (sw && sw.examId === ex.id && !sw.stoppedAt) {
    const d = getDisc(b, sw.discId);
    html += `<a class="warn" style="display:block;text-decoration:none" href="#/exam/${ex.id}/d/${d.id}">⏱ Stoppuhr läuft: ${esc(d.label)} – öffnen</a>`;
  }

  html += `<div class="tabs">
    <button class="${examTab === 'c' ? 'active' : ''}" data-act="tab" data-tab="c">Prüflinge (${ex.candidates.length})</button>
    <button class="${examTab === 'd' ? 'active' : ''}" data-act="tab" data-tab="d">Disziplinen (${b.disciplines.length})</button>
  </div>`;

  if (examTab === 'c') {
    if (!ex.candidates.length) {
      html += `<div class="empty">Noch keine Prüflinge.<br>Tippe unten auf „+ Prüflinge“.</div>`;
    } else {
      html += `<div class="list">${ex.candidates.map((c, i) => {
        const ok = countOk(c, b), n = b.disciplines.length;
        const age = ageAt(c.birth, ex.von);
        const tooYoung = b.minAge && age != null && age < b.minAge;
        return `<a class="item" href="#/exam/${ex.id}/c/${c.id}">
          <span class="muted small" style="width:20px">${i + 1}</span>
          <div class="grow"><div class="title">${esc(c.name)}${c.vorname ? ', ' + esc(c.vorname) : ''}</div>
            <div class="sub">${ok}/${n} Disziplinen ${achievedPills(c, b)}
              ${tooYoung ? `<span class="pill bad">unter ${b.minAge} J.</span>` : ''}</div>
            <div class="progress"><i style="width:${(ok / n) * 100}%"></i></div></div>
          <span class="chev">›</span></a>`;
      }).join('')}</div>`;
    }
    html += `<a class="btn primary fab" href="#/exam/${ex.id}/add">+ Prüflinge</a>`;
  } else {
    html += `<p class="small muted" style="margin:0 4px 8px">Disziplin wählen und alle Prüflinge nacheinander abhaken – ideal am Beckenrand.</p>`;
    html += `<div class="list">${b.disciplines.map((d, i) => {
      const ok = ex.candidates.filter((c) => isOk(c, d)).length;
      const n = ex.candidates.length;
      return `<a class="item" href="#/exam/${ex.id}/d/${d.id}">
        <span class="muted small" style="width:20px">${i + 1}</span>
        <div class="grow"><div class="title">${esc(d.label)}</div>
          <div class="sub">${d.group ? esc(b.groups[d.group]) + ' · ' : ''}${d.limit ? `⏱ max. ${fmtTime(d.limit, false)}` : ''}</div></div>
        <span class="pill ${n && ok === n ? 'ok' : ''}">${ok}/${n}</span><span class="chev">›</span></a>`;
    }).join('')}</div>`;
  }

  const others = [...new Set(ex.candidates.flatMap((c) => Object.values(c.results))
    .filter((r) => r.ok && r.by && r.by !== db.settings.examiner).map((r) => r.by))];
  html += `<div class="section-title">Mehrere Prüfer:innen</div>
  <div class="card">
    <p class="small muted" style="margin-top:0">Prüfung an die anderen Prüfer:innen schicken (Messenger, Mail …). Jede:r hakt auf dem eigenen Handy ab und schickt sie zurück. Beim Einspielen werden die Ergebnisse zusammengeführt – pro Prüfling und Disziplin gilt die neueste Änderung. Funktioniert ohne Internet im Bad; nur zum Verschicken braucht es kurz Netz.</p>
    ${others.length ? `<p class="small" style="margin-top:0">Ergebnisse auch von: ${esc(others.join(', '))}</p>` : ''}
    <div class="grid2">
      <button class="btn" data-act="shareExam" data-exam="${ex.id}">📤 Senden</button>
      ${importButton('📥 Einspielen', 'btn')}
    </div>
  </div>`;
  return { title: b.name, back: '#/', html };
}

function viewAddCandidates(ex) {
  const b = badgeById(ex.badgeId);
  const html = `<div class="card">
    <div class="section-title" style="margin-top:0">Einzeln hinzufügen</div>
    <div class="grid2">
      <label class="field"><span>Nachname</span><input type="text" id="c_name" autocomplete="off" autocapitalize="words"></label>
      <label class="field"><span>Vorname</span><input type="text" id="c_vorname" autocomplete="off" autocapitalize="words"></label>
    </div>
    <label class="field"><span>Geburtsdatum ${b.minAge ? `(Mindestalter ${b.minAge} Jahre)` : '(optional)'}</span><input type="date" id="c_birth"></label>
    <button class="btn primary block" data-act="addOne" data-exam="${ex.id}">Hinzufügen</button>
  </div>
  <div class="card">
    <div class="section-title" style="margin-top:0">Mehrere auf einmal</div>
    <p class="small muted">Eine Person pro Zeile, z.B. „Mustermann, Max“ oder „Max Mustermann“.</p>
    <textarea id="c_bulk" placeholder="Mustermann, Max&#10;Musterfrau, Erika"></textarea>
    <button class="btn block" style="margin-top:10px" data-act="addBulk" data-exam="${ex.id}">Alle hinzufügen</button>
  </div>
  <p class="small muted" style="margin:0 4px">Bereits erfasst: ${ex.candidates.length}</p>
  <a class="btn blue block" style="margin-top:12px" href="#/exam/${ex.id}">Fertig</a>`;
  return { title: 'Prüflinge hinzufügen', back: `#/exam/${ex.id}`, html };
}

function resultLine(r, d) {
  if (!r) return '';
  const parts = [];
  if (r.time != null) parts.push(`<span class="time-tag ${d.limit && r.time > d.limit ? 'over' : 'under'}">${fmtTime(r.time)}</span>`);
  if (r.ok) parts.push(`✓ ${fmtDate(r.date)}${r.by || r.lic ? ' · ' + esc(examinerLabel(r)) : ''}`);
  else if (r.time != null && d.limit && r.time > d.limit) parts.push('Zeit überschritten');
  return parts.join(' · ');
}

function checkBtn(ex, c, d) {
  const r = c.results[d.id];
  const fail = r && !r.ok && r.time != null && d.limit && r.time > d.limit;
  return `<button class="check ${r && r.ok ? 'on' : ''} ${fail ? 'fail' : ''}" aria-label="bestanden umschalten"
    data-act="toggle" data-exam="${ex.id}" data-cand="${c.id}" data-disc="${d.id}">${fail ? '✗' : '✓'}</button>`;
}

function viewCandidate(ex, b, c) {
  const age = ageAt(c.birth, ex.von);
  const ds = `data-exam="${ex.id}" data-cand="${c.id}"`;
  let html = '';
  if (b.minAge && age != null && age < b.minAge) {
    html += `<div class="warn">Achtung: ${age} Jahre am Prüfungstag – Mindestalter für ${esc(b.name)} ist ${b.minAge} Jahre.</div>`;
  }
  html += `<div class="card">
    <div class="grid2">
      <label class="field"><span>Nachname</span><input type="text" value="${esc(c.name)}" data-change="cand" data-field="name" ${ds}></label>
      <label class="field"><span>Vorname</span><input type="text" value="${esc(c.vorname)}" data-change="cand" data-field="vorname" ${ds}></label>
    </div>
    <label class="field"><span>Geburtsdatum${age != null ? ` (${age} Jahre am Prüfungstag)` : ''}</span>
      <input type="date" value="${esc(c.birth)}" data-change="cand" data-field="birth" ${ds}></label>
    ${b.family === 'drsa' ? `<div class="grid2">
      <label class="field"><span>Prüfungskarte erhalten am</span><input type="date" value="${esc(c.cardReceived)}" data-change="cand" data-field="cardReceived" ${ds}></label>
      <label class="field"><span>Prüfungskarte eingereicht am</span><input type="date" value="${esc(c.cardSubmitted)}" data-change="cand" data-field="cardSubmitted" ${ds}></label>
    </div>` : ''}
    <div class="row wrap">${countOk(c, b)}/${b.disciplines.length} Disziplinen
      ${achievedPills(c, b)}</div>
  </div>`;

  html += `<div class="section-title">Disziplinen</div><div class="list">`;
  b.disciplines.forEach((d, i) => {
    const r = c.results[d.id];
    html += `<div class="item ${r && r.ok ? 'done' : ''}">
      ${checkBtn(ex, c, d)}
      <div class="grow">
        <details><summary class="title">${i + 1}. ${esc(d.label)}</summary><div class="desc muted">${esc(d.text)}</div></details>
        <div class="sub">${resultLine(r, d)}</div>
        ${d.limit || d.recordTime ? `<div class="row" style="margin-top:6px">
          <input type="text" inputmode="decimal" placeholder="Zeit m:ss" style="max-width:130px;min-height:40px"
            value="${r && r.time != null ? fmtTime(r.time) : ''}" data-change="time" data-disc="${d.id}" ${ds}>
          ${d.limit ? `<span class="small muted">max. ${fmtTime(d.limit, false)}</span>` : ''}</div>` : ''}
        ${d.note ? `<input type="text" placeholder="Welches Rettungsgerät?" style="margin-top:6px;min-height:40px"
            value="${esc(r && r.note)}" data-change="note" data-disc="${d.id}" ${ds}>` : ''}
      </div></div>`;
  });
  html += `</div>
    <button class="btn danger block" style="margin-top:16px" data-act="deleteCand" ${ds}>Prüfling entfernen</button>`;
  return { title: fullName(c), back: `#/exam/${ex.id}`, html };
}

/* ---------- Bahnenzähler (Disziplinen über 50 m) ---------- */
function laneLen() { return db.settings.lane || 25; }
function lapsNeeded(d) { return d.limit && d.dist > 50 ? Math.ceil(d.dist / laneLen()) : 0; }
function lapCounter(ex, c, d, laps) {
  const n = (sw && sw.laps && sw.laps[c.id]) || 0;
  const data = `data-exam="${ex.id}" data-cand="${c.id}" data-disc="${d.id}"`;
  return `<div class="lap-counter">
    ${n ? `<button class="lap-undo" data-act="lapUndo" ${data} aria-label="Bahn zurücknehmen">−</button>` : ''}
    <button class="finish-btn lap-btn" data-act="lap" ${data}>
      <span class="lap-count">${n}/${laps}</span><span class="lap-plus">${n === laps - 1 ? 'Ziel' : '+ Bahn'}</span></button></div>`;
}

function viewDiscipline(ex, b, d) {
  const idx = b.disciplines.indexOf(d);
  const prev = b.disciplines[idx - 1], next = b.disciplines[idx + 1];
  const mine = sw && sw.examId === ex.id && sw.discId === d.id;
  const running = mine && !sw.stoppedAt;
  const laps = lapsNeeded(d);

  let html = `<div class="card"><div class="small muted">${d.group ? esc(b.groups[d.group]) + ' · ' : ''}Disziplin ${idx + 1} von ${b.disciplines.length}</div>
    <div class="desc" style="margin-top:4px">${esc(d.text)}</div></div>`;

  if (d.limit) {
    let buttons;
    if (running) buttons = `<button class="btn primary grow" data-act="swStop">Stopp</button>`;
    else if (mine) buttons = `<button class="btn grow" data-act="swReset">Zurücksetzen</button>`;
    else buttons = `<button class="btn primary grow" data-act="swStart" data-exam="${ex.id}" data-disc="${d.id}">▶ Start (alle)</button>`;
    const other = sw && !mine && !sw.stoppedAt;
    html += `<div class="card stopwatch">
      <div id="swDisplay" class="sw-display" data-limit="${d.limit}">${mine ? fmtTime(swElapsed()) : '0:00.0'}</div>
      <div class="sw-limit">Zeitvorgabe: max. ${fmtTime(d.limit, false)} Min.</div>
      ${other ? `<div class="warn">Eine andere Stoppuhr läuft noch – Start beendet sie.</div>` : ''}
      <div class="row">${buttons}</div>
      <p class="small muted" style="margin-bottom:0">${laps
        ? `Gemeinsamer Start: bei jedem Prüfling nach jeder Bahn auf <b>+ Bahn</b> tippen (${laps} × ${laneLen()} m = ${laps * laneLen()} m). Nach der letzten Bahn wird die Zeit automatisch genommen. Bahnlänge in den <a href="#/settings">Einstellungen</a>.`
        : 'Gemeinsamer Start: bei jedem Prüfling auf <b>Ziel</b> tippen, sobald er anschlägt.'} Zeit ≤ Vorgabe wird automatisch abgehakt.</p>
    </div>`;
  }

  if (!ex.candidates.length) {
    html += `<div class="empty">Noch keine Prüflinge in dieser Prüfung.</div>`;
  } else {
    html += `<div class="list">${ex.candidates.map((c) => {
      const r = c.results[d.id];
      const finished = mine && sw.finished.includes(c.id);
      return `<div class="item ${r && r.ok ? 'done' : ''}">
        ${checkBtn(ex, c, d)}
        <div class="grow"><div class="title">${esc(c.name)}${c.vorname ? ', ' + esc(c.vorname) : ''}</div>
          <div class="sub">${resultLine(r, d)}</div></div>
        ${running && !finished ? (laps ? lapCounter(ex, c, d, laps) : `<button class="finish-btn" data-act="finish" data-exam="${ex.id}" data-cand="${c.id}" data-disc="${d.id}">Ziel</button>`) : ''}
      </div>`;
    }).join('')}</div>`;
    html += `<button class="btn block" style="margin-top:12px" data-act="allOk" data-exam="${ex.id}" data-disc="${d.id}">Alle offenen abhaken</button>`;
  }

  html += `<div class="row" style="margin-top:12px">
    ${prev ? `<a class="btn grow" href="#/exam/${ex.id}/d/${prev.id}">‹ ${idx}</a>` : '<span class="grow"></span>'}
    ${next ? `<a class="btn grow" href="#/exam/${ex.id}/d/${next.id}">${idx + 2} ›</a>` : '<span class="grow"></span>'}
  </div>`;
  return { title: `${idx + 1}. ${d.label}`, back: `#/exam/${ex.id}`, html };
}

const THEME_KEY = 'abnahme-theme';
function getTheme() {
  const t = document.documentElement.dataset.theme;
  return t === 'light' || t === 'dark' ? t : 'system';
}
function applyTheme(t) {
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
}

function viewSettings() {
  const theme = getTheme();
  const themeBtn = (v, label) => `<button class="${theme === v ? 'active' : ''}" data-act="theme" data-mode="${v}">${label}</button>`;
  const html = `<div class="section-title" style="margin-top:0">Darstellung</div>
  <div class="tabs">${themeBtn('system', 'System')}${themeBtn('light', '☀️ Hell')}${themeBtn('dark', '🌙 Dunkel')}</div>
  <div class="section-title">Prüfer:in</div>
  <div class="card">
    <label class="field"><span>Mein Name als Prüfer:in</span>
      <input type="text" value="${esc(db.settings.examiner)}" data-change="examiner" placeholder="z.B. M. Muster"></label>
    <label class="field"><span>Lehrscheinnummer</span>
      <input type="text" value="${esc(db.settings.license)}" data-change="license" placeholder="z.B. RS-12345"></label>
    <p class="small muted">Name und Lehrscheinnummer werden bei jeder abgehakten Disziplin gespeichert und erscheinen in der Liste in der Spalte „Prüfer“.</p>
  </div>
  <div class="section-title">Bahnenzähler</div>
  <div class="card">
    <label class="field"><span>Gezählte Distanz pro Bahn (m)</span>
      <input type="number" inputmode="numeric" min="5" max="100" step="5" value="${laneLen()}" data-change="lane"></label>
    <p class="small muted" style="margin-bottom:0">Bei Disziplinen über 50 m mit Zeitvorgabe zählst du statt „Ziel“ die Bahnen jedes Prüflings. Nach der letzten Bahn wird die Zeit automatisch genommen.
      Beispiel: 25 im 25-m-Becken, 50 wenn du nur jede zweite Wende (hin und zurück) zählst.</p>
  </div>
  <div class="section-title">Datensicherung</div>
  <div class="card">
    <p class="small muted" style="margin-top:0">Alle Daten liegen nur auf diesem Gerät. Sichere sie regelmäßig oder übertrage sie so auf ein anderes Gerät.</p>
    <button class="btn block" data-act="exportData">Sicherung herunterladen (.json)</button>
    <div style="margin-top:10px">${importButton('Sicherung einspielen')}</div>
  </div>
  <div class="section-title">Als App installieren</div>
  <div class="card small">In Chrome auf Android: Menü <b>⋮</b> → <b>„App installieren“</b> bzw. <b>„Zum Startbildschirm hinzufügen“</b>. Danach funktioniert die App auch ohne Internet im Schwimmbad.</div>`;
  return { title: 'Einstellungen', back: '#/', html };
}

/* ======================================================================
   Druck- / PDF-Ansicht im Layout der Prüfungs- und Gebührenlisten
   ====================================================================== */
const ROWS_PER_SHEET = 15;

function viewPrint(ex, b) {
  const pages = [];
  for (let i = 0; i < ex.candidates.length; i += ROWS_PER_SHEET) pages.push(ex.candidates.slice(i, i + ROWS_PER_SHEET));
  if (!pages.length) pages.push([]);
  const sheets = pages.map((rows, pi) => (b.family === 'dsa'
    ? sheetDsa(ex, b, rows, pi * ROWS_PER_SHEET)
    : sheetDrsa(ex, b, rows, pi * ROWS_PER_SHEET))).join('');
  const canShare = !!(navigator.canShare && window.File);
  const html = `<div class="card no-print">
      <p class="small" style="margin-top:0">Die Einträge werden in den <b>Original-Vordruck</b> geschrieben –
      ${pages.length} Seite(n) à ${ROWS_PER_SHEET} Prüflinge.
      ${pages.length === 1 && b.family === 'drsa' ? 'Das Signaturfeld bleibt für die digitale Unterschrift erhalten.' : ''}</p>
      <button class="btn primary block" data-act="pdf" data-exam="${ex.id}">PDF herunterladen</button>
      ${canShare ? `<button class="btn block" style="margin-top:10px" data-act="pdf" data-share="1" data-exam="${ex.id}">PDF teilen (Mail, Messenger …)</button>` : ''}
    </div>
    <div class="section-title no-print">Vorschau der Einträge</div>
    <div class="print-area">${sheets}</div>`;
  return { title: 'Prüfungsliste', back: `#/exam/${ex.id}`, html };
}

// Spaltenbreiten der Disziplinen nach Textlänge verteilen, Schriftgröße passend wählen.
function discLayout(discs, availMm, headMm = 40) {
  const weights = discs.map((d) => Math.max(d.text.length, 90));
  const sum = weights.reduce((a, w) => a + w, 0);
  return discs.map((d, i) => {
    const w = (availMm * weights[i]) / sum;
    const pt = Math.sqrt((w * headMm) / (0.0714 * d.text.length * 1.2));
    return { w, pt: Math.max(3.8, Math.min(7, pt)) };
  });
}
const rotTh = (text, pt) => `<th class="rot"><div style="font-size:${pt.toFixed(1)}pt">${esc(text)}</div></th>`;

function sheetDsa(ex, b, rows, offset) {
  const W = 277;
  const fixed = [8, 30, 26, 10, 17, 26];
  const lay = discLayout(b.disciplines, W - fixed.reduce((a, x) => a + x, 0));
  const cols = `<col style="width:8mm"><col style="width:30mm"><col style="width:26mm">
    ${lay.map((l) => `<col style="width:${l.w.toFixed(1)}mm">`).join('')}
    <col style="width:10mm"><col style="width:17mm"><col style="width:26mm">`;
  const groupRow = b.groups ? `<tr><th colspan="3"></th>${Object.entries(b.groups).map(([g, label]) =>
    `<th class="group-th" colspan="${discsOf(b, g).length}">${b.groupImg && b.groupImg[g] ? `<img src="${b.groupImg[g]}" alt="">` : ''}${esc(label)}</th>`).join('')}<th colspan="3"></th></tr>` : '';
  const head = `<tr>
    <th style="vertical-align:bottom">SNR</th><th style="vertical-align:bottom">Name</th><th style="vertical-align:bottom">Vorname</th>
    ${b.disciplines.map((d, i) => rotTh(d.text, lay[i].pt)).join('')}
    ${rotTh('Abgabepreis für Pass, Stoff-/Metallabzeichen u. Weiteres', 6)}
    <th style="vertical-align:bottom">Datum</th><th style="vertical-align:bottom">Prüfer</th></tr>`;
  const body = range(ROWS_PER_SHEET).map((i) => {
    const c = rows[i];
    if (!c) return `<tr><td>${offset + i + 1}</td><td></td><td></td>${b.disciplines.map(() => '<td></td>').join('')}<td></td><td></td><td></td></tr>`;
    const done = achieved(c, b).length > 0;
    return `<tr><td>${offset + i + 1}</td><td class="name">${esc(c.name)}</td><td class="name">${esc(c.vorname)}</td>
      ${b.disciplines.map((d) => {
        const r = c.results[d.id];
        if (!r || !r.ok) return '<td></td>';
        return `<td>${d.recordTime && r.time != null ? fmtTime(r.time, false) : '✓'}</td>`;
      }).join('')}
      <td></td><td>${done ? fmtDate(lastDate(c), true) : ''}</td><td style="font-size:5.5pt;line-height:1.1;text-align:left">${done ? esc(examiners(c)) : ''}</td></tr>`;
  }).join('');
  return `<section class="sheet">
    <div class="head">
      <div class="meta"><b>Wasserwacht</b><br>Prüfungs- und Gebührenkarte Nr.: <b>${esc(ex.nr)}</b><br>Prüfungsort: <b>${esc(ex.ort)}</b></div>
      <div><h2>Deutscher Schwimmpass – Prüfungs- und Gebührenkarte</h2></div>
      <div class="badge-box"><img src="${b.img}" alt=""><div>${esc(b.name)}</div></div>
    </div>
    <table><colgroup>${cols}</colgroup><thead>${groupRow}${head}</thead><tbody>${body}</tbody></table>
    <div class="sum">Gesamtbetrag € ________</div>
    <div class="foot"><div class="stamp">Stempel der ausgebenden Ortsgruppe</div></div>
  </section>`;
}

function sheetDrsa(ex, b, rows, offset) {
  const W = b.portrait ? 190 : 277;
  const admin = [
    ['Prüfungskarte erhalten am:', 11], ['Prüfungskarte eingereicht am:', 11],
    ['Handbuch Rettungsschwimmen', 6], ['Lehrbuch Rettungsschwimmen', 6], ['Urkunde und Abzeichen', 6], ['Bezahlt Euro', 8],
  ];
  const nameW = b.portrait ? 38 : 42;
  const fixed = 8 + nameW + admin.reduce((a, x) => a + x[1], 0);
  const lay = discLayout(b.disciplines, W - fixed);
  const n = b.disciplines.length;
  const cols = `<col style="width:8mm"><col style="width:${nameW}mm">
    ${lay.map((l) => `<col style="width:${l.w.toFixed(1)}mm">`).join('')}
    ${admin.map((a) => `<col style="width:${a[1]}mm">`).join('')}`;
  const head = `<tr>
      <th rowspan="2" style="vertical-align:bottom">Lfd.<br>Nr.</th><th rowspan="2" style="vertical-align:bottom">Name, Vorname</th>
      ${b.disciplines.map((d, i) => rotTh(d.text, lay[i].pt)).join('')}
      ${admin.map((a) => rotTh(a[0], 6)).join('')}</tr>
    <tr>${range(n + 1).map((i) => `<th class="num">${i + 1}</th>`).join('')}<th></th><th></th><th></th><th></th><th></th></tr>`;
  const body = range(ROWS_PER_SHEET).map((i) => {
    const c = rows[i];
    if (!c) return `<tr><td>${offset + i + 1}</td><td></td>${range(n + admin.length).map(() => '<td></td>').join('')}</tr>`;
    return `<tr><td>${offset + i + 1}</td><td class="name">${esc(c.name)}${c.vorname ? ', ' + esc(c.vorname) : ''}</td>
      ${b.disciplines.map((d) => {
        const r = c.results[d.id];
        return `<td style="font-size:6pt">${r && r.ok ? fmtDate(r.date, true) : ''}</td>`;
      }).join('')}
      <td style="font-size:6pt">${fmtDate(c.cardReceived, true)}</td><td style="font-size:6pt">${fmtDate(c.cardSubmitted, true)}</td>
      <td></td><td></td><td></td><td></td></tr>`;
  }).join('');
  const notes = rows.map((c, i) => {
    const nd = b.disciplines.find((d) => d.note && c.results[d.id] && c.results[d.id].note);
    return nd ? `${offset + i + 1}: ${esc(c.results[nd.id].note)}` : '';
  }).filter(Boolean);
  return `<section class="sheet ${b.portrait ? 'portrait' : ''}">
    <div class="head">
      <div class="meta"><b>DRK Wasserwacht</b><br>Mit Sicherheit am Wasser.</div>
      <div><h2>${esc(b.title)}</h2><h3>Prüfungs- und Gebührenliste</h3>
        ${b.minAge ? `<div style="text-align:center">Mindestalter: ${b.minAge} Jahre</div>` : ''}</div>
      <div class="badge-box"><img src="${b.img}" alt=""><div>${esc(b.short)}</div></div>
    </div>
    <table><colgroup>${cols}</colgroup><thead>${head}</thead><tbody>${body}</tbody></table>
    ${notes.length ? `<div style="margin-top:1mm;font-size:7pt">Sonstiges Rettungsgerät – ${notes.join('; ')}</div>` : ''}
    <div class="foot" style="flex-wrap:wrap">
      <div class="stamp">Stempel der zulässigen Stelle</div>
      <div style="flex:1;min-width:90mm">Lehrgang vom <span class="line" style="min-width:22mm">${fmtDate(ex.von)}</span>
        bis <span class="line" style="min-width:22mm">${fmtDate(ex.bis || ex.von)}</span>
        Nr.: <span class="line" style="min-width:18mm">${esc(ex.nr)}</span><br><br>
        in: <span class="line" style="min-width:80mm">${esc(ex.ort)}</span></div>
      <div><span class="line" style="min-width:55mm">${esc(ex.leiter)}${ex.leiterLic ? ` (Lehrschein-Nr. ${esc(ex.leiterLic)})` : ''}</span><br>Lehrgangsleiter/-in<br><br>
        <span class="line" style="min-width:70mm">&nbsp;</span><br>Datum &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; Unterschrift</div>
    </div>
  </section>`;
}

/* ======================================================================
   Stoppuhr
   ====================================================================== */
function swElapsed() {
  if (!sw) return 0;
  return ((sw.stoppedAt || Date.now()) - sw.start) / 1000;
}
function updateStopwatchDisplay() {
  const el = document.getElementById('swDisplay');
  if (!el || !sw) return;
  if (location.hash !== `#/exam/${sw.examId}/d/${sw.discId}`) return;
  const t = swElapsed();
  el.textContent = fmtTime(t);
  el.classList.toggle('over', t > Number(el.dataset.limit));
}
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) { /* nicht unterstützt */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && sw && !sw.stoppedAt) keepAwake(true);
});
function stopTimer() {
  clearInterval(swTimer);
  swTimer = null;
  keepAwake(false);
}

/* ======================================================================
   Aktionen (Event-Delegation)
   ====================================================================== */
const ACTIONS = {
  saveExam(d) {
    const val = (id) => document.getElementById(id).value.trim();
    let ex = d.exam ? getExam(d.exam) : null;
    if (!ex) { ex = { id: uid(), created: Date.now(), candidates: [] }; db.exams.push(ex); }
    if (!document.getElementById('f_badge').disabled) ex.badgeId = val('f_badge');
    Object.assign(ex, { ort: val('f_ort'), von: val('f_von'), bis: val('f_bis'), nr: val('f_nr'), leiter: val('f_leiter'), leiterLic: val('f_leiterLic'), at: Date.now() });
    saveDb();
    examTab = 'c';
    location.hash = `#/exam/${ex.id}`;
  },
  async deleteExam(d) {
    const ex = getExam(d.exam);
    if (!await ask(`Diese Prüfung mit ${ex.candidates.length} Prüfling(en) endgültig löschen?`, 'Löschen', true)) return;
    db.exams = db.exams.filter((e) => e !== ex);
    saveDb();
    location.hash = '#/';
  },
  tab(d) { examTab = d.tab; render(); },
  homeTab(d) { location.replace(d.to); },
  theme(d) {
    try { if (d.mode === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, d.mode); } catch (e) { /* nur für diese Sitzung */ }
    applyTheme(d.mode);
    render();
  },
  pickBadge(d, el) {
    document.getElementById('f_badge').value = d.badge;
    document.querySelectorAll('.badge-tile').forEach((t) => t.classList.toggle('active', t === el));
  },

  addOne(d) {
    const ex = getExam(d.exam);
    const name = document.getElementById('c_name').value.trim();
    const vorname = document.getElementById('c_vorname').value.trim();
    if (!name && !vorname) { toast('Bitte einen Namen eingeben.'); return; }
    ex.candidates.push(newCand(name, vorname, document.getElementById('c_birth').value));
    saveDb();
    toast(`${vorname} ${name} hinzugefügt`);
    render();
    document.getElementById('c_name').focus();
  },
  addBulk(d) {
    const ex = getExam(d.exam);
    const lines = document.getElementById('c_bulk').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    lines.forEach((l) => {
      let name, vorname;
      if (/[,;\t]/.test(l)) [name, vorname] = l.split(/[,;\t]/).map((s) => s.trim());
      else { const parts = l.split(/\s+/); name = parts.pop(); vorname = parts.join(' '); }
      ex.candidates.push(newCand(name, vorname || '', ''));
    });
    saveDb();
    toast(`${lines.length} Prüfling(e) hinzugefügt`);
    location.hash = `#/exam/${ex.id}`;
  },
  async deleteCand(d) {
    const ex = getExam(d.exam);
    const c = getCand(ex, d.cand);
    if (!await ask(`${fullName(c)} aus dieser Prüfung entfernen?`, 'Entfernen', true)) return;
    ex.candidates = ex.candidates.filter((x) => x !== c);
    // merken, damit der Prüfling beim Zusammenführen nicht vom Gerät eines anderen Prüfers zurückkommt
    ex.removed = Object.assign(ex.removed || {}, { [c.id]: Date.now() });
    saveDb();
    location.hash = `#/exam/${ex.id}`;
  },

  toggle(d) {
    const ex = getExam(d.exam), b = badgeById(ex.badgeId);
    const c = getCand(ex, d.cand), disc = getDisc(b, d.disc);
    if (!db.settings.examiner) toast('Tipp: Prüfernamen in den Einstellungen eintragen.');
    setOk(c, disc, !isOk(c, disc));
    saveDb();
    buzz();
    render();
  },
  async allOk(d) {
    const ex = getExam(d.exam), b = badgeById(ex.badgeId), disc = getDisc(b, d.disc);
    const open = ex.candidates.filter((c) => !isOk(c, disc));
    if (!open.length) { toast('Alle bereits abgehakt.'); return; }
    if (!await ask(`„${disc.label}“ für ${open.length} Prüfling(e) als bestanden markieren?`, 'Abhaken')) return;
    open.forEach((c) => setOk(c, disc, true));
    saveDb();
    render();
  },

  swStart(d) {
    stopTimer();
    sw = { examId: d.exam, discId: d.disc, start: Date.now(), stoppedAt: null, finished: [], laps: {} };
    swTimer = setInterval(updateStopwatchDisplay, 100);
    keepAwake(true);
    buzz();
    render();
  },
  swStop() {
    if (!sw) return;
    sw.stoppedAt = Date.now();
    stopTimer();
    render();
  },
  swReset() {
    stopTimer();
    sw = null;
    render();
  },
  lap(d) {
    if (!sw || sw.stoppedAt || sw.finished.includes(d.cand)) return;
    const ex = getExam(d.exam), disc = getDisc(badgeById(ex.badgeId), d.disc);
    const n = (sw.laps[d.cand] || 0) + 1;
    sw.laps[d.cand] = n;
    if (n >= lapsNeeded(disc)) { ACTIONS.finish(d); return; }
    buzz();
    render();
  },
  lapUndo(d) {
    if (!sw || sw.stoppedAt || !sw.laps[d.cand]) return;
    sw.laps[d.cand]--;
    render();
  },
  finish(d) {
    if (!sw || sw.stoppedAt) return;
    const ex = getExam(d.exam), b = badgeById(ex.badgeId);
    const c = getCand(ex, d.cand), disc = getDisc(b, d.disc);
    const t = Math.round(swElapsed() * 10) / 10;
    setTime(c, disc, t);
    sw.finished.push(c.id);
    saveDb();
    buzz();
    toast(`${fullName(c)}: ${fmtTime(t)} ${t <= disc.limit ? '✓' : '– Zeit überschritten'}`);
    if (ex.candidates.every((x) => sw.finished.includes(x.id))) { sw.stoppedAt = Date.now(); stopTimer(); }
    render();
  },

  async pdf(d, el) {
    const ex = getExam(d.exam), b = badgeById(ex.badgeId);
    const label = el.textContent;
    el.disabled = true;
    el.textContent = 'PDF wird erstellt …';
    try {
      await exportPdf(ex, b, !!d.share);
    } catch (e) {
      toast('PDF-Erstellung fehlgeschlagen: ' + e.message);
    } finally {
      el.disabled = false;
      el.textContent = label;
    }
  },

  async shareExam(d) {
    const ex = getExam(d.exam);
    if (!db.settings.examiner) toast('Tipp: Prüfernamen in den Einstellungen eintragen.');
    await shareExam(ex, badgeById(ex.badgeId));
  },

  exportData() {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `abnahme-sicherung-${today()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
};

function newCand(name, vorname, birth) {
  return { id: uid(), name, vorname, birth: birth || '', cardReceived: '', cardSubmitted: '', results: {}, at: Date.now() };
}

const CHANGES = {
  examiner(d, el) { db.settings.examiner = el.value.trim(); saveDb(); toast('Gespeichert'); },
  license(d, el) { db.settings.license = el.value.trim(); saveDb(); toast('Gespeichert'); },
  lane(d, el) {
    const v = Math.round(Number(el.value));
    if (!(v >= 5 && v <= 100)) { toast('Bitte eine Distanz zwischen 5 und 100 m eingeben.'); el.value = laneLen(); return; }
    db.settings.lane = v;
    saveDb();
    toast(`Gespeichert: ${v} m pro Bahn`);
  },
  cand(d, el) {
    const c = getCand(getExam(d.exam), d.cand);
    c[d.field] = el.value.trim();
    c.at = Date.now();
    saveDb();
    if (d.field === 'birth' || d.field === 'name' || d.field === 'vorname') render();
  },
  time(d, el) {
    const ex = getExam(d.exam), b = badgeById(ex.badgeId);
    const c = getCand(ex, d.cand), disc = getDisc(b, d.disc);
    const t = parseTime(el.value);
    if (el.value.trim() && t == null) { toast('Zeit bitte als m:ss eingeben, z.B. 1:12'); return; }
    setTime(c, disc, t);
    saveDb();
    render();
  },
  note(d, el) {
    const ex = getExam(d.exam), b = badgeById(ex.badgeId);
    const c = getCand(ex, d.cand), disc = getDisc(b, d.disc);
    const r = c.results[disc.id] || {};
    r.note = el.value.trim();
    r.at = Date.now();
    c.results[disc.id] = r;
    tidyResult(c, disc);
    saveDb();
  },
  importData(d, el) {
    const file = el.files && el.files[0];
    if (!file) return;
    el.value = '';
    file.text().then(async (txt) => {
      let data;
      try { data = JSON.parse(txt); } catch (e) { data = null; }
      const shared = data && data.kind === EXAM_FILE_KIND && data.exam;
      if (!shared && !(data && Array.isArray(data.exams))) { toast('Datei konnte nicht gelesen werden.'); return; }
      const exams = (shared ? [data.exam] : data.exams).filter((ex) => ex && ex.id && Array.isArray(ex.candidates));
      if (!exams.length) { toast('Die Datei enthält keine Prüfung.'); return; }

      if (shared) {
        const known = getExam(data.exam.id);
        const b = badgeById(data.exam.badgeId);
        const what = `${b ? b.name : 'Prüfung'}${data.exam.ort ? ' · ' + data.exam.ort : ''}${data.from ? ` von ${data.from}` : ''}`;
        if (!await ask(known ? `Ergebnisse aus „${what}“ mit deiner Prüfung zusammenführen?`
          : `Neue Prüfung „${what}“ übernehmen?`, known ? 'Zusammenführen' : 'Übernehmen')) return;
      } else if (!await ask(`${exams.length} Prüfung(en) einspielen? Vorhandene Prüfungen werden zusammengeführt – pro Disziplin gilt die neueste Änderung.`, 'Einspielen')) return;

      const sum = { added: 0, merged: 0, results: 0, cands: 0 };
      exams.forEach((ex) => {
        const local = getExam(ex.id);
        if (!local) { db.exams.push(ex); sum.added++; return; }
        const r = mergeExam(local, ex);
        sum.merged++; sum.results += r.results; sum.cands += r.cands;
      });
      if (!shared && data.settings) {
        if (!db.settings.examiner) db.settings.examiner = data.settings.examiner || '';
        if (!db.settings.license) db.settings.license = data.settings.license || '';
      }
      saveDb();
      const msg = [];
      if (sum.added) msg.push(`${sum.added} Prüfung(en) übernommen`);
      if (sum.merged) msg.push(`${sum.results} Ergebnis(se) und ${sum.cands} Prüfling(e) aktualisiert`);
      toast(msg.join(', ') || 'Nichts Neues gefunden');
      location.hash = shared ? `#/exam/${exams[0].id}` : '#/';
      render();
    }).catch(() => toast('Datei konnte nicht gelesen werden.'));
  },
};

/* ======================================================================
   Mehrere Prüfer: Prüfung teilen und Ergebnisse zusammenführen
   ====================================================================== */
const EXAM_FILE_KIND = 'ww-abnahme-pruefung';

// Führt eine empfangene Fassung derselben Prüfung in die eigene ein.
// Pro Prüfling und Disziplin gewinnt die jüngere Änderung (Feld "at").
function mergeExam(local, inc) {
  const n = { results: 0, cands: 0 };
  if ((inc.at || 0) > (local.at || 0)) {
    ['ort', 'von', 'bis', 'nr', 'leiter', 'leiterLic', 'at'].forEach((k) => { if (k in inc) local[k] = inc[k]; });
  }
  const removed = Object.assign({}, local.removed || {});
  Object.entries(inc.removed || {}).forEach(([id, t]) => { removed[id] = Math.max(removed[id] || 0, t); });
  if (Object.keys(removed).length) local.removed = removed;

  (inc.candidates || []).forEach((ic) => {
    if (removed[ic.id]) return;
    const lc = getCand(local, ic.id);
    if (!lc) { local.candidates.push(JSON.parse(JSON.stringify(ic))); n.cands++; return; }
    if ((ic.at || 0) > (lc.at || 0)) {
      ['name', 'vorname', 'birth', 'cardReceived', 'cardSubmitted', 'at'].forEach((k) => { if (k in ic) lc[k] = ic[k]; });
      n.cands++;
    }
    Object.entries(ic.results || {}).forEach(([discId, ir]) => {
      const lr = lc.results[discId];
      if (!lr ? hasResult(ir) : (ir.at || 0) > (lr.at || 0)) {
        lc.results[discId] = Object.assign({}, ir);
        n.results++;
      }
    });
  });
  const before = local.candidates.length;
  local.candidates = local.candidates.filter((c) => !removed[c.id]);
  n.cands += before - local.candidates.length;
  return n;
}

async function shareExam(ex, b) {
  const payload = { kind: EXAM_FILE_KIND, v: 1, from: db.settings.examiner || '', sent: Date.now(), exam: ex };
  const json = JSON.stringify(payload);
  const base = `Pruefung_${b.name.replace(/[^\wäöüÄÖÜß]+/g, '_')}_${ex.von || today()}`;
  // Chrome auf Android teilt keine .json-Dateien – dann als Textdatei (Inhalt bleibt gleich)
  const candidates = [new File([json], `${base}.json`, { type: 'application/json' }),
    new File([json], `${base}.txt`, { type: 'text/plain' })];
  if (navigator.share && navigator.canShare) {
    const file = candidates.find((f) => navigator.canShare({ files: [f] }));
    if (file) {
      try { await navigator.share({ files: [file], title: `${b.name} – Prüfung` }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(candidates[0]);
  a.download = candidates[0].name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('Datei gespeichert – jetzt an die anderen Prüfer schicken.');
}

const importButton = (label, cls = 'btn block') => `<label class="${cls}">${label}
  <input type="file" accept=".json,.txt,application/json,text/plain" data-change="importData" hidden></label>`;

$app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || !ACTIONS[el.dataset.act]) return;
  e.preventDefault();
  ACTIONS[el.dataset.act](el.dataset, el);
});
$app.addEventListener('change', (e) => {
  const el = e.target.closest('[data-change]');
  if (el && CHANGES[el.dataset.change]) CHANGES[el.dataset.change](el.dataset, el);
});

render();
