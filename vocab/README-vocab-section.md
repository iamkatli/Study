## vocab/：生字卡

網址：https://iamkatli.github.io/Study/vocab/

手機用的生字卡，可以瀏覽和搜尋單字，並按來源、難度、主題篩選。每個字有英式和美式音標、朗讀、例句、發音提示和拼寫陷阱，另有字卡、聽寫和錄音對照功能。所有資料都存在手機本機，日常使用完全免費。

- **資料**：`vocab/words.json`，只放單字。新字和句子在 app 的「設定 › 加入新字」匯入。
- **來源標籤**：格式為 `考試-部分-題型`，例如 `PTE-Listening-WFD`、`PTE-Basic`。PTE 題型代碼的對照見 `vocab/HANDOFF.md` 第 4 點。
  - **Reading 的兩種 FIB 分開標示**：`PTE-Reading-FIBRW`、`PTE-Reading-FIBR`。Listening 的 FIB 標為 `PTE-Listening-FIB`。
- **儲存鍵**：`vocab.state`、`vocab.imported`，以及共用的 `study.speech`。
- **對外介面**：`vocab/#word-<單字>` 直接打開某個字；`shared/speech.js` 提供共用的朗讀功能（`StudySpeech`）。

完整的資料格式、儲存規則和介面說明見 [`vocab/HANDOFF.md`](vocab/HANDOFF.md)。
