// 錯誤監控：把伺服器的錯誤送到 Sentry（設定 SENTRY_DSN 才會啟用；沒有就只印在 log）
//
// 為什麼不只看 log？Vercel 的 log 只保留很短的時間，而且要自己去翻。
// Sentry 會把同樣的錯誤歸在一起、記錄發生次數和版本，並主動寄信通知。
'use strict';

const DSN = process.env.SENTRY_DSN || '';
const ENVIRONMENT = process.env.VERCEL_ENV || 'development'; // production | preview | development
const RELEASE = process.env.VERCEL_GIT_COMMIT_SHA || undefined; // 是哪個 commit 出的錯
const REPEAT_MS = 60 * 1000;

let Sentry = null;
if (DSN) {
  Sentry = require('@sentry/node'); // 有設定才載入，不拖慢本機和測試的啟動
  Sentry.init({
    dsn: DSN,
    environment: ENVIRONMENT,
    release: RELEASE,
    beforeSend(event) {
      // 不要把登入 token、cookie、玩家送出的內容傳給第三方
      if (event.request) event.request = { method: event.request.method, url: String(event.request.url || '').split('?')[0] };
      return event;
    },
  });
}

const lastSent = new Map(); // 「哪裡 + 訊息」→ 上次送出的時間

/**
 * 回報一個錯誤。where：在哪裡發生的，例如 'leaderboard'
 * 在 HTTP 請求裡要 await：Vercel 回應送出後可能馬上凍結這台機器，沒送完的錯誤就會遺失。
 */
async function report(where, error) {
  const err = error instanceof Error ? error : new Error(String((error && error.message) || error));
  console.error(`[${where}]`, err.message);
  if (!Sentry) return;
  // 同一個錯誤一分鐘最多送一次：例如 Redis 斷線會一直重試，不要把免費額度用光
  const key = `${where}|${err.message}`;
  if (Date.now() - (lastSent.get(key) || 0) < REPEAT_MS) return;
  if (lastSent.size > 200) lastSent.clear();
  lastSent.set(key, Date.now());
  Sentry.captureException(err, { tags: { where } });
  await Sentry.flush(2000).catch(() => {});
}

/** 給瀏覽器的監控設定（DSN 可以公開，它只能寄錯誤進去，不能讀資料） */
const publicConfig = { sentryDsn: DSN || null, environment: ENVIRONMENT, release: RELEASE || null, analytics: Boolean(process.env.VERCEL) };

module.exports = { report, publicConfig, isProduction: ENVIRONMENT === 'production' };
