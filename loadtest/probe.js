// 量測線上網站的延遲：一次只送一個請求、每秒最多一個，等於一個人正常瀏覽，不是壓力測試
// 用法：node loadtest/probe.js https://你的網址
'use strict';
const base = String(process.argv[2] || '').replace(/\/+$/, '');
if (!/^https?:\/\//.test(base)) { console.error('用法：node loadtest/probe.js https://你的網址'); process.exit(1); }
const N = 10;
const wait = ms => new Promise(r => setTimeout(r, ms));
const pick = (a, p) => Math.round([...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))]);

async function hit(path, body) {
  const t = performance.now();
  const res = await fetch(base + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const text = await res.text();
  return { ms: performance.now() - t, status: res.status, cache: res.headers.get('x-vercel-cache') || '-', id: res.headers.get('x-vercel-id') || '', text };
}

(async () => {
  // 第一個請求：如果網站閒置了一陣子，這裡會包含 cold start（uptimeSec 很小就代表剛開機）
  const first = await hit('/api/stats');
  if (first.status !== 200) throw new Error(`網站回應 ${first.status}，請確認是正式網址（Preview 需要登入）`);
  const { uptimeSec } = JSON.parse(first.text);
  console.log(`第一個請求：${Math.round(first.ms)} ms，這台機器已開機 ${uptimeSec} 秒${uptimeSec <= 3 ? '（cold start）' : '（不是 cold start，閒置久一點再測）'}`);
  console.log(`經過的機房：${first.id.split('::').slice(0, -1).join(' → ') || '不明'}（第一個是離你最近的 CDN，最後一個是執行 Function 的地方）\n`);
  const cases = [
    ['靜態檔案（CDN）', () => hit('/style.css')],
    ['排行榜（CDN 快取 5 秒）', () => hit('/api/leaderboard?n=3')],
    ['Function（不碰資料庫）', () => hit('/api/config')],
    ['Function + Redis（開局）', () => hit('/api/solo/start', { name: '量測', n: 1 })],
    ['Function + Supabase（排行榜，避開快取）', i => hit(`/api/leaderboard?n=3&probe=${Date.now()}${i}`)],
  ];
  console.log('| 項目 | p50 | 最慢 | 失敗 | 快取狀態 |\n|---|---|---|---|---|');
  for (const [name, fn] of cases) {
    const rs = [];
    for (let i = 0; i < N; i++) { rs.push(await fn(i)); await wait(1000); }
    const ms = rs.map(r => r.ms);
    const cache = Object.entries(rs.reduce((a, r) => ((a[r.cache] = (a[r.cache] || 0) + 1), a), {})).map(([k, v]) => `${k}×${v}`).join(' ');
    console.log(`| ${name} | ${pick(ms, 0.5)} ms | ${pick(ms, 1)} ms | ${rs.filter(r => r.status !== 200).length} | ${cache} |`);
  }
})().catch(e => { console.error(e.message); process.exit(1); });
