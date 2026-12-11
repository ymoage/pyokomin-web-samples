// やり取りの記録の決まり: 鍵と名乗りの印を伏せる（二重の守り）・一覧（新しい順・上限・止める・向きで絞る）・見出し・字下げ
// あわせて、仮のサーバー相手につないだときの記録に、鍵の秘密も印も出ないこと
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHmac } from 'node:crypto';
import { FakeServer, fakeToken, FAKE_SECRET } from '../tools/fake-server.mjs';

const require = createRequire(import.meta.url);
const R = require('../screens/rawlog/rawlog-logic.js');
const PyokominClient = require('../src/pyokomin-client.js');

test('鍵の文字列の形はどこにあっても伏せる・auth の signature も伏せる', () => {
  const token = fakeToken('text');
  assert.ok(!R.redact(`貼った鍵 ${token} です`).includes(token.split('.')[2]));
  assert.match(R.redact(`x ${token} y`), /pyk1\.（伏せた）/);
  const auth = R.redact(JSON.stringify({ type: 'auth', keyId: 'abc', signature: 'SECRETSIG' }));
  assert.equal(JSON.parse(auth).signature, R.MASK);
  assert.equal(JSON.parse(auth).keyId, 'abc');
  // auth でなければ signature という欄も触らない（中身の文字はそのまま）
  assert.equal(R.redact('{"type":"x","signature":"s"}'), '{"type":"x","signature":"s"}');
  assert.equal(R.redact('not json'), 'not json');
});

test('一覧: 新しい順・上限・止めている間は足さない・向きで絞る・消す', () => {
  const log = new R.RawLog(3);
  log.add({ dir: 'out', text: '{"id":"r1","type":"properties.get"}' });
  log.add({ dir: 'in', text: '{"replyTo":"r1","type":"properties"}' });
  assert.deepEqual(log.view('all').map((e) => e.dir), ['in', 'out']);
  assert.deepEqual(log.view('out').map((e) => e.dir), ['out']);
  log.paused = true;
  assert.equal(log.add({ dir: 'in', text: '{}' }), null);
  log.paused = false;
  log.add({ dir: 'in', text: '{}' });
  log.add({ dir: 'in', text: '{}' });
  assert.equal(log.entries.length, 3);
  assert.equal(log.add({ dir: 'sideways', text: '{}' }), null);
  log.clear();
  assert.equal(log.entries.length, 0);
});

test('見出しと字下げ', () => {
  assert.equal(R.summary({ dir: 'out', text: '{"id":"r1","type":"subscribe"}' }), '→ 送った subscribe id=r1');
  assert.equal(R.summary({ dir: 'in', text: '{"replyTo":"r1","type":"subscribed"}' }), '← 届いた subscribed replyTo=r1');
  assert.equal(R.summary({ dir: 'in', text: '{"seq":5,"type":"chat.message"}' }), '← 届いた chat.message seq=5');
  assert.equal(R.summary({ dir: 'in', text: 'oops' }), '← 届いた （JSON でない）');
  assert.equal(R.pretty('{"a":1}'), '{\n  "a": 1\n}');
  assert.equal(R.pretty('oops'), 'oops');
});

test('仮のサーバー相手につないだときの記録に、鍵の秘密も名乗りの印も出ない', async () => {
  const server = new FakeServer({ port: 0, scenario: false });
  const port = await server.listen();
  const token = fakeToken('text');
  const c = new PyokominClient({ url: `ws://127.0.0.1:${port}/api/v1/events`, token, retry: { firstMs: 30, maxMs: 60 } });
  const log = new R.RawLog(100);
  let challenge = null;
  c.on('raw', (r) => {
    log.add(r);
    try {
      const j = JSON.parse(r.text);
      if (j.type === 'auth.challenge') challenge = j.challenge;
    } catch (e) {
      // 読めない1通は無視
    }
  });
  try {
    c.connect();
    const end = Date.now() + 3000;
    while (c.state !== 'open' && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
    await c.properties();
    const all = log.entries.map((e) => e.text).join('\n');
    const realSignature = createHmac('sha256', FAKE_SECRET).update(challenge, 'utf8').digest('base64url');
    assert.ok(!all.includes(token.split('.')[2]), '秘密を出さない');
    assert.ok(!all.includes(realSignature), '名乗りの印を出さない');
    assert.ok(log.entries.some((e) => e.dir === 'out' && R.summary(e).includes('auth')), '名乗りを送ったことは出る');
    assert.ok(log.entries.some((e) => R.summary(e).includes('properties')));
  } finally {
    c.close();
    await server.close();
  }
});
