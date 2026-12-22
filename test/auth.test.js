'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { generateSet } = require('../public/puzzle');
const { createAuth } = require('../lib/auth');
const { createKv } = require('../lib/kv');
const { createLeaderboard } = require('../lib/leaderboard');
const { createSolo } = require('../lib/solo');

const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_abc' };
const req = authorization => ({ headers: { authorization } });
const fake = result => ({ auth: { getUser: async () => result } });

test('登入設定：secret key 絕對不會送到瀏覽器', () => {
  const jwt = role => `h.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.s`;
  const key = k => createAuth({ ...env, SUPABASE_PUBLISHABLE_KEY: k }).publicConfig;
  assert.deepEqual(key('sb_publishable_abc'), { url: env.SUPABASE_URL, key: 'sb_publishable_abc' });
  assert.equal(key(jwt('anon')).key, jwt('anon'));
  assert.equal(key('sb_secret_abc'), null);
  assert.equal(key(jwt('service_role')), null);
  assert.equal(createAuth({}).enabled, false);
});

test('驗證 token：訪客、有效、無效、登入服務故障', async () => {
  const ok = createAuth(env, fake({ data: { user: { id: 'u1' } }, error: null }));
  assert.equal(await ok.userFrom(req(undefined)), null);
  assert.deepEqual(await ok.userFrom(req('Bearer t')), { id: 'u1' });
  const failing = status => createAuth(env, fake({ data: {}, error: { status, message: 'x' } })).userFrom(req('Bearer t'));
  await assert.rejects(failing(403), e => e.status === 401);
  await assert.rejects(failing(500), e => e.status === 503);
  await assert.rejects(failing(undefined), e => e.status === 503); // 網路錯誤
  await assert.rejects(createAuth({}).userFrom(req('Bearer t')), e => e.status === 401);
});

test('需要登入時：訪客可以玩但不上榜；登入者的成績綁定帳號；不能自稱別人', async () => {
  const kv = createKv(null);
  const leaderboard = createLeaderboard({});
  const solo = createSolo({ kv, leaderboard, requireLogin: true });
  const play = async (body, user) => {
    const { sessionId, n, counted } = await solo.start(body, user);
    const { seed } = await kv.get(`solo:${sessionId}`);
    let r;
    for (const [idx, p] of generateSet(seed, n, 'mixed').entries()) r = await solo.answer({ sessionId, idx, value: p.answer });
    return { ...r, counted };
  };
  const guest = await play({ name: '訪客', userId: 'u1', user: { id: 'u1' } }, null);
  assert.deepEqual([guest.done, guest.counted, guest.guest, guest.rank], [true, false, true, undefined]);
  assert.equal(leaderboard.rows.length, 0);

  const mine = await play({ name: '小明', userId: 'someone-else' }, { id: 'u1' });
  assert.deepEqual([mine.counted, mine.rank], [true, 1]);
  assert.deepEqual(leaderboard.rows.map(r => [r.name, r.user_id]), [['小明', 'u1']]);
});
