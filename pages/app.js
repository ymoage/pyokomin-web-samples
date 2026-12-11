// 入口のページ: タブの切り替えと、画面へつなぐ部品を渡す所。画面は「つなぐ」で作った部品を共有する
(function () {
  'use strict';

  const app = (window.pyokominSample = window.pyokominSample || { client: null, listeners: [] });

  window.addEventListener('DOMContentLoaded', () => {
    // タブ
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    for (const t of tabs) {
      t.addEventListener('click', () => {
        for (const u of tabs) {
          const on = u === t;
          u.setAttribute('aria-selected', String(on));
          document.getElementById(`tab-${u.dataset.tab}`).classList.toggle('hidden', !on);
        }
      });
    }

    // メーター（「つなぐ」で部品を作るたびに渡す）
    const meter = window.PyokominMeterView.mount(document.getElementById('meter-host'));
    app.listeners.push((client) => meter.attach(client));

    // コメント欄
    const comments = window.PyokominCommentsView.mount(document.getElementById('comments-host'));
    app.listeners.push((client) => comments.attach(client));

    // 配信の様子
    const streams = window.PyokominStreamsView.mount(document.getElementById('streams-host'));
    app.listeners.push((client) => streams.attach(client));

    // 絞り込み
    const filter = window.PyokominFilterView.mount(document.getElementById('filter-host'));
    app.listeners.push((client) => filter.attach(client));

    // 出来事
    const events = window.PyokominEventsView.mount(document.getElementById('events-host'));
    app.listeners.push((client) => events.attach(client));

    // 履歴
    const history = window.PyokominHistoryView.mount(document.getElementById('history-host'));
    app.listeners.push((client) => history.attach(client));

    // やり取りの記録（既定は閉じる）
    const rawlog = window.PyokominRawLogView.mount(document.getElementById('rawlog-host'));
    app.listeners.push((client) => rawlog.attach(client));
  });
})();
