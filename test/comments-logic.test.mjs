// コメント欄の決まり: 画像は https の YouTube の置き場所だけ・リンクは https だけ・文字は文字のまま・印・種類の一言・一覧
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const C = createRequire(import.meta.url)('../screens/comments/comments-logic.js');

function data(over = {}) {
  return {
    origin: 'live',
    message: {
      id: over.id ?? 'm1',
      publishedAt: '2026-12-03T10:00:00.000000Z',
      kind: over.kind ?? 'normal',
      segments: over.segments ?? [{ type: 'text', text: 'こんにちは' }],
      author: over.author ?? { channelId: 'UCa', handle: '@a', iconUrl: 'https://yt3.ggpht.com/a=s64', memberBadgeUrl: null, role: 'viewer', memberMonths: null },
      ...(over.message ?? {}),
    },
    marks: over.marks ?? { firstComment: false, channelVisit: null, gapDays: null, renamed: false, own: false },
    lanes: [],
  };
}

test('画像は仕様書 §13 の置き場所だけ読む（http・ほかの置き場所・似せた名前・利用者名つき・形の違う URL は読まない）', () => {
  assert.deepEqual(C.IMAGE_HOSTS, ['yt3.ggpht.com', 'yt4.ggpht.com', 'i.ytimg.com', 'www.gstatic.com', 'fonts.gstatic.com']);
  assert.equal(C.safeImageUrl('https://yt3.ggpht.com/abc=s64'), 'https://yt3.ggpht.com/abc=s64');
  assert.equal(C.safeImageUrl('https://yt4.ggpht.com/x'), 'https://yt4.ggpht.com/x');
  assert.equal(C.safeImageUrl('https://i.ytimg.com/vi/x/default.jpg'), 'https://i.ytimg.com/vi/x/default.jpg');
  assert.equal(C.safeImageUrl('https://yt3.googleusercontent.com/x'), 'https://yt3.googleusercontent.com/x');
  assert.equal(C.safeImageUrl('https://lh3.googleusercontent.com/x'), 'https://lh3.googleusercontent.com/x', '*.googleusercontent.com');
  assert.equal(C.safeImageUrl('https://www.gstatic.com/youtube/img/emojis/1f44b.svg'), 'https://www.gstatic.com/youtube/img/emojis/1f44b.svg', 'ふつうの絵文字の絵');
  assert.equal(C.safeImageUrl('https://fonts.gstatic.com/s/e/notoemoji/x.png'), 'https://fonts.gstatic.com/s/e/notoemoji/x.png');
  // Pyokomin の一覧より広げない
  assert.equal(C.safeImageUrl('https://yt5.ggpht.com/x'), null);
  assert.equal(C.safeImageUrl('https://s.ytimg.com/x'), null);
  assert.equal(C.safeImageUrl('https://gstatic.com/x'), null);
  assert.equal(C.safeImageUrl('https://other.gstatic.com/x'), null);
  assert.equal(C.safeImageUrl('https://googleusercontent.com/x'), null);
  assert.equal(C.safeImageUrl('https://googleusercontent.com.example.com/x'), null);
  assert.equal(C.safeImageUrl('https://evilgoogleusercontent.com/x'), null);
  assert.equal(C.safeImageUrl('http://yt3.ggpht.com/abc'), null);
  assert.equal(C.safeImageUrl('https://example.com/a.png'), null);
  assert.equal(C.safeImageUrl('https://ggpht.com.example.com/a.png'), null);
  assert.equal(C.safeImageUrl('https://evilggpht.com/a.png'), null);
  assert.equal(C.safeImageUrl('https://user:pw@yt3.ggpht.com/a'), null);
  assert.equal(C.safeImageUrl('javascript:alert(1)'), null);
  assert.equal(C.safeImageUrl('not a url'), null);
  assert.equal(C.safeImageUrl(null), null);
});

test('リンクは https だけ開ける形にする（ほかは null で、文字だけ出す）', () => {
  assert.equal(C.safeLinkUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.equal(C.safeLinkUrl('http://example.com/'), null);
  assert.equal(C.safeLinkUrl('javascript:alert(1)'), null);
  assert.equal(C.safeLinkUrl(null), null);
});

test('本文の部品: 文字は文字のまま（HTML にしない）・リンク・絵文字（読めない置き場所は src が null）・知らない部品は出さない', () => {
  const row = C.toRow(
    data({
      segments: [
        { type: 'text', text: '<b>太字</b>' },
        { type: 'link', text: 'example.com', url: 'https://example.com/' },
        { type: 'link', text: 'bad', url: null },
        { type: 'emoji', name: ':wave:', imageUrl: 'https://yt3.ggpht.com/e', custom: true },
        { type: 'emoji', name: ':x:', imageUrl: 'https://example.com/e.png', custom: true },
        { type: 'future', text: 'x' },
      ],
    }),
  );
  assert.deepEqual(row.parts, [
    { type: 'text', text: '<b>太字</b>' },
    { type: 'link', text: 'example.com', url: 'https://example.com/' },
    { type: 'link', text: 'bad', url: null },
    { type: 'emoji', name: ':wave:', src: 'https://yt3.ggpht.com/e' },
    { type: 'emoji', name: ':x:', src: null },
  ]);
  assert.equal(row.name, '@a');
  assert.equal(row.icon, 'https://yt3.ggpht.com/a=s64');
  assert.equal(row.light, false);
});

test('軽い形（本文と名前が無い）は light・名前もアイコンも出さない', () => {
  const d = data();
  delete d.message.segments;
  d.message.author = { role: 'member', memberMonths: 3 };
  const row = C.toRow(d);
  assert.equal(row.light, true);
  assert.equal(row.name, null);
  assert.equal(row.icon, null);
  assert.deepEqual(row.parts, []);
  assert.equal(row.roleText, 'メンバー');
});

test('印: 初コメ・チャンネル初・おひさしぶり（日数）・名前を変えた・自分。null の初コメは出さない', () => {
  assert.deepEqual(C.markLabels({ firstComment: true, channelVisit: 'first', gapDays: null, renamed: true, own: true }), ['初コメ', 'チャンネル初', '名前を変えた', '自分']);
  assert.deepEqual(C.markLabels({ firstComment: null, channelVisit: 'returning', gapDays: 30, renamed: false, own: false }), ['おひさしぶり（30日ぶり）']);
  assert.deepEqual(C.markLabels(null), []);
});

test('種類の一言: スパチャ・ステッカー・メンバー（加入・継続の月数・ギフトの人数）', () => {
  assert.equal(C.kindLabel({ kind: 'normal' }), null);
  assert.equal(C.kindLabel({ kind: 'superchat', superchat: { amount: '￥500' } }), 'スパチャ ￥500');
  assert.equal(C.kindLabel({ kind: 'sticker', sticker: { amount: '￥200' } }), 'ステッカー ￥200');
  assert.equal(C.kindLabel({ kind: 'membership', membership: { type: 'join' } }), 'メンバーになりました');
  assert.equal(C.kindLabel({ kind: 'membership', membership: { type: 'milestone', months: 6 } }), 'メンバー継続（6か月）');
  assert.equal(C.kindLabel({ kind: 'membership', membership: { type: 'gift', giftCount: 5 } }), 'メンバーシップを贈りました（5人分）');
});

test('一覧: 同じ発言は1行・chat.deleted で消す（知らない ID は無視）・上限で古い方から捨てる・履歴は前に入れる', () => {
  const list = new C.CommentList(3);
  assert.ok(list.add(data({ id: 'a' })));
  assert.equal(list.add(data({ id: 'a' })), null);
  list.add(data({ id: 'b' }));
  assert.deepEqual(list.remove(['b', 'unknown']), ['b']);
  assert.deepEqual(list.rows.map((r) => r.id), ['a']);
  list.add(data({ id: 'c' }));
  list.add(data({ id: 'd' }));
  list.add(data({ id: 'e' }));
  assert.deepEqual(list.rows.map((r) => r.id), ['c', 'd', 'e']);
  assert.equal(list.ids.has('a'), false, '押し出した行は ID も忘れる');
  const list2 = new C.CommentList(10);
  list2.add(data({ id: 'new' }));
  assert.equal(list2.prepend([data({ id: 'old1' }), data({ id: 'old2' }), data({ id: 'new' })]), 2);
  assert.deepEqual(list2.rows.map((r) => r.id), ['old1', 'old2', 'new']);
});

test('網: 画面のファイルは HTML の文字列を入れない（innerHTML・outerHTML・insertAdjacentHTML・document.write を使わない）', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  // 入口のページ（pages/）と、画面ごとのフォルダ（screens/<画面>/）の JS を全部見る
  const screens = new URL('../screens/', import.meta.url);
  const dirs = [new URL('../pages/', import.meta.url), ...readdirSync(screens).map((d) => new URL(`${d}/`, screens))];
  const files = dirs.flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => new URL(f, dir)));
  assert.ok(files.length >= 15);
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/, f.pathname);
  }
});

test('消した発言は覚えておき、あとから送り直し・履歴で同じ発言が来ても出さない（まだ届いていない ID も覚える）', () => {
  const list = new C.CommentList(10);
  list.add(data({ id: 'a' }));
  assert.deepEqual(list.remove(['a', 'later']), ['a']);
  assert.equal(list.add(data({ id: 'a' })), null, '送り直しで来ても出さない');
  assert.equal(list.prepend([data({ id: 'a' }), data({ id: 'later' }), data({ id: 'b' })]), 1, '履歴で来ても出さない（消した後に届く発言も）');
  assert.deepEqual(list.rows.map((r) => r.id), ['b']);
  list.clear();
  assert.equal(list.add(data({ id: 'a' })), null, '配信を替えても消した ID は残す');
});

test('消した ID の覚えには上限があり、古い方から捨てる', () => {
  const list = new C.CommentList(10, 3);
  list.remove(['d1', 'd2', 'd3', 'd4']);
  assert.equal(list.deleted.size, 3);
  assert.equal(list.deleted.has('d1'), false);
  assert.ok(list.add(data({ id: 'd1' })), 'いちばん古い覚えは捨てた');
  assert.equal(list.add(data({ id: 'd4' })), null);
});
