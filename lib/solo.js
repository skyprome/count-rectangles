// 單人排行賽：由伺服器出題、判斷對錯、計時
//
// 為什麼要伺服器來做？原本單人模式的題目和答案都在瀏覽器裡算，
// 時間也是瀏覽器自己量的，想作弊的人可以直接算出答案、或亂填時間。
// 排行賽改成：
//   1. 伺服器產生「不公開」的種子碼，開始時間記在伺服器（Redis，30 分鐘 TTL）
//   2. 一次只給一題，而且不附答案
//   3. 伺服器判斷對錯、累計罰時
//   4. 全部答對時，用「伺服器量的時間」寫進排行榜（瀏覽器根本不送時間）
'use strict';

const crypto = require('crypto');
const { generateSet } = require('../public/puzzle');
const { report } = require('./monitoring');

const ROUND_OPTIONS = [1, 3, 5]; // 一局幾題（排行榜也依題數分開排）
const DEFAULT_ROUNDS = 3;
const PENALTY_MS = 30000;
const MAX_WRONG = 3;
const SESSION_TTL_SEC = 30 * 60;

const httpError = (status, message) => Object.assign(new Error(message), { status });
const cleanName = s => String(s || '').trim().slice(0, 12) || '玩家';
/** 題數只接受 1、3、5，其他值（沒給、亂填）一律當預設 */
const cleanRounds = n => (ROUND_OPTIONS.includes(Number(n)) ? Number(n) : DEFAULT_ROUNDS);

/** 給瀏覽器看的題目：拿掉答案和解答長方形 */
function publicPuzzle(p) {
  return { type: p.type, typeLabel: p.typeLabel, cells: p.cells, labels: p.labels, scale: p.scale, target: p.target, op: p.op, label: p.label };
}

// 同一組種子碼會產生同一組題目，所以不必把題目存進 Redis，需要時重新產生即可
const puzzleAt = (seed, idx) => generateSet(seed, idx + 1, 'mixed')[idx];

/** requireLogin：true 時，只有登入的玩家成績才會進排行榜（訪客仍然可以玩） */
function createSolo({ kv, leaderboard, requireLogin = false, now = () => Date.now() }) {
  const key = id => `solo:${id}`;

  // user 是伺服器驗證過的登入者（訪客是 null），不能從瀏覽器送來的內容取得
  async function start({ name, n } = {}, user = null) {
    const sessionId = crypto.randomUUID();
    const seed = crypto.randomBytes(8).toString('hex').toUpperCase(); // 只存在伺服器，結束才公開
    const rounds = cleanRounds(n);
    const session = { seed, name: cleanName(name), userId: user ? user.id : null, n: rounds, idx: 0, wrong: 0, wrongTotal: 0, penalty: 0, startAt: now(), state: 'playing' };
    await kv.set(key(sessionId), session, SESSION_TTL_SEC);
    return { sessionId, n: rounds, counted: Boolean(user) || !requireLogin, idx: 0, puzzle: publicPuzzle(puzzleAt(seed, 0)) };
  }

  async function answer({ sessionId, idx, value } = {}) {
    if (typeof sessionId !== 'string' || !/^[0-9a-f-]{36}$/.test(sessionId)) throw httpError(400, '缺少或錯誤的 sessionId');
    const n = typeof value === 'number' ? value : NaN; // 不接受字串，避免 "" 被轉成 0
    if (!Number.isInteger(n) || n < 0 || n > 999) throw httpError(400, '請輸入 0～999 的整數');

    let finished = null;
    const result = await kv.update(key(sessionId), SESSION_TTL_SEC, s => {
      if (!s) throw httpError(404, '這局已經過期，請重新開始');
      if (s.state !== 'playing') throw httpError(409, '這局已經結束了');
      if (idx !== s.idx) throw httpError(409, '題號不符（可能重複送出）');
      const p = puzzleAt(s.seed, s.idx);

      if (n === p.answer) {
        s.idx += 1;
        s.wrong = 0;
        if (s.idx >= s.n) {
          s.state = 'done';
          s.timeMs = now() - s.startAt + s.penalty;
          finished = { ...s };
          return { ok: true, answer: p.answer, done: true, timeMs: s.timeMs, penalty: s.penalty, seed: s.seed };
        }
        return { ok: true, answer: p.answer, idx: s.idx, penalty: s.penalty, puzzle: publicPuzzle(puzzleAt(s.seed, s.idx)) };
      }

      s.wrong += 1;
      s.wrongTotal += 1;
      s.penalty += PENALTY_MS;
      if (s.wrong >= MAX_WRONG) {
        s.state = 'fail';
        return { ok: false, failed: true, wrong: s.wrong, penalty: s.penalty, answer: p.answer, rects: p.rects, seed: s.seed };
      }
      return { ok: false, wrong: s.wrong, penalty: s.penalty };
    });

    // 鎖已經放開後才寫資料庫（寫入比較慢，不要卡住這局）
    if (finished && requireLogin && !finished.userId) {
      result.guest = true; // 訪客：不寫進排行榜
    } else if (finished) {
      try {
        result.rank = await leaderboard.submit({ name: finished.name, userId: finished.userId, rounds: finished.n, timeMs: finished.timeMs, wrong: finished.wrongTotal, seed: finished.seed });
      } catch (e) {
        await report('leaderboard', e);
        result.rankError = '成績沒有存進排行榜（資料庫暫時有問題）';
      }
    }
    return result;
  }

  return { start, answer };
}

module.exports = { createSolo, publicPuzzle, cleanRounds, ROUND_OPTIONS, DEFAULT_ROUNDS, PENALTY_MS };
