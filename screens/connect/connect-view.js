// 「つなぐ」画面: 鍵での名乗り・切れた理由を言葉で出す・間を空けたつなぎ直し・続きから・dropped の知らせ。
// 鍵はこのブラウザの保存領域（localStorage）にだけ置き、画面には伏せて出す。文字は textContent で出す（HTML に入れない）
(function () {
  'use strict';

  const STORE_PORT = 'pyokominSample.port';
  const STORE_TOKEN = 'pyokominSample.token';
  const SCOPE_TEXT = { counts: '数と状態だけ', text: 'コメントの本文まで' };
  const STATE_TEXT = {
    idle: 'つないでいません',
    connecting: 'つないでいます…',
    open: 'つながりました',
    waiting: '切れました。つなぎ直します',
    stopped: '止めました',
    closed: '切りました',
  };

  function read(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null; // 保存領域が使えないページでも動く
    }
  }

  function write(key, value) {
    try {
      if (value == null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch (e) {
      // 保存できなくても、その場ではつなげる
    }
  }

  /** ほかの画面がつなぐ部品を使えるよう、いまの部品を1つ持つ */
  const app = (window.pyokominSample = window.pyokominSample || { client: null, listeners: [] });

  window.addEventListener('DOMContentLoaded', () => {
    const $ = (id) => document.getElementById(id);
    const port = $('port');
    const token = $('token');
    const status = $('status');
    const detail = $('detail');
    const notice = $('notice');
    let count = 0;

    port.value = read(STORE_PORT) || '8080';
    token.value = read(STORE_TOKEN) || '';

    function showNotice(text) {
      notice.textContent = text;
      notice.classList.toggle('hidden', !text);
    }

    function setButtons(connected) {
      $('connect').disabled = connected;
      $('disconnect').disabled = !connected;
    }

    $('forget').addEventListener('click', () => {
      token.value = '';
      write(STORE_TOKEN, null);
    });

    $('connect').addEventListener('click', () => {
      const n = Number(port.value);
      if (!Number.isInteger(n) || n < 1 || n > 65535) {
        detail.textContent = '番号は 1〜65535 で入れてください';
        return;
      }
      write(STORE_PORT, String(n));
      write(STORE_TOKEN, token.value.trim());
      if (app.client) app.client.close();
      count = 0;
      $('count').textContent = '0';
      showNotice('');
      // 宛先は 127.0.0.1 だけ（同じ PC の中の Pyokomin）
      const client = new PyokominClient({ url: `ws://127.0.0.1:${n}/api/v1/events`, token: token.value });
      app.client = client;
      let subscribed = false;
      client.on('status', (s) => {
        status.textContent = STATE_TEXT[s.state] || s.state;
        status.className = `status ${s.state}`;
        let text = s.reason || '';
        if (s.state === 'waiting') text += `（${Math.round(s.retryInMs / 1000)} 秒あとに）`;
        detail.textContent = text;
        $('scope').textContent = s.state === 'open' ? SCOPE_TEXT[s.scope] || s.scope : $('scope').textContent;
        setButtons(s.state === 'open' || s.state === 'connecting' || s.state === 'waiting');
        if (s.state === 'open' && !subscribed) {
          // 発言と削除を受け取る（最初の1回だけ。つなぎ直したら部品が続きから頼み直す）
          subscribed = true;
          client.subscribe({}).catch(() => {});
        }
      });
      client.on('event', () => {
        count++;
        $('count').textContent = String(count);
      });
      client.on('dropped', (d) => showNotice(`受け取りが遅れたので、Pyokomin が ${d.count} 通を捨てました`));
      client.on('resume', (r) =>
        showNotice(r.result === 'ok' ? '切れていた間の分を受け取りました' : '切れていた間の分の一部を受け取れませんでした（履歴で埋められます）'),
      );
      for (const fn of app.listeners) fn(client);
      client.connect();
    });

    $('disconnect').addEventListener('click', () => {
      if (app.client) app.client.close();
      setButtons(false);
    });
  });
})();
