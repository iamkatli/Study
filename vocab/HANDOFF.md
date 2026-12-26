# 生字卡（vocab/）：技術說明

> 這份文件說明 Study 專案中 `vocab/` 生字卡的資料格式、儲存鍵和對外介面。PTE app（`pteex/`）和其他協作者請以本文件為準。整合的分工見 PTE 方的〈給生字卡 AI〉文件。

---

## 1. 使用者與需求

- **使用者**：準備英語考試（目前主要是 PTE，也有 IELTS 和 C2 資料），母語是粵語，用繁體中文。
- **核心需求**
  - 在手機上隨時溫習，出門或在家都可以用。
  - **日常使用要完全免費**：不呼叫任何付費 API，也不在每次使用時消耗 AI 額度。只有開發和修改時才用到 AI。
  - 每個字要像字典一樣，有音標、讀音、解釋和例句。
  - 可以隨時加入新字。
  - 可以按來源（考試、部分、題型）、難度和主題篩選。
  - 最終目標：**逐個音標的發音糾錯**，例如指出 think 讀成了 /sɪŋk/，錯在 /θ/。
- **分工**：單字內容（音標、解釋、例句）由使用者交給其他 AI 產生 JSON；Claude 負責 app 程式。

## 2. 技術架構

- **純靜態網頁（PWA）**：沒有後端、API 金鑰和建置步驟。
- **位置**：repo `iamkatli/Study` 的 `vocab/` 資料夾，經 GitHub Pages 發布，網址為 `https://iamkatli.github.io/Study/vocab/`。

| 檔案 | 作用 |
|---|---|
| `vocab/index.html` | 整個 app（HTML、CSS、JS），沒有使用框架 |
| `vocab/words.json` | 內建單字（目前 3,484 個；`list_no` 是該字所屬原表的編號，不同原表可以重複），只放單字，不放考試題目原文（見第 11 點） |
| `vocab/manifest.json`、圖示 | 加到主畫面，`start_url` 為 `./` |
| `vocab/sw.js` | Service worker，範圍是 `vocab/`。採 network-first 策略，**只處理同一網站的檔案**（發音模型和程式庫由 `shared/pron.js` 自己快取，不會存兩份），並且**只會處理名稱以 `vocab-` 開頭的快取**，不會清除 PTE 的快取 |
| `shared/speech.js` | 共用朗讀模組 `StudySpeech`，見第 7 點 |
| `shared/recorder.js` | 共用錄音模組 `StudyRecorder`，見第 7 點 |
| `shared/pron.js`、`shared/pron-ui.js`、`shared/phonemes.js` | 發音糾錯、顯示結果、音標表，見第 7 點和 `lab/pron/README.md` |

- **不讓搜尋引擎收錄**：`index.html` 的 `<head>` 有 `<meta name="robots" content="noindex, nofollow">`（README 原則第 5 點）。
- **Claude 預覽版**：沙盒環境，不能用麥克風，也不能連外。如果載入 `../shared/` 的檔案失敗，app 會改為載入 `shared/` 底下的同名檔案，只是為了讓預覽版能運作，與 GitHub Pages 無關。

## 3. 單字資料格式（words.json）

JSON 陣列，每一項是一個單字、片語或句子。

### 3.1 單字或片語（`type: "word"` 或 `"phrase"`）

```json
{
  "word": "record",
  "type": "word",
  "sources": ["PTE-Listening-FIB", "PTE-Basic"],
  "list_no": 12,
  "cefr": "B1",
  "topics": ["education", "media"],
  "senses": [
    {
      "pos": "noun",
      "ipa_uk": "/ˈrek.ɔːd/",
      "ipa_us": "/ˈrek.ɚd/",
      "zh": "紀錄；唱片",
      "definition": "information stored so it can be looked at later",
      "example": "Please keep a record of your expenses.",
      "example_zh": "請記錄你的開支。"
    },
    {
      "pos": "verb",
      "ipa_uk": "/rɪˈkɔːd/",
      "ipa_us": "/rɪˈkɔːrd/",
      "zh": "記錄；錄音",
      "definition": "to store sounds or information so they can be used later",
      "example": "The lecture will be recorded.",
      "example_zh": "這堂課會被錄下來。"
    }
  ],
  "pron_tip": "名詞重音在前，動詞重音在後",
  "spelling_trap": ""
}
```

### 3.2 句子（`type: "sentence"`，例如 PTE 的 WFD、RS）

```json
{
  "word": "The university library has extended its opening hours.",
  "type": "sentence",
  "sources": ["PTE-Listening-WFD"],
  "list_no": 3,
  "cefr": "B2",
  "topics": ["education"],
  "zh": "大學圖書館延長了開放時間。",
  "key_words": [{ "word": "extended", "ipa_uk": "/ɪkˈsten.dɪd/", "zh": "延長" }],
  "pron_tip": "extended 的 -ed 讀 /ɪd/",
  "spelling_trap": "library 中間有 r，常漏寫"
}
```

### 3.3 欄位規則

| 欄位 | 誰決定 | 說明 |
|---|---|---|
| `sources` | **使用者** | 資料的來源，AI 不可以自行猜測或增加 |
| `cefr` | AI 估計 | A1–C2，app 顯示為「約 B2」，使用者可以修改 |
| `topics` | AI 判斷 | 固定選項：education, environment, health, science, technology, business, society, culture, travel, media, daily-life, academic |
| `pron_tip` | AI | 針對粵語母語者常見的發音錯誤 |
| `spelling_trap` | AI | 聽寫時容易拼錯的地方 |

- 如果同一個字不同詞性的讀音不同（例如 record、present），`senses` 必須分開列出各自的 IPA。app 偵測到這種情況時會提示使用者，因為手機語音只能讀出其中一種。

## 4. 來源標籤命名規則

- 格式：**`考試-部分-題型`**，用連字號分隔，可以寫一至三層。
- **PTE 題型代碼對照**（PTE app 加字時使用）：

| PTE 題型代碼 | 來源標籤 |
|---|---|
| RA, RS, DI, RL, ASQ, RTS, SGD | `PTE-Speaking-<代碼>` |
| SWT, WE | `PTE-Writing-SWT`、`PTE-Writing-Essay` |
| FIBRW | `PTE-Reading-FIBRW` |
| FIBR | `PTE-Reading-FIBR` |
| RO, RMCM, RMCS | `PTE-Reading-<代碼>` |
| FIBL | `PTE-Listening-FIB`（沿用既有寫法） |
| SST, LMCM, LMCS, HCS, SMW, HIW, WFD | `PTE-Listening-<代碼>` |

- **決定：Reading 的兩種 FIB 分開標示。**`FIBRW` 和 `FIBR` 是兩個不同的題型，所以用 `PTE-Reading-FIBRW` 和 `PTE-Reading-FIBR`。要同時看兩者時，選上層的 `PTE-Reading` 即可。**不使用** `PTE-Reading-FIB`。
- **其他標籤**：`PTE-Basic`（PTE 必讀生字）、`PTE`、`IELTS`、`IELTS-Listening`、`C2` 等。
- **正規化**（匯入時自動處理）
  - 去掉空格，例如 `PTE - Speaking - rs` 會變成 `PTE-Speaking-RS`。
  - 1–4 個字母的段落，以及已知的題型代碼（包括 FIBRW、RMCM 等），一律轉成大寫。
  - Listening、Reading、Writing、Speaking、Basic、Essay 統一首字母大寫。
  - 其他段落不分大小寫，一律採用第一次出現的寫法。
- **樹狀篩選**：選 `PTE` 包括所有 `PTE-…`；只標上層名稱的字放在「(未分類)」節點。同一組內的條件是 OR，不同組之間是 AND。

## 5. 資料合併

- **單字鍵值**：`word.trim().toLowerCase()`
- **合併時機**：內建的 `words.json` 和使用者匯入的資料，在 app 執行時按鍵值合併。
  - `sources` 和 `topics`：取聯集
  - `senses`、`cefr`、`pron_tip`、`spelling_trap`、`zh`、`key_words`：保留第一個有值的版本
- **匯入方式**：在設定頁上傳 JSON 檔，或直接貼上 JSON。可以一次匯入多批：幾個 JSON 陣列一個接一個（`[...][...]`）也可以。程式會自動移除 ``` 程式碼標記和「本批共 X 項」這類行。格式有錯時會指出大約在第幾個字元，或者提示最後一批沒有完整結束。

## 6. 本機儲存

同一個 GitHub Pages 網域下的頁面共用 localStorage。生字卡**只使用**下表的鍵：

| 鍵 | 內容 | 誰會寫入 |
|---|---|---|
| `vocab.state` | `{ "<單字鍵值>": { tags: ["易錯","要重溫","已掌握"], src?: [...], cefr?: "B2", seen?: n, miss?: n } }` | 生字卡；PTE app 只可在 `tags` 加入「易錯」 |
| `vocab.imported` | 匯入的原始資料陣列，格式與 words.json 相同 | 生字卡；PTE app 只可在陣列末尾加入新項目 |
| `study.speech` | `{ acc, voice, rate }`，兩個 app 共用的朗讀設定 | 經 `StudySpeech.setPrefs()` 寫入 |
| `vocab.pron` | `{ engine, auto }`：發音檢查用哪個模型（`lapwing` 預設，或 `speako`），以及錄完是否自動檢查（預設是） | 生字卡設定頁 |
| `vocab.tts` | `{ voice }`：逐個音節聽用哪個聲音，`gb_f`（英式女聲，預設）、`gb_m`、`us_f`、`us_m` | 生字卡設定頁 |
| `vocab.dict` | `{ order }`：聽寫出題次序，`rand`（隨機，預設）或 `seq`（按單字表次序） | 聽寫頁 |
| `vocab.prefs` | **已停用**。第一次讀取時會自動搬到 `study.speech`，之後不再寫入 | — |

- **單字鍵值** = `word.trim().toLowerCase()`
- `src`、`cefr`：使用者手動修改的值，會覆蓋原始資料。
- 標籤規則：聽寫答錯 → 加上「易錯」，`miss` 加 1；字卡按「不熟」 → 加上「要重溫」並移除「已掌握」；按「已會」 → `seen` 加 1；手動標「已掌握」 → 移除「易錯」。
- **PTE app 寫入前請注意**：先讀取再寫回整個物件，不要覆蓋其他欄位。生字卡在每次操作時才寫入，而不是開啟頁面時就寫入，但如果兩個分頁同時開著，後寫入的一方會覆蓋前者。
- 生字卡目前沒有使用 IndexedDB。如果以後要用，資料庫名稱會以 `vocab` 開頭。

## 7. 已完成的功能與對外介面

1. **瀏覽**：搜尋英文、中文和標籤；多組篩選（來源樹、難度、主題、我的標籤）。**批量修改**：按「批量修改」後點選多個字（或「全選目前結果」，即搜尋和篩選後的字），一次加上或移除我的標籤、加上或移除來源標籤（用 normTag 統一大小寫）、設定難度（或回復原本難度）；有「↶ 復原」可還原上一步。修改存在 `vocab.state`（標籤在 tags，來源和難度在 src、cefr，和單字詳情的「修改來源 / 難度」相同）。
2. **單字詳情**：英式和美式 🔊、慢速、例句朗讀、發音提示、拼寫陷阱；錄音對照（用 `shared/recorder.js`；單字、片語最長 5 秒，句子最長 15 秒，講完停頓 1.5 秒自動停止，有音量條；錄完自動播放一次，可以和標準讀音輪流聽，錄不到聲音時會提示）；**檢查發音**（單字和片語才有：錄音後按「🔍 檢查發音」，用 `shared/pron.js` 的 lapwing 模型按美式音標逐個音素打分，顯示每個音的結果、提示和對比卡；設定頁可以選模型（lapwing 38 MB 預設，或 speako 355 MB）和「錄完自動檢查」；第一次要按一次按鈕下載模型，之後模型已在手機裡就會自動檢查；結果下面有「用另一個模型再檢查」，兩個結果上下對比；同字不同音的字可以選按哪個讀音檢查）；**逐個音節聽**（單字和片語才有：用 `shared/tts.js` 的 Piper 聲音直接讀音標，按設定的聲音用英式或美式音標；每個音節一個掣，下面是逐個音的小掣，另有「整個字」和 🐢 慢速；聲音已在手機裡就自動載入，否則按一次下載；打開單字時在背景先合成，按掣即時播放）；檢查發音結果上面有左右兩格：左邊綠色「正確」，右邊紅色「你讀成」（沒有錯時是綠色「你的讀法」），各自顯示音標和「▶ 播放」，右邊另有「▶ 我的錄音」；兩邊都用同一把 Piper 聲音讀；我的標籤；修改來源和難度；連到 Cambridge 讀音拆分和 Cambridge 字典。
3. **字卡**：「看字」和「只聽」模式，可隨機排序，有「不熟」和「已會」按鈕。看字模式點一下翻面，再點一下蓋回；只聽模式點一下再聽，長按翻面。翻面用 click 事件（手機上 pointerup 不一定收到）；背面在畫面外時會自動捲到。
4. **聽寫**：逐個字母比對（LCS），用紅色標出錯誤。頁頂可選「按次序／隨機」（記在 `vocab.dict`）；「範圍」可按來源、難度、我的標籤篩選，和瀏覽頁共用同一組篩選；「重新開始」把題目和分數歸零，隨機模式會重新洗牌。
5. **設定**：口音、語音、語速；逐個音節聽的聲音（四選一，顯示已下載哪些，可刪除）；發音檢查的模型和自動檢查；匯入 JSON；備份；刪除匯入資料；重設。
6. **題目連結**：單字可以加上 `questions: ["WFD-1234", "FIBL-283"]` 欄位，詳情頁會顯示「出現在題目：…」。合併時會取聯集。目前只顯示文字，等 PTE app 提供網址格式後再改成連結。
7. **網址路由**：`vocab/#word-<encodeURIComponent(鍵值)>` 會直接打開該字的詳情，例如 `vocab/#word-record`。
   - 打開詳情時會 push 一個 hash，手機的「返回」就是關閉詳情。
   - 找不到該字時會顯示提示，不會報錯。

### `shared/speech.js`（StudySpeech）

```js
// <script src="../shared/speech.js"></script>
StudySpeech.speak(text, { rate, accent, voice })  // Promise<boolean>：讀完為 true，被停止、失敗或不支援為 false
StudySpeech.stop()
StudySpeech.voices(accent)          // [{ name, lang, local }]，沒有該口音時回傳全部英文語音
StudySpeech.prefs()                 // { acc, voice, rate }，讀取 study.speech（首次會從 vocab.prefs 搬過來）
StudySpeech.setPrefs({ acc, voice, rate })
StudySpeech.onVoices(cb)            // 語音清單載入或改變時呼叫
StudySpeech.supported               // boolean
```

- **長文字**會切成每段最多約 220 字元：先按句子切，句子太長再按字詞切。每段讀完才讀下一段。另有保險計時器，避免某些引擎不觸發 `end` 事件時卡住。
- `speak()` 開始前不會等待（await）任何東西，所以可以直接在點擊事件裡呼叫（iOS 要求朗讀必須由使用者操作觸發）。
- 呼叫新的 `speak()` 會先停止目前的朗讀，舊的 Promise 會以 `false` 結束。
- 指定的 `voice` 必須和 `accent` 相符才會使用，否則自動選擇該口音的最佳語音（優先選名稱含 enhanced、premium、natural 或 neural 的語音）。

### `shared/recorder.js`（StudyRecorder）

```js
// <script src="../shared/recorder.js"></script>
StudyRecorder.start({
  maxMs,        // 最長錄音時間，預設 40000（PTE：RA 40 秒、RS 15 秒…）
  silenceMs,    // 聽到聲音後，靜音多久就自動停止；0 = 不用（預設）
  noSpeechMs,   // 一開始多久都沒有聲音就停止；0 = 不用（預設）
  threshold,    // 判斷「有聲音」的音量 0–1，預設 0.06
  keepMic,      // true = 錄完不關麥克風，方便連續錄；用完呼叫 release()
  onStart, onLevel(0..1), onTick(已錄毫秒)
})  // Promise<{ blob, url, mime, durationMs, reason, heardSpeech }>
    // reason："stop" | "max" | "silence" | "nospeech" | "cancel"
StudyRecorder.stop()            // 現在停止（reason "stop"）
StudyRecorder.cancel()          // 現在停止（reason "cancel"，例如關閉頁面時）
StudyRecorder.isRecording()
StudyRecorder.play(rec 或 url)   // Promise<boolean>：播完為 true
StudyRecorder.stopPlayback()
StudyRecorder.discard(rec)      // 釋放 object URL
StudyRecorder.release()         // 關閉麥克風（只在 keepMic 時需要）
StudyRecorder.supported
```

- `start()` 失敗時會 reject，`error.code` 是 `unsupported`、`denied`（不准用麥克風）、`nomic`、`busy`（已在錄音）或 `failed`。
- 要在點擊事件裡直接呼叫 `start()`（iOS 要求麥克風和音量偵測由使用者操作觸發）。
- iPhone Safari 錄成 `audio/mp4`，Android Chrome 錄成 `audio/webm` 或 `audio/mp4`；在同一個瀏覽器裡都可以播放。
- 錄音只存在記憶體，不寫入 localStorage 或 IndexedDB，關閉頁面就會消失。將來如果要保存錄音，再另行決定資料庫名稱並更新 README 的表格。
- 不支援 Web Audio 時仍然可以錄音，只是沒有音量條和自動停止。

### `shared/pron.js`、`shared/pron-ui.js`（StudyPron、StudyPronUI）

```js
// <script src="../shared/phonemes.js"></script><script src="../shared/pron.js"></script><script src="../shared/pron-ui.js"></script>
await StudyPron.load({ engine: 'lapwing', onProgress(f, text) {} })  // 第一次下載約 38 MB，存在 Cache Storage "study-pron"
const res = await StudyPron.check(rec.blob, '/ˈkæn.jən/')            // rec 來自 StudyRecorder；音標用 ipa_us
StudyPronUI.render(element, res, { say: text => StudySpeech.speak(text, { accent: 'en-US' }) })
```

- 完整介面和結果格式見各檔案開頭的註解；做法、門檻和測試結果見 `lab/pron/README.md`。
- lapwing 模型授權只限非商業用途。

### `shared/tts.js`（StudyTTS）

```js
// <script src="../shared/tts.js"></script>
await StudyTTS.load({ voice: 'gb_f', onProgress(f, text) {} })   // 第一次下載 61–77 MB，存在 Cache Storage "study-tts"
StudyTTS.unlock()                                                // 在按掣的 handler 裡先呼叫（手機音效）
StudyTTS.say('/ˈsɪɡ.nəl/', { slow: true })                       // 直接讀音標；也可以讀 "nəl" 或讀錯的版本
StudyTTS.syllables('/ˈsɪɡ.nəl/')  // ["ˈsɪɡ", "nəl"]；StudyTTS.sounds("ˈsɪɡ") 拆成逐個音
StudyTTS.heardIpa(res, ipa)       // StudyPron 結果 -> 聽到的音標，可以用 say() 播放
```

- 完整介面見檔案開頭的註解；做法、聲音和授權見 `lab/tts/README.md`。

## 8. 已知限制

- 手機內建語音的音質會因手機型號而不同。同字不同音的字（heteronym）只能讀出一種讀音。
- 學習紀錄只存在單一裝置。換手機或清除瀏覽器資料後就會消失，需要手動備份。
- 單字資料由 AI 產生，音標偶爾會有錯，例如重音位置。使用者應該用 Cambridge 連結抽查。

## 9. 下一階段計劃（尚未實作）

1. **高音質語音**：在手機瀏覽器內運行開源 TTS 模型，並保留內建語音作為後備。
2. **逐個音、逐個音節讀出**：已完成（`shared/tts.js`，見上面第 7 節）。可以考慮用 Piper 聲音取代手機內建語音讀整句例句。
3. **調整發音糾錯的判斷標準**：按使用者的真人錄音校準 GOP 門檻。

## 10. 與 PTE app 的分工（已確定）

- 同一個 repo，以資料夾分開：`vocab/`、`pteex/`、`shared/`。
- **生字卡是唯一的單字資料來源**。PTE app 讀取生字卡的資料，篩選 `sources` 以 `PTE` 開頭的字。
- PTE app 用的 localStorage 鍵是 `pte.v1.*`，IndexedDB 資料庫是 `pte`。
- 暫時不做同步，用匯出和匯入來備份。

## 11. 版權

repo 和網站都是公開的。`words.json` **只放單字**，不放考試題目原文（例如完整的 WFD 句子、閱讀文章）。句子類資料要用 app 內的匯入功能，存在使用者的手機上。

## 附錄：給內容產生 AI 的指示（目前版本）

```
【本批來源】：PTE-Listening-WFD
（換成這份資料的來源；多個來源用逗號分隔）

請把以下內容整理成 JSON 陣列，用於英語考試字卡 app。每項一個物件：

共通欄位：
- word：原文（單字、片語或整句）。單字用小寫，專有名詞除外（例如 forth，不是 Forth）
- type："word"、"phrase" 或 "sentence"
- sources：填入【本批來源】列出的全部來源（陣列），不可自行增加或猜測
- list_no：原資料的編號，沒有就填 null
- cefr：CEFR 等級（A1–C2），整句以整體難度判斷
- topics：1–3 個英文主題標籤，從以下選用：
  education, environment, health, science, technology, business,
  society, culture, travel, media, daily-life, academic
- pron_tip：給粵語母語者的發音提示，沒有就留空 ""
- spelling_trap：聽寫時容易拼錯的地方，沒有就留空 ""

type 為 word 或 phrase 時，加上 senses 陣列，每個常用詞性一項：
  pos、ipa_uk、ipa_us（標準 IPA，含重音符號 ˈ 和音節點 .）、
  zh（繁體中文）、definition（簡單英文定義）、
  example（貼近考試情境的短例句）、example_zh
  不同詞性讀音不同時（如 record、present），必須分開列出各自的 IPA。

type 為 sentence 時，不用 senses，改為：
  zh（整句繁中翻譯）、
  key_words（句中較難或易讀錯的字，每項有 word、ipa_uk、zh）

只輸出 JSON，不要其他文字。每次處理 50 項，我說「繼續」再處理下一批。
完成每批後，最後一行另外寫：「本批共 X 項」。
```
