// メーターの計算（画面に触れない・Node の試験で確かめる）。外に出す名前は PyokominMeterLogic の1つ。
//
// - 勢い: 発言の時刻（publishedAt・YouTube の時刻）で、今から 5 秒前までの 1 分の件数を数える（直近の数秒はまだ届いていない分があるため）
// - 目盛りの上限: 勢いに合わせて段で切り替える。上げるのはすぐ、下げるのはしばらく下回ってから
// - 内訳・金額: Pyokomin が数えた数（counters）をそのまま使う。勢い・割合のような計算だけを外部アプリ（ここ）でする
(function (root) {
  'use strict';

  /** 勢いに数える発言の種類（メンバー加入などの知らせは数えない） */
  const MOMENTUM_KINDS = new Set(['normal', 'superchat', 'sticker']);

  /** 1 分の窓と、まだ届いていない分を避ける間 */
  const WINDOW_MS = 60000;
  const LAG_MS = 5000;

  /**
   * 勢いを数える係。同じ発言を2回数えない（つなぎ直しの送り直し・履歴と重なった分）。
   * ID と時刻を一緒に持ち、古い物から ID ごと捨てる（捨てた所より古い発言は、もう数えない）
   */
  class MomentumCounter {
    constructor() {
      this.entries = []; // { t, id } の古い順
      this.ids = new Set();
      this.floor = -Infinity; // これより古い発言は捨てた（足さない）
    }

    /** 発言の data（chat.message の data か履歴の1件）を足す。数えたら true */
    add(data) {
      if (!data || data.origin !== 'live' || !data.message) return false;
      const m = data.message;
      if (!MOMENTUM_KINDS.has(m.kind) || this.ids.has(m.id)) return false;
      const t = Date.parse(m.publishedAt);
      if (Number.isNaN(t) || t < this.floor) return false;
      this.ids.add(m.id);
      // 多くは新しい順に届くので、後ろから入れる場所を探す
      let i = this.entries.length;
      while (i > 0 && this.entries[i - 1].t > t) i--;
      this.entries.splice(i, 0, { t, id: m.id });
      return true;
    }

    /**
     * 消えた発言は数え直さない（勢いは書かれた件数のまま・削除で針を戻さない）。
     * 勢いは「どれだけ書き込まれたか」を見せる物で、あとで消されても書き込まれた事実は変わらないため（この見本の決め）
     */

    /** [now - 65 秒, now - 5 秒) の件数。窓より 1 分以上古い分は、ID ごと捨てる */
    count(now) {
      const end = now - LAG_MS;
      const start = end - WINDOW_MS;
      const keepFrom = start - WINDOW_MS;
      while (this.entries.length && this.entries[0].t < keepFrom) this.ids.delete(this.entries.shift().id);
      if (keepFrom > this.floor) this.floor = keepFrom;
      let n = 0;
      for (const e of this.entries) if (e.t >= start && e.t < end) n++;
      return n;
    }

    /** いちばん古い発言の時刻（無ければ null） */
    oldest() {
      return this.entries.length ? this.entries[0].t : null;
    }

    /** 持っている発言の数（試験用） */
    get size() {
      return this.entries.length;
    }
  }

  /** 目盛りの段 */
  const SCALE_STEPS = [60, 120, 300, 600, 1200, 3000];
  /**
   * 下げるのは、1 つ下の段の 8 割を下回り続けてから。
   * 勢いが段の境目を行き来したときに、目盛りが上がったり下がったりを繰り返して読みにくくならないように（上げるのはすぐ）
   */
  const SCALE_DOWN_AFTER_MS = 30000;

  /** 目盛りの上限を段で切り替える係（上げるのはすぐ・下げるのは SCALE_DOWN_AFTER_MS 下回り続けてから） */
  class ScaleStepper {
    constructor() {
      this.index = 0;
      this.lowSince = null;
    }

    get max() {
      return SCALE_STEPS[this.index];
    }

    /** いまの勢いを渡して、目盛りの上限を返す */
    update(value, now) {
      while (this.index < SCALE_STEPS.length - 1 && value > SCALE_STEPS[this.index]) {
        this.index++;
        this.lowSince = null;
      }
      if (this.index > 0 && value < SCALE_STEPS[this.index - 1] * 0.8) {
        if (this.lowSince === null) this.lowSince = now;
        else if (now - this.lowSince >= SCALE_DOWN_AFTER_MS) {
          this.index--;
          this.lowSince = null;
        }
      } else {
        this.lowSince = null;
      }
      return this.max;
    }
  }

  /** 針の角度（-120° 〜 +120°） */
  function needleAngle(value, max) {
    const r = Math.max(0, Math.min(1, max > 0 ? value / max : 0));
    return -120 + r * 240;
  }

  /** 役割の並びと呼び名 */
  const ROLES = [
    ['owner', '配信者'],
    ['moderator', 'モデレーター'],
    ['member', 'メンバー'],
    ['viewer', '一般'],
    ['unknown', '不明'],
  ];

  /** 役割ごとのコメント数の割合（0〜1）。合計が 0 なら全部 0 */
  function roleShares(comments) {
    const total = comments && comments.total > 0 ? comments.total : 0;
    return ROLES.map(([key, label]) => ({
      key,
      label,
      count: (comments && comments[key]) || 0,
      share: total ? ((comments && comments[key]) || 0) / total : 0,
    }));
  }

  /** 通貨ごとの金額の文（換算しない）。例: 「JPY 15,000 ／ USD 20」 */
  function moneyText(byCurrency) {
    const keys = Object.keys(byCurrency || {}).sort();
    if (!keys.length) return 'なし';
    return keys
      .map((k) => {
        const v = byCurrency[k];
        const label = k === 'unknown' ? '通貨不明' : k;
        return `${label} ${Number(v).toLocaleString('ja-JP', { maximumFractionDigits: 2 })}`;
      })
      .join(' ／ ');
  }

  /** 数え始めの一言（欠けを黙らない） */
  function countedFromText(counters) {
    if (!counters) return '数えています…';
    const d = new Date(counters.countedFrom);
    const pad = (n) => String(n).padStart(2, '0');
    const at = Number.isNaN(d.getTime()) ? '不明' : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    return counters.complete ? `配信の最初から数えています` : `${at} から数えています（それより前の分は入っていません）`;
  }

  /** 履歴を何ページまでさかのぼるか */
  const MAX_HISTORY_PAGES = 10;

  /**
   * メーターの勢いの係（画面に触れない）。見る配信を選ぶ・つないだ直後に履歴で読む・続きからが gap のとき読み直す。
   * 読み込みには番号（世代）を振り、選び直したあとに終わった前の読み込みは捨てる
   */
  class MeterModel {
    /** @param {{ history(stream, opts): Promise<{messages, next}>, now?(): number }} deps */
    constructor(deps) {
      this.history = deps.history;
      this.now = deps.now || (() => Date.now());
      this.stream = null;
      this.gen = 0;
      this.counter = new MomentumCounter();
      this.stepper = new ScaleStepper();
      this.warming = false;
      this.failed = false;
    }

    /** 見る配信を選ぶ（替われば数え直し、履歴で直近の分を読む）。読み終えたら true（捨てられたら false） */
    select(stream) {
      const gen = ++this.gen;
      this.stream = stream;
      this.counter = new MomentumCounter();
      this.stepper = new ScaleStepper();
      this.warming = !!stream;
      this.failed = false;
      if (!stream) return Promise.resolve(false);
      return this._read(stream, gen).then((ok) => {
        if (gen === this.gen) this.warming = false;
        return ok;
      });
    }

    /** 続きからが gap だった（切れていた間の分を取り戻せなかった）: 係は作り直さず、履歴で読み直して足す */
    refill() {
      if (!this.stream) return Promise.resolve(false);
      return this._read(this.stream, this.gen);
    }

    /** 届いた発言を足す（見ている配信の物だけ） */
    onMessage(stream, data) {
      if (stream === this.stream) this.counter.add(data);
    }

    /** いまの勢いと目盛りの上限 */
    read() {
      const now = this.now();
      const value = this.counter.count(now);
      return { value, max: this.stepper.update(value, now), warming: this.warming };
    }

    /** 1 分以上さかのぼるまで履歴を読む。途中で選び直されたら捨てる */
    async _read(stream, gen) {
      const want = this.now() - LAG_MS - WINDOW_MS;
      let before = null;
      for (let page = 0; page < MAX_HISTORY_PAGES; page++) {
        let reply;
        try {
          reply = await this.history(stream, { before, limit: 200 });
        } catch (e) {
          // 読めなかった: その分は、いまから届く発言だけで数える
          if (gen === this.gen) this.failed = true;
          return gen === this.gen;
        }
        if (gen !== this.gen) return false; // 読んでいる間に選び直された
        for (const m of reply.messages) this.counter.add(m);
        const oldest = reply.messages.length ? Date.parse(reply.messages[0].message.publishedAt) : null;
        if (!reply.next || (oldest !== null && oldest <= want)) break;
        before = reply.next;
      }
      return true;
    }
  }

  const api = {
    MeterModel,
    MomentumCounter,
    ScaleStepper,
    SCALE_STEPS,
    SCALE_DOWN_AFTER_MS,
    WINDOW_MS,
    LAG_MS,
    needleAngle,
    roleShares,
    moneyText,
    countedFromText,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PyokominMeterLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
