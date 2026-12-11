// コメント欄の決まり（画面に触れない・Node の試験で確かめる）。外に出す名前は PyokominCommentsLogic の1つ。
//
// - 本文の部品（文字・リンク・絵文字）を、画面に出す形に分ける。文字は文字のまま（HTML にしない・画面は textContent で出す）
// - 画像（絵文字・アイコン・バッジ・ステッカー）は https の YouTube の画像の置き場所だけ読む。ほかは読まない
// - リンクは https だけを開ける形にする
// - 印（初コメ・チャンネル初・おひさしぶり・名前を変えた・自分）を言葉に
// - 行の一覧: 同じ発言は1行・chat.deleted で消す・上限を超えたら古い方から捨てる
(function (root) {
  'use strict';

  /** 読んでよい画像の置き場所（仕様書 §13 の一覧・Pyokomin 自身が読む物と同じ）。ホスト名の完全一致 */
  const IMAGE_HOSTS = ['yt3.ggpht.com', 'yt4.ggpht.com', 'i.ytimg.com', 'www.gstatic.com', 'fonts.gstatic.com'];
  /** その下の名前すべて（*.googleusercontent.com） */
  const IMAGE_HOST_SUFFIXES = ['.googleusercontent.com'];

  function parseUrl(text) {
    try {
      return new URL(text);
    } catch (e) {
      return null;
    }
  }

  /** 読んでよい画像の URL なら返す（https で YouTube の画像の置き場所だけ）。ほかは null */
  function safeImageUrl(url) {
    if (typeof url !== 'string') return null;
    const u = parseUrl(url);
    if (!u || u.protocol !== 'https:' || u.username || u.password) return null;
    const host = u.hostname.toLowerCase();
    const ok = IMAGE_HOSTS.includes(host) || IMAGE_HOST_SUFFIXES.some((s) => host.endsWith(s));
    return ok ? u.href : null;
  }

  /**
   * 開いてよいリンクなら返す（https だけ）。ほかは null（文字だけ出す）。
   * 安全のため、http や javascript: などのリンクを見本の画面から開かせない（仕様書の決まりに加えて、見本の側でも守る）
   */
  function safeLinkUrl(url) {
    if (typeof url !== 'string') return null;
    const u = parseUrl(url);
    return u && u.protocol === 'https:' && !u.username && !u.password ? u.href : null;
  }

  const ROLE_TEXT = { owner: '配信者', moderator: 'モデレーター', member: 'メンバー', viewer: '', unknown: '' };

  /** 印を言葉に（無ければ空の一覧） */
  function markLabels(marks) {
    const out = [];
    if (!marks) return out;
    if (marks.firstComment === true) out.push('初コメ');
    if (marks.channelVisit === 'first') out.push('チャンネル初');
    if (marks.channelVisit === 'returning') out.push(marks.gapDays != null ? `おひさしぶり（${marks.gapDays}日ぶり）` : 'おひさしぶり');
    if (marks.renamed === true) out.push('名前を変えた');
    if (marks.own === true) out.push('自分');
    return out;
  }

  const MEMBERSHIP_TEXT = {
    join: 'メンバーになりました',
    milestone: 'メンバー継続',
    gift: 'メンバーシップを贈りました',
    giftReceived: 'メンバーシップを受け取りました',
  };

  /** 行の上に出す種類の一言（ふつうの発言は null） */
  function kindLabel(message) {
    if (message.kind === 'superchat' && message.superchat) return `スパチャ ${message.superchat.amount}`;
    if (message.kind === 'sticker' && message.sticker) return `ステッカー ${message.sticker.amount}`;
    if (message.kind === 'membership' && message.membership) {
      const m = message.membership;
      let t = MEMBERSHIP_TEXT[m.type] || 'メンバー';
      if (m.type === 'milestone' && m.months != null) t += `（${m.months}か月）`;
      if (m.type === 'gift' && m.giftCount != null) t += `（${m.giftCount}人分）`;
      return t;
    }
    return null;
  }

  /**
   * 発言の data を、画面に出す行の形にする。
   * parts は { type: 'text', text } ・ { type: 'link', text, url|null } ・ { type: 'emoji', name, src|null }
   * light は本文が無い（「数と状態だけ」の鍵・軽い形）
   */
  function toRow(data) {
    const m = data.message;
    const a = m.author || {};
    const light = !Array.isArray(m.segments);
    const parts = [];
    for (const s of m.segments || []) {
      if (s.type === 'text') parts.push({ type: 'text', text: String(s.text) });
      else if (s.type === 'link') parts.push({ type: 'link', text: String(s.text), url: safeLinkUrl(s.url) });
      else if (s.type === 'emoji') parts.push({ type: 'emoji', name: String(s.name), src: safeImageUrl(s.imageUrl) });
      // 知らない部品の種類は出さない（仕様書 §12）
    }
    return {
      id: m.id,
      at: m.publishedAt,
      light,
      name: light ? null : a.handle || '（名前なし）',
      icon: light ? null : safeImageUrl(a.iconUrl),
      badge: light ? null : safeImageUrl(a.memberBadgeUrl),
      role: a.role || 'unknown',
      roleText: ROLE_TEXT[a.role] || '',
      kind: m.kind,
      kindText: kindLabel(m),
      sticker: !light && m.sticker ? { src: safeImageUrl(m.sticker.imageUrl), alt: m.sticker.alt || 'ステッカー' } : null,
      marks: markLabels(data.marks),
      replay: data.origin === 'replay',
      parts,
    };
  }

  /** 消した発言の ID を覚える数（古い方から捨てる） */
  const MAX_DELETED = 5000;

  /** 行の一覧（同じ発言は1行・消す・上限）。消した発言は覚えておき、履歴や送り直しでまた来ても出さない */
  class CommentList {
    constructor(max, maxDeleted) {
      this.max = max || 200;
      this.maxDeleted = maxDeleted || MAX_DELETED;
      this.rows = []; // 古い順
      this.ids = new Set();
      this.deleted = new Set(); // 入れた順（古い方から捨てる）
    }

    _skip(data) {
      return !data || !data.message || this.ids.has(data.message.id) || this.deleted.has(data.message.id);
    }

    _forget(id) {
      this.deleted.add(id);
      while (this.deleted.size > this.maxDeleted) this.deleted.delete(this.deleted.values().next().value);
    }

    /** 足したら行、足さなかったら null */
    add(data) {
      if (this._skip(data)) return null;
      const row = toRow(data);
      this.ids.add(row.id);
      this.rows.push(row);
      while (this.rows.length > this.max) this.ids.delete(this.rows.shift().id);
      return row;
    }

    /** 履歴の1ページ（古い順）を、いまある行より前に入れる。足した行の数 */
    prepend(list) {
      const add = [];
      for (const d of list) {
        if (this._skip(d)) continue;
        const row = toRow(d);
        this.ids.add(row.id);
        add.push(row);
      }
      this.rows = add.concat(this.rows);
      while (this.rows.length > this.max) this.ids.delete(this.rows.shift().id);
      return add.length;
    }

    /** chat.deleted の ID の行を消す（知らない ID も覚える・あとで届いても出さない）。画面から消した ID */
    remove(ids) {
      const gone = new Set();
      for (const id of ids || []) {
        if (typeof id !== 'string') continue;
        if (this.ids.has(id)) gone.add(id);
        this._forget(id);
      }
      if (!gone.size) return [];
      this.rows = this.rows.filter((r) => !gone.has(r.id));
      for (const id of gone) this.ids.delete(id);
      return [...gone];
    }

    /** 配信を替えたとき（消した ID は残す・配信をまたいで同じ ID は来ない） */
    clear() {
      this.rows = [];
      this.ids = new Set();
    }
  }

  const api = { safeImageUrl, safeLinkUrl, markLabels, kindLabel, toRow, CommentList, IMAGE_HOSTS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PyokominCommentsLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
