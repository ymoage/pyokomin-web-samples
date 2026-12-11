// 「やり取りの記録」画面: 送った頼みと届いた物を生のまま並べる（仕様の勉強用・既定は閉じる）。
// 鍵と名乗りの印は出さない（rawlog-logic.js で伏せる）。文字は textContent で出す。外に出す名前は PyokominRawLogView の1つ
(function (root) {
  'use strict';

  const R = root.PyokominRawLogLogic;
  const S = root.PyokominStreamsLogic;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /** 画面を作る（画面の約束: 返り値の attach(client) でつなぐ部品を受け取る） */
  function mount(host) {
    // 既定は閉じる（開いている間だけ描く）。見えない所に描く手間を省き、流れの多い配信で重くならないように
    const box = el('details', 'rawlog');
    box.appendChild(el('summary', null, 'やり取りの記録を開く（鍵と名乗りの印は伏せて出します）'));
    const tools = el('div', 'field');
    const dir = el('select');
    dir.setAttribute('aria-label', '向き');
    for (const [v, t] of [['all', '両方'], ['out', '送った物だけ'], ['in', '届いた物だけ']]) {
      const o = el('option', null, t);
      o.value = v;
      dir.appendChild(o);
    }
    const pause = el('button', null, '止める');
    pause.type = 'button';
    const clear = el('button', null, '消す');
    clear.type = 'button';
    const prettyLabel = el('label', 'filter-check');
    const prettyBox = el('input');
    prettyBox.type = 'checkbox';
    prettyLabel.append(prettyBox, document.createTextNode('字下げして見る'));
    const count = el('span', 'note');
    tools.append(dir, pause, clear, prettyLabel, count);
    const list = el('ol', 'rawlog-list');
    box.append(tools, list);
    host.appendChild(box);

    const log = new R.RawLog(300);
    let dirty = false;

    function render() {
      if (!box.open) {
        dirty = true;
        return;
      }
      dirty = false;
      list.textContent = '';
      const items = log.view(dir.value);
      count.textContent = `${items.length} 件（新しい順・${log.max} 件まで）`;
      for (const e of items) {
        const li = el('li', `rawlog-item rawlog-${e.dir}`);
        li.appendChild(el('div', 'rawlog-head', `${S.clock(e.at) || ''} ${R.summary(e)}`));
        li.appendChild(el('pre', 'rawlog-text', prettyBox.checked ? R.pretty(e.text) : e.text));
        list.appendChild(li);
      }
    }

    box.addEventListener('toggle', () => {
      if (box.open && dirty) render();
    });
    dir.addEventListener('change', render);
    prettyBox.addEventListener('change', render);
    pause.addEventListener('click', () => {
      log.paused = !log.paused;
      pause.textContent = log.paused ? '続ける' : '止める';
    });
    clear.addEventListener('click', () => {
      log.clear();
      render();
    });

    return {
      attach(c) {
        c.on('raw', (r) => {
          if (log.add(r)) render();
        });
      },
    };
  }

  root.PyokominRawLogView = { mount };
})(typeof globalThis !== 'undefined' ? globalThis : this);
