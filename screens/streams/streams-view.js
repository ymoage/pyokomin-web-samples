// 「配信の様子」画面: 開いている配信と焦点・題名とチャンネル・配信の種類と始まった時刻・同時視聴者数と高評価・
// 固定メッセージ・アンケート・始まった／終わった。文字は textContent で出す。外に出す名前は PyokominStreamsView の1つ。
// 使う口: properties（つないだ直後）・properties.get（［読み直す］と、続きからが gap のとき）・<名前>.changed・stream.started／stream.ended
(function (root) {
  'use strict';

  const S = root.PyokominStreamsLogic;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function row(dl, dt, dd) {
    dl.append(el('dt', null, dt), el('dd', null, dd));
  }

  /** 配信1つのカード（文字はどれも textContent） */
  function renderCard(v) {
    const { stream, focus, state } = v;
    const card = el('article', `stream-card${focus ? ' focus' : ''}`);
    const head = el('div', 'stream-head');
    head.appendChild(el('h3', null, stream.title || '（題名を読んでいます）'));
    if (focus) head.appendChild(el('span', 'comment-mark', 'Pyokomin で前に出ている'));
    card.appendChild(head);
    card.appendChild(el('p', 'note', stream.channel && stream.channel.name ? stream.channel.name : '（チャンネル名を読んでいます）'));

    const info = state.info || null;
    const dl = el('dl', 'meter-money');
    row(dl, '様子', S.kindText(info));
    if (info && info.startedAt) row(dl, '始まった時刻', S.clock(info.startedAt) || '—');
    if (info && info.own) row(dl, '自分の配信', 'はい');
    if (info && info.restriction === 'restricted') row(dl, '書き込み', '制限があります');
    const yt = state.youtube || {};
    row(dl, '同時視聴者数', S.readValueText(yt.viewers));
    row(dl, '高評価', S.readValueText(yt.likes));
    card.appendChild(dl);

    const pinned = state.pinned;
    if (pinned) {
      const box = el('div', 'stream-pinned');
      box.appendChild(el('div', 'note', '固定メッセージ'));
      box.appendChild(el('div', null, pinned.text == null ? '（文は届いていません）' : pinned.text));
      card.appendChild(box);
    }

    const poll = state.poll;
    if (poll) {
      const box = el('div', 'stream-poll');
      box.appendChild(el('div', 'note', poll.ended ? 'アンケート（終わった）' : 'アンケート'));
      box.appendChild(el('div', 'stream-poll-q', poll.question == null ? '（問いは届いていません）' : poll.question));
      const ul = el('ul', 'stream-poll-choices');
      for (const c of poll.choices || []) {
        const li = el('li', null, S.pollChoiceText(c));
        if (typeof c.percent === 'number') {
          const bar = el('div', 'stream-poll-bar');
          bar.style.width = `${Math.max(0, Math.min(100, c.percent))}%`;
          li.appendChild(bar);
        }
        ul.appendChild(li);
      }
      box.appendChild(ul);
      if (typeof poll.votes === 'number') box.appendChild(el('div', 'note', `${poll.votes.toLocaleString('ja-JP')} 票`));
      card.appendChild(box);
    }
    return card;
  }

  /** 画面を作る（画面の約束: 返り値の attach(client) でつなぐ部品を受け取る） */
  function mount(host) {
    const wrap = el('div', 'streams');
    const tools = el('div', 'field');
    const reload = el('button', null, '読み直す');
    reload.type = 'button';
    reload.disabled = true;
    const status = el('span', 'note');
    tools.append(reload, status);
    const cards = el('div', 'stream-cards');
    const momentsTitle = el('h3', null, '始まった・終わった');
    const moments = el('ul', 'stream-moments');
    wrap.append(tools, cards, momentsTitle, moments);
    host.appendChild(wrap);

    const store = new S.StreamsStore();
    let client = null;

    function render() {
      cards.textContent = '';
      const list = store.view();
      if (!list.length) cards.appendChild(el('p', 'note', store.props ? 'Pyokomin で開いている配信はありません' : 'つなぐと、ここに出ます'));
      for (const v of list) cards.appendChild(renderCard(v));
      moments.textContent = '';
      const titleOf = (id) => {
        const s = store.props && store.props.streams.find((x) => x.videoId === id);
        return s && s.title;
      };
      if (!store.moments.length) moments.appendChild(el('li', 'note', 'まだありません'));
      for (const m of store.moments) moments.appendChild(el('li', null, S.momentText(m, titleOf)));
    }

    /** properties.get で全部を読み直す（回数の上限は部品が守る） */
    async function refresh() {
      if (!client) return;
      status.textContent = '読んでいます…';
      try {
        store.setAll(await client.properties());
        status.textContent = '';
        render();
      } catch (e) {
        status.textContent = '読み直せませんでした';
      }
    }

    reload.addEventListener('click', refresh);
    render();

    return {
      attach(c) {
        client = c;
        c.on('status', (s) => {
          reload.disabled = s.state !== 'open';
        });
        c.on('event', (ev) => {
          if (store.apply(ev)) render();
        });
        // 切れていた間の変化を取り戻せなかった: 全部を読み直す（<名前>.changed は新しい値を丸ごと持つので、読み直せば今に合う）
        c.on('resume', (r) => {
          if (r.result === 'gap') refresh();
        });
      },
    };
  }

  root.PyokominStreamsView = { mount };
})(typeof globalThis !== 'undefined' ? globalThis : this);
