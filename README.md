# Study

英語考試學習工具（以 PTE 為主，也用於 IELTS、C2 和日常英文練習）。純靜態網頁，部署在 GitHub Pages，手機上使用。

> **給協作的 AI**：開始任何工作前先讀完這份文件，再讀你要改的模組的說明文件。改了程式就同時更新對應的文件。

## 模組

| 資料夾 | 內容 | 說明文件 | 負責 |
|---|---|---|---|
| `pteex/` | PTE 題目練習：按題型練習、自動計分、錯題本 | `pteex/README.md`、`pteex/SCHEMA.md` | PTE app 的 AI |
| `vocab/` | 生字卡：音標、朗讀、字卡、聽寫、錄音對照 | `vocab/HANDOFF.md` | 生字卡的 AI |
| `shared/` | 兩個模組共用的程式：朗讀（`speech.js`）、錄音（`recorder.js`），之後加入發音糾錯 | 各檔案開頭的註解 | 生字卡的 AI 先建立，改動前先通知另一方 |

網址：`https://iamkatli.github.io/Study/pteex/`、`https://iamkatli.github.io/Study/vocab/`
（GitHub Pages 設定：Settings › Pages › Deploy from a branch › `main`、`/ (root)`）

## 原則（所有模組都要遵守）

1. **日常使用完全免費**：不呼叫付費 API，使用時不消耗 AI 額度。AI 只用於開發和產生資料。
2. **純靜態**：HTML、CSS、JS，不用框架，沒有建置步驟。手機上可以離線使用。
3. **考試題目原文不放進 repo**：repo 和網站都是公開的。PTE 題庫、整句的考試句子等，一律由使用者在手機上匯入。repo 只放自編的樣本資料。`.gitignore` 已經排除常見的題庫檔案。
4. **資料只存在使用者的裝置**，暫時不做雲端同步。每個模組都要提供匯出／匯入備份。紀錄的格式要預留同步的可能（例如只新增、不覆蓋的事件紀錄）。
5. **不讓搜尋引擎收錄**：每個網頁的 `<head>` 都要有 `<meta name="robots" content="noindex, nofollow">`。PTE 模組的資料夾特意叫 `pteex/`（PTE exercises），不用 `pte/`。

## 開發方式

- 兩個 app 都放在 `main` 分支的不同資料夾，**不用分支來分開模組**。
- 新功能或實驗另開分支（例如 `pron-experiment`），確定可行後再合併回 `main`。
- push 前先把改動列給使用者確認。

## 共用的瀏覽器儲存空間

所有模組都在同一個網域（`iamkatli.github.io`）下，所以 localStorage 和 IndexedDB 是共用的。新增鍵名或資料庫前，先查這張表，用完後更新它。

| 名稱 | 類型 | 模組 | 內容 |
|---|---|---|---|
| `pte.v1.events` | localStorage | pte | 作答和收藏的事件紀錄（只新增，不覆蓋） |
| `pte.v1.settings` | localStorage | pte | 篩選條件、語速 |
| `pte.v1.device` | localStorage | pte | 裝置 id（將來同步時用） |
| `pte` | IndexedDB | pte | 匯入的題庫 |
| `vocab.state`、`vocab.prefs`、`vocab.imported` | localStorage | vocab | 見 `vocab/HANDOFF.md` |
| `study.speech` | localStorage | shared | 計劃中：兩個模組共用的口音、語音、語速設定 |

## 模組之間的約定

- **題目 id**（PTE）：`題型代碼-題號`，例如 `WFD-1234`、`FIBL-283`。題號是每個題型各自編號的，必須連同代碼一起用。題型代碼見 `pteex/SCHEMA.md`。
- **來源標籤**（vocab）：`考試-部分-題型`，例如 `PTE-Listening-WFD`。PTE 題型代碼和來源標籤的對照表由生字卡方決定，並寫在這裡：

  _（待生字卡方填寫：`PTE-Reading-FIB` 要不要分成 FIBRW 和 FIBR）_

- **生字只存在 vocab**：PTE app 不複製生字，要用時讀取 vocab 的資料。
- **跳轉**（計劃中）：`vocab/#word-<鍵值>` 直接打開某個字。
