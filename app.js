/* ============================================================
   LinkAura · 漫展心跳连接
   云端版 · Supabase REST · 跨设备同步
   ============================================================ */
(function () {
  'use strict';

  const CFG = window.LINKAURA_CONFIG || {};
  const SB_URL = (CFG.SUPABASE_URL || '').replace(/\/$/, '');
  const SB_KEY = CFG.SUPABASE_ANON_KEY || '';
  const API = SB_URL + '/rest/v1';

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
  const DEMO_TOKENS = { '0024':'demo0024', '0088':'demo0088', '0137':'demo0137' };
  const DEMO_CARDS = [
    { id:'0024', name:'星野 Aeru', avatar:'🦊' },
    { id:'0088', name:'喵酱 Nya', avatar:'🐱' },
    { id:'0137', name:'兔子洞', avatar:'🐰' }
  ];

  // ---------- 本地状态（仅缓存与非敏感偏好） ----------
  const LS = {
    get(k, f) { try { const v = localStorage.getItem('la_' + k); return v ? JSON.parse(v) : f; } catch { return f; } },
    set(k, v) { try { localStorage.setItem('la_' + k, JSON.stringify(v)); } catch {} }
  };

  const state = {
    page: 'intro',
    cardId: '0024',
    selectedAvatar: '🦊',
    selectedQuestion: '',
    currentBottle: null,
    cloudOk: false,
    bindings: LS.get('bindings', {}),   // { cardId: editToken }
    encounters: LS.get('encounters', []) // 本机遇见记录（隐私，不上云）
  };

  // ---------- Supabase REST 客户端 ----------
  function headers(extra) {
    return Object.assign({
      'apikey': SB_KEY,
      'Authorization': 'Bearer ' + SB_KEY,
      'Content-Type': 'application/json'
    }, extra || {});
  }

  async function sbGet(table, query) {
    const res = await fetch(API + '/' + table + '?' + query, { headers: headers() });
    if (!res.ok) throw new Error('读取失败 ' + res.status);
    return await res.json();
  }

  async function sbPost(table, body) {
    const res = await fetch(API + '/' + table, {
      method: 'POST',
      headers: headers({ 'Prefer': 'return=representation' }),
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error('写入失败 ' + res.status + ' ' + txt.slice(0, 120));
    }
    return await res.json();
  }

  async function sbPatch(table, matchQuery, body, token) {
    const res = await fetch(API + '/' + table + '?' + matchQuery, {
      method: 'PATCH',
      headers: headers({ 'Prefer': 'return=representation', 'x-edit-token': token || '' }),
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error('更新失败 ' + res.status + ' ' + txt.slice(0, 160));
    }
    return await res.json();
  }

  // ---------- 云端数据操作 ----------
  async function fetchProfile(cardId) {
    const rows = await sbGet('profiles', 'card_id=eq.' + encodeURIComponent(cardId) + '&select=*&limit=1');
    return rows[0] || null;
  }

  async function fetchBottles() {
    return await sbGet('bottles', 'select=*&order=created_at.desc&limit=60');
  }

  async function fetchMessages(cardId) {
    return await sbGet('messages', 'to_card=eq.' + encodeURIComponent(cardId) + '&select=*&order=created_at.desc&limit=40');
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
    const d = new Date(iso), now = new Date();
    const diff = Math.floor((now - d) / 1000);
    if (diff < 60) return '刚刚';
    if (diff < 3600) return Math.floor(diff/60) + '分钟前';
    if (diff < 86400) return Math.floor(diff/3600) + '小时前';
    if (diff < 604800) return Math.floor(diff/86400) + '天前';
    return (d.getMonth()+1) + '/' + d.getDate();
  }

  // ---------- 页面路由 ----------
  function showPage(page) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    const target = $('page-' + page);
    if (target) target.classList.add('active');
    state.page = page;

    const titles = { intro:'LinkAura', profile:'个人主页', bottle:'漂流瓶', answers:'答案之书', meet:'遇见记录', edit:'编辑资料', mycard:'我的卡片' };
    $('topbarTitle').textContent = titles[page] || 'LinkAura';

    document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.page === page));

    const isSub = (page === 'edit' || page === 'mycard');
    $('topbarBack').classList.toggle('hidden', page === 'intro');
    document.body.classList.toggle('hide-nav', page === 'intro' || isSub);

    // 顶栏右侧操作
    const act = $('topbarAction');
    act.innerHTML = '';
    if (page === 'profile') {
      act.innerHTML = '<svg><use href="#i-refresh"/></svg>';
      act.onclick = () => { loadProfile(state.cardId); toast('已刷新', '↻'); };
    }

    if (page === 'profile') loadProfile(state.cardId);
    if (page === 'bottle') loadBottles();
    if (page === 'meet') renderEncounters();
    if (page === 'mycard') renderMyCards();

    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  // ---------- 个人主页渲染 ----------
  function renderProfile(p) {
    const isOwner = !!state.bindings[p.card_id];
    $('profileAvatar').textContent = p.avatar || '🦊';
    $('profileName').textContent = p.name || 'Anonymous';
    $('profileId').textContent = 'NO.' + p.card_id;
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
      ? p.socials.map(s => '<div class="social-item"><span class="social-icon">' + esc((s.icon || s.platform || '?').slice(0,1)) + '</span><span class="social-platform">' + esc(s.platform) + '</span><span class="social-account">' + esc(s.account) + '</span></div>').join('')
      : '<div class="empty-inline">还没有社交账号</div>';

    $('btnEditProfile').innerHTML = '<svg><use href="#i-pen"/></svg> ' + (isOwner ? '编辑我的资料' : '绑定卡片后编辑');
  }

  async function loadProfile(cardId) {
    const nodes = ['profileName','profileBio','waifuList','scheduleList','socialList'];
    nodes.forEach(id => $(id).classList.add('skeleton'));
    try {
      let p = await fetchProfile(cardId);
      if (!p) {
        // 未知卡片：创建一个空白访客名片展示
        p = { card_id: cardId, name: '神秘旅人', avatar: '👾', bio: '这张卡片还没有主人\n也许你是第一个碰到它的人？', waifu: [], tags: [], socials: [], schedule: [], badge: 'UNCLAIMED' };
      }
      renderProfile(p);
      state.currentProfile = p;
      loadMessages(cardId);
      setCloudStatus(true);
    } catch (e) {
      nodes.forEach(id => $(id).classList.remove('skeleton'));
      $('profileName').textContent = '连接失败';
      $('profileBio').textContent = '无法读取云端数据，请检查网络后重试。';
      setCloudStatus(false);
    }
  }

  async function loadMessages(cardId) {
    try {
      const msgs = await fetchMessages(cardId);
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
      const bottles = await fetchBottles();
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
      const bottles = await fetchBottles();
      if (!bottles.length) { toast('海里还没有瓶子…', '~'); return; }
      let pick = bottles[Math.floor(Math.random() * bottles.length)];
      if (state.currentBottle && bottles.length > 1 && pick.id === state.currentBottle.id) {
        pick = bottles[(bottles.indexOf(pick) + 1) % bottles.length];
      }
      showBottle(pick);
      toast('捞到一个瓶子！', '🌊');
    } catch (e) {
      toast('捞取失败，检查网络', '!');
    }
  }

  // ---------- 遇见记录（本机） ----------
  async function sendHello() {
    const msg = $('helloMessage').value.trim();
    if (!msg) { toast('写句招呼再发送吧~', '✎'); return; }
    const p = state.currentProfile || {};

    // 同好匹配：对比「我绑定的卡片」与「对方卡片」的本命
    const matched = [];
    try {
      const myIds = Object.keys(state.bindings);
      if (myIds.length) {
        const mine = await fetchProfile(myIds[0]);
        const myWaifu = (mine && mine.waifu) || [];
        matched.push(...(p.waifu || []).filter(w => myWaifu.includes(w)));
      }
    } catch (e) { /* 匹配失败不影响主流程 */ }

    state.encounters.unshift({
      name: p.name || 'Anonymous',
      avatar: p.avatar || '👤',
      toCard: state.cardId,
      message: msg,
      matched: matched,
      at: new Date().toISOString()
    });
    LS.set('encounters', state.encounters);
    closeModals();
    $('helloMessage').value = '';
    toast('招呼已记录，缘分+1', '💫');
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

  // ---------- 编辑资料 ----------
  function openEdit() {
    const token = state.bindings[state.cardId];
    if (!token) {
      toast('请先绑定这张卡片', '🔑');
      showPage('mycard');
      return;
    }
    const p = state.currentProfile || {};
    $('editName').value = p.name || '';
    $('editBio').value = p.bio || '';
    $('editWaifu').value = (p.waifu || []).join(', ');
    $('editTags').value = (p.tags || []).join(', ');
    $('editSocial').value = (p.socials || []).map(s => (s.platform || '') + ' ' + (s.account || '')).join('\n');
    $('editSchedule').value = (p.schedule || []).map(s => (s.time || '') + ' ' + (s.text || '')).join('\n');
    state.selectedAvatar = p.avatar || '🦊';
    renderAvatarPicker();
    showPage('edit');
  }

  function renderAvatarPicker() {
    $('avatarPicker').innerHTML = AVATARS.map(a => '<span class="avatar-option' + (a === state.selectedAvatar ? ' active' : '') + '" data-avatar="' + a + '">' + a + '</span>').join('');
    $('avatarPicker').querySelectorAll('.avatar-option').forEach(el => {
      el.onclick = () => {
        state.selectedAvatar = el.dataset.avatar;
        $('avatarPicker').querySelectorAll('.avatar-option').forEach(x => x.classList.toggle('active', x === el));
      };
    });
  }

  async function saveProfile() {
    const token = state.bindings[state.cardId];
    if (!token) { toast('缺少编辑令牌', '!'); return; }

    const name = $('editName').value.trim() || 'Anonymous';
    const bio = $('editBio').value.trim();
    const waifu = $('editWaifu').value.split(/[,，]/).map(s => s.trim()).filter(Boolean);
    const tags = $('editTags').value.split(/[,，]/).map(s => s.trim()).filter(Boolean);
    const socials = $('editSocial').value.split('\n').map(l => l.trim()).filter(Boolean).map(line => {
      const parts = line.split(/\s+/);
      return { platform: parts[0], account: parts.slice(1).join(' '), icon: (parts[0] || '?')[0] };
    });
    const schedule = $('editSchedule').value.split('\n').map(l => l.trim()).filter(Boolean).map(line => {
      const m = line.match(/^(\S+)\s+(.*)$/);
      return m ? { time: m[1], text: m[2] } : { time: '•', text: line };
    });

    const btn = $('btnSaveProfile');
    btn.textContent = '保存中…';
    btn.disabled = true;
    try {
      const rows = await sbPatch('profiles', 'card_id=eq.' + encodeURIComponent(state.cardId), {
        name, bio, waifu, tags, socials, schedule,
        avatar: state.selectedAvatar, updated_at: new Date().toISOString()
      }, token);
      if (!rows || !rows.length) throw new Error('令牌无效或卡片不存在');
      toast('已保存到云端！', '✓');
      state.currentProfile = rows[0];
      renderProfile(rows[0]);
      showPage('profile');
    } catch (e) {
      toast(e.message.includes('令牌') ? '编辑令牌无效' : '保存失败，请重试', '!');
    } finally {
      btn.innerHTML = '<svg><use href="#i-check"/></svg> 保存到云端';
      btn.disabled = false;
    }
  }

  // ---------- 我的卡片 ----------
  function renderMyCards() {
    const ids = Object.keys(state.bindings);
    $('boundList').innerHTML = ids.length
      ? ids.map(id => '<div class="bound-item"><span class="emoji">' + esc((state.bindings[id].emoji) || '🦊') + '</span><div class="info"><b>NO.' + esc(id) + '</b><small>已绑定 · 可编辑</small></div><button class="go" data-go="' + esc(id) + '">查看 →</button></div>').join('')
      : '<div class="empty-inline">还没有绑定卡片</div>';
    $('boundList').querySelectorAll('[data-go]').forEach(b => {
      b.onclick = () => { state.cardId = b.dataset.go; showPage('profile'); };
    });
    $('guideUrl').textContent = (SB_URL ? new URL(SB_URL).origin : location.origin) + '/?id=0024';

    $('demoCardList').innerHTML = DEMO_CARDS.map(c =>
      '<button class="demo-card-btn" data-id="' + c.id + '"><span class="emoji">' + c.avatar + '</span><span class="info"><b>' + esc(c.name) + '</b><small>NO.' + c.id + '</small></span><span class="fill">一键绑定</span></button>'
    ).join('');
    $('demoCardList').querySelectorAll('.demo-card-btn').forEach(b => {
      b.onclick = () => bindCard(b.dataset.id, DEMO_TOKENS[b.dataset.id]);
    });
  }

  function bindCard(cardId, token) {
    cardId = (cardId || $('cardIdInput').value).trim();
    token = (token || $('cardTokenInput').value).trim();
    if (!cardId || !token) { toast('请填写编号和令牌', '!'); return; }
    const demo = DEMO_CARDS.find(c => c.id === cardId);
    state.bindings[cardId] = { token, emoji: demo ? demo.avatar : '🦊' };
    LS.set('bindings', state.bindings);
    $('cardIdInput').value = '';
    $('cardTokenInput').value = '';
    toast('卡片绑定成功', '✓');
    renderMyCards();
  }

  // ---------- 弹窗 ----------
  function openModal(id) { $(id).classList.add('show'); }
  function closeModals() { document.querySelectorAll('.modal').forEach(m => m.classList.remove('show')); }

  // ---------- 云端状态 ----------
  function setCloudStatus(ok) {
    state.cloudOk = ok;
    const dot = document.querySelector('.live-dot');
    const txt = $('liveText');
    if (dot) dot.classList.toggle('offline', !ok);
    if (txt) txt.textContent = ok ? '云端已连接' : '离线模式';
  }

  // ---------- 答案之书 ----------
  function flipAnswer() {
    const page = $('answerPage');
    page.classList.remove('flipping');
    void page.offsetWidth;
    page.classList.add('flipping');
    const q = state.selectedQuestion || '心中的问题';
    $('bookQuestion').textContent = '「' + q + '」';
    setTimeout(() => {
      $('bookAnswer').textContent = ANSWERS[Math.floor(Math.random() * ANSWERS.length)];
    }, 280);
  }

  // ---------- 事件绑定 ----------
  function bindEvents() {
    const enter = () => { state.cardId = '0024'; showPage('profile'); };
    $('btnEnterDemo').onclick = enter;
    $('btnEnterDemo2').onclick = enter;
    $('btnOpenMyCard').onclick = () => showPage('mycard');

    $('topbarBack').onclick = () => {
      if (state.page === 'edit' || state.page === 'mycard') showPage('profile');
      else showPage('intro');
    };

    document.querySelectorAll('.nav-item').forEach(n => n.onclick = () => showPage(n.dataset.page));
    document.querySelectorAll('[data-close]').forEach(el => el.onclick = closeModals);

    $('btnTapHello').onclick = () => { $('helloMessage').value = ''; openModal('modalHello'); };
    $('btnSendHello').onclick = sendHello;
    $('btnEditProfile').onclick = openEdit;
    $('btnSaveProfile').onclick = saveProfile;

    $('btnWriteBottle').onclick = () => { $('bottleText').value = ''; openModal('modalBottle'); };
    $('btnSendBottle').onclick = async () => {
      const text = $('bottleText').value.trim();
      if (!text) { toast('写点什么再丢出去吧~', '✎'); return; }
      const btn = $('btnSendBottle');
      btn.textContent = '丢出中…'; btn.disabled = true;
      try {
        const rows = await sbPost('bottles', { text, author: '匿名旅人', card_id: state.cardId });
        closeModals();
        showBottle(rows[0]);
        toast('漂流瓶已丢进海里！', '🍾');
        loadBottles();
      } catch (e) {
        toast('丢瓶失败，检查网络', '!');
      } finally {
        btn.textContent = '丢出去'; btn.disabled = false;
      }
    };
    $('btnCatchBottle').onclick = catchBottle;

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
      state.encounters = [];
      LS.set('encounters', []);
      renderEncounters();
      toast('本机记录已清空', '✓');
    };

    $('btnBindCard').onclick = () => bindCard();

    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModals(); });
  }

  // ---------- 初始化 ----------
  function init() {
    if (!SB_URL || !SB_KEY || SB_KEY.indexOf('__') === 0) {
      setCloudStatus(false);
      console.warn('LinkAura: Supabase 配置未注入，云端功能不可用');
    }

    // NFC 场景：读取 URL 中的卡片编号
    const params = new URLSearchParams(location.search);
    const id = params.get('id');
    if (id && /^[a-zA-Z0-9_-]{1,12}$/.test(id)) {
      state.cardId = id;
      showPage('profile');
    } else {
      showPage('intro');
    }

    bindEvents();
    renderAvatarPicker();

    // 启动时探测云端连通性
    fetchBottles().then(() => setCloudStatus(true)).catch(() => setCloudStatus(false));
  }

  init();
})();
