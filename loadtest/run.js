// 壓力測試：在自己的機器上開 N 台伺服器，用 k6 模擬不同人數，輸出比較表
// 用法：node loadtest/run.js   （需要先安裝 k6）
//   INSTANCES=1,3   比較 1 台和 3 台（超過 1 台需要 REDIS_URL，讓它們共用資料）
//   USERS=50,200    同時玩家數
//   DURATION=15s    每一組跑多久
'use strict';
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');
const list = (v, d) => (v || d).split(',').map(Number);
const INSTANCES = list(process.env.INSTANCES, process.env.REDIS_URL ? '1,3' : '1');
const USERS = list(process.env.USERS, '50,200,500,1000');
const DURATION = process.env.DURATION || '15s';
const K6 = process.env.K6 || 'k6';
const wait = ms => new Promise(r => setTimeout(r, ms));

if (Math.max(...INSTANCES) > 1 && !process.env.REDIS_URL) throw new Error('超過 1 台伺服器時要設定 REDIS_URL');

async function startServers(n) {
  const env = { ...process.env };
  // 絕對不要在壓力測試時碰到真的資料庫、Sentry
  for (const k of Object.keys(env)) if (/SUPABASE|SENTRY|^VERCEL/.test(k)) delete env[k];
  const servers = Array.from({ length: n }, (_, i) => {
    const port = 4300 + i;
    return { url: `http://127.0.0.1:${port}`, p: spawn(process.execPath, ['server.js'], { cwd: root, env: { ...env, PORT: String(port) }, stdio: 'ignore' }) };
  });
  for (const s of servers) {
    let up = false;
    for (let i = 0; i < 100 && !up; i++) { up = await fetch(`${s.url}/healthz`).then(r => r.ok, () => false); if (!up) await wait(50); }
    if (!up) throw new Error(`${s.url} 沒有啟動`);
  }
  return servers;
}

(async () => {
  const rows = [];
  for (const n of INSTANCES) {
    for (const users of USERS) {
      const servers = await startServers(n); // 每一組都用全新的伺服器，互不影響
      const out = path.join(os.tmpdir(), `k6-${process.pid}.json`);
      const r = spawnSync(K6, ['run', '--quiet', '--log-output=none', path.join(__dirname, 'k6-solo.js')], {
        stdio: ['ignore', 'ignore', 'inherit'],
        env: { ...process.env, TARGETS: servers.map(s => s.url).join(','), VUS: String(users), DURATION, OUT: out },
      });
      servers.forEach(s => s.p.kill());
      if (r.error) throw new Error(`k6 無法執行：${r.error.message}`);
      const m = JSON.parse(fs.readFileSync(out, 'utf8')).metrics;
      fs.unlinkSync(out);
      const ms = (name, stat) => Math.round(m[`http_req_duration${name}`].values[stat]);
      rows.push({
        instances: n, users, rps: Math.round(m.http_reqs.values.rate), requests: m.http_reqs.values.count,
        failedPct: +(m.http_req_failed.values.rate * 100).toFixed(2),
        p50: ms('', 'med'), p95: ms('', 'p(95)'), p99: ms('', 'p(99)'),
        startP95: ms('{name:start}', 'p(95)'), answerP95: ms('{name:answer}', 'p(95)'), leaderboardP95: ms('{name:leaderboard}', 'p(95)'),
      });
      console.error(`完成：${n} 台、${users} 人`);
    }
  }
  const table = [
    `環境：${os.cpus().length} 核 CPU、Node ${process.version}、資料放在${process.env.REDIS_URL ? ' Redis' : '記憶體'}，每組 ${DURATION}`, '',
    '| 伺服器 | 同時玩家 | 每秒請求 | 失敗率 | 延遲 p50 | p95 | p99 | 開局 p95 | 作答 p95 |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows.map(r => `| ${r.instances} 台 | ${r.users} | ${r.rps} | ${r.failedPct}% | ${r.p50} ms | ${r.p95} ms | ${r.p99} ms | ${r.startP95} ms | ${r.answerP95} ms |`),
  ].join('\n');
  console.log(table);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## 壓力測試結果\n\n${table}\n`);
  fs.writeFileSync(path.join(__dirname, 'k6-results.json'), JSON.stringify(rows, null, 2) + '\n');
})().catch(e => { console.error(e.message); process.exit(1); });
