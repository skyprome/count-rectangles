// 排行榜：有設定 Supabase 就寫進 Postgres，沒有就存在記憶體（本機、測試）
//
// 只有伺服器能寫入：用的是 Supabase 的 secret key（舊名 service_role key），
// 它會略過 RLS。瀏覽器拿不到這把金鑰，所以玩家沒辦法自己塞成績進資料庫。
'use strict';

const TABLE = 'scores';

const toEntry = row => ({ name: row.name, timeMs: row.time_ms, wrong: row.wrong_count, createdAt: row.created_at });

function memoryLeaderboard() {
  const rows = [];
  return {
    kind: 'memory',
    rows,
    async submit(e) {
      const row = { name: e.name, user_id: e.userId || null, time_ms: e.timeMs, wrong_count: e.wrong, seed: e.seed, created_at: new Date().toISOString() };
      rows.push(row);
      return rows.filter(r => r.time_ms < e.timeMs).length + 1;
    },
    async top(limit) {
      return [...rows].sort((a, b) => a.time_ms - b.time_ms || a.created_at.localeCompare(b.created_at)).slice(0, limit).map(toEntry);
    },
  };
}

function supabaseLeaderboard(url, key) {
  const { createClient } = require('@supabase/supabase-js');
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const check = ({ error }) => { if (error) throw new Error(`[supabase] ${error.message}`); };
  return {
    kind: 'supabase',
    async submit(e) {
      check(await db.from(TABLE).insert({
        name: e.name, user_id: e.userId || null, time_ms: e.timeMs, wrong_count: e.wrong, seed: e.seed,
      }));
      // 名次 = 比我快的筆數 + 1
      const res = await db.from(TABLE).select('id', { count: 'exact', head: true }).lt('time_ms', e.timeMs);
      check(res);
      return (res.count || 0) + 1;
    },
    async top(limit) {
      const res = await db.from(TABLE).select('name, time_ms, wrong_count, created_at')
        .order('time_ms', { ascending: true }).order('created_at', { ascending: true }).limit(limit);
      check(res);
      return res.data.map(toEntry);
    },
  };
}

function createLeaderboard(env = process.env) {
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? supabaseLeaderboard(url, key) : memoryLeaderboard();
}

module.exports = { createLeaderboard };
