// つなぐ部品（PyokominClient）を仮のサーバー相手に確かめる: 名乗り・頼みと返事・購読・つなぎ直しと続きから・
// 止める番号・回数の上限・履歴・軽い形・dropped。あわせて仮のサーバーの切れる番号も見る
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { FakeServer, FAKE_KEYS, fakeToken, SPEC_VERSION } from '../tools/fake-server.mjs';

const PyokominClient = createRequire(import.meta.url)('../src/pyokomin-client.js');

async function withServer(opts, fn) {
  const server = new FakeServer({ port: 0, scenario: false, ...opts });
  const port = await server.listen();
  const clients = [];
  const make = (o = {}) => {
    const c = new PyokominClient({
      url: `ws://127.0.0.1:${port}/api/v1/events`,
      token: fakeToken('text'),
      retry: { firstMs: 30, maxMs: 120 },
      ...o,
    });
    clients.push(c);
    return c;
  };
  try {
    await fn({ server, port, make });
  } finally {
    for (const c of clients) c.close();
    await server.close();
  }
}

/** 条件が立つまで待つ */
async function until(ok, ms = 3000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('待ちきれない');
    await new Promise((r) => setTimeout(r, 10));
  }
}

function collect(client) {
  const got = { status: [], events: [], dropped: [], resume: [], raw: [] };
  client.on('status', (s) => got.status.push(s));
  client.on('event', (e) => got.events.push(e));
  client.on('dropped', (d) => got.dropped.push(d.count));
  client.on('resume', (r) => got.resume.push(r.result));
  client.on('raw', (r) => got.raw.push(r));
  return got;
}

const opened = (got) => got.status.filter((s) => s.state === 'open').length;

for (const subtle of [globalThis.crypto.subtle, null]) {
  test(`名乗り（${subtle ? 'crypto.subtle' : '自前の HMAC'}）: auth.ok と見せる範囲・プロパティの全部が届く`, async () => {
    await withServer({}, async ({ make }) => {
      const c = make({ subtle });
      const got = collect(c);
      c.connect();
      await until(() => got.events.some((e) => e.type === 'properties'));
      assert.equal(c.scope, 'text');
      assert.equal(got.status.at(-1).state, 'open');
      const props = got.events.find((e) => e.type === 'properties').data;
      assert.ok(Array.isArray(props.streams));
      assert.equal(props.version.specVersion, SPEC_VERSION);
    });
  });
}

test('やり取りの記録（raw）に鍵の秘密も印も出さない', async () => {
  await withServer({}, async ({ make }) => {
    const token = fakeToken('text');
    const c = make();
    const got = collect(c);
    c.connect();
    await until(() => opened(got) === 1);
    const all = got.raw.map((r) => r.text).join('\n');
    assert.ok(!all.includes(token.split('.')[2]), '秘密を出さない');
    const auth = got.raw.find((r) => r.dir === 'out' && r.text.includes('"auth"'));
    assert.match(auth.text, /（伏せた）/);
  });
});

test('頼みと返事を id で結ぶ: properties.get の data・知らない頼みは unsupported（線は切れない）', async () => {
  await withServer({}, async ({ make }) => {
    const c = make();
    const got = collect(c);
    c.connect();
    await until(() => opened(got) === 1);
    const [p1, p2] = await Promise.all([c.properties(), c.properties()]);
    assert.deepEqual(p1, p2);
    await assert.rejects(c.request('nope'), (e) => e.code === 'unsupported');
    assert.equal(c.state, 'open');
  });
});

test('購読するまで発言は届かない。購読したら届き、最後の eventId を覚える。絞り（kinds）が効く', async () => {
  await withServer({}, async ({ server, make }) => {
    const c = make();
    const got = collect(c);
    c.connect();
    await until(() => opened(got) === 1);
    server.publishMessage();
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(got.events.filter((e) => e.type === 'chat.message').length, 0);
    await c.subscribe({ kinds: ['superchat'] });
    server.publishMessage('normal');
    const sc = server.publishMessage('superchat');
    await until(() => got.events.some((e) => e.type === 'chat.message'));
    await new Promise((r) => setTimeout(r, 30));
    const msgs = got.events.filter((e) => e.type === 'chat.message');
    assert.deepEqual(msgs.map((m) => m.data.message.kind), ['superchat']);
    assert.equal(c.lastEventId, sc.eventId);
  });
});

test('つなぎ直し: 切れたら間を空けてつなぎ直し、続きから（resumeFrom）で抜けた分が resent で届く', async () => {
  await withServer({}, async ({ server, make }) => {
    const c = make();
    const got = collect(c);
    c.connect();
    await until(() => opened(got) === 1);
    await c.subscribe({});
    server.publishMessage();
    await until(() => got.events.some((e) => e.type === 'chat.message'));
    server.dropAll(4000);
    // 切れている間に流れた発言
    const missed = server.publishMessage();
    await until(() => opened(got) === 2);
    await until(() => got.resume.length === 1);
    assert.equal(got.resume[0], 'ok');
    const waiting = got.status.find((s) => s.state === 'waiting');
    assert.equal(waiting.code, 4000);
    assert.equal(waiting.retryInMs, 30);
    await until(() => got.events.some((e) => e.eventId === missed.eventId));
    assert.equal(got.events.find((e) => e.eventId === missed.eventId).resent, true);
  });
});

test('open の聞き手の中で subscribe を呼んでも、購読は最初の接続で1回・つなぎ直しで1回（続きから）だけ出る', async () => {
  await withServer({}, async ({ server, make }) => {
    const c = make();
    const got = collect(c);
    let first = true;
    c.on('status', (s) => {
      if (s.state === 'open' && first) {
        first = false;
        c.subscribe({});
      }
    });
    const subscribes = () => got.raw.filter((r) => r.dir === 'out' && JSON.parse(r.text).type === 'subscribe').map((r) => JSON.parse(r.text));
    c.connect();
    await until(() => opened(got) === 1);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(subscribes().length, 1, '最初の接続では1回');
    assert.equal(subscribes()[0].resumeFrom, undefined);
    server.publishMessage();
    await until(() => c.lastEventId !== null);
    server.dropAll(4000);
    await until(() => opened(got) === 2);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(subscribes().length, 2, 'つなぎ直しで1回');
    assert.ok(subscribes()[1].resumeFrom, '続きからを頼む');
  });
});

test('止めるときは、差し込んだ clearTimeout でつなぎ直しの時計を止める', async () => {
  await withServer({}, async ({ server, port, make }) => {
    await server.close();
    const timers = [];
    const cleared = [];
    const c = make({
      setTimeout: (f, ms) => {
        const t = setTimeout(f, ms);
        timers.push(t);
        return t;
      },
      clearTimeout: (t) => {
        cleared.push(t);
        clearTimeout(t);
      },
    });
    const got = collect(c);
    c.connect();
    await until(() => got.status.some((s) => s.state === 'waiting'));
    c.close();
    assert.ok(cleared.length >= 1);
    assert.ok(timers.includes(cleared.at(-1)), 'つなぎ直しの時計を止めた');
    const opens = got.status.filter((s) => s.state === 'connecting').length;
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(got.status.filter((s) => s.state === 'connecting').length, opens, '止めたあとはつなぎ直さない');
    server.http.listen(port, '127.0.0.1');
  });
});

test('続きからの窓に無ければ resume: gap を知らせる', async () => {
  await withServer({}, async ({ server, make }) => {
    const c = make();
    const got = collect(c);
    c.connect();
    await until(() => opened(got) === 1);
    await c.subscribe({});
    server.publishMessage();
    await until(() => c.lastEventId !== null);
    server.kept.length = 0; // 窓から押し出された
    server.dropAll(4000);
    await until(() => got.resume.length === 1);
    assert.equal(got.resume[0], 'gap');
  });
});

test('つなぎ直しの間は延ばし、上限で止める（30 → 60 → 120 → 120）', async () => {
  await withServer({}, async ({ server, port, make }) => {
    await server.close();
    const c = make();
    const got = collect(c);
    c.connect();
    await until(() => got.status.filter((s) => s.state === 'waiting').length >= 4, 3000);
    assert.deepEqual(got.status.filter((s) => s.state === 'waiting').slice(0, 4).map((s) => s.retryInMs), [30, 60, 120, 120]);
    assert.match(got.status.find((s) => s.state === 'waiting').reason, /起動していないか、つなぐ先の番号が違います/);
    c.close();
    // withServer の後片付けで閉じ直しても落ちないよう、もう一度開いておく
    server.http.listen(port, '127.0.0.1');
  });
});

test('4401（鍵が違う）と 4409（取り消した）では止めて知らせ、つなぎ直さない', async () => {
  await withServer({}, async ({ server, make }) => {
    const bad = make({ token: `pyk1.0000000000000000.${Buffer.alloc(32, 1).toString('base64url')}` });
    const gb = collect(bad);
    bad.connect();
    await until(() => gb.status.some((s) => s.state === 'stopped'));
    assert.equal(gb.status.at(-1).code, 4401);
    assert.match(gb.status.at(-1).reason, /鍵が違う/);

    const c = make();
    const got = collect(c);
    c.connect();
    await until(() => opened(got) === 1);
    server.dropAll(4409);
    await until(() => got.status.some((s) => s.state === 'stopped'));
    assert.equal(got.status.at(-1).code, 4409);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(opened(got), 1, 'つなぎ直さない');
  });
});

test('形の違う鍵ではつながず、止めて知らせる', async () => {
  await withServer({}, async ({ make }) => {
    const c = make({ token: 'これは鍵ではない' });
    const got = collect(c);
    c.connect();
    assert.equal(got.status.at(-1).state, 'stopped');
  });
});

test('回数の上限を守る: properties.get を 12 回続けても rateLimited にならず、上限を超えた分は窓が空くまで待って送る', async () => {
  const windowMs = 300;
  await withServer({ windowMs }, async ({ make }) => {
    const c = make({ limits: { requests: 10, history: 5, windowMs } });
    const got = collect(c);
    c.connect();
    await until(() => opened(got) === 1);
    const t0 = Date.now();
    const all = await Promise.all(Array.from({ length: 12 }, () => c.properties()));
    assert.equal(all.length, 12);
    assert.ok(Date.now() - t0 >= windowMs - 20, '11 回目からは窓が空くまで待った');
  });
});

test('履歴: いちばん新しい所から古い順のページ・next で前へ・最後は null・開いていない配信は unknownStream', async () => {
  await withServer({}, async ({ server, make }) => {
    const c = make();
    const got = collect(c);
    c.connect();
    await until(() => opened(got) === 1);
    const v = server.videoId;
    const first = await c.history(v, { limit: 100 });
    assert.equal(first.messages.length, 100);
    const times = first.messages.map((m) => m.message.publishedAt);
    assert.deepEqual([...times].sort(), times, '1ページの中は古い順');
    const second = await c.history(v, { before: first.next, limit: 100 });
    assert.equal(second.messages.length, 50);
    assert.equal(second.next, null);
    assert.ok(second.messages.at(-1).message.publishedAt < first.messages[0].message.publishedAt);
    assert.equal(first.source, 'record');
    await assert.rejects(c.history('nope'), (e) => e.code === 'unknownStream');
  });
});

test('「数と状態だけ」の鍵では軽い形（本文と名前が無い）', async () => {
  await withServer({}, async ({ server, make }) => {
    const c = make({ token: fakeToken('counts') });
    const got = collect(c);
    c.connect();
    await until(() => opened(got) === 1);
    assert.equal(c.scope, 'counts');
    await c.subscribe({});
    server.publishMessage();
    await until(() => got.events.some((e) => e.type === 'chat.message'));
    const m = got.events.find((e) => e.type === 'chat.message').data.message;
    assert.equal(m.segments, undefined);
    assert.equal(m.author.handle, undefined);
    assert.ok(m.author.role);
  });
});

test('dropped が付いたイベントが届いたら知らせる', async () => {
  await withServer({}, async ({ server, make }) => {
    const c = make();
    const got = collect(c);
    c.connect();
    await until(() => opened(got) === 1);
    for (const conn of server.conns) conn.send({ ...server.event('test', { message: 'x' }), dropped: 3 });
    await until(() => got.dropped.length === 1);
    assert.equal(got.dropped[0], 3);
  });
});

test('種類ごとに配る・知らない種類と知らない欄は無視して落ちない', async () => {
  await withServer({}, async ({ server, make }) => {
    const c = make();
    const got = collect(c);
    const ended = [];
    c.on('stream.ended', (e) => ended.push(e));
    c.connect();
    await until(() => opened(got) === 1);
    for (const conn of server.conns) {
      conn.send({ ...server.event('future.thing', { x: 1 }), future: true });
      conn.send({ hello: 'world' });
    }
    server.endStream();
    await until(() => ended.length === 1);
    assert.equal(c.state, 'open');
  });
});

// ---- 仮のサーバーの切れる番号（仕様書 §10） ----

function rawSocket(port) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/v1/events`);
    const inbox = [];
    ws.onmessage = (e) => inbox.push(JSON.parse(e.data));
    ws.onopen = () => resolve({ ws, inbox, closed: new Promise((r) => (ws.onclose = (e) => r(e.code))) });
  });
}

test('仮のサーバー: 名乗りの前に別の物 4400・知らない鍵 4401・名乗らない 4408・4KB を超える 4413', async () => {
  await withServer({ authTimeoutMs: 100 }, async ({ port }) => {
    const a = await rawSocket(port);
    a.ws.send(JSON.stringify({ id: 'x', type: 'properties.get' }));
    assert.equal(await a.closed, 4400);
    const b = await rawSocket(port);
    b.ws.send(JSON.stringify({ type: 'auth', keyId: Object.keys(FAKE_KEYS)[0], signature: 'wrong' }));
    assert.equal(await b.closed, 4401);
    const c = await rawSocket(port);
    assert.equal(await c.closed, 4408);
    const d = await rawSocket(port);
    d.ws.send('x'.repeat(5000));
    assert.equal(await d.closed, 4413);
  });
});
