> **この文書は写しです。** 正は https://pyokomin.com/developers/events-v1.html にあります（仕様の版 1.1）。食い違ったときは pyokomin.com の方が正しいものとして読んでください。

# Pyokomin のイベントとプロパティ 仕様書 v1

> 仕様の版: **1.1**（`specVersion`）
> この文書は、Pyokomin からチャットの出来事と配信の様子を受け取るアプリ（ここでは「外部アプリ」と呼びます）を作る人のための説明書です。

## 1. あらまし

- Pyokomin は、開いている YouTube の配信のチャットを読み、その出来事を **WebSocket** で外部アプリへ渡します。
- 渡す物は2種類です。
  - **イベント**: 起きたこと（発言が届いた・消えた・配信が始まった など）。起きたときに1通ずつ届きます。
  - **プロパティ**: いまの様子（開いている配信・数えた数・固定メッセージ など）。つないだときに全部を渡し、変わったら新しい値を知らせます。
- v1 は**読むだけ**です。外部アプリから Pyokomin を操作することはできません。
- つなげるのは**同じ PC の中から**だけです。
- 送ったら忘れます。Pyokomin は外部アプリの受け取りを待ちません。遅い外部アプリの分は古いイベントから捨て、そのことを知らせます（§8）。

## 2. つなぐ前の準備

1. Pyokomin の **設定 → 連携** で、外部アプリごとに**連携の鍵**を作ります。
   - 鍵は `pyk1.<鍵のID>.<秘密>` の形の文字列です。作ったときに**1回だけ**表示されます。
     - `.` で3つに分かれ、1つ目はいつも `pyk1` です（ほかの頭の鍵は、この版の形ではありません）。
     - 鍵の ID は 16 進の小文字 16 文字（`0-9a-f`）です。
     - 秘密は base64url（`-` と `_` を使う）で、`=` は付けません（43 文字）。
     - 貼り付けで前後に空白や改行が付くことがあるので、外部アプリは前後の空白を外してから分けてください。`=` が付いていたら外して読んでかまいません。
   - 鍵を作るときに**見せる範囲**を選びます。
     - **数と状態だけ**（`counts`）: 発言の本文・名前・アイコンなどを渡しません（§6-1 の軽い形）。メーターのような道具はこれで足ります。
     - **コメントの本文まで**（`text`）: 全部を渡します。
   - 「コメントの本文まで」の鍵では、**呼び名を含める**かも選べます（既定は含めない・あとから設定で変えられます）。呼び名は、Pyokomin の利用者が手元で人に付けた名前です（§5-3 の `marks.nickname`）。
2. 同じ欄に出ている **つなぐ先**（`ws://127.0.0.1:<番号>/api/v1/events`）を外部アプリに入れます。
   - 番号はふつう 8080 です。ほかのアプリが使っていると別の番号になり、そのときは欄に知らせが出ます。
3. 連携の鍵が1つでもあれば、Pyokomin を起動するとサーバーは自動で始まります。

鍵の扱い:

- 鍵を URL・記録（ログ）・画面の写しに出さないでください。外部アプリの中の、利用者だけが読める所に置きます。
- 鍵そのものは送りません。§3 の印だけを送ります。
- 要らなくなった鍵は Pyokomin の設定で取り消せます。取り消すと、その鍵でつないでいる線はすぐ切れます。

## 3. つなぐ（名乗り）

```
外部アプリ                         Pyokomin
   | ---- WebSocket でつなぐ ------> |
   | <--- auth.challenge ----------- |  乱数
   | ---- auth -------------------> |  鍵の ID と、乱数への印
   | <--- auth.ok ------------------ |  見せる範囲
   | <--- properties（イベント）---- |  プロパティの全部
   | ---- subscribe --------------> |  （発言を受け取るなら）
   | <--- subscribed --------------- |
   | <--- イベントが続く ------------ |
```

1. つなぐと、Pyokomin がすぐ `auth.challenge` を送ります。

   ```json
   {"type": "auth.challenge", "specVersion": "1.1", "challenge": "q2Xc...（base64url の文字列）"}
   ```

2. 外部アプリは **5 秒以内**に `auth` を返します。

   ```json
   {"type": "auth", "keyId": "<鍵のID>", "signature": "<印>"}
   ```

   - `keyId` は鍵の文字列の2つ目の部分です。
   - **秘密**は鍵の文字列の3つ目の部分を base64url（`=` なし）として開いた 32 バイトです。
   - **印**は、`challenge` の**文字列そのものの UTF-8 のバイト**に、秘密で HMAC-SHA256 をかけ、その結果を base64url（`=` なし）にした文字列です。`challenge` を base64 として開く必要はありません。

3. 合えば `auth.ok` が届き、続けてプロパティの全部が `properties` イベントで届きます（§7）。

   ```json
   {"type": "auth.ok", "specVersion": "1.1", "scope": "text", "nickname": false}
   ```

   - `scope` は鍵の見せる範囲（`counts`・`text`）、`nickname` は鍵で「呼び名を含める」を選んでいるか（`true`・`false`・1.1 から）です。
   - `auth.ok` が届いたら、頼みを送ってかまいません。`properties` イベントは、その頼みの返事より先に届きます。

4. 合わない・5 秒以内に来ない・形が違うときは、線が切れます（§10）。

名乗りの前は、Pyokomin は `auth.challenge` のほかは何も送らず、`auth` のほかは何も受けません。

決まった値の例（作った印が合っているかの確かめに使えます。本物の鍵ではありません）:

| 物 | 値 |
|---|---|
| 鍵 | `pyk1.0123456789abcdef.AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8` |
| 秘密（16 進） | `000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f` |
| `challenge` | `q2XcTestChallenge_-0123456789` |
| 印 | `mpubzJ7-ABnshf1zzSdYoh8RLs5GjO_u0ukxD8eslX4` |

ブラウザで印を作る例（`crypto.subtle` が使えるとき）:

```js
async function sign(token, challenge) {
  const [, keyId, secretB64] = token.trim().split('.');
  const b64 = secretB64.replace(/-/g, '+').replace(/_/g, '/');
  const secret = Uint8Array.from(atob(b64 + '='.repeat((4 - b64.length % 4) % 4)), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(challenge)));
  const signature = btoa(String.fromCharCode(...mac)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return { keyId, signature };
}
```

## 4. やり取りの形

### 4-1. Pyokomin から届く物は3種類

| 種類 | 見分け方 | 例 |
|---|---|---|
| 名乗りの物 | `type` が `auth.challenge`・`auth.ok` | §3 |
| 頼みへの返事 | `replyTo` がある | `properties`・`subscribed`・`history`・`error` |
| イベント | `eventId` がある | `chat.message` など |

### 4-2. イベントの外枠

```json
{
  "specVersion": "1.1",
  "eventId": "8a1c...（UUID）",
  "seq": 1234,
  "type": "chat.message",
  "occurredAt": "2026-12-03T10:15:30.123456Z",
  "stream": {"videoId": "..."},
  "data": { }
}
```

- `eventId`: イベントごとに違う ID。つなぎ直したときの「続きから」に使います（§8）。
- `seq`: 届いた順の番号。Pyokomin が起動している間は増え続けます（起動し直すと 1 からです）。番号が飛んでも、それだけで抜けたとは限りません（購読で絞った分は届かないためです）。
- `occurredAt`: Pyokomin がそのイベントを作った時刻（UTC）。発言が YouTube で書かれた時刻は `data.message.publishedAt` を使ってください。
- 時刻はどれも ISO 8601 の UTC（末尾 `Z`）です。秒の下の桁は 0〜6 桁で決まっていません（`publishedAt` はいつも 6 桁）。桁の数を当てにせず、時刻として読んでください。
- `stream`: 配信ごとのイベントだけに付きます。どの配信の出来事かを表します。
- `data`: 中身。種類ごとに §5 のとおりです。
- `dropped`（あるときだけ）: この1通の前に、遅れのため捨てたイベントの数（§8）。返事（`replyTo` のある物）に付くこともあります。
- `resent`（あるときだけ）: 「続きから」で送り直した物は `true`（§8）。
- `test`（あるときだけ・1.1 から）: Pyokomin の**テストモード**（§14）が流した試しのイベントに付きます。`{"scenario": "basic", "step": 5, "label": "消された発言"}` の形で、`scenario` は筋書きの名前（1つずつ送った物は `manual`）、`step` は筋書きの何段目か（`manual` のときは `null`）、`label` は何を送ったかの短い説明（Pyokomin のテストモードの窓に出る説明と同じ文）です。本物のイベントには付きません。付くのは `stream` がテストの配信のイベントだけで、配信によらないイベント（`streams.changed` など）には付きません。`streams.changed` で増えた・減った配信がテストの配信かは、その配信の `info.test`（§7-2）で見分けてください（`videoId` が `test-` で始まることでも分かります）。

### 4-3. 頼みと返事

- 頼みには外部アプリが決めた `id`（1〜64 文字の文字列）を付けます。返事には同じ値が `replyTo` で付きます。
- 返事は頼んだ順に届くとは限りません（履歴は読むのに時間がかかるため、あとの頼みの返事が先に届くことがあります）。`replyTo` で結んでください。
- 1通は **4KB まで**です。
- 知らない種類の頼みには `{"replyTo": "...", "type": "error", "error": "unsupported"}` が返ります（線は切れません）。v1 の中で頼みの種類が増えることがあるためです。
- 形が違う頼み（欄の型が違う・知らない欄がある・長すぎる〔§11〕）は、線が切れます（`4400`）。

返事の `error` の値:

| 値 | わけ |
|---|---|
| `unsupported` | 知らない頼みの種類 |
| `rateLimited` | 回数の上限を超えた（§11） |
| `unknownStream` | 開いていない配信の履歴を頼んだ |
| `badCursor` | 履歴の `before` が読めない |
| `failed` | Pyokomin の中で読めなかった |

## 5. イベントの種類

### 5-1. 誰にでも届くイベント（購読しなくても届く）

| 種類 | `stream` | `data` |
|---|---|---|
| `properties` | なし | 名乗りが通った直後に1回。プロパティの全部（§7） |
| `streams.changed` | なし | `{"streams": [...]}` 開いている配信の一覧が変わった |
| `focus.changed` | なし | `{"videoId": "..." または null}` 焦点の配信が替わった |
| `lanes.changed` | あり | `{"lanes": [...]}` その配信のレーンの一覧が変わった |
| `info.changed` | あり | その配信の情報（§7-2） |
| `counters.changed` | あり | Pyokomin が数えた数（§7-2）。配信ごとに**最大1秒に1回**にまとめて届く |
| `youtube.changed` | あり | YouTube が出している数（§7-2） |
| `pinned.changed` | あり | いまの固定メッセージ（§7-2） |
| `poll.changed` | あり | いまのアンケート（§7-2） |
| `stream.started` | あり | `{"startedAt": "時刻" または null}` 待機所から配信が始まった |
| `stream.ended` | あり | `{}` 配信が終わった |
| `test` | なし | `{"message": "..."}` Pyokomin の設定で「テストを送る」を押した |

- `<名前>.changed` には、変わった部分ではなく**新しい値を丸ごと**入れます。
- 発言（`chat.message`）に、まだ知らせていないレーンの ID が入るときは、その前に `lanes.changed` が届きます。

### 5-2. 購読したときだけ届くイベント（§6）

| 種類 | 既定で選ばれる | `data` |
|---|---|---|
| `chat.message` | はい | 発言1件（§5-3） |
| `chat.deleted` | はい | `{"messageIds": ["...", ...]}` 消えた発言の ID。受け取っていない ID も混ざることがあるので、知らない ID は無視してください |
| `chat.effect` | いいえ | ギフトなどの演出の行（§5-4） |
| `share.arrived` | いいえ | Pyokomin のファイル共有が届いた（§5-5） |

### 5-3. `chat.message`（発言1件につき1通）

```json
{
  "origin": "live",
  "message": {
    "id": "...",
    "publishedAt": "2026-12-03T10:15:29.876543Z",
    "kind": "normal",
    "segments": [
      {"type": "text", "text": "こんにちは "},
      {"type": "emoji", "name": ":wave:", "imageUrl": "https://...", "custom": true},
      {"type": "link", "text": "example.com", "url": "https://example.com/"}
    ],
    "author": {
      "channelId": "UC...",
      "handle": "@someone",
      "iconUrl": "https://...",
      "memberBadgeUrl": "https://... または null",
      "role": "member",
      "memberMonths": 6
    }
  },
  "marks": {"firstComment": true, "channelVisit": null, "gapDays": null, "renamed": false, "own": false, "nickname": null},
  "lanes": ["<レーンのID>", ...]
}
```

**事実**（`message`）:

| 欄 | 意味 |
|---|---|
| `origin` | `live`（ライブの行）／`replay`（リプレイ欄の行）。購読の既定では `live` だけ届く |
| `id` | 発言の ID（YouTube の ID）。`chat.deleted` の ID と突き合わせる |
| `publishedAt` | YouTube で書かれた時刻（UTC・マイクロ秒まで）。**勢いなどの計算はこの時刻で** |
| `kind` | `normal`・`superchat`・`sticker`・`membership`（§12 のとおり増えることがある） |
| `segments` | 本文の部品。`text`（文字）・`emoji`（`name`・`imageUrl`・`custom`）・`link`（`text`・`url`）。https でない URL は `null` |
| `author.channelId`・`handle`・`iconUrl`・`memberBadgeUrl` | 書いた人。分からなければ `null` |
| `author.role` | `owner`（配信者）・`moderator`・`member`・`viewer`（一般）・`unknown` |
| `author.memberMonths` | メンバー歴（月の数・新規は 0）。メンバーでない・読めないときは `null` |
| `superchat` | `kind` が `superchat` のとき: `{"amount": "表示の文（例 ￥500）", "value": 500, "currency": "JPY", "tier": 数または null}` |
| `sticker` | `kind` が `sticker` のとき: `{"amount", "value", "currency", "imageUrl", "alt"}`（`imageUrl`・`alt` は `null` のことがある） |
| `membership` | `kind` が `membership` のとき: `{"type", "months", "levelName", "giftCount"}`。`type` は `join`（新規）・`milestone`（継続）・`gift`（ギフトを贈った）・`giftReceived`（ギフトを受けた） |

- 金額は、`amount` が人に見せる文、`value` が数です。通貨は `currency` で、分からないこともあります。通貨をまたいで足すときは、外部アプリが決めてください。

**見立て**（`marks`。Pyokomin が届いた瞬間に決めた物）:

| 欄 | 意味 |
|---|---|
| `firstComment` | この配信で、その人の最初の発言か（Pyokomin が記録を始めてから。途中から開いた配信では、それより前は分かりません）。`true`・`false`・`null`（**分からない**。例: リプレイを途中から読んだ所）。購読の `marks` の `firstComment` は `true` の物だけに合います |
| `channelVisit` | `first`（チャンネル初）・`returning`（おひさしぶり）・`null`。**自分のチャンネルの配信だけ**で付きます |
| `gapDays` | おひさしぶりの日数（`returning` のときだけ） |
| `renamed` | 最近 @ハンドルを変えた人か |
| `own` | Pyokomin でログインしている自分の発言か |
| `nickname` | その人に Pyokomin の利用者が付けた**呼び名**（文字）。呼び名が無い人・鍵で「呼び名を含める」を選んでいないとき・軽い形では `null`。届いた瞬間の呼び名で、あとで呼び名を変えても前に届いた発言は送り直しません。読み上げで名前を呼び名で読む、画面に呼び名を出す、などに使えます（1.1 から） |

**合ったレーン**（`lanes`）: その発言が合ったレーンの ID。名前はプロパティの `lanes` から引きます（§7）。届いた瞬間の条件で照らした結果です。「続きから」で送り直した発言には、今はもう無いレーン（消したレーン）の ID が入ることがあります。

- 同じ配信の同じ発言は1回だけ届きます。
- Pyokomin で配信を開く前の発言はイベントでは届きません。要るときは履歴を頼みます（§9）。

### 5-4. `chat.effect`

```json
{"key": "fx-...", "at": "時刻", "kind": "...", "raw": { }}
```

- YouTube の新しいギフトの行など、発言でない演出の行です。
- `kind` の値は YouTube の作りによって変わるので、**保証しません**。
- `raw` は YouTube の内部データ（計測の値を抜いた物）で、形は保証しません。軽い形では `null` です。

### 5-5. `share.arrived`

```json
{"kind": "file", "name": "ファイル名", "own": false}
```

- Pyokomin のファイル共有が届いたことの知らせです。`own` は自分が上げた物か。
- `kind` は v1 では `file` だけです（ほかの値が足されることがあります）。
- 軽い形では `name` が `null` です。

## 6. 購読（`subscribe`）

`chat.message` などの §5-2 のイベントは、購読するまで届きません。

```json
{"id": "s1", "type": "subscribe", "types": ["chat.message", "chat.deleted"], "origins": ["live"],
 "kinds": ["superchat"], "marks": ["firstComment"], "lanes": ["<レーンのID>"], "light": false, "resumeFrom": null}
```

- 欄はどれも省けます。省いた欄は絞りません。
- 何度でも出し直せます。あとの物が前の物を置き換えます。
- 返事は `{"replyTo": "s1", "type": "subscribed"}` です（`resumeFrom` があるときは §8）。

| 欄 | 中身 | 省いたとき |
|---|---|---|
| `types` | §5-2 の種類から選ぶ | `chat.message` と `chat.deleted` |
| `origins` | `live`・`replay` | `live` だけ |
| `kinds` | `chat.message` の `kind` | 全部 |
| `marks` | `firstComment`・`channelFirst`・`channelReturning`・`renamed`・`own` の**どれかが付いた**発言 | 全部 |
| `lanes` | レーンの ID の**どれかに合った**発言 | 全部 |
| `light` | `true` なら軽い形で受け取る | 鍵の範囲どおり |
| `resumeFrom` | 最後に受け取った `eventId`（§8） | 今から先だけ |

- `origins`・`kinds`・`marks`・`lanes` は `chat.message` だけを絞ります。
- 一覧に無い値を入れると、形が違う頼みとして線が切れます（`types`・`origins`・`kinds`・`marks`）。`lanes` は一覧で確かめないので、知らない ID を入れても切れません（どの発言にも合わないだけです）。

### 6-1. 軽い形

「数と状態だけ」の鍵でつないだとき、または `light: true` で購読したときは、人が書いた文と人を見分ける物を外した**軽い形**で届きます。

| 物 | 軽い形で外れる物（欄が無い、または `null`） |
|---|---|
| `chat.message` | `segments`・`author` の `channelId`・`handle`・`iconUrl`・`memberBadgeUrl`・`sticker` の `imageUrl`・`alt`・`marks` の `nickname` |
| `chat.effect` | `raw` |
| `share.arrived` | `name` |
| `pinned` | `text` |
| `poll` | `question`・選択肢の `text` |

`kind`・金額・`role`・`memberMonths`・`marks`（`nickname` を除く）・`lanes`・`id`・`publishedAt` と、数と配信の情報は残ります。

鍵の範囲より広い物は、頼んでも届きません。

## 7. プロパティ

名乗りが通った直後に `properties` イベントで、また `properties.get` を頼むと返事で、全部が届きます。

```json
{"id": "p1", "type": "properties.get"}
```

返事は `{"replyTo": "p1", "type": "properties", "data": { 下の全部 }}` です。名乗りの直後のイベントでは、同じ物が `data` に入ります。

```json
{
  "streams": [{"videoId": "...", "title": "...", "channel": {"id": "UC...", "name": "..."}}],
  "focus": "<videoId> または null",
  "version": {"app": "1.1.260", "specVersion": "1.1"},
  "lanes": {"<videoId>": [{"id": "...", "name": "すべて", "main": true}, ...]},
  "streamState": {
    "<videoId>": {"info": { }, "counters": { }, "youtube": { }, "pinned": null, "poll": null}
  }
}
```

### 7-1. 配信によらない物

| 名前 | 中身 | 変わったら |
|---|---|---|
| `streams` | 開いている配信（開いた順）。Pyokomin は同時にいくつも開ける | `streams.changed` |
| `focus` | Pyokomin でいま前に出ている配信 | `focus.changed` |
| `version` | Pyokomin の版と仕様の版 | 変わらない |
| `lanes` | 配信ごとのレーンの一覧（`id`・`name`・`main`〔Pyokomin の画面の「すべて」のタブのレーンか。全部の発言が入る〕） | `lanes.changed` |

### 7-2. 配信ごとの物（`streamState`）

まだ読めていない物は `null` か、欄がありません。

**`info`**（配信の情報）:

```json
{"title": "...", "channel": {"id": "...", "name": "..."}, "kind": "live", "premiere": false,
 "startedAt": "時刻", "own": false, "restriction": null}
```

- `kind`: `upcoming`（待機所）・`live`（配信中）・`ended`（終わった）・`null`。
- `premiere`: プレミア公開か。分からなければ `null`。
- `own`: Pyokomin でログインしている自分のチャンネルの配信か。
- `restriction`: 書き込みに制限があれば `restricted`。
- `test`（あるときだけ・1.1 から）: テストモードの配信なら `true`（§14）。

**`counters`**（Pyokomin が数えた数・配信の始まりからの合計）:

```json
{
  "comments": {"total": 1200, "owner": 3, "moderator": 20, "member": 400, "viewer": 770, "unknown": 7},
  "commenters": {"total": 310, "owner": 1, "moderator": 4, "member": 90, "viewer": 210, "unknown": 5},
  "firstCommenters": 300,
  "superchats": {"count": 12, "byCurrency": {"JPY": 15000, "USD": 20}},
  "stickers": {"count": 3, "byCurrency": {"JPY": 1200}},
  "memberships": {"join": 5, "milestone": 8, "gift": 2, "giftReceived": 15, "giftsTotal": 15},
  "lanes": {"<レーンのID>": 42},
  "countedFrom": "時刻",
  "complete": true
}
```

- 数はライブの行だけです（リプレイ欄の行は数えません）。
- `byCurrency` の鍵は通貨の記号（`JPY` など）で、通貨が分からない分は `"unknown"` に入ります。金額は小数のことがあります（`15000.0` のように出ることもあります）。
- `commenters` は人の数です。
- `countedFrom` は数え始めた時刻（Pyokomin の記録の最初）、`complete` は配信の始まりから記録があるかです。`false` のときは、それより前の分が欠けています。
- 数え終わる前は `counters` が `null` のことがあります。
- **勢い（1分あたりの件数）・割合・最高記録などの計算は持ちません。** 発言の `publishedAt` から外部アプリが出してください。

**`youtube`**（YouTube が出している数）:

```json
{"viewers": {"value": 1234, "readAt": "時刻"}, "likes": {"value": 567, "readAt": "時刻"}}
```

- 読めていない物は `null` です。高評価の数は、Pyokomin が読んでいる間だけ入ります（自分の配信では入りません）。

**`pinned`**（いまの固定メッセージ・無ければ `null`）: `{"text": "..."}`

**`poll`**（いまのアンケート・無ければ `null`）:

```json
{"question": "...", "choices": [{"text": "...", "percent": 40}], "votes": 120, "ended": false}
```

- `percent` は YouTube が見せているときだけ数です（見せていなければ `null`）。`votes` も読めなければ `null` です。

## 8. つなぎ直しと取りこぼし

- **遅い外部アプリ**: Pyokomin は外部アプリごとに送り待ちの列を持ちます。列が 500 通を超えると、古いイベントから捨てます。捨てたときは、次に届く1通に `"dropped": 捨てた数` が付きます。返事と名乗りの物は捨てません。
- **つなぎ直したとき**: 購読の `resumeFrom` に、最後に受け取った `eventId` を入れます。
  - Pyokomin が直近 1000 通の中にその `eventId` を持っていれば、返事が `{"type": "subscribed", "resume": "ok"}` になり、その次からの分が `"resent": true` を付けて送り直されます（今の購読と鍵の範囲で絞ります）。届く順は、この返事が先で、そのあとに送り直しの分です。
  - 送り直す発言に、この線へまだ知らせていないレーンの ID があれば、その前に**今の**レーンの一覧が `lanes.changed` で届きます。これは今の値なので `resent` は付きません。
  - 持っていなければ `"resume": "gap"` です。抜けた分は履歴（§9）や `properties.get` で埋めてください。
  - つなぎ直したときも、名乗りの直後に `properties` がまた届きます（§5-1）。プロパティはそれで今の値にそろうので、`gap` のときに埋めるのは、主にイベント（発言など）の抜けです。要るなら履歴（§9）で取ってください。
  - `resumeFrom` には、届いたイベントのどれの `eventId` を入れてもかまいません。つないだときの `properties` や、発言の前に届く `lanes.changed` のように、その線にだけ届いたイベントでも、Pyokomin はそのイベントを送った時点からの続きを送ります（そのあとの分が窓から押し出されていれば `gap`）。外部アプリは、種類を見分けずに最後に受け取った `eventId` を覚えればよいです。
- 購読は線ごとです。つなぎ直したら、名乗りのあとに購読をもう一度送ってください（送らなければ、購読したときだけ届くイベントは届きません）。
- つなぎ直すときは、間を空けてください（例: 1 秒・2 秒・4 秒…と延ばし、上限を決める）。

## 9. 履歴（`history`）

Pyokomin が持っている過去の発言を、頼んだときだけ返します。イベントとしては流しません（つないだ瞬間に昔のコメントが届いて困るアプリを作らないためです）。

```json
{"id": "h1", "type": "history", "stream": "<videoId>", "before": null, "limit": 100}
```

| 欄 | 中身 |
|---|---|
| `stream` | 開いている配信の videoId |
| `before` | 続きの印。最初は省くか `null`（いちばん新しい所から） |
| `limit` | 1〜200（省くと 100） |

返事:

```json
{"replyTo": "h1", "type": "history", "stream": {"videoId": "..."},
 "messages": [ { }, ... ], "next": "<続きの印> または null", "source": "record", "countedFrom": "時刻"}
```

- `messages` の1件は `chat.message` の `data` と同じ形で、**1ページの中は古い順**です。
- `next` を次の頼みの `before` に入れると、さらに前のページが返ります。`null` なら終わりです。印の中身は決まっていないので、組み立てたり読んだりしないでください。
- `source`: `record`（Pyokomin の記録から）／`memory`（記録の無い配信で、いま持っている分から）。
- `countedFrom`: 持っている分の最初の時刻。これより前は返せません。
- `lanes` と `marks` は、**頼んだときの今の条件**で照らします（イベントのときと違うことがあります）。
- 鍵の範囲・購読の `light` が軽い形なら、履歴も軽い形です。
- 公開しない行（削除の知らせなど）は飛ばすので、`messages` が `limit` より少ないことがあります。それでも `next` があれば続きがあります。

## 10. 切れるとき

WebSocket の閉じる番号（close code）:

| 番号 | わけ |
|---|---|
| `4400` | 形の違う1通（JSON でない・欄が違う・名乗りの前に別の物を送った・バイナリ） |
| `4401` | 鍵が違う・知らない鍵 |
| `4408` | 5 秒以内に名乗らなかった |
| `4409` | 鍵を取り消した |
| `4413` | 1通が 4KB を超えた |
| `4000` | Pyokomin が口を閉じた（終了・サーバーを止めた） |

WebSocket につなぐ前に断ることもあります（HTTP の答え）:

| 答え | わけ |
|---|---|
| `503` | つないでいる線が多すぎる（16 本まで） |
| `429` | 名乗りの失敗が続いた（同じ接続元から 1 分に 10 回で、1 分断る） |

- `4401`・`4409` で切れたら、鍵が使えないということです。同じ鍵でつなぎ直し続けないでください（利用者に知らせてください）。
- つなげないときは、Pyokomin が起動していないか、つなぐ先の番号が違うことが多いです。

## 11. 上限

| 物 | 上限 |
|---|---|
| つなぐ線 | 16 本 |
| 受ける1通 | 4KB |
| `properties.get` と `subscribe` | 合わせて 10 秒に 10 回（線ごと） |
| `history` | 10 秒に 5 回（線ごと） |
| 送り待ちの列 | 500 通（超えたら古いイベントから捨てる） |
| 続きからの窓 | 直近 1000 通 |
| 頼みの `id`・`history` の `stream` | 64 文字（超えたら `4400`） |
| `history` の `before` | 512 文字（超えたら `4400`） |
| 名乗りの `signature` | 128 文字（超えたら `4400`） |

- 回数には、受けた頼みだけを数えます。`rateLimited` で断られた頼みは数えません。

## 12. 互換の決まり

- v1 の中では**足すだけ**です。欄・イベントの種類・頼みの種類・`kind` などの値が増えることがあります。既にある欄の意味は変えず、消しません。
- 外部アプリは、**知らない欄・知らない種類・知らない値を無視**してください（落ちないでください）。
- 壊す変更は v2（別の口）で行います。
- `specVersion` は仕様の版で、Pyokomin の版とは別に数えます。

## 13. 受け取る側の注意

- 本文・名前・題名・固定メッセージ・アンケートの文は、配信を見ている誰でも書ける文字です。**文字として扱ってください**。HTML に入れるときは必ず逃がす（ブラウザなら `textContent` を使う）、読み上げのソフトの命令として読ませない、など。
- 画像の URL（絵文字・アイコン・バッジ・ステッカー）は https の物だけが入ります。読む前に、YouTube の画像の置き場所かどうかを確かめてください。Pyokomin 自身が読むのは次の置き場所だけです（ホスト名の完全一致。`*.` は、その下の名前すべて）: `yt3.ggpht.com`・`yt4.ggpht.com`・`*.googleusercontent.com`・`i.ytimg.com`・`www.gstatic.com`・`fonts.gstatic.com`（ふつうの絵文字の絵）。YouTube の都合で増えることがあるので、読めなかった画像は文字（絵文字なら `name`）で出す形にしておくと安全です。
- 受け取った内容を PC の外へ送るかは、外部アプリの判断です。送るなら、利用者にそのことを伝えてください。
- 鍵を記録や画面に出さないでください（§2）。
- テストモードの配信（§14）の出来事は、本番の数え（合計・勢いなど）に入れないでください。外枠に `test` がある物・`info.test` が `true` の配信で見分けられます。

## 14. テストモード（1.1 から）

本物の配信が無くても外部アプリを試せるように、Pyokomin は**試しのイベントとプロパティ**を流せます。

- Pyokomin の **設定 → 連携** の［テストのイベントを流す］で始めます。連携の鍵が1つ以上あるときだけ使えます。
- 本物の配信とは別の**テストの配信**が1本、`streams` に増えます。`videoId` は `test-` で始まる作り物で、YouTube の動画ではありません。`info.test` は `true` です。
- 決まった筋書きで、ひと通りのイベントとプロパティが流れます（配信の始まり・発言・スパチャ・ステッカー・メンバー・消された発言・ギフトの行・共有の知らせ・固定メッセージ・アンケート・数の変化・配信の終わり）。筋書きを1段ずつ進めることも、1つずつ送ることもできます。
- 名乗り・購読・軽い形・呼び名・上限・続きから・履歴は、本物の配信と同じ決まりで届きます。テストの配信の履歴を頼むと、テストモードの間に流した発言が返ります。
- 本物の配信を開いていないときは、テストの配信が焦点（`focus`）になります。本物の配信を開いているときは、焦点は本物の配信のままです（テストモードの窓で、テストの配信を焦点にすることもできます）。
- 止めるとテストの配信は閉じます（`streams` から外れます）。止め忘れても 10 分で止まります。
- Pyokomin のテストモードの窓には、送ったイベントの一覧（時刻・種類・`eventId`・説明・中身）と、つないでいる外部アプリごとの届き方（届けた・購読の絞りで届けていない・軽い形で届けた・遅れで捨てた）が出ます。外枠の `test.label` と見比べてください。

## 変更履歴

- 2026-12-10（1.1 の中・書き足しだけ）: §7-1 の見本で「すべて」のレーンの `name` を実物と同じ「すべて」に直し（前は「メイン」と書いていた）、`main` が画面の「すべて」のタブのレーンだと書いた
- 2026-12-06（1.1 の中・書き足しだけ）: C# の見本を作って分かった所を書き足した（§2 の鍵の形〔頭・鍵の ID の形・秘密の長さ・空白と `=`〕・§3 の決まった値の例・§11 の表が途中で切れていたのを直した・§4-2 の `test` が付くイベントの範囲）。Pyokomin の動きは変わらない
- 2026-12-06（1.1 の中）: §8 に、つなぎ直したときも名乗りの直後に `properties` が届くので、`gap` で埋めるのは主にイベントの抜けだと書いた（C# の見本で、gap のたびに properties.get を頼み直す形を作りかけたため）
- 2026-12-06（1.1 の中）: §8 `resumeFrom` に、その線にだけ届いたイベント（つないだときの `properties`・発言の前の `lanes.changed`）の `eventId` も使えると書いた。前の Pyokomin はこれを窓に持たず、いつも `gap` を返していた（同じ種類の `lanes.changed` が共有の物と線だけの物の両方あり、外部アプリからは見分けられないため、Pyokomin の側で受ける）

- 1.1（2026-12-05）: 呼び名を足した（`marks.nickname`・鍵の「呼び名を含める」・`auth.ok` の `nickname`）。テストモードを足した（§14・外枠の `test`・`info.test`）。足しただけで、1.0 の欄の意味は変わりません

- 1.0（2026-12-03）: 最初の版。同じ日に、JSON Schema と実物の突き合わせ（`events-v1.schema.json`）で分かった所を書き足した（`firstComment` の `null`・時刻の桁・返事の順・購読は線ごと・続きからの順・断られた頼みは数えない・`byCurrency` の `unknown`・null になりうる欄・`properties.get` の返事の形・知らない ID・長さの上限・続きからの `lanes.changed`・画像の置き場所の一覧）
