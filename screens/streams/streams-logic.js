// 「配信の様子」の決まり（画面に触れない・Node の試験で確かめる）。外に出す名前は PyokominStreamsLogic の1つ。
//
// プロパティの全部（properties・properties.get の返事）を持ち、`<名前>.changed` で新しい値を丸ごと入れ替える（仕様書 §5-1・§7）。
// stream.started・stream.ended は出来事として覚える（新しい順・上限つき）
(function (root) {
  'use strict';

  const STREAM_PROPS = ['info', 'counters', 'youtube', 'pinned', 'poll'];

  /** 出来事を覚える数 */
  const MAX_MOMENTS = 20;

  /** プロパティの全部と、始まった・終わったの出来事を持つ係 */
  class StreamsStore {
    constructor() {
      this.props = null;
      this.moments = []; // { type, videoId, at, startedAt? } の新しい順
    }

    /** プロパティの全部を入れる（つないだ直後・properties.get の返事・続きからが gap のとき） */
    setAll(data) {
      this.props = {
        streams: Array.isArray(data.streams) ? data.streams : [],
        focus: data.focus ?? null,
        version: data.version || null,
        lanes: data.lanes || {},
        streamState: data.streamState || {},
      };
    }

    /** イベントを当てる。当てたら true（知らない種類は無視・仕様書 §12） */
    apply(ev) {
      if (!ev || typeof ev.type !== 'string') return false;
      if (ev.type === 'properties') {
        this.setAll(ev.data);
        return true;
      }
      if (!this.props) return false; // プロパティの全部が来る前の変化は当てられない
      const p = this.props;
      const id = ev.stream && ev.stream.videoId;
      switch (ev.type) {
        case 'streams.changed':
          p.streams = ev.data.streams || [];
          // 閉じた配信の物は捨てる（配信ごとの様子とレーンの一覧の両方）
          for (const k of Object.keys(p.streamState)) if (!p.streams.some((s) => s.videoId === k)) delete p.streamState[k];
          for (const k of Object.keys(p.lanes)) if (!p.streams.some((s) => s.videoId === k)) delete p.lanes[k];
          return true;
        case 'focus.changed':
          p.focus = ev.data.videoId ?? null;
          return true;
        case 'lanes.changed':
          if (!id) return false;
          p.lanes[id] = ev.data.lanes || [];
          return true;
        case 'stream.started':
        case 'stream.ended':
          if (!id) return false;
          this.moments.unshift({ type: ev.type, videoId: id, at: ev.occurredAt, startedAt: ev.data && ev.data.startedAt });
          this.moments.length = Math.min(this.moments.length, MAX_MOMENTS);
          return true;
        default: {
          const m = /^(.+)\.changed$/.exec(ev.type);
          if (!m || !STREAM_PROPS.includes(m[1]) || !id) return false;
          p.streamState[id] = Object.assign({}, p.streamState[id], { [m[1]]: ev.data });
          return true;
        }
      }
    }

    /** 画面に出す配信の並び（開いた順・焦点の印つき） */
    view() {
      if (!this.props) return [];
      return this.props.streams.map((s) => ({
        stream: s,
        focus: s.videoId === this.props.focus,
        state: this.props.streamState[s.videoId] || {},
        lanes: this.props.lanes[s.videoId] || [],
      }));
    }
  }

  const KIND_TEXT = { upcoming: '待機所', live: '配信中', ended: '終わった' };

  /** 配信の種類の文 */
  function kindText(info) {
    if (!info) return '読んでいます';
    const k = KIND_TEXT[info.kind] || '分からない';
    return info.premiere ? `${k}（プレミア公開）` : k;
  }

  /** 時刻を手元の時刻の「時:分」に（読めなければ null） */
  function clock(iso) {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  /** YouTube の数の文（読めていなければ「—」） */
  function readValueText(v) {
    return v && typeof v.value === 'number' ? v.value.toLocaleString('ja-JP') : '—';
  }

  /** アンケートの選択肢の文（割合が見えないときは割合を出さない） */
  function pollChoiceText(choice) {
    const text = choice.text == null ? '（文は届いていません）' : choice.text;
    return typeof choice.percent === 'number' ? `${text} ${Math.round(choice.percent)}%` : text;
  }

  /** 出来事の文 */
  function momentText(m, titleOf) {
    const title = titleOf(m.videoId) || '配信';
    const at = clock(m.at) || '';
    return m.type === 'stream.started' ? `${at} ${title} が始まりました` : `${at} ${title} が終わりました`;
  }

  const api = { StreamsStore, kindText, clock, readValueText, pollChoiceText, momentText, MAX_MOMENTS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PyokominStreamsLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
