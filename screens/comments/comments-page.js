// コメント欄だけのページ: 入口のページの「つなぐ」で保存した番号と鍵でつなぎ、発言と削除を購読する。
// 背景は ?bg=clear で透かす（鍵は URL に入れない）
(function () {
  'use strict';

  function read(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    if (new URLSearchParams(location.search).get('bg') === 'clear') document.body.classList.add('clear');
    const status = document.getElementById('solo-status');
    const port = Number(read('pyokominSample.port') || '8080');
    const token = read('pyokominSample.token');
    const view = window.PyokominCommentsView.mount(document.getElementById('comments-host'));
    if (!token) {
      status.textContent = '入口のページ（index.html）の「つなぐ」で、番号と鍵を保存してから開いてください';
      return;
    }
    const client = new PyokominClient({ url: `ws://127.0.0.1:${port}/api/v1/events`, token });
    view.attach(client);
    let subscribed = false;
    client.on('status', (s) => {
      status.textContent = s.state === 'open' ? '' : s.reason || 'つないでいます…';
      if (s.state === 'open' && !subscribed) {
        subscribed = true;
        // 発言と、消されたコメント（行を消す）を受け取る
        client.subscribe({ types: ['chat.message', 'chat.deleted'] }).catch(() => {});
      }
    });
    client.connect();
  });
})();
