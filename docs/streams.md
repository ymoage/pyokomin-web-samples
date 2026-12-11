# 配信の様子

ファイル: `screens/streams/streams-logic.js`（決まり）・`screens/streams/streams-view.js`（描く所）

## この画面で見られる使い方

- プロパティの全部を持っておき、`<名前>.changed` が届いたら新しい値に入れ替える
- Pyokomin で開いている配信ごとに、題名とチャンネル・様子・同時視聴者数と高評価・固定メッセージ・アンケートを出す
- 配信が始まった・終わったを出来事として並べる
- 「続きから」が `gap` のとき、全部を読み直して今に合わせる

## 使っている仕様

| 使う物 | 仕様書 |
|---|---|
| `properties`・`properties.get` | 仕様書 §7 |
| `streams.changed`・`focus.changed`・`lanes.changed`・`info.changed`・`counters.changed`・`youtube.changed`・`pinned.changed`・`poll.changed`・`stream.started`・`stream.ended` | 仕様書 §5-1・§7-2 |
| `gap` のときの読み直し | 仕様書 §8 |

## コードの流れ

1. `mount(host)` が、［読み直す］のボタン・配信のカード・出来事の一覧を作り、`StreamsStore` を作ります。
2. `attach(client)` で聞き手を足します。
   - `'event'` → `StreamsStore.apply()`。当てられたら `render()`。
   - `'status'` → つながっている間だけ［読み直す］を押せる。
   - `'resume'` が `gap` → `refresh()`。
3. `StreamsStore.apply()` は、`properties` なら `setAll()` で全部を入れ、`streams.changed` なら配信の一覧を入れ替えて閉じた配信の物を捨て、`focus.changed` なら焦点を、`lanes.changed` ならその配信のレーンを入れ替えます。`stream.started`・`stream.ended` は出来事として新しい順に覚え（20 件まで）、`info.changed` などは配信ごとの様子に入れます。
4. `render()` は `StreamsStore.view()` の並びから `renderCard()` でカードを作ります。文は `kindText()`・`clock()`・`readValueText()`・`pollChoiceText()`・`momentText()` が作ります。
5. `refresh()` は `client.properties()` で全部を読み直し、`setAll()` で入れ直します。

## 気をつける所

- **`<名前>.changed` は、変わった所ではなく新しい値を丸ごと持っています**（仕様書 §5-1）。だから差分を当てるのではなく、入れ替えます。`gap` のときに読み直せば今に合うのも、このためです（`streams-view.js` のコメント）。
- **プロパティの全部が届く前の変化は当てません。** 元になる値が無いためです（`apply()` のコメント）。
- **知らない種類は無視します**（仕様書 §12）。配信ごとの様子として受けるのは `info`・`counters`・`youtube`・`pinned`・`poll` の5つだけです（`STREAM_PROPS`）。
- **閉じた配信の様子とレーンは捨てます**（`streams.changed` のとき）。
- **読めていない数は「—」で出します**（`readValueText()`）。アンケートの割合が見えないときは割合を出しません（`pollChoiceText()`）。軽い形では固定メッセージとアンケートの文が `null` なので、「文は届いていません」と出します（仕様書 §6-1）。
- 文字はどれも `textContent` で入れます（仕様書 §13）。
- この画面の決まりの `StreamsStore` と `clock()` は、絞り込み・出来事・履歴・やり取りの記録の描く所でも使っています。それらの画面を単独で置くときは、`screens/streams/streams-logic.js` も先に読み込んでください。
