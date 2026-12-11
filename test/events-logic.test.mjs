// 出来事の決まり: いまの購読に種類を足す・届くかの見分け・一覧（新しい順・同じイベントは1回・上限）・文
// あわせて、つなぐ部品の購読の写しと、仮のサーバー相手に「この画面の分も受け取る」が効くこと
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { FakeServer, fakeToken } from '../tools/fake-server.mjs';

const require = createRequire(import.meta.url);
const E = require('../screens/events/events-logic.js');
const PyokominClient = require('../src/pyokomin-client.js');

const ev = (type, data, eventId) => ({ specVersion: '1.0', eventId, seq: 1, type, occurredAt: '2026-12-03T10:00:00.000Z', stream: { videoId: 'v1' }, data });

test('いまの購読に種類を足す: ほかの欄はそのまま・types を省いていたら既定の2つから・続きからの印は持ち込まない', () => {
  assert.deepEqual(E.withEventTypes(null), { types: ['chat.message', 'chat.deleted', 'chat.effect', 'share.arrived'] });
  assert.deepEqual(E.withEventTypes({ kinds: ['superchat'], origins: ['live'], resumeFrom: 'x' }), {
    kinds: ['superchat'],
    origins: ['live'],
    types: ['chat.message', 'chat.deleted', 'chat.effect', 'share.arrived'],
  });
  assert.deepEqual(E.withEventTypes({ types: ['chat.message', 'chat.effect'] }).types, ['chat.message', 'chat.effect', 'share.arrived']);
});

test('届くかの見分け: types を省いた購読では届かない・2つとも入っていれば届く', () => {
  assert.equal(E.receives(null), false);
  assert.equal(E.receives({}), false);
  assert.equal(E.receives({ types: ['chat.effect'] }), false);
  assert.equal(E.receives({ types: ['chat.effect', 'share.arrived'] }), true);
});

test('一覧: 新しい順・同じイベント（続きからの送り直し）は1回・発言などは足さない・上限で古い方から捨てる', () => {
  const log = new E.EventLog(3);
  assert.ok(log.add(ev('chat.effect', { key: 'k', at: '2026-12-03T10:00:00Z', kind: 'giftBanner', raw: { a: 1 } }, 'e1')));
  assert.equal(log.add(ev('chat.effect', { key: 'k', at: '2026-12-03T10:00:00Z', kind: 'giftBanner', raw: null }, 'e1')), null);
  assert.equal(log.add(ev('chat.message', {}, 'e2')), null);
  log.add(ev('share.arrived', { kind: 'file', name: 'a.pdf', own: true }, 'e3'));
  assert.deepEqual(log.items.map((i) => i.type), ['share', 'effect']);
  assert.equal(log.items[0].own, true);
  assert.match(log.items[1].raw, /"a": 1/);
  log.add(ev('share.arrived', { kind: 'file', name: null, own: false }, 'e4'));
  log.add(ev('share.arrived', { kind: 'file', name: null, own: false }, 'e5'));
  assert.equal(log.items.length, 3);
});

test('文: 演出の行（種類を添える・無くても）・共有（自分・軽い形で名前が null）', () => {
  assert.equal(E.effectText({ kind: 'giftBanner' }), '演出の行が届きました（種類: giftBanner）');
  assert.equal(E.effectText({ kind: '' }), '演出の行が届きました');
  assert.equal(E.shareText({ kind: 'file', name: '資料.pdf', own: true }), '自分が上げたファイル「資料.pdf」が届きました');
  assert.equal(E.shareText({ kind: 'file', name: null, own: false }), 'ファイルが届きました');
  assert.equal(E.shareText({ kind: 'future', name: null, own: false }), '共有が届きました');
});

test('つなぐ部品の購読の写しは、書き換えても部品の中に効かない', () => {
  const c = new PyokominClient({ url: 'ws://127.0.0.1:1/api/v1/events', token: 'x' });
  assert.equal(c.subscription, null);
  c.subscribe({ kinds: ['superchat'] });
  const copy = c.subscription;
  copy.kinds.push('normal');
  assert.deepEqual(c.subscription, { kinds: ['superchat'] });
});

test('仮のサーバー相手に: 既定の購読では届かず、「この画面の分も受け取る」で送り直すと届く（ほかの絞りは残る）', async () => {
  const server = new FakeServer({ port: 0, scenario: false });
  const port = await server.listen();
  const c = new PyokominClient({ url: `ws://127.0.0.1:${port}/api/v1/events`, token: fakeToken('counts'), retry: { firstMs: 30, maxMs: 60 } });
  const log = new E.EventLog(10);
  const kinds = [];
  c.on('event', (e) => log.add(e));
  c.on('chat.message', (e) => kinds.push(e.data.message.kind));
  try {
    c.connect();
    const end = Date.now() + 3000;
    while (c.state !== 'open' && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
    await c.subscribe({ kinds: ['superchat'] });
    server.publishEffect();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(log.items.length, 0);
    await c.subscribe(E.withEventTypes(c.subscription));
    assert.equal(E.receives(c.subscription), true);
    server.publishEffect();
    server.publishShare(true);
    server.publishMessage('normal');
    server.publishMessage('superchat');
    const until = Date.now() + 2000;
    while (log.items.length < 2 && Date.now() < until) await new Promise((r) => setTimeout(r, 10));
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(log.items.map((i) => i.type).sort(), ['effect', 'share']);
    assert.equal(log.items.find((i) => i.type === 'effect').raw, null, '「数と状態だけ」の鍵では中身が無い');
    assert.equal(log.items.find((i) => i.type === 'share').text, '自分が上げたファイルが届きました');
    assert.deepEqual(kinds, ['superchat'], 'ほかの絞り（kinds）は残る');
  } finally {
    c.close();
    await server.close();
  }
});
