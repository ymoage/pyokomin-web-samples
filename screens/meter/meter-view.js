// 「メーター」画面: 勢いを針で・合計の数・メンバーと一般の内訳・スパチャとメンバー加入。
// 使う口: プロパティ（properties・counters.changed・streams.changed・focus.changed）・chat.message（軽い形で足りる）・history。
// 計算は meter-logic.js。文字は textContent で出す（HTML に入れない）。外に出す名前は PyokominMeterView の1つ
(function (root) {
  'use strict';

  const L = root.PyokominMeterLogic;
  const SVG = 'http://www.w3.org/2000/svg';

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function svg(tag, attrs) {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    return e;
  }

  /** 針のメーター（SVG）を作る */
  function buildGauge() {
    const s = svg('svg', { viewBox: '-110 -110 220 180', class: 'gauge', role: 'img', 'aria-label': '勢いのメーター' });
    const arc = (r, a0, a1) => {
      const p = (a) => [Math.sin((a * Math.PI) / 180) * r, -Math.cos((a * Math.PI) / 180) * r];
      const [x0, y0] = p(a0);
      const [x1, y1] = p(a1);
      return `M ${x0} ${y0} A ${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1} ${y1}`;
    };
    s.appendChild(svg('path', { d: arc(90, -120, 120), class: 'gauge-track' }));
    s.appendChild(svg('path', { d: arc(90, 60, 120), class: 'gauge-hot' }));
    const ticks = svg('g', { class: 'gauge-ticks' });
    for (let i = 0; i <= 10; i++) {
      const a = -120 + i * 24;
      const r0 = i % 5 === 0 ? 72 : 78;
      const rad = (a * Math.PI) / 180;
      ticks.appendChild(svg('line', { x1: Math.sin(rad) * r0, y1: -Math.cos(rad) * r0, x2: Math.sin(rad) * 84, y2: -Math.cos(rad) * 84 }));
    }
    s.appendChild(ticks);
    const needle = svg('g', { class: 'gauge-needle' });
    needle.appendChild(svg('line', { x1: 0, y1: 12, x2: 0, y2: -80 }));
    needle.appendChild(svg('circle', { cx: 0, cy: 0, r: 7 }));
    s.appendChild(needle);
    const maxLabel = svg('text', { x: 80, y: 66, class: 'gauge-max', 'text-anchor': 'middle' });
    s.appendChild(maxLabel);
    const zero = svg('text', { x: -80, y: 66, class: 'gauge-max', 'text-anchor': 'middle' });
    zero.textContent = '0';
    s.appendChild(zero);
    return { svg: s, needle, maxLabel };
  }

  /**
   * 画面を作る。attach(client) でつなぐ部品を渡す（つなぎ直しても同じ部品なら一度だけ）
   * @param {HTMLElement} host 置く所
   */
  function mount(host) {
    const wrap = el('div', 'meter');
    const head = el('div', 'field');
    const pickLabel = el('label', null, '見る配信');
    const pick = el('select');
    pick.setAttribute('aria-label', '見る配信');
    head.append(pickLabel, pick);

    const gauge = buildGauge();
    const value = el('div', 'meter-value', '—');
    const unit = el('div', 'note', '1分あたりのコメント（5秒前までの1分）');
    const warm = el('div', 'note', '');

    const totals = el('div', 'meter-totals');
    const from = el('p', 'note', '');
    const barTitle = el('h3', null, 'メンバーと一般の内訳（コメント数）');
    const bar = el('div', 'meter-bar');
    const legend = el('div', 'meter-legend');
    const moneyTitle = el('h3', null, 'スパチャとメンバー');
    const money = el('dl', 'meter-money');

    const gaugeBox = el('div', 'meter-gauge');
    gaugeBox.append(gauge.svg, value, unit, warm);
    wrap.append(head, gaugeBox, totals, from, barTitle, bar, legend, moneyTitle, money);
    host.appendChild(wrap);

    let props = null; // いちばん新しいプロパティの全部
    let chosen = ''; // '' は焦点の配信に付いていく
    let client = null;
    // 勢いの係（選び直し・履歴の読み込みの世代・gap の読み直しは係が持つ）
    const model = new L.MeterModel({
      history: (stream, opts) => (client ? client.history(stream, opts) : Promise.reject(new Error('notOpen'))),
    });

    const streamId = () => chosen || (props && props.focus) || (props && props.streams[0] && props.streams[0].videoId) || null;
    const stateOf = (id) => (props && id && props.streamState[id]) || null;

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

    function stat(label, text) {
      const box = el('div', 'meter-stat');
      box.append(el('div', 'note', label), el('div', 'meter-stat-value', text));
      return box;
    }

    function renderCounters() {
      const c = (stateOf(streamId()) || {}).counters || null;
      totals.textContent = '';
      totals.append(
        stat('コメント', c ? c.comments.total.toLocaleString('ja-JP') : '—'),
        stat('書いた人', c ? c.commenters.total.toLocaleString('ja-JP') : '—'),
        stat('初コメの人', c ? c.firstCommenters.toLocaleString('ja-JP') : '—'),
      );
      from.textContent = L.countedFromText(c);
      bar.textContent = '';
      legend.textContent = '';
      for (const r of L.roleShares(c && c.comments)) {
        const seg = el('div', `meter-seg role-${r.key}`);
        seg.style.width = `${(r.share * 100).toFixed(2)}%`;
        bar.appendChild(seg);
        legend.appendChild(el('span', `meter-key role-${r.key}`, `${r.label} ${Math.round(r.share * 100)}%（${r.count}）`));
      }
      money.textContent = '';
      const row = (dt, dd) => money.append(el('dt', null, dt), el('dd', null, dd));
      if (c) {
        row('スパチャ', `${c.superchats.count} 件 ／ ${L.moneyText(c.superchats.byCurrency)}`);
        row('スーパーステッカー', `${c.stickers.count} 件 ／ ${L.moneyText(c.stickers.byCurrency)}`);
        row('メンバー加入', `${c.memberships.join} 件`);
        row('メンバー継続', `${c.memberships.milestone} 件`);
        row('ギフト', `${c.memberships.gift} 件（${c.memberships.giftsTotal} 人分）`);
      } else {
        row('スパチャ', '—');
      }
    }

    function tick() {
      const r = model.read();
      gauge.needle.style.transform = `rotate(${L.needleAngle(r.value, r.max)}deg)`;
      gauge.maxLabel.textContent = String(r.max);
      value.textContent = r.warming ? '…' : String(r.value);
      warm.textContent = r.warming ? '直近の分を読んでいます…' : model.failed ? '直近の分を読めなかったので、いまから数えます' : '';
    }

    /** 配信が替わった: 数え直し、つないだ直後と同じく履歴で直近の分を読んでから数える（ゼロから数え直さない） */
    function warmUp(id) {
      model.select(id).then(tick);
      tick();
    }

    function setProps(next) {
      const before = streamId();
      props = next;
      renderPicker();
      renderCounters();
      if (streamId() !== before) warmUp(streamId());
    }

    pick.addEventListener('change', () => {
      chosen = pick.value;
      renderCounters();
      warmUp(streamId());
    });

    setInterval(tick, 1000);
    tick();

    return {
      /** つなぐ部品を渡す */
      attach(c) {
        client = c;
        c.on('properties', (ev) => setProps(ev.data));
        c.on('streams.changed', (ev) => props && setProps(Object.assign({}, props, { streams: ev.data.streams })));
        c.on('focus.changed', (ev) => props && setProps(Object.assign({}, props, { focus: ev.data.videoId })));
        c.on('counters.changed', (ev) => {
          if (!props) return;
          const id = ev.stream.videoId;
          const st = Object.assign({}, props.streamState[id], { counters: ev.data });
          props = Object.assign({}, props, { streamState: Object.assign({}, props.streamState, { [id]: st }) });
          if (id === streamId()) renderCounters();
        });
        c.on('chat.message', (ev) => {
          if (ev.stream) model.onMessage(ev.stream.videoId, ev.data);
        });
        // 切れていた間の分を取り戻せなかった: 係は作り直さず、履歴で読み直して足す
        c.on('resume', (r) => {
          if (r.result === 'gap') model.refill().then(tick);
        });
      },
    };
  }

  root.PyokominMeterView = { mount };
})(typeof globalThis !== 'undefined' ? globalThis : this);
