# シュロ メモリアルロビー（GitHub Pages 公開用）

『ブルーアーカイブ』の非公式・非営利ファン作品です。Yostar / NEXON Games とは関係ありません。
クレジットとライセンスは `credits.html` と `LICENSE` を参照してください。

このフォルダ（`publish/`）は `make_publish.py`（v1.1.1）が `web/` から自動生成したものです。
直接編集せず、`web/` を直してから作り直してください。

BGM（`bgm.m4a`）収録済み。

## GitHub Pages での公開手順

1. GitHub で **public** リポジトリを新規作成する（例: `shuro-memorial-lobby`）。README などの初期ファイルは作らない。
2. この `publish/` フォルダの**中身**をリポジトリの `main` ブランチの**ルート**に置いて push する。

   ```sh
   cd publish
   git init -b main
   git add .
   git commit -m "Publish"
   git remote add origin https://github.com/<ユーザー名>/<リポジトリ名>.git
   git push -u origin main
   ```

   （`make_publish.py` で作り直しても `publish/.git` は消えません。）
3. リポジトリの **Settings → Pages** を開き、Source を **Deploy from a branch**、Branch を **`main`** / **`/ (root)`** にして Save。
4. 数分後に `https://<ユーザー名>.github.io/<リポジトリ名>/` で開けるようになります。

`.nojekyll` を置いているので、Jekyll の処理は行われずファイルがそのまま配信されます。

## ファイルサイズ

GitHub は 1 ファイル 100 MB を超えると push できません（50 MB を超えると警告）。
最大のファイルは `shuro02.p2lrt`（24.88 MB）で、上限を十分下回っています。
Git LFS は使わないので `.gitattributes` は不要です。

| ファイル | サイズ |
|---|---|
| `.nojekyll` | 0 B (0 bytes) |
| `LICENSE` | 34.33 KB (35,157 bytes) |
| `bgm.m4a` | 1.71 MB (1,794,453 bytes) |
| `credits.html` | 4.47 KB (4,580 bytes) |
| `cutin.mp4` | 4.87 MB (5,110,281 bytes) |
| `index.html` | 1.22 KB (1,248 bytes) |
| `lobby.css` | 2.94 KB (3,009 bytes) |
| `lobby.js` | 15.48 KB (15,852 bytes) |
| `lobby_bg.mp4` | 3.79 MB (3,977,177 bytes) |
| `p2l.js` | 35.71 KB (36,563 bytes) |
| `p2l_runtime.wasm` | 618.28 KB (633,116 bytes) |
| `shuro02.p2lrt` | 24.88 MB (26,083,588 bytes) |
