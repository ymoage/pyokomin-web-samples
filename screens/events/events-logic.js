// 「出来事」の決まり（画面に触れない・Node の試験で確かめる）。外に出す名前は PyokominEventsLogic の1つ。
//
// chat.effect（ギフトなどの演出の行）と share.arrived（Pyokomin のファイル共有が届いた知らせ）を、新しい順に覚える。
// どちらも購読の types に入れたときだけ届く（仕様書 §5-2）。chat.effect の kind と raw は YouTube の作りで変わるので、
// 中身を当てにせず「何か起きた」ことだけを使う（仕様書 §5-4）
(function (root) {
  'use strict';

  const EXTRA_TYPES = ['chat.effect', 'share.arrived'];
  const DEFAULT_TYPES = ['chat.message', 'chat.deleted'];

  /** いまの購読に、この画面の種類を足した購読（ほかの欄はそのまま・types を省いていたら既定の2つから） */
  function withEventTypes(current) {
    const sub = Object.assign({}, current || {});
    const types = Array.isArray(sub.types) ? sub.types : DEFAULT_TYPES;
    sub.types = [...new Set([...types, ...EXTRA_TYPES])];
    delete sub.resumeFrom;
    return sub;
  }

  /** いまの購読で、この画面の種類が届くか */
  function receives(current) {
    const types = current && Array.isArray(current.types) ? current.types : DEFAULT_TYPES;
    return EXTRA_TYPES.every((t) => types.includes(t));
  }

  /** 出来事の一覧（新しい順・同じイベントは1回・上限） */
  class EventLog {
    constructor(max) {
      this.max = max || 100;
      this.items = [];
      this.seen = new Set();
    }

    /** chat.effect・share.arrived を足す。足したら項目、足さなかったら null */
    add(ev) {
      if (!ev || (ev.type !== 'chat.effect' && ev.type !== 'share.arrived') || !ev.data) return null;
      if (ev.eventId && this.seen.has(ev.eventId)) return null; // 続きからの送り直し
      if (ev.eventId) this.seen.add(ev.eventId);
      const d = ev.data;
      const item =
        ev.type === 'chat.effect'
          ? {
              type: 'effect',
              videoId: ev.stream && ev.stream.videoId,
              at: d.at || ev.occurredAt,
              text: effectText(d),
              raw: d.raw == null ? null : JSON.stringify(d.raw, null, 2),
            }
          : {
              type: 'share',
              videoId: ev.stream && ev.stream.videoId,
              at: ev.occurredAt,
              text: shareText(d),
              own: d.own === true,
              raw: null,
            };
      this.items.unshift(item);
      while (this.items.length > this.max) this.items.pop();
      // 膨らませない: 覚えた eventId は古い方から捨てる（続きからの窓 1000 通より多く覚える）
      while (this.seen.size > Math.max(this.max * 20, 2000)) this.seen.delete(this.seen.values().next().value);
      return item;
    }
  }

  /** 演出の行の文（kind は保証されないので、そのまま添えるだけ） */
  function effectText(d) {
    return d.kind ? `演出の行が届きました（種類: ${d.kind}）` : '演出の行が届きました';
  }

  /** 共有の知らせの文（軽い形では名前が null） */
  function shareText(d) {
    const what = d.kind === 'file' ? 'ファイル' : '共有';
    const name = d.name == null ? '' : `「${d.name}」`;
    return d.own === true ? `自分が上げた${what}${name}が届きました` : `${what}${name}が届きました`;
  }

  const api = { EXTRA_TYPES, withEventTypes, receives, EventLog, effectText, shareText };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PyokominEventsLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
