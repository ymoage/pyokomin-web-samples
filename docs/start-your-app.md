# 自分のアプリを始める

この見本から、自分のアプリを始める手順です。

## 1. 写すファイル

1. つなぐ部品 `src/pyokomin-client.js` を写します。変えなくてかまいません（画面のことを知らない作りです）。
2. 使いたい画面のフォルダ `screens/<画面>/` を1つ写します。中の決まり（`<画面>-logic.js`）と描く所（`<画面>-view.js`）を使います。
3. 描く所がほかの画面の決まりを使っていれば、それも写します。
   - 絞り込み・出来事・履歴・やり取りの記録は、配信の様子の決まり `screens/streams/streams-logic.js` を使います。
   - 履歴は、コメント欄の決まりと描く所（`screens/comments/comments-logic.js`・`screens/comments/comments-view.js`）も使います。
4. 見た目が要れば `pages/common.css` も写します。

## 2. ページに置く

HTML で、つなぐ部品 → 決まり → 描く所の順に読み、画面の約束（`mount(host)` と `attach(client)`）で置きます。いちばん短い形は、その画面だけのページ（`screens/meter/meter.html` と `screens/meter/meter-page.js`）です。

```js
const view = window.PyokominMeterView.mount(document.getElementById('meter-host'));
const client = new PyokominClient({ url: `ws://127.0.0.1:${port}/api/v1/events`, token });
view.attach(client);
client.on('status', (s) => {
  if (s.state === 'open' && !subscribed) {
    subscribed = true;
    client.subscribe({ types: ['chat.message'], light: true }).catch(() => {});
  }
});
client.connect();
```

- 購読は、初めて `open` になったときに1回だけ送ります。つなぎ直したときは、つなぐ部品が覚えた購読を「続きから」で送り直します（[client.md](client.md) の ⑤）。
- 要る物だけを購読します。本文が要らなければ `light: true` にすると、本文や名前を受け取らずに済みます（仕様書 §6-1）。
- 画面を使わず、つなぐ部品だけを使ってもかまいません。そのときは `client.on()` で聞き手を足して、自分で描きます。

## 3. 鍵の扱い

- この見本は、鍵をブラウザの保存領域（`localStorage`）の中にだけ置きます。**URL にも画面にも出しません。** 入力欄は伏せ字です。仕様書 §2 に「鍵を URL・記録（ログ）・画面の写しに出さないでください」「利用者だけが読める所に置きます」とあります。
- その画面だけのページは、入口のページの「つなぐ」で保存した番号と鍵を読みます。鍵を URL に入れて渡す形にはしていません（`screens/meter/meter-page.js` のコメント「鍵は URL に入れない」）。
- やり取りの記録を出すなら、名乗りの印と鍵を伏せます（つなぐ部品の `'raw'` は印を伏せてあり、やり取りの記録の画面は鍵の形も伏せます）。
- 鍵そのものは送りません。送るのは鍵の ID と印だけです（仕様書 §3）。
- 要らなくなった鍵は、Pyokomin の設定で取り消せます。取り消した鍵でつなぐと `4409` で切れ、つなぐ部品はつなぎ直しをやめます（仕様書 §10）。

## 4. OBS のブラウザソースに入れる

- その画面だけのページ（`screens/meter/meter.html`・`screens/comments/comments.html`）を、OBS のブラウザソースで開きます。
- ページは、入口のページの「つなぐ」で保存した番号と鍵を、開いたブラウザの保存領域（`localStorage`）から読みます。保存領域はブラウザごとに別なので、OBS の中で開くときは、OBS の中のブラウザにも番号と鍵が保存されている必要があります。保存されていなければ、ページは「つなぐ」で保存してから開くよう案内を出して、つなぎません。
- 背景を透かすには、URL の終わりに `?bg=clear` を付けます。ページは `body` に `clear` の印を付け、`pages/common.css` が背景を透明にします（文字が読めるよう、数の欄とコメントの色も変えます）。
- 自分の画面でも同じ形にするなら、`screens/meter/meter.html` と `screens/meter/meter-page.js` を写して名前を変えます。

## 5. 受け取った物の扱い

- 本文・名前・題名などは、誰でも書ける文字です。必ず `textContent` で入れ、HTML として読ませないでください（仕様書 §13）。
- 画像は https で、決まった置き場所の物だけ読みます。コメント欄の決まりの `safeImageUrl()` をそのまま使えます（[comments.md](comments.md)）。
- 知らない欄・知らない種類・知らない値は無視します（仕様書 §12）。v1 の中で増えることがあります。

## 6. Pyokomin だけで試す（テストモード）

本物の配信が無くても、Pyokomin の **設定 → 連携** の［テストのイベントを流す］で、試しのイベントとプロパティを本物の口から流せます（仕様書 §14・仕様の版 1.1 から）。仮のサーバー（`tools/fake-server.mjs`）は Pyokomin のまねですが、テストモードは Pyokomin そのものなので、名乗り・鍵の範囲・購読の絞り・軽い形・呼び名・上限が本物どおりに効きます。

- 連携の鍵が1つ以上あるときだけ使えます。作ったアプリをつないでから始めてください。
- **テストの配信**が1本、`streams` に増えます（`videoId` は `test-` で始まる作り物・`info.test` が `true`）。本物の配信を開いていなければ、テストの配信が焦点になります。
- 流したイベントには外枠に `test`（`scenario`・`step`・`label`）が付きます。Pyokomin のテストモードの窓に、送った物の一覧と、つないでいるアプリごとの届き方（届けた・購読で届けていない・軽い形で届けた・遅れで捨てた）が出るので、`test.label` で見比べてください。この見本の「やり取りの記録」の画面（`screens/rawlog/`）でも、届いた物をそのまま見られます。
- 本番の数え（合計・勢いなど）からテストを外すなら、外枠に `test` がある物・`info.test` が `true` の配信を数えないでください（仕様書 §13）。
- 止めるとテストの配信は閉じます。止め忘れても 10 分で止まります。
