/* 監控：瀏覽器的錯誤送到 Sentry、瀏覽次數送到 Vercel Analytics。要最先載入，才抓得到後面程式的錯誤 */
(() => {
  'use strict';
  // 固定版本 + SRI：CDN 上的檔案如果被改過，瀏覽器會拒絕執行
  const SDK = 'https://browser.sentry-cdn.com/11.29.0/bundle.min.js';
  const SDK_HASH = 'sha384-frLXAvCvwNIL0frtKTpL0aS6sK+t3J613xMrP+e7Az1+QpnjZBuwHwxYmB+lIpfu';

  // 網站設定（登入和監控共用，只抓一次）
  window.siteConfig = fetch('/api/config').then(res => {
    if (!res.ok) throw new Error('讀不到網站設定');
    return res.json();
  });

  // Sentry 載入完成之前發生的錯誤先記著
  const early = [];
  const onError = e => early.push(e.error || e.reason);
  addEventListener('error', onError);
  addEventListener('unhandledrejection', onError);

  const stripQuery = url => String(url || '').split('?')[0]; // 房間代碼、登入用的 code 不要送出去

  function startSentry(cfg) {
    const s = document.createElement('script');
    s.src = SDK;
    s.integrity = SDK_HASH;
    s.crossOrigin = 'anonymous';
    s.onload = () => {
      window.Sentry.init({
        dsn: cfg.sentryDsn,
        environment: cfg.environment,
        release: cfg.release || undefined,
        allowUrls: [location.origin], // 只收我們自己的程式，不收瀏覽器外掛的錯誤
        beforeBreadcrumb: b => (b.category === 'navigation' ? null : b),
        beforeSend(event) {
          if (event.request) event.request = { url: stripQuery(event.request.url) };
          return event;
        },
      });
      removeEventListener('error', onError);
      removeEventListener('unhandledrejection', onError);
      early.filter(Boolean).forEach(err => window.Sentry.captureException(err));
    };
    document.head.appendChild(s); // 被廣告阻擋器擋掉也沒關係，遊戲照常
  }

  function startAnalytics() {
    window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
    window.va('beforeSend', event => ({ ...event, url: stripQuery(event.url) }));
    const s = document.createElement('script');
    s.src = '/_vercel/insights/script.js'; // 由 Vercel 提供，只有部署在 Vercel 上才有
    s.defer = true;
    document.head.appendChild(s);
  }

  window.siteConfig.then(({ monitoring }) => {
    if (monitoring.sentryDsn) startSentry(monitoring);
    if (monitoring.analytics) startAnalytics();
    // Preview／本機：網址加 ?debug=error 會故意出錯，用來確認監控有在運作
    if (monitoring.environment !== 'production' && new URLSearchParams(location.search).get('debug') === 'error') {
      setTimeout(() => { throw new Error('測試：瀏覽器端的錯誤'); }, 0);
    }
  }).catch(() => { /* 監控壞掉不能影響遊戲 */ });
})();
