// 履歴の決まり: next を次の before に・null で終わり・同じ発言は1回・前に足す・選び直したら読みかけを捨てる・断りの文・どこから読んだか
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { FakeServer, fakeToken } from '../tools/fake-server.mjs';

const require = createRequire(import.meta.url);
const H = require('../screens/history/history-logic.js');
const PyokominClient = require('../src/pyokomin-client.js');

const m = (id) => ({ origin: 'live', message: { id, publishedAt: '2026-12-03T10:00:00.000000Z', kind: 'normal' }, marks: {}, lanes: [] });

function manual() {
  const calls = [];
  return { calls, history: (stream, opts) => new Promise((resolve, reject) => calls.push({ stream, opts, resolve, reject })) };
}

test('1ページ目は before なし、2ページ目からは返事の next を before に入れる。null なら終わり', async () => {
  const h = manual();
  const p = new H.HistoryPager({ history: h.history });
  p.select('v1');
  assert.equal(p.hasMore, true);
  let r = p.loadMore(2);
  h.calls[0].resolve({ messages: [m('c'), m('d')], next: 'n1', source: 'record', countedFrom: '2026-12-03T09:00:00Z' });
  assert.equal(await r, 2);
  assert.deepEqual(h.calls[0].opts, { limit: 2 });
  r = p.loadMore(2);
  assert.deepEqual(h.calls[1].opts, { limit: 2, before: 'n1' });
  h.calls[1].resolve({ messages: [m('a'), m('b'), m('c')], next: null, source: 'record', countedFrom: '2026-12-03T09:00:00Z' });
  assert.equal(await r, 2, '重なった c は足さない');
  assert.deepEqual(p.messages.map((x) => x.message.id), ['a', 'b', 'c', 'd'], 'さかのぼった分は前に・全体は古い順');
  assert.equal(p.hasMore, false);
  assert.equal(await p.loadMore(2), 0, '終わったら頼まない');
  assert.equal(h.calls.length, 2);
});

test('読んでいる最中は重ねて頼まない。選び直したら読みかけの返事は捨てる', async () => {
  const h = manual();
  const p = new H.HistoryPager({ history: h.history });
  p.select('v1');
  const first = p.loadMore(10);
  assert.equal(await p.loadMore(10), 0);
  assert.equal(h.calls.length, 1);
  p.select('v2');
  h.calls[0].resolve({ messages: [m('old')], next: 'x', source: 'record', countedFrom: null });
  assert.equal(await first, 0);
  assert.deepEqual(p.messages, []);
  assert.equal(p.started, false);
  assert.equal(p.loading, false, '選び直したら読み中の印も下ろす');
});

test('断られたら文を出し、持っている分はそのまま。いちばん新しい所から読み直せる', async () => {
  const h = manual();
  const p = new H.HistoryPager({ history: h.history });
  p.select('v1');
  let r = p.loadMore(10);
  h.calls[0].resolve({ messages: [m('a')], next: 'n', source: 'memory', countedFrom: null });
  await r;
  r = p.loadMore(10);
  h.calls[1].reject(Object.assign(new Error('badCursor'), { code: 'badCursor' }));
  assert.equal(await r, 0);
  assert.equal(p.error, 'badCursor');
  assert.match(H.errorText(p.error), /いちばん新しい所から読み直して/);
  assert.equal(p.messages.length, 1);
  r = p.restart(10);
  assert.deepEqual(h.calls[2].opts, { limit: 10 });
  h.calls[2].resolve({ messages: [m('z')], next: null, source: 'record', countedFrom: null });
  await r;
  assert.deepEqual(p.messages.map((x) => x.message.id), ['z']);
  assert.equal(p.error, null);
});

test('断りの文とどこから読んだかの一言', () => {
  for (const c of ['rateLimited', 'unknownStream', 'badCursor', 'failed', 'notOpen', 'closed', 'other']) assert.ok(H.errorText(c).length > 0);
  assert.match(H.errorText('rateLimited'), /10 秒に 5 回/);
  const clock = () => '09:00';
  assert.equal(H.sourceText('record', '2026-12-03T00:00:00Z', clock), 'Pyokomin の記録から（09:00 より前は返せません）');
  assert.match(H.sourceText('memory', null, clock), /^記録の無い配信なので/);
});

test('仮のサーバー相手に: 150 件を 100 件ずつさかのぼると 100 → 50 で終わり、古い順につながる', async () => {
  const server = new FakeServer({ port: 0, scenario: false });
  const port = await server.listen();
  const c = new PyokominClient({ url: `ws://127.0.0.1:${port}/api/v1/events`, token: fakeToken('text'), retry: { firstMs: 30, maxMs: 60 } });
  try {
    c.connect();
    const end = Date.now() + 3000;
    while (c.state !== 'open' && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
    const p = new H.HistoryPager({ history: (s, o) => c.history(s, o) });
    p.select(server.videoId);
    assert.equal(await p.loadMore(100), 100);
    assert.equal(await p.loadMore(100), 50);
    assert.equal(p.hasMore, false);
    const times = p.messages.map((x) => x.message.publishedAt);
    assert.deepEqual([...times].sort(), times);
    assert.equal(new Set(p.messages.map((x) => x.message.id)).size, 150);
    p.select('nope');
    await p.loadMore(10);
    assert.equal(p.error, 'unknownStream');
  } finally {
    c.close();
    await server.close();
  }
});
