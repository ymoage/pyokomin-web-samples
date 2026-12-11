// 「履歴」画面: 過去の発言をページごとにさかのぼる（next を次の before に・source と countedFrom を出す）。
// 行の描き方はコメント欄と同じ（PyokominCommentsView.renderRow・文字は textContent）。外に出す名前は PyokominHistoryView の1つ
(function (root) {
  'use strict';

  const H = root.PyokominHistoryLogic;
  const S = root.PyokominStreamsLogic;
  const C = root.PyokominCommentsLogic;
  const V = root.PyokominCommentsView;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /** 画面を作る（画面の約束: 返り値の attach(client) でつなぐ部品を受け取る） */
  function mount(host) {
    const wrap = el('div', 'history');
    const head = el('div', 'field');
    const pick = el('select');
    pick.setAttribute('aria-label', '見る配信');
    const size = el('select');
    size.setAttribute('aria-label', '1ページの件数');
    for (const n of [50, 100, 200]) {
      const o = el('option', null, `${n} 件ずつ`);
      o.value = String(n);
      size.appendChild(o);
    }
    size.value = '100';
    head.append(el('label', null, '見る配信'), pick, size);
    const tools = el('div', 'field');
    const latest = el('button', 'primary', 'いちばん新しい所から読む');
    latest.type = 'button';
    const more = el('button', null, 'さらに前を読む');
    more.type = 'button';
    tools.append(latest, more);
    const info = el('p', 'note');
    info.setAttribute('role', 'status');
    const note = el('p', 'note', '合ったレーンと印は、頼んだときの今の条件で照らした物です（届いたときのイベントと違うことがあります）');
    const list = el('ul', 'comment-list history-list');
    wrap.append(head, tools, info, note, list);
    host.appendChild(wrap);

    const store = new S.StreamsStore();
    let client = null;
    const pager = new H.HistoryPager({
      history: (stream, opts) => (client ? client.history(stream, opts) : Promise.reject(Object.assign(new Error('notOpen'), { code: 'notOpen' }))),
    });

    const streamId = () => pick.value || (store.props && store.props.focus) || (store.props && store.props.streams[0] && store.props.streams[0].videoId) || null;

    function renderPicker() {
      const keep = pick.value;
      pick.textContent = '';
      const auto = el('option', null, 'Pyokomin で前に出ている配信');
      auto.value = '';
      pick.appendChild(auto);
      for (const s of (store.props && store.props.streams) || []) {
        const o = el('option', null, s.title || s.videoId);
        o.value = s.videoId;
        pick.appendChild(o);
      }
      pick.value = [...pick.options].some((o) => o.value === keep) ? keep : '';
    }

    function render() {
      const open = client && client.state === 'open';
      latest.disabled = !open || pager.loading || !streamId();
      more.disabled = !open || pager.loading || !pager.started || !pager.hasMore;
      if (pager.loading) info.textContent = '読んでいます…';
      else if (pager.error) info.textContent = H.errorText(pager.error);
      else if (!pager.started) info.textContent = '［いちばん新しい所から読む］で始めます';
      else {
        const src = H.sourceText(pager.source, pager.countedFrom, (t) => S.clock(t) || '不明');
        info.textContent = `${pager.messages.length} 件 ／ ${src}${pager.hasMore ? '' : ' ／ これより前はありません'}`;
      }
      list.textContent = '';
      for (const m of pager.messages) list.appendChild(V.renderRow(C.toRow(m)));
    }

    async function run(task) {
      const p = task();
      render();
      const added = await p;
      render();
      // さらに前を読んだら、前に足した分の上（古い方）を見せる
      if (added) list.scrollTop = 0;
    }

    latest.addEventListener('click', () => {
      pager.select(streamId());
      run(() => pager.loadMore(Number(size.value)));
    });
    more.addEventListener('click', () => run(() => pager.loadMore(Number(size.value))));
    pick.addEventListener('change', () => {
      pager.select(streamId());
      render();
    });

    render();

    return {
      attach(c) {
        client = c;
        c.on('status', render);
        c.on('event', (ev) => {
          if (!store.apply(ev)) return;
          if (ev.type === 'properties' || ev.type === 'streams.changed' || ev.type === 'focus.changed') {
            const before = pager.stream;
            renderPicker();
            // 見ている配信が替わったら、持っている分を捨てる（選び直すまで読まない）
            if (pager.started && streamId() !== before) pager.select(streamId());
            render();
          }
        });
      },
    };
  }

  root.PyokominHistoryView = { mount };
})(typeof globalThis !== 'undefined' ? globalThis : this);
