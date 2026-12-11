// 配信の様子の決まり: 全部を入れる・<名前>.changed で丸ごと入れ替える・閉じた配信を捨てる・焦点・出来事・文
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const S = createRequire(import.meta.url)('../screens/streams/streams-logic.js');

const props = () => ({
  streams: [
    { videoId: 'v1', title: '一つ目', channel: { id: 'UC1', name: 'チャンネル1' } },
    { videoId: 'v2', title: '二つ目', channel: { id: 'UC2', name: 'チャンネル2' } },
  ],
  focus: 'v1',
  version: { app: '1.0.0', specVersion: '1.0' },
  lanes: { v1: [{ id: 'l1', name: 'メイン', main: true }] },
  streamState: {
    v1: { info: { kind: 'live', premiere: false }, counters: null, youtube: { viewers: null, likes: null }, pinned: null, poll: null },
    v2: { info: { kind: 'upcoming', premiere: true } },
  },
});
const ev = (type, data, stream) => ({ specVersion: '1.0', eventId: 'e', seq: 1, type, occurredAt: '2026-12-03T10:00:00.000Z', ...(stream ? { stream: { videoId: stream } } : {}), data });

test('全部が来る前の変化は当てない。properties で全部を入れ、焦点の印つきで開いた順に並べる', () => {
  const s = new S.StreamsStore();
  assert.equal(s.apply(ev('pinned.changed', { text: 'x' }, 'v1')), false);
  assert.deepEqual(s.view(), []);
  assert.equal(s.apply(ev('properties', props())), true);
  assert.deepEqual(s.view().map((v) => [v.stream.videoId, v.focus]), [['v1', true], ['v2', false]]);
  assert.equal(s.view()[0].lanes[0].name, 'メイン');
});

test('<名前>.changed は新しい値を丸ごと入れ替える（ほかの欄は残す）・null にもなる', () => {
  const s = new S.StreamsStore();
  s.setAll(props());
  s.apply(ev('youtube.changed', { viewers: { value: 120, readAt: '2026-12-03T10:00:00Z' }, likes: null }, 'v1'));
  s.apply(ev('pinned.changed', { text: '固定' }, 'v1'));
  s.apply(ev('poll.changed', { question: '問い', choices: [{ text: 'A', percent: 40 }], votes: 10, ended: false }, 'v1'));
  const st = s.view()[0].state;
  assert.equal(st.youtube.viewers.value, 120);
  assert.equal(st.pinned.text, '固定');
  assert.equal(st.info.kind, 'live', 'ほかの欄は残す');
  s.apply(ev('pinned.changed', null, 'v1'));
  assert.equal(s.view()[0].state.pinned, null);
  s.apply(ev('info.changed', { kind: 'ended', premiere: false }, 'v1'));
  assert.equal(s.view()[0].state.info.kind, 'ended');
});

test('配信の一覧が変わったら、閉じた配信の物を捨てる。焦点の変化・レーンの変化', () => {
  const s = new S.StreamsStore();
  s.setAll(props());
  s.apply(ev('streams.changed', { streams: [props().streams[1]] }));
  assert.deepEqual(Object.keys(s.props.streamState), ['v2']);
  s.apply(ev('focus.changed', { videoId: 'v2' }));
  assert.equal(s.view()[0].focus, true);
  s.apply(ev('focus.changed', { videoId: null }));
  assert.equal(s.view()[0].focus, false);
  s.apply(ev('lanes.changed', { lanes: [{ id: 'x', name: '新しいレーン', main: false }] }, 'v2'));
  assert.equal(s.view()[0].lanes[0].name, '新しいレーン');
});

test('閉じた配信のレーンの一覧も一緒に捨てる', () => {
  const s = new S.StreamsStore();
  s.setAll(props());
  s.apply(ev('lanes.changed', { lanes: [{ id: 'x', name: 'b', main: false }] }, 'v2'));
  assert.deepEqual(Object.keys(s.props.lanes).sort(), ['v1', 'v2']);
  s.apply(ev('streams.changed', { streams: [props().streams[1]] }));
  assert.deepEqual(Object.keys(s.props.lanes), ['v2']);
});

test('始まった・終わったは出来事として新しい順に覚え、上限で古い方から捨てる', () => {
  const s = new S.StreamsStore();
  s.setAll(props());
  s.apply(ev('stream.started', { startedAt: '2026-12-03T10:00:00Z' }, 'v1'));
  s.apply(ev('stream.ended', {}, 'v1'));
  assert.deepEqual(s.moments.map((m) => m.type), ['stream.ended', 'stream.started']);
  for (let i = 0; i < 30; i++) s.apply(ev('stream.ended', {}, 'v2'));
  assert.equal(s.moments.length, S.MAX_MOMENTS);
});

test('知らない種類・stream の無い配信ごとのイベントは当てない（仕様書 §12）', () => {
  const s = new S.StreamsStore();
  s.setAll(props());
  assert.equal(s.apply(ev('future.changed', { x: 1 }, 'v1')), false);
  assert.equal(s.apply(ev('pinned.changed', { text: 'x' })), false);
  assert.equal(s.apply(ev('chat.message', {}, 'v1')), false);
  assert.equal(s.apply(null), false);
});

test('文: 様子・時刻・YouTube の数・アンケートの選択肢・出来事', () => {
  assert.equal(S.kindText(null), '読んでいます');
  assert.equal(S.kindText({ kind: 'live', premiere: false }), '配信中');
  assert.equal(S.kindText({ kind: 'upcoming', premiere: true }), '待機所（プレミア公開）');
  assert.equal(S.kindText({ kind: null }), '分からない');
  assert.match(S.clock('2026-12-03T10:05:00Z'), /^\d\d:05$/);
  assert.equal(S.clock('bad'), null);
  assert.equal(S.readValueText({ value: 1234 }), '1,234');
  assert.equal(S.readValueText(null), '—');
  assert.equal(S.pollChoiceText({ text: 'A', percent: 40.4 }), 'A 40%');
  assert.equal(S.pollChoiceText({ text: 'A', percent: null }), 'A');
  assert.equal(S.pollChoiceText({ text: null, percent: 10 }), '（文は届いていません） 10%');
  assert.match(S.momentText({ type: 'stream.started', videoId: 'v1', at: '2026-12-03T10:05:00Z' }, () => '一つ目'), /一つ目 が始まりました$/);
  assert.match(S.momentText({ type: 'stream.ended', videoId: 'v9', at: null }, () => undefined), /配信 が終わりました$/);
});
