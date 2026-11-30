/* =====================================================================
   FunnyGame — 보드게임 셰어 (프런트엔드 한 파일)
   Google Material 톤 · 순수 HTML/CSS/JS (빌드 없음)
   ===================================================================== */
'use strict';

/* ---------------- 상태 ---------------- */
const state = {
  token: localStorage.getItem('fg.token') || '',
  me: null,
  isAdmin: false,
  members: [],
  stats: null,
  categories: [],
  tab: 'holds',
  games: { items: [], total: 0, offset: 0, limit: 40, q: '', category: '전체', kind: 'all', mine: false, addedOnly: false, date: '', loan: '' },
  needs: [],
  needsView: 'mine',
  holdsView: 'table',
  loans: { open: false, loaded: false, items: [], activeCount: 0, reservedCount: 0, returnedCount: 0, filter: 'all', totals: null },
  board: { from: '', to: '', range: 'all', status: 'all', memberId: 0, data: null },
  week: null,
  weekDate: todayISO(),
  weekMonth: todayISO().slice(0, 7),
  needDate: todayISO(),
  needMonth: todayISO().slice(0, 7),
  boardMonth: todayISO().slice(0, 7),
  rentals: [],
  rentalScope: 'all',
  history: { year: null, month: new Date().getMonth() + 1, data: null },
  settings: null,
  needGame: null,
  pending: null,
  searchTimer: null,
  comboResults: [],
};

const WD = ['일', '월', '화', '수', '목', '금', '토'];
const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

/* ---------------- 작은 도우미 ---------------- */
function todayISO() {
  const d = new Date();
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}
function addDays(iso, days) {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + WD[d.getDay()] + ')';
}
function fmtShort(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  return (d.getMonth() + 1) + '/' + d.getDate();
}
/* ---- 달력 · 월별 월요일 주차 ---- */
function monthKeyOf(iso) {
  const s = String(iso || '');
  return /^\d{4}-\d{2}/.test(s) ? s.slice(0, 7) : todayISO().slice(0, 7);
}
function monthLabel(key) {
  const parts = String(key || '').split('-');
  return parts[0] + '년 ' + Number(parts[1]) + '월';
}
function shiftMonth(key, delta) {
  const parts = String(key || monthKeyOf(todayISO())).split('-').map(Number);
  const d = new Date(Date.UTC(parts[0], parts[1] - 1 + Number(delta || 0), 1));
  return d.toISOString().slice(0, 7);
}
/** 그 달에 들어 있는 월요일들 (예: 2026-12 → 12/7, 12/14, 12/21, 12/28) */
function mondaysOfMonth(key) {
  const parts = String(key || '').split('-').map(Number);
  const year = parts[0], month = parts[1];
  if (!year || !month) return [];
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const out = [];
  for (let day = 1; day <= lastDay; day++) {
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCDay() === 1) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}
/** 월요일 → '12월 1주 (12/7 월)' */
function weekChipLabel(monday, index) {
  return Number(monday.slice(5, 7)) + '월 ' + (index + 1) + '주' +
    '<span class="week-chip-date">(' + Number(monday.slice(5, 7)) + '/' + Number(monday.slice(8, 10)) + ' 월)</span>';
}
/**
 * 월 선택 + 그 달의 월요일 주차 버튼 묶음
 * opts: { month, selected, pick, nav, today, todayLabel }
 */
function weekPickerHtml(opts) {
  const o = opts || {};
  const month = o.month || monthKeyOf(todayISO());
  const thisMonday = mondayOf(todayISO());
  const mondays = mondaysOfMonth(month);
  const chips = mondays.map((monday, i) =>
    '<button class="chip week-chip ' + (o.selected === monday ? 'active' : '') + '" data-action="' + esc(o.pick) + '" data-date="' + monday + '">' +
      weekChipLabel(monday, i) +
      (monday === thisMonday ? '<span class="badge info">이번 주</span>' : '') +
    '</button>'
  ).join('');
  return '<div class="week-picker">' +
    '<div class="month-nav">' +
      '<button class="btn small" data-action="' + esc(o.nav) + '" data-dir="-1" aria-label="이전 달">‹</button>' +
      '<b class="month-label">' + esc(monthLabel(month)) + '</b>' +
      '<button class="btn small" data-action="' + esc(o.nav) + '" data-dir="1" aria-label="다음 달">›</button>' +
      (o.today ? '<button class="btn small text" data-action="' + esc(o.today) + '">' + esc(o.todayLabel || '이번 주로') + '</button>' : '') +
    '</div>' +
    '<div class="chip-row week-chips">' + (chips || '<span class="small muted">이 달에는 월요일 주차가 없습니다.</span>') + '</div>' +
  '</div>';
}
function esc(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function activeMembers() { return state.members.filter(m => m.active !== 0); }
function memberById(id) { return state.members.find(m => m.id === Number(id)) || null; }
function memberName(id) { const m = memberById(id); return m ? m.name : '?'; }
function memberColor(id) { const m = memberById(id); return m ? (m.color || '#1a73e8') : '#1a73e8'; }
function initial(name) { return String(name || '?').slice(0, 1); }
function avatar(id, cls) {
  return '<span class="avatar ' + (cls || '') + '" style="background:' + esc(memberColor(id)) + '">' + esc(initial(memberName(id))) + '</span>';
}
function badge(stateName, label) {
  const map = { open: '부족', matched: '채움', reserved: '대여 요청', active: '대여 중', returned: '반납 완료', cancelled: '취소', overdue: '기한 지남', self: '내 보유분', sheet: '시트', rental: '대여' };
  return '<span class="badge ' + stateName + '">' + esc(label || map[stateName] || stateName) + '</span>';
}

/* 대여 상태 3단계 — 화면마다 같은 이름과 색을 씁니다. */
const ALLOC_STATE_LABELS = { reserved: '대여 요청', active: '대여 중', returned: '반납 완료', cancelled: '취소' };
function allocStateLabel(state) { return ALLOC_STATE_LABELS[state] || state; }
/** 관계(빌린 것·빌려준 것·내 보유분)와 상관없이 같은 3단계 */
function statesForRelation(relation) {
  return ['reserved', 'active', 'returned'];
}
/** 대여 상태 선택기 (내 대여 관리) — 신청하면 '대여 요청'으로 시작,
 *  직접 바꿀 수 있는 것은 '대여 중'(받았을 때) · '반납 완료'(돌려줄 때) 두 가지이고
 *  '대여 요청'은 지금 상태를 보여 주기만 합니다(선택 불가). */
function allocStateSelectHtml(a) {
  const opts = statesForRelation(a.relation);
  if (!opts.includes(a.state)) opts.push(a.state);
  return '<select class="state-select st-' + a.state + '" data-alloc-state="' + a.id + '" data-state="' + a.state + '" data-rel="' + a.relation + '" aria-label="대여 상태">' +
    opts.map(s => '<option value="' + s + '"' + (s === a.state ? ' selected' : '') + (s === 'reserved' ? ' disabled' : '') + '>' + allocStateLabel(s) + '</option>').join('') +
    '</select>';
}
function claimText(claims) {
  return (claims || []).map(c =>
    esc(c.memberName) + ' ' + c.qty + '개(' + (c.isSelf ? '본인' : esc(c.ownerName) + ' 소유') +
    (c.createdAtKst ? ' · ' + esc(c.createdAtKst) : '') + ')'
  ).join(' · ');
}
function shortButton(opts) {
  const o = opts || {};
  return '<button class="short-btn" data-action="shortage" data-game="' + (o.gameId || '') + '" data-name="' + esc(o.gameName || '') +
    '" data-qty="' + (o.qty || 1) + '" data-date="' + esc(o.useDate || '') + '" data-short="' + (o.shortage || 0) + '" data-owner="' + (o.ownerId || '') + '">' +
    '⚠️ 부족 ' + (o.shortage || 0) + '개 · 사유 보기</button>';
}
function toast(message, kind) {
  const el = $('#toast');
  el.textContent = message;
  el.className = 'toast ' + (kind || '');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.add('hidden'), 3200);
  el.classList.remove('hidden');
}

/* ---------------- API ---------------- */
async function api(path, options) {
  const opt = options || {};
  const headers = { 'Accept': 'application/json' };
  if (state.token) headers.Authorization = 'Bearer ' + state.token;
  if (opt.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch('/api/' + path, {
    method: opt.method || 'GET',
    headers,
    body: opt.body !== undefined ? JSON.stringify(opt.body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (res.status === 401 && path !== 'enter') {
    logout(true);
    throw new Error((data && data.error) || '입장 세션이 만료되었습니다.');
  }
  if (!res.ok || !data || data.ok === false) {
    const err = new Error((data && data.error) || ('요청을 처리하지 못했습니다. (' + res.status + ')'));
    err.data = data;
    err.status = res.status;
    throw err;
  }
  return data;
}

/* ---------------- 화면 전환 ---------------- */
function showLogin() {
  $('#loginView').classList.remove('hidden');
  $('#memberView').classList.add('hidden');
  $('#appView').classList.add('hidden');
  const input = $('#codeInput');
  if (input) { input.value = ''; input.focus(); }
  const err = $('#loginError');
  if (err) err.textContent = '';
}
function showMemberSelect() {
  $('#loginView').classList.add('hidden');
  $('#appView').classList.add('hidden');
  $('#memberView').classList.remove('hidden');
  renderMemberPicker();
}
function showApp() {
  $('#loginView').classList.add('hidden');
  $('#memberView').classList.add('hidden');
  $('#appView').classList.remove('hidden');
  syncAdminUi();
  renderMeButton();
  render();
  loadTabData(state.tab);
}

/** 관리자 탭은 관리자 모드일 때만 내비게이션에 나타납니다. */
function syncAdminUi() {
  const tab = $('#adminTab');
  if (tab) tab.classList.toggle('hidden', !state.isAdmin);
}
function renderMemberPicker() {
  $('#memberPicker').innerHTML = activeMembers().map(m =>
    '<button class="member-card" data-action="pick-member" data-id="' + m.id + '">' +
      '<span class="avatar lg" style="background:' + esc(m.color || '#1a73e8') + '">' + esc(initial(m.name)) + '</span>' +
      '<b>' + esc(m.name) + '</b><small>' + (state.stats && state.stats.memberTotals ? (state.stats.memberTotals[m.id] || 0) + '개 보유' : '') + '</small>' +
    '</button>'
  ).join('');
}
function renderMeButton() {
  if (!state.me) return;
  $('#meAvatar').textContent = initial(state.me.name);
  $('#meAvatar').style.background = state.me.color || '#1a73e8';
  $('#meName').textContent = state.me.name;
  $('#meMenuMembers').innerHTML = activeMembers().map(m =>
    '<button class="member-row ' + (m.id === state.me.id ? 'current' : '') + '" data-action="switch-member" data-id="' + m.id + '">' +
      '<span class="avatar" style="background:' + esc(m.color || '#1a73e8') + '">' + esc(initial(m.name)) + '</span>' +
      '<span>' + esc(m.name) + '</span>' +
    '</button>'
  ).join('');
}

async function boot() {
  if (!state.token) { showLogin(); return; }
  try {
    const data = await api('bootstrap');
    state.me = data.me;
    state.members = data.members || [];
    state.stats = data.stats;
    state.categories = data.categories || [];
    state.loans.activeCount = Number((data.stats && data.stats.activeLoans) || 0);
    state.loans.reservedCount = Number((data.stats && data.stats.reservedLoans) || 0);
    state.isAdmin = !!data.isAdmin;
    if (!state.me) { showMemberSelect(); return; }
    showApp();
  } catch (err) {
    console.warn(err);
    state.token = '';
    localStorage.removeItem('fg.token');
    showLogin();
  }
}

function logout(silent) {
  state.token = '';
  state.me = null;
  state.isAdmin = false;
  state.members = [];
  state.games.items = []; state.needs = []; state.week = null; state.history.data = null; state.rentals = [];
  localStorage.removeItem('fg.token');
  closeMeMenu();
  closeModal();
  if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  if (!silent) toast('로그아웃했습니다. 입장 화면으로 돌아왔습니다.');
  syncAdminUi();
  showLogin();
}

/* ---------------- 탭 ---------------- */
const TAB_TITLES = {
  holds: ['전체 보유 게임 현황 (추가 가능)', '멤버별 보유 수량과 실시간 가용 수량을 한눈에 보고, 새 게임·수량도 바로 추가합니다.'],
  needs: ['필요 신청 · 매칭', '필요한 게임과 수량을 올리면 내 보유분부터 차감하고, 부족한 만큼 다른 사람에게 받습니다.'],
  week: ['이번 주 대여 및 반납', '이번 주에 대여해 줄 게임과 대여받을 게임, 반납할 게임을 모아 봅니다.'],
  rentals: ['내 대여 관리', '받은 게임·빌려준 게임의 상태를 바꾸고 기간을 연장합니다.'],
  history: ['사용 이력', '연·월·주별로 누가 어떤 게임을 썼는지 봅니다.'],
  settings: ['설정', '입장 코드와 멤버 정보를 관리합니다.'],
  admin: ['🛡️ 관리자', '관리자 모드에서만 할 수 있는 일을 모았습니다 — 입장 코드 · 대여 현황 리셋 · 관리자 비밀번호.']
};

function setTab(tab) {
  // #needs 로 들어오면 전체 보유 현황 안의 '필요 신청 · 매칭' 보기로 연다.
  let sub = '';
  if (tab === 'needs') { sub = 'needs'; tab = 'holds'; }
  if (!TAB_TITLES[tab]) tab = 'holds';
  if (tab === 'admin' && !state.isAdmin) tab = 'settings';
  state.tab = tab;
  state.holdsView = (tab === 'holds' && sub === 'needs') ? 'needs' : 'table';
  resetLoansView();
  closeMeMenu();
  const hash = (tab === 'holds' && state.holdsView === 'needs') ? '#needs' : '#' + tab;
  if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
  render();
  loadTabData(tab);
}

/** 보유 현황 안의 하위 보기(표 · 전체 멤버 현황 · 필요 신청)로 이동 */
function showHoldsView(view) {
  state.tab = 'holds';
  state.holdsView = view;
  resetLoansView();
  closeMeMenu();
  const hash = view === 'needs' ? '#needs' : '#holds';
  if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
  render();
  if (view === 'board') loadBoard();
  else if (view === 'needs') loadNeeds();
  else { loadGames(); loadLoans(); }
}

function loadTabData(tab) {
  if (!state.me) return;
  if (tab === 'holds' && state.holdsView === 'needs') loadNeeds();
  else if (tab === 'holds' && state.holdsView === 'board') loadBoard();
  else if (tab === 'holds') { loadLoans(); loadGames(); }
  if (tab === 'week') loadWeek(state.weekDate);
  if (tab === 'rentals') loadRentals();
  if (tab === 'history') loadHistory(state.history.year, state.history.month);
  if (tab === 'settings') loadSettings();
  if (tab === 'admin') { loadSettings(); loadLoans(); }
}

function render() {
  if (!state.me) return;
  $$('#tabbar .tab').forEach(t => t.classList.toggle('active', t.dataset.tab === state.tab));
  const main = $('#main');
  if (state.tab === 'holds') return renderHolds(main);
  if (state.tab === 'week') return renderWeek(main);
  if (state.tab === 'rentals') return renderRentals(main);
  if (state.tab === 'history') return renderHistory(main);
  if (state.tab === 'settings') return renderSettings(main);
  if (state.tab === 'admin' && state.isAdmin) return renderAdmin(main);
  if (state.tab === 'admin') { state.tab = 'settings'; return renderSettings(main); }
}

function pageHead(tab, right) {
  const t = TAB_TITLES[tab];
  return '<div class="page-head"><div><h1 class="page-title">' + esc(t[0]) + '</h1><p class="page-sub">' + esc(t[1]) + '</p></div>' +
    (right ? '<div class="toolbar-right">' + right + '</div>' : '') + '</div>';
}

/* =====================================================================
   보유 게임
   ===================================================================== */
function renderHolds(main) {
  if (state.holdsView === 'board') return renderHoldsBoard(main);
  if (state.holdsView === 'needs') return renderHoldsNeeds(main);
  const g = state.games;
  main.innerHTML = pageHead('holds', holdActions()) +
    '<div class="hero-search"><div class="searchbar">' +
      '<svg class="ico" viewBox="0 0 24 24"><path d="M15.5 14h-.79l-.28-.27a6.5 6.5 0 1 0-.7.7l.27.28v.79l5 4.99L20.49 19l-4.99-5Zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14Z"/></svg>' +
      '<input id="gameSearch" type="search" placeholder="게임 이름 · 주제로 검색 (예: 서펜티나, 수학)" value="' + esc(g.q) + '" aria-label="게임 검색">' +
    '</div></div>' +
    '<div class="loan-bar" id="loanBar">' + loansTabHtml() + '</div>' +
    '<div id="loanPanel">' + loanPanelHtml() + '</div>' +
    '<div class="chips" id="catChips">' + categoryChips() + '</div>' +
    '<div class="toolbar">' +
      '<div class="toolbar-left">' +
        '<div class="stat-row" id="holdStats">' + holdStats() + '</div>' +
      '</div>' +
      '<div class="toolbar-right">' +
        '<label class="switchline"><input type="checkbox" id="mineOnly" ' + (g.mine ? 'checked' : '') + '> 내 보유만</label>' +
        '<label class="switchline"><input type="checkbox" id="addedOnly" ' + (g.addedOnly ? 'checked' : '') + '> 새로 추가만</label>' +
        '<select class="plain" id="kindFilter">' +
          '<option value="all"' + (g.kind === 'all' ? ' selected' : '') + '>게임 + 기타</option>' +
          '<option value="game"' + (g.kind === 'game' ? ' selected' : '') + '>보드게임만</option>' +
          '<option value="etc"' + (g.kind === 'etc' ? ' selected' : '') + '>기타 물품</option>' +
        '</select>' +
      '</div>' +
    '</div>' +
    '<div id="loanHint">' + loanHintHtml() + '</div>' +
    '<div class="table-wrap"><table class="grid"><thead><tr>' +
      '<th class="name">게임</th>' +
      activeMembers().map(m => '<th class="' + (m.id === state.me.id ? 'mine' : '') + '"><span class="mhead"><i class="dot" style="background:' + esc(m.color) + '"></i>' + esc(m.shortName || m.name) + '</span></th>').join('') +
      '<th>합계</th><th>필요</th>' +
    '</tr></thead><tbody id="gamesTbody">' + gamesRows() + '</tbody></table></div>' +
    '<div class="pager" id="gamesPager">' + gamesPager() + '</div>';
  bindHoldsInputs();
}

/* =====================================================================
   📦 현재 대여 중 N건 — 누구에게서 누구에게 있는지 한눈에
   ===================================================================== */
/** 주제 분류 칩 바로 위 — 대여 요청 · 현재 대여 중 · 반납 완료 세 배너 (색은 상태별로) */
function loansTabHtml() {
  const l = state.loans;
  const cur = l.open ? (l.filter || 'active') : '';
  const box = (stateName, label, num) =>
    '<button class="loan-tab st-' + stateName + (cur === stateName ? ' open' : '') + '" data-action="loan-open" data-state="' + stateName + '" ' +
      'aria-expanded="' + (cur === stateName ? 'true' : 'false') + '" title="' + label + ' 목록 보기">' +
      label + ' <span class="loan-tab-num">' + (Number(num) || 0) + '건</span>' +
    '</button>';
  return '<div class="loan-tabs">' +
    box('reserved', '대여 요청', l.reservedCount) +
    box('active', '현재 대여 중', l.activeCount) +
    box('returned', '반납 완료', l.returnedCount) +
    (state.isAdmin
      ? '<span class="loan-admin"><button class="btn small danger" data-action="reset-loans" data-scope="all" title="모든 대여 요청·대여 중·반납 완료 기록을 비우고 원소유자 수량으로 돌립니다">🔄 전체 리셋</button></span>'
      : '') +
  '</div>';
}

/** 펼쳤을 때의 대여 현황 — 대여 요청 · 대여 중 · 반납 완료 3부류 필터 */
const LOAN_FILTERS = [['all', '전체'], ['reserved', '대여 요청'], ['active', '대여 중'], ['returned', '반납 완료']];
const LOAN_STATE_COLORS = { reserved: '#e0a800', active: '#1a73e8', returned: '#137333' };
function loanFilterChipsHtml() {
  const l = state.loans;
  const items = l.items || [];
  const counts = { all: items.length, active: 0, reserved: 0, returned: 0 };
  items.forEach(i => { if (counts[i.state] !== undefined) counts[i.state]++; });
  const cur = l.filter || 'all';
  return '<div class="chips loan-chips">' + LOAN_FILTERS.map(([v, label]) =>
    '<button class="chip st-' + v + (cur === v ? ' active' : '') + '" data-action="loan-filter" data-state="' + v + '">' + label +
      '<span class="count">' + counts[v] + '</span></button>').join('') + '</div>';
}

function loanPanelHtml() {
  const l = state.loans;
  if (!l.open) return '';
  if (!l.loaded) return '<div class="loan-panel"><div class="loan-empty">대여 현황을 불러오는 중…</div></div>';
  const filter = l.filter || 'all';
  const list = (l.items || []).filter(i => filter === 'all' || i.state === filter);
  const act = list.filter(i => i.state === 'active');
  const res = list.filter(i => i.state === 'reserved');
  const ret = list.filter(i => i.state === 'returned');
  const t = l.totals || {};
  const head = '<div class="loan-panel-head">' +
    '<div class="loan-summary"><b>📦 현재 대여 중 ' + (Number(t.loans) || 0) + '건</b>' +
      '<span>대여 요청 ' + (Number(t.reserved) || 0) + ' · 반납 완료 ' + (Number(t.returned) || 0) + '</span>' +
      '<span>게임 ' + (Number(t.games) || 0) + '종 · 수량 ' + (Number(t.qty) || 0) + '개 · 빌려 간 사람 ' + (Number(t.holders) || 0) + '명</span>' +
    '</div>' +
    '<span class="loan-panel-acts">' +
      (state.isAdmin && filter !== 'all'
        ? '<button class="btn small danger" data-action="reset-loans" data-scope="' + filter + '" title="이 목록을 비우고 원소유자 수량으로 돌립니다">이 목록 리셋</button>'
        : '') +
      '<button class="btn small tonal" data-action="toggle-loans">← 전체 보기로 돌아가기</button>' +
    '</span>' +
  '</div>';
  const group = (title, state, rows) => rows.length
    ? '<div class="loan-sub-head"><span class="dot" style="background:' + (LOAN_STATE_COLORS[state] || '#9aa0a6') + '"></span>' + title + ' ' + rows.length + '건</div>' +
      '<div class="loan-list">' + rows.map(loanRowHtml).join('') + '</div>'
    : '';
  let body = '';
  if (!list.length) {
    body = '<div class="loan-empty">' + (filter === 'all' ? '대여 중인 게임이 없습니다. (0건)' : allocStateLabel(filter) + ' 상태의 대여가 없습니다.') + '</div>';
  } else {
    body = group('대여 요청', 'reserved', res) + group('대여 중', 'active', act) + group('반납 완료', 'returned', ret);
  }
  return '<div class="loan-panel">' + head + loanFilterChipsHtml() + body + '</div>';
}

function loanRowHtml(l) {
  const label = allocStateLabel(l.state);
  const self = !!(l.isSelf || l.relation === 'self');
  const flow = '<span class="loan-flow">' +
      '<span class="loan-who">' + avatar(l.ownerId) + '<b>' + esc(l.ownerName) + ' 님 소유</b></span>' +
      '<span class="loan-arrow">→</span>' +
      '<span class="loan-who">' + avatar(l.holderId) + '<b>' + esc(l.holderName) + ' 님' + (self ? ' (내 보유 사용)' : ' · ' + label) + '</b></span>' +
    '</span>';
  const timeLabel = l.state === 'reserved' ? '신청 ' : '변경 ';
  const meta = '<span class="loan-meta">' +
      '<span class="loan-qty">' + (Number(l.qty) || 0) + '개</span>' +
      '<span>' + timeLabel + esc(l.changedKst || l.whenKst || '-') + '</span>' +
      '<span class="loan-due' + (l.overdue ? ' overdue' : '') + '">반납 ' + (l.dueDate ? fmtShort(l.dueDate) : '미정') + '</span>' +
    '</span>';
  const mine = l.relation === 'lent' ? '<span class="badge rental">내가 빌려준 것</span>'
    : l.relation === 'borrowed' ? '<span class="badge self">내가 빌린 것</span>'
    : self ? '<span class="badge self">내 보유분</span>' : '';
  const badges = '<span class="loan-badges">' + badge(l.state) +
    (l.extended ? '<span class="badge warn">연장 ' + (Number(l.extendedCount) || 1) + '회</span>' : '') +
    (l.overdue ? badge('overdue') : '') + mine + '</span>';
  const note = l.ownerNote ? '<span class="loan-note">⚠ ' + esc(l.ownerNote) + '</span>' : '';
  return '<div class="loan-row ' + l.state + (l.relation === 'lent' ? ' lent' : (l.relation === 'borrowed' ? ' borrowed' : (self ? ' self' : ''))) + '">' +
    '<span class="loan-game"><b>' + esc(l.gameName) + '</b>' +
      (l.category ? '<small>' + esc(l.category) + '</small>' : '') + note + '</span>' +
    flow + meta + badges +
  '</div>';
}

/** 대여 중 보기일 때 표 위에 붙는 안내 줄 */
function loanHintHtml() {
  if (!state.loans.open) return '';
  const label = state.loans.filter && state.loans.filter !== 'all' ? allocStateLabel(state.loans.filter) : '대여';
  return '<div class="loan-filter-hint">📦 아래 표는 <b>' + label + ' 상태인 게임만</b> 보여 줍니다. ' +
    '<button class="btn xs text" data-action="toggle-loans">전체 보기로 돌아가기</button></div>';
}

function paintLoans() {
  const bar = $('#loanBar');
  if (bar) bar.innerHTML = loansTabHtml();
  const panel = $('#loanPanel');
  if (panel) panel.innerHTML = loanPanelHtml();
  const hint = $('#loanHint');
  if (hint) hint.innerHTML = loanHintHtml();
}

async function loadLoans() {
  if (!state.me) return;
  try {
    const data = await api('loans');
    state.loans.items = data.loans || [];
    state.loans.activeCount = Number(data.count) || 0;
    state.loans.reservedCount = Number(data.reservedCount) || 0;
    state.loans.returnedCount = Number(data.returnedCount) || 0;
    state.loans.totals = data.totals || null;
    state.loans.loaded = true;
    paintLoans();
  } catch (err) {
    console.warn(err);
  }
}

/**
 * 대여 상태를 바꾼 직후 — 📦 현재 대여 중 N건 · 📍 현 위치 · 각 목록을 한 번에 최신으로.
 * (받았어요 · 반납했어요 · 연장 · 취소 · 매칭 뒤 첫 탭으로 돌아가면 바로 반영)
 */
async function refreshAfterLoanChange() {
  await Promise.all([
    loadLoans(),
    loadGames(),
    loadNeeds(),
    loadRentals(),
    loadWeek(state.weekDate)
  ]);
  /* 요약 숫자(대여 중 · 대여 요청 건수)도 bootstrap 기준으로 맞춥니다. */
  try {
    const b = await api('bootstrap');
    if (b && b.stats) {
      state.stats = b.stats;
      state.loans.activeCount = Number(b.stats.activeLoans) || 0;
      state.loans.reservedCount = Number(b.stats.reservedLoans) || 0;
    }
    if (b && b.members) state.members = b.members;
    if (b) { state.isAdmin = !!b.isAdmin; syncAdminUi(); }
    paintLoans();
    updateGamesTable();
  } catch (err) {
    /* 통계를 못 받아도 위 목록은 이미 최신입니다. */
    console.warn(err);
  }
}

/** 대여 중 보기 열기 — 아래 표도 대여 중인 게임만 추려 보여 줍니다. */
/** 배너를 누르면 그 상태 목록 + 아래 표 필터 · 같은 배너를 다시 누르면 해제 */
function openLoans(which) {
  const target = which || 'active';
  if (state.loans.open && state.loans.filter === target) { closeLoans(); return; }
  state.loans.open = true;
  state.loans.filter = target;
  state.games.loan = target;
  state.games.offset = 0;
  paintLoans();
  loadLoans();
  loadGames();
}

/** 전체 보기로 복귀 — 버튼을 다시 누르거나 [전체 보기로 돌아가기] */
function closeLoans() {
  state.loans.open = false;
  state.games.loan = '';
  state.games.offset = 0;
  paintLoans();
  loadGames();
}

function toggleLoans() {
  if (state.loans.open) closeLoans();
  else openLoans('active');
}

/** 다른 화면으로 이동할 때 대여 중 보기·표 필터를 함께 닫습니다. */
function resetLoansView() {
  state.loans.open = false;
  state.games.loan = '';
}

/** 보유 현황 오른쪽 위 액션 — 필요 신청 · 매칭 · 전체 멤버 신청 현황(보유 표 보기) · + 게임 추가 */
function holdActions() {
  const board = state.holdsView === 'board';
  return '<button class="btn filled" data-action="holds-needs">필요 신청 · 매칭</button>' +
    (board
      ? '<button class="btn tonal" data-action="holds-table">← 보유 게임 표 보기</button>'
      : '<button class="btn" data-action="holds-board">👥 전체 멤버 신청 현황</button>') +
    '<button class="btn" data-action="add-game">＋ 게임 추가</button>';
}

/** 전체 보유 현황 안에서 필요 신청 · 매칭(새 필요 신청 + 내 신청 현황) 보기 */
function renderHoldsNeeds(main) {
  main.innerHTML =
    '<div class="page-head"><div><h1 class="page-title">📝 ' + esc(TAB_TITLES.needs[0]) + '</h1>' +
      '<p class="page-sub">' + esc(TAB_TITLES.needs[1]) + '</p></div>' +
      '<div class="toolbar-right">' +
        '<button class="btn tonal" data-action="holds-table">← 보유 게임 표 보기</button>' +
        '<button class="btn" data-action="holds-board">👥 전체 멤버 신청 현황</button>' +
      '</div></div>' +
    needsMineHtml();
  bindNeedForm();
  loadNeeds();
}

/** 전체 보유 현황 안에서 전체 멤버 신청·매칭 현황 보기 */
function renderHoldsBoard(main) {
  main.innerHTML =
    '<div class="page-head"><div><h1 class="page-title">👥 전체 멤버 신청·매칭 현황</h1>' +
      '<p class="page-sub">멤버별 신청·내 보유 사용·받는 사람·부족을 한 화면에서 봅니다. 보유 표로 돌아가려면 [보유 게임 표 보기]를 누르세요.</p></div>' +
      '<div class="toolbar-right">' + holdActions() + '</div></div>' +
    needsBoardHtml();
  bindBoardInputs();
  loadBoard();
}

function categoryChips() {
  const counts = new Map(state.categories.map(c => [c.name, c.count]));
  const names = ['전체', ...state.categories.map(c => c.name)];
  return names.map(name => {
    const active = state.games.category === name;
    const count = name === '전체' ? state.stats ? state.stats.items : '' : (counts.get(name) || 0);
    return '<button class="chip ' + (active ? 'active' : '') + '" data-action="cat" data-cat="' + esc(name) + '">' + esc(name) +
      '<span class="count">' + count + '</span></button>';
  }).join('');
}

function holdStats() {
  const s = state.stats;
  if (!s) return '';
  return '<div class="stat"><b>' + s.items + '종</b><span>게임 ' + s.games + ' · 기타 ' + s.etc + '</span></div>' +
    '<div class="stat"><b>' + s.totalQty.toLocaleString() + '개</b><span>전체 보유 합계</span></div>' +
    '<div class="stat"><b>' + ((s.memberTotals[state.me.id] || 0)) + '개</b><span>' + esc(state.me.name) + ' 보유</span></div>';
}

function gamesRows() {
  const g = state.games;
  if (!g.items.length) {
    return '<tr><td colspan="8"><div class="empty"><div class="big">🔍</div><b>조건에 맞는 게임이 없습니다.</b><br>다른 검색어나 분류를 골라 보세요.</div></td></tr>';
  }
  return g.items.map(item => {
    const cells = activeMembers().map(m => {
      const qty = item.qty[m.id] || 0;
      const avail = item.available[m.id] || 0;
      const onLoan = (item.onLoan || {})[m.id] || 0;
      const mine = m.id === state.me.id;
      const availLine = qty > 0 && avail !== qty ? '<small class="' + (avail > 0 ? 'warn' : '') + '">가용 ' + avail + '</small>' : '';
      /* 빌려와서 지금 들고 있는 수량 — 원소유자가 아니라 이 사람에게 있음 */
      const onLoanLine = onLoan > 0
        ? '<small class="onloan" title="다른 사람에게서 빌려와 지금 들고 있는 수량 (반납 완료 전까지 매일 표시)">+' + onLoan + ' 대여 중</small>'
        : '';
      if (mine) {
        return '<td class="mine"><button class="qty cell-btn" style="display:inline-flex;gap:4px;align-items:center;padding:4px 8px;border-radius:8px" data-action="edit-hold" data-id="' + item.id + '" title="내 수량 수정">' +
          '<span class="qty ' + (qty ? '' : 'zero') + '">' + qty + '</span>' +
          '<svg viewBox="0 0 24 24" style="width:13px;height:13px;fill:#9aa0a6"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25ZM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83Z"/></svg>' +
          '</button>' + availLine + onLoanLine + '</td>';
      }
      return '<td><span class="qty ' + (qty ? '' : 'zero') + '">' + qty + '</span>' + availLine + onLoanLine + '</td>';
    }).join('');
    const cat = [item.category, item.subcategory].filter(Boolean).join(' · ') || (item.kind === 'etc' ? '기타 물품' : '미분류');
    const addedLine = addedLineHtml(item);
    const notes = item.notes || [];
    const noteHtml = notes.length
      ? '<button class="note-chip" data-action="open-notes" data-id="' + item.id + '" data-name="' + esc(item.name) + '" title="특이사항 보기">⚠ ' + esc(notes[0].note.slice(0, 20)) + (notes[0].note.length > 20 ? '…' : '') + ' <span>' + esc(notes[0].memberName) + (notes.length > 1 ? ' +' + (notes.length - 1) : '') + '</span></button>'
      : '';
    return '<tr>' +
      '<td class="name">' + esc(item.name) + noteHtml +
        addedLine +
        whereaboutsHtml(item) +
        selfClaimHtml(item) +
        otherClaimHtml(item) +
        '<span class="cat">' + esc(cat) + '</span></td>' +
      cells +
      '<td><span class="qty">' + item.totalQty + '</span></td>' +
      '<td><button class="btn xs tonal" data-action="need-game" data-id="' + item.id + '" data-name="' + esc(item.name) + '">신청</button></td>' +
    '</tr>';
  }).join('');
}

/** 새로 추가한 게임의 추가 일시 · 최조 등록 소유자 (시트 603종은 표시하지 않습니다) */
function addedLineHtml(item) {
  if (!item || item.origin !== 'user') return '';
  const when = item.addedAtKst || '';
  const who = item.firstOwnerName || item.addedByName || '';
  if (!when && !who) return '';
  return '<span class="added-line" title="이 사이트에서 처음 추가한 시각과 그 소유자">추가: ' + esc(when) +
    (who ? ' · 최초 소유자 ' + esc(who) : '') + '</span>';
}

/** 📍 현 위치 — 지금 대여 중이거나 대여 요청된 건을 게임 이름 아래에 표시
 *  · 대여 중(active)은 반납 완료 전까지 매일 계속 보입니다.
 *  · 반납 예정일이 지났으면 `⚠️ 반납 지연 D+N` 을 함께 붙입니다.
 *  본인 보유분을 자기가 쓰는 건도 같은 줄로: `김선정 님 소유 → 김선정 님 (내 보유 사용)` */
function whereaboutsHtml(item) {
  const list = item.whereabouts || [];
  if (!list.length) return '';
  return list.map(w => {
    const self = !!w.isSelf || w.holderId === w.ownerId;
    const isActive = w.state === 'active';
    /* 서버(KST)가 계산한 overdue 를 우선 — 없으면 반납 예정일로 직접 비교 */
    const late = isActive && (w.overdue !== undefined
      ? !!w.overdue
      : !!(w.dueDate && w.dueDate < todayISO()));
    const lateBadge = late
      ? '<b class="late">⚠️ 반납 지연' + (Number(w.overdueDays) > 0 ? ' D+' + w.overdueDays : '') + '</b>'
      : '';
    const parts = [];
    if (!self) parts.push(esc(w.ownerName) + ' 소유');
    parts.push(w.qty + '개');
    if (w.changedKst || w.whenKst) parts.push('변경 ' + (w.changedKst || w.whenKst));
    if (isActive) {
      if (w.dueDate) parts.push('반납 ' + fmtShort(w.dueDate));
      if (self) {
        return '<span class="where-line active self' + (late ? ' late' : '') + '">📍 현 위치: ' + esc(w.ownerName) + ' 님 소유 → ' + esc(w.holderName) + ' 님 (내 보유 사용) 대여 중 (' + parts.join(' · ') + ')' + lateBadge + '</span>';
      }
      return '<span class="where-line active' + (late ? ' late' : '') + '">📍 현 위치: ' + esc(w.holderName) + ' 대여 중 (' + parts.join(' · ') + ')' + lateBadge + '</span>';
    }
    if (w.useDate) parts.push('사용 ' + fmtShort(w.useDate));
    if (self) {
      return '<span class="where-line self">📍 대여 요청: ' + esc(w.ownerName) + ' 님 소유 → ' + esc(w.holderName) + ' 님 (내 보유 사용) (' + parts.join(' · ') + ')</span>';
    }
    return '<span class="where-line">📍 대여 요청: ' + esc(w.holderName) + ' (' + parts.join(' · ') + ')</span>';
  }).join('');
}

/** 내가 내 보유분을 쓰는 건은 📍 현 위치에 같은 줄로 나오므로, 그 줄이 있으면 따로 적지 않습니다 */
function selfClaimHtml(item) {
  const meId = state.me ? state.me.id : 0;
  const mine = (item.claims || []).filter(c => c.isSelf && c.memberId === meId);
  if (!mine.length) return '';
  if ((item.whereabouts || []).some(w => (w.isSelf || w.holderId === w.ownerId) && w.holderId === meId)) return '';
  return '<span class="claim-line">내 사용: ' + claimText(mine) + '</span>';
}

/** 다른 사람이 그 날짜에 먼저 잡아 둔 건(내 보유분 사용 포함)은 선점으로 표시 */
function otherClaimHtml(item) {
  const meId = state.me ? state.me.id : 0;
  const others = (item.claims || []).filter(c => c.memberId !== meId && c.isSelf);
  if (!others.length) return '';
  return '<span class="claim-line muted">선점: ' + claimText(others) + '</span>';
}

function gamesPager() {
  const g = state.games;
  const from = g.total ? g.offset + 1 : 0;
  const to = Math.min(g.offset + g.items.length, g.total);
  return '<span>' + from + '–' + to + ' / ' + g.total + '종</span>' +
    '<span class="btns">' +
      '<button class="btn small" data-action="page" data-dir="-1" ' + (g.offset <= 0 ? 'disabled' : '') + '>이전</button>' +
      '<button class="btn small" data-action="page" data-dir="1" ' + (to >= g.total ? 'disabled' : '') + '>다음</button>' +
    '</span>';
}

function updateGamesTable() {
  const tbody = $('#gamesTbody');
  if (tbody) tbody.innerHTML = gamesRows();
  const pager = $('#gamesPager');
  if (pager) pager.innerHTML = gamesPager();
  const chips = $('#catChips');
  if (chips) chips.innerHTML = categoryChips();
  const stats = $('#holdStats');
  if (stats) stats.innerHTML = holdStats();
}

function bindHoldsInputs() {
  const search = $('#gameSearch');
  if (search) {
    search.addEventListener('input', () => {
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(() => {
        state.games.q = search.value.trim();
        state.games.offset = 0;
        loadGames();
      }, 250);
    });
  }
  const mine = $('#mineOnly');
  if (mine) mine.addEventListener('change', () => { state.games.mine = mine.checked; state.games.offset = 0; loadGames(); });
  const kind = $('#kindFilter');
  if (kind) kind.addEventListener('change', () => { state.games.kind = kind.value; state.games.offset = 0; loadGames(); });
  const added = $('#addedOnly');
  if (added) added.addEventListener('change', () => { state.games.addedOnly = added.checked; state.games.offset = 0; loadGames(); });
}

async function loadGames(extra) {
  Object.assign(state.games, extra || {});
  const g = state.games;
  const params = new URLSearchParams({
    q: g.q, category: g.category, kind: g.kind, limit: String(g.limit), offset: String(g.offset), date: todayISO()
  });
  if (g.mine) params.set('mine', '1');
  if (g.addedOnly) params.set('origin', 'user');
  if (g.loan) params.set('loan', g.loan);
  try {
    const data = await api('games?' + params.toString());
    state.games.items = data.games || [];
    state.games.total = data.total || 0;
    state.games.date = data.date;
    if (data.categories) state.categories = data.categories;
    if (state.tab === 'holds') {
      updateGamesTable();
      const bar = $('#loanBar');
      if (bar) bar.innerHTML = loansTabHtml();
    }
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* =====================================================================
   부족 사유 · 수량 이동 내역
   ===================================================================== */
async function openShortageModal(opts) {
  const o = opts || {};
  const gameId = Number(o.gameId);
  const qty = Number(o.qty) || 1;
  const useDate = o.useDate || todayISO();
  if (!gameId) return;
  openModal(
    '<div class="modal-head"><h2>⚠️ 부족 사유</h2><button class="icon-btn" data-action="close-modal" aria-label="닫기">✕</button></div>' +
    '<div class="modal-body" id="shortageBody"><div class="empty" style="padding:24px">불러오는 중…</div></div>',
    { wide: true }
  );
  try {
    let url = 'games/' + gameId + '/moves?date=' + encodeURIComponent(useDate) + '&qty=' + qty;
    if (o.ownerId) url += '&ownerId=' + encodeURIComponent(o.ownerId);
    const data = await api(url);
    const body = $('#shortageBody');
    if (body) body.innerHTML = shortageBodyHtml(data);
  } catch (err) {
    const body = $('#shortageBody');
    if (body) body.innerHTML = '<div class="summary-line" style="background:#fce8e6;color:#c5221f">' + esc(err.message) + '</div>';
  }
}

function shortageBodyHtml(d) {
  const t = d.totals;
  const reasons = [];
  if ((d.reasons || []).includes('claimed')) {
    reasons.push('<div class="reason"><b>먼저 신청한 분이 있어 부족합니다</b>' +
      '<span>총 보유 ' + t.holding + '개 중 ' + t.busy + '개가 이 날짜에 이미 나가 있습니다.</span></div>');
  }
  if ((d.reasons || []).includes('holding')) {
    reasons.push('<div class="reason"><b>원래 전체 보유 수량(' + t.holding + '개)이 요청 수량(' + d.qty + '개)보다 적어 부족합니다</b>' +
      '<span>빌려줄 수 있는 여유 자체가 모자랍니다.</span></div>');
  }
  if (d.owner && d.ownerShortage > 0) {
    reasons.push('<div class="reason"><b>' + esc(d.owner.name) + ' 님에게서 받기로 한 ' + d.needQty + '개 중 여유가 ' + d.owner.available + '개뿐입니다</b>' +
      '<span>' + (d.owner.available <= 0 ? '이 날짜에는 그분 몫이 이미 모두 나가 있습니다.' : '남은 ' + d.owner.available + '개까지만 받을 수 있습니다.') + '</span></div>');
  }
  if (!reasons.length) reasons.push('<div class="reason ok">지금은 부족하지 않습니다.</div>');

  const owners = d.owners.map(o =>
    '<tr>' +
      '<td><span class="who">' + avatar(o.memberId) + esc(o.name) + (o.memberId === d.mine.memberId ? ' <span class="badge info">나</span>' : '') + '</span></td>' +
      '<td><span class="qty">' + o.holding + '</span>개</td>' +
      '<td>' + (o.busy ? '<span class="qty warn">−' + o.busy + '</span>개' : '<span class="muted">-</span>') + '</td>' +
      '<td><b>' + o.available + '</b>개</td>' +
    '</tr>'
  ).join('');

  const moves = (d.claims || []).length
    ? d.claims.map(c =>
      '<div class="move-row">' +
        '<span class="when">' + esc(c.createdAtKst) + '</span>' +
        avatar(c.memberId) + '<b>' + esc(c.memberName) + '</b>' +
        '<span class="muted">→</span>' +
        (c.isSelf ? '<span class="badge self">본인 보유</span>' : '<span>' + esc(c.ownerName) + ' 님 소유</span>') +
        '<span class="qty">' + c.qty + '개</span>' +
        (c.state === 'active' ? badge('active', '대여 중') : badge('reserved', '받기로 함')) +
      '</div>').join('')
    : '<div class="empty" style="padding:16px">이 날짜에는 아직 아무도 가져가지 않았습니다.</div>';

  const shownShortage = (d.owner && d.ownerShortage > 0) ? d.ownerShortage : d.shortage;
  const ownerNote = (d.owner && d.ownerShortage > 0) ? ' (' + esc(d.owner.name) + ' 님 기준)' : '';
  return '<div class="summary-line">' +
      '<b>' + esc(d.game.name) + '</b> · ' + fmtDate(d.date) + ' 기준 — 요청 <b>' + d.qty + '개</b> · 내 보유 <b>' + d.mine.selfUsed + '개</b> 사용' +
      ' · 다른 분 여유 <b>' + d.othersAvailable + '개</b> → <b class="warn-text">부족 ' + shownShortage + '개' + ownerNote + '</b>' +
    '</div>' +
    '<div class="reason-list">' + reasons.join('') + '</div>' +
    '<p class="section-title" style="margin:14px 0 8px">소유자별 보유 수량</p>' +
    '<div class="table-wrap" style="border-radius:12px"><table class="history-table owner-table"><thead><tr><th>소유자</th><th>보유</th><th>이 날짜에 나감</th><th>남음</th></tr></thead><tbody>' + owners + '</tbody></table></div>' +
    '<p class="section-title" style="margin:16px 0 8px">수량 이동 내역 (신청 시각 순)</p>' +
    '<div class="move-list">' + moves + '</div>';
}

/* ---------------- 게임 추가 / 수량 수정 ---------------- */
function openAddGame() {
  const cats = state.categories.filter(c => c.name && c.name !== '미분류').map(c => '<option value="' + esc(c.name) + '">' + esc(c.name) + '</option>').join('');
  const owners = activeMembers().map(m =>
    '<option value="' + m.id + '"' + (m.id === state.me.id ? ' selected' : '') + '>' + esc(m.name) + (m.id === state.me.id ? ' (나)' : '') + '</option>'
  ).join('');
  openModal(
    '<div class="modal-head"><h2>새 게임 추가</h2><button class="icon-btn" data-action="close-modal" aria-label="닫기">✕</button></div>' +
    '<form id="addGameForm"><div class="modal-body">' +
      '<div class="form-row"><label for="agName">게임 이름</label><input class="input" id="agName" maxlength="80" placeholder="예: 윙스팬" required></div>' +
      '<div class="form-2">' +
        '<div class="form-row"><label for="agKind">종류</label><select class="input" id="agKind"><option value="game">보드게임</option><option value="etc">기타 물품(주사위·매트 등)</option></select></div>' +
        '<div class="form-row"><label for="agCategory">주제 분류</label><select class="input" id="agCategory"><option value="">미분류</option>' + cats + '</select></div>' +
      '</div>' +
      '<div class="form-2">' +
        '<div class="form-row"><label for="agSub">소분류 (선택)</label><input class="input" id="agSub" maxlength="40" placeholder="예: 수연산"></div>' +
        '<div class="form-row"><label for="agQty">보유 수량</label><input class="input" id="agQty" type="number" min="0" max="999" value="1"></div>' +
      '</div>' +
      '<div class="form-row"><label for="agOwner">소유자 이름</label><select class="input" id="agOwner">' + owners + '</select>' +
        '<p class="small muted" style="margin-top:4px">이 게임을 가진 사람을 골랐습니다. 기본은 지금 본인입니다.</p></div>' +
      '<p class="small muted">이미 있는 이름이면 추가되지 않습니다. 그때는 목록에서 소유자 수량을 고쳐 주세요. 추가한 시각과 최초 소유자는 목록에 자동으로 남습니다.</p>' +
    '</div><div class="modal-foot"><button type="button" class="btn text" data-action="close-modal">취소</button><button class="btn filled" type="submit">추가</button></div></form>',
    { wide: false }
  );
}

function openEditHold(gameId) {
  const item = state.games.items.find(g => g.id === Number(gameId));
  if (!item) return;
  openModal(
    '<div class="modal-head"><h2>' + esc(item.name) + '</h2><button class="icon-btn" data-action="close-modal" aria-label="닫기">✕</button></div>' +
    '<form id="editHoldForm" data-id="' + item.id + '"><div class="modal-body">' +
      '<div class="summary-line">' + esc(state.me.name) + '님의 보유 <b>' + (item.qty[state.me.id] || 0) + '개</b> · 지금 대여·사용 중 <b>' + ((item.qty[state.me.id] || 0) - (item.available[state.me.id] || 0)) + '개</b></div>' +
      '<div class="form-row"><label for="ehQty">내 보유 수량</label><input class="input" id="ehQty" type="number" min="0" max="999" value="' + (item.qty[state.me.id] || 0) + '" required></div>' +
      '<p class="small muted">대여·사용 중인 수량보다 적게는 줄일 수 없습니다. 반납을 먼저 완료해 주세요.</p>' +
    '</div><div class="modal-foot"><button type="button" class="btn text" data-action="close-modal">취소</button><button class="btn filled" type="submit">저장</button></div></form>'
  );
}

/* =====================================================================
   필요 신청 · 매칭
   ===================================================================== */
function needsMineHtml() {
  return '<div class="grid-2">' +
      '<div class="card">' +
        '<div class="card-head"><h3>새 필요 신청</h3><span class="small muted">내 보유분 → 다른 사람 순서로 채웁니다</span></div>' +
        '<form id="needForm">' +
          '<div class="form-row"><label>게임</label><div class="combo">' +
            '<input class="input" id="needGameInput" placeholder="게임 이름을 입력해 찾기" autocomplete="off">' +
            '<div class="combo-list hidden" id="needComboList"></div>' +
          '</div><p class="small muted" id="needGameInfo">보유 목록에서 게임을 골라 주세요.</p></div>' +
          '<div class="form-2">' +
            '<div class="form-row"><label for="needQty">필요 수량</label><input class="input" id="needQty" type="number" min="1" max="99" value="1" required></div>' +
            '<div class="form-row"><label for="needDate">사용 날짜</label><input class="input" id="needDate" type="date" value="' + esc(state.needDate || todayISO()) + '" required></div>' +
          '</div>' +
          '<div class="form-row"><label>주차로 빠르게 고르기</label><div id="needWeekPicks">' + needWeekPickerHtml() + '</div></div>' +
          '<div class="form-row"><label for="needMemo">메모 (선택)</label><input class="input" id="needMemo" maxlength="200" placeholder="예: 3학년 수업, 모임일"></div>' +
          '<div class="form-actions"><button class="btn filled" type="submit">신청하기</button></div>' +
        '</form>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-head"><h3>내 신청 현황</h3><span class="acts">' +
          '<button class="btn small text" data-action="refresh-needs">새로고침</button>' +
        '</span></div>' +
        '<div id="needList" class="need-list">' + needListHtml() + '</div>' +
      '</div>' +
    '</div>';
}

/* =====================================================================
   전체 멤버 신청 · 매칭 현황 (서브탭)
   ===================================================================== */
function needsBoardHtml() {
  return '<div class="card board-card">' +
    '<div class="board-toolbar">' +
      '<div class="chip-row" id="boardRangeChips">' + boardRangeChips() + '</div>' +
      '<div class="board-dates">' +
        '<input class="input" id="boardFrom" type="date" value="' + esc(state.board.from) + '" aria-label="시작 날짜">' +
        '<span class="muted small">~</span>' +
        '<input class="input" id="boardTo" type="date" value="' + esc(state.board.to) + '" aria-label="끝 날짜">' +
        '<button class="btn small text" data-action="board-refresh">새로고침</button>' +
      '</div>' +
    '</div>' +
    '<div id="boardWeekPicks">' + boardWeekPickerHtml() + '</div>' +
    '<div class="chip-row" id="boardStatusChips">' + boardStatusChips() + '</div>' +
    '<div class="chip-row member-chips" id="boardMemberChips">' + boardMemberChips() + '</div>' +
    '<div class="board-totals" id="boardTotals">' + boardTotalsHtml() + '</div>' +
    '<div class="board-groups" id="boardGroups">' + boardGroupsHtml() + '</div>' +
  '</div>';
}

function boardRangeChips() {
  const options = [['all', '전체 기간'], ['this', '이번 주'], ['next', '다음 주'], ['custom', '직접 선택']];
  return options.map(([value, label]) =>
    '<button class="chip ' + (state.board.range === value ? 'active' : '') + '" data-action="board-range" data-range="' + value + '">' + label + '</button>'
  ).join('');
}

function boardStatusChips() {
  const options = [['all', '전체 상태'], ['open', '부족'], ['matched', '채움']];
  return options.map(([value, label]) =>
    '<button class="chip ' + (state.board.status === value ? 'active' : '') + '" data-action="board-status" data-status="' + value + '">' + label + '</button>'
  ).join('');
}

function boardMemberChips() {
  const d = state.board.data;
  if (!d) return '';
  let html = '<button class="chip ' + (!state.board.memberId ? 'active' : '') + '" data-action="board-member" data-id="0">' +
    '전체 <span class="count">' + d.totals.needs + '건</span></button>';
  for (const m of d.members) {
    if (!m.active && !m.counts.needs) continue;
    html += '<button class="chip ' + (state.board.memberId === m.memberId ? 'active' : '') + '" data-action="board-member" data-id="' + m.memberId + '">' +
      '<i class="dot" style="background:' + esc(m.color || '#1a73e8') + '"></i>' + esc(m.name) +
      '<span class="count">' + m.counts.needs + '건' + (m.counts.open ? ' · 부족 ' + m.shortage : '') + '</span></button>';
  }
  return html;
}

function boardTotalsHtml() {
  const d = state.board.data;
  if (!d) return '';
  const t = d.totals;
  const firstOpen = d.members.flatMap(m => m.needs).find(n => n.status === 'open');
  return '<span>신청 <b>' + t.needs + '</b>건</span>' +
    '<span>요청 <b>' + t.qty + '</b>개</span>' +
    '<span>내 보유 <b>' + t.selfQty + '</b>개</span>' +
    '<span>빌림 <b>' + t.borrowedQty + '</b>개</span>' +
    '<span class="' + (t.shortage ? 'warn' : 'ok') + '">' + (t.shortage ? '부족 ' + t.shortage + '개' : '부족 없음') + '</span>' +
    (firstOpen ? shortButton({ gameId: firstOpen.gameId, gameName: firstOpen.gameName, qty: firstOpen.qty, useDate: firstOpen.useDate, shortage: firstOpen.remaining }) : '');
}

function boardNeedRow(n) {
  const status = n.status === 'open' ? shortButton({ gameId: n.gameId, gameName: n.gameName, qty: n.qty, useDate: n.useDate, shortage: n.remaining })
    : (n.status === 'matched' ? badge('matched', '채움') : badge(n.status));
  const parts = [];
  if (n.selfQty) parts.push('내 보유 <b>' + n.selfQty + '</b>개');
  for (const a of (n.allocations || []).filter(x => !x.isSelf)) {
    parts.push('<b>' + esc(a.providerName) + '</b> 님에게서 ' + a.qty + '개');
  }
  if (!parts.length) parts.push('<span class="muted">아직 받을 사람 없음</span>');
  const borrowedDue = (n.allocations || []).find(a => !a.isSelf);
  return '<div class="bm-need ' + (n.status === 'matched' ? 'matched' : 'open') + '">' +
    '<span class="bn-title">' + esc(n.gameName) + '</span>' +
    '<span class="badge info">' + n.qty + '개</span>' + status +
    '<span class="bn-date">' + fmtDate(n.useDate) + (borrowedDue && borrowedDue.dueDate ? ' · 반납 ' + fmtShort(borrowedDue.dueDate) : '') +
      (n.createdAtKst ? ' · 신청 ' + esc(n.createdAtKst) : '') + '</span>' +
    '<span class="bn-alloc">' + parts.join(' · ') + '</span>' +
  '</div>';
}

function boardMemberCard(m) {
  const head = '<div class="bm-head">' + avatar(m.memberId) +
    '<b>' + esc(m.name) + '</b>' +
    (m.counts.needs
      ? '<span class="badge info">신청 ' + m.counts.needs + '건</span>' +
        '<span class="badge self">' + m.qty + '개</span>' +
        (m.counts.open ? '<span class="badge open">부족 ' + m.shortage + '개</span>' : '<span class="badge matched">모두 채움</span>')
      : '<span class="muted small">신청 없음</span>') +
    '</div>';
  if (!m.counts.needs) return '<div class="board-member empty-member">' + head + '</div>';
  return '<div class="board-member">' + head +
    '<div class="bm-list">' + m.needs.map(boardNeedRow).join('') + '</div>' +
  '</div>';
}

function boardGroupsHtml() {
  const d = state.board.data;
  if (!d) return '<div class="empty">불러오는 중…</div>';
  if (!d.totals.needs && !state.board.memberId) {
    return '<div class="empty"><div class="big">🗓</div><b>이 기간에 올라온 신청이 없습니다.</b><br>기간을 바꾸거나 ‘전체 기간’을 골라 보세요.</div>';
  }
  const list = d.members.filter(m => m.active || m.counts.needs);
  const shown = state.board.memberId ? list.filter(m => m.memberId === state.board.memberId) : list;
  if (!shown.length) return '<div class="empty">조건에 맞는 신청이 없습니다.</div>';
  return shown.map(boardMemberCard).join('');
}

function boardVisible() {
  return state.tab === 'holds' && state.holdsView === 'board';
}

function paintBoard() {
  if (!boardVisible()) return;
  const range = $('#boardRangeChips'); if (range) range.innerHTML = boardRangeChips();
  const status = $('#boardStatusChips'); if (status) status.innerHTML = boardStatusChips();
  const chips = $('#boardMemberChips'); if (chips) chips.innerHTML = boardMemberChips();
  const totals = $('#boardTotals'); if (totals) totals.innerHTML = boardTotalsHtml();
  const groups = $('#boardGroups'); if (groups) groups.innerHTML = boardGroupsHtml();
  const from = $('#boardFrom'); if (from && from.value !== state.board.from) from.value = state.board.from;
  const to = $('#boardTo'); if (to && to.value !== state.board.to) to.value = state.board.to;
  const picks = $('#boardWeekPicks'); if (picks) picks.innerHTML = boardWeekPickerHtml();
}

function boardRangeFor(kind) {
  if (kind === 'this') { const start = mondayOf(todayISO()); return { from: start, to: addDays(start, 6) }; }
  if (kind === 'next') { const start = addDays(mondayOf(todayISO()), 7); return { from: start, to: addDays(start, 6) }; }
  if (kind === 'custom') return { from: state.board.from, to: state.board.to };
  return { from: '', to: '' };
}

/** 전체 멤버 현황 — 그 달의 월요일 주차 버튼 */
function boardWeekPickerHtml() {
  const selected = state.board.from ? mondayOf(state.board.from) : '';
  return weekPickerHtml({
    month: state.boardMonth,
    selected,
    pick: 'board-week',
    nav: 'board-month',
    today: 'board-this',
    todayLabel: '이번 주'
  });
}

async function loadBoard() {
  if (!boardVisible()) return;
  const groupsBox = $('#boardGroups');
  if (groupsBox && !state.board.data) groupsBox.innerHTML = '<div class="empty">불러오는 중…</div>';
  const params = new URLSearchParams();
  if (state.board.from) params.set('from', state.board.from);
  if (state.board.to) params.set('to', state.board.to);
  if (state.board.status && state.board.status !== 'all') params.set('status', state.board.status);
  try {
    const data = await api('needs/board?' + params.toString());
    state.board.data = data;
    paintBoard();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function bindBoardInputs() {
  const from = $('#boardFrom');
  if (from) from.addEventListener('change', () => {
    state.board.from = from.value;
    state.board.range = 'custom';
    loadBoard();
  });
  const to = $('#boardTo');
  if (to) to.addEventListener('change', () => {
    state.board.to = to.value;
    state.board.range = 'custom';
    loadBoard();
  });
}

function reloadNeedsViews() {
  loadNeeds();
  if (boardVisible()) loadBoard();
}

function needListHtml() {
  if (!state.needs.length) {
    return '<div class="empty"><div class="big">📝</div><b>아직 올린 신청이 없습니다.</b><br>필요한 게임을 신청하면 내 보유분부터 차감합니다.</div>';
  }
  const openList = state.needs.filter(n => n.status === 'open');
  const banner = openList.length
    ? '<div class="short-banner">⚠️ 부족한 신청 <b>' + openList.length + '건</b> · 받을 사람을 고르면 채울 수 있습니다' +
      (openList.length ? ' <button class="short-btn" data-action="shortage" data-game="' + openList[0].gameId + '" data-name="' + esc(openList[0].gameName) +
        '" data-qty="' + openList[0].qty + '" data-date="' + esc(openList[0].useDate) + '" data-short="' + openList[0].remaining + '">첫 부족 사유 보기</button>' : '') +
      '</div>'
    : '';
  return banner + state.needs.map(n => {
    const statusBadge = n.status === 'matched' ? badge('matched', '수량 채움')
      : (n.status === 'cancelled' ? badge('cancelled') : shortButton({ gameId: n.gameId, gameName: n.gameName, qty: n.qty, useDate: n.useDate, shortage: n.remaining }));
    const allocs = n.allocations.length ? n.allocations.map(a => allocRow(n, a)).join('') : '<div class="alloc-row muted">아직 받을 사람이 정해지지 않았습니다.</div>';
    const cardClass = n.status === 'matched' ? ' matched' : (n.status === 'cancelled' ? ' cancelled' : ' open');
    return '<div class="need-card' + cardClass + '">' +
      '<div class="top"><span class="title">' + esc(n.gameName) + '</span><span class="badge info">' + n.qty + '개</span>' + statusBadge +
        '<span class="meta">' + fmtDate(n.useDate) + (n.createdAtKst ? ' · 신청 ' + esc(n.createdAtKst) : '') + (n.memo ? ' · ' + esc(n.memo) : '') + '</span></div>' +
      '<div class="alloc">' + allocs + '</div>' +
      '<div class="foot">' +
        '<span class="small muted">' + esc(n.memberName) + ' 신청 · ' + n.allocatedQty + '/' + n.qty + '개 배정</span>' +
        '<span class="acts">' +
          (n.remaining > 0 && n.status !== 'cancelled' ? '<button class="btn xs filled" data-action="match-need" data-id="' + n.id + '">받을 사람 고르기</button>' : '') +
          (n.status !== 'cancelled'
            ? '<button class="btn xs text danger" data-action="cancel-need" data-id="' + n.id + '">신청 취소</button>'
            : '<button class="btn xs filled" data-action="re-need" data-id="' + n.id + '" data-name="' + esc(n.gameName) + '">↻ 다시 신청</button>') +
          '<button class="btn xs text danger" data-action="delete-need" data-id="' + n.id + '" data-name="' + esc(n.gameName) + '" data-qty="' + n.qty + '" data-date="' + esc(n.useDate) + '">삭제</button>' +
        '</span>' +
      '</div></div>';
  }).join('');
}

function allocRow(need, a) {
  const meName = state.me ? state.me.name : '';
  const stateHtml = badge(a.state) + (a.changedKst ? ' <span class="tiny muted">' + esc(a.changedKst) + '</span>' : '');
  if (a.isSelf) {
    return '<div class="alloc-row"><span class="who">' + avatar(need.memberId) + esc(need.memberName) + ' 님 소유</span><span class="badge self">내 보유분</span>' +
      stateHtml +
      '<span class="muted">' + a.qty + '개 · ' + fmtDate(a.dueDate || need.useDate) + '까지</span>' +
      '<span class="dir">→ ' + esc(meName) + ' 님이 사용</span></div>';
  }
  const overdue = a.dueDate && a.dueDate < todayISO() && (a.state === 'reserved' || a.state === 'active');
  return '<div class="alloc-row">' +
    '<span class="who">' + avatar(a.providerId) + esc(a.ownerName || a.providerName) + ' 님 소유</span>' +
    stateHtml + (overdue ? badge('overdue') : '') +
    '<span class="muted">' + a.qty + '개 · ' + fmtDate(a.dueDate) + (a.extendedCount ? ' · 연장 ' + a.extendedCount + '회' : '') + '</span>' +
    '<span class="dir">→ ' + esc(meName) + ' 님께 전달</span>' +
    '<span class="spacer"></span><span class="acts"><span class="tiny muted">상태 변경은 내 대여 관리에서</span></span></div>';
}

function bindNeedForm() {
  const input = $('#needGameInput');
  if (!input) return;
  input.addEventListener('input', () => {
    state.needGame = null;
    const q = input.value.trim();
    const info = $('#needGameInfo');
    if (info) info.textContent = q ? '검색 중…' : '보유 목록에서 게임을 골라 주세요.';
    clearTimeout(state.searchTimer);
    if (!q) { hideCombo(); return; }
    state.searchTimer = setTimeout(async () => {
      try {
        const data = await api('games?' + new URLSearchParams({ q, limit: '8' }));
        state.comboResults = data.games || [];
        renderCombo(state.comboResults);
      } catch (err) { console.warn(err); }
    }, 220);
  });
  const form = $('#needForm');
  if (form) form.addEventListener('submit', onNeedSubmit);
  const date = $('#needDate');
  if (date) date.addEventListener('change', () => {
    state.needDate = date.value || todayISO();
    state.needMonth = monthKeyOf(state.needDate);
    refreshNeedWeekPicks();
  });
}

/** 사용 날짜 — 그 달의 월요일 주차 버튼 */
function needWeekPickerHtml() {
  return weekPickerHtml({
    month: state.needMonth,
    selected: mondayOf(state.needDate || todayISO()),
    pick: 'need-pick',
    nav: 'need-month',
    today: 'need-today',
    todayLabel: '이번 주'
  });
}
function refreshNeedWeekPicks() {
  const box = $('#needWeekPicks');
  if (box) box.innerHTML = needWeekPickerHtml();
}

function renderCombo(items) {
  const list = $('#needComboList');
  if (!list) return;
  if (!items.length) {
    list.innerHTML = '<div class="combo-item muted">검색 결과가 없습니다. 목록에 없으면 먼저 게임을 추가해 주세요.</div>';
    list.classList.remove('hidden');
    return;
  }
  list.innerHTML = items.map((it, idx) =>
    '<button type="button" class="combo-item" data-action="pick-game" data-idx="' + idx + '">' +
      '<span>' + esc(it.name) + '</span>' +
      '<small>' + esc([it.category, it.subcategory].filter(Boolean).join(' · ') || '미분류') + ' · 내 ' + (it.qty[state.me.id] || 0) + '개(가용 ' + (it.available[state.me.id] || 0) + ')</small>' +
    '</button>'
  ).join('');
  list.classList.remove('hidden');
}

function hideCombo() {
  const list = $('#needComboList');
  if (list) list.classList.add('hidden');
}

async function onNeedSubmit(ev) {
  ev.preventDefault();
  if (!state.needGame) { toast('게임을 먼저 골라 주세요.', 'error'); return; }
  const qty = Number($('#needQty').value);
  const useDate = $('#needDate').value;
  const memo = $('#needMemo').value.trim();
  try {
    const data = await api('needs', { method: 'POST', body: { gameId: state.needGame.id, qty, useDate, memo } });
    hideCombo();
    $('#needGameInput').value = '';
    const info = $('#needGameInfo');
    if (info) info.textContent = '보유 목록에서 게임을 골라 주세요.';
    state.needGame = null;
    await loadNeeds();
    await openMatchStep(data.need, data.candidates, data.selfUsed, data.shortage);
    loadGames();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function loadNeeds() {
  try {
    const data = await api('needs?scope=mine&status=all');
    state.needs = data.needs || [];
    const box = $('#needList');
    if (box) box.innerHTML = needListHtml();
    if (state.tab === 'holds' && state.holdsView === 'needs') {
      const cnt = state.needs.filter(n => n.status === 'open').length;
      const head = $('.page-sub');
      if (head) head.textContent = TAB_TITLES.needs[1] + (cnt ? ' · 부족한 신청 ' + cnt + '건' : '');
    }
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ---------------- 매칭 모달 ---------------- */
/* 매칭 모달 맨 첫 줄 — 내 보유분(신청할 때 이미 내 몫으로 차감된 수량).
   테스트에서 이 두 함수를 app.js 에서 그대로 떼어 실행해 확인합니다. */
function matchSelfPlan(need, selfUsed) {
  const n = need || {};
  const info = n.selfInfo || {};
  const needQty = Math.max(0, Number(n.qty) || 0);
  const holding = Math.max(0, Number(info.holding) || 0);
  const usedFromInfo = Math.max(0, Number(info.used) || 0);
  let used = Number(selfUsed);
  if (!Number.isFinite(used) || used < 0) used = usedFromInfo;
  if (!used) used = usedFromInfo;
  if (needQty > 0) used = Math.min(used, needQty);
  if (used <= 0 && holding <= 0) return null;
  const available = Math.max(0, Number(info.available) || 0);
  const name = info.name || n.memberName || '나';
  return {
    memberId: Number(info.memberId || n.memberId || 0),
    name: name,
    color: info.color || '',
    holding: holding,
    available: available,
    qty: used,
    checked: used > 0,
    label: name + ' 님 소유',
    tag: '(내 보유)',
    sub: used > 0
      ? '보유 ' + holding + '개 · 이번 신청에 ' + used + '개 사용'
      : '보유 ' + holding + '개 · 이번 신청에는 쓰지 않음' + (available > 0 ? ' (지금 여유 ' + available + '개)' : '')
  };
}

function matchSelfRowHtml(plan) {
  if (!plan) return '';
  const ch = String(plan.name || '?').slice(0, 1);
  return '<label class="cand self' + (plan.checked ? ' selected' : '') + '" data-self-row="1">' +
    '<input type="checkbox" data-self-check="1" ' + (plan.checked ? 'checked ' : '') + 'disabled aria-label="내 보유분 자동 사용">' +
    '<span class="avatar" style="background:' + esc(plan.color || '#1a73e8') + '">' + esc(ch) + '</span>' +
    '<span class="info"><b>' + esc(plan.label) + '</b> <span class="self-tag">' + esc(plan.tag) + '</span>' +
      '<small>' + esc(plan.sub) + '</small></span>' +
    '<input class="qty-input" type="number" value="' + plan.qty + '" data-self-qty="1" disabled aria-label="내 보유분 사용 수량">' +
  '</label>';
}

async function openMatchStep(need, candidates, selfUsed, shortage) {
  const selfSum = (need.allocations || []).filter(a => a.isSelf && a.state !== 'cancelled').reduce((sum, a) => sum + a.qty, 0);
  const used = (selfUsed === null || selfUsed === undefined) ? selfSum : selfUsed;
  const left = (shortage === null || shortage === undefined) ? need.remaining : shortage;
  const selfPlan = matchSelfPlan(need, used);
  const selfRow = matchSelfRowHtml(selfPlan);
  state.pending = { need, candidates: candidates || need.candidates || [], selfUsed: used, shortage: left, selfPlan };
  const cands = state.pending.candidates;
  let leftToPick = Math.max(0, left);
  const rows = cands.map(c => {
    const max = Math.max(0, c.available);
    const picked = Math.min(max, leftToPick);
    leftToPick -= picked;
    return '<label class="cand' + (picked > 0 ? ' selected' : '') + '" data-cand="' + c.memberId + '">' +
      '<input type="checkbox" data-cand-check="' + c.memberId + '" ' + (picked > 0 ? 'checked' : '') + (max > 0 ? '' : ' disabled') + '>' +
      avatar(c.memberId) +
      '<span class="info"><b>' + esc(c.name) + ' 님 소유</b><small>보유 ' + c.holding + '개 · 여유 ' + c.available + '개</small>' +
        ((c.claims || []).length ? '<small class="note-line">선점 ' + claimText(c.claims) + '</small>' : '') +
        (c.note ? '<small class="note-line">⚠ ' + esc(c.note) + '</small>' : '') + '</span>' +
      '<input class="qty-input" type="number" min="0" max="' + max + '" value="' + picked + '" data-cand-qty="' + c.memberId + '" ' + (max > 0 ? '' : 'disabled') + '>' +
    '</label>';
  }).join('');

  const canAuto = cands.some(c => c.available > 0);
  const selfQty = selfPlan ? selfPlan.qty : 0;
  const showList = !!selfRow || left > 0;
  openModal(
    '<div class="modal-head"><h2>' + esc(need.gameName) + ' 받기</h2><button class="icon-btn" data-action="close-modal" aria-label="닫기">✕</button></div>' +
    '<div class="modal-body">' +
      '<div class="summary-line">필요 <b>' + need.qty + '개</b> · 내 보유분에서 <b>' + selfQty + '개</b> 사용' +
        (left > 0 ? ' · <b>' + left + '개</b> 부족' : ' · <b>모두 채웠습니다</b>') + '</div>' +
      ((need.claims || []).length
        ? '<div class="claim-box"><b>선점 현황</b> — 이 날짜에 이미 나가 있음: ' + claimText(need.claims) + '</div>'
        : '') +
      (showList
        ? '<p class="section-title" style="margin-top:4px">누구에게 받을까요?</p>' +
          '<div class="cand-list">' + selfRow + (left > 0 ? rows : '') + '</div>' +
          (left > 0
            ? '<p class="small muted" style="margin-top:10px">' + (selfRow ? '내 보유분은 이미 내 몫으로 잡혀 있어요. ' : '') +
              '여유 수량까지만 고를 수 있습니다. 직접 고르거나, 여유가 많은 사람부터 자동으로 받을 수 있어요.</p>'
            : '<p class="small muted" style="margin-top:10px">내 보유분으로 충분해서 다른 사람에게 받을 필요가 없습니다.</p>')
        : '<p class="small muted">이미 필요한 수량이 모두 채워져 있습니다.</p>') +
    '</div>' +
    '<div class="modal-foot">' +
      '<button class="btn text" data-action="close-modal">나중에</button>' +
      (left > 0 && canAuto ? '<button class="btn" data-action="auto-match" data-id="' + need.id + '">자동 매칭</button>' +
        '<button class="btn filled" data-action="manual-match" data-id="' + need.id + '">선택한 사람에게 받기</button>' : '') +
    '</div>'
  );
}

/* ---------------- 연장 모달 ---------------- */
function openExtend(allocationId, currentDue) {
  const def = currentDue ? addDays(currentDue, 7) : addDays(todayISO(), 7);
  openModal(
    '<div class="modal-head"><h2>반납 기간 연장</h2><button class="icon-btn" data-action="close-modal" aria-label="닫기">✕</button></div>' +
    '<form id="extendForm" data-id="' + allocationId + '"><div class="modal-body">' +
      '<div class="summary-line">지금 반납 예정일 <b>' + (currentDue ? fmtDate(currentDue) : '없음') + '</b></div>' +
      '<div class="form-row"><label for="extDate">새 반납 예정일</label><input class="input" id="extDate" type="date" value="' + def + '" min="' + (currentDue || todayISO()) + '" required></div>' +
      '<div class="form-row"><label for="extMemo">메모 (선택)</label><input class="input" id="extMemo" maxlength="100" placeholder="예: 다음 주 모임까지"></div>' +
    '</div><div class="modal-foot"><button type="button" class="btn text" data-action="close-modal">취소</button><button class="btn filled" type="submit">연장하기</button></div></form>'
  );
}

/* ---------------- 반납 · 특이사항 ---------------- */
function findAnyAllocation(id) {
  const fromNeeds = state.needs.flatMap(n => (n.allocations || []).map(a => Object.assign({ gameName: n.gameName }, a)));
  return fromNeeds.find(a => a.id === Number(id)) || state.rentals.find(a => a.id === Number(id)) || null;
}

function openReturnModal(id, label, ctx, opts) {
  const o = opts || {};
  const a = ctx ? Object.assign({}, ctx) : findAnyAllocation(id);
  const editMode = o.mode === 'edit';
  const actionLabel = editMode ? '반납 메모 수정' : (label || '반납 완료');
  const memo = o.memo !== undefined ? o.memo : (editMode && a ? lastReturnMemo(a.memo) : '');
  const ownerNote = a && a.ownerNote ? '<div class="note-inline" style="margin-bottom:10px">⚠ ' + esc(a.ownerNote) + '</div>' : '';
  openModal(
    '<div class="modal-head"><h2>' + esc(actionLabel) + '</h2><button class="icon-btn" data-action="close-modal" aria-label="닫기">✕</button></div>' +
    '<form id="returnForm" data-id="' + id + '" data-mode="' + (editMode ? 'edit' : (o.mode || 'return')) + '"><div class="modal-body">' +
      (a ? (() => {
        const owner = a.ownerName || a.providerName || '';
        const dir = a.relation === 'lent'
          ? esc(a.requesterName || '') + ' 님에게서 돌려받음'
          : esc(owner) + ' 님께 반납';
        return '<div class="summary-line"><b>' + esc(owner) + ' 님 소유</b> · ' + esc(a.gameName || '') + ' (' + a.qty + '개) → ' + dir + '</div>';
      })() : '') +
      ownerNote +
      '<div class="form-row"><label for="returnMemo">부속품 · 특이사항 (선택)</label>' +
        '<textarea class="input" id="returnMemo" rows="3" maxlength="200" placeholder="예: 주사위 1개 분실 / 카드 상태 양호 / 이상 없음">' + esc(memo) + '</textarea></div>' +
      '<div class="chips"><button type="button" class="chip" data-action="fill-return" data-text="이상 없음">이상 없음</button>' +
        '<button type="button" class="chip" data-action="fill-return" data-text="부속품 확인 필요">부속품 확인 필요</button>' +
        '<button type="button" class="chip" data-action="fill-return" data-text="">지우기</button></div>' +
      '<p class="small muted" style="margin:10px 0 0">' + (editMode
        ? '고친 내용은 배정 메모와 빌려준 분의 게임 특이사항에 함께 반영됩니다.'
        : '적은 내용은 빌려준 분의 이 게임 특이사항으로도 기록되어, 다음에 빌릴 때 ⚠ 배지로 보입니다. 비워 두고 바로 완료해도 됩니다.') + '</p>' +
    '</div><div class="modal-foot"><button type="button" class="btn text" data-action="close-modal">취소</button>' +
      '<button class="btn filled" type="submit">' + (editMode ? '메모 저장' : esc(actionLabel)) + '</button></div></form>'
  );
}

/** 배정 메모에서 마지막으로 적은 반납 메모만 골라냅니다. ('2026-11-30 반납: …') */
function lastReturnMemo(memo) {
  const parts = String(memo || '').split(' | ');
  for (let i = parts.length - 1; i >= 0; i--) {
    const m = /^\d{4}-\d{2}-\d{2} 반납: ([\s\S]*)$/.exec(parts[i]);
    if (m) return m[1].trim();
  }
  return '';
}

async function openNotes(gameId, gameName) {
  try {
    const data = await api('game-notes?gameId=' + gameId);
    state.notesData = { game: data.game, notes: data.notes || [] };
    renderNotesModal();
  } catch (err) { toast(err.message, 'error'); }
}

function renderNotesModal() {
  const d = state.notesData;
  if (!d) return;
  const rows = (d.notes || []).length
    ? d.notes.map(n => '<div class="note-row ' + (n.status === 'resolved' ? 'resolved' : '') + '">' +
        avatar(n.memberId) +
        '<div class="note-main"><b>' + esc(n.memberName) + '</b> ' +
          (n.status === 'resolved' ? badge('matched', '해결됨') : badge('overdue', '주의')) +
          ' <span class="tiny muted">' + esc(String(n.updatedAt || '').slice(0, 10)) + '</span>' +
          '<p>' + esc(n.note) + '</p></div>' +
        '<span class="acts">' +
          '<button class="btn xs text" data-action="note-edit" data-id="' + n.id + '">수정</button>' +
          '<button class="btn xs text" data-action="note-resolve" data-id="' + n.id + '" data-status="' + n.status + '">' + (n.status === 'resolved' ? '다시 열기' : '해결') + '</button>' +
          '<button class="btn xs text danger" data-action="note-delete" data-id="' + n.id + '">삭제</button>' +
        '</span></div>').join('')
    : '<div class="empty" style="padding:20px">아직 기록된 특이사항이 없습니다.</div>';

  const ownerOptions = activeMembers().map(m => '<option value="' + m.id + '">' + esc(m.name) + '</option>').join('');
  openModal(
    '<div class="modal-head"><h2>⚠ ' + esc(d.game.name) + ' 특이사항</h2><button class="icon-btn" data-action="close-modal" aria-label="닫기">✕</button></div>' +
    '<div class="modal-body">' +
      '<div class="note-list">' + rows + '</div>' +
      '<div class="note-add"><p class="section-title" style="margin:14px 0 8px">특이사항 추가 · 수정</p>' +
        '<div class="form-2"><div class="form-row"><label for="noteOwner">누구의 게임</label><select class="input" id="noteOwner">' + ownerOptions + '</select></div>' +
        '<div class="form-row"><label for="noteText">내용</label><input class="input" id="noteText" maxlength="200" placeholder="예: 주사위 1개 분실"></div></div>' +
        '<div class="form-actions"><button class="btn tonal" data-action="note-add" data-game="' + d.game.id + '">저장</button></div>' +
      '</div>' +
      '<p class="small muted">반납할 때 적은 메모도 여기에 자동으로 쌓입니다. 해결되면 ‘해결’을 눌러 배지를 내릴 수 있습니다.</p>' +
    '</div>'
  );
}

function openNoteEdit(note) {
  openModal(
    '<div class="modal-head"><h2>특이사항 수정</h2><button class="icon-btn" data-action="close-modal" aria-label="닫기">✕</button></div>' +
    '<form id="noteEditForm" data-id="' + note.id + '"><div class="modal-body">' +
      '<div class="form-row"><label for="noteEditText">내용</label><textarea class="input" id="noteEditText" rows="3" maxlength="200">' + esc(note.note) + '</textarea></div>' +
    '</div><div class="modal-foot"><button type="button" class="btn text" data-action="close-modal">취소</button><button class="btn filled" type="submit">저장</button></div></form>'
  );
}

/* =====================================================================
   이번 주 대여 및 반납
   ===================================================================== */
function renderWeek(main) {
  const w = state.week;
  if (!w) { main.innerHTML = pageHead('week') + '<div class="empty">불러오는 중…</div>'; return; }
  const isThisWeek = w.weekStart === mondayOf(todayISO());
  if (!state.weekMonth) state.weekMonth = monthKeyOf(w.weekStart || todayISO());
  main.innerHTML = pageHead('week') +
    weekPickerHtml({
      month: state.weekMonth,
      selected: mondayOf(w.weekStart || state.weekDate || todayISO()),
      pick: 'week-pick',
      nav: 'week-month',
      today: 'week-today',
      todayLabel: '이번 주로'
    }) +
    '<p class="week-label" style="margin:2px 0 14px">' + fmtDate(w.weekStart) + ' ~ ' + fmtDate(w.weekEnd) +
      (isThisWeek ? ' <span class="badge info">이번 주</span>' : '') + '</p>' +
    '<div class="week-grid">' +
      weekCard('대여해 줄 게임', w.giving, '내가 빌려줄 게임을 받는 사람별로 봅니다. (소유자 → 받는 사람)', 'giving') +
      weekCard('대여받을 게임', w.receiving, '다른 사람에게 빌릴 게임을 주는 사람(소유자)별로 봅니다.', 'receiving') +
      weekCard('반납할 게임', w.returnToGive, '다른 사람에게 빌린 게임 중 이번 주까지 돌려줄 게임입니다.', 'returnToGive') +
      weekCard('돌려받을 게임', w.returnToGet, '내가 빌려준 게임 중 이번 주에 돌려받을 게임입니다. (내 소유)', 'returnToGet') +
    '</div>' +
    (w.selfUse && w.selfUse.length
      ? '<div class="card" style="margin-top:16px"><div class="card-head" style="justify-content:flex-start;gap:8px">' + weekUseBadge(false) + '<h3>내가 쓸 게임 (내 보유분)</h3></div>' +
        w.selfUse.map(i => '<div class="witem"><span class="g">' + esc(i.gameName) + '</span><span class="badge info">' + i.qty + '개</span><span class="due">' + fmtDate(i.useDate) + '</span></div>').join('') +
        '</div>'
      : '');
}

/** 카드 앞 상태 배지 — 아직 나가기 전(사용할 예정) / 이미 반납·회수(사용 완료) */
function weekUseBadge(done) {
  return '<span class="badge week-stamp ' + (done ? 'week-done' : 'week-plan') + '">' + (done ? '사용 완료' : '사용할 예정') + '</span>';
}

function weekCard(title, groups, hint, kind) {
  const count = (groups || []).reduce((s, g) => s + g.items.length, 0);
  const role = kind === 'giving' ? '받는 사람' : kind === 'receiving' ? '주는 사람' : kind === 'returnToGive' ? '반납 대상' : '돌려줄 사람';
  let body;
  if (!groups || !groups.length) {
    body = '<div class="empty" style="padding:24px 8px">' +
      (kind === 'giving' ? '대여해 줄 게임이 없습니다.' : kind === 'receiving' ? '대여받을 게임이 없습니다.' : kind === 'returnToGive' ? '반납할 게임이 없습니다.' : '돌려받을 게임이 없습니다.') + '</div>';
  } else {
    body = groups.map(g => '<div class="wgroup">' +
      '<div class="who"><span class="tiny muted">' + role + '</span> ' + avatar(g.memberId) + esc(g.name) + (g.overdue ? ' ' + badge('overdue') : '') + '</div>' +
      '<div class="witems">' + g.items.map(i => {
        const owner = i.ownerName || g.name;
        const target = i.targetName || g.name;
        const dir = (kind === 'returnToGive' || kind === 'returnToGet')
          ? '→ ' + esc(owner) + ' 님께 반납'
          : '→ ' + esc(target) + ' 님께 전달';
        // 상태 변경은 '내 대여 관리'에서만 — 여기서는 같은 색·같은 이름의 상태 배지만 읽기 전용으로
        const act = badge(i.state) + (i.changedKst ? ' <span class="tiny muted">' + esc(i.changedKst) + '</span>' : '');
        return '<div class="witem">' +
          '<span class="g"><span class="owner">' + esc(owner) + ' 님 소유</span> · ' + esc(i.gameName) +
            (i.ownerNote ? ' <span class="note-line">⚠ ' + esc(i.ownerNote) + '</span>' : '') +
            ' <span class="dir">' + dir + '</span></span>' +
          '<span class="badge info">' + i.qty + '개</span>' +
          (i.extendedCount ? '<span class="badge warn">연장 ' + i.extendedCount + '회</span>' : '') +
          '<span class="due ' + (i.dueDate && i.dueDate < todayISO() ? 'overdue' : '') + '">' + (kind.startsWith('return') || kind === 'receiving' ? '반납 ' + fmtShort(i.dueDate) : fmtShort(i.useDate)) + '</span>' +
          act +
        '</div>';
      }).join('') + '</div></div>').join('');
  }
  const isReturn = kind === 'returnToGive' || kind === 'returnToGet';
  return '<div class="week-card"><div class="head">' + weekUseBadge(isReturn) + '<b>' + title + '</b>' + badge(isReturn ? 'warn' : 'info', count + '건') + '</div>' +
    '<div class="body"><p class="small muted" style="margin:6px 0 2px">' + hint + '</p>' + body + '</div></div>';
}

function mondayOf(iso) {
  const d = new Date(iso + 'T00:00:00');
  const diff = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - diff);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

async function loadWeek(date) {
  try {
    const data = await api('week?date=' + encodeURIComponent(date || todayISO()));
    state.week = data;
    state.weekDate = data.date;
    state.weekMonth = monthKeyOf(data.weekStart || data.date);
    if (state.tab === 'week') render();
  } catch (err) { toast(err.message, 'error'); }
}

/* =====================================================================
   내 대여 관리
   ===================================================================== */
function renderRentals(main) {
  const scope = state.rentalScope;
  const items = state.rentals.filter(i => scope === 'all' || i.relation === scope);
  const chips = [['all', '전체'], ['borrowed', '내가 빌린 것'], ['lent', '내가 빌려준 것'], ['self', '내 보유분 사용']]
    .map(([v, label]) => '<button class="chip ' + (scope === v ? 'active' : '') + '" data-action="rental-scope" data-scope="' + v + '">' + label + '</button>').join('');
  main.innerHTML = pageHead('rentals',
      '<button class="btn" data-action="refresh-rentals">새로고침</button>') +
    '<div class="chips">' + chips + '</div>' +
    '<div class="table-wrap"><table class="grid" style="min-width:820px"><thead><tr>' +
      '<th class="name">게임</th><th>관계</th><th>수량</th><th>상태</th><th>사용일</th><th>반납 예정</th><th>연장</th><th>할 일</th>' +
    '</tr></thead><tbody>' + rentalsRows(items) + '</tbody></table></div>';
}

function rentalsRows(items) {
  if (!items.length) return '<tr><td colspan="8"><div class="empty"><div class="big">📦</div><b>해당하는 대여 건이 없습니다.</b></div></td></tr>';
  return items.map(a => {
    const returnMemo = a.state === 'returned' ? lastReturnMemo(a.memo) : '';
    const acts = [];
    if (a.state === 'reserved' || a.state === 'active') {
      acts.push('<button class="btn xs text" data-action="alloc-extend" data-id="' + a.id + '">연장</button>');
    }
    if (a.state === 'reserved') {
      acts.push('<button class="btn xs text danger" data-action="alloc-cancel" data-id="' + a.id + '">취소</button>');
    }
    /* 반납 완료 행 — 언제든 반납 메모(부속품·특이사항)를 더하거나 고칩니다. */
    if (a.state === 'returned') {
      acts.push('<button class="btn xs text" data-action="alloc-return-note" data-id="' + a.id + '" title="' +
        esc(returnMemo || '부속품 부족·파촐 등 특이사항을 적어 두세요.') + '">' + (returnMemo ? '메모 수정' : '반납 메모') + '</button>');
    }
    const meName = state.me ? state.me.name : '';
    const owner = a.ownerName || a.providerName;
    const rel = a.relation === 'borrowed'
      ? '<span class="badge rental">→ ' + esc(meName) + ' 님(나)에게</span>'
      : a.relation === 'lent' ? '<span class="badge self">→ ' + esc(a.requesterName) + ' 님께</span>'
      : '<span class="badge self">내가 사용</span>';
    return '<tr data-state="' + a.state + '">' +
      '<td class="name">' + esc(a.gameName) + (a.ownerNote ? '<span class="note-line">⚠ ' + esc(a.ownerNote) + '</span>' : '') + '<span class="cat">' + esc(a.category || '') + ' · <b>' + esc(owner) + ' 님 소유</b></span>' +
        (returnMemo ? '<span class="return-memo">📝 반납 메모: ' + esc(returnMemo) + '</span>' : '') + '</td>' +
      '<td>' + rel + '</td>' +
      '<td><span class="qty">' + a.qty + '</span></td>' +
      '<td class="state-cell">' + allocStateSelectHtml(a) +
        (a.changedKst ? '<small class="state-time">' + esc(a.changedKst) + '</small>' : '') +
        (a.overdue ? ' ' + badge('overdue') : '') + '</td>' +
      '<td>' + fmtShort(a.useDate) + '</td>' +
      '<td>' + (a.dueDate ? fmtShort(a.dueDate) : '-') + '</td>' +
      '<td>' + (a.extendedCount ? a.extendedCount + '회' : '-') + '</td>' +
      '<td><span class="acts">' + acts.join(' ') + (acts.length ? '' : '<span class="muted small">-</span>') + '</span></td>' +
    '</tr>';
  }).join('');
}

async function loadRentals() {
  try {
    const data = await api('allocations?scope=all');
    state.rentals = data.allocations || [];
    if (state.tab === 'rentals') render();
  } catch (err) { toast(err.message, 'error'); }
}

/* =====================================================================
   이력
   ===================================================================== */
function renderHistory(main) {
  const h = state.history;
  if (!h.data) { main.innerHTML = pageHead('history') + '<div class="empty">불러오는 중…</div>'; return; }
  const d = h.data;
  const years = Array.from(new Set([...(d.years || []), new Date().getFullYear()])).sort((a, b) => b - a);
  const yearChips = years.map(y => '<button class="chip ' + (d.year === y ? 'active' : '') + '" data-action="hist-year" data-year="' + y + '">' + y + '년</button>').join('');
  const monthChips = '<button class="chip ' + (!d.month ? 'active' : '') + '" data-action="hist-month" data-month="0">연간</button>' +
    Array.from({ length: 12 }, (_, i) => i + 1).map(m =>
      '<button class="chip ' + (d.month === m ? 'active' : '') + '" data-action="hist-month" data-month="' + m + '">' + m + '월</button>').join('');

  const maxMonth = Math.max(1, ...d.months.map(m => m.total));
  const matrix = d.months.map(m => {
    const bars = state.members.map(mem => {
      const n = m.byMember[mem.id] || 0;
      return n ? '<i style="background:' + esc(mem.color) + ';width:' + (n / (m.total || 1) * 100) + '%"></i>' : '';
    }).join('');
    return '<button class="mcell ' + (d.month === m.month ? 'active' : '') + '" data-action="hist-month" data-month="' + m.month + '">' +
      '<div class="m">' + m.month + '월</div><div class="t">' + m.total + '</div>' +
      '<div class="bars">' + bars + '</div></button>';
  }).join('');

  let monthSection = '';
  if (d.month) {
    const weeks = (d.weeks || []).map(w => {
      const chips = (w.items || []).map(it =>
        '<span class="hchip ' + (it.origin === 'site' ? 'site' : 'sheet') + '" title="' + (it.origin === 'site' ? '11/30~ 사이트 신규 기록 (기입 ' + (it.createdKst || '-') + ')' : '기존 시트 기록') + '">' +
          '<b>' + fmtShort(it.date) + '</b> ' + esc(memberName(it.memberId)) + ' · ' + esc(it.gameName) +
          (it.source === 'rental' && it.ownerName ? ' <span class="own">' + esc(it.ownerName) + ' 님 소유</span>' : '') +
          (it.origin === 'site' ? ' <span class="site-mark">기입 ' + esc(it.createdKst || '-') + '</span>' : '') +
        '</span>'
      ).join('');
      return '<div class="wgroup"><div class="who">' + fmtShort(w.weekStart) + ' ~ ' + fmtShort(w.weekEnd) + '</div>' +
        '<div class="witems">' + state.members.map(m => (w.byMember[m.id] ? '<span class="badge info">' + esc(m.shortName || m.name) + ' ' + w.byMember[m.id] + '</span>' : '')).join('') +
        '<span class="muted small">합계 ' + w.total + '건</span></div>' +
        '<div class="week-detail">' + (chips || '<span class="muted small">기록 없음</span>') + '</div></div>';
    }).join('');
    const entries = (d.entries || []).map(e => {
      const ownerCell = (e.source === 'rental' && e.ownerName)
        ? '<b>' + esc(e.ownerName) + ' 님 소유</b>' + (e.requesterName ? ' <span class="dir">→ ' + esc(e.requesterName) + ' 님</span>' : '')
        : (e.source === 'self' && e.ownerName
          ? '<b>' + esc(e.ownerName) + ' 님 소유</b> <span class="muted">· 본인 사용</span>'
          : '<span class="muted">본인 사용</span>');
      return '<tr><td class="date">' + fmtDate(e.date) + '</td>' +
        '<td><span class="who">' + avatar(e.memberId) + ' ' + esc(memberName(e.memberId)) + '</span></td>' +
        '<td>' + esc(e.gameName) + '</td>' +
        '<td>' + ownerCell + '</td>' +
        '<td>' + (e.source === 'rental' ? badge('rental', '대여') : (e.source === 'self' ? badge('info', '본인 사용') : badge('sheet', '시트'))) +
          (e.origin === 'site' ? ' <span class="site-mark">기입 ' + esc(e.createdKst || '-') + '</span>' : '') + '</td></tr>';
    }).join('');
    const top = (d.topGames || []).map(g => '<span class="tag">' + esc(g.gameName) + '<b>' + g.count + '</b></span>').join('');
    monthSection = '<div class="grid-2" style="margin-top:16px">' +
      '<div class="card"><div class="card-head"><h3>' + d.month + '월 주별 사용</h3>' +
        '<span class="legend hchip-legend"><span><i class="sw sheet"></i>기존 시트 기록</span><span><i class="sw site"></i>11/30~ 사이트 신규 기록</span></span></div>' +
        (weeks || '<div class="empty">기록이 없습니다.</div>') + '</div>' +
      '<div class="card"><div class="card-head"><h3>많이 쓴 게임</h3></div><div class="tag-list">' + (top || '<span class="muted small">기록이 없습니다.</span>') + '</div></div>' +
      '</div>' +
      '<div class="card" style="margin-top:16px"><div class="card-head"><h3>' + d.month + '월 기록</h3><span class="small muted">' + (d.entries || []).length + '건</span></div>' +
      '<div style="max-height:460px;overflow:auto"><table class="history-table"><thead><tr><th>날짜</th><th>사용한 사람</th><th>게임</th><th>소유 → 대상</th><th>출처</th></tr></thead><tbody>' +
      (entries || '<tr><td colspan="5"><div class="empty">기록이 없습니다.</div></td></tr>') + '</tbody></table></div></div>';
  }

  main.innerHTML = pageHead('history',
      '<div class="stat"><b>' + d.yearTotals.total + '건</b><span>' + d.year + '년 사용·대여 기록</span></div>') +
    '<div class="year-chips">' + yearChips + '</div>' +
    '<div class="card">' +
      '<div class="card-head"><h3>' + d.year + '년 월별 사용</h3><span class="small muted">막대 색 = 멤버</span></div>' +
      '<div class="matrix">' + matrix + '</div>' +
      '<div class="legend">' + state.members.filter(m => m.active || (d.yearTotals.byMember[m.id] || 0) > 0).map(m => '<span><i style="background:' + esc(m.color) + '"></i>' + esc(m.name) + ' ' + (d.yearTotals.byMember[m.id] || 0) + '</span>').join('') +
      '<span><i style="background:#9aa0a6"></i>대여 기록 ' + (d.yearTotals.bySource.rental || 0) + '건</span></div>' +
    '</div>' +
    '<div class="month-chips" style="margin-top:16px">' + monthChips + '</div>' +
    monthSection;
}

async function loadHistory(year, month) {
  try {
    const params = new URLSearchParams();
    if (year) params.set('year', String(year));
    if (month) params.set('month', String(month));
    const data = await api('history?' + params.toString());
    state.history = { year: data.year, month: data.month, data };
    if (state.tab === 'history') render();
  } catch (err) { toast(err.message, 'error'); }
}

/* =====================================================================
   멤버 관리 (추가·이름 수정·비활성화)
   ===================================================================== */
function memberAdminHtml() {
  const rows = state.members.map(m => {
    const mine = state.me && m.id === state.me.id;
    const count = (state.stats && state.stats.memberTotals && state.stats.memberTotals[m.id]) || 0;
    return '<div class="admin-row' + (m.active ? '' : ' inactive') + '">' +
      avatar(m.id) +
      '<div class="admin-who"><b>' + esc(m.name) + '</b>' +
        '<small>' + esc(m.shortName || '') + ' · ' + count + '개 보유</small></div>' +
      (mine ? '<span class="badge info">나</span>' : '') +
      (m.active ? '' : '<span class="badge cancelled">비활성</span>') +
      '<span class="acts">' +
        '<button class="btn xs text" data-action="member-edit" data-id="' + m.id + '">이름 수정</button>' +
        (!mine ? '<button class="btn xs text' + (m.active ? ' danger' : '') + '" data-action="member-toggle" data-id="' + m.id + '" data-active="' + m.active + '">' + (m.active ? '비활성화' : '다시 사용') + '</button>' : '') +
        (m.active && !mine ? '<button class="btn xs text" data-action="switch-member" data-id="' + m.id + '">전환</button>' : '') +
      '</span></div>';
  }).join('');
  return '<div class="card" style="margin-top:16px">' +
    '<div class="card-head"><h3>멤버 관리</h3>' +
      '<button class="btn small tonal" data-action="member-add">＋ 멤버 추가</button></div>' +
    '<p class="small muted" style="margin:0 0 10px">추가된 멤버는 보유 표·매칭·대여·게임 추가의 소유자 목록에 바로 나옵니다. 비활성화해도 기록은 남습니다.</p>' +
    '<div class="admin-list">' + rows + '</div>' +
  '</div>';
}

function openMemberModal(member) {
  const isNew = !member;
  openModal(
    '<div class="modal-head"><h2>' + (isNew ? '새 멤버 추가' : '멤버 이름 수정') + '</h2><button class="icon-btn" data-action="close-modal" aria-label="닫기">✕</button></div>' +
    '<form id="memberForm" data-id="' + (member ? member.id : '') + '"><div class="modal-body">' +
      '<div class="form-row"><label for="memName">이름</label><input class="input" id="memName" maxlength="20" value="' + esc(member ? member.name : '') + '" placeholder="예: 박하늘" required></div>' +
      '<div class="form-row"><label for="memShort">표에 표시할 짧은 이름 (선택)</label><input class="input" id="memShort" maxlength="4" value="' + esc(member ? (member.shortName || '') : '') + '" placeholder="예: 하늘"></div>' +
      '<p class="small muted">이름은 2~20자, 짧은 이름은 4자까지입니다. 비워 두면 이름 뒤 두 글자를 씁니다.</p>' +
    '</div><div class="modal-foot"><button type="button" class="btn text" data-action="close-modal">취소</button><button class="btn filled" type="submit">' + (isNew ? '추가' : '저장') + '</button></div></form>'
  );
}

async function toggleMember(member, nextActive) {
  if (!nextActive && !confirm(member.name + ' 님을 비활성화할까요?\n기록은 그대로 남고, 목록·매칭에서만 빠집니다.')) return;
  try {
    const data = await api('members/' + member.id, { method: 'PATCH', body: { active: nextActive } });
    state.members = data.members;
    const b = await api('bootstrap');
    state.stats = b.stats; state.me = b.me;
    renderMeButton();
    render();
    toast(nextActive ? member.name + ' 님을 다시 사용합니다.' : member.name + ' 님을 비활성화했습니다.', 'success');
  } catch (err) { toast(err.message, 'error'); }
}

/* =====================================================================
   설정
   ===================================================================== */
function renderSettings(main) {
  const s = state.settings;
  const st = state.stats || {};
  main.innerHTML = pageHead('settings') +
    '<div class="grid-2">' +
      '<div class="card">' +
        '<div class="card-head"><h3>본인 전환</h3><span class="small muted">지금: ' + esc(state.me.name) + '</span></div>' +
        '<div class="member-picker" style="justify-content:flex-start;margin:4px 0 0">' +
          activeMembers().map(m => '<button class="member-card" style="width:104px;padding:12px 8px" data-action="switch-member" data-id="' + m.id + '">' +
            '<span class="avatar" style="background:' + esc(m.color) + '">' + esc(initial(m.name)) + '</span><b>' + esc(m.name) + '</b>' +
            '<small>보유 ' + ((st.memberTotals && st.memberTotals[m.id]) || 0) + '개</small></button>').join('') +
        '</div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-head"><h3>🛡️ 관리자 모드</h3><span class="small muted">' + (state.isAdmin ? '관리자 모드 사용 중' : '관리자 전용') + '</span></div>' +
        (state.isAdmin
          ? '<p class="small muted">입장 코드 변경·대여 현황 리셋은 상단 <b>🛡️ 관리자</b> 탭에서 합니다.</p>' +
            '<div class="form-actions">' +
              '<button class="btn filled" data-action="tab" data-tab="admin">🛡️ 관리자 탭 열기</button>' +
              '<button class="btn text" data-action="admin-exit">관리자 모드 종료</button>' +
            '</div>'
          : '<p class="small muted">관리자 비밀번호를 한 번 더 입력하면 입장 코드 변경·대여 현황 리셋이 열립니다. 일반 멤버에게는 보이지 않습니다.</p>' +
            '<div class="form-actions"><button class="btn filled" data-action="admin-open">🛡️ 관리자 모드 켜기</button></div>') +
      '</div>' +
    '</div>' +
    memberAdminHtml() +
    '<div class="card" style="margin-top:16px">' +
      '<div class="card-head"><h3>데이터</h3></div>' +
      '<div class="stat-row">' +
        '<div class="stat"><b>' + (st.items || 0) + '종</b><span>보드게임 + 기타</span></div>' +
        '<div class="stat"><b>' + (st.totalQty || 0).toLocaleString() + '개</b><span>전체 보유 합계</span></div>' +
        '<div class="stat"><b>' + (st.games || 0) + '종</b><span>보드게임</span></div>' +
        '<div class="stat"><b>' + (st.etc || 0) + '종</b><span>기타 물품</span></div>' +
      '</div>' +
      '<p class="small muted" style="margin:12px 0 0">처음 데이터는 선생님들이 쓰던 구글 시트(`보드게임 보유` · `주제별 분류` · `2025년`·`2026년`)에서 그대로 가져왔습니다. ' +
        '시트의 합계 행은 요약이라 게임 수에 넣지 않았고, 실제 보유 수량 합계는 ' + (st.totalQty || 0).toLocaleString() + '개입니다.</p>' +
      (s && s.seededAt ? '<p class="tiny muted">초기 데이터 반영: ' + esc(String(s.seededAt).slice(0, 10)) + ' · 시드 ' + esc(s.seedVersion || '') + '</p>' : '') +
    '</div>' +
    '<div class="card" style="margin-top:16px">' +
      '<div class="card-head"><h3>입장</h3></div>' +
      '<button class="btn" data-action="logout">입장 화면으로 돌아가기</button>' +
    '</div>';
}

/* =====================================================================
   🛡️ 관리자 — 관리자 모드에서만 보이는 탭
   ===================================================================== */
function resetScopeButtonsHtml() {
  const l = state.loans || {};
  const btn = (scope, label, n, extra) =>
    '<button class="btn ' + (scope === 'all' ? 'danger' : 'tonal') + '" data-action="reset-loans" data-scope="' + scope + '">' +
      label + ' <span class="badge">' + (Number(n) || 0) + '건</span></button>';
  return '<div class="reset-row">' +
    btn('reserved', '대여 요청 리셋', l.reservedCount) +
    btn('active', '현재 대여 중 리셋', l.activeCount) +
    btn('returned', '반납 완료 리셋', l.returnedCount) +
    btn('all', '🔄 전체 리셋', (Number(l.reservedCount) || 0) + (Number(l.activeCount) || 0) + (Number(l.returnedCount) || 0)) +
  '</div>';
}

function renderAdmin(main) {
  const s = state.settings || {};
  main.innerHTML = pageHead('admin',
      '<button class="btn tonal" data-action="tab" data-tab="holds">← 전체 보유 게임 현황</button>') +
    '<div class="admin-on">🛡️ 관리자 모드 사용 중 — 이 화면은 관리자에게만 보입니다.</div>' +
    '<div class="grid-2">' +
      '<div class="card">' +
        '<div class="card-head"><h3>입장 코드 변경</h3><span class="small muted">' + (s.customEntryCode ? '바뀐 코드 사용 중' : '기본 코드 1234 사용 중') + '</span></div>' +
        '<form id="codeForm">' +
          '<div class="form-row"><label for="curCode">지금 입장 코드</label><input class="input" id="curCode" type="password" autocomplete="current-password" required></div>' +
          '<div class="form-2">' +
            '<div class="form-row"><label for="newCode">새 코드 (4~12자)</label><input class="input" id="newCode" type="password" autocomplete="new-password" required></div>' +
            '<div class="form-row"><label for="newCode2">새 코드 확인</label><input class="input" id="newCode2" type="password" autocomplete="new-password" required></div>' +
          '</div>' +
          '<div class="form-actions"><button class="btn filled" type="submit">코드 바꾸기</button></div>' +
        '</form>' +
        '<p class="small muted" style="margin-top:10px">함께 쓰는 공통 코드입니다. 바뀌면 다음 입장부터 새 코드가 필요합니다.</p>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-head"><h3>관리자 비밀번호 변경</h3><span class="small muted">' + (s.customAdminCode ? '바뀐 비밀번호 사용 중' : '기본 비밀번호 1234 사용 중') + '</span></div>' +
        '<form id="adminPwForm">' +
          '<div class="form-row"><label for="adminCurPw">지금 관리자 비밀번호</label><input class="input" id="adminCurPw" type="password" autocomplete="current-password" required></div>' +
          '<div class="form-2">' +
            '<div class="form-row"><label for="adminNewPw">새 비밀번호 (4~12자)</label><input class="input" id="adminNewPw" type="password" autocomplete="new-password" required></div>' +
            '<div class="form-row"><label for="adminNewPw2">새 비밀번호 확인</label><input class="input" id="adminNewPw2" type="password" autocomplete="new-password" required></div>' +
          '</div>' +
          '<div class="form-actions"><button class="btn filled" type="submit">비밀번호 바꾸기</button></div>' +
        '</form>' +
        '<div class="form-actions" style="margin-top:14px"><button class="btn text" data-action="admin-exit">관리자 모드 종료</button></div>' +
      '</div>' +
    '</div>' +
    '<div class="card" style="margin-top:16px">' +
      '<div class="card-head"><h3>대여 현황 리셋</h3><span class="small muted">원소유자 수량으로 원복</span></div>' +
      resetScopeButtonsHtml() +
      '<p class="small muted" style="margin:12px 0 0">누르면 확인창 뒤에 그 상태의 대여 내역을 비우고, 원소유자의 가용 수량을 원래대로 돌립니다. ' +
        '<b>보유 수량·게임 목록·시트 과거 이력은 그대로 남습니다.</b> 전체 리셋은 대여 요청·대여 중·반납 완료를 모두 비웁니다.</p>' +
    '</div>';
  const form = $('#codeForm');
  if (form) form.addEventListener('submit', onChangeCode);
  const pw = $('#adminPwForm');
  if (pw) pw.addEventListener('submit', onAdminPassword);
}

/** 설정 → 🛡️ 관리자 모드 — 비밀번호를 한 번 더 받습니다 */
function openAdminModal() {
  openModal(
    '<div class="modal-head"><h2>🛡️ 관리자 모드</h2><button class="icon-btn" data-action="close-modal" aria-label="닫기">✕</button></div>' +
    '<form id="adminEnterForm"><div class="modal-body">' +
      '<p class="small muted" style="margin:0 0 10px">관리자 비밀번호를 입력하면 상단에 <b>🛡️ 관리자</b> 탭이 생깁니다. (입장 코드와 다른 비밀번호입니다)</p>' +
      '<div class="form-row"><label for="adminPw">관리자 비밀번호</label><input class="input" id="adminPw" type="password" autocomplete="current-password" required></div>' +
    '</div><div class="modal-foot"><button type="button" class="btn text" data-action="close-modal">취소</button>' +
      '<button class="btn filled" type="submit">관리자 모드 켜기</button></div></form>'
  );
  const input = $('#adminPw');
  if (input) input.focus();
}

/** 관리자 토큰으로 바꾸고 화면 전체를 다시 그립니다. */
async function applyAdminToken(token, isAdmin, message) {
  if (token) {
    state.token = token;
    localStorage.setItem('fg.token', token);
  }
  state.isAdmin = !!isAdmin;
  try {
    const b = await api('bootstrap');
    state.me = b.me; state.members = b.members || []; state.stats = b.stats;
    state.categories = b.categories || []; state.isAdmin = !!b.isAdmin;
    state.loans.activeCount = Number((b.stats && b.stats.activeLoans) || 0);
    state.loans.reservedCount = Number((b.stats && b.stats.reservedLoans) || 0);
  } catch (err) { /* 토큰은 이미 바뀌었습니다 — 새로고침하면 반영됩니다. */ }
  syncAdminUi();
  if (!state.isAdmin && state.tab === 'admin') state.tab = 'settings';
  render();
  loadTabData(state.tab);
  if (message) toast(message, 'success');
}

async function onAdminPassword(ev) {
  ev.preventDefault();
  const currentPassword = $('#adminCurPw').value.trim();
  const newPassword = $('#adminNewPw').value.trim();
  const newPasswordConfirm = $('#adminNewPw2').value.trim();
  if (newPassword !== newPasswordConfirm) { toast('새 비밀번호 확인이 일치하지 않습니다.', 'error'); return; }
  try {
    const data = await api('admin/password', { method: 'POST', body: { currentPassword, newPassword, newPasswordConfirm } });
    toast(data.message || '관리자 비밀번호를 바꿨습니다.', 'success');
    $('#adminCurPw').value = ''; $('#adminNewPw').value = ''; $('#adminNewPw2').value = '';
    loadSettings();
  } catch (err) { toast(err.message, 'error'); }
}

/** 대여 현황 리셋 — 확인창을 거쳐 실행하고 화면 숫자를 바로 갱신합니다. */
const RESET_CONFIRM = {
  all: '모든 대여 요청 · 현재 대여 중 · 반납 완료 내역을 초기화하고 원소유자 수량으로 원복할까요?\n(보유 수량 · 게임 목록 · 시트 과거 이력은 그대로 둡니다.)',
  reserved: '대여 요청 내역을 초기화하고 원소유자 수량으로 원복할까요?',
  active: '현재 대여 중 내역을 초기화하고 원소유자 수량으로 원복할까요?',
  returned: '반납 완료 내역을 초기화할까요? (수량은 이미 원복된 상태입니다)'
};
async function runResetLoans(scope) {
  const target = scope || 'all';
  if (!confirm(RESET_CONFIRM[target] || RESET_CONFIRM.all)) return;
  try {
    const data = await api('reset-loans', { method: 'POST', body: { scope: target } });
    const label = data.label || '대여';
    toast(label + ' 리셋 — ' + (Number(data.removedAllocations) || 0) + '건을 비우고 원소유자 수량으로 돌렸습니다.', 'success');
    await refreshAfterLoanChange();
    if (state.tab === 'admin') { await loadLoans(); render(); }
  } catch (err) { toast(err.message, 'error'); }
}

async function loadSettings() {
  try {
    state.settings = await api('settings');
    if (state.tab === 'settings') render();
  } catch (err) { toast(err.message, 'error'); }
}

async function onChangeCode(ev) {
  ev.preventDefault();
  const currentCode = $('#curCode').value.trim();
  const newCode = $('#newCode').value.trim();
  const newCodeConfirm = $('#newCode2').value.trim();
  if (newCode !== newCodeConfirm) { toast('새 코드 확인이 일치하지 않습니다.', 'error'); return; }
  try {
    const data = await api('settings', { method: 'POST', body: { action: 'change-code', currentCode, newCode, newCodeConfirm } });
    toast(data.message || '입장 코드를 바꿨습니다.', 'success');
    $('#curCode').value = ''; $('#newCode').value = ''; $('#newCode2').value = '';
    loadSettings();
  } catch (err) { toast(err.message, 'error'); }
}

/* =====================================================================
   모달 · 메뉴
   ===================================================================== */
function openModal(html, opts) {
  const root = $('#modalRoot');
  root.innerHTML = '<div class="modal-backdrop" data-action="backdrop"><div class="modal ' + ((opts && opts.wide) ? 'wide' : '') + '" role="dialog" aria-modal="true">' + html + '</div></div>';
  document.body.style.overflow = 'hidden';
}
function closeModal() {
  $('#modalRoot').innerHTML = '';
  document.body.style.overflow = '';
}
function closeMeMenu() {
  $('#meMenu').classList.add('hidden');
  $('#meButton').setAttribute('aria-expanded', 'false');
}

/* =====================================================================
   이벤트
   ===================================================================== */
document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;

  if (action === 'backdrop') {
    if (ev.target === el) closeModal();
    return;
  }
  if (action === 'close-modal') { closeModal(); return; }
  if (action === 'toggle-me-menu') {
    const menu = $('#meMenu');
    const open = menu.classList.contains('hidden');
    menu.classList.toggle('hidden', !open);
    $('#meButton').setAttribute('aria-expanded', String(open));
    return;
  }
  if (action === 'tab') { closeModal(); setTab(el.dataset.tab); return; }
  if (action === 'logout') { logout(); return; }
  if (action === 'admin-open') { openAdminModal(); return; }
  if (action === 'admin-exit') {
    try {
      const data = await api('admin/exit', { method: 'POST' });
      await applyAdminToken(data.token, false, '관리자 모드를 종료했습니다.');
    } catch (err) { toast(err.message, 'error'); }
    return;
  }
  if (action === 'reset-loans') { await runResetLoans(el.dataset.scope || 'all'); return; }
  if (action === 'shortage') {
    openShortageModal({
      gameId: el.dataset.game,
      gameName: el.dataset.name,
      qty: el.dataset.qty,
      useDate: el.dataset.date,
      shortage: el.dataset.short,
      ownerId: el.dataset.owner
    });
    return;
  }
  if (action === 'holds-needs') {
    state.needsView = 'mine';
    showHoldsView('needs');
    return;
  }
  if (action === 'holds-board') {
    showHoldsView('board');
    return;
  }
  if (action === 'holds-table') {
    showHoldsView('table');
    return;
  }
  if (action === 'toggle-loans') { toggleLoans(); return; }
  if (action === 'loan-open') { openLoans(el.dataset.state || 'active'); return; }
  if (action === 'loan-filter') {
    state.loans.filter = el.dataset.state || 'all';
    paintLoans();
    return;
  }
  if (action === 'board-refresh') { loadBoard(); return; }
  if (action === 'board-range') {
    state.board.range = el.dataset.range || 'all';
    const range = boardRangeFor(state.board.range);
    state.board.from = range.from;
    state.board.to = range.to;
    if (range.from) state.boardMonth = monthKeyOf(range.from);
    paintBoard();
    loadBoard();
    return;
  }
  if (action === 'board-status') {
    state.board.status = el.dataset.status || 'all';
    paintBoard();
    loadBoard();
    return;
  }
  if (action === 'board-member') {
    state.board.memberId = Number(el.dataset.id) || 0;
    paintBoard();
    return;
  }

  if (action === 'pick-member' || action === 'switch-member') {
    const id = Number(el.dataset.id);
    closeMeMenu();
    try {
      const data = await api('switch', { method: 'POST', body: { memberId: id } });
      state.token = data.token;
      localStorage.setItem('fg.token', state.token);
      state.me = data.member;
      const b = await api('bootstrap');
      state.me = b.me; state.members = b.members; state.stats = b.stats; state.categories = b.categories;
      state.games.items = []; state.needs = []; state.week = null; state.history.data = null; state.rentals = [];
      resetLoansView(); state.loans.loaded = false; state.loans.items = []; state.loans.totals = null;
      showApp();
      toast(data.member.name + '님으로 전환했습니다.');
    } catch (err) { toast(err.message, 'error'); }
    return;
  }

  if (action === 'cat') {
    state.games.category = el.dataset.cat;
    state.games.offset = 0;
    loadGames();
    return;
  }
  if (action === 'page') {
    state.games.offset = Math.max(0, state.games.offset + Number(el.dataset.dir) * state.games.limit);
    loadGames();
    return;
  }
  if (action === 'refresh-needs') { reloadNeedsViews(); return; }
  if (action === 'refresh-rentals') { loadRentals(); return; }
  if (action === 'add-game') { openAddGame(); return; }
  if (action === 'member-add') { openMemberModal(null); return; }
  if (action === 'member-edit') {
    const m = memberById(el.dataset.id);
    if (m) openMemberModal(m);
    return;
  }
  if (action === 'member-toggle') {
    const m = memberById(el.dataset.id);
    if (m) toggleMember(m, Number(el.dataset.active) !== 1);
    return;
  }
  if (action === 'edit-hold') { openEditHold(el.dataset.id); return; }
  if (action === 'need-game') {
    openNeedDialog(Number(el.dataset.id), el.dataset.name);
    return;
  }
  if (action === 'pick-game') {
    const it = state.comboResults[Number(el.dataset.idx)];
    if (!it) return;
    state.needGame = it;
    $('#needGameInput').value = it.name;
    hideCombo();
    const notes = it.notes || [];
    $('#needGameInfo').innerHTML = '내 보유 <b>' + (it.qty[state.me.id] || 0) + '개</b> · 지금 가용 <b>' + (it.available[state.me.id] || 0) + '개</b>' +
      (notes.length ? '<span class="note-line">⚠ ' + notes.map(n => esc(n.memberName) + ': ' + esc(n.note)).join(' · ') + '</span>' : '');
    return;
  }
  if (action === 'match-need') {
    const need = state.needs.find(n => n.id === Number(el.dataset.id));
    if (!need) return;
    try {
      const data = await api('needs/' + need.id);
      openMatchStep(data.need, data.need.candidates, null, data.need.remaining);
    } catch (err) { toast(err.message, 'error'); }
    return;
  }
  if (action === 'auto-match' || action === 'manual-match') {
    const id = Number(el.dataset.id);
    try {
      let body;
      if (action === 'auto-match') body = { auto: true };
      else {
        const picks = [];
        $$('[data-cand-check]').forEach(cb => {
          const mid = Number(cb.dataset.candCheck);
          const qtyInput = $('[data-cand-qty="' + mid + '"]');
          const qty = qtyInput ? Number(qtyInput.value) : 0;
          if (cb.checked && qty > 0) picks.push({ memberId: mid, qty });
        });
        if (!picks.length) { toast('받을 사람을 한 명 이상 골라 주세요.', 'error'); return; }
        body = { picks };
      }
      const data = await api('needs/' + id + '/allocate', { method: 'POST', body });
      closeModal();
      toast(data.remaining > 0 ? (data.allocatedNow + '개를 배정했습니다. ' + data.remaining + '개가 아직 부족합니다.') : '필요한 수량을 모두 채웠습니다.', 'success');
      if (boardVisible()) await loadBoard();
      await refreshAfterLoanChange();
    } catch (err) {
      toast(err.message, 'error');
      const d = err.data;
      if (d && d.candidates) renderCandidatesInModal(d.candidates);
    }
    return;
  }
  if (action === 're-need') {
    const id = Number(el.dataset.id);
    const target = state.needs.find(n => n.id === id);
    if (!target) return;
    if (!confirm('취소한 신청을 같은 게임·수량·날짜로 다시 신청할까요?\n' + target.gameName + ' ' + target.qty + '개 · ' + fmtDate(target.useDate))) return;
    try {
      const data = await api('needs/' + id + '/repeat', { method: 'POST' });
      toast('같은 내용으로 다시 신청했습니다.', 'success');
      await loadNeeds();
      if (boardVisible()) loadBoard();
      loadGames();
      await openMatchStep(data.need, data.candidates, data.selfUsed, data.shortage);
    } catch (err) {
      toast(err.message, 'error');
    }
    return;
  }
  if (action === 'delete-need') {
    // 확인창 없이 바로 삭제 — 신청과 배정이 DB·화면에서 즉시 사라집니다.
    try {
      await api('needs/' + el.dataset.id + '?purge=1', { method: 'DELETE' });
      toast('삭제했습니다.', 'success');
      reloadNeedsViews(); await refreshAfterLoanChange();
    } catch (err) { toast(err.message, 'error'); }
    return;
  }
  if (action === 'cancel-need') {
    if (!confirm('이 신청을 취소할까요? 받기로 한 배정도 함께 취소됩니다.')) return;
    try {
      await api('needs/' + el.dataset.id, { method: 'DELETE' });
      toast('신청을 취소했습니다.');
      reloadNeedsViews(); await refreshAfterLoanChange();
    } catch (err) { toast(err.message, 'error'); }
    return;
  }
  if (action === 'alloc-activate' || action === 'alloc-cancel') {
    const id = Number(el.dataset.id);
    const map = { 'alloc-activate': 'activate', 'alloc-cancel': 'cancel' };
    if (map[action] === 'cancel' && !confirm('받기로 한 것을 취소할까요?')) return;
    try {
      await api('allocations/' + id, { method: 'PATCH', body: { action: map[action] } });
      toast(map[action] === 'activate' ? '대여 중으로 바꿨습니다.' : '배정을 취소했습니다.', 'success');
      reloadNeedsViews(); await refreshAfterLoanChange();
    } catch (err) { toast(err.message, 'error'); }
    return;
  }
  if (action === 'alloc-return') {
    openReturnModal(Number(el.dataset.id), el.dataset.label || '반납 완료');
    return;
  }
  if (action === 'alloc-return-note') {
    const id = Number(el.dataset.id);
    const a = state.rentals.find(x => x.id === id) || findAnyAllocation(id);
    openReturnModal(id, '반납 메모', a || null, { mode: 'edit' });
    return;
  }
  if (action === 'open-notes') {
    openNotes(Number(el.dataset.id), el.dataset.name);
    return;
  }
  if (action === 'note-add') {
    const gameId = Number(el.dataset.game);
    const memberId = Number($('#noteOwner') && $('#noteOwner').value);
    const note = ($('#noteText') && $('#noteText').value || '').trim();
    if (!note) { toast('특이사항 내용을 적어 주세요.', 'error'); return; }
    try {
      const data = await api('game-notes', { method: 'POST', body: { gameId, memberId, note } });
      state.notesData = { game: state.notesData.game, notes: data.notes };
      renderNotesModal();
      loadGames();
      toast('특이사항을 저장했습니다.', 'success');
    } catch (err) { toast(err.message, 'error'); }
    return;
  }
  if (action === 'note-edit') {
    const note = (state.notesData.notes || []).find(n => n.id === Number(el.dataset.id));
    if (note) openNoteEdit(note);
    return;
  }
  if (action === 'note-resolve') {
    const id = Number(el.dataset.id);
    const next = el.dataset.status === 'open' ? 'resolved' : 'open';
    try {
      const data = await api('game-notes/' + id, { method: 'PATCH', body: { status: next } });
      state.notesData.notes = data.notes;
      renderNotesModal();
      loadGames();
      toast(next === 'resolved' ? '해결됨으로 표시했습니다.' : '다시 주의로 표시했습니다.', 'success');
    } catch (err) { toast(err.message, 'error'); }
    return;
  }
  if (action === 'note-delete') {
    if (!confirm('이 특이사항을 삭제할까요?')) return;
    try {
      const data = await api('game-notes/' + el.dataset.id, { method: 'DELETE' });
      state.notesData.notes = data.notes;
      renderNotesModal();
      loadGames();
      toast('특이사항을 삭제했습니다.');
    } catch (err) { toast(err.message, 'error'); }
    return;
  }
  if (action === 'fill-return') {
    const input = $('#returnMemo');
    if (input) { input.value = el.dataset.text || ''; input.focus(); }
    return;
  }
  if (action === 'alloc-extend') {
    const id = Number(el.dataset.id);
    const all = [...state.needs.flatMap(n => n.allocations), ...state.rentals];
    const found = all.find(a => a.id === id);
    openExtend(id, found ? found.dueDate : null);
    return;
  }
  if (action === 'week-month') {
    state.weekMonth = shiftMonth(state.weekMonth || monthKeyOf(state.weekDate), Number(el.dataset.dir) || 0);
    render();
    return;
  }
  if (action === 'week-pick') {
    const pick = el.dataset.date;
    if (!pick) return;
    state.weekMonth = monthKeyOf(pick);
    loadWeek(pick);
    return;
  }
  if (action === 'week-today') {
    const monday = mondayOf(todayISO());
    state.weekMonth = monthKeyOf(monday);
    loadWeek(monday);
    return;
  }
  if (action === 'need-month') {
    state.needMonth = shiftMonth(state.needMonth, Number(el.dataset.dir) || 0);
    refreshNeedWeekPicks();
    return;
  }
  if (action === 'need-pick') {
    const pick = el.dataset.date;
    if (!pick) return;
    state.needDate = pick;
    state.needMonth = monthKeyOf(pick);
    const input = $('#needDate');
    if (input) input.value = pick;
    refreshNeedWeekPicks();
    toast(fmtDate(pick) + ' 주로 사용 날짜를 골랐습니다. 게임과 수량을 확인하고 신청해 주세요.');
    return;
  }
  if (action === 'need-today') {
    const monday = mondayOf(todayISO());
    state.needDate = monday;
    state.needMonth = monthKeyOf(monday);
    const input = $('#needDate');
    if (input) input.value = monday;
    refreshNeedWeekPicks();
    return;
  }
  if (action === 'board-month') {
    state.boardMonth = shiftMonth(state.boardMonth, Number(el.dataset.dir) || 0);
    paintBoard();
    return;
  }
  if (action === 'board-week') {
    const pick = el.dataset.date;
    if (!pick) return;
    state.board.from = pick;
    state.board.to = addDays(pick, 6);
    state.board.range = 'custom';
    state.boardMonth = monthKeyOf(pick);
    paintBoard();
    loadBoard();
    return;
  }
  if (action === 'board-this') {
    const monday = mondayOf(todayISO());
    state.board.from = monday;
    state.board.to = addDays(monday, 6);
    state.board.range = 'this';
    state.boardMonth = monthKeyOf(monday);
    paintBoard();
    loadBoard();
    return;
  }
  if (action === 'rental-scope') {
    state.rentalScope = el.dataset.scope;
    render();
    return;
  }
  if (action === 'hist-year') {
    loadHistory(Number(el.dataset.year), 0);
    return;
  }
  if (action === 'hist-month') {
    const m = Number(el.dataset.month);
    loadHistory(state.history.year, m);
    return;
  }
});

document.addEventListener('submit', async (ev) => {
  const form = ev.target;
  if (form.id === 'enterForm') {
    ev.preventDefault();
    const code = $('#codeInput').value.trim();
    $('#loginError').textContent = '';
    try {
      const data = await api('enter', { method: 'POST', body: { code } });
      state.token = data.token;
      localStorage.setItem('fg.token', state.token);
      state.members = data.members || [];
      if (data.member) { state.me = data.member; await boot(); }
      else {
        try {
          const b = await api('bootstrap');
          state.members = b.members || state.members;
          state.stats = b.stats;
        } catch (e) { /* 통계 없이도 선택 화면은 뜹니다 */ }
        showMemberSelect();
      }
    } catch (err) {
      $('#loginError').textContent = err.message;
    }
    return;
  }
  if (form.id === 'addGameForm') {
    ev.preventDefault();
    try {
      const ownerSelect = $('#agOwner');
      const data = await api('games', {
        method: 'POST',
        body: {
          name: $('#agName').value.trim(),
          kind: $('#agKind').value,
          category: $('#agCategory').value,
          subcategory: $('#agSub').value.trim(),
          qty: Number($('#agQty').value),
          ownerId: ownerSelect ? Number(ownerSelect.value) : state.me.id
        }
      });
      closeModal();
      toast('추가: ' + data.game.name + ' · ' + data.owner.name + ' 님 보유 ' + data.game.qty + '개', 'success');
      const b = await api('bootstrap');
      state.stats = b.stats; state.categories = b.categories; state.members = b.members; state.me = b.me;
      loadGames();
    } catch (err) { toast(err.message, 'error'); }
    return;
  }
  if (form.id === 'editHoldForm') {
    ev.preventDefault();
    try {
      const id = Number(form.dataset.id);
      await api('games/' + id + '/holdings', { method: 'PUT', body: { qty: Number($('#ehQty').value) } });
      closeModal();
      toast('내 보유 수량을 저장했습니다.', 'success');
      const b = await api('bootstrap');
      state.stats = b.stats;
      loadGames();
    } catch (err) { toast(err.message, 'error'); }
    return;
  }
  if (form.id === 'memberForm') {
    ev.preventDefault();
    const id = Number(form.dataset.id);
    const payload = { name: $('#memName').value.trim(), shortName: $('#memShort').value.trim() };
    try {
      const data = id
        ? await api('members/' + id, { method: 'PATCH', body: payload })
        : await api('members', { method: 'POST', body: payload });
      state.members = data.members || state.members;
      const b = await api('bootstrap');
      state.stats = b.stats; state.me = b.me;
      closeModal();
      renderMeButton();
      render();
      toast(id ? '멤버 정보를 저장했습니다.' : '새 멤버를 추가했습니다.', 'success');
    } catch (err) { toast(err.message, 'error'); }
    return;
  }
  if (form.id === 'returnForm') {
    ev.preventDefault();
    const id = Number(form.dataset.id);
    const mode = form.dataset.mode || 'return';
    const editMode = mode === 'edit';
    const memo = ($('#returnMemo') && $('#returnMemo').value || '').trim();
    if (editMode && !memo) { toast('반납 메모 내용을 적어 주세요.', 'error'); return; }
    try {
      const body = editMode ? { action: 'return-note', memo }
        : mode === 'status' ? { action: 'status', state: 'returned', memo }
        : { action: 'return', memo };
      const data = await api('allocations/' + id, { method: 'PATCH', body });
      closeModal();
      toast(editMode ? '반납 메모를 저장했습니다.'
        : (data.note ? '반납 완료 — 특이사항도 기록했습니다.' : '반납 완료 — 가용 수량이 바로 복구되었습니다.'), 'success');
      reloadNeedsViews(); await refreshAfterLoanChange();
    } catch (err) { toast(err.message, 'error'); }
    return;
  }
  if (form.id === 'adminEnterForm') {
    ev.preventDefault();
    const password = ($('#adminPw') && $('#adminPw').value || '').trim();
    if (!password) { toast('관리자 비밀번호를 입력해 주세요.', 'error'); return; }
    try {
      const data = await api('admin/enter', { method: 'POST', body: { password } });
      closeModal();
      applyAdminToken(data.token, true, '관리자 모드로 바꿨습니다. 상단에 🛡️ 관리자 탭이 생겼습니다.');
    } catch (err) { toast(err.message, 'error'); }
    return;
  }
  if (form.id === 'noteEditForm') {
    ev.preventDefault();
    try {
      const data = await api('game-notes/' + form.dataset.id, { method: 'PATCH', body: { note: $('#noteEditText').value.trim() } });
      if (state.notesData) state.notesData.notes = data.notes;
      renderNotesModal();
      loadGames();
      toast('특이사항을 수정했습니다.', 'success');
    } catch (err) { toast(err.message, 'error'); }
    return;
  }
  if (form.id === 'extendForm') {
    ev.preventDefault();
    try {
      const id = Number(form.dataset.id);
      await api('allocations/' + id, { method: 'PATCH', body: { action: 'extend', dueDate: $('#extDate').value, memo: $('#extMemo').value.trim() } });
      closeModal();
      toast('반납 기간을 연장했습니다.', 'success');
      await refreshAfterLoanChange();
    } catch (err) { toast(err.message, 'error'); }
  }
});

/* 후보를 다시 그리는 작은 도우미 (재시도용) */
function renderCandidatesInModal(candidates) {
  const shortage = state.pending ? state.pending.shortage : 1;
  const selfRow = state.pending
    ? matchSelfRowHtml(state.pending.selfPlan || matchSelfPlan(state.pending.need, state.pending.selfUsed))
    : '';
  const rows = candidates.map(c => {
    const max = Math.max(0, c.available);
    return '<label class="cand' + (max > 0 ? '' : '') + '">' +
      '<input type="checkbox" data-cand-check="' + c.memberId + '" ' + (max > 0 ? '' : 'disabled') + '>' +
      avatar(c.memberId) +
      '<span class="info"><b>' + esc(c.name) + ' 님 소유</b><small>보유 ' + c.holding + '개 · 여유 ' + c.available + '개</small>' +
        ((c.claims || []).length ? '<small class="note-line">선점 ' + claimText(c.claims) + '</small>' : '') +
        (c.note ? '<small class="note-line">⚠ ' + esc(c.note) + '</small>' : '') + '</span>' +
      '<input class="qty-input" type="number" min="0" max="' + max + '" value="0" data-cand-qty="' + c.memberId + '" ' + (max > 0 ? '' : 'disabled') + '>' +
    '</label>';
  }).join('');
  openModal(
    '<div class="modal-head"><h2>받을 수 있는 사람</h2><button class="icon-btn" data-action="close-modal" aria-label="닫기">✕</button></div>' +
    '<div class="modal-body"><div class="summary-line">' + shortage + '개가 부족합니다. 받을 사람과 수량을 골라 주세요.</div><div class="cand-list">' + selfRow + rows + '</div></div>' +
    '<div class="modal-foot"><button class="btn text" data-action="close-modal">닫기</button>' +
    (state.pending && state.pending.need ? '<button class="btn filled" data-action="manual-match" data-id="' + state.pending.need.id + '">선택한 사람에게 받기</button>' : '') + '</div>'
  );
}

/* 게임 행의 '신청' 버튼 → 같은 신청 흐름 */
function openNeedDialog(gameId, gameName) {
  const item = state.games.items.find(g => g.id === Number(gameId));
  state.needGame = item || { id: gameId, name: gameName, qty: {}, available: {} };
  state.needsView = 'mine';
  setTab('needs');
  setTimeout(() => {
    if (!state.needGame) return;
    const input = $('#needGameInput');
    if (input) { input.value = state.needGame.name; }
    const info = $('#needGameInfo');
    const notes = state.needGame.notes || [];
    if (info) info.innerHTML = '내 보유 <b>' + (state.needGame.qty[state.me.id] || 0) + '개</b> · 지금 가용 <b>' + (state.needGame.available[state.me.id] || 0) + '개</b>' +
      (notes.length ? '<span class="note-line">⚠ ' + notes.map(n => esc(n.memberName) + ': ' + esc(n.note)).join(' · ') + '</span>' : '');
    $('#needQty').focus();
  }, 60);
}

/* 매칭 모달 — 체크박스와 수량 연결 */
document.addEventListener('change', (ev) => {
  const sel = ev.target.closest('[data-alloc-state]');
  if (sel) {
    const id = Number(sel.dataset.allocState);
    const target = sel.value;
    /* 반납 완료는 반납 메모(부속품·특이사항)를 받은 뒤에 저장 — 취소하면 선택기는 원래 상태로 되돌립니다. */
    if (target === 'returned') {
      const a = state.rentals.find(x => x.id === id) || findAnyAllocation(id);
      sel.value = sel.dataset.state || 'active';
      openReturnModal(id, '반납 완료', a || null, { mode: 'status' });
      return;
    }
    (async () => {
      try {
        await api('allocations/' + id, { method: 'PATCH', body: { action: 'status', state: target } });
        toast(allocStateLabel(target) + '으로 바꿨습니다.', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
      await refreshAfterLoanChange();
    })();
    return;
  }
  const cb = ev.target.closest('[data-cand-check]');
  if (!cb) return;
  const mid = cb.dataset.candCheck;
  const qty = $('[data-cand-qty="' + mid + '"]');
  const wrap = cb.closest('.cand');
  if (!qty) return;
  if (!cb.checked) { qty.value = 0; }
  else if (Number(qty.value) === 0) {
    const max = Number(qty.max) || 0;
    const need = (state.pending && state.pending.shortage) || 1;
    let left = need;
    $$('[data-cand-qty]').forEach(other => {
      if (other === qty) return;
      left -= Number(other.value) || 0;
    });
    qty.value = Math.max(0, Math.min(max, Math.max(1, left)));
  }
  if (wrap) wrap.classList.toggle('selected', cb.checked && Number(qty.value) > 0);
});
document.addEventListener('input', (ev) => {
  const qty = ev.target.closest('[data-cand-qty]');
  if (!qty) return;
  const mid = qty.dataset.candQty;
  const cb = $('[data-cand-check="' + mid + '"]');
  const wrap = qty.closest('.cand');
  if (cb) cb.checked = Number(qty.value) > 0;
  if (wrap) wrap.classList.toggle('selected', cb && cb.checked && Number(qty.value) > 0);
});

/* 게임 찾기 콤보 닫기 */
document.addEventListener('click', (ev) => {
  if (!ev.target.closest('#needGameInput') && !ev.target.closest('#needComboList')) hideCombo();
});

/* 시작 */
window.addEventListener('hashchange', () => {
  const tab = window.location.hash.replace('#', '');
  if (TAB_TITLES[tab] && tab !== state.tab) setTab(tab);
});

setTab(window.location.hash.replace('#', '') || 'holds');
boot();
