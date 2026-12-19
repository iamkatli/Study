# PTE 題庫格式（schema v1）

## 檔案在哪裡

題庫（`bank.json`）、各份 PDF 的抽取結果（`sources/`）、DI 圖片（`images/`）都在 **repo 以外**，預設是 `~/pte-data/`，由 `tools/update.sh` 產生。repo 裡只有 `sample/bank.json`，格式完全相同，但題目是自編的。

加入新的 PDF（例如 12 月版）：

```
pteex/tools/update.sh 新的.pdf apeuni-2025-12 2025-12
```

`source id` 可以自己命名；`period` 必須是 `YYYY-MM`，系統靠它判斷哪一份最新。

## bank.json 最外層

| 欄位 | 說明 |
|---|---|
| `schema_version` | 目前是 1 |
| `sources[]` | 已匯入的 PDF：`id`、`file`、`period`、`pages`、`sections[]`（每個題型的題數） |
| `latest_source` | 最新一份的 id |
| `task_types[]` | 題型清單：`code`、`section`、`name`、`name_zh`、`answer_mode`（app 用它決定用哪種練習介面） |
| `questions[]` | 全部題目 |

## 每一題（question）

| 欄位 | 說明 |
|---|---|
| `uid` | **唯一鍵**：`題型代碼-題庫編號`，例如 `RS-2290`。沒有編號的題目用內容指紋：`RS-h1a2b3c4d` |
| `task` | 題型代碼（見下表） |
| `bank_id` | 猩際題號（#數字） |
| `title` | 標題（RS／WFD／ASQ 沒有標題，題目本身就在 content） |
| `aliases` | 其他名稱，例如 RO 的中文暱稱 |
| `flags` | `predicted` 預測、`new_prediction` 新預測、`new_question` 新題、`incomplete` 不完整、`has_explanation` 有解析、`has_audio_online` 官網有音頻、`shadowing` 同步跟讀 |
| `content` | 題目內容，結構按題型而定（見下表） |
| `answer` | 答案，結構按題型而定 |
| `notes` | 「要點」：不完整題目通常只有這一項 |
| `explanation` | 「解析」原文 |
| `seen_in[]` | 這題在哪幾份 PDF 出現過：`source`、`number`（該份內的題號）、`page`、當月的 `flags` |
| `first_seen` / `last_seen` | 第一次和最後一次出現的 source |
| `in_latest` | 是否出現在最新一份 PDF（app 可以只顯示「本月預測」） |
| `content_hash` | 內容指紋，用來偵測內容有沒有改動 |
| `history[]` | 內容被新版取代時，舊版會保存在這裡 |

### 同名題型怎樣區分

PDF 裡有些題型同名，例如 Fill in the Blanks、Multiple Choice。所以題型代碼由「部分（口語／寫作／閱讀／聽力）＋ 題型名稱」決定，結果和 PDF 每題自帶的代碼（`App FIBL #283`）一致：

- 閱讀：`FIBRW`、`FIBR`、`RMCM`、`RMCS`
- 聽力：`FIBL`、`LMCM`、`LMCS`

猩際的題號是**每個題型各自編號**的（例如 #1 在 7 個題型都有），所以 `uid` 一定要包含題型代碼。抽取時會逐題核對 PDF 的代碼；如果新 PDF 的章節名稱改了，就以 PDF 代碼為準，對不上會發出警告。

## content／answer（按題型）

| 代碼 | 題型 | content | answer |
|---|---|---|---|
| RA | Read Aloud | `text` | — |
| RS, WFD | Repeat Sentence／Write From Dictation | `text` | `text` |
| DI | Describe Image | `images[]`（images/ 裡的檔名） | `sample` 範文 |
| RL, SST | Retell Lecture／Summarize Spoken Text | `transcript` | `sample` |
| ASQ | Answer Short Question | `question` | `text`、`accepted[]`（可接受的答案） |
| SWT | Summarize Written Text | `passage` | `sample` |
| WE | Write Essay | `prompt` | （思路在 `explanation`） |
| FIBRW | 閱讀寫作填空（下拉選單） | `passage`（空格寫成 `{{1}}`）、`blanks[]`：`id`、`options[]`、`answer` | 答案在 blanks 裡 |
| FIBR | 閱讀填空（拖拉） | `passage`、`word_bank[]`、`blanks[]`：`id`、`answer` | 同上 |
| FIBL | 聽力填空 | `transcript`（`{{n}}`）、`blanks[]` | 同上 |
| HIW | Highlight Incorrect Words | `transcript`（錯字位置寫成 `[[n]]`）、`wrong_words[]`：`id`、`shown`（錯字）、`correct`（正確字） | 答案在 wrong_words 裡 |
| RO | Re-order Paragraphs | `paragraphs[]`（已按正確順序排列；app 顯示時打亂） | `order` |
| RMCM, RMCS, LMCM, LMCS, HCS, SMW | 選擇題 | `passage` 或 `transcript`、`question`、`options[]`：`key`、`text` | `keys[]` |
| RTS, SGD | 2025 年 8 月新增的口語題型 | 已預留代碼；用通用方式保存 | — |
| `X_...` | PDF 裡出現、但未登記的題型 | 按原本的標籤保存（例如 `原文`、`答案`） | — |

## 合併規則（merge.py）

1. 先用 `uid` 配對；找不到就用 `題型 + content_hash` 配對；還是找不到，就用「題型 + 開頭 14 個英文字」配對（這是為了認出沒有題號、或題號不同的同一題）。
2. 配對成功時，只在 `seen_in` 加一筆紀錄，不會產生重複題。
3. 內容不同時，用新版取代，舊版放進 `history`。例外：新版是「不完整」而舊版是完整的，就保留舊版。
4. `predicted`、`new_prediction` 這類每月不同的標記，跟隨最新一份 PDF。
5. 同一份 PDF 重複匯入是安全的，結果不會改變。
6. 遇到新題型時，會自動加入 `task_types`，`answer_mode` 設為 `generic`。

## app 怎樣讀這份格式

app 匯入 `bank.json` 時只保留 `uid`、`task`、`bank_id`、`title`、`aliases`、`flags`、`content`、`answer`、`notes`、`explanation`、`in_latest`、`first_seen`、`last_seen`，以及 `task_types`、`sources`。改動這些欄位的格式，要同時修改 `app.js` 的 `Bank.normalize()`，並把 `schema_version` 加 1。
