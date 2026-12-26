# Study

英語考試學習工具（以 PTE 為主，也用於 IELTS、C2 和日常英文練習）。純靜態網頁，部署在 GitHub Pages，手機上使用。

> **給協作的 AI**：開始任何工作前先讀完這份文件，再讀你要改的模組的說明文件。改了程式就同時更新對應的文件。

## 模組

| 資料夾 | 內容 | 說明文件 | 負責 |
|---|---|---|---|
| `pteex/` | PTE 題目練習：按題型練習、自動計分、錯題本 | `pteex/README.md`、`pteex/SCHEMA.md` | PTE app 的 AI |
| `vocab/` | 生字卡：音標、朗讀、字卡、聽寫、錄音對照 | `vocab/HANDOFF.md` | 生字卡的 AI |
| `shared/` | 兩個模組共用的程式：朗讀（`speech.js`）、錄音（`recorder.js`）、發音糾錯（`pron.js` 和顯示結果的 `pron-ui.js`）、音標表（`phonemes.js`）、按音標讀出（`tts.js`） | 各檔案開頭的註解 | 生字卡的 AI 先建立，改動前先通知另一方 |
| `lab/` | 實驗頁面，不屬於任何 app，沒有連結到它們。`lab/pron/` 是發音糾錯測試頁，`lab/tts/` 是音節播放測試頁 | `lab/pron/README.md`、`lab/tts/README.md` | 生字卡的 AI |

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
| `pte.v1.drafts` | localStorage | pte | 寫作題未提交的草稿（每題一份，最多 30 份，提交後刪除） |
| `pte` | IndexedDB | pte | 版本 2：`kv` 存匯入的題庫；`photos` 存寫作題的手寫相片（鍵是作答事件的 `id`） |
| `vocab.state`、`vocab.imported` | localStorage | vocab | 學習紀錄、匯入的字，見 `vocab/HANDOFF.md` 第 6 點 |
| `vocab.tts` | localStorage | vocab | 逐個音節聽的聲音 `{ voice: "gb_f"\|"gb_m"\|"us_f"\|"us_m" }` |
| `vocab.pron` | localStorage | vocab | 發音檢查設定 `{ engine: "lapwing"\|"speako", auto: true }` |
| `vocab.dict` | localStorage | vocab | 聽寫出題次序 `{ order: "rand"\|"seq" }` |
| `vocab.prefs` | localStorage | vocab | **已停用**：首次讀取時自動搬到 `study.speech`，之後不再寫入 |
| `study.speech` | localStorage | shared | 兩個模組共用的口音、語音、語速設定 `{ acc, voice, rate }`，經 `shared/speech.js` 的 `StudySpeech.prefs()` 和 `setPrefs()` 讀寫 |
| `vocab-*` | Cache Storage | vocab | `vocab/sw.js` 的離線快取；只會清除 `vocab-` 開頭的快取 |
| `study-pron` | Cache Storage | shared | `shared/pron.js` 下載的 lapwing-small 發音模型（約 38 MB），生字卡和測試頁共用 |
| `transformers-cache` | Cache Storage | shared（實驗） | `shared/pron.js` 經 transformers.js 下載的 speako 發音模型（約 355 MB），由 transformers.js 自動管理 |
| `lab.pron.engine` | localStorage | lab | 發音測試頁選用的模型（`lapwing` 或 `speako`） |
| `study-tts` | Cache Storage | shared | `shared/tts.js` 下載的 Piper 聲音模型（每個 61–77 MB） |
| `lab.tts.voice` | localStorage | lab | 音節播放測試頁選用的聲音（`gb_f`、`gb_m`、`us_f`、`us_m`） |

## 模組之間的約定

- **題目 id**（PTE）：`題型代碼-題號`，例如 `WFD-1234`、`FIBL-283`。題號是每個題型各自編號的，必須連同代碼一起用。題型代碼見 `pteex/SCHEMA.md`。
- **來源標籤**（vocab）：`考試-部分-題型`，例如 `PTE-Listening-WFD`。PTE 題型代碼和來源標籤的對照表由生字卡方決定，並寫在這裡：

  | PTE 題型代碼 | 來源標籤 |
  |---|---|
  | RA, RS, DI, RL, ASQ, RTS, SGD | `PTE-Speaking-<代碼>` |
  | SWT, WE | `PTE-Writing-SWT`、`PTE-Writing-Essay` |
  | FIBRW, FIBR | `PTE-Reading-FIBRW`、`PTE-Reading-FIBR`（**分開標示**，不用 `PTE-Reading-FIB`；兩種一起看就選上層的 `PTE-Reading`） |
  | RO, RMCM, RMCS | `PTE-Reading-<代碼>` |
  | FIBL | `PTE-Listening-FIB`（沿用既有寫法） |
  | SST, LMCM, LMCS, HCS, SMW, HIW, WFD | `PTE-Listening-<代碼>` |

  其他標籤：`PTE-Basic`（PTE 必讀生字）、`PTE`、`IELTS`、`C2` 等。匯入時會自動統一大小寫和空格，詳見 `vocab/HANDOFF.md` 第 4 點。

- **生字只存在 vocab**：PTE app 不複製生字，要用時讀取 vocab 的資料。
- **跳轉**：`vocab/#word-<encodeURIComponent(鍵值)>` 直接打開某個字，鍵值是 `word.trim().toLowerCase()`，例如 `vocab/#word-record`。
- **題目連結**：單字可以有 `questions: ["WFD-1234"]` 欄位，生字卡詳情頁會顯示。
- **共用朗讀**：`shared/speech.js`（`StudySpeech`），介面見檔案開頭的註解，或 `vocab/HANDOFF.md` 第 7 點。
- **共用發音糾錯**：`shared/pron.js`（`StudyPron`）把錄音和字典音標逐個音素比較，`shared/pron-ui.js`（`StudyPronUI`）顯示結果和對比卡，`shared/phonemes.js`（`StudyPhonemes`）提供口型說明和對比字。模型 lapwing-small 第一次使用時下載約 38 MB，只限非商業用途。介面見各檔案開頭的註解，做法見 `lab/pron/README.md`。
- **按音標讀出**：`shared/tts.js`（`StudyTTS`）在手機上運行 Piper 聲音模型，直接讀音標，可以讀單個音節、單個音，或者讀錯了的版本。有英式和美式、男聲和女聲；第一次使用時下載 61–77 MB（美式男女聲共用一個檔案）。四個聲音的訓練資料授權都容許商業用途。做法見 `lab/tts/README.md`。
- **共用錄音**：`shared/recorder.js`（`StudyRecorder`），用瀏覽器內建的 MediaRecorder，錄音只存在記憶體，不上傳、不寫入儲存空間。支援最長時間、靜音自動停止、音量條。介面見檔案開頭的註解，或 `vocab/HANDOFF.md` 第 7 點。
