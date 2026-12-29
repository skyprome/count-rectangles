'use strict';
process.env.PORT = '0';
delete process.env.VERCEL;
const test = require('node:test');
const assert = require('node:assert');
const { io: connect } = require('socket.io-client');
const { server, rooms } = require('../server');

const wait = ms => new Promise(r => setTimeout(r, ms));
function client(url) {
  const s = connect(url, { forceNew: true, transports: ['websocket'] });
  clients.push(s);
  s.states = [];
  s.errors = [];
  s.on('state', st => s.states.push(st));
  s.on('errorMsg', m => s.errors.push(m));
  s.last = () => s.states[s.states.length - 1];
  s.order = [];
  s.on('joined', () => s.order.push('joined'));
  s.on('state', () => s.order.push('state'));
  return s;
}

const clients = [];
test.after(() => { clients.forEach(s => s.disconnect()); server.close(); }); // 失敗時也能結束

test('多人流程（參考站規則）', async () => {
  await new Promise(r => (server.listening ? r() : server.once('listening', r)));
  const url = `http://localhost:${server.address().port}`;

  const a = client(url);
  a.emit('join', { create: true, name: 'Alice', playerId: 'pa' });
  await wait(150);
  const code = a.last().code;
  const b = client(url);
  b.emit('join', { code, name: 'Bob', playerId: 'pb' });
  const c = client(url);
  c.emit('join', { code, name: 'Cara', playerId: 'pc' });
  await wait(150);
  assert.strictEqual(a.last().players.length, 3);
  // 前端收到 joined 才進入多人模式，所以 joined 一定要比第一份 state 先到
  for (const s of [a, b, c]) assert.deepStrictEqual(s.order.slice(0, 2), ['joined', 'state'], 'joined 要比 state 先送');
  assert.notStrictEqual(a.last().players[0].color, a.last().players[1].color, '每人不同顏色');

  a.emit('settings', { winScore: 2 });
  a.emit('start');
  await wait(150);
  let st = b.last();
  assert.strictEqual(st.phase, 'playing');
  assert.ok(st.round.labels.length >= 3 && st.round.labels.length === st.round.cells.length);
  assert.ok(st.round.label && st.round.typeLabel);
  assert.strictEqual(st.round.answer, undefined, '不能洩漏答案');
  let ans = rooms.get(code).round.puzzle.answer;

  // Bob 答錯 → 答案公開，這題不能再搶
  b.emit('buzz');
  await wait(80);
  b.emit('answer', ans + 1);
  await wait(100);
  st = a.last();
  assert.deepStrictEqual(st.round.out, ['pb']);
  assert.deepStrictEqual(st.round.guesses, [{ playerId: 'pb', value: ans + 1, ok: false }]);
  b.emit('buzz');
  await wait(100);
  assert.strictEqual(a.last().round.buzz, null, '答錯的人這題不能再搶答');

  // Cara 也答錯、Alice 也答錯 → 全員答錯，自動公布
  c.emit('buzz'); await wait(80); c.emit('answer', ans + 2); await wait(100);
  assert.strictEqual(a.last().phase, 'playing');
  a.emit('buzz'); await wait(80); a.emit('answer', ans + 3); await wait(150);
  st = c.last();
  assert.strictEqual(st.phase, 'reveal');
  assert.strictEqual(st.round.answer, ans);
  assert.strictEqual(st.round.rects.length, ans);

  // 下一題：Alice 答對兩次 → 獲勝
  for (let k = 0; k < 2; k++) {
    a.emit('next');
    await wait(150);
    assert.strictEqual(a.last().phase, 'playing');
    assert.deepStrictEqual(a.last().round.out, [], '新的一題大家都可以答');
    ans = rooms.get(code).round.puzzle.answer;
    a.emit('buzz'); await wait(80); a.emit('answer', String(ans)); await wait(150);
  }
  st = b.last();
  assert.strictEqual(st.phase, 'over');
  assert.strictEqual(st.players.find(p => p.id === 'pa').score, 2);

  // 重連保留身分
  b.disconnect();
  await wait(100);
  const b2 = client(url);
  b2.emit('join', { code, playerId: 'pb' });
  await wait(150);
  assert.strictEqual(b2.last().players.find(p => p.id === 'pb').connected, true);

  // 找不到房間
  const d = client(url);
  d.emit('join', { code: 'ZZZZ', name: 'D', playerId: 'pd' });
  await wait(100);
  assert.deepStrictEqual(d.errors, ['找不到這個房間代碼']);

  [a, b2, c, d].forEach(s => s.disconnect());
});

test('一間房最多 15 人，每人顏色都不同，第 16 人進不去', async () => {
  await new Promise(r => (server.listening ? r() : server.once('listening', r)));
  const url = `http://localhost:${server.address().port}`;
  const host = client(url);
  host.emit('join', { create: true, name: 'P0', playerId: 'm0' });
  await wait(200);
  const code = host.last().code;
  for (let i = 1; i < 15; i++) client(url).emit('join', { code, name: `P${i}`, playerId: `m${i}` });
  await wait(600);
  const st = host.last();
  assert.strictEqual(st.players.length, 15);
  assert.strictEqual(st.maxPlayers, 15);
  assert.strictEqual(new Set(st.players.map(p => p.color)).size, 15, '15 個人 15 種顏色');
  const extra = client(url);
  extra.emit('join', { code, name: 'P15', playerId: 'm15' });
  await wait(200);
  assert.deepStrictEqual(extra.errors, ['房間已滿（最多 15 人）']);
});

test('大家都主動離開後重新進房：回到大廳、題數歸零；還有人在玩時則接回原本的題數', async () => {
  await new Promise(r => (server.listening ? r() : server.once('listening', r)));
  const url = `http://localhost:${server.address().port}`;
  const a = client(url);
  a.emit('join', { create: true, name: 'A', playerId: 'ra' });
  await wait(200);
  const code = a.last().code;
  const b = client(url);
  b.emit('join', { code, name: 'B', playerId: 'rb' });
  await wait(150);
  a.emit('start'); await wait(100);
  a.emit('skip'); await wait(100);
  a.emit('next'); await wait(150);
  assert.strictEqual(a.last().roundNo, 2);

  // B 離開、A 還在玩 → B 回來接上第 2 題
  b.emit('leave'); await wait(100);
  b.emit('join', { code, name: 'B', playerId: 'rb' }); await wait(150);
  assert.deepStrictEqual([b.last().phase, b.last().roundNo], ['playing', 2]);

  // 兩個人都離開 → 房間重置
  a.emit('leave'); await wait(100);
  b.emit('leave'); await wait(100);
  b.emit('join', { code, name: 'B', playerId: 'rb' }); await wait(150);
  const st = b.last();
  assert.deepStrictEqual([st.phase, st.roundNo, st.round], ['lobby', 0, null]);
  assert.deepStrictEqual(st.players.map(p => [p.id, p.score]), [['rb', 0]]);
  assert.strictEqual(st.hostId, 'rb');
});

test('房間數只算有人在線的房間：建立後 +1，全部離開或斷線後歸零，同代碼仍可重新加入', async () => {
  await new Promise(r => (server.listening ? r() : server.once('listening', r)));
  const url = `http://localhost:${server.address().port}`;
  const count = async () => (await (await fetch(`${url}/api/stats`)).json()).rooms;
  clients.forEach(s => s.disconnect()); // 前面測試留下的玩家全部離線
  await wait(200);
  assert.strictEqual(await count(), 0, '全部斷線（關掉分頁）後不列入');

  const a = client(url);
  a.emit('join', { create: true, name: 'A', playerId: 'sa' });
  await wait(200);
  const code = a.last().code;
  const b = client(url);
  b.emit('join', { code, name: 'B', playerId: 'sb' });
  await wait(150);
  assert.strictEqual(await count(), 1, '兩個人在同一間房，只算一間');

  a.emit('leave'); await wait(100);
  assert.strictEqual(await count(), 1, '還有人在線');
  b.emit('leave'); await wait(100);
  assert.strictEqual(await count(), 0, '大家都離開');

  b.emit('join', { code, name: 'B', playerId: 'sb' }); await wait(150);
  assert.deepStrictEqual([b.last().code, b.last().phase], [code, 'lobby']);
  assert.strictEqual(await count(), 1, '有人回來就重新列入');
});

test('favicon：.svg 和 .ico 都拿得到，Content-Type 正確', async () => {
  await new Promise(r => (server.listening ? r() : server.once('listening', r)));
  const url = `http://localhost:${server.address().port}`;
  for (const [file, type] of [['favicon.svg', /^image\/svg\+xml/], ['favicon.ico', /^image\/(x-icon|vnd\.microsoft\.icon)/]]) {
    const res = await fetch(`${url}/${file}`);
    assert.strictEqual(res.status, 200, file);
    assert.match(res.headers.get('content-type'), type);
  }
});
