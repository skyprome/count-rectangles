// 模擬 Vercel 的情況：兩台伺服器共用同一個 Redis，玩家被分到不同台。
// 需要本機 Redis：REDIS_TEST_URL=redis://127.0.0.1:6379 npm test
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { io: connect } = require('socket.io-client');

const URL = process.env.REDIS_TEST_URL;
const wait = ms => new Promise(r => setTimeout(r, ms));

function startServer(port) {
  const env = { ...process.env, REDIS_URL: URL, PORT: String(port) };
  delete env.VERCEL;
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: 'ignore' });
  return p;
}
const clients = [];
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

test('兩台伺服器共用 Redis：跨機器加入、廣播、搶答只有一人成功、時間到自動處理', { skip: !URL && '沒有設定 REDIS_TEST_URL' }, async () => {
  const s1 = startServer(4201);
  const s2 = startServer(4202);
  await wait(1200);
  const A = 'http://localhost:4201';
  const B = 'http://localhost:4202';
  const Redis = require('ioredis');
  const db = new Redis(URL);
  let roomKey = null;
  // 只比較增減，不假設這個 Redis 裡沒有別人的房間
  const count = async url => (await (await fetch(`${url}/api/stats`)).json()).rooms;
  try {
    const before = await count(A);
    const a = client(A);
    a.emit('join', { create: true, name: 'Alice', playerId: 'ra' });
    await wait(300);
    const code = a.last().code;
    roomKey = `room:${code}`;
    const aInst = a.last().instance;

    // Bob、Cara 連到「另一台」機器，用代碼加入
    const b = client(B);
    b.emit('join', { code, name: 'Bob', playerId: 'rb' });
    const c = client(B);
    c.emit('join', { code, name: 'Cara', playerId: 'rc' });
    await wait(400);
    assert.deepStrictEqual(b.errors, [], '另一台機器也找得到這個房間');
    assert.notStrictEqual(b.last().instance, aInst, '確實在不同機器');
    assert.strictEqual(a.last().players.length, 3, 'Alice 那台也看到另外兩人（跨機器廣播）');
    for (const s of [a, b, c]) assert.deepStrictEqual(s.order.slice(0, 2), ['joined', 'state'], 'joined 要比 state 先送');

    assert.strictEqual(await count(B), before + 1, '另一台機器的房間數也包含這間');
    assert.ok(await db.ttl(roomKey) > 600, '有人在線：保留 1 小時');

    a.emit('settings', { roundSeconds: 30 });
    a.emit('start');
    await wait(400);
    assert.strictEqual(b.last().phase, 'playing');

    // 兩台機器上的人「同時」按搶答 → 只能有一個人搶到
    b.emit('buzz');
    a.emit('buzz');
    c.emit('buzz');
    await wait(500);
    const buzz = a.last().round.buzz;
    assert.ok(buzz, '有人搶到');
    assert.deepStrictEqual(b.last().round.buzz, buzz, '兩台機器看到的是同一個人');
    const buzzLogs = a.last().log.filter(l => l.type === 'buzz');
    assert.strictEqual(buzzLogs.length, 1, '只有一個人搶答成功');

    // 搶到的人 10 秒不作答 → 自動判定答錯（由伺服器的提醒或前端 tick 觸發）
    await wait(10800);
    const st = c.last();
    assert.strictEqual(st.round.buzz, null);
    assert.deepStrictEqual(st.round.out, [buzz.playerId]);

    // 斷線重連到另一台機器，身分還在
    b.disconnect();
    await wait(300);
    const b2 = client(A);
    b2.emit('join', { code, playerId: 'rb' });
    await wait(400);
    assert.deepStrictEqual(b2.errors, []);
    assert.strictEqual(b2.last().players.find(p => p.id === 'rb').connected, true);

    // 全部斷線：不列入房間數、只再保留 10 分鐘，但仍可接回原本的遊戲
    [a, b2, c].forEach(s => s.disconnect());
    await wait(400);
    assert.strictEqual(await count(B), before);
    const ttl = await db.ttl(roomKey);
    assert.ok(ttl > 0 && ttl <= 600, `沒人在線的保留時間：${ttl} 秒`);
    const back = client(B);
    back.emit('join', { code, playerId: 'ra' });
    await wait(400);
    assert.deepStrictEqual([back.errors, back.last().roundNo], [[], 1]);
    assert.strictEqual(await count(A), before + 1);
    assert.ok(await db.ttl(roomKey) > 600, '有人回來：恢復成 1 小時');
  } finally {
    clients.forEach(s => s.disconnect()); // 測試失敗時也要關掉連線，否則程式不會結束
    await wait(200);
    if (roomKey) await db.del(roomKey); // 只刪這個測試自己建立的房間
    db.disconnect();
    s1.kill();
    s2.kill();
  }
});

test('單人排行賽跨機器：在 A 開局、在 B 作答；同時送到兩台只算一次', { skip: !URL && '沒有設定 REDIS_TEST_URL' }, async () => {
  const Redis = require('ioredis');
  const { generateSet } = require('../public/puzzle');
  const db = new Redis(URL);
  const servers = [startServer(4203), startServer(4204)];
  const [A, B] = ['http://localhost:4203', 'http://localhost:4204'];
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let sessionId = null;
  try {
    for (const url of [A, B]) {
      let up = false;
      for (let i = 0; i < 50 && !up; i++) { up = await fetch(`${url}/healthz`).then(r => r.ok, () => false); if (!up) await wait(100); }
      assert.ok(up, `${url} 沒有啟動`);
    }
    ({ sessionId } = await (await post(`${A}/api/solo/start`, { name: '測試', n: 3 })).json());
    const { seed } = JSON.parse(await db.get(`solo:${sessionId}`));
    const [first, second] = generateSet(seed, 3, 'mixed').map(p => p.answer);

    const res = await post(`${B}/api/solo/answer`, { sessionId, idx: 0, value: first });
    assert.strictEqual((await res.json()).idx, 1);

    const both = await Promise.all([A, B].map(url => post(`${url}/api/solo/answer`, { sessionId, idx: 1, value: second })));
    assert.deepStrictEqual(both.map(r => r.status).sort(), [200, 409]);
  } finally {
    servers.forEach(p => p.kill());
    if (sessionId) await db.del(`solo:${sessionId}`); // 只刪這個測試自己建立的資料
    db.disconnect();
  }
});
