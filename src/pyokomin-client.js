// Pyokomin の「イベントとプロパティ」につなぐ部品（仕様書 v1）。
//
// 画面のことは知らない。名乗り・頼みと返事の結び付け・回数の上限を守る・つなぎ直し・「続きから」・イベントを種類ごとに配る。
// 手元のファイルとして開いたページでも読めるよう、モジュールにせず古い書き方の <script src> で読む。
// 外に出す名前は PyokominClient の1つだけ（Node では require / import でも読める）。
//
// 使い方:
//   const client = new PyokominClient({ url: 'ws://127.0.0.1:8080/api/v1/events', token: '貼ってもらった鍵' });
//   client.on('chat.message', (ev) => { ... ev.data ... });
//   client.on('status', (s) => { ... s.state ... });
//   client.subscribe({ types: ['chat.message', 'chat.deleted'] });
//   client.connect();
//
// 鍵は記録・画面・URL に出さない。名乗りで送るのは鍵の ID と印だけ。
(function (root) {
  'use strict';

  // ---- HMAC-SHA256（crypto.subtle が無い所のための自前の実装） ----
  // ブラウザの暗号の機能（crypto.subtle）は安全な文脈（https や localhost など）でしか使えず、
  // ページの開き方によっては使えないことがある。使えるときはそちらを使う

  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  /** SHA-256（バイトの並び → 32 バイト） */
  function sha256(bytes) {
    const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const bitLen = bytes.length * 8;
    const total = (((bytes.length + 9 + 63) >> 6) << 6);
    const data = new Uint8Array(total);
    data.set(bytes);
    data[bytes.length] = 0x80;
    const view = new DataView(data.buffer);
    view.setUint32(total - 8, Math.floor(bitLen / 0x100000000));
    view.setUint32(total - 4, bitLen >>> 0);
    const w = new Uint32Array(64);
    for (let off = 0; off < total; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
      for (let i = 16; i < 64; i++) {
        const a = w[i - 15];
        const b = w[i - 2];
        const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
        const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, hh] = h;
      for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const ch = (e & f) ^ (~e & g);
        const t1 = (hh + S1 + ch + K[i] + w[i]) >>> 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        hh = g;
        g = f;
        f = e;
        e = (d + t1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (t1 + t2) >>> 0;
      }
      h[0] = (h[0] + a) >>> 0;
      h[1] = (h[1] + b) >>> 0;
      h[2] = (h[2] + c) >>> 0;
      h[3] = (h[3] + d) >>> 0;
      h[4] = (h[4] + e) >>> 0;
      h[5] = (h[5] + f) >>> 0;
      h[6] = (h[6] + g) >>> 0;
      h[7] = (h[7] + hh) >>> 0;
    }
    const out = new Uint8Array(32);
    const ov = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) ov.setUint32(i * 4, h[i]);
    return out;
  }

  /** HMAC-SHA256（自前） */
  function hmacSha256Fallback(key, message) {
    let k = key.length > 64 ? sha256(key) : key;
    const padded = new Uint8Array(64);
    padded.set(k);
    const inner = new Uint8Array(64 + message.length);
    const outer = new Uint8Array(64 + 32);
    for (let i = 0; i < 64; i++) {
      inner[i] = padded[i] ^ 0x36;
      outer[i] = padded[i] ^ 0x5c;
    }
    inner.set(message, 64);
    outer.set(sha256(inner), 64);
    return sha256(outer);
  }

  /** HMAC-SHA256。subtle があれば使い、無ければ自前。subtle に null を渡すと自前だけ */
  async function hmacSha256(key, message, subtle) {
    if (subtle) {
      const k = await subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      return new Uint8Array(await subtle.sign('HMAC', k, message));
    }
    return hmacSha256Fallback(key, message);
  }

  /** バイトの並び → base64url（= なし）。名乗りの印の形（仕様書 §3） */
  function base64UrlEncode(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  /** base64url（= なしでもよい）→ バイトの並び。鍵の秘密を開くのに使う */
  function base64UrlDecode(text) {
    const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /** 鍵の文字列を読む（形が違えば null）。pyk1.<鍵のID>.<秘密> */
  function parseToken(token) {
    const parts = String(token || '').trim().split('.');
    if (parts.length !== 3 || parts[0] !== 'pyk1' || !parts[1]) return null;
    let secret;
    try {
      secret = base64UrlDecode(parts[2]);
    } catch (e) {
      return null;
    }
    return secret.length === 32 ? { keyId: parts[1], secret } : null;
  }

  /** 名乗りの印（challenge の文字列の UTF-8 のバイトに HMAC-SHA256 → base64url） */
  async function sign(secret, challenge, subtle) {
    const mac = await hmacSha256(secret, new TextEncoder().encode(challenge), subtle);
    return base64UrlEncode(mac);
  }

  // ---- 切れた理由の文 ----

  const CLOSE_TEXT = {
    4400: '送った物の形が違ったので切られました（見本の作りの誤りです）',
    4401: '鍵が違うか、知らない鍵です。Pyokomin の設定の「連携」で鍵を確かめてください',
    4408: '5 秒以内に名乗れなかったので切られました',
    4409: 'この鍵は取り消されました。Pyokomin の設定の「連携」で新しい鍵を作ってください',
    4413: '送った1通が大きすぎました（見本の作りの誤りです）',
    4000: 'Pyokomin がつなぐ口を閉じました（終了したか、サーバーを止めました）',
  };

  /** 閉じる番号を言葉に */
  function closeReasonText(code) {
    return (
      CLOSE_TEXT[code] ||
      'つなげませんでした。Pyokomin が起動していないか、つなぐ先の番号が違います（Pyokomin の設定の連携の欄に出ている番号を入れてください）'
    );
  }

  /** 同じ鍵でつなぎ直してはいけない番号（利用者に知らせて止める） */
  const STOP_CODES = new Set([4401, 4409]);

  // ---- 回数の上限を守る係 ----

  /** 送った時刻を覚え、windowMs の間に max 回を超えないよう、頼みを待たせる係（仕様書 §11） */
  class Limiter {
    constructor(max, windowMs, now, setTimer) {
      this.max = max;
      this.windowMs = windowMs;
      this.now = now;
      this.setTimer = setTimer;
      this.times = [];
      this.waiting = [];
    }
    /** 送ってよくなったら呼ぶ */
    take(fn) {
      this.waiting.push(fn);
      this.pump();
    }
    /** 窓から出た時刻を捨て、送ってよい分だけ送る。残りがあれば、いちばん古い時刻が窓から出る頃にもう一度呼ぶ */
    pump() {
      const now = this.now();
      while (this.times.length && now - this.times[0] >= this.windowMs) this.times.shift();
      while (this.waiting.length && this.times.length < this.max) {
        this.times.push(now);
        this.waiting.shift()();
      }
      if (this.waiting.length && !this.timer) {
        // +1 ミリ秒は、境目ちょうどで送らないための余裕。Pyokomin も「窓の長さがたったら数えない」で数えるが、
        // 時計を読む所が違う（こちらは送った時刻・Pyokomin は受けた時刻）ので、ちょうどだと届く間のずれで
        // 上限に数えられることがある。時計が粗くて時計の係が少し早く呼ばれたときに、待ち直す手間も省ける
        const wait = this.windowMs - (now - this.times[0]) + 1;
        this.timer = this.setTimer(() => {
          this.timer = null;
          this.pump();
        }, wait);
      }
    }
    /** 待たせている物を全部取り出す（切れたときに、まとめて終えるため） */
    clearWaiting() {
      const w = this.waiting;
      this.waiting = [];
      return w;
    }
  }

  // ---- 本体 ----

  class PyokominClient {
    /**
     * @param {object} opts
     *   url: つなぐ先（ws://127.0.0.1:<番号>/api/v1/events）
     *   token: 連携の鍵
     *   WebSocket: 使う WebSocket（既定はその場の WebSocket）
     *   subtle: crypto.subtle（既定はその場の物・null なら自前の HMAC）
     *   retry: { firstMs: 1000, maxMs: 30000 } つなぎ直しの間
     *   limits: { requests: 10, history: 5, windowMs: 10000 } 頼みの回数の上限（仕様書 §11）
     *   now・setTimeout・clearTimeout: 時計（試験で差し込む口・既定はその場の物）
     */
    constructor(opts) {
      this.url = opts.url;
      this.WebSocketImpl = opts.WebSocket || root.WebSocket;
      this.subtle = opts.subtle !== undefined ? opts.subtle : (root.crypto && root.crypto.subtle) || null;
      this.retry = Object.assign({ firstMs: 1000, maxMs: 30000 }, opts.retry);
      const limits = Object.assign({ requests: 10, history: 5, windowMs: 10000 }, opts.limits);
      const now = opts.now || (() => Date.now());
      const setTimer = opts.setTimeout || ((f, ms) => setTimeout(f, ms));
      this._setTimer = setTimer;
      this._clearTimer = opts.clearTimeout || ((t) => clearTimeout(t));
      this._requestLimiter = new Limiter(limits.requests, limits.windowMs, now, setTimer);
      this._historyLimiter = new Limiter(limits.history, limits.windowMs, now, setTimer);
      this._key = parseToken(opts.token);
      this._handlers = {};
      this._pending = new Map();
      this._nextId = 1;
      this._ws = null;
      this._want = false; // つないでいたいか（close() で false）
      this._delay = this.retry.firstMs;
      this._subscription = null;
      this.lastEventId = null;
      this.scope = null;
      this.nickname = null; // 鍵で「呼び名を含める」を選んだか（auth.ok の nickname・1.1 から。無ければ null）
      this.state = 'idle';
    }

    // -- 聞き手 --

    /** 聞き手を足す。type はイベントの種類（'chat.message' など）か、次の知らせ:
     *  'status'（{state, code?, reason?, retryInMs?}）・'event'（全部のイベント）・'dropped'（{count}）・
     *  'resume'（{result: 'ok'|'gap'}）・'raw'（{dir: 'in'|'out', text}・やり取りの記録用。名乗りの印は伏せる）
     *  返した関数で外す */
    on(type, fn) {
      (this._handlers[type] = this._handlers[type] || []).push(fn);
      return () => this.off(type, fn);
    }

    /** 聞き手を外す */
    off(type, fn) {
      const list = this._handlers[type];
      if (list) this._handlers[type] = list.filter((f) => f !== fn);
    }

    /** 聞き手に配る */
    _emit(type, value) {
      for (const fn of this._handlers[type] || []) {
        try {
          fn(value);
        } catch (e) {
          // 聞き手の誤りで部品を止めない
          if (root.console) root.console.error(e);
        }
      }
    }

    /** 様子を変え、'status' で知らせる */
    _status(state, extra) {
      this.state = state;
      this._emit('status', Object.assign({ state }, extra || {}));
    }

    // -- つなぐ --

    /** つなぐ（仕様書 §3）。鍵の形が違えば、つながずに stopped を知らせる。切れたら間を空けて自分でつなぎ直す */
    connect() {
      if (!this._key) {
        this._status('stopped', { reason: '鍵の形が違います。Pyokomin の設定の「連携」で作った鍵をそのまま貼ってください' });
        return;
      }
      this._want = true;
      this._open();
    }

    /** 切る。つなぎ直しをやめ、返事を待っている頼みは closed で失敗にする */
    close() {
      this._want = false;
      if (this._retryTimer !== undefined) this._clearTimer(this._retryTimer);
      this._retryTimer = undefined;
      if (this._ws) this._ws.close(1000);
      this._ws = null;
      this._failPending('closed');
      this._status('closed');
    }

    /** WebSocket を開き、名乗りの物（auth.challenge・auth.ok）と、それ以外（_onMessage）に分ける */
    _open() {
      this._status('connecting');
      let ws;
      try {
        ws = new this.WebSocketImpl(this.url);
      } catch (e) {
        this._afterClose(0);
        return;
      }
      this._ws = ws;
      ws.onmessage = (ev) => {
        if (ws !== this._ws) return;
        this._emit('raw', { dir: 'in', text: String(ev.data) });
        let m;
        try {
          m = JSON.parse(ev.data);
        } catch (e) {
          return;
        }
        if (m.type === 'auth.challenge') {
          this._auth(ws, m.challenge);
          return;
        }
        if (m.type === 'auth.ok') {
          this.scope = m.scope;
          this.nickname = typeof m.nickname === 'boolean' ? m.nickname : null;
          this._delay = this.retry.firstMs;
          // 出し直すかは open を知らせる前に決める（open の聞き手の中で subscribe を呼んだら、それが最初の購読になる）
          const resubscribe = this._subscription !== null;
          this._status('open', { scope: m.scope });
          if (resubscribe) this._sendSubscribe(true);
          return;
        }
        this._onMessage(m);
      };
      ws.onclose = (ev) => {
        if (ws !== this._ws) return;
        this._ws = null;
        this._failPending('closed');
        this._afterClose(ev.code);
      };
    }

    /** challenge に印を付けて名乗る（仕様書 §3）。印を作っている間に線が替わっていたら送らない */
    async _auth(ws, challenge) {
      const signature = await sign(this._key.secret, challenge, this.subtle);
      if (ws !== this._ws) return;
      const text = JSON.stringify({ type: 'auth', keyId: this._key.keyId, signature });
      // やり取りの記録には印を伏せて出す
      this._emit('raw', { dir: 'out', text: JSON.stringify({ type: 'auth', keyId: this._key.keyId, signature: '（伏せた）' }) });
      ws.send(text);
    }

    /** 切れたあと: 4401・4409 は止める。ほかは間を倍ずつ延ばしてつなぎ直す（仕様書 §8・§10） */
    _afterClose(code) {
      if (!this._want) return;
      const reason = closeReasonText(code);
      if (STOP_CODES.has(code)) {
        this._want = false;
        this._status('stopped', { code, reason });
        return;
      }
      const wait = this._delay;
      this._delay = Math.min(this._delay * 2, this.retry.maxMs);
      this._status('waiting', { code, reason, retryInMs: wait });
      this._retryTimer = this._setTimer(() => {
        if (this._want) this._open();
      }, wait);
    }

    // -- 届いた物 --

    /** 届いた物を分ける: replyTo があれば頼みへの返事、eventId があればイベント、どちらも無ければ無視（仕様書 §4-1） */
    _onMessage(m) {
      // 遅れで捨てた数は「次に届く1通」に付く。それが頼みへの返事のこともあるので、分ける前に見る（仕様書 §8）
      if (typeof m.dropped === 'number' && m.dropped > 0) this._emit('dropped', { count: m.dropped });
      if (m.replyTo !== undefined) {
        const p = this._pending.get(m.replyTo);
        if (!p) return;
        this._pending.delete(m.replyTo);
        if (m.type === 'error') {
          const err = new Error(m.error);
          err.code = m.error;
          p.reject(err);
        } else {
          p.resolve(m);
        }
        return;
      }
      if (m.eventId === undefined) return; // 知らない物は無視（仕様書 §12）
      this.lastEventId = m.eventId;
      this._emit('event', m);
      this._emit(m.type, m);
    }

    // -- 頼み --

    /** 頼みを送り、返事を待つ（error の返事は失敗に・err.code が error の値）。回数の上限を超えそうなら待ってから送る */
    request(type, body) {
      const limiter = type === 'history' ? this._historyLimiter : this._requestLimiter;
      return new Promise((resolve, reject) => {
        limiter.take(() => {
          const ws = this._ws;
          if (!ws || this.state !== 'open') {
            const err = new Error('notOpen');
            err.code = 'notOpen';
            reject(err);
            return;
          }
          const id = 'r' + this._nextId++;
          this._pending.set(id, { resolve, reject });
          const text = JSON.stringify(Object.assign({ id, type }, body || {}));
          this._emit('raw', { dir: 'out', text });
          ws.send(text);
        });
      });
    }

    /** プロパティの全部（返事の data） */
    async properties() {
      const reply = await this.request('properties.get');
      return reply.data;
    }

    /** いまの購読の写し（まだ購読していなければ null）。ほかの画面が欄を足して送り直すときに使う */
    get subscription() {
      return this._subscription ? JSON.parse(JSON.stringify(this._subscription)) : null;
    }

    /** 購読する（つなぎ直したら、最後に受け取った eventId から続きを頼む）。返事を待つ */
    subscribe(opts) {
      this._subscription = Object.assign({}, opts || {});
      delete this._subscription.resumeFrom;
      if (this.state !== 'open') return Promise.resolve(null);
      return this._sendSubscribe(false);
    }

    /** 覚えた購読を送る。resume なら最後に受け取った eventId を resumeFrom に入れる（仕様書 §8） */
    _sendSubscribe(resume) {
      const body = Object.assign({}, this._subscription);
      if (resume && this.lastEventId) body.resumeFrom = this.lastEventId;
      return this.request('subscribe', body).then(
        (reply) => {
          if (reply.resume) this._emit('resume', { result: reply.resume });
          return reply;
        },
        (err) => {
          // つなぎ直しの購読の失敗は、次のつなぎ直しでまた送る
          if (!resume) throw err;
          return null;
        },
      );
    }

    /** 履歴の1ページ（返事そのもの・messages は古い順・next を次の before に） */
    history(stream, opts) {
      const body = { stream };
      if (opts && opts.before != null) body.before = opts.before;
      if (opts && opts.limit != null) body.limit = opts.limit;
      return this.request('history', body);
    }

    /** 返事を待っている頼みを失敗にし、回数の上限で待たせていた頼みも終える（線が無いので notOpen になる） */
    _failPending(code) {
      for (const p of this._pending.values()) {
        const err = new Error(code);
        err.code = code;
        p.reject(err);
      }
      this._pending.clear();
      for (const fn of this._requestLimiter.clearWaiting().concat(this._historyLimiter.clearWaiting())) fn();
    }
  }

  PyokominClient.parseToken = parseToken;
  PyokominClient.sign = sign;
  PyokominClient.hmacSha256 = hmacSha256;
  PyokominClient.closeReasonText = closeReasonText;

  if (typeof module === 'object' && module.exports) module.exports = PyokominClient;
  else root.PyokominClient = PyokominClient;
})(typeof globalThis !== 'undefined' ? globalThis : this);
