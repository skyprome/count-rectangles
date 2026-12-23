// 開一個假的 Sentry 收錯誤，確認真的有送出，而且不含敏感資料
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const zlib = require('node:zlib');
const path = require('node:path');
const { spawn } = require('node:child_process');

const wait = ms => new Promise(r => setTimeout(r, ms));

async function withServer(env, fn) {
  const received = [];
  const sentry = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c)).on('end', () => {
      const body = Buffer.concat(chunks);
      received.push((req.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(body) : body).toString());
      res.end('{}');
    });
  });
  await new Promise(r => sentry.listen(0, r));
  const port = 4200 + Math.floor(Math.random() * 50) + 50;
  const base = { ...process.env, PORT: String(port), SENTRY_DSN: `http://key@127.0.0.1:${sentry.address().port}/1` };
  for (const k of ['VERCEL', 'REDIS_URL', 'KV_URL', 'SUPABASE_URL']) delete base[k];
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...base, ...env }, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  try {
    let up = false;
    for (let i = 0; i < 100 && !up; i++) { up = await fetch(`${url}/healthz`).then(r => r.ok, () => false); if (!up) await wait(50); }
    assert.ok(up, '伺服器沒有啟動');
    await fn(url, () => received.filter(x => x.includes('"exception"')));
  } finally {
    p.kill();
    sentry.close();
    sentry.closeAllConnections();
  }
}

test('監控：伺服器錯誤會送到 Sentry，不含 token、cookie、網址參數；重複的不重送', async () => {
  await withServer({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_SHA: 'abc123' }, async (url, events) => {
    const hit = () => fetch(`${url}/api/debug/error?room=SECRETROOM`, { headers: { Authorization: 'Bearer SECRETTOKEN', Cookie: 'c=SECRETCOOKIE' } });
    const res = await hit();
    assert.strictEqual(res.status, 500);
    assert.deepStrictEqual(await res.json(), { error: '伺服器錯誤，請再試一次' }); // 玩家看不到細節
    assert.strictEqual(events().length, 1, '回應之前就要送出');
    await hit();
    assert.strictEqual(events().length, 1, '一分鐘內同樣的錯誤只送一次');
    assert.match(events()[0], /測試：伺服器端的錯誤/);
    assert.match(events()[0], /"environment":"preview"/);
    assert.match(events()[0], /"release":"abc123"/);
    assert.doesNotMatch(events()[0], /SECRET/);
    // 玩家輸入錯誤（4xx）不算系統錯誤
    await fetch(`${url}/api/solo/answer`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.strictEqual(events().length, 1);
  });
});

test('監控：正式站沒有測試錯誤的網址', async () => {
  await withServer({ VERCEL_ENV: 'production' }, async url => {
    assert.strictEqual((await fetch(`${url}/api/debug/error`)).status, 404);
  });
});
