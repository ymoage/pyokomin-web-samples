# つなぐ部品 `PyokominClient`

ファイル: `src/pyokomin-client.js`

Pyokomin の「イベントとプロパティ」の口につなぐ部品です。画面のことは何も知りません。自分のアプリを作るときは、このファイルをそのまま写して使えます。

外に出す名前は `PyokominClient` の1つだけです。ブラウザでは `<script src>` で読むと `PyokominClient` が使え、Node では `require` で読めます。

```js
const client = new PyokominClient({ url: 'ws://127.0.0.1:8080/api/v1/events', token: '貼ってもらった鍵' });
client.on('chat.message', (ev) => { /* ev.data */ });
client.on('status', (s) => { /* s.state */ });
client.subscribe({ types: ['chat.message', 'chat.deleted'] });
client.connect();
```

使える口:

| 口 | すること |
|---|---|
| `connect()` | つなぐ。切れたら自分でつなぎ直す |
| `close()` | 切る（つなぎ直しもやめる） |
| `on(type, fn)`・`off(type, fn)` | 聞き手を足す・外す。`on()` の返り値の関数を呼んでも外せる |
| `request(type, body)` | 頼みを送り、返事を Promise で返す |
| `properties()` | プロパティの全部を読む（`properties.get`） |
| `subscribe(opts)` | 購読する。つなぎ直したら自分で送り直す |
| `history(stream, opts)` | 履歴の1ページを読む |

`on()` で受け取れる知らせ（イベントの種類のほかに）:

| 名前 | 中身 |
|---|---|
| `'status'` | つながりの様子 `{ state, code?, reason?, retryInMs?, scope? }`。`state` は `connecting`・`open`・`waiting`・`stopped`・`closed` |
| `'event'` | 全部のイベント |
| `'dropped'` | `{ count }` Pyokomin が遅れのため捨てた数 |
| `'resume'` | `{ result }`（`'ok'` か `'gap'`）つなぎ直したときの「続きから」の結果 |
| `'raw'` | `{ dir, text }`（`dir` は `'in'` か `'out'`）やり取りの生の文字（名乗りの印は伏せてある） |

以下、部品の中の仕組みを順に説明します。

---

## ① 名乗り（仕様書 §2・§3）

流れ: `auth.challenge` が届く → 印を作る → `auth` を送る → `auth.ok` が届く。

- 鍵の文字列は `pyk1.<鍵のID>.<秘密>` の形です。作るときに `parseToken()` で読み、鍵の ID と、秘密（base64url を開いた 32 バイト）に分けておきます。形が違えば `connect()` はつながずに `stopped` を知らせます。
- `auth.challenge` が届くと `_auth()` が `sign()` を呼びます。印は「`challenge` の文字列そのものの UTF-8 のバイト」に秘密で HMAC-SHA256 をかけ、base64url（`=` なし）にした物です。`challenge` を base64 として開く必要はありません。
- HMAC は `hmacSha256()` が作ります。ブラウザの `crypto.subtle` があればそれを使い、無ければ部品の中の自前の計算（`sha256()` と `hmacSha256Fallback()`）を使います。ブラウザの `crypto.subtle` は安全な文脈（https や localhost など）でしか使えず、ページの開き方によっては使えないことがあるため、自前の計算を持っています。使えるときは `crypto.subtle` を使います。作るときの `subtle` に `null` を渡すと、自前の計算だけを使います（試験 `test/hmac.test.mjs` は、どちらの計算も決まった試験の値と Node の計算に合い、2つが同じ印を作ることを確かめています）。
- 送るのは鍵の ID と印だけで、鍵そのものは送りません。やり取りの記録（`'raw'`）には、印を「（伏せた）」に置き換えた文を渡します。
- `auth.ok` が届くと、見せる範囲（`scope`）と、鍵で「呼び名を含める」を選んだか（`nickname`・仕様の版 1.1 から）を覚え、`open` を知らせます。

## ② 頼みに ID を付け、返事と結ぶ（仕様書 §4-3）

- `request()` は、頼みに `r1`・`r2`… の `id` を付けて送り、`id` と Promise の組を `_pending` に覚えます。
- 返事には同じ値が `replyTo` で付いてきます。`_onMessage()` は `replyTo` で `_pending` を引き、その Promise を終えます。返事は頼んだ順に届くとは限らない（履歴の読みは時間がかかる）ので、順番ではなく `replyTo` で結びます。
- 返事の `type` が `error` なら失敗にします。失敗の `code` に `error` の値（`rateLimited`・`unknownStream` など）が入ります。
- つないでいないときに頼むと `notOpen` で、返事を待っている間に切れると `closed` で失敗します（`_failPending()`）。

## ③ 回数の上限を守るために待つ（仕様書 §11）

- Pyokomin は線ごとに、`properties.get` と `subscribe` を合わせて 10 秒に 10 回、`history` を 10 秒に 5 回まで受けます。超えると `rateLimited` で断られます。
- 部品の中の `Limiter` が、送った時刻を覚えておき、上限に届きそうなら送らずに待たせます。いちばん古い時刻が 10 秒の窓から出たら、待っていた頼みを送ります（`take()` と `pump()`）。待つ長さには 1 ミリ秒の余裕を足しています。Pyokomin も「窓の長さがたったら数えない」で数えますが、時計を読む所が違う（部品は送った時刻・Pyokomin は受けた時刻）ので、境目ちょうどに送ると、届く間のずれで上限に数えられることがあるためです。
- `history` 用と、それ以外の頼み用の2つの係を分けて持っています。
- 上限と窓の長さは、作るときの `limits` で変えられます（既定は仕様書 §11 と同じ）。

## ④ 切れたときの理由の言葉と、つなぎ直す間（仕様書 §8・§10）

- 線が切れると `_afterClose()` が閉じる番号を見ます。`closeReasonText()` が番号を利用者向けの言葉に直します（`4401` 鍵が違う、`4409` 鍵を取り消した、`4408` 5 秒以内に名乗れなかった、など）。知らない番号のときは「Pyokomin が起動していないか、番号が違う」と出します。
- `4401` と `4409` は、同じ鍵でつなぎ直しても通らないので、つなぎ直さずに `stopped` を知らせて止まります（仕様書 §10 の「同じ鍵でつなぎ直し続けないでください」）。
- それ以外は `waiting` を知らせ、`retryInMs` だけ待ってからつなぎ直します。待つ間は 1 秒から始めて倍ずつ延ばし、30 秒で止めます。名乗りが通ったら初めの 1 秒に戻します。間の長さは作るときの `retry` で変えられます。
- `close()` を呼んだあとは、切れてもつなぎ直しません。

## ⑤ 最後のイベントの ID を覚えて「続きから」を頼む・gap と dropped（仕様書 §6・§8）

- `_onMessage()` は、イベントが届くたびに `eventId` を `lastEventId` に覚えます。
- `subscribe()` は、購読の中身を覚えておきます（`resumeFrom` は覚えません）。つなぎ直して名乗りが通ると、`_sendSubscribe()` が覚えた購読に `resumeFrom: lastEventId` を足して自分で送り直します。購読は線ごとなので、つなぎ直したら送り直さないと届かなくなるためです（仕様書 §8）。
- 返事の `resume` が `ok` なら、切れていた間の分が `resent: true` で届きます。`gap` なら Pyokomin がもう持っていなかったということなので、`'resume'` の知らせで画面に伝えます。画面は履歴（`history()`）やプロパティ（`properties()`）で埋めます。
- 名乗りが通ったとき、送り直すかどうかは `open` を知らせる**前**に決めています。`open` の聞き手の中で初めて `subscribe()` を呼んだとき、それを最初の購読として扱い、二重に送らないためです。
- つなぎ直しの購読が失敗しても、エラーにはしません。次のつなぎ直しでまた送るためです。
- 届いた1通に `dropped`（遅れのため Pyokomin が捨てた数）が付いていれば、`'dropped'` の知らせを配ります。`dropped` は「次に届く1通」に付くので、イベントでなく頼みへの返事に付くこともあります。そのため `_onMessage()` は、返事かイベントかを分ける前に見ます（仕様書 §8）。
- 続きからの `resumeFrom` には、最後に受け取ったイベントの `eventId` を入れます。つないだ直後に届く `properties` はその線だけのイベントですが、その `eventId` でも Pyokomin は続きから送ります（仕様書 §8）。
- いまの購読の写しは `subscription` で読めます。ほかの画面が欄を足して送り直すとき（出来事の画面）に使います。

## ⑥ イベントを種類ごとに配る（仕様書 §4-1・§12）

- `_onMessage()` は、届いた物を3つに分けます。`replyTo` があれば返事（②）、`eventId` があればイベント、どちらも無ければ無視します。知らない物を無視するのは、v1 の中で欄や種類が増えることがあるためです（仕様書 §12）。
- イベントは、まず `'event'` の聞き手に、続けて種類の名前（`'chat.message'` など）の聞き手に配ります（`_emit()`）。
- 聞き手が例外を投げても、部品は止まりません（`console.error` で出して、次の聞き手へ進む）。

## 試験

`test/client.test.mjs` が、仮のサーバー（`tools/fake-server.mjs`）を相手に、名乗り・頼みと返事・購読・つなぎ直しと続きから・止める番号・回数の上限・履歴・軽い形・dropped を確かめています。仕様の版 1.1 の口（呼び名・テストの配信・続きからの線だけの eventId）と返事に乗った dropped は `test/fake-server-1-1.test.mjs` です。試験の分け方は [testing.md](testing.md) にあります。
