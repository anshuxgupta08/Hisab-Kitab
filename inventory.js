/* GrainLedger - inventory.js : stock ledger, weighted average cost, inventory & godown pages */
(function () {
  'use strict';
  const GL = window.GL, U = GL.util, db = GL.db, esc = U.esc, ui = GL.ui;
  const INV = (GL.inv = {});

  INV.TYPE_LABEL = { INWARD: 'Inward', OUTWARD: 'Outward', TRANSFER_IN: 'Transfer in', TRANSFER_OUT: 'Transfer out', ADJUST: 'Adjustment', SRETURN: 'Sales return', PRETURN: 'Purchase return' };
  const inbound = (e) => e.kg > 0 || (e.kg === 0 && e.bags > 0);
  const rank = (e) => {
    if (e.type === 'INWARD' || e.type === 'SRETURN' || (e.type === 'ADJUST' && inbound(e))) return 0;
    if (e.type === 'TRANSFER_OUT' || e.type === 'TRANSFER_IN') return 1;
    return 2;
  };
  const qkey = (q) => U.norm(q || 'Standard');
  const bkey = (e) => e.godownId + '|' + e.grainId + '|' + qkey(e.quality);
  INV.bucketKey = bkey;

  /**
   * Replays the whole ledger in date order.
   * Stock is tracked per godown + grain + quality, valued at weighted average cost.
   * Same-day order: receipts first, then transfers, then issues, so a purchase and sale on one day never conflict.
   */
  INV.replay = (entries) => {
    const list = entries.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : rank(a) - rank(b) || a.seq - b.seq));
    const B = {}, cogs = {}, pairCost = {}, moves = [];
    let violation = null;
    for (const e of list) {
      const k = bkey(e);
      const b = B[k] || (B[k] = { godownId: e.godownId, grainId: e.grainId, quality: (e.quality || 'Standard').trim(), kg: 0, bags: 0, value: 0 });
      const avg = b.kg > 0.0001 ? b.value / b.kg : 0; // value per kg
      let val;
      if (inbound(e)) {
        if (e.type === 'TRANSFER_IN') val = pairCost[e.pair] || 0;
        else if (e.type === 'ADJUST') val = e.kg * (avg || U.num(e.rate));
        else val = U.num(e.value); // INWARD landed cost, or cost restored by a sales return
      } else {
        const out = -e.kg;
        const rest = b.kg - out;
        val = rest <= 0.005 ? -b.value : -(out * avg);
        if (e.type === 'TRANSFER_OUT') pairCost[e.pair] = -val;
        if (e.type === 'OUTWARD' || e.type === 'PRETURN') cogs[e.ref] = -val;
      }
      b.kg = U.r2(b.kg + e.kg);
      b.bags = Math.round((b.bags + e.bags) * 1000) / 1000;
      b.value += val;
      if (!violation && (b.kg < -0.005 || b.bags < -0.0005)) violation = { entry: e, bucket: { kg: b.kg, bags: b.bags } };
      moves.push(Object.assign({}, e, { moveValue: val, balKg: b.kg, balBags: b.bags, balValue: b.value }));
    }
    return { buckets: B, cogs, moves, violation };
  };

  let memo = { rev: -1, res: null };
  INV.state = () => {
    const r = db.rev('ledger');
    if (memo.rev !== r || !memo.res) memo = { rev: r, res: INV.replay(db.get('ledger')) };
    return memo.res;
  };

  INV.validate = (entries) => {
    const res = INV.replay(entries);
    if (!res.violation) return { ok: true, res };
    const v = res.violation.entry;
    return {
      ok: false, res,
      error: 'Not enough stock: ' + GL.name.grain(v.grainId) + ' (' + (v.quality || 'Standard') + ') in ' + GL.name.godown(v.godownId) +
        ' would drop to ' + U.n(res.violation.bucket.kg) + ' kg / ' + U.n(res.violation.bucket.bags) + ' bags on ' + U.fmtDate(v.date) + '.'
    };
  };

  INV.rows = (f) => {
    f = f || {};
    return Object.values(INV.state().buckets)
      .filter((b) => (Math.abs(b.kg) > 0.005 || Math.abs(b.bags) > 0.0005) && (!f.godownId || b.godownId === f.godownId) && (!f.grainId || b.grainId === f.grainId))
      .map((b) => Object.assign({}, b, { avg: b.kg > 0 ? b.value / b.kg : 0 }))
      .sort((a, b) => GL.name.godown(a.godownId).localeCompare(GL.name.godown(b.godownId)) || GL.name.grain(a.grainId).localeCompare(GL.name.grain(b.grainId)) || a.quality.localeCompare(b.quality));
  };
  INV.totals = (f) => INV.rows(f).reduce((a, r) => ({ kg: a.kg + r.kg, bags: a.bags + r.bags, value: a.value + r.value }), { kg: 0, bags: 0, value: 0 });

  /** Stock of one bucket, optionally ignoring one reference (used when editing a transaction). */
  INV.stockOf = (godownId, grainId, quality, excludeRef) => {
    const res = INV.replay(db.get('ledger').filter((e) => e.ref !== excludeRef));
    const b = res.buckets[godownId + '|' + grainId + '|' + qkey(quality)];
    if (!b) return { kg: 0, bags: 0, value: 0, avg: 0 };
    return { kg: b.kg, bags: b.bags, value: b.value, avg: b.kg > 0 ? b.value / b.kg : 0 };
  };
  INV.qualitiesInStock = (godownId, grainId, excludeRef) => {
    const res = INV.replay(db.get('ledger').filter((e) => e.ref !== excludeRef));
    return Object.values(res.buckets).filter((b) => b.godownId === godownId && b.grainId === grainId && b.kg > 0.005).map((b) => b.quality);
  };

  INV.entriesForTxn = (t) => {
    if (t.type === 'DIRECT') return [];
    const exp = U.num(t.freight) + U.num(t.loading) + U.num(t.unloading) + U.num(t.mandi) + U.num(t.commission) + U.num(t.other);
    const base = { id: U.uid('L'), seq: db.nextSeq(), date: t.date, godownId: t.godownId, grainId: t.grainId, quality: t.quality || 'Standard', ref: t.id };
    if (t.type === 'INWARD') return [Object.assign(base, { type: 'INWARD', bags: U.num(t.bags), kg: U.num(t.net), value: U.r2(U.num(t.amount) + exp) })];
    return [Object.assign(base, { type: 'OUTWARD', bags: -U.num(t.bags), kg: -U.num(t.net) })];
  };

  /* ---- transfers & adjustments ---- */
  function nextRef(prefix) {
    const c = db.get('counters');
    const year = U.today().slice(0, 4);
    const k = prefix + '-' + year;
    c[k] = (c[k] || 0) + 1;
    return prefix + '-' + year + '-' + String(c[k]).padStart(4, '0');
  }
  INV.transfer = (o) => {
    const ledger = db.get('ledger').slice();
    const ref = nextRef('TR');
    const base = { date: o.date, grainId: o.grainId, quality: o.quality, ref, pair: ref, note: o.note || '' };
    ledger.push(Object.assign({ id: U.uid('L'), seq: db.nextSeq(), godownId: o.from, type: 'TRANSFER_OUT', bags: -o.bags, kg: -o.kg }, base));
    ledger.push(Object.assign({ id: U.uid('L'), seq: db.nextSeq(), godownId: o.to, type: 'TRANSFER_IN', bags: o.bags, kg: o.kg }, base));
    const v = INV.validate(ledger);
    if (!v.ok) { db.set('ledger', db.get('ledger')); return v; }
    db.set('ledger', ledger);
    if (!db.commit(['ledger', 'counters', 'meta'])) return { ok: false, error: 'Could not save: browser storage is full or blocked.' };
    return { ok: true, ref };
  };
  INV.adjust = (o) => {
    const ledger = db.get('ledger').slice();
    const ref = nextRef('ADJ');
    const sign = o.dir === 'dec' ? -1 : 1;
    ledger.push({ id: U.uid('L'), seq: db.nextSeq(), date: o.date, godownId: o.godownId, grainId: o.grainId, quality: o.quality, type: 'ADJUST', bags: sign * o.bags, kg: sign * o.kg, ref, note: o.note, rate: o.rate || 0 });
    const v = INV.validate(ledger);
    if (!v.ok) return v;
    db.set('ledger', ledger);
    if (!db.commit(['ledger', 'counters', 'meta'])) return { ok: false, error: 'Could not save: browser storage is full or blocked.' };
    return { ok: true, ref };
  };
  INV.removeRef = (ref) => {
    const ledger = db.get('ledger').filter((e) => e.ref !== ref);
    const v = INV.validate(ledger);
    if (!v.ok) return v;
    db.set('ledger', ledger);
    if (!db.commit(['ledger'])) return { ok: false, error: 'Could not save: browser storage is full or blocked.' };
    return { ok: true };
  };

  /* ================= Inventory page ================= */
  GL.pages.inventory = (el, params) => {
    const grains = db.get('grains'), godowns = db.get('godowns');
    const st = { godown: params.godown || '', grain: '', q: '', mGodown: params.godown || '', mGrain: '', mType: '', limit: 100 };
    el.innerHTML =
      '<div class="page-head"><div><h1>Inventory</h1><p class="muted">Stock is calculated from the inventory ledger. Valuation uses weighted average cost.</p></div>' +
      '<div class="head-actions"><button class="btn btn-ghost" id="btnAdj">Adjust stock</button><button class="btn btn-primary" id="btnTr">Transfer stock</button></div></div>' +
      '<div class="stats" id="invStats"></div>' +
      '<div class="card"><div class="filters">' +
      ui.fld('fGodown', 'Godown', '<select id="fGodown">' + ui.opts(godowns.map((g) => [g.id, g.name]), st.godown, 'All godowns') + '</select>') +
      ui.fld('fGrain', 'Grain', '<select id="fGrain">' + ui.opts(grains.map((g) => [g.id, g.name]), '', 'All grains') + '</select>') +
      ui.fld('fQ', 'Quality', '<input id="fQ" type="search" placeholder="Search quality">') +
      '</div><div class="table-wrap"><table class="t cards-m" id="stockT"></table></div></div>' +
      '<div class="card"><h2>Stock movement history</h2><div class="filters">' +
      ui.fld('mGodown', 'Godown', '<select id="mGodown">' + ui.opts(godowns.map((g) => [g.id, g.name]), st.mGodown, 'All godowns') + '</select>') +
      ui.fld('mGrain', 'Grain', '<select id="mGrain">' + ui.opts(grains.map((g) => [g.id, g.name]), '', 'All grains') + '</select>') +
      ui.fld('mType', 'Movement', '<select id="mType">' + ui.opts(Object.entries(INV.TYPE_LABEL), '', 'All movements') + '</select>') +
      '</div><div class="table-wrap"><table class="t cards-m" id="moveT"></table></div><div id="moreWrap" class="center"></div></div>';

    function drawStock() {
      const rows = INV.rows({ godownId: st.godown, grainId: st.grain }).filter((r) => !st.q || U.norm(r.quality).includes(U.norm(st.q)));
      const tot = rows.reduce((a, r) => ({ kg: a.kg + r.kg, bags: a.bags + r.bags, value: a.value + r.value }), { kg: 0, bags: 0, value: 0 });
      el.querySelector('#invStats').innerHTML =
        stat('Stock (net weight)', U.n(tot.kg) + ' kg', U.n(tot.bags) + ' bags') + stat('Bags in stock', U.n(tot.bags), 'bags') + stat('Stock valuation', U.money(tot.value), 'weighted average cost') + stat('Stock lines', rows.length, 'godown / grain / quality');
      el.querySelector('#stockT').innerHTML =
        '<thead><tr><th>Godown</th><th>Grain</th><th>Quality</th><th class="num">Bags</th><th class="num">Net weight (kg)</th><th class="num">Avg rate / kg</th><th class="num">Valuation</th></tr></thead><tbody>' +
        (rows.length ? rows.map((r) => '<tr><td data-label="Godown">' + esc(GL.name.godown(r.godownId)) + '</td><td data-label="Grain"><strong>' + esc(GL.name.grain(r.grainId)) + '</strong></td><td data-label="Quality">' + esc(r.quality) + '</td><td class="num" data-label="Bags">' + U.n(r.bags) + '</td><td class="num" data-label="Net weight">' + U.n(r.kg) + '</td><td class="num" data-label="Avg rate">' + U.moneyPlain(r.avg) + '</td><td class="num" data-label="Valuation">' + U.money(r.value) + '</td></tr>').join('') +
          '</tbody><tfoot><tr><td colspan="3">Total</td><td class="num">' + U.n(tot.bags) + '</td><td class="num">' + U.n(tot.kg) + '</td><td></td><td class="num">' + U.money(tot.value) + '</td></tr></tfoot>' : '<tr><td colspan="7" class="empty">No stock yet. Record an Inward purchase to add stock to a godown.</td></tr></tbody>');
    }
    function stat(l, v, s) { return '<div class="stat"><div class="stat-l">' + l + '</div><div class="stat-v">' + v + '</div><div class="stat-s">' + s + '</div></div>'; }
    function drawMoves() {
      let m = INV.state().moves.filter((e) => (!st.mGodown || e.godownId === st.mGodown) && (!st.mGrain || e.grainId === st.mGrain) && (!st.mType || e.type === st.mType));
      m = m.slice().reverse();
      const shown = m.slice(0, st.limit);
      el.querySelector('#moveT').innerHTML =
        '<thead><tr><th>Date</th><th>Reference</th><th>Movement</th><th>Godown</th><th>Grain</th><th>Quality</th><th class="num">Bags</th><th class="num">Net kg</th><th class="num">Balance kg</th><th>Note</th><th></th></tr></thead><tbody>' +
        (shown.length ? shown.map((e) => '<tr><td data-label="Date">' + U.fmtDate(e.date) + '</td><td data-label="Reference">' + esc(e.ref) + '</td><td data-label="Movement"><span class="badge mv-' + e.type.toLowerCase() + '">' + INV.TYPE_LABEL[e.type] + '</span></td><td data-label="Godown">' + esc(GL.name.godown(e.godownId)) + '</td><td data-label="Grain">' + esc(GL.name.grain(e.grainId)) + '</td><td data-label="Quality">' + esc(e.quality) + '</td><td class="num ' + (e.kg < 0 ? 'neg' : 'pos') + '" data-label="Bags">' + (e.bags > 0 ? '+' : '') + U.n(e.bags) + '</td><td class="num ' + (e.kg < 0 ? 'neg' : 'pos') + '" data-label="Net kg">' + (e.kg > 0 ? '+' : '') + U.n(e.kg) + '</td><td class="num" data-label="Balance">' + U.n(e.balKg) + '</td><td data-label="Note">' + esc(e.note || '') + '</td><td>' +
          (e.type === 'TRANSFER_OUT' || e.type === 'ADJUST' ? '<button class="btn btn-sm btn-ghost" data-delref="' + esc(e.ref) + '">Delete</button>' : '') + '</td></tr>').join('') : '<tr><td colspan="11" class="empty">No stock movements match.</td></tr>') + '</tbody>';
      el.querySelector('#moreWrap').innerHTML = m.length > st.limit ? '<button class="btn btn-ghost" id="btnMore">Show more (' + (m.length - st.limit) + ' older)</button>' : '';
      const mb = el.querySelector('#btnMore');
      if (mb) mb.onclick = () => { st.limit += 100; drawMoves(); };
    }
    function draw() { drawStock(); drawMoves(); }
    draw();
    const bind = (id, k, fn) => { const x = el.querySelector('#' + id); x.addEventListener(x.tagName === 'INPUT' ? 'input' : 'change', () => { st[k] = x.value; fn(); }); };
    bind('fGodown', 'godown', drawStock); bind('fGrain', 'grain', drawStock); bind('fQ', 'q', drawStock);
    bind('mGodown', 'mGodown', () => { st.limit = 100; drawMoves(); }); bind('mGrain', 'mGrain', () => { st.limit = 100; drawMoves(); }); bind('mType', 'mType', () => { st.limit = 100; drawMoves(); });
    el.querySelector('#btnTr').onclick = () => transferDialog(draw);
    el.querySelector('#btnAdj').onclick = () => adjustDialog(draw);
    el.querySelector('#moveT').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-delref]');
      if (!b) return;
      const ok = await ui.confirm({ title: 'Delete stock movement', message: 'Delete ' + b.dataset.delref + '? The stock it moved will be reversed.', okText: 'Delete', danger: true });
      if (!ok) return;
      const r = INV.removeRef(b.dataset.delref);
      if (!r.ok) { ui.alert('Cannot delete', esc(r.error)); return; }
      ui.toast('Movement deleted'); draw();
    });
  };

  function transferDialog(done) {
    const godowns = db.get('godowns');
    if (godowns.length < 2) { ui.alert('Add another godown first', 'A transfer needs at least two godowns. Add one from the Godowns page.'); return; }
    const body = '<form id="trF" class="form-grid" novalidate>' +
      ui.fld('trDate', 'Date', '<input id="trDate" type="date" value="' + U.today() + '">', { req: 1 }) +
      ui.fld('trFrom', 'From godown', '<select id="trFrom">' + ui.opts(godowns.map((g) => [g.id, g.name])) + '</select>', { req: 1 }) +
      ui.fld('trTo', 'To godown', '<select id="trTo">' + ui.opts(godowns.map((g) => [g.id, g.name]), godowns[1].id) + '</select>', { req: 1 }) +
      ui.fld('trItem', 'Stock item', '<select id="trItem"></select>', { req: 1, cls: 'span2' }) +
      ui.fld('trBags', 'Bags to move', '<input id="trBags" type="number" min="0" step="any" inputmode="decimal">', { req: 1 }) +
      ui.fld('trKg', 'Net weight to move (kg)', '<input id="trKg" type="number" min="0" step="any" inputmode="decimal">', { req: 1 }) +
      ui.fld('trNote', 'Note', '<input id="trNote" type="text" placeholder="Optional">', { cls: 'span2' }) +
      '<p class="muted small span2">A transfer moves stock between godowns at its current average cost. It is not counted as a purchase or a sale.</p><div class="form-error span2" id="trErr"></div></form>';
    const h = ui.modal({
      title: 'Transfer stock', body, buttons: [{ label: 'Cancel', cls: 'btn-ghost' }, {
        label: 'Transfer', cls: 'btn-primary', onClick: () => {
          const g = (id) => h.body.querySelector('#' + id).value;
          const err = (m) => { h.body.querySelector('#trErr').textContent = m; return false; };
          const from = g('trFrom'), to = g('trTo');
          if (from === to) return err('Choose two different godowns.');
          const item = JSON.parse(g('trItem') || 'null');
          if (!item) return err('Choose the stock item to move.');
          const kg = U.num(g('trKg')), bags = U.num(g('trBags'));
          if (kg <= 0) return err('Enter the net weight to move.');
          if (!g('trDate')) return err('Choose a date.');
          const r = INV.transfer({ date: g('trDate'), from, to, grainId: item.grainId, quality: item.quality, bags, kg, note: g('trNote').trim() });
          if (!r.ok) return err(r.error);
          ui.toast('Transferred (' + r.ref + ')'); done();
        }
      }]
    });
    const fillItems = () => {
      const from = h.body.querySelector('#trFrom').value;
      const rows = INV.rows({ godownId: from });
      h.body.querySelector('#trItem').innerHTML = rows.length ? rows.map((r) => '<option value=\'' + esc(JSON.stringify({ grainId: r.grainId, quality: r.quality })) + '\'>' + esc(GL.name.grain(r.grainId) + ' — ' + r.quality + '  (' + U.n(r.bags) + ' bags, ' + U.n(r.kg) + ' kg)') + '</option>').join('') : '<option value="">No stock in this godown</option>';
    };
    h.body.querySelector('#trFrom').onchange = fillItems; fillItems();
  }

  function adjustDialog(done) {
    const godowns = db.get('godowns'), grains = db.get('grains');
    if (!godowns.length) { ui.alert('No godown', 'Create a godown first.'); return; }
    const reasons = ['Weight loss / shortage', 'Wastage or damage', 'Count correction', 'Excess found', 'Other'];
    const body = '<form class="form-grid" novalidate>' +
      ui.fld('adDate', 'Date', '<input id="adDate" type="date" value="' + U.today() + '">', { req: 1 }) +
      ui.fld('adGodown', 'Godown', '<select id="adGodown">' + ui.opts(godowns.map((g) => [g.id, g.name])) + '</select>', { req: 1 }) +
      ui.fld('adGrain', 'Grain', '<select id="adGrain">' + ui.opts(grains.map((g) => [g.id, g.name])) + '</select>', { req: 1 }) +
      ui.fld('adQ', 'Quality', '<input id="adQ" list="adQl" autocomplete="off"><datalist id="adQl"></datalist>', { req: 1 }) +
      ui.fld('adDir', 'Adjustment', '<select id="adDir"><option value="dec">Decrease stock</option><option value="inc">Increase stock</option></select>', { req: 1 }) +
      ui.fld('adBags', 'Bags', '<input id="adBags" type="number" min="0" step="any" inputmode="decimal" value="0">') +
      ui.fld('adKg', 'Net weight (kg)', '<input id="adKg" type="number" min="0" step="any" inputmode="decimal">', { req: 1 }) +
      ui.fld('adRate', 'Rate / kg', '<input id="adRate" type="number" min="0" step="any" inputmode="decimal" placeholder="Only if no stock exists">', { hint: 'Used to value an increase when the godown has no stock of this item.' }) +
      ui.fld('adReason', 'Reason', '<select id="adReason">' + ui.opts(reasons) + '</select>', { req: 1 }) +
      ui.fld('adNote', 'Details', '<input id="adNote" type="text" placeholder="Describe what happened">', { req: 1, cls: 'span2' }) +
      '<div class="form-error span2" id="adErr"></div></form>';
    const h = ui.modal({
      title: 'Manual stock adjustment', body, buttons: [{ label: 'Cancel', cls: 'btn-ghost' }, {
        label: 'Save adjustment', cls: 'btn-primary', onClick: () => {
          const g = (id) => h.body.querySelector('#' + id).value;
          const err = (m) => { h.body.querySelector('#adErr').textContent = m; return false; };
          const kg = U.num(g('adKg'));
          if (kg <= 0) return err('Enter the weight to adjust.');
          if (!g('adQ').trim()) return err('Enter the quality.');
          if (!g('adNote').trim()) return err('Describe the reason for this adjustment.');
          const r = INV.adjust({ date: g('adDate'), godownId: g('adGodown'), grainId: g('adGrain'), quality: g('adQ').trim(), dir: g('adDir'), bags: U.num(g('adBags')), kg, rate: U.num(g('adRate')), note: g('adReason') + ': ' + g('adNote').trim() });
          if (!r.ok) return err(r.error);
          ui.toast('Adjustment saved (' + r.ref + ')'); done();
        }
      }]
    });
    const fillQ = () => {
      const gr = db.get('grains').find((x) => x.id === h.body.querySelector('#adGrain').value);
      h.body.querySelector('#adQl').innerHTML = (gr ? gr.qualities : []).map((q) => '<option value="' + esc(q) + '">').join('');
    };
    h.body.querySelector('#adGrain').onchange = fillQ; fillQ();
  }

  /* ================= Godowns page ================= */
  GL.pages.godowns = (el) => {
    function draw() {
      const list = db.get('godowns');
      el.innerHTML = '<div class="page-head"><div><h1>Godowns</h1><p class="muted">Each godown keeps its own stock. Inward adds stock to a godown, Outward removes it.</p></div><div class="head-actions"><button class="btn btn-primary" id="gAdd">Add godown</button></div></div>' +
        '<div class="cards-grid">' + (list.length ? list.map((g) => {
          const t = INV.totals({ godownId: g.id });
          const rows = INV.rows({ godownId: g.id });
          const byGrain = {};
          rows.forEach((r) => { byGrain[r.grainId] = (byGrain[r.grainId] || 0) + r.kg; });
          return '<div class="card godown"><div class="godown-head"><div><h3>' + esc(g.name) + '</h3><div class="muted small">' + esc(g.address || 'No address added') + '</div></div></div>' +
            '<div class="godown-nums"><div><span class="stat-l">Net weight</span><strong>' + U.n(t.kg) + ' kg</strong></div><div><span class="stat-l">Bags</span><strong>' + U.n(t.bags) + '</strong></div><div><span class="stat-l">Valuation</span><strong>' + U.money(t.value) + '</strong></div></div>' +
            '<div class="godown-grains">' + (Object.keys(byGrain).length ? Object.keys(byGrain).map((id) => '<span class="chip">' + esc(GL.name.grain(id)) + ' · ' + U.n(byGrain[id]) + ' kg</span>').join('') : '<span class="muted small">Empty</span>') + '</div>' +
            (g.remarks ? '<p class="muted small">' + esc(g.remarks) + '</p>' : '') +
            '<div class="row-actions"><a class="btn btn-sm btn-ghost" href="#/inventory?godown=' + esc(g.id) + '">View stock</a><button class="btn btn-sm btn-ghost" data-edit="' + esc(g.id) + '">Edit</button><button class="btn btn-sm btn-ghost" data-del="' + esc(g.id) + '">Delete</button></div></div>';
        }).join('') : '<div class="card empty">No godowns yet.</div>') + '</div>';
      el.querySelector('#gAdd').onclick = () => editor();
    }
    function editor(id) {
      const g = id ? GL.by('godowns', id) : { name: '', address: '', remarks: '' };
      const h = ui.modal({
        title: id ? 'Edit godown' : 'Add godown',
        body: '<form class="form-grid" novalidate>' + ui.fld('gdName', 'Godown name', '<input id="gdName" value="' + esc(g.name) + '">', { req: 1, cls: 'span2' }) + ui.fld('gdAddr', 'Godown address', '<textarea id="gdAddr" rows="2">' + esc(g.address) + '</textarea>', { cls: 'span2' }) + ui.fld('gdRem', 'Remarks', '<input id="gdRem" value="' + esc(g.remarks || '') + '">', { cls: 'span2' }) + '<div class="form-error span2" id="gdErr"></div></form>',
        buttons: [{ label: 'Cancel', cls: 'btn-ghost' }, {
          label: 'Save', cls: 'btn-primary', onClick: () => {
            const v = (k) => h.body.querySelector('#' + k).value.trim();
            const err = (m) => { h.body.querySelector('#gdErr').textContent = m; return false; };
            if (!v('gdName')) return err('Enter the godown name.');
            if (db.get('godowns').some((x) => x.id !== id && U.norm(x.name) === U.norm(v('gdName')))) return err('A godown with this name already exists.');
            if (id) Object.assign(g, { name: v('gdName'), address: v('gdAddr'), remarks: v('gdRem') });
            else db.get('godowns').push({ id: U.uid('GD'), name: v('gdName'), address: v('gdAddr'), remarks: v('gdRem') });
            if (!db.commit(['godowns'])) return err('Could not save: browser storage is full or blocked.');
            ui.toast('Godown saved'); draw();
          }
        }]
      });
    }
    draw();
    el.addEventListener('click', async (e) => {
      const ed = e.target.closest('[data-edit]'), del = e.target.closest('[data-del]');
      if (ed) editor(ed.dataset.edit);
      if (del) {
        const id = del.dataset.del;
        const used = db.get('ledger').some((x) => x.godownId === id) || db.get('transactions').some((t) => t.godownId === id);
        if (used) { ui.alert('Cannot delete', 'This godown has stock records or transactions. Godowns that are in use cannot be deleted.'); return; }
        if (db.get('godowns').length <= 1) { ui.alert('Cannot delete', 'Keep at least one godown.'); return; }
        if (!(await ui.confirm({ title: 'Delete godown', message: 'Delete ' + GL.name.godown(id) + '?', okText: 'Delete', danger: true }))) return;
        db.set('godowns', db.get('godowns').filter((x) => x.id !== id));
        db.commit(['godowns']); ui.toast('Godown deleted'); draw();
      }
    });
  };
})();
