// 「やり取りの記録」の決まり（画面に触れない・Node の試験で確かめる）。外に出す名前は PyokominRawLogLogic の1つ。
//
// 送った頼みと届いた物を生のまま並べる（仕様の勉強用）。鍵と名乗りの印は出さない:
// - つなぐ部品は、送った auth の signature を伏せて渡す。ここでも、もう一度伏せる（二重の守り）
// - 鍵の文字列の形（pyk1.<ID>.<秘密>）が文のどこかにあれば伏せる
(function (root) {
  'use strict';

  const MASK = '（伏せた）';
  const TOKEN_RE = /pyk1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;

  /** 鍵の文字列と名乗りの印を伏せた文 */
  function redact(text) {
    let s = String(text).replace(TOKEN_RE, `pyk1.${MASK}`);
    try {
      const j = JSON.parse(s);
      if (j && typeof j === 'object' && j.type === 'auth' && 'signature' in j) {
        j.signature = MASK;
        s = JSON.stringify(j);
      }
    } catch (e) {
      // JSON でなければそのまま（伏せる形だけ当てた）
    }
    return s;
  }

  /** 見やすく字下げした文（JSON でなければそのまま） */
  function pretty(text) {
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch (e) {
      return text;
    }
  }

  /** 1行の見出し（向き・種類・id か replyTo か seq） */
  function summary(entry) {
    let type = '?';
    let id = '';
    try {
      const j = JSON.parse(entry.text);
      type = j.type || '?';
      if (j.id) id = ` id=${j.id}`;
      else if (j.replyTo) id = ` replyTo=${j.replyTo}`;
      else if (j.seq) id = ` seq=${j.seq}`;
    } catch (e) {
      type = '（JSON でない）';
    }
    return `${entry.dir === 'out' ? '→ 送った' : '← 届いた'} ${type}${id}`;
  }

  /** 記録（新しい順・上限・止められる） */
  class RawLog {
    constructor(max) {
      this.max = max || 300;
      this.entries = [];
      this.paused = false;
      this.n = 0;
    }

    /** つなぐ部品の raw の知らせを足す。足したら項目、止めている間などは null */
    add(raw, at) {
      if (this.paused || !raw || (raw.dir !== 'in' && raw.dir !== 'out')) return null;
      const e = { no: ++this.n, dir: raw.dir, at: at || new Date().toISOString(), text: redact(raw.text) };
      this.entries.unshift(e);
      while (this.entries.length > this.max) this.entries.pop();
      return e;
    }

    /** 向きで絞った並び（'all'・'in'・'out'） */
    view(dir) {
      return dir === 'in' || dir === 'out' ? this.entries.filter((e) => e.dir === dir) : this.entries.slice();
    }

    /** 覚えた物を全部消す（番号は振り直さない） */
    clear() {
      this.entries = [];
    }
  }

  const api = { RawLog, redact, pretty, summary, MASK };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PyokominRawLogLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
