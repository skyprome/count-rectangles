'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { generateSet } = require('../public/puzzle');
const { createKv } = require('../lib/kv');
const { createLeaderboard } = require('../lib/leaderboard');
const { createSolo, SOLO_N, PENALTY_MS } = require('../lib/solo');

function setup() {
  let t = 1_000_000;
  const clock = { now: () => t, advance: ms => (t += ms) };
  const kv = createKv(null);
  const leaderboard = createLeaderboard({});
  const solo = createSolo({ kv, leaderboard, now: clock.now });
  // 測試可以偷看伺服器端存的種子碼，算出正確答案（真正的玩家拿不到）
  const answers = async id => generateSet((await kv.get(`solo:${id}`)).seed, SOLO_N, 'mixed').map(p => p.answer);
  return { clock, kv, leaderboard, solo, answers };
}

const rejects = (p, status) => assert.rejects(p, e => e.status === status);

test('排行賽：給玩家的題目不含答案', async () => {
  const { solo } = setup();
  const r = await solo.start({ name: '小明' });
  assert.equal(r.n, SOLO_N);
  assert.ok(r.puzzle.cells && r.puzzle.label);
  assert.equal(r.puzzle.answer, undefined);
  assert.equal(r.puzzle.rects, undefined);
  assert.equal(r.seed, undefined);
});

test('排行賽：全部答對 → 用伺服器的時間（含罰時）寫進排行榜', async () => {
  const { solo, clock, leaderboard, answers } = setup();
  const { sessionId } = await solo.start({ name: '小明' });
  const ans = await answers(sessionId);

  clock.advance(5000);
  const w = await solo.answer({ sessionId, idx: 0, value: (ans[0] + 1) % 1000 });
  assert.deepEqual([w.ok, w.wrong, w.penalty], [false, 1, PENALTY_MS]);

  let last;
  for (let i = 0; i < SOLO_N; i++) {
    clock.advance(10000);
    last = await solo.answer({ sessionId, idx: i, value: ans[i] });
    assert.equal(last.ok, true);
    if (i < SOLO_N - 1) {
      assert.equal(last.idx, i + 1);
      assert.equal(last.puzzle.answer, undefined);
    }
  }
  assert.equal(last.done, true);
  assert.equal(last.timeMs, 5000 + SOLO_N * 10000 + PENALTY_MS);
  assert.equal(last.rank, 1);
  assert.match(last.seed, /^[0-9A-F]{16}$/);
  const top = await leaderboard.top(10);
  assert.deepEqual(top.map(e => [e.name, e.timeMs, e.wrong]), [['小明', last.timeMs, 1]]);

  // 結束後不能再送
  await rejects(solo.answer({ sessionId, idx: SOLO_N, value: 1 }), 409);
});

test('排行賽：同一題錯 3 次失敗，公布答案，不進排行榜', async () => {
  const { solo, leaderboard, answers } = setup();
  const { sessionId } = await solo.start({});
  const ans = await answers(sessionId);
  const bad = (ans[0] + 1) % 1000;
  await solo.answer({ sessionId, idx: 0, value: bad });
  await solo.answer({ sessionId, idx: 0, value: bad });
  const r = await solo.answer({ sessionId, idx: 0, value: bad });
  assert.equal(r.failed, true);
  assert.equal(r.answer, ans[0]);
  assert.equal(r.rects.length, ans[0]);
  assert.equal((await leaderboard.top(10)).length, 0);
  await rejects(solo.answer({ sessionId, idx: 0, value: ans[0] }), 409);
});

test('排行賽：錯誤的輸入會被擋下', async () => {
  const { solo, answers } = setup();
  const { sessionId } = await solo.start({});
  const ans = await answers(sessionId);
  await rejects(solo.answer({ sessionId, idx: 0, value: -1 }), 400);
  await rejects(solo.answer({ sessionId, idx: 0, value: 1.5 }), 400);
  await rejects(solo.answer({ sessionId, idx: 0, value: 'abc' }), 400);
  await rejects(solo.answer({ sessionId, idx: 0, value: '' }), 400);
  await rejects(solo.answer({ sessionId, idx: 0, value: null }), 400);
  await rejects(solo.answer({ sessionId: 'x', idx: 0, value: 1 }), 400);
  await rejects(solo.answer({ sessionId: '00000000-0000-0000-0000-000000000000', idx: 0, value: 1 }), 404);
  await rejects(solo.answer({ sessionId, idx: 1, value: 1 }), 409); // 跳題
  // 同時送兩次正確答案（連點）：只有一次算數
  const both = await Promise.allSettled([0, 0].map(idx => solo.answer({ sessionId, idx, value: ans[0] })));
  assert.equal(both.filter(x => x.status === 'fulfilled').length, 1);
});

test('排行榜：依時間排序，名次正確', async () => {
  const lb = createLeaderboard({});
  assert.equal(await lb.submit({ name: 'A', timeMs: 50000, wrong: 0, seed: 'S' }), 1);
  assert.equal(await lb.submit({ name: 'B', timeMs: 30000, wrong: 0, seed: 'S' }), 1);
  assert.equal(await lb.submit({ name: 'C', timeMs: 40000, wrong: 2, seed: 'S' }), 2);
  assert.deepEqual((await lb.top(2)).map(e => e.name), ['B', 'C']);
});

test('HTTP API：/api/solo/start、/api/solo/answer、/api/leaderboard', async () => {
  process.env.PORT = '0';
  delete process.env.VERCEL;
  const { server } = require('../server');
  await new Promise(r => (server.listening ? r() : server.once('listening', r)));
  const base = `http://localhost:${server.address().port}`;
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const start = await (await post('/api/solo/start', { name: '測試' })).json();
    assert.ok(start.sessionId && start.puzzle && start.puzzle.answer === undefined);
    const bad = await post('/api/solo/answer', { sessionId: start.sessionId, idx: 0, value: 'x' });
    assert.equal(bad.status, 400);
    assert.ok((await bad.json()).error);
    const broken = await fetch(base + '/api/solo/answer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
    assert.equal(broken.status, 400);
    assert.deepEqual(await broken.json(), { error: '請求格式錯誤' });
    const ok = await post('/api/solo/answer', { sessionId: start.sessionId, idx: 0, value: 999 });
    assert.equal(ok.status, 200);
    const lb = await fetch(base + '/api/leaderboard');
    assert.equal(lb.status, 200);
    assert.match(lb.headers.get('cache-control'), /s-maxage/);
    assert.deepEqual((await lb.json()).entries, []);
  } finally {
    server.close();
  }
});
