// 「出来事」画面: ギフトなどの演出の行（chat.effect）と、ファイル共有が届いた知らせ（share.arrived・自分の物の印）。
// どちらも購読の types に入れたときだけ届くので、［この画面の分も受け取る］で、いまの購読に種類を足して送り直す。
// 文字は textContent で出す。外に出す名前は PyokominEventsView の1つ
(function (root) {
  'use strict';

  const E = root.PyokominEventsLogic;
  const S = root.PyokominStreamsLogic;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /** 画面を作る（画面の約束: 返り値の attach(client) でつなぐ部品を受け取る） */
  function mount(host) {
    const wrap = el('div', 'events');
    const tools = el('div', 'field');
    const enable = el('button', 'primary', 'この画面の分も受け取る');
    enable.type = 'button';
    enable.disabled = true;
    const state = el('span', 'note');
    state.setAttribute('role', 'status');
    tools.append(enable, state);
    const list = el('ul', 'event-list');
    wrap.append(tools, list);
    host.appendChild(wrap);

    const log = new E.EventLog(100);
    let client = null;

    function renderState() {
      if (!client || client.state !== 'open') {
        enable.disabled = true;
        state.textContent = 'つなぐと受け取れます';
        return;
      }
      const on = E.receives(client.subscription);
      enable.disabled = on;
      state.textContent = on ? 'いまの購読で受け取っています' : 'いまの購読では届きません（購読の types に入っていません）';
    }

    function render() {
      list.textContent = '';
      if (!log.items.length) list.appendChild(el('li', 'note', 'まだありません'));
      for (const it of log.items) {
        const li = el('li', `event-item event-${it.type}`);
        const head = el('div', 'comment-head');
        head.appendChild(el('span', 'note', S.clock(it.at) || ''));
        head.appendChild(el('span', null, it.text));
        if (it.own) head.appendChild(el('span', 'comment-mark', '自分'));
        li.appendChild(head);
        if (it.raw) {
          // 演出の行の中身は YouTube の内部データで、形は保証されない（見るだけ）
          const d = el('details');
          d.appendChild(el('summary', 'note', '中身（形は保証されません）'));
          d.appendChild(el('pre', 'event-raw', it.raw));
          li.appendChild(d);
        }
        list.appendChild(li);
      }
    }

    enable.addEventListener('click', async () => {
      enable.disabled = true;
      state.textContent = '送っています…';
      try {
        await client.subscribe(E.withEventTypes(client.subscription));
      } catch (e) {
        state.textContent = `送れませんでした（${e.code || e.message}）`;
        enable.disabled = false;
        return;
      }
      renderState();
    });

    render();
    renderState();

    return {
      attach(c) {
        client = c;
        c.on('status', renderState);
        c.on('event', (ev) => {
          if (log.add(ev)) render();
        });
        // ほかの画面（絞り込み）が購読を送り直したら、届くかの一言を合わせる
        c.on('raw', (r) => {
          if (r.dir !== 'in') return;
          try {
            if (JSON.parse(r.text).type === 'subscribed') renderState();
          } catch (e) {
            // 読めない1通は無視
          }
        });
      },
    };
  }

  root.PyokominEventsView = { mount };
})(typeof globalThis !== 'undefined' ? globalThis : this);
