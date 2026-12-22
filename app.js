/* ============================================================
   여행 지도 · app.js
   다녀온 곳 / 가고 싶은 곳을 지도에 담고, 동·도시 경계를 색칠하는
   개인용 여행·맛집 지도 (iPhone Safari PWA)
   ============================================================ */
(function () {
  'use strict';

  var APP_VERSION = '1.1.28';

  /* ── 저장 키 ─────────────────────────────────────────────── */
  var K_STATE  = 'tm_state_v1';    // 장소 · 여행 · 설정 (JSON)
  var K_BIDX   = 'tm_bidx_v1';     // 경계 메타 인덱스
  var K_BINDEX = 'tm_bindex_v1';   // 좌표(3자리) → 경계 id 빠른 조회
  var K_BND    = 'tm_bnd_v1_';     // 경계 도형 하나씩 (id별 키)
  var K_CLOUD  = 'tm_cloud_v1';    // 클라우드 연결 정보 (토큰·Gist id) — 기기 브라우저에만
  var K_KAKAO  = 'tm_kakao_v1';    // 카카오 REST API 키 (선택) — 기기 브라우저에만
  var K_MTS    = 'tm_mts_v1';      // 이 기기 기록이 마지막으로 바뀐(또는 클라우드와 맞춰진) 시각
  var K_ABAK   = 'tm_abak_v1';     // 클라우드 기록으로 덮기 직전의 이 기기 기록 (되돌리기) 
  var K_SHOP   = 'tm_shopping_v1'; // 살 것 리스트 (JSON 배열 — state.shopping 과 같은 내용)

  /* ── 상수 ────────────────────────────────────────────────── */
  var NOM = 'https://nominatim.openstreetmap.org';
  var NOM_DELAY = 1100;            // Nominatim 예절: 초당 1회 이하
  var MAX_BND_PTS = 2600;          // localStorage 절약을 위한 경계 정점 상한
  var HOME = [37.5665, 126.9780];  // 서울시청

  var TYPES = {
    restaurant: { label: '맛집',   emoji: '🍽️' },
    spot:       { label: '여행지', emoji: '📍' },
    cafe:       { label: '카페',   emoji: '☕' },
    stay:       { label: '숙소',   emoji: '🛏️' },
    shop:       { label: '쇼핑',   emoji: '🛍️' },
    other:      { label: '기타',   emoji: '✨' }
  };
  var TYPE_ORDER = ['restaurant', 'spot', 'cafe', 'stay', 'shop', 'other'];

  /* ── 먹을 메뉴 (맛집 · 카페 장소) ───────────────────────────
     · 장소 하나에 menus: string[] 로 담는다 (예전 장소에는 없는 필드 — 없어도 그대로 동작)
     · 쉼표 · 줄바꿈으로 여러 개를 한 번에 적을 수 있고, 겹치는 이름은 한 번만 */
  var MENU_TYPES = { restaurant: 1, cafe: 1 };
  var MENU_MAX_ITEMS = 80;
  var MENU_ITEM_MAX = 60;
  function isMenuType(t) { return !!MENU_TYPES[t]; }

  /* ── 맛집 음식 종류 (선택) ─────────────────────────────────
     · 맛집(restaurant) 장소에만 cuisine 문자열로 담는다 (한식 · 일식 …)
     · 고르지 않아도 괜찮다 — 비어 있으면 필드 자체를 두지 않는다
     · 목록은 state.cuisines (문자열 배열) — 지유가 직접 더하고 지운다
     · 예전 데이터에 state.cuisines 가 없으면 DEFAULT_CUISINES 로 시작한다 */
  var DEFAULT_CUISINES = ['한식', '일식', '중식', '양식', '분식', '아시안', '술집', '기타'];
  var CUISINE_MAX = 20;
  var CUISINE_LIST_MAX = 40;

  /* ── 살 것 품목 종류 (선택) ─────────────────────────────────
     · 살 것 항목에 kind 문자열로 담는다 (식품 · 화장품 · 기념품 …)
     · 고르지 않아도 괜찮다 — 비어 있으면 필드 자체를 두지 않는다
     · 목록은 state.shopKinds (문자열 배열) — 지유가 직접 더하고 지운다
     · 예전 데이터에 state.shopKinds 가 없으면 DEFAULT_SHOP_KINDS 로 시작한다 */
  var DEFAULT_SHOP_KINDS = ['식품', '화장품', '기념품', '의류·잡화', '약국·건강', '문구·리빙', '기타'];
  var SHOP_KIND_MAX = 20;
  var SHOP_KIND_LIST_MAX = 40;

  /* 지금 쓰는 음식 종류 목록 (state.cuisines 단일 원본) */
  function cuisines() {
    if (!Array.isArray(state.cuisines)) state.cuisines = DEFAULT_CUISINES.slice();
    return state.cuisines;
  }

  /* ── 체인점 (여러 지점) ────────────────────────────────────
     · place.isChain: true 로 브랜드 하나만 저장한다 — 없으면 필드 자체를 두지 않는다
     · place.chainNote: 선택 한 줄 메모 (예: 전국 · 강남/홍대/성수 등)
     · place.chainRegions: 체인점이 있는 동네 계층 배열들 (예: [['서울시','강남구'],
       ['서울시','마포구','연남동'], ['경기도','양주시','옥정동']]) — 없으면 필드를 두지 않는다
     · 체인점은 주소·좌표 없이도 저장할 수 있고, 동네를 고르지 않았으면 지역 트리에서
       ‘🏪 체인점 · 전국’ 갈래로 묶이고 도장깨기 숫자에는 넣지 않는다
     · 고른 동네가 있으면 그 동네들 갈래마다 뜨고, 그 동네 경계가 지도에도 함께 칠해진다 */
  var CHAIN_TOP_LABEL = '🏪 체인점 · 전국';
  var CHAIN_NOTE_MAX = 60;
  var CHAIN_REGION_MAX = 12;
  function cleanChainNote(v) { return txt(v, CHAIN_NOTE_MAX); }
  function isChainFlag(v) { return v === true || v === 1 || v === 'true'; }

  /* 동네 계층 배열 다듬기 — 시/도 표기는 기존 규칙(canonSido)에 맞춘다 */
  function normChainRegionPath(path) {
    var p = cleanRegion(path);
    if (!p.length) return [];
    var cs = canonSido(p[0]);
    if (cs) p[0] = cs;
    else {
      var inf = sidoOfDistrict(p[0]);                 // '마포구 연남동' → ['서울시', '마포구', '연남동']
      if (inf) p = [inf].concat(p.slice(0, 2));
    }
    return p;
  }
  /* 자유 입력 문자열 → 동네 계층 배열들 (쉼표·줄바꿈·> 로 여러 개 한 번에) */
  function parseChainRegionText(text) {
    var chunks = String(text == null ? '' : text).split(/[\n\r,，、;；]+/);
    var out = [];
    chunks.forEach(function (chunk) {
      var toks = chunk.replace(/[>›»/]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
      if (!toks.length) return;
      var p = normChainRegionPath(toks);
      if (p.length) out.push(p);
    });
    return out;
  }
  /* place.chainRegions 정리 — 중복 없이, 빈 값은 버림 */
  function cleanChainRegions(raw) {
    var arr = Array.isArray(raw) ? raw : (raw == null ? [] : [raw]);
    var out = [], seen = {};
    for (var i = 0; i < arr.length && out.length < CHAIN_REGION_MAX; i++) {
      var item = arr[i], paths = [];
      if (Array.isArray(item)) {
        if (item.length && Array.isArray(item[0])) paths = item.map(normChainRegionPath);
        else paths = [normChainRegionPath(item)];
      } else if (typeof item === 'string') {
        paths = parseChainRegionText(item);
      }
      for (var j = 0; j < paths.length && out.length < CHAIN_REGION_MAX; j++) {
        var p = paths[j];
        if (!p || !p.length) continue;
        var k = regionKey(p);
        if (seen[k]) continue;
        seen[k] = 1;
        out.push(p);
      }
    }
    return out;
  }
  /* 체인점의 선택 동네 목록 (체인점일 때만) */
  function chainRegionsOf(p) {
    if (!p || !p.isChain) return [];
    return cleanChainRegions(p.chainRegions);
  }
  /* 동네 계층이 국내인지 해외인지 — 시/도 이름이면 국내, 나라 이름이면 해외 */
  function regionPathTopKey(path) {
    if (!path || !path.length) return 'intl';
    var first = String(path[0] == null ? '' : path[0]).trim();
    if (!first) return 'intl';
    if (canonSido(first)) return 'kr';
    for (var cc in COUNTRY_KO) if (COUNTRY_KO[cc] === first) return 'intl';
    if (COUNTRY_NAME_KO[first.toLowerCase()]) return 'intl';
    if (/[가-힣]/.test(first)) return 'kr';
    return 'intl';
  }
  function regionPathTopLabel(path) {
    return TOP_LABEL[regionPathTopKey(path)];
  }
  /* 좌표가 있는가 — 위치 없는 체인점은 lat·lon 이 null 이다 */
  function hasCoords(p) {
    return !!(p && typeof p.lat === 'number' && typeof p.lon === 'number' &&
      isFinite(p.lat) && isFinite(p.lon));
  }
  function cleanCuisine(v) {
    var s = txt(v, CUISINE_MAX);
    if (!s) return '';
    var list = cuisines();
    for (var i = 0; i < list.length; i++) if (list[i] === s) return s;
    var k = normName(s);
    for (var j = 0; j < list.length; j++) if (normName(list[j]) === k) return list[j];
    return '';
  }
  /* 음식 종류 목록 정리 — 공백 정리 · 빈 값 버림 · 중복 버림 · 최대 CUISINE_LIST_MAX개 */
  function cleanCuisineList(raw) {
    var arr = Array.isArray(raw) ? raw : [];
    var out = [], seen = {};
    for (var i = 0; i < arr.length && out.length < CUISINE_LIST_MAX; i++) {
      var s = txt(arr[i], CUISINE_MAX);
      if (!s) continue;
      var k = normName(s);
      if (!k || seen[k]) continue;
      seen[k] = 1;
      out.push(s);
    }
    return out;
  }
  /* 이 음식 종류를 쓰는 맛집 장소 수 */
  function cuisineUsedCount(name) {
    var k = normName(name);
    if (!k) return 0;
    var n = 0;
    state.places.forEach(function (p) {
      if (p && p.cuisine && normName(p.cuisine) === k) n++;
    });
    return n;
  }
  /* 음식 종류 추가 — { ok, name } 또는 { ok:false, reason:'empty'|'dup'|'limit' } */
  function addCuisine(raw) {
    var name = txt(raw, CUISINE_MAX);
    if (!name) return { ok: false, reason: 'empty' };
    var list = cuisines();
    var k = normName(name);
    for (var i = 0; i < list.length; i++) {
      if (normName(list[i]) === k) return { ok: false, reason: 'dup', name: list[i] };
    }
    if (list.length >= CUISINE_LIST_MAX) return { ok: false, reason: 'limit' };
    list.push(name);
    return { ok: true, name: name };
  }
  /* 음식 종류 삭제 — 장소는 절대 지우지 않는다. 그 종류를 쓰던 장소의 cuisine 표시만 비운다.
     지금 걸려 있는 음식 종류 필터가 삭제된 종류면 전체('all')로 되돌린다. */
  function deleteCuisine(name) {
    var list = cuisines();
    var k = normName(name);
    if (!k) return { ok: false, removed: '', places: 0 };
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (normName(list[i]) === k) { idx = i; break; }
    if (idx < 0) return { ok: false, removed: '', places: 0 };
    var removed = list.splice(idx, 1)[0];
    var cleared = 0;
    state.places.forEach(function (p) {
      if (p && p.cuisine && normName(p.cuisine) === k) { delete p.cuisine; cleared++; }
    });
    if (filterCuisine !== 'all' && normName(filterCuisine) === k) filterCuisine = 'all';
    if (draft && draft.cuisine && normName(draft.cuisine) === k) draft.cuisine = '';
    return { ok: true, removed: removed, places: cleared };
  }
  /* 기본 음식 종류 중 빠진 것을 다시 넣는다 (직접 더한 종류는 그대로 둔다) */
  function restoreDefaultCuisines() {
    var list = cuisines();
    var have = {};
    list.forEach(function (c) { have[normName(c)] = 1; });
    var added = 0;
    DEFAULT_CUISINES.forEach(function (c) {
      if (have[normName(c)]) return;
      if (list.length >= CUISINE_LIST_MAX) return;
      list.push(c); have[normName(c)] = 1; added++;
    });
    return added;
  }
  function cleanMenuList(raw) {
    var arr = Array.isArray(raw) ? raw : (raw == null ? [] : [raw]);
    var out = [], seen = {};
    for (var i = 0; i < arr.length; i++) {
      var chunks = String(arr[i] == null ? '' : arr[i]).split(/[\n\r,，、;；]+/);
      for (var j = 0; j < chunks.length; j++) {
        var m = chunks[j].replace(/\s+/g, ' ').trim();
        if (!m) continue;
        if (m.length > MENU_ITEM_MAX) m = m.slice(0, MENU_ITEM_MAX).trim();
        var key = normName(m);
        if (!key || seen[key]) continue;
        seen[key] = 1;
        out.push(m);
        if (out.length >= MENU_MAX_ITEMS) return out;
      }
    }
    return out;
  }

  /* ── 먹을 메뉴 별표 (place.starredMenus) ────────────────────
     · place.menus(string[]) 는 예전 그대로 두고, 별표한 메뉴 이름만
       place.starredMenus:string[] 로 따로 담는다 (하위 호환 100%)
     · menus 안에 없는 이름은 버리고, 빈 목록이면 필드 자체를 두지 않는다 */
  function cleanStarredMenus(raw, menus) {
    var mlist = cleanMenuList(menus);
    if (!mlist.length) return [];
    var canon = {};
    mlist.forEach(function (m) { canon[normName(m)] = m; });
    var list = cleanMenuList(raw);
    var out = [], seen = {};
    list.forEach(function (m) {
      var k = normName(m);
      if (!canon[k] || seen[k]) return;
      seen[k] = 1;
      out.push(canon[k]);
    });
    return out;
  }
  function starredMenusOf(p) {
    return cleanStarredMenus(p && p.starredMenus, p && p.menus);
  }

  var CATS = {
    visited: { label: '다녀온 곳', short: '다녀온', sub: '실선 테두리로 표시' },
    wish:    { label: '가고 싶은 곳', short: '가고 싶은', sub: '점선 테두리로 표시' }
  };

  var LEVEL_LABEL = {
    neighbourhood: '동네', quarter: '동', suburb: '동·구역', hamlet: '마을',
    village: '마을', town: '읍·타운', city_district: '구역', borough: '구',
    municipality: '시', city: '도시', administrative: '행정구역',
    county: '군', state: '주·도', province: '주·도', region: '광역', legal: '법정동'
  };

  /* 경계 후보로 인정할 OSM 타입 (건물·도로·역 같은 건 제외) */
  var ACCEPT_TYPES = {};
  ['administrative', 'city', 'town', 'village', 'hamlet', 'suburb', 'quarter',
   'neighbourhood', 'borough', 'city_district', 'municipality', 'county',
   'state', 'province', 'region', 'district', 'island', 'legal'].forEach(function (t) {
    ACCEPT_TYPES[t] = true;
  });

  /* 주소에서 경계 이름 후보를 뽑는 순서 — 좁은 단위에서 넓은 단위로 */
  var NAME_KEYS = ['neighbourhood', 'quarter', 'suburb', 'hamlet', 'village',
    'town', 'city_district', 'borough', 'municipality', 'city',
    'administrative', 'county', 'state', 'province', 'region'];
  var COARSE_KEYS = { county: 1, state: 1, province: 1, region: 1 };

  /* 경계 표시 스타일 */
  var STYLE_VISITED = {
    color: '#B85B33', weight: 1.8, opacity: 0.9,
    fillColor: '#E08A5C', fillOpacity: 0.22, lineJoin: 'round'
  };
  var STYLE_WISH = {
    color: '#2F7A76', weight: 2, opacity: 0.85, dashArray: '6 5',
    fillColor: '#3D918B', fillOpacity: 0.10, lineJoin: 'round'
  };

  var WD = ['일', '월', '화', '수', '목', '금', '토'];

  /* ── 런타임 상태 ─────────────────────────────────────────── */
  var state = {
    version: 1,
    places: [],
    trips: [],
    shopping: [],                                     // 살 것 리스트
    shopKinds: DEFAULT_SHOP_KINDS.slice(),            // 살 것 품목 종류 목록 (직접 추가·삭제)
    cuisines: DEFAULT_CUISINES.slice(),               // 맛집 음식 종류 목록 (직접 추가·삭제)
    dismissed: [],                                    // 비서가 담아 준 곳 중에서 지유가 지운 id
    shopDismissed: [],                                // 비서가 넣어 준 살 것 중에서 지유가 지운 id
    settings: { showBoundaries: true, hintDismissed: false }
  };
  var bmeta = {};       // id -> { id, name, level, cc, country, area, ts, pts }
  var bindex = {};      // "37.562,126.925" -> boundaryId
  var geomCache = {};   // id -> geometry (메모리)

  var map = null;
  var markerLayer = null;
  var bndLayer = null;
  var bndLayers = {};
  var markerRefs = {};
  var chainMarkerRefs = {};  // 체인점 동네 대표 좌표에 찍는 이모지 핀 (경로키별)
  var selectedId = null;
  var filterCat = 'all';
  var filterType = 'all';
  var filterCuisine = 'all';         // 맛집 음식 종류 서브 필터 ('all' | 한식 | 일식 …)
  var filterPinned = false;          // 📌 꼭 갈 곳(고정)만 모아 보기 (다른 필터와 AND)
  var filterRevisit = false;         // ★ 맛있었던 집만 모아 보기 (다른 필터와 AND)
  var filterChain = false;           // 🏪 체인점만 모아 보기 (다른 필터와 AND)
  var filterScope = 'all';           // 'all' | 'kr' | 'intl' — 지도·목록에 보여 줄 범위 (전체·국내·해외)
  var sheetExpanded = false;
  var currentTab = 'map';

  var draft = null;
  var searchList = [];
  var searchSeq = 0;
  var autoName = '';               // 검색 결과로 자동으로 채운 이름 (사용자가 친 이름과 구분)
  var searchParsed = null;         // 마지막 검색어를 한국 주소로 읽은 결과 (아니면 null)
  var resolveSeq = 0;
  var bndLoading = false;
  var bndError = false;
  var pickMode = false;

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
    return (prefix || 'p') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  /* ── 참고 링크 (릴스 · 쇼츠 · X 게시물 등) ──────────────────
     · http:// · https:// 만 저장한다 (javascript: · data: 같은 스킴은 거부)
     · 스킴 없이 붙여 넣으면 https:// 를 앞에 붙인다
     반환: 정리된 주소 / ''(링크 없음) / null(쓸 수 없는 주소) */
  var LINK_MAX = 2000;
  var LINK_PLATFORMS = [
    { key: 'instagram', label: '인스타그램', icon: '📷', hosts: ['instagram.com', 'instagr.am', 'ig.me'] },
    { key: 'youtube',   label: '유튜브',     icon: '▶️', hosts: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'] },
    { key: 'x',         label: 'X(트위터)',  icon: '💬', hosts: ['x.com', 'twitter.com'] },
    { key: 'tiktok',    label: '틱톡',       icon: '🎵', hosts: ['tiktok.com'] },
    { key: 'facebook',  label: '페이스북',   icon: '📘', hosts: ['facebook.com', 'fb.watch'] },
    { key: 'threads',   label: '스레드',     icon: '🧵', hosts: ['threads.net'] },
    { key: 'naver',     label: '네이버',     icon: '🟢', hosts: ['naver.com', 'naver.me'] },
    { key: 'kakao',     label: '카카오',     icon: '🟡', hosts: ['kakao.com', 'kko.to'] },
    { key: 'googlemap', label: '구글 지도',  icon: '🗺️', hosts: ['maps.app.goo.gl', 'goo.gl', 'maps.google.com'] },
    { key: 'pinterest', label: '핀터레스트', icon: '🔗', hosts: ['pinterest.com', 'pin.it'] },
    { key: 'blog',      label: '블로그',     icon: '📝', hosts: ['tistory.com', 'brunch.co.kr', 'blog.me'] }
  ];

  function normalizeLink(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    s = s.split(/\s+/)[0];          // 공유할 때 설명 문구가 같이 붙는 경우 첫 주소만
    if (s.length > LINK_MAX) return null;
    if (!/^[a-z][a-z0-9+.\-]*:/i.test(s)) {
      s = (s.indexOf('//') === 0 ? 'https:' : 'https://') + s;
    }
    var u;
    try { u = new URL(s); } catch (e) { return null; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;      // 자격증명이 붙은 주소는 받지 않음
    if (!u.hostname || u.hostname.indexOf('.') < 0) return null;
    return u.href;
  }

  /* 저장된 값이 화면에 써도 되는 http(s) 주소인지 — 아니면 '' */
  function safeLink(v) {
    var n = normalizeLink(v);
    return n || '';
  }

  function linkInfo(url) {
    var host = '';
    try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch (e) { host = ''; }
    for (var i = 0; i < LINK_PLATFORMS.length; i++) {
      var p = LINK_PLATFORMS[i];
      for (var j = 0; j < p.hosts.length; j++) {
        var h = p.hosts[j];
        if (host === h || host.slice(-(h.length + 1)) === '.' + h) {
          return { key: p.key, label: p.label, icon: p.icon, host: host };
        }
      }
    }
    return { key: 'link', label: '참고 링크', icon: '🔗', host: host };
  }

  /* 주소에서 읽기 좋은 부분만 (host + path, www·쿼리 제외) */
  function linkHostPath(url) {
    try {
      var u = new URL(url);
      var h = u.hostname.toLowerCase().replace(/^www\./, '');
      var p = u.pathname === '/' ? '' : u.pathname;
      return h + p;
    } catch (e) { return String(url || ''); }
  }

  function linkOpenLabel(info) {
    return info.key === 'link' ? '참고 링크 열기' : info.label + '에서 보기';
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function isoOf(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function parseISO(s) {
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(s || ''));
    if (!m) return null;
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    return isNaN(d.getTime()) ? null : d;
  }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function todayISO() { return isoOf(new Date()); }
  function fmtDay(s) {
    var d = parseISO(s); if (!d) return '';
    return (d.getMonth() + 1) + '.' + d.getDate() + ' (' + WD[d.getDay()] + ')';
  }
  function fmtDateLong(s) {
    var d = parseISO(s); if (!d) return '';
    return d.getFullYear() + '.' + (d.getMonth() + 1) + '.' + d.getDate() + ' (' + WD[d.getDay()] + ')';
  }
  function fmtDateShort(s) {
    var d = parseISO(s); if (!d) return '';
    var a = parseISO(arguments[1] || '');
    var sameYear = a ? a.getFullYear() === d.getFullYear() : true;
    return (sameYear ? '' : d.getFullYear() + '.') + (d.getMonth() + 1) + '.' + d.getDate();
  }
  function flag(cc) {
    cc = String(cc || '').toLowerCase();
    if (!/^[a-z]{2}$/.test(cc)) return '🏳️';
    var A = 0x1F1E6;
    return String.fromCodePoint(A + cc.charCodeAt(0) - 97, A + cc.charCodeAt(1) - 97);
  }
  function stars(n) {
    n = Math.max(0, Math.min(5, n || 0));
    return '★'.repeat(n) + '☆'.repeat(5 - n);
  }
  /* 고정(꼭 갈 곳) 표시 — OS마다 빨간 3D 핀으로 뜨는 📌 이모지 대신 작은 흑백 압정 인라인 SVG */
  function pinIcoSvg() {
    return '<svg class="pin-ico" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true" focusable="false">' +
      '<path fill="currentColor" stroke="none" d="M16 9V4h2c.55 0 1-.45 1-1s-.45-1-1-1H6c-.55 0-1 .45-1 1s.45 1 1 1h2v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z"/>' +
      '</svg>';
  }
  function sleep(ms) {
    return new Promise(function (res) {
      if (!(ms > 0)) return res();
      if (typeof setTimeout === 'function') setTimeout(res, ms); else res();
    });
  }
  function tally(arr) {
    var m = new Map();
    arr.forEach(function (v) { m.set(v, (m.get(v) || 0) + 1); });
    return Array.from(m.entries()).sort(function (a, b) { return b[1] - a[1]; });
  }

  /* ============================================================
     1. 저장소
     ============================================================ */
  function lsGet(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch (e) { return fallback; }
  }
  function lsSet(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { return false; }
  }
  function lsDel(key) { try { localStorage.removeItem(key); } catch (e) {} }

  function loadState() {
    var s = lsGet(K_STATE, null);
    if (s && typeof s === 'object') {
      state.places = Array.isArray(s.places) ? s.places : [];
      state.trips = Array.isArray(s.trips) ? s.trips : [];
      state.shopping = Array.isArray(s.shopping) ? s.shopping : [];
      // 음식 종류 — 예전 데이터에는 없다. 있을 때만 받아오고 없으면 기본 목록 유지
      if (Array.isArray(s.cuisines)) state.cuisines = s.cuisines;
      // 살 것 품목 종류 — 예전 데이터에는 없다. 있을 때만 받아오고 없으면 기본 목록 유지
      if (Array.isArray(s.shopKinds)) state.shopKinds = s.shopKinds;
      state.dismissed = Array.isArray(s.dismissed) ? s.dismissed : [];
      state.shopDismissed = Array.isArray(s.shopDismissed) ? s.shopDismissed : [];
      state.bndTry = (s.bndTry && typeof s.bndTry === 'object') ? s.bndTry : {};
      state.settings = Object.assign({ showBoundaries: true, hintDismissed: false }, s.settings || {});
    }
    // 살 것 리스트는 전용 키(tm_shopping_v1)에도 같은 내용이 남는다 — 있는 쪽을 쓴다
    var shopDisk = lsGet(K_SHOP, null);
    if (Array.isArray(shopDisk) && shopDisk.length) state.shopping = shopDisk;
    bmeta = lsGet(K_BIDX, {}) || {};
    bindex = lsGet(K_BINDEX, {}) || {};
    normalizeState();
  }

  /* 예전/불러온 데이터 방어: 필드 보정 */
  function normalizeState() {
    // 음식 종류 목록은 장소보다 먼저 정리한다 (장소의 cuisine 이 목록 안에 있어야 하므로)
    if (!Array.isArray(state.cuisines)) state.cuisines = DEFAULT_CUISINES.slice();
    else state.cuisines = cleanCuisineList(state.cuisines);
    // 살 것 품목 종류 목록도 살 것 항목보다 먼저 정리한다 (항목의 kind 가 목록 안에 있어야 하므로)
    if (!Array.isArray(state.shopKinds)) state.shopKinds = DEFAULT_SHOP_KINDS.slice();
    else state.shopKinds = cleanShopKindList(state.shopKinds);
    state.places.forEach(function (p) {
      if (!p.id) p.id = uid('p');
      if (p.category !== 'visited' && p.category !== 'wish') p.category = 'visited';
      if (!TYPES[p.type]) p.type = 'other';
      if (isChainFlag(p.isChain)) p.isChain = true;
      else delete p.isChain;                                   // 체인점 아님은 필드를 두지 않음 (없으면 false)
      if (p.isChain) {
        if (p.chainNote != null) {
          var cn = cleanChainNote(p.chainNote);
          if (cn) p.chainNote = cn; else delete p.chainNote;
        } else delete p.chainNote;
        var crs = cleanChainRegions(p.chainRegions);
        if (crs.length) p.chainRegions = crs; else delete p.chainRegions;
      } else { delete p.chainNote; delete p.chainRegions; }
      // 시·도 없이 구·군 이름만 첫 자리에 저장된 region 은 불러올 때 바로잡는다 (마포구 → 서울시)
      var rg0 = cleanRegion(p.region);
      if (rg0.length && !canonSido(rg0[0])) {
        var inf0 = sidoOfDistrict(rg0[0]);
        if (inf0) p.region = [inf0].concat(rg0.slice(0, 2));
      }
      var latN = (p.lat === null || p.lat === undefined || p.lat === '') ? NaN : +p.lat;
      var lonN = (p.lon === null || p.lon === undefined || p.lon === '') ? NaN : +p.lon;
      if (!isFinite(latN) || !isFinite(lonN)) {
        if (p.isChain) { p.lat = null; p.lon = null; }          // 체인점은 위치가 없어도 된다
        else { p.lat = HOME[0]; p.lon = HOME[1]; }
      } else { p.lat = latN; p.lon = lonN; }
      if (p.link != null) {
        var lk = safeLink(p.link);
        if (lk) p.link = lk; else delete p.link;   // 빈 값·쓸 수 없는 주소는 버림
      }
      if (p.menus != null) {
        var pm = cleanMenuList(p.menus);
        if (pm.length) p.menus = pm; else delete p.menus;   // 빈 목록은 필드를 두지 않음
      }
      if (p.menus) {
        var psm = cleanStarredMenus(p.starredMenus, p.menus);
        if (psm.length) p.starredMenus = psm; else delete p.starredMenus;   // 별표한 메뉴도 menus 안의 이름만
      } else {
        delete p.starredMenus;
      }
      /* v1.1.25 역할 정리 — 📌 pinned = 꼭 갈 곳(고정) · ★ revisit = 맛있었던 집(다녀온 곳)
         · 예전 ★ 꼭 갈 곳(starred)은 데이터 손실 없이 옮긴다
           - 가고 싶은 곳: pinned(📌 꼭 갈 곳) 로
           - 다녀온 곳: revisit(★ 맛있었던 집) 로 */
      var oldStar = p.starred === true || p.starred === 1 || p.starred === 'true';
      if (oldStar) {
        if (p.category === 'visited') p.revisit = true;
        else p.pinned = true;
      }
      delete p.starred;                                        // 장소 별표(starred)는 더 이상 쓰지 않음
      if (p.pinned === true || p.pinned === 1 || p.pinned === 'true') p.pinned = true;
      else delete p.pinned;                                    // 고정 없음은 필드를 두지 않음 (없으면 false)
      if (p.revisit === true || p.revisit === 1 || p.revisit === 'true') p.revisit = true;
      else delete p.revisit;                                   // 맛있었던 집 표시 없음은 필드를 두지 않음 (없으면 false)
      if (p.revisit && p.category !== 'visited') { p.pinned = true; delete p.revisit; }   // 맛있었던 집은 다녀온 곳만
      if (p.cuisine != null) {
        var cu = cleanCuisine(p.cuisine);
        if (cu) p.cuisine = cu; else delete p.cuisine;
      }
    });
    state.trips.forEach(function (t) {
      if (!t.id) t.id = uid('t');
      if (!t.days || typeof t.days !== 'object') t.days = {};
    });
    /* 살 것 — 예전 백업·클라우드 기록에는 없을 수 있다 */
    if (!Array.isArray(state.shopping)) state.shopping = [];
    var seenShop = {};
    state.shopping = state.shopping.map(function (raw) {
      var it = normalizeShopItem(raw);
      if (!it) return null;
      if (seenShop[it.id]) it.id = uid('s');       // 같은 id 가 두 번 나오면 하나를 새 id 로
      seenShop[it.id] = 1;
      return it;
    }).filter(Boolean);
    if (!Array.isArray(state.shopDismissed)) state.shopDismissed = [];
    if (!Array.isArray(state.dismissed)) state.dismissed = [];
    if (!state.bndTry || typeof state.bndTry !== 'object') state.bndTry = {};
    if (filterShopKind !== 'all' && shopKinds().indexOf(filterShopKind) < 0) filterShopKind = 'all';
  }

  function saveState() {
    var ok = lsSet(K_STATE, state);
    if (ok) lsSet(K_SHOP, Array.isArray(state.shopping) ? state.shopping : []);   // 살 것 전용 키 — tm_state_v1 과 같은 내용
    if (!ok) toast('저장 공간이 부족해요. 백업 후 오래된 경계를 정리해 주세요.', 3200);
    if (ok) {
      // 클라우드에서 받아 온 것을 쓰는 중이면 이 기기 변경으로 치지 않는다
      if (!cloudApplying) lsSet(K_MTS, Date.now());
      try { scheduleCloudSync(); } catch (e) {}
    }
    return ok;
  }

  /* ============================================================
     2. 기하 계산 (경계 판정·면적·단순화)
     ============================================================ */
  function ringContains(ring, lon, lat) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if (((yi > lat) !== (yj > lat)) &&
          (lon < (xj - xi) * (lat - yi) / ((yj - yi) || 1e-12) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function geomContains(geom, lon, lat) {
    if (!geom) return false;
    var polys = geom.type === 'Polygon' ? [geom.coordinates]
      : geom.type === 'MultiPolygon' ? geom.coordinates : [];
    for (var i = 0; i < polys.length; i++) {
      var poly = polys[i];
      if (!poly || !poly.length) continue;
      if (!ringContains(poly[0], lon, lat)) continue;
      var hole = false;
      for (var h = 1; h < poly.length; h++) {
        if (ringContains(poly[h], lon, lat)) { hole = true; break; }
      }
      if (!hole) return true;
    }
    return false;
  }

  function ringAreaKm2(ring) {
    var R = 6371.0088, s = 0;
    for (var i = 0; i < ring.length - 1; i++) {
      var x1 = ring[i][0] * Math.PI / 180, y1 = ring[i][1] * Math.PI / 180;
      var x2 = ring[i + 1][0] * Math.PI / 180, y2 = ring[i + 1][1] * Math.PI / 180;
      s += (x2 - x1) * (2 + Math.sin(y1) + Math.sin(y2));
    }
    return Math.abs(s) * R * R / 2;
  }

  function geomAreaKm2(geom) {
    if (!geom) return 0;
    if (geom.type === 'Polygon') {
      var a = ringAreaKm2(geom.coordinates[0] || []);
      for (var h = 1; h < geom.coordinates.length; h++) a -= ringAreaKm2(geom.coordinates[h]);
      return Math.max(0, a);
    }
    if (geom.type === 'MultiPolygon') {
      var total = 0;
      geom.coordinates.forEach(function (poly) {
        total += geomAreaKm2({ type: 'Polygon', coordinates: poly });
      });
      return total;
    }
    return 0;
  }

  function geomStats(geom) {
    var pts = 0, rings = 0;
    function walk(poly) {
      poly.forEach(function (r) { pts += r.length; rings += 1; });
    }
    if (!geom) return { pts: 0, rings: 0 };
    if (geom.type === 'Polygon') walk(geom.coordinates);
    else if (geom.type === 'MultiPolygon') geom.coordinates.forEach(walk);
    return { pts: pts, rings: rings };
  }

  /* Douglas–Peucker (경위도 평면 근사). 닫힌 링은 가장 먼 점에서 두 구간으로 나눈다. */
  function dpRing(pts, tol) {
    var n = pts.length;
    if (n < 4) return pts.slice();
    var keep = new Uint8Array(n);
    keep[0] = 1; keep[n - 1] = 1;
    var stack = [];
    var closed = (pts[0][0] === pts[n - 1][0] && pts[0][1] === pts[n - 1][1]);
    if (closed) {
      var far = 1, fd = -1;
      for (var m = 1; m < n - 1; m++) {
        var ddx = pts[m][0] - pts[0][0], ddy = pts[m][1] - pts[0][1];
        var dd = ddx * ddx + ddy * ddy;
        if (dd > fd) { fd = dd; far = m; }
      }
      keep[far] = 1;
      stack.push([0, far]);
      stack.push([far, n - 1]);
    } else {
      stack.push([0, n - 1]);
    }
    while (stack.length) {
      var seg = stack.pop(), a = seg[0], b = seg[1];
      if (b - a < 2) continue;
      var ax = pts[a][0], ay = pts[a][1], bx = pts[b][0], by = pts[b][1];
      var dx = bx - ax, dy = by - ay;
      var len = Math.sqrt(dx * dx + dy * dy) || 1e-12;
      var maxD = -1, idx = -1;
      for (var i = a + 1; i < b; i++) {
        var px = pts[i][0], py = pts[i][1];
        var d = Math.abs(dy * (px - ax) - dx * (py - ay)) / len;
        if (d > maxD) { maxD = d; idx = i; }
      }
      if (maxD > tol && idx > 0) {
        keep[idx] = 1;
        stack.push([a, idx]);
        stack.push([idx, b]);
      }
    }
    var out = [];
    for (var k = 0; k < n; k++) if (keep[k]) out.push(pts[k]);
    return out.length >= 4 ? out : pts.slice();
  }

  function closeRing(r) {
    if (!r.length) return r;
    var f = r[0], l = r[r.length - 1];
    if (f[0] !== l[0] || f[1] !== l[1]) r.push([f[0], f[1]]);
    return r;
  }

  function simplifyGeom(geom, tol) {
    if (!geom) return geom;
    function work(ring) {
      var r = dpRing(ring, tol);
      return closeRing(r);
    }
    if (geom.type === 'Polygon') {
      return { type: 'Polygon', coordinates: geom.coordinates.map(work) };
    }
    if (geom.type === 'MultiPolygon') {
      return { type: 'MultiPolygon', coordinates: geom.coordinates.map(function (poly) { return poly.map(work); }) };
    }
    return geom;
  }

  function pruneParts(geom) {
    if (!geom || geom.type !== 'MultiPolygon' || geom.coordinates.length <= 24) return geom;
    var parts = geom.coordinates.map(function (p) {
      return { p: p, a: ringAreaKm2(p[0] || []) };
    }).sort(function (x, y) { return y.a - x.a; }).slice(0, 24);
    return { type: 'MultiPolygon', coordinates: parts.map(function (x) { return x.p; }) };
  }

  function roundGeom(geom, dp) {
    var f = function (v) { var m = Math.pow(10, dp); return Math.round(v * m) / m; };
    function ring(r) { return r.map(function (pt) { return [f(pt[0]), f(pt[1])]; }); }
    if (geom.type === 'Polygon') return { type: 'Polygon', coordinates: geom.coordinates.map(ring) };
    if (geom.type === 'MultiPolygon') {
      return { type: 'MultiPolygon', coordinates: geom.coordinates.map(function (p) { return p.map(ring); }) };
    }
    return geom;
  }

  function decimateRing(ring, step) {
    if (step <= 1 || ring.length <= 8) return ring;
    var out = [];
    for (var i = 0; i < ring.length - 1; i += step) out.push(ring[i]);
    out.push(ring[ring.length - 1]);
    return out.length >= 4 ? out : ring;
  }

  function decimateGeom(geom, step) {
    var ring = function (r) { return closeRing(decimateRing(r, step)); };
    if (geom.type === 'Polygon') return { type: 'Polygon', coordinates: geom.coordinates.map(ring) };
    if (geom.type === 'MultiPolygon') {
      return { type: 'MultiPolygon', coordinates: geom.coordinates.map(function (p) { return p.map(ring); }) };
    }
    return geom;
  }

  function shrinkGeom(geom, maxPts) {
    maxPts = maxPts || MAX_BND_PTS;
    var tidy = pruneParts(geom);
    var tol = 0.00002;
    var out = simplifyGeom(tidy, tol);
    var guard = 0;
    while (geomStats(out).pts > maxPts && guard < 14) {
      tol *= 1.9;
      out = simplifyGeom(tidy, tol);
      guard++;
    }
    if (geomStats(out).pts > maxPts) {
      out = decimateGeom(out, Math.ceil(geomStats(out).pts / maxPts));
    }
    return roundGeom(out, 5);
  }

  /* ============================================================
     3. Nominatim (지오코딩)
     ============================================================ */
  var httpFetch = (typeof fetch === 'function') ? fetch.bind(null) : null;
  var nomChain = Promise.resolve();
  var nomLast = 0;

  function queryString(params) {
    return Object.keys(params).filter(function (k) {
      return params[k] !== undefined && params[k] !== null && params[k] !== '';
    }).map(function (k) {
      return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]);
    }).join('&');
  }

  function nomRequest(path, params) {
    var p = Object.assign({ format: 'jsonv2', 'accept-language': 'ko,en' }, params || {});
    var url = NOM + path + '?' + queryString(p);

    function run() {
      var wait = NOM_DELAY - (Date.now() - nomLast);
      return sleep(wait).then(function () {
        nomLast = Date.now();
        var attempt = 0;
        function once() {
          attempt++;
          return httpFetch(url, { headers: { Accept: 'application/json' } }).then(function (res) {
            if (res.ok) return res.json();
            var err = new Error('http_' + res.status);
            if ((res.status === 429 || res.status === 503) && attempt < 2) {
              return sleep(1400).then(once);
            }
            throw err;
          }, function (e) {
            if (attempt < 2) return sleep(700).then(once);
            throw e;
          });
        }
        return once();
      });
    }

    var p2 = nomChain.then(run, run);
    nomChain = p2.then(function () {}, function () {});
    return p2;
  }

  function pickCity(a) {
    if (!a) return '';
    return a.city || a.town || a.village || a.municipality || a.county || '';
  }

  function normalizeResult(r) {
    var a = r.address || {};
    var geom = (r.geojson && (r.geojson.type === 'Polygon' || r.geojson.type === 'MultiPolygon'))
      ? r.geojson : null;
    return {
      osm: (r.osm_type || '') + (r.osm_id || ''),
      name: r.name || String(r.display_name || '').split(',')[0] || '',
      display: r.display_name || '',
      lat: +r.lat, lon: +r.lon,
      type: r.type || '',
      addresstype: r.addresstype || '',
      addr: a,
      geom: geom,
      country: a.country || '',
      cc: String(a.country_code || '').toLowerCase(),
      city: pickCity(a),
      area: geom ? geomAreaKm2(geom) : 0
    };
  }

  function nomSearch(q, extra) {
    var params = Object.assign({ q: q, addressdetails: 1, polygon_geojson: 1, limit: 8 }, extra || {});
    return nomRequest('/search', params).then(function (arr) {
      return (arr || []).map(normalizeResult);
    });
  }

  /* ============================================================
     3-b. 한국 주소 정제 · 다단계 검색
     네이버 지도·카카오맵에서 주소를 통째로 복사해 붙여 넣으면
     괄호(...)·층/호(B1, 1층, 102호)·우편번호·건물명이 섞여 들어와
     지오코더가 알아보지 못한다. 주소 핵심만 뽑아서
       ① 정제한 주소 → ② 구+도로명+번지 → ③ 도로명+번지
     순으로 Nominatim에 물어보고, 그래도 건물번호까지 못 잡으면
     한국 주소에 강한 Photon(OSM 기반, 키 없이 씀)으로 한 번 더 찾는다.
     ============================================================ */

  var PHOTON = 'https://photon.komoot.io';
  var RE_ROAD = /[가-힣]+(?:[0-9]+[가-힣]+)*[0-9]*(?:대로|로|길)$/;
  var RE_DONG = /[가-힣]+(?:동|읍|면|리)$/;
  var RE_NUM  = /^(?:산)?[0-9]+(?:-[0-9]+)?$/;

  var KR_SIDO = {};
  ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원',
   '충북', '충남', '전북', '전남', '경북', '경남', '제주'].forEach(function (s) {
    KR_SIDO[s] = 1;
  });
  function isSido(t) {
    if (!t) return false;
    if (KR_SIDO[t]) return true;
    for (var k in KR_SIDO) {
      if (t.indexOf(k) === 0) return true;      // 서울특별시 · 경기도 · 충청북도 …
    }
    return false;
  }

  /* 괄호 · 층/호 · 우편번호 · 상가동 표기를 걷어낸다 (번지의 ‘165-7’은 건드리지 않음) */
  function stripUnitNoise(input) {
    var s = String(input == null ? '' : input);
    s = s.replace(/[\u3000\u00a0]/g, ' ');
    s = s.replace(/[（]/g, '(').replace(/[）]/g, ')');
    s = s.replace(/[·ㆍ]/g, ' ');
    s = s.replace(/\([^)]*\)?/g, ' ');                         // 괄호 주석 (연남동) (우)03981
    s = s.replace(/(?:우편번호|우)\s*\)?\s*[0-9]{5}/g, ' ');
    s = s.replace(/\b[0-9]{5}\b/g, ' ');                        // 우편번호 다섯 자리
    s = s.replace(/(?:지하|지상)\s*[0-9]+\s*층?/g, ' ');
    s = s.replace(/[0-9]+\s*동\s*[0-9]+\s*호/g, ' ');
    s = s.replace(/[0-9]+\s*층/g, ' ');
    s = s.replace(/[0-9]+\s*호/g, ' ');
    s = s.replace(/\b[Bb]\s*[0-9]+\s*(?:층|[Ff])?/g, ' ');
    s = s.replace(/\b[0-9]+\s*[Ff]\b/g, ' ');
    s = s.replace(/#\s*[0-9]+/g, ' ');
    s = s.replace(/[0-9]+\s*동(?:\s|$)/g, ' ');               // ‘101동’ 같은 상가동 표기
    return s.replace(/\s+/g, ' ').trim();
  }

  /* 붙여 넣은 글에서 한국 주소 핵심을 뽑는다.
     반환: { raw, clean, kind:'road'|'jibun', name, num, si, gu, dong, core, street, variants }
     주소 꼴이 아니면(상호명 검색 등) null */
  function parseKoreanAddress(raw) {
    var original = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
    if (!original) return null;

    var hints = [];
    (original.match(/\([^)]*\)/g) || []).forEach(function (g) {
      g.replace(/[()]/g, ' ').split(/\s+/).forEach(function (t) {
        if (t && t.length <= 20) hints.push(t);
      });
    });

    var clean = stripUnitNoise(original);
    var tokens = clean.split(' ').filter(Boolean);
    if (tokens.length < 2) return null;

    var idx = -1, kind = '', name = '', num = '';
    for (var i = 0; i < tokens.length; i++) {
      var t = tokens[i];
      var nx = tokens[i + 1] || '';
      // ‘성미산로165-7’처럼 붙여 쓴 경우
      var glued = /^([가-힣]+(?:[0-9]+[가-힣]+)*[0-9]*(?:대로|로|길))([0-9]+(?:-[0-9]+)?)$/.exec(t);
      if (glued) { idx = i; kind = 'road'; name = glued[1]; num = glued[2]; break; }
      if (!RE_NUM.test(nx)) continue;
      if (RE_ROAD.test(t)) { idx = i; kind = 'road'; name = t; num = nx; break; }
      if (RE_DONG.test(t)) { idx = i; kind = 'jibun'; name = t; num = nx; break; }
    }
    if (idx < 0) return null;

    var prefix = tokens.slice(0, idx);
    var si = '', gu = '';
    prefix.forEach(function (t) {
      if (!si && isSido(t)) { si = t; return; }
      if (t.length >= 2 && /(?:구|군|시)$/.test(t) && !isSido(t)) gu = t;   // 가장 좁은(마지막) 구·시·군
    });

    var dong = '';
    if (kind === 'jibun') dong = name;
    else {
      hints.concat(prefix).forEach(function (t) {
        if (!dong && t !== name && RE_DONG.test(t)) dong = t;
      });
    }

    var core = prefix.concat([name, num]).join(' ');
    var variants = [];
    function add(v) {
      var s = String(v || '').replace(/\s+/g, ' ').trim();
      if (s.length < 2) return;
      if (variants.indexOf(s) < 0) variants.push(s);
    }
    add(core);                                        // ① 시/도 + 구 + 도로명 + 번지
    add([gu, name, num].join(' '));                   // ② 구 + 도로명 + 번지
    add([name, num].join(' '));                       // ③ 도로명 + 번지
    if (dong && kind !== 'jibun') add([dong, name, num].join(' '));   // ④ 동 + 도로명 + 번지

    return {
      raw: original, clean: clean, kind: kind, name: name, num: num,
      si: si, gu: gu, dong: dong, core: core,
      street: [num, name].join(' '), variants: variants
    };
  }

  function numKey(v) { return String(v == null ? '' : v).replace(/[^0-9-]/g, ''); }
  function escRe(s) { return String(s == null ? '' : s).replace(/[.\\+*?^$()\[\]{}|]/g, '\\$&'); }

  /* 주소로 찾은 결과 줄: 첫 줄은 주소, 둘째 줄은 상호명·동네 */
  function addressLine(r, p) {
    var a = (r && r.addr) || {};
    var road = a.road || (p && p.name) || '';
    var num = a.house_number || '';
    if (road && num) return road + ' ' + num;
    if (road) return road;
    var first = String((r && r.display) || '').split(',')[0].trim();
    return first || String((r && r.name) || '');
  }

  function addressSub(r, p, main) {
    var a = (r && r.addr) || {};
    var bits = [];
    var ty = String((r && r.addresstype) || (r && r.type) || '').toLowerCase();
    if (r && r.name && r.name !== main && !ADDRESSY_TYPES[ty] && !/^[0-9-]+$/.test(r.name)) bits.push(r.name);
    var dong = a.suburb || a.quarter || a.neighbourhood || a.city_district || (p && p.dong) || '';
    var area = [dong, a.city || a.town || a.village, a.country].filter(Boolean).join(', ');
    if (area) bits.push(area);
    return bits.join(' · ') || (r && r.display) || '';
  }

  /* 결과가 이 주소에 얼마나 맞는지 — 3 건물번호 일치 · 2 같은 번지대 · 1 도로/동만 일치 */
  function houseScore(r, p) {
    if (!r || !p) return 0;
    var a = r.addr || {};
    var d = String(r.display || '');
    var want = numKey(p.num);
    var got = numKey(a.house_number);
    if (want && got && got === want) return 3;
    if (want && new RegExp('(?:^|[\\s,])' + want + '(?:[\\s,]|$)').test(d)) return 3;
    if (want && got && got.split('-')[0] === want.split('-')[0]) return 2;
    if (p.name && (a.road === p.name ||
      new RegExp('(?:^|[\\s,])' + escRe(p.name) + '(?:[\\s,]|$)').test(d))) return 1;
    if (p.dong && (a.suburb === p.dong || a.neighbourhood === p.dong ||
      new RegExp('(?:^|[\\s,])' + escRe(p.dong) + '(?:[\\s,]|$)').test(d))) return 1;
    return 0;
  }

  function rankResults(list, p) {
    var out = (list || []).map(function (r, i) {
      r.score = houseScore(r, p);
      r.approx = !!p && r.score < 3;
      // 같은 점수면 주소에 적힌 동네와 같은 구간을 위로
      r.dongHit = !!(p && p.kind === 'road' && p.dong && resultDong(r) === p.dong);
      r.idx = i;
      return r;
    });
    out.sort(function (a, b) {
      return (b.score - a.score) || (b.dongHit - a.dongHit) || (a.idx - b.idx);
    });
    return out;
  }

  /* 붙여 넣은 주소의 도로·동과 무관한 결과는 버린다.
     (전부 무관하면 빈 목록 — 엉뚱한 동네·다른 나라 결과를 보여 주지 않는다) */
  function filterByAddress(list, p) {
    if (!p) return list || [];
    return (list || []).filter(function (r) { return houseScore(r, p) >= 1; });
  }

  /* ── 도로명만 있는 결과(건물번호·상호명 없음) 중복 걷어내기 ───────────
     OSM에는 도로가 구간(way)별로 쪼개져 있어서, 건물번호를 못 찾으면
     똑같은 ‘강릉대로’가 8줄씩 뜬다. 그래서
       · 같은 (도로 + 시·군 + 동) 은 한 줄만
       · 건물번호를 넣어 찾았는데 그 번지가 없으면 도로 대표 위치 한 줄만
       · 도로명만 찾았으면 서로 다른 동네 2곳까지만 (동네 이름으로 구분)
     */
  var ROAD_TYPES = {};
  ['road', 'street', 'highway', 'residential', 'tertiary', 'secondary', 'primary',
   'trunk', 'motorway', 'service', 'unclassified', 'living_street', 'pedestrian',
   'footway', 'path', 'track', 'cycleway', 'busway', 'bus_stop', 'platform'
  ].forEach(function (t) { ROAD_TYPES[t] = 1; });

  function resultDong(r) {
    var a = (r && r.addr) || {};
    return a.suburb || a.quarter || a.neighbourhood || a.city_district || '';
  }

  /* 건물번호도 없고 상호명도 없이 도로 이름만 있는 결과인가 */
  function isRoadOnlyResult(r) {
    if (!r) return false;
    var a = r.addr || {};
    if (a.house_number) return false;
    if (resultNameFor(r)) return false;                 // 가게·건물 이름이 있으면 그대로 둔다
    var ty = String(r.addresstype || r.type || '').toLowerCase();
    if (ROAD_TYPES[ty]) return true;
    return !!(a.road && (!r.name || r.name === a.road));
  }

  /* 같은 도로의 구간 여러 개 → 중복은 걷어내고, 남길 한두 개는
     도로의 가운데(중앙값 위치)에 가까운 구간을 고른다.
     Nominatim이 주는 순서는 도로 끝단이 먼저 오는 때가 많아 2km 넘게 벗어나기 때문. */
  function collapseRoadResults(list, p) {
    var wantNum = !!(p && p.num);
    var groups = {};
    var order = [];
    (list || []).forEach(function (r) {
      if (!r || !isRoadOnlyResult(r)) return;
      var a = r.addr || {};
      var road = a.road || r.name || '';
      var key = road + '|' + (a.city || r.city || '') + '|' + (a.country_code || r.cc || '');
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(r);
    });

    function median(vals) {
      var v = vals.slice().sort(function (x, y) { return x - y; });
      if (!v.length) return 0;
      var m = Math.floor(v.length / 2);
      return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
    }

    var picked = {};
    order.forEach(function (key) {
      var rows = groups[key];
      var mlat = median(rows.map(function (r) { return +r.lat; }));
      var mlon = median(rows.map(function (r) { return +r.lon; }));
      var near = rows.slice().sort(function (a, b) {
        var da = Math.pow(+a.lat - mlat, 2) + Math.pow(+a.lon - mlon, 2);
        var db = Math.pow(+b.lat - mlat, 2) + Math.pow(+b.lon - mlon, 2);
        return da - db;
      });
      var keep = [], dongs = {};
      var cap = wantNum ? 1 : 2;
      near.forEach(function (r) {
        if (keep.length >= cap) return;
        var dong = resultDong(r);
        if (dongs[dong]) return;                           // 같은 동네 중복 구간
        dongs[dong] = 1;
        r.roadOnly = true;
        if (wantNum) r.wantNum = p.num;
        keep.push(r);
      });
      picked[key] = keep;
    });

    var out = [], used = {};
    (list || []).forEach(function (r) {
      if (!r) return;
      if (!isRoadOnlyResult(r)) { out.push(r); return; }
      var a = r.addr || {};
      var road = a.road || r.name || '';
      var key = road + '|' + (a.city || r.city || '') + '|' + (a.country_code || r.cc || '');
      if (used[key]) return;
      used[key] = 1;
      picked[key].forEach(function (k) { out.push(k); });
    });
    return out;
  }

  /* 화면에 똑같이 보이는 줄은 하나만 — 이름과 주소 표시가 같고 가까운 곳(시/시·군처럼
     같은 지명이 행정 단위만 다르게 두 번 오는 경우)은 첫 번째만 남긴다. */
  function dedupeRows(list) {
    var out = [];
    (list || []).forEach(function (r) {
      if (!r) return;
      var label = (r.name || '') + '|' + (r.display || '');
      var dup = false;
      for (var i = 0; i < out.length; i++) {
        var o = out[i];
        if ((o.name || '') + '|' + (o.display || '') !== label) continue;
        if (Math.abs(+o.lat - +r.lat) < 0.1 && Math.abs(+o.lon - +r.lon) < 0.1) { dup = true; break; }
      }
      if (dup) return;
      out.push(r);
    });
    return out;
  }

  function finalizeRows(list, p) {
    return dedupeRows(collapseRoadResults(list || [], p));
  }

  /* ── 상호명 비슷한 정도 (Photon 이름 검색용) ────────────────── */
  var RE_HANGUL = /[가-힣]/;
  function normName(s) {
    return String(s == null ? '' : s).toLowerCase()
      .replace(/[\s()\[\]{}'"`·ㆍ.,\-_&+\/]/g, '');
  }
  function nameMatchScore(q, name, cityText) {
    var Q = normName(q), N = normName(name);
    if (!Q || !N) return 0;
    if (N === Q) return 4;
    if (N.indexOf(Q) >= 0 || Q.indexOf(N) >= 0) return 3;
    var hit = 0;
    String(q).split(/\s+/).forEach(function (t) {
      t = normName(t);
      if (t.length < 2) return;
      if (cityText && cityText.indexOf(t) >= 0) return;   // 지명은 이름 비교에서 뺀다
      if (N.indexOf(t) >= 0) hit++;
    });
    if (hit) return 2;
    return 0;
  }

  /* 지번 주소는 OSM에 거의 없어서, 같은 번지대가 아니면 동네 경계 결과만 남긴다
     (동네 안 아무 가게나 보여 주면 엉뚱한 핀이 된다) */
  function jibunArea(list, p) {
    var near = (list || []).filter(function (r) { return (r.score || 0) >= 2; });
    if (near.length) return near;
    var area = (list || []).filter(function (r) {
      var a = r.addr || {};
      var lv = String(r.addresstype || r.type || '');
      var same = (p.dong && (a.suburb === p.dong || a.quarter === p.dong ||
        a.neighbourhood === p.dong || r.name === p.dong));
      return same && /suburb|quarter|neighbourhood|village|borough|town/.test(lv);
    });
    var out = [], seen = {};
    area.forEach(function (r) {
      var k = (r.name || '') + '|' + (+r.lat).toFixed(2) + ',' + (+r.lon).toFixed(2);
      if (seen[k]) return;
      seen[k] = 1;
      out.push(r);
    });
    return out;
  }

  /* ── Photon 폴백 (OSM 기반 · 키 없음) ─────────────────────── */
  function photonResult(f) {
    var p = (f && f.properties) || {};
    var c = (f && f.geometry && f.geometry.coordinates) || [];
    var lon = +c[0], lat = +c[1];
    if (!isFinite(lat) || !isFinite(lon)) return null;
    var road = p.street || '';
    var num = p.housenumber || '';
    if (!road && p.name && (p.type === 'street' || p.osm_key === 'highway')) road = p.name;
    var dong = p.district || p.locality || '';
    var state = p.state || '';
    var addr = {};
    if (road) addr.road = road;
    if (num) addr.house_number = num;
    if (dong) addr.suburb = dong;
    if (p.city) addr.city = p.city;
    if (state) addr.state = state;
    if (p.postcode) addr.postcode = p.postcode;
    addr.country = p.country || '';
    addr.country_code = String(p.countrycode || '').toLowerCase();
    var name = String(p.name || '').trim() ||
      [road, num].filter(Boolean).join(' ') || dong || p.city || '';
    var display = [[road, num].filter(Boolean).join(' '), dong, p.city, state, p.country]
      .filter(Boolean).join(', ');
    return {
      osm: 'p' + (p.osm_type || '') + (p.osm_id || ''),
      name: name,
      display: display || name,
      lat: lat, lon: lon,
      type: p.osm_value || p.type || '',
      addresstype: p.type || p.osm_value || '',
      addr: addr, geom: null,
      country: p.country || '',
      cc: String(p.countrycode || '').toLowerCase(),
      city: p.city || dong || '',
      area: 0,
      src: 'photon'
    };
  }

  function photonSearch(q) {
    var url = PHOTON + '/api/?' + queryString({ q: q, limit: 6, lang: 'default' });
    function run() {
      var wait = NOM_DELAY - (Date.now() - nomLast);
      return sleep(wait > 0 ? wait : 0).then(function () {
        nomLast = Date.now();
        var attempt = 0;
        function once() {
          attempt++;
          return httpFetch(url, { headers: { Accept: 'application/json' } }).then(function (res) {
            if (res.ok) return res.json();
            if ((res.status === 429 || res.status === 503) && attempt < 2) return sleep(1400).then(once);
            throw new Error('http_' + res.status);
          }, function (e) {
            if (attempt < 2) return sleep(700).then(once);
            throw e;
          });
        }
        return once();
      });
    }
    var p2 = nomChain.then(run, run);
    nomChain = p2.then(function () {}, function () {});
    return p2.then(function (data) {
      return ((data && data.features) || []).map(photonResult).filter(Boolean);
    });
  }

  function mergeResults(first, second) {
    var out = [], seen = {};
    (first || []).concat(second || []).forEach(function (r) {
      if (!r) return;
      var k = (r.osm || '') + '|' + (r.name || '');
      if (seen[k]) return;
      seen[k] = 1;
      out.push(r);
    });
    return out;
  }

  /* 상호명 검색: Nominatim이 못 찾으면 Photon(OSM 색인)에 이름으로 물어보되,
     이름이 정말 비슷한 것만 남긴다 (‘교동반점’ 찾을 때 엉뚱한 치킨집이
    다섯 개 뜨는 것을 막음) */
  function photonNameSearch(q) {
    var hangul = RE_HANGUL.test(q);
    return photonSearch(q).then(function (list) {
      var scored = [];
      (list || []).forEach(function (r) {
        if (hangul && r.cc && r.cc !== 'kr') return;         // 한글 검색 → 한국 결과만
        var cityText = normName(((r.addr && r.addr.city) || '') + ((r.addr && r.addr.suburb) || ''));
        var s = nameMatchScore(q, r.name, cityText);
        if (!s) return;
        var geoHit = 0;
        String(q).split(/\s+/).forEach(function (t) {
          t = normName(t);
          if (t.length >= 2 && cityText && cityText.indexOf(t) >= 0) geoHit = 1;
        });
        r.nameScore = s + geoHit;
        r.score = 3;                                         // 이름으로 찾은 곳 → 이름 칸을 써도 됨
        r.approx = false;
        scored.push(r);
      });
      scored.sort(function (a, b) { return (b.nameScore - a.nameScore) || (a.idx - b.idx); });
      return scored.slice(0, 5);
    }, function () { return []; });
  }

  /* ============================================================
     3-c. 카카오 로컬 API (선택 — 설정에 REST 키를 넣었을 때만)
     무료 OSM에 없는 지방 건물번호·가게까지 정확히 찾는다.
     키는 기기 localStorage에만 있고 저장소에는 올리지 않는다.
     ============================================================ */
  var KAKAO = 'https://dapi.kakao.com';
  var kakao = { key: '', err: '' };

  function loadKakao() {
    var k = '';
    try { k = localStorage.getItem(K_KAKAO) || ''; } catch (e) { k = ''; }
    kakao.key = String(k).trim();
    return kakao.key;
  }

  function saveKakao(key) {
    var k = String(key == null ? '' : key).trim();
    kakao.key = k;
    kakao.err = '';
    try {
      if (k) localStorage.setItem(K_KAKAO, k);
      else localStorage.removeItem(K_KAKAO);
    } catch (e) {}
    return k;
  }

  function kakaoKeyLooksValid(k) {
    return /^[0-9a-zA-Z]{20,}$/.test(String(k || '').trim());
  }

  function kakaoConnected() { return !!kakao.key; }

  function kakaoRequest(path, params) {
    var url = KAKAO + path + '?' + queryString(params);
    return httpFetch(url, {
      headers: { Authorization: 'KakaoAK ' + kakao.key, Accept: 'application/json' }
    }).then(function (res) {
      if (res.ok) return res.json();
      if (res.status === 401 || res.status === 403) {
        kakao.err = 'key';
        throw new Error('kakao_key');
      }
      throw new Error('http_' + res.status);
    });
  }

  /* ‘강원 강릉시 강릉대로 205’ 같은 도로명주소 문자열 → { road, num, city, dong, state } */
  function splitRoadAddress(s) {
    var out = { road: '', num: '', city: '', dong: '', state: '' };
    var parts = String(s == null ? '' : s).trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return out;
    var i = parts.length - 1;
    if (RE_NUM.test(parts[i])) { out.num = numKey(parts[i]); i--; }
    if (i >= 0 && RE_ROAD.test(parts[i])) { out.road = parts[i]; i--; }
    var rest = parts.slice(0, i + 1);
    rest.forEach(function (t) {
      if (RE_DONG.test(t)) { if (!out.dong) out.dong = t; return; }
      if (t.length >= 2 && /(?:구|군|시)$/.test(t) && !isSido(t)) { out.city = t; return; }
      if (isSido(t) && !out.state) out.state = t;
    });
    if (!out.city && rest.length) out.city = rest[rest.length - 1];
    return out;
  }

  var KAKAO_GROUP_TYPE = {
    FD6: '음식점', CE7: '카페', FD5: '빵집', MT1: '마트', CS2: '편의점',
    AD5: '숙박', AT4: '관광명소', CT1: '문화시설', SW8: '지하철역', BK9: '은행', HP8: '병원'
  };

  function kakaoAddrResult(d) {
    if (!d) return null;
    var x = +d.x, y = +d.y;
    if (!isFinite(x) || !isFinite(y)) return null;
    var road = d.road_address || {};
    var jibun = d.address || {};
    var addr = {
      country: '대한민국', country_code: 'kr'
    };
    if (road.road_name) addr.road = road.road_name;
    if (road.main_building_no) {
      addr.house_number = numKey(road.main_building_no) +
        (road.sub_building_no ? '-' + numKey(road.sub_building_no) : '');
    }
    var dong = jibun.region_3depth_name || '';
    if (dong) addr.suburb = dong;
    if (jibun.region_2depth_name || road.region_2depth_name) {
      addr.city = jibun.region_2depth_name || road.region_2depth_name;
    }
    var state = jibun.region_1depth_name || road.region_1depth_name || '';
    if (state) addr.state = state;
    var main = addr.road || d.address_name || '';
    var display = [addr.road, addr.house_number].filter(Boolean).join(' ') || d.address_name || '';
    display = [display, dong, addr.city, '대한민국'].filter(Boolean).join(', ');
    return {
      osm: 'k' + (d.address_name || '') + (addr.house_number || ''),
      name: main,
      display: display,
      lat: y, lon: x,
      type: 'address', addresstype: 'address',
      addr: addr, geom: null,
      country: '대한민국', cc: 'kr',
      city: addr.city || '',
      area: 0, score: 3, approx: false,
      src: 'kakao'
    };
  }

  function kakaoPlaceResult(d) {
    if (!d) return null;
    var x = +d.x, y = +d.y;
    if (!isFinite(x) || !isFinite(y)) return null;
    var name = String(d.place_name || '').trim();
    if (!name) return null;
    var road = splitRoadAddress(d.road_address_name);
    var jibun = splitRoadAddress(d.address_name);
    var addr = { country: '대한민국', country_code: 'kr' };
    if (road.road) addr.road = road.road;
    if (road.num) addr.house_number = road.num;
    var dong = jibun.dong || '';
    if (dong) addr.suburb = dong;
    if (road.city || jibun.city) addr.city = road.city || jibun.city;
    if (road.state || jibun.state) addr.state = road.state || jibun.state;
    var roadText = [addr.road, addr.house_number].filter(Boolean).join(' ') || String(d.address_name || '');
    var display = [roadText, dong, addr.city, '대한민국'].filter(Boolean).join(', ');
    return {
      osm: 'kp' + (d.id || name),
      name: name,
      display: display,
      lat: y, lon: x,
      type: 'place', addresstype: 'poi',
      addr: addr, geom: null,
      country: '대한민국', cc: 'kr',
      city: addr.city || '',
      area: 0, score: 3, approx: false,
      src: 'kakao',
      phone: d.phone || '',
      placeUrl: d.place_url || '',
      category: KAKAO_GROUP_TYPE[d.category_group_code] || ''
    };
  }

  function kakaoSearch(text, p) {
    var clean = (p && p.clean) || text;
    var out = [];

    function keyword() {
      return kakaoRequest('/v2/local/search/keyword.json', {
        query: clean || text, size: 8, page: 1
      }).then(function (d) {
        ((d && d.documents) || []).forEach(function (doc) {
          var r = kakaoPlaceResult(doc);
          if (r) out.push(r);
        });
      });
    }

    function address() {
      return kakaoRequest('/v2/local/search/address.json', {
        query: clean || text, size: 5, analyze_type: 'similar'
      }).then(function (d) {
        var rows = [];
        ((d && d.documents) || []).forEach(function (doc) {
          var r = kakaoAddrResult(doc);
          if (r) rows.push(r);
        });
        rows.reverse().forEach(function (r) { out.unshift(r); });   // 주소 결과를 앞에
      });
    }

    // 주소로 보이면 주소 검색 먼저 → 가게 이름 검색. 한쪽이 실패해도 다른 쪽은 시도한다.
    function run(fn) {
      return fn().then(function () { return true; }, function () { return false; });
    }
    var order = (p && p.num) ? [address, keyword] : [keyword, address];

    return run(order[0]).then(function () { return run(order[1]); }).then(function () {
      var list = finalizeRows(mergeResults(out, []), p);
      // 주소로 찾은 결과 중 요청한 번지가 정확히 있으면 그것을 맨 앞에, 가게 결과는 뒤에
      if (p && p.num) {
        var want = numKey(p.num);
        var exact = list.filter(function (r) {
          return r.addresstype === 'address' && numKey(r.addr.house_number) === want;
        });
        if (exact.length) {
          return exact.concat(list.filter(function (r) { return exact.indexOf(r) < 0; }));
        }
      }
      return list;
    });
  }

  /* 이름·도로명 검색: 카카오와 무료 지도 결과를 합치되, 이름이 꼭 같은 결과를 맨 앞에
     (Kakao의 부분 일치가 ‘안시’ 같은 해외 도시를 덮지 않도록) */
  function mergeSearchSources(kakaoList, osmList, q) {
    var all = (kakaoList || []).concat(osmList || []);
    var exact = [];
    all.forEach(function (r) {
      if (r && nameMatchScore(q, r.name) >= 4) exact.push(r);
    });
    var head = dedupeRows(exact);
    var rest = all.filter(function (r) { return r && head.indexOf(r) < 0; });
    return finalizeRows(head.concat(rest), null).slice(0, 8);
  }

  /* 주소 검색: 여러 단계로 물어보고 가장 잘 맞는 결과를 돌려준다.
     stale()이 true가 되면(다른 검색을 시작함) 남은 요청을 멈춘다.
     카카오 키를 넣어 두었으면 카카오를 먼저 보고, 없으면 무료 지도로 다시 찾는다. */
  function searchPlaces(q, stale) {
    var text = String(q == null ? '' : q).trim();
    var p = parseKoreanAddress(text);
    var isStale = function () { return !!(stale && stale()); };

    function osm() {
      if (isStale()) return Promise.resolve([]);
      return osmSearch(text, p, isStale);
    }

    if (!kakaoConnected()) return osm();

    // 주소처럼 보이면(번지 있음) 카카오를 먼저 — 번지가 정확히 잡히면 그것으로 끝
    if (p && p.num) {
      return kakaoSearch(text, p).then(function (list) {
        if (isStale()) return [];
        if (list && list.length) return list;
        return osm();
      }, osm);
    }

    // 가게 이름·도로명: 둘을 함께 보고 합친다
    return Promise.all([kakaoSearch(text, p), osm()]).then(function (both) {
      if (isStale()) return [];
      return mergeSearchSources(both[0], both[1], text);
    }, function () { return osm(); });
  }

  /* 무료 공개 지도(OSM: Nominatim + Photon)로 찾기 */
  function osmSearch(text, p, isStale) {
    if (!p) {
      return nomSearch(text).then(function (list) {
        var ranked = finalizeRows(rankResults(list, null), null);
        if (ranked.length) return ranked;
        return photonNameSearch(text).then(function (plist) {
          return dedupeRows(plist || []);
        });
      });
    }

    var best = null;        // 첫 번째로 나온 결과 (도로 수준일 수 있음)
    var precise = null;     // 건물번호까지 맞은 결과

    function step(i) {
      if (isStale() || i >= p.variants.length) return Promise.resolve();
      return nomSearch(p.variants[i]).then(function (list) {
        if (isStale()) return;
        if (list && list.length) {
          var ranked = rankResults(list, p);
          if (!best) best = ranked;
          if (ranked[0] && ranked[0].score >= 3) { precise = ranked; return; }
          return;                       // 도로 수준 결과가 나왔으니 더 좁히지 않고 폴백으로
        }
        return step(i + 1);             // 결과가 비면 더 핵심적인 주소로
      }, function () {
        if (isStale()) return;
        return step(i + 1);
      });
    }

    function finish(list) {
      var out = filterByAddress(list, p);
      out = p.kind === 'jibun' ? jibunArea(out, p) : out;
      return finalizeRows(out, p);
    }

    function structured() {
      if (best && best.length) return Promise.resolve(finish(best));
      if (!p.name || !p.num) return Promise.resolve([]);
      return nomRequest('/search', {
        street: p.street, city: p.gu, state: p.si, country: '대한민국',
        addressdetails: 1, polygon_geojson: 1, limit: 5
      }).then(function (arr) {
        return finish(rankResults((arr || []).map(normalizeResult), p));
      }, function () { return []; });
    }

    return step(0).then(function () {
      if (isStale()) return [];
      if (precise) return finalizeRows(precise, p);
      return photonSearch(p.core || p.clean).then(function (plist) {
        if (isStale()) return [];
        var mine = filterByAddress(rankResults(plist, p), p);
        if (mine.length) return finish(mergeResults(mine, best || []));
        return structured();
      }, function () {
        if (isStale()) return [];
        return structured();
      });
    });
  }

  function reversePlace(lat, lon) {
    return nomRequest('/reverse', {
      lat: (+lat).toFixed(6), lon: (+lon).toFixed(6), addressdetails: 1, zoom: 18
    }).then(function (r) {
      var a = (r && r.address) || {};
      return {
        name: (r && r.name) || a.road || a.suburb || '',
        display: (r && r.display_name) || '',
        addr: a,
        country: a.country || '',
        cc: String(a.country_code || '').toLowerCase(),
        city: pickCity(a),
        bndName: a.suburb || a.quarter || a.neighbourhood || a.city || ''
      };
    });
  }

  function shortAddr(a, display) {
    if (!a) return display ? String(display).split(',').slice(0, 3).join(', ') : '';
    var parts = [
      a.road, a.house_number,
      a.quarter || a.suburb || a.neighbourhood,
      a.borough,
      a.city || a.town || a.village,
      a.country
    ].filter(Boolean);
    return parts.length ? parts.join(' ') : (display || '');
  }

  /* ============================================================
     4. 경계 찾기 — "동/도시 단위로만 색칠"
     ============================================================ */
  function isPolygonGeom(g) {
    return !!g && (g.type === 'Polygon' || g.type === 'MultiPolygon');
  }

  function makeCandidate(r, lat, lon, src) {
    if (!r || !isPolygonGeom(r.geom)) return null;
    var at = r.addresstype || '';
    var ty = r.type || '';
    if (!ACCEPT_TYPES[at] && !ACCEPT_TYPES[ty]) return null;
    var area = r.area || geomAreaKm2(r.geom);
    if (area < 0.02) return null;                       // 건물·공원 수준 제외
    var a = r.addr || {};
    var level = at || ty;
    return {
      id: 'b' + ((r.osm || '') ? r.osm : ('x' + Math.round(lat * 1000) + '_' + Math.round(lon * 1000))),
      name: r.name || String(r.display || '').split(',')[0] || '',
      level: level,
      cc: String(a.country_code || r.cc || '').toLowerCase(),
      country: a.country || r.country || '',
      area: area,
      geom: r.geom,
      contains: geomContains(r.geom, lon, lat),
      coarse: !!(COARSE_KEYS[at] || COARSE_KEYS[ty] || area > 25000),
      src: src || ''
    };
  }

  /* 포함하는 후보 중 가장 좁은 것. 넓은 행정구역은 최후의 수단. */
  function pickBest(list, lat, lon, allowCoarse) {
    var inside = (list || []).filter(function (c) {
      return c && isPolygonGeom(c.geom) &&
        (c.contains === true || geomContains(c.geom, lon, lat));
    });
    var fine = inside.filter(function (c) { return !c.coarse; });
    var pool = fine.length ? fine : (allowCoarse === false ? [] : inside);
    if (!pool.length) return null;
    pool.sort(function (a, b) { return a.area - b.area; });
    return pool[0];
  }

  function buildNameCandidates(addr) {
    var out = [], seen = {};
    if (!addr) return out;
    for (var i = 0; i < NAME_KEYS.length; i++) {
      var k = NAME_KEYS[i];
      var v = addr[k];
      if (!v || typeof v !== 'string') continue;
      var name = v.trim();
      if (name.length < 2 || seen[name]) continue;
      seen[name] = 1;
      out.push({ name: name, key: k, coarse: !!COARSE_KEYS[k] });
    }
    return out;
  }

  function resolveBoundary(lat, lon, opts) {
    opts = opts || {};
    var res = { addr: null, tried: [], candidates: [], chosen: null, error: null, cc: '', country: '' };
    var cands = [];

    if (opts.result) {
      var c0 = makeCandidate(opts.result, lat, lon, 'search');
      if (c0) cands.push(c0);
      res.cc = opts.result.cc || '';
      res.country = opts.result.country || '';
    }

    var addr = opts.addr || (opts.result && opts.result.addr) || null;
    var needReverse = !addr;

    var chain = needReverse
      ? reversePlace(lat, lon).then(function (rv) {
          res.addr = rv;
          res.cc = res.cc || rv.cc;
          res.country = res.country || rv.country;
          return rv.addr;
        }, function () { res.error = 'reverse'; return null; })
      : Promise.resolve(addr);

    if (!needReverse) res.addr = { addr: addr, cc: res.cc, country: res.country };

    return chain.then(function (useAddr) {
      var cc = String(res.cc || (useAddr && useAddr.country_code) || '').toLowerCase();
      var names = buildNameCandidates(useAddr);
      var best = pickBest(cands, lat, lon);

      function step(i) {
        if (i >= names.length || i >= 3) return Promise.resolve();
        var nm = names[i];
        if (nm.coarse && best) return Promise.resolve();
        res.tried.push(nm.name);
        return nomRequest('/search', {
          q: nm.name, addressdetails: 1, polygon_geojson: 1, limit: 10,
          countrycodes: cc || undefined
        }).then(function (arr) {
          (arr || []).forEach(function (r) {
            var c = makeCandidate(normalizeResult(r), lat, lon, nm.key);
            if (c) cands.push(c);
          });
          var pick = pickBest(cands, lat, lon);
          if (pick) best = pick;
          if (!opts.deep && best && !best.coarse) return;
          return step(i + 1);
        }, function () {
          res.error = res.error || 'search';
          return step(i + 1);
        });
      }

      return step(0).then(function () {
        var byId = new Map();
        cands.forEach(function (c) {
          if (!(c.contains || geomContains(c.geom, lat, lon))) return;
          var prev = byId.get(c.id);
          if (!prev || c.area < prev.area) byId.set(c.id, c);
        });
        res.candidates = Array.from(byId.values()).sort(function (a, b) { return a.area - b.area; });
        res.chosen = res.candidates.filter(function (c) { return !c.coarse; })[0] || res.candidates[0] || null;
        if (!res.chosen && !res.error) res.error = 'none';
        return res;
      });
    });
  }

  /* ── 경계 저장/불러오기 ─────────────────────────────────── */
  function saveBoundary(c) {
    if (!c || !isPolygonGeom(c.geom)) return null;
    var id = c.id;
    var geom = shrinkGeom(c.geom, MAX_BND_PTS);
    var meta = {
      id: id,
      name: c.name || '',
      level: c.level || '',
      cc: c.cc || '',
      country: c.country || '',
      area: Math.round((c.area || 0) * 100) / 100,
      ts: Date.now(),
      pts: geomStats(geom).pts
    };
    var ok = lsSet(K_BND + id, geom);
    if (!ok) { evictBoundaries(3); ok = lsSet(K_BND + id, geom); }
    if (!ok) return null;
    bmeta[id] = meta;
    geomCache[id] = geom;
    lsSet(K_BIDX, bmeta);
    try { scheduleCloudSync(); } catch (e) {}
    return id;
  }

  function readBoundaryGeom(id) {
    if (!id) return null;
    if (geomCache[id]) return geomCache[id];
    var g = lsGet(K_BND + id, null);
    if (g && isPolygonGeom(g)) { geomCache[id] = g; return g; }
    return null;
  }

  function evictBoundaries(n) {
    var used = boundaryUsedIds();
    var ids = Object.keys(bmeta).sort(function (a, b) { return (bmeta[a].ts || 0) - (bmeta[b].ts || 0); });
    var removed = 0, i;
    for (i = ids.length - 1; i >= 0 && removed < n; i--) {
      if (used[ids[i]]) continue;
      lsDel(K_BND + ids[i]); delete bmeta[ids[i]]; delete geomCache[ids[i]]; removed++;
    }
    for (i = ids.length - 1; i >= 0 && removed < n; i--) {
      if (!bmeta[ids[i]]) continue;
      lsDel(K_BND + ids[i]); delete bmeta[ids[i]]; delete geomCache[ids[i]]; removed++;
    }
    Object.keys(bindex).forEach(function (k) {
      if (k.indexOf(CHAIN_RK_PREFIX) === 0 && !bmeta[bindex[k]]) delete bindex[k];
    });
    lsSet(K_BIDX, bmeta);
    lsSet(K_BINDEX, bindex);
  }

  function coordKey(lat, lon) { return (+lat).toFixed(3) + ',' + (+lon).toFixed(3); }

  function lookupBoundaryNear(lat, lon) {
    for (var dy = -1; dy <= 1; dy++) {
      for (var dx = -1; dx <= 1; dx++) {
        var k = coordKey(lat + dy * 0.001, lon + dx * 0.001);
        var id = bindex[k];
        if (id && bmeta[id]) return id;
      }
    }
    return null;
  }

  function rememberCoord(lat, lon, id) {
    if (!id) return;
    bindex[coordKey(lat, lon)] = id;
    lsSet(K_BINDEX, bindex);
  }

  /* ── 체인점 선택 동네의 경계 캐시 ───────────────────────────
     · bindex['r:' + 동네경로키] = 경계 id
     · 경계 도형·메타는 기존 bmeta / K_BND 캐시에 그대로 저장한다
     · bmeta[id].rks 에 동네 키를 남겨 백업·복원 뒤에도 다시 이어진다 */
  var CHAIN_RK_PREFIX = 'r:';
  var chainRegionBusy = null;
  var chainRegionTried = {};
  var chainPendingFit = null;      // 동네를 새로 담았을 때 경계를 받은 뒤 그 동네로 지도를 맞춘다

  function chainRegionIndexKey(path) { return CHAIN_RK_PREFIX + regionKey(path); }

  function chainRegionCacheGet(path) {
    var k = chainRegionIndexKey(path);
    var id = bindex[k];
    if (id && bmeta[id]) return id;
    var rk = regionKey(path);
    var last = normName(path[path.length - 1]);
    var ids = Object.keys(bmeta);
    for (var i = 0; i < ids.length; i++) {
      var m = bmeta[ids[i]];
      if (m && Array.isArray(m.rks) && m.rks.indexOf(rk) >= 0) {
        bindex[k] = ids[i];
        return ids[i];
      }
    }
    // 이미 일반 장소가 쓰고 있는 같은 동네 경계가 있으면 그것을 그대로 이어 쓴다
    for (var j = 0; j < ids.length; j++) {
      var m2 = bmeta[ids[j]];
      if (m2 && last && normName(m2.name) === last) {
        if (!Array.isArray(m2.rks)) m2.rks = [];
        if (m2.rks.indexOf(rk) < 0) m2.rks.push(rk);
        bindex[k] = ids[j];
        lsSet(K_BIDX, bmeta);
        lsSet(K_BINDEX, bindex);
        return ids[j];
      }
    }
    return null;
  }
  function chainRegionMeta(path) {
    var id = chainRegionCacheGet(path);
    return id ? bmeta[id] : null;
  }
  function rebuildChainRegionIndex() {
    var changed = false;
    Object.keys(bmeta).forEach(function (id) {
      var m = bmeta[id];
      if (!m || !Array.isArray(m.rks)) return;
      m.rks.forEach(function (rk) {
        var k = CHAIN_RK_PREFIX + rk;
        if (bindex[k] !== id) { bindex[k] = id; changed = true; }
      });
    });
    return changed;
  }
  /* 경계 id 를 쓰는 곳들 — 일반 장소의 boundaryId 와 체인점 동네 경계 */
  function boundaryUsedIds() {
    var used = {};
    state.places.forEach(function (p) {
      if (!p) return;
      if (p.boundaryId) used[p.boundaryId] = 1;
      if (p.isChain) {
        chainRegionsOf(p).forEach(function (rp) {
          var id = bindex[chainRegionIndexKey(rp)];
          if (id) used[id] = 1;
        });
      }
    });
    return used;
  }
  /* 경로 이름 → 느슨한 비교용 토큰 (서울특별시·서울시 → 서울, 강남구 → 강남) */
  function regionLooseToken(t) {
    var s = normName(t);
    var cs = canonSido(s);
    if (cs) s = normName(cs);
    var stripped = s.replace(/(특별자치시|특별자치도|특별시|광역시|도|시|군|구|읍|면|동|리)$/, '');
    return stripped || s;
  }
  function regionCandidateMatches(path, nr) {
    var a = nr.addr || {};
    var parts = [nr.name, nr.display];
    Object.keys(a).forEach(function (k) { if (a[k] && typeof a[k] === 'string') parts.push(a[k]); });
    var cc = String(nr.cc || a.country_code || '').toLowerCase();
    if (cc && COUNTRY_KO[cc]) parts.push(COUNTRY_KO[cc]);
    var hay = normName(parts.join(' '));
    if (!hay) return false;
    for (var i = 0; i < path.length; i++) {
      var loose = regionLooseToken(path[i]);
      if (!loose || hay.indexOf(loose) < 0) return false;
    }
    var last = normName(path[path.length - 1]);
    var nm = normName(nr.name);
    var looseLast = regionLooseToken(path[path.length - 1]);
    return nm === last || regionLooseToken(nr.name) === looseLast;
  }
  /* 동네 이름으로 행정 경계 폴리곤 찾기 (Nominatim 검색, 1.1초 간격은 nomRequest가 지킨다)
     · 폴리곤이 없고 점만 있는 동네(예: 일부 법정동)는 대표 좌표만 저장해 둔다 */
  function resolveChainRegion(path) {
    var q = path.join(' ');
    var cc = regionPathTopKey(path) === 'kr' ? 'kr' : undefined;
    return nomRequest('/search', {
      q: q, addressdetails: 1, polygon_geojson: 1, limit: 10, countrycodes: cc
    }).then(function (arr) {
      var cands = [], points = [];
      (arr || []).forEach(function (r) {
        var nr = normalizeResult(r);
        if (!regionCandidateMatches(path, nr)) return;
        var c = makeCandidate(nr, nr.lat, nr.lon, 'chainregion');
        if (c) {
          c.lat = nr.lat; c.lon = nr.lon;          // 대표 좌표(centroid)도 캐시에 남긴다
          cands.push(c);
        } else if (isFinite(nr.lat) && isFinite(nr.lon)) {
          points.push(nr);
        }
      });
      if (cands.length) {
        var fine = cands.filter(function (c) { return !c.coarse; });
        var pool = fine.length ? fine : cands;
        pool.sort(function (a, b) { return a.area - b.area; });
        return pool[0];
      }
      if (points.length) {
        var p0 = points[0];
        return {
          pointOnly: true, name: p0.name || path[path.length - 1],
          level: p0.addresstype || p0.type || '', cc: p0.cc || '', country: p0.country || '',
          lat: p0.lat, lon: p0.lon
        };
      }
      return null;
    }, function () { return null; });
  }
  function regionKeyHash(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return Math.abs(h).toString(36);
  }
  function saveChainRegionBoundary(path, cand) {
    var rk = regionKey(path);
    if (cand.pointOnly) {
      // 폴리곤이 없는 동네 — 대표 좌표만 캐시에 남겨 다시 묻지 않고 지도 맞춤에 쓰게
      var pid = 'bp' + regionKeyHash(rk);
      var pm = bmeta[pid] || { id: pid };
      pm.name = cand.name || path[path.length - 1];
      pm.level = cand.level || '';
      pm.cc = cand.cc || '';
      pm.country = cand.country || '';
      pm.area = 0; pm.pts = 0; pm.ts = Date.now(); pm.pointOnly = true;
      pm.lat = cand.lat; pm.lon = cand.lon;
      if (!Array.isArray(pm.rks)) pm.rks = [];
      if (pm.rks.indexOf(rk) < 0) pm.rks.push(rk);
      bmeta[pid] = pm;
      bindex[CHAIN_RK_PREFIX + rk] = pid;
      lsSet(K_BIDX, bmeta);
      lsSet(K_BINDEX, bindex);
      try { scheduleCloudSync(); } catch (e) {}
      return pid;
    }
    var prev = bmeta[cand.id];
    var prevRks = prev && Array.isArray(prev.rks) ? prev.rks.slice() : [];
    var id = saveBoundary(cand);
    if (!id) return null;
    var m = bmeta[id] || (bmeta[id] = { id: id });
    if (!Array.isArray(m.rks)) m.rks = prevRks;
    if (m.rks.indexOf(rk) < 0) m.rks.push(rk);
    if (cand.lat != null && isFinite(cand.lat)) m.lat = cand.lat;
    if (cand.lon != null && isFinite(cand.lon)) m.lon = cand.lon;
    bindex[CHAIN_RK_PREFIX + rk] = id;
    lsSet(K_BIDX, bmeta);
    lsSet(K_BINDEX, bindex);
    try { scheduleCloudSync(); } catch (e) {}
    return id;
  }
  function missingChainRegionPaths() {
    var out = [], seen = {};
    (state.places || []).forEach(function (p) {
      if (!p || !p.isChain) return;
      chainRegionsOf(p).forEach(function (rp) {
        var k = regionKey(rp);
        if (seen[k]) return;
        seen[k] = 1;
        if (chainRegionCacheGet(rp)) return;
        if (chainRegionTried[k]) return;
        out.push(rp);
      });
    });
    return out;
  }
  /* 체인점 동네 경계를 차례로 받아 캐시에 저장한다 (실패해도 조용히 다음으로) */
  function ensureChainRegionBoundaries(opts) {
    opts = opts || {};
    if (chainRegionBusy) {
      return chainRegionBusy.then(function () { return ensureChainRegionBoundaries(opts); });
    }
    if (opts.retry) chainRegionTried = {};
    var todo = missingChainRegionPaths();
    if (!todo.length) return Promise.resolve(0);
    var changed = 0, i = 0;
    function step() {
      if (i >= todo.length) {
        chainRegionBusy = null;
        if (changed) {
          try { renderMap(); } catch (e) {}
          try { renderSheet(); } catch (e) {}
          if (filterChain) { try { fitScopeView(); } catch (e) {} }
        }
        if (chainPendingFit) {
          var pf = chainPendingFit;
          chainPendingFit = null;
          if (changed && map) {
            try {
              var full = [TOP_LABEL[regionPathTopKey(pf)]].concat(pf);
              fitToRegion(placesInRegion(full), full);
            } catch (e2) {}
          }
        }
        return changed;
      }
      var rp = todo[i++];
      var k = regionKey(rp);
      return resolveChainRegion(rp).then(function (cand) {
        if (cand && saveChainRegionBoundary(rp, cand)) changed++;
        else chainRegionTried[k] = 1;
        return step();
      }, function () { chainRegionTried[k] = 1; return step(); });
    }
    chainRegionBusy = step().then(function (n) { return n; }, function () {
      chainRegionBusy = null;
      return changed;
    });
    return chainRegionBusy;
  }
  function kickChainRegionBoundaries(paths) {
    if (paths && paths.length) {
      paths.forEach(function (rp) { delete chainRegionTried[regionKey(rp)]; });
      chainPendingFit = paths[paths.length - 1];
    }
    try { return ensureChainRegionBoundaries(); } catch (e) { return null; }
  }
  function pushGeomPoints(pts, g) {
    if (!g) return;
    (function walk(c) {
      if (!c) return;
      if (typeof c[0] === 'number') { pts.push([c[1], c[0]]); return; }
      for (var i = 0; i < c.length; i++) walk(c[i]);
    })(g.coordinates);
  }
  /* 동네 경계의 중심 좌표 — 캐시에 남긴 Nominatim 대표 좌표를 먼저 쓰고, 없으면 도형의 가운데 */
  function chainRegionPoint(path) {
    var id = chainRegionCacheGet(path);
    if (!id) return null;
    var m = bmeta[id];
    if (m && typeof m.lat === 'number' && typeof m.lon === 'number' &&
        isFinite(m.lat) && isFinite(m.lon)) return [m.lat, m.lon];
    var g = readBoundaryGeom(id);
    if (!g) return null;
    var pts = [];
    pushGeomPoints(pts, g);
    if (!pts.length) return null;
    var minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    pts.forEach(function (pt) {
      if (pt[0] < minLat) minLat = pt[0];
      if (pt[0] > maxLat) maxLat = pt[0];
      if (pt[1] < minLon) minLon = pt[1];
      if (pt[1] > maxLon) maxLon = pt[1];
    });
    if (!isFinite(minLat) || !isFinite(minLon)) return null;
    return [(minLat + maxLat) / 2, (minLon + maxLon) / 2];
  }

  /* ============================================================
     5. 지도
     ============================================================ */
  function initMap() {
    map = L.map('map', {
      zoomControl: false,
      attributionControl: true,
      minZoom: 2,
      maxZoom: 20,
      zoomSnap: 0.5
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> 기여자'
    }).addTo(map);

    bndLayer = L.layerGroup().addTo(map);
    markerLayer = L.layerGroup().addTo(map);

    map.setView(HOME, 11);
    map.on('click', function () {
      if (pickMode) return;
      if (sheetExpanded) setSheet(false);
      if (selectedId) { selectedId = null; renderMarkers(); }
    });
  }

  /* 범위 필터(전체·국내·해외) — 위치 없는 ‘체인점 · 전국’은 국내로 본다 */
  function inScope(p, scope) {
    if (scope === 'all') return true;
    var crs = chainRegionsOf(p);
    if (crs.length) {
      for (var i = 0; i < crs.length; i++) if (regionPathTopKey(crs[i]) === scope) return true;
      return false;
    }
    var tk = regionTopKey(p);
    if (tk === scope) return true;
    return scope === 'kr' && tk === 'chain';
  }

  function visiblePlaces() {
    return state.places.filter(function (p) {
      if (filterScope !== 'all' && !inScope(p, filterScope)) return false;
      if (filterCat !== 'all' && p.category !== filterCat) return false;
      if (filterType !== 'all' && p.type !== filterType) return false;
      if (filterCuisine !== 'all' && !(p.type === 'restaurant' && p.cuisine === filterCuisine)) return false;
      if (filterPinned && !p.pinned) return false;
      if (filterRevisit && !p.revisit) return false;
      if (filterChain && !p.isChain) return false;
      return true;
    });
  }

  function buildMarker(p) {
    var t = TYPES[p.type] || TYPES.other;
    var cls = p.category === 'visited' ? 'visited' : 'wish';
    var sel = selectedId === p.id ? ' selected' : '';
    var icon = L.divIcon({
      className: 'pin-wrap',
      html: '<div class="pin ' + cls + sel + '"><span>' + t.emoji + '</span></div>',
      iconSize: [34, 34],
      iconAnchor: [17, 17]
    });
    var m = L.marker([p.lat, p.lon], { icon: icon, keyboard: false, title: p.name, riseOnHover: true });
    m.on('click', function (ev) {
      if (ev && ev.originalEvent) L.DomEvent.stopPropagation(ev.originalEvent);
      setSheet(false);
      openPlaceDetail(p.id);
    });
    return m;
  }

  /* 체인점 동네 대표 좌표에 찍는 핀 — 일반 지점 핀보다 작고 점선 테두리로 구분한다 */
  function buildChainRegionMarker(p, path, lat, lon) {
    var t = TYPES[p.type] || TYPES.other;
    var cls = p.category === 'visited' ? 'visited' : 'wish';
    var sel = selectedId === p.id ? ' selected' : '';
    var label = chainRegionLabel(path);
    var icon = L.divIcon({
      className: 'pin-wrap',
      html: '<div class="pin chain-region ' + cls + sel + '" data-chain-region-pin="' + esc(label) + '"><span>' + t.emoji + '</span></div>',
      iconSize: [27, 27],
      iconAnchor: [13.5, 13.5]
    });
    var m = L.marker([lat, lon], {
      icon: icon, keyboard: false,
      title: p.name + ' · ' + label, riseOnHover: true
    });
    m.on('click', function (ev) {
      if (ev && ev.originalEvent) L.DomEvent.stopPropagation(ev.originalEvent);
      setSheet(false);
      openPlaceDetail(p.id);
    });
    return m;
  }

  function renderMarkers() {
    if (!markerLayer) return;
    markerLayer.clearLayers();
    markerRefs = {};
    chainMarkerRefs = {};
    visiblePlaces().forEach(function (p) {
      if (hasCoords(p)) {
        var m = buildMarker(p);
        markerRefs[p.id] = m;
        markerLayer.addLayer(m);
      }
      if (!p.isChain) return;
      // 위치 없는 체인점도 고른 동네마다 중심 좌표에 이모지 핀을 찍는다
      chainRegionsOf(p).forEach(function (rp) {
        var pt = chainRegionPoint(rp);
        if (!pt) return;
        var key = p.id + '::' + regionKey(rp);
        var cm = buildChainRegionMarker(p, rp, pt[0], pt[1]);
        chainMarkerRefs[key] = cm;
        markerLayer.addLayer(cm);
      });
    });
  }

  /* ── 지도 경계 누르기: 그 동네 갈래를 펼치고 지도도 그 동네로 맞춘다 ── */
  function focusChainRegion(path, place) {
    if (!path || !path.length) return false;
    var topKey = regionPathTopKey(path);
    var full = [TOP_LABEL[topKey]].concat(path);
    for (var d = 1; d <= full.length; d++) regionOpen[regionKey(full.slice(0, d))] = true;
    if (sheetMode !== 'region') sheetMode = 'region';
    if (currentTab !== 'map' && typeof switchTab === 'function') switchTab('map');
    setSheet(true);
    renderSheet();
    if (place && place.id) { selectedId = place.id; renderMarkers(); }
    fitToRegion(placesInRegion(full), full);
    return true;
  }

  function renderBoundaries() {
    if (!bndLayer) return;
    Object.keys(bndLayers).forEach(function (id) {
      bndLayer.removeLayer(bndLayers[id]);
      delete bndLayers[id];
    });
    if (!state.settings.showBoundaries) return;

    var byB = {};
    function addBid(id, p, chainPath) {
      if (!id) return;
      if (!byB[id]) byB[id] = [];
      if (byB[id].indexOf(p) < 0) byB[id].push(p);
      if (chainPath) {
        if (!byB[id].chainHits) byB[id].chainHits = [];
        byB[id].chainHits.push({ path: chainPath, place: p });
      }
    }
    visiblePlaces().forEach(function (p) {
      addBid(p.boundaryId, p);                    // 일반 장소의 동네 경계
      if (!p.isChain) return;
      chainRegionsOf(p).forEach(function (rp) {
        addBid(chainRegionCacheGet(rp), p, rp);   // 체인점이 고른 동네 경계도 함께
      });
    });

    Object.keys(byB).forEach(function (id) {
      var geom = readBoundaryGeom(id);
      var hit = (byB[id].chainHits && byB[id].chainHits[0]) || null;
      if (!geom) {
        // 폴리곤이 없는 동네는 대표 좌표에 작은 원으로 표시한다 (Leaflet circle 있을 때만)
        var pm = bmeta[id];
        if (pm && pm.pointOnly && typeof pm.lat === 'number' && typeof pm.lon === 'number' &&
            typeof L.circle === 'function') {
          try {
            var hasVp = byB[id].some(function (p) { return p.category === 'visited'; });
            var stl = hasVp ? STYLE_VISITED : STYLE_WISH;
            var circ = L.circle([pm.lat, pm.lon], {
              radius: 600, color: stl.color, weight: 1.5, opacity: stl.opacity,
              fillColor: stl.fillColor, fillOpacity: stl.fillOpacity, interactive: !!hit
            });
            if (hit && circ && typeof circ.on === 'function') {
              circ.on('click', function (ev) {
                if (ev && ev.originalEvent) L.DomEvent.stopPropagation(ev.originalEvent);
                focusChainRegion(hit.path, hit.place);
              });
            }
            circ.addTo(bndLayer);
            bndLayers[id] = circ;
          } catch (e2) {}
        }
        return;
      }
      var hasVisited = byB[id].some(function (p) { return p.category === 'visited'; });
      var style = hasVisited ? STYLE_VISITED : STYLE_WISH;
      try {
        var layer = L.geoJSON(geom, {
          style: function () { return Object.assign({}, style); },
          interactive: !!hit,
          bubblingMouseEvents: false
        });
        if (hit && layer && typeof layer.on === 'function') {
          layer.on('click', function (ev) {
            if (ev && ev.originalEvent) L.DomEvent.stopPropagation(ev.originalEvent);
            focusChainRegion(hit.path, hit.place);
          });
        }
        layer.addTo(bndLayer);
        bndLayers[id] = layer;
      } catch (e) { /* 깨진 도형은 조용히 건너뜀 */ }
    });
  }

  function renderMap(opts) {
    if (!map) return;
    opts = opts || {};
    renderBoundaries();
    renderMarkers();
    if (opts.fit) {
      var vis = visiblePlaces();
      if (vis.length) fitToPlaces(vis);
      else if (opts.home) map.setView(HOME, 11);
    }
    // 아직 캐시에 없는 체인점 동네 경계가 있으면 조용히 채운다
    try {
      if (httpFetch && !chainRegionBusy && missingChainRegionPaths().length) {
        setTimeout(function () { ensureChainRegionBoundaries(); }, 0);
      }
    } catch (e) {}
  }

  function fitToPlaces(list) {
    list = (list || []).filter(hasCoords);
    if (!list.length) return;
    if (list.length === 1) { map.setView([list[0].lat, list[0].lon], 14); return; }
    var pts = list.map(function (p) { return [p.lat, p.lon]; });
    var b = L.latLngBounds(pts);
    if (b.isValid()) map.fitBounds(b.pad(0.3), { maxZoom: 14 });
  }

  function flyToPlace(p) {
    if (!map || !p || !hasCoords(p)) return;
    map.flyTo([p.lat, p.lon], Math.max(map.getZoom(), 15), { duration: 0.6 });
  }

  /* ============================================================
     6. 필터 · 목록 시트
     ============================================================ */
  var SCOPE_FILTERS = [['all', '전체'], ['kr', '국내'], ['intl', '해외']];
  var CAT_FILTERS = [['all', '전체'], ['visited', '다녀온 곳'], ['wish', '가고 싶은 곳']];
  var TYPE_FILTERS = [['all', '전체'], ['restaurant', '맛집'], ['spot', '여행지'],
    ['cafe', '카페'], ['stay', '숙소'], ['shop', '쇼핑'], ['other', '기타']];

  /* 지도 시야를 국내 전체 · 세계 전체로 (보이는 장소가 없을 때 쓰는 기본 시야) */
  var KOREA_BOUNDS = [[33.0, 124.3], [38.8, 131.2]];
  var WORLD_CENTER = [20, 0];
  var WORLD_ZOOM = 2;

  function flyToKorea() {
    if (!map) return false;
    var b = L.latLngBounds(KOREA_BOUNDS);
    var opt = Object.assign({ maxZoom: 8, duration: 0.85 }, mapFitPadding());
    try {
      if (typeof map.flyToBounds === 'function') { map.flyToBounds(b, opt); return true; }
      if (typeof map.fitBounds === 'function') { map.fitBounds(b, opt); return true; }
    } catch (e) {}
    return false;
  }

  function flyToWorld() {
    if (!map) return false;
    try {
      if (typeof map.flyTo === 'function') map.flyTo(WORLD_CENTER, WORLD_ZOOM, { duration: 0.85 });
      else map.setView(WORLD_CENTER, WORLD_ZOOM);
      return true;
    } catch (e) { return false; }
  }

  /* 범위(전체·국내·해외)에 맞게 지도 시야를 맞춘다
     — 범위 안에 보이는 곳이 있으면 그곳들에, 없으면 범위 전체(대한민국 · 세계)에 */
  function fitScopeView() {
    if (!map) return;
    if (filterChain) {
      // 체인점만 모아 볼 때는 고른 동네들 경계(또는 좌표)를 한눈에 보이게
      var chv = visiblePlaces();
      if (chv.length && fitToRegion(chv, null, { maxZoom: 14 })) return;
    }
    var vis = visiblePlaces().filter(hasCoords);      // 위치 없는 체인점은 지도 맞춤에서 빠진다
    if (filterScope === 'kr') {
      if (vis.length) fitToPlaces(vis); else flyToKorea();
    } else if (filterScope === 'intl') {
      if (vis.length) fitToPlaces(vis); else flyToWorld();
    } else if (vis.length) {
      fitToPlaces(vis);
    }
  }

  function setScopeFilter(scope) {
    scope = (scope === 'kr' || scope === 'intl') ? scope : 'all';
    if (scope === filterScope) return filterScope;
    filterScope = scope;
    selectedId = null;
    renderFilters();
    renderSheet();
    renderMap();
    fitScopeView();
    if (sheetExpanded) setSheet(false);
    return filterScope;
  }

  function renderFilters() {
    // 필터를 누를 때마다 줄이 다시 그려져도 보던 가로 위치를 유지한다
    var keepScroll = {};
    $$('#filters .pill-row').forEach(function (row, i) {
      keepScroll[row.id || ('row' + i)] = row.scrollLeft;
    });
    // 음식 종류 목록에서 사라진 종류가 아직 필터에 걸려 있으면 전체로 되돌린다
    if (filterCuisine !== 'all' && cuisines().indexOf(filterCuisine) < 0) filterCuisine = 'all';
    var scopeBox = $('#scope-pills');
    if (scopeBox) {
      scopeBox.innerHTML = SCOPE_FILTERS.map(function (pair) {
        var v = pair[0], label = pair[1];
        var on = filterScope === v;
        return '<button class="scope-btn" role="tab" type="button" aria-selected="' + on +
          '" data-scope-filter="' + v + '">' + label + '</button>';
      }).join('');
    }
    var catBox = $('#cat-pills');
    if (catBox) {
      var pinN = state.places.filter(function (p) { return p.pinned; }).length;
      var revisitN = state.places.filter(function (p) { return p.revisit; }).length;
      var seenChain = {}, chainN = 0;
      state.places.forEach(function (p) {
        if (!p.isChain) return;
        var k = normName(p.name) || p.id || '';
        if (seenChain[k]) return;
        seenChain[k] = 1; chainN++;
      });
      catBox.innerHTML = CAT_FILTERS.map(function (pair) {
        var v = pair[0], label = pair[1];
        var on = filterCat === v;
        var dot = v === 'all' ? '' : '<span class="p-dot"></span>';
        return '<button class="pill cat-' + v + '" role="tab" type="button" aria-selected="' + on +
          '" data-cat-filter="' + v + '">' + dot + label + '</button>';
      }).join('') +
        '<button class="pill cat-pin" role="tab" type="button" aria-selected="' + filterPinned +
          '" data-pin-filter="1" aria-label="꼭 갈 곳만 모아 보기">' + pinIcoSvg() + '꼭 갈 곳' +
          (pinN ? ' ' + pinN : '') + '</button>' +
        '<button class="pill cat-revisit" role="tab" type="button" aria-selected="' + filterRevisit +
          '" data-revisit-filter="1" aria-label="맛있었던 집만 모아 보기">★ 맛있었던 집' +
          (revisitN ? ' ' + revisitN : '') + '</button>' +
        '<button class="pill cat-chain" role="tab" type="button" aria-selected="' + filterChain +
          '" data-chain-filter="1" aria-label="체인점만 모아 보기">🏪 체인점' +
          (chainN ? ' ' + chainN : '') + '</button>';
    }
    var typeBox = $('#type-pills');
    if (typeBox) {
      typeBox.innerHTML = TYPE_FILTERS.map(function (pair) {
        var v = pair[0], label = pair[1];
        var on = filterType === v;
        var em = v === 'all' ? '' : '<span class="p-emoji">' + TYPES[v].emoji + '</span>';
        return '<button class="pill" role="tab" type="button" aria-selected="' + on +
          '" data-type-filter="' + v + '">' + em + label + '</button>';
      }).join('');
    }
    // 맛집 유형을 골랐을 때만 바로 얀에 음식 종류 서브 필터를 보여 준다
    var cuBox = $('#cuisine-pills');
    if (cuBox) {
      if (filterType === 'restaurant') {
        var cuOpts = [['all', '전체']].concat(cuisines().map(function (c) { return [c, c]; }));
        cuBox.innerHTML = cuOpts.map(function (pair) {
          var v = pair[0], label = pair[1];
          var on = filterCuisine === v;
          return '<button class="pill" role="tab" type="button" aria-selected="' + on +
            '" data-cuisine-filter="' + esc(v) + '">' + esc(label) + '</button>';
        }).join('') +
          '<button class="pill cuisine-manage" type="button" data-cuisine-manage="1" ' +
            'aria-label="음식 종류 추가·삭제">＋ 관리</button>';
        cuBox.classList.remove('hidden');
      } else {
        cuBox.innerHTML = '';
        cuBox.classList.add('hidden');
      }
    }
    // 보던 가로 위치 되돌리고, 오른쪽에 더 있는 줄에만 페이드 힌트
    $$('#filters .pill-row').forEach(function (row, i) {
      var k = row.id || ('row' + i);
      if (keepScroll[k]) row.scrollLeft = keepScroll[k];
    });
    updateChipOverflowHints();
  }

  /* 가로 스크롤 칩 줄: 오른쪽에 아직 볼 칩이 있으면 약한 페이드 힌트(data-more-right)를 켠다 */
  function updateChipOverflowHints() {
    $$('#filters .pill-row').forEach(function (row) {
      var more = (row.scrollWidth - row.clientWidth - row.scrollLeft) > 2;
      if (more) row.setAttribute('data-more-right', '1');
      else row.removeAttribute('data-more-right');
    });
  }

  function renderBrand() {
    var el = $('#brand-sub');
    if (!el) return;
    var visited = 0;
    state.places.forEach(function (p) { if (p.category === 'visited') visited++; });
    var wish = state.places.length - visited;
    el.textContent = state.places.length
      ? '다녀온 ' + visited + ' · 가고 싶은 ' + wish
      : '다녀온 곳 · 가고 싶은 곳';
  }

  /* ============================================================
     6.5 지역 계층 — 시/도 → 시/군/구 → 동/읍/면
     ------------------------------------------------------------
     담은 곳을 성수·연남·옥정처럼 ‘동네 이름’으로 묶어 보여 주기 위한
     3단계 계층. 주소(addr) · 경계 이름(bndName) · 국가/도시
     (country·city·cc)를 합쳐 만들고, 이미 넣어 둔 region 이 있으면
     그 값을 먼저 쓴다.
       서울 마포구 … + 연남동        → 서울시 › 마포구 › 연남동
       강원특별자치도 강릉시 … + 교2동 → 강원도 › 강릉시 › 교2동
       8 Pl. … Montpellier, France    → 프랑스 › 몽펠리에 › Centre Historique
     ============================================================ */
  var SIDO_CANON = {
    '서울': '서울시', '서울특별시': '서울시', '서울시': '서울시',
    '부산': '부산시', '부산광역시': '부산시', '부산시': '부산시',
    '대구': '대구시', '대구광역시': '대구시', '대구시': '대구시',
    '인천': '인천시', '인천광역시': '인천시', '인천시': '인천시',
    '광주': '광주시', '광주광역시': '광주시', '광주시': '광주시',
    '대전': '대전시', '대전광역시': '대전시', '대전시': '대전시',
    '울산': '울산시', '울산광역시': '울산시', '울산시': '울산시',
    '세종': '세종시', '세종특별자치시': '세종시', '세종시': '세종시',
    '경기': '경기도', '경기도': '경기도',
    '강원': '강원도', '강원도': '강원도', '강원특별자치도': '강원도',
    '충북': '충청북도', '충청북도': '충청북도',
    '충남': '충청남도', '충청남도': '충청남도',
    '전북': '전북', '전라북도': '전북', '전북특별자치도': '전북',
    '전남': '전라남도', '전라남도': '전라남도',
    '경북': '경상북도', '경상북도': '경상북도',
    '경남': '경상남도', '경상남도': '경상남도',
    '제주': '제주도', '제주도': '제주도', '제주특별자치도': '제주도'
  };

  /* 시·군·구 이름 → 시·도 — 주소에 시·도가 빠졌거나(예: '마포구 성미산로 24')
     region[0] 에 구·군 이름만 들어왔을 때 시·도 자리를 채운다 */
  var SIDO_DISTRICTS = {
    '서울시': '종로구,중구,용산구,성동구,광진구,동대문구,중랑구,성북구,강북구,도봉구,노원구,은평구,서대문구,마포구,양천구,강서구,구로구,금천구,영등포구,동작구,관악구,서초구,강남구,송파구,강동구',
    '부산시': '중구,서구,동구,영도구,부산진구,동래구,남구,북구,해운대구,사하구,금정구,강서구,연제구,수영구,사상구,기장군',
    '대구시': '중구,동구,서구,남구,북구,수성구,달서구,달성군,군위군',
    '인천시': '중구,동구,미추홀구,연수구,남동구,부평구,계양구,서구,강화군,옹진군',
    '광주시': '동구,서구,남구,북구,광산구',
    '대전시': '동구,중구,서구,유성구,대덕구',
    '울산시': '중구,남구,동구,북구,울주군',
    '경기도': '수원시,성남시,의정부시,안양시,부천시,광명시,평택시,동두천시,안산시,고양시,과천시,구리시,남양주시,오산시,시흥시,군포시,의왕시,하남시,용인시,파주시,이천시,안성시,김포시,화성시,광주시,양주시,포천시,여주시,연천군,가평군,양평군',
    '강원도': '춘천시,원주시,강릉시,동해시,태백시,속초시,삼척시,홍천군,횡성군,영월군,평창군,정선군,철원군,화천군,양구군,인제군,고성군,양양군',
    '충청북도': '청주시,충주시,제천시,보은군,옥천군,영동군,증평군,진천군,괴산군,음성군,단양군',
    '충청남도': '천안시,공주시,보령시,아산시,서산시,논산시,계룡시,당진시,금산군,부여군,서천군,청양군,홍성군,예산군,태안군',
    '전북': '전주시,군산시,익산시,정읍시,남원시,김제시,완주군,진안군,무주군,장수군,임실군,순창군,고창군,부안군',
    '전라남도': '목포시,여수시,순천시,나주시,광양시,담양군,곡성군,구례군,고흥군,보성군,화순군,장흥군,강진군,해남군,영암군,무안군,함평군,영광군,장성군,완도군,진도군,신안군',
    '경상북도': '포항시,경주시,김천시,안동시,구미시,영주시,영천시,상주시,문경시,경산시,의성군,청송군,영양군,영덕군,청도군,고령군,성주군,칠곡군,예천군,봉화군,울진군,울릉군',
    '경상남도': '창원시,진주시,통영시,사천시,김해시,밀양시,거제시,양산시,의령군,함안군,창녕군,고성군,남해군,하동군,산청군,함양군,거창군,합천군',
    '제주도': '제주시,서귀포시'
  };
  var CITY_TO_SIDO = (function () {
    var map = {};
    Object.keys(SIDO_DISTRICTS).forEach(function (sd) {
      SIDO_DISTRICTS[sd].split(',').forEach(function (name) {
        if (!map[name]) map[name] = [];
        if (map[name].indexOf(sd) < 0) map[name].push(sd);
      });
    });
    return map;
  })();
  /* 구·군·시 이름 하나로 시·도를 알 수 있을 때만 돌려준다 (중구·서구처럼 여러 시·도에 있는 이름은 '') */
  function sidoOfDistrict(name) {
    var s = String(name == null ? '' : name).replace(/\s+/g, ' ').trim();
    if (!s) return '';
    var list = CITY_TO_SIDO[s];
    return (list && list.length === 1) ? list[0] : '';
  }

  /* 나라 코드·영문 이름 → 한국어 나라 이름 (해외 장소의 1단계) */
  var COUNTRY_KO = {
    kr: '대한민국', jp: '일본', cn: '중국', tw: '대만', hk: '홍콩', mo: '마카오',
    th: '태국', vn: '베트남', ph: '필리핀', sg: '싱가포르', my: '말레이시아',
    id: '인도네시아', kh: '캄보디아', la: '라오스', mm: '미얀마', in: '인도',
    np: '네팔', lk: '스리랑카', mn: '몽골', uz: '우즈베키스탄', kz: '카자흐스탄',
    us: '미국', ca: '캐나다', mx: '멕시코', br: '브라질', ar: '아르헨티나',
    cl: '칠레', pe: '페루', gb: '영국', ie: '아일랜드', fr: '프랑스',
    de: '독일', it: '이탈리아', es: '스페인', pt: '포르투갈', nl: '네덜란드',
    be: '벨기에', ch: '스위스', at: '오스트리아', cz: '체코', hu: '헝가리',
    pl: '폴란드', hr: '크로아티아', si: '슬로베니아', sk: '슬로바키아',
    gr: '그리스', tr: '튀르키예', ru: '러시아', se: '스웨덴', no: '노르웨이',
    dk: '덴마크', fi: '핀란드', is: '아이슬란드', ae: '아랍에미리트',
    qa: '카타르', sa: '사우디아라비아', il: '이스라엘', jo: '요르단',
    eg: '이집트', ma: '모로코', za: '남아프리카공화국', au: '호주', nz: '뉴질랜드'
  };
  var COUNTRY_NAME_KO = {
    'france': '프랑스', 'japan': '일본', 'china': '중국', 'taiwan': '대만',
    'hong kong': '홍콩', 'macau': '마카오', 'macao': '마카오', 'thailand': '태국',
    'vietnam': '베트남', 'viet nam': '베트남', 'philippines': '필리핀',
    'singapore': '싱가포르', 'malaysia': '말레이시아', 'indonesia': '인도네시아',
    'cambodia': '캄보디아', 'laos': '라오스', 'myanmar': '미얀마', 'india': '인도',
    'nepal': '네팔', 'sri lanka': '스리랑카', 'mongolia': '몽골',
    'united states': '미국', 'united states of america': '미국', 'usa': '미국',
    'canada': '캐나다', 'mexico': '멕시코', 'brazil': '브라질',
    'argentina': '아르헨티나', 'chile': '칠레', 'peru': '페루',
    'united kingdom': '영국', 'uk': '영국', 'england': '영국',
    'ireland': '아일랜드', 'germany': '독일', 'italy': '이탈리아', 'italia': '이탈리아',
    'spain': '스페인', 'españa': '스페인', 'portugal': '포르투갈',
    'netherlands': '네덜란드', 'belgium': '벨기에', 'switzerland': '스위스',
    'austria': '오스트리아', 'czechia': '체코', 'czech republic': '체코',
    'hungary': '헝가리', 'poland': '폴란드', 'croatia': '크로아티아',
    'slovenia': '슬로베니아', 'slovakia': '슬로바키아', 'greece': '그리스',
    'turkey': '튀르키예', 'türkiye': '튀르키예', 'russia': '러시아',
    'sweden': '스웨덴', 'norway': '노르웨이', 'denmark': '덴마크',
    'finland': '핀란드', 'iceland': '아이슬란드',
    'united arab emirates': '아랍에미리트', 'qatar': '카타르',
    'saudi arabia': '사우디아라비아', 'israel': '이스라엘', 'jordan': '요르단',
    'egypt': '이집트', 'morocco': '모로코', 'south africa': '남아프리카공화국',
    'australia': '호주', 'new zealand': '뉴질랜드',
    'south korea': '대한민국', 'korea': '대한민국', 'republic of korea': '대한민국'
  };

  /* 시/도 이름 표기 통일 (서울특별시 → 서울시, 강원특별자치도 → 강원도) */
  function canonSido(t) {
    var s = String(t == null ? '' : t).replace(/\s+/g, ' ').trim();
    if (!s) return '';
    if (SIDO_CANON[s]) return SIDO_CANON[s];
    var m = /^(.+?)(특별시|광역시|특별자치시|특별자치도|도)$/.exec(s);
    if (m && SIDO_CANON[m[1]]) return SIDO_CANON[m[1]];
    return '';
  }

  /* 도로 이름인가 (동·구 판정에서 걸러 낸다) */
  function isRoadLabel(t) {
    return /(대로|로|길)$/.test(String(t == null ? '' : t).trim());
  }

  /* 동·읍·면 이름인가 (성수2가3동 · 교2동 · 연남동 · 옥정동) */
  function isDongLabel(t) {
    var s = String(t == null ? '' : t).trim();
    if (!s || s.length > 20 || isRoadLabel(s)) return false;
    if (canonSido(s)) return false;                     // 서울시 같은 시/도
    return /(동|읍|면|리|가)$/.test(s);
  }

  /* 시·군·구 이름인가 (마포구 · 양주시 · 강릉시) */
  function isCityLabel(t) {
    var s = String(t == null ? '' : t).trim();
    if (!s || s.length > 20 || isRoadLabel(s)) return false;
    if (canonSido(s)) return false;                     // 제주도·경기도 같은 큰 단위
    return /(시|군|구)$/.test(s);
  }

  /* 저장해 둔 region 값 다듬기 — 빈 값 버리고 최대 3단계 */
  function cleanRegion(v) {
    if (!Array.isArray(v)) return [];
    var out = [];
    for (var i = 0; i < v.length && out.length < 3; i++) {
      var s = String(v[i] == null ? '' : v[i]).replace(/\s+/g, ' ').trim();
      if (s) out.push(s);
    }
    return out;
  }

  function isKoreanPlace(p) {
    if (!p) return false;
    var cc = String(p.cc || '').toLowerCase();
    if (cc) return cc === 'kr';
    var a = String(p.addr || '');
    if (!a) return false;
    var first = a.split(/[\s,]+/)[0] || '';
    if (canonSido(first)) return true;
    return /[가-힣]/.test(a) && !/[A-Za-z]{2,}/.test(a);
  }

  /* 한국 주소 문자열에서 시/도 · 시/군/구 · 동/읍/면 뽑기 */
  function krRegionFromAddr(addr, bndName) {
    var toks = String(addr == null ? '' : addr).replace(/[,()]/g, ' ').split(/\s+/).filter(Boolean);
    var sido = '', city = '', dong = '';
    for (var i = 0; i < toks.length && i < 6; i++) {
      var t = toks[i];
      var cs = canonSido(t);
      if (cs && !sido) { sido = cs; continue; }
      if (!city && isCityLabel(t)) { city = t; continue; }
      if (!dong && isDongLabel(t)) { dong = t; continue; }
    }
    if (!sido && city) sido = sidoOfDistrict(city);      // '마포구 성미산로 24' 처럼 시·도가 빠진 주소
    var bn = String(bndName == null ? '' : bndName).trim();
    if (isDongLabel(bn)) dong = bn;                     // 경계에서 받은 동네 이름이 더 정확하다
    else if (!city && isCityLabel(bn)) city = bn;
    if (!sido && city) sido = sidoOfDistrict(city);
    return { sido: sido, city: city, dong: dong };
  }

  /* 해외 주소 — 나라 › 도시 › 지구 (자리별로 나눠 둔다) */
  function foreignSlots(p) {
    var addr = String((p && p.addr) || '');
    var segs = addr.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    var cc = String((p && p.cc) || '').toLowerCase();
    var country = COUNTRY_KO[cc] || '';
    if (!country) {
      var byName = COUNTRY_NAME_KO[String((p && p.country) || '').trim().toLowerCase()];
      if (byName) country = byName;
    }
    if (!country && segs.length) {
      var last = segs[segs.length - 1];
      country = COUNTRY_NAME_KO[last.toLowerCase()] || last;
    }
    var city = String((p && p.city) || '').trim();
    if (!city) {
      for (var i = segs.length - 2; i >= 0; i--) {
        // 우편번호(34000 · 150-0002 같은 것)는 도시 이름이 아니다
        var s = segs[i].replace(/\b[0-9]{3,5}(?:-[0-9]{3,4})?\b/g, ' ').replace(/\s+/g, ' ').trim();
        if (!s || /^[0-9\s-]+$/.test(s)) continue;
        if (country && s === country) continue;
        city = s; break;
      }
    }
    var district = String((p && (p.bndName || p.district)) || '').trim();
    return {
      a: country || '',
      b: (city && city !== country) ? city : '',
      c: (district && district !== city && district !== country) ? district : ''
    };
  }

  /* 장소 하나의 지역 계층을 자리별로 (1단계 · 2단계 · 3단계) */
  function regionSlots(p) {
    if (!p) return { a: '', b: '', c: '' };
    if (!isKoreanPlace(p)) return foreignSlots(p);
    var r = krRegionFromAddr(p.addr, p.bndName);
    var a = r.sido || canonSido(p.city) || canonSido(p.bndName) || '';
    var b = r.city;
    if (!b && isCityLabel(p.city)) b = p.city;
    if (!b && isCityLabel(p.bndName)) b = p.bndName;
    var c = r.dong;
    if (!c && isDongLabel(p.bndName)) c = p.bndName;
    if (!a && b) a = sidoOfDistrict(b);             // 구·군 이름만 있으면 시·도를 채운다
    if (b && a && b === a) b = '';                  // 같은 이름이 두 번 나오지 않게
    return { a: a, b: b, c: c };
  }

  /* 장소 하나의 지역 계층 (주소·경계·국가/도시에서 계산) */
  function deriveRegion(p) {
    var s = regionSlots(p);
    return [s.a, s.b, s.c].filter(Boolean);
  }

  /* 장소의 지역 계층 — 넣어 둔 region 을 먼저 쓰고, 모자란 단계만 채운다
     (시/도가 어긋나면 주소 쪽을 믿는다 — 다른 동네로 옮겨 담은 경우) */
  function regionOfPlace(p) {
    var stored = cleanRegion(p && p.region);
    // region[0] 에 시·도 없이 구·군 이름만 저장돼 있으면(예: ['마포구', '연남동']) 시·도를 앞에 채운다
    if (stored.length && !canonSido(stored[0])) {
      var inferredSido = sidoOfDistrict(stored[0]);
      if (inferredSido) stored = [inferredSido].concat(stored.slice(0, 2));
    }
    var derived = deriveRegion(p);
    if (!stored.length) return derived;
    if (!derived.length) return stored;
    if (derived[0] && stored[0] && String(stored[0]).toLowerCase() !== String(derived[0]).toLowerCase()) {
      return derived;
    }
    var out = stored.slice();
    for (var i = out.length; i < derived.length; i++) if (derived[i]) out.push(derived[i]);
    return out;
  }

  /* ── 지역 트리 ──────────────────────────────────────────── */
  var REGION_SEP = '\u001f';        // 경로 키 구분자 (이름에 거의 나오지 않는 문자)
  var sheetMode = 'region';         // 'region' | 'all'
  var regionOpen = {};              // 펼쳐 둔 지역 경로

  /* 최상위 두 갈래 — 국내 / 해외 (한국 장소면 국내, 아니면 해외) */
  var REGION_TOPS = [
    { key: 'kr', label: '🇰🇷 국내' },
    { key: 'intl', label: '✈️ 해외' }
  ];
  var TOP_LABEL = { kr: REGION_TOPS[0].label, intl: REGION_TOPS[1].label };

  /* 대한민국 대략 경계 — 주소도 나라 코드도 없이 좌표만 있는 곳을 가려낼 때 */
  function inKoreaBounds(p) {
    var la = p ? +p.lat : NaN, lo = p ? +p.lon : NaN;
    return isFinite(la) && isFinite(lo) && la > 33 && la < 39.5 && lo > 124 && lo < 132.5;
  }

  /* 위치·지역 단서가 없는 체인점 — 지역 트리에서 ‘🏪 체인점 · 전국’ 갈래로 묶는다 */
  function isNationwideChain(p) {
    if (!p || !p.isChain) return false;
    if (hasCoords(p)) return false;
    if (String(p.addr || '').trim()) return false;
    if (chainRegionsOf(p).length) return false;          // 동네를 골라 둔 체인점은 그 동네들에 뜬다
    return !regionOfPlace(p).length;
  }

  function regionTopKey(p) {
    if (!p) return 'intl';
    if (isNationwideChain(p)) return 'chain';
    var crs = chainRegionsOf(p);
    if (crs.length) {
      for (var ci = 0; ci < crs.length; ci++) if (regionPathTopKey(crs[ci]) === 'kr') return 'kr';
      return 'intl';
    }
    var cc = String(p.cc || '').toLowerCase();
    if (cc) return cc === 'kr' ? 'kr' : 'intl';
    if (isKoreanPlace(p)) return 'kr';
    if (!String(p.addr || '').trim() && inKoreaBounds(p)) return 'kr';
    return 'intl';
  }

  function regionTopLabel(p) {
    var k = regionTopKey(p);
    return k === 'chain' ? CHAIN_TOP_LABEL : TOP_LABEL[k];
  }

  /* 최상위 라벨(‘🇰🇷 국내’ · ‘✈️ 해외’ · ‘🏪 체인점 · 전국’) → 키, 아니면 '' */
  function topKeyOfLabel(label) {
    var s = String(label == null ? '' : label).trim();
    if (s === CHAIN_TOP_LABEL) return 'chain';
    for (var i = 0; i < REGION_TOPS.length; i++) if (REGION_TOPS[i].label === s) return REGION_TOPS[i].key;
    return '';
  }

  function topIndexOf(label) {
    var s = String(label == null ? '' : label).trim();
    if (s === CHAIN_TOP_LABEL) return REGION_TOPS.length;     // 국내 · 해외 다음
    for (var i = 0; i < REGION_TOPS.length; i++) if (REGION_TOPS[i].label === s) return i;
    return 99;
  }

  function regionKey(path) { return (path || []).join(REGION_SEP); }

  function placeOrder(a, b) {
    // 📌 꼭 갈 곳(고정, pinned) → ★ 맛있었던 집(revisit) → 나머지 순으로 항상 같은 묶음 안 맨 위
    // (같은 순위끼리는 기존 정렬 — 날짜 내림차순 · 생성 시각 내림차순 그대로)
    function rank(p) {
      if (p && p.pinned) return 2;
      if (p && p.revisit) return 1;
      return 0;
    }
    var ra = rank(a), rb = rank(b);
    if (ra !== rb) return rb - ra;
    var da = a.date || '', db = b.date || '';
    if (da !== db) return db.localeCompare(da);
    return (b.createdAt || 0) - (a.createdAt || 0);
  }

  /* 장소 목록 → 지역 나무 (국내·해외 → 시/도·나라 → 시/군/구·도시 → 동네 → 장소) */
  function buildRegionTree(list) {
    var roots = [];
    function findNode(arr, label) {
      for (var i = 0; i < arr.length; i++) if (arr[i].label === label) return arr[i];
      return null;
    }
    function addPlace(full, p, top) {
      var arr = roots, walk = [];
      for (var d = 0; d < full.length; d++) {
        var label = full[d];
        walk.push(label);
        var n = findNode(arr, label);
        if (!n) {
          n = { label: label, depth: d + 1, path: walk.slice(), kids: [], places: [], count: 0, top: top };
          arr.push(n);
        }
        if (d === full.length - 1) n.places.push(p);
        arr = n.kids;
      }
    }
    (list || []).forEach(function (p) {
      if (isNationwideChain(p)) {
        addPlace([CHAIN_TOP_LABEL], p, 'chain');                   // 위치 없는 체인점은 ‘체인점 · 전국’ 아래로
        return;
      }
      var crs = chainRegionsOf(p);
      if (crs.length) {
        // 고른 동네가 있는 체인점은 선택한 모든 동네 갈래마다 보여 준다
        crs.forEach(function (rp) {
          var top = regionPathTopKey(rp);
          addPlace([TOP_LABEL[top]].concat(rp), p, top);
        });
        return;
      }
      var path = regionOfPlace(p);
      if (!path.length) path = ['지역 미정'];
      addPlace([regionTopLabel(p)].concat(path), p, regionTopKey(p));  // 국내/해외 를 맨 위에 얹는다
    });
    function countNode(n) {
      var seen = [];
      function add(p) { if (seen.indexOf(p) < 0) seen.push(p); }
      n.places.forEach(add);
      n.kids.forEach(function (k) { countNode(k).forEach(add); });
      n.count = seen.length;
      return seen;
    }
    function sortNode(arr) {
      arr.forEach(function (n) { sortNode(n.kids); });
      arr.sort(function (a, b) {
        if (b.count !== a.count) return b.count - a.count;
        return String(a.label).localeCompare(String(b.label), 'ko');
      });
    }
    roots.forEach(countNode);
    sortNode(roots);
    roots.sort(function (a, b) { return topIndexOf(a.label) - topIndexOf(b.label); });  // 국내 먼저, 해외 다음
    return roots;
  }

  function regionNodeHtml(n) {
    var key = regionKey(n.path);
    var open = !!regionOpen[key];
    var hasKids = n.kids.length > 0;
    var inner = '';
    if (hasKids) {
      inner += '<ul class="region-children" role="group"' + (open ? '' : ' hidden') + '>' +
        n.kids.map(regionNodeHtml).join('') + '</ul>';
    }
    if (n.places.length) {
      inner += '<ul class="region-places"' + (open ? '' : ' hidden') + '>' +
        n.places.slice().sort(placeOrder).map(function (p) {
          return placeRowHtml(p, { compact: true });
        }).join('') + '</ul>';
    }
    var caret = '<span class="rt-caret' + (open ? ' open' : '') + '" aria-hidden="true">' +
      '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></span>';
    return '<li class="region-node" data-depth="' + n.depth + '">' +
      '<button class="region-row" type="button" data-rk="' + esc(key) + '"' +
      ' data-depth="' + n.depth + '" aria-expanded="' + open + '">' +
      caret +
      '<span class="rt-name">' + esc(n.label) + '</span>' +
      '<span class="rt-count">' + n.count + '곳</span>' +
      '</button>' + inner + '</li>';
  }

  function regionTreeHtml(nodes) {
    if (!nodes || !nodes.length) return '';
    return '<ul class="region-tree" role="tree" aria-label="지역별 장소">' +
      nodes.map(regionNodeHtml).join('') + '</ul>';
  }

  /* 범위 탭(국내/해외)에서는 최상위 래퍼 행(🇰🇷 국내 / ✈️ 해외)을 생략하고
     그 아래 시·도·나라를 바로 최상위로 보여 준다.
     경로 키(n.path)는 래퍼를 포함한 원래 모양 그대로 두어 펼침 상태·지도 확대가
     전체 탭과 똑같이 동작한다 (화면의 단계 표시만 한 단계 당긴다). */
  function regionViewTree(nodes, scope) {
    if (scope !== 'kr' && scope !== 'intl') return nodes || [];
    var out = [];
    function cloneDown(n, depth) {
      return {
        label: n.label, depth: depth, path: n.path, top: n.top, count: n.count,
        places: n.places,
        kids: n.kids.map(function (k) { return cloneDown(k, depth + 1); })
      };
    }
    (nodes || []).forEach(function (n) {
      var tk = topKeyOfLabel(n.label);
      if (tk === scope) {
        if (n.places && n.places.length) out.push(cloneDown(n, 1));   // 래퍼에 바로 붙은 장소가 있으면(드묾) 그대로
        n.kids.forEach(function (k) { out.push(cloneDown(k, 1)); });
      } else if (tk === 'kr' || tk === 'intl') {
        return;                                   // 다른 범위 갈래는 이 탭에서 숨긴다
      } else {
        out.push(cloneDown(n, 1));                // 🏪 체인점 · 전국 등
      }
    });
    return out;
  }

  /* 한 지역(경로)에 속한 지금 보이는 장소들 — 경로 맨 앞이 국내/해외면 그 갈래부터 본다 */
  function placesInRegion(path) {
    if (!path || !path.length) return [];
    var top = topKeyOfLabel(path[0]);
    var rest = top ? path.slice(1) : path.slice();
    var want = regionKey(rest);
    return visiblePlaces().filter(function (p) {
      var crs = chainRegionsOf(p);
      if (crs.length) {
        return crs.some(function (rp) {
          if (top && regionPathTopKey(rp) !== top) return false;
          if (!want) return true;
          if (rp.length < rest.length) return false;
          return regionKey(rp.slice(0, rest.length)) === want;
        });
      }
      if (top && regionTopKey(p) !== top) return false;
      if (!want) return true;                    // 국내/해외 자체 — 그 갈래의 모든 곳
      var r = regionOfPlace(p);
      if (!r.length) r = ['지역 미정'];
      if (r.length < rest.length) return false;
      return regionKey(r.slice(0, rest.length)) === want;
    });
  }

  /* 펼친 지역이 보이도록 지도 확대·이동 (경계 도형이 있으면 함께) */
  function regionFitPoints(list, path) {
    var pts = [];
    var wantKey = '';
    if (path && path.length) {
      var t = topKeyOfLabel(path[0]);
      var rest = t ? path.slice(1) : path.slice();
      if (rest.length) wantKey = regionKey(rest);
    }
    (list || []).forEach(function (p) {
      if (hasCoords(p)) pts.push([p.lat, p.lon]);
      if (p.boundaryId) pushGeomPoints(pts, readBoundaryGeom(p.boundaryId));
      if (!p.isChain) return;
      chainRegionsOf(p).forEach(function (rp) {
        if (wantKey) {
          var rk = regionKey(rp);
          if (rk !== wantKey && rk.indexOf(wantKey + REGION_SEP) !== 0) return;
        }
        var id = chainRegionCacheGet(rp);
        var g = id ? readBoundaryGeom(id) : null;
        if (g) { pushGeomPoints(pts, g); return; }
        var m = id ? bmeta[id] : null;
        if (m && typeof m.lat === 'number' && typeof m.lon === 'number') pts.push([m.lat, m.lon]);
      });
    });
    return pts;
  }

  function mapFitPadding() {
    var pad = 34, top = pad, bottom = pad;
    var sheet = $('#sheet');
    if (sheet && sheetExpanded) {
      var h = sheet.getBoundingClientRect().height || 0;
      // 펼쳐지는 중(전환 0.28초)이면 다 펼쳐질 높이로 계산한다
      var winH = (typeof window !== 'undefined' && window.innerHeight) || 0;
      var full = Math.min(winH * 0.62, 560);
      if (winH && h < full) h = full;
      if (h > 0) bottom = Math.round(h) + 12;      // 시트 위쪽 보이는 지도 안에 맞춘다
    }
    return { paddingTopLeft: [pad, top], paddingBottomRight: [pad, bottom] };
  }

  function fitToRegion(list, path, extra) {
    if (!map || !list || !list.length) return false;
    var pts = regionFitPoints(list, path);
    if (!pts.length) return false;
    var b = L.latLngBounds(pts);
    if (!b || (b.isValid && !b.isValid())) return false;
    var opt = Object.assign({ maxZoom: list.length > 1 ? 15 : 16, duration: 0.85 }, mapFitPadding(), extra || {});
    try {
      if (typeof map.flyToBounds === 'function') map.flyToBounds(b, opt);
      else if (typeof map.fitBounds === 'function') map.fitBounds(b, opt);
      else return false;
    } catch (e) { return false; }
    return true;
  }

  /* 지역 행 펼치기/접기 — 지도는 펼칠 때만 움직인다 */
  function toggleRegionRow(btn) {
    if (!btn) return false;
    var key = btn.getAttribute('data-rk') || '';
    var li = btn.parentNode;
    var subs = [];
    for (var i = 0; li && i < li.children.length; i++) {
      var c = li.children[i];
      if (c.className && /(^|\s)region-(children|places)(\s|$)/.test(c.className)) subs.push(c);
    }
    if (!subs.length) return false;
    var open = !regionOpen[key];
    if (open) regionOpen[key] = true; else delete regionOpen[key];
    subs.forEach(function (el) {
      if (open) el.removeAttribute('hidden'); else el.setAttribute('hidden', '');
    });
    btn.setAttribute('aria-expanded', String(open));
    var caret = btn.querySelector('.rt-caret');
    if (caret) caret.classList.toggle('open', open);
    if (open) {
      if (!sheetExpanded) setSheet(true);            // 지도가 줄어도 목록은 보이게
      var kp = key.split(REGION_SEP);
      fitToRegion(placesInRegion(kp), kp);
    }
    return open;
  }

  /* 새로 담은 곳이 바로 보이도록 그 지역을 펼쳐 둔다 (국내/해외부터) */
  function openRegionPath(p) {
    if (!p) return;
    var paths;
    if (isNationwideChain(p)) paths = [[CHAIN_TOP_LABEL]];
    else {
      var crs = chainRegionsOf(p);
      if (crs.length) {
        paths = crs.map(function (rp) { return [regionPathTopLabel(rp)].concat(rp); });
      } else {
        var path = regionOfPlace(p);
        paths = [[regionTopLabel(p)].concat(path.length ? path : ['지역 미정'])];
      }
    }
    paths.forEach(function (full) {
      for (var d = 1; d <= full.length; d++) regionOpen[regionKey(full.slice(0, d))] = true;
    });
  }

  function setSheetMode(mode) {
    var m = mode === 'all' ? 'all' : 'region';
    if (m === sheetMode) return;
    sheetMode = m;
    renderSheet();
  }

  function renderSheetMode() {
    $$('[data-sheet-mode]').forEach(function (b) {
      var on = b.getAttribute('data-sheet-mode') === sheetMode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
  }

  /* ============================================================
     6.6 도장깨기 진행률 — 국내 시·도 / 해외 나라 도장
     ------------------------------------------------------------
     · 담아 둔 장소 전체(state.places)를 기준으로 센다
       — 다녀온/가고 싶은 · 유형 필터와 상관없이 도장 현황은 그대로 보여 준다
     · 한 나라(시·도)에 다녀온 곳과 가고 싶은 곳이 섞여 있으면
       ‘다녀옴’으로 한 번만 센다 (가고 싶은 나라로 중복 계산 안 함)
     · 누르면 그 나라 · 시·도의 장소들로 지도가 확대된다(flyToBounds)
     ============================================================ */
  var KR_SIDO_TOTAL = 17;          // 서울·부산·대구·인천·광주·대전·울산·세종 + 9개 도(제주 포함)

  /* 해외 장소의 나라 이름 (지역 계층 → cc → country 순서) */
  function stampCountryOf(p) {
    var r = regionOfPlace(p);
    if (r.length && r[0]) return r[0];
    var cc = String((p && p.cc) || '').toLowerCase();
    if (COUNTRY_KO[cc]) return COUNTRY_KO[cc];
    var cn = String((p && p.country) || '').trim();
    if (cn) return COUNTRY_NAME_KO[cn.toLowerCase()] || cn;
    return '지역 미정';
  }

  /* 국내 장소의 시/도 이름 (지역 계층 → city 순서, 없으면 '') — 시·도가 아니면 칩으로 올리지 않는다 */
  function stampSidoOf(p) {
    var r = regionOfPlace(p);
    var name = (r.length && r[0]) ? r[0] : '';
    if (!name) name = canonSido(p && p.city) || '';
    if (!name) return '';
    return canonSido(name) || sidoOfDistrict(name) || '';
  }

  /* 국내 동네 키 — 시·도 › 시/군/구 › 동까지 붙여 하나로 센다 */
  function stampDongKey(p) {
    var r = regionOfPlace(p);
    return r.length ? r.join(REGION_SEP) : '';
  }

  /* 해외 도시 키 — 나라 › 도시 */
  function stampCityKey(p) {
    var r = regionOfPlace(p);
    var country = stampCountryOf(p);
    var city = (r.length > 1 && r[1]) ? r[1] : String((p && p.city) || '').trim();
    if (!city) city = country;
    return country + REGION_SEP + city;
  }

  function computeStamp(scope) {
    scope = (scope === 'kr' || scope === 'intl') ? scope : 'all';
    var places = state.places || [];
    var out = {
      scope: scope,
      total: places.length,
      visited: 0,
      wish: 0,
      kr: {
        places: 0, visitedPlaces: 0, wishPlaces: 0,
        sido: [], visitedSido: [], wishSido: [],
        visitedSidoCount: 0, wishSidoCount: 0,
        visitedDongCount: 0, totalSido: KR_SIDO_TOTAL
      },
      intl: {
        places: 0, visitedPlaces: 0, wishPlaces: 0,
        countries: [], visitedCountries: [], wishCountries: [],
        visitedCountryCount: 0, wishCountryCount: 0, totalCountries: 0,
        visitedCityCount: 0
      },
      chain: 0                                          // 위치 없는 체인점 — 도장 숫자에는 넣지 않는다
    };
    var sidoMap = {}, countryMap = {}, dongs = {}, cities = {};

    function bump(mapObj, key, visited) {
      if (!key) return;
      var g = mapObj[key] || (mapObj[key] = { name: key, visited: false, wish: false, count: 0 });
      g.count++;
      if (visited) g.visited = true; else g.wish = true;
    }

    places.forEach(function (p) {
      var visited = p.category === 'visited';
      if (visited) out.visited++; else out.wish++;
      if (p.isChain && !hasCoords(p)) { out.chain++; return; }   // 위치 없는 체인점은 시·도 · 나라 도장에 넣지 않는다
      if (regionTopKey(p) === 'chain') { out.chain++; return; }
      if (regionTopKey(p) === 'kr') {
        out.kr.places++;
        if (visited) out.kr.visitedPlaces++; else out.kr.wishPlaces++;
        var sido = stampSidoOf(p);
        bump(sidoMap, sido || '지역 미정', visited);
        if (visited) {
          var dk = stampDongKey(p);
          if (dk) dongs[dk] = true;
        }
      } else {
        out.intl.places++;
        if (visited) out.intl.visitedPlaces++; else out.intl.wishPlaces++;
        var country = stampCountryOf(p);
        bump(countryMap, country, visited);
        if (visited) {
          var ck = stampCityKey(p);
          if (ck) cities[ck] = true;
        }
      }
    });

    function groups(mapObj) {
      return Object.keys(mapObj).map(function (k) { return mapObj[k]; }).sort(function (a, b) {
        if (a.visited !== b.visited) return a.visited ? -1 : 1;       // 다녀온 곳 먼저
        if (b.count !== a.count) return b.count - a.count;
        return String(a.name).localeCompare(String(b.name), 'ko');
      });
    }

    out.kr.sido = groups(sidoMap);
    out.kr.sido.forEach(function (g) {
      if (g.name === '지역 미정') return;                              // 17개 시·도에 넣지 않는다
      if (g.visited) out.kr.visitedSido.push(g.name);
      else if (g.wish) out.kr.wishSido.push(g.name);
    });
    out.kr.visitedSidoCount = out.kr.visitedSido.length;
    out.kr.wishSidoCount = out.kr.wishSido.length;
    out.kr.visitedDongCount = Object.keys(dongs).length;

    out.intl.countries = groups(countryMap);
    out.intl.countries.forEach(function (g) {
      if (g.name === '지역 미정') return;
      if (g.visited) out.intl.visitedCountries.push(g.name);
      else if (g.wish) out.intl.wishCountries.push(g.name);
    });
    out.intl.visitedCountryCount = out.intl.visitedCountries.length;
    out.intl.wishCountryCount = out.intl.wishCountries.length;
    out.intl.totalCountries = out.intl.visitedCountryCount + out.intl.wishCountryCount;
    out.intl.visitedCityCount = Object.keys(cities).length;
    return out;
  }

  function stampBarHtml(done, total) {
    var pct = total > 0 ? Math.max(0, Math.min(100, Math.round(done / total * 100))) : 0;
    return '<div class="stamp-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"' +
      ' aria-valuenow="' + pct + '" aria-label="도장깨기 진행률">' +
      '<span class="stamp-fill" style="width:' + pct + '%"></span></div>';
  }

  function stampChipHtml(kind, g) {
    var cls = g.visited ? 'visited' : 'wish';
    var attr = kind === 'kr' ? ' data-stamp-kr="' : ' data-stamp-country="';
    var mark = g.visited ? '✓ ' : '';
    var arrow = g.visited ? '다녀온 ' : '가고 싶은 ';
    return '<button class="stamp-chip ' + cls + '" type="button"' + attr + esc(g.name) + '"' +
      ' aria-label="' + esc(arrow + g.name + ' — 눌러서 지도에서 보기') + '">' +
      '<b>' + mark + esc(g.name) + '</b><i>' + g.count + '</i></button>';
  }

  function stampCardHtml(st) {
    if (st.scope === 'kr') {
      var k = st.kr;
      var chips = k.sido.map(function (g) { return stampChipHtml('kr', g); }).join('');
      var head = '<div class="stamp-head"><span class="stamp-title">🇰🇷 국내 도장깨기</span>' +
        '<span class="stamp-sub">다녀온 시·도 <b>' + k.visitedSidoCount + '</b> / ' + k.totalSido + '</span></div>';
      var meta = '<div class="stamp-meta"><span>다녀온 동네 <b>' + k.visitedDongCount + '</b>곳</span>' +
        '<span>가고 싶은 시·도 <b>' + k.wishSidoCount + '</b></span></div>';
      var body = k.places
        ? '<div class="stamp-chips">' + chips + '</div>'
        : '<div class="stamp-empty">국내 시·도 ' + k.visitedSidoCount + ' / ' + k.totalSido +
          ' · 아직 국내에 담은 곳이 없어요</div>';
      return head + stampBarHtml(k.visitedSidoCount, k.totalSido) + meta + body;
    }
    if (st.scope === 'intl') {
      var i = st.intl;
      var chips2 = i.countries.map(function (g) { return stampChipHtml('intl', g); }).join('');
      var head2 = '<div class="stamp-head"><span class="stamp-title">✈️ 해외 도장깨기</span>' +
        '<span class="stamp-sub">다녀온 나라 <b>' + i.visitedCountryCount + '</b> · 가고 싶은 나라 <b>' +
        i.wishCountryCount + '</b></span></div>';
      var meta2 = '<div class="stamp-meta"><span>다녀온 도시 <b>' + i.visitedCityCount + '</b>곳</span>' +
        '<span>도장 <b>' + i.visitedCountryCount + '</b> / <b>' + i.totalCountries + '</b>개국</span></div>';
      var body2 = i.places
        ? '<div class="stamp-chips">' + chips2 + '</div>'
        : '<div class="stamp-empty">다녀온 나라 0 · 가고 싶은 나라 0 — 아직 해외에 담은 곳이 없어요</div>';
      return head2 + stampBarHtml(i.visitedCountryCount, i.totalCountries) + meta2 + body2;
    }
    /* 전체 — 다녀온 곳 / 저장한 곳 + 국내·해외 요약 */
    var head3 = '<div class="stamp-head"><span class="stamp-title">🏅 도장깨기</span>' +
      '<span class="stamp-sub">다녀온 곳 <b>' + st.visited + '</b> / 저장한 곳 <b>' + st.total + '</b></span></div>';
    var meta3 = '<div class="stamp-meta">' +
      '<span>🇰🇷 시·도 <b>' + st.kr.visitedSidoCount + '</b> / ' + KR_SIDO_TOTAL + '</span>' +
      '<span>✈️ 다녀온 나라 <b>' + st.intl.visitedCountryCount + '</b> · 가고 싶은 나라 <b>' +
      st.intl.wishCountryCount + '</b></span></div>';
    var hint3 = st.total ? '' : '<div class="stamp-empty">아직 모은 도장이 없어요 — 첫 장소를 담아 보세요</div>';
    return head3 + stampBarHtml(st.visited, st.total) + meta3 + hint3;
  }

  function renderStamp() {
    var box = $('#stamp-card');
    if (!box) return;
    var st = computeStamp(filterScope);
    box.setAttribute('data-scope', st.scope);
    box.innerHTML = stampCardHtml(st);
  }

  /* 도장 칩이 가리키는 장소들 — 그 나라 · 시·도의 담은 곳 전부 */
  function stampPlaces(kind, name) {
    var want = String(name == null ? '' : name);
    return (state.places || []).filter(function (p) {
      if (p.isChain && !hasCoords(p)) return false;
      if (kind === 'kr') return regionTopKey(p) === 'kr' && (stampSidoOf(p) || '지역 미정') === want;
      return regionTopKey(p) === 'intl' && stampCountryOf(p) === want;
    });
  }

  function flyToStamp(kind, name) {
    var list = stampPlaces(kind, name);
    if (!list.length) return false;
    selectedId = null;
    renderMarkers();
    return fitToRegion(list);
  }

  function placeRowHtml(p, opts) {
    var t = TYPES[p.type] || TYPES.other;
    var isWish = p.category === 'wish';
    var meta = [t.label];
    if (!(opts && opts.compact)) {          // 지역 나무 안에서는 동네가 이미 위에 있다
      if (p.city) meta.push(p.city);
      else if (p.bndName) meta.push(p.bndName);
    }
    if (p.date && !isWish) meta.push(fmtDay(p.date));
    var st = p.rating ? '<span class="pr-stars">' + stars(p.rating) + '</span>' : '';
    var lkMark = safeLink(p.link)
      ? '<span class="pr-link" title="참고 링크 있음" aria-label="참고 링크 있음">' +
          '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.6 13.4a4.5 4.5 0 0 0 6.4 0l1.9-1.9a4.5 4.5 0 0 0-6.4-6.4l-1.1 1.1"/>' +
          '<path d="M13.4 10.6a4.5 4.5 0 0 0-6.4 0l-1.9 1.9a4.5 4.5 0 0 0 6.4 6.4l1.1-1.1"/></svg></span>'
      : '';
    /* v1.1.26 별표 줄(.pr-star, 40px 고정 슬롯)에는 별표만 — 가고 싶은 곳은 빈 슬롯으로 두어
       전체·지역별 모두 ☆/★ 버튼의 X좌표가 0px 일렬로 맞는다.
       고정(꼭 갈 곳) 표시는 고정된 곳만 가게 이름 바로 옆에 작은 흑백 압정(pin-ico)으로 붙는다. */
    var slotBtn = isWish
      ? '<span class="pr-star pr-star-empty" aria-hidden="true"></span>'
      : '<button class="pr-star' + (p.revisit ? ' on' : '') + '" type="button" data-star-toggle="' + esc(p.id) + '"' +
          ' aria-pressed="' + (p.revisit ? 'true' : 'false') + '"' +
          ' aria-label="' + (p.revisit ? '맛있었던 집 별표 빼기' : '맛있었던 집으로 별표') + '">' +
          (p.revisit ? '★' : '☆') + '</button>';
    return '<li class="place-row' + (isWish ? ' is-wish' : '') + '" data-id="' + esc(p.id) + '">' +
      '<div class="pr-emoji">' + t.emoji + '</div>' +
      '<div class="pr-main"><div class="pr-name">' +
      '<span class="pr-name-text">' + esc(p.name) + '</span>' +
      (p.pinned ? pinIcoSvg() : '') + '</div>' +
      '<div class="pr-meta">' +
      (p.revisit ? '<span class="pr-revisit">★ 맛있었던 집</span> ' : '') +
      (p.isChain ? '<span class="pr-chain">🏪 체인점</span> ' : '') +
      (p.type === 'restaurant' && p.cuisine ? '<span class="pr-cuisine">' + esc(p.cuisine) + '</span> ' : '') +
      esc(meta.join(' · ')) + '</div></div>' +
      slotBtn +
      '<div class="pr-side">' + lkMark + st +
      '<span class="pr-badge">' + (isWish ? '가고 싶은' : '다녀온') + '</span></div>' +
      '</li>';
  }

  /* 📌 꼭 갈 곳 고정 토글 — 저장하고 목록·지역 트리 맨 위로 바로 다시 정렬한다 */
  function togglePlacePin(id) {
    var p = findPlaceById(id);
    if (!p) return false;
    if (p.pinned) delete p.pinned; else p.pinned = true;
    p.updatedAt = Date.now();
    saveState();
    renderFilters();
    renderSheet();
    if (filterPinned) { renderMap(); fitScopeView(); }
    refreshDetailIfOpen();
    toast(p.pinned ? '꼭 갈 곳으로 고정했어요' : '꼭 갈 곳 고정을 풀었어요', 1800);
    return !!p.pinned;
  }

  /* ── ★ 맛있었던 집 (place.revisit) ─────────────────────────
     · 다녀온 곳 중 “맛있었던 집”을 ★ 별표로 탭 한 번에 표시한다
     · 추천해 주거나 공유하기 좋게 목록을 깔끔한 글로 만들어 복사·공유한다 */
  function togglePlaceRevisit(id) {
    var p = findPlaceById(id);
    if (!p) return false;
    if (p.category !== 'visited') return false;              // 맛있었던 집은 다녀온 곳에만
    if (p.revisit) delete p.revisit; else p.revisit = true;
    p.updatedAt = Date.now();
    saveState();
    renderFilters();
    renderSheet();
    if (filterRevisit) { renderMap(); fitScopeView(); }
    refreshDetailIfOpen();
    toast(p.revisit ? '★ 맛있었던 집에 담았어요' : '맛있었던 집 별표를 뺐어요', 1800);
    return !!p.revisit;
  }

  /* 추천 장소 한 곳의 지역 표시 — 국내·해외 모두 앞의 두 단계 (예: 강원도 횡성군 · 프랑스 몽펠리에) */
  function revisitRegionText(p) {
    var r = regionOfPlace(p);
    if (r.length >= 2) return r[0] + ' ' + r[1];
    return r[0] || '';
  }

  /* 추천 장소 한 곳의 공유용 줄들 (번호는 1부터) */
  function revisitSharePlaceLines(p, num) {
    var t = TYPES[p.type] || TYPES.other;
    var kind = (p.type === 'restaurant' && p.cuisine) ? p.cuisine : t.label;
    var parts = [revisitRegionText(p), kind].filter(Boolean);
    var lines = [num + '. ' + p.name + (parts.length ? ' (' + parts.join(' · ') + ')' : '')];
    var st = starredMenusOf(p);
    if (st.length) lines.push('   - 추천 메뉴: ★ ' + st.join(', '));
    if (p.memo) lines.push('   - 메모: ' + String(p.memo).replace(/\s*\n\s*/g, ' ').trim());
    return lines;
  }

  /* 맛있었던 집 추천 목록 공유 텍스트 — 헤더 + 번호 매긴 장소들 */
  function revisitShareText(list) {
    var arr = (list || []).filter(Boolean);
    var lines = ['★ 내 맛있었던 집 추천 (' + arr.length + '곳)', ''];
    arr.forEach(function (p, i) {
      lines = lines.concat(revisitSharePlaceLines(p, i + 1));
      if (i < arr.length - 1) lines.push('');
    });
    return lines.join('\n').replace(/\s+$/, '');
  }

  /* textarea + execCommand('copy') 폴백 */
  function legacyCopyText(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '0';
      ta.style.left = '0';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      try { ta.focus(); ta.select(); ta.setSelectionRange(0, ta.value.length); } catch (e) {}
      var ok = false;
      try { ok = !!document.execCommand('copy'); } catch (e2) { ok = false; }
      if (ta.parentNode) ta.parentNode.removeChild(ta);
      return ok;
    } catch (e3) { return false; }
  }

  /* 복사 — clipboard API 우선, 안 되면 textarea + execCommand 폴백 */
  function copyRecommendText(text) {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacyCopyText(text); });
      }
    } catch (e) {}
    return Promise.resolve(legacyCopyText(text));
  }

  /* 공유 시트(navigator.share) → 실패·미지원이면 복사 폴백 + 토스트 안내 */
  function shareRecommendText(text, copyOkMsg, shareOkMsg) {
    var doCopy = function () {
      return copyRecommendText(text).then(function (ok) {
        toast(ok ? copyOkMsg : '복사하지 못했어요. 길게 눌러 복사해 주세요.', ok ? 2200 : 3200);
        return ok;
      });
    };
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        return Promise.resolve(navigator.share({ title: '★ 내 맛있었던 집 추천', text: text })).then(function () {
          toast(shareOkMsg || '공유했어요', 1800);
          return true;
        }, function (err) {
          if (err && err.name === 'AbortError') return false;   // 사용자가 공유를 취소
          return doCopy();                                       // 공유 실패 → 복사 폴백
        });
      }
    } catch (e) {}
    return doCopy();
  }

  /* 현재 필터를 모두 통과한 맛있었던 집 목록 (★ 맛있었던 집 필터를 켰을 때) */
  function currentRevisitList() {
    return visiblePlaces().slice().sort(placeOrder);
  }

  function revisitShareBarHtml(list) {
    return '<div class="revisit-share-bar">' +
      '<button class="revisit-share-btn" type="button" data-revisit-share="1" aria-label="맛있었던 집 추천 목록 공유·복사">' +
        '<span class="rs-ico" aria-hidden="true">📤</span>추천 목록 공유' +
        '<span class="rs-sub">' + (list ? list.length + '곳' : '') + ' · 복사해서 누구에게든 보내요</span>' +
      '</button>' +
    '</div>';
  }

  /* 목록 상단 ‘추천 목록 공유’ 버튼 */
  function shareRevisitList() {
    var list = currentRevisitList();
    if (!list.length) { toast('공유할 맛있었던 집이 없어요'); return ''; }
    var text = revisitShareText(list);
    shareRecommendText(text, '★ 내 맛있었던 집 추천 ' + list.length + '곳을 복사했어요', '맛있었던 집 추천 목록을 공유했어요');
    return text;
  }

  /* 장소 상세의 ‘공유’ 버튼 — 그 장소 한 곳만 */
  function sharePlaceFromDetail(p) {
    if (!p) return '';
    var text = revisitShareText([p]);
    shareRecommendText(text, '‘' + shortName(p.name) + '’ 추천을 복사했어요', '추천을 공유했어요');
    return text;
  }

  function emptyListHtml() {
    if (!state.places.length) {
      return '<div class="empty-list"><b>아직 담은 곳이 없어요</b>' +
        '아래 + 버튼으로 다녀온 곳이나<br>가고 싶은 곳을 추가해 보세요.<br><br>' +
        '지도에는 동·도시 단위로<br>경계가 색칠돼요.</div>';
    }
    return '<div class="empty-list"><b>조건에 맞는 곳이 없어요</b>위쪽 필터를 ‘전체’로 바꿔 보세요.</div>';
  }

  function renderSheet() {
    var list = $('#place-list');
    if (!list) return;
    var vis = visiblePlaces().slice().sort(placeOrder);
    var title = filterChain ? '🏪 체인점'
      : filterPinned ? '꼭 갈 곳'
      : filterRevisit ? '★ 맛있었던 집'
      : filterCat === 'visited' ? '다녀온 곳'
      : filterCat === 'wish' ? '가고 싶은 곳' : '내 장소';
    var titleEl = $('#sheet-title');
    if (titleEl) titleEl.textContent = title;
    var countEl = $('#sheet-count');
    if (countEl) countEl.textContent = vis.length + '곳';
    if (!vis.length) list.innerHTML = emptyListHtml();
    else {
      // ★ 맛있었던 집 필터를 켰을 때 — 리스트 맨 위에 추천 목록 공유 버튼
      var shareBar = filterRevisit ? revisitShareBarHtml(vis) : '';
      if (sheetMode === 'all') list.innerHTML = shareBar + vis.map(placeRowHtml).join('');
      else list.innerHTML = shareBar + regionTreeHtml(regionViewTree(buildRegionTree(vis), filterScope));
    }
    renderSheetMode();
    renderStamp();
    renderBrand();
  }

  function setSheet(expanded) {
    sheetExpanded = !!expanded;
    var sheet = $('#sheet');
    if (!sheet) return;
    sheet.classList.toggle('expanded', sheetExpanded);
    var fab = $('#fab-add');
    if (fab) fab.classList.toggle('dim', sheetExpanded);
    var grip = $('#sheet-grip');
    if (grip) grip.setAttribute('aria-label', sheetExpanded ? '목록 접기' : '목록 펼치기');
  }

  function bindSheet() {
    var grip = $('#sheet-grip');
    var sheet = $('#sheet');
    if (!grip || !sheet) return;
    var startY = 0, startH = 0, dragging = false, moved = false;

    grip.addEventListener('pointerdown', function (e) {
      dragging = true; moved = false;
      startY = e.clientY;
      startH = sheet.getBoundingClientRect().height;
      sheet.classList.add('dragging');
      try { grip.setPointerCapture(e.pointerId); } catch (err) {}
    });

    grip.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var dy = startY - e.clientY;
      if (Math.abs(dy) > 6) moved = true;
      var max = Math.min(window.innerHeight * 0.62, 560);
      var h = Math.max(74, Math.min(max, startH + dy));
      sheet.style.height = h + 'px';
    });

    function end() {
      if (!dragging) return;
      dragging = false;
      sheet.classList.remove('dragging');
      var h = sheet.getBoundingClientRect().height;
      sheet.style.height = '';
      setSheet(h > 150);
    }
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);

    grip.addEventListener('click', function () {
      if (moved) { moved = false; return; }
      setSheet(!sheetExpanded);
    });
    grip.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSheet(!sheetExpanded); }
    });
  }

  /* ============================================================
     7. 장소 편집기
     ============================================================ */
  function blankDraft() {
    return {
      id: null, name: '', lat: null, lon: null,
      type: 'restaurant', category: 'wish',
      date: '', rating: 0, memo: '', link: '',
      menus: [], menuInput: '', starredMenus: [],
      pinned: false, revisit: false, cuisine: '', isChain: false, chainNote: '',
      chainRegions: [], regionInput: '',
      boundaryId: null, bndName: '', bndLevel: '',
      addr: '', country: '', cc: '', city: '', candidates: null, addrObj: null
    };
  }

  function openEditor(place) {
    if (place) {
      var edMenus = Array.isArray(place.menus) ? cleanMenuList(place.menus) : [];
      draft = {
        id: place.id, name: place.name || '', lat: place.lat, lon: place.lon,
        type: place.type || 'restaurant', category: place.category || 'visited',
        date: place.date || '', rating: place.rating || 0, memo: place.memo || '',
        link: place.link || '',
        menus: edMenus, menuInput: '',
        starredMenus: cleanStarredMenus(place.starredMenus, edMenus),
        pinned: !!place.pinned, revisit: !!place.revisit, cuisine: place.cuisine || '',
        isChain: !!place.isChain, chainNote: place.chainNote || '',
        chainRegions: cleanChainRegions(place.chainRegions), regionInput: '',
        boundaryId: place.boundaryId || null,
        bndName: place.bndName || '', bndLevel: place.bndLevel || '',
        addr: place.addr || '', country: place.country || '',
        cc: place.cc || '', city: place.city || '', candidates: null, addrObj: null
      };
    } else {
      draft = blankDraft();
      if (filterCat !== 'all') draft.category = filterCat;
      if (filterType !== 'all') draft.type = filterType;
      if (draft.category === 'visited') draft.date = todayISO();
    }
    resolveSeq++; searchSeq++;
    searchList = [];
    autoName = '';
    searchParsed = null;
    bndLoading = false; bndError = false;
    renderEditor();
  }

  function closeEditor() {
    resolveSeq++; searchSeq++;
    var root = $('#modal-root');
    if (root) root.innerHTML = '';
    draft = null;
    searchList = [];
    searchParsed = null;
    bndLoading = false; bndError = false;
    if (pickMode) cancelPick();
  }

  function locLineHtml() {
    if (!draft || draft.lat == null) {
      if (draft && draft.isChain) return '<span class="dot"></span>체인점 · 위치는 비워 두어도 돼요';
      return '<span class="dot"></span>아직 위치를 정하지 않았어요';
    }
    var txt = draft.addr || (draft.lat.toFixed(4) + ', ' + draft.lon.toFixed(4));
    return '<span class="dot"></span>' + esc(txt);
  }

  function bndLineHtml() {
    if (!draft || draft.lat == null) return '';
    if (bndLoading) {
      return '<span class="bnd-loading"><span class="spinner"></span>경계 찾는 중…</span>';
    }
    if (draft.boundaryId) {
      return '<span class="bnd-chip">' + esc(draft.bndName || '경계') +
        '<span class="lv">' + esc(LEVEL_LABEL[draft.bndLevel] || draft.bndLevel || '') + '</span></span>' +
        '<button class="link-btn" type="button" data-e="bnd-change">변경</button>';
    }
    if (bndError) {
      return '<span class="bnd-warn">경계를 찾지 못했어요</span>' +
        '<button class="link-btn" type="button" data-e="bnd-retry">다시 찾기</button>';
    }
    return '<button class="link-btn" type="button" data-e="bnd-retry">경계 찾기</button>';
  }

  function refreshBnd() {
    var el = $('#e-bnd');
    if (el) el.innerHTML = bndLineHtml();
  }

  /* 에디터의 링크 입력 아래 안내 — 입력하는 대로 미리 보기 */
  function linkHintHtml(raw) {
    var v = String(raw == null ? '' : raw).trim();
    if (!v) {
      return '<span class="lk-hint">붙여 넣어 두면 상세 화면에서 바로 열 수 있어요.</span>';
    }
    var n = normalizeLink(v);
    if (!n) {
      return '<span class="lk-hint is-bad">http:// · https:// 주소만 저장할 수 있어요.</span>';
    }
    var info = linkInfo(n);
    return '<span class="lk-hint is-ok">' + info.icon + ' ' + esc(linkOpenLabel(info)) +
      ' · ' + esc(linkHostPath(n)) + '</span>';
  }

  function starsEditorHtml() {
    var html = '';
    for (var i = 1; i <= 5; i++) {
      html += '<button class="star' + (draft.rating >= i ? ' on' : '') +
        '" type="button" data-star="' + i + '" aria-label="별점 ' + i + '">★</button>';
    }
    if (draft.rating) {
      html += '<button class="clear" type="button" data-star="0">지우기</button>';
    }
    return html;
  }

  /* 에디터·상세의 ‘꼭 갈 곳’ 고정 토글 (가고 싶은 곳) — 작은 흑백 압정 SVG + 글자 */
  function pinChipInner(on) {
    return pinIcoSvg() + '<span>' + (on ? '고정됨' : '꼭 갈 곳으로 고정') + '</span>';
  }
  function pinToggleHtml() {
    var on = !!(draft && draft.pinned);
    return '<button class="chip pin-chip" type="button" data-e="pin" aria-pressed="' + on + '">' +
      pinChipInner(on) + '</button>';
  }
  function refreshPinChip() {
    var modal = $('#editor-modal');
    if (!modal || !draft) return;
    var btn = modal.querySelector('[data-e="pin"]');
    if (btn) {
      btn.setAttribute('aria-pressed', String(!!draft.pinned));
      btn.innerHTML = pinChipInner(!!draft.pinned);
    }
    var field = $('#e-pin-field');
    if (field) { if (draft.category === 'wish') field.removeAttribute('hidden'); else field.setAttribute('hidden', ''); }
  }

  /* 에디터·상세의 ‘★ 맛있었던 집’ 별표 토글 — 다녀온 곳일 때만 보인다 (값은 draft 에 유지) */
  function revisitChipInner(on) {
    return '<span class="c-emoji">' + (on ? '★' : '☆') + '</span> 맛있었던 집';
  }
  function revisitToggleHtml() {
    var on = !!(draft && draft.revisit);
    return '<button class="chip revisit-chip" type="button" data-e="revisit" aria-pressed="' + on + '">' +
      revisitChipInner(on) + '</button>';
  }
  function refreshRevisitChip() {
    var modal = $('#editor-modal');
    if (!modal || !draft) return;
    var btn = modal.querySelector('[data-e="revisit"]');
    if (btn) {
      btn.setAttribute('aria-pressed', String(!!draft.revisit));
      btn.innerHTML = revisitChipInner(!!draft.revisit);
    }
    var field = $('#e-revisit-field');
    if (field) { if (draft.category === 'visited') field.removeAttribute('hidden'); else field.setAttribute('hidden', ''); }
  }

  /* 에디터의 ‘🏪 체인점 (여러 지점)’ 토글 — 켜면 주소·좌표 없이도 저장된다 */
  function chainChipInner(on) {
    return '<span class="c-emoji">🏪</span>체인점 (여러 지점)' + (on ? ' ✓' : '');
  }
  function chainToggleHtml() {
    var on = !!(draft && draft.isChain);
    return '<button class="chip chain-chip" type="button" data-e="chain" aria-pressed="' + on + '">' +
      chainChipInner(on) + '</button>';
  }
  function refreshChainChip() {
    var modal = $('#editor-modal');
    if (!modal || !draft) return;
    var btn = modal.querySelector('[data-e="chain"]');
    var on = !!draft.isChain;
    if (btn) {
      btn.setAttribute('aria-pressed', String(on));
      btn.innerHTML = chainChipInner(on);
    }
    var rwrap = $('#e-chain-region-wrap');
    if (rwrap) { if (on) rwrap.removeAttribute('hidden'); else rwrap.setAttribute('hidden', ''); }
    var loc = $('#e-loc');
    if (loc) loc.innerHTML = locLineHtml();
  }

  /* ── 에디터의 ‘있는 동네 (여러 곳 선택)’ 칸 ──────────────────
     · 이미 저장된 장소들이 있는 동네를 빠른 선택 칩으로 보여 줘 탭 한 번으로 추가/해제
     · 자유 입력칸에 ‘서울 강남구, 서울 마포구 연남동’ 처럼 쉼표로 여러 개를 넣을 수 있다 */
  function chainRegionLabel(path) { return (path || []).join(' › '); }
  function chainRegionChipsHtml() {
    var list = (draft && Array.isArray(draft.chainRegions)) ? draft.chainRegions : [];
    return list.map(function (path, i) {
      var label = chainRegionLabel(path);
      return '<button class="menu-chip region-chip" type="button" data-chain-region-remove="' + i + '" aria-label="' + esc(label) + ' 동네 빼기">' +
        '<span>' + esc(label) + '</span><span class="mc-x" aria-hidden="true">×</span></button>';
    }).join('');
  }
  function quickChainRegionPaths() {
    var out = [], seen = {};
    function add(path) {
      if (!path || !path.length) return;
      var k = regionKey(path);
      if (seen[k]) return;
      seen[k] = 1;
      out.push(path);
    }
    (state.places || []).forEach(function (p) {
      if (!p) return;
      if (p.isChain) chainRegionsOf(p).forEach(add);
      var r = regionOfPlace(p);
      if (r.length && r[0] !== '지역 미정') add(r);
    });
    return out;
  }
  function chainRegionQuickHtml() {
    var list = quickChainRegionPaths();
    if (!list.length) return '<span class="lk-hint">아직 저장된 동네가 없어요 — 아래에 직접 적어 보세요.</span>';
    var cur = chainRegionsOf({ isChain: true, chainRegions: (draft && draft.chainRegions) || [] });
    var keys = {};
    cur.forEach(function (p) { keys[regionKey(p)] = 1; });
    return list.map(function (path, i) {
      var on = !!keys[regionKey(path)];
      var label = chainRegionLabel(path);
      return '<button class="chip region-quick" type="button" data-chain-region-quick="' + i + '" aria-pressed="' + on + '">' +
        (on ? '✓ ' : '') + esc(label) + '</button>';
    }).join('');
  }
  function chainRegionFieldHtml() {
    if (!draft) return '';
    return '<div class="chain-region-wrap" id="e-chain-region-wrap"' + (draft.isChain ? '' : ' hidden') + '>' +
      '<span class="field-label" style="margin-top:10px">있는 동네 <span class="field-opt">여러 곳 선택</span></span>' +
      '<div class="e-menu-list" id="e-chain-region-list">' + chainRegionChipsHtml() + '</div>' +
      '<div class="search-row">' +
        '<input class="input" id="e-chain-region-input" type="text" autocomplete="off" enterkeyhint="done" ' +
          'placeholder="예: 서울 강남구, 서울 마포구 연남동, 경기 양주시 옥정동" value="' + esc(draft.regionInput || '') + '">' +
        '<button class="btn-quiet" type="button" data-e="region-add">추가</button>' +
      '</div>' +
      '<div class="chips region-quick-chips" id="e-chain-region-quick">' + chainRegionQuickHtml() + '</div>' +
      '<div class="lk-hint-row"><span class="lk-hint">고른 동네마다 지역별 목록에 뜨고, 지도에도 그 동네 경계가 함께 칠해져요. 쉼표로 여러 개를 한 번에 넣을 수 있어요.</span></div>' +
    '</div>';
  }
  function refreshChainRegionUi() {
    var modal = $('#editor-modal');
    if (!modal || !draft) return;
    var list = $('#e-chain-region-list');
    if (list) list.innerHTML = chainRegionChipsHtml();
    var quick = $('#e-chain-region-quick');
    if (quick) quick.innerHTML = chainRegionQuickHtml();
    var wrap = $('#e-chain-region-wrap');
    if (wrap) { if (draft.isChain) wrap.removeAttribute('hidden'); else wrap.setAttribute('hidden', ''); }
  }
  function addChainRegionsFromEditor() {
    if (!draft) return;
    var input = $('#e-chain-region-input');
    var text = input ? input.value : (draft.regionInput || '');
    var add = parseChainRegionText(text);
    if (!add.length) { toast('동네 이름을 적어 주세요'); return; }
    var cur = cleanChainRegions(draft.chainRegions || []);
    var merged = cleanChainRegions(cur.concat(add));
    if (merged.length === cur.length) {
      toast('이미 있는 동네예요');
      draft.regionInput = '';
      if (input) input.value = '';
      return;
    }
    draft.chainRegions = merged;
    draft.regionInput = '';
    if (input) input.value = '';
    refreshChainRegionUi();
    try { if (input) input.focus(); } catch (e) {}
  }
  function removeChainRegionFromEditor(idx) {
    if (!draft) return;
    var cur = cleanChainRegions(draft.chainRegions || []);
    if (idx < 0 || idx >= cur.length) return;
    cur.splice(idx, 1);
    draft.chainRegions = cur;
    refreshChainRegionUi();
  }
  function toggleQuickChainRegion(idx) {
    if (!draft) return;
    var list = quickChainRegionPaths();
    var path = list[idx];
    if (!path) return;
    var cur = cleanChainRegions(draft.chainRegions || []);
    var k = regionKey(path);
    var hit = -1;
    for (var i = 0; i < cur.length; i++) if (regionKey(cur[i]) === k) { hit = i; break; }
    if (hit >= 0) cur.splice(hit, 1); else cur.push(path);
    draft.chainRegions = cleanChainRegions(cur);
    refreshChainRegionUi();
  }

  /* ── 에디터의 ‘먹을 메뉴’ 칸 (맛집 · 카페일 때만) ─────────── */
  function menuChipsHtml() {
    var menus = (draft && Array.isArray(draft.menus)) ? cleanMenuList(draft.menus) : [];
    var stSet = {};
    if (draft) cleanStarredMenus(draft.starredMenus, menus).forEach(function (m) { stSet[normName(m)] = 1; });
    var items = menus.map(function (m, i) { return { name: m, idx: i, on: !!stSet[normName(m)] }; });
    // ★ 별표한 메뉴가 맨 위로 — 별표 안/밖은 기존 순서 그대로
    var ordered = items.filter(function (x) { return x.on; }).concat(items.filter(function (x) { return !x.on; }));
    return ordered.map(function (x) {
      var m = x.name;
      return '<div class="menu-chip-wrap' + (x.on ? ' is-starred' : '') + '">' +
        '<button class="mc-star' + (x.on ? ' on' : '') + '" type="button" data-menu-star-edit="' + x.idx + '"' +
          ' aria-pressed="' + (x.on ? 'true' : 'false') + '"' +
          ' aria-label="' + esc(m) + (x.on ? ' 맛있어요 별표 빼기' : ' 맛있어요로 별표') + '">' +
          (x.on ? '★' : '☆') + '</button>' +
        '<button class="menu-chip" type="button" data-menu-remove="' + x.idx + '" aria-label="' + esc(m) + ' 메뉴에서 빼기">' +
          '<span>' + esc(m) + '</span><span class="mc-x" aria-hidden="true">×</span></button>' +
      '</div>';
    }).join('');
  }

  function menuFieldHtml() {
    if (!draft || !isMenuType(draft.type)) return '';
    return '<div class="field" id="e-menu-field">' +
      '<span class="field-label">먹을 메뉴 <span class="field-opt">맛집 · 카페</span></span>' +
      '<div class="e-menu-list" id="e-menu-list">' + menuChipsHtml() + '</div>' +
      '<div class="search-row">' +
        '<input class="input" id="e-menu-input" type="text" autocomplete="off" enterkeyhint="done" placeholder="' +
          (draft.type === 'cafe' ? '예: 아인슈페너, 말차 라떼' : '예: 시그니처 파스타, 치즈 케이크') + '" value="' + esc(draft.menuInput || '') + '">' +
        '<button class="btn-quiet" type="button" data-e="menu-add">추가</button>' +
      '</div>' +
      '<div class="lk-hint-row"><span class="lk-hint">쉼표로 구분하면 여러 개도 한 번에 담겨요. ☆를 눌러 맛있는 메뉴에 별표, 메뉴를 누르면 빼요.</span></div>' +
      '</div>';
  }

  /* 유형을 바꿀 때 먹을 메뉴 칸을 켜고 끈다 (적어 둔 메뉴는 남아 있음) */
  function syncMenuField() {
    var modal = $('#editor-modal');
    if (!modal || !draft) return;
    var box = $('#e-menu-field');
    var want = isMenuType(draft.type);
    if (want && !box) {
      var dateField = $('#e-date-field');
      if (dateField) dateField.insertAdjacentHTML('beforebegin', menuFieldHtml());
    } else if (!want && box) {
      box.remove();
    }
  }

  /* ── 에디터의 ‘음식 종류 (선택)’ 칩 — 맛집(restaurant)일 때만 ── */
  function cuisineChipsHtml() {
    var cur = draft && draft.cuisine ? draft.cuisine : '';
    var html = '<button class="chip cuisine-chip" type="button" data-cuisine-chip="" aria-pressed="' + (!cur) + '">선택 안 함</button>';
    cuisines().forEach(function (c) {
      html += '<button class="chip cuisine-chip" type="button" data-cuisine-chip="' + esc(c) + '" aria-pressed="' + (cur === c) + '">' + esc(c) + '</button>';
    });
    return html;
  }

  function cuisineFieldHtml() {
    if (!draft || draft.type !== 'restaurant') return '';
    return '<div class="field" id="e-cuisine-field">' +
      '<span class="field-label">음식 종류 <span class="field-opt">선택</span></span>' +
      '<div class="chips" id="e-cuisine-chips">' + cuisineChipsHtml() + '</div>' +
      '<div class="search-row" style="margin-top:8px">' +
        '<input class="input" id="e-cuisine-input" type="text" autocomplete="off" enterkeyhint="done" maxlength="' + CUISINE_MAX + '" ' +
          'placeholder="새 음식 종류 (예: 베트남)">' +
        '<button class="btn-quiet" type="button" data-e="cuisine-add">추가</button>' +
      '</div>' +
      '<div class="lk-hint-row"><span class="lk-hint">없는 종류는 여기서 바로 더해요 — ‘음식 종류’ 필터와 관리 목록에도 함께 들어가요.</span></div>' +
      '</div>';
  }

  function syncCuisineField() {
    var modal = $('#editor-modal');
    if (!modal || !draft) return;
    var box = $('#e-cuisine-field');
    var want = draft.type === 'restaurant';
    if (want && !box) {
      var dateField = $('#e-date-field');
      if (dateField) dateField.insertAdjacentHTML('beforebegin', cuisineFieldHtml());
    } else if (!want && box) {
      box.remove();
    }
  }

  function refreshCuisineChips() {
    var box = $('#e-cuisine-chips');
    if (box) box.innerHTML = cuisineChipsHtml();
  }

  /* 편집기 안에서 새 음식 종류를 바로 더하고 그것을 선택한다 (state.cuisines 단일 원본) */
  function addCuisineFromEditor() {
    if (!draft) return;
    var input = $('#e-cuisine-input');
    var res = addCuisine(input ? input.value : '');
    if (!res.ok) {
      if (res.reason === 'empty') toast('음식 종류를 적어 주세요');
      else if (res.reason === 'dup') toast('이미 있는 음식 종류예요');
      else toast('음식 종류가 너무 많아요 (최대 ' + CUISINE_LIST_MAX + '개)', 2600);
      return;
    }
    draft.cuisine = res.name;
    if (input) input.value = '';
    saveState();
    refreshCuisineChips();
    renderFilters();
    toast('‘' + res.name + '’ 음식 종류를 더했어요');
    try { if (input) input.focus(); } catch (e) {}
  }

  function addMenuFromEditor() {
    if (!draft) return;
    var input = $('#e-menu-input');
    if (!input) return;
    var add = cleanMenuList(input.value);
    if (!add.length) { toast('메뉴를 적어 주세요'); return; }
    var cur = cleanMenuList(draft.menus || []);
    add.forEach(function (m) {
      if (!cur.some(function (x) { return normName(x) === normName(m); })) cur.push(m);
    });
    draft.menus = cleanMenuList(cur);
    draft.starredMenus = cleanStarredMenus(draft.starredMenus, draft.menus);
    draft.menuInput = '';
    input.value = '';
    var list = $('#e-menu-list');
    if (list) list.innerHTML = menuChipsHtml();
    try { input.focus(); } catch (e) {}
  }

  /* 편집기 메뉴 칩의 ☆/★ 토글 — 저장 전 draft 에만 반영한다 */
  function toggleEditorMenuStar(idx) {
    if (!draft) return;
    var cur = cleanMenuList(draft.menus || []);
    if (idx < 0 || idx >= cur.length) return;
    var name = cur[idx], k = normName(name);
    var list = cleanStarredMenus(draft.starredMenus, cur);
    var hit = -1;
    for (var i = 0; i < list.length; i++) if (normName(list[i]) === k) { hit = i; break; }
    if (hit >= 0) list.splice(hit, 1); else list.push(name);
    draft.starredMenus = cleanStarredMenus(list, cur);
    var box = $('#e-menu-list');
    if (box) box.innerHTML = menuChipsHtml();
  }

  function removeMenuFromEditor(idx) {
    if (!draft) return;
    var cur = cleanMenuList(draft.menus || []);
    if (idx < 0 || idx >= cur.length) return;
    cur.splice(idx, 1);
    draft.menus = cur;
    draft.starredMenus = cleanStarredMenus(draft.starredMenus, cur);
    var list = $('#e-menu-list');
    if (list) list.innerHTML = menuChipsHtml();
  }

  function renderEditor() {
    var root = $('#modal-root');
    if (!root || !draft) return;
    var isEdit = !!draft.id;
    var typeChips = TYPE_ORDER.map(function (k) {
      return '<button class="chip" type="button" data-type="' + k + '" aria-pressed="' +
        (draft.type === k) + '"><span class="c-emoji">' + TYPES[k].emoji + '</span>' +
        TYPES[k].label + '</button>';
    }).join('');

    root.innerHTML =
      '<div class="modal" id="editor-modal">' +
        '<div class="modal-panel">' +
          '<div class="modal-head">' +
            '<button class="link" type="button" data-e="cancel">취소</button>' +
            '<h2>' + (isEdit ? '장소 수정' : '장소 추가') + '</h2>' +
            '<button class="save" type="button" data-e="save">저장</button>' +
          '</div>' +
          '<div class="modal-body">' +
            '<div class="field">' +
              '<label for="e-name">이름</label>' +
              '<input class="input" id="e-name" type="text" autocomplete="off" enterkeyhint="done" ' +
                'placeholder="예: 툭툭누들타이" value="' + esc(draft.name) + '">' +
            '</div>' +
            '<div class="field">' +
              '<span class="field-label">위치</span>' +
              '<div class="search-row">' +
                '<input class="input" id="e-q" type="search" autocomplete="off" enterkeyhint="search" ' +
                  'placeholder="가게 이름이나 도로명·지번 주소 (예: 성미산로 165-7)">' +
                '<button class="btn-quiet" type="button" data-e="search">검색</button>' +
              '</div>' +
              '<div class="results" id="e-results"></div>' +
              '<div class="loc-line" id="e-loc">' + locLineHtml() + '</div>' +
              '<div class="bnd-line" id="e-bnd">' + bndLineHtml() + '</div>' +
              '<button class="link-btn" type="button" data-e="pickmap" style="margin-top:6px">' +
                '지도에서 직접 위치 지정 →</button>' +
            '</div>' +
            '<div class="field">' +
              '<span class="field-label">어떤 곳인가요</span>' +
              '<div class="cat-cards">' + catCardHtml('visited') + catCardHtml('wish') + '</div>' +
            '</div>' +
            '<div class="field">' +
              '<span class="field-label">유형</span>' +
              '<div class="chips">' + typeChips + '</div>' +
            '</div>' +
            '<div class="field" id="e-chain-field">' +
              '<span class="field-label">체인점 <span class="field-opt">여러 지점 · 선택</span></span>' +
              '<div class="chips">' + chainToggleHtml() + '</div>' +
              chainRegionFieldHtml() +
              '<div class="lk-hint-row"><span class="lk-hint">켜 두면 주소·좌표 없이 이름만으로 저장돼요. 지점을 하나하나 넣지 않고 브랜드 하나만 담아 두고 ‘체인점’ 칩으로 모아 봐요.</span></div>' +
            '</div>' +
            menuFieldHtml() +
            cuisineFieldHtml() +
            '<div class="field" id="e-date-field"' + (draft.category === 'visited' ? '' : ' hidden') + '>' +
              '<label for="e-date" id="e-date-label">다녀온 날</label>' +
              '<input class="input" id="e-date" type="date" value="' + esc(draft.category === 'visited' ? draft.date : '') + '">' +
            '</div>' +
            '<div class="field">' +
              '<span class="field-label">별점</span>' +
              '<div class="stars" id="e-stars">' + starsEditorHtml() + '</div>' +
            '</div>' +
            '<div class="field" id="e-pin-field"' + (draft.category === 'wish' ? '' : ' hidden') + '>' +
              '<span class="field-label">꼭 갈 곳 <span class="field-opt">가고 싶은 곳 · 맨 위 고정</span></span>' +
              '<div class="chips">' + pinToggleHtml() + '</div>' +
            '</div>' +
            '<div class="field" id="e-revisit-field"' + (draft.category === 'visited' ? '' : ' hidden') + '>' +
              '<span class="field-label">맛있었던 집 <span class="field-opt">다녀온 곳 중 추천</span></span>' +
              '<div class="chips">' + revisitToggleHtml() + '</div>' +
            '</div>' +
            '<div class="field" style="margin-bottom:4px">' +
              '<label for="e-memo">메모</label>' +
              '<textarea class="textarea" id="e-memo" rows="3" ' +
                'placeholder="기억하고 싶은 것 (웨이팅, 메뉴, 분위기…)">' + esc(draft.memo) + '</textarea>' +
            '</div>' +
            '<div class="field" style="margin-bottom:4px">' +
              '<label for="e-link">참고 링크 <span class="field-opt">(릴스 · 쇼츠 · X 등)</span></label>' +
              '<input class="input" id="e-link" type="url" inputmode="url" ' +
                'autocomplete="url" autocapitalize="off" autocorrect="off" spellcheck="false" ' +
                'placeholder="https://..." value="' + esc(draft.link || '') + '">' +
              '<div class="lk-hint-row" id="e-link-hint">' + linkHintHtml(draft.link) + '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    bindEditor();
  }

  function catCardHtml(cat) {
    var on = draft.category === cat;
    return '<button class="cat-card" type="button" data-cat="' + cat + '" aria-pressed="' + on + '">' +
      '<span class="cc-title"><span class="cc-dot"></span>' + CATS[cat].label + '</span>' +
      '<span class="cc-sub">' + CATS[cat].sub + '</span></button>';
  }

  function refreshCat() {
    $$('#editor-modal .cat-card').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-cat') === draft.category));
    });
    var df = $('#e-date-field');
    if (df) { if (draft.category === 'visited') df.removeAttribute('hidden'); else df.setAttribute('hidden', ''); }
    var l = $('#e-date-label');
    if (l) l.textContent = '다녀온 날';
    var d = $('#e-date');
    if (d && draft.category === 'visited' && !d.value) d.value = todayISO();
    refreshPinChip();
    refreshRevisitChip();
  }

  function refreshType() {
    $$('#editor-modal [data-type]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-type') === draft.type));
    });
    syncMenuField();
    syncCuisineField();
  }

  function refreshStars() {
    var box = $('#e-stars');
    if (box) box.innerHTML = starsEditorHtml();
  }

  function bindEditor() {
    var modal = $('#editor-modal');
    if (!modal) return;

    modal.addEventListener('click', function (ev) {
      var actEl = ev.target.closest('[data-e]');
      if (actEl) {
        var act = actEl.getAttribute('data-e');
        if (act === 'cancel') closeEditor();
        else if (act === 'save') savePlace();
        else if (act === 'search') doSearch();
        else if (act === 'pickmap') startPick();
        else if (act === 'bnd-change') openCandidatePicker();
        else if (act === 'bnd-retry') retryBoundary();
        else if (act === 'menu-add') addMenuFromEditor();
        else if (act === 'cuisine-add') addCuisineFromEditor();
        else if (act === 'pin') { draft.pinned = !draft.pinned; refreshPinChip(); }
        else if (act === 'revisit') { draft.revisit = !draft.revisit; refreshRevisitChip(); }
        else if (act === 'chain') { draft.isChain = !draft.isChain; refreshChainChip(); }
        else if (act === 'region-add') addChainRegionsFromEditor();
        return;
      }
      var crRem = ev.target.closest('[data-chain-region-remove]');
      if (crRem) { removeChainRegionFromEditor(+crRem.getAttribute('data-chain-region-remove')); return; }
      var crQuick = ev.target.closest('[data-chain-region-quick]');
      if (crQuick) { toggleQuickChainRegion(+crQuick.getAttribute('data-chain-region-quick')); return; }
      var menuStarEdit = ev.target.closest('[data-menu-star-edit]');
      if (menuStarEdit) { toggleEditorMenuStar(+menuStarEdit.getAttribute('data-menu-star-edit')); return; }
      var menuRem = ev.target.closest('[data-menu-remove]');
      if (menuRem) { removeMenuFromEditor(+menuRem.getAttribute('data-menu-remove')); return; }
      var cuEl = ev.target.closest('[data-cuisine-chip]');
      if (cuEl) {
        var cv = cuEl.getAttribute('data-cuisine-chip') || '';
        draft.cuisine = draft.cuisine === cv ? '' : cv;
        refreshCuisineChips();
        return;
      }
      var catEl = ev.target.closest('[data-cat]');
      if (catEl) { draft.category = catEl.getAttribute('data-cat'); refreshCat(); return; }
      var tyEl = ev.target.closest('[data-type]');
      if (tyEl) { draft.type = tyEl.getAttribute('data-type'); refreshType(); return; }
      var stEl = ev.target.closest('[data-star]');
      if (stEl) {
        var v = +stEl.getAttribute('data-star');
        draft.rating = (v === 0 || draft.rating === v) ? 0 : v;
        refreshStars();
        return;
      }
      var resEl = ev.target.closest('[data-res]');
      if (resEl) { chooseResult(+resEl.getAttribute('data-res')); return; }
      if (ev.target === modal) closeEditor();
    });

    var q = $('#e-q');
    if (q) {
      q.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); doSearch(); }
      });
    }

    // 먹을 메뉴 칸 — 친 내용을 기억하고, Enter 로 바로 담는다
    modal.addEventListener('input', function (ev) {
      if (ev.target && ev.target.id === 'e-menu-input' && draft) draft.menuInput = ev.target.value;
      if (ev.target && ev.target.id === 'e-chain-region-input' && draft) draft.regionInput = ev.target.value;
    });
    modal.addEventListener('keydown', function (ev) {
      if (ev.target && ev.target.id === 'e-menu-input' && ev.key === 'Enter') {
        ev.preventDefault();
        addMenuFromEditor();
      }
      if (ev.target && ev.target.id === 'e-chain-region-input' && ev.key === 'Enter') {
        ev.preventDefault();
        addChainRegionsFromEditor();
      }
      if (ev.target && ev.target.id === 'e-cuisine-input' && ev.key === 'Enter') {
        ev.preventDefault();
        addCuisineFromEditor();
      }
    });

    var lk = $('#e-link');
    if (lk) {
      var refreshLink = function () {
        var box = $('#e-link-hint');
        if (box) box.innerHTML = linkHintHtml(lk.value);
      };
      lk.addEventListener('input', refreshLink);
      lk.addEventListener('change', function () {
        var n = normalizeLink(lk.value);        // 붙여 넣은 주소를 저장 형태로 정리
        if (n) lk.value = n;
        refreshLink();
      });
    }
  }

  function doSearch() {
    var qEl = $('#e-q');
    if (!qEl) return;
    var q = qEl.value.trim();
    if (q.length < 2) { toast('두 글자 이상 입력해 주세요'); return; }
    var box = $('#e-results');
    var seq = ++searchSeq;
    var pp = parseKoreanAddress(q);
    searchParsed = pp;
    if (box) {
      box.innerHTML = '<div class="results-note"><span class="spinner" ' +
        'style="display:inline-block;vertical-align:-2px;margin-right:6px"></span>찾는 중…</div>';
    }
    searchPlaces(q, function () { return seq !== searchSeq; }).then(function (list) {
      if (seq !== searchSeq || !box) return;
      searchList = list;
      if (!list.length) {
        var pj = pp;
        box.innerHTML = '<div class="results-note">검색 결과가 없어요. 도로명·지번 주소를 입력하거나 ' +
          '‘지도에서 직접 위치 지정’으로 찍을 수 있어요.' +
          (pj && pj.kind === 'jibun'
            ? '<br>지번 주소는 지도에 없는 경우가 많아요. 도로명 주소로 찾아보세요.'
            : '') +
          (!pj
            ? '<br>가게 이름은 무료 지도에 아직 없는 때가 많아요. 도로명 주소로 찾아보세요.' +
              (kakaoConnected() ? '' : '<br>설정에서 ‘한국 가게·주소 정확 검색’ 키를 넣으면 번지·가게까지 정확히 찾아요.')
            : '') +
          '</div>';
        return;
      }
      box.innerHTML = list.map(function (r, i) {
        var main = r.name, sub = r.display;
        if (pp) {                        // 주소로 찾았으면 주소를 앞세운다
          main = addressLine(r, pp);
          sub = addressSub(r, pp, main);
        }
        if (r.roadOnly) {                // 건물번호·상호명 없이 도로만 찾은 줄
          sub = (sub ? sub + ' · ' : '') +
            (r.wantNum ? '도로 대표 위치 · ' + esc(r.wantNum) + '번지 정보 없음' : '도로 대표 위치');
        }
        return '<button class="result" type="button" data-res="' + i + '">' +
          '<span class="result-pin">' + (r.geom ? '🗺️' : '📍') + '</span>' +
          '<span class="result-main"><span class="result-name">' + esc(main) + '</span>' +
          '<span class="result-sub">' + esc(sub) + '</span></span></button>';
      }).join('') + resultNoteHtml(pp, list[0]);
    }, function () {
      if (seq !== searchSeq || !box) return;
      box.innerHTML = '<div class="results-note">지도 검색 서버가 응답하지 않아요.<br>' +
        '잠시 후 다시 시도하거나 지도에서 직접 위치를 찍어 주세요.</div>';
    });
  }

  /* 결과 아래 한 줄 안내 — 왜 한 줄만 떴고 핀이 정확하지 않은지 */
  function resultNoteHtml(p, top) {
    var note = '';
    if (top && top.roadOnly && top.wantNum) {
      note = '건물번호(' + esc(top.wantNum) + ')가 무료 지도에 아직 없어 도로 대표 위치로 잡았어요 · ' +
        '핀을 살짝 옮기거나 지도에서 직접 찍어 주세요' +
        (kakaoConnected() || top.src === 'kakao' ? ''
          : '<br>설정에서 ‘한국 가게·주소 정확 검색’ 키를 넣으면 번지까지 정확히 잡혀요.');
    } else if (top && top.approx) {
      note = '건물번호까지는 찾지 못해 도로·동네 위치로 잡았어요. 핀이 맞는지 한 번 봐 주세요.';
    }
    if (kakaoConnected() && kakao.err === 'key') {
      note += (note ? '<br>' : '') + '카카오 키가 맞지 않아 무료 지도로 찾았어요. 설정에서 키를 다시 확인해 주세요.';
    }
    return note ? '<div class="results-note">' + note + '</div>' : '';
  }

  /* 주소일 뿐인 결과(도로·행정동·번지 숫자)는 가게 이름으로 쓰지 않는다 */  var ADDRESSY_TYPES = {};
  ['road', 'street', 'highway', 'tertiary', 'secondary', 'primary', 'service',
   'residential', 'footway', 'path', 'pedestrian', 'unclassified', 'living_street',
   'track', 'administrative', 'boundary', 'locality', 'place', 'neighbourhood',
   'suburb', 'quarter', 'city', 'town', 'village', 'hamlet', 'county', 'state',
   'province', 'region', 'postcode', 'yes', 'address'].forEach(function (t) { ADDRESSY_TYPES[t] = 1; });

  function resultNameFor(r) {
    if (!r) return '';
    var name = String(r.name || '').trim();
    if (!name) return '';
    if (/^[0-9]+(?:-[0-9]+)?$/.test(name)) return '';              // 번지 숫자만
    if (ADDRESSY_TYPES[String(r.addresstype || r.type || '').toLowerCase()]) return '';
    var a = r.addr || {};
    if (name === (a.road || '') || name === (a.suburb || '') || name === (a.city || '')) return '';
    return name;
  }

  /* 이름 칸 처리 — 사용자가 적어 둔 이름은 덮어쓰지 않는다.
     · 비어 있고 채울 만한 결과면 결과 이름을 채운다
     · 앞선 검색 결과로 자동으로 채운 이름 그대로면 새 결과 이름으로 바꾼다
     · 직접 적거나 고친 이름은 그대로 둔다 */
  function preserveName(nameEl, r, allowFill) {
    var auto = resultNameFor(r);
    var typed = String(nameEl.value || '').trim();
    if (!typed) {
      if (auto && allowFill) { nameEl.value = auto; draft.name = auto; autoName = auto; }
      return;
    }
    if (auto && allowFill && typed === autoName && typed !== auto) {
      nameEl.value = auto; draft.name = auto; autoName = auto;
      return;
    }
    autoName = '';                        // 사용자가 친 이름
  }

  function chooseResult(i) {
    var r = searchList[i];
    if (!r || !draft) return;
    draft.lat = r.lat; draft.lon = r.lon;
    draft.addr = shortAddr(r.addr, r.display);
    draft.addrObj = r.addr || null;
    draft.country = r.country || '';
    draft.cc = r.cc || '';
    draft.city = r.city || '';
    var nameEl = $('#e-name');
    if (nameEl) {
      // 주소로 찾은 결과는 건물번호까지 정확히 맞을 때만 이름을 채운다
      // (같은 동네 다른 가게·도로 이름을 가게 이름으로 넣지 않도록)
      var allowFill = !searchParsed || (r.score || 0) >= 3;
      preserveName(nameEl, r, allowFill);
      if (!nameEl.value.trim()) {
        toast(r.roadOnly
          ? '도로 대표 위치를 잡았어요 · 핀을 옮기거나 이름 칸에 가게 이름을 적어 주세요'
          : '주소 위치를 잡았어요 · 이름 칸에 가게 이름을 적어 주세요', 2600);
      }
    }
    var box = $('#e-results');
    if (box) box.innerHTML = '';
    var locEl = $('#e-loc');
    if (locEl) locEl.innerHTML = locLineHtml();

    draft.boundaryId = null; draft.bndName = ''; draft.bndLevel = '';
    var cached = lookupBoundaryNear(r.lat, r.lon);
    if (cached) {
      draft.boundaryId = cached;
      draft.bndName = (bmeta[cached] && bmeta[cached].name) || '';
      draft.bndLevel = (bmeta[cached] && bmeta[cached].level) || '';
      bndLoading = false; bndError = false;
      refreshBnd();
    }
    runBoundary({ result: r, addr: r.addr, cc: r.cc, lat: r.lat, lon: r.lon });
  }

  function runBoundary(opts) {
    if (!draft) return Promise.resolve();
    opts = opts || {};
    var lat = draft.lat, lon = draft.lon;
    if (lat == null || lon == null) return Promise.resolve();
    if (!opts.addr && draft.addrObj) opts.addr = draft.addrObj;
    var seq = ++resolveSeq;
    bndLoading = true; bndError = false;
    refreshBnd();

    return resolveBoundary(lat, lon, opts || {}).then(function (res) {
      if (seq !== resolveSeq || !draft) return;
      draft.candidates = res.candidates || [];
      if (res.chosen) {
        var id = saveBoundary(res.chosen);
        if (id) {
          draft.boundaryId = id;
          draft.bndName = res.chosen.name;
          draft.bndLevel = res.chosen.level;
          rememberCoord(lat, lon, id);
        } else { bndError = true; }
      } else { bndError = true; }
      if (!draft.country && res.country) draft.country = res.country;
      if (!draft.cc && res.cc) draft.cc = res.cc;
      bndLoading = false;
      refreshBnd();
    }, function () {
      if (seq !== resolveSeq) return;
      bndLoading = false; bndError = true;
      refreshBnd();
    });
  }

  function retryBoundary() {
    if (!draft || draft.lat == null) return;
    runBoundary({ cc: draft.cc, addr: draft.addrObj });
  }

  function openCandidatePicker() {
    if (!draft) return;
    if (!draft.candidates || draft.candidates.length < 2) {
      toast('경계 후보를 불러오는 중…', 2000);
      bndLoading = true; refreshBnd();
      runBoundary({ cc: draft.cc, deep: true }).then(function () {
        bndLoading = false;
        if (!draft) return;
        if (draft.candidates && draft.candidates.length) showCandidateSheet();
        else toast('경계 후보를 찾지 못했어요');
      });
      return;
    }
    showCandidateSheet();
  }

  function showCandidateSheet() {
    if (!draft) return;
    var cands = draft.candidates || [];
    var rows = cands.map(function (c, i) {
      var on = (c.name === draft.bndName && c.level === draft.bndLevel);
      return '<button class="cand" type="button" data-cand="' + i + '" aria-pressed="' + on + '">' +
        '<span class="cand-main"><span class="cand-name">' + esc(c.name || '이름 없음') + '</span>' +
        '<span class="cand-sub">' + esc(LEVEL_LABEL[c.level] || c.level || '경계') +
        (c.country ? ' · ' + esc(c.country) : '') + '</span></span>' +
        '<span class="cand-area">' + fmtArea(c.area) + '</span></button>';
    }).join('');
    if (!rows) {
      rows = '<div class="results-note">고를 수 있는 경계를 찾지 못했어요.<br>' +
        '‘다시 찾기’로 한 번 더 시도해 보세요.</div>';
    }
    var root = $('#modal-root');
    if (!root) return;
    root.insertAdjacentHTML('beforeend',
      '<div class="modal" id="cand-modal" style="z-index:65"><div class="modal-panel">' +
        '<div class="modal-head"><button class="link" type="button" data-c="close">닫기</button>' +
        '<h2>경계 선택</h2><span style="min-width:44px"></span></div>' +
        '<div class="modal-body">' +
          '<p style="font-size:12px;color:var(--ink-3);line-height:1.6;margin-bottom:12px">' +
            '동·도시 단위 경계 중에서 고를 수 있어요. 아래로 갈수록 넓은 지역입니다.</p>' +
          '<div class="cand-list">' + rows +
            '<button class="cand" type="button" data-cand="-1" aria-pressed="' + (!draft.boundaryId) + '">' +
              '<span class="cand-main"><span class="cand-name">경계 없이 두기</span>' +
              '<span class="cand-sub">색칠하지 않고 핀만 표시</span></span></button>' +
          '</div>' +
        '</div>' +
      '</div></div>');

    var modal = $('#cand-modal');
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) { modal.remove(); return; }
      var closeBtn = ev.target.closest('[data-c="close"]');
      if (closeBtn) { modal.remove(); return; }
      var btn = ev.target.closest('[data-cand]');
      if (!btn) return;
      var idx = +btn.getAttribute('data-cand');
      if (idx < 0) {
        draft.boundaryId = null; draft.bndName = ''; draft.bndLevel = '';
      } else {
        var c = cands[idx];
        if (c) {
          var id = saveBoundary(c);
          if (id) {
            draft.boundaryId = id;
            draft.bndName = c.name;
            draft.bndLevel = c.level;
          } else { toast('경계를 저장하지 못했어요'); }
        }
      }
      refreshBnd();
      modal.remove();
    });
  }

  function fmtArea(km2) {
    if (!km2 && km2 !== 0) return '';
    if (km2 < 1) return Math.round(km2 * 100) / 100 + ' km²';
    if (km2 < 100) return (Math.round(km2 * 10) / 10) + ' km²';
    return Math.round(km2) + ' km²';
  }

  /* ── 지도에서 위치 찍기 ─────────────────────────────────── */
  function startPick() {
    if (!draft) return;
    if (!map) { toast('지도가 아직 준비되지 않았어요'); return; }
    pickMode = true;
    var modal = $('#editor-modal');
    if (modal) modal.style.display = 'none';
    setSheet(false);
    $('#crosshair').classList.remove('hidden');
    $('#pick-bar').classList.remove('hidden');
    document.body.classList.add('picking');
    if (draft.lat != null) map.setView([draft.lat, draft.lon], Math.max(map.getZoom(), 15));
    setTimeout(function () { if (map) map.invalidateSize(); }, 80);
  }

  function cancelPick() {
    pickMode = false;
    var cr = $('#crosshair'); if (cr) cr.classList.add('hidden');
    var bar = $('#pick-bar'); if (bar) bar.classList.add('hidden');
    document.body.classList.remove('picking');
    var modal = $('#editor-modal');
    if (modal) modal.style.display = '';
  }

  function confirmPick() {
    if (!map || !draft) return;
    var center = map.getCenter();
    cancelPick();
    if (!draft) return;
    draft.lat = center.lat;
    draft.lon = center.lng;
    draft.boundaryId = null; draft.bndName = ''; draft.bndLevel = ''; draft.candidates = null;
    var locEl = $('#e-loc');
    if (locEl) locEl.innerHTML = locLineHtml();
    bndLoading = true; bndError = false;
    refreshBnd();

    reversePlace(center.lat, center.lng).then(function (rv) {
      if (!draft) return;
      draft.addr = shortAddr(rv.addr, rv.display);
      draft.addrObj = rv.addr || null;
      draft.country = rv.country || draft.country;
      draft.cc = rv.cc || draft.cc;
      draft.city = rv.city || draft.city;
      if (locEl) locEl.innerHTML = locLineHtml();
      runBoundary({ addr: rv.addr, cc: rv.cc });
    }, function () {
      if (draft) runBoundary({ cc: draft.cc });
    });
  }

  /* ── 저장 ───────────────────────────────────────────────── */
  var PLACE_FIELDS = ['name', 'lat', 'lon', 'type', 'category', 'date', 'rating', 'memo',
    'link', 'boundaryId', 'bndName', 'bndLevel', 'addr', 'country', 'cc', 'city', 'region', 'starredMenus', 'revisit', 'pinned'];

  function savePlace() {
    if (!draft) return;
    var nameEl = $('#e-name');
    var dateEl = $('#e-date');
    var memoEl = $('#e-memo');
    var linkEl = $('#e-link');
    if (nameEl) draft.name = nameEl.value.trim();
    if (dateEl && draft.category === 'visited') draft.date = dateEl.value;
    if (memoEl) draft.memo = memoEl.value.trim();
    if (linkEl) draft.link = linkEl.value;
    // 동네 입력칸에 아직 ‘추가’를 안 누르고 적어 둔 게 있으면 함께 담는다
    var chainRegEl = $('#e-chain-region-input');
    if (chainRegEl) {
      var leftoverRegs = parseChainRegionText(chainRegEl.value);
      if (leftoverRegs.length) draft.chainRegions = cleanChainRegions((draft.chainRegions || []).concat(leftoverRegs));
      draft.regionInput = '';
    }
    // 메뉴 칸에 아직 ‘추가’를 안 누르고 적어 둔 게 있으면 함께 담는다
    var menuEl = $('#e-menu-input');
    if (menuEl && isMenuType(draft.type)) {
      var leftover = cleanMenuList(menuEl.value);
      if (leftover.length) draft.menus = cleanMenuList((draft.menus || []).concat(leftover));
      draft.menuInput = '';
    }

    if (!draft.name) { toast('장소 이름을 적어 주세요'); if (nameEl) nameEl.focus(); return; }
    var coordsOk = draft.lat != null && draft.lon != null && isFinite(draft.lat) && isFinite(draft.lon);
    if (draft.isChain) {
      // 체인점은 주소·좌표가 필수가 아니다 — 둘 다 없으면 위치 없는 체인점으로 저장
      if (!coordsOk) { draft.lat = null; draft.lon = null; }
    } else if (!coordsOk) {
      toast('위치를 먼저 골라 주세요'); return;
    }

    var link = normalizeLink(draft.link);
    if (link === null) {
      toast('참고 링크는 http:// · https:// 주소만 넣을 수 있어요', 2600);
      if (linkEl) linkEl.focus();
      return;
    }
    draft.link = link;

    var now = Date.now();
    var payload = {};
    PLACE_FIELDS.forEach(function (k) { payload[k] = draft[k]; });
    if (!payload.link) delete payload.link;     // 링크 없음은 필드 자체를 두지 않음
    if (isMenuType(draft.type)) {
      var pm = cleanMenuList(draft.menus);
      if (pm.length) payload.menus = pm;       // 메뉴 없음은 필드 자체를 두지 않음
      var psm = cleanStarredMenus(draft.starredMenus, pm);
      if (psm.length) payload.starredMenus = psm;   // 별표한 메뉴 — 없으면 필드를 두지 않음
      else delete payload.starredMenus;
    } else {
      delete payload.starredMenus;             // 맛집·카페가 아니면 메뉴 별표도 두지 않음
    }
    if (draft.category === 'wish') delete payload.date;   // 가고 싶은 곳은 날짜를 묻지 않는다 (기존 값은 수정 시 그대로 둠)
    if (draft.category === 'wish' && draft.pinned) payload.pinned = true;   // 꼭 갈 곳 — 가고 싶은 곳만, 없으면 필드를 두지 않음
    else delete payload.pinned;
    if (draft.category === 'visited' && draft.revisit) payload.revisit = true;  // 맛있었던 집 — 다녀온 곳만, 없으면 필드를 두지 않음
    else delete payload.revisit;
    if (draft.type === 'restaurant') {
      var cu = cleanCuisine(draft.cuisine);
      if (cu) payload.cuisine = cu;             // 음식 종류는 선택 — 없으면 필드를 두지 않음
    }
    if (draft.isChain) {
      payload.isChain = true;                  // 체인점 아님은 필드 자체를 두지 않음
      var cn = cleanChainNote(draft.chainNote);
      if (cn) payload.chainNote = cn;           // 한 줄 메모는 선택
      var crs = cleanChainRegions(draft.chainRegions);
      if (crs.length) payload.chainRegions = crs;   // 고른 동네들 — 없으면 필드를 두지 않음
    }
    payload.updatedAt = now;

    var before = draft.id
      ? state.places.filter(function (p) { return p.id === draft.id; })[0]
      : null;
    var saved = null;

    if (draft.id) {
      var i = state.places.findIndex(function (p) { return p.id === draft.id; });
      if (i >= 0) {
        var merged = Object.assign({}, state.places[i], payload);
        if (!payload.link) delete merged.link;
        if (isMenuType(draft.type) && !payload.menus) { delete merged.menus; delete merged.starredMenus; }   // 맛집·카페에서 메뉴를 다 뺐을 때
        if (!payload.starredMenus) delete merged.starredMenus;               // 메뉴 별표를 모두 뺐을 때
        if (!payload.pinned) delete merged.pinned;                           // 꼭 갈 곳 고정을 풀었거나 가고 싶은 곳이 아닐 때
        if (!payload.revisit) delete merged.revisit;                         // 맛있었던 집 별표를 뺐거나 다녀온 곳이 아닐 때
        if (draft.type === 'restaurant' && !payload.cuisine) delete merged.cuisine;  // 음식 종류를 비웠을 때
        if (!payload.isChain) delete merged.isChain;                         // 체인점을 끄면 필드를 남기지 않는다
        if (!payload.chainNote) delete merged.chainNote;
        if (!payload.isChain || !payload.chainRegions) delete merged.chainRegions;
        if (payload.lat == null) { merged.lat = null; merged.lon = null; }   // 위치를 비운 체인점
        merged.serverOwned = false;      // 지유가 직접 고쳤으니 비서 쪽 내용으로 덮지 않는다
        state.places[i] = merged;
        saved = merged;
        if (payload.boundaryId && hasCoords(merged)) rememberCoord(payload.lat, payload.lon, payload.boundaryId);
      }
    } else {
      payload.id = uid('p');
      payload.createdAt = now;
      state.places.push(payload);
      saved = payload;
      if (payload.boundaryId && hasCoords(payload)) rememberCoord(payload.lat, payload.lon, payload.boundaryId);
    }

    // 지역 계층은 주소에서 다시 계산한다 (주소를 고치면 동네도 따라 바뀌게)
    if (saved) {
      var addrChanged = !before || normName(before.addr) !== normName(saved.addr);
      var rg = addrChanged ? deriveRegion(saved) : regionOfPlace(saved);
      if (rg.length) saved.region = rg; else delete saved.region;
      openRegionPath(saved);           // 담은 곳의 지역을 펼쳐 둔다
    }

    saveState();
    var wasNew = !draft.id;
    var lat = draft.lat, lon = draft.lon, newId = draft.id || payload.id;
    var canFly = lat != null && lon != null && isFinite(lat) && isFinite(lon);
    var savedRegions = (saved && saved.isChain) ? chainRegionsOf(saved) : [];
    closeEditor();
    setSheet(false);
    selectedId = newId;
    renderFilters();
    renderSheet();
    renderMap();
    if (savedRegions.length) kickChainRegionBoundaries(savedRegions);
    if (wasNew && map && canFly) { map.flyTo([lat, lon], Math.max(map.getZoom(), 15), { duration: 0.7 }); }
    toast(wasNew ? '지도에 담았어요' : '수정했어요');
    if (currentTab === 'trip') renderTrip();
  }

  /* ============================================================
     7.5 링크로 장소 담기 (#add= · ?add=)
     ── 브리핑·메시지에서 만든 링크 한 번으로 장소를 담는다.
        · #add=<base64url(UTF-8 JSON)>   또는   ?add=...
        · JSON 하나({...}) 또는 여러 개([{...}, {...}])
        · 이미 담긴 곳(이름 + 좌표)은 겹쳐 담지 않고 그 자리만 보여 준다
        · 링크 값은 주소창에서 바로 지워 새로고침해도 다시 담기지 않는다
     ============================================================ */
  var ADD_MAX = 30;
  var ADD_RAW_MAX = 20000;

  function txt(v, max) {
    var s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    return s.length > max ? s.slice(0, max).trim() : s;
  }

  /* base64url → UTF-8 문자열 (쓸 수 없으면 null) */
  function b64urlText(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s || s.length > ADD_RAW_MAX) return null;
    try { s = decodeURIComponent(s); } catch (e) { /* % 없는 값은 그대로 */ }
    s = s.replace(/-/g, '+').replace(/_/g, '/');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(s) || s.length % 4 === 1) return null;
    while (s.length % 4) s += '=';
    var bin;
    try { bin = atob(s); } catch (e2) { return null; }
    var bytes = [];
    for (var i = 0; i < bin.length; i++) bytes.push(bin.charCodeAt(i) & 255);
    try {
      if (typeof TextDecoder === 'function') {
        return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
      }
    } catch (e3) { return null; }          // UTF-8 이 아닌 바이트는 받지 않음
    try {
      return decodeURIComponent(bytes.map(function (b) {
        return '%' + ('00' + b.toString(16)).slice(-2);
      }).join(''));
    } catch (e4) { return null; }
  }

  /* 주소창의 #add= · ?add= 값 (없으면 '') */
  function addParamRaw() {
    var h = String((typeof location !== 'undefined' && location.hash) || '');
    var m = /[#&]add=([^&]*)/.exec(h);
    if (m && m[1]) return m[1];
    var q = String((typeof location !== 'undefined' && location.search) || '');
    var m2 = /[?&]add=([^&]*)/.exec(q);
    if (m2 && m2[1]) return m2[1];
    return '';
  }

  /* 주소창에서 add 값만 지운다 (다른 해시·쿼리는 그대로) */
  function stripAddParam() {
    try {
      var u = new URL(location.href);
      var changed = false;
      if (u.search && /[?&]add=/.test(u.search)) {
        var rest = u.search.replace(/^\?/, '').split('&').filter(function (kv) {
          return kv && kv.split('=')[0] !== 'add';
        });
        u.search = rest.length ? '?' + rest.join('&') : '';
        changed = true;
      }
      if (/^#add=/.test(u.hash)) { u.hash = ''; changed = true; }
      if (changed && typeof history !== 'undefined' && history.replaceState) {
        history.replaceState(history.state, '', u.pathname + (u.search || '') + (u.hash || ''));
      }
    } catch (e) {}
  }

  /* 장소 하나 검사·정리 — 쓸 수 없는 값이면 null */
  function importablePlace(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var name = txt(raw.name, 120);
    if (!name) return null;
    var chain = isChainFlag(raw.isChain);
    var hasLatLon = !(raw.lat === null || raw.lat === undefined || raw.lat === '' ||
      raw.lon === null || raw.lon === undefined || raw.lon === '');
    var lat = hasLatLon ? Number(raw.lat) : NaN, lon = hasLatLon ? Number(raw.lon) : NaN;
    var coordOk = hasLatLon && isFinite(lat) && isFinite(lon) &&
      lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180 && !(lat === 0 && lon === 0);
    if (!coordOk && !chain) return null;               // 좌표가 없을 수 있는 건 체인점뿐

    var p = {
      name: name,
      lat: coordOk ? Math.round(lat * 1e6) / 1e6 : null,
      lon: coordOk ? Math.round(lon * 1e6) / 1e6 : null,
      type: TYPES[raw.type] ? raw.type : 'other',
      category: (raw.category === 'visited' || raw.category === 'wish') ? raw.category : 'wish',
      addr: txt(raw.addr, 200),
      memo: txt(raw.memo, 500),
      country: txt(raw.country, 60),
      cc: txt(raw.cc, 2).toLowerCase(),
      city: txt(raw.city, 60),
      region: cleanRegion(raw.region),
      boundaryId: null
    };
    if (!p.region.length) delete p.region;
    if (chain) {
      p.isChain = true;
      var cnote = cleanChainNote(raw.chainNote);
      if (cnote) p.chainNote = cnote;
      var crs = cleanChainRegions(raw.chainRegions);
      if (crs.length) p.chainRegions = crs;
    }
    var link = normalizeLink(raw.link);        // http(s) 만 — javascript: 등은 버림
    if (link) p.link = link;
    var menus = cleanMenuList(raw.menus);
    if (menus.length && isMenuType(p.type)) {
      p.menus = menus;
      var sm = cleanStarredMenus(raw.starredMenus, menus);
      if (sm.length) p.starredMenus = sm;
    }
    var cu = cleanCuisine(raw.cuisine);
    if (cu && p.type === 'restaurant') p.cuisine = cu;
    /* v1.1.25 역할 정리 — 📌 pinned = 꼭 갈 곳(가고 싶은 곳) · ★ revisit = 맛있었던 집(다녀온 곳)
       예전 ★ 별표(starred)는 데이터 손실 없이 알맞은 자리로 옮긴다 */
    var starOld = raw.starred === true || raw.starred === 1 || raw.starred === 'true';
    var pinRaw = raw.pinned === true || raw.pinned === 1 || raw.pinned === 'true';
    var revRaw = raw.revisit === true || raw.revisit === 1 || raw.revisit === 'true';
    if (p.category === 'visited') {
      if (revRaw || starOld) p.revisit = true;      // 맛있었던 집 — 예전 ★ 별표(다녀온 곳)도 여기로
      if (pinRaw) p.pinned = true;
    } else {
      if (pinRaw || starOld || revRaw) p.pinned = true;   // 꼭 갈 곳 고정 — 예전 ★ 별표(가고 싶은 곳)도 여기로
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || ''))) {
      var dt = parseISO(raw.date);
      if (dt && isoOf(dt) === raw.date) p.date = raw.date;      // 2026-13-99 같은 값은 버림
    }
    var r = Number(raw.rating);
    if (isFinite(r) && r >= 1 && r <= 5) p.rating = Math.round(r);
    return p;
  }

  function normName(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase();
  }

  /* 같은 이름 + 0.0005° 이내면 이미 담긴 곳 (위치 없는 체인점은 이름만으로) */
  function findSavedPlace(name, lat, lon) {
    var n = normName(name);
    for (var i = 0; i < state.places.length; i++) {
      var p = state.places[i];
      if (normName(p.name) !== n) continue;
      if (lat == null || lon == null) {
        if (!hasCoords(p) && p.isChain) return p;
        continue;
      }
      if (!hasCoords(p)) continue;
      if (Math.abs(p.lat - lat) < 0.0005 && Math.abs(p.lon - lon) < 0.0005) return p;
    }
    return null;
  }

  /* #add 값 → 장소 원본 배열 (읽을 수 없으면 null) */
  function decodeAddList(raw) {
    var text = b64urlText(raw);
    if (!text) return null;
    var data;
    try { data = JSON.parse(text); } catch (e) { return null; }
    if (data == null) return null;
    var arr = Array.isArray(data) ? data : [data];
    if (!arr.length || arr.length > ADD_MAX) return null;
    return arr;
  }

  function objParticle(name) {
    var s = String(name || '').trim();
    var ch = s.charCodeAt(s.length - 1);
    if (ch >= 0xAC00 && ch <= 0xD7A3) return ((ch - 0xAC00) % 28) ? '을' : '를';
    return '을';
  }

  function subParticle(name) {
    var s = String(name || '').trim();
    var ch = s.charCodeAt(s.length - 1);
    if (ch >= 0xAC00 && ch <= 0xD7A3) return ((ch - 0xAC00) % 28) ? '은' : '는';
    return '은';
  }

  function shortName(n) {
    n = String(n == null ? '' : n).replace(/\s+/g, ' ').trim();
    return n.length > 18 ? n.slice(0, 18) + '…' : n;
  }

  /* 담은 결과를 한 줄로 */
  function importToast(added, dup) {
    var names = function (list) {
      return list.map(function (p) { return shortName(p.name); }).join(', ');
    };
    if (!added.length && !dup.length) return '링크에 담긴 장소 정보를 읽지 못했어요';
    var parts = [];
    if (added.length === 1) {
      var c = CATS[added[0].category] || CATS.wish;
      parts.push('‘' + added[0].name + '’' + objParticle(added[0].name) + ' ' + c.label + '에 저장했어요');
    } else if (added.length > 1) {
      parts.push(added.length + '곳을 지도에 저장했어요 (' + names(added) + ')');
    }
    if (dup.length === 1) {
      parts.push('‘' + shortName(dup[0].name) + '’' + subParticle(dup[0].name) + ' 이미 저장되어 있어요');
    } else if (dup.length > 1) {
      parts.push(dup.length + '곳은 이미 저장되어 있어요 (' + names(dup) + ')');
    }
    return parts.join(' · ');
  }

  /* 메모리에 있는 경계 중 이 점을 품는 가장 좁은 것 (같은 동네면 다시 조회하지 않는다) */
  function cachedBoundaryAt(lat, lon) {
    var ids = Object.keys(bmeta), best = null;
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var g = readBoundaryGeom(id);
      if (!g || !geomContains(g, lon, lat)) continue;
      var area = (bmeta[id] && bmeta[id].area) || 0;
      if (!best || area < best.area) best = { id: id, area: area };
    }
    return best ? best.id : null;
  }

  /* 담은 곳들의 동네 경계를 차례로 찾아 칠한다 (Nominatim 1.1초 간격은 nomRequest가 지킨다)
     opts.quiet = true 이면 결과 안내를 띄우지 않는다 (앱을 열 때 조용히 채울 때) */
  var lastImportToastAt = 0;
  function runImportBoundaries(list, opts) {
    opts = opts || {};
    var i = 0, got = [], fetched = 0;
    function step() {
      if (i >= list.length) return Promise.resolve(got);
      var p = list[i++];
      if (p.boundaryId) return step();
      if (!hasCoords(p)) return step();          // 위치 없는 체인점은 경계를 칠하지 않는다
      var cached = lookupBoundaryNear(p.lat, p.lon) || cachedBoundaryAt(p.lat, p.lon);
      if (cached) {
        p.boundaryId = cached;
        p.bndName = (bmeta[cached] && bmeta[cached].name) || '';
        p.bndLevel = (bmeta[cached] && bmeta[cached].level) || '';
        if (!p.region || !p.region.length) p.region = regionOfPlace(p);
        if (p.bndName && got.indexOf(p.bndName) < 0) got.push(p.bndName);
        return step();
      }
      return resolveBoundary(p.lat, p.lon, { cc: p.cc }).then(function (res) {
        if (res && res.chosen) {
          var id = saveBoundary(res.chosen);
          if (id) {
            fetched++;
            p.boundaryId = id;
            p.bndName = res.chosen.name || '';
            p.bndLevel = res.chosen.level || '';
            if (!p.country && res.country) p.country = res.country;
            if (!p.cc && res.cc) p.cc = res.cc;
            p.region = regionOfPlace(p);          // 동네가 잡혔으면 지역 계층도 채운다
            rememberCoord(p.lat, p.lon, id);
            if (p.bndName && got.indexOf(p.bndName) < 0) got.push(p.bndName);
          }
        }
        return step();
      }, function () { return step(); });
    }
    return step().then(function (names) {
      if (!names.length) return names;
      saveState();
      renderMap();
      renderSheet();
      if (opts.quiet) return names;
      // 방금 받아 온 경계가 있을 때만 따로 알린다 (이미 저장된 동네면 저장 안내만 남긴다)
      if (!fetched) return names;
      var wait = Math.max(0, 1600 - (Date.now() - lastImportToastAt));
      return sleep(wait).then(function () {
        toast(names.length === 1
          ? '‘' + names[0] + '’ 경계까지 칠했어요'
          : names.join(' · ') + ' 경계까지 칠했어요', 2000);
        return names;
      });
    });
  }

  /* 링크에 담긴 장소들을 저장한다 — 겹치는 곳은 건너뛴다 */
  function importPlaces(list) {
    var now = Date.now();
    var added = [], dup = [];
    list.forEach(function (raw) {
      var p = importablePlace(raw);
      if (!p) return;
      var hit = findSavedPlace(p.name, p.lat, p.lon);
      if (hit) { dup.push(hit); return; }
      p.id = uid('p');
      p.createdAt = now;
      p.updatedAt = now;
      var pr = regionOfPlace(p);
      if (pr.length) p.region = pr;
      state.places.push(p);
      added.push(p);
    });

    if (added.length) {
      saveState();
      filterCat = 'all'; filterType = 'all'; filterScope = 'all';   // 새로 담은 곳이 가려지지 않게
      selectedId = added[0].id;
      if (currentTab !== 'map' && typeof switchTab === 'function') switchTab('map');
      setSheet(false);
      renderFilters();
      renderSheet();
      renderMap();
      if (map) {
        var withPts = added.filter(hasCoords);
        if (withPts.length === 1) flyToPlace(withPts[0]);
        else if (withPts.length > 1) {
          try {
            var b = L.latLngBounds(withPts.map(function (p) { return [p.lat, p.lon]; }));
            if (b && b.isValid && b.isValid()) map.fitBounds(b.pad(0.6), { maxZoom: 15 });
          } catch (e) {}
        }
      }
      if (currentTab === 'trip') renderTrip();
    } else if (dup.length) {
      selectedId = dup[0].id;
      if (currentTab !== 'map' && typeof switchTab === 'function') switchTab('map');
      renderSheet();
      renderMap();
      if (map) flyToPlace(dup[0]);
    }

    toast(importToast(added, dup), 3200);
    lastImportToastAt = Date.now();

    if (added.length) {
      try { runImportBoundaries(added); } catch (e) {}
    }
    return { added: added, dup: dup };
  }

  /* 주소에 #add= · ?add= 가 있으면 담고 주소를 비운다. 담았으면 true */
  function handleAddLink() {
    var raw = addParamRaw();
    if (!raw) return false;
    stripAddParam();                       // 먼저 지워 새로고침해도 다시 담기지 않게
    var list = decodeAddList(raw);
    if (!list) { toast('링크에 담긴 장소 정보를 읽지 못했어요', 3000); return true; }
    var res = importPlaces(list);
    // 링크로 담은 곳은 사파리를 바로 닫아도 클라우드에 남도록 1.5초 디바운스를 기다리지 않고 바로 올린다
    if (res && res.added.length && cloudConnected()) {
      try {
        if (cloudTimer) { clearTimeout(cloudTimer); cloudTimer = null; }
        cloudPending = true;
        saveCloud();
        cloudFlush(true);
      } catch (e) {}
    }
    return true;
  }

  /* ============================================================
     8. 장소 상세
     ============================================================ */
  var detailPlaceId = null;      // 지금 열린 장소 상세의 장소 id (없으면 null)

  /* 장소 상세의 ‘먹을 메뉴’ 칸 — 맛집 · 카페에만 보인다 */
  function detailMenusHtml(p) {
    if (!isMenuType(p.type)) return '';
    var menus = cleanMenuList(p.menus);
    var stSet = {};
    starredMenusOf(p).forEach(function (m) { stSet[normName(m)] = 1; });
    var items = menus.map(function (m, i) { return { name: m, idx: i, on: !!stSet[normName(m)] }; });
    // ★ 별표한 메뉴가 맨 위로 — 별표 안/밖은 기존 순서 그대로
    var ordered = items.filter(function (x) { return x.on; }).concat(items.filter(function (x) { return !x.on; }));
    var starN = items.filter(function (x) { return x.on; }).length;
    var rows = ordered.map(function (x) {
      var m = x.name;
      return '<li class="menu-item' + (x.on ? ' is-starred' : '') + '">' +
        '<button class="menu-star' + (x.on ? ' on' : '') + '" type="button" data-menu-star="' + x.idx + '"' +
          ' aria-pressed="' + (x.on ? 'true' : 'false') + '"' +
          ' aria-label="' + esc(m) + (x.on ? ' 맛있어요 별표 빼기' : ' 맛있어요로 별표') + '">' +
          (x.on ? '★' : '☆') + '</button>' +
        '<span class="menu-name">' + esc(m) + '</span>' +
        '<button class="menu-del" type="button" data-menu-del="' + x.idx + '" aria-label="' + esc(m) + ' 메뉴에서 빼기">×</button></li>';
    }).join('');
    return '<div class="detail-section menu-section" id="detail-menus">' +
      '<div class="ds-head"><span class="ds-title">' + (p.type === 'cafe' ? '☕' : '🍽️') + ' 먹을 메뉴</span>' +
        (menus.length ? '<span class="ds-count">' + menus.length + '개' + (starN ? ' · ★ ' + starN : '') + '</span>' : '') + '</div>' +
      (menus.length ? '<ul class="menu-list">' + rows + '</ul>'
        : '<div class="ds-empty">아직 적은 메뉴가 없어요. 아래에서 바로 담아 보세요.</div>') +
      '<div class="add-row">' +
        '<input class="input" id="detail-menu-input" type="text" autocomplete="off" enterkeyhint="done" placeholder="' +
          (p.type === 'cafe' ? '예: 아인슈페너, 말차 라떼' : '예: 시그니처 파스타, 치즈 케이크') + '">' +
        '<button class="btn-quiet" type="button" data-p="menu-add">추가</button>' +
      '</div>' +
    '</div>';
  }

  /* 장소 상세의 ‘살 것 품목’ 칸 — 쇼핑 장소에만 보인다 (state.shopping 이 원본) */
  function detailShopHtml(p) {
    if (p.type !== 'shop') return '';
    var items = shopList().filter(function (it) { return it.placeId === p.id; }).sort(shopItemOrder);
    var left = items.filter(function (it) { return !it.done; }).length;
    var count = items.length ? items.length + '개' + (left ? ' · ' + left + '개 남음' : ' · 모두 샀어요') : '';
    var rows = items.map(function (it) {
      var meta = [];
      if (it.kind) meta.push('<span class="si-kind">' + esc(it.kind) + '</span>');
      if (it.memo) meta.push('<span>' + esc(shortName(it.memo)) + '</span>');
      var metaHtml = '';
      for (var mi = 0; mi < meta.length; mi++) {
        if (mi) metaHtml += '<span class="si-dot">·</span>';
        metaHtml += meta[mi];
      }
      return '<li class="lsi' + (it.done ? ' is-done' : '') + '" data-lsi="' + esc(it.id) + '">' +
        '<button class="shop-check" type="button" data-p-shop-check="' + esc(it.id) + '"' +
          ' aria-pressed="' + (it.done ? 'true' : 'false') + '"' +
          ' aria-label="' + (it.done ? '구매 완료 취소' : '구매 완료로 표시') + '">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7"/></svg></button>' +
        '<span class="lsi-main"><span class="lsi-name">' + esc(it.name) + '</span>' +
          (metaHtml ? '<span class="lsi-meta">' + metaHtml + '</span>' : '') +
        '</span>' +
        '<button class="lsi-del" type="button" data-p-shop-del="' + esc(it.id) + '" aria-label="' + esc(it.name) + ' 살 것에서 지우기">×</button>' +
      '</li>';
    }).join('');
    return '<div class="detail-section shop-link-section" id="detail-shop">' +
      '<div class="ds-head"><span class="ds-title">🛍️ 살 것 품목</span>' +
        (count ? '<span class="ds-count">' + esc(count) + '</span>' : '') + '</div>' +
      (items.length ? '<ul class="lsi-list">' + rows + '</ul>'
        : '<div class="ds-empty">아직 담은 살 것이 없어요. 아래에서 바로 담으면 ‘살 것’ 탭에도 들어가요.</div>') +
      '<div class="add-row">' +
        '<input class="input" id="detail-shop-input" type="text" autocomplete="off" enterkeyhint="done" placeholder="살 것 품목 추가 (예: 립밤, 향수)">' +
        '<button class="btn-quiet" type="button" data-p="shop-add">추가</button>' +
      '</div>' +
    '</div>';
  }

  /* 상세 모달이 열려 있으면 새 내용으로 다시 그린다 (스크롤 위치 유지) */
  function refreshDetailIfOpen() {
    if (!detailPlaceId) return;
    var modal = $('#detail-modal');
    if (!modal) return;
    var body = modal.querySelector('.modal-body');
    var top = body ? body.scrollTop : 0;
    var id = detailPlaceId;
    openPlaceDetail(id);
    var nb = document.querySelector('#detail-modal .modal-body');
    if (nb) nb.scrollTop = top;
  }

  function addPlaceMenus(p) {
    var input = $('#detail-menu-input');
    if (!input) return;
    var add = cleanMenuList(input.value);
    if (!add.length) { toast('메뉴를 적어 주세요'); return; }
    var cur = cleanMenuList(p.menus);
    add.forEach(function (m) {
      if (!cur.some(function (x) { return normName(x) === normName(m); })) cur.push(m);
    });
    p.menus = cleanMenuList(cur);
    var nextStar = cleanStarredMenus(p.starredMenus, p.menus);
    if (nextStar.length) p.starredMenus = nextStar; else delete p.starredMenus;
    p.updatedAt = Date.now();
    saveState();
    refreshDetailIfOpen();
    toast(add.length === 1
      ? '‘' + shortName(add[0]) + '’' + objParticle(add[0]) + ' 메뉴에 담았어요'
      : '메뉴 ' + add.length + '개를 담았어요', 1800);
  }

  function removePlaceMenu(p, idx) {
    var cur = cleanMenuList(p.menus);
    if (idx < 0 || idx >= cur.length) return;
    cur.splice(idx, 1);
    if (cur.length) p.menus = cur; else delete p.menus;
    var nextStar = cleanStarredMenus(p.starredMenus, p.menus);   // 뺀 메뉴는 별표 목록에서도 정리
    if (nextStar.length) p.starredMenus = nextStar; else delete p.starredMenus;
    p.updatedAt = Date.now();
    saveState();
    refreshDetailIfOpen();
    toast('메뉴를 뺐어요');
  }

  /* ★ 먹을 메뉴 별표 토글 — 저장하고 상세를 바로 다시 그린다 (별표 메뉴는 맨 위로) */
  function togglePlaceMenuStar(p, idx) {
    var cur = cleanMenuList(p.menus);
    if (idx < 0 || idx >= cur.length) return false;
    var name = cur[idx], k = normName(name);
    var list = starredMenusOf(p);
    var hit = -1;
    for (var i = 0; i < list.length; i++) if (normName(list[i]) === k) { hit = i; break; }
    if (hit >= 0) list.splice(hit, 1); else list.push(name);
    list = cleanStarredMenus(list, cur);
    if (list.length) p.starredMenus = list; else delete p.starredMenus;
    p.updatedAt = Date.now();
    saveState();
    refreshDetailIfOpen();
    var on = list.some(function (m) { return normName(m) === k; });
    toast(on ? '★ ‘' + shortName(name) + '’ 맛있어요로 표시했어요' : '‘' + shortName(name) + '’ 별표를 뺐어요', 1800);
    return on;
  }

  /* 쇼핑 장소 상세에서 바로 살 것 품목을 담는다 → state.shopping 에 들어가고 살 것 탭에도 바뀜 */
  function addShopFromDetail(p) {
    var input = $('#detail-shop-input');
    if (!input) return;
    var names = cleanMenuList(input.value);
    if (!names.length) { toast('살 것 품목을 적어 주세요'); return; }
    var reg = shopPlaceRegion(p);
    var now = Date.now();
    var added = [];
    names.forEach(function (name) {
      var it = cleanShopItem({
        name: name, shop: p.name, country: reg.country, city: reg.city,
        scope: reg.scope, placeId: p.id
      });
      if (!it) return;
      it.id = uid('s');
      it.createdAt = now; it.updatedAt = now;
      it.serverOwned = false;
      shopList().push(it);
      added.push(it);
    });
    if (!added.length) return;
    openShopPath(added[added.length - 1]);
    saveShop();
    renderShop();
    refreshDetailIfOpen();
    toast(added.length === 1
      ? '‘' + shortName(added[0].name) + '’' + objParticle(added[0].name) + ' 살 것에 담았어요'
      : '살 것 ' + added.length + '개를 담았어요', 2200);
  }

  /* 장소 상세의 ‘있는 동네’ 칸 — 체인점일 때만 보인다 */
  function detailChainRegionsHtml(p) {
    if (!p.isChain) return '';
    var list = chainRegionsOf(p);
    var chips = list.map(function (path, i) {
      var label = chainRegionLabel(path);
      return '<button class="menu-chip region-chip" type="button" data-chain-region-del="' + i + '" aria-label="' + esc(label) + ' 동네 빼기">' +
        '<span>' + esc(label) + '</span><span class="mc-x" aria-hidden="true">×</span></button>';
    }).join('');
    return '<div class="detail-section chain-region-section" id="detail-chain-regions">' +
      '<div class="ds-head"><span class="ds-title">📍 있는 동네</span>' +
        (list.length ? '<span class="ds-count">' + list.length + '곳</span>' : '') + '</div>' +
      (list.length ? '<div class="e-menu-list">' + chips + '</div>'
        : '<div class="ds-empty">아직 고른 동네가 없어요. 동네를 넣으면 지역별 목록과 지도 경계에도 함께 나타나요.</div>') +
      '<div class="add-row">' +
        '<input class="input" id="detail-chain-region-input" type="text" autocomplete="off" enterkeyhint="done" placeholder="동네 추가 (예: 서울 강남구, 경기 양주시 옥정동)">' +
        '<button class="btn-quiet" type="button" data-p="region-add">추가</button>' +
      '</div>' +
    '</div>';
  }
  function addChainRegionsFromDetail(p) {
    var input = $('#detail-chain-region-input');
    if (!input) return;
    var extra = parseChainRegionText(input.value);
    if (!extra.length) { toast('동네를 적어 주세요'); return; }
    var cur = chainRegionsOf(p);
    var next = cleanChainRegions(cur.concat(extra));
    var addedN = next.length - cur.length;
    if (!addedN) { toast('이미 있는 동네예요'); input.value = ''; return; }
    p.chainRegions = next;
    p.updatedAt = Date.now();
    saveState();
    refreshDetailIfOpen();
    renderFilters();
    renderSheet();
    renderMap();
    kickChainRegionBoundaries(next);
    toast(addedN === 1
      ? '‘' + shortName(chainRegionLabel(next[next.length - 1])) + '’ 동네를 담았어요'
      : '동네 ' + addedN + '곳을 담았어요', 1800);
  }
  function removeChainRegionFromDetail(p, idx) {
    var cur = chainRegionsOf(p);
    if (idx < 0 || idx >= cur.length) return;
    var removed = cur[idx];
    cur.splice(idx, 1);
    if (cur.length) p.chainRegions = cur; else delete p.chainRegions;
    p.updatedAt = Date.now();
    saveState();
    refreshDetailIfOpen();
    renderFilters();
    renderSheet();
    renderMap();
    toast('‘' + shortName(chainRegionLabel(removed)) + '’ 동네를 뺐어요', 1600);
  }

  /* 장소 상세의 토글 — 가고 싶은 곳: 📌 꼭 갈 곳 고정 / 다녀온 곳: ★ 맛있었던 집 + 📤 공유 버튼 */
  function detailRevisitRowHtml(p) {
    var html = '<div class="detail-revisit-row">';
    if (p.category === 'visited') {
      var onR = !!p.revisit;
      html += '<button class="chip revisit-chip" type="button" data-p="revisit" aria-pressed="' + onR + '"' +
        ' aria-label="' + (onR ? '맛있었던 집 별표 빼기' : '맛있었던 집으로 별표') + '">' +
        revisitChipInner(onR) + '</button>';
    } else {
      var onP = !!p.pinned;
      html += '<button class="chip pin-chip" type="button" data-p="pin" aria-pressed="' + onP + '"' +
        ' aria-label="' + (onP ? '꼭 갈 곳 고정 빼기' : '꼭 갈 곳으로 고정') + '">' +
        pinChipInner(onP) + '</button>';
    }
    html += '<button class="chip share-chip" type="button" data-p="share" aria-label="이 장소 추천 공유·복사">' +
      '<span class="c-emoji" aria-hidden="true">📤</span>공유</button>';
    return html + '</div>';
  }

  function openPlaceDetail(id) {
    var p = state.places.filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    selectedId = id;
    detailPlaceId = id;
    setTimeout(renderMarkers, 0);

    var t = TYPES[p.type] || TYPES.other;
    var isWish = p.category === 'wish';
    var b = p.boundaryId ? bmeta[p.boundaryId] : null;
    var rows = [];

    var locText = hasCoords(p)
      ? esc(p.addr || (p.lat.toFixed(4) + ', ' + p.lon.toFixed(4)))
      : esc(p.addr || (p.isChain ? '전국 (여러 지점)' : '위치 미정'));
    rows.push(['위치', locText]);
    if (p.isChain) rows.push(['체인점', '🏪 여러 지점' + (p.chainNote ? ' · ' + esc(p.chainNote) : '')]);
    if (b && b.name) {
      rows.push(['경계', esc(b.name) + ' · ' + esc(LEVEL_LABEL[b.level] || b.level || '')]);
    } else if (p.boundaryId) {
      rows.push(['경계', '경계 정보를 불러오지 못했어요']);
    }
    if (p.date && !isWish) rows.push(['다녀온 날', esc(fmtDateLong(p.date))]);
    if (p.rating) rows.push(['별점', '<span style="color:var(--gold);letter-spacing:1px">' + stars(p.rating) + '</span>']);
    if (p.memo) rows.push(['메모', esc(p.memo)]);

    var href = safeLink(p.link);
    var lk = href ? linkInfo(href) : null;
    var linkHtml = lk
      ? '<a class="place-link" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' +
          '<span class="pl-ico" aria-hidden="true">' + lk.icon + '</span>' +
          '<span class="pl-main">' +
            '<span class="pl-label">' + esc(linkOpenLabel(lk)) + '</span>' +
            '<span class="pl-host">' + esc(linkHostPath(href)) + '</span>' +
          '</span>' +
          '<span class="pl-go" aria-hidden="true">↗</span>' +
        '</a>'
      : '';

    var root = $('#modal-root');
    if (!root) return;
    root.innerHTML =
      '<div class="modal" id="detail-modal"><div class="modal-panel">' +
        '<div class="modal-head"><button class="link" type="button" data-p="close">닫기</button>' +
        '<h2>장소</h2><span style="min-width:44px"></span></div>' +
        '<div class="modal-body">' +
          '<div class="detail-top">' +
            '<div class="detail-emoji' + (isWish ? ' wish' : '') + '">' + t.emoji + '</div>' +
            '<div><div class="detail-name">' + esc(p.name) + '</div>' +
              '<div class="detail-sub">' + t.label +
              (p.type === 'restaurant' && p.cuisine ? ' <span class="detail-cuisine">' + esc(p.cuisine) + '</span>' : '') +
              (p.isChain ? ' <span class="detail-chain">🏪 체인점</span>' : '') +
              (p.pinned ? ' <span class="detail-pin">' + pinIcoSvg() + ' 꼭 갈 곳</span>' : '') +
              (p.revisit ? ' <span class="detail-revisit">★ 맛있었던 집</span>' : '') +
              ' · ' + (isWish ? '가고 싶은 곳' : '다녀온 곳') + '</div></div>' +
            (isWish
              ? '<button class="detail-star detail-pin-btn' + (p.pinned ? ' on' : '') + '" type="button" data-p="pin-top"' +
                  ' aria-pressed="' + (p.pinned ? 'true' : 'false') + '"' +
                  ' aria-label="' + (p.pinned ? '꼭 갈 곳 고정 빼기' : '꼭 갈 곳으로 고정') + '">' + pinIcoSvg() + '</button>'
              : '<button class="detail-star' + (p.revisit ? ' on' : '') + '" type="button" data-p="star-top"' +
                  ' aria-pressed="' + (p.revisit ? 'true' : 'false') + '"' +
                  ' aria-label="' + (p.revisit ? '맛있었던 집 별표 빼기' : '맛있었던 집으로 별표') + '">' +
                  (p.revisit ? '★' : '☆') + '</button>') +
          '</div>' +
          '<div class="detail-meta">' +
            rows.map(function (r) {
              return '<div class="meta-row"><span class="k">' + r[0] + '</span>' +
                '<span class="v">' + r[1] + '</span></div>';
            }).join('') +
          '</div>' +
          detailRevisitRowHtml(p) +
          detailChainRegionsHtml(p) +
          detailMenusHtml(p) +
          detailShopHtml(p) +
          linkHtml +
          (hasCoords(p) && (!p.boundaryId || !b)
            ? '<button class="link-btn" type="button" data-p="rebnd">이 장소의 경계 다시 찾기 →</button>'
            : '') +
          '<div class="detail-actions">' +
            '<button class="btn-ghost" type="button" data-p="del">삭제</button>' +
            '<button class="btn-primary" type="button" data-p="edit">수정</button>' +
          '</div>' +
        '</div>' +
      '</div></div>';

    var modal = $('#detail-modal');
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) { closeDetail(); return; }
      var menuStar = ev.target.closest('[data-menu-star]');
      if (menuStar) { togglePlaceMenuStar(p, +menuStar.getAttribute('data-menu-star')); return; }
      var menuDel = ev.target.closest('[data-menu-del]');
      if (menuDel) { removePlaceMenu(p, +menuDel.getAttribute('data-menu-del')); return; }
      var regDel = ev.target.closest('[data-chain-region-del]');
      if (regDel) { removeChainRegionFromDetail(p, +regDel.getAttribute('data-chain-region-del')); return; }
      var shopChk = ev.target.closest('[data-p-shop-check]');
      if (shopChk) { toggleShopDone(shopChk.getAttribute('data-p-shop-check')); return; }
      var shopDel = ev.target.closest('[data-p-shop-del]');
      if (shopDel) { deleteShopItem(shopDel.getAttribute('data-p-shop-del')); return; }
      var btn = ev.target.closest('[data-p]');
      if (!btn) return;
      var act = btn.getAttribute('data-p');
      if (act === 'close') closeDetail();
      else if (act === 'edit') { closeDetail(); openEditor(p); }
      else if (act === 'pin' || act === 'pin-top') togglePlacePin(p.id);
      else if (act === 'revisit' || act === 'star-top') togglePlaceRevisit(p.id);
      else if (act === 'share') sharePlaceFromDetail(p);
      else if (act === 'menu-add') addPlaceMenus(p);
      else if (act === 'region-add') addChainRegionsFromDetail(p);
      else if (act === 'shop-add') addShopFromDetail(p);
      else if (act === 'del') {
        confirmDialog('이 장소를 삭제할까요?', esc(p.name), '삭제', function () {
          // 비서가 담아 준 곳을 지우면, 앱을 다시 열어도 places.json 에서 또 들어오지 않게 기억해 둔다
          if (p.srcId) {
            if (!Array.isArray(state.dismissed)) state.dismissed = [];
            if (state.dismissed.indexOf(p.srcId) < 0) state.dismissed.push(p.srcId);
          }
          state.places = state.places.filter(function (x) { return x.id !== p.id; });
          // 이 장소에 연결해 둔 살 것은 연결만 끊는다 (품목·매장 이름은 그대로 남는다)
          var unlinked = unlinkPlaceFromShopping(p.id);
          saveState();
          closeDetail();
          selectedId = null;
          renderSheet();
          renderMap();
          if (unlinked) renderShop();
          if (currentTab === 'trip') renderTrip();
          toast('삭제했어요');
        }, true);
      } else if (act === 'rebnd') {
        refetchBoundary(p);
      }
    });

    var menuInput = $('#detail-menu-input');
    if (menuInput) menuInput.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); addPlaceMenus(p); }
    });
    var shopInput = $('#detail-shop-input');
    if (shopInput) shopInput.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); addShopFromDetail(p); }
    });
    var regInput = $('#detail-chain-region-input');
    if (regInput) regInput.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); addChainRegionsFromDetail(p); }
    });
  }

  function closeDetail() {
    detailPlaceId = null;
    var root = $('#modal-root');
    if (root) root.innerHTML = '';
  }

  function refetchBoundary(p) {
    closeDetail();
    if (!hasCoords(p)) { toast('위치가 없는 장소는 경계를 찾을 수 없어요'); return; }
    toast('경계를 다시 찾는 중…', 1600);
    resolveBoundary(p.lat, p.lon, { cc: p.cc, addr: null }).then(function (res) {
      if (!res.chosen) { toast('경계를 찾지 못했어요'); return; }
      var id = saveBoundary(res.chosen);
      if (!id) { toast('경계를 저장하지 못했어요'); return; }
      p.boundaryId = id;
      p.bndName = res.chosen.name;
      p.bndLevel = res.chosen.level;
      if (!p.country && res.country) p.country = res.country;
      if (!p.cc && res.cc) p.cc = res.cc;
      p.region = regionOfPlace(p);
      rememberCoord(p.lat, p.lon, id);
      saveState();
      renderMap();
      renderSheet();
      toast((res.chosen.name || '경계') + ' 로 표시했어요');
    }, function () { toast('경계를 찾지 못했어요'); });
  }

  /* ============================================================
     9. 여행 기록
     ============================================================ */
  function tripDays(t) {
    var days = [];
    var s = parseISO(t.start), e = parseISO(t.end);
    if (!s || !e || e < s) return days;
    var d = new Date(s.getTime()), n = 1;
    while (d <= e && days.length < 400) {
      days.push({ iso: isoOf(d), el: n++ });
      d = addDays(d, 1);
    }
    return days;
  }

  function dayInfo(t, iso) {
    var manual = (t.days && t.days[iso]) || null;
    var dayPlaces = state.places.filter(function (p) { return p.date === iso; });
    var visited = dayPlaces.filter(function (p) { return p.category === 'visited'; });
    var pool = visited.length ? visited : dayPlaces;

    var country = '', city = '', cc = '';
    if (pool.length) {
      var cs = tally(pool.map(function (p) { return p.country; }).filter(Boolean));
      country = cs.length ? cs[0][0] : '';
      var withCc = pool.filter(function (p) { return p.country === country && p.cc; })[0];
      cc = withCc ? withCc.cc : '';
      var ct = tally(pool.map(function (p) { return p.city; }).filter(Boolean));
      city = ct.length ? ct[0][0] : '';
    }
    if (manual && manual.manual) {
      country = manual.country || '';
      city = manual.city || '';
      cc = manual.cc || '';
    } else if (!country && t.country) {
      country = t.country;
      cc = t.cc || '';
      if (!city && t.city) city = t.city;
    }
    return { country: country, city: city, cc: cc, count: pool.length, places: pool };
  }

  function knownCountries() {
    var m = new Map();
    state.places.forEach(function (p) {
      if (p.country && !m.has(p.country)) m.set(p.country, p.cc || '');
    });
    state.trips.forEach(function (t) {
      if (t.country && !m.has(t.country)) m.set(t.country, t.cc || '');
      Object.keys(t.days || {}).forEach(function (iso) {
        var d = t.days[iso];
        if (d && d.country && !m.has(d.country)) m.set(d.country, d.cc || '');
      });
    });
    return Array.from(m.entries()).map(function (e) { return { name: e[0], cc: e[1] }; });
  }

  function knownCities() {
    var s = new Set();
    state.places.forEach(function (p) { if (p.city) s.add(p.city); });
    state.trips.forEach(function (t) {
      if (t.city) s.add(t.city);
      Object.keys(t.days || {}).forEach(function (iso) {
        var d = t.days[iso];
        if (d && d.city) s.add(d.city);
      });
    });
    return Array.from(s);
  }

  function collectTravel() {
    var countries = new Map(), cities = new Set();
    state.trips.forEach(function (t) {
      tripDays(t).forEach(function (d) {
        var info = dayInfo(t, d.iso);
        if (info.country && !countries.has(info.country)) countries.set(info.country, info.cc || '');
        if (info.city) cities.add(info.city);
      });
    });
    state.places.forEach(function (p) {
      if (p.category !== 'visited') return;
      if (p.country && !countries.has(p.country)) countries.set(p.country, p.cc || '');
      if (p.city) cities.add(p.city);
    });
    return { countries: Array.from(countries.entries()), cities: Array.from(cities) };
  }

  function summaryHtml() {
    var tr = collectTravel();
    var flags = tr.countries.map(function (c) { return flag(c[1]); }).join(' ');
    var visited = state.places.filter(function (p) { return p.category === 'visited'; }).length;
    var title = tr.countries.length
      ? tr.countries.length + '개국 ' + tr.cities.length + '개 도시를 담았어요'
      : '아직 여행 기록이 없어요';
    return '<div class="summary">' +
      '<div class="s-flags">' + (flags || '🧳') + '</div>' +
      '<div class="s-title">' + esc(title) + '</div>' +
      '<div class="s-stats">' +
        '<div class="s-stat"><b>' + state.trips.length + '</b><span>여행</span></div>' +
        '<div class="s-stat"><b>' + visited + '</b><span>다녀온 곳</span></div>' +
        '<div class="s-stat"><b>' + (state.places.length - visited) + '</b><span>가고 싶은 곳</span></div>' +
      '</div></div>';
  }

  function dayRowHtml(t, d, info) {
    var empty = !info.country;
    return '<button class="day-row' + (empty ? ' is-empty' : '') + '" type="button" ' +
      'data-tripday="' + esc(t.id) + '" data-day="' + esc(d.iso) + '">' +
      '<span class="day-badge">D' + d.el + '</span>' +
      '<span class="day-date">' + fmtDay(d.iso) + '</span>' +
      '<span class="day-place">' +
        '<span class="day-country">' +
          (info.country ? '<span class="flag">' + flag(info.cc) + '</span>' + esc(info.country) : '국가 미정') +
        '</span>' +
        (info.city ? '<span class="day-city">' + esc(info.city) + '</span>' : '') +
      '</span>' +
      '<span class="day-n">' + (info.count ? info.count + '곳' : '') + '</span>' +
      '<span class="day-chevron"><svg viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg></span>' +
      '</button>';
  }

  function tripCardHtml(t) {
    var days = tripDays(t);
    var infos = days.map(function (d) { return { d: d, info: dayInfo(t, d.iso) }; });
    var ccs = [];
    infos.forEach(function (x) { if (x.info.cc && ccs.indexOf(x.info.cc) < 0) ccs.push(x.info.cc); });
    var flags = ccs.map(flag).join(' ');
    var stats = infos.reduce(function (n, x) { return n + x.info.count; }, 0);

    return '<article class="trip-card">' +
      '<div class="trip-head">' +
        '<div class="trip-emoji">🧳</div>' +
        '<div class="trip-main">' +
          '<div class="trip-title">' + esc(t.title || '여행') + '</div>' +
          '<div class="trip-dates">' + esc(fmtDateLong(t.start)) + ' – ' + esc(fmtDateShort(t.end, t.start)) +
            ' · ' + stats + '곳</div>' +
          '<div class="trip-flags">' + (flags || '<span style="color:var(--ink-3);font-size:11px">국가 미정</span>') + '</div>' +
        '</div>' +
        '<div class="trip-side">' +
          '<span class="trip-days-badge">' + days.length + '일</span>' +
          '<button class="trip-del" type="button" data-trip-edit="' + esc(t.id) + '">편집</button>' +
        '</div>' +
      '</div>' +
      '<div class="day-list">' +
        (days.length ? infos.map(function (x) { return dayRowHtml(t, x.d, x.info); }).join('')
          : '<div class="empty-block">날짜를 확인해 주세요</div>') +
      '</div>' +
    '</article>';
  }

  function renderTrip() {
    var box = $('#trip-screen');
    if (!box) return;
    var trips = state.trips.slice().sort(function (a, b) {
      return String(b.start || '').localeCompare(String(a.start || ''));
    });
    box.innerHTML =
      '<div class="screen-head"><div><h2>여행 기록</h2>' +
        '<p>Day별로 어느 나라에 있었는지 남겨 보세요</p></div>' +
        '<button class="btn-primary" type="button" id="btn-add-trip">+ 새 여행</button></div>' +
      summaryHtml() +
      (trips.length
        ? trips.map(tripCardHtml).join('')
        : '<div class="empty-block"><span class="big">🧳</span>아직 여행 기록이 없어요.<br>' +
          '‘새 여행’으로 날짜를 정하면<br>Day별 국가가 자동으로 채워져요.</div>');
  }

  function openTripEditor(trip) {
    var t = trip || null;
    var start = t ? t.start : todayISO();
    var end = t ? t.end : isoOf(addDays(new Date(), 2));
    var root = $('#modal-root');
    if (!root) return;
    root.innerHTML =
      '<div class="modal" id="trip-modal"><div class="modal-panel">' +
        '<div class="modal-head"><button class="link" type="button" data-t="cancel">취소</button>' +
        '<h2>' + (t ? '여행 수정' : '새 여행') + '</h2>' +
        '<button class="save" type="button" data-t="save">저장</button></div>' +
        '<div class="modal-body">' +
          '<div class="field"><label for="t-title">여행 이름</label>' +
            '<input class="input" id="t-title" type="text" placeholder="예: 겨울 안시 여행" ' +
            'value="' + esc(t ? (t.title || '') : '') + '"></div>' +
          '<div class="field"><span class="field-label">기간</span>' +
            '<div style="display:flex;gap:8px">' +
              '<input class="input" id="t-start" type="date" value="' + esc(start) + '">' +
              '<input class="input" id="t-end" type="date" value="' + esc(end) + '">' +
            '</div></div>' +
          '<div class="field"><label for="t-country">대표 국가 (선택)</label>' +
            '<input class="input" id="t-country" type="text" list="dl-country" placeholder="예: 프랑스" ' +
            'value="' + esc(t ? (t.country || '') : '') + '">' +
            '<datalist id="dl-country">' +
              knownCountries().map(function (c) { return '<option value="' + esc(c.name) + '">'; }).join('') +
            '</datalist>' +
            '<p class="sub" style="margin-top:6px;font-size:11.5px;color:var(--ink-3)">' +
              '기록이 없는 날은 이 나라로 표시돼요.</p></div>' +
          (t ? '<button class="link-btn" type="button" data-t="del" style="color:#A3342A">이 여행 삭제</button>' : '') +
        '</div>' +
      '</div></div>';

    var modal = $('#trip-modal');
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) { modal.remove(); return; }
      var btn = ev.target.closest('[data-t]');
      if (!btn) return;
      var act = btn.getAttribute('data-t');
      if (act === 'cancel') { modal.remove(); return; }
      if (act === 'del') {
        confirmDialog('이 여행을 삭제할까요?', esc(t.title || '여행'), '삭제', function () {
          state.trips = state.trips.filter(function (x) { return x.id !== t.id; });
          saveState();
          modal.remove();
          renderTrip();
          toast('삭제했어요');
        }, true);
        return;
      }
      if (act === 'save') {
        var title = ($('#t-title').value || '').trim();
        var st = $('#t-start').value;
        var en = $('#t-end').value;
        var cname = ($('#t-country').value || '').trim();
        if (!st || !en) { toast('기간을 정해 주세요'); return; }
        if (parseISO(en) < parseISO(st)) { toast('끝나는 날이 시작일보다 빨라요'); return; }
        var cc = '';
        knownCountries().forEach(function (c) { if (c.name === cname) cc = c.cc || ''; });
        if (t) {
          t.title = title || t.title;
          t.start = st; t.end = en;
          t.country = cname; t.cc = cc;
        } else {
          state.trips.push({
            id: uid('t'), title: title || defaultTripTitle(st),
            start: st, end: en, country: cname, cc: cc, days: {}, createdAt: Date.now()
          });
        }
        saveState();
        modal.remove();
        renderTrip();
        toast('여행을 저장했어요');
      }
    });
  }

  function defaultTripTitle(iso) {
    var d = parseISO(iso) || new Date();
    return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 여행';
  }

  function openDayEditor(tripId, iso) {
    var t = state.trips.filter(function (x) { return x.id === tripId; })[0];
    if (!t) return;
    var info = dayInfo(t, iso);
    var manual = (t.days && t.days[iso]) || {};
    var root = $('#modal-root');
    if (!root) return;

    var datalist = knownCountries().map(function (c) {
      return '<option value="' + esc(c.name) + '">';
    }).join('');
    var cityList = knownCities().map(function (c) {
      return '<option value="' + esc(c) + '">';
    }).join('');

    root.innerHTML =
      '<div class="modal" id="day-modal"><div class="modal-panel">' +
        '<div class="modal-head"><button class="link" type="button" data-d="cancel">닫기</button>' +
        '<h2>Day 기록</h2><button class="save" type="button" data-d="save">저장</button></div>' +
        '<div class="modal-body">' +
          '<div class="detail-top">' +
            '<div class="detail-emoji">' + (info.cc ? flag(info.cc) : '🗓') + '</div>' +
            '<div><div class="detail-name" style="font-size:16px">' + esc(fmtDateLong(iso)) + '</div>' +
              '<div class="detail-sub">' + esc(t.title || '여행') + ' · ' +
              (info.count ? info.count + '곳 기록' : '기록 없음') + '</div></div>' +
          '</div>' +
          '<div class="field"><label for="d-country">국가</label>' +
            '<input class="input" id="d-country" type="text" list="dl-dc" placeholder="예: 프랑스" ' +
            'value="' + esc(manual.manual ? (manual.country || '') : info.country) + '">' +
            '<datalist id="dl-dc">' + datalist + '</datalist></div>' +
          '<div class="field"><label for="d-city">도시 · 지역</label>' +
            '<input class="input" id="d-city" type="text" list="dl-dci" placeholder="예: 안시" ' +
            'value="' + esc(manual.manual ? (manual.city || '') : info.city) + '">' +
            '<datalist id="dl-dci">' + cityList + '</datalist></div>' +
          '<div class="field"><label for="d-note">메모</label>' +
            '<textarea class="textarea" id="d-note" rows="2" placeholder="그날의 기억">' +
            esc(manual.note || '') + '</textarea></div>' +
          (info.places.length
            ? '<div class="field"><span class="field-label">이날 담은 곳</span>' +
              '<div class="results">' + info.places.map(function (p) {
                var tt = TYPES[p.type] || TYPES.other;
                return '<div class="result"><span class="result-pin">' + tt.emoji + '</span>' +
                  '<span class="result-main"><span class="result-name">' + esc(p.name) + '</span>' +
                  '<span class="result-sub">' + esc(tt.label) + (p.city ? ' · ' + esc(p.city) : '') +
                  '</span></span></div>';
              }).join('') + '</div></div>'
            : '') +
          '<button class="link-btn" type="button" data-d="auto">기록에서 자동으로 채우기</button>' +
        '</div>' +
      '</div></div>';

    var modal = $('#day-modal');
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) { modal.remove(); return; }
      var btn = ev.target.closest('[data-d]');
      if (!btn) return;
      var act = btn.getAttribute('data-d');
      if (act === 'cancel') { modal.remove(); return; }
      if (act === 'auto') {
        if (t.days) delete t.days[iso];
        saveState();
        modal.remove();
        renderTrip();
        toast('기록에서 다시 채웠어요');
        return;
      }
      if (act === 'save') {
        var country = ($('#d-country').value || '').trim();
        var city = ($('#d-city').value || '').trim();
        var note = ($('#d-note').value || '').trim();
        var cc = '';
        knownCountries().forEach(function (c) { if (c.name === country) cc = c.cc || ''; });
        if (!country && !city && !note) {
          if (t.days) delete t.days[iso];
        } else {
          t.days = t.days || {};
          t.days[iso] = { country: country, city: city, note: note, cc: cc, manual: true };
        }
        saveState();
        modal.remove();
        renderTrip();
        toast('Day 기록을 저장했어요');
      }
    });
  }

  /* ============================================================
     9.5 살 것 리스트 (여행 가서 살 것)
     ------------------------------------------------------------
     · 국내/해외 › 나라·시/도 › 도시·동네 › 매장 → 품목 으로 묶어서 보여 준다
     · 품목 하나 = 체크(구매 완료) · 품목명 · 품목 종류(선택) · 매장 · 메모 · 참고 링크
     · 저장: state.shopping (tm_state_v1) + 전용 키 tm_shopping_v1
     · 백업 JSON · 클라우드 Gist 에도 함께 들어간다 (예전 백업은 살 것이 없어도 그대로 열린다)
     · 비서가 저장소의 shopping.json 에 넣어 둔 살 것도 앱을 열 때 자동으로 합쳐진다
     ============================================================ */
  var SHOP_TOPS = [
    { key: 'kr', label: '🇰🇷 국내' },
    { key: 'intl', label: '✈️ 해외' }
  ];
  var SHOP_TOP_LABEL = { kr: SHOP_TOPS[0].label, intl: SHOP_TOPS[1].label };
  var SHOP_EXAMPLES = '예: 일본 · 돈키호테 / 프랑스 · 약국 / 광주 · 창억떡';
  var SHOP_FIELDS = ['name', 'shop', 'country', 'city', 'kind', 'memo', 'link'];
  var shopFilter = 'all';        // 'all' | 'todo' | 'done'
  var shopScope = 'all';         // 'all' | 'kr' | 'intl'
  var filterShopKind = 'all';    // 살 것 품목 종류 서브 필터 ('all' | 식품 | 화장품 …)
  var shopOpen = {};             // 펼쳐 둔 묶음 경로

  function shopList() {
    if (!Array.isArray(state.shopping)) state.shopping = [];
    return state.shopping;
  }

  function shopDismissList() {
    if (!Array.isArray(state.shopDismissed)) state.shopDismissed = [];
    return state.shopDismissed;
  }

  /* ── 살 것 품목 종류 (state.shopKinds 단일 원본) ─────────── */
  function shopKinds() {
    if (!Array.isArray(state.shopKinds)) state.shopKinds = DEFAULT_SHOP_KINDS.slice();
    return state.shopKinds;
  }
  function cleanShopKind(v) {
    var s = txt(v, SHOP_KIND_MAX);
    if (!s) return '';
    var list = shopKinds();
    for (var i = 0; i < list.length; i++) if (list[i] === s) return s;
    var k = normName(s);
    for (var j = 0; j < list.length; j++) if (normName(list[j]) === k) return list[j];
    return '';
  }
  /* 품목 종류 목록 정리 — 공백 정리 · 빈 값 버림 · 중복 버림 · 최대 SHOP_KIND_LIST_MAX개 */
  function cleanShopKindList(raw) {
    var arr = Array.isArray(raw) ? raw : [];
    var out = [], seen = {};
    for (var i = 0; i < arr.length && out.length < SHOP_KIND_LIST_MAX; i++) {
      var s = txt(arr[i], SHOP_KIND_MAX);
      if (!s) continue;
      var k = normName(s);
      if (!k || seen[k]) continue;
      seen[k] = 1;
      out.push(s);
    }
    return out;
  }
  /* 이 품목 종류를 쓰는 살 것 수 */
  function shopKindUsedCount(name) {
    var k = normName(name);
    if (!k) return 0;
    var n = 0;
    shopList().forEach(function (it) {
      if (it && it.kind && normName(it.kind) === k) n++;
    });
    return n;
  }
  /* 품목 종류 추가 — { ok, name } 또는 { ok:false, reason:'empty'|'dup'|'limit' } */
  function addShopKind(raw) {
    var name = txt(raw, SHOP_KIND_MAX);
    if (!name) return { ok: false, reason: 'empty' };
    var list = shopKinds();
    var k = normName(name);
    for (var i = 0; i < list.length; i++) {
      if (normName(list[i]) === k) return { ok: false, reason: 'dup', name: list[i] };
    }
    if (list.length >= SHOP_KIND_LIST_MAX) return { ok: false, reason: 'limit' };
    list.push(name);
    return { ok: true, name: name };
  }
  /* 품목 종류 삭제 — 살 것 항목 자체는 절대 지우지 않는다. 그 종류를 쓰던 항목의 kind 표시만 비운다.
     지금 걸려 있는 품목 종류 필터가 삭제된 종류면 전체('all')로 되돌린다. */
  function deleteShopKind(name) {
    var list = shopKinds();
    var k = normName(name);
    if (!k) return { ok: false, removed: '', items: 0 };
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (normName(list[i]) === k) { idx = i; break; }
    if (idx < 0) return { ok: false, removed: '', items: 0 };
    var removed = list.splice(idx, 1)[0];
    var cleared = 0;
    shopList().forEach(function (it) {
      if (it && it.kind && normName(it.kind) === k) { delete it.kind; cleared++; }
    });
    if (filterShopKind !== 'all' && normName(filterShopKind) === k) filterShopKind = 'all';
    if (shopKindState && normName(shopKindState) === k) shopKindState = '';
    return { ok: true, removed: removed, items: cleared };
  }
  /* 기본 품목 종류 중 빠진 것을 다시 넣는다 (직접 더한 종류는 그대로 둔다) */
  function restoreDefaultShopKinds() {
    var list = shopKinds();
    var have = {};
    list.forEach(function (c) { have[normName(c)] = 1; });
    var added = 0;
    DEFAULT_SHOP_KINDS.forEach(function (c) {
      if (have[normName(c)]) return;
      if (list.length >= SHOP_KIND_LIST_MAX) return;
      list.push(c); have[normName(c)] = 1; added++;
    });
    return added;
  }

  /* 국내/해외 — 넣어 둔 값(scope · cc · 나라 이름)으로 가린다 */
  var KR_COUNTRY_NAMES = ['대한민국', '한국', '남한', 'korea', 'south korea', 'kr', 'kor'];
  function shopScopeKey(item, hint) {
    var h = String(hint == null ? '' : hint).trim().toLowerCase();
    if (h === 'kr' || h === 'kor' || h === 'korea' || h === 'domestic') return 'kr';
    if (h === 'intl' || h === 'foreign' || h === 'abroad') return 'intl';
    var cc = String((item && item.cc) || '').trim().toLowerCase();
    if (cc) return cc === 'kr' ? 'kr' : 'intl';
    var c = String((item && item.country) || '').trim().toLowerCase();
    if (!c) return 'kr';                       // 아무 정보도 없으면 국내로 — 편집기에서 바꿀 수 있다
    return KR_COUNTRY_NAMES.indexOf(c) >= 0 ? 'kr' : 'intl';
  }

  /* 저장소·백업·편집기에서 온 한 품목을 다듬는다 (품목명이 없으면 버림) */
  function cleanShopItem(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var name = txt(raw.name != null ? raw.name : (raw.item != null ? raw.item : raw.title), 120);
    if (!name) return null;
    var it = {
      name: name,
      shop: txt(raw.shop != null ? raw.shop : (raw.store != null ? raw.store : raw.place), 60),
      country: txt(raw.country != null ? raw.country : (raw.sido != null ? raw.sido : raw.region), 60),
      city: txt(raw.city != null ? raw.city : raw.dong, 60),
      memo: txt(raw.memo != null ? raw.memo : raw.note, 500),
      link: '',
      done: raw.done === true || raw.done === 1 || raw.done === 'true' || raw.checked === true,
      scope: ''
    };
    if (it.city && it.country && normName(it.city) === normName(it.country)) it.city = '';
    if (it.shop && (normName(it.shop) === normName(it.city) || normName(it.shop) === normName(it.country))) it.shop = '';
    var lk = safeLink(raw.link != null ? raw.link : raw.url);
    if (lk) it.link = lk;
    var pid = txt(raw.placeId, 40);
    if (pid) it.placeId = pid;                 // 연결한 쇼핑 장소 (state.places 의 id) — 없으면 그대로 안 붙임
    // 품목 종류 (선택) — 비어 있으면 field 자체를 두지 않는다 (shopCategory 는 예전 이름)
    var kind = cleanShopKind(raw.kind != null ? raw.kind : raw.shopCategory);
    if (kind) it.kind = kind;
    it.scope = shopScopeKey(it, raw.scope != null ? raw.scope : raw.cc);
    // cc 는 scope 판정에만 쓰고 저장하지 않는다 (scope 하나로 충분)
    // qty 필드는 v1.1.28에서 뺐다 — 예전 데이터에 남아 있어도 조용히 버린다
    return it;
  }

  /* 저장된 품목 하나를 온전한 모양으로 (id·시각 보존) */
  function normalizeShopItem(raw) {
    var it = cleanShopItem(raw);
    if (!it) return null;
    it.id = txt(raw.id, 40) || uid('s');
    if (raw.srcId) it.srcId = txt(raw.srcId, 64);
    if (raw.serverOwned === false) it.serverOwned = false;
    it.createdAt = +raw.createdAt || 0;
    it.updatedAt = +raw.updatedAt || 0;
    return it;
  }

  function findShopItem(id) {
    var list = shopList();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /* 장소 id 로 장소 찾기 (연결된 살 것 · 쇼핑 장소 상세용) */
  function findPlaceById(id) {
    if (!id) return null;
    for (var i = 0; i < state.places.length; i++) if (state.places[i].id === id) return state.places[i];
    return null;
  }

  /* 쇼핑 장소의 지역을 살 것의 국내/해외 › 나라·시/도 › 도시 자리에 맞게 뽑는다 */
  function shopPlaceRegion(p) {
    var reg = p ? regionOfPlace(p) : [];
    var scope = shopScopeKey({ cc: p && p.cc, country: p && p.country });
    if (scope === 'kr') {
      return { scope: 'kr', country: reg[0] || (p && p.city) || '대한민국', city: reg[1] || '' };
    }
    return { scope: 'intl', country: (p && p.country) || reg[0] || '', city: (p && p.city) || reg[1] || '' };
  }

  /* 연결된 쇼핑 장소가 지위졌을 때 품목의 연결만 끊는다 (매장 이름 등은 그대로 남김) */
  function unlinkPlaceFromShopping(placeId) {
    if (!placeId) return 0;
    var n = 0;
    shopList().forEach(function (it) {
      if (it.placeId === placeId) { delete it.placeId; n++; }
    });
    return n;
  }

  /* 살 것 하나를 저장하고 화면·배지·클라우드를 맞춘다 */
  function saveShop() {
    if (!Array.isArray(state.shopping)) state.shopping = [];
    state.shopping = state.shopping.filter(Boolean);
    saveState();                            // tm_state_v1 + tm_shopping_v1 → 백업 · 클라우드
    updateShopBadge();
  }

  function updateShopBadge() {
    var b = $('#tab-shop-badge');
    if (!b) return;
    var n = shopList().filter(function (i) { return !i.done; }).length;
    b.textContent = n > 99 ? '99+' : String(n);
    b.classList.toggle('hidden', n === 0);
    b.setAttribute('data-count', String(n));
  }

  /* 품목 추가/수정 — 편집기에서 온 값을 품목으로 만든다 */
  function shopItemFromForm(base) {
    var name = txt($('#sh-name') ? $('#sh-name').value : '', 120);
    if (!name) { toast('품목명을 적어 주세요'); return null; }
    var rawLink = txt($('#sh-link') ? $('#sh-link').value : '', LINK_MAX);
    var link = '';
    if (rawLink) {
      link = normalizeLink(rawLink);
      if (!link) { toast('링크 주소를 확인해 주세요 · http/https 주소만 담아요'); return null; }
    }
    var now = Date.now();
    var placeSel = $('#sh-place');
    var placeId = placeSel ? txt(placeSel.value, 40) : txt(base && base.placeId, 40);
    var it = {
      id: (base && base.id) || uid('s'),
      name: name,
      shop: txt($('#sh-shop') ? $('#sh-shop').value : '', 60),
      country: txt($('#sh-country') ? $('#sh-country').value : '', 60),
      city: txt($('#sh-city') ? $('#sh-city').value : '', 60),
      memo: txt($('#sh-memo') ? $('#sh-memo').value : '', 500),
      link: link,
      done: base ? !!base.done : false,
      scope: shopScopeState,
      createdAt: (base && base.createdAt) || now,
      updatedAt: now,
      serverOwned: false                  // 지유가 직접 적은 품목 — 비서 쪽 내용으로 덮지 않는다
    };
    if (placeId) it.placeId = placeId;
    var pickedKind = cleanShopKind(shopKindState);
    if (pickedKind) it.kind = pickedKind;
    if (it.city && normName(it.city) === normName(it.country)) it.city = '';
    if (it.shop && (normName(it.shop) === normName(it.city) || normName(it.shop) === normName(it.country))) it.shop = '';
    if (base && base.srcId) it.srcId = base.srcId;
    return it;
  }

  var shopScopeState = 'kr';        // 편집기에서 고른 국내/해외
  var shopKindState = '';           // 편집기에서 고른 품목 종류 ('' = 선택 안 함)

  /* 예전에 쓴 나라·도시·매장 — 입력할 때 골라 쓰기 */
  function knownShopValues(key) {
    var seen = {}, out = [];
    shopList().forEach(function (it) {
      var v = txt(it[key], 60);
      if (!v || seen[v]) return;
      seen[v] = 1; out.push(v);
    });
    return out.sort(function (a, b) { return a.localeCompare(b, 'ko'); });
  }

  function shopDatalist(id, values) {
    return '<datalist id="' + id + '">' + values.map(function (v) {
      return '<option value="' + esc(v) + '"></option>';
    }).join('') + '</datalist>';
  }

  /* ── 목록 화면 ───────────────────────────────────────────── */
  function shopVisible() {
    var list = shopList().filter(function (it) {
      if (shopFilter === 'todo' && it.done) return false;
      if (shopFilter === 'done' && !it.done) return false;
      if (shopScope !== 'all' && shopScopeKey(it, it.scope) !== shopScope) return false;
      if (filterShopKind !== 'all' && normName(it.kind || '') !== normName(filterShopKind)) return false;
      return true;
    });
    return list;
  }

  function shopScopeIndexOf(label) {
    for (var i = 0; i < SHOP_TOPS.length; i++) if (SHOP_TOPS[i].label === label) return i;
    return 99;
  }

  function shopItemOrder(a, b) {
    if (!!a.done !== !!b.done) return a.done ? 1 : -1;      // 살 것이 먼저
    var da = a.updatedAt || a.createdAt || 0, db = b.updatedAt || b.createdAt || 0;
    if (db !== da) return db - da;
    return String(a.name).localeCompare(String(b.name), 'ko');
  }

  /* 품목 목록 → 묶음 나무 (국내·해외 › 나라·시/도 › 도시·동네 › 매장 → 품목) */
  function buildShopTree(list) {
    var roots = [];
    function findNode(arr, label) {
      for (var i = 0; i < arr.length; i++) if (arr[i].label === label) return arr[i];
      return null;
    }
    (list || []).forEach(function (it) {
      var top = shopScopeKey(it, it.scope);
      var path = [SHOP_TOP_LABEL[top]];
      if (it.country) path.push(it.country);
      if (it.city) path.push(it.city);
      if (it.shop) path.push(it.shop);
      var arr = roots, walk = [];
      for (var d = 0; d < path.length; d++) {
        var label = path[d];
        walk.push(label);
        var n = findNode(arr, label);
        if (!n) {
          n = { label: label, depth: d + 1, path: walk.slice(), kids: [], items: [], top: top };
          arr.push(n);
        }
        if (d === path.length - 1) n.items.push(it);
        arr = n.kids;
      }
    });
    function countNode(n) {
      var c = n.items.length, left = n.items.filter(function (i) { return !i.done; }).length;
      n.kids.forEach(function (k) {
        var sub = countNode(k);
        c += sub.count; left += sub.left;
      });
      n.count = c; n.left = left;
      return { count: c, left: left };
    }
    function sortNode(arr) {
      arr.forEach(function (n) { sortNode(n.kids); n.items.sort(shopItemOrder); });
      arr.sort(function (a, b) {
        if (b.left !== a.left) return b.left - a.left;        // 아직 살 게 많은 쪽 먼저
        if (b.count !== a.count) return b.count - a.count;
        return String(a.label).localeCompare(String(b.label), 'ko');
      });
    }
    roots.forEach(countNode);
    sortNode(roots);
    roots.sort(function (a, b) { return shopScopeIndexOf(a.label) - shopScopeIndexOf(b.label); });
    return roots;
  }

  /* 범위 탭(국내/해외)에서는 최상위 래퍼 행(🇰🇷 국내 / ✈️ 해외)을 생략하고
     그 아래 시·도·나라를 바로 최상위로 보여 준다 (지도 탭 regionViewTree 와 같은 UX).
     경로 키(n.path)는 래퍼를 포함한 원래 모양 그대로 두어 펼침 상태·openShopPath 가
     전체 탭과 똑같이 동작한다 (화면의 단계 표시만 한 단계 당긴다). */
  function shopViewTree(nodes, scope) {
    if (scope !== 'kr' && scope !== 'intl') return nodes || [];
    var out = [];
    function cloneDown(n, depth) {
      return {
        label: n.label, depth: depth, path: n.path, top: n.top, count: n.count, left: n.left,
        items: n.items,
        kids: (n.kids || []).map(function (k) { return cloneDown(k, depth + 1); })
      };
    }
    (nodes || []).forEach(function (n) {
      if (n.top !== scope) return;                 // 다른 범위 갈래는 이 탭에서 숨긴다
      if (n.items && n.items.length) out.push(cloneDown(n, 1));   // 래퍼에 바로 붙은 품목(나라 없음)은 그대로
      (n.kids || []).forEach(function (k) { out.push(cloneDown(k, 1)); });
    });
    return out;
  }

  function shopItemRowHtml(it, parentLabel) {
    var up = normName(parentLabel || '');
    var meta = [];
    if (it.kind) meta.push('<span class="si-kind">' + esc(it.kind) + '</span>');
    var linkedPlace = it.placeId ? findPlaceById(it.placeId) : null;
    if (linkedPlace) {
      meta.push('<span class="si-place" data-shop-place="' + esc(linkedPlace.id) + '" title="장소 상세 보기">🛍️ ' + esc(shortName(linkedPlace.name)) + '</span>');
    }
    if (it.shop && normName(it.shop) !== up) meta.push('<span class="si-shop">' + esc(it.shop) + '</span>');
    var where = [it.country, it.city].filter(Boolean).join(' · ');
    if (where && normName(where) !== up) meta.push('<span>' + esc(where) + '</span>');
    if (it.memo) meta.push('<span>' + esc(shortName(it.memo)) + '</span>');
    var metaHtml = '';
    for (var i = 0; i < meta.length; i++) {
      if (i) metaHtml += '<span class="si-dot">·</span>';
      metaHtml += meta[i];
    }
    var info = linkInfo(it.link || '');
    return '<li class="shop-item' + (it.done ? ' is-done' : '') + '" data-shop-row="' + esc(it.id) + '">' +
      '<button class="shop-check" type="button" data-shop-check="' + esc(it.id) + '"' +
        ' aria-pressed="' + (it.done ? 'true' : 'false') + '"' +
        ' aria-label="' + (it.done ? '구매 완료 취소' : '구매 완료로 표시') + '">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7"/></svg></button>' +
      '<button class="shop-main" type="button" data-shop-open="' + esc(it.id) + '">' +
        '<span class="si-name">' + esc(it.name) + '</span>' +
        (metaHtml ? '<span class="si-meta">' + metaHtml + '</span>' : '') +
      '</button>' +
      (it.link
        ? '<a class="si-link" href="' + esc(it.link) + '" target="_blank" rel="noopener noreferrer"' +
            ' aria-label="' + esc(linkOpenLabel(info)) + '" data-shop-link="' + esc(it.id) + '">' +
            '<span aria-hidden="true">' + info.icon + '</span></a>'
        : '') +
      '</li>';
  }

  function shopNodeOpen(n) {
    var key = regionKey(n.path);
    return (key in shopOpen) ? !!shopOpen[key] : true;   // 처음엔 품목까지 다 보이게 — 누르면 접힌다
  }

  function shopNodeHtml(n) {
    var key = regionKey(n.path);
    var open = shopNodeOpen(n);
    var inner = '';
    if (n.items.length) {
      inner += '<ul class="shop-items"' + (open ? '' : ' hidden') + '>' +
        n.items.map(function (it) { return shopItemRowHtml(it, n.label); }).join('') + '</ul>';
    }
    if (n.kids.length) {
      inner += '<ul class="shop-children" role="group"' + (open ? '' : ' hidden') + '>' +
        n.kids.map(shopNodeHtml).join('') + '</ul>';
    }
    var caret = '<span class="st-caret' + (open ? ' open' : '') + '" aria-hidden="true">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg></span>';
    /* 개수는 여러 개를 묶은 위 두 단계에서만 (한 개짜리 묶음마다 같은 숫자가 반복되지 않게) */
    var countHtml = '';
    if (n.depth <= 2 && n.count > 1) {
      countHtml = '<span class="st-count">' +
        (n.left ? '<span class="st-left">' + n.left + '개 살 것</span>' + (n.count > n.left ? ' · ' : '') : '') +
        (n.count > n.left ? (n.count - n.left) + '개 완료' : '') +
        '</span>';
    }
    return '<li class="shop-node" data-depth="' + n.depth + '">' +
      '<button class="shop-row" type="button" data-shop-node="' + esc(key) + '"' +
        ' data-depth="' + n.depth + '" aria-expanded="' + open + '">' +
        caret +
        '<span class="st-name">' + esc(n.label) + '</span>' +
        countHtml +
      '</button>' + inner + '</li>';
  }

  function shopTreeHtml(nodes) {
    if (!nodes || !nodes.length) return '';
    return '<ul class="shop-tree" role="tree" aria-label="살 것 묶음">' +
      nodes.map(shopNodeHtml).join('') + '</ul>';
  }

  function renderShop() {
    var box = $('#shop-screen');
    if (!box) return;
    updateShopBadge();
    var all = shopList();
    var todo = all.filter(function (i) { return !i.done; }).length;
    var done = all.length - todo;
    var krAll = all.filter(function (i) { return shopScopeKey(i, i.scope) === 'kr'; }).length;
    var intlAll = all.length - krAll;
    // 품목 종류 목록에서 사라진 종류가 아직 필터에 걸려 있으면 전체로 되돌린다
    if (filterShopKind !== 'all' && shopKinds().indexOf(filterShopKind) < 0) filterShopKind = 'all';
    var shown = shopVisible();

    function chip(kind, key, label, on) {
      return '<button class="pill" type="button" role="tab" data-shop-' + kind + '="' + key + '"' +
        ' aria-selected="' + (on ? 'true' : 'false') + '">' + esc(label) + '</button>';
    }
    function kindChip(key, label, on) {
      return '<button class="pill" type="button" role="tab" data-shop-kind="' + esc(key) + '"' +
        ' aria-selected="' + (on ? 'true' : 'false') + '">' + esc(label) + '</button>';
    }

    box.innerHTML =
      '<div class="screen-head"><div><h2>살 것</h2>' +
        '<p>' + (all.length
          ? (todo ? todo + '개 남았어요 · ' : '') + '지역·매장별로 모아 봐요'
          : '여행 가서 살 것을 지역·매장별로 모아 봐요') + '</p></div>' +
        '<button class="btn-primary" type="button" data-shop-add="1">+ 추가</button></div>' +

      (all.length
        ? '<div class="shop-chips">' +
            chip('filter', 'all', '전체 ' + all.length, shopFilter === 'all') +
            chip('filter', 'todo', '살 것 ' + todo, shopFilter === 'todo') +
            chip('filter', 'done', '구매 완료 ' + done, shopFilter === 'done') +
          '</div>' +
          '<div class="shop-chips">' +
            chip('scope', 'all', '전체', shopScope === 'all') +
            chip('scope', 'kr', SHOP_TOPS[0].label + ' ' + krAll, shopScope === 'kr') +
            chip('scope', 'intl', SHOP_TOPS[1].label + ' ' + intlAll, shopScope === 'intl') +
          '</div>' +
          '<div class="shop-chips shop-kind-chips" id="shop-kind-chips-row" role="tablist" aria-label="품목 종류 필터">' +
            kindChip('all', '전체', filterShopKind === 'all') +
            shopKinds().map(function (k) { return kindChip(k, k, filterShopKind === k); }).join('') +
            '<button class="pill shop-kind-manage" type="button" data-shop-kind-manage="1" ' +
              'aria-label="품목 종류 추가·삭제">＋ 관리</button>' +
          '</div>' +

          (shown.length
            ? '<div class="card" style="padding:6px 8px">' + shopTreeHtml(shopViewTree(buildShopTree(shown), shopScope)) + '</div>'
            : '<div class="empty-block"><span class="big">🛍️</span>' +
                (shopFilter === 'done' ? '아직 구매 완료한 살 것이 없어요.<br>산 것은 체크해 두면 여기 모여요.'
                  : shopFilter === 'todo' ? '살 것이 다 끝났어요! 🎉<br>새로 살 것을 추가해 보세요.'
                  : filterShopKind !== 'all' ? '‘' + esc(filterShopKind) + '’ 품목 종류에는 담긴 살 것이 없어요.'
                  : '이 갈래에는 담긴 살 것이 없어요.') +
              '</div>')
        : '<div class="empty-block"><span class="big">🛍️</span>' +
            '아직 살 것 리스트가 비어 있어요.<br>' +
            '여행 가서 살 것을 지역과 매장별로 담아 두면<br>현지에서 바로 꺼내 볼 수 있어요.' +
            '<div class="shop-hint">' + esc(SHOP_EXAMPLES) + '</div>' +
            '<button class="btn-primary" type="button" data-shop-add="1">+ 첫 살 것 담기</button>' +
          '</div>');
  }

  /* ── 편집기 (추가 · 수정 · 삭제) ─────────────────────────── */
  function shopPlaceLabel(p) {
    var reg = Array.isArray(p.region) ? p.region : [];
    var where = reg.length ? reg[reg.length - 1] : (p.city || '');
    return p.name + (where && normName(where) !== normName(p.name) ? ' · ' + where : '');
  }

  /* 살 것 편집기의 ‘쇼핑 장소 선택’ 목록 — 쇼핑 유형으로 저장한 장소만 */
  function shopPlaceOptionsHtml(selectedId) {
    var shops = state.places.filter(function (p) { return p.type === 'shop'; });
    shops.sort(function (a, b) { return String(a.name).localeCompare(String(b.name), 'ko'); });
    var html = '<option value="">선택 안 함 · 직접 입력</option>';
    var found = false;
    shops.forEach(function (p) {
      if (p.id === selectedId) found = true;
      html += '<option value="' + esc(p.id) + '"' + (p.id === selectedId ? ' selected' : '') + '>' +
        esc(shopPlaceLabel(p)) + '</option>';
    });
    if (selectedId && !found) {
      var cur = findPlaceById(selectedId);
      if (cur) html += '<option value="' + esc(cur.id) + '" selected>' + esc(shopPlaceLabel(cur)) + '</option>';
    }
    return html;
  }

  function shopPlaceHintHtml(placeId) {
    var lp = findPlaceById(placeId);
    if (lp) {
      return '<span class="lk-hint is-ok">🛍️ ‘' + esc(lp.name) + '’ 상세 화면에도 이 품목이 함께 보여요</span>';
    }
    var n = state.places.filter(function (p) { return p.type === 'shop'; }).length;
    return '<span class="lk-hint">' + (n
      ? '쇼핑 장소를 고르면 그 장소 상세 화면에도 이 품목이 함께 보여요.'
      : '쇼핑 유형으로 저장한 장소가 생기면 여기서 연결할 수 있어요.') + '</span>';
  }

  /* 편집기의 ‘품목 종류 (선택)’ 칩 — state.shopKinds 단일 원본 */
  function shopKindChipsHtml() {
    var cur = shopKindState || '';
    var html = '<button class="chip shop-kind-chip" type="button" data-sh-kind-chip="" aria-pressed="' + (!cur) + '">선택 안 함</button>';
    shopKinds().forEach(function (c) {
      html += '<button class="chip shop-kind-chip" type="button" data-sh-kind-chip="' + esc(c) + '" aria-pressed="' + (cur === c) + '">' + esc(c) + '</button>';
    });
    return html;
  }
  function refreshShopKindEditorChips() {
    var box = $('#sh-kind-chips');
    if (box) box.innerHTML = shopKindChipsHtml();
  }
  /* 편집기 안에서 새 품목 종류를 바로 더하고 그것을 선택한다 (state.shopKinds 단일 원본) */
  function addShopKindFromEditor() {
    var input = $('#sh-kind-input');
    var res = addShopKind(input ? input.value : '');
    if (!res.ok) {
      if (res.reason === 'empty') toast('품목 종류를 적어 주세요');
      else if (res.reason === 'dup') toast('이미 있는 품목 종류예요');
      else toast('품목 종류가 너무 많아요 (최대 ' + SHOP_KIND_LIST_MAX + '개)', 2600);
      return;
    }
    shopKindState = res.name;
    if (input) input.value = '';
    saveState();
    refreshShopKindEditorChips();
    renderShop();
    toast('‘' + res.name + '’ 품목 종류를 더했어요');
    try { if (input) input.focus(); } catch (e) {}
  }

  function openShopEditor(item) {
    var it = item || null;
    var root = $('#modal-root');
    if (!root) return;
    detailPlaceId = null;
    var linkedId = it && it.placeId ? it.placeId : '';
    shopScopeState = it ? shopScopeKey(it, it.scope) : (shopScope === 'all' ? 'kr' : shopScope);
    shopKindState = it ? (it.kind || '') : '';
    var countries = knownShopValues('country');
    var cities = knownShopValues('city');
    var shops = knownShopValues('shop');
    ['일본', '프랑스', '대한민국', '태국', '베트남'].forEach(function (v) { if (countries.indexOf(v) < 0) countries.push(v); });
    ['돈키호테', '드럭스토어', '약국', '마트', '편의점', '창억떡'].forEach(function (v) { if (shops.indexOf(v) < 0) shops.push(v); });

    root.innerHTML =
      '<div class="modal" id="shop-modal"><div class="modal-panel">' +
        '<div class="modal-head">' +
          '<button class="link" type="button" data-sh="cancel">취소</button>' +
          '<h2>' + (it ? '살 것 수정' : '살 것 추가') + '</h2>' +
          '<button class="save" type="button" data-sh="save">저장</button>' +
        '</div>' +
        '<div class="modal-body">' +
          '<div class="field"><span class="field-label">어디서 사나요</span>' +
            '<div class="shop-scope-seg" role="tablist" aria-label="국내 해외">' +
              '<button class="mode-chip' + (shopScopeState === 'kr' ? ' active' : '') + '" type="button" role="tab" data-shscope="kr" aria-selected="' + (shopScopeState === 'kr') + '">' + SHOP_TOPS[0].label + '</button>' +
              '<button class="mode-chip' + (shopScopeState === 'intl' ? ' active' : '') + '" type="button" role="tab" data-shscope="intl" aria-selected="' + (shopScopeState === 'intl') + '">' + SHOP_TOPS[1].label + '</button>' +
            '</div></div>' +
          '<div class="shop-form-row">' +
            '<div class="field"><label for="sh-country">나라·시/도</label>' +
              '<input class="input" id="sh-country" type="text" list="dl-sh-country" placeholder="일본 · 광주" ' +
                'value="' + esc(it ? it.country : '') + '" autocapitalize="off" enterkeyhint="next"></div>' +
            '<div class="field"><label for="sh-city">도시·동네 <span class="field-opt">선택</span></label>' +
              '<input class="input" id="sh-city" type="text" list="dl-sh-city" placeholder="도쿄 · 시부야" ' +
                'value="' + esc(it ? it.city : '') + '" autocapitalize="off" enterkeyhint="next"></div>' +
          '</div>' +          '<div class="field"><label for="sh-place">쇼핑 장소에 연결 <span class="field-opt">선택</span></label>' +
            '<select class="input select-input" id="sh-place">' + shopPlaceOptionsHtml(linkedId) + '</select>' +
            '<div class="lk-hint-row" id="sh-place-hint">' + shopPlaceHintHtml(linkedId) + '</div></div>' +
          '<div class="field"><label for="sh-shop">매장·사는 곳 <span class="field-opt">선택</span></label>' +
            '<input class="input" id="sh-shop" type="text" list="dl-sh-shop" placeholder="돈키호테 · 드럭스토어 · 약국" ' +
              'value="' + esc(it ? it.shop : '') + '" autocapitalize="off" enterkeyhint="next"></div>' +
          '<div class="field"><label for="sh-name">품목명</label>' +
            '<input class="input" id="sh-name" type="text" placeholder="예: 시세이도 립밤 · 창억떡" ' +
              'value="' + esc(it ? it.name : '') + '" autocapitalize="off" enterkeyhint="next"></div>' +
          '<div class="field" id="sh-kind-field">' +
            '<span class="field-label">품목 종류 <span class="field-opt">선택</span></span>' +
            '<div class="chips" id="sh-kind-chips">' + shopKindChipsHtml() + '</div>' +
            '<div class="search-row" style="margin-top:8px">' +
              '<input class="input" id="sh-kind-input" type="text" autocomplete="off" enterkeyhint="done" maxlength="' + SHOP_KIND_MAX + '" ' +
                'placeholder="새 품목 종류 (예: 과자)">' +
              '<button class="btn-quiet" type="button" data-sh="kind-add">추가</button>' +
            '</div>' +
            '<div class="lk-hint-row"><span class="lk-hint">없는 종류는 여기서 바로 더해요 — ‘품목 종류’ 필터와 관리 목록에도 함께 들어가요.</span></div>' +
          '</div>' +
          '<div class="field"><label for="sh-link">참고 링크 <span class="field-opt">선택</span></label>' +
            '<input class="input" id="sh-link" type="url" inputmode="url" placeholder="릴스 · 쇼츠 · X 링크" ' +
              'value="' + esc(it ? it.link : '') + '" autocapitalize="off" spellcheck="false" enterkeyhint="done"></div>' +
          '<div class="field"><label for="sh-memo">메모 <span class="field-opt">선택</span></label>' +
            '<textarea class="textarea" id="sh-memo" placeholder="색상 · 사이즈 · 사 둘 곳 메모">' + esc(it ? it.memo : '') + '</textarea></div>' +
          (it ? '<button class="link-btn" type="button" data-sh="del" style="color:#A3342A">이 살 것 삭제</button>' : '') +
        '</div>' +
        shopDatalist('dl-sh-country', countries) +
        shopDatalist('dl-sh-city', cities) +
        shopDatalist('dl-sh-shop', shops) +
      '</div></div>';

    var modal = $('#shop-modal');
    if (!modal) return;
    var nameInput = $('#sh-name');
    var placeSel = $('#sh-place');
    if (placeSel) {
      placeSel.addEventListener('change', function () {
        var lp = findPlaceById(placeSel.value);
        var hint = $('#sh-place-hint');
        if (hint) hint.innerHTML = shopPlaceHintHtml(placeSel.value);
        if (!lp) return;
        // 비어 있는 칸만 장소에 맞춰 채운다 (지유가 적어 둔 값은 그대로 둠)
        var shopEl = $('#sh-shop');
        if (shopEl && !shopEl.value.trim()) shopEl.value = lp.name;
        var reg = shopPlaceRegion(lp);
        var filledCountry = false;
        var cEl = $('#sh-country');
        if (cEl && !cEl.value.trim() && reg.country) { cEl.value = reg.country; filledCountry = true; }
        var cityEl = $('#sh-city');
        if (cityEl && !cityEl.value.trim() && reg.city) cityEl.value = reg.city;
        if (filledCountry && reg.scope !== shopScopeState) {
          shopScopeState = reg.scope;
          $$('[data-shscope]', modal).forEach(function (b) {
            var on = b.getAttribute('data-shscope') === shopScopeState;
            b.classList.toggle('active', on);
            b.setAttribute('aria-selected', String(on));
          });
        }
      });
    }
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) { modal.remove(); return; }
      var seg = ev.target.closest('[data-shscope]');
      if (seg) {
        shopScopeState = seg.getAttribute('data-shscope') === 'intl' ? 'intl' : 'kr';
        $$('[data-shscope]', modal).forEach(function (b) {
          var on = b === seg;
          b.classList.toggle('active', on);
          b.setAttribute('aria-selected', String(on));
        });
        return;
      }
      var kchip = ev.target.closest('[data-sh-kind-chip]');
      if (kchip) {
        var kv = kchip.getAttribute('data-sh-kind-chip') || '';
        shopKindState = shopKindState === kv ? '' : kv;
        refreshShopKindEditorChips();
        return;
      }
      var btn = ev.target.closest('[data-sh]');
      if (!btn) return;
      var act = btn.getAttribute('data-sh');
      if (act === 'cancel') { modal.remove(); return; }
      if (act === 'del') {
        if (it) deleteShopItem(it.id);
        return;
      }
      if (act === 'kind-add') { addShopKindFromEditor(); return; }
      if (act === 'save') {
        var fresh = shopItemFromForm(it);
        if (!fresh) return;
        if (it) {
          var list = shopList();
          for (var i = 0; i < list.length; i++) if (list[i].id === it.id) { list[i] = fresh; break; }
        } else {
          shopList().push(fresh);
        }
        openShopPath(fresh);
        saveShop();
        modal.remove();
        renderShop();
        toast(it ? '살 것을 고쳤어요' : '‘' + shortName(fresh.name) + '’' + objParticle(fresh.name) + ' 살 것에 담았어요', 2600);
      }
    });
    modal.addEventListener('keydown', function (ev) {
      if (ev.target && ev.target.id === 'sh-kind-input' && ev.key === 'Enter') {
        ev.preventDefault();
        addShopKindFromEditor();
      }
    });
    if (nameInput) { try { nameInput.focus(); } catch (e) {} }
  }

  /* 이 품목이 들어간 묶음을 모두 펼쳐 둔다 (담은 뒤 바로 보이게) */
  function openShopPath(it) {
    if (!it) return;
    var path = [SHOP_TOP_LABEL[shopScopeKey(it, it.scope)]];
    if (it.country) path.push(it.country);
    if (it.city) path.push(it.city);
    if (it.shop) path.push(it.shop);
    for (var d = 1; d <= path.length; d++) shopOpen[regionKey(path.slice(0, d))] = 1;
  }

  function deleteShopItem(id) {
    var it = findShopItem(id);
    if (!it) { var m = $('#shop-modal'); if (m) m.remove(); refreshDetailIfOpen(); return; }
    confirmDialog('이 살 것을 지울까요?', '‘' + esc(it.name) + '’' + objParticle(it.name) + ' 리스트에서 지웁니다.', '삭제', function () {
      state.shopping = shopList().filter(function (x) { return x.id !== id; });
      if (it.srcId) {
        var dis = shopDismissList();
        if (dis.indexOf(it.srcId) < 0) dis.push(it.srcId);   // 비서가 넣어 둔 살 것 — 다시 들어오지 않게
      }
      var m = $('#shop-modal');
      if (m) m.remove();
      saveShop();
      renderShop();
      refreshDetailIfOpen();
      toast('살 것을 지웠어요');
    }, true);
  }

  /* 체크 — 구매 완료 / 아직 */
  function toggleShopDone(id) {
    var it = findShopItem(id);
    if (!it) return false;
    it.done = !it.done;
    it.updatedAt = Date.now();
    saveShop();
    renderShop();
    refreshDetailIfOpen();
    toast(it.done ? '‘' + shortName(it.name) + '’ 샀어요 · 구매 완료에 담았어요' : '‘' + shortName(it.name) + '’ 다시 살 것에 담았어요', 2000);
    return it.done;
  }

  function toggleShopNode(btn) {
    if (!btn) return false;
    var key = btn.getAttribute('data-shop-node') || '';
    var open = btn.getAttribute('aria-expanded') !== 'true';
    shopOpen[key] = open ? 1 : 0;
    btn.setAttribute('aria-expanded', String(open));
    var caret = btn.querySelector('.st-caret');
    if (caret) caret.classList.toggle('open', open);
    var li = btn.parentNode;
    if (li) {
      $$('.shop-items, .shop-children', li).forEach(function (el) { el.hidden = !open; });
    }
    return open;
  }

  /* ── 품목 종류 관리 모달 ─────────────────────────────────────
     · 지금 품목 종류를 칩으로 보여 주고, 칩(×)을 누르면 그 종류를 지운다
     · 입력칸 + 추가(Enter) — 공백 정리·중복 금지·빈 값 무시
     · 지운 종류를 쓰던 살 것은 그대로 남고 kind 표시만 비운다
     · ‘기본값으로 복원’ 으로 빠진 기본 종류를 다시 넣을 수 있다 */
  function shopKindManagerChipsHtml() {
    var list = shopKinds();
    if (!list.length) {
      return '<span class="cm-empty">아직 품목 종류가 없어요. 아래에서 더하거나 ‘기본값으로 복원’을 눌러 주세요.</span>';
    }
    return list.map(function (c) {
      var n = shopKindUsedCount(c);
      return '<button class="menu-chip cm-chip" type="button" data-skm-del="' + esc(c) + '" ' +
        'aria-label="' + esc(c) + ' 품목 종류 지우기">' +
        '<span>' + esc(c) + '</span>' +
        (n ? '<span class="cm-count" title="이 종류를 쓰는 살 것">' + n + '</span>' : '') +
        '<span class="mc-x" aria-hidden="true">×</span></button>';
    }).join('');
  }

  function shopKindManagerHtml() {
    var list = shopKinds();
    return '<div class="modal" id="shop-kind-modal">' +
      '<div class="modal-panel">' +
        '<div class="modal-head">' +
          '<button class="link" type="button" data-skm="close">닫기</button>' +
          '<h2>품목 종류 관리</h2>' +
          '<span class="cm-count-total" id="skm-count-total">' + list.length + '개</span>' +
        '</div>' +
        '<div class="modal-body">' +
          '<div class="field">' +
            '<span class="field-label">지금 품목 종류 <span class="field-opt" id="skm-count">' + list.length + '개</span></span>' +
            '<div class="chips" id="skm-chips">' + shopKindManagerChipsHtml() + '</div>' +
          '</div>' +
          '<div class="field">' +
            '<label for="skm-input">새 품목 종류</label>' +
            '<div class="search-row">' +
              '<input class="input" id="skm-input" type="text" autocomplete="off" enterkeyhint="done" maxlength="' + SHOP_KIND_MAX + '" ' +
                'placeholder="예: 과자, 향수, 잡화">' +
              '<button class="btn-quiet" type="button" data-skm="add">추가</button>' +
            '</div>' +
            '<div class="lk-hint-row"><span class="lk-hint">＋ 관리 버튼과 살 것 편집기의 품목 종류 칸에도 바로 나와요.</span></div>' +
          '</div>' +
          '<div class="cm-actions">' +
            '<button class="btn-ghost" type="button" data-skm="defaults">기본값으로 복원</button>' +
          '</div>' +
          '<p class="lk-hint" style="margin-top:10px">칩을 누르면 그 품목 종류를 지워요. 그 종류를 쓰던 살 것은 <b>그대로 남고</b> 품목 종류 표시만 비워요.</p>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function refreshShopKindManager() {
    var modal = $('#shop-kind-modal');
    if (!modal) return;
    var list = shopKinds();
    var chips = $('#skm-chips', modal);
    if (chips) chips.innerHTML = shopKindManagerChipsHtml();
    var cnt = $('#skm-count', modal);
    if (cnt) cnt.textContent = list.length + '개';
    var tot = $('#skm-count-total', modal);
    if (tot) tot.textContent = list.length + '개';
  }

  function openShopKindManager() {
    var root = $('#modal-root');
    if (!root) return;
    var old = $('#shop-kind-modal');
    if (old) old.remove();
    root.insertAdjacentHTML('beforeend', shopKindManagerHtml());
    var modal = $('#shop-kind-modal');
    if (!modal) return;
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) { closeShopKindManager(); return; }
      var act = ev.target.closest('[data-skm]');
      if (act) {
        var a = act.getAttribute('data-skm');
        if (a === 'close') closeShopKindManager();
        else if (a === 'add') addShopKindFromManager();
        else if (a === 'defaults') restoreShopKindsFromManager();
        return;
      }
      var del = ev.target.closest('[data-skm-del]');
      if (del) requestDeleteShopKind(del.getAttribute('data-skm-del'));
    });
    var input = $('#skm-input', modal);
    if (input) input.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); addShopKindFromManager(); }
    });
  }

  function closeShopKindManager() {
    var m = $('#shop-kind-modal');
    if (m) m.remove();
  }

  /* 품목 종류 목록이 바뀌었을 때 화면 곳곳을 맞춘다 */
  function afterShopKindsChanged() {
    saveState();
    refreshShopKindManager();
    renderShop();
    if (currentTab === 'settings') renderSettings();
    refreshShopKindEditorChips();
  }

  function addShopKindFromManager() {
    var input = $('#skm-input');
    var res = addShopKind(input ? input.value : '');
    if (!res.ok) {
      if (res.reason === 'empty') toast('품목 종류를 적어 주세요');
      else if (res.reason === 'dup') toast('이미 있는 품목 종류예요');
      else toast('품목 종류가 너무 많아요 (최대 ' + SHOP_KIND_LIST_MAX + '개)', 2600);
      return;
    }
    if (input) input.value = '';
    afterShopKindsChanged();
    toast('‘' + res.name + '’ 품목 종류를 더했어요');
    try { if (input) input.focus(); } catch (e) {}
  }

  function doDeleteShopKind(name) {
    var res = deleteShopKind(name);
    if (!res.ok) return;
    afterShopKindsChanged();
    toast(res.items
      ? '‘' + res.removed + '’ 품목 종류를 지웠어요 · 살 것 ' + res.items + '개는 그대로 두고 표시만 비웠어요'
      : '‘' + res.removed + '’ 품목 종류를 지웠어요', 2600);
  }

  function requestDeleteShopKind(name) {
    var n = shopKindUsedCount(name);
    if (!n) { doDeleteShopKind(name); return; }
    confirmDialog('‘' + name + '’ 품목 종류를 지울까요?',
      '이 종류를 쓰는 살 것 ' + n + '개는 <b>그대로 남고</b>, 품목 종류 표시만 비워요.<br>' +
      '나중에 ‘기본값으로 복원’으로 되돌릴 수 있어요.',
      '지우기', function () { doDeleteShopKind(name); }, true);
  }

  function restoreShopKindsFromManager() {
    var added = restoreDefaultShopKinds();
    afterShopKindsChanged();
    toast(added ? '기본 품목 종류 ' + added + '개를 다시 넣었어요' : '기본 품목 종류가 이미 다 있어요');
  }

  /* ============================================================
     10. 설정
     ============================================================ */
  function storageBytes() {
    var n = 0;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf('tm_') === 0) n += (localStorage.getItem(k) || '').length;
      }
    } catch (e) {}
    return n;
  }

  function renderSettings() {
    var box = $('#settings-screen');
    if (!box) return;
    var visited = state.places.filter(function (p) { return p.category === 'visited'; }).length;
    var bCount = Object.keys(bmeta).length;
    var kb = Math.round(storageBytes() / 1024);
    var bak = autoBackupInfo();
    var isStandalone = (typeof window !== 'undefined' && window.navigator && window.navigator.standalone) ||
      (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);

    box.innerHTML =
      '<div class="screen-head"><div><h2>설정</h2>' +
        '<p>' + (cloudConnected() ? '☁️ GitHub에 자동 저장 중이에요' : '내 기록은 이 기기 브라우저에만 저장돼요') + '</p></div></div>' +

      cloudCardHtml() +

      kakaoCardHtml() +

      '<div class="card"><h3>백업 · 데이터</h3>' +
        '<button class="row-item" type="button" data-s="export">' +
          '<span><span class="r-label">백업 내보내기</span>' +
          '<span class="r-sub">장소·여행·살 것·경계를 JSON 파일로</span></span>' +
          '<span class="r-value">JSON</span></button>' +
        '<button class="row-item" type="button" data-s="import">' +
          '<span><span class="r-label">백업 가져오기</span>' +
          '<span class="r-sub">내보낸 파일로 복원</span></span>' +
          '<span class="r-value">불러오기</span></button>' +
        '<div class="row-item"><span><span class="r-label">지금 담긴 것</span>' +
          '<span class="r-sub">장소 ' + state.places.length + '곳 (다녀온 ' + visited + ') · 여행 ' +
          state.trips.length + '개 · 살 것 ' + shopList().length + '개 (남은 ' +
          shopList().filter(function (i) { return !i.done; }).length + ') · 경계 ' + bCount + '개 · 약 ' + kb + 'KB</span></span></div>' +
        (bak
          ? '<button class="row-item" type="button" data-s="restore-bak">' +
              '<span><span class="r-label">동기화 전 기록</span>' +
              '<span class="r-sub">' + esc(cloudStamp(bak.at) || '최근') + ' · 장소 ' + bak.places +
              '곳 · 여행 ' + bak.trips + '개</span></span>' +
              '<span class="r-value">되돌리기</span></button>'
          : '') +
        '<input type="file" id="file-import" accept="application/json,.json" hidden>' +
      '</div>' +

      '<div class="card"><h3>지도</h3>' +
        '<button class="row-item" type="button" data-s="cuisines">' +
          '<span><span class="r-label">음식 종류 관리</span>' +
          '<span class="r-sub">맛집 음식 종류를 더하거나 지워요</span></span>' +
          '<span class="r-value">' + cuisines().length + '개</span></button>' +
        '<button class="row-item" type="button" data-s="toggle-bnd">' +
          '<span><span class="r-label">경계 색칠</span>' +
          '<span class="r-sub">동·도시 단위로 색을 채워요</span></span>' +
          '<span class="switch" aria-checked="' + !!state.settings.showBoundaries + '"></span></button>' +
        '<button class="row-item" type="button" data-s="clear-bnd">' +
          '<span><span class="r-label">저장된 경계 비우기</span>' +
          '<span class="r-sub">장소는 그대로, 색칠 도형만 삭제</span></span>' +
          '<span class="r-value">' + bCount + '개</span></button>' +
      '</div>' +

      '<div class="card"><h3>살 것</h3>' +
        '<button class="row-item" type="button" data-s="shop-kinds">' +
          '<span><span class="r-label">품목 종류 관리</span>' +
          '<span class="r-sub">살 것 품목 종류를 더하거나 지워요</span></span>' +
          '<span class="r-value">' + shopKinds().length + '개</span></button>' +
      '</div>' +

      '<div class="card"><h3>홈 화면에 추가</h3>' +
        '<p class="sub">' +
          (isStandalone
            ? '앱처럼 열려 있어요. 홈 화면 아이콘으로 언제든 다시 열 수 있어요.'
            : 'Safari 하단의 공유 버튼 → ‘홈 화면에 추가’를 누르면<br>' +
              '주소창 없이 앱처럼 열려요.') +
        '</p></div>' +

      '<div class="card"><h3>정보</h3>' +
        '<div class="row-item"><span class="r-label">버전</span>' +
          '<span class="r-value">' + APP_VERSION + '</span></div>' +
        '<p class="sub" style="margin-top:8px">' +
          '지도 · 검색: © OpenStreetMap contributors, Nominatim<br>' +
          '타일: © OpenStreetMap<br>' +
          '클라우드 자동 저장을 켜면 장소·여행·살 것·경계가 내 GitHub 비공개 Gist에 함께 보관됩니다.' +
        '</p></div>' +

      '<div class="card" style="border-color:rgba(180,50,40,.18)">' +
        '<button class="row-item" type="button" data-s="reset" style="border-bottom:0">' +
          '<span><span class="r-label" style="color:#A3342A">모든 데이터 삭제</span>' +
          '<span class="r-sub">장소·여행·살 것·경계를 모두 지웁니다</span></span></button>' +
      '</div>' +
      '<p class="sub" style="text-align:center;color:var(--ink-3);font-size:11px;margin-top:6px">' +
        '여행 지도 · made for 박지유</p>';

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

    var kform = $('#kakao-form');
    if (kform) {
      kform.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var inp = $('#kakao-key');
        var key = saveKakao(inp ? inp.value : '');
        if (!key) { toast('키를 붙여넣어 주세요'); return; }
        if (!kakaoKeyLooksValid(key)) { toast('REST API 키 형식이 아니에요 · 다시 확인해 주세요'); return; }
        renderSettings();
        toast('카카오 정확 검색을 켰어요 · 이제 지방 가게·번지까지 찾아요');
      });
    }
    updateCloudChip();
  }

  function exportData() {
    var boundaries = {};
    Object.keys(bmeta).forEach(function (id) {
      var g = readBoundaryGeom(id);
      if (g) boundaries[id] = { meta: bmeta[id], geom: g };
    });
    var payload = {
      app: 'travel-map',
      version: 1,
      exportedAt: new Date().toISOString(),
      state: state,
      boundaries: boundaries
    };
    var text = JSON.stringify(payload);
    var fname = 'travel-map-backup-' + todayISO().replace(/-/g, '') + '.json';

    try {
      var file = new File([text], fname, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: '여행 지도 백업' }).then(function () {
          toast('백업 파일을 공유했어요');
        }, function (err) {
          if (err && err.name === 'AbortError') return;   // 사용자가 공유를 취소
          downloadText(text, fname);
        });
        return;
      }
    } catch (e) { /* share 미지원 → 다운로드 */ }
    downloadText(text, fname);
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
      setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 1500);
      toast('백업 파일을 저장했어요');
    } catch (e) {
      toast('백업 파일을 만들지 못했어요');
    }
  }

  function onImportFile(ev) {
    var f = ev.target.files && ev.target.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      var data = null;
      try { data = JSON.parse(String(reader.result)); } catch (e) { toast('JSON 파일을 읽지 못했어요'); return; }
      var st = data && data.state ? data.state : (data && Array.isArray(data.places) ? data : null);
      if (!st || !Array.isArray(st.places)) { toast('여행 지도 백업 파일이 아니에요'); return; }
      confirmDialog('백업을 가져올까요?',
        '지금 기기에 있는 장소 ' + state.places.length + '곳이 백업 파일의 장소 ' +
        st.places.length + '곳으로 바뀝니다.',
        '가져오기', function () {
          state.places = st.places || [];
          state.trips = st.trips || [];
          state.settings = Object.assign({ showBoundaries: true, hintDismissed: false }, st.settings || {});
          // 살 것 — 예전 백업(장소·여행만)을 가져올 때는 지금 살 것을 지우지 않는다
          if (Array.isArray(st.shopping)) state.shopping = st.shopping;
          if (Array.isArray(st.shopDismissed)) state.shopDismissed = st.shopDismissed;
          // 음식 종류 — 예전 백업에는 없다. 있으면 그대로 받고, 없으면 지금 목록을 유지한다
          if (Array.isArray(st.cuisines)) state.cuisines = st.cuisines;
          // 살 것 품목 종류 — 예전 백업에는 없다. 있으면 그대로 받고, 없으면 지금 목록을 유지한다
          if (Array.isArray(st.shopKinds)) state.shopKinds = st.shopKinds;
          if (data.boundaries && typeof data.boundaries === 'object') {
            Object.keys(data.boundaries).forEach(function (id) {
              var entry = data.boundaries[id];
              if (!entry || !isPolygonGeom(entry.geom)) return;
              var geom = shrinkGeom(entry.geom, MAX_BND_PTS);
              if (lsSet(K_BND + id, geom)) {
                bmeta[id] = entry.meta || { id: id, ts: Date.now() };
                geomCache[id] = geom;
              }
            });
            lsSet(K_BIDX, bmeta);
            rebuildChainRegionIndex();
            lsSet(K_BINDEX, bindex);
          }
          normalizeState();
          saveState();
          renderSheet();
          renderFilters();
          renderMap({ fit: true });
          renderTrip();
          renderShop();
          renderSettings();
          toast('백업을 가져왔어요');
        }, false);
    };
    reader.readAsText(f);
    ev.target.value = '';
  }

  function clearBoundaries() {
    confirmDialog('저장된 경계를 비울까요?',
      '색칠된 경계 도형만 지웁니다. 장소 기록은 그대로 남아요.<br>' +
      '필요하면 장소 상세에서 ‘경계 다시 찾기’로 다시 채울 수 있어요.',
      '비우기', function () {
        Object.keys(bmeta).forEach(function (id) { lsDel(K_BND + id); });
        bmeta = {}; geomCache = {}; bindex = {}; chainRegionTried = {};
        lsSet(K_BIDX, bmeta);
        lsSet(K_BINDEX, bindex);
        state.places.forEach(function (p) {
          p.boundaryId = null; p.bndName = ''; p.bndLevel = '';
        });
        saveState();
        renderMap();
        renderSheet();
        renderSettings();
        toast('경계를 비웠어요');
      }, true);
  }

  function resetAll() {
    confirmDialog('모든 데이터를 삭제할까요?',
      '장소 ' + state.places.length + '곳 · 여행 ' + state.trips.length +
      '개 · 살 것 ' + shopList().length + '개가 사라지고 되돌릴 수 없어요.<br>먼저 백업을 내보내는 걸 권해요.',
      '모두 삭제', function () {
        try {
          var keys = [];
          for (var i = 0; i < localStorage.length; i++) {
            var k = localStorage.key(i);
            if (k && k.indexOf('tm_') === 0) keys.push(k);
          }
          keys.forEach(function (k) { lsDel(k); });
        } catch (e) {}
        state = { version: 1, places: [], trips: [], shopping: [], shopKinds: DEFAULT_SHOP_KINDS.slice(), cuisines: DEFAULT_CUISINES.slice(), dismissed: [], shopDismissed: [], bndTry: {}, settings: { showBoundaries: true, hintDismissed: false } };
        bmeta = {}; bindex = {}; geomCache = {};
        saveState();
        renderSheet(); renderFilters(); renderMap({ fit: true, home: true });
        renderTrip(); renderShop(); renderSettings();
        toast('모두 삭제했어요');
      }, true);
  }

  /* ============================================================
     11. 클라우드 자동 저장 (GitHub 비공개 Gist)
     ------------------------------------------------------------
     · 토큰은 기기 브라우저(localStorage)에만 보관, 저장소에는 절대 넣지 않음
     · 장소·여행·경계가 바뀌면 1.5초 뒤 조용히 PATCH
     · Safari 기록 삭제 뒤 토큰만 다시 넣으면 클라우드에서 자동 복원
     ============================================================ */
  var GIST_FILE   = 'travel-map-sync.json';
  var GIST_DESC   = 'Travel Map Sync Data';
  var GH_API      = 'https://api.github.com';
  var CLOUD_DEBOUNCE  = 1500;         // 저장 디바운스(ms)
  var CLOUD_MAX_CHARS = 900000;       // Gist 파일 1MB 한도 여유분
  var CLOUD_CLOCK_SLACK = 1000;       // 두 기기 시계 차이를 감안한 여유(ms)
  var CLOUD_RESUME_GAP  = 5000;       // 다시 볼 때 당겨오기 최소 간격(ms)

  var cloud = { token: '', gistId: '', login: '', lastSync: 0, status: 'off' };
  var cloudTimer = null;
  var cloudRetry = null;
  var cloudSeq = 0;                   // 변경 횟수 (저장 중 새 변경 감지)
  var cloudBusy = null;               // 진행 중인 저장 Promise
  var cloudPending = false;           // 아직 못 올린 변경이 있음
  var cloudApplying = false;          // 클라우드 데이터를 적용하는 중 (되쏘기 방지)
  var cloudPullBusy = null;           // 진행 중인 당겨오기 Promise
  var cloudPullAt = 0;                // 마지막으로 당겨오기를 시도한 시각
  var cloudError = '';
  var cloudFetch = (typeof fetch === 'function') ? fetch.bind(null) : null;

  var CLOUD_STATUS_TEXT = {
    off: '클라우드 미연결',
    syncing: '저장 중…',
    saved: '저장됨',
    pending: '저장 대기 중',
    error: '동기화 실패'
  };
  var CLOUD_CHIP_TEXT = {
    off: '', syncing: '☁️ 저장 중…', saved: '☁️ 저장됨',
    pending: '☁️ 저장 대기', error: '⚠️ 동기화 실패'
  };

  function cloudConnected() { return !!cloud.token; }

  function loadCloud() {
    var c = lsGet(K_CLOUD, null);
    if (c && typeof c === 'object') {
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

  function cloudFmtLast() {
    if (!cloud.lastSync) return '아직 없음';
    var diff = Math.round((Date.now() - cloud.lastSync) / 1000);
    if (diff < 60) return '방금';
    if (diff < 3600) return Math.floor(diff / 60) + '분 전';
    if (diff < 86400) return Math.floor(diff / 3600) + '시간 전';
    var d = new Date(cloud.lastSync);
    return (d.getMonth() + 1) + '.' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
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
        line.lastChild.textContent = CLOUD_STATUS_TEXT[st] || '';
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
    if (s === 422) return '저장할 데이터가 너무 커요. 경계를 일부 비우거나 백업 후 다시 시도해 주세요.';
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
        return cloudFetch(f.raw_url, {}).then(function (r) {
          return r.ok ? r.text() : '';
        }).then(parsePayloadText);
      }
      return parsePayloadText(f.content);
    });
  }

  /* ── 저장 페이로드 ──────────────────────────────────────── */
  function collectBoundaries(maxPts) {
    var out = {};
    Object.keys(bmeta).forEach(function (id) {
      var g = readBoundaryGeom(id);
      if (!g) return;
      try { if (maxPts) g = shrinkGeom(g, maxPts); } catch (e) { return; }
      out[id] = { meta: bmeta[id], geom: g };
    });
    return out;
  }

  function buildPayload(maxPts) {
    return {
      app: 'travel-map',
      version: 1,
      updatedAt: new Date().toISOString(),
      state: state,
      boundaries: collectBoundaries(maxPts)
    };
  }

  /* Gist 파일은 1MB까지 — 넘치면 경계 정점을 줄이고, 그래도 넘치면 경계는 빼고 저장 */
  function fitPayload() {
    var steps = [0, 900, 400, 120];
    for (var i = 0; i < steps.length; i++) {
      var text = JSON.stringify(buildPayload(steps[i]));
      if (text.length <= CLOUD_MAX_CHARS) {
        return { text: text, shrunk: i > 0, omitted: false };
      }
    }
    var p = buildPayload(0);
    p.boundaries = {};
    p.boundariesOmitted = true;
    return { text: JSON.stringify(p), shrunk: true, omitted: true };
  }

  function localEmpty() {
    // 살 것만 있는 기기는 예전처럼 ‘빈 기기’로 본다 — 클라우드 복원 판단을 바꾸지 않으려고
    // (복원할 때 클라우드 기록에 살 것이 없으면 이 기기 살 것은 그대로 남는다)
    return !state.places.length && !state.trips.length && !Object.keys(bmeta).length;
  }

  /* 이 기기 기록이 마지막으로 바뀐(또는 클라우드와 맞춰진) 시각 */
  function localUpdatedAt() {
    var t = +lsGet(K_MTS, 0);
    return isFinite(t) && t > 0 ? t : 0;
  }

  /* ── 덮어쓰기 직전 이 기기 기록 보관 (되돌리기) ─────────────
     자동으로 클라우드 기록을 덮어쓸 때, 잘못되더라도 되돌릴 수 있게
     이 기기에만 한 칸 남겨 둔다 (지워도 클라우드에는 영향 없음) */
  function saveAutoBackup() {
    if (localEmpty()) return true;          // 덮어쓸 게 없음
    try {
      return !!lsSet(K_ABAK, { at: Date.now(), state: state, boundaries: collectBoundaries(0) });
    } catch (e) { return false; }
  }

  function autoBackupInfo() {
    var b = lsGet(K_ABAK, null);
    if (!b || !b.state || !Array.isArray(b.state.places)) return null;
    return { at: +b.at || 0, places: b.state.places.length, trips: (b.state.trips || []).length };
  }

  function restoreAutoBackup() {
    var b = lsGet(K_ABAK, null);
    if (!b || !b.state) { toast('되돌릴 기록이 없어요'); return; }
    confirmDialog('동기화 전 기록으로 되돌릴까요?',
      '장소 ' + b.state.places.length + '곳 · 여행 ' + ((b.state.trips || []).length) + '개로 돌아갑니다.<br>' +
      '지금 보고 있는 기록은 사라지고, 되돌린 기록이 클라우드에도 올라가요.',
      '되돌리기', function () {
        var done = applyPayload({
          app: 'travel-map', version: 1,
          updatedAt: new Date(+b.at || Date.now()).toISOString(),
          state: b.state, boundaries: b.boundaries || {}
        });
        if (!done) { toast('되돌리지 못했어요'); return; }
        lsSet(K_MTS, Date.now());          // 되돌린 기록을 최신으로
        lsDel(K_ABAK);
        try { scheduleCloudSync(); } catch (e) {}
        renderSettings();
        toast('동기화 전 기록으로 되돌렸어요', 3200);
      }, false);
  }

  function renderAll() {
    try { renderFilters(); } catch (e) {}
    try { renderSheet(); } catch (e) {}
    try { renderMap({ fit: true }); } catch (e) {}
    try { renderTrip(); } catch (e) {}
    try { renderShop(); } catch (e) {}
    try { renderSettings(); } catch (e) {}
    try { updateCloudChip(); } catch (e) {}
  }

  /* 클라우드 데이터를 이 기기에 적용 (Safari 기록 삭제 후 복원 경로) */
  function applyPayload(payload) {
    if (!payload || payload.app !== 'travel-map') return false;
    var st = payload.state;
    if (!st || !Array.isArray(st.places)) return false;
    cloudApplying = true;
    try {
      state.places = st.places;
      state.trips = Array.isArray(st.trips) ? st.trips : [];
      state.settings = Object.assign({ showBoundaries: true, hintDismissed: false }, st.settings || {});
      // 살 것 — 예전 기록(장소·여행만 있음)을 불러올 때는 지금 살 것을 지우지 않는다
      state.shopping = Array.isArray(st.shopping) ? st.shopping : state.shopping;
      state.shopDismissed = Array.isArray(st.shopDismissed) ? st.shopDismissed : state.shopDismissed;
      // 음식 종류 — 예전 기록에는 없다. 있으면 그대로 쓰고, 없으면 지금 목록을 유지한다
      state.cuisines = Array.isArray(st.cuisines) ? st.cuisines : state.cuisines;
      // 살 것 품목 종류 — 예전 기록에는 없다. 있으면 그대로 쓰고, 없으면 지금 목록을 유지한다
      state.shopKinds = Array.isArray(st.shopKinds) ? st.shopKinds : state.shopKinds;

      Object.keys(bmeta).forEach(function (id) { lsDel(K_BND + id); });
      bmeta = {}; geomCache = {}; bindex = {};

      var bnds = (payload.boundaries && typeof payload.boundaries === 'object') ? payload.boundaries : {};
      Object.keys(bnds).forEach(function (id) {
        var e = bnds[id];
        if (!e || !isPolygonGeom(e.geom)) return;
        var g;
        try { g = shrinkGeom(e.geom, MAX_BND_PTS); } catch (err) { return; }
        if (lsSet(K_BND + id, g)) {
          bmeta[id] = e.meta || { id: id, name: '', level: '', cc: '', country: '', area: 0, ts: Date.now(), pts: geomStats(g).pts };
          geomCache[id] = g;
        }
      });
      lsSet(K_BIDX, bmeta);

      normalizeState();
      state.places.forEach(function (p) {
        if (p.boundaryId && bmeta[p.boundaryId] && hasCoords(p)) bindex[coordKey(p.lat, p.lon)] = p.boundaryId;
      });
      rebuildChainRegionIndex();
      lsSet(K_BINDEX, bindex);

      saveState();           // cloudApplying 이라 되쏘기 없음
      // 이 기기 기록은 이제 클라우드와 같은 시점이다
      var at = Date.parse(payload.updatedAt || '') || 0;
      lsSet(K_MTS, at > 0 ? at : Date.now());
      renderAll();
      // 복원한 기록에 비서가 담아 둔 곳이 빠져 있으면 곧 다시 합친다
      if (serverSyncReady) setTimeout(function () { syncServerPlaces({ force: true }); }, 400);
      return true;
    } finally {
      cloudApplying = false;
    }
  }

  /* ── 올리기 ─────────────────────────────────────────────── */
  function cloudPush() {
    var fit = fitPayload();
    var files = {};
    files[GIST_FILE] = { content: fit.text };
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

  function cloudFlush(force) {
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
        // 올리는 사이에 또 바뀜 → 곧 이어서 저장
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
      // 방금 올린 시점을 ‘클라우드와 같음’으로 기록해 두어, 다시 열었을 때 불필요하게 당겨오지 않는다
      lsSet(K_MTS, Math.max(localUpdatedAt(), pushedAt));
      return true;
    }).catch(function (err) {
      cloudBusy = null;
      cloudError = cloudErrText(err);
      if (err && err.status === 401) {
        // 토큰이 만료·재발급됨 → 연결 해제하고 다시 입력받음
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
      if (err && err.status === 404 && cloud.gistId) {
        cloud.gistId = '';      // 저장소가 사라졌으면 다음 저장 때 새로 만듦
      }
      saveCloud();
      cloudSetStatus('error');
      // 인터넷은 살아 있는데 실패한 경우 잠시 뒤 자동 재시도
      if (cloudRetry) clearTimeout(cloudRetry);
      cloudRetry = setTimeout(function () {
        cloudRetry = null;
        if (cloudConnected() && cloudPending) cloudFlush();
      }, 45000);
      return false;
    });
    return cloudBusy;
  }

  /* 데이터가 바뀔 때마다 호출 — 1.5초 디바운스 */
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
    return cloudFlush(true).then(function (ok) {
      if (ok) toast('클라우드에 저장했어요');
      else toast(cloudError || '동기화하지 못했어요', 3400);
      return ok;
    });
  }

  /* ── 당겨오기 (앱을 열 때 · 다시 볼 때) ───────────────────
     · 클라우드에 연결돼 있으면 조용히 확인해서
     · 이 기기가 비었거나 클라우드 쪽이 더 새로우면 묻지 않고 반영한다
       (사파리에서 담은 곳이 홈 화면 앱에도 그대로 보이게)
     · 아직 못 올린 이 기기 변경이 있으면 건드리지 않는다
     ──────────────────────────────────────────────────── */
  function cloudPull(opts) {
    opts = opts || {};
    if (!cloudConnected() || cloudApplying) return Promise.resolve(false);
    if (cloudPullBusy) return cloudPullBusy;
    if (cloudBusy) return Promise.resolve(false);
    if (cloudPending) return Promise.resolve(false);      // 이 기기 변경이 먼저
    var quiet = opts.quiet !== false;
    cloudPullAt = Date.now();

    cloudPullBusy = (cloud.gistId
      ? Promise.resolve(cloud.gistId)
      : cloudFindGist().then(function (g) {
          if (!g || !g.id) return '';                    // 아직 저장소가 없으면 이 기기 기준
          cloud.gistId = g.id;
          saveCloud();
          return g.id;
        })
    ).then(function (id) {
      return id ? cloudLoadGist(id) : null;
    }).then(function (payload) {
      cloudPullBusy = null;
      if (!payload || payload.app !== 'travel-map' || !payload.state || !Array.isArray(payload.state.places)) {
        return false;
      }
      var cloudAt = Date.parse(payload.updatedAt || '') || 0;
      if (!localEmpty() && !(cloudAt > localUpdatedAt() + CLOUD_CLOCK_SLACK)) return false;
      var hadNothing = localEmpty();
      // 이 기기 기록을 덮기 전에 한 번 보관해 둔다 (설정에서 되돌리기)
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
        // 이 기기 기록이 클라우드로 덮인 경우 — 조용히 넘어가면 놓치니 꼭 알린다
        toast('클라우드 기록으로 맞췄어요 · 이전 기록은 설정에서 되돌릴 수 있어요', 4200);
      }
      return true;
    }).catch(function (err) {
      cloudPullBusy = null;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return false;                        // 오프라인 — 다음에 다시 확인
      }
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

  /* 앱으로 돌아왔을 때: 못 올린 변경은 올리고, 아니면 최신 기록을 조용히 당겨온다 */
  function cloudResume() {
    if (!cloudConnected() || cloudApplying) return;
    if (cloudTimer) return;                               // 곧 올라갈 변경이 예약돼 있음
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
        // 처음 연결 — 이 기기 데이터로 비공개 Gist 새로 만들기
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
        if (!payload || payload.app !== 'travel-map' || !payload.state || !Array.isArray(payload.state.places)) {
          // 파일을 읽지 못하면 이 기기 데이터로 덮어쓰기
          cloudPending = true; saveCloud();
          return cloudFlush(true).then(function (ok) { renderSettings(); return ok; });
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
            saveAutoBackup();          // 이 기기 기록으로 되돌릴 수 있게
            var loaded = applyPayload(payload);
            cloud.lastSync = Date.now(); cloudPending = false; saveCloud();
            cloudSetStatus('saved');
            toast(loaded ? '클라우드 기록을 불러왔어요' : '클라우드 데이터를 읽지 못했어요', 3200);
            renderSettings();
            return loaded;
          }
          if (choice === 'device') {
            cloudPending = true; saveCloud();
            return cloudFlush(true).then(function (ok2) {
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

  /* 저장 시각을 ‘12.14 20:41’ 꿨으로 */
  function cloudStamp(ms) {
    if (!ms) return '';
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    return (d.getMonth() + 1) + '.' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  var cloudAskConflict = function (payload) {
    return new Promise(function (resolve) {
      var root = $('#modal-root');
      if (!root) { resolve('cancel'); return; }
      var cnt = (payload && payload.state && payload.state.places ? payload.state.places.length : 0);
      var cloudAt = payload && payload.updatedAt ? (Date.parse(payload.updatedAt) || 0) : 0;
      var when = cloudStamp(cloudAt) || (payload && payload.updatedAt ? String(payload.updatedAt).slice(0, 10) : '');
      var mineAt = localUpdatedAt();
      var mineWhen = cloudStamp(mineAt);
      var id = 'cc-' + Date.now();
      root.insertAdjacentHTML('beforeend',
        '<div class="modal" id="' + id + '">' +
          '<div class="modal-panel" style="max-height:auto">' +
            '<div class="modal-body" style="padding-top:22px">' +
              '<h3 style="font-size:16px;font-weight:750;margin-bottom:8px">클라우드에 저장된 기록이 있어요</h3>' +
              '<p style="font-size:13px;color:var(--ink-2);line-height:1.65">' +
                '클라우드: 장소 ' + cnt + '곳' + (when ? ' · ' + esc(when) + ' 저장' : '') + '<br>' +
                '이 기기: 장소 ' + state.places.length + '곳' + (mineWhen ? ' · ' + esc(mineWhen) + ' 저장' : '') + '<br><br>' +
                '어느 쪽을 남길까요? 고른 쪽으로 나머지가 덮어써져요.' +
              '</p>' +
              '<div class="cloud-actions stack" style="margin-top:14px">' +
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
    var head = '<div class="card" id="cloud-card"><h3>☁️ 클라우드 자동 저장 <span class="cloud-tag">GitHub Gist</span></h3>';

    if (!cloudConnected()) {
      return head +
        '<p class="cloud-state" id="cloud-status"><span class="cloud-dot" data-state="' + esc(cloud.status) + '"></span>' +
          esc(CLOUD_STATUS_TEXT[cloud.status] || CLOUD_STATUS_TEXT.off) + '</p>' +
        '<p class="sub">Safari 기록을 지워도 장소·여행·살 것·경계가 사라지지 않도록 내 GitHub 비공개 Gist에 자동으로 저장해요. ' +
        '토큰은 이 기기 브라우저에만 보관되고, 저장소에는 장소 데이터만 올라갑니다.</p>' +
        '<a class="row-item cloud-link" href="https://github.com/settings/tokens/new?scopes=gist&description=TravelMap" target="_blank" rel="noopener">' +
          '<span><span class="r-label">1. GitHub 토큰 만들기</span>' +
          '<span class="r-sub">gist 권한이 미리 선택돼 있어요 · Generate token만 누르면 끝</span></span>' +
          '<span class="r-value">열기 ↗</span></a>' +
        '<form id="cloud-form" autocomplete="on" novalidate>' +
          '<input type="text" name="username" id="cloud-user" autocomplete="username" value="travel-map-gist" readonly hidden>' +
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
      '<div class="row-item"><span><span class="r-label">연결 상태</span>' +
        '<span class="r-sub" id="cloud-status">' + esc(CLOUD_STATUS_TEXT[cloud.status] || '') + '</span></span>' +
        '<span class="r-value">' + (cloud.login ? 'GitHub @' + esc(cloud.login) : 'GitHub') + '</span></div>' +
      '<div class="row-item"><span class="r-label">마지막 동기화</span>' +
        '<span class="r-value" id="cloud-last">' + esc(cloudFmtLast()) + '</span></div>' +
      '<div class="cloud-actions">' +
        '<button class="btn-primary" type="button" data-s="cloud-sync">지금 동기화</button>' +
        '<button class="btn-ghost" type="button" data-s="cloud-off">연결 해제</button>' +
      '</div>' +
      '<p class="sub cloud-note">장소·여행·살 것·경계가 바뀌면 1~2초 뒤 자동으로 저장돼요. 인터넷이 끊기면 연결되는 대로 다시 저장합니다.</p>' +
      '<p class="cloud-error" id="cloud-error"' + (cloudError ? '' : ' hidden') + '>' + esc(cloudError) + '</p>' +
      '</div>';
  }

  /* 한국 가게·주소 정확 검색 (선택) — 카카오 REST API 키를 기기에만 저장 */
  function kakaoCardHtml() {
    var head = '<div class="card" id="kakao-card"><h3>🇰🇷 한국 가게·주소 정확 검색 <span class="cloud-tag">선택</span></h3>';

    if (!kakaoConnected()) {
      return head +
        '<p class="sub">무료 지도(OpenStreetMap)에는 지방 가게·건물번호가 빠져 있는 경우가 많아요. ' +
        '카카오 지도 데이터를 쓰면 ‘강릉대로 205’ 같은 번지와 동네 가게까지 정확히 찾아요. ' +
        '키는 이 기기 브라우저에만 저장되고, 저장소에는 올라가지 않아요.</p>' +
        '<a class="row-item cloud-link" href="https://developers.kakao.com/console/app" target="_blank" rel="noopener">' +
          '<span><span class="r-label">1. 카카오 개발자센터 열기</span>' +
          '<span class="r-sub">로그인 → 애플리케이션 추가하기 → 앱 이름은 아무거나</span></span>' +
          '<span class="r-value">열기 ↗</span></a>' +
        '<form id="kakao-form" autocomplete="off" novalidate>' +
          '<label class="cloud-label" for="kakao-key">2. 만든 앱의 ‘REST API 키’ 붙여넣기</label>' +
          '<input class="input cloud-token" type="password" id="kakao-key" name="kakao-key" ' +
            'placeholder="REST API 키 (32자리)" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done">' +
          '<button class="btn-primary cloud-connect" type="submit">키 저장하고 켜기</button>' +
        '</form>' +
        '<p class="sub cloud-note">넣지 않아도 지금처럼 무료 지도로 찾아요. 개인 사용 정도로는 무료 사용량 안에서 쓸 수 있어요.</p>' +
        '</div>';
    }

    return head +
      '<div class="row-item"><span class="r-label">상태</span>' +
        '<span class="r-value">켜짐 · ••••' + esc(kakao.key.slice(-4)) + '</span></div>' +
      '<p class="sub">가게 이름·도로명주소를 카카오에서 먼저 찾고, 없으면 무료 지도로 다시 찾아요.</p>' +
      (kakao.err === 'key'
        ? '<p class="cloud-error">키가 맞지 않아요 · REST API 키를 다시 붙여넣어 주세요.</p>'
        : '') +
      '<div class="cloud-actions">' +
        '<button class="btn-ghost" type="button" data-s="kakao-off">키 지우기</button>' +
      '</div>' +
      '<p class="sub cloud-note">키를 지우면 무료 지도 검색으로 돌아가요. 장소 기록은 그대로 남습니다.</p>' +
      '</div>';
  }

  /* ============================================================
     11.5 비서가 담아 둔 장소 (places.json 자동 동기화)
     ------------------------------------------------------------
     · 저장소 루트의 places.json 하나를 내려받아 이 기기 기록에 조용히 합친다
     · 지유는 링크를 누르거나 백업을 불러올 필요가 없다 — 앱만 열면 들어와 있다
     · 이미 담긴 곳(id, 또는 같은 이름 + 가까운 좌표)은 겹쳐 담지 않는다
     · 지유가 직접 지운 곳은 다시 담지 않는다 (state.dismissed)
     · 지유가 직접 고친 곳은 비서 쪽 내용으로 덮지 않는다 (serverOwned = false)
     ============================================================ */
  var SERVER_PLACES_URL = 'places.json';
  var SERVER_PLACES_MAX = 300;        // 한 번에 받아들이는 최대 개수
  var SERVER_SYNC_GAP  = 15000;       // 화면을 오갈 때 이 간격 안에서는 다시 받지 않는다
  var serverSyncAt = 0;
  var serverSyncBusy = null;
  var serverSyncReady = false;        // 첫 클라우드 복원 판단이 끝나기 전에는 건드리지 않는다
  var serverBndTried = {};            // 이번에 앱을 열어 둔 동안 경계 조회를 시도한 장소
  var SERVER_FIELDS = ['name', 'type', 'category', 'addr', 'memo', 'link',
    'date', 'rating', 'country', 'cc', 'city', 'region', 'menus', 'starredMenus', 'pinned', 'revisit', 'cuisine',
    'isChain', 'chainNote', 'chainRegions'];
  /* 배열(region)은 빈 값 판정을 따로 한다 */
  function serverFieldEmpty(v) {
    if (v === undefined || v === null || v === '') return true;
    if (Array.isArray(v) && !v.length) return true;
    return false;
  }

  /* 두 점 사이 거리 (m) — 중복 판정용 (위치 없는 체인점은 무한대) */
  function metersApart(a, b) {
    if (!hasCoords(a) || !hasCoords(b)) return Infinity;
    var dLat = (a.lat - b.lat) * 111320;
    var dLon = (a.lon - b.lon) * 111320 * Math.cos((a.lat + b.lat) / 2 * Math.PI / 180);
    return Math.sqrt(dLat * dLat + dLon * dLon);
  }

  /* 서버에서 온 한 곳이 이미 담긴 곳과 같은 곳인지 (id → 이름+좌표 → 주소 순) */
  function findServerTwin(fresh, srcId) {
    var n = normName(fresh.name);
    var addr = normName(fresh.addr);
    for (var i = 0; i < state.places.length; i++) {
      var q = state.places[i];
      if (srcId && q.srcId === srcId) return q;                 // 비서가 붙인 id 그대로
      if (!n) continue;
      var qn = normName(q.name);
      if (qn === n && !hasCoords(fresh) && !hasCoords(q)) return q;   // 위치 없는 체인점은 이름으로
      var near = metersApart(q, fresh);
      if (qn === n && near < 1000) return q;                    // 같은 이름 · 1km 안쪽 (같은 곳을 다르게 찍은 경우)
      if (near < 200 && (qn.indexOf(n) >= 0 || n.indexOf(qn) >= 0)) return q;  // 이름이 겹쳐 보이는 같은 자리
      if (addr && addr.length >= 6 && normName(q.addr) === addr) return q;     // 같은 주소
    }
    return null;
  }

  /* 비서가 고쳐 둔 내용을 이미 담긴 곳에 반영한다
     (지유가 직접 손댄 곳 — serverOwned === false — 은 건드리지 않는다) */
  function applyServerFields(dst, fresh) {
    var snap = function () {
      return JSON.stringify(SERVER_FIELDS.map(function (k) { return dst[k]; })
        .concat([dst.lat, dst.lon]));
    };
    var before = snap();
    SERVER_FIELDS.forEach(function (k) {
      if (!serverFieldEmpty(fresh[k])) dst[k] = fresh[k];
    });
    if (hasCoords(fresh) && (!hasCoords(dst) ||
        Math.abs(dst.lat - fresh.lat) > 0.0004 || Math.abs(dst.lon - fresh.lon) > 0.0004)) {
      // 자리가 크게 바뀌었으면 경계도 다시 찾는다
      dst.lat = fresh.lat; dst.lon = fresh.lon;
      dst.boundaryId = null; dst.bndName = ''; dst.bndLevel = '';
    }
    if (before === snap()) return false;
    dst.updatedAt = Date.now();
    return true;
  }

  /* 받아 온 목록을 이 기기 기록에 합친다 — 겹치는 곳은 건너뛴다 */
  function mergeServerPlaces(list) {
    if (!Array.isArray(state.dismissed)) state.dismissed = [];
    if (!state.bndTry || typeof state.bndTry !== 'object') state.bndTry = {};
    var now = Date.now(), added = [], changed = [];
    list.forEach(function (raw) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
      var srcId = txt(raw.id, 64);
      if (srcId && state.dismissed.indexOf(srcId) >= 0) return;   // 지유가 지운 곳
      var fresh = importablePlace(raw);
      if (!fresh) return;
      var twin = findServerTwin(fresh, srcId);
      if (twin) {
        if (srcId && twin.srcId !== srcId) twin.srcId = srcId;    // 다음부터는 id로 알아본다
        if (twin.serverOwned !== false && applyServerFields(twin, fresh)) changed.push(twin);
        return;
      }
      fresh.id = uid('p');
      if (srcId) fresh.srcId = srcId;
      fresh.serverOwned = true;              // 아직 지유가 직접 손대지 않은 곳
      fresh.region = regionOfPlace(fresh);     // 지역 계층 바로 채우기
      fresh.createdAt = now;
      fresh.updatedAt = now;
      state.places.push(fresh);
      added.push(fresh);
    });
    return { added: added, changed: changed };
  }

  /* 새로 들어온 곳들의 동네 경계를 조용히 채운다
     · 이번에 한 번 시도한 곳은 다시 묻지 않는다
     · 한 번 시도한 곳은 하루 뒤에 다시 시도한다 (Nominatim에 매번 묻지 않게) */
  var BND_RETRY_MS = 24 * 60 * 60 * 1000;
  function fillServerBoundaries(list) {
    if (!state.bndTry || typeof state.bndTry !== 'object') state.bndTry = {};
    var todo = [], now = Date.now(), noted = false;
    list.forEach(function (p) {
      if (!p || !hasCoords(p) || p.boundaryId || serverBndTried[p.id]) return;
      var key = p.srcId || p.id;
      var tried = +state.bndTry[key] || 0;
      if (tried && now - tried < BND_RETRY_MS) return;      // 최근에 해 봤으면 건너뛴다
      serverBndTried[p.id] = 1;
      state.bndTry[key] = now;
      noted = true;
      todo.push(p);
    });
    if (!todo.length) return;
    if (noted) saveState();
    runImportBoundaries(todo, { quiet: true });
  }

  /* 저장소의 places.json 을 받아 이 기기 기록에 합친다 (조용히 · 실패해도 그냥 넘어감) */
  function syncServerPlaces(opts) {
    opts = opts || {};
    if (!httpFetch) return Promise.resolve(false);
    if (serverSyncBusy) return serverSyncBusy;
    if (!opts.force && Date.now() - serverSyncAt < SERVER_SYNC_GAP) return Promise.resolve(false);
    // 클라우드에서 기록을 맞추는 중이면 그다음에 — 복원할 기록이 빈 기록으로 막히지 않게
    if (cloudConnected() && (cloudPullBusy || cloudApplying)) {
      if ((opts.retry || 0) >= 10) return Promise.resolve(false);
      return sleep(600).then(function () {
        return syncServerPlaces({ force: true, retry: (opts.retry || 0) + 1 });
      });
    }
    serverSyncAt = Date.now();
    var done = function (v) { serverSyncBusy = null; return v; };
    var url = SERVER_PLACES_URL + '?_t=' + Date.now();
    try {
      if (typeof location !== 'undefined' && location.href) url = new URL(url, location.href).href;
    } catch (e) {}
    serverSyncBusy = Promise.resolve().then(function () {
      return httpFetch(url, { cache: 'no-store' });     // 던지는 오류도 여기서 받는다
    }).then(function (res) {
      if (!res || !res.ok) return null;          // 아직 없거나 못 받음 — 조용히 넘어감
      return res.json();
    }).then(function (data) {
      var list = Array.isArray(data) ? data
        : (data && Array.isArray(data.places) ? data.places : null);
      if (!list || !list.length) return false;
      var res = mergeServerPlaces(list.slice(0, SERVER_PLACES_MAX));
      var grew = res.added.length > 0;
      if (grew || res.changed.length) {
        if (grew) { filterCat = 'all'; filterType = 'all'; filterScope = 'all'; renderFilters(); }
        saveState();
        renderSheet();
        renderMap();
        if (currentTab === 'trip') renderTrip();
      }
      if (grew) {
        toast(res.added.length === 1
          ? '비서가 담아 둔 ‘' + shortName(res.added[0].name) + '’' + objParticle(res.added[0].name) + ' 가져왔어요'
          : '비서가 담아 둔 새 장소 ' + res.added.length + '곳을 가져왔어요', 3200);
      }
      // 비서가 담아 준 곳 중 경계가 아직 빈 곳은 조용히 채운다 (이번에 한 번만 시도)
      var need = state.places.filter(function (p) { return p.srcId && !p.boundaryId && hasCoords(p); });
      if (need.length) { try { fillServerBoundaries(need); } catch (e) {} }
      return grew || res.changed.length > 0;
    }, function () { return false; })            // 인터넷이 끊겼거나 못 받음
      .then(done, done);
    return serverSyncBusy;
  }

  /* 화면으로 돌아왔을 때 — 첫 복원 판단 전이면 건너뛴다 */
  function syncServerPlacesLater() {
    if (!serverSyncReady) return;
    setTimeout(function () { syncServerPlaces(); }, 300);
  }

  /* ============================================================
     11.6 비서가 넣어 둔 살 것 (shopping.json 자동 동기화)
     ------------------------------------------------------------
     · 저장소 루트의 shopping.json 하나를 받아 이 기기 살 것에 조용히 합친다
     · 이미 담긴 것(id, 또는 같은 품목명 + 매장 + 지역)은 겹쳐 담지 않는다
     · 지유가 지운 것은 다시 넣지 않는다 (state.shopDismissed)
     · 지유가 직접 적거나 고친 것은 비서 쪽 내용으로 덮지 않는다 (serverOwned = false)
     ============================================================ */
  var SERVER_SHOPPING_URL = 'shopping.json';
  var SERVER_SHOPPING_MAX = 300;      // 한 번에 받아들이는 최대 개수
  var SERVER_SHOP_GAP = 15000;        // 화면을 오갈 때 이 간격 안에서는 다시 받지 않는다
  var shopSyncAt = 0;
  var shopSyncBusy = null;

  /* 같은 살 것인지 (id → 품목명 + 매장/지역) */
  function findShopTwin(fresh, srcId) {
    var list = shopList();
    var n = normName(fresh.name);
    for (var i = 0; i < list.length; i++) {
      var q = list[i];
      if (srcId && q.srcId === srcId) return q;
      if (!n || normName(q.name) !== n) continue;
      if (normName(q.shop) !== normName(fresh.shop)) continue;
      if (normName(q.city) !== normName(fresh.city)) continue;
      if (normName(q.country) !== normName(fresh.country)) continue;
      return q;
    }
    return null;
  }

  /* 비서가 고쳐 둔 내용을 이미 담긴 것에 반영 (지유가 직접 손댄 것은 건드리지 않는다) */
  function applyShopFields(dst, fresh) {
    var before = SHOP_FIELDS.map(function (k) { return dst[k] || ''; }).concat([!!dst.done, dst.scope]).join('\u001f');
    SHOP_FIELDS.forEach(function (k) { if (fresh[k]) dst[k] = fresh[k]; });
    if (fresh.done !== dst.done) dst.done = fresh.done;
    if (fresh.scope !== dst.scope) dst.scope = fresh.scope;
    var after = SHOP_FIELDS.map(function (k) { return dst[k] || ''; }).concat([!!dst.done, dst.scope]).join('\u001f');
    if (before === after) return false;
    dst.updatedAt = Date.now();
    return true;
  }

  function mergeServerShopping(list) {
    var dis = shopDismissList();
    var now = Date.now(), added = [], changed = [];
    (list || []).forEach(function (raw) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
      var srcId = txt(raw.id, 64);
      if (srcId && dis.indexOf(srcId) >= 0) return;        // 지유가 지운 살 것
      var fresh = cleanShopItem(raw);
      if (!fresh) return;
      var twin = findShopTwin(fresh, srcId);
      if (twin) {
        if (srcId && twin.srcId !== srcId) twin.srcId = srcId;
        if (twin.serverOwned !== false && applyShopFields(twin, fresh)) changed.push(twin);
        return;
      }
      fresh.id = uid('s');
      if (srcId) fresh.srcId = srcId;
      fresh.serverOwned = true;              // 아직 지유가 직접 손대지 않은 살 것
      fresh.createdAt = now;
      fresh.updatedAt = now;
      shopList().push(fresh);
      added.push(fresh);
    });
    return { added: added, changed: changed };
  }

  /* 저장소의 shopping.json 을 받아 이 기기 살 것에 합친다 (조용히 · 실패해도 그냥 넘어감) */
  function syncServerShopping(opts) {
    opts = opts || {};
    if (!httpFetch) return Promise.resolve(false);
    if (shopSyncBusy) return shopSyncBusy;
    if (!opts.force && Date.now() - shopSyncAt < SERVER_SHOP_GAP) return Promise.resolve(false);
    if (cloudConnected() && (cloudPullBusy || cloudApplying)) {
      if ((opts.retry || 0) >= 10) return Promise.resolve(false);
      return sleep(600).then(function () {
        return syncServerShopping({ force: true, retry: (opts.retry || 0) + 1 });
      });
    }
    shopSyncAt = Date.now();
    var done = function (v) { shopSyncBusy = null; return v; };
    var url = SERVER_SHOPPING_URL + '?_t=' + Date.now();
    try {
      if (typeof location !== 'undefined' && location.href) url = new URL(url, location.href).href;
    } catch (e) {}
    shopSyncBusy = Promise.resolve().then(function () {
      return httpFetch(url, { cache: 'no-store' });
    }).then(function (res) {
      if (!res || !res.ok) return null;
      return res.json();
    }).then(function (data) {
      var list = Array.isArray(data) ? data
        : (data && Array.isArray(data.shopping) ? data.shopping : null);
      if (!list || !list.length) return false;
      var res = mergeServerShopping(list.slice(0, SERVER_SHOPPING_MAX));
      var grew = res.added.length > 0;
      if (grew || res.changed.length) {
        shopFilter = 'all';
        shopScope = 'all';
        filterShopKind = 'all';
        res.added.concat(res.changed).forEach(openShopPath);
        saveShop();
        renderShop();
      }
      if (grew) {
        toast(res.added.length === 1
          ? '비서가 넣어 둔 살 것 ‘' + shortName(res.added[0].name) + '’' + objParticle(res.added[0].name) + ' 가져왔어요'
          : '비서가 넣어 둔 살 것 ' + res.added.length + '개를 가져왔어요', 3200);
      }
      return grew || res.changed.length > 0;
    }, function () { return false; })
      .then(done, done);
    return shopSyncBusy;
  }

  function syncServerShoppingLater() {
    if (!serverSyncReady) return;
    setTimeout(function () { syncServerShopping(); }, 300);
  }

  /* ============================================================
     12. 공통 UI (토스트 · 확인창 · 탭)
     ============================================================ */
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
    var id = 'cf-' + Date.now();
    root.insertAdjacentHTML('beforeend',
      '<div class="modal" id="' + id + '" style="z-index:80">' +
        '<div class="modal-panel" style="max-height:auto">' +
          '<div class="modal-body" style="padding-top:22px">' +
            '<h3 style="font-size:16px;font-weight:750;margin-bottom:8px">' + esc(title) + '</h3>' +
            '<p style="font-size:13px;color:var(--ink-2);line-height:1.65">' + bodyHtml + '</p>' +
            '<div class="detail-actions">' +
              '<button class="btn-ghost" type="button" data-cf="no" style="flex:1">취소</button>' +
              '<button class="' + (danger ? 'btn-danger' : 'btn-primary') + '" type="button" data-cf="yes" style="flex:1">' +
                esc(okLabel) + '</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>');
    var modal = document.getElementById(id);
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) { modal.remove(); return; }
      var btn = ev.target.closest('[data-cf]');
      if (!btn) return;
      if (btn.getAttribute('data-cf') === 'yes') { modal.remove(); onOk(); }
      else modal.remove();
    });
  }

  /* ── 음식 종류 관리 모달 ──────────────────────────────────────
     · 지금 음식 종류를 칩으로 보여 주고, 칩(×)을 누르면 그 종류를 지운다
     · 입력칸 + 추가(Enter) — 공백 정리·중복 금지·빈 값 무시
     · 지운 종류를 쓰던 장소는 그대로 남고 cuisine 표시만 비운다
     · ‘기본값으로 복원’ 으로 빠진 기본 종류를 다시 넣을 수 있다 */
  function cuisineManagerChipsHtml() {
    var list = cuisines();
    if (!list.length) {
      return '<span class="cm-empty">아직 음식 종류가 없어요. 아래에서 더하거나 ‘기본값으로 복원’을 눌러 주세요.</span>';
    }
    return list.map(function (c) {
      var n = cuisineUsedCount(c);
      return '<button class="menu-chip cm-chip" type="button" data-cm-del="' + esc(c) + '" ' +
        'aria-label="' + esc(c) + ' 음식 종류 지우기">' +
        '<span>' + esc(c) + '</span>' +
        (n ? '<span class="cm-count" title="이 종류를 쓰는 장소">' + n + '</span>' : '') +
        '<span class="mc-x" aria-hidden="true">×</span></button>';
    }).join('');
  }

  function cuisineManagerHtml() {
    var list = cuisines();
    return '<div class="modal" id="cuisine-modal">' +
      '<div class="modal-panel">' +
        '<div class="modal-head">' +
          '<button class="link" type="button" data-cm="close">닫기</button>' +
          '<h2>음식 종류 관리</h2>' +
          '<span class="cm-count-total" id="cm-count-total">' + list.length + '개</span>' +
        '</div>' +
        '<div class="modal-body">' +
          '<div class="field">' +
            '<span class="field-label">지금 음식 종류 <span class="field-opt" id="cm-count">' + list.length + '개</span></span>' +
            '<div class="chips" id="cm-chips">' + cuisineManagerChipsHtml() + '</div>' +
          '</div>' +
          '<div class="field">' +
            '<label for="cm-input">새 음식 종류</label>' +
            '<div class="search-row">' +
              '<input class="input" id="cm-input" type="text" autocomplete="off" enterkeyhint="done" maxlength="' + CUISINE_MAX + '" ' +
                'placeholder="예: 베트남, 태국, 브런치">' +
              '<button class="btn-quiet" type="button" data-cm="add">추가</button>' +
            '</div>' +
            '<div class="lk-hint-row"><span class="lk-hint">＋ 관리 버튼과 맛집 편집기의 음식 종류 칸에도 바로 나와요.</span></div>' +
          '</div>' +
          '<div class="cm-actions">' +
            '<button class="btn-ghost" type="button" data-cm="defaults">기본값으로 복원</button>' +
          '</div>' +
          '<p class="lk-hint" style="margin-top:10px">칩을 누르면 그 음식 종류를 지워요. 그 종류를 쓰던 장소는 <b>그대로 남고</b> 음식 종류 표시만 비워요.</p>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function refreshCuisineManager() {
    var modal = $('#cuisine-modal');
    if (!modal) return;
    var list = cuisines();
    var chips = $('#cm-chips', modal);
    if (chips) chips.innerHTML = cuisineManagerChipsHtml();
    var cnt = $('#cm-count', modal);
    if (cnt) cnt.textContent = list.length + '개';
    var tot = $('#cm-count-total', modal);
    if (tot) tot.textContent = list.length + '개';
  }

  function openCuisineManager() {
    var root = $('#modal-root');
    if (!root) return;
    var old = $('#cuisine-modal');
    if (old) old.remove();
    root.insertAdjacentHTML('beforeend', cuisineManagerHtml());
    var modal = $('#cuisine-modal');
    if (!modal) return;
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) { closeCuisineManager(); return; }
      var act = ev.target.closest('[data-cm]');
      if (act) {
        var a = act.getAttribute('data-cm');
        if (a === 'close') closeCuisineManager();
        else if (a === 'add') addCuisineFromManager();
        else if (a === 'defaults') restoreCuisinesFromManager();
        return;
      }
      var del = ev.target.closest('[data-cm-del]');
      if (del) requestDeleteCuisine(del.getAttribute('data-cm-del'));
    });
    var input = $('#cm-input', modal);
    if (input) input.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); addCuisineFromManager(); }
    });
  }

  function closeCuisineManager() {
    var m = $('#cuisine-modal');
    if (m) m.remove();
  }

  /* 음식 종류 목록이 바뀌었을 때 화면 곳곳을 맞춘다 */
  function afterCuisinesChanged() {
    saveState();
    refreshCuisineManager();
    renderFilters();
    renderSheet();
    renderMap();
    if (currentTab === 'settings') renderSettings();
    if (draft) refreshCuisineChips();
  }

  function addCuisineFromManager() {
    var input = $('#cm-input');
    var res = addCuisine(input ? input.value : '');
    if (!res.ok) {
      if (res.reason === 'empty') toast('음식 종류를 적어 주세요');
      else if (res.reason === 'dup') toast('이미 있는 음식 종류예요');
      else toast('음식 종류가 너무 많아요 (최대 ' + CUISINE_LIST_MAX + '개)', 2600);
      return;
    }
    if (input) input.value = '';
    afterCuisinesChanged();
    toast('‘' + res.name + '’ 음식 종류를 더했어요');
    try { if (input) input.focus(); } catch (e) {}
  }

  function doDeleteCuisine(name) {
    var res = deleteCuisine(name);
    if (!res.ok) return;
    afterCuisinesChanged();
    toast(res.places
      ? '‘' + res.removed + '’ 음식 종류를 지웠어요 · 장소 ' + res.places + '곳은 그대로 두고 표시만 비웠어요'
      : '‘' + res.removed + '’ 음식 종류를 지웠어요', 2600);
  }

  function requestDeleteCuisine(name) {
    var n = cuisineUsedCount(name);
    if (!n) { doDeleteCuisine(name); return; }
    confirmDialog('‘' + name + '’ 음식 종류를 지울까요?',
      '이 종류를 쓰는 맛집 장소 ' + n + '곳은 <b>그대로 남고</b>, 음식 종류 표시만 비워요.<br>' +
      '나중에 ‘기본값으로 복원’으로 되돌릴 수 있어요.',
      '지우기', function () { doDeleteCuisine(name); }, true);
  }

  function restoreCuisinesFromManager() {
    var added = restoreDefaultCuisines();
    afterCuisinesChanged();
    toast(added ? '기본 음식 종류 ' + added + '개를 다시 넣었어요' : '기본 음식 종류가 이미 다 있어요');
  }

  function switchTab(name) {
    currentTab = name;
    $$('.tab').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-tab') === name);
    });
    $$('.view').forEach(function (v) {
      v.classList.toggle('active', v.id === 'view-' + name);
    });
    if (name === 'map') {
      setTimeout(function () { if (map) map.invalidateSize(); }, 80);
    } else if (name === 'trip') {
      renderTrip();
    } else if (name === 'shop') {
      renderShop();
    } else if (name === 'settings') {
      renderSettings();
    }
  }

  function toggleLayers() {
    state.settings.showBoundaries = !state.settings.showBoundaries;
    saveState();
    var btn = $('#btn-layers');
    if (btn) btn.setAttribute('aria-pressed', String(state.settings.showBoundaries));
    renderMap();
    toast(state.settings.showBoundaries ? '경계 색칠을 켰어요' : '경계 색칠을 껐어요');
    if (currentTab === 'settings') renderSettings();
  }

  function afterFilterChange() {
    selectedId = null;
    renderFilters();
    renderSheet();
    renderMap();
    fitScopeView();
    if (sheetExpanded) setSheet(false);
  }

  /* ============================================================
     13. 초기화
     ============================================================ */
  function bindGlobal() {
    $$('.tab').forEach(function (btn) {
      btn.addEventListener('click', function () { switchTab(btn.getAttribute('data-tab')); });
    });

    var layersBtn = $('#btn-layers');
    if (layersBtn) layersBtn.addEventListener('click', toggleLayers);

    // 앱을 켜 둔 채로 #add= 링크를 다시 열어도 담긴다
    window.addEventListener('hashchange', function () { handleAddLink(); });

    var chip = $('#cloud-chip');
    if (chip) chip.addEventListener('click', function () { switchTab('settings'); });

    var fab = $('#fab-add');
    if (fab) fab.addEventListener('click', function () { openEditor(null); });

    var inlineAdd = $('#btn-add-inline');
    if (inlineAdd) inlineAdd.addEventListener('click', function () { setSheet(false); openEditor(null); });

    bindSheet();

    var pickCancel = $('#pick-cancel');
    if (pickCancel) pickCancel.addEventListener('click', cancelPick);
    var pickConfirm = $('#pick-confirm');
    if (pickConfirm) pickConfirm.addEventListener('click', confirmPick);

    var list = $('#place-list');
    if (list) {
      list.addEventListener('click', function (ev) {
        var pinBtn = ev.target.closest('[data-pin-toggle]');
        if (pinBtn) { togglePlacePin(pinBtn.getAttribute('data-pin-toggle')); return; }
        var starBtn = ev.target.closest('[data-star-toggle]');
        if (starBtn) { togglePlaceRevisit(starBtn.getAttribute('data-star-toggle')); return; }
        if (ev.target.closest('[data-revisit-share]')) { shareRevisitList(); return; }
        var regionRow = ev.target.closest('.region-row');
        if (regionRow) { toggleRegionRow(regionRow); return; }
        var row = ev.target.closest('.place-row');
        if (row) openPlaceDetail(row.getAttribute('data-id'));
      });
    }

    var modeBox = $('.sheet-mode');
    if (modeBox) {
      modeBox.addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-sheet-mode]');
        if (b) setSheetMode(b.getAttribute('data-sheet-mode'));
      });
    }

    var scopePills = $('#scope-pills');
    if (scopePills) {
      scopePills.addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-scope-filter]');
        if (!b) return;
        setScopeFilter(b.getAttribute('data-scope-filter'));
      });
    }

    var stampBox = $('#stamp-card');
    if (stampBox) {
      stampBox.addEventListener('click', function (ev) {
        var chip = ev.target.closest('[data-stamp-kr], [data-stamp-country]');
        if (!chip) return;
        if (chip.hasAttribute('data-stamp-kr')) flyToStamp('kr', chip.getAttribute('data-stamp-kr'));
        else flyToStamp('intl', chip.getAttribute('data-stamp-country'));
      });
    }

    var catPills = $('#cat-pills');
    if (catPills) {
      catPills.addEventListener('click', function (ev) {
        var sb = ev.target.closest('[data-pin-filter]');
        if (sb) {
          filterPinned = !filterPinned;
          selectedId = null;
          renderFilters();
          renderSheet();
          renderMap();
          fitScopeView();
          if (sheetExpanded) setSheet(false);
          return;
        }
        var rvb = ev.target.closest('[data-revisit-filter]');
        if (rvb) {
          filterRevisit = !filterRevisit;
          selectedId = null;
          renderFilters();
          renderSheet();
          renderMap();
          fitScopeView();
          if (sheetExpanded) setSheet(false);
          return;
        }
        var cb = ev.target.closest('[data-chain-filter]');
        if (cb) {
          filterChain = !filterChain;
          selectedId = null;
          renderFilters();
          renderSheet();
          renderMap();
          fitScopeView();
          if (sheetExpanded) setSheet(false);
          return;
        }
        var b = ev.target.closest('[data-cat-filter]');
        if (!b) return;
        filterCat = b.getAttribute('data-cat-filter');
        afterFilterChange();
      });
    }
    var typePills = $('#type-pills');
    if (typePills) {
      typePills.addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-type-filter]');
        if (!b) return;
        filterType = b.getAttribute('data-type-filter');
        if (filterType !== 'restaurant') filterCuisine = 'all';   // 맛집 밖으로 나가면 음식 종류 필터를 되돌린다
        afterFilterChange();
      });
    }

    var cuisinePills = $('#cuisine-pills');
    if (cuisinePills) {
      cuisinePills.addEventListener('click', function (ev) {
        if (ev.target.closest('[data-cuisine-manage]')) { openCuisineManager(); return; }
        var b = ev.target.closest('[data-cuisine-filter]');
        if (!b) return;
        filterCuisine = b.getAttribute('data-cuisine-filter') || 'all';
        afterFilterChange();
      });
    }

    /* 상단 필터 칩 줄 — 가로 스크롤·확대 힌트·지도로 터치 샘기 방지 */
    var filtersEl = $('#filters');
    if (filtersEl) {
      ['touchstart', 'touchmove', 'touchend'].forEach(function (evt) {
        filtersEl.addEventListener(evt, function (ev) {
          ev.stopPropagation();          // 지도(Leaflet)로 터치가 번지지 않게 — preventDefault 는 하지 않는다(스크롤 유지)
        }, { passive: true });
      });
      // 데스크톱: 세로 마우스 휠을 가로 스크롤로 바꾼다
      filtersEl.addEventListener('wheel', function (ev) {
        var row = ev.target && ev.target.closest ? ev.target.closest('.pill-row') : null;
        if (!row || row.scrollWidth <= row.clientWidth + 1) return;
        if (Math.abs(ev.deltaY) <= Math.abs(ev.deltaX)) return;
        row.scrollLeft += ev.deltaY;
        ev.preventDefault();
      }, { passive: false });
      $$('#filters .pill-row').forEach(function (row) {
        row.addEventListener('scroll', updateChipOverflowHints, { passive: true });
      });
      updateChipOverflowHints();
    }

    var tripScreen = $('#trip-screen');
    if (tripScreen) {
      tripScreen.addEventListener('click', function (ev) {
        if (ev.target.closest('#btn-add-trip')) { openTripEditor(null); return; }
        var editBtn = ev.target.closest('[data-trip-edit]');
        if (editBtn) {
          var t = state.trips.filter(function (x) { return x.id === editBtn.getAttribute('data-trip-edit'); })[0];
          if (t) openTripEditor(t);
          return;
        }
        var dayRow = ev.target.closest('[data-day]');
        if (dayRow) {
          openDayEditor(dayRow.getAttribute('data-tripday'), dayRow.getAttribute('data-day'));
        }
      });
    }

    var shopScreen = $('#shop-screen');
    if (shopScreen) {
      shopScreen.addEventListener('click', function (ev) {
        if (ev.target.closest('[data-shop-add]')) { openShopEditor(null); return; }
        var chk = ev.target.closest('[data-shop-check]');
        if (chk) { toggleShopDone(chk.getAttribute('data-shop-check')); return; }
        if (ev.target.closest('[data-shop-link]')) return;         // 참고 링크는 새 탭에서 그대로 열린다
        var placeTag = ev.target.closest('[data-shop-place]');
        if (placeTag) {                                           // 🛍️ 장소 이름 배지 → 그 장소 상세로
          var pid = placeTag.getAttribute('data-shop-place');
          if (findPlaceById(pid)) { openPlaceDetail(pid); return; }
        }
        var openBtn = ev.target.closest('[data-shop-open]');
        if (openBtn) {
          var it = findShopItem(openBtn.getAttribute('data-shop-open'));
          if (it) openShopEditor(it);
          return;
        }
        var node = ev.target.closest('[data-shop-node]');
        if (node) { toggleShopNode(node); return; }
        var fch = ev.target.closest('[data-shop-filter]');
        if (fch) { shopFilter = fch.getAttribute('data-shop-filter'); renderShop(); return; }
        var sch = ev.target.closest('[data-shop-scope]');
        if (sch) { shopScope = sch.getAttribute('data-shop-scope'); renderShop(); return; }
        if (ev.target.closest('[data-shop-kind-manage]')) { openShopKindManager(); return; }
        var kch = ev.target.closest('[data-shop-kind]');
        if (kch) { filterShopKind = kch.getAttribute('data-shop-kind') || 'all'; renderShop(); return; }
      });
    }

    var setScreen = $('#settings-screen');
    if (setScreen) {
      setScreen.addEventListener('click', function (ev) {
        var btn = ev.target.closest('[data-s]');
        if (!btn) return;
        var act = btn.getAttribute('data-s');
        if (act === 'export') exportData();
        else if (act === 'import') { var f = $('#file-import'); if (f) f.click(); }
        else if (act === 'cuisines') openCuisineManager();
        else if (act === 'shop-kinds') openShopKindManager();
        else if (act === 'toggle-bnd') toggleLayers();
        else if (act === 'clear-bnd') clearBoundaries();
        else if (act === 'reset') resetAll();
        else if (act === 'cloud-sync') cloudSyncNow();
        else if (act === 'cloud-off') cloudDisconnect();
        else if (act === 'kakao-off') {
          saveKakao('');
          renderSettings();
          toast('카카오 키를 지웠어요 · 무료 지도 검색으로 돌아갑니다');
        }
        else if (act === 'restore-bak') restoreAutoBackup();
      });
    }

    window.addEventListener('resize', function () {
      if (map) setTimeout(function () { map.invalidateSize(); }, 140);
      updateChipOverflowHints();
    });
    window.addEventListener('orientationchange', function () {
      if (map) setTimeout(function () { map.invalidateSize(); }, 320);
    });
    window.addEventListener('pageshow', function () {
      if (map) setTimeout(function () { map.invalidateSize(); }, 120);
      updateChipOverflowHints();
      setTimeout(function () { cloudResume(); }, 300);      // 홈 화면 앱으로 돌아올 때도 최신으로
      syncServerPlacesLater();                             // 비서가 담아 둔 곳도 같이 확인
      syncServerShoppingLater();                           // 비서가 넣어 둔 살 것도
    });
    window.addEventListener('focus', function () {
      setTimeout(function () { cloudResume(); }, 300);
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        setTimeout(function () { cloudResume(); }, 250);
        syncServerPlacesLater();
        syncServerShoppingLater();
      } else if (cloudConnected() && cloudPending && cloudTimer) {
        // 닫는 중에 디바운스를 기다리다 잃지 않도록 바로 한 번 올린다 (실패하면 다음에 다시)
        clearTimeout(cloudTimer); cloudTimer = null;
        cloudFlush();
      }
    });
    window.addEventListener('online', function () {
      if (cloudConnected() && cloudPending) {
        setTimeout(function () { cloudFlush(); }, 800);
      }
    });
  }

  function registerSW() {
    try {
      if (!('serviceWorker' in navigator)) return;
      if (location.protocol !== 'https:') return;
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    } catch (e) {}
  }

  function init() {
    loadState();
    loadCloud();
    loadKakao();

    if (typeof L === 'undefined') {
      var m = $('#map');
      if (m) {
        m.innerHTML = '<div class="map-fallback">' +
          '지도를 불러오지 못했어요.<br>인터넷 연결을 확인한 뒤 새로고침해 주세요.<br><br>' +
          '<span style="font-size:12px;color:var(--ink-3)">장소와 여행 기록은 그대로 저장돼 있어요.</span>' +
          '</div>';
      }
    } else {
      initMap();
    }

    bindGlobal();
    renderFilters();
    renderSheet();
    renderMap({ fit: true, home: true });

    var lb = $('#btn-layers');
    if (lb) lb.setAttribute('aria-pressed', String(!!state.settings.showBoundaries));

    renderTrip();
    renderShop();
    renderSettings();
    registerSW();

    // #add= · ?add= 링크로 들어왔으면 장소를 담는다 (빈 상태 안내보다 먼저)
    handleAddLink();

    if (!state.places.length) {
      setTimeout(function () {
        if (!state.places.length) toast('아래 + 버튼으로 첫 장소를 담아 보세요', 3000);
      }, 700);
    }

    // 클라우드에 연결돼 있으면 앱을 열 때 최신 기록을 조용히 맞춘다
    // (사파리에서 담은 곳이 홈 화면 앱에도 그대로 보이게 — 첫 화면을 그린 뒤 백그라운드로)
    if (cloudConnected()) {
      // 클라우드 복원 판단이 끝난 뒤에 비서가 담아 둔 곳(places.json)을 합친다
      setTimeout(function () {
        var p = cloudResume();
        var after = function () {
          serverSyncReady = true;
          syncServerPlaces({ force: true });
          syncServerShopping({ force: true });
        };
        if (p && typeof p.then === 'function') p.then(after, after);
        else setTimeout(after, 1200);
      }, 600);
    } else {
      // 연결 전에도 앱만 열면 비서가 담아 둔 장소·살 것이 들어와 있게
      setTimeout(function () {
        serverSyncReady = true;
        syncServerPlaces();
        syncServerShopping();
      }, 300);
    }

    // 클라우드 연결 상태에서 미처 못 올린 변경이 있으면 잠시 뒤 재시도
    if (cloudConnected() && cloudPending) {
      setTimeout(function () { cloudFlush(); }, 2500);
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  /* 테스트용 노출 (브라우저에서는 TM으로 접근) */
  if (typeof window !== 'undefined') {
    window.TM = {
      version: APP_VERSION,
      __test: {
        geomContains: geomContains,
        geomAreaKm2: geomAreaKm2,
        geomStats: geomStats,
        simplifyGeom: simplifyGeom,
        shrinkGeom: shrinkGeom,
        buildNameCandidates: buildNameCandidates,
        makeCandidate: makeCandidate,
        pickBest: pickBest,
        resolveBoundary: resolveBoundary,
        normalizeResult: normalizeResult,
        stripUnitNoise: stripUnitNoise,
        parseKoreanAddress: parseKoreanAddress,
        houseScore: houseScore,
        rankResults: rankResults,
        photonResult: photonResult,
        photonNameSearch: photonNameSearch,
        resultNameFor: resultNameFor,
        isRoadOnlyResult: isRoadOnlyResult,
        collapseRoadResults: collapseRoadResults,
        dedupeRows: dedupeRows,
        nameMatchScore: nameMatchScore,
        resultNoteHtml: resultNoteHtml,
        splitRoadAddress: splitRoadAddress,
        search: searchPlaces,
        getAutoName: function () { return autoName; },
        normalizeLink: normalizeLink,
        safeLink: safeLink,
        linkInfo: linkInfo,
        linkHostPath: linkHostPath,
        linkHintHtml: linkHintHtml,
        setHttp: function (fn) { httpFetch = fn; },
        setDelay: function (ms) { NOM_DELAY = ms; },
        ui: {
          reset: function () {
            state = { version: 1, places: [], trips: [], shopping: [], shopKinds: DEFAULT_SHOP_KINDS.slice(), cuisines: DEFAULT_CUISINES.slice(), settings: { showBoundaries: true, hintDismissed: false } };
            bmeta = {}; bindex = {}; geomCache = {};
            filterCat = 'all'; filterType = 'all'; filterScope = 'all'; filterPinned = false; filterRevisit = false; filterCuisine = 'all'; filterChain = false; filterShopKind = 'all';
          },
          setState: function (s) { state = s; normalizeState(); },
          getState: function () { return state; },
          getDraft: function () { return draft; },
          setDraftPoint: function (lat, lon, addr) {
            if (!draft) return;
            draft.lat = lat; draft.lon = lon; draft.addr = addr || '';
          },
          setDraft: function (patch) { if (draft) Object.assign(draft, patch); },
          setFilter: function (c, t) { filterCat = c; filterType = t; },
          setPinnedFilter: function (v) { filterPinned = !!v; },
          pinnedFilter: function () { return filterPinned; },
          setRevisitFilter: function (v) { filterRevisit = !!v; },
          revisitFilter: function () { return filterRevisit; },
          toggleRevisit: togglePlaceRevisit,
          setCuisineFilter: function (v) { filterCuisine = v || 'all'; },
          cuisineFilter: function () { return filterCuisine; },
          setChainFilter: function (v) { filterChain = !!v; },
          chainFilter: function () { return filterChain; },
          togglePin: togglePlacePin,
          toggleStar: togglePlaceRevisit,
          placeOrder: placeOrder,
          setScope: function (s) { filterScope = (s === 'kr' || s === 'intl') ? s : 'all'; },
          scope: function () { return filterScope; },
          visible: visiblePlaces,
          markers: function () { return Object.keys(markerRefs); },
          chainMarkers: function () { return Object.keys(chainMarkerRefs); },
          chainMarkerAt: function (key) { return chainMarkerRefs[key] || null; },
          boundaries: function () { return Object.keys(bndLayers); },
          renderSheet: renderSheet,
          renderMap: renderMap,
          renderBoundaries: renderBoundaries,
          renderFilters: renderFilters,
          updateChipOverflowHints: updateChipOverflowHints,
          renderTrip: renderTrip,
          renderSettings: renderSettings,
          openEditor: openEditor,
          openPlaceDetail: openPlaceDetail,
          savePlace: savePlace,
          doSearch: doSearch,
          chooseResult: chooseResult,
          runBoundary: runBoundary,
          bndLineHtml: bndLineHtml,
          openCandidatePicker: openCandidatePicker,
          openTripEditor: openTripEditor,
          openDayEditor: openDayEditor,
          tripCardHtml: tripCardHtml,
          summaryHtml: summaryHtml,
          dayInfo: dayInfo,
          tripDays: tripDays,
          placeRowHtml: placeRowHtml,
          confirmDialog: confirmDialog,
          exportData: exportData,
          clearBoundaries: clearBoundaries,
          resetAll: resetAll,
          storageBytes: storageBytes,
          saveState: saveState,
          applyPayload: applyPayload,
          renderAll: renderAll
        },
        stamp: {
          compute: computeStamp,
          html: stampCardHtml,
          bar: stampBarHtml,
          chip: stampChipHtml,
          places: stampPlaces,
          fly: flyToStamp,
          country: stampCountryOf,
          sido: stampSidoOf,
          totalSido: KR_SIDO_TOTAL,
          render: renderStamp
        },
        region: {
          of: regionOfPlace,
          derive: deriveRegion,
          slots: regionSlots,
          top: regionTopLabel,
          topKey: regionTopKey,
          tops: REGION_TOPS,
          topOfLabel: topKeyOfLabel,
          tree: buildRegionTree,
          html: regionTreeHtml,
          view: regionViewTree,
          inRegion: placesInRegion,
          key: regionKey,
          pathTopKey: regionPathTopKey,
          fitPoints: regionFitPoints,
          open: function (p) { openRegionPath(p); },
          opened: function () { return Object.keys(regionOpen); },
          closeAll: function () { regionOpen = {}; },
          fit: fitToRegion,
          toggle: toggleRegionRow,
          mode: function () { return sheetMode; },
          setMode: setSheetMode,
          mapInfo: function () {
            return map ? { zoom: map.getZoom(), center: map.getCenter() } : null;
          }
        },
        addLink: {
          handle: handleAddLink,
          importList: importPlaces,
          parse: decodeAddList,
          decodeText: b64urlText,
          place: importablePlace,
          raw: addParamRaw,
          strip: stripAddParam,
          toastText: importToast,
          find: findSavedPlace,
          runBoundaries: runImportBoundaries,
          max: ADD_MAX
        },
        server: {
          sync: syncServerPlaces,
          merge: mergeServerPlaces,
          findTwin: findServerTwin,
          applyFields: applyServerFields,
          url: SERVER_PLACES_URL,
          gap: SERVER_SYNC_GAP,
          reset: function () { serverSyncAt = 0; serverBndTried = {}; },
          info: function () { return { at: serverSyncAt, busy: !!serverSyncBusy, ready: serverSyncReady }; }
        },
        menu: {
          clean: cleanMenuList,
          isType: isMenuType,
          cleanStarred: cleanStarredMenus,
          starred: starredMenusOf,
          toggleStar: togglePlaceMenuStar
        },
        revisit: {
          text: revisitShareText,
          lines: revisitSharePlaceLines,
          regionText: revisitRegionText,
          barHtml: revisitShareBarHtml,
          shareList: shareRevisitList,
          sharePlace: sharePlaceFromDetail,
          shareText: shareRecommendText,
          copy: copyRecommendText,
          legacyCopy: legacyCopyText,
          currentList: currentRevisitList
        },
        cuisine: {
          list: cuisines,
          defaults: DEFAULT_CUISINES,
          clean: cleanCuisine,
          cleanList: cleanCuisineList,
          add: addCuisine,
          del: deleteCuisine,
          used: cuisineUsedCount,
          restoreDefaults: restoreDefaultCuisines,
          open: openCuisineManager,
          close: closeCuisineManager,
          max: CUISINE_LIST_MAX,
          maxLen: CUISINE_MAX
        },
        chain: {
          topLabel: CHAIN_TOP_LABEL,
          noteMax: CHAIN_NOTE_MAX,
          regionMax: CHAIN_REGION_MAX,
          cleanNote: cleanChainNote,
          hasCoords: hasCoords,
          nationwide: isNationwideChain,
          regionsOf: chainRegionsOf,
          cleanRegions: cleanChainRegions,
          parseRegions: parseChainRegionText,
          quickRegions: quickChainRegionPaths,
          resolveRegion: resolveChainRegion,
          ensureBoundaries: ensureChainRegionBoundaries,
          missingRegionPaths: missingChainRegionPaths,
          regionBoundaryId: chainRegionCacheGet,
          regionBoundaryMeta: chainRegionMeta,
          regionPoint: chainRegionPoint,
          regionLooseToken: regionLooseToken,
          focusRegion: focusChainRegion
        },
        shop: {
          url: SERVER_SHOPPING_URL,
          list: shopList,
          clean: cleanShopItem,
          normalize: normalizeShopItem,
          fromForm: shopItemFromForm,
          merge: mergeServerShopping,
          sync: syncServerShopping,
          findTwin: findShopTwin,
          applyFields: applyShopFields,
          tree: buildShopTree,
          viewTree: shopViewTree,
          html: shopTreeHtml,
          rowHtml: shopItemRowHtml,
          scopeKey: shopScopeKey,
          kindList: shopKinds,
          kindDefaults: DEFAULT_SHOP_KINDS,
          kindClean: cleanShopKind,
          kindCleanList: cleanShopKindList,
          kindAdd: addShopKind,
          kindDel: deleteShopKind,
          kindUsed: shopKindUsedCount,
          kindRestore: restoreDefaultShopKinds,
          kindOpen: openShopKindManager,
          kindClose: closeShopKindManager,
          kindFilter: function () { return filterShopKind; },
          setKindFilter: function (k) { filterShopKind = k || 'all'; },
          kindMax: SHOP_KIND_LIST_MAX,
          kindMaxLen: SHOP_KIND_MAX,
          render: renderShop,
          open: openShopEditor,
          toggle: toggleShopDone,
          toggleNode: toggleShopNode,
          del: deleteShopItem,
          save: saveShop,
          placeRegion: shopPlaceRegion,
          findPlace: findPlaceById,
          unlinkPlace: unlinkPlaceFromShopping,
          filter: function () { return shopFilter; },
          setFilter: function (f) { shopFilter = f; },
          scope: function () { return shopScope; },
          setScope: function (s) { shopScope = s; },
          opened: function () {
            return Object.keys(shopOpen).filter(function (k) { return shopOpen[k]; });
          },
          closeAll: function () { shopOpen = {}; },
          badge: function () { var b = $('#tab-shop-badge'); return b ? b.textContent : null; },
          examples: SHOP_EXAMPLES,
          resetSync: function () { shopSyncAt = 0; shopSyncBusy = null; }
        },
        cloud: {
          connect: cloudConnect,          flush: cloudFlush,
          syncNow: cloudSyncNow,
          schedule: scheduleCloudSync,
          buildPayload: buildPayload,
          fitPayload: fitPayload,
          applyPayload: applyPayload,
          findGist: cloudFindGist,
          loadGist: cloudLoadGist,
          push: cloudPush,
          pull: cloudPull,
          resume: cloudResume,
          localUpdatedAt: localUpdatedAt,
          askConflict: function (p) { return cloudAskConflict(p); },
          cardHtml: cloudCardHtml,
          disconnect: cloudDisconnect,
          info: function () {
            return {
              token: cloud.token, gistId: cloud.gistId, login: cloud.login,
              lastSync: cloud.lastSync, status: cloud.status,
              error: cloudError, pending: cloudPending, applying: cloudApplying
            };
          },
          localEmpty: localEmpty,
          errText: cloudErrText,
          reload: loadCloud,
          setFetch: function (fn) { cloudFetch = fn; },
          setAsk: function (fn) { cloudAskConflict = fn; },
          reset: function () {
            if (cloudTimer) { clearTimeout(cloudTimer); cloudTimer = null; }
            if (cloudRetry) { clearTimeout(cloudRetry); cloudRetry = null; }
            cloud = { token: '', gistId: '', login: '', lastSync: 0, status: 'off' };
            cloudPending = false; cloudError = ''; cloudApplying = false; cloudBusy = null; cloudSeq = 0;
            cloudPullBusy = null; cloudPullAt = 0;
            lsDel(K_CLOUD);
            updateCloudChip();
          },
          constants: { GIST_FILE: GIST_FILE, GIST_DESC: GIST_DESC, DEBOUNCE: CLOUD_DEBOUNCE, MAX: CLOUD_MAX_CHARS }
        },
        kakao: {
          load: loadKakao,
          save: saveKakao,
          connected: kakaoConnected,
          search: kakaoSearch,
          cardHtml: kakaoCardHtml,
          info: function () { return { key: kakao.key, err: kakao.err }; },
          reset: function () { saveKakao(''); }
        }
      }
    };
  }
})();
