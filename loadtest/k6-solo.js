// k6 腳本：每個虛擬玩家不斷重複「開一局 3 題 → 真的把答案算出來作答 → 看排行榜」
// 不要直接拿來打 Vercel：Hobby 方案不允許壓力測試。請用 run.js 在自己的機器上跑。
import http from 'k6/http';
import { check, sleep } from 'k6';
import P from '../public/puzzle.js';

const TARGETS = (__ENV.TARGETS || 'http://localhost:3000').split(','); // 多台伺服器時輪流送
const JSON_HEADERS = { 'Content-Type': 'application/json' };

export const options = {
  vus: Number(__ENV.VUS || 10),
  duration: __ENV.DURATION || '15s',
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
  thresholds: { // 設定門檻，k6 才會分別統計這幾支 API
    'http_req_duration{name:start}': ['max>=0'],
    'http_req_duration{name:answer}': ['max>=0'],
    'http_req_duration{name:leaderboard}': ['max>=0'],
  },
};

let turn = __VU;
const target = () => TARGETS[turn++ % TARGETS.length]; // 每個請求都換一台，跟 Serverless 一樣不保證同一台
const post = (path, name, body) => http.post(target() + path, JSON.stringify(body), { headers: JSON_HEADERS, tags: { name } });
const think = () => sleep(0.5 + Math.random()); // 平均想 1 秒（比真人快很多，等於更嚴格）

export default function () {
  if (__ITER === 0) sleep(Math.random() * 2); // 陸續進場：所有人在同一毫秒連線並不真實，會誤判成伺服器故障
  const start = post('/api/solo/start', 'start', { name: `VU${__VU}`, n: 3 });
  if (!check(start, { '開局成功': r => r.status === 200 })) return think();
  const { sessionId, puzzle } = start.json();
  let p = puzzle;
  for (let idx = 0; idx < 3; idx++) {
    think();
    const value = P.findRectangles(p.cells, p.target, p.op).length;
    const res = post('/api/solo/answer', 'answer', { sessionId, idx, value });
    if (!check(res, { '答對': r => r.status === 200 && r.json().ok === true })) return;
    p = res.json().puzzle;
  }
  const lb = http.get(`${target()}/api/leaderboard?n=3`, { tags: { name: 'leaderboard' } });
  check(lb, { '排行榜成功': r => r.status === 200 });
}

export function handleSummary(data) {
  return { [__ENV.OUT || 'k6-result.json']: JSON.stringify(data) };
}
