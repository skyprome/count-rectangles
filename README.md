# 數長方形

數出「格子裡數字總和」符合目標的長方形有幾個。題型參考《魔鬼的計謀》粉絲站的單人模式，共 10 種：

| 題型 | 說明 |
|---|---|
| 隨機數字 | 3×3～6×6，有空格 |
| 以上／以下 | 目標是「8 以上」「5 以下」 |
| 負數 | 正負混合，或 ±k 棋盤 |
| 全部同一個數字 | 等於在數「面積剛好 k 的長方形」；約 2 成是答案 0 的陷阱題 |
| 大多是空格 | 只有 2～4 個小數字 |
| 十字 | 7×7 或 9×9，四條臂各是同一個數字 |
| 之字形 | 幾排同數字的格子，中間只用一格接起來 |
| 外框 | 只有一圈格子，中間挖空 |
| 三位數 | 3×3 的三位數，目標是整百 |
| 分數 | 1/2、1/3、1/4，目標 1、1/2、3/2、2 |

房間設定可以選「全部題型」或「簡單九格（3×3）」。

線上版：https://count-rectangles.vercel.app（這個 repo 已連到 Vercel，push 到 `main` 就會自動部署）

## 規則

- 目標有三種：`7`（剛好等於）、`8 以上`、`5 以下`。
- 任何由格子組成的長方形都算，包含單一格；可以包含空格；重疊的分開算。
- 「空缺」（沒有格子的位置）不能跨過。
- 在板子上拖曳可以標記數過的長方形（只有自己看得到），有復原和全部清除。
- **多人**（2～15 人）：按「搶答」或空白鍵，10 秒內用數字鍵盤輸入答案。答案會公開；答錯的人這題不能再答，所有人都答錯就公布答案。先拿到設定分數的人獲勝。
- **單人**：最快答對 1、3 或 5 題（首頁下拉選單選）。答錯一次加 30 秒，同一題錯 3 次就失敗。成績進排行榜，不同題數分開排。
- 每組單人題目有「種子碼」，網址加 `?seed=種子碼` 就能挑戰同一組題目。
- 公布答案時可以逐一看每個長方形和算式，例如「第 1 列 第 1~2 欄 · 6 + 2 = 8」。

## 在自己電腦上跑（Windows PowerShell）

需要 Node.js 22 以上。

```powershell
npm install
npm start
```

打開 http://localhost:3000 。同一個 Wi‑Fi 的朋友可以連 `http://你的電腦IP:3000`。

## 多人模式放在 Vercel：用 Redis 共用房間資料

Vercel 是 Serverless：人多時會自動開好幾台機器，玩家可能被分到不同台。
如果房間只存在某一台機器的記憶體，另一台的玩家就會看到「找不到這個房間代碼」。

所以伺服器改成**無狀態**設計：

- **房間資料存在 Upstash Redis**（從 Vercel Marketplace 安裝，Free 方案，會自動設定 `REDIS_URL`）。每台機器讀寫的都是同一份。
- **跨機器廣播**：`@socket.io/redis-adapter` 透過 Redis 把訊息轉發給所有機器上的玩家。
- **搶答不會重複**：每個動作先對房間上鎖（`SET NX`），兩個人同時按也只有一個人搶到。
- **時間到的處理不靠單一機器的計時器**：任何動作都會先檢查是否已過期；前端看到時間到了也會送 `tick` 提醒伺服器。
- 房間 1 小時沒動作就由 Redis 自動刪除（TTL）。

沒有設定 `REDIS_URL` 時（例如自己電腦），會自動改用記憶體，不需要裝 Redis。
本機測試「兩台機器共用 Redis」：`REDIS_TEST_URL=redis://127.0.0.1:6379 npm test`。

## 單人排行賽：伺服器出題、計時，成績存 Supabase

| API | 說明 |
| --- | --- |
| `GET /api/config` | 給瀏覽器的登入設定（只有可公開的 publishable key） |
| `POST /api/solo/start` | `{ name, n: 1、3 或 5 }`。伺服器產生不公開的種子碼，開始時間存在 Redis（30 分鐘 TTL），回傳第 1 題（不含答案） |
| `POST /api/solo/answer` | 伺服器判斷對錯、累計罰時；全部答對就用伺服器的時間寫進排行榜 |
| `GET /api/leaderboard?n=3` | 該題數的前 20 名，Vercel CDN 快取 5 秒 |

- 排行榜存在 Supabase Postgres（建表：`supabase/schema.sql`）。RLS 只開放讀取，只有伺服器用 secret key 才能寫入。
- **登入**：Supabase Auth + Google。瀏覽器拿到 token 後放在 `Authorization` 標頭，由 `lib/auth.js` 驗證。訪客可以玩，但成績不上榜。
- 沒有設定 `SUPABASE_URL` 時改用記憶體，也不需要登入，本機不需要 Supabase 也能玩。
- 本機要接真的 Supabase／Redis：把 `.env.example` 複製成 `.env.local` 填好，再跑 `npm run dev`。

## CI/CD

- **CI**：開 PR 或推到 `main` 時，GitHub Actions（`.github/workflows/ci.yml`）會開一台新機器和一個 Redis 容器，跑全部測試。
- **CD**：Vercel 替每個 PR 產生 Preview 網址；合併進 `main` 後自動更新正式站。

## 監控

- **Sentry**（錯誤）：伺服器用 `lib/monitoring.js`，瀏覽器用 `public/monitor.js`。設定 `SENTRY_DSN` 才會啟用。
- **Vercel Analytics**（流量）：部署在 Vercel 上才會載入。
- 送出前會拿掉登入 token、cookie、玩家送出的內容和網址參數。
- 確認監控有在運作（正式站不開放）：伺服器端開 `/api/debug/error`，瀏覽器端開 `/?debug=error`。

## 壓力測試

Vercel 的 Hobby 方案[不允許壓力測試](https://vercel.com/kb/guide/what-s-vercel-s-policy-regarding-load-testing-deployments)，所以分成兩種：

- **壓力測試**（打自己的機器）：GitHub → Actions → **Load test** → Run workflow，結果在 Summary 頁面。本機要先安裝 k6，再跑 `node loadtest/run.js`。
- **線上延遲**（一次一個請求，等於正常瀏覽）：`node loadtest/probe.js https://你的網址`。

`loadtest/loadtest.js` 會同時開很多連線，請不要對 Vercel 執行，只用在 `http://localhost:3000`。

## 檔案

| 檔案 | 用途 |
| --- | --- |
| `public/puzzle.js` | 出題與計算答案（瀏覽器和伺服器共用） |
| `server.js` | 多人房間、搶答、計分（房間存 Redis 或記憶體）；答案只存在伺服器，結束才公布 |
| `public/` | 前端畫面 |
| `test/` | `npm test`：計數正確性（含 14 題參考站實測題）、各題型、種子碼、多人流程、兩台伺服器共用 Redis |
| `lib/` | 單人排行賽（`solo.js`）、排行榜（`leaderboard.js`）、Redis／記憶體存放（`kv.js`）、登入驗證（`auth.js`） |
| `supabase/schema.sql` | 排行榜資料表與 RLS 設定 |
| `loadtest/` | k6 壓力測試（`run.js`、`k6-solo.js`）、線上延遲量測（`probe.js`）、原本的多人連線測試（`loadtest.js`） |
