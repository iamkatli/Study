# 發音糾錯實驗（lab/pron/）

> 2026-12：lapwing 已接進生字卡（錄音後按「檢查發音」），結果顯示用 `shared/pron-ui.js`。這個測試頁保留作比較模型和調整門檻之用。

測試頁：`lab/pron/index.html`（網址 `https://iamkatli.github.io/Study/lab/pron/`）。程式：`shared/pron.js`（`StudyPron`，介面見檔案開頭的註解）。

全部在手機上運行，不呼叫任何付費 API（README 原則第 1 點）。模型第一次使用時從 Hugging Face 下載，之後存在瀏覽器裡，可以離線使用；程式庫從 jsDelivr 載入。

## 兩個模型（測試頁可以切換）

| | lapwing-small（預設） | speako |
|---|---|---|
| Hugging Face | `GersonHMG/lapwing-small` | `robg/speako-phoneme-recognizer` |
| 架構 | whisper-base 編碼器 + CTC 音素層 | wav2vec2 XLS-R 300M |
| 訓練資料 | LibriSpeech + **非母語者英語**（L2-ARCTIC、speechocean762，包括普通話母語者） | TIMIT（美國母語者） |
| 下載大小 | 38 MB（只用 `model.int8.onnx`，不用文字解碼器） | 355 MB |
| 執行 | onnxruntime-web 1.31.1 | transformers.js 4.3.2 |
| 比對方法 | GOP：把應讀音素強制對齊到錄音，逐個計分 | 先辨識出音素，再用編輯距離比對 |
| 授權 | **CC BY-NC 4.0（只限非商業用途）** | Apache-2.0 |
| 快取 | Cache Storage `study-pron` | Cache Storage `transformers-cache` |

兩者都輸出 39 個美式英語音素（TIMIT / ARPAbet，程式內用 IPA 寫）。沒有 /ɒ/、/ɔ/（併入 /ɑ/）、/ʌ/（併入 /ə/），也沒有長短音記號和重音。

## 做法

1. 用 `shared/recorder.js` 錄音，轉成 16 kHz 單聲道。
2. 把字典音標（`words.json` 的 `ipa_us`，沒有就用 `ipa_uk`）轉成同一套音素（`toPhones`）。
3. **lapwing（GOP）**
   - 模型輸出每 20 毫秒一格的音素機率（log_probs）。
   - CTC Viterbi 強制對齊：找出每個應讀音素佔哪幾格。
   - 每個音素：GOP = 這幾格內「應讀音素的對數機率 − 最高非空白音素的對數機率」的平均（0 最好）；peak = 應讀音素在這幾格內的最高機率。
   - 判斷：GOP ≥ −1 且 peak ≥ 0.3 → 正確；GOP ≥ −3 且 peak ≥ 0.1 → 輕微；否則如果有其他音素機率 ≥ 0.3 → 讀錯（並顯示聽起來像甚麼）；都沒有 → 漏讀。**這些門檻未經校準**，是用少量測試錄音定的。
   - 整體：應讀音素的 CTC 對數似然 ÷ 格數，低於 −0.374（lapwing 的 `gate.json`）而且分數低於 70、完全聽不到音素，或分數低於 40 → 提示「可能讀了另一個字」。分數高但整體低，通常是錄音裡有雜音或多讀了別的字，不提示。只看對數似然不夠：短字前後的靜音會拉高平均值，例如把 right 讀成 link 時只有 −0.331。
4. **speako（編輯距離）**：用加權的編輯距離對齊兩串音素，找出讀錯、漏讀、多讀。
5. 兩者都配上給粵語母語者的中文提示（`HINTS`）。
6. **對比卡**：每個讀錯或漏讀的音，顯示「應讀」和「你讀成」兩個音的口型說明（`shared/phonemes.js`），再列出只差一個音的字（例如 right / light），可以按 🔊 輪流聽。沒有現成的對比字時，就列出各自的例字。
7. 標準讀音有 🔊（語速 0.9）和 🐢 慢讀（語速 0.5），用 `shared/speech.js`。畫面上的音標用 Cambridge 的寫法（/r/、/dʒ/、/ɜː/），不用模型內部的符號。

## 比對時的寬容規則

- **視為相同**：/t/、/d/、/ɾ/（美式閃音）；/ɑ/、/ɔ/；/ɝ/、/ɹ/；lapwing 另外接受 /ə/ 讀成 /ɪ/、/ʃ/ 讀成 /ʒ/。
- **輕微（算正確，黃色）**：弱讀元音互換，/ɪ/ 和 /i/，/ɝ/ 和 /ə/，/j/ 和 /i/，/w/ 和 /u/；speako 另外容許漏讀或多讀 /ə/、/ɾ/。
- 分數 = 讀對（含輕微）的應讀音素 ÷ 應讀音素總數。
- **英式雙元音**：模型是美式的 39 個音素，沒有 /ɪə/、/eə/、/ʊə/，所以分別當作 /ɪ/、/e/、/ʊ/ 來檢查。但結果上排、提示和對比卡會顯示字典的寫法（`ops[].expShow`），例如 appearance 顯示 /ɪə/ 而不是 /ɪ/。

## 測試結果（2026-12，電腦上的 Chrome，單執行緒 WASM，用 TTS 合成的錄音）

| | lapwing（GOP） | speako |
|---|---|---|
| 載入（已下載） | 約 0.7 秒 | 約 4–10 秒 |
| 分析一個字 | 約 0.2–0.3 秒 | 約 0.5–1.2 秒 |
| think→sink（/θ/→/s/） | ✓ | ✓ |
| three→tree（/θ/→/t/） | ✓（判為漏讀 /θ/） | ✓ |
| right→light（/r/→/l/） | ✓ | ✓ |
| world→word（漏 /l/） | ✓ | ✓ |
| very→wery（/v/→/w/） | ✓ | ✓ |
| 讀了完全不同的字 | ✓ 提示「可能讀了另一個字」 | ✗ 沒有這個功能 |
| 美式正確讀音被誤判 | 較少（think、very、right 全對） | 較多（three→/f/、very→/ð/） |

- 手機估計要慢幾倍，但 lapwing 應該仍在 1–2 秒內。
- 英式讀音（/ɜː/ 等）兩者都容易被判錯，因為音素集是美式的。
- TTS 本身可能讀得不準，所以這些只是初步結果，要用真人錄音再評估。

### 真人測試（使用者本人，Android Chrome，2026-12-20）

- 分析一個字約 1.1–1.3 秒。
- right 讀對：100 分，全部 GOP 0。
- right 故意讀成 link：0 分，/r/→/l/、/aɪ/→/ɪ/、/t/→/k/ 全部找到。

## 未解決

- 用真人錄音（特別是使用者本人）評估誤判率，再調整 GOP 門檻。
- 沒有判斷重音和語調。
- 句子較長時的表現未測試（lapwing 最長 30 秒）。
- lapwing 只限非商業用途；如果日後要商用，要換模型。

## 管理已下載的模型

測試頁的「管理已下載的模型」可以分別刪除 speako（Cache Storage `transformers-cache`）和 lapwing（`study-pron`）。只會刪除這兩個快取，不會影響生字卡的 localStorage 和 `vocab-*` 快取。
