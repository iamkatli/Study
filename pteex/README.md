# PTE 練習室

按題型練習 PTE 題目，即時計分，有錯題本和收藏。網址：`https://iamkatli.github.io/Study/pteex/`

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
| 2 | 寫作：SWT、WE、SST（計時、字數、對照範文） | 未開始 |
| 3 | 口語：RA、RS、DI、RL、ASQ、RTS、SGD（需要 `shared/` 的錄音）。DI 的圖片匯入方式待定 | 未開始 |

## 技術說明

- **作答紀錄**（`pte.v1.events`）：每次作答或收藏都新增一筆事件 `{id, t, dev, type, uid, ...}`，不修改舊紀錄。正確率和錯題本由事件即時計算。匯入備份時按 `id` 去除重複，所以兩部裝置的紀錄可以直接合併。所有讀寫都經過 `app.js` 裡的 `Store`，將來加同步只需要改那裡。
- **朗讀**：在 Claude artifact 裡用 Claude 語音，在 GitHub Pages 上用手機內建語音（`speechSynthesis`）。之後會改用 `shared/speech.js`。
- **練習介面**：按題型的 `answer_mode`（見 `SCHEMA.md`）選擇。新題型沒有對應介面時，會顯示為「即將推出」。
- **計分**仿照 PTE：多選題和 HIW 選錯扣分（最低 0 分）；RO 按相鄰配對給分；WFD 按字給分。
