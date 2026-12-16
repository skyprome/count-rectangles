// 小型 key-value 存放處：有 Redis 就用 Redis，沒有就用記憶體（本機、測試）
// 存的值一律是 JSON 物件，每個 key 都有 TTL（秒），過期自動消失。
//
// update(key, ttlSec, fn)：同一個 key 同一時間只有一個 fn 在跑（Redis 用 SET NX 鎖），
//   fn 拿到目前的值（沒有就是 null），可以直接修改它；fn 正常結束後把值存回去。
//   fn 丟出錯誤時不會存檔，錯誤會往外丟。
'use strict';

const crypto = require('crypto');

function memoryKv() {
  const data = new Map(); // key → { v: JSON 字串, exp: 到期毫秒 }
  const chains = new Map();
  const read = key => {
    const e = data.get(key);
    if (!e) return null;
    if (Date.now() >= e.exp) { data.delete(key); return null; }
    return JSON.parse(e.v);
  };
  const write = (key, value, ttlSec) => data.set(key, { v: JSON.stringify(value), exp: Date.now() + ttlSec * 1000 });
  return {
    kind: 'memory',
    async get(key) { return read(key); },
    async set(key, value, ttlSec) { write(key, value, ttlSec); },
    async incr(key, ttlSec) {
      if (read(key) === null) write(key, 0, ttlSec); // 第一次：開一個新的時間窗
      const e = data.get(key);
      e.v = String(JSON.parse(e.v) + 1);
      return JSON.parse(e.v);
    },
    update(key, ttlSec, fn) {
      const run = (chains.get(key) || Promise.resolve()).then(async () => {
        const value = read(key);
        const result = await fn(value);
        if (value !== null) write(key, value, ttlSec);
        return result;
      });
      chains.set(key, run.catch(() => {}));
      return run;
    },
  };
}

function redisKv(db) {
  const UNLOCK = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  return {
    kind: 'redis',
    async get(key) {
      const raw = await db.get(key);
      return raw ? JSON.parse(raw) : null;
    },
    async set(key, value, ttlSec) {
      await db.set(key, JSON.stringify(value), 'EX', ttlSec);
    },
    // 固定時間窗計數（rate limiting 用）：第一次 INCR 時設定到期時間
    async incr(key, ttlSec) {
      const res = await db.multi().set(key, 0, 'EX', ttlSec, 'NX').incr(key).exec();
      return res[1][1];
    },
    async update(key, ttlSec, fn) {
      const lock = `lock:${key}`;
      const token = crypto.randomUUID();
      const deadline = Date.now() + 5000;
      while ((await db.set(lock, token, 'PX', 3000, 'NX')) !== 'OK') {
        if (Date.now() > deadline) throw new Error('忙碌中，請再試一次');
        await sleep(10 + Math.random() * 20);
      }
      try {
        const raw = await db.get(key);
        const value = raw ? JSON.parse(raw) : null;
        const result = await fn(value);
        if (value !== null) await db.set(key, JSON.stringify(value), 'EX', ttlSec);
        return result;
      } finally {
        db.eval(UNLOCK, 1, lock, token).catch(() => {});
      }
    },
  };
}

/** redis：ioredis 連線；沒有就用記憶體 */
function createKv(redis) {
  return redis ? redisKv(redis) : memoryKv();
}

module.exports = { createKv };
