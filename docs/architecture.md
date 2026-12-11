# 見本の作り（全体の図）

この見本が、どんな部品でできていて、部品どうしがどうつながっているかを図で示します。
図の下には、同じことを文でも書いてあります（図が出ない所で読むときは、文のほうを読んでください）。

コードの読み方の順番と、ファイルの一覧は [docs/README.md](README.md) にあります。

---

## 1. 全体の図

```mermaid
flowchart LR
  P["Pyokomin<br>（サーバー）"]
  subgraph APP["この見本（ブラウザの中）"]
    direction LR
    C["つなぐ部品<br>src/pyokomin-client.js"]
    subgraph SCR["画面（screens/画面の名前/）"]
      direction TB
      L["決まり<br>画面の名前-logic.js"]
      V["描く所<br>画面の名前-view.js"]
    end
    subgraph PG["ページ"]
      direction TB
      I["入口のページ<br>pages/index.html + app.js"]
      S["その画面だけのページ<br>meter.html・comments.html"]
    end
  end
  P <-- "WebSocket" --> C
  C -- "イベントを配る" --> V
  V -- "計算を頼む" --> L
  PG -- "画面を置き、つなぐ部品を渡す" --> V

  classDef copy fill:#d9f2e3,stroke:#1f8a4c,color:#123;
  classDef change fill:#ffe3ef,stroke:#c0296b,color:#311;
  classDef server fill:#eeeeee,stroke:#777,color:#222;
  class C copy;
  class L,V,I,S change;
  class P server;
```

色の意味: **緑**はそのまま写して使う所、**桃色**は作る画面ごとに変える所、灰色は Pyokomin の側です。

**文で書くと:**

- いちばん外にあるのが **Pyokomin**（サーバー）です。Pyokomin は同じ PC の中で WebSocket の口を開いています（仕様書 §2・§3）。
- その口につなぐのが **つなぐ部品** `src/pyokomin-client.js` です。名乗り・頼みと返事・回数の上限・つなぎ直し・続きからを受け持ち、届いたイベントを種類ごとに配ります。画面のことは何も知りません。**この部品はそのまま写して使います**（変えなくてよい所）。
- つなぐ部品からイベントを受け取るのが **画面** です。画面は1つのフォルダ（`screens/<画面>/`）で、中は2つに分かれています。
  - **決まり**（`<画面>-logic.js`）: 受け取った物を、画面に出す形に直す計算だけをします。画面（DOM）には触りません。試験はここを見ます。
  - **描く所**（`<画面>-view.js`）: 画面の部品を作り、イベントを受けたら決まりに計算を頼み、結果を描きます。
- 画面を置くのが **ページ** です。入口のページ（`pages/index.html` と `pages/app.js`）はタブで全部の画面を並べ、その画面だけのページ（`screens/meter/meter.html`・`screens/comments/comments.html`）は1つの画面だけを置きます。ページは画面を置いて、つなぐ部品を画面に渡します。
- **画面とページは、作るものに合わせて変える所**です。

---

## 2. 三つの層と、層どうしの約束

```mermaid
flowchart TB
  subgraph L1["つなぐ部品（PyokominClient）"]
    direction LR
    m1["connect() / close()"]
    m2["request() / properties() / subscribe() / history()"]
    m3["on() / off()"]
  end
  subgraph L2["画面の決まり（*-logic.js）"]
    direction LR
    g1["計算だけ・DOM に触らない<br>Node の試験で確かめる"]
  end
  subgraph L3["画面の描く所（*-view.js）"]
    direction LR
    v1["mount(host) で作る"]
    v2["attach(client) で部品を受け取る"]
  end
  subgraph L4["ページ"]
    direction LR
    p1["入口のページ: タブで全部を置く"]
    p2["その画面だけのページ: 1つを置く"]
  end
  L4 -- "mount(host) を呼び、attach(client) で渡す" --> L3
  L3 -- "on() で聞く・request() などで頼む" --> L1
  L3 -- "計算を頼む" --> L2

  classDef copy fill:#d9f2e3,stroke:#1f8a4c,color:#123;
  classDef change fill:#ffe3ef,stroke:#c0296b,color:#311;
  class L1 copy;
  class L2,L3,L4 change;
```

**文で書くと:**

### つなぐ部品（`src/pyokomin-client.js`・外に出す名前は `PyokominClient` の1つ）

画面のことは知りません。外から使う口は次の3つの組だけです。

| 組 | 口 | すること |
|---|---|---|
| つなぐ | `connect()`・`close()` | つなぐ・切る。切れたら間を空けて、自分でつなぎ直す |
| 頼む | `request()`・`properties()`・`subscribe()`・`history()` | 頼みを送り、返事を Promise で返す（仕様書 §4-3） |
| 聞く | `on()`・`off()` | イベントを種類ごとに受け取る。`'status'`・`'event'`・`'resume'`・`'dropped'`・`'raw'` の知らせもここで受ける |

ほかに、いまの様子を読むための値として `state`（つながりの様子）・`scope`（鍵の見せる範囲）・`lastEventId`（最後に受け取ったイベントの ID）・`subscription`（いまの購読の写し）を持っています。

### 画面の決まり（`screens/<画面>/<画面>-logic.js`）

- 計算だけをします。画面（DOM）にも、つなぐ部品にも触りません。
- 履歴を読むような「外に頼む」所は、頼む関数を外から渡してもらいます（例: `MeterModel` と `HistoryPager` は、作るときに `history` の関数を受け取ります）。
- だから Node の試験（`test/*.test.mjs`）で、そのまま確かめられます。

### 画面の描く所（`screens/<画面>/<画面>-view.js`）

どの画面も同じ形の約束（**画面の約束**）を守ります。

1. `mount(host)` で、渡された置き場所 `host` の中に画面の部品を作ります。返り値は `{ attach }` を持つ物です。
2. `attach(client)` で、つなぐ部品を受け取ります。中で `client.on()` を呼んで聞き手を足し、必要なら `client.history()` などで頼みます。

`mount()` と `attach()` を分けてあるのは、つなぐ部品がまだ無いうちから画面を出しておき、あとで「つなぐ」を押したときに部品を渡すためです。入口のページでは「つなぐ」を押すたびに新しい部品が作られ、そのたびに `attach()` が呼ばれます。

例外が1つあります。「つなぐ」画面（`screens/connect/connect-view.js`）はこの約束の形をとっていません。入口のページの決まった入力欄（番号・鍵・ボタン）に直接つながり、つなぐ部品を作る係です。作った部品は、ほかの画面へ渡すための一覧（`window.pyokominSample.listeners`）を回して配ります。

### ページ

- 画面を置いて、つなぐ部品を渡すだけです。
- 入口のページ（`pages/app.js`）は、タブの切り替えと、各画面の `mount()` を呼んで「部品ができたら `attach()` する」関数を一覧に足す所です。
- その画面だけのページ（`screens/meter/meter-page.js`・`screens/comments/comments-page.js`）は、保存した番号と鍵で自分で部品を作り、1つの画面に `attach()` して、その画面に要る物だけを購読します。

---

## 3. 1通の発言が、コメント欄の1行になるまで

```mermaid
sequenceDiagram
  participant P as Pyokomin
  participant WS as WebSocket（ws.onmessage）
  participant C as つなぐ部品 PyokominClient
  participant V as 描く所 comments-view.js
  participant L as 決まり comments-logic.js
  P->>WS: chat.message のイベント（JSON の文字）
  WS->>C: _open() の中の ws.onmessage
  C->>C: JSON.parse()・_emit('raw')
  C->>C: _onMessage(): replyTo が無く eventId がある → イベント
  C->>C: dropped があれば _emit('dropped')・lastEventId を覚える
  C->>V: _emit('event')、続けて _emit('chat.message')
  V->>V: 見ている配信（streamId()）のイベントか確かめる
  V->>L: CommentList.add(data)
  L->>L: 同じ ID・消した ID なら足さない
  L->>L: toRow(): safeLinkUrl()・safeImageUrl()・markLabels()・kindLabel()
  L-->>V: 行の形（文字・リンク・絵文字の部品）
  V->>V: append(): renderRow() で li を作る（文字は textContent）
  V->>V: trim(): 上限で押し出した行を画面から外す
```

**文で書くと:**

1. Pyokomin が `chat.message` のイベントを1通送ります（仕様書 §5-3）。
2. つなぐ部品の `_open()` が付けた `ws.onmessage` が受け取り、`JSON.parse()` で読みます。やり取りの記録のために、生の文字を `'raw'` の知らせとしても配ります。
3. `_onMessage()` は、まず `dropped` が付いていれば `'dropped'` の知らせを配ります（捨てた数は「次に届く1通」に付き、それが返事のこともあるため・仕様書 §8）。そのあと届いた物を分けます。`replyTo` があれば頼みへの返事、`eventId` があればイベント、どちらも無ければ無視です（仕様書 §4-1・§12）。
4. イベントなら、`lastEventId` に覚えます（つなぎ直したときの「続きから」に使う）。
5. `'event'`（全部のイベント）の聞き手に配り、続けて種類の名前（ここでは `'chat.message'`）の聞き手に配ります。
6. コメント欄の描く所は、`attach()` のときに `client.on('chat.message', …)` で聞き手を足してあります。まず、いま見ている配信（`streamId()`）のイベントかを確かめます。
7. 決まりの `CommentList.add()` に渡します。同じ発言がもう一覧にある、または消した発言なら、何もしません。
8. 足すときは `toRow()` で行の形に直します。リンクは `safeLinkUrl()`（https だけ）、画像は `safeImageUrl()`（https で、決まった画像の置き場所だけ）を通し、印は `markLabels()`、スパチャやメンバーの一言は `kindLabel()` で言葉にします。
9. 描く所の `append()` が `renderRow()` で行（`li`）を作ります。文字はどれも `textContent` かテキストのノードで入れ、HTML としては読ませません（仕様書 §13）。
10. `trim()` が、上限を超えて一覧から押し出された古い行を、画面からも外します。

---

## 4. 名乗りと、つなぎ直し

```mermaid
sequenceDiagram
  participant Pg as ページ（connect-view.js など）
  participant C as つなぐ部品 PyokominClient
  participant P as Pyokomin
  Pg->>C: connect()
  C->>C: _open(): status connecting
  C->>P: WebSocket でつなぐ
  P->>C: auth.challenge（乱数）
  C->>C: _auth(): sign() → hmacSha256()（無ければ hmacSha256Fallback()）
  C->>P: auth（鍵の ID と印）
  P->>C: auth.ok（scope）
  C->>C: 待つ間を初めに戻す・status open
  Pg->>C: 初めての open で subscribe()
  C->>P: subscribe（_sendSubscribe(false)）
  P->>C: subscribed
  P--)C: イベントが続く（lastEventId を覚えていく）
  Note over C,P: 線が切れた
  C->>C: ws.onclose → _failPending('closed') → _afterClose(code)
  alt 4401・4409（鍵が使えない）
    C->>Pg: status stopped（つなぎ直さない）
  else それ以外
    C->>Pg: status waiting（retryInMs）
    C->>C: 待つ（1 秒・2 秒・4 秒…30 秒まで）
    C->>C: _open()
    P->>C: auth.challenge
    C->>P: auth
    P->>C: auth.ok
    C->>P: subscribe ＋ resumeFrom = lastEventId（_sendSubscribe(true)）
    alt Pyokomin が続きを持っていた
      P->>C: subscribed（resume: ok）
      P--)C: 切れていた間の分（resent: true）
    else 持っていなかった
      P->>C: subscribed（resume: gap）
      C->>Pg: 'resume' の知らせ（gap）→ 画面が履歴などで埋める
    end
  end
```

**文で書くと:**

1. ページ（入口のページでは「つなぐ」画面）が `connect()` を呼びます。鍵の形が違えば、つながずに `stopped` の様子を知らせて止まります。
2. `_open()` が WebSocket を開きます。Pyokomin はすぐ `auth.challenge`（乱数）を送ってきます（仕様書 §3）。
3. `_auth()` が `sign()` で印を作ります。印は、乱数の文字列の UTF-8 のバイトに、鍵の秘密で HMAC-SHA256 をかけた物です。ブラウザの `crypto.subtle` があればそれを使い、無ければ部品の中の自前の計算（`hmacSha256Fallback()`）を使います。送るのは鍵の ID と印だけで、鍵そのものは送りません（仕様書 §2・§3）。
4. 合っていれば `auth.ok` が届きます。部品は見せる範囲（`scope`）を覚え、つなぎ直しの待つ間を初めの長さに戻し、`open` の様子を知らせます。
5. ページは初めての `open` で `subscribe()` を呼び、購読を送ります（仕様書 §6）。部品は購読の中身を覚えておきます。
6. 線が切れると、`ws.onclose` から `_failPending('closed')`（返事を待っていた頼みを失敗にする）を呼び、`_afterClose()` に閉じる番号を渡します。
7. 番号が `4401`（鍵が違う）か `4409`（鍵を取り消した）なら、同じ鍵でつなぎ直しても通らないので、`stopped` を知らせて止まります（仕様書 §10）。
8. それ以外なら `waiting` を知らせ、間を空けてからつなぎ直します。間は 1 秒から始めて倍ずつ延ばし、30 秒で止めます（仕様書 §8）。
9. つなぎ直して名乗りが通ると、部品は覚えていた購読に `resumeFrom`（最後に受け取ったイベントの ID）を足して自分で送り直します。
10. Pyokomin が続きを持っていれば返事は `resume: ok` で、切れていた間の分が `resent: true` を付けて届きます。持っていなければ `resume: gap` で、部品は `'resume'` の知らせを配ります。画面はそれを受けて、履歴や `properties.get` で埋めます（仕様書 §8・§9）。

---

## 5. 変えたいこと → 触るファイル

| 変えたいこと | 触るファイル | すること |
|---|---|---|
| 見た目（色・大きさ・並び） | `pages/common.css` | 色は `:root` の変数にまとめてあります。明るい・暗いの両方があるので、両方を変えます |
| メーターの数え方（勢いの窓・目盛り） | `screens/meter/meter-logic.js` | `WINDOW_MS`・`LAG_MS`・`SCALE_STEPS` と `MomentumCounter`・`ScaleStepper` を変え、`test/meter-logic.test.mjs` を合わせます |
| コメント欄の行の形 | `screens/comments/comments-logic.js`（行に入れる中身）と `screens/comments/comments-view.js`（描き方） | 中身は `toRow()`、描き方は `renderRow()` です。履歴の画面も `renderRow()` を使うので、両方に効きます |
| 新しい画面を足す | `screens/<画面>/` を作り、`pages/index.html` と `pages/app.js` に足す | 下の「新しい画面の作り方」 |
| OBS 用の、その画面だけのページを作る | `screens/<画面>/<画面>.html` と `screens/<画面>/<画面>-page.js` | `screens/meter/meter.html` と `screens/meter/meter-page.js` を写して名前を変えます |
| つなぐ部品だけを自分のアプリに使う | `src/pyokomin-client.js` | このファイルを写して `<script src>` で読みます（[docs/start-your-app.md](start-your-app.md)） |

**新しい画面の作り方（画面の約束を守る形）:**

1. `screens/<画面>/` のフォルダを作ります。
2. `<画面>-logic.js` を作り、計算だけを書きます。形はほかの決まりと同じにします（関数1つで包み、外に出す名前を1つだけ持ち、Node では `module.exports`、ブラウザでは `globalThis` の名前に置く）。
3. `test/<画面>-logic.test.mjs` を作り、決まりを Node の `createRequire` で読んで確かめます（ほかの試験と同じ形）。
4. `<画面>-view.js` を作ります。外に出すのは `mount(host)` の1つで、返り値に `attach(client)` を持たせます。`mount()` では部品を作るだけにし、`attach()` で `client.on()` を呼んで聞き手を足します。文字は `textContent` で入れます。
5. `pages/index.html` に、決まり → 描く所の順で `<script src>` を足し、タブのボタンと置き場所（`<div id="…-host">`）を足します。描く所が `PyokominStreamsLogic` などほかの決まりを使うなら、その決まりも先に読みます。
6. `pages/app.js` に、`mount()` を呼んで `app.listeners` に「`attach()` する関数」を足す2行を書きます。
7. 購読しないと届かないイベント（`chat.message` など）を使うなら、購読の種類に入っているかを確かめます（仕様書 §5-2・§6）。

**文で書くと:** 見た目は `pages/common.css` だけで変えられます。数え方や行の中身は、決まり（`*-logic.js`）の関数を変え、試験を合わせます。描き方は描く所（`*-view.js`）です。新しい画面は、決まりと描く所の2つのファイルを作り、入口のページの HTML に読み込みとタブを、`pages/app.js` に `mount()` と `attach()` の2行を足します。その画面だけのページは、メーターの2つのファイルを写して作ります。自分のアプリでつなぐ部品だけを使うなら、`src/pyokomin-client.js` を写すだけです。
