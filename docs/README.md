# コードの解説

この見本のコードを読むための手引きです。

## 読む順番

1. [architecture.md](architecture.md) — 全体の図。部品の分かれ方と、1通のイベントが画面に出るまでの流れ。**まずここから**
2. [client.md](client.md) — つなぐ部品 `PyokominClient`。名乗り・頼みと返事・回数の上限・つなぎ直し・続きから
3. 画面ごとの解説。見たい画面から読んでかまいません
   - [connect.md](connect.md) — つなぐ
   - [meter.md](meter.md) — メーター
   - [comments.md](comments.md) — コメント欄
   - [streams.md](streams.md) — 配信の様子
   - [filter.md](filter.md) — 絞り込み
   - [events.md](events.md) — 出来事
   - [history.md](history.md) — 履歴
   - [rawlog.md](rawlog.md) — やり取りの記録
4. [testing.md](testing.md) — 試験の分け方・仮のサーバー・Pyokomin のテストモードで試す
5. [start-your-app.md](start-your-app.md) — この見本から自分のアプリを始めるとき

仕様書（イベントとプロパティ 仕様書 v1）の節は「仕様書 §N」と書いています。仕様書の写しは `docs/spec/` にあります。

## ファイルの地図

| 置き場所 | 中身 |
|---|---|
| `src/pyokomin-client.js` | つなぐ部品 `PyokominClient`。写してそのまま使う所 |
| `screens/connect/connect-view.js` | 「つなぐ」画面。入口のページの入力欄につながり、つなぐ部品を作ってほかの画面に配る |
| `screens/meter/` | メーター（`meter-logic.js`・`meter-view.js`・その画面だけのページ `meter.html` と `meter-page.js`） |
| `screens/comments/` | コメント欄（`comments-logic.js`・`comments-view.js`・その画面だけのページ `comments.html` と `comments-page.js`） |
| `screens/streams/` | 配信の様子（`streams-logic.js`・`streams-view.js`） |
| `screens/filter/` | 絞り込み（`filter-logic.js`・`filter-view.js`） |
| `screens/events/` | 出来事（`events-logic.js`・`events-view.js`） |
| `screens/history/` | 履歴（`history-logic.js`・`history-view.js`） |
| `screens/rawlog/` | やり取りの記録（`rawlog-logic.js`・`rawlog-view.js`） |
| `pages/index.html`・`pages/app.js` | 入口のページ。タブで全部の画面を並べ、画面につなぐ部品を渡す |
| `pages/common.css` | 共通の見た目（明るい・暗いの両方） |
| `tools/fake-server.mjs` | 仮のサーバー。Pyokomin を起動しなくても動きを見られる（呼び名・テストの配信・筋書きのくり返しも） |
| `test/` | 試験（`node --test`・[testing.md](testing.md)） |

## 決まりと描く所の分け方

画面ごとのフォルダは、2つのファイルに分けてあります。

- **決まり**（`<画面>-logic.js`）: 受け取った物を画面に出す形に直す計算です。画面（DOM）にも、つなぐ部品にも触りません。外に頼む所（履歴を読むなど）は、関数を外から渡してもらいます。だから Node の試験でそのまま確かめられます。試験（`test/<画面>-logic.test.mjs`）は、この決まりを見ています。
- **描く所**（`<画面>-view.js`）: 画面の部品を作り、イベントを受けて決まりに計算を頼み、結果を描きます。外に出すのは `mount(host)` で、返り値の `attach(client)` でつなぐ部品を受け取ります（[architecture.md](architecture.md) の「画面の約束」）。

どのファイルも、モジュールにせず、関数1つで包んだ古い書き方で書いてあります。手元のファイルとして開いたページ（`file://`）でも `<script src>` で読めるようにするためです（`src/pyokomin-client.js` の冒頭のコメント）。決まりは、Node では `module.exports` で、ブラウザでは `globalThis` に置いた名前（例: `PyokominMeterLogic`）で使えます。

描く所のうち、いくつかはほかの画面の決まりも使います。たとえば「配信の様子」の決まり（`screens/streams/streams-logic.js`）の時刻の書き方や `StreamsStore` は、絞り込み・出来事・履歴・やり取りの記録の描く所でも使っています。履歴の描く所は、コメント欄の `toRow()` と `renderRow()` で行を描きます。ページに読み込む順番は、`pages/index.html` を見てください。

## 解説の書き方の決まり

- ファイルは `src/pyokomin-client.js` のように、リポジトリの一番上からの道で書きます。`<画面>` は画面の名前が入る所です。
- 関数は `` `sign()` `` や `` `CommentList.add()` `` のように、名前のあとに `()` を付けて書きます。
- 試験 `test/docs-names.test.mjs` が、解説に書いたファイルが本当にあるか、`()` を付けて書いた関数の名前がコードにあるかを確かめます。名前を変えたら、解説も合わせてください。
