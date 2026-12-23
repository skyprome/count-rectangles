# 專案說明：雲端運算期末專案

## 背景
這是一個已經透過 Vercel 部署的網頁小遊戲。雲端運算課程期末專案要以它為基礎，組員認為「只有 Vercel 靜態部署」太簡單，因此要透過「架構演進」的方式，逐步加入雲端功能，每個階段對應一個雲端觀念，最後做成期末報告與 demo。

- 期限：約剩幾週
- 語言：溝通與文件一律使用繁體中文
- 開發者是學生，報告 Q&A 需要自己能解釋架構，**所以每完成一個階段，請用繁體中文解釋：做了什麼、為什麼這樣選、對應哪個雲端觀念、有什麼替代方案**

## 架構演進計畫

### v1：現況（靜態託管 + CDN）
- 現有 Vercel 部署，作為起點
- 報告觀念：PaaS、CDN／edge、Git push 自動部署

### v2：加入後端（重點）
1. **排行榜**：遊戲結束後呼叫 Vercel Serverless Function（`/api/...`）寫入分數到託管資料庫
   - 候選：Supabase（Postgres + Auth 一站式）、Neon Postgres、Upstash Redis（sorted set 適合排行榜）
   - 傾向：Supabase，因為可同時處理登入
2. **登入**：Google 登入（Supabase Auth 或 Firebase Auth），分數綁定玩家
3. **防作弊與安全**：伺服器端驗證分數合理性、rate limiting
- 報告觀念：FaaS、BaaS、無狀態設計、cold start

### v3：維運（DevOps + 可觀測性）
1. **CI/CD**：GitHub Actions 跑測試 + Vercel Preview Deployment（每個 PR 自動產生預覽網址）
2. **監控**：Vercel Analytics、Sentry 錯誤追蹤
3. **壓力測試**：用 k6 模擬數百玩家同時送分，記錄延遲、cold start、錯誤率，產出可放進報告的數據

### 加分選項（視時間擇一）
- 同一遊戲部署到 AWS（S3 + CloudFront + Lambda + DynamoDB）並與 Vercel 比較成本、延遲、複雜度
- 即時排行榜（Supabase Realtime）
- Docker 容器化並部署到 Google Cloud Run
- Terraform（IaC）

### 報告需要的素材
- 每個元件屬於 IaaS／PaaS／FaaS／BaaS 的對照
- 免費額度與成本估算
- 責任共擔模型
- 架構圖（v1 → v2 → v3）

## 工作規則
- **第一步**：先閱讀整個 repo，說明現有技術棧與結構，並針對 v2 提出具體技術選擇，經我確認後再開始實作
- 金鑰與連線字串一律放在 `.env.local`，**絕對不要 commit**；確認 `.gitignore` 有涵蓋
- 需要註冊帳號、在 Vercel／Supabase 後台設定、授權 GitHub 的步驟，請列出清楚的操作步驟讓我自己做
- 每個階段開新 branch，小步 commit，commit message 清楚
- 不要改壞現有遊戲玩法；每次修改後告訴我怎麼在本機測試
- 新增的套件請說明用途

## 進度記錄
（每完成一項請在此更新）
- [x] 閱讀 repo，確認技術棧（2026-12-16；實際已是 Express + Socket.IO + Upstash Redis，不是純靜態）
- [x] v2-1 排行榜 API + 資料庫（2026-12-22 確認上線；Supabase Postgres，3 題／5 題分榜）
- [x] v2-2 登入（2026-12-22 於 Preview 驗證通過並合併；Supabase Auth + Google，訪客可玩但不上榜）
- [-] v2-3 分數驗證與 rate limiting（2026-12-22 決定不做：課堂專案不需要。伺服器出題、計時、判斷對錯已在 v2-1 完成；沒有 rate limiting）
- [x] v3-1 CI/CD（2026-12-22 PR #1 合併；main 有 ruleset，必須開 PR 且「測試」通過才能合併）
- [x] v3-2 監控（2026-12-23 PR #2 合併；Sentry 前後端都收到測試錯誤，另有 Vercel Analytics）
- [-] v3-3 k6 壓力測試與數據（2026-12-23 決定不做：課堂只有十幾人，Vercel Hobby 也不允許壓力測試。曾在本機單機測過，1,000 人同時玩 0% 失敗；腳本留在 branch `v3-3-loadtest`，未合併）
- [ ] 加分選項
