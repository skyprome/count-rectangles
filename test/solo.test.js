'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { generateSet } = require('../public/puzzle');
const { createKv } = require('../lib/kv');
const { createLeaderboard } = require('../lib/leaderboard');
const { createSolo, PENALTY_MS, DEFAULT_ROUNDS } = require('../lib/solo');

function setup() {
  let t = 1_000_000;
  const clock = { now: () => t, advance: ms => (t += ms) };
  const kv = createKv(null);
  const leaderboard = createLeaderboard({});
  const solo = createSolo({ kv, leaderboard, now: clock.now });
  // 測試可以偷看伺服器端存的種子碼，算出正確答案（真正的玩家拿不到）
  const answers = async id => { const s = await kv.get(`solo:${id}`); return generateSet(s.seed, s.n, 'mixed').map(p => p.answer); };
  return { clock, kv, leaderboard, solo, answers };
}

const rejects = (p, status) => assert.rejects(p, e => e.status === status);

test('排行賽：給玩家的題目不含答案', async () => {
  const { solo } = setup();
  const r = await solo.start({ name: '小明' });
  assert.equal(r.n, DEFAULT_ROUNDS);
  assert.ok(r.puzzle.cells && r.puzzle.label);
  assert.equal(r.puzzle.answer, undefined);
  assert.equal(r.puzzle.rects, undefined);
  assert.equal(r.seed, undefined);
});

for (const N of [1, 3, 5]) test(`排行賽 ${N} 題：全部答對 → 用伺服器的時間（含罰時）寫進 ${N} 題排行榜`, async () => {
  const { solo, clock, leaderboard, answers } = setup();
  const { sessionId, n } = await solo.start({ name: '小明', n: N });
  assert.equal(n, N);
  const ans = await answers(sessionId);

  clock.advance(5000);
  const w = await solo.answer({ sessionId, idx: 0, value: (ans[0] + 1) % 1000 });
  assert.deepEqual([w.ok, w.wrong, w.penalty], [false, 1, PENALTY_MS]);

  let last;
  for (let i = 0; i < N; i++) {
    clock.advance(10000);
    last = await solo.answer({ sessionId, idx: i, value: ans[i] });
    assert.equal(last.ok, true);
    if (i < N - 1) {
      assert.equal(last.idx, i + 1);
      assert.equal(last.puzzle.answer, undefined);
    }
  }
  assert.equal(last.done, true);
  assert.equal(last.timeMs, 5000 + N * 10000 + PENALTY_MS);
  assert.equal(last.rank, 1);
  assert.match(last.seed, /^[0-9A-F]{16}$/);
  const top = await leaderboard.top(10, N);
  assert.deepEqual(top.map(e => [e.name, e.timeMs, e.wrong]), [['小明', last.timeMs, 1]]);
  assert.deepEqual(await leaderboard.top(10, N === 3 ? 5 : 3), []); // 另一個題數的榜不受影響

  // 結束後不能再送
  await rejects(solo.answer({ sessionId, idx: N, value: 1 }), 409);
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
  assert.equal((await leaderboard.top(10, DEFAULT_ROUNDS)).length, 0);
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
  for (const bad of [undefined, 4, 99, '5x', -3]) assert.equal((await solo.start({ n: bad })).n, DEFAULT_ROUNDS); // 題數亂填 → 預設
  // 同時送兩次正確答案（連點）：只有一次算數
  const both = await Promise.allSettled([0, 0].map(idx => solo.answer({ sessionId, idx, value: ans[0] })));
  assert.equal(both.filter(x => x.status === 'fulfilled').length, 1);
});

test('排行榜：依時間排序，名次正確，3 題和 5 題分開排', async () => {
  const lb = createLeaderboard({});
  assert.equal(await lb.submit({ name: 'A', rounds: 5, timeMs: 50000, wrong: 0, seed: 'S' }), 1);
  assert.equal(await lb.submit({ name: 'B', rounds: 5, timeMs: 30000, wrong: 0, seed: 'S' }), 1);
  assert.equal(await lb.submit({ name: 'C', rounds: 5, timeMs: 40000, wrong: 2, seed: 'S' }), 2);
  assert.equal(await lb.submit({ name: 'D', rounds: 3, timeMs: 45000, wrong: 0, seed: 'S' }), 1);
  assert.deepEqual((await lb.top(2, 5)).map(e => e.name), ['B', 'C']);
  assert.deepEqual((await lb.top(10, 3)).map(e => e.name), ['D']);
});

test('HTTP API：/api/solo/start、/api/solo/answer、/api/leaderboard', async () => {
  process.env.PORT = '0';
  delete process.env.VERCEL;
  const { server } = require('../server');
  await new Promise(r => (server.listening ? r() : server.once('listening', r)));
  const base = `http://localhost:${server.address().port}`;
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const start = await (await post('/api/solo/start', { name: '測試', n: 5 })).json();
    assert.equal(start.n, 5);
    assert.ok(start.sessionId && start.puzzle && start.puzzle.answer === undefined);
    const bad = await post('/api/solo/answer', { sessionId: start.sessionId, idx: 0, value: 'x' });
    assert.equal(bad.status, 400);
    assert.ok((await bad.json()).error);
    const broken = await fetch(base + '/api/solo/answer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
    assert.equal(broken.status, 400);
    assert.deepEqual(await broken.json(), { error: '請求格式錯誤' });
    const ok = await post('/api/solo/answer', { sessionId: start.sessionId, idx: 0, value: 999 });
    assert.equal(ok.status, 200);
    const lb = await fetch(base + '/api/leaderboard?n=5');
    assert.equal(lb.status, 200);
    assert.match(lb.headers.get('cache-control'), /s-maxage/);
    assert.deepEqual(await lb.json(), { store: 'memory', rounds: 5, entries: [] });
  } finally {
    server.close();
  }
});
