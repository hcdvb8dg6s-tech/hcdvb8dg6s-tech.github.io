/* ============================================================
   나에 대한 기록 · app.js
   나에 대해 적고 돌아보며 알아가는 자기성찰 아카이브 (iPhone Safari PWA)
   ------------------------------------------------------------
   · 저장: 이 기기 브라우저(localStorage)만 — 저장소에는 빈 코드만
   · 선택: GitHub 비공개 Gist 자동 동기화 (기본 꺼짐, 직접 켰을 때만)
   · 저장 키는 모두 ma_ 접두사 — 같은 출처의 여행 지도(tm_)와 겹치지 않음
   ============================================================ */
(function () {
  'use strict';

  var APP_VERSION = '1.0.0';

  /* ── 저장 키 ─────────────────────────────────────────────── */
  var K_STATE = 'ma_state_v1';     // 기록 전체 (JSON)
  var K_CLOUD = 'ma_cloud_v1';     // 클라우드 연결 정보 (토큰·Gist id) — 기기 브라우저에만
  var K_MTS   = 'ma_mts_v1';       // 이 기기 기록이 마지막으로 바뀐(또는 클라우드와 맞춰진) 시각
  var K_ABAK  = 'ma_abak_v1';      // 클라우드 기록으로 덮기 직전의 이 기기 기록 (되돌리기)

  /* ── 고정 목록 ───────────────────────────────────────────── */
  var TRAIT_KINDS = {
    strength: { label: '장점' },
    weakness: { label: '단점 · 아쉬운 면' },
    pattern:  { label: '나만의 패턴' }
  };
  var TRAIT_ORDER = ['strength', 'weakness', 'pattern'];
  var TASTE_CATS = ['음식', '향', '분위기', '색감', '습관', '기타'];

  var SIZE_FIELDS = [
    { path: 'body.height',        label: '키',        unit: 'cm', ph: '예: 165',          mode: 'decimal' },
    { path: 'body.weight',        label: '몸무게',    unit: 'kg', ph: '예: 52',           mode: 'decimal' },
    { path: 'body.top',           label: '상의',              ph: '예: S / 90' },
    { path: 'body.bottomWaist',   label: '하의 허리',          ph: '예: 26인치' },
    { path: 'body.bottomLength',  label: '하의 기장', unit: 'cm', ph: '예: 95' },
    { path: 'body.shoes',         label: '신발',      unit: 'mm', ph: '예: 240',          mode: 'numeric' },
    { path: 'body.ring',          label: '반지',              ph: '예: 12호' },
    { path: 'body.hat',           label: '모자',              ph: '예: 57' },
    { path: 'body.personalColor', label: '퍼스널컬러',        ph: '예: 봄 라이트' }
  ];

  /* 오늘의 성찰 질문 — 깊이 들여다보는 질문 24개 (정답 없음) */
  var QUESTIONS = [
    { id: 'q1',  text: '오늘 하루 중 가장 ‘나답다’고 느낀 순간은 언제였나요?' },
    { id: 'q2',  text: '최근에 마음에 오래 머문 말이나 장면은 무엇이었나요?' },
    { id: 'q3',  text: '사람들이 나에게 자주 하는 말은 무엇이고, 나는 그 말이 맞다고 느끼나요?' },
    { id: 'q4',  text: '다른 사람에게서 가장 닮아가고 싶은 점은 무엇인가요?' },
    { id: 'q5',  text: '나를 가장 편안하게 해 주는 것은 무엇인가요?' },
    { id: 'q6',  text: '내가 시간을 쓰는 방식 중 바꾸고 싶은 한 가지는 무엇인가요?' },
    { id: 'q7',  text: '어렸을 때 좋아했지만 잊고 지내던 것은 무엇인가요?' },
    { id: 'q8',  text: '최근에 해 본 일 중 나를 새롭게 알게 해 준 경험은 무엇이었나요?' },
    { id: 'q9',  text: '힘들 때 나는 어떻게 회복하나요? 그 방법은 나에게 잘 맞나요?' },
    { id: 'q10', text: '어떤 상황에서도 내가 지키고 싶은 선은 무엇인가요?' },
    { id: 'q11', text: '좋아하는 사람과 함께 있을 때의 나는 어떤 모습인가요?' },
    { id: 'q12', text: '반대로 나를 지치게 하는 관계나 상황의 특징은 무엇인가요?' },
    { id: 'q13', text: '돈 걱정이 없다면 계속하고 싶은 일은 무엇인가요?' },
    { id: 'q14', text: '1년 뒤의 나에게 지금 한마디를 건넨다면?' },
    { id: 'q15', text: '지금의 나에게 꼭 칭찬해 주고 싶은 점은 무엇인가요?' },
    { id: 'q16', text: '자주 미루는 일은 무엇이고, 왜 미루게 될까요?' },
    { id: 'q17', text: '나를 웃게 만드는 가장 사소한 것은 무엇인가요?' },
    { id: 'q18', text: '마음이 움직인 작은 아름다움을 최근에 본 적이 있나요?' },
    { id: 'q19', text: '고맙다고 진심으로 말해 본 마지막 순간은 언제였나요?' },
    { id: 'q20', text: '세상에 나만의 시선으로 남기고 싶은 것은 무엇인가요?' },
    { id: 'q21', text: '내가 두려워하는 것 뒤에 숨어 있는 바람은 무엇일까요?' },
    { id: 'q22', text: '나를 세 단어로 소개한다면 무엇이고, 그 이유는 무엇인가요?' },
    { id: 'q23', text: '지금 내 삶에서 조금만 덜어 내도 괜찮을 것은 무엇인가요?' },
    { id: 'q24', text: '누군가에게 어떤 존재로 기억되고 싶나요?' }
  ];

  /* ============================================================
     0. 유틸
     ============================================================ */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uid(prefix) {
    return (prefix || 'id_') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function str(v) { return typeof v === 'string' ? v : (v == null ? '' : String(v)); }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function findById(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  function todayISO(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function fmtDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    if (!m) return str(iso);
    return (+m[1]) + '. ' + (+m[2]) + '. ' + (+m[3]) + '.';
  }

  function getPath(obj, path) {
    var parts = String(path || '').split('.');
    var cur = obj;
    for (var i = 0; i < parts.length; i++) {
      if (cur == null) return '';
      cur = cur[parts[i]];
    }
    return cur == null ? '' : cur;
  }
  function setPath(obj, path, val) {
    var parts = String(path || '').split('.');
    var cur = obj;
    for (var i = 0; i < parts.length - 1; i++) {
      if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = val;
  }

  /* ── localStorage (실패해도 앱은 계속 동작) ─────────────── */
  function lsGet(k, def) {
    try {
      var v = localStorage.getItem(k);
      return v == null ? def : JSON.parse(v);
    } catch (e) { return def; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; }
  }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

  /* 생년월일 → 만 나이 · 생일까지 남은 날 (적어 둔 값이 있을 때만 계산) */
  function ageInfo(birthDate) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(birthDate));
    if (!m) return '';
    var by = +m[1], bm = +m[2], bd = +m[3];
    var now = new Date();
    if (bm < 1 || bm > 12 || bd < 1 || bd > 31 || by < 1900 || by > now.getFullYear()) return '';
    var age = now.getFullYear() - by;
    if (now.getMonth() + 1 < bm || (now.getMonth() + 1 === bm && now.getDate() < bd)) age--;
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var nb = new Date(now.getFullYear(), bm - 1, bd);
    if (nb < today) nb = new Date(now.getFullYear() + 1, bm - 1, bd);
    var days = Math.round((nb - today) / 86400000);
    return '만 ' + age + '세' + (days === 0 ? ' · 오늘 생일이에요 🎂' : ' · 생일까지 ' + days + '일');
  }

  function findQuestion(id) {
    for (var i = 0; i < QUESTIONS.length; i++) if (QUESTIONS[i].id === id) return QUESTIONS[i];
    return null;
  }
  function pickQuestion(excludeId) {
    var pool = QUESTIONS.filter(function (q) { return q.id !== excludeId; });
    if (!pool.length) pool = QUESTIONS.slice();
    return pool[Math.floor(Math.random() * pool.length)];
  }

  /* ============================================================
     1. 상태 · 저장
     ============================================================ */
  function blankState() {
    return {
      version: 1,
      profile: { name: '', birthDate: '', birthTime: '', mbti: '', blood: '', residence: '' },
      profileExtra: [],
      body: { height: '', weight: '', top: '', bottomWaist: '', bottomLength: '', shoes: '', ring: '', hat: '', personalColor: '', fitMemo: '' },
      traits: [],
      tastes: [],
      impressions: [],
      selfView: { me: '', others: '', note: '' },
      relation: { goodValues: '', goodTalk: '', goodLife: '', goodLook: '', boundaries: '', longLast: '' },
      vision: { direction: '', values: '' },
      goals: [],
      experiences: [],
      reflections: [],
      question: { id: '', date: '', drafts: {} },
      settings: {}
    };
  }

  function normalizeState(raw) {
    var s = blankState();
    raw = isObj(raw) ? raw : {};

    var p = isObj(raw.profile) ? raw.profile : {};
    Object.keys(s.profile).forEach(function (k) { s.profile[k] = str(p[k]); });
    s.profileExtra = arr(raw.profileExtra).filter(isObj).map(function (x) {
      return { id: str(x.id) || uid('ex_'), label: str(x.label), value: str(x.value) };
    });

    var b = isObj(raw.body) ? raw.body : {};
    Object.keys(s.body).forEach(function (k) { s.body[k] = str(b[k]); });

    s.traits = arr(raw.traits).filter(isObj).map(function (x) {
      var k = TRAIT_KINDS[x.kind] ? x.kind : 'strength';
      return { id: str(x.id) || uid('tr_'), kind: k, text: str(x.text) };
    });
    s.tastes = arr(raw.tastes).filter(isObj).map(function (x) {
      var k = x.kind === 'dislike' ? 'dislike' : 'like';
      var c = TASTE_CATS.indexOf(x.cat) >= 0 ? x.cat : '기타';
      return { id: str(x.id) || uid('ta_'), kind: k, cat: c, text: str(x.text) };
    });
    s.impressions = arr(raw.impressions).filter(isObj).map(function (x) {
      return { id: str(x.id) || uid('im_'), who: str(x.who), when: str(x.when), words: str(x.words), feeling: str(x.feeling) };
    });

    var sv = isObj(raw.selfView) ? raw.selfView : {};
    Object.keys(s.selfView).forEach(function (k) { s.selfView[k] = str(sv[k]); });
    var rl = isObj(raw.relation) ? raw.relation : {};
    Object.keys(s.relation).forEach(function (k) { s.relation[k] = str(rl[k]); });
    var vs = isObj(raw.vision) ? raw.vision : {};
    Object.keys(s.vision).forEach(function (k) { s.vision[k] = str(vs[k]); });

    s.goals = arr(raw.goals).filter(isObj).map(function (x) {
      var k = x.kind === 'challenge' ? 'challenge' : 'bucket';
      var done = !!x.done;
      return {
        id: str(x.id) || uid('gl_'), kind: k, title: str(x.title), target: str(x.target),
        memo: str(x.memo), done: done, doneAt: done ? (str(x.doneAt) || todayISO()) : ''
      };
    });
    s.experiences = arr(raw.experiences).filter(isObj).map(function (x) {
      return { id: str(x.id) || uid('ep_'), when: str(x.when), title: str(x.title), lesson: str(x.lesson) };
    });
    s.reflections = arr(raw.reflections).filter(isObj).map(function (x) {
      return {
        id: str(x.id) || uid('rf_'), qid: str(x.qid), question: str(x.question),
        answer: str(x.answer), date: str(x.date) || todayISO(), at: +x.at || Date.now()
      };
    });

    var qs = isObj(raw.question) ? raw.question : {};
    var qid = str(qs.id);
    s.question.id = findQuestion(qid) ? qid : '';
    s.question.date = str(qs.date);
    var dr = isObj(qs.drafts) ? qs.drafts : {};
    Object.keys(dr).forEach(function (k) {
      if (typeof dr[k] === 'string' && dr[k]) s.question.drafts[k] = dr[k];
    });

    if (isObj(raw.settings)) s.settings = Object.assign({}, s.settings, raw.settings);
    return s;
  }

  var state = blankState();

  function loadState() {
    state = normalizeState(lsGet(K_STATE, null));
  }

  /* 어느 날짜의 ‘오늘의 질문’인지 맞춘다. 바뀌었으면 true */
  function ensureQuestion() {
    var q = findQuestion(state.question.id);
    var today = todayISO();
    var changed = false;
    if (!q) {
      state.question.id = pickQuestion('').id;
      changed = true;
    } else if (state.question.date !== today) {
      state.question.id = pickQuestion(state.question.id).id;
      changed = true;
    }
    if (state.question.date !== today) { state.question.date = today; changed = true; }
    return changed;
  }

  function currentQuestion() {
    var q = findQuestion(state.question.id);
    return q || QUESTIONS[0];
  }

  function saveState(opts) {
    lsSet(K_STATE, state);
    if (!cloudApplying) {
      lsSet(K_MTS, Date.now());
      if (!(opts && opts.noCloud)) scheduleCloudSync();
    }
  }

  /* 이 기기에 의미 있는 기록이 하나라도 있는지 (클라우드 복원 판단용) */
  function summarize(s) {
    s = s || state;
    var out = [];
    var profileFilled = 0;
    Object.keys(s.profile || {}).forEach(function (k) { if (str(s.profile[k]).trim()) profileFilled++; });
    var bodyFilled = 0;
    Object.keys(s.body || {}).forEach(function (k) { if (str(s.body[k]).trim()) bodyFilled++; });
    if (profileFilled) out.push('기본 ' + profileFilled + '칸');
    if (bodyFilled) out.push('사이즈 ' + bodyFilled + '칸');
    if ((s.profileExtra || []).length) out.push('나만의 항목 ' + s.profileExtra.length);
    if ((s.traits || []).length) out.push('키워드 ' + s.traits.length);
    if ((s.tastes || []).length) out.push('취향 ' + s.tastes.length);
    if ((s.impressions || []).length) out.push('들었던 말 ' + s.impressions.length);
    if ((s.goals || []).length) out.push('버킷·도전 ' + s.goals.length);
    if ((s.experiences || []).length) out.push('경험 ' + s.experiences.length);
    if ((s.reflections || []).length) out.push('성찰 ' + s.reflections.length);
    ['me', 'others', 'note'].forEach(function (k) { if (str(s.selfView && s.selfView[k]).trim()) out.push('자아 메모'); });
    Object.keys(s.relation || {}).forEach(function (k) { if (str(s.relation[k]).trim() && out.indexOf('관계 메모') < 0) out.push('관계 메모'); });
    Object.keys(s.vision || {}).forEach(function (k) { if (str(s.vision[k]).trim()) { if (out.indexOf('비전 메모') < 0) out.push('비전 메모'); } });
    return out;
  }
  function contentScore() {
    var n = 0;
    Object.keys(state.profile).forEach(function (k) { if (str(state.profile[k]).trim()) n++; });
    Object.keys(state.body).forEach(function (k) { if (str(state.body[k]).trim()) n++; });
    ['me', 'others', 'note'].forEach(function (k) { if (str(state.selfView[k]).trim()) n++; });
    Object.keys(state.relation).forEach(function (k) { if (str(state.relation[k]).trim()) n++; });
    Object.keys(state.vision).forEach(function (k) { if (str(state.vision[k]).trim()) n++; });
    n += state.profileExtra.length + state.traits.length + state.tastes.length +
      state.impressions.length + state.goals.length + state.experiences.length + state.reflections.length;
    return n;
  }
  function localEmpty() { return contentScore() === 0; }

  function storageBytes() {
    try {
      var total = 0;
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf('ma_') === 0) {
          var v = localStorage.getItem(k);
          total += (k.length + (v ? v.length : 0)) * 2;
        }
      }
      return total;
    } catch (e) { return 0; }
  }

  /* ============================================================
     2. 공통 UI 조각
     ============================================================ */
  function screenHead(kicker, title, desc) {
    return '<div class="screen-head">' +
      '<span class="sec-kicker">' + esc(kicker) + '</span>' +
      '<h2>' + esc(title) + '</h2>' +
      '<p>' + esc(desc) + '</p>' +
      '</div>';
  }

  function fieldHtml(path, label, opts) {
    opts = opts || {};
    var val = str(getPath(state, path));
    var type = opts.type || 'text';
    var id = opts.id || ('f-' + path.replace(/\./g, '-'));
    var attrs = ' class="input" id="' + id + '" data-bind="' + path + '"';
    if (opts.placeholder) attrs += ' placeholder="' + esc(opts.placeholder) + '"';
    if (opts.inputmode) attrs += ' inputmode="' + opts.inputmode + '"';
    if (opts.rows) attrs += ' rows="' + opts.rows + '"';
    if (opts.enterkeyhint) attrs += ' enterkeyhint="' + opts.enterkeyhint + '"';
    var ctrl = type === 'textarea'
      ? '<textarea' + attrs + '>' + esc(val) + '</textarea>'
      : '<input type="' + type + '"' + attrs + ' value="' + esc(val) + '">';
    return '<div class="field' + (opts.wide ? ' wide' : '') + '">' +
      '<label class="f-label" for="' + id + '">' + esc(label) + '</label>' +
      ctrl +
      (opts.hint ? '<span class="f-hint">' + esc(opts.hint) + '</span>' : '') +
      '</div>';
  }

  var toastTimer = null;
  function toast(msg, ms) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, ms || 2300);
  }

  function confirmDialog(title, bodyHtml, okLabel, onOk, danger) {
    var root = $('#modal-root');
    if (!root) return;
    var id = 'cf-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
    root.insertAdjacentHTML('beforeend',
      '<div class="modal" id="' + id + '" style="z-index:90">' +
        '<div class="modal-panel confirm-panel" role="alertdialog" aria-modal="true">' +
          '<div class="modal-body confirm-body">' +
            '<h3>' + esc(title) + '</h3>' +
            '<p>' + bodyHtml + '</p>' +
            '<div class="confirm-actions">' +
              '<button class="btn-ghost" type="button" data-cf="no">취소</button>' +
              '<button class="' + (danger ? 'btn-danger' : 'btn-primary') + '" type="button" data-cf="yes">' + esc(okLabel) + '</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>');
    var modal = document.getElementById(id);
    if (!modal) return;
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) { modal.remove(); return; }
      var btn = ev.target.closest('[data-cf]');
      if (!btn) return;
      var yes = btn.getAttribute('data-cf') === 'yes';
      modal.remove();
      if (yes) onOk();
    });
  }

  /* ============================================================
     3. 화면 그리기
     ============================================================ */
  var currentTab = 'profile';
  var goalFilter = 'all';

  function renderProfile() {
    var box = $('#profile-screen');
    if (!box) return;
    var extras = state.profileExtra;

    var extraHtml = extras.length
      ? '<div class="rows">' + extras.map(function (x) {
          return '<button class="row-item" type="button" data-act="edit-extra" data-id="' + esc(x.id) + '">' +
            '<span class="row-main"><span class="r-label">' + esc(x.label) + '</span>' +
            '<span class="r-sub">' + (x.value ? esc(x.value) : '눌러서 내용 적기') + '</span></span>' +
            '<span class="r-value">수정</span></button>';
        }).join('') + '</div>'
      : '<p class="empty-line">이름·생일 말고도 알려 두고 싶은 나만의 항목을 자유롭게 더해 보세요.</p>';

    var sizeHtml = SIZE_FIELDS.map(function (f) {
      var val = str(getPath(state, f.path));
      var id = 'sz-' + f.path.split('.')[1];
      return '<label class="size-cell" for="' + id + '">' +
        '<span class="s-label">' + esc(f.label) + '</span>' +
        '<span class="s-in"><input class="s-input" id="' + id + '" data-bind="' + f.path + '" value="' + esc(val) + '"' +
          ' placeholder="' + esc(f.ph) + '"' + (f.mode ? ' inputmode="' + f.mode + '"' : '') + '>' +
        (f.unit ? '<i>' + esc(f.unit) + '</i>' : '') + '</span></label>';
    }).join('');

    box.innerHTML =
      screenHead('01 · PROFILE', '🪪 기본 · 신체', '나를 소개하는 가장 기본적인 것, 그리고 옷 고를 때 꺼내 보는 사이즈.') +
      '<div class="card">' +
        '<div class="card-title-row"><h3>기본 프로필</h3><span class="subtle" id="profile-age">' + esc(ageInfo(state.profile.birthDate)) + '</span></div>' +
        '<div class="field-grid">' +
          fieldHtml('profile.name', '이름 · 별명', { placeholder: '예: 자주 불리는 이름', wide: true }) +
          fieldHtml('profile.birthDate', '생년월일', { type: 'date' }) +
          fieldHtml('profile.birthTime', '태어난 시간', { type: 'time', hint: '모르면 비워 둬요' }) +
          fieldHtml('profile.mbti', 'MBTI', { placeholder: '예: INFP', enterkeyhint: 'done' }) +
          fieldHtml('profile.blood', '혈액형', { placeholder: '예: A형', enterkeyhint: 'done' }) +
          fieldHtml('profile.residence', '거주지', { placeholder: '예: 서울 마포구', wide: true }) +
        '</div>' +
        '<div class="mini-head"><h4>나만의 항목</h4>' +
          '<button class="btn-sm" type="button" data-act="profile-extra-add">＋ 항목 추가</button></div>' +
        extraHtml +
      '</div>' +
      '<div class="card" id="body-card">' +
        '<div class="card-title-row"><h3>📏 신체 사이즈</h3><span class="pill">쇼핑 참고용</span></div>' +
        '<p class="card-desc">옷·신발·액세서리를 살 때 바로 꺼내 보는 표예요. 칸을 누르면 바로 고칠 수 있어요.</p>' +
        '<div class="size-grid">' + sizeHtml + '</div>' +
        fieldHtml('body.fitMemo', '어울리는 핏 메모', { type: 'textarea', rows: 2, placeholder: '예: 오버핏보다 슬림하게 떨어지는 옷이 편해요', wide: true }) +
      '</div>';
  }

  function traitChipHtml(t) {
    return '<button class="trait-chip ' + esc(t.kind) + '" type="button" data-act="edit-trait" data-id="' + esc(t.id) + '">' +
      esc(t.text) + '</button>';
  }

  function tasteChipHtml(t) {
    return '<button class="taste-chip ' + esc(t.kind) + '" type="button" data-act="edit-taste" data-id="' + esc(t.id) + '">' +
      '<span class="t-cat">' + esc(t.cat) + '</span><span class="t-txt">' + esc(t.text) + '</span></button>';
  }

  function renderCharacter() {
    var box = $('#character-screen');
    if (!box) return;

    var traitEmpty = {
      strength: '떠올려지는 장점을 하나씩 적어 보세요.',
      weakness: '아쉽다고 느끼는 면도 나를 이해하는 단서가 돼요.',
      pattern: '자주 반복되는 나만의 습관이나 반응이 있나요?'
    };
    var traitGroups = TRAIT_ORDER.map(function (kind) {
      var items = state.traits.filter(function (t) { return t.kind === kind; });
      return '<div class="trait-group">' +
        '<div class="group-head"><h4><span class="dot ' + kind + '"></span>' + esc(TRAIT_KINDS[kind].label) + '</h4>' +
        '<button class="btn-sm" type="button" data-act="trait-add" data-kind="' + kind + '">＋ 추가</button></div>' +
        (items.length
          ? '<div class="chips">' + items.map(traitChipHtml).join('') + '</div>'
          : '<p class="empty-line">' + esc(traitEmpty[kind]) + '</p>') +
        '</div>';
    }).join('');

    function tasteCard(kind) {
      var items = state.tastes.filter(function (t) { return t.kind === kind; });
      var isLike = kind === 'like';
      return '<div class="card taste-card ' + kind + '">' +
        '<div class="card-title-row"><h3>' + (isLike ? '💛 좋아하는 것' : '🚫 싫어하는 것 · 지뢰') + '</h3>' +
          '<button class="btn-sm" type="button" data-act="taste-add" data-kind="' + kind + '">＋ 추가</button></div>' +
        '<p class="card-desc">' + (isLike
          ? '입에 닿으면 기분이 좋아지는 것, 자꾸 눈길이 가는 것들.'
          : '이건 아니다 싶은 것, 미리 알아 두면 편한 지뢰들.') + '</p>' +
        (items.length
          ? '<div class="chips taste-chips">' + items.map(tasteChipHtml).join('') + '</div>'
          : '<p class="empty-line">' + (isLike
              ? '좋아하는 음식·향·분위기·색감을 하나씩 적어 보세요.'
              : '싫어하는 것도 분명한 취향이에요. 하나씩 적어 보세요.') + '</p>') +
        '</div>';
    }

    box.innerHTML =
      screenHead('02 · CHARACTER', '🪞 성격 · 취향', '나를 이루는 결, 그리고 좋아하고 싫어하는 것들.') +
      '<div class="card">' +
        '<div class="card-title-row"><h3>성격 키워드</h3><span class="pill">눌러서 수정</span></div>' +
        '<p class="card-desc">나를 설명하는 말들을 장점·아쉬운 면·나만의 패턴으로 나눠 적어 둬요.</p>' +
        traitGroups +
      '</div>' +
      tasteCard('like') +
      tasteCard('dislike');
  }

  function renderMirror() {
    var box = $('#mirror-screen');
    if (!box) return;
    var imps = state.impressions;

    var listHtml = imps.length
      ? '<div class="quote-list">' + imps.map(function (x) {
          return '<div class="quote-card">' +
            '<p class="q-words">“' + esc(x.words) + '”</p>' +
            '<div class="q-meta">' +
              (x.who ? '<span class="q-who">' + esc(x.who) + '</span>' : '') +
              (x.when ? '<span class="q-when">' + esc(x.when) + '</span>' : '') +
            '</div>' +
            (x.feeling ? '<p class="q-feel"><span class="q-feel-label">내 느낌</span>' + esc(x.feeling) + '</p>' : '') +
            '<button class="edit-link" type="button" data-act="edit-impression" data-id="' + esc(x.id) + '">수정</button>' +
            '</div>';
        }).join('') + '</div>'
      : '<p class="empty-line">누가 나에게 해 준 한마디, 아직 남아 있는 첫인상을 적어 두세요. 들은 그대로 적어도 좋아요.</p>';

    box.innerHTML =
      screenHead('03 · MIRROR', '💬 남들이 보는 나', '사람들이 건넨 한마디에서, 내가 미처 몰랐던 나를 만나요.') +
      '<div class="card">' +
        '<div class="card-title-row"><h3>들었던 말 · 첫인상</h3>' +
          '<button class="btn-sm" type="button" data-act="impression-add">＋ 기록</button></div>' +
        '<p class="card-desc">누가·언제·무슨 말을 했는지, 그때 내 마음은 어땠는지 함께 적어 둬요.</p>' +
        listHtml +
      '</div>' +
      '<div class="card">' +
        '<div class="card-title-row"><h3>내가 보는 나 vs 남이 보는 나</h3></div>' +
        '<div class="compare-grid">' +
          fieldHtml('selfView.me', '내가 보는 나', { type: 'textarea', rows: 3, placeholder: '예: 조용해 보이지만 친해지면 이야기가 많은 사람' }) +
          fieldHtml('selfView.others', '남들이 보는 나', { type: 'textarea', rows: 3, placeholder: '예: 차분하고 자기 의견이 분명한 사람' }) +
        '</div>' +
        fieldHtml('selfView.note', '둘 사이에서 든 생각', { type: 'textarea', rows: 3, placeholder: '예: 사람들이 말하는 나와 내가 느끼는 나 사이의 차이를 적어 두기', wide: true }) +
      '</div>';
  }

  function renderRelation() {
    var box = $('#relation-screen');
    if (!box) return;
    box.innerHTML =
      screenHead('04 · RELATION', '🧭 관계 · 이상형', '어떤 사람과 함께하고 싶은지, 무엇을 지키며 관계를 이어 갈지 적어 둬요.') +
      '<div class="card">' +
        '<div class="card-title-row"><h3>어떤 사람이 좋은지</h3></div>' +
        '<p class="card-desc">함께 있을 때 편안해지는 사람의 모습을 구체적으로 그려 볼수록 선명해져요.</p>' +
        fieldHtml('relation.goodValues', '가치관', { type: 'textarea', rows: 2, placeholder: '예: 서로의 속도를 존중하고 약속을 가볍게 여기지 않는 사람' }) +
        fieldHtml('relation.goodTalk', '대화 스타일', { type: 'textarea', rows: 2, placeholder: '예: 말을 끊지 않고 끝까지 듣고, 자기 생각도 솔직하게 말하는 사람' }) +
        fieldHtml('relation.goodLife', '생활 태도', { type: 'textarea', rows: 2, placeholder: '예: 자기 공간과 시간을 잘 돌보고, 사소한 것에 감사할 줄 아는 사람' }) +
        fieldHtml('relation.goodLook', '외적 취향', { type: 'textarea', rows: 2, placeholder: '예: 편안한 옷차림이 잘 어울리고 표정이 부드러운 사람' }) +
      '</div>' +
      '<div class="card">' +
        '<div class="card-title-row"><h3>내가 지키는 선 · 오래 가는 관계의 조건</h3></div>' +
        fieldHtml('relation.boundaries', '내가 지키는 선', { type: 'textarea', rows: 3, placeholder: '예: 약속 시간 지키기, 답을 미루지 않기, 불편한 말도 그 자리에서 꺼내기' }) +
        fieldHtml('relation.longLast', '오래 가는 관계의 조건', { type: 'textarea', rows: 3, placeholder: '예: 서로의 변화를 반가워해 주고, 편안함에 기대어 서운함을 쌓지 않는 것' }) +
      '</div>';
  }

  function goalKindLabel(kind) { return kind === 'challenge' ? '도전' : '버킷리스트'; }

  function renderVision() {
    var box = $('#vision-screen');
    if (!box) return;
    var all = state.goals;
    var total = all.length;
    var done = all.filter(function (g) { return g.done; }).length;
    var bTotal = all.filter(function (g) { return g.kind === 'bucket'; }).length;
    var cTotal = all.filter(function (g) { return g.kind === 'challenge'; }).length;
    var pct = total ? Math.round(done / total * 100) : 0;

    var list = all.filter(function (g) { return goalFilter === 'all' ? true : g.kind === goalFilter; });
    var listHtml;
    if (!total) {
      listHtml = '<p class="empty-line">언젠가 꼭 해 보고 싶은 일, 도전해 보고 싶은 것을 적어 두세요. 하나씩 완료를 눌러 가며 달성률을 올려 보세요.</p>';
    } else if (!list.length) {
      listHtml = '<p class="empty-line">' + (goalFilter === 'challenge' ? '아직 적은 도전이 없어요.' : '아직 적은 버킷리스트가 없어요.') + '</p>';
    } else {
      listHtml = '<div class="goal-list">' + list.map(function (g) {
        return '<div class="goal' + (g.done ? ' done' : '') + '" data-goal="' + esc(g.id) + '">' +
          '<button class="check' + (g.done ? ' on' : '') + '" type="button" role="checkbox" aria-checked="' + (g.done ? 'true' : 'false') +
            '" aria-label="' + esc(g.title) + ' 완료 표시" data-act="goal-toggle" data-id="' + esc(g.id) + '">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5 10 17.5 19 7.5"/></svg></button>' +
          '<div class="goal-main">' +
            '<div class="goal-top"><span class="goal-title">' + esc(g.title) + '</span>' +
              '<span class="mini-tag ' + esc(g.kind) + '">' + goalKindLabel(g.kind) + '</span></div>' +
            (g.target ? '<div class="goal-meta">목표 시기 · ' + esc(g.target) + '</div>' : '') +
            (g.memo ? '<p class="goal-memo">' + esc(g.memo) + '</p>' : '') +
            (g.done && g.doneAt ? '<div class="goal-done">✓ ' + esc(fmtDate(g.doneAt)) + ' 완료</div>' : '') +
          '</div>' +
          '<button class="edit-link" type="button" data-act="edit-goal" data-id="' + esc(g.id) + '">수정</button>' +
        '</div>';
      }).join('') + '</div>';
    }

    function filterBtn(val, label) {
      return '<button class="filter-pill' + (goalFilter === val ? ' active' : '') + '" type="button" data-filter="' + val + '" aria-pressed="' + (goalFilter === val ? 'true' : 'false') + '">' + label + '</button>';
    }

    box.innerHTML =
      screenHead('05 · VISION', '🌱 비전 · 버킷리스트', '어떤 사람이 되어 가고 싶은지, 그리고 언젠가 꼭 해 보고 싶은 것들.') +
      '<div class="card">' +
        '<div class="card-title-row"><h3>어떤 사람이 되고 싶은지</h3></div>' +
        fieldHtml('vision.direction', '나의 방향성', { type: 'textarea', rows: 4, placeholder: '예: 작은 일에도 오래 마음을 쓰고, 내 속도로 꾸준히 걷는 사람' }) +
        fieldHtml('vision.values', '중요하게 여기는 가치관', { type: 'textarea', rows: 3, placeholder: '예: 정직함, 편안함, 꾸준함, 다정함' }) +
      '</div>' +
      '<div class="card" id="goal-card">' +
        '<div class="card-title-row"><h3>버킷리스트 · 도전해 보고 싶은 것</h3></div>' +
        '<div class="progress-wrap">' +
          '<div class="progress-head"><span>달성률</span><strong id="goal-rate">' + pct + '%</strong></div>' +
          '<div class="progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><i style="width:' + pct + '%"></i></div>' +
          '<p class="progress-sub" id="goal-summary">전체 ' + total + '개 중 ' + done + '개 완료 · 버킷리스트 ' + bTotal + '개 · 도전 ' + cTotal + '개</p>' +
        '</div>' +
        '<div class="filter-row">' + filterBtn('all', '전체') + filterBtn('bucket', '버킷리스트') + filterBtn('challenge', '도전') + '</div>' +
        listHtml +
        '<div class="add-row">' +
          '<button class="btn-ghost" type="button" data-act="goal-add" data-kind="bucket">＋ 버킷리스트</button>' +
          '<button class="btn-ghost" type="button" data-act="goal-add" data-kind="challenge">＋ 도전</button>' +
        '</div>' +
      '</div>';
  }

  function renderArchive() {
    var box = $('#archive-screen');
    if (!box) return;
    var q = currentQuestion();
    var draft = state.question.drafts[q.id] || '';
    var qDate = state.question.date || todayISO();

    var expHtml = state.experiences.length
      ? '<div class="exp-list">' + state.experiences.map(function (e) {
          return '<div class="exp-item">' +
            '<div class="exp-when">' + esc(e.when || '언젠가') + '</div>' +
            '<div class="exp-body">' +
              '<div class="exp-head"><h4>' + esc(e.title) + '</h4>' +
              '<button class="edit-link" type="button" data-act="edit-exp" data-id="' + esc(e.id) + '">수정</button></div>' +
              (e.lesson ? '<p class="exp-lesson">' + esc(e.lesson) + '</p>' : '') +
            '</div>' +
          '</div>';
        }).join('') + '</div>'
      : '<p class="empty-line">해 본 일, 가 본 곳, 겪어 본 일을 하나씩 적어 보세요. 나중에 돌아보면 지금의 나를 만든 조각들이 보여요.</p>';

    var refHtml = state.reflections.length
      ? '<div class="refl-list">' + state.reflections.map(function (r) {
          return '<div class="refl-item">' +
            '<div class="refl-head"><span class="refl-date">' + esc(fmtDate(r.date)) + '</span>' +
            '<button class="edit-link" type="button" data-act="reflection-delete" data-id="' + esc(r.id) + '">지우기</button></div>' +
            '<p class="refl-q">' + esc(r.question) + '</p>' +
            '<p class="refl-a">' + esc(r.answer) + '</p>' +
            '</div>';
        }).join('') + '</div>'
      : '<p class="empty-line">아직 남긴 성찰이 없어요. 오늘의 질문에 답을 하나 남겨 보세요.</p>';

    box.innerHTML =
      screenHead('06 · ARCHIVE', '📖 경험 · 성찰', '해 본 것들이 쌓여 지금의 나를 이루고, 질문 하나가 나를 더 깊이 들여다보게 해요.') +
      '<div class="card today-card" id="question-card">' +
        '<div class="q-top"><span class="q-kicker">오늘의 성찰 질문</span><span class="q-date">' + esc(fmtDate(qDate)) + '</span></div>' +
        '<p class="q-prompt" id="q-text">' + esc(q.text) + '</p>' +
        '<textarea class="input q-answer" id="q-answer" rows="4" placeholder="떠오르는 대로 편하게 적어 보세요. 적는 동안에도 자동으로 저장돼요.">' + esc(draft) + '</textarea>' +
        '<div class="q-actions">' +
          '<button class="btn-ghost" type="button" data-act="q-shuffle">🎲 다른 질문 뽑기</button>' +
          '<button class="btn-primary" type="button" data-act="q-save">기록에 남기기</button>' +
        '</div>' +
        '<p class="hint">정답은 없어요. 지금의 나를 적어 두면 나중에 다시 읽는 재미가 있어요.</p>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-title-row"><h3>살면서 해 본 경험</h3>' +
          '<button class="btn-sm" type="button" data-act="exp-add">＋ 경험 추가</button></div>' +
        expHtml +
      '</div>' +
      '<div class="card" id="reflection-card">' +
        '<div class="card-title-row"><h3>남긴 성찰</h3><span class="count-pill" id="reflection-count">' + state.reflections.length + '개</span></div>' +
        refHtml +
      '</div>';
  }

  function renderSettings() {
    var box = $('#settings-screen');
    if (!box) return;
    var kb = Math.round(storageBytes() / 1024);
    var bak = autoBackupInfo();
    var isStandalone = (typeof window !== 'undefined' && window.navigator && window.navigator.standalone) ||
      (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches);
    var summary = summarize(state);

    box.innerHTML =
      screenHead('07 · SETTINGS', '⚙️ 설정', '내 기록은 이 기기 안에만. 필요할 때만 내 비공개 클라우드에 안전하게 보관해요.') +
      cloudCardHtml() +
      '<div class="card">' +
        '<h3>백업 · 데이터</h3>' +
        '<button class="row-item" type="button" data-s="export">' +
          '<span class="row-main"><span class="r-label">백업 내보내기</span>' +
          '<span class="r-sub">모든 기록을 JSON 파일로 저장</span></span>' +
          '<span class="r-value">JSON</span></button>' +
        '<button class="row-item" type="button" data-s="import">' +
          '<span class="row-main"><span class="r-label">백업 가져오기</span>' +
          '<span class="r-sub">내보낸 파일로 복원</span></span>' +
          '<span class="r-value">불러오기</span></button>' +
        '<div class="row-item static"><span class="row-main"><span class="r-label">지금 담긴 것</span>' +
          '<span class="r-sub" id="data-summary">' + esc(summary.length ? summary.join(' · ') + ' · 약 ' + kb + 'KB' : '아직 적은 내용이 없어요 · 약 ' + kb + 'KB') + '</span></span></div>' +
        (bak
          ? '<button class="row-item" type="button" data-s="restore-bak">' +
              '<span class="row-main"><span class="r-label">동기화 전 기록</span>' +
              '<span class="r-sub">' + esc(cloudStamp(bak.at) || '최근') + ' · ' + esc(bak.summary || '이전 기록') + '</span></span>' +
              '<span class="r-value">되돌리기</span></button>'
          : '') +
        '<input type="file" id="file-import" accept="application/json,.json" hidden>' +
      '</div>' +
      '<div class="card"><h3>이 기록장에 대하여</h3>' +
        '<p class="sub">이 앱에는 어떤 개인 정보도 미리 들어 있지 않아요. 내가 적은 내용은 이 기기 브라우저(localStorage)에만 저장되고, 웹사이트에는 빈 화면 코드만 올라가 있어요.</p>' +
        '<p class="sub">클라우드 자동 저장을 직접 켰을 때만 내 GitHub 비공개 Gist에 보관돼요. 토큰은 이 기기에만 남아요.</p>' +
      '</div>' +
      '<div class="card"><h3>홈 화면에 추가</h3>' +
        '<p class="sub">' + (isStandalone
          ? '앱처럼 열려 있어요. 홈 화면 아이콘으로 언제든 다시 열 수 있어요.'
          : 'Safari 하단의 공유 버튼 → ‘홈 화면에 추가’를 누르면<br>주소창 없이 앱처럼 열려요.') + '</p>' +
        '<p class="sub">사파리와 홈 화면 앱은 저장 공간이 따로예요. 오가는 기록은 백업 내보내기·가져오기나 클라우드 자동 저장으로 옮길 수 있어요.</p>' +
      '</div>' +
      '<div class="card"><h3>정보</h3>' +
        '<div class="row-item static"><span class="r-label">버전</span><span class="r-value">' + APP_VERSION + '</span></div>' +
      '</div>' +
      '<div class="card danger-card">' +
        '<button class="row-item" type="button" data-s="reset">' +
          '<span class="row-main"><span class="r-label danger">전체 데이터 초기화</span>' +
          '<span class="r-sub">이 기기의 모든 기록을 지웁니다</span></span></button>' +
      '</div>' +
      '<p class="foot-note">나에 대한 기록 · 내 폰 안의 아카이브</p>';

    var file = $('#file-import');
    if (file) file.addEventListener('change', onImportFile);

    var cform = $('#cloud-form');
    if (cform) {
      cform.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var inp = $('#cloud-token');
        var btn = cform.querySelector('.cloud-connect');
        if (btn) { btn.disabled = true; btn.textContent = '연결하는 중…'; }
        cloudConnect(inp ? inp.value : '').then(function () {
          var b2 = $('#cloud-form .cloud-connect');
          if (b2) { b2.disabled = false; b2.textContent = '연결 및 동기화'; }
        });
      });
    }
    updateCloudChip();
  }

  var RENDERERS = {
    profile: renderProfile,
    character: renderCharacter,
    mirror: renderMirror,
    relation: renderRelation,
    vision: renderVision,
    archive: renderArchive,
    settings: renderSettings
  };
  function renderTab(name) {
    var fn = RENDERERS[name];
    if (fn) { try { fn(); } catch (e) {} }
  }

  function switchTab(name) {
    if (!RENDERERS[name]) return;
    currentTab = name;
    $$('.tab').forEach(function (b) {
      var on = b.getAttribute('data-tab') === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-current', on ? 'page' : 'false');
    });
    $$('.view').forEach(function (v) {
      v.classList.toggle('active', v.id === 'view-' + name);
    });
    var gs = $('#btn-settings');
    if (gs) gs.classList.toggle('active', name === 'settings');
    renderTab(name);
    try { if (typeof window.scrollTo === 'function') window.scrollTo(0, 0); } catch (e) {}
  }

  /* ============================================================
     4. 입력 · 편집 모달
     ============================================================ */
  function afterEdit(msg, tabOverride) {
    saveState();
    renderTab(tabOverride || currentTab);
    if (msg) toast(msg);
  }

  function openFormModal(cfg) {
    var root = $('#modal-root');
    if (!root) return null;
    var id = 'fm-' + Date.now() + '-' + Math.floor(Math.random() * 10000);
    var fields = cfg.fields || [];

    var fieldsHtml = fields.map(function (f, i) {
      var v = f.value == null ? '' : String(f.value);
      var fid = id + '-f' + i;
      var inner;
      if (f.type === 'textarea') {
        inner = '<textarea class="input" id="' + fid + '" name="' + esc(f.key) + '" rows="' + (f.rows || 3) + '"' +
          ' placeholder="' + esc(f.placeholder || '') + '">' + esc(v) + '</textarea>';
      } else if (f.type === 'chips') {
        inner = '<div class="chip-opts" role="radiogroup" aria-label="' + esc(f.label) + '">' +
          (f.options || []).map(function (o) {
            var val = typeof o === 'string' ? o : o.value;
            var lab = typeof o === 'string' ? o : o.label;
            return '<label class="chip-opt"><input type="radio" name="' + esc(f.key) + '" value="' + esc(val) + '"' +
              (val === v ? ' checked' : '') + '><span>' + esc(lab) + '</span></label>';
          }).join('') + '</div>';
      } else {
        inner = '<input class="input" id="' + fid + '" type="text" name="' + esc(f.key) + '" value="' + esc(v) + '"' +
          ' placeholder="' + esc(f.placeholder || '') + '" autocomplete="off" autocapitalize="off">';
      }
      var labelHtml = f.type === 'chips'
        ? '<span class="f-label">' + esc(f.label) + '</span>'
        : '<label class="f-label" for="' + fid + '">' + esc(f.label) + '</label>';
      return '<div class="field' + (f.type === 'chips' ? ' chips-field' : '') + '">' + labelHtml + inner +
        (f.hint ? '<span class="f-hint">' + esc(f.hint) + '</span>' : '') + '</div>';
    }).join('');

    root.insertAdjacentHTML('beforeend',
      '<div class="modal" id="' + id + '" style="z-index:70">' +
        '<div class="modal-panel" role="dialog" aria-modal="true" aria-label="' + esc(cfg.title) + '">' +
          '<div class="modal-head"><h3>' + esc(cfg.title) + '</h3>' +
            '<button class="modal-x" type="button" data-modal-close aria-label="닫기">✕</button></div>' +
          (cfg.intro ? '<p class="modal-intro">' + esc(cfg.intro) + '</p>' : '') +
          '<form class="modal-form" novalidate>' +
            '<div class="modal-body">' + fieldsHtml + '</div>' +
            '<div class="modal-foot">' +
              (cfg.onDelete ? '<button class="btn-danger-ghost" type="button" data-modal-delete>삭제</button>' : '') +
              '<button class="btn-ghost" type="button" data-modal-close>취소</button>' +
              '<button class="btn-primary" type="submit">' + esc(cfg.saveLabel || '저장') + '</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</div>');

    var modal = document.getElementById(id);
    if (!modal) return null;
    function close() { if (modal && modal.parentNode) modal.parentNode.removeChild(modal); }

    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) { close(); return; }
      if (ev.target.closest('[data-modal-close]')) { close(); return; }
      if (ev.target.closest('[data-modal-delete]')) {
        confirmDialog('지울까요?',
          esc(cfg.deleteBody || '이 항목을 지웁니다. 되돌릴 수 없어요.'),
          '삭제', function () { close(); cfg.onDelete(); }, true);
      }
    });

    var form = modal.querySelector('form');
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var values = {};
      fields.forEach(function (f) {
        if (f.type === 'chips') {
          var c = form.querySelector('input[name="' + f.key + '"]:checked');
          values[f.key] = c ? c.value : (f.value == null ? '' : String(f.value));
        } else {
          var el = form.querySelector('[name="' + f.key + '"]');
          values[f.key] = el ? el.value : '';
        }
      });
      var ok = cfg.onSave(values);
      if (ok !== false) close();
    });

    setTimeout(function () {
      var first = modal.querySelector('input[type="text"], textarea');
      if (first && first.focus) { try { first.focus(); } catch (e) {} }
    }, 60);
    return modal;
  }

  function openExtraModal(item) {
    openFormModal({
      title: item ? '항목 수정' : '나만의 항목 추가',
      fields: [
        { key: 'label', label: '항목 이름', value: item ? item.label : '', placeholder: '예: 좋아하는 계절' },
        { key: 'value', label: '내용', value: item ? item.value : '', placeholder: '예: 늦가을' }
      ],
      onSave: function (v) {
        var label = v.label.trim(), value = v.value.trim();
        if (!label) { toast('항목 이름을 적어 주세요'); return false; }
        if (item) { item.label = label; item.value = value; }
        else state.profileExtra.push({ id: uid('ex_'), label: label, value: value });
        afterEdit(item ? '수정했어요' : '항목을 추가했어요');
        return true;
      },
      onDelete: item ? function () {
        state.profileExtra = state.profileExtra.filter(function (x) { return x.id !== item.id; });
        afterEdit('지웠어요');
      } : null
    });
  }

  function openTraitModal(item, kind) {
    openFormModal({
      title: item ? '성격 키워드 수정' : '성격 키워드 추가',
      fields: [
        { key: 'kind', label: '어떤 면인가요', type: 'chips', value: item ? item.kind : (kind || 'strength'),
          options: TRAIT_ORDER.map(function (k) { return { value: k, label: TRAIT_KINDS[k].label }; }) },
        { key: 'text', label: '키워드', value: item ? item.text : '', placeholder: '예: 낯을 가리지만 금방 정이 드는' }
      ],
      onSave: function (v) {
        var text = v.text.trim();
        if (!text) { toast('키워드를 적어 주세요'); return false; }
        var k = TRAIT_KINDS[v.kind] ? v.kind : 'strength';
        if (item) { item.kind = k; item.text = text; }
        else state.traits.push({ id: uid('tr_'), kind: k, text: text });
        afterEdit(item ? '수정했어요' : '키워드를 추가했어요');
        return true;
      },
      onDelete: item ? function () {
        state.traits = state.traits.filter(function (x) { return x.id !== item.id; });
        afterEdit('지웠어요');
      } : null
    });
  }

  function openTasteModal(item, kind) {
    var k0 = item ? item.kind : (kind === 'dislike' ? 'dislike' : 'like');
    openFormModal({
      title: item ? '취향 수정' : (k0 === 'like' ? '좋아하는 것 추가' : '싫어하는 것 · 지뢰 추가'),
      fields: [
        { key: 'kind', label: '어느 쪽인가요', type: 'chips', value: k0,
          options: [{ value: 'like', label: '좋아하는 것' }, { value: 'dislike', label: '싫어하는 것 · 지뢰' }] },
        { key: 'cat', label: '종류', type: 'chips', value: item ? item.cat : '기타', options: TASTE_CATS },
        { key: 'text', label: '내용', value: item ? item.text : '', placeholder: k0 === 'like' ? '예: 비 오는 날 창가 자리' : '예: 냄새가 강한 방향제' }
      ],
      onSave: function (v) {
        var text = v.text.trim();
        if (!text) { toast('내용을 적어 주세요'); return false; }
        var k = v.kind === 'dislike' ? 'dislike' : 'like';
        var c = TASTE_CATS.indexOf(v.cat) >= 0 ? v.cat : '기타';
        if (item) { item.kind = k; item.cat = c; item.text = text; }
        else state.tastes.push({ id: uid('ta_'), kind: k, cat: c, text: text });
        afterEdit(item ? '수정했어요' : '취향을 추가했어요');
        return true;
      },
      onDelete: item ? function () {
        state.tastes = state.tastes.filter(function (x) { return x.id !== item.id; });
        afterEdit('지웠어요');
      } : null
    });
  }

  function openImpressionModal(item) {
    openFormModal({
      title: item ? '들었던 말 수정' : '들었던 말 · 첫인상 기록',
      fields: [
        { key: 'words', label: '들은 말 · 인상', type: 'textarea', rows: 2, value: item ? item.words : '', placeholder: '예: “처음 만났는데 편하게 느껴진다”' },
        { key: 'who', label: '누가', value: item ? item.who : '', placeholder: '예: 친구, 선생님, 면접관' },
        { key: 'when', label: '언제', value: item ? item.when : '', placeholder: '예: 고등학교 2학년, 2025 겨울' },
        { key: 'feeling', label: '그때 내 느낌 · 지금 드는 생각', type: 'textarea', rows: 3, value: item ? item.feeling : '', placeholder: '예: 처음엔 쑥스러웠는데 오래 기억에 남았다' }
      ],
      onSave: function (v) {
        var words = v.words.trim();
        if (!words) { toast('들은 말을 적어 주세요'); return false; }
        var rec = { who: v.who.trim(), when: v.when.trim(), words: words, feeling: v.feeling.trim() };
        if (item) Object.assign(item, rec);
        else state.impressions.unshift(Object.assign({ id: uid('im_') }, rec));
        afterEdit(item ? '수정했어요' : '기록에 남겼어요');
        return true;
      },
      onDelete: item ? function () {
        state.impressions = state.impressions.filter(function (x) { return x.id !== item.id; });
        afterEdit('지웠어요');
      } : null
    });
  }

  function openGoalModal(item, kind) {
    openFormModal({
      title: item ? '버킷리스트 · 도전 수정' : '버킷리스트 · 도전 추가',
      fields: [
        { key: 'kind', label: '어떤 쪽인가요', type: 'chips', value: item ? item.kind : (kind || 'bucket'),
          options: [{ value: 'bucket', label: '버킷리스트' }, { value: 'challenge', label: '도전해 보고 싶은 것' }] },
        { key: 'title', label: '하고 싶은 것', value: item ? item.title : '', placeholder: '예: 혼자 한 달 살기' },
        { key: 'target', label: '목표 시기', value: item ? item.target : '', placeholder: '예: 2027년 안에, 서른 전에' },
        { key: 'memo', label: '메모', type: 'textarea', rows: 2, value: item ? item.memo : '', placeholder: '예: 어느 도시에서 해 볼지 정해 두기' }
      ],
      onSave: function (v) {
        var title = v.title.trim();
        if (!title) { toast('하고 싶은 것을 적어 주세요'); return false; }
        var k = v.kind === 'challenge' ? 'challenge' : 'bucket';
        if (item) {
          item.kind = k; item.title = title; item.target = v.target.trim(); item.memo = v.memo.trim();
        } else {
          state.goals.push({ id: uid('gl_'), kind: k, title: title, target: v.target.trim(), memo: v.memo.trim(), done: false, doneAt: '' });
        }
        afterEdit(item ? '수정했어요' : '리스트에 추가했어요');
        return true;
      },
      onDelete: item ? function () {
        state.goals = state.goals.filter(function (x) { return x.id !== item.id; });
        afterEdit('지웠어요');
      } : null
    });
  }

  function openExperienceModal(item) {
    openFormModal({
      title: item ? '경험 수정' : '해 본 경험 기록',
      fields: [
        { key: 'title', label: '제목', value: item ? item.title : '', placeholder: '예: 처음으로 혼자 여행 가기' },
        { key: 'when', label: '시기', value: item ? item.when : '', placeholder: '예: 2024 여름, 고등학교 3학년' },
        { key: 'lesson', label: '배운 점 · 느낀 점', type: 'textarea', rows: 4, value: item ? item.lesson : '', placeholder: '예: 혼자 결정해야 하는 순간이 생각보다 많았고, 그게 좋았다' }
      ],
      onSave: function (v) {
        var title = v.title.trim();
        if (!title) { toast('제목을 적어 주세요'); return false; }
        var rec = { when: v.when.trim(), title: title, lesson: v.lesson.trim() };
        if (item) Object.assign(item, rec);
        else state.experiences.unshift(Object.assign({ id: uid('ep_') }, rec));
        afterEdit(item ? '수정했어요' : '경험을 기록했어요');
        return true;
      },
      onDelete: item ? function () {
        state.experiences = state.experiences.filter(function (x) { return x.id !== item.id; });
        afterEdit('지웠어요');
      } : null
    });
  }

  /* ── 오늘의 질문 · 성찰 ─────────────────────────────────── */
  function nextQuestion() {
    var cur = currentQuestion();
    // 지금까지 적던 답은 질문별로 보관돼 있어요 — 나중에 그 질문이 다시 나오면 그대로 보여요
    var ta = $('#q-answer');
    if (ta) {
      if (ta.value) state.question.drafts[cur.id] = ta.value;
      else delete state.question.drafts[cur.id];
    }
    var next = pickQuestion(cur.id);
    state.question.id = next.id;
    state.question.date = todayISO();
    saveState();
    renderArchive();
  }

  function saveReflection() {
    var q = currentQuestion();
    var ta = $('#q-answer');
    var text = ta ? ta.value.trim() : str(state.question.drafts[q.id]).trim();
    if (!text) { toast('답을 먼저 적어 주세요'); if (ta && ta.focus) { try { ta.focus(); } catch (e) {} } return; }
    state.reflections.unshift({
      id: uid('rf_'), qid: q.id, question: q.text, answer: text,
      date: todayISO(), at: Date.now()
    });
    delete state.question.drafts[q.id];
    var next = pickQuestion(q.id);
    state.question.id = next.id;
    state.question.date = todayISO();
    saveState();
    renderArchive();
    toast('오늘의 성찰을 기록에 남겼어요');
  }

  function deleteReflection(id) {
    var r = findById(state.reflections, id);
    if (!r) return;
    confirmDialog('성찰 기록을 지울까요?',
      '“' + esc(r.question) + '”에 남긴 답을 지웁니다. 되돌릴 수 없어요.',
      '지우기', function () {
        state.reflections = state.reflections.filter(function (x) { return x.id !== id; });
        afterEdit('지웠어요');
      }, true);
  }

  function toggleGoal(id) {
    var g = findById(state.goals, id);
    if (!g) return;
    g.done = !g.done;
    g.doneAt = g.done ? todayISO() : '';
    afterEdit(g.done ? '완료로 표시했어요 ✓' : '완료 표시를 풀었어요');
  }

  /* ============================================================
     5. 백업 · 초기화
     ============================================================ */
  function buildExport() {
    return { app: 'my-archive', version: 1, exportedAt: new Date().toISOString(), state: state };
  }

  function downloadText(text, fname) {
    try {
      var blob = new Blob([text], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = fname;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { a.remove(); try { URL.revokeObjectURL(url); } catch (e) {} }, 1500);
      toast('백업 파일을 저장했어요');
    } catch (e) {
      toast('백업 파일을 만들지 못했어요');
    }
  }

  function exportData() {
    var text = JSON.stringify(buildExport());
    var fname = 'my-archive-backup-' + todayISO().replace(/-/g, '') + '.json';
    try {
      var file = new File([text], fname, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: '나에 대한 기록 백업' }).then(function () {
          toast('백업 파일을 공유했어요');
        }, function (err) {
          if (err && err.name === 'AbortError') return;
          downloadText(text, fname);
        });
        return text;
      }
    } catch (e) { /* share 미지원 → 다운로드 */ }
    downloadText(text, fname);
    return text;
  }

  function parseImport(text) {
    var data = null;
    try { data = JSON.parse(String(text == null ? '' : text)); } catch (e) { return null; }
    if (!data || data.app !== 'my-archive' || !isObj(data.state)) return null;
    return data;
  }

  function applyImported(data) {
    state = normalizeState(clone(data.state));
    ensureQuestion();
    saveState();
    renderTab(currentTab);
    return true;
  }

  function onImportFile(ev) {
    var f = ev.target.files && ev.target.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      var data = parseImport(reader.result);
      if (!data) { toast('‘나에 대한 기록’ 백업 파일이 아니에요'); return; }
      confirmDialog('백업을 가져올까요?',
        '지금 기기에 있는 기록이 백업 파일의 내용으로 바뀝니다.',
        '가져오기', function () {
          applyImported(data);
          toast('백업을 가져왔어요');
        }, false);
    };
    reader.readAsText(f);
    ev.target.value = '';
  }

  function resetAll() {
    confirmDialog('모든 데이터를 초기화할까요?',
      '기본 정보·사이즈·키워드·취향·들었던 말·관계·버킷리스트·경험·성찰까지 이 기기에 적은 모든 기록을 지웁니다. 되돌릴 수 없어요.<br>' +
      '먼저 백업을 내보내는 걸 권해요.' +
      (cloudConnected() ? '<br>클라우드 자동 저장이 켜져 있어 비어 있는 상태로 함께 맞춰져요.' : ''),
      '모두 지우기', function () {
        try {
          var keys = [];
          for (var i = 0; i < localStorage.length; i++) {
            var k = localStorage.key(i);
            if (k && k.indexOf('ma_') === 0 && k !== K_CLOUD) keys.push(k);
          }
          keys.forEach(function (k) { lsDel(k); });
        } catch (e) {}
        state = blankState();
        ensureQuestion();
        saveState({ noCloud: true });
        if (cloudConnected()) { cloudPending = true; saveCloud(); cloudFlush(true); }
        renderTab(currentTab);
        toast('모든 데이터를 지웠어요');
      }, true);
  }

  /* ============================================================
     6. 클라우드 자동 저장 (GitHub 비공개 Gist · 선택)
     ------------------------------------------------------------
     · 토큰은 기기 브라우저(localStorage)에만 보관, 저장소에는 절대 넣지 않음
     · 기록이 바뀌면 1.5초 뒤 조용히 PATCH
     · Safari 기록 삭제 뒤 토큰만 다시 넣으면 클라우드에서 자동 복원
     ============================================================ */
  var GIST_FILE = 'my-archive-sync.json';
  var GIST_DESC = 'My Archive Sync Data';
  var GH_API = 'https://api.github.com';
  var CLOUD_DEBOUNCE = 1500;
  var CLOUD_CLOCK_SLACK = 1000;
  var CLOUD_RESUME_GAP = 5000;

  var cloud = { token: '', gistId: '', login: '', lastSync: 0, status: 'off' };
  var cloudTimer = null;
  var cloudRetry = null;
  var cloudSeq = 0;
  var cloudBusy = null;
  var cloudPending = false;
  var cloudApplying = false;
  var cloudPullBusy = null;
  var cloudPullAt = 0;
  var cloudError = '';
  var cloudFetch = (typeof fetch === 'function') ? fetch.bind(null) : null;

  var CLOUD_STATUS_TEXT = {
    off: '클라우드 미연결', syncing: '저장 중…', saved: '저장됨', pending: '저장 대기 중', error: '동기화 실패'
  };
  var CLOUD_CHIP_TEXT = {
    off: '', syncing: '☁️ 저장 중…', saved: '☁️ 저장됨', pending: '☁️ 저장 대기', error: '⚠️ 동기화 실패'
  };

  function cloudConnected() { return !!cloud.token; }

  function loadCloud() {
    var c = lsGet(K_CLOUD, null);
    if (isObj(c)) {
      cloud.token = typeof c.token === 'string' ? c.token : '';
      cloud.gistId = typeof c.gistId === 'string' ? c.gistId : '';
      cloud.login = typeof c.login === 'string' ? c.login : '';
      cloud.lastSync = +c.lastSync || 0;
      cloudPending = !!c.pending;
    }
    cloud.status = cloudConnected() ? (cloudPending ? 'pending' : 'saved') : 'off';
    updateCloudChip();
  }

  function saveCloud() {
    if (!cloudConnected()) { lsDel(K_CLOUD); return; }
    lsSet(K_CLOUD, {
      token: cloud.token, gistId: cloud.gistId, login: cloud.login,
      lastSync: cloud.lastSync, pending: !!cloudPending
    });
  }

  function cloudStamp(ms) {
    if (!ms) return '';
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    return (d.getMonth() + 1) + '.' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function cloudFmtLast() {
    if (!cloud.lastSync) return '아직 없음';
    var diff = Math.round((Date.now() - cloud.lastSync) / 1000);
    if (diff < 60) return '방금';
    if (diff < 3600) return Math.floor(diff / 60) + '분 전';
    if (diff < 86400) return Math.floor(diff / 3600) + '시간 전';
    return cloudStamp(cloud.lastSync);
  }

  function updateCloudChip() {
    var chip = $('#cloud-chip');
    if (!chip) return;
    if (!cloudConnected()) {
      chip.hidden = true;
      chip.classList.add('hidden');
      chip.textContent = '';
      chip.removeAttribute('data-state');
      return;
    }
    chip.hidden = false;
    chip.classList.remove('hidden');
    chip.textContent = CLOUD_CHIP_TEXT[cloud.status] || CLOUD_CHIP_TEXT.saved;
    chip.setAttribute('data-state', cloud.status);
    chip.setAttribute('aria-label', '클라우드 ' + (CLOUD_STATUS_TEXT[cloud.status] || ''));
  }

  function cloudSetStatus(st) {
    cloud.status = st;
    updateCloudChip();
    var line = $('#cloud-status');
    if (line) {
      var dot = line.querySelector('.cloud-dot');
      if (dot) {
        dot.setAttribute('data-state', st);
        if (line.lastChild) line.lastChild.textContent = CLOUD_STATUS_TEXT[st] || '';
      } else {
        line.textContent = CLOUD_STATUS_TEXT[st] || '';
      }
    }
    var last = $('#cloud-last');
    if (last) last.textContent = cloudFmtLast();
    var errBox = $('#cloud-error');
    if (errBox) {
      errBox.textContent = cloudError || '';
      if (cloudError) errBox.removeAttribute('hidden'); else errBox.setAttribute('hidden', '');
    }
  }

  function cloudErrText(err) {
    var s = err && err.status;
    if (s === 401) return '토큰이 올바르지 않거나 만료됐어요. 새 토큰을 만들어 다시 연결해 주세요.';
    if (s === 403) return 'GitHub가 요청을 거절했어요(권한 또는 요청 한도). 잠시 뒤 다시 시도할게요.';
    if (s === 404) return '클라우드 저장소를 찾지 못했어요. 다시 연결해 주세요.';
    if (s === 422) return '저장할 데이터가 너무 커요. 백업을 내보낸 뒤 기록을 정리해 주세요.';
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return '인터넷이 끊겨 있어요. 연결되면 자동으로 다시 저장할게요.';
    }
    return '동기화에 실패했어요. 잠시 뒤 자동으로 다시 시도할게요.';
  }

  /* ── GitHub API ─────────────────────────────────────────── */
  function cloudApi(path, opt) {
    opt = opt || {};
    if (!cloudFetch) return Promise.reject(new Error('fetch를 쓸 수 없어요'));
    var headers = {
      'Accept': 'application/vnd.github+json',
      'Authorization': 'Bearer ' + cloud.token
    };
    if (opt.body) headers['Content-Type'] = 'application/json';
    return cloudFetch(GH_API + path, {
      method: opt.method || 'GET',
      headers: headers,
      body: opt.body ? JSON.stringify(opt.body) : undefined,
      cache: 'no-store'
    }).then(function (res) {
      return res.text().then(function (txt) {
        var data = null;
        if (txt) { try { data = JSON.parse(txt); } catch (e) { data = null; } }
        if (!res.ok) {
          var err = new Error((data && data.message) || ('HTTP ' + res.status));
          err.status = res.status;
          throw err;
        }
        return data;
      });
    });
  }

  function cloudFindGist() {
    return cloudApi('/gists?per_page=100').then(function (list) {
      if (!Array.isArray(list)) return null;
      var cands = list.filter(function (g) {
        return g && g.public === false && g.files && g.files[GIST_FILE];
      });
      var exact = cands.filter(function (g) { return g.description === GIST_DESC; })[0];
      return exact || cands[0] || null;
    });
  }

  function parsePayloadText(txt) {
    try { return JSON.parse(txt); } catch (e) { return null; }
  }

  function cloudLoadGist(id) {
    return cloudApi('/gists/' + id).then(function (g) {
      var f = g && g.files && g.files[GIST_FILE];
      if (!f) return null;
      if (f.truncated && f.raw_url) {
        return cloudFetch(f.raw_url, {}).then(function (r) { return r.ok ? r.text() : ''; }).then(parsePayloadText);
      }
      return parsePayloadText(f.content);
    });
  }

  /* ── 저장 페이로드 ──────────────────────────────────────── */
  function buildPayload() {
    return { app: 'my-archive', version: 1, updatedAt: new Date().toISOString(), state: state };
  }

  function localUpdatedAt() {
    var t = +lsGet(K_MTS, 0);
    return isFinite(t) && t > 0 ? t : 0;
  }

  /* 덮어쓰기 직전 이 기기 기록 보관 (되돌리기) */
  function saveAutoBackup() {
    if (localEmpty()) return true;
    try {
      var s = summarize(state);
      return !!lsSet(K_ABAK, { at: Date.now(), state: clone(state), summary: s.join(' · ') });
    } catch (e) { return false; }
  }
  function autoBackupInfo() {
    var b = lsGet(K_ABAK, null);
    if (!b || !isObj(b.state)) return null;
    return { at: +b.at || 0, summary: str(b.summary) };
  }
  function restoreAutoBackup() {
    var b = lsGet(K_ABAK, null);
    if (!b || !isObj(b.state)) { toast('되돌릴 기록이 없어요'); return; }
    confirmDialog('동기화 전 기록으로 되돌릴까요?',
      '지금 보고 있는 기록은 사라지고, 되돌린 기록이 클라우드에도 올라가요.',
      '되돌리기', function () {
        var done = applyPayload({
          app: 'my-archive', version: 1,
          updatedAt: new Date(+b.at || Date.now()).toISOString(), state: b.state
        });
        if (!done) { toast('되돌리지 못했어요'); return; }
        lsSet(K_MTS, Date.now());
        lsDel(K_ABAK);
        if (cloudConnected()) { cloudPending = true; saveCloud(); cloudFlush(true); }
        renderTab(currentTab);
        toast('동기화 전 기록으로 되돌렸어요', 3200);
      }, false);
  }

  /* 클라우드 데이터를 이 기기에 적용 */
  function applyPayload(payload) {
    if (!payload || payload.app !== 'my-archive') return false;
    var st = payload.state;
    if (!isObj(st)) return false;
    cloudApplying = true;
    try {
      state = normalizeState(clone(st));
      ensureQuestion();
      saveState();                // cloudApplying 이라 되쏘기 없음
      var at = Date.parse(payload.updatedAt || '') || 0;
      lsSet(K_MTS, at > 0 ? at : Date.now());
      renderTab(currentTab);
      updateCloudChip();
      return true;
    } finally {
      cloudApplying = false;
    }
  }

  /* ── 올리기 ─────────────────────────────────────────────── */
  function cloudPush() {
    var files = {};
    files[GIST_FILE] = { content: JSON.stringify(buildPayload()) };
    if (cloud.gistId) {
      return cloudApi('/gists/' + cloud.gistId, { method: 'PATCH', body: { files: files } });
    }
    return cloudApi('/gists', {
      method: 'POST',
      body: { description: GIST_DESC, public: false, files: files }
    }).then(function (g) {
      if (g && g.id) { cloud.gistId = g.id; saveCloud(); }
      return g;
    });
  }

  function cloudFlush() {
    if (!cloudConnected()) return Promise.resolve(false);
    if (cloudBusy) {
      cloudPending = true;
      saveCloud();
      return cloudBusy;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      cloudPending = true; saveCloud(); cloudSetStatus('pending');
      return Promise.resolve(false);
    }
    cloudSetStatus('syncing');
    var seqAt = cloudSeq;
    var pushedAt = Date.now();
    cloudBusy = cloudPush().then(function () {
      cloudBusy = null;
      cloud.lastSync = Date.now();
      cloudError = '';
      if (cloudSeq !== seqAt) {
        cloudPending = true;
        saveCloud();
        cloudSetStatus('syncing');
        if (cloudTimer) clearTimeout(cloudTimer);
        cloudTimer = setTimeout(function () { cloudTimer = null; cloudFlush(); }, 600);
        return true;
      }
      cloudPending = false;
      saveCloud();
      cloudSetStatus('saved');
      if (cloudRetry) { clearTimeout(cloudRetry); cloudRetry = null; }
      lsSet(K_MTS, Math.max(localUpdatedAt(), pushedAt));
      return true;
    }).catch(function (err) {
      cloudBusy = null;
      cloudError = cloudErrText(err);
      if (err && err.status === 401) {
        cloud.token = ''; cloud.gistId = ''; cloud.login = '';
        cloudPending = false;
        lsDel(K_CLOUD);
        cloud.status = 'off';
        updateCloudChip();
        if (currentTab === 'settings') renderSettings();
        toast('토큰이 만료돼 클라우드 연결을 해제했어요. 설정에서 다시 연결해 주세요.', 4200);
        return false;
      }
      cloudPending = true;
      if (err && err.status === 404 && cloud.gistId) cloud.gistId = '';
      saveCloud();
      cloudSetStatus('error');
      if (cloudRetry) clearTimeout(cloudRetry);
      cloudRetry = setTimeout(function () {
        cloudRetry = null;
        if (cloudConnected() && cloudPending) cloudFlush();
      }, 45000);
      return false;
    });
    return cloudBusy;
  }

  /* 기록이 바뀔 때마다 호출 — 1.5초 디바운스 */
  function scheduleCloudSync() {
    if (cloudApplying || !cloudConnected()) return;
    cloudSeq++;
    cloudPending = true;
    saveCloud();
    if (cloudTimer) clearTimeout(cloudTimer);
    cloudTimer = setTimeout(function () {
      cloudTimer = null;
      cloudFlush();
    }, CLOUD_DEBOUNCE);
    cloudSetStatus('syncing');
  }

  function cloudSyncNow() {
    if (!cloudConnected()) { toast('먼저 클라우드에 연결해 주세요'); return Promise.resolve(false); }
    if (cloudTimer) { clearTimeout(cloudTimer); cloudTimer = null; }
    cloudPending = true;
    saveCloud();
    return cloudFlush().then(function (ok) {
      if (ok) toast('클라우드에 저장했어요');
      else toast(cloudError || '동기화하지 못했어요', 3400);
      return ok;
    });
  }

  /* ── 당겨오기 (앱을 열 때 · 다시 볼 때) ─────────────────── */
  function cloudPull(opts) {
    opts = opts || {};
    if (!cloudConnected() || cloudApplying) return Promise.resolve(false);
    if (cloudPullBusy) return cloudPullBusy;
    if (cloudBusy) return Promise.resolve(false);
    if (cloudPending) return Promise.resolve(false);
    var quiet = opts.quiet !== false;
    cloudPullAt = Date.now();

    cloudPullBusy = (cloud.gistId
      ? Promise.resolve(cloud.gistId)
      : cloudFindGist().then(function (g) {
          if (!g || !g.id) return '';
          cloud.gistId = g.id;
          saveCloud();
          return g.id;
        })
    ).then(function (id) {
      return id ? cloudLoadGist(id) : null;
    }).then(function (payload) {
      cloudPullBusy = null;
      if (!payload || payload.app !== 'my-archive' || !isObj(payload.state)) return false;
      var cloudAt = Date.parse(payload.updatedAt || '') || 0;
      if (!localEmpty() && !(cloudAt > localUpdatedAt() + CLOUD_CLOCK_SLACK)) return false;
      var hadNothing = localEmpty();
      if (!hadNothing && !saveAutoBackup()) {
        cloudError = '이 기기 저장 공간이 부족해 자동 동기화를 잠시 멈췄어요. 설정에서 기록을 정리해 주세요.';
        cloudSetStatus('error');
        return false;
      }
      if (!applyPayload(payload)) return false;
      cloud.lastSync = Date.now();
      cloudError = '';
      cloudPending = false;
      saveCloud();
      cloudSetStatus('saved');
      if (currentTab === 'settings') renderSettings();
      if (hadNothing) {
        if (!quiet) toast('클라우드에서 기록을 되살렸어요', 2600);
      } else {
        toast('클라우드 기록으로 맞췄어요 · 이전 기록은 설정에서 되돌릴 수 있어요', 4200);
      }
      return true;
    }).catch(function (err) {
      cloudPullBusy = null;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
      cloudError = cloudErrText(err);
      if (err && err.status === 401) {
        cloud.token = ''; cloud.gistId = ''; cloud.login = '';
        cloudPending = false;
        lsDel(K_CLOUD);
        cloud.status = 'off';
        updateCloudChip();
        if (currentTab === 'settings') renderSettings();
        toast('토큰이 만료돼 클라우드 연결을 해제했어요. 설정에서 다시 연결해 주세요.', 4200);
        return false;
      }
      cloudSetStatus('error');
      return false;
    });
    return cloudPullBusy;
  }

  function cloudResume() {
    if (!cloudConnected() || cloudApplying) return;
    if (cloudTimer) return;
    if (cloudBusy || cloudPullBusy) return;
    if (cloudPending) { return cloudFlush(); }
    if (Date.now() - cloudPullAt < CLOUD_RESUME_GAP) return;
    return cloudPull({ quiet: true });
  }

  /* ── 연결 ──────────────────────────────────────────────── */
  function cloudConnect(token) {
    token = String(token || '').trim();
    if (!token) { toast('토큰을 붙여넣어 주세요'); return Promise.resolve(false); }
    if (!/^(gh[pousr]_|github_pat_)/.test(token) || token.length < 20) {
      toast('GitHub 토큰 형식이 아니에요. ghp_… 로 시작하는 값을 붙여넣어 주세요.', 3600);
      return Promise.resolve(false);
    }
    cloud.token = token;
    cloud.gistId = '';
    cloud.login = '';
    cloudError = '';
    cloudSetStatus('syncing');

    return cloudApi('/user').then(function (u) {
      cloud.login = (u && u.login) || '';
      saveCloud();
      return cloudFindGist();
    }).then(function (gist) {
      if (!gist) {
        return cloudPush().then(function () {
          cloud.lastSync = Date.now();
          cloudPending = false;
          saveCloud();
          cloudSetStatus('saved');
          toast('클라우드 저장소를 새로 만들었어요');
          renderSettings();
          return true;
        });
      }
      cloud.gistId = gist.id;
      saveCloud();
      return cloudLoadGist(gist.id).then(function (payload) {
        if (!payload || payload.app !== 'my-archive' || !isObj(payload.state)) {
          cloudPending = true; saveCloud();
          return cloudFlush().then(function (ok) { renderSettings(); return ok; });
        }
        if (localEmpty()) {
          var ok = applyPayload(payload);
          cloud.lastSync = Date.now(); cloudPending = false; saveCloud();
          cloudSetStatus('saved');
          toast(ok ? '클라우드에서 기록을 되살렸어요' : '클라우드 데이터를 읽지 못했어요', 3200);
          renderSettings();
          return ok;
        }
        return cloudAskConflict(payload).then(function (choice) {
          if (choice === 'cloud') {
            saveAutoBackup();
            var loaded = applyPayload(payload);
            cloud.lastSync = Date.now(); cloudPending = false; saveCloud();
            cloudSetStatus('saved');
            toast(loaded ? '클라우드 기록을 불러왔어요' : '클라우드 데이터를 읽지 못했어요', 3200);
            renderSettings();
            return loaded;
          }
          if (choice === 'device') {
            cloudPending = true; saveCloud();
            return cloudFlush().then(function (ok2) {
              renderSettings();
              if (ok2) toast('이 기기 기록으로 클라우드를 덮어썼어요', 3200);
              return ok2;
            });
          }
          saveCloud();
          cloudSetStatus('saved');
          renderSettings();
          toast('연결했어요. 기기 기록은 그대로 두었어요');
          return true;
        });
      });
    }).catch(function (err) {
      var bad = err && (err.status === 401 || err.status === 403);
      cloudError = cloudErrText(err);
      if (bad) {
        cloud.token = ''; cloud.gistId = ''; cloud.login = '';
        cloud.status = 'off';
      } else {
        cloudPending = true;
        cloud.status = 'error';
      }
      saveCloud();
      updateCloudChip();
      renderSettings();
      toast(cloudError, 3800);
      return false;
    });
  }

  var cloudAskConflict = function (payload) {
    return new Promise(function (resolve) {
      var root = $('#modal-root');
      if (!root) { resolve('cancel'); return; }
      var cnt = payload && payload.state ? summarize(payload.state).join(' · ') : '';
      var cloudAt = payload && payload.updatedAt ? (Date.parse(payload.updatedAt) || 0) : 0;
      var when = cloudStamp(cloudAt) || '';
      var mineAt = localUpdatedAt();
      var mineWhen = cloudStamp(mineAt);
      var id = 'cc-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
      root.insertAdjacentHTML('beforeend',
        '<div class="modal" id="' + id + '" style="z-index:85">' +
          '<div class="modal-panel confirm-panel" role="dialog" aria-modal="true">' +
            '<div class="modal-body confirm-body">' +
              '<h3>클라우드에 저장된 기록이 있어요</h3>' +
              '<p>' +
                '클라우드: ' + esc(cnt || '기록 있음') + (when ? ' · ' + esc(when) : '') + '<br>' +
                '이 기기: ' + esc(summarize(state).join(' · ') || '기록 있음') + (mineWhen ? ' · ' + esc(mineWhen) : '') + '<br><br>' +
                '어느 쪽을 남길까요? 고른 쪽으로 나머지가 덮어써져요.' +
              '</p>' +
              '<div class="confirm-actions stack">' +
                '<button class="btn-primary" type="button" data-cc="cloud">클라우드에서 불러오기</button>' +
                '<button class="btn-ghost" type="button" data-cc="device">이 기기 기록으로 덮어쓰기</button>' +
                '<button class="btn-quiet" type="button" data-cc="cancel">나중에</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>');
      var modal = document.getElementById(id);
      if (!modal) { resolve('cancel'); return; }
      modal.addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-cc]');
        if (!b) {
          if (ev.target === modal) { modal.remove(); resolve('cancel'); }
          return;
        }
        var v = b.getAttribute('data-cc');
        modal.remove();
        resolve(v);
      });
    });
  };

  function cloudDisconnect() {
    confirmDialog('클라우드 연결을 해제할까요?',
      '이 기기의 자동 저장만 멈춥니다. GitHub에 저장된 기록과 토큰은 지워지지 않아요.<br>' +
      '토큰을 없애려면 GitHub 설정에서 해당 토큰을 Delete 해 주세요.',
      '연결 해제', function () {
        if (cloudTimer) { clearTimeout(cloudTimer); cloudTimer = null; }
        if (cloudRetry) { clearTimeout(cloudRetry); cloudRetry = null; }
        cloud = { token: '', gistId: '', login: '', lastSync: 0, status: 'off' };
        cloudPending = false;
        cloudError = '';
        lsDel(K_CLOUD);
        updateCloudChip();
        renderSettings();
        toast('클라우드 연결을 해제했어요. 기록은 이 기기에 그대로 있어요.');
      }, false);
  }

  function cloudCardHtml() {
    var head = '<div class="card" id="cloud-card"><h3>☁️ 클라우드 자동 저장 <span class="cloud-tag">GitHub Gist · 선택</span></h3>';

    if (!cloudConnected()) {
      return head +
        '<p class="cloud-state" id="cloud-status"><span class="cloud-dot" data-state="' + esc(cloud.status) + '"></span>' +
          esc(CLOUD_STATUS_TEXT[cloud.status] || CLOUD_STATUS_TEXT.off) + '</p>' +
        '<p class="sub">Safari 기록을 지우거나 홈 화면 앱과 오갈 때 기록이 남아 있도록, 내 GitHub 비공개 Gist에 자동으로 보관해요. ' +
        '토큰은 이 기기 브라우저에만 보관되고, 저장소에는 빈 코드만 올라가요.</p>' +
        '<a class="row-item cloud-link" href="https://github.com/settings/tokens/new?scopes=gist&description=MyArchive" target="_blank" rel="noopener">' +
          '<span class="row-main"><span class="r-label">1. GitHub 토큰 만들기</span>' +
          '<span class="r-sub">gist 권한이 미리 선택돼 있어요 · Generate token만 누르면 끝</span></span>' +
          '<span class="r-value">열기 ↗</span></a>' +
        '<form id="cloud-form" autocomplete="on" novalidate>' +
          '<input type="text" name="username" id="cloud-user" autocomplete="username" value="my-archive-gist" readonly hidden>' +
          '<label class="cloud-label" for="cloud-token">2. 토큰 붙여넣기</label>' +
          '<input class="input cloud-token" type="password" id="cloud-token" name="password" autocomplete="current-password" ' +
            'placeholder="ghp_…" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done">' +
          '<button class="btn-primary cloud-connect" type="submit">연결 및 동기화</button>' +
        '</form>' +
        '<p class="sub cloud-note">연결하면 iCloud 키체인이 ‘암호 저장’을 물어봐요. 저장해 두면 Safari 기록을 지운 뒤에도 자동으로 채워집니다.</p>' +
        '<p class="cloud-error" id="cloud-error"' + (cloudError ? '' : ' hidden') + '>' + esc(cloudError) + '</p>' +
        '</div>';
    }

    return head +
      '<div class="row-item static"><span class="row-main"><span class="r-label">연결 상태</span>' +
        '<span class="r-sub" id="cloud-status">' + esc(CLOUD_STATUS_TEXT[cloud.status] || '') + '</span></span>' +
        '<span class="r-value">' + (cloud.login ? 'GitHub @' + esc(cloud.login) : 'GitHub') + '</span></div>' +
      '<div class="row-item static"><span class="r-label">마지막 동기화</span>' +
        '<span class="r-value" id="cloud-last">' + esc(cloudFmtLast()) + '</span></div>' +
      '<div class="cloud-actions">' +
        '<button class="btn-primary" type="button" data-s="cloud-sync">지금 동기화</button>' +
        '<button class="btn-ghost" type="button" data-s="cloud-off">연결 해제</button>' +
      '</div>' +
      '<p class="sub cloud-note">기록이 바뀌면 1~2초 뒤 자동으로 저장돼요. 인터넷이 끊기면 연결되는 대로 다시 저장합니다.</p>' +
      '<p class="cloud-error" id="cloud-error"' + (cloudError ? '' : ' hidden') + '>' + esc(cloudError) + '</p>' +
      '</div>';
  }

  /* ============================================================
     7. 이벤트 연결 · 시작
     ============================================================ */
  function onViewsInput(ev) {
    var t = ev.target;
    if (!t) return;
    if (t.id === 'q-answer') {
      var q = currentQuestion();
      state.question.drafts[q.id] = t.value;
      saveState();
      return;
    }
    var path = t.getAttribute ? t.getAttribute('data-bind') : null;
    if (!path) return;
    setPath(state, path, t.value);
    saveState();
    if (path === 'profile.birthDate') {
      var el = $('#profile-age');
      if (el) el.textContent = ageInfo(state.profile.birthDate);
    }
  }

  function onViewsClick(ev) {
    var f = ev.target.closest('[data-filter]');
    if (f) {
      goalFilter = f.getAttribute('data-filter') || 'all';
      renderVision();
      return;
    }
    var b = ev.target.closest('[data-act]');
    if (!b) return;
    var act = b.getAttribute('data-act');
    var id = b.getAttribute('data-id');
    if (act === 'profile-extra-add') return openExtraModal(null);
    if (act === 'edit-extra') return openExtraModal(findById(state.profileExtra, id));
    if (act === 'trait-add') return openTraitModal(null, b.getAttribute('data-kind'));
    if (act === 'edit-trait') { var t = findById(state.traits, id); if (t) openTraitModal(t, t.kind); return; }
    if (act === 'taste-add') return openTasteModal(null, b.getAttribute('data-kind'));
    if (act === 'edit-taste') { var ta = findById(state.tastes, id); if (ta) openTasteModal(ta, ta.kind); return; }
    if (act === 'impression-add') return openImpressionModal(null);
    if (act === 'edit-impression') return openImpressionModal(findById(state.impressions, id));
    if (act === 'goal-add') return openGoalModal(null, b.getAttribute('data-kind') || 'bucket');
    if (act === 'edit-goal') return openGoalModal(findById(state.goals, id), 'bucket');
    if (act === 'goal-toggle') return toggleGoal(id);
    if (act === 'exp-add') return openExperienceModal(null);
    if (act === 'edit-exp') return openExperienceModal(findById(state.experiences, id));
    if (act === 'q-shuffle') return nextQuestion();
    if (act === 'q-save') return saveReflection();
    if (act === 'reflection-delete') return deleteReflection(id);
  }

  function onSettingsClick(ev) {
    var btn = ev.target.closest('[data-s]');
    if (!btn) return;
    var act = btn.getAttribute('data-s');
    if (act === 'export') exportData();
    else if (act === 'import') { var f = $('#file-import'); if (f) f.click(); }
    else if (act === 'reset') resetAll();
    else if (act === 'cloud-sync') cloudSyncNow();
    else if (act === 'cloud-off') cloudDisconnect();
    else if (act === 'restore-bak') restoreAutoBackup();
  }

  function bindGlobal() {
    var tabbar = $('#tabbar');
    if (tabbar) {
      tabbar.addEventListener('click', function (ev) {
        var b = ev.target.closest('.tab');
        if (b) switchTab(b.getAttribute('data-tab'));
      });
    }
    var gs = $('#btn-settings');
    if (gs) gs.addEventListener('click', function () { switchTab('settings'); });
    var chip = $('#cloud-chip');
    if (chip) chip.addEventListener('click', function () { switchTab('settings'); });

    var views = $('#views');
    if (views) {
      views.addEventListener('input', onViewsInput);
      views.addEventListener('change', onViewsInput);
      views.addEventListener('click', onViewsClick);
    }
    var settingsScreen = $('#settings-screen');
    if (settingsScreen) settingsScreen.addEventListener('click', onSettingsClick);

    window.addEventListener('pageshow', function () { setTimeout(function () { cloudResume(); }, 300); });
    window.addEventListener('focus', function () { setTimeout(function () { cloudResume(); }, 300); });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        setTimeout(function () { cloudResume(); }, 250);
      } else if (cloudConnected() && cloudPending && cloudTimer) {
        clearTimeout(cloudTimer); cloudTimer = null;
        cloudFlush();
      }
    });
    window.addEventListener('online', function () {
      if (cloudConnected() && cloudPending) setTimeout(function () { cloudFlush(); }, 800);
    });
  }

  function registerSW() {
    try {
      if (!('serviceWorker' in navigator)) return;
      var proto = location.protocol;
      var host = location.hostname;
      if (proto !== 'https:' && host !== 'localhost' && host !== '127.0.0.1') return;
      navigator.serviceWorker.register('./sw.js', { scope: '/me/' }).catch(function () {});
    } catch (e) {}
  }

  function init() {
    loadState();
    var qChanged = ensureQuestion();
    loadCloud();
    bindGlobal();
    renderTab('profile');
    if (qChanged) saveState({ noCloud: true });
    updateCloudChip();
    registerSW();

    if (cloudConnected()) {
      setTimeout(function () { cloudResume(); }, 600);
      if (cloudPending) setTimeout(function () { cloudFlush(); }, 2500);
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }

  /* 테스트용 노출 (브라우저에서는 MA로 접근) */
  if (typeof window !== 'undefined') {
    window.MA = {
      version: APP_VERSION,
      __test: {
        questions: QUESTIONS,
        getState: function () { return state; },
        setState: function (raw) { state = normalizeState(raw); ensureQuestion(); saveState({ noCloud: true }); renderTab(currentTab); },
        todayISO: todayISO,
        ageInfo: ageInfo,
        summarize: summarize,
        contentScore: contentScore,
        localEmpty: localEmpty,
        switchTab: switchTab,
        renderTab: renderTab,
        currentQuestion: currentQuestion,
        nextQuestion: nextQuestion,
        saveReflection: saveReflection,
        buildExport: buildExport,
        exportData: exportData,
        parseImport: parseImport,
        applyImported: applyImported,
        resetAll: resetAll,
        storageBytes: storageBytes,
        cloud: cloud,
        cloudConnect: cloudConnect,
        cloudFlush: cloudFlush,
        cloudPull: cloudPull,
        cloudResume: cloudResume,
        cloudSyncNow: cloudSyncNow,
        cloudDisconnect: cloudDisconnect,
        cloudCardHtml: cloudCardHtml,
        applyPayload: applyPayload,
        buildPayload: buildPayload,
        saveAutoBackup: saveAutoBackup,
        restoreAutoBackup: restoreAutoBackup,
        setHttp: function (fn) { cloudFetch = fn; },
        setCloudState: function (o) {
          if (!o) return;
          if (o.token != null) cloud.token = o.token;
          if (o.gistId != null) cloud.gistId = o.gistId;
          if (o.login != null) cloud.login = o.login;
          if (o.lastSync != null) cloud.lastSync = o.lastSync;
          if (o.status != null) cloud.status = o.status;
          if (o.pending != null) cloudPending = !!o.pending;
          saveCloud();
          updateCloudChip();
        },
        getCloud: function () {
          return { token: cloud.token, gistId: cloud.gistId, login: cloud.login, lastSync: cloud.lastSync, status: cloud.status, pending: cloudPending, error: cloudError };
        },
        closeAllModals: function () { $$('#modal-root .modal').forEach(function (m) { m.remove(); }); }
      }
    };
  }
})();
