# 國考讀書夥伴

兩個人、不同考科，每天用一張小卡互相回報讀書進度，週末一起寫週回顧，還可以拍照問 AI。

- **網頁**：放在 GitHub Pages（免費）
- **資料庫、登入、照片**：Supabase（免費方案就夠兩個人用）
- **問 AI**：用你自己的 Claude API Key，Key 只存在 Supabase，不會出現在網頁或 GitHub 上

---

## 一、你需要準備的帳號

1. **GitHub** 帳號
2. **Supabase** 帳號：https://supabase.com
3. **Claude API Key**：到 https://console.anthropic.com 建立 API Key，並先儲值

---

## 二、設定 Supabase（約 10 分鐘）

### 1. 建立專案
登入 Supabase → **New project**。Region 建議選 **Northeast Asia (Tokyo)** 或 **Southeast Asia (Singapore)**，速度比較快。

### 2. 建立資料表與權限
左側 **SQL Editor** → **New query**，把 `supabase/migrations/001_init.sql` **整份**貼上，按 **Run**。

> 如果你在「一張照片」的舊版就已經跑過 `001_init.sql`，再多跑一次 `002_multi_photos.sql` 就好；全新安裝不用跑。

> 想要週日晚上自動結算飲料賭約：先到 **Database → Extensions** 開啟 `pg_cron`，再執行一次上面的 SQL。
> 沒開也沒關係，打開「週回顧」時會自動補結算。

### 3. 登入設定
**Authentication → Sign In / Providers → Email**：
- 想註冊完直接能用：關掉 **Confirm email**（只有你們兩個人用，比較方便）
- 想保留 email 驗證：到 **Authentication → URL Configuration**，把 **Site URL** 設成你的 GitHub Pages 網址（第三步會拿到）

### 4. 部署「問 AI」功能（Edge Function）
**方法 A：在網頁後台操作（不用裝任何東西）**
1. 左側 **Edge Functions** → **Deploy a new function** → **Via Editor**
2. 名稱填 `ask-claude`
3. 把 `supabase/functions/ask-claude/index.ts` 整份貼上 → **Deploy**

**方法 B：用指令（需要 Node.js）**
```bash
npx supabase login
npx supabase link --project-ref 你的專案ID
npx supabase functions deploy ask-claude
```

### 5. 存放你的 Claude API Key
左側 **Edge Functions → Secrets**（或 Project Settings → Edge Functions），新增：

| 名稱 | 值 | 說明 |
|---|---|---|
| `ANTHROPIC_API_KEY` | `sk-ant-...` | **必填**，你的 Claude API Key |
| `AI_DAILY_LIMIT` | `30` | 選填，**每人**每天可以問幾次，預設 30 |
| `CLAUDE_MODEL` | `claude-sonnet-5-5` | 選填，想換模型時再改 |

> ⚠️ API Key **只**放在這裡。不要寫進程式碼、不要 commit 到 GitHub、不要傳給別人。

### 6. 記下兩個值
**Project Settings → API**，複製：
- **Project URL**（像 `https://abcd1234.supabase.co`）
- **anon public** key

這兩個本來就設計成可以公開，放在 GitHub 沒問題。

---

### 7. 推播通知（選用）
1. **Database → Extensions** 開啟 `pg_cron` 和 `pg_net`
2. 在 Mac 終端機產生兩樣東西（**不要貼到任何聊天或網頁**）：
   ```bash
   npx web-push generate-vapid-keys   # 推播金鑰（需要 Node.js，沒有的話先 brew install node）
   openssl rand -hex 24               # 排程密碼
   ```
3. **Edge Functions → Secrets** 新增：
   | Name | Value |
   |---|---|
   | `VAPID_PUBLIC_KEY` | 上面的 Public Key |
   | `VAPID_PRIVATE_KEY` | 上面的 Private Key |
   | `VAPID_SUBJECT` | `mailto:你的信箱` |
   | `CRON_SECRET` | 上面的排程密碼 |
4. 部署 `supabase/functions/send-push/index.ts`，函式名稱 **`send-push`**，部署後到它的設定**關掉 JWT 驗證**（Verify JWT／Enforce JWT verification）
5. 打開 `supabase/migrations/003_push.sql`，把最下面的「你的排程密碼」換成同一串排程密碼，再到 SQL Editor 執行
6. 網站 **設定 → 通知 → 開啟通知**。iPhone 要先「加入主畫面」，從主畫面圖示打開才能開啟

### 8. 即時更新
SQL Editor 執行 `supabase/migrations/004_realtime.sql`。之後夥伴上傳小卡、留言、送心情、送出週結算時，畫面不用重新整理就會自動出現。

### 9. 開發人員模式（選用）
想測試功能又不想打擾夥伴時用。
1. SQL Editor 執行 `supabase/migrations/005_dev_mode.sql`
2. 部署 `supabase/functions/dev-mode/index.ts`，函式名稱 **`dev-mode`**（JWT 驗證保持開啟）
3. **Edge Functions → Secrets** 新增 `DEV_PIN`，值是你自己定的 PIN
4. 網站 **設定** → 連點最下面的版本號 5 次 → 輸入 PIN

進入後會建立兩個只屬於你的測試帳號（測試的我＋測試夥伴），可以互相切換；按「結束」會刪除兩個測試帳號和所有測試資料（含照片），再切回你原本的帳號。PIN 一小時內錯 5 次會暫時鎖住。

## 三、放到 GitHub Pages

1. 在 GitHub 建一個新的 repo（例如 `study-buddy`），把這個資料夾的所有檔案推上去：
   ```bash
   git init
   git add .
   git commit -m "first commit"
   git branch -M main
   git remote add origin https://github.com/你的帳號/study-buddy.git
   git push -u origin main
   ```
2. repo 的 **Settings → Pages** → **Source** 選 **GitHub Actions**
3. repo 的 **Settings → Secrets and variables → Actions → Variables** 分頁，新增兩個 **Variable**：
   - `VITE_SUPABASE_URL` ＝ 上面的 Project URL
   - `VITE_SUPABASE_ANON_KEY` ＝ 上面的 anon public key
4. 到 **Actions** 分頁，點「部署到 GitHub Pages」→ **Run workflow**（之後每次 push 都會自動部署）
5. 跑完後網址會是：`https://你的帳號.github.io/study-buddy/`

---

## 四、開始使用

1. 你和朋友都打開網址 → **註冊**
2. 你：**設定 → 讀書夥伴 → 建立邀請碼** → 複製邀請訊息傳給朋友
3. 朋友：**設定 → 讀書夥伴** → 輸入邀請碼 → 配對完成
4. 兩人各自到 **設定 → 個人資料** 填考試日期、考科
5. **設定 → 我的目標** 新增目標（每日／每週／每月，可以設很多個）
6. 想開飲料賭約：**設定 → 飲料賭約**，送出後要對方同意才生效
7. 手機上用 Safari／Chrome 的「**加入主畫面**」，用起來就像 App

---

## 功能規則備忘

| 項目 | 規則 |
|---|---|
| 小卡 | 每人每天一張，每張最多 6 張照片（第一張是封面）；當天都能改，過了午夜（台灣時間）就鎖定 |
| 一週 | 週一到週日 |
| 目標達成率 | 本週每次應完成的「每日目標」加上每個「每週目標」，各算一分（數量型按比例算，最多一分），取平均。每月目標不算進每週達成率 |
| 分享率 | 本週有上傳小卡的天數 ÷ 7 |
| 飲料賭約 | 每週日 23:59 結算；兩人都低於門檻就互相抵銷；從開啟的那週開始算；規則一週只能改一次，而且要對方同意 |
| 週回顧 | 兩人都送出後，才看得到對方寫的 |
| 問 AI | 紀錄和照片只有自己看得到；每人每天有次數上限 |
| 通知 | 被戳、留言、收到心情、夥伴送出週結算時通知；每晚到了自己設定的時間還沒上傳就提醒（預設 22:00）；週日 20:00 提醒寫週回顧；週一 09:00 公布飲料賭約 |
| 自動更新 | 內容：夥伴有新動作時畫面自動更新，App 從背景回到前景時也會補抓。網站：推上 GitHub 部署完後，手機回到 App 時會自動換新版；正在打字的頁面只會顯示「立即更新」按鈕，不會打斷你。版本號在設定頁最下面 |

## 本機開發（選用）

```bash
cp .env.example .env.local   # 填入 Supabase URL 和 anon key
npm install
npm run dev
```

## 檔案結構

```
src/pages/        各個畫面（首頁、上傳、留言、週回顧、問 AI、設定…）
src/lib/          Supabase 連線、日期（台灣時間）、照片壓縮
supabase/migrations/001_init.sql     資料表、權限、統計與結算
supabase/functions/ask-claude/       幫你轉問 Claude 的後端（保管 API Key）
supabase/functions/send-push/        推播通知
.github/workflows/deploy.yml         自動部署到 GitHub Pages
```

## 之後可以加的

- 錯題本匯出、月曆檢視
