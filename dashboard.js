/* GrainLedger - dashboard.js : business overview from real transaction records */
(function () {
  'use strict';
  const GL = window.GL, U = GL.util, db = GL.db, esc = U.esc, ui = GL.ui;
  const dash = { key: 'month', from: '', to: '' };

  const short = (v) => {
    const a = Math.abs(v), sign = v < 0 ? '-' : '';
    if (a >= 1e7) return sign + (a / 1e7).toFixed(a >= 1e8 ? 0 : 1).replace(/\.0$/, '') + ' Cr';
    if (a >= 1e5) return sign + (a / 1e5).toFixed(a >= 1e6 ? 0 : 1).replace(/\.0$/, '') + ' L';
    if (a >= 1e3) return sign + (a / 1e3).toFixed(a >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'k';
    return sign + Math.round(a);
  };
  const niceMax = (m) => {
    if (m <= 0) return 1000;
    const p = Math.pow(10, Math.floor(Math.log10(m))), f = m / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 4 ? 4 : f <= 8 ? 8 : 10) * p;
  };
  const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);

  function currentRange() {
    if (dash.key === 'custom') {
      let from = dash.from || U.range('month').from, to = dash.to || U.today();
      if (from > to) { const x = from; from = to; to = x; }
      return { from, to };
    }
    return U.range(dash.key);
  }

  /** Purchase and sales value for each day (or month for long ranges). */
  function series(range) {
    let from = range.from, to = range.to;
    let span = daysBetween(from, to) + 1;
    let note = '';
    if (span < 7) { from = U.addDays(to, -6); span = 7; note = 'Last 7 days'; }
    const byMonth = span > 62;
    const buckets = new Map();
    if (byMonth) {
      let d = from.slice(0, 7) + '-01';
      while (d.slice(0, 7) <= to.slice(0, 7)) {
        buckets.set(d.slice(0, 7), { label: new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }), a: 0, b: 0 });
        const dt = new Date(d + 'T00:00:00'); dt.setMonth(dt.getMonth() + 1); d = U.ymd(dt);
      }
    } else {
      for (let i = 0; i < span; i++) { const d = U.addDays(from, i); buckets.set(d, { label: new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }), a: 0, b: 0 }); }
    }
    GL.tx.query({ from, to }).forEach((t) => {
      const k = byMonth ? t.date.slice(0, 7) : t.date, b = buckets.get(k);
      if (!b) return;
      if (t.type === 'INWARD') b.a += t.amount;
      else if (t.type === 'OUTWARD') b.b += t.amount;
      else { b.a += t.purchaseAmount; b.b += t.salesAmount; }
    });
    return { data: Array.from(buckets.values()), note: note || (byMonth ? 'By month' : 'By day'), from, to };
  }

  function chartSVG(data) {
    const W = 680, H = 250, L = 46, R = 8, T = 14, Bm = 30, iw = W - L - R, ih = H - T - Bm;
    const max = niceMax(Math.max.apply(null, data.map((d) => Math.max(d.a, d.b)).concat([0])));
    const y = (v) => T + ih - (v / max) * ih;
    const n = data.length, gw = iw / n, bw = Math.max(2, Math.min(16, gw * 0.36));
    let g = '';
    for (let i = 0; i <= 4; i++) {
      const v = (max / 4) * i, yy = y(v);
      g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '" class="ch-grid"/><text x="' + (L - 6) + '" y="' + (yy + 4) + '" text-anchor="end" class="ch-ax">' + short(v) + '</text>';
    }
    const step = Math.ceil(n / Math.max(2, Math.floor(iw / 54)));
    let bars = '', labs = '';
    data.forEach((d, i) => {
      const cx = L + gw * i + gw / 2;
      const tip = d.label + ' · Purchase ' + U.money(d.a) + ' · Sales ' + U.money(d.b);
      bars += '<g><title>' + esc(tip) + '</title><rect x="' + (cx - bw - 1) + '" y="' + y(d.a) + '" width="' + bw + '" height="' + Math.max(0, T + ih - y(d.a)) + '" rx="2" class="ch-a"/><rect x="' + (cx + 1) + '" y="' + y(d.b) + '" width="' + bw + '" height="' + Math.max(0, T + ih - y(d.b)) + '" rx="2" class="ch-b"/><rect x="' + (cx - gw / 2) + '" y="' + T + '" width="' + gw + '" height="' + ih + '" fill="transparent"/></g>';
      if (i % step === 0) labs += '<text x="' + cx + '" y="' + (H - 10) + '" text-anchor="middle" class="ch-ax">' + esc(d.label) + '</text>';
    });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart" role="img" aria-label="Purchase and sales value over time">' + g + bars + labs + '</svg>';
  }

  function delta(cur, prev, inverse) {
    if (!prev && !cur) return '<span class="delta flat">no change</span>';
    if (!prev) return '<span class="delta flat">no earlier period to compare</span>';
    const p = ((cur - prev) / Math.abs(prev)) * 100;
    if (Math.abs(p) < 0.5) return '<span class="delta flat">same as before</span>';
    const up = p > 0, good = inverse ? !up : up;
    return '<span class="delta ' + (good ? 'good' : 'bad') + '">' + (up ? '▲' : '▼') + ' ' + Math.abs(p).toFixed(0) + '% vs previous</span>';
  }

  GL.pages.dashboard = (el) => {
    const r = currentRange();
    const len = daysBetween(r.from, r.to) + 1;
    const prevTo = U.addDays(r.from, -1), prevFrom = U.addDays(prevTo, -(len - 1));
    const S = GL.reports.fullSummary(r.from, r.to);
    const P = GL.reports.fullSummary(prevFrom, prevTo);
    const bal = GL.acc.totals(), cash = GL.acc.totalCash();
    const stock = GL.inv.totals();
    const today = U.today();
    const td = db.get('transactions').filter((t) => t.date === today);
    const cnt = (type) => { const x = td.filter((t) => t.type === type); return { n: x.length, kg: x.reduce((a, t) => a + t.net, 0), amt: x.reduce((a, t) => a + GL.tx.amountOf(t), 0) }; };
    const ti = cnt('INWARD'), to = cnt('OUTWARD'), tdt = cnt('DIRECT');
    const empty = !db.get('transactions').length;
    const periodLabel = { today: 'Today', yesterday: 'Yesterday', week: 'This week', month: 'This month', custom: U.fmtDate(r.from) + ' – ' + U.fmtDate(r.to) }[dash.key];
    const co = db.get('company') || {};

    /* stock by grain and by godown */
    const rows = GL.inv.rows();
    const byGrain = {};
    rows.forEach((x) => { const k = x.grainId; (byGrain[k] = byGrain[k] || { kg: 0, bags: 0, value: 0 }); byGrain[k].kg += x.kg; byGrain[k].bags += x.bags; byGrain[k].value += x.value; });
    const grainList = Object.keys(byGrain).map((k) => Object.assign({ id: k, name: GL.name.grain(k) }, byGrain[k])).sort((a, b) => b.kg - a.kg);
    const gmax = grainList.length ? grainList[0].kg : 1;

    /* top parties in the period */
    const tp = { buy: {}, sell: {} };
    GL.tx.query({ from: r.from, to: r.to }).forEach((t) => {
      const add = (m, id, v) => { if (id) m[id] = (m[id] || 0) + v; };
      if (t.type === 'INWARD') add(tp.buy, t.partyId, t.amount); else if (t.type === 'OUTWARD') add(tp.sell, t.partyId, t.amount);
      else { add(tp.buy, t.sellerId, t.purchaseAmount); add(tp.sell, t.buyerId, t.salesAmount); }
    });
    const top = (m) => Object.keys(m).map((id) => [id, m[id]]).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const topList = (arr, empty) => arr.length ? '<ul class="toplist">' + arr.map((x) => '<li><a class="plink" href="#/ledger?party=' + esc(x[0]) + '">' + esc(GL.name.party(x[0])) + '</a><strong>' + U.money(x[1]) + '</strong></li>').join('') + '</ul>' : '<p class="muted small">' + empty + '</p>';

    const ser = series(r);
    const kpi = (cls, l, v, sub, href) => '<' + (href ? 'a href="' + href + '"' : 'div') + ' class="kpi ' + cls + '"><div class="kpi-l">' + l + '</div><div class="kpi-v">' + v + '</div><div class="kpi-s">' + sub + '</div></' + (href ? 'a' : 'div') + '>';

    el.innerHTML =
      '<div class="dash-head"><div><h1>' + esc(co.name || 'Dashboard') + '</h1><p class="muted">' + new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + '</p></div></div>' +
      '<div class="actions-3"><a class="act act-in" href="#/inward?new=1"><span class="act-ic">↓</span><span><strong>New Inward</strong><small>Buy grain into godown</small></span></a><a class="act act-out" href="#/outward?new=1"><span class="act-ic">↑</span><span><strong>New Outward</strong><small>Sell grain from godown</small></span></a><a class="act act-dt" href="#/direct?new=1"><span class="act-ic">⇄</span><span><strong>New Direct Trade</strong><small>Buy and sell on one truck</small></span></a></div>' +
      (empty ? '<div class="banner info"><span>No records yet. Tap <strong>New Inward</strong> to record your first purchase. All figures below come from your own entries.</span></div>' : '') +
      '<div class="range-bar dash-range"><div class="seg" id="seg">' + [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['month', 'This month'], ['custom', 'Custom']].map((x) => '<button type="button" class="' + (dash.key === x[0] ? 'on' : '') + '" data-k="' + x[0] + '">' + x[1] + '</button>').join('') + '</div>' +
      (dash.key === 'custom' ? '<div class="range-custom"><input type="date" id="dFrom" value="' + esc(r.from) + '" aria-label="From date"><span>to</span><input type="date" id="dTo" value="' + esc(r.to) + '" aria-label="To date"></div>' : '') +
      '<span class="muted small">' + periodLabel + ' · ' + S.txnCount + ' entries</span></div>' +
      '<div class="kpis">' +
      kpi('k-buy', 'Purchase value', U.money(S.purchase), delta(S.purchase, P.purchase, true)) +
      kpi('k-sell', 'Sales value', U.money(S.sales), delta(S.sales, P.sales, false)) +
      kpi('k-exp', 'Overheads', U.money(S.totalExpenses), delta(S.totalExpenses, P.totalExpenses, true), '#/expenses') +
      kpi(S.net < 0 ? 'k-loss' : 'k-profit', 'Net profit after overheads', U.money(S.net), '<span class="muted">Trading ' + U.money(S.tradingProfit) + ' less expenses</span>', '#/finance') + '</div>' +
      '<div class="kpis kpis-3">' + kpi('k-cash', 'Cash &amp; bank', U.money(cash), '<span class="muted">All accounts</span>', '#/cashbook') + kpi('k-recv', 'To receive', U.money(bal.recv), '<span class="muted">From buyers</span>', '#/payments') + kpi('k-pay', 'To pay', U.money(bal.pay), '<span class="muted">To suppliers</span>', '#/payments?tab=bal') + '</div>' +
      '<div class="dash-grid"><div class="card chart-card"><div class="card-head"><h2>Purchase and sales</h2><span class="muted small">' + esc(ser.note) + '</span></div><div class="legend"><span><i class="sw sw-a"></i>Purchase</span><span><i class="sw sw-b"></i>Sales</span></div>' +
      (S.purchase || S.sales || ser.data.some((d) => d.a || d.b) ? chartSVG(ser.data) : '<p class="empty">No purchases or sales in this period.</p>') + '</div>' +
      '<div class="card"><div class="card-head"><h2>Stock now</h2><a class="link" href="#/inventory">Details</a></div>' +
      '<div class="stock-nums"><div><span class="stat-l">Net weight</span><strong>' + U.n(stock.kg) + ' kg</strong></div><div><span class="stat-l">Bags</span><strong>' + U.n(stock.bags) + '</strong></div><div><span class="stat-l">Valuation</span><strong>' + U.money(stock.value) + '</strong></div></div>' +
      (grainList.length ? '<div class="bars">' + grainList.map((g) => '<div class="bar-row"><div class="bar-top"><span>' + esc(g.name) + '</span><span>' + U.n(g.kg) + ' kg · ' + U.n(g.bags) + ' bags</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.max(3, (g.kg / gmax) * 100).toFixed(1) + '%"></div></div></div>').join('') + '</div>' : '<p class="muted small">No stock in any godown yet.</p>') + '</div></div>' +
      '<h2 class="sect-h">Today · ' + U.fmtDate(today) + '</h2><div class="today-row">' +
      [['Inward', ti, 'inward', 'in'], ['Outward', to, 'outward', 'out'], ['Direct trades', tdt, 'direct', 'dt']].map((x) => '<a class="today t-' + x[3] + '" href="#/' + x[2] + '"><span class="today-n">' + x[1].n + '</span><span><strong>' + x[0] + '</strong><small>' + U.n(x[1].kg) + ' kg · ' + U.money(x[1].amt) + '</small></span></a>').join('') + '</div>' +
      '<div class="dash-grid two"><div class="card"><h2>Top suppliers</h2>' + topList(top(tp.buy), 'No purchases in this period.') + '</div><div class="card"><h2>Top buyers</h2>' + topList(top(tp.sell), 'No sales in this period.') + '</div></div>' +
      '<div class="card"><div class="card-head"><h2>Recent transactions</h2><a class="link" href="#/transactions">View all</a></div><div id="recent"></div></div>';
    GL.tx.renderList(el.querySelector('#recent'), { pageSize: 8, compact: true, simple: true, noActions: true });
    el.querySelector('#seg').onclick = (e) => {
      const b = e.target.closest('[data-k]'); if (!b) return;
      dash.key = b.dataset.k;
      if (dash.key === 'custom') { dash.from = dash.from || U.range('month').from; dash.to = dash.to || U.today(); }
      GL.pages.dashboard(el);
    };
    const f = el.querySelector('#dFrom'), t = el.querySelector('#dTo');
    if (f) { f.onchange = () => { dash.from = f.value; GL.pages.dashboard(el); }; t.onchange = () => { dash.to = t.value; GL.pages.dashboard(el); }; }
  };
})();
