# 出来事

ファイル: `screens/events/events-logic.js`（決まり）・`screens/events/events-view.js`（描く所）

## この画面で見られる使い方

- 購読の種類に入れたときだけ届くイベント（`chat.effect`・`share.arrived`）を受け取る
- いまの購読のほかの欄はそのままに、種類だけを足して送り直す
- 中身の形が保証されない物を、「何か起きた」ことだけに使う

## 使っている仕様

| 使う物 | 仕様書 |
|---|---|
| `chat.effect` | 仕様書 §5-4 |
| `share.arrived` | 仕様書 §5-5 |
| 購読の `types`（既定では入っていない） | 仕様書 §5-2・§6 |
| 軽い形（`raw`・`name` が `null`） | 仕様書 §6-1 |

## コードの流れ

1. `mount(host)` が、［この画面の分も受け取る］のボタン・様子の一言・一覧を作り、`EventLog` を作ります。
2. `renderState()` が、`receives()` でいまの購読（`client.subscription`）にこの画面の種類が入っているかを見て、ボタンと一言を合わせます。
3. ボタンを押すと、`withEventTypes()` でいまの購読に種類を足した物を作り、`client.subscribe()` で送り直します。
4. `attach(client)` で聞き手を足します。`'event'` → `EventLog.add()`。足せたら `render()`。ほかの画面（絞り込み）が購読を送り直したときも一言を合わせるため、`'raw'` で `subscribed` の返事を見て `renderState()` を呼びます。
5. `EventLog.add()` は、`effectText()`・`shareText()` で一言を作り、新しい順に覚えます（100 件まで）。

## 気をつける所

- **`chat.effect` の `kind` と `raw` は当てにしません。** YouTube の作りで変わり、保証されないためです（仕様書 §5-4）。一言には `kind` をそのまま添えるだけで、`raw` は「形は保証されません」と書いて、開いたときだけ見せます。
- **購読を送り直すときは、ほかの欄を変えません**（`withEventTypes()`）。購読はあとの物が前の物を置き換えるので、種類だけを送ると、ほかの欄の絞りが消えてしまうためです。いまの購読が `types` を省いていたら、既定の2つ（`chat.message`・`chat.deleted`）に足します。`resumeFrom` は外します。
- **同じイベントは1回だけ出します。** 「続きから」の送り直しがあるためで、`eventId` を覚えて見ます。覚える数は、続きからの窓（1000 通）より多くなるよう決めてあり、古い方から捨てます（`EventLog.add()` のコメント）。
- 軽い形では、共有の名前が `null` なので名前を出しません（`shareText()`）。
- 文字はどれも `textContent` で入れます。
