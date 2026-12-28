/* 數長方形：前端（多人＋單人） */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const P = window.RectPuzzle;

  // 每個分頁一個玩家身分（重新整理會回到原本房間）
  const pid = sessionStorage.getItem('cr_pid') || (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
  sessionStorage.setItem('cr_pid', pid);
  $('#nameInput').value = localStorage.getItem('cr_name') || '';
  const urlRoom = new URLSearchParams(location.search).get('room');
  if (urlRoom) $('#codeInput').value = urlRoom.toUpperCase();

  let mode = 'home'; // home | multi | solo

  // ---------- 小工具 ----------
  let toastTimer = null;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), 2600);
  }
  function show(id) {
    for (const s of ['home', 'lobby', 'game']) $('#' + s).classList.toggle('hidden', s !== id);
    if (id === 'home') loadLive();
  }

  // ---------- 首頁即時資訊：現在幾個房間、各題數最快紀錄 ----------
  let liveAt = 0;
  async function loadLive() {
    if (Date.now() - liveAt < 15000) return; // 15 秒內不重複抓
    liveAt = Date.now();
    const [stats, ...boards] = await Promise.all([
      fetch('/api/stats').then(r => (r.ok ? r.json() : null)).catch(() => null),
      ...[1, 3, 5].map(n => fetch(`/api/leaderboard?n=${n}`).then(r => (r.ok ? r.json() : null)).catch(() => null)),
    ]);
    const rooms = stats && typeof stats.rooms === 'number' ? stats.rooms : 0;
    $('#liveRooms').classList.toggle('hidden', !rooms);
    $('#liveRooms').innerHTML = rooms ? `<i class="live-dot"></i>現在有 <b>${rooms}</b> 個房間在玩` : '';
    const recs = [1, 3, 5].map((n, i) => {
      const e = boards[i] && boards[i].entries && boards[i].entries[0];
      return e ? `<button class="record" data-n="${n}"><span>${n} 題</span><b>${fmtUp(e.timeMs)}</b><em>${esc(e.name)}</em></button>` : '';
    }).join('');
    $('#liveRecords').innerHTML = recs;
    $('#liveInfo').classList.toggle('hidden', !rooms && !recs);
    $('#liveInfo .records').classList.toggle('hidden', !recs);
    $$('#liveRecords .record').forEach(b => (b.onclick = () => openLeaderboard(+b.dataset.n)));
  }
  const myName = () => {
    const n = $('#nameInput').value.trim();
    if (n) localStorage.setItem('cr_name', n);
    return n;
  };
  const fmtDown = ms => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  const fmtUp = ms => {
    const t = Math.max(0, ms) / 1000;
    return `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
  };
  const targetHTML = label => {
    const [n, word] = String(label).split(' ');
    return word ? `${esc(n)}<small>${esc(word)}</small>` : esc(n);
  };
  function setFeedback(text, cls = '') {
    const f = $('#feedback');
    f.textContent = text;
    f.className = 'feedback ' + cls;
  }
  // 彩帶：破紀錄、上排行榜前三名、多人獲勝時放（使用者設定「減少動態效果」就不放）
  function confetti() {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const box = document.createElement('div');
    box.className = 'confetti';
    const colors = ['var(--cobalt-line)', 'var(--jade)', 'var(--amber)', 'var(--coral)', 'var(--confetti-ink)'] /* 跟著亮暗主題 */;
    for (let i = 0; i < 70; i++) {
      const p = document.createElement('i');
      p.style.left = `${Math.random() * 100}%`;
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = `${Math.random() * 0.5}s`;
      p.style.animationDuration = `${1.8 + Math.random() * 1.4}s`;
      p.style.setProperty('--x', `${(Math.random() - 0.5) * 220}px`);
      p.style.setProperty('--r', `${Math.random() * 720 - 360}deg`);
      box.appendChild(p);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 3800);
  }
  const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // 點擊火花（參考 React Bits 的 Click Spark）：在 (x, y) 噴出一圈短線
  function spark(x, y, color = 'var(--jade)') {
    if (reduceMotion()) return;
    const box = document.createElement('div');
    box.className = 'spark';
    box.style.setProperty('--x', `${x}px`);
    box.style.setProperty('--y', `${y}px`);
    for (let i = 0; i < 10; i++) {
      const s = document.createElement('i');
      s.style.setProperty('--a', `${i * 36}deg`);
      s.style.background = color;
      box.appendChild(s);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 600);
  }
  // 數字跳動（參考 React Bits 的 Count Up）：el 的文字從 0 跑到 ms
  function countUp(el, ms, dur = 900) {
    if (!el) return;
    if (reduceMotion()) { el.textContent = fmtUp(ms); return; }
    const t0 = performance.now();
    const step = now => {
      const p = Math.min(1, (now - t0) / dur);
      el.textContent = fmtUp(ms * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  // 聚光燈卡片（參考 Aceternity 的 Spotlight）：滑鼠位置寫進 CSS 變數，柔光跟著游標
  function spotlight(el) {
    el.addEventListener('pointermove', e => {
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${e.clientX - r.left}px`);
      el.style.setProperty('--my', `${e.clientY - r.top}px`);
    });
  }
  // 排行榜日期：今天、昨天、其他顯示月/日
  function fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso), now = new Date();
    const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day(now) - day(d)) / 86400000);
    return diff === 0 ? '今天' : diff === 1 ? '昨天' : `${d.getMonth() + 1}/${d.getDate()}`;
  }
  async function copyText(text, okMsg) {
    try { await navigator.clipboard.writeText(text); toast(okMsg); }
    catch (_) { prompt('複製這段文字：', text); }
  }

  // ---------- 音效 ----------
  let sound = localStorage.getItem('cr_sound') !== 'off';
  let actx = null;
  function beep(freqs, dur = 0.12, type = 'sine') {
    if (!sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      let t = actx.currentTime;
      for (const f of freqs) {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = type; o.frequency.value = f;
        g.gain.setValueAtTime(0.16, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur);
        t += dur * 0.9;
      }
    } catch (_) { /* 沒有音效也沒關係 */ }
  }
  const sfx = {
    buzz: () => beep([880], 0.16, 'square'),
    good: () => beep([660, 880, 1175], 0.12),
    bad: () => beep([220, 165], 0.16, 'sawtooth'),
    round: () => beep([523, 784], 0.1),
  };
  const soundIcon = () => ($('#soundBtn').textContent = sound ? '🔊' : '🔇');
  $('#soundBtn').onclick = () => { sound = !sound; localStorage.setItem('cr_sound', sound ? 'on' : 'off'); soundIcon(); };
  soundIcon();

  // ---------- 主題：跟隨系統 → 亮色 → 暗色 ----------
  // 第一次上色由 index.html 的 inline script 負責（避免閃爍），這裡處理按鈕和即時切換
  const svgIcon = body => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  const THEMES = {
    system: { name: '跟隨系統', next: 'light', icon: svgIcon('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>') },
    light: { name: '亮色', next: 'dark', icon: svgIcon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>') },
    dark: { name: '暗色', next: 'system', icon: svgIcon('<path d="M20.5 14.2A8.5 8.5 0 1 1 9.8 3.5a7 7 0 0 0 10.7 10.7z"/>') },
  };
  const systemDark = matchMedia('(prefers-color-scheme: dark)');
  let theme = 'system';
  try { theme = localStorage.getItem('theme'); } catch (_) { /* 沒有 localStorage 就跟隨系統 */ }
  if (!['system', 'light', 'dark'].includes(theme)) theme = 'system';
  function applyTheme() {
    const root = document.documentElement;
    const { name, next, icon } = THEMES[theme];
    root.dataset.theme = theme === 'dark' || (theme === 'system' && systemDark.matches) ? 'dark' : 'light';
    $('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--paper').trim();
    const label = `主題：${name}，點擊切換為${THEMES[next].name}`;
    $('#themeBtn').innerHTML = icon;
    $('#themeBtn').title = label;
    $('#themeBtn').setAttribute('aria-label', label);
  }
  $('#themeBtn').onclick = () => {
    theme = THEMES[theme].next;
    try { localStorage.setItem('theme', theme); } catch (_) { /* 存不了就只在這次有效 */ }
    applyTheme();
  };
  systemDark.addEventListener('change', applyTheme);
  applyTheme();

  // ---------- 規則 ----------
  const openRules = () => $('#rulesModal').classList.remove('hidden');
  $('#rulesBtn').onclick = openRules;
  $$('.rules-open').forEach(b => (b.onclick = openRules));
  $$('.rules-close').forEach(b => (b.onclick = () => $('#rulesModal').classList.add('hidden')));
  $('#rulesModal').onclick = e => { if (e.target.id === 'rulesModal') $('#rulesModal').classList.add('hidden'); };

  // ---------- 板子：畫格子、拖曳標記、顯示解答 ----------
  const Board = (() => {
    const el = $('#board');
    let cells = null; // labels：'' 空白、null 空缺
    let values = null; // 數值（分數題已乘上 scale）
    let info = { scale: 1, target: null, op: 'eq' };
    let marks = [];
    let start = null;
    let enabled = true;

    const area = ([r1, c1, r2, c2]) => `${r1 + 1} / ${c1 + 1} / ${r2 + 2} / ${c2 + 2}`;
    const norm = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    const same = (x, y) => x.every((v, i) => v === y[i]);

    function overlay(cls, rect) {
      const d = document.createElement('div');
      d.className = cls;
      d.style.gridArea = area(rect);
      el.appendChild(d);
      return d;
    }
    // ---- 幫忙算總和 ----
    function sumOf([r1, c1, r2, c2]) {
      let s = 0;
      for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) s += values[r][c] || 0;
      return s;
    }
    const hits = s => info.target !== null && (info.op === 'gte' ? s >= info.target : info.op === 'lte' ? s <= info.target : s === info.target);
    function labelSum(d, rect) {
      const s = sumOf(rect);
      const ok = hits(s);
      d.classList.toggle('hit', ok);
      d.innerHTML = `<span class="sum">${esc(P.fmtValue(s, info.scale))}${ok ? ' ✓' : ''}</span>`;
      return { s, ok };
    }
    function showSel(rect) {
      const box = $('#selInfo');
      if (!rect) { box.textContent = ''; box.className = 'sel-info'; return; }
      const { s, ok } = { s: sumOf(rect), ok: hits(sumOf(rect)) };
      const w = rect[3] - rect[1] + 1, h = rect[2] - rect[0] + 1;
      box.textContent = `選取 ${w}×${h}：總和 ${P.fmtValue(s, info.scale)}${ok ? '　✓ 符合目標' : ''}`;
      box.className = 'sel-info' + (ok ? ' hit' : '');
    }
    function redrawMarks() {
      el.querySelectorAll('.mark').forEach(n => n.remove());
      marks.forEach(m => labelSum(overlay('mark', m), m));
      const hitCount = marks.filter(m => hits(sumOf(m))).length;
      $('#markCount').textContent = `已標記 ${marks.length} 個` + (marks.length ? `（符合 ${hitCount} 個）` : '');
      $('#undoBtn').disabled = !marks.length;
      $('#clearBtn').disabled = !marks.length;
    }
    function draw(labels, vals, meta = {}) {
      cells = labels;
      values = vals || labels.map(row => row.map(v => (v ? +v : 0)));
      info = { scale: meta.scale || 1, target: meta.target ?? null, op: meta.op || 'eq' };
      showSel(null);
      marks = [];
      el.innerHTML = '';
      const R = labels.length, C = labels[0].length, n = Math.max(R, C);
      el.style.setProperty('--n', n);
      el.classList.toggle('big', n >= 6);
      el.style.gridTemplateColumns = `repeat(${C}, var(--cs))`;
      el.style.gridTemplateRows = `repeat(${R}, var(--cs))`;
      labels.forEach((row, r) => row.forEach((v, c) => {
        const d = document.createElement('div');
        const len = v ? v.length : 0;
        d.className = 'cell' + (v === null ? ' void' : v && v.includes('/') ? ' frac' : len >= 3 ? ' len3' : len === 2 ? ' len2' : '');
        d.dataset.r = r;
        d.dataset.c = c;
        d.style.gridArea = `${r + 1} / ${c + 1}`;
        if (v) d.textContent = v;
        el.appendChild(d);
      }));
      redrawMarks();
    }
    const cellAt = (x, y) => {
      const n = document.elementFromPoint(x, y);
      const c = n && n.closest && n.closest('#board .cell');
      return c && !c.classList.contains('void') ? [+c.dataset.r, +c.dataset.c] : null;
    };
    const hasVoid = ([r1, c1, r2, c2]) => {
      for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (cells[r][c] === null) return true;
      return false;
    };
    function showPreview(rect) {
      let p = el.querySelector('.preview');
      if (!rect) { if (p) p.remove(); return; }
      if (!p) p = overlay('preview', rect);
      p.style.gridArea = area(rect);
      if (hasVoid(rect)) { p.innerHTML = '<span class="sum">跨過空缺</span>'; p.classList.remove('hit'); showSel(null); return; }
      labelSum(p, rect);
      showSel(rect);
    }
    el.addEventListener('pointerdown', e => {
      if (!enabled || !cells) return;
      const at = cellAt(e.clientX, e.clientY);
      if (!at) return;
      start = at;
      el.setPointerCapture(e.pointerId);
      showPreview(norm(at, at));
    });
    el.addEventListener('pointermove', e => {
      if (!start) return;
      const at = cellAt(e.clientX, e.clientY);
      if (at) showPreview(norm(start, at));
    });
    const finish = e => {
      if (!start) return;
      const at = cellAt(e.clientX, e.clientY) || start;
      const rect = norm(start, at);
      start = null;
      showPreview(null);
      if (hasVoid(rect)) { toast('長方形不能跨過空缺'); return; }
      const i = marks.findIndex(m => same(m, rect));
      if (i >= 0) marks.splice(i, 1); // 再拖一次同一個 = 取消標記
      else {
        marks.push(rect);
        if (hits(sumOf(rect))) spark(e.clientX, e.clientY); // 找到一個符合的：放火花
      }
      redrawMarks();
    };
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', () => { start = null; showPreview(null); });
    $('#undoBtn').onclick = () => { marks.pop(); redrawMarks(); };
    $('#clearBtn').onclick = () => { marks = []; redrawMarks(); };

    function solutions(list) {
      el.querySelectorAll('.sol').forEach(n => n.remove());
      (list || []).forEach(r => overlay('sol', r));
    }
    return {
      draw, solutions,
      clearMarks() { marks = []; redrawMarks(); },
      setEnabled(v) { enabled = v; },
      shake() { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); },
    };
  })();

  // ---------- 解答列表 ----------
  let playTimer = null;
  function stopPlay() {
    clearInterval(playTimer);
    playTimer = null;
    $('#playAllBtn').textContent = '▶ 逐一播放';
  }
  function showReveal(rects, answer, puzzle) {
    stopPlay();
    Board.clearMarks();
    $('#rectDesc').textContent = rects.length ? '點 #1、#2⋯ 看每個長方形的算式' : '這題一個符合的長方形都沒有！';
    $('#revealCard').classList.remove('hidden');
    $('#revealCount').textContent = `共 ${answer} 個`;
    $('#rectList').innerHTML = rects.map(([r1, c1, r2, c2], i) =>
      `<button class="chip" data-i="${i}" title="寬 ${c2 - c1 + 1} × 高 ${r2 - r1 + 1}">#${i + 1}</button>`).join('');
    const pick = i => {
      Board.solutions([rects[i]]);
      $('#rectDesc').textContent = `#${i + 1}　${P.describeRect(puzzle, rects[i])}`;
      $$('#rectList .chip').forEach(ch => ch.classList.toggle('on', +ch.dataset.i === i));
    };
    $$('#rectList .chip').forEach(ch => (ch.onclick = () => { stopPlay(); pick(+ch.dataset.i); }));
    $('#playAllBtn').onclick = () => {
      if (playTimer) { stopPlay(); Board.solutions([]); return; }
      if (!rects.length) return;
      let i = 0;
      pick(0);
      $('#playAllBtn').textContent = '■ 停止';
      playTimer = setInterval(() => { i = (i + 1) % rects.length; pick(i); }, 900);
    };
  }
  function hideReveal() {
    stopPlay();
    $('#revealCard').classList.add('hidden');
    $('#rectDesc').textContent = '';
    Board.solutions([]);
  }

  // ---------- 數字鍵盤 ----------
  const Pad = (() => {
    let value = '';
    let onSubmit = null;
    let deadline = 0;
    const disp = () => {
      const d = $('#padDisplay');
      d.textContent = value || '個數';
      d.classList.toggle('placeholder', !value);
    };
    function press(k) {
      if (!onSubmit) return;
      if (k === 'del') value = value.slice(0, -1);
      else if (k === 'ok') { if (value !== '') { const v = value; value = ''; disp(); onSubmit(+v); } return; }
      else if (value.length < 3) value = (value + k).replace(/^0+(?=\d)/, '');
      disp();
    }
    $$('#padModal [data-k]').forEach(b => (b.onclick = () => press(b.dataset.k)));
    document.addEventListener('keydown', e => {
      if (!onSubmit) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('del');
      else if (e.key === 'Enter') press('ok');
      else if (e.key === 'Escape' && !deadline) close();
      else return;
      e.preventDefault();
    });
    function open(cb, dl = 0) {
      onSubmit = cb;
      deadline = dl;
      value = '';
      disp();
      $('#padClose').classList.toggle('hidden', !!dl);
      $('#padModal').classList.remove('hidden');
    }
    function close() {
      onSubmit = null;
      deadline = 0;
      $('#padModal').classList.add('hidden');
    }
    $('#padClose').onclick = close;
    return { open, close, isOpen: () => !!onSubmit, deadline: () => deadline };
  })();

  // =================================================================
  // 多人模式
  // =================================================================
  let socket = null;
  let S = null;
  let prev = null;
  let clockOffset = 0;
  let boardKey = '';
  let controlsKey = '';
  let pendingAutoJoin = false;
  const serverNow = () => Date.now() + clockOffset;
  const me = () => S && S.players.find(p => p.id === pid);
  const isHost = () => S && S.hostId === pid;

  let earlyState = null; // joined 之前先到的 state
  function ensureSocket() {
    if (socket) return socket;
    if (typeof io !== 'function') { toast('連不到遊戲伺服器，可以先玩單人模式'); return null; }
    socket = io({ transports: ['websocket'] });
    socket.on('connect', () => {
      $('#connBanner').classList.add('hidden');
      const room = sessionStorage.getItem('cr_room');
      if (room) {
        pendingAutoJoin = true;
        socket.emit('join', { code: room, name: localStorage.getItem('cr_name') || '', playerId: pid });
      }
    });
    socket.on('disconnect', () => { if (mode === 'multi') $('#connBanner').classList.remove('hidden'); });
    socket.on('joined', ({ code }) => {
      pendingAutoJoin = false;
      mode = 'multi';
      sessionStorage.setItem('cr_room', code);
      history.replaceState(null, '', `/?room=${code}`);
      // 保險：如果 state 比 joined 先到，補上那一份，不要讓畫面停在空白
      if (earlyState && earlyState.code === code) applyState(earlyState);
      earlyState = null;
    });
    socket.on('errorMsg', msg => {
      if (pendingAutoJoin) {
        pendingAutoJoin = false;
        sessionStorage.removeItem('cr_room');
        mode = 'home';
        show('home');
        return toast('原本的房間已經不存在了');
      }
      toast(msg);
    });
    socket.on('state', st => {
      if (mode !== 'multi') { earlyState = st; return; }
      applyState(st);
    });
    function applyState(st) {
      prev = S;
      S = st;
      clockOffset = st.serverNow - Date.now();
      playSounds();
      renderMulti();
    }
    return socket;
  }
  if (sessionStorage.getItem('cr_room')) ensureSocket();

  $('#createBtn').onclick = () => {
    if (!myName()) return toast('先輸入你的名字');
    const s = ensureSocket();
    if (s) s.emit('join', { create: true, name: myName(), playerId: pid });
  };
  const doJoin = () => {
    const code = $('#codeInput').value.trim().toUpperCase();
    if (!myName()) return toast('先輸入你的名字');
    if (code.length !== 4) return toast('房間代碼是 4 個字');
    const s = ensureSocket();
    if (s) s.emit('join', { code, name: myName(), playerId: pid });
  };
  $('#joinBtn').onclick = doJoin;
  $('#codeInput').addEventListener('keydown', e => e.key === 'Enter' && doJoin());

  $$('.leaveBtn').forEach(b => (b.onclick = leaveMulti));
  function leaveMulti() {
    if (S && S.phase !== 'lobby' && !confirm('確定要離開這場遊戲嗎？')) return;
    if (socket) socket.emit('leave');
    sessionStorage.removeItem('cr_room');
    S = prev = null;
    boardKey = controlsKey = ''; // 下次進房一定重畫，不沿用上一場的畫面
    mode = 'home';
    Pad.close();
    history.replaceState(null, '', '/');
    show('home');
  }
  $('#copyLinkBtn').onclick = async () => {
    const link = `${location.origin}/?room=${S.code}`;
    try { await navigator.clipboard.writeText(link); toast('已複製邀請連結'); }
    catch (_) { prompt('複製這個連結給朋友：', link); }
  };
  const settingEls = { mode: '#setMode', winScore: '#setWin', roundSeconds: '#setTime' };
  for (const [key, sel] of Object.entries(settingEls)) {
    $(sel).onchange = () => socket.emit('settings', { [key]: $(sel).value });
  }
  $('#startBtn').onclick = () => socket.emit('start');
  $('#skipBtn').onclick = () => {
    if (mode === 'multi' && confirm('跳過這一題並公布答案？')) socket.emit('skip');
  };

  function playSounds() {
    if (!prev || !S || !S.round) return;
    const pr = prev.round, r = S.round;
    if (S.roundNo !== prev.roundNo && S.phase === 'playing') return sfx.round();
    if (r.buzz && (!pr || !pr.buzz)) return sfx.buzz();
    if (prev.phase === 'playing' && S.phase !== 'playing') return r.winnerId ? sfx.good() : sfx.bad();
    if (pr && r.guesses.length > pr.guesses.length) return sfx.bad();
  }

  function playerRow(p, extra = '', pts = '') {
    return `<span class="dot" style="background:${p.color}"></span>
      <span class="name">${esc(p.name)}</span>
      ${p.id === S.hostId ? '<span class="badge">房主</span>' : ''}
      ${p.id === pid ? '<span class="badge">你</span>' : ''}${extra}${pts}`;
  }

  function renderMulti() {
    if (!S) return;
    if (S.phase === 'lobby') {
      Pad.close();
      boardKey = ''; controlsKey = '';
      $('#lobbyCode').textContent = S.code;
      $('#playerCount').textContent = `${S.players.length} / ${S.maxPlayers || 15}`;
      $('#lobbyPlayers').classList.toggle('compact', S.players.length > 8);
      $('#lobbyPlayers').innerHTML = S.players.map(p => `<li class="${p.connected ? '' : 'off'}">${playerRow(p)}</li>`).join('');
      for (const [key, sel] of Object.entries(settingEls)) {
        $(sel).value = String(S.settings[key]);
        $(sel).disabled = !isHost();
      }
      $('#startBtn').classList.toggle('hidden', !isHost());
      $('#waitHost').classList.toggle('hidden', isHost());
      return show('lobby');
    }
    show('game');
    const r = S.round;
    $('.game-layout').classList.remove('solo');
    $('#side').classList.remove('hidden');
    $$('.multi-only').forEach(n => n.classList.remove('hidden'));
    $('#gameLeft').innerHTML = `房間 ${esc(S.code)} · 第 ${S.roundNo} 題`;
    $('#chances').textContent = '';
    $('#skipBtn').classList.toggle('hidden', !(isHost() && S.phase === 'playing'));
    $('#winTag').textContent = `先拿 ${S.settings.winScore} 分獲勝`;

    const key = `${S.code}-${S.roundNo}`;
    if (key !== boardKey) {
      boardKey = key;
      Board.draw(r.labels, r.cells, { scale: r.scale, target: r.target, op: r.op });
      hideReveal();
      setFeedback('');
      $('#targetText').innerHTML = targetHTML(r.label);
      $('#typeTag').textContent = r.typeLabel || '';
    }
    Board.setEnabled(true);

    const out = new Set(r.out);
    $('#scores').classList.toggle('compact', S.players.length > 8); // 人多時排緊一點
    $('#scores').innerHTML = [...S.players].sort((a, b) => b.score - a.score).map(p => {
      const extra = (r.buzz && r.buzz.playerId === p.id ? '<span class="badge buzz">作答中</span>' : '') +
        (S.phase === 'playing' && out.has(p.id) ? '<span class="badge out">答錯</span>' : '');
      // 分數彈跳（參考 Motion Primitives 的 Animated Number）：這次有加分的人
      const before = prev && prev.players && prev.players.find(q => q.id === p.id);
      const bump = before && p.score > before.score ? ' bump' : '';
      return `<li class="${p.connected ? '' : 'off'}">${playerRow(p, extra, `<span class="pts${bump}">${p.score}</span>`)}</li>`;
    }).join('');
    $('#log').innerHTML = S.log.slice().reverse().map(l => `<li class="log-${l.type}">${esc(l.text)}</li>`).join('');

    // 最新一筆公開作答
    const last = r.guesses[r.guesses.length - 1];
    const prevCount = prev && prev.round && prev.roundNo === S.roundNo ? prev.round.guesses.length : 0;
    if (last && r.guesses.length > prevCount) {
      const who = S.players.find(p => p.id === last.playerId);
      setFeedback(`${who ? who.name : '有人'} ${last.value === null ? '沒有作答' : `答 ${last.value}`} ${last.ok ? '✓ 答對' : '✗ 答錯'}`, last.ok ? 'good' : 'bad');
      if (!last.ok) Board.shake();
    }

    if ((S.phase === 'reveal' || S.phase === 'over') && $('#revealCard').classList.contains('hidden')) {
      showReveal(r.rects, r.answer, r);
    }

    // 輪到我作答 → 打開數字鍵盤；不是我 → 關掉
    const myTurn = S.phase === 'playing' && r.buzz && r.buzz.playerId === pid;
    if (myTurn && !Pad.isOpen()) Pad.open(v => socket.emit('answer', v), r.buzz.endsAt);
    if (!myTurn && Pad.isOpen()) Pad.close();

    renderControls();
    tick();
  }

  function renderControls() {
    const r = S.round;
    const out = r.out.includes(pid);
    const buzzer = r.buzz && S.players.find(p => p.id === r.buzz.playerId);
    const winner = r.winnerId && S.players.find(p => p.id === r.winnerId);
    let m;
    if (S.phase === 'playing') m = r.buzz ? (r.buzz.playerId === pid ? 'mine' : 'other') : out ? 'out' : 'buzz';
    else m = S.phase;
    const key = `${m}|${r.buzz ? r.buzz.playerId : ''}|${S.roundNo}|${isHost()}`;
    if (key === controlsKey) return;
    controlsKey = key;
    const c = $('#controls');
    if (m === 'buzz') {
      c.innerHTML = '<button id="buzzBtn" class="buzz">搶答</button><div class="muted small center">想好答案就按，或按空白鍵</div>';
      $('#buzzBtn').onclick = () => socket.emit('buzz');
    } else if (m === 'out') {
      c.innerHTML = '<div class="status bad">這題你答錯了<span class="sub">等其他人作答</span></div>';
    } else if (m === 'mine') {
      c.innerHTML = '<div class="status buzz-active">輪到你作答！<span class="sub">10 秒內輸入答案</span></div>';
    } else if (m === 'other') {
      c.innerHTML = `<div class="status buzz-active">🔔 ${esc(buzzer ? buzzer.name : '有人')} 作答中⋯</div>`;
    } else if (m === 'reveal') {
      c.innerHTML = (winner
        ? `<div class="status good">${esc(winner.name)} 答對了！<span class="sub">答案是 ${r.answer} 個</span></div>`
        : `<div class="status">這題沒人答對<span class="sub">答案是 ${r.answer} 個</span></div>`) +
        (isHost() ? '<button id="nextBtn" class="btn primary big">下一題</button>' : '<div class="muted small center">看看解答，等房主出下一題</div>');
      if (isHost()) $('#nextBtn').onclick = () => socket.emit('next');
    } else if (m === 'over') {
      c.innerHTML = finalHTML(winner, r.answer) +
        (isHost() ? '<button id="againBtn" class="btn primary big">再玩一次</button>' : '<div class="muted small center">等房主決定要不要再玩</div>');
      if (isHost()) $('#againBtn').onclick = () => socket.emit('backToLobby');
      confetti();
    }
  }

  // 多人遊戲結束：前三名頒獎台＋其他人的最終排名
  function finalHTML(winner, answer) {
    const ranked = [...S.players].sort((a, b) => b.score - a.score);
    const top = ranked.slice(0, 3);
    const order = [1, 0, 2].filter(i => top[i]); // 台子排成 2、1、3
    const step = (p, i) => `<div class="podium-step p${i + 1}${p.id === pid ? ' me' : ''}">
        <span class="podium-avatar" style="background:${p.color}">${esc(p.name.slice(0, 1))}</span>
        <b class="podium-name">${esc(p.name)}</b>
        <span class="podium-score">${p.score} 分</span>
        <span class="podium-block">${i + 1}</span>
      </div>`;
    const rest = ranked.slice(3).map((p, i) =>
      `<li class="${p.id === pid ? 'me' : ''}"><span class="rank-no">${i + 4}</span><span class="dot" style="background:${p.color}"></span><span class="name">${esc(p.name)}</span><span class="pts">${p.score}</span></li>`).join('');
    return `<div class="final-card">
      <div class="final-head"><span class="final-label">冠軍</span><b>${esc(winner ? winner.name : ranked[0].name)}</b><span class="final-sub">最後一題答案是 ${answer} 個</span></div>
      <div class="podium">${order.map(i => step(top[i], i)).join('')}</div>
      ${rest ? `<ol class="final-rest">${rest}</ol>` : ''}
    </div>`;
  }

  // =================================================================
  // 單人模式：最快答對 1、3 或 5 題，答錯 +30 秒，同題錯 3 次失敗
  //   排行賽（ranked）：伺服器出題、判斷、計時，成績進排行榜
  //   練習（用種子碼）：題目在瀏覽器產生，不計排行
  // =================================================================
  const ROUND_OPTIONS = [1, 3, 5];
  const cleanN = n => (ROUND_OPTIONS.includes(+n) ? +n : 3);
  const PENALTY = 30000;
  // 首頁的題數選單：記住上次的選擇
  try { $('#soloN').value = String(cleanN(localStorage.getItem('cr_solo_n'))); } catch (_) { /* 沒有 localStorage 也沒關係 */ }
  $('#soloN').onchange = () => { try { localStorage.setItem('cr_solo_n', $('#soloN').value); } catch (_) { /* 同上 */ } };
  const pickedN = () => cleanN($('#soloN').value);
  let solo = null;
  let soloStarting = false;

  // ---------- 登入（auth.js） ----------
  function renderAuth() {
    $('#authRow').classList.toggle('hidden', !Auth.available);
    $('#authRow').classList.toggle('signed-in', !!Auth.user);
    const uname = Auth.user ? Auth.user.name || 'Google 帳號' : '';
    $('#authAvatar').textContent = Auth.user ? uname.slice(0, 1) : 'G';
    $('#authText').textContent = Auth.user ? uname : '用 Google 登入';
    $('#authSub').textContent = Auth.user ? '已登入，單人成績會上排行榜' : '登入後，單人成績才會上排行榜';
    $('#authBtn').textContent = Auth.user ? '登出' : '登入';
    $('#authBtn').classList.toggle('primary', !Auth.user);
    // 第一次登入、還沒取名字的人，先幫忙帶入 Google 名字（可以自己改）
    if (Auth.user && !$('#nameInput').value) $('#nameInput').value = Auth.user.name.slice(0, 12);
    if (Auth.error) { toast(Auth.error); Auth.error = ''; }
  }
  Auth.onChange(renderAuth);
  $('#authBtn').onclick = async () => {
    try { await (Auth.user ? Auth.logout() : Auth.login()); }
    catch (e) { toast(`登入／登出失敗：${e.message}`); }
  };

  async function api(path, body, token) {
    const opt = body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {};
    if (token) opt.headers.Authorization = `Bearer ${token}`;
    const res = await fetch(path, opt);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || `伺服器錯誤（${res.status}）`), { status: res.status });
    return data;
  }

  function soloElapsed() {
    if (!solo) return 0;
    if (solo.finalMs) return solo.finalMs; // 排行賽結束：顯示伺服器算的時間
    const end = solo.endAt || Date.now();
    return end - solo.startAt + solo.penalty;
  }

  async function startSolo(seed, n = pickedN()) {
    if (soloStarting) return;
    n = cleanN(n);
    let s;
    if (typeof seed !== 'string') {
      soloStarting = true; // 等登入狀態時，避免連點開兩局
      await Auth.ready;
      soloStarting = false;
    }
    // 成績會上榜的人要有名字；練習模式和訪客不需要
    if (typeof seed !== 'string' && (Auth.user || !Auth.requireLogin) && !myName()) {
      if (mode === 'solo') quitSolo(); // 在結算畫面按「新題目」時，先回首頁才看得到名字欄位
      toast('先輸入你的名字，排行榜會顯示它');
      $('#nameInput').focus();
      return;
    }
    if (typeof seed !== 'string') {
      soloStarting = true;
      try {
        const d = await api('/api/solo/start', { name: myName(), n }, await Auth.token());
        s = { ranked: true, counted: d.counted, sessionId: d.sessionId, seed: null, n: d.n, puzzle: d.puzzle };
      } catch (e) {
        // 登入有問題時要講清楚，不能讓玩家以為這局會上榜
        if (e.status === 401 || e.status === 503) { toast(e.message); return; }
        toast('連不到伺服器，改玩練習模式（不計排行）');
        seed = P.newSeed();
      } finally {
        soloStarting = false;
      }
    }
    if (!s) {
      const puzzles = P.generateSet(seed, n, 'mixed');
      s = { ranked: false, seed, n, puzzles, puzzle: puzzles[0] };
    }
    mode = 'solo';
    solo = { ...s, idx: 0, wrong: 0, penalty: 0, startAt: Date.now(), endAt: 0, finalMs: 0, state: 'playing', busy: false };
    show('game');
    $('.game-layout').classList.add('solo');
    $('#side').classList.add('hidden');
    $$('.multi-only').forEach(n => n.classList.add('hidden'));
    $('#skipBtn').classList.add('hidden');
    $('#buzzBar').classList.add('hidden');
    soloRound();
  }

  function soloRound() {
    const p = solo.puzzle;
    solo.wrong = 0;
    // 進度點：做完的、現在這題、還沒做的
    const dots = Array.from({ length: solo.n }, (_, i) => `<i class="${i < solo.idx ? 'done' : i === solo.idx ? 'now' : ''}"></i>`).join('');
    $('#gameLeft').innerHTML = `<span class="progress" aria-hidden="true">${dots}</span>第 ${solo.idx + 1} / ${solo.n} 題 <span class="ranked-tag">${!solo.ranked ? '練習' : solo.counted ? '排行賽' : '訪客（不計排行）'}</span>`;
    $('#targetText').innerHTML = targetHTML(p.label);
    $('#typeTag').textContent = p.typeLabel;
    Board.draw(p.labels, p.cells, { scale: p.scale, target: p.target, op: p.op });
    Board.setEnabled(true);
    hideReveal();
    setFeedback('');
    soloChances();
    $('#controls').innerHTML = '<button id="soloAnswerBtn" class="btn primary big">輸入答案</button>';
    $('#soloAnswerBtn').onclick = () => Pad.open(soloSubmit);
    sfx.round();
  }

  function soloChances() {
    const left = 3 - solo.wrong;
    $('#chances').textContent = `機會 ${'●'.repeat(left)}${'○'.repeat(3 - left)}`; // 這題還能答錯幾次，不是題數
  }

  /** 練習模式在瀏覽器判斷，回傳格式和伺服器的 /api/solo/answer 一樣 */
  function judgeLocal(v) {
    const p = solo.puzzles[solo.idx];
    if (v === p.answer) {
      const idx = solo.idx + 1;
      return idx >= solo.n ? { ok: true, done: true, answer: p.answer, penalty: solo.penalty }
        : { ok: true, answer: p.answer, idx, penalty: solo.penalty, puzzle: solo.puzzles[idx] };
    }
    const wrong = solo.wrong + 1, penalty = solo.penalty + PENALTY;
    return wrong >= 3 ? { ok: false, failed: true, wrong, penalty, answer: p.answer, rects: p.rects } : { ok: false, wrong, penalty };
  }

  async function soloSubmit(v) {
    Pad.close();
    if (!solo || solo.busy || solo.state !== 'playing') return;
    const s = solo;
    let res;
    if (s.ranked) {
      s.busy = true;
      try {
        res = await api('/api/solo/answer', { sessionId: s.sessionId, idx: s.idx, value: v });
      } catch (e) {
        toast(e.message);
        return;
      } finally {
        s.busy = false;
      }
      if (solo !== s) return; // 等伺服器回應時已經離開了
    } else {
      res = judgeLocal(v);
    }
    s.penalty = res.penalty;
    if (res.ok) {
      sfx.good();
      setFeedback(`答對！${res.answer} 個`, 'good');
      if (res.done) return soloEnd(true, res);
      s.idx = res.idx;
      s.puzzle = res.puzzle;
      $('#controls').innerHTML = '';
      setTimeout(() => solo === s && s.state === 'playing' && soloRound(), 700);
    } else {
      sfx.bad();
      Board.shake();
      s.wrong = res.wrong;
      soloChances();
      if (res.failed) return soloEnd(false, res);
      setFeedback(`答 ${v}，答錯 · 加 30 秒`, 'bad');
    }
  }

  function soloEnd(ok, res) {
    solo.endAt = Date.now();
    solo.state = ok ? 'done' : 'fail';
    if (res.seed) solo.seed = res.seed; // 排行賽的種子碼結束後才公開
    if (res.timeMs) solo.finalMs = res.timeMs;
    const time = soloElapsed();
    const share = `${location.origin}/?seed=${solo.seed}&n=${solo.n}`;
    let html;
    if (ok) {
      // 最佳紀錄依題數分開存（舊版的 cr_solo_best 是 5 題的紀錄）
      const bestKey = `cr_solo_best_${solo.n}`;
      const best = +(localStorage.getItem(bestKey) || (solo.n === 5 && localStorage.getItem('cr_solo_best'))) || 0;
      const isBest = !best || time < best;
      if (isBest) localStorage.setItem(bestKey, String(time));
      const rankLine = !solo.ranked ? '練習模式，不計排行'
        : res.guest ? (Auth.available ? '訪客成績不計排行，回首頁用 Google 登入後就能上榜' : '這個網站還沒有開放登入，成績不計排行')
        : res.rank ? '' : esc(res.rankError || '');
      const wrongs = Math.round(solo.penalty / PENALTY);
      const rankStat = solo.ranked && !res.guest && res.rank
        ? `<div class="stat${res.rank <= 3 ? ' gold' : ''}"><b>第 ${res.rank} 名</b><span>${solo.n} 題排行榜</span></div>`
        : `<div class="stat"><b>${solo.ranked ? '不計排行' : '練習'}</b><span>${solo.ranked ? '訪客成績' : '用種子碼重玩'}</span></div>`;
      html = `<div class="result-card">
        <div class="result-head"><span>完成 ${solo.n} 題</span>${isBest ? '<em class="result-badge">新紀錄</em>' : ''}</div>
        <div class="result-time">${fmtUp(time)}</div>
        <div class="result-stats">
          ${rankStat}
          <div class="stat"><b>${wrongs} 次</b><span>答錯${wrongs ? `（+${wrongs * 30} 秒）` : ''}</span></div>
          <div class="stat"><b>${fmtUp(isBest ? time : best)}</b><span>${isBest ? '新的最佳紀錄' : '你的最佳紀錄'}</span></div>
        </div>
        ${rankLine ? `<p class="result-note">${rankLine}</p>` : ''}
        <div class="result-share"><span>種子碼 <b>${esc(solo.seed)}</b></span><button id="shareSolo" class="btn small">複製挑戰連結</button></div>
      </div>`;
      $$('#gameLeft .progress i').forEach(d => (d.className = 'done'));
      if (isBest || (res.rank && res.rank <= 3)) confetti();
    } else {
      Board.setEnabled(false);
      $('#side').classList.remove('hidden');
      $('.game-layout').classList.remove('solo');
      showReveal(res.rects, res.answer, solo.puzzle);
      html = `<div class="result-card fail">
        <div class="result-head"><span>挑戰失敗</span></div>
        <p class="result-fail-text">同一題答錯 3 次。這題答案是 <b>${res.answer} 個</b>，旁邊可以看解答。</p>
        <div class="result-share"><span>種子碼 <b>${esc(solo.seed)}</b></span><button id="shareSolo" class="btn small">複製挑戰連結</button></div>
      </div>`;
      setFeedback('');
    }
    html += '<div class="solo-actions"><button id="againSolo" class="btn primary big solo-main">新題目</button><button id="sameSolo" class="btn">同一組再玩</button><button id="lbSolo" class="btn">排行榜</button><button id="homeSolo" class="btn ghost">回首頁</button></div>';
    $('#controls').innerHTML = html;
    const seed = solo.seed, n = solo.n;
    $('#againSolo').onclick = () => startSolo(undefined, n);
    $('#sameSolo').onclick = () => startSolo(seed, n);
    $('#lbSolo').onclick = () => openLeaderboard(n);
    $('#homeSolo').onclick = quitSolo;
    $('#shareSolo').onclick = () => copyText(share, '已複製挑戰連結，傳給朋友就能玩同一組題目');
    if (ok) countUp($('#controls .result-time'), time);
    tick();
  }

  function quitSolo() {
    solo = null;
    mode = 'home';
    Pad.close();
    show('home');
  }

  $('#soloBtn').onclick = () => startSolo();
  // 網址帶 ?seed=XXXXXX&n=3 就直接挑戰那一組題目（練習，不計排行；沒有 n 的舊連結是 5 題）
  const urlQ = new URLSearchParams(location.search);
  const urlSeed = urlQ.get('seed');
  if (urlSeed && !sessionStorage.getItem('cr_room')) setTimeout(() => startSolo(urlSeed.toUpperCase().slice(0, 16), urlQ.get('n') || 5), 0);
  $('#quitBtn').onclick = () => {
    if (mode === 'solo') {
      if (solo && solo.state === 'playing' && !confirm('確定要放棄這次挑戰嗎？')) return;
      quitSolo();
    } else leaveMulti();
  };

  // ---------- 排行榜 ----------
  let lbN = 3;
  async function openLeaderboard(n = pickedN()) {
    const want = (lbN = cleanN(n));
    $('#lbModal').classList.remove('hidden');
    $$('.lb-tabs [data-n]').forEach(b => b.classList.toggle('on', +b.dataset.n === want));
    const body = $('#lbBody');
    body.textContent = '載入中⋯';
    // 這台裝置的最佳紀錄（單人結束時存在 localStorage）
    const myBest = +(localStorage.getItem(`cr_solo_best_${want}`) || (want === 5 && localStorage.getItem('cr_solo_best'))) || 0;
    $('#lbMine').classList.toggle('hidden', !myBest);
    $('#lbMine').innerHTML = myBest ? `<span>你的最佳紀錄</span><b>${fmtUp(myBest)}</b>` : '';
    try {
      const { entries } = await api(`/api/leaderboard?n=${want}`);
      if (want !== lbN) return; // 等待時已經切到另一個榜
      if (!entries.length) { body.innerHTML = '<p class="lb-empty">還沒有人上榜，成為第一個吧！</p>'; return; }
      const mine = solo && solo.n === want && solo.finalMs;
      const isMe = e => e.timeMs === mine;
      const top = entries.slice(0, 3);
      const order = [1, 0, 2].filter(i => top[i]); // 台子排成 2、1、3
      const podium = `<div class="podium lb-podium">${order.map(i => {
        const e = top[i];
        return `<div class="podium-step p${i + 1}${isMe(e) ? ' me' : ''}">
          <span class="podium-avatar">${esc(e.name.slice(0, 1))}</span>
          <b class="podium-name">${esc(e.name)}</b>
          <span class="podium-score">${fmtUp(e.timeMs)}</span>
          <span class="podium-date">${fmtDate(e.createdAt)}</span>
          <span class="podium-block">${i + 1}</span>
        </div>`;
      }).join('')}</div>`;
      const rest = entries.slice(3);
      body.innerHTML = podium + (rest.length ? `<table class="lb-table"><thead><tr><th>#</th><th>名字</th><th class="num">時間</th><th class="num">答錯</th><th class="num">日期</th></tr></thead><tbody>${
        rest.map((e, i) => `<tr class="${isMe(e) ? 'me' : ''}"><td>${i + 4}</td><td>${esc(e.name)}</td><td class="num">${fmtUp(e.timeMs)}</td><td class="num">${e.wrong}</td><td class="num date">${fmtDate(e.createdAt)}</td></tr>`).join('')
      }</tbody></table>` : '');
    } catch (e) {
      body.textContent = `讀不到排行榜：${e.message}`;
    }
  }
  $('#lbBtn').onclick = () => openLeaderboard();
  $$('.lb-tabs [data-n]').forEach(b => (b.onclick = () => openLeaderboard(+b.dataset.n)));
  $$('.lb-close').forEach(b => (b.onclick = () => $('#lbModal').classList.add('hidden')));
  $('#lbModal').onclick = e => { if (e.target.id === 'lbModal') $('#lbModal').classList.add('hidden'); };

  // ---------- 計時（每 0.1 秒） ----------
  function tick() {
    const clock = $('#clock');
    if (mode === 'solo' && solo) {
      clock.textContent = fmtUp(soloElapsed());
      clock.classList.remove('warn');
      return;
    }
    if (mode !== 'multi' || !S || !S.round || S.phase === 'lobby') return;
    const r = S.round, t = serverNow();
    const left = S.phase === 'playing' ? r.endsAt - t : 0;
    clock.textContent = S.phase === 'playing' ? fmtDown(left) : '本題結束';
    clock.classList.toggle('warn', S.phase === 'playing' && left < 15000);
    const bar = $('#buzzBar');
    if (S.phase === 'playing' && r.buzz) {
      bar.classList.remove('hidden');
      const remain = Math.max(0, r.buzz.endsAt - t);
      bar.firstElementChild.style.width = `${(remain / 10000) * 100}%`;
      if (Pad.isOpen()) $('#padTimer').textContent = `剩 ${Math.ceil(remain / 1000)} 秒`;
    } else {
      bar.classList.add('hidden');
    }
    if (!Pad.isOpen() || mode === 'solo') $('#padTimer').textContent = '';
    // 時間已經到了但伺服器還沒公布 → 送 tick 提醒伺服器（伺服器是無狀態的，可能沒有機器在計時）
    const overdue = S.phase === 'playing' && (left < -500 || (r.buzz && r.buzz.endsAt - t < -500));
    if (overdue && socket && Date.now() - lastTickSent > 1500) {
      lastTickSent = Date.now();
      socket.emit('tick');
    }
  }
  let lastTickSent = 0;
  setInterval(tick, 100);

  document.addEventListener('keydown', e => {
    if (e.code !== 'Space' || mode !== 'multi' || !S || S.phase !== 'playing' || Pad.isOpen()) return;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
    e.preventDefault();
    const btn = $('#buzzBtn');
    if (btn) socket.emit('buzz');
  });

  $$('.home-card').forEach(spotlight);
  show('home');
})();
