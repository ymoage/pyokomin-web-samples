// 「コメント欄」画面: 本文の部品（文字・リンク・絵文字）・印・chat.deleted で行を消す。
// 文字は textContent で出す（HTML に入れない）。画像は https の YouTube の画像の置き場所だけ読む（comments-logic.js）。
// 使う口: chat.message（本文まで）・chat.deleted・プロパティ（見る配信）・history（つないだ直後の直近の分）。
// 外に出す名前は PyokominCommentsView の1つ
(function (root) {
  'use strict';

  const C = root.PyokominCommentsLogic;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /** 画像の要素（URL は safeImageUrl を通した物だけ渡す・読むときに送り元を伝えない） */
  function img(src, alt, cls) {
    const i = el('img', cls);
    i.src = src;
    i.alt = alt;
    i.loading = 'lazy';
    i.referrerPolicy = 'no-referrer';
    // 読めなかった画像は場所を取らないよう外す（絵文字は名前の文字に置き換える）
    i.addEventListener('error', () => {
      if (cls === 'comment-emoji') i.replaceWith(document.createTextNode(alt));
      else i.remove();
    });
    return i;
  }

  /** 行1つ（文字はどれも textContent） */
  function renderRow(row) {
    const li = el('li', `comment kind-${row.kind} role-line-${row.role}`);
    li.dataset.id = row.id;
    if (row.kindText) li.appendChild(el('div', 'comment-kind', row.kindText));
    const head = el('div', 'comment-head');
    if (row.icon) head.appendChild(img(row.icon, '', 'comment-icon'));
    if (row.name) head.appendChild(el('span', `comment-name role-name-${row.role}`, row.name));
    if (row.badge) head.appendChild(img(row.badge, 'メンバーのバッジ', 'comment-badge'));
    if (row.roleText) head.appendChild(el('span', 'comment-role', row.roleText));
    for (const m of row.marks) head.appendChild(el('span', 'comment-mark', m));
    if (row.replay) head.appendChild(el('span', 'comment-mark', 'リプレイ'));
    li.appendChild(head);
    const body = el('div', 'comment-body');
    for (const p of row.parts) {
      if (p.type === 'text') body.appendChild(document.createTextNode(p.text));
      else if (p.type === 'link') {
        if (p.url) {
          const a = el('a', null, p.text);
          a.href = p.url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          body.appendChild(a);
        } else body.appendChild(document.createTextNode(p.text));
      } else if (p.type === 'emoji') {
        // 読めない置き場所の絵文字は、名前を文字で出す
        body.appendChild(p.src ? img(p.src, p.name, 'comment-emoji') : document.createTextNode(p.name));
      }
    }
    if (row.sticker && row.sticker.src) body.appendChild(img(row.sticker.src, row.sticker.alt, 'comment-sticker'));
    if (row.light) body.appendChild(el('span', 'note', '（本文は届いていません）'));
    li.appendChild(body);
    return li;
  }

  /**
   * 画面を作る（画面の約束: 返り値の attach(client) でつなぐ部品を受け取る）
   * @param {HTMLElement} host 置く所
   * @param {{ max?: number, historyLimit?: number }} [opts] 行の上限（既定 200）・つないだ直後に読む履歴の件数（既定 50）
   */
  function mount(host, opts) {
    const options = Object.assign({ max: 200, historyLimit: 50 }, opts || {});
    const wrap = el('div', 'comments');
    const head = el('div', 'field');
    const pick = el('select');
    pick.setAttribute('aria-label', '見る配信');
    head.append(el('label', null, '見る配信'), pick);
    const notice = el('p', 'notice hidden');
    notice.setAttribute('role', 'status');
    const list = el('ul', 'comment-list');
    list.setAttribute('aria-live', 'polite');
    wrap.append(head, notice, list);
    host.appendChild(wrap);

    const rows = new C.CommentList(options.max);
    const items = new Map(); // id → li
    let props = null;
    let chosen = '';
    let client = null;
    let gen = 0;

    const streamId = () => chosen || (props && props.focus) || (props && props.streams[0] && props.streams[0].videoId) || null;

    function showNotice(text) {
      notice.textContent = text || '';
      notice.classList.toggle('hidden', !text);
    }

    function atBottom() {
      return list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    }

    function trim() {
      // 一覧から押し出した行を画面からも外す
      for (const [id, li] of items) {
        if (!rows.ids.has(id)) {
          li.remove();
          items.delete(id);
        }
      }
    }

    function append(row) {
      const stick = atBottom();
      const li = renderRow(row);
      items.set(row.id, li);
      list.appendChild(li);
      trim();
      if (stick) list.scrollTop = list.scrollHeight;
    }

    function renderAll() {
      list.textContent = '';
      items.clear();
      for (const r of rows.rows) {
        const li = renderRow(r);
        items.set(r.id, li);
        list.appendChild(li);
      }
      list.scrollTop = list.scrollHeight;
    }

    function renderPicker() {
      const keep = pick.value;
      pick.textContent = '';
      const auto = el('option', null, 'Pyokomin で前に出ている配信');
      auto.value = '';
      pick.appendChild(auto);
      for (const s of (props && props.streams) || []) {
        const o = el('option', null, s.title || s.videoId);
        o.value = s.videoId;
        pick.appendChild(o);
      }
      pick.value = [...pick.options].some((o) => o.value === keep) ? keep : '';
    }

    /** 見る配信が替わった: 一覧を空にし、履歴で直近の分を読む（選び直したら前の読み込みは捨てる） */
    async function load(id) {
      const mine = ++gen;
      rows.clear();
      renderAll();
      if (!client || !id) return;
      try {
        const reply = await client.history(id, { limit: options.historyLimit });
        if (mine !== gen) return;
        rows.prepend(reply.messages);
        renderAll();
      } catch (e) {
        if (mine === gen) showNotice('直近のコメントを読めませんでした（これから届く分は出します）');
      }
    }

    function setProps(next) {
      const before = streamId();
      props = next;
      renderPicker();
      if (streamId() !== before) load(streamId());
    }

    pick.addEventListener('change', () => {
      chosen = pick.value;
      load(streamId());
    });

    return {
      attach(c) {
        client = c;
        c.on('status', (s) => {
          if (s.state === 'open') {
            showNotice(s.scope === 'counts' ? 'この鍵は「数と状態だけ」なので、本文と名前は届きません（コメントの本文まで の鍵を作ると出ます）' : '');
          }
        });
        c.on('properties', (ev) => setProps(ev.data));
        c.on('streams.changed', (ev) => props && setProps(Object.assign({}, props, { streams: ev.data.streams })));
        c.on('focus.changed', (ev) => props && setProps(Object.assign({}, props, { focus: ev.data.videoId })));
        c.on('chat.message', (ev) => {
          if (!ev.stream || ev.stream.videoId !== streamId()) return;
          const row = rows.add(ev.data);
          if (row) append(row);
        });
        c.on('chat.deleted', (ev) => {
          if (!ev.stream || ev.stream.videoId !== streamId()) return;
          for (const id of rows.remove(ev.data.messageIds)) {
            const li = items.get(id);
            if (li) li.remove();
            items.delete(id);
          }
        });
        c.on('resume', (r) => {
          if (r.result === 'gap') showNotice('切れていた間のコメントの一部を受け取れませんでした（履歴の画面で読めます）');
        });
      },
    };
  }

  root.PyokominCommentsView = { mount, renderRow };
})(typeof globalThis !== 'undefined' ? globalThis : this);
