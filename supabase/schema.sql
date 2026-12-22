-- 數長方形：排行榜資料表
-- 在 Supabase 後台 → SQL Editor 貼上整段執行一次即可（重複執行也不會出錯）

create table if not exists public.scores (
  id          bigint generated always as identity primary key,
  user_id     uuid references auth.users (id) on delete cascade,  -- v2-2 登入後才會有值
  name        text not null check (char_length(name) between 1 and 12),
  time_ms     integer not null check (time_ms > 0),              -- 伺服器量的總時間（含罰時）
  wrong_count smallint not null default 0 check (wrong_count >= 0),
  seed        text not null,                                     -- 這局的種子碼（可重現題目）
  created_at  timestamptz not null default now()
);

-- 一局幾題（1、3 或 5），排行榜依題數分開排
-- 用 add column if not exists：舊版已經建好表的人，重新執行這整段也會補上這個欄位
alter table public.scores add column if not exists rounds smallint not null default 5;
alter table public.scores drop constraint if exists scores_rounds_check;
alter table public.scores add constraint scores_rounds_check check (rounds in (1, 3, 5));

drop index if exists scores_time_idx;
create index if not exists scores_rounds_time_idx on public.scores (rounds, time_ms, created_at);

-- RLS（Row Level Security）：資料庫自己把關「誰能讀、誰能寫」
alter table public.scores enable row level security;

-- 所有人都能讀排行榜
drop policy if exists "scores are public" on public.scores;
create policy "scores are public" on public.scores for select using (true);

-- 刻意「不」建立 insert / update / delete 的 policy：
-- 用瀏覽器的 publishable（anon）key 一律寫不進去，
-- 只有伺服器用 secret key（會略過 RLS）才能寫入 → 成績只能透過我們的 API 產生。
