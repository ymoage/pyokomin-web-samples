// 仕様 1.1 の口（呼び名・テストの配信・続きからの線だけの eventId）と、仮のサーバーの筋書きのくり返し、
// 返事に乗った dropped を、つなぐ部品（PyokominClient）と仮のサーバーで確かめる
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  FakeServer, fakeToken, SPEC_VERSION, MAIN_VIDEO_ID, TEST_VIDEO_ID, CYCLE_END_TICK, CYCLE_GAP_TICKS,
} from '../tools/fake-server.mjs';

const PyokominClient = createRequire(import.meta.url)('../src/pyokomin-client.js');

async function withServer(opts, fn) {
  const server = new FakeServer({ port: 0, scenario: false, ...opts });
  const port = await server.listen();
  const clients = [];
  const make = (o = {}) => {
    const c = new PyokominClient({ url: `ws://127.0.0.1:${port}/api/v1/events`, token: fakeToken('text'), retry: { firstMs: 30, maxMs: 120 }, ...o });
    clients.push(c);
    return c;
  };
  try {
    await fn({ server, make });
  } finally {
    for (const c of clients) c.close();
    await server.close();
  }
}

async function until(ok, ms = 3000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('待ちきれない');
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** つないで購読し、届いたイベントを集める */
async function connected(make, token, sub = {}) {
  const c = make({ token });
  const events = [];
  const dropped = [];
  const resume = [];
  c.on('event', (e) => events.push(e));
  c.on('dropped', (d) => dropped.push(d.count));
  c.on('resume', (r) => resume.push(r.result));
  c.connect();
  await until(() => events.some((e) => e.type === 'properties'));
  await c.subscribe(sub);
  return { c, events, dropped, resume };
}

test('仕様の版は 1.1', () => {
  assert.equal(SPEC_VERSION, '1.1');
});

test('返事に乗った dropped も知らせる（次に届く1通が返事のこともある・仕様書 §8）', async () => {
  await withServer({}, async ({ server, make }) => {
    const { c, dropped } = await connected(make, fakeToken('text'));
    server.simulateDrops(4);
    await c.properties(); // 次の1通は、この頼みへの返事
    await until(() => dropped.length === 1);
    assert.equal(dropped[0], 4);
  });
});

test('呼び名: 「呼び名を含める」の鍵にだけ marks.nickname が届く・auth.ok の nickname・軽い形と履歴も同じ決まり', async () => {
  await withServer({}, async ({ server, make }) => {
    const withNick = await connected(make, fakeToken('text', true));
    const plain = await connected(make, fakeToken('text'));
    const counts = await connected(make, fakeToken('counts'));
    assert.equal(withNick.c.nickname, true);
    assert.equal(plain.c.nickname, false);
    assert.equal(counts.c.nickname, false);
    // 呼び名の付いた人（@hoshi）の発言が出るまで流す
    for (let i = 0; i < 8; i++) server.publishMessage();
    await until(() => withNick.events.filter((e) => e.type === 'chat.message').length >= 8);
    await until(() => counts.events.filter((e) => e.type === 'chat.message').length >= 8);
    const nickMsg = withNick.events.find((e) => e.type === 'chat.message' && e.data.message.author.handle === '@hoshi');
    assert.equal(nickMsg.data.marks.nickname, 'ほしさん');
    const plainMsg = plain.events.find((e) => e.type === 'chat.message' && e.data.message.id === nickMsg.data.message.id);
    assert.equal(plainMsg.data.marks.nickname, null, '含めない鍵では null');
    const countsMsg = counts.events.find((e) => e.type === 'chat.message' && e.data.message.id === nickMsg.data.message.id);
    assert.equal(countsMsg.data.marks.nickname, null, '軽い形では null');
    // 履歴も同じ決まり
    const hNick = await withNick.c.history(server.videoId, { limit: 200 });
    const hPlain = await plain.c.history(server.videoId, { limit: 200 });
    assert.ok(hNick.messages.some((m) => m.marks.nickname === 'ほしさん'));
    assert.ok(hPlain.messages.every((m) => m.marks.nickname === null));
  });
});

test('テストの配信: videoId が test-・info.test・外枠の test はテストの配信のイベントだけ（streams.changed には付けない）', async () => {
  await withServer({}, async ({ server, make }) => {
    const { c, events } = await connected(make, fakeToken('text'));
    server.startTestMode();
    server.publishTestMessage('basic', 2, '発言');
    server.publishMessage(); // 本物の配信の発言
    await until(() => events.filter((e) => e.type === 'chat.message').length >= 2);
    assert.ok(TEST_VIDEO_ID.startsWith('test-'));
    const streams = events.filter((e) => e.type === 'streams.changed').at(-1);
    assert.deepEqual(streams.data.streams.map((s) => s.videoId), [MAIN_VIDEO_ID, TEST_VIDEO_ID]);
    assert.equal(streams.test, undefined, 'streams.changed には test を付けない');
    const lanes = events.find((e) => e.type === 'lanes.changed' && e.stream?.videoId === TEST_VIDEO_ID);
    assert.deepEqual(lanes.test, { scenario: 'basic', step: 1, label: 'レーンの一覧' });
    const testMsg = events.find((e) => e.type === 'chat.message' && e.stream.videoId === TEST_VIDEO_ID);
    assert.deepEqual(testMsg.test, { scenario: 'basic', step: 2, label: '発言' });
    const realMsg = events.find((e) => e.type === 'chat.message' && e.stream.videoId === MAIN_VIDEO_ID);
    assert.equal(realMsg.test, undefined, '本物の配信のイベントには付けない');
    const props = await c.properties();
    assert.equal(props.streamState[TEST_VIDEO_ID].info.test, true);
    assert.equal(props.streamState[MAIN_VIDEO_ID].info.test, undefined);
    server.stopTestMode();
    await until(() => events.filter((e) => e.type === 'streams.changed').at(-1).data.streams.length === 1);
  });
});

test('筋書きの --test-mode: 途中でテストの配信が開き、発言を流して閉じる', async () => {
  await withServer({ testModeInScenario: true }, async ({ server }) => {
    for (let i = 0; i < 21; i++) server.tick();
    assert.ok(server.data.has(TEST_VIDEO_ID));
    assert.equal(server.data.get(TEST_VIDEO_ID).past.length, 1);
    for (let i = 0; i < 14; i++) server.tick();
    assert.equal(server.data.has(TEST_VIDEO_ID), false);
  });
});

test('続きから: 最後がつないだときの properties（線だけのイベント）でも ok で続きが届く', async () => {
  await withServer({}, async ({ server, make }) => {
    const { c, events, resume } = await connected(make, fakeToken('text'));
    assert.equal(events.at(-1).type, 'properties');
    assert.equal(c.lastEventId, events.at(-1).eventId);
    server.dropAll(4000);
    server.publishMessage(); // 切れている間に流れた分
    await until(() => resume.length === 1);
    assert.equal(resume[0], 'ok');
    await until(() => events.some((e) => e.type === 'chat.message' && e.resent === true));
  });
});

test('続きから: 線だけのイベントのあと窓から押し出されたら gap', async () => {
  await withServer({ maxKept: 2 }, async ({ server, make }) => {
    const { events, resume } = await connected(make, fakeToken('text'));
    assert.equal(events.at(-1).type, 'properties');
    server.dropAll(4000);
    for (let i = 0; i < 3; i++) server.publishMessage();
    await until(() => resume.length === 1);
    assert.equal(resume[0], 'gap');
  });
});

test('筋書きのくり返し: 約2分で配信を終え、10 秒おいて新しい配信（videoId を替え・前の配信を外し・数は始まりから）', async () => {
  await withServer({}, async ({ server, make }) => {
    const quiet = new FakeServer({ port: 0, scenario: false });
    for (let i = 0; i < CYCLE_END_TICK; i++) quiet.tick();
    assert.equal(quiet.videoId, MAIN_VIDEO_ID, '終わった直後はまだ同じ配信');
    assert.equal(quiet.state.info.kind, 'ended');
    for (let i = 0; i < CYCLE_GAP_TICKS; i++) quiet.tick();
    assert.equal(quiet.videoId, 'sampleVideo02', '間をおいて次の配信');
    assert.equal(quiet.state.info.kind, 'upcoming');
    for (let i = 0; i < 3; i++) quiet.tick();
    assert.equal(quiet.state.info.kind, 'live', '次の配信も 3 秒後に始まる');

    const { c, events } = await connected(make, fakeToken('text'));
    server.publishMessage();
    server.nextCycle();
    const next = server.videoId;
    assert.notEqual(next, MAIN_VIDEO_ID);
    await until(() => events.some((e) => e.type === 'lanes.changed' && e.stream?.videoId === next));
    assert.deepEqual(events.filter((e) => e.type === 'streams.changed').at(-1).data.streams.map((s) => s.videoId), [next]);
    assert.equal(events.filter((e) => e.type === 'focus.changed').at(-1).data.videoId, next);
    server.publishMessage();
    await until(() => events.some((e) => e.type === 'chat.message' && e.stream.videoId === next));
    const props = await c.properties();
    assert.equal(props.focus, next);
    assert.equal(props.streamState[MAIN_VIDEO_ID], undefined, '前の配信は閉じた');
    assert.equal(props.streamState[next].counters.comments.total, 1, '数はその配信の始まりから');
  });
});
