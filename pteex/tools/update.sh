#!/bin/sh
# 把一份 PTE 預測 PDF 合併進題庫。題庫放在 repo 以外的資料夾（預設 ~/pte-data），不會被 commit。
# usage: pteex/tools/update.sh <pdf> <source_id> <YYYY-MM> [data_dir]
#   例：pteex/tools/update.sh ~/Downloads/2025-12.pdf apeuni-2025-12 2025-12
set -e
TOOLS=$(cd "$(dirname "$0")" && pwd)
DATA=${4:-$HOME/pte-data}
mkdir -p "$DATA"
python3 -I "$TOOLS/extract.py" "$1" "$2" "$DATA"
python3 -I "$TOOLS/merge.py" "$DATA/bank.json" "$DATA/sources/$2.json" --period "$3"
echo "完成。把 $DATA/bank.json 傳到手機，在 app 的「題庫」按「匯入新題庫」。"
