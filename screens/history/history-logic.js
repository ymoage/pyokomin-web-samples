// 「履歴」の決まり（画面に触れない・Node の試験で確かめる）。外に出す名前は PyokominHistoryLogic の1つ。
//
// 過去の発言を、いちばん新しい所からページごとにさかのぼる（仕様書 §9）。
// - 返事の next を、次の頼みの before に入れる。中身は組み立てない・読まない。null なら終わり
// - 1ページの中は古い順。さかのぼった分は、いま持っている分の前に入れる（同じ発言は1回）
// - 配信を選び直したら、読みかけの返事は捨てる（世代）
(function (root) {
  'use strict';

  const ERROR_TEXT = {
    rateLimited: '頼む回数の上限です（10 秒に 5 回まで）。少し待ってから押してください',
    unknownStream: 'その配信は Pyokomin で開いていません',
    badCursor: '続きの印が読めませんでした。いちばん新しい所から読み直してください',
    failed: 'Pyokomin の中で読めませんでした',
    notOpen: 'つないでいません',
    closed: '読んでいる間に切れました',
  };

  /** 返事の error の値（とつなぐ部品の notOpen・closed）を言葉に（仕様書 §4-3） */
  function errorText(code) {
    return ERROR_TEXT[code] || '読めませんでした';
  }

  /** 履歴をページごとにさかのぼる係（仕様書 §9）。頼む関数 history は外から渡す */
  class HistoryPager {
    /** @param {{ history(stream, opts): Promise<object> }} deps */
    constructor(deps) {
      this.history = deps.history;
      this.stream = null;
      this.gen = 0;
      this.messages = []; // 古い順
      this.ids = new Set();
      this.next = null;
      this.started = false; // 1ページ目を読んだか
      this.source = null;
      this.countedFrom = null;
      this.loading = false;
      this.error = null;
    }

    /** 続きがあるか（まだ1ページも読んでいなければ true） */
    get hasMore() {
      return !this.started || this.next !== null;
    }

    /** 配信を選ぶ（持っている分を捨てる） */
    select(stream) {
      this.gen++;
      this.stream = stream;
      this.messages = [];
      this.ids = new Set();
      this.next = null;
      this.started = false;
      this.source = null;
      this.countedFrom = null;
      this.loading = false;
      this.error = null;
    }

    /** いちばん新しい所から読み直す */
    restart(limit) {
      this.select(this.stream);
      return this.loadMore(limit);
    }

    /** 次の1ページ（さらに前）を読む。足した数を返す（捨てた・読めなかった・続きが無いときは 0） */
    async loadMore(limit) {
      if (!this.stream || this.loading || !this.hasMore) return 0;
      const gen = this.gen;
      this.loading = true;
      this.error = null;
      const opts = { limit: limit || 100 };
      if (this.started) opts.before = this.next;
      let reply;
      try {
        reply = await this.history(this.stream, opts);
      } catch (e) {
        if (gen === this.gen) {
          this.loading = false;
          this.error = (e && e.code) || 'failed';
        }
        return 0;
      }
      if (gen !== this.gen) return 0; // 読んでいる間に選び直された
      this.loading = false;
      this.started = true;
      this.next = reply.next ?? null;
      this.source = reply.source ?? null;
      this.countedFrom = reply.countedFrom ?? null;
      const add = [];
      for (const m of reply.messages || []) {
        if (!m || !m.message || this.ids.has(m.message.id)) continue;
        this.ids.add(m.message.id);
        add.push(m);
      }
      this.messages = add.concat(this.messages);
      return add.length;
    }
  }

  /** どこから読んだかの一言 */
  function sourceText(source, countedFrom, clock) {
    const from = countedFrom ? clock(countedFrom) : null;
    const where =
      source === 'record'
        ? 'Pyokomin の記録から'
        : source === 'memory'
          ? '記録の無い配信なので、いま Pyokomin が持っている分から'
          : '';
    return from ? `${where}（${from} より前は返せません）` : where;
  }

  const api = { HistoryPager, errorText, sourceText };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PyokominHistoryLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
