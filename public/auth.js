/* Google 登入（Supabase Auth）：只負責登入狀態，畫面在 app.js */
window.Auth = (() => {
  'use strict';
  // 固定版本 + SRI：CDN 上的檔案如果被改過，瀏覽器會拒絕執行
  const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.js';
  const SDK_HASH = 'sha384-FwcSWLQVADltHPNUvAcFYVAWQOxfo21+ooyn1d4/w2k41CctUzs4Fn9o3nO11RE7';

  let client = null;
  const listeners = [];
  const A = {
    user: null,            // { id, name }；沒登入是 null
    available: false,      // 這個網站有沒有設定登入
    requireLogin: false,   // 要登入成績才會上榜嗎
    error: '',             // 登入失敗的訊息
    onChange(fn) { listeners.push(fn); },
    async login() {
      const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}/` } });
      if (error) throw error;
    },
    async logout() {
      const { error } = await client.auth.signOut({ scope: 'local' }); // 只登出這個瀏覽器
      if (error) throw error;
    },
    /** 呼叫 API 用的 token；快過期時 SDK 會自動換新的 */
    async token() {
      if (!client) return null;
      const { data } = await client.auth.getSession();
      return data.session ? data.session.access_token : null;
    },
  };

  function setSession(session) {
    const u = session && session.user;
    const m = (u && u.user_metadata) || {};
    A.user = u ? { id: u.id, name: String(m.full_name || m.name || '').trim() } : null;
    listeners.forEach(fn => fn());
  }

  function loadSdk() {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = SDK;
      s.integrity = SDK_HASH;
      s.crossOrigin = 'anonymous';
      s.onload = resolve;
      s.onerror = () => reject(new Error('登入元件載入失敗'));
      document.head.appendChild(s);
    });
  }

  async function init() {
    // Google 或 Supabase 拒絕登入時，會帶著 ?error=... 回來
    const q = new URLSearchParams(location.search);
    if (q.get('error')) {
      A.error = `登入沒有完成：${q.get('error_description') || q.get('error')}`;
      history.replaceState(null, '', location.pathname);
    }
    const res = await fetch('/api/config');
    if (!res.ok) throw new Error('讀不到網站設定');
    const cfg = await res.json();
    A.requireLogin = cfg.requireLogin;
    if (!cfg.auth) return;
    await loadSdk();
    // PKCE：Google 登入完回來的網址只帶一次性的 code，不會把 token 直接放在網址上
    client = window.supabase.createClient(cfg.auth.url, cfg.auth.key, { auth: { flowType: 'pkce' } });
    A.available = true;
    client.auth.onAuthStateChange((_event, session) => setSession(session));
    const { data } = await client.auth.getSession();
    setSession(data.session);
  }

  // 登入壞掉也不能影響遊戲，所以這裡不會往外丟錯誤
  A.ready = init().catch(e => { A.error = A.error || e.message; }).then(() => listeners.forEach(fn => fn()));
  return A;
})();
