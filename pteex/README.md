# PTE 練習室

按題型練習 PTE 題目，即時計分，有錯題本和收藏。寫作題有計時、字數統計和範文對照，可以附上手寫相片。網址：`https://iamkatli.github.io/Study/pteex/`

## 檔案

| 檔案 | 作用 |
|---|---|
| `index.html` | 版面和樣式 |
| `app.js` | 全部程式：題庫載入、紀錄、朗讀、各題型的練習介面 |
| `SCHEMA.md` | **題庫格式**（題型代碼、每題的欄位、合併規則） |
| `sample/bank.json` | 自編樣本題庫，26 題，涵蓋所有題型和特殊情況。沒有匯入題庫時顯示這些題目 |
| `sample/images/` | 樣本 DI 題的圖片（自己畫的） |
| `tools/extract.py` | 從預測 PDF 抽出題目 |
| `tools/merge.py` | 把抽出的題目合併進題庫（處理重複題、不完整題、新題型） |
| `tools/update.sh` | 一次完成上面兩步 |
| `tools/make_sample.py` | 重新產生 `sample/bank.json`（樣本題目寫在這個檔案裡） |

## 題庫流程

1. 在電腦上執行 `pteex/tools/update.sh <pdf> <source_id> <YYYY-MM>`。題庫會存到 `~/pte-data/bank.json`，在 repo 以外，不會被 commit。需要 Python 3 和 `pip install pymupdf`。
2. 把 `bank.json` 傳到手機，在 app 首頁的「題庫」按「匯入題庫」。題庫會存在手機的 IndexedDB（資料庫名稱 `pte`）。
3. 每月有新 PDF：重複第 1 步（會合併進同一份題庫），再匯入一次。作答紀錄用題目 id 記錄，所以會保留。

## 進度

| 階段 | 題型 | 狀態 |
|---|---|---|
| 1 | 閱讀和聽力的客觀題：FIBRW、FIBR、RO、RMCM、RMCS、FIBL、HIW、WFD、LMCM、LMCS、HCS、SMW | 完成 |
| 2 | 寫作：SWT、WE、SST（計時、字數、格式檢查、範文、手寫相片） | 完成 |
| 3 | 口語：RA、RS、DI、RL、ASQ、RTS、SGD（需要 `shared/` 的錄音）。DI 的圖片匯入方式待定 | 未開始 |

## 技術說明

- **作答紀錄**（`pte.v1.events`）：每次作答或收藏都新增一筆事件 `{id, t, dev, type, uid, ...}`，不修改舊紀錄。正確率和錯題本由事件即時計算。匯入備份時按 `id` 去除重複，所以兩部裝置的紀錄可以直接合併。所有讀寫都經過 `app.js` 裡的 `Store`，將來加同步只需要改那裡。
- **朗讀**：在 Claude artifact 裡用 Claude 語音，在 GitHub Pages 上用手機內建語音（`speechSynthesis`）。之後會改用 `shared/speech.js`。
- **練習介面**：按題型的 `answer_mode`（見 `SCHEMA.md`）選擇。新題型沒有對應介面時，會顯示為「即將推出」。
- **寫作題**（`answer_mode: write`）：不會自動評內容和文法。提交時做格式檢查（字數範圍、SWT 只能一句、是否超時），結果存成 `score/max`，所以格式不合格的題目會進錯題本。答案文字存在作答事件的 `text` 欄位（另有 `words`、`secs`、`photo`），「之前的作答」由此顯示。規則在 `app.js` 的 `WRITE_RULES`：SWT 5–75 字一句、10 分鐘；SST 50–70 字、10 分鐘；WE 200–300 字、20 分鐘。
- **手寫答案**：建議在紙上寫，用手機內建的文字辨識（iPhone「原況文字」、Android Google Lens）複製文字，貼進作答框，再按「整理貼上的文字」合併斷行（`tidyPasted()`）。app 本身不做文字辨識：免費的辨識程式認手寫字太差，付費 API 違反免費原則。手寫相片縮到約 1600px 的 JPEG，存在 IndexedDB `pte` 的 `photos`，**不包括在「匯出紀錄」裡**，換裝置後只會看到文字。
- **草稿**：寫作題邊寫邊存進 `pte.v1.drafts`，重新整理頁面也不會不見，提交後刪除。
- **計分**仿照 PTE：多選題和 HIW 選錯扣分（最低 0 分）；RO 按相鄰配對給分；WFD 按字給分。
