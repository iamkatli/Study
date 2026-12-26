# 音節播放實驗（lab/tts/）

測試頁：`lab/tts/index.html`。程式：`shared/tts.js`（`StudyTTS`），介面見檔案開頭的註解。

## 目的

- 逐個音節、逐個音播放一個字，例如 signal → `sɪɡ`、`nəl`，再拆成 s、ɪ、ɡ。
- 播放「讀錯了的版本」，例如 signal 讀成 `/ˈsɪn.nəl/`，和正確讀音對比。
- 錄音後，用 `StudyPron`（lapwing）找出聽到的音，再用 `StudyTTS.heardIpa()` 砌成音標播放。

手機內建語音（`speechSynthesis`）只能讀英文字，不能讀音標，所以做不到以上幾點。

## 做法

1. 聲音模型是 Piper（VITS），從 Hugging Face `rhasspy/piper-voices` 下載 `.onnx` 和 `.onnx.json`，存在 Cache Storage `study-tts`。用 onnxruntime-web 1.31.1（和 `pron.js` 同一個版本）在手機上運行。
2. Piper 的輸入是 espeak-ng 格式的音素。程式不用 espeak，而是把字典音標轉成 espeak 的寫法（`StudyTTS.normalize`），再按 `phoneme_id_map` 轉成數字：
   - 去掉 `/`、音節點、括號；`r` → `ɹ`；`e` → `ɛ`（保留 `eɪ`、`eə`）；`ɝ` → `ɜː`；`t̬` → `ɾ`；`ᵊ`、成音節符號 → `ə`。
   - 重音符號移到元音前面（espeak 寫 `sˈɪɡnəl`，字典寫 `ˈsɪɡ.nəl`）；沒有重音符號的單音節字補上。
   - 英式（espeak `en-gb-x-rp`）：不捲舌，`ɪə` → `iə`，字尾 `i` → `ɪ`，字尾 `ə` → `ɐ`。
   - 美式（espeak `en-us`）：`əʊ` → `oʊ`，`ɜːr` → `ɜː`，`aɪr` → `aɪɚ`。
   - 結尾加 `.`，語調會自然下降。
3. 慢速：`length_scale` × 1.7，由模型直接合成慢的聲音，不是把錄音拉長。
4. 單個音：`StudyTTS.sounds()` 直接按字典音標拆音，雙元音（`eɪ aɪ ɔɪ aʊ əʊ oʊ ɪə eə ʊə`）、三元音（`aɪə`、`aʊə`，例如 requirement、powerful）、長元音和 `tʃ`、`dʒ` 保持一個音。已用 words.json 全部音標檢查過，沒有兩個元音被拆開。p、t、k、b、d、ɡ、tʃ、dʒ、r、w、j、h 不能單獨發，後面加 `ə`；s、m、l 等音拉長一點（加 `ː`）。
   （第一版用 `StudyPron.toPhones()` 拆音，它把 `ɪə` 簡化成 `ɪ`，所以 appearance 的 pɪə 顯示錯了。）

## 聲音

| 名稱 | 口音 | 訓練資料授權 | 大小 |
|---|---|---|---|
| `gb_f` | 英式女聲（cori） | Hi-Fi TTS（NVIDIA），CC BY 4.0 | 61 MB |
| `gb_m` | 英式男聲（VCTK 說話者 p243，倫敦口音） | VCTK（愛丁堡大學），CC BY 4.0 | 77 MB |
| `us_f` | 美式女聲（CMU ARCTIC clb） | CMU ARCTIC，可作任何用途 | 77 MB |
| `us_m` | 美式男聲（CMU ARCTIC bdl） | 同上，和 `us_f` 是同一個檔案 | 共用 |

VCTK 和 ARCTIC 是多人模型，用 `sid`（說話者編號）選人。揀人的方法：用 lapwing 辨識 14 個測試字的合成聲音，揀總分最高的。英式男聲試了 p226、p232、p243、p254、p258 和 northern_english_male，p243 最高；美式男聲 bdl 和 rms 都比 joe（CC0）高。

沒有用 lessac、alan、amy、ryan 等聲音，因為它們的訓練資料只限非商業用途。

## 速度和記憶體

- 換另一個聲音檔案時，先釋放舊的模型，否則兩個 60–77 MB 的模型同時留在 WASM 記憶體，手機會越用越慢。同一個檔案的兩個說話者（美式男女聲）切換不用重新載入。
- 合成一次只做一個（WASM 是單執行緒），合成好的聲音留在記憶體（最多 80 段）。
- 選字後，在背景先合成整個字和每個音節（`StudyTTS.prefetch`），之後按掣會即時播放。背景合成一次只排一段，所以按掣最多等一段。
- 連續快速按掣時，只播最後按的那一個，舊的不會遲來播放。
- 按掣後，到聲音開始之前，按鈕會顯示 ⏳；出錯會在頁底顯示訊息。

## 測試結果（2026-12-26，電腦上的 headless Chrome）

- 載入約 1.7 秒（已下載），每個字合成約 0.15–0.3 秒。
- 抽 233 個字比較 `normalize()` 和 espeak 的輸出：大部分只差次重音或 espeak 本身猜的讀法（例如 `ɐ`、`ᵻ`），系統性的差異已修正。
- 用 lapwing 辨識合成的聲音：think、very、canyon 等字辨識正確，但 lapwing 常把字尾的 `l` 聽成 `oʊ`（signal → `sɪknoʊ`），這似乎是 lapwing 的問題，不是合成的問題。**音質要在手機上用耳朵確認。**

## 未完成

- 在 Android 上試聽，確認音節和讀錯版本是否清楚。
- 已放進生字卡（2026-12-26）：單字詳情的「逐個音節聽」，以及檢查發音結果的「▶ 正確／▶ 你讀成／▶ 我的錄音」。
