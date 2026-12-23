// 登入驗證（Supabase Auth + Google）
//
// 流程：瀏覽器用 Google 登入 → Supabase 發給瀏覽器一個 access token（JWT）
//   → 瀏覽器呼叫我們的 API 時放在 Authorization 標頭 → 這裡向 Supabase 確認它是真的。
// 伺服器只相信驗證過的 token，瀏覽器自己說「我是某某」一律不算數。
'use strict';

const { report } = require('./monitoring');

const httpError = (status, message) => Object.assign(new Error(message), { status });

/** 是不是「不能給瀏覽器」的金鑰？（新版 sb_secret_ 開頭；舊版是 role 為 service_role 的 JWT） */
function isSecretKey(key) {
  if (key.startsWith('sb_secret_')) return true;
  try {
    return JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role === 'service_role';
  } catch (_) {
    return false;
  }
}

/** 找出可以公開的金鑰。萬一有人把 secret key 填錯欄位，寧可不開放登入，也不能送到瀏覽器 */
function findPublicKey(env) {
  const key = env.SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
    || env.SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (key && isSecretKey(key)) {
    console.error('[auth] 公開金鑰的環境變數裡放的是 secret key，已停用登入，請修正');
    return '';
  }
  return key;
}

/** client：測試時可以換成假的 Supabase client */
function createAuth(env = process.env, client = null) {
  const url = env.SUPABASE_URL || '';
  const key = findPublicKey(env);
  const enabled = Boolean(url && key);

  function getClient() {
    if (!client) {
      const { createClient } = require('@supabase/supabase-js');
      client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    }
    return client;
  }

  /** 回傳登入的使用者 { id }；沒帶 token 是訪客（null）；帶了無效的 token 是 401 */
  async function userFrom(req) {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (!m) return null;
    if (!enabled) throw httpError(401, '這個網站還沒有設定登入功能');
    const { data, error } = await getClient().auth.getUser(m[1]);
    if (error) {
      if (error.status >= 400 && error.status < 500 && error.status !== 429) throw httpError(401, '登入已過期，請重新登入');
      await report('auth', error);
      throw httpError(503, '登入服務暫時無法使用，請稍後再試');
    }
    return { id: data.user.id };
  }

  return { enabled, publicConfig: enabled ? { url, key } : null, userFrom };
}

module.exports = { createAuth };
