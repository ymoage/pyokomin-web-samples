// 絞り込みの決まり: 選びから購読の頼みを作る（全部なら省く・空は送れない・印とレーンは空なら省く）・レーンの名前・仮のサーバーが受ける形か
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { FakeServer, fakeToken } from '../tools/fake-server.mjs';

const require = createRequire(import.meta.url);
const F = require('../screens/filter/filter-logic.js');
const PyokominClient = require('../src/pyokomin-client.js');

test('既定の選びは、仕様書の「省いたとき」と同じ購読になる（ライブの行だけ・発言と消えた発言）', () => {
  const b = F.buildSubscribe(F.defaultSelection());
  assert.deepEqual(b.subscribe, { types: ['chat.message', 'chat.deleted'], origins: ['live'] });
});

test('全部選んだ発言の種類は省く・種類（types）は4つ全部でも書く・選んだ印とレーンは送る・軽い形・並びは一覧の順・知らない値と重なりは外す', () => {
  const b = F.buildSubscribe({
    types: ['share.arrived', 'chat.message', 'chat.deleted', 'chat.effect', 'nope'],
    kinds: ['superchat', 'normal'],
    marks: ['own', 'firstComment', 'x'],
    origins: ['replay', 'live'],
    lanes: ['l1', 'l1', '', 'l2'],
    light: true,
  });
  assert.deepEqual(b.subscribe, {
    types: ['chat.message', 'chat.deleted', 'chat.effect', 'share.arrived'],
    kinds: ['normal', 'superchat'],
    marks: ['firstComment', 'own'],
    lanes: ['l1', 'l2'],
    origins: ['live', 'replay'],
    light: true,
  });
});

test('1つも選んでいない種類・発言の種類・ライブとリプレイは送れない（印とレーンは空なら絞らない）', () => {
  const base = F.defaultSelection();
  assert.match(F.buildSubscribe({ ...base, types: [] }).error, /受け取る種類/);
  assert.match(F.buildSubscribe({ ...base, kinds: [] }).error, /発言の種類/);
  assert.match(F.buildSubscribe({ ...base, origins: [] }).error, /ライブとリプレイ/);
  const ok = F.buildSubscribe({ ...base, marks: [], lanes: [] }).subscribe;
  assert.equal(ok.marks, undefined);
  assert.equal(ok.lanes, undefined);
});

test('レーンの選びはプロパティの lanes から、配信の題名を添えて（メインの印）', () => {
  const choices = F.laneChoices({
    streams: [{ videoId: 'v1', title: '一つ目' }, { videoId: 'v2', title: null }],
    lanes: { v1: [{ id: 'a', name: 'メイン', main: true }, { id: 'b', name: 'スパチャ', main: false }], v2: [{ id: 'c', name: 'x', main: false }] },
  });
  assert.deepEqual(choices, [
    { id: 'a', label: '一つ目: メイン（メイン）' },
    { id: 'b', label: '一つ目: スパチャ' },
    { id: 'c', label: 'v2: x' },
  ]);
  assert.deepEqual(F.laneChoices(null), []);
});

test('人が読める一行', () => {
  assert.equal(
    F.describe({ types: ['chat.message'], marks: ['firstComment'], origins: ['live'], light: true }),
    '種類: 発言 ／ 発言の種類: 全部 ／ 印: 初コメ のどれか ／ レーン: 絞らない ／ 行: ライブの行 ／ 軽い形',
  );
  assert.match(F.describe({ origins: ['live'] }), /^種類: 発言・消えた発言 /, 'types を省いた購読は「全部」ではなく既定の2つ');
});

test('作った購読は、仕様書どおりの仮のサーバーに受けられ（4400 で切られない）、絞りが効く', async () => {
  const server = new FakeServer({ port: 0, scenario: false });
  const port = await server.listen();
  const c = new PyokominClient({ url: `ws://127.0.0.1:${port}/api/v1/events`, token: fakeToken('text'), retry: { firstMs: 30, maxMs: 60 } });
  const got = [];
  c.on('chat.message', (e) => got.push(e.data.message.kind));
  try {
    c.connect();
    const end = Date.now() + 3000;
    while (c.state !== 'open' && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
    const all = F.buildSubscribe({
      types: F.TYPES.map((t) => t[0]),
      kinds: ['superchat'],
      marks: F.MARKS.map((m) => m[0]),
      origins: ['live', 'replay'],
      lanes: ['lane-main', 'lane-sc'],
      light: true,
    }).subscribe;
    const reply = await c.subscribe(all);
    assert.equal(reply.type, 'subscribed');
    await c.subscribe(F.buildSubscribe({ ...F.defaultSelection(), kinds: ['superchat'] }).subscribe);
    server.publishMessage('normal');
    server.publishMessage('superchat');
    const until = Date.now() + 2000;
    while (got.length < 1 && Date.now() < until) await new Promise((r) => setTimeout(r, 10));
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(got, ['superchat']);
    assert.equal(c.state, 'open');
  } finally {
    c.close();
    await server.close();
  }
});

test('4つ全部を選ぶと types に4つ入る（省くと既定の2つだけになるため）', () => {
  const b = F.buildSubscribe({ ...F.defaultSelection(), types: F.TYPES.map((t) => t[0]) });
  assert.deepEqual(b.subscribe.types, ['chat.message', 'chat.deleted', 'chat.effect', 'share.arrived']);
});

test('4つ全部を選んで送ると chat.effect と share.arrived が届く。types を省いた購読では届かない（仮のサーバーも仕様書 §6 どおり）', async () => {
  const server = new FakeServer({ port: 0, scenario: false });
  const port = await server.listen();
  const c = new PyokominClient({ url: `ws://127.0.0.1:${port}/api/v1/events`, token: fakeToken('text'), retry: { firstMs: 30, maxMs: 60 } });
  const got = [];
  c.on('event', (e) => got.push(e.type));
  try {
    c.connect();
    const end = Date.now() + 3000;
    while (c.state !== 'open' && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
    // types を省いた購読（既定の2つだけ）
    await c.subscribe({ origins: ['live'] });
    server.publishEffect();
    server.publishShare();
    server.publishMessage();
    let until = Date.now() + 2000;
    while (!got.includes('chat.message') && Date.now() < until) await new Promise((r) => setTimeout(r, 10));
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(got.includes('chat.effect'), false);
    assert.equal(got.includes('share.arrived'), false);
    // 画面で4つ全部を選んで送る
    await c.subscribe(F.buildSubscribe({ ...F.defaultSelection(), types: F.TYPES.map((t) => t[0]) }).subscribe);
    server.publishEffect();
    server.publishShare();
    until = Date.now() + 2000;
    while (!(got.includes('chat.effect') && got.includes('share.arrived')) && Date.now() < until) await new Promise((r) => setTimeout(r, 10));
    assert.ok(got.includes('chat.effect'));
    assert.ok(got.includes('share.arrived'));
  } finally {
    c.close();
    await server.close();
  }
});
