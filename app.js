/* ============================================================
   LinkAura · 漫展心跳连接
   云端版 · Supabase RPC · 账号体系 + 管理员后台
   ============================================================ */
(function () {
  'use strict';

  const CFG = window.LINKAURA_CONFIG || {};
  const SB_URL = (CFG.SUPABASE_URL || '').replace(/\/$/, '');
  const SB_KEY = CFG.SUPABASE_ANON_KEY || '';
  const API = SB_URL + '/rest/v1';
  const RPC = API + '/rpc';

  // ---------- 常量 ----------
  const AVATARS = ['🦊','🐱','🐰','🐼','🌸','⭐','🎮','👾','🦄','🐯','🍀','🌙'];
  const ANSWERS = [
    '去吧，机会就在前方！','再等等，惊喜正在路上','当然可以，大胆一点',
    '今天适合躺平，明天再说','问问你的钱包吧','命运已经安排好了',
    '绝对不行，相信直觉','试试看，不会后悔的','时机尚未成熟',
    '这是个好主意！','别想了，冲！','答案在你心里',
    '会有意外的收获','现在不是时候','跟随你的心',
    '去集邮吧，缘分在等你','先吃顿好的再说','你会遇到贵人'
  ];

  // ---------- 本地存储（仅非敏感偏好） ----------
  const LS = {
    get(k, f) { try { const v = localStorage.getItem('la_' + k); return v ? JSON.parse(v) : f; } catch { return f; } },
    set(k, v) { try { localStorage.setItem('la_' + k, JSON.stringify(v)); } catch {} },
    del(k) { try { localStorage.removeItem('la_' + k); } catch {} }
  };

  const state = {
    page: 'intro',
    cardId: '0024',        // 当前正在浏览的卡片
    selectedAvatar: '🦊',
    selectedQuestion: '',
    currentBottle: null,
    cloudOk: false,
    encounters: LS.get('encounters', []),  // 本机遇见记录（隐私）
    session: LS.get('session', null),      // { token, nickname, isAdmin }
    authMode: 'login',
    adminTab: 'cards',
    adminCards: [],
    adminAccounts: [],
    editingCardId: null,
    adminEditAvatar: '🦊'
  };

  function isLoggedIn() { return !!(state.session && state.session.token); }
  function isAdmin() { return isLoggedIn() && state.session.isAdmin === true; }

  // ---------- 网络 ----------
  function headers(extra) {
    return Object.assign({
      'apikey': SB_KEY,
      'Authorization': 'Bearer ' + SB_KEY,
      'Content-Type': 'application/json'
    }, extra || {});
  }

  // 带超时的网络请求：移动端网络差时避免无限等待，并给出可读的错误原因
  async function sbFetch(url, options) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch(url, Object.assign({}, options, { signal: ctrl.signal }));
      if (!res.ok) throw new Error('服务返回 ' + res.status);
      return res;
    } catch (e) {
      if (e && e.name === 'AbortError') throw new Error('连接超时，无法到达服务器');
      if (e && e.message && e.message.indexOf('服务返回') === 0) throw e;
      throw new Error('网络不可达（' + ((e && e.name) || 'UnknownError') + '）');
    } finally {
      clearTimeout(timer);
    }
  }

  // GET 用 URL 参数传 apikey、零自定义头 → 属于 CORS「简单请求」，
  // 不触发 OPTIONS 预检，手机浏览器（尤其微信/内置浏览器）兼容性最好。
  async function sbGet(table, query) {
    const sep = query.indexOf('apikey=') >= 0 ? '' : 'apikey=' + encodeURIComponent(SB_KEY) + '&';
    const url = API + '/' + table + '?' + sep + query;
    const res = await sbFetch(url);
    return await res.json();
  }

  async function sbPostTable(table, body) {
    const res = await sbFetch(API + '/' + table, {
      method: 'POST', headers: headers({ 'Prefer': 'return=representation' }), body: JSON.stringify(body)
    });
    return await res.json();
  }

  async function rpc(fn, args) {
    const res = await sbFetch(RPC + '/' + fn, {
      method: 'POST', headers: headers(), body: JSON.stringify(args || {})
    });
    return await res.json();
  }

  // ---------- 密码哈希（PBKDF2，浏览器端） ----------
  async function hashPassword(password, nickname) {
    const enc = new TextEncoder();
    const salt = enc.encode('linkaura::' + nickname.toLowerCase());
    const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, key, 256
    );
    return Array.from(new Uint8Array(bits)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  // ---------- DOM 工具 ----------
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  function toast(msg, icon) {
    const el = $('toast');
    el.querySelector('.toast-text').textContent = msg;
    el.querySelector('.toast-icon').textContent = icon || '✓';
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function timeAgo(iso) {
    if (!iso) return '';
    const d = new Date(iso), diff = Math.floor((new Date() - d) / 1000);
    if (diff < 60) return '刚刚';
    if (diff < 3600) return Math.floor(diff/60) + '分钟前';
    if (diff < 86400) return Math.floor(diff/3600) + '小时前';
    if (diff < 604800) return Math.floor(diff/86400) + '天前';
    return (d.getMonth()+1) + '/' + d.getDate();
  }

  function parseList(str) { return String(str || '').split(/[,，]/).map(s => s.trim()).filter(Boolean); }
  function parseKV(text, sep) {
    return String(text || '').split('\n').map(l => l.trim()).filter(Boolean).map(line => {
      const m = line.match(/^(\S+)\s+(.*)$/);
      return m ? { k: m[1], v: m[2] } : { k: '•', v: line };
    });
  }

  // ---------- 会话管理 ----------
  function saveSession(obj) {
    state.session = obj;
    if (obj) LS.set('session', obj); else LS.del('session');
    updateAuthUI();
  }

  async function restoreSession() {
    if (!isLoggedIn()) return;
    try {
      const r = await rpc('la_verify', { p_token: state.session.token });
      if (r.ok) {
        saveSession({ token: state.session.token, nickname: r.nickname, isAdmin: r.is_admin });
      } else {
        saveSession(null);
      }
    } catch (e) { /* 离线时保留本地会话 */ }
  }

  function updateAuthUI() {
    const logged = isLoggedIn();
    if ($('authBtnText')) $('authBtnText').textContent = logged ? '账号中心 · ' + state.session.nickname : '登录 / 注册 · 管理我的主页';
    if ($('accountBarText')) $('accountBarText').textContent = logged ? '已登录：' + state.session.nickname : '登录后可编辑自己的资料';
    if ($('accountBarBtn')) $('accountBarBtn').textContent = logged ? '账号中心' : '登录';
    if ($('accountMenuGuest')) $('accountMenuGuest').style.display = logged ? 'none' : '';
    if ($('accountMenuUser')) $('accountMenuUser').style.display = logged ? '' : 'none';
    if ($('menuAdmin')) $('menuAdmin').style.display = isAdmin() ? '' : 'none';
    if ($('accountAvatar')) $('accountAvatar').textContent = logged ? '🌟' : '👤';
    if ($('accountName')) $('accountName').textContent = logged ? state.session.nickname : '未登录';
    if ($('accountRole')) $('accountRole').textContent = logged ? (isAdmin() ? '管理员 · 可管理全部卡片' : '普通用户 · 管理我的主页') : '登录后管理你的主页';
    if ($('btnEditProfile')) {
      $('btnEditProfile').innerHTML = '<svg><use href="#i-pen"/></svg> ' + (logged ? '编辑我的资料' : '登录后可编辑资料');
    }
  }

  // ---------- 页面路由 ----------
  function showPage(page) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    const target = $('page-' + page);
    if (target) target.classList.add('active');
    state.page = page;

    const titles = {
      intro:'LinkAura', profile:'个人主页', bottle:'漂流瓶', answers:'答案之书',
      meet:'遇见记录', edit:'编辑资料', account:'账号中心', admin:'管理员后台', 'admin-edit':'编辑卡片'
    };
    $('topbarTitle').textContent = titles[page] || 'LinkAura';

    document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.page === page));

    const isSub = ['edit','account','admin','admin-edit'].includes(page);
    $('topbarBack').classList.toggle('hidden', page === 'intro');
    document.body.classList.toggle('hide-nav', page === 'intro' || isSub);

    const act = $('topbarAction');
    act.innerHTML = '';
    if (page === 'profile') {
      act.innerHTML = '<svg><use href="#i-refresh"/></svg>';
      act.onclick = () => { loadProfile(state.cardId); toast('已刷新', '↻'); };
    } else if (page === 'account') {
      act.innerHTML = '<svg><use href="#i-account"/></svg>';
      act.onclick = () => openAuthModal();
    }

    if (page === 'profile') loadProfile(state.cardId);
    if (page === 'bottle') loadBottles();
    if (page === 'meet') renderEncounters();
    if (page === 'account') updateAuthUI();
    if (page === 'admin') { if (!isAdmin()) { showPage('intro'); toast('请先以管理员登录', '!'); } else loadAdmin(); }

    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  // ---------- 个人主页 ----------
  function renderProfile(p) {
    $('profileAvatar').textContent = p.avatar || '🦊';
    $('profileName').textContent = p.name || 'Anonymous';
    $('profileId').textContent = 'LINKAURA USER';   // NFC 码对用户隐藏
    $('profileBio').textContent = p.bio || '';
    $('profileBadge').textContent = p.badge || 'NFC USER';

    $('profileTags').innerHTML = (p.tags || []).map(t => '<span class="tag"># ' + esc(t) + '</span>').join('');
    $('waifuList').innerHTML = (p.waifu || []).length
      ? p.waifu.map(w => '<span class="waifu-chip">' + esc(w) + '</span>').join('')
      : '<div class="empty-inline">还没有填写本命</div>';
    $('scheduleList').innerHTML = (p.schedule || []).length
      ? p.schedule.map(s => '<div class="timeline-item"><span class="timeline-dot"></span><span class="timeline-time">' + esc(s.time) + '</span><span class="timeline-text">' + esc(s.text) + '</span></div>').join('')
      : '<div class="empty-inline">今天还没有安排</div>';
    $('socialList').innerHTML = (p.socials || []).length
      ? p.socials.map(s => '<div class="social-item"><span class="social-icon">' + esc((s.platform || s.icon || '?').slice(0,1)) + '</span><span class="social-platform">' + esc(s.platform) + '</span><span class="social-account">' + esc(s.account) + '</span></div>').join('')
      : '<div class="empty-inline">还没有社交账号</div>';
  }

  async function loadProfile(cardId) {
    const nodes = ['profileName','profileBio','waifuList','scheduleList','socialList'];
    nodes.forEach(id => $(id).classList.add('skeleton'));
    try {
      const rows = await sbGet('profiles', 'card_id=eq.' + encodeURIComponent(cardId) + '&select=*&limit=1');
      let p = rows[0];
      if (!p) {
        p = { card_id: cardId, name: '神秘旅人', avatar: '👾',
              bio: '这张卡片还没有主人\n也许你是第一个碰到它的人？',
              waifu: [], tags: [], socials: [], schedule: [], badge: 'UNCLAIMED' };
      }
      renderProfile(p);
      state.currentProfile = p;
      loadMessages(cardId);
      setCloudStatus(true);
    } catch (e) {
      nodes.forEach(id => $(id).classList.remove('skeleton'));
      const reason = (e && e.message) ? e.message : '未知错误';
      $('profileName').textContent = '连接失败';
      $('profileBio').textContent = '[诊断v2] ' + reason + '\n（可切换网络或稍后重试）';
      setCloudStatus(false);
    }
  }

  async function loadMessages(cardId) {
    try {
      const msgs = await sbGet('messages', 'to_card=eq.' + encodeURIComponent(cardId) + '&select=*&order=created_at.desc&limit=40');
      $('msgCount').textContent = msgs.length;
      $('messageWall').innerHTML = msgs.length
        ? msgs.slice(0, 8).map(m => '<div class="msg-item"><div class="msg-head"><b>' + esc(m.author || '匿名访客') + '</b><span>' + timeAgo(m.created_at) + '</span></div>' + esc(m.content) + '</div>').join('')
        : '<div class="empty-inline">还没有人留言，来做第一个吧 ✨</div>';
    } catch (e) {
      $('messageWall').innerHTML = '<div class="empty-inline">留言加载失败</div>';
    }
  }

  // ---------- 漂流瓶 ----------
  async function loadBottles() {
    try {
      const bottles = await sbGet('bottles', 'select=*&order=created_at.desc&limit=60');
      $('bottleCount').textContent = bottles.length;
      $('bottleList').innerHTML = bottles.length
        ? bottles.slice(0, 12).map(b => '<div class="bottle-log-item">' + esc(b.text) + '<div class="bottle-log-meta"><span>—— ' + esc(b.author || '匿名旅人') + '</span><span>' + timeAgo(b.created_at) + '</span></div></div>').join('')
        : '<div class="empty-inline">海里还没有瓶子</div>';
      setCloudStatus(true);
    } catch (e) {
      $('bottleList').innerHTML = '<div class="empty-inline">加载失败，请检查网络</div>';
      setCloudStatus(false);
    }
  }

  function showBottle(b) {
    state.currentBottle = b;
    $('bottlePreview').innerHTML = esc(b.text);
    $('bottleMeta').textContent = '—— ' + (b.author || '匿名旅人') + ' · ' + timeAgo(b.created_at);
  }

  async function catchBottle() {
    try {
      const bottles = await sbGet('bottles', 'select=*&order=created_at.desc&limit=60');
      if (!bottles.length) { toast('海里还没有瓶子…', '~'); return; }
      let pick = bottles[Math.floor(Math.random() * bottles.length)];
      if (state.currentBottle && bottles.length > 1 && pick.id === state.currentBottle.id) {
        pick = bottles[(bottles.indexOf(pick) + 1) % bottles.length];
      }
      showBottle(pick);
      toast('捞到一个瓶子！', '🌊');
    } catch (e) { toast('捞取失败，检查网络', '!'); }
  }

  // ---------- 遇见记录（本机） ----------
  async function sendHello() {
    const msg = $('helloMessage').value.trim();
    if (!msg) { toast('写句招呼再发送吧~', '✎'); return; }
    const p = state.currentProfile || {};
    const matched = [];
    try {
      if (isLoggedIn()) {
        const mine = await rpc('la_my_profile', { p_token: state.session.token });
        if (mine.ok) {
          const myWaifu = (mine.profile && mine.profile.waifu) || [];
          matched.push(...(p.waifu || []).filter(w => myWaifu.includes(w)));
        }
      }
    } catch (e) {}
    state.encounters.unshift({
      name: p.name || 'Anonymous', avatar: p.avatar || '👤',
      toCard: state.cardId, message: msg, matched, at: new Date().toISOString()
    });
    LS.set('encounters', state.encounters);
    closeModals();
    $('helloMessage').value = '';
    renderEncounters();
    toast('招呼已记录，缘分+1 💫');
  }

  function renderEncounters() {
    const list = state.encounters;
    $('statTotal').textContent = list.length;
    $('statMatches').textContent = list.filter(e => e.matched && e.matched.length).length;
    $('statMessages').textContent = list.filter(e => e.message).length;
    $('meetList').innerHTML = list.length
      ? list.map(e => '<div class="meet-card"><div class="meet-avatar">' + esc(e.avatar) + '</div><div class="meet-info"><div class="meet-top"><span class="meet-name">' + esc(e.name) + '</span><span class="meet-time">' + timeAgo(e.at) + '</span></div>' + (e.matched && e.matched.length ? '<div class="meet-match">🎯 同好：' + esc(e.matched.join('、')) + '</div>' : '') + (e.message ? '<div class="meet-msg">' + esc(e.message) + '</div>' : '') + '</div></div>').join('')
      : '<div class="empty-state"><div class="empty-icon">👀</div><p>还没有遇见记录</p><span>去碰一碰别人的卡片吧！</span></div>';
  }

  // ---------- 登录 / 注册 ----------
  function openAuthModal() {
    $('authError').textContent = '';
    setAuthMode(state.authMode);
    openModal('modalAuth');
  }

  function setAuthMode(mode) {
    state.authMode = mode;
    document.querySelectorAll('.auth-tab').forEach(t => t.classList.toggle('active', t.dataset.mode === mode));
    $('authModalTitle').textContent = mode === 'login' ? '登录 LinkAura' : '创建账号';
    $('btnAuthSubmit').textContent = mode === 'login' ? '登录' : '注册';
    $('authFootnote').textContent = mode === 'login' ? '还没有账号？点上方「注册」创建' : '已有账号？点上方「登录」';
    $('authPassword').setAttribute('autocomplete', mode === 'login' ? 'current-password' : 'new-password');
    $('authError').textContent = '';
  }

  async function submitAuth() {
    const nickname = $('authNickname').value.trim();
    const password = $('authPassword').value;
    const err = $('authError');
    err.textContent = '';
    if (nickname.length < 2) { err.textContent = '昵称至少 2 个字符'; return; }
    if (password.length < 6) { err.textContent = '密码至少 6 位'; return; }

    const btn = $('btnAuthSubmit');
    btn.disabled = true;
    btn.textContent = state.authMode === 'login' ? '登录中…' : '注册中…';
    try {
      const hash = await hashPassword(password, nickname);
      const r = state.authMode === 'login'
        ? await rpc('la_login', { p_nickname: nickname, p_hash: hash })
        : await rpc('la_register', { p_nickname: nickname, p_hash: hash });
      if (!r.ok) { err.textContent = r.error || '操作失败'; return; }
      saveSession({ token: r.token, nickname: r.nickname, isAdmin: r.is_admin });
      closeModals();
      $('authPassword').value = '';
      if (state.authMode === 'register') {
        toast(r.is_admin ? '账号已创建，你已成为管理员 👑' : '账号已创建，欢迎！', '✓');
      } else {
        toast('登录成功，欢迎回来', '✓');
      }
      showPage('account');
    } catch (e) {
      err.textContent = '网络错误，请重试';
    } finally {
      btn.disabled = false;
      btn.textContent = state.authMode === 'login' ? '登录' : '注册';
    }
  }

  async function doLogout() {
    if (isLoggedIn()) { try { await rpc('la_logout', { p_token: state.session.token }); } catch (e) {} }
    saveSession(null);
    toast('已退出登录', '✓');
    updateAuthUI();
  }

  // ---------- 编辑自己的资料 ----------
  function openEdit() {
    if (!isLoggedIn()) { openAuthModal(); return; }
    showPage('edit');
    rpc('la_my_profile', { p_token: state.session.token }).then(r => {
      if (!r.ok) { toast('登录已过期，请重新登录', '!'); saveSession(null); showPage('account'); return; }
      fillEditForm('edit', r.profile);
    }).catch(() => toast('加载资料失败', '!'));
  }

  function fillEditForm(prefix, p) {
    const map = {
      Name: p.name || '', Bio: p.bio || '',
      Waifu: (p.waifu || []).join(', '), Tags: (p.tags || []).join(', '),
      Social: (p.socials || []).map(s => (s.platform || '') + ' ' + (s.account || '')).join('\n'),
      Schedule: (p.schedule || []).map(s => (s.time || '') + ' ' + (s.text || '')).join('\n')
    };
    Object.keys(map).forEach(k => { const el = $(prefix + k); if (el) el.value = map[k]; });
    if (prefix === 'edit') {
      state.selectedAvatar = p.avatar || '🌟';
      renderAvatarPicker('avatarPicker', 'selectedAvatar');
    } else {
      state.adminEditAvatar = p.avatar || '🌟';
      renderAvatarPicker('adminAvatarPicker', 'adminEditAvatar');
    }
  }

  function renderAvatarPicker(containerId, stateKey) {
    const box = $(containerId);
    if (!box) return;
    box.innerHTML = AVATARS.map(a => '<span class="avatar-option' + (a === state[stateKey] ? ' active' : '') + '" data-avatar="' + a + '">' + a + '</span>').join('');
    box.querySelectorAll('.avatar-option').forEach(el => {
      el.onclick = () => {
        state[stateKey] = el.dataset.avatar;
        box.querySelectorAll('.avatar-option').forEach(x => x.classList.toggle('active', x === el));
      };
    });
  }

  function collectEditForm(prefix, avatar) {
    return {
      p_name: $(prefix + 'Name').value.trim() || 'Anonymous',
      p_bio: $(prefix + 'Bio').value.trim(),
      p_avatar: avatar,
      p_waifu: parseList($(prefix + 'Waifu').value),
      p_tags: parseList($(prefix + 'Tags').value),
      p_socials: parseKV($(prefix + 'Social').value).map(x => ({ platform: x.k, account: x.v, icon: x.k[0] })),
      p_schedule: parseKV($(prefix + 'Schedule').value).map(x => ({ time: x.k, text: x.v }))
    };
  }

  async function saveMyProfile() {
    if (!isLoggedIn()) { toast('请先登录', '!'); return; }
    const btn = $('btnSaveProfile');
    btn.disabled = true; btn.textContent = '保存中…';
    try {
      const d = collectEditForm('edit', state.selectedAvatar);
      const r = await rpc('la_my_update', Object.assign({ p_token: state.session.token }, d));
      if (!r.ok) { toast(r.error || '保存失败', '!'); return; }
      toast('资料已保存到云端！', '✓');
      state.session.nickname = r.nickname;
      saveSession(state.session);
      showPage('account');
    } catch (e) { toast('保存失败，检查网络', '!'); }
    finally { btn.disabled = false; btn.innerHTML = '<svg><use href="#i-check"/></svg> 保存到云端'; }
  }

  // ---------- 管理员后台 ----------
  async function loadAdmin() {
    try {
      const token = state.session.token;
      const [cardsR, accountsR, bottles] = await Promise.all([
        rpc('la_admin_cards', { p_token: token }),
        rpc('la_admin_accounts', { p_token: token }),
        sbGet('bottles', 'select=id&limit=1000')
      ]);
      if (!cardsR.ok || !accountsR.ok) { toast('加载失败', '!'); return; }
      state.adminCards = cardsR.cards || [];
      state.adminAccounts = accountsR.accounts || [];
      $('adminCardCount').textContent = state.adminCards.length;
      $('adminUserCount').textContent = state.adminAccounts.length;
      $('adminBottleCount').textContent = bottles.length;
      renderAdminCards();
      renderAdminAccounts();
      $('guideUrl').textContent = location.origin + location.pathname + '?id=卡片码';
      setCloudStatus(true);
    } catch (e) { toast('加载后台数据失败', '!'); setCloudStatus(false); }
  }

  function renderAdminCards() {
    $('adminCardList').innerHTML = state.adminCards.length
      ? state.adminCards.map(c => {
          const url = location.origin + location.pathname + '?id=' + c.card_id;
          return '<div class="admin-card-item">'
            + '<div class="ac-top"><div class="ac-avatar">' + esc(c.avatar || '🦊') + '</div>'
            + '<div class="ac-info"><div class="ac-name">' + esc(c.name) + (c.nickname ? '<span class="admin-badge-inline">@' + esc(c.nickname) + '</span>' : '') + '</div>'
            + '<div class="ac-nick">' + esc(c.badge || 'NFC USER') + ' · ' + timeAgo(c.created_at) + '</div></div></div>'
            + '<div class="ac-code"><span class="ac-code-label">NFC</span><code class="ac-code-value">' + esc(c.card_id) + '</code><button class="mini-copy" data-copy="' + esc(url) + '" title="复制写卡链接"><svg><use href="#i-copy"/></svg></button></div>'
            + '<div class="ac-actions"><button class="ac-btn primary" data-edit="' + esc(c.card_id) + '">编辑资料</button><button class="ac-btn" data-view="' + esc(c.card_id) + '">预览主页</button></div>'
            + '</div>';
        }).join('')
      : '<div class="empty-inline">还没有卡片</div>';

    $('adminCardList').querySelectorAll('[data-copy]').forEach(b => {
      b.onclick = () => copyText(b.dataset.copy, '写卡链接已复制');
    });
    $('adminCardList').querySelectorAll('[data-edit]').forEach(b => {
      b.onclick = () => openAdminEdit(b.dataset.edit);
    });
    $('adminCardList').querySelectorAll('[data-view]').forEach(b => {
      b.onclick = () => { state.cardId = b.dataset.view; showPage('profile'); };
    });
  }

  function renderAdminAccounts() {
    $('adminAccountList').innerHTML = state.adminAccounts.length
      ? state.adminAccounts.map(a => '<div class="admin-account-item"><div class="ac-top"><div class="ac-avatar">👤</div><div class="ac-info"><div class="ac-name">' + esc(a.nickname) + (a.is_admin ? '<span class="admin-badge-inline">👑 管理员</span>' : '') + '</div><div class="ac-nick">卡片 ' + esc(a.card_id) + ' · 注册于 ' + timeAgo(a.created_at) + '</div></div></div></div>').join('')
      : '<div class="empty-inline">还没有注册用户</div>';
  }

  async function copyText(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
      toast(successMsg, '✓');
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast(successMsg, '✓'); } catch (e2) { toast('复制失败', '!'); }
      document.body.removeChild(ta);
    }
  }

  function openAdminEdit(cardId) {
    if (!isAdmin()) return;
    const c = state.adminCards.find(x => x.card_id === cardId);
    if (!c) return;
    state.editingCardId = cardId;
    $('adminEditCardId').textContent = cardId;
    $('adminEditHint').textContent = '正在编辑：' + c.name;
    fillEditForm('adminEdit', c);
    showPage('admin-edit');
  }

  async function saveAdminEdit() {
    if (!isAdmin()) return;
    const btn = $('btnAdminSave');
    btn.disabled = true; btn.textContent = '保存中…';
    try {
      const d = collectEditForm('adminEdit', state.adminEditAvatar);
      const r = await rpc('la_admin_update', Object.assign(
        { p_token: state.session.token, p_card: state.editingCardId, p_badge: $('adminEditBadge').value.trim() || 'NFC USER' }, d
      ));
      if (!r.ok) { toast(r.error || '保存失败', '!'); return; }
      toast('卡片已更新', '✓');
      state.cardId = state.editingCardId;
      showPage('admin');
    } catch (e) { toast('保存失败', '!'); }
    finally { btn.disabled = false; btn.innerHTML = '<svg><use href="#i-check"/></svg> 保存修改'; }
  }

  // ---------- 管理员验证（6个8彩蛋） ----------
  let eightBuffer = [];
  function setupSecretGate() {
    document.addEventListener('keydown', (e) => {
      // 只捕获数字键 8（含小键盘）
      if (e.key === '8') {
        eightBuffer.push(Date.now());
        if (eightBuffer.length > 8) eightBuffer.shift();
        if (eightBuffer.length === 6) {
          const times = eightBuffer.map((t, i) => i ? t - eightBuffer[i-1] : 0).slice(1);
          if (times.every(t => t < 1500)) {
            eightBuffer = [];
            if (isAdmin()) { showPage('admin'); toast('已进入管理后台', '👑'); }
            else { $('adminNickname').value=''; $('adminPassword').value=''; $('adminGateError').textContent=''; openModal('modalAdminGate'); }
          }
        }
      } else if (e.key !== 'Shift' && e.key !== 'Control' && e.key !== 'Alt' && e.key !== 'Meta') {
        eightBuffer = [];
      }
    });
  }

  async function submitAdminGate() {
    const nickname = $('adminNickname').value.trim();
    const password = $('adminPassword').value;
    const err = $('adminGateError');
    err.textContent = '';
    if (!nickname || password.length < 6) { err.textContent = '请填写完整的账号和密码'; return; }
    const btn = $('btnAdminGateSubmit');
    btn.disabled = true; btn.textContent = '验证中…';
    try {
      const hash = await hashPassword(password, nickname);
      const r = await rpc('la_login', { p_nickname: nickname, p_hash: hash });
      if (!r.ok) { err.textContent = r.error || '验证失败'; return; }
      if (!r.is_admin) {
        err.textContent = '该账号不是管理员';
        await rpc('la_logout', { p_token: r.token });
        return;
      }
      saveSession({ token: r.token, nickname: r.nickname, isAdmin: true });
      closeModals();
      showPage('admin');
      toast('管理员验证通过', '👑');
    } catch (e) { err.textContent = '网络错误'; }
    finally { btn.disabled = false; btn.textContent = '进入后台'; }
  }

  // ---------- 答案之书 ----------
  function flipAnswer() {
    const page = $('answerPage');
    page.classList.remove('flipping'); void page.offsetWidth; page.classList.add('flipping');
    $('bookQuestion').textContent = '「' + (state.selectedQuestion || '心中的问题') + '」';
    setTimeout(() => { $('bookAnswer').textContent = ANSWERS[Math.floor(Math.random() * ANSWERS.length)]; }, 280);
  }

  // ---------- 云端状态 ----------
  function setCloudStatus(ok) {
    state.cloudOk = ok;
    const dot = document.querySelector('.live-dot'), txt = $('liveText');
    if (dot) dot.classList.toggle('offline', !ok);
    if (txt) txt.textContent = ok ? '云端已连接' : '离线模式';
  }

  // ---------- 弹窗 ----------
  function openModal(id) { $(id).classList.add('show'); }
  function closeModals() { document.querySelectorAll('.modal').forEach(m => m.classList.remove('show')); }

  // ---------- 事件绑定 ----------
  function bindEvents() {
    const enter = () => { state.cardId = '0024'; showPage('profile'); };
    $('btnEnterDemo').onclick = enter;
    $('btnEnterDemo2').onclick = enter;
    $('btnOpenAuth').onclick = () => showPage('account');
    $('topbarBack').onclick = () => {
      if (state.page === 'admin-edit') showPage('admin');
      else if (['edit','account','admin'].includes(state.page)) showPage('profile');
      else showPage('intro');
    };
    document.querySelectorAll('.nav-item').forEach(n => n.onclick = () => showPage(n.dataset.page));
    document.querySelectorAll('[data-close]').forEach(el => el.onclick = closeModals);

    // 账号条
    $('accountBarBtn').onclick = () => { if (isLoggedIn()) showPage('account'); else openAuthModal(); };
    $('menuLogin').onclick = openAuthModal;
    $('menuLogout').onclick = doLogout;
    $('menuEditMy').onclick = openEdit;
    $('menuViewMy').onclick = () => {
      if (!isLoggedIn()) return;
      rpc('la_verify', { p_token: state.session.token }).then(r => {
        if (r.ok) { state.cardId = r.card_id; showPage('profile'); }
      });
    };
    $('menuAdmin').onclick = () => { if (isAdmin()) showPage('admin'); };

    // 登录弹窗
    document.querySelectorAll('.auth-tab').forEach(t => t.onclick = () => setAuthMode(t.dataset.mode));
    $('btnAuthSubmit').onclick = submitAuth;
    $('authPassword').addEventListener('keydown', e => { if (e.key === 'Enter') submitAuth(); });

    // 管理员验证
    $('btnAdminGateSubmit').onclick = submitAdminGate;
    $('adminPassword').addEventListener('keydown', e => { if (e.key === 'Enter') submitAdminGate(); });

    // 个人页
    $('btnTapHello').onclick = () => { $('helloMessage').value = ''; openModal('modalHello'); };
    $('btnSendHello').onclick = sendHello;
    $('btnEditProfile').onclick = openEdit;
    $('btnSaveProfile').onclick = saveMyProfile;

    // 漂流瓶
    $('btnWriteBottle').onclick = () => { $('bottleText').value = ''; openModal('modalBottle'); };
    $('btnSendBottle').onclick = async () => {
      const text = $('bottleText').value.trim();
      if (!text) { toast('写点什么再丢出去吧~', '✎'); return; }
      const btn = $('btnSendBottle'); btn.disabled = true; btn.textContent = '丢出中…';
      try {
        const rows = await sbPostTable('bottles', { text, author: isLoggedIn() ? state.session.nickname : '匿名旅人', card_id: state.cardId });
        closeModals(); showBottle(rows[0]); toast('漂流瓶已丢进海里！', '🍾'); loadBottles();
      } catch (e) { toast('丢瓶失败，检查网络', '!'); }
      finally { btn.disabled = false; btn.textContent = '丢出去'; }
    };
    $('btnCatchBottle').onclick = catchBottle;

    // 答案之书
    $('btnFlipAnswer').onclick = flipAnswer;
    document.querySelectorAll('#questionChips .chip').forEach(chip => {
      chip.onclick = () => {
        document.querySelectorAll('#questionChips .chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        state.selectedQuestion = chip.dataset.q;
      };
    });

    $('btnClearMeets').onclick = () => {
      if (!state.encounters.length) { toast('还没有记录', '~'); return; }
      state.encounters = []; LS.set('encounters', []); renderEncounters(); toast('本机记录已清空', '✓');
    };

    // 管理员标签页
    document.querySelectorAll('.admin-tab').forEach(t => {
      t.onclick = () => {
        state.adminTab = t.dataset.tab;
        document.querySelectorAll('.admin-tab').forEach(x => x.classList.toggle('active', x === t));
        $('adminPanelCards').style.display = state.adminTab === 'cards' ? '' : 'none';
        $('adminPanelAccounts').style.display = state.adminTab === 'accounts' ? '' : 'none';
      };
    });
    $('btnCopyEditCode').onclick = () => {
      const url = location.origin + location.pathname + '?id=' + state.editingCardId;
      copyText(url, '写卡链接已复制');
    };
    $('btnAdminSave').onclick = saveAdminEdit;

    setupSecretGate();
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModals(); });
  }

  // ---------- 初始化 ----------
  function init() {
    if (!SB_URL || !SB_KEY || SB_KEY.indexOf('__') === 0) {
      setCloudStatus(false);
      console.warn('LinkAura: Supabase 配置未注入');
    }
    renderAvatarPicker('avatarPicker', 'selectedAvatar');
    updateAuthUI();

    const params = new URLSearchParams(location.search);
    const id = params.get('id');
    if (id && /^[a-zA-Z0-9_-]{1,12}$/.test(id)) {
      state.cardId = id;
      showPage('profile');
    } else {
      showPage('intro');
    }

    bindEvents();
    restoreSession();
    fetchBottles().then(() => setCloudStatus(true)).catch(() => setCloudStatus(false));
  }

  init();
})();
