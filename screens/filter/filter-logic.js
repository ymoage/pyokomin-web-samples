// 「絞り込み」の決まり（画面に触れない・Node の試験で確かめる）。外に出す名前は PyokominFilterLogic の1つ。
//
// 画面で選んだ物から購読（subscribe）の頼みを作る（仕様書 §6）。欄を省くと絞らない、という決まりに合わせて:
// - 種類（types）: いつも書く（省くと chat.message と chat.deleted の2つだけになり、「全部」にはならない・仕様書 §6）
// - 発言の種類（kinds）: 全部選んだら欄を省く（省いたときが全部）
// - 種類・発言の種類・live とリプレイ（origins）は、1つも選ばないのは送れない
// - 印（marks）: 1つも選ばなければ欄を省く（印で絞らない）。選んだら「どれかが付いた」発言だけ
// - レーン（lanes）: 1つも選ばなければ欄を省く。選んだら「どれかに合った」発言だけ
// 購読は線ごとで、あとの物が前の物を置き換える。つなぎ直したら、部品が同じ購読を出し直す
(function (root) {
  'use strict';

  const TYPES = [
    ['chat.message', '発言'],
    ['chat.deleted', '消えた発言'],
    ['chat.effect', 'ギフトなどの演出の行'],
    ['share.arrived', '共有が届いた知らせ'],
  ];
  const KINDS = [
    ['normal', 'ふつうの発言'],
    ['superchat', 'スパチャ'],
    ['sticker', 'スーパーステッカー'],
    ['membership', 'メンバー'],
  ];
  const MARKS = [
    ['firstComment', '初コメ'],
    ['channelFirst', 'チャンネル初'],
    ['channelReturning', 'おひさしぶり'],
    ['renamed', '名前を変えた'],
    ['own', '自分'],
  ];
  const ORIGINS = [
    ['live', 'ライブの行'],
    ['replay', 'リプレイ欄の行'],
  ];

  /** 既定の選び（仕様書の「省いたとき」と同じ: 発言と消えた発言・全部の種類・印で絞らない・ライブだけ） */
  function defaultSelection() {
    return {
      types: ['chat.message', 'chat.deleted'],
      kinds: KINDS.map((k) => k[0]),
      marks: [],
      origins: ['live'],
      lanes: [],
      light: false,
    };
  }

  function keepKnown(list, choices) {
    const known = choices.map((c) => c[0]);
    return known.filter((k) => (list || []).includes(k)); // 並びは一覧の順・知らない値は外す
  }

  /**
   * 選んだ物から購読の頼みを作る。送れなければ { error }（1つも選んでいない欄の名前の文）
   * @param {object} sel { types, kinds, marks, origins, lanes, light }
   */
  function buildSubscribe(sel) {
    const types = keepKnown(sel.types, TYPES);
    const kinds = keepKnown(sel.kinds, KINDS);
    const marks = keepKnown(sel.marks, MARKS);
    const origins = keepKnown(sel.origins, ORIGINS);
    const lanes = [...new Set((sel.lanes || []).filter((x) => typeof x === 'string' && x !== ''))];
    if (!types.length) return { error: '受け取る種類を1つ以上選んでください' };
    if (!kinds.length) return { error: '発言の種類を1つ以上選んでください' };
    if (!origins.length) return { error: 'ライブとリプレイのどちらかを選んでください' };
    const out = {};
    out.types = types; // 省くと既定の2つだけになるので、いつも書く
    if (kinds.length !== KINDS.length) out.kinds = kinds;
    if (marks.length) out.marks = marks;
    if (lanes.length) out.lanes = lanes;
    out.origins = origins; // 省くとライブだけになるので、いつも書く（見本として分かりやすく）
    if (sel.light) out.light = true;
    return { subscribe: out };
  }

  /** 選べるレーンの一覧（プロパティの lanes から・配信の題名を添える） */
  function laneChoices(props) {
    if (!props) return [];
    const out = [];
    for (const s of props.streams || []) {
      for (const l of (props.lanes && props.lanes[s.videoId]) || []) {
        out.push({ id: l.id, label: `${s.title || s.videoId}: ${l.name}${l.main ? '（メイン）' : ''}` });
      }
    }
    return out;
  }

  /** 購読の頼みを人が読める一行に */
  function describe(sub) {
    const names = (list, choices) => list.map((v) => (choices.find((c) => c[0] === v) || [v, v])[1]).join('・');
    const parts = [];
    parts.push(`種類: ${names(sub.types || ['chat.message', 'chat.deleted'], TYPES)}`);
    parts.push(`発言の種類: ${sub.kinds ? names(sub.kinds, KINDS) : '全部'}`);
    parts.push(`印: ${sub.marks ? `${names(sub.marks, MARKS)} のどれか` : '絞らない'}`);
    parts.push(`レーン: ${sub.lanes ? `${sub.lanes.length} 本のどれか` : '絞らない'}`);
    parts.push(`行: ${names(sub.origins || ['live'], ORIGINS)}`);
    if (sub.light) parts.push('軽い形');
    return parts.join(' ／ ');
  }

  const api = { TYPES, KINDS, MARKS, ORIGINS, defaultSelection, buildSubscribe, laneChoices, describe };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PyokominFilterLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
