// メーターの計算: 勢い（5 秒前までの 1 分・重ならない・種類と origin）・目盛りの段・針の角度・内訳・金額・数え始めの一言
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const L = createRequire(import.meta.url)('../screens/meter/meter-logic.js');

const now = Date.parse('2026-12-03T10:00:00.000Z');
let n = 0;
function msg(agoMs, { kind = 'normal', origin = 'live', id } = {}) {
  return {
    origin,
    message: { id: id ?? `m${n++}`, kind, publishedAt: new Date(now - agoMs).toISOString().replace('Z', '000Z') },
  };
}

test('勢い: 今から 5 秒前までの 1 分だけを数える（直近 5 秒と 65 秒より前は数えない）', () => {
  const c = new L.MomentumCounter();
  c.add(msg(1000)); // 直近 → 数えない
  c.add(msg(2000)); // 直近 → 数えない
  c.add(msg(4999)); // 直近 → 数えない
  c.add(msg(5001)); // 窓の中
  c.add(msg(30000));
  c.add(msg(64999));
  c.add(msg(65001)); // 窓の外
  assert.equal(c.count(now), 3);
});

test('勢い: 同じ発言は2回数えない（送り直し・履歴と重なった分）。リプレイの行とメンバーの知らせは数えない', () => {
  const c = new L.MomentumCounter();
  assert.equal(c.add(msg(10000, { id: 'a' })), true);
  assert.equal(c.add(msg(10000, { id: 'a' })), false);
  assert.equal(c.add(msg(10000, { origin: 'replay' })), false);
  assert.equal(c.add(msg(10000, { kind: 'membership' })), false);
  assert.equal(c.add(msg(10000, { kind: 'superchat' })), true);
  assert.equal(c.add(msg(10000, { kind: 'sticker' })), true);
  assert.equal(c.add({ origin: 'live', message: { id: 'x', kind: 'normal', publishedAt: 'bad' } }), false);
  assert.equal(c.count(now), 3);
});

test('勢い: 順番が前後して届いても数は同じ。古い分は捨てて、時間が進めば数が減る', () => {
  const c = new L.MomentumCounter();
  for (const ago of [20000, 50000, 10000, 40000]) c.add(msg(ago));
  assert.equal(c.count(now), 4);
  assert.equal(c.oldest(), now - 50000);
  assert.equal(c.count(now + 30000), 2, '30 秒あと: 20 秒前と 10 秒前の分だけ');
  assert.equal(c.count(now + 200000), 0);
});

test('目盛り: 上げるのはすぐ・下げるのは 1 つ下の段の 8 割を 30 秒下回り続けてから', () => {
  const s = new L.ScaleStepper();
  assert.equal(s.update(10, 0), 60);
  assert.equal(s.update(61, 1000), 120);
  assert.equal(s.update(700, 2000), 1200, '一度に何段でも上げる');
  assert.equal(s.update(400, 3000), 1200, '600 の 8 割（480）を下回っても、すぐは下げない');
  assert.equal(s.update(400, 3000 + L.SCALE_DOWN_AFTER_MS - 1), 1200);
  assert.equal(s.update(400, 3000 + L.SCALE_DOWN_AFTER_MS), 600);
  // 途中で戻ったら、数え直し
  assert.equal(s.update(100, 100000), 600);
  assert.equal(s.update(500, 110000), 600);
  assert.equal(s.update(100, 120000), 600);
  assert.equal(s.update(100, 120000 + L.SCALE_DOWN_AFTER_MS - 1), 600);
});

test('針の角度: 0 で -120°・上限で +120°・はみ出さない', () => {
  assert.equal(L.needleAngle(0, 60), -120);
  assert.equal(L.needleAngle(30, 60), 0);
  assert.equal(L.needleAngle(60, 60), 120);
  assert.equal(L.needleAngle(999, 60), 120);
  assert.equal(L.needleAngle(-1, 60), -120);
});

test('内訳: 役割ごとの割合（配信者・モデレーター・メンバー・一般・不明の順）。合計 0 なら 0', () => {
  const r = L.roleShares({ total: 10, owner: 1, moderator: 1, member: 3, viewer: 5, unknown: 0 });
  assert.deepEqual(r.map((x) => x.key), ['owner', 'moderator', 'member', 'viewer', 'unknown']);
  assert.deepEqual(r.map((x) => x.share), [0.1, 0.1, 0.3, 0.5, 0]);
  assert.deepEqual(L.roleShares({ total: 0 }).map((x) => x.share), [0, 0, 0, 0, 0]);
  assert.deepEqual(L.roleShares(null).map((x) => x.count), [0, 0, 0, 0, 0]);
});

test('金額は通貨ごと（換算しない）・通貨不明・小数・無ければ「なし」', () => {
  assert.equal(L.moneyText({ USD: 20, JPY: 15000.0 }), 'JPY 15,000 ／ USD 20');
  assert.equal(L.moneyText({ unknown: 3.5 }), '通貨不明 3.5');
  assert.equal(L.moneyText({}), 'なし');
  assert.equal(L.moneyText(undefined), 'なし');
});

test('数え始めの一言: 最初から数えているか、どこから数えたか（欠けを黙らない）', () => {
  assert.equal(L.countedFromText(null), '数えています…');
  assert.equal(L.countedFromText({ countedFrom: '2026-12-03T10:00:00Z', complete: true }), '配信の最初から数えています');
  assert.match(L.countedFromText({ countedFrom: '2026-12-03T10:00:00Z', complete: false }), /から数えています（それより前の分は入っていません）$/);
});

// ---- 読み込みの世代・gap の読み直し・同じ発言の除け ----

/** 返事を手で返せる履歴（頼まれた順に並ぶ） */
function manualHistory() {
  const calls = [];
  const history = (stream, opts) =>
    new Promise((resolve, reject) => calls.push({ stream, opts, resolve, reject }));
  return { calls, history };
}
const page = (ids, agoMs = 10000) => ({ messages: ids.map((id) => msg(agoMs, { id })), next: null });
const tickOnce = () => new Promise((r) => setImmediate(r));

test('選び直し A → B → A を早くしても、前の読み込みは新しい係に足されず、読み中の印は最後の読み込みが終わるまで下りない', async () => {
  const h = manualHistory();
  const m = new L.MeterModel({ history: h.history, now: () => now });
  const first = m.select('A');
  m.select('B');
  const third = m.select('A');
  assert.equal(h.calls.length, 3);
  // 1 回目（A・古い世代）が先に終わる
  h.calls[0].resolve(page(['old-1', 'old-2']));
  assert.equal(await first, false, '古い世代は捨てる');
  assert.equal(m.warming, true, '先に終わった古い読み込みが印を下ろさない');
  assert.equal(m.counter.size, 0, '古い読み込みの発言を足さない');
  // 2 回目（B）が終わっても同じ
  h.calls[1].resolve(page(['b-1']));
  await tickOnce();
  assert.equal(m.warming, true);
  assert.equal(m.counter.size, 0);
  // 3 回目（いまの A）
  h.calls[2].resolve(page(['new-1']));
  assert.equal(await third, true);
  assert.equal(m.warming, false);
  assert.equal(m.counter.size, 1);
  assert.equal(m.read().value, 1);
});

test('読み込みは 1 分以上さかのぼるか、続きが無くなるまで次のページを頼む。選び直したら次のページを頼まない', async () => {
  const h = manualHistory();
  const m = new L.MeterModel({ history: h.history, now: () => now });
  const done = m.select('A');
  h.calls[0].resolve({ messages: [msg(20000, { id: 'p1' })], next: 'n1' });
  await tickOnce();
  assert.equal(h.calls.length, 2);
  assert.equal(h.calls[1].opts.before, 'n1');
  h.calls[1].resolve({ messages: [msg(70000, { id: 'p2' })], next: 'n2' });
  assert.equal(await done, true);
  assert.equal(h.calls.length, 2, '1 分より前まで読めたら止まる');

  const again = m.select('B');
  m.select('C');
  h.calls[2].resolve({ messages: [msg(20000, { id: 'q' })], next: 'more' });
  assert.equal(await again, false);
  assert.equal(h.calls.filter((c) => c.stream === 'B').length, 1, '捨てた読み込みは次を頼まない');
});

test('続きからが gap のとき: 係を作り直さず、履歴で読み直して足す（届いていた分は残る・重ならない）', async () => {
  const h = manualHistory();
  const m = new L.MeterModel({ history: h.history, now: () => now });
  const sel = m.select('A');
  h.calls[0].resolve(page(['a', 'b']));
  await sel;
  m.onMessage('A', msg(8000, { id: 'live-1' }));
  m.onMessage('B', msg(8000, { id: 'other' })); // ほかの配信は足さない
  assert.equal(m.counter.size, 3);
  const before = m.counter;
  const re = m.refill();
  assert.equal(m.warming, false, '読み直しでは針を「…」にしない');
  h.calls[1].resolve(page(['b', 'gap-1', 'gap-2', 'live-1']));
  assert.equal(await re, true);
  assert.strictEqual(m.counter, before, '係は作り直さない');
  assert.equal(m.counter.size, 5, 'a・b・live-1 に gap-1・gap-2 を足す（重ねない）');
});

test('gap の読み直しの最中に選び直したら、読み直しの分は足さない', async () => {
  const h = manualHistory();
  const m = new L.MeterModel({ history: h.history, now: () => now });
  const sel = m.select('A');
  h.calls[0].resolve(page([]));
  await sel;
  const re = m.refill();
  m.select('B');
  h.calls[1].resolve(page(['late']));
  assert.equal(await re, false);
  assert.equal(m.counter.size, 0);
});

test('履歴を読めなかったら、いまから数える（読めなかった印）。次に選んだら印を下ろす', async () => {
  const h = manualHistory();
  const m = new L.MeterModel({ history: h.history, now: () => now });
  const sel = m.select('A');
  h.calls[0].reject(new Error('rateLimited'));
  await sel;
  assert.equal(m.failed, true);
  assert.equal(m.warming, false);
  m.select('B');
  assert.equal(m.failed, false);
});

test('同じ発言の除けは 2 万件を超えても効く（丸ごと空にしない）。古い物は ID ごと捨て、捨てた所より古い発言は足さない', () => {
  const c = new L.MomentumCounter();
  for (let i = 0; i < 25000; i++) c.add(msg(10000 + (i % 1000), { id: `x${i}` }));
  assert.equal(c.count(now), 25000);
  assert.equal(c.add(msg(10000, { id: 'x0' })), false, '2 万件より前に足した発言も2回数えない');
  assert.equal(c.count(now), 25000);
  // 時間が進むと、古い発言は ID ごと捨てる
  const later = now + 3 * L.WINDOW_MS;
  assert.equal(c.count(later), 0);
  assert.equal(c.size, 0, '持ち物も残さない');
  assert.equal(c.add(msg(10000, { id: 'x1' })), false, '捨てた所より古い発言は足さない');
  assert.equal(c.count(later), 0);
});
