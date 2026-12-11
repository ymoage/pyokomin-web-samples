# メーター

ファイル: `screens/meter/meter-logic.js`（決まり）・`screens/meter/meter-view.js`（描く所）・`screens/meter/meter.html` と `screens/meter/meter-page.js`（その画面だけのページ）

## この画面で見られる使い方

- 発言の時刻から「勢い」（1 分あたりのコメント）を外部アプリの側で数え、針で出す
- Pyokomin が数えた数（`counters`）をそのまま使って、合計・役割ごとの内訳・スパチャとメンバーを出す
- つないだ直後や配信を選び直したとき、履歴で直近の分を読んでから数える
- 「数と状態だけ」の鍵や軽い形でも動く（本文は使わない）

## 使っている仕様

| 使う物 | 仕様書 |
|---|---|
| `properties`・`streams.changed`・`focus.changed`・`counters.changed` | 仕様書 §5-1・§7 |
| `chat.message` の `publishedAt`・`kind`・`origin` | 仕様書 §5-3 |
| 軽い形（その画面だけのページは `light: true` で購読） | 仕様書 §6-1 |
| `history`（直近の分を読む） | 仕様書 §9 |
| 「続きから」が `gap` のときの読み直し | 仕様書 §8 |

## コードの流れ

1. `mount(host)` が、配信を選ぶ欄・針の SVG（`buildGauge()`）・数の欄を作り、勢いの係 `MeterModel` を作ります。`MeterModel` には履歴を読む関数（`client.history()` を呼ぶ物）を渡します。1 秒ごとに `tick()` で針を動かします。
2. `attach(client)` で聞き手を足します。
   - `properties`・`streams.changed`・`focus.changed` → `setProps()`。見る配信が替わったら `warmUp()`。
   - `counters.changed` → その配信の `counters` を差し替え、見ている配信なら `renderCounters()`。
   - `chat.message` → `MeterModel.onMessage()`。見ている配信の発言だけ `MomentumCounter.add()` で数えます。
   - `'resume'` が `gap` → `MeterModel.refill()` で履歴を読み直して足します。
3. `warmUp()` は `MeterModel.select()` を呼びます。係は数え直しを始め、`_read()` で、1 分以上前までさかのぼるまで履歴のページを読みます（10 ページまで）。
4. `tick()` は `MeterModel.read()` で勢いと目盛りの上限をもらい、`needleAngle()` で針の角度を出します。
5. `renderCounters()` は、`roleShares()`（役割ごとの割合）・`moneyText()`（通貨ごとの金額）・`countedFromText()`（いつから数えているか）で文を作ります。

その画面だけのページ（`screens/meter/meter-page.js`）は、入口のページで保存した番号と鍵で部品を作り、初めてつながったときに `chat.message` を、勢いに数える種類だけ・軽い形で購読します（コメントには「メーターに要るのは発言の種類と時刻だけなので」とあります）。

## 気をつける所

- **直近の 5 秒は数えません。** 勢いは「今から 5 秒前までの 1 分」の件数です（`LAG_MS`・`WINDOW_MS`）。決まりの冒頭のコメントに「直近の数秒はまだ届いていない分があるため」とあります。今までの 1 分で数えると、まだ届いていない分だけ数が少なく出ます。
- **時刻は `publishedAt`（YouTube で書かれた時刻）で数えます。** イベントの `occurredAt`（Pyokomin がイベントを作った時刻）ではありません。仕様書 §5-3 に「勢いなどの計算はこの時刻で」とあります。
- **数えるのは `live` の行の、ふつうの発言・スパチャ・ステッカーだけです**（`MOMENTUM_KINDS`）。メンバー加入などの知らせは数えません。
- **同じ発言を2回数えません。** つなぎ直しの送り直しや、履歴と重なった分があるためです。`MomentumCounter` は発言の ID を覚え、窓より 1 分以上古い物は ID ごと捨てます。捨てた所より古い発言はもう数えません（`floor`）。
- **消えた発言で針を戻しません。** 勢いは「どれだけ書き込まれたか」を見せる物で、あとで消されても書き込まれた事実は変わらないためです（この見本の決め）。
- **配信を選び直したら、ゼロから数え直さず、履歴で直近の分を読んでから数えます。** 読んでいる間に選び直したら、前の読み込みは捨てます（`MeterModel` が番号を振っています）。履歴が読めなかったときは、いまから届く発言だけで数え、その旨を出します。
- **目盛りの上限は段で切り替えます**（`SCALE_STEPS`）。上げるのはすぐ、下げるのは1つ下の段の 8 割を 30 秒下回り続けてから（`ScaleStepper`）。下げるのを遅らせるのは、勢いが段の境目を行き来したときに、目盛りが上がったり下がったりを繰り返して読みにくくならないようにするためです。
- **金額は通貨ごとに出し、換算しません**（`moneyText()`）。通貨をまたいで足すかは外部アプリが決めること、と仕様書 §5-3 にあります。
- **数え始めが配信の最初でなければ、そう出します**（`countedFromText()`）。コメントでは「欠けを黙らない」とされています。
- 背景を透かすには `screens/meter/meter.html` に `?bg=clear` を付けて開きます。
