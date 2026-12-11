// 「絞り込み」画面: 種類・発言の種類・印・レーン・ライブとリプレイを選び、購読を送り直す。
// レーンの名前はプロパティの lanes から引く（イベントには ID だけ）。購読は線ごとなので、ほかの画面（コメント欄など）にも効く。
// 外に出す名前は PyokominFilterView の1つ
(function (root) {
  'use strict';

  const F = root.PyokominFilterLogic;
  const S = root.PyokominStreamsLogic;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /** チェックの並び。value の一覧を返す関数を返す */
  function checks(host, title, choices, selected) {
    const box = el('fieldset', 'filter-group');
    box.appendChild(el('legend', null, title));
    const inputs = [];
    for (const [value, label] of choices) {
      const l = el('label', 'filter-check');
      const i = el('input');
      i.type = 'checkbox';
      i.value = value;
      i.checked = selected.includes(value);
      l.append(i, document.createTextNode(label));
      box.appendChild(l);
      inputs.push(i);
    }
    host.appendChild(box);
    return () => inputs.filter((i) => i.checked).map((i) => i.value);
  }

  /** 画面を作る（画面の約束: 返り値の attach(client) でつなぐ部品を受け取る） */
  function mount(host) {
    const wrap = el('div', 'filter');
    const groups = el('div');
    wrap.appendChild(groups);
    let getTypes, getKinds, getMarks, getOrigins;
    /** 選びの欄を作り直す（既定に戻すときも） */
    function buildGroups(sel) {
      groups.textContent = '';
      getTypes = checks(groups, '受け取る種類', F.TYPES, sel.types);
      getKinds = checks(groups, '発言の種類', F.KINDS, sel.kinds);
      getMarks = checks(groups, '印（選んだら、どれかが付いた発言だけ）', F.MARKS, sel.marks);
      getOrigins = checks(groups, 'ライブとリプレイ', F.ORIGINS, sel.origins);
    }
    buildGroups(F.defaultSelection());
    const laneBox = el('fieldset', 'filter-group');
    laneBox.appendChild(el('legend', null, 'レーン（選んだら、どれかに合った発言だけ）'));
    const laneList = el('div');
    laneBox.appendChild(laneList);
    wrap.appendChild(laneBox);
    const lightLabel = el('label', 'filter-check');
    const light = el('input');
    light.type = 'checkbox';
    lightLabel.append(light, document.createTextNode('軽い形で受け取る（本文・名前・アイコンを外す）'));
    wrap.appendChild(lightLabel);

    const actions = el('div', 'field');
    const send = el('button', 'primary', '購読を送る');
    send.type = 'button';
    send.disabled = true;
    const reset = el('button', null, '既定に戻す');
    reset.type = 'button';
    actions.append(send, reset);
    const summary = el('p', 'note');
    const result = el('p', 'note');
    result.setAttribute('role', 'status');
    const counts = el('p', 'note');
    const reconnectNote = el('p', 'note', '「つなぐ」で押し直すと、購読は既定（発言と消えた発言・ライブの行）に戻ります。そのときは、ここでもう一度送ってください（切れて自動でつなぎ直したときは、部品が同じ購読を出し直します）');
    wrap.append(actions, summary, result, counts, reconnectNote);
    host.appendChild(wrap);

    const store = new S.StreamsStore();
    let client = null;
    let chosenLanes = new Set();
    let received = {};

    function renderLanes() {
      laneList.textContent = '';
      const choices = F.laneChoices(store.props);
      if (!choices.length) laneList.appendChild(el('span', 'note', 'レーンはまだ届いていません'));
      for (const c of choices) {
        const l = el('label', 'filter-check');
        const i = el('input');
        i.type = 'checkbox';
        i.checked = chosenLanes.has(c.id);
        i.addEventListener('change', () => (i.checked ? chosenLanes.add(c.id) : chosenLanes.delete(c.id)));
        l.append(i, document.createTextNode(c.label));
        laneList.appendChild(l);
      }
    }

    function selection() {
      return { types: getTypes(), kinds: getKinds(), marks: getMarks(), origins: getOrigins(), lanes: [...chosenLanes], light: light.checked };
    }

    function renderCounts() {
      const keys = Object.keys(received);
      counts.textContent = keys.length ? `送ってから届いた物: ${keys.map((k) => `${k} ${received[k]}`).join('・')}` : '';
    }

    send.addEventListener('click', async () => {
      const built = F.buildSubscribe(selection());
      if (built.error) {
        result.textContent = built.error;
        return;
      }
      summary.textContent = `送る購読: ${F.describe(built.subscribe)}`;
      result.textContent = '送っています…';
      send.disabled = true;
      try {
        await client.subscribe(built.subscribe);
        received = {};
        renderCounts();
        result.textContent = '購読を置き換えました（ほかの画面にも効きます。つなぎ直しても同じ購読を出し直します）';
      } catch (e) {
        result.textContent = `送れませんでした（${e.code || e.message}）`;
      }
      send.disabled = !client || client.state !== 'open';
    });

    // 欄を既定に戻すだけ（送るのは［購読を送る］を押したとき）
    reset.addEventListener('click', () => {
      buildGroups(F.defaultSelection());
      chosenLanes = new Set();
      light.checked = false;
      renderLanes();
      result.textContent = '';
    });

    renderLanes();

    return {
      attach(c) {
        client = c;
        send.disabled = c.state !== 'open';
        c.on('status', (s) => {
          send.disabled = s.state !== 'open';
        });
        c.on('event', (ev) => {
          if (store.apply(ev) && (ev.type === 'properties' || ev.type === 'lanes.changed' || ev.type === 'streams.changed')) {
            // 閉じた配信のレーンは選びから外す
            const known = new Set(F.laneChoices(store.props).map((x) => x.id));
            for (const id of [...chosenLanes]) if (!known.has(id)) chosenLanes.delete(id);
            renderLanes();
          }
          if (['chat.message', 'chat.deleted', 'chat.effect', 'share.arrived'].includes(ev.type)) {
            received[ev.type] = (received[ev.type] || 0) + 1;
            renderCounts();
          }
        });
      },
    };
  }

  root.PyokominFilterView = { mount };
})(typeof globalThis !== 'undefined' ? globalThis : this);
