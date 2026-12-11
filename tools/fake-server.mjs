// 仮のサーバー: Pyokomin の「イベントとプロパティ」の口（仕様書 v1）を、決まった筋書きでまねる。
// Pyokomin を起動しなくても、見本の画面とつなぐ部品の動きを見られる。依存なし（Node の http と crypto だけ）。
//
//   node tools/fake-server.mjs [番号] [先に進める回数] [--test-mode]   既定の番号は 18080
//   先に進める回数を渡すと、筋書きをその回数だけ一度に進めてから始める（配信中・固定・アンケートの所から見られる）
//   --test-mode を付けると、筋書きの途中でテストの配信が開く（仕様書 §14 のテストモードと同じ形）
//
// 筋書きは約 2 分で1回りする（3 秒後に配信が始まり、2 分で終わる）。終わったら 10 秒おいて、新しい配信でくり返す。
// 途中で1回、わざと線を切る（つなぎ直しと「続きから」の見本）。
//
// 試しの鍵（本物の鍵ではない）:
//   数と状態だけ                 pyk1.0123456789abcdef.<FAKE_SECRET を base64url にした物>
//   コメントの本文まで             pyk1.fedcba9876543210.<同じ>
//   コメントの本文まで・呼び名も   pyk1.00112233445566aa.<同じ>
// 起動すると、貼る用の鍵の文字列を表示する。
import { createServer } from 'node:http';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const SPEC_VERSION = '1.1';
export const FAKE_SECRET = Buffer.from('pyokomin-sample-fake-secret-0001'); // 32 バイト
/** 試しの鍵の ID → 見せる範囲 */
export const FAKE_KEYS = { '0123456789abcdef': 'counts', fedcba9876543210: 'text', '00112233445566aa': 'text' };
/** 「呼び名を含める」を選んだ試しの鍵（仕様書 §2・1.1 から） */
export const FAKE_NICKNAME_KEYS = new Set(['00112233445566aa']);

/** 最初の配信の videoId（筋書きを1回りするたびに次の配信へ替わる・FakeServer.videoId がいまの配信） */
export const MAIN_VIDEO_ID = 'sampleVideo01';
/** テストの配信の videoId（仕様書 §14: test- で始まる作り物） */
export const TEST_VIDEO_ID = 'test-sample01';
/** 筋書きの1回りで配信を終わらせる歩数（1歩 = 1 秒） */
export const CYCLE_END_TICK = 120;
/** 配信が終わってから次の配信を始めるまでの歩数 */
export const CYCLE_GAP_TICKS = 10;

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** 試しの鍵の文字列（nickname は「呼び名を含める」の鍵） */
export function fakeToken(scope = 'text', nickname = false) {
  const keyId = Object.keys(FAKE_KEYS).find((k) => FAKE_KEYS[k] === scope && FAKE_NICKNAME_KEYS.has(k) === nickname);
  return `pyk1.${keyId}.${b64url(FAKE_SECRET)}`;
}

/** テストの外枠（仕様書 §4-2・§14）。step は manual のとき null */
export function testMark(scenario, step, label) {
  return { scenario, step, label };
}

// ---- WebSocket の枠（短い物と 126・127 の長さ・断片は扱わない） ----

function frame(opcode, payload) {
  const n = payload.length;
  let head;
  if (n < 126) head = Buffer.from([0x80 | opcode, n]);
  else if (n < 65536) head = Buffer.from([0x80 | opcode, 126, n >> 8, n & 255]);
  else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(n), 2);
  }
  return Buffer.concat([head, payload]);
}

/** 1本の線: 名乗り・頼み・購読・履歴を受け持つ */
class Conn {
  constructor(socket, server) {
    this.socket = socket;
    this.server = server;
    this.buf = Buffer.alloc(0);
    this.closed = false;
    this.challenge = b64url(randomBytes(32));
    this.keyId = null;
    this.scope = null;
    this.nickname = false; // 鍵で「呼び名を含める」を選んだか
    this.pendingDrops = 0; // 次に送る1通に付ける、捨てた数（simulateDrops）
    this.sub = null; // 購読（受けるまで chat.message などは送らない）
    this.requests = [];
    this.historyRequests = [];
    this.knownLanes = new Map();
    socket.on('data', (d) => this.onData(d));
    socket.on('close', () => this.drop());
    socket.on('error', () => this.drop());
    this.timer = setTimeout(() => this.close(4408), server.opts.authTimeoutMs);
    this.send({ type: 'auth.challenge', specVersion: SPEC_VERSION, challenge: this.challenge });
  }

  get light() {
    return this.scope === 'counts' || this.sub?.light === true;
  }

  /** この線に送る形（軽い形・呼び名を含めない鍵では呼び名を外す） */
  shape(k) {
    if (this.light) return k.light;
    if (this.nickname || !k.plain) return k.full;
    return k.plain;
  }

  /** 発言1件（履歴）をこの線に送る形にする */
  shapeMessage(d) {
    if (this.light) return lightMessage(d);
    if (this.nickname) return d;
    return withoutNickname(d);
  }

  send(obj) {
    if (this.closed) return;
    // 捨てた数は、名乗りのあとの次の1通に付ける（頼みへの返事のこともある・仕様書 §8）
    if (this.pendingDrops > 0 && this.keyId !== null && obj.type !== 'auth.ok') {
      obj = { ...obj, dropped: this.pendingDrops };
      this.pendingDrops = 0;
    }
    this.socket.write(frame(1, Buffer.from(JSON.stringify(obj), 'utf8')));
  }

  close(code) {
    if (this.closed) return;
    const p = Buffer.alloc(2);
    p.writeUInt16BE(code, 0);
    this.socket.write(frame(8, p));
    this.closed = true;
    clearTimeout(this.timer);
    this.server.conns.delete(this);
    this.socket.end();
  }

  drop() {
    this.closed = true;
    clearTimeout(this.timer);
    this.server.conns.delete(this);
  }

  onData(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    while (this.buf.length >= 2 && !this.closed) {
      const op = this.buf[0] & 0x0f;
      let len = this.buf[1] & 0x7f;
      let p = 2;
      if (len === 126) {
        if (this.buf.length < 4) return;
        len = this.buf.readUInt16BE(2);
        p = 4;
      } else if (len === 127) {
        if (this.buf.length < 10) return;
        len = Number(this.buf.readBigUInt64BE(2));
        p = 10;
      }
      const masked = (this.buf[1] & 0x80) !== 0;
      if (this.buf.length < p + (masked ? 4 : 0) + len) return;
      const mask = masked ? this.buf.subarray(p, p + 4) : null;
      p += masked ? 4 : 0;
      const data = Buffer.from(this.buf.subarray(p, p + len));
      if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4];
      this.buf = this.buf.subarray(p + len);
      if (op === 8) {
        this.close(1000);
        return;
      }
      if (op === 9) {
        this.socket.write(frame(10, data));
        continue;
      }
      if (op === 10) continue;
      if (op !== 1) {
        this.close(4400);
        return;
      }
      this.onText(data);
    }
  }

  onText(data) {
    if (data.length > 4096) return this.close(4413);
    let j;
    try {
      j = JSON.parse(data.toString('utf8'));
    } catch {
      return this.close(4400);
    }
    if (j === null || typeof j !== 'object' || Array.isArray(j)) return this.close(4400);
    if (this.keyId === null) return this.onAuth(j);
    this.onRequest(j);
  }

  onAuth(j) {
    if (j.type !== 'auth' || typeof j.keyId !== 'string' || typeof j.signature !== 'string') return this.close(4400);
    const scope = FAKE_KEYS[j.keyId];
    const want = Buffer.from(b64url(createHmac('sha256', FAKE_SECRET).update(this.challenge, 'utf8').digest()));
    const got = Buffer.from(j.signature);
    if (!scope || this.server.revoked.has(j.keyId) || got.length !== want.length || !timingSafeEqual(got, want)) {
      return this.close(4401);
    }
    clearTimeout(this.timer);
    this.keyId = j.keyId;
    this.scope = scope;
    this.nickname = scope === 'text' && FAKE_NICKNAME_KEYS.has(j.keyId);
    this.send({ type: 'auth.ok', specVersion: SPEC_VERSION, scope, nickname: this.nickname });
    this.server.sendProperties(this);
  }

  /** 回数の上限（仕様書 §11）。上限なら true。断った頼みは数えない */
  limited(list, max) {
    const now = Date.now();
    while (list.length && now - list[0] >= this.server.opts.windowMs) list.shift();
    if (list.length >= max) return true;
    list.push(now);
    return false;
  }

  onRequest(j) {
    const { id, type } = j;
    if (typeof id !== 'string' || id.length < 1 || id.length > 64 || typeof type !== 'string') return this.close(4400);
    if (type === 'history') return this.onHistory(j);
    if (type !== 'properties.get' && type !== 'subscribe') return this.send({ replyTo: id, type: 'error', error: 'unsupported' });
    if (this.limited(this.requests, this.server.opts.maxRequests)) return this.send({ replyTo: id, type: 'error', error: 'rateLimited' });
    if (type === 'properties.get') {
      if (Object.keys(j).some((k) => k !== 'id' && k !== 'type')) return this.close(4400);
      return this.send({ replyTo: id, type: 'properties', data: this.server.properties(this.light) });
    }
    this.onSubscribe(j);
  }

  onSubscribe(j) {
    const known = ['id', 'type', 'types', 'origins', 'kinds', 'marks', 'lanes', 'light', 'resumeFrom'];
    const lists = {
      types: ['chat.message', 'chat.deleted', 'chat.effect', 'share.arrived'],
      origins: ['live', 'replay'],
      kinds: ['normal', 'superchat', 'sticker', 'membership'],
      marks: ['firstComment', 'channelFirst', 'channelReturning', 'renamed', 'own'],
      lanes: null,
    };
    if (Object.keys(j).some((k) => !known.includes(k))) return this.close(4400);
    const sub = { light: false };
    for (const [name, allowed] of Object.entries(lists)) {
      const v = j[name];
      if (v === undefined || v === null) continue;
      if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || x === '' || (allowed && !allowed.includes(x)))) {
        return this.close(4400);
      }
      sub[name] = new Set(v);
    }
    if (j.light !== undefined && j.light !== null && typeof j.light !== 'boolean') return this.close(4400);
    if (j.resumeFrom !== undefined && j.resumeFrom !== null && typeof j.resumeFrom !== 'string') return this.close(4400);
    sub.light = j.light === true;
    this.sub = sub;
    if (!j.resumeFrom) return this.send({ replyTo: j.id, type: 'subscribed' });
    const s = this.server;
    const at = s.kept.findIndex((k) => k.full.eventId === j.resumeFrom);
    let rest;
    if (at >= 0) {
      rest = s.kept.slice(at + 1);
    } else {
      // 線だけのイベント（つないだときの properties）の ID でも受ける（仕様書 §8）
      const after = s.lineOnly.get(j.resumeFrom);
      if (after === undefined || s.evictedSeq > after) return this.send({ replyTo: j.id, type: 'subscribed', resume: 'gap' });
      rest = s.kept.filter((k) => k.full.seq > after);
    }
    this.send({ replyTo: j.id, type: 'subscribed', resume: 'ok' });
    for (const k of rest) {
      if (!this.accepts(k)) continue;
      this.send({ ...this.shape(k), resent: true });
    }
  }

  onHistory(j) {
    const known = ['id', 'type', 'stream', 'before', 'limit'];
    const limit = j.limit ?? 100;
    if (
      Object.keys(j).some((k) => !known.includes(k)) ||
      typeof j.stream !== 'string' ||
      j.stream === '' ||
      (j.before != null && typeof j.before !== 'string') ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 200
    ) {
      return this.close(4400);
    }
    if (this.limited(this.historyRequests, this.server.opts.maxHistory)) return this.send({ replyTo: j.id, type: 'error', error: 'rateLimited' });
    const st = this.server.data.get(j.stream);
    if (!st) return this.send({ replyTo: j.id, type: 'error', error: 'unknownStream' });
    const past = st.past;
    // 続きの印は仮のサーバーが決めた形（外部アプリは読まない・組み立てない）
    let end = past.length;
    if (j.before != null) {
      const m = /^p([0-9]+)$/.exec(j.before);
      if (!m || Number(m[1]) > past.length) return this.send({ replyTo: j.id, type: 'error', error: 'badCursor' });
      end = Number(m[1]);
    }
    const startAt = Math.max(0, end - limit);
    const messages = past.slice(startAt, end).map((d) => this.shapeMessage(d));
    this.send({
      replyTo: j.id,
      type: 'history',
      stream: { videoId: j.stream },
      messages,
      next: startAt > 0 ? `p${startAt}` : null,
      source: 'record',
      countedFrom: past.length ? past[0].message.publishedAt : null,
    });
  }

  /** この線の購読に合うか（省いた欄は仕様書 §6 の既定どおり） */
  accepts(k) {
    if (!k.filter) return true; // 誰にでも届くイベント
    const sub = this.sub;
    if (!sub) return false;
    const types = sub.types ?? new Set(['chat.message', 'chat.deleted']);
    if (!types.has(k.full.type)) return false;
    if (k.full.type !== 'chat.message') return true;
    const f = k.filter;
    if (!(sub.origins ?? new Set(['live'])).has(f.origin)) return false;
    if (sub.kinds && !sub.kinds.has(f.kind)) return false;
    if (sub.marks && !f.marks.some((m) => sub.marks.has(m))) return false;
    if (sub.lanes && !f.lanes.some((l) => sub.lanes.has(l))) return false;
    return true;
  }
}

/** 発言の軽い形（仕様書 §6-1） */
export function lightMessage(d) {
  const m = d.message;
  const author = { role: m.author.role, memberMonths: m.author.memberMonths };
  const out = { ...m, author };
  delete out.segments;
  if (m.sticker) {
    out.sticker = { amount: m.sticker.amount, value: m.sticker.value, currency: m.sticker.currency };
  }
  return { ...d, message: out, marks: { ...d.marks, nickname: null } };
}

/** 呼び名を外した形（「呼び名を含める」を選んでいない鍵へ・仕様書 §5-3） */
export function withoutNickname(d) {
  return d.marks.nickname == null ? d : { ...d, marks: { ...d.marks, nickname: null } };
}

function markNames(marks) {
  const out = [];
  if (marks.firstComment) out.push('firstComment');
  if (marks.channelVisit === 'first') out.push('channelFirst');
  if (marks.channelVisit === 'returning') out.push('channelReturning');
  if (marks.renamed) out.push('renamed');
  if (marks.own) out.push('own');
  return out;
}

const ICON = 'https://yt3.ggpht.com/sample-icon=s64';
const NAMES = ['@hoshi', '@kumo', '@ame', '@kaze', '@yuki', '@sora', '@umi', '@tsuki'];

export class FakeServer {
  constructor(opts = {}) {
    this.opts = {
      port: 18080,
      authTimeoutMs: 5000,
      windowMs: 10000,
      maxRequests: 10,
      maxHistory: 5,
      maxKept: 1000,
      maxLines: 16,
      scenario: true,
      tickMs: 1000,
      testModeInScenario: false,
      ...opts,
    };
    this.conns = new Set();
    this.kept = [];
    this.seq = 0;
    this.revoked = new Set();
    // 線だけのイベント（つないだときの properties）の eventId → seq（続きからに使えるように・仕様書 §8）
    this.lineOnly = new Map();
    this.evictedSeq = 0; // 窓から押し出した最後の seq
    this.data = new Map(); // 開いている配信ごとの持ち物（videoId → { summary, lanes, state, past, commenters }）
    this.order = []; // 開いた順
    this.cycle = 0; // 何回り目か
    this.ticks = 0; // いまの1回りの中の歩数
    this.videoId = MAIN_VIDEO_ID; // いまの配信
    this.openStream(MAIN_VIDEO_ID, '見本の配信', false);
    this.focus = MAIN_VIDEO_ID;
    this.n = 0;
    this.http = createServer((req, res) => {
      res.writeHead(404);
      res.end();
    });
    this.http.on('upgrade', (req, socket) => this.onUpgrade(req, socket));
    // つないだ直後でも履歴を読めるよう、前の発言を少し持っておく
    const start = Date.now() - 90_000;
    for (let i = 0; i < 150; i++) this.makeMessage(new Date(start + i * 600));
  }

  /** 開いている配信の一覧（properties の streams） */
  get streams() {
    return this.order.map((id) => this.data.get(id).summary);
  }

  /** 配信ごとのレーン（properties の lanes） */
  get lanes() {
    return Object.fromEntries(this.order.map((id) => [id, this.data.get(id).lanes]));
  }

  /** いまの配信の様子 */
  get state() {
    return this.data.get(this.videoId).state;
  }

  /** いまの配信の履歴（古い順） */
  get past() {
    return this.data.get(this.videoId).past;
  }

  /** 配信を開く（数は始まりから）。テストの配信は始めから配信中で、info.test が true */
  openStream(videoId, title, test) {
    const channel = { id: 'UCsampleChannel0001', name: '見本のチャンネル' };
    const info = { title, channel, kind: test ? 'live' : 'upcoming', premiere: false, startedAt: test ? new Date().toISOString() : null, own: false, restriction: null };
    if (test) info.test = true;
    // レーンの ID はチャンネルごと（同じチャンネルの次の配信でも同じ ID）。テストの配信は別
    const prefix = test ? 'test-lane' : 'lane';
    this.data.set(videoId, {
      summary: { videoId, title, channel },
      lanes: [
        { id: `${prefix}-main`, name: 'メイン', main: true },
        { id: `${prefix}-sc`, name: 'スパチャ', main: false },
      ],
      state: { info, counters: this.emptyCounters(), youtube: { viewers: null, likes: null }, pinned: null, poll: null },
      past: [],
      commenters: new Map(),
      test,
    });
    this.order.push(videoId);
  }

  closeStream(videoId) {
    this.data.delete(videoId);
    this.order = this.order.filter((id) => id !== videoId);
    if (this.focus === videoId) this.focus = this.videoId === videoId ? null : this.videoId;
  }

  emptyCounters() {
    const roles = () => ({ total: 0, owner: 0, moderator: 0, member: 0, viewer: 0, unknown: 0 });
    return {
      comments: roles(),
      commenters: roles(),
      firstCommenters: 0,
      superchats: { count: 0, byCurrency: {} },
      stickers: { count: 0, byCurrency: {} },
      memberships: { join: 0, milestone: 0, gift: 0, giftReceived: 0, giftsTotal: 0 },
      lanes: {},
      countedFrom: new Date().toISOString(),
      complete: true,
    };
  }

  listen() {
    return new Promise((resolve) => this.http.listen(this.opts.port, '127.0.0.1', () => {
      this.port = this.http.address().port;
      for (let i = 0; i < (this.opts.skipTicks || 0); i++) this.tick();
      if (this.opts.scenario) this.timer = setInterval(() => this.tick(), this.opts.tickMs);
      resolve(this.port);
    }));
  }

  async close() {
    clearInterval(this.timer);
    for (const c of [...this.conns]) c.close(4000);
    await new Promise((r) => this.http.close(() => r()));
  }

  onUpgrade(req, socket) {
    if (req.url !== '/api/v1/events' || (req.headers.upgrade ?? '').toLowerCase() !== 'websocket') {
      socket.end('HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    if (this.conns.size >= this.opts.maxLines) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n'));
    this.conns.add(new Conn(socket, this));
  }

  properties(light) {
    const streamState = {};
    for (const id of this.order) {
      const st = { ...this.data.get(id).state };
      if (light) {
        st.pinned = st.pinned && { text: null };
        st.poll = st.poll && { ...st.poll, question: null, choices: st.poll.choices.map((c) => ({ ...c, text: null })) };
      }
      streamState[id] = st;
    }
    return {
      streams: this.streams,
      focus: this.focus,
      version: { app: '0.0.0-fake', specVersion: SPEC_VERSION },
      lanes: this.lanes,
      streamState,
    };
  }

  /** つないだときの properties（その線だけ）。eventId を続きからに使えるよう覚える */
  sendProperties(conn) {
    const ev = this.event('properties', this.properties(conn.light));
    this.rememberLineOnly(ev);
    conn.send(ev);
  }

  /** 線だけのイベントの ID を覚える（多くても窓と同じ数・古い方から捨てる） */
  rememberLineOnly(ev) {
    this.lineOnly.set(ev.eventId, ev.seq);
    while (this.lineOnly.size > this.opts.maxKept) this.lineOnly.delete(this.lineOnly.keys().next().value);
  }

  event(type, data, stream, test = null) {
    return {
      specVersion: SPEC_VERSION,
      eventId: randomUUID(),
      seq: ++this.seq,
      type,
      occurredAt: new Date().toISOString(),
      ...(stream ? { stream: { videoId: stream } } : {}),
      data,
      ...(test ? { test } : {}),
    };
  }

  /**
   * 1通を配る。filter があれば購読の合う線だけ（発言など）・light は軽い形。
   * test はテストの配信のイベントにだけ付ける外枠（仕様書 §4-2・§14）
   */
  publish(type, data, { stream = this.videoId, light = data, filter = null, test = null } = {}) {
    const full = this.event(type, data, stream, test);
    // 呼び名のある発言は、呼び名を外した形も持つ（「呼び名を含める」を選んでいない鍵へ）
    const plain = type === 'chat.message' && data.marks?.nickname != null ? { ...full, data: withoutNickname(data) } : null;
    const k = { full, light: { ...full, data: light }, plain, filter };
    this.kept.push(k);
    if (this.kept.length > this.opts.maxKept) {
      while (this.kept.length > this.opts.maxKept) this.evictedSeq = this.kept.shift().full.seq;
      // 押し出した分より前の線だけの ID は、もう続きからにできない
      for (const [id, seq] of this.lineOnly) if (seq < this.evictedSeq) this.lineOnly.delete(id);
    }
    for (const c of this.conns) {
      if (c.keyId === null || !c.accepts(k)) continue;
      c.send(c.shape(k));
    }
    return full;
  }

  makeMessage(at, { kind = 'normal', videoId = this.videoId } = {}) {
    const i = this.n++;
    const name = NAMES[i % NAMES.length];
    const role = i % 7 === 0 ? 'moderator' : i % 3 === 0 ? 'member' : 'viewer';
    const message = {
      id: `msg-${String(i).padStart(6, '0')}`,
      publishedAt: at.toISOString().replace('Z', '000Z'),
      kind,
      segments: [
        { type: 'text', text: `見本のコメント ${i} ` },
        ...(i % 5 === 0 ? [{ type: 'emoji', name: ':smile:', imageUrl: 'https://yt3.ggpht.com/sample-emoji=s48', custom: true }] : []),
        ...(i % 11 === 0 ? [{ type: 'link', text: 'example.com', url: 'https://example.com/' }] : []),
        // 本文は誰でも書ける文字。タグに見える文字も、文字のまま出ることを見る
        ...(i % 13 === 0 ? [{ type: 'text', text: ' <b>これはタグではなく文字</b>' }] : []),
      ],
      author: {
        channelId: `UCsampleAuthor${String(i % NAMES.length).padStart(4, '0')}`,
        handle: name,
        iconUrl: ICON,
        memberBadgeUrl: role === 'member' ? 'https://yt3.ggpht.com/sample-badge=s32' : null,
        role,
        memberMonths: role === 'member' ? (i % 24) : null,
      },
    };
    if (kind === 'superchat') message.superchat = { amount: '￥500', value: 500, currency: 'JPY', tier: 2 };
    if (kind === 'membership') message.membership = { type: 'join', months: null, levelName: 'メンバー', giftCount: null };
    const st = this.data.get(videoId);
    const [main, sc] = st.lanes;
    const data = {
      origin: 'live',
      message,
      marks: {
        firstComment: i < NAMES.length,
        channelVisit: null,
        gapDays: null,
        renamed: false,
        own: false,
        // 呼び名は1人だけに付ける（鍵で「呼び名を含める」を選んだ線にだけ届く・仕様書 §5-3）
        nickname: name === '@hoshi' ? 'ほしさん' : null,
      },
      lanes: kind === 'superchat' ? [main.id, sc.id] : [main.id],
    };
    st.past.push(data);
    return data;
  }

  /** 発言を1件流す（その配信の数も足す）。test を渡すとテストの外枠を付ける */
  publishMessage(kind = 'normal', { videoId = this.videoId, test = null } = {}) {
    const data = this.makeMessage(new Date(), { kind, videoId });
    const st = this.data.get(videoId);
    const c = st.state.counters;
    const role = data.message.author.role;
    if (kind === 'normal' || kind === 'superchat') {
      c.comments.total++;
      c.comments[role]++;
      // 書いた人の数（人ごとに1回）
      const who = data.message.author.channelId;
      if (!st.commenters.has(who)) {
        st.commenters.set(who, role);
        c.commenters.total++;
        c.commenters[role]++;
        if (data.marks.firstComment) c.firstCommenters++;
      }
    }
    if (kind === 'superchat') {
      c.superchats.count++;
      c.superchats.byCurrency.JPY = (c.superchats.byCurrency.JPY ?? 0) + 500;
    }
    if (kind === 'membership') c.memberships.join++;
    for (const l of data.lanes) c.lanes[l] = (c.lanes[l] ?? 0) + 1;
    const ev = this.publish('chat.message', data, {
      stream: videoId,
      light: lightMessage(data),
      filter: { origin: data.origin, kind, marks: markNames(data.marks), lanes: data.lanes },
      test,
    });
    st.countersDirty = true;
    return ev;
  }

  /** ギフトなどの演出の行（購読の types に chat.effect を入れた線だけ・軽い形では raw が null） */
  publishEffect() {
    const data = { key: `fx-${this.n++}`, at: new Date().toISOString(), kind: 'giftBanner', raw: { sample: true } };
    return this.publish('chat.effect', data, { light: { ...data, raw: null }, filter: { type: 'chat.effect' } });
  }

  /** ファイル共有が届いた知らせ（購読の types に share.arrived を入れた線だけ・軽い形では name が null） */
  publishShare(own = false) {
    const data = { kind: 'file', name: '見本の資料.pdf', own };
    return this.publish('share.arrived', data, { light: { ...data, name: null }, filter: { type: 'share.arrived' } });
  }

  deleteMessage(id) {
    return this.publish('chat.deleted', { messageIds: [id] }, { filter: { type: 'chat.deleted' } });
  }

  startStream() {
    const st = this.state;
    st.info = { ...st.info, kind: 'live', startedAt: new Date().toISOString() };
    this.publish('stream.started', { startedAt: st.info.startedAt });
    this.publish('info.changed', st.info);
  }

  endStream() {
    const st = this.state;
    st.info = { ...st.info, kind: 'ended' };
    this.publish('stream.ended', {});
    this.publish('info.changed', st.info);
  }

  /** 開いている配信の一覧が変わったことを知らせる（外枠の test は付けない） */
  publishStreams() {
    this.publish('streams.changed', { streams: this.streams }, { stream: null });
  }

  /**
   * 次の1回りへ: 前の配信を閉じ、videoId を替えた新しい配信を開いて焦点にする（数はその配信の始まりから）。
   * つないでいる線には streams.changed・focus.changed・新しい配信の lanes.changed が届く
   */
  nextCycle() {
    const old = this.videoId;
    this.cycle++;
    this.videoId = `sampleVideo${String(this.cycle + 1).padStart(2, '0')}`;
    const wasFocus = this.focus === old || this.focus === null;
    this.closeStream(old);
    this.openStream(this.videoId, '見本の配信', false);
    if (wasFocus) this.focus = this.videoId;
    this.ticks = 0;
    this.publishStreams();
    this.publish('focus.changed', { videoId: this.focus }, { stream: null });
    this.publish('lanes.changed', { lanes: this.data.get(this.videoId).lanes });
  }

  // ---- テストモード（仕様書 §14） ----

  /** テストの配信を開く（videoId は test- で始まる・info.test が true） */
  startTestMode() {
    if (this.data.has(TEST_VIDEO_ID)) return;
    this.openStream(TEST_VIDEO_ID, 'テストの配信', true);
    this.publishStreams();
    this.publish('lanes.changed', { lanes: this.data.get(TEST_VIDEO_ID).lanes }, { stream: TEST_VIDEO_ID, test: testMark('basic', 1, 'レーンの一覧') });
  }

  /** テストの配信に発言を1件流す（外枠に test が付く） */
  publishTestMessage(scenario = 'manual', step = null, label = '発言') {
    return this.publishMessage('normal', { videoId: TEST_VIDEO_ID, test: testMark(scenario, step, label) });
  }

  /** テストの配信を閉じる */
  stopTestMode() {
    if (!this.data.has(TEST_VIDEO_ID)) return;
    this.closeStream(TEST_VIDEO_ID);
    this.publishStreams();
  }

  /** 遅れでイベントを捨てたことにする: 名乗りの通った線ごとに、次に送る1通へ dropped を付ける */
  simulateDrops(count) {
    for (const c of this.conns) if (c.keyId !== null) c.pendingDrops += count;
  }

  /** 名乗りの通った線を全部切る（つなぎ直しの見本用） */
  dropAll(code = 4000) {
    for (const c of [...this.conns]) c.close(code);
  }

  /** 筋書き: 1回ごとに少しずつ進む。約2分で配信を終え、10 秒おいて新しい配信でくり返す */
  tick() {
    const t = ++this.ticks;
    if (t === CYCLE_END_TICK + CYCLE_GAP_TICKS) {
      this.nextCycle();
      return;
    }
    if (t === 3) this.startStream();
    const st = this.state;
    if (st.info.kind === 'live') {
      for (let i = 0; i < 1 + (t % 4); i++) this.publishMessage('normal');
      if (t % 10 === 0) this.publishMessage('superchat');
      if (t % 15 === 0) this.publishMessage('membership');
      if (t % 9 === 0 && this.past.length >= 2) this.deleteMessage(this.past[this.past.length - 2].message.id);
      if (t % 12 === 0) this.publishEffect();
      if (t % 25 === 0) this.publishShare(t % 50 === 0);
      if (t % 5 === 0) {
        st.youtube = { viewers: { value: 100 + t, readAt: new Date().toISOString() }, likes: { value: 10 + Math.floor(t / 3), readAt: new Date().toISOString() } };
        this.publish('youtube.changed', st.youtube);
      }
      if (t === 8) {
        st.pinned = { text: '見本の固定メッセージ' };
        this.publish('pinned.changed', st.pinned, { light: { text: null } });
      }
      if (t >= 10 && t <= 40 && t % 5 === 0) {
        const a = Math.min(70, 30 + t);
        st.poll = {
          question: '見本のアンケート: どれが好き？',
          choices: [{ text: 'りんご', percent: a }, { text: 'みかん', percent: 100 - a }],
          votes: t * 3,
          ended: t === 40,
        };
        const light = { ...st.poll, question: null, choices: st.poll.choices.map((c) => ({ ...c, text: null })) };
        this.publish('poll.changed', st.poll, { light });
      }
    }
    if (this.opts.testModeInScenario) {
      if (t === 20) this.startTestMode();
      if (t > 20 && t <= 30) this.publishTestMessage('basic', t - 19, '発言');
      if (t === 35) this.stopTestMode();
    }
    for (const id of this.order) {
      const s = this.data.get(id);
      if (!s.countersDirty) continue;
      s.countersDirty = false;
      this.publish('counters.changed', s.state.counters, { stream: id, test: s.test ? testMark('basic', null, '数の変化') : null });
    }
    if (t === CYCLE_END_TICK) this.endStream();
    if (t === 60) this.dropAll(4000); // 1回りに1回、線を切る（つなぎ直しと「続きから」の見本）
  }
}

// node tools/fake-server.mjs として動かしたとき
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const numbers = args.filter((a) => !a.startsWith('--'));
  const port = Number(numbers[0] ?? 18080);
  const skipTicks = Number(numbers[1] ?? 0);
  const s = new FakeServer({ port, skipTicks, testModeInScenario: args.includes('--test-mode') });
  s.listen().then((p) => {
    console.log(`仮のサーバー: ws://127.0.0.1:${p}/api/v1/events`);
    console.log(`試しの鍵（コメントの本文まで）        : ${fakeToken('text')}`);
    console.log(`試しの鍵（コメントの本文まで・呼び名も）: ${fakeToken('text', true)}`);
    console.log(`試しの鍵（数と状態だけ）              : ${fakeToken('counts')}`);
    console.log('止めるときは Ctrl+C');
  });
}
