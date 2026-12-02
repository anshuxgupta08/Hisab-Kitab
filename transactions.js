/* GrainLedger - transactions.js : Inward, Outward and Direct Trade entry, history, edit log */
(function () {
  'use strict';
  const GL = window.GL, U = GL.util, db = GL.db, esc = U.esc, ui = GL.ui, INV = GL.inv, F = GL.files;
  const T = (GL.tx = {});
  T.label = { INWARD: 'Inward', OUTWARD: 'Outward', DIRECT: 'Direct Trade' };
  T.pageOf = { INWARD: 'inward', OUTWARD: 'outward', DIRECT: 'direct' };
  T.last = {}; // remembers date / godown between entries for faster data entry

  const closeModals = () => document.querySelectorAll('.modal-backdrop [data-close]').forEach((b) => b.click());
  T.closeModals = closeModals;

  /* ---------------- calculations ---------------- */
  T.expenses = (t) => U.r2(U.num(t.freight) + U.num(t.loading) + U.num(t.unloading) + U.num(t.mandi) + U.num(t.commission) + U.num(t.other));
  T.amountOf = (t) => (t.type === 'DIRECT' ? U.num(t.salesAmount) : U.num(t.amount));
  T.partyHTML = (t) => {
    const a = (id) => '<a class="plink" href="#/ledger?party=' + esc(id) + '">' + esc(GL.name.party(id)) + '</a>';
    return t.type === 'DIRECT' ? a(t.sellerId) + ' → ' + a(t.buyerId) : a(t.partyId);
  };
  T.partyText = (t) => (t.type === 'DIRECT' ? GL.name.party(t.sellerId) + ' → ' + GL.name.party(t.buyerId) : GL.name.party(t.partyId));
  T.rateText = (t) => (t.type === 'DIRECT' ? U.moneyPlain(t.rate) + ' → ' + U.moneyPlain(t.sellRate) : U.moneyPlain(t.rate));
  /** Profit for one transaction. Outward uses weighted average cost from the inventory ledger. */
  T.profit = (t) => {
    if (t.type === 'OUTWARD') {
      const cost = INV.state().cogs[t.id] || 0;
      const exp = T.expenses(t);
      return { revenue: U.num(t.amount), cost, exp, gross: U.r2(t.amount - cost), net: U.r2(t.amount - cost - exp) };
    }
    if (t.type === 'DIRECT') {
      const exp = T.expenses(t);
      const gross = U.r2(U.num(t.salesAmount) - U.num(t.purchaseAmount));
      return { revenue: U.num(t.salesAmount), cost: U.num(t.purchaseAmount), exp, gross, net: U.r2(gross - exp) };
    }
    return null;
  };

  T.query = (f) => {
    f = f || {};
    const q = U.norm(f.q);
    return db.get('transactions').filter((t) => {
      if (f.type && t.type !== f.type) return false;
      if (f.grain && t.grainId !== f.grain) return false;
      if (f.party && ![t.partyId, t.sellerId, t.buyerId].includes(f.party)) return false;
      if (f.godown && t.godownId !== f.godown) return false;
      if (f.truck && U.normTruck(t.truckNo) !== U.normTruck(f.truck)) return false;
      if (f.from && t.date < f.from) return false;
      if (f.to && t.date > f.to) return false;
      if (q && !U.norm([t.id, T.partyText(t), GL.name.grain(t.grainId), t.quality, t.truckNo, t.remarks, t.driver].join(' ')).includes(q)) return false;
      return true;
    });
  };

  /* ---------------- edit history ---------------- */
  const FIELD = { date: 'Date', grainId: 'Grain', quality: 'Quality', partyId: 'Party', sellerId: 'Seller', buyerId: 'Buyer', godownId: 'Godown', bags: 'Bags', gross: 'Gross weight', tare: 'Tare weight', net: 'Net weight', rate: 'Rate', sellRate: 'Selling rate', amount: 'Amount', purchaseAmount: 'Purchase amount', salesAmount: 'Sales amount', truckNo: 'Truck', driver: 'Driver', driverMobile: 'Driver mobile', freight: 'Freight', loading: 'Loading', unloading: 'Unloading', mandi: 'Mandi fee / tax', commission: 'Commission', deduct: 'Other deduction (kg)', other: 'Other expenses', remarks: 'Remarks' };
  function show(f, v) {
    if (v == null || v === '') return '—';
    if (f === 'grainId') return GL.name.grain(v);
    if (f === 'godownId') return GL.name.godown(v);
    if (f === 'partyId' || f === 'sellerId' || f === 'buyerId') return GL.name.party(v);
    if (f === 'date') return U.fmtDate(v);
    return String(v);
  }
  function diff(a, b) {
    const out = [];
    Object.keys(FIELD).forEach((f) => { if (String(a[f] == null ? '' : a[f]) !== String(b[f] == null ? '' : b[f])) out.push({ f, from: show(f, a[f]), to: show(f, b[f]) }); });
    return out;
  }
  function brief(t) { return T.label[t.type] + ' · ' + GL.name.grain(t.grainId) + ' · ' + U.n(t.net) + ' kg · ' + U.money(T.amountOf(t)); }
  function logHistory(action, t, before) {
    const h = db.get('history');
    const e = { ts: Date.now(), txnId: t.id, action, note: brief(t) };
    if (action === 'EDIT') e.changes = diff(before, t);
    h.push(e);
    if (h.length > 3000) h.splice(0, h.length - 3000);
  }
  T.showHistory = (txnId) => {
    const list = db.get('history').filter((h) => !txnId || h.txnId === txnId).slice().reverse().slice(0, 300);
    const html = list.length ? '<div class="hist">' + list.map((h) => '<div class="hist-row"><div class="hist-top"><span class="badge h-' + h.action.toLowerCase() + '">' + ({ CREATE: 'Created', EDIT: 'Edited', DELETE: 'Deleted' }[h.action]) + '</span> <strong>' + esc(h.txnId) + '</strong><span class="muted small"> · ' + U.fmtTs(h.ts) + '</span></div>' +
      (h.action === 'EDIT' ? (h.changes && h.changes.length ? '<ul>' + h.changes.map((c) => '<li>' + esc(FIELD[c.f]) + ': ' + esc(c.from) + ' → <strong>' + esc(c.to) + '</strong></li>').join('') + '</ul>' : '<div class="muted small">Saved with no field changes.</div>') : '<div class="muted small">' + esc(h.note) + '</div>') + '</div>').join('') + '</div>' : '<p class="empty">No edit history yet.</p>';
    ui.modal({ title: txnId ? 'Edit history - ' + txnId : 'Edit history (latest 300)', size: 'lg', body: html, buttons: [{ label: 'Close', cls: 'btn-primary' }] });
  };

  /* ---------------- save / delete ---------------- */
  T.remove = async (id) => {
    const t = GL.by('transactions', id);
    if (!t) return false;
    const ok = await ui.confirm({ title: 'Delete transaction', html: 'Delete <strong>' + esc(id) + '</strong> (' + esc(brief(t)) + ')?<br><span class="muted small">Its stock movement is reversed and its attachments are removed. This cannot be undone.</span>', okText: 'Delete', danger: true });
    if (!ok) return false;
    const ledger = db.get('ledger').filter((e) => e.ref !== id);
    const v = INV.validate(ledger);
    if (!v.ok) { ui.alert('This transaction cannot be deleted', esc(v.error) + '<br><span class="muted small">Later sales depend on this stock. Delete or change those sales first.</span>'); return false; }
    const keep = db.get('transactions').filter((x) => x.id !== id);
    db.set('ledger', ledger); db.set('transactions', keep);
    logHistory('DELETE', t);
    if (!db.commit(['transactions', 'ledger', 'history'])) { ui.toast('Could not save: browser storage is full or blocked.', 'err'); return false; }
    F.removeByTxn(id).catch(() => {});
    ui.toast(id + ' deleted');
    return true;
  };

  /* ---------------- form ---------------- */
  const CFG = {
    INWARD: { title: 'Inward — Purchase', sub: 'Grain purchased and received into a godown. Saving adds the stock to the godown.', partyL: 'Seller / supplier', role: 'Supplier', godownL: 'Destination godown', rateL: 'Purchase rate (₹ per kg)', amtL: 'Total purchase amount', exp: [['freight', 'Freight charges'], ['loading', 'Loading charges'], ['unloading', 'Unloading charges'], ['mandi', 'Mandi fee / tax'], ['commission', 'Commission / dalali'], ['other', 'Other expenses']], files: [['kata', 'Kata slip photo'], ['purchaseBill', 'Purchase bill photo'], ['other', 'Other documents']] },
    OUTWARD: { title: 'Outward — Sales', sub: 'Grain sold from a godown. Saving removes the stock from the godown.', partyL: 'Buyer / customer', role: 'Buyer', godownL: 'Source godown', rateL: 'Selling rate (₹ per kg)', amtL: 'Total sales amount', exp: [['freight', 'Freight charges'], ['loading', 'Loading charges'], ['mandi', 'Mandi fee / tax'], ['commission', 'Commission / dalali'], ['other', 'Other expenses']], files: [['kata', 'Kata slip photo'], ['salesBill', 'Sales bill photo'], ['other', 'Other documents']] },
    DIRECT: { title: 'Direct Trade — Transit trade', sub: 'Bought from one party and sold straight to another on the same truck. No godown stock is touched.', exp: [['freight', 'Freight charges'], ['loading', 'Loading charges'], ['mandi', 'Mandi fee / tax'], ['commission', 'Commission / dalali'], ['other', 'Other expenses']], files: [['purchaseBill', 'Purchase bill photo'], ['salesBill', 'Sales bill photo'], ['kata', 'Kata slip photo'], ['other', 'Other documents']] }
  };
  const nIn = (id, v, extra) => '<input id="f_' + id + '" type="number" min="0" step="any" inputmode="decimal" value="' + (v === 0 || v ? esc(v) : '') + '" ' + (extra || '') + '>';

  function attachHTML(kind, label) {
    return '<div class="attach" data-kind="' + kind + '"><div class="attach-label">' + label + ' <span class="muted small">(optional)</span></div><div class="attach-items"></div>' +
      '<div class="attach-btns"><label class="btn btn-sm btn-ghost">Camera<input type="file" accept="image/*" capture="environment" hidden data-add></label>' +
      '<label class="btn btn-sm btn-ghost">Gallery / file<input type="file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" multiple hidden data-add></label></div></div>';
  }
  function bindAttach(root, att) {
    const draw = (box) => {
      const kind = box.dataset.kind;
      const ex = att.existing.filter((r) => r.kind === kind && !att.removed.has(r.id));
      const pe = att.pending[kind] || [];
      box.querySelector('.attach-items').innerHTML =
        ex.map((r) => '<div class="att-chip"><span>' + esc(r.name) + ' <em>' + ui.fileSize(r.size) + '</em></span><button type="button" class="link" data-prev="' + esc(r.id) + '">View</button><button type="button" class="link danger" data-rm="' + esc(r.id) + '">Remove</button></div>').join('') +
        pe.map((p, i) => '<div class="att-chip new"><span>' + esc(p.name) + ' <em>' + ui.fileSize(p.blob.size) + ' · new</em></span><button type="button" class="link danger" data-rmp="' + i + '">Remove</button></div>').join('');
    };
    root.querySelectorAll('.attach').forEach((box) => {
      draw(box);
      box.addEventListener('change', async (e) => {
        const inp = e.target.closest('[data-add]');
        if (!inp) return;
        const files = Array.from(inp.files || []);
        inp.value = '';
        for (const f of files) {
          try { const p = await F.prepare(f); (att.pending[box.dataset.kind] = att.pending[box.dataset.kind] || []).push(p); }
          catch (err) { ui.toast(f.name + ': ' + err.message, 'err'); }
        }
        draw(box);
      });
      box.addEventListener('click', (e) => {
        const pv = e.target.closest('[data-prev]'), rm = e.target.closest('[data-rm]'), rp = e.target.closest('[data-rmp]');
        if (pv) { const r = att.existing.find((x) => x.id === pv.dataset.prev); if (r) ui.previewFile(r); }
        if (rm) { att.removed.add(rm.dataset.rm); draw(box); }
        if (rp) { att.pending[box.dataset.kind].splice(parseInt(rp.dataset.rmp, 10), 1); draw(box); }
      });
    });
  }
  async function persistFiles(txnId, att) {
    let failed = 0;
    for (const id of att.removed) { try { await F.remove(id); } catch (e) { failed++; } }
    for (const kind of Object.keys(att.pending)) {
      for (const p of att.pending[kind]) {
        try { await F.put({ id: U.uid('F'), txnId, kind, name: p.name, type: p.type, size: p.blob.size, addedAt: Date.now(), blob: p.blob }); } catch (e) { failed++; }
      }
    }
    return failed;
  }

  function renderForm(el, type, params) {
    const c = CFG[type];
    const editing = params && params.edit ? GL.by('transactions', params.edit) : null;
    if (params && params.edit && (!editing || editing.type !== type)) { ui.toast('Transaction not found', 'err'); location.hash = '#/' + T.pageOf[type]; return; }
    const t = editing || {};
    const last = T.last[type] || {};
    const grains = db.get('grains'), godowns = db.get('godowns'), parties = db.get('parties'), trucks = db.get('trucks');
    const grainId = t.grainId || last.grainId || (grains[0] && grains[0].id);
    const gr = grains.find((g) => g.id === grainId) || grains[0] || { qualities: [] };
    const date = t.date || last.date || U.today();
    const godownId = t.godownId || last.godownId || (godowns[0] && godowns[0].id);
    const idInfo = editing ? null : GL.ids.peek(type, date);
    const att = { existing: [], pending: {}, removed: new Set() };
    let hint = null; // stock lookup for outward

    const partyField = (id, label, val) => ui.fld('f_' + id, label, '<input id="f_' + id + '" list="dlParty" autocomplete="off" value="' + esc(val) + '" placeholder="Type a name or pick from the list">', { req: 1, hint: '<span id="ph_' + id + '"></span>' });
    const grid = [];
    grid.push(ui.fld('f_id', 'Transaction ID', '<input id="f_id" value="' + esc(editing ? editing.id : idInfo.id) + '" readonly>', { hint: editing ? 'Cannot be changed' : 'Assigned automatically' }));
    grid.push(ui.fld('f_date', 'Transaction date', '<input id="f_date" type="date" value="' + esc(date) + '">', { req: 1 }));
    grid.push(ui.fld('f_grain', 'Grain type', '<select id="f_grain">' + ui.opts(grains.map((g) => [g.id, g.name]), grainId) + '</select>', { req: 1 }));
    grid.push(ui.fld('f_quality', 'Quality / grade', '<input id="f_quality" list="dlQuality" autocomplete="off" value="' + esc(t.quality || last.quality || gr.qualities[0] || '') + '" placeholder="e.g. FAQ">'));
    if (type === 'DIRECT') {
      grid.push(partyField('seller', 'Seller name', t.sellerId ? GL.name.party(t.sellerId) : ''));
      grid.push(partyField('buyer', 'Buyer name', t.buyerId ? GL.name.party(t.buyerId) : ''));
    } else {
      grid.push(partyField('party', c.partyL, t.partyId ? GL.name.party(t.partyId) : ''));
      grid.push(ui.fld('f_godown', c.godownL, '<select id="f_godown">' + ui.opts(godowns.map((g) => [g.id, g.name]), godownId) + '</select>', { req: 1 }));
    }
    if (type === 'OUTWARD') grid.push('<div class="stock-hint span2" id="stockHint"></div>');
    grid.push(ui.fld('f_truck', 'Truck registration number', '<input id="f_truck" list="dlTruck" autocomplete="off" style="text-transform:uppercase" value="' + esc(t.truckNo || '') + '" placeholder="e.g. MP09 HG 1234">'));
    grid.push(ui.fld('f_driver', 'Driver name', '<input id="f_driver" value="' + esc(t.driver || '') + '">'));
    if (type === 'DIRECT') grid.push(ui.fld('f_dmobile', 'Driver mobile', '<input id="f_dmobile" type="tel" inputmode="tel" value="' + esc(t.driverMobile || '') + '">'));
    grid.push(ui.fld('f_bags', 'Number of bags', nIn('bags', t.bags), { req: 1 }));
    if (type === 'DIRECT') {
      grid.push(ui.fld('f_net', 'Net weight (kg)', nIn('net', t.net), { req: 1 }));
      grid.push(ui.fld('f_rate', 'Purchase rate (₹ per kg)', nIn('rate', t.rate), { req: 1 }));
      grid.push(ui.fld('f_sellRate', 'Selling rate (₹ per kg)', nIn('sellRate', t.sellRate), { req: 1 }));
      grid.push(ui.fld('f_pamt', 'Total purchase amount', '<input id="f_pamt" readonly>'));
      grid.push(ui.fld('f_samt', 'Total sales amount', '<input id="f_samt" readonly>'));
    } else {
      grid.push(ui.fld('f_gross', 'Gross weight (kg)', nIn('gross', t.gross), { req: 1 }));
      grid.push(ui.fld('f_tare', 'Tare weight (kg)', nIn('tare', t.tare)));
      grid.push(ui.fld('f_deduct', 'Other deduction (kg)', nIn('deduct', t.deduct), { hint: 'Moisture, dust or nami cut. Optional.' }));
      grid.push(ui.fld('f_net', 'Net weight (kg)', '<input id="f_net" readonly>', { hint: 'Gross − tare − deduction' }));
      grid.push(ui.fld('f_rate', c.rateL, nIn('rate', t.rate), { req: 1 }));
      grid.push(ui.fld('f_amt', c.amtL, '<input id="f_amt" readonly>', { hint: 'Weight (kg) × rate' }));
    }
    c.exp.forEach(([k, l]) => grid.push(ui.fld('f_' + k, l, nIn(k, t[k]))));
    grid.push(ui.fld('f_remarks', 'Remarks / notes', '<textarea id="f_remarks" rows="2">' + esc(t.remarks || '') + '</textarea>', { cls: 'span2' }));

    el.innerHTML = '<div class="page-head"><div><h1>' + (editing ? 'Edit ' + T.label[type] + ' · ' + esc(editing.id) : c.title) + '</h1><p class="muted">' + c.sub + '</p></div>' +
      '<div class="head-actions"><a class="btn btn-ghost" href="#/' + T.pageOf[type] + '">' + (editing ? 'Cancel' : '← Back to list') + '</a></div></div>' +
      '<div class="form-layout"><form id="txnForm" class="card" novalidate><div class="form-error" id="formErr" role="alert"></div><div class="form-grid">' + grid.join('') + '</div>' +
      '<h3 class="sect">Photos and documents</h3><p class="muted small">JPG, PNG or PDF. Use Camera on a phone to photograph the kata slip or bill.</p><div class="attach-grid">' + c.files.map(([k, l]) => attachHTML(k, l)).join('') + '</div>' +
      '<div class="form-actions"><button type="submit" class="btn btn-primary btn-lg">' + (editing ? 'Save changes' : 'Save ' + T.label[type]) + '</button>' +
      (editing ? '' : '<button type="button" class="btn btn-ghost btn-lg" id="btnSaveAgain">Save and add another</button><button type="button" class="btn btn-ghost btn-lg" id="btnSaveBill">Save and make bill</button>') + '</div>' +
      '<datalist id="dlParty">' + parties.map((p) => '<option value="' + esc(p.name) + '">').join('') + '</datalist><datalist id="dlTruck">' + trucks.map((x) => '<option value="' + esc(x.number) + '">').join('') + '</datalist><datalist id="dlQuality"></datalist></form>' +
      '<aside class="card summary" id="sumBox"><h3>Calculation</h3><div id="sum"></div></aside></div>';

    const form = el.querySelector('#txnForm');
    const $ = (id) => form.querySelector('#f_' + id);
    const v = (id) => ($(id) ? $(id).value : '');
    const n = (id) => U.num(v(id));
    const set = (id, val) => { if ($(id)) $(id).value = val; };

    function fillQualities() {
      const g = db.get('grains').find((x) => x.id === v('grain'));
      let list = g ? g.qualities.slice() : [];
      if (type === 'OUTWARD') INV.qualitiesInStock(v('godown'), v('grain'), editing && editing.id).forEach((q) => { if (!list.some((x) => U.norm(x) === U.norm(q))) list.push(q); });
      form.querySelector('#dlQuality').innerHTML = list.map((q) => '<option value="' + esc(q) + '">').join('');
    }
    function refreshHint() {
      if (type !== 'OUTWARD') return;
      const q = v('quality').trim() || 'Standard';
      hint = INV.stockOf(v('godown'), v('grain'), q, editing && editing.id);
      const box = form.querySelector('#stockHint');
      box.className = 'stock-hint span2 ' + (hint.kg > 0 ? 'ok' : 'bad');
      box.innerHTML = hint.kg > 0 || hint.bags > 0 ? 'Available in ' + esc(GL.name.godown(v('godown'))) + ': <strong>' + U.n(hint.kg) + ' kg</strong> · <strong>' + U.n(hint.bags) + ' bags</strong> · average cost ' + U.money(hint.avg) + ' per kg' : 'No stock of ' + esc(GL.name.grain(v('grain'))) + ' (' + esc(q) + ') in ' + esc(GL.name.godown(v('godown'))) + '. Record an Inward purchase first, or choose another godown or quality.';
    }
    function calc() {
      const net = type === 'DIRECT' ? n('net') : U.r2(Math.max(0, n('gross') - n('tare') - n('deduct')));
            const exp = c.exp.reduce((a, [k]) => a + n(k), 0);
      return { net, exp, amt: U.r2(net * n('rate')), samt: U.r2(net * n('sellRate')) };
    }
    const row = (l, val, cls) => '<div class="sum-row ' + (cls || '') + '"><span>' + l + '</span><strong>' + val + '</strong></div>';
    function recalc() {
      const r = calc();
      let h = '';
      if (type === 'DIRECT') {
        set('pamt', U.moneyPlain(r.amt)); set('samt', U.moneyPlain(r.samt));
        const gm = U.r2(r.samt - r.amt), np = U.r2(gm - r.exp);
        h = row('Net weight', U.n(r.net) + ' kg') + row('Purchase amount', U.money(r.amt)) + row('Sales amount', U.money(r.samt)) + row('Gross margin', U.money(gm), gm < 0 ? 'neg' : '') + row('Freight, mandi, commission, other', '− ' + U.money(r.exp)) + row('Net profit', U.money(np), 'total ' + (np < 0 ? 'neg' : 'pos')) + (r.net ? '<div class="muted small">Profit per kg: ' + U.money(np / r.net) + '</div>' : '');
      } else {
        set('net', U.n(r.net)); set('amt', U.moneyPlain(r.amt));
        h = row('Net weight', U.n(r.net) + ' kg') + row(type === 'INWARD' ? 'Purchase amount' : 'Sales amount', U.money(r.amt)) + row('Expenses', U.money(r.exp));
        if (type === 'INWARD') h += row('Landed cost', U.money(r.amt + r.exp), 'total') + (r.net ? '<div class="muted small">Cost per kg: ' + U.money((r.amt + r.exp) / r.net) + '</div>' : '');
        else {
          const cost = hint && hint.avg ? hint.avg * r.net : 0;
          h += row('Estimated cost of grain', hint && hint.avg ? U.money(cost) : '—') + row('Estimated profit', hint && hint.avg ? U.money(r.amt - cost - r.exp) : '—', 'total ' + (hint && hint.avg && r.amt - cost - r.exp < 0 ? 'neg' : 'pos')) + '<div class="muted small">Estimate uses the current average cost. The final profit is calculated on save.</div>';
        }
      }
      form.closest('.form-layout').querySelector('#sum').innerHTML = h;
    }
    form.addEventListener('input', (e) => { if (e.target.closest('[data-add]')) return; recalc(); });
    ['grain', 'godown'].forEach((id) => $(id) && $(id).addEventListener('change', () => {
      if (id === 'grain') { const g = db.get('grains').find((x) => x.id === v('grain')); if (g && g.qualities[0] && !editing) set('quality', g.qualities[0]); }
      fillQualities(); refreshHint(); recalc();
    }));
    $('quality').addEventListener('change', () => { refreshHint(); recalc(); });
    $('quality').addEventListener('input', ui.debounce(() => { refreshHint(); recalc(); }, 350));
    $('date').addEventListener('change', () => { if (!editing) set('id', GL.ids.peek(type, v('date')).id); });
    $('truck').addEventListener('change', () => {
      const tk = GL.trucks.find(v('truck'));
      if (tk) { if (!v('driver')) set('driver', tk.driver); if ($('dmobile') && !v('dmobile')) set('dmobile', tk.mobile); }
    });
    fillQualities(); refreshHint(); recalc();

    if (editing) F.byTxn(editing.id).then((r) => { att.existing = r; bindAttach(form, att); }).catch(() => bindAttach(form, att));
    else bindAttach(form, att);

    const showErr = (m) => { const b = form.querySelector('#formErr'); b.textContent = m; b.style.display = m ? 'block' : 'none'; if (m) b.scrollIntoView({ behavior: 'smooth', block: 'center' }); return false; };
    showErr('');

    async function save(mode) {
      showErr('');
      const r = calc();
      const gId = v('grain');
      if (!v('date')) return showErr('Choose the transaction date.');
      if (!gId) return showErr('Choose the grain type.');
      const vals = { type, date: v('date'), grainId: gId, quality: v('quality').trim() || 'Standard', bags: n('bags'), truckNo: U.cleanTruck(v('truck')), driver: v('driver').trim(), remarks: v('remarks').trim() };
      if (n('bags') < 0) return showErr('Number of bags cannot be negative.');
      for (const [k, l] of c.exp) if (n(k) < 0) return showErr(l + ' cannot be negative.');
      c.exp.forEach(([k]) => { vals[k] = n(k); });
      if (type === 'DIRECT') {
        if (!v('seller').trim()) return showErr('Enter the seller name.');
        if (!v('buyer').trim()) return showErr('Enter the buyer name.');
        if (U.norm(v('seller')) === U.norm(v('buyer'))) return showErr('Seller and buyer cannot be the same party.');
        if (r.net <= 0) return showErr('Enter the net weight in kg.');
        if (n('rate') <= 0 || n('sellRate') <= 0) return showErr('Enter both the purchase rate and the selling rate.');
        Object.assign(vals, { net: r.net, rate: n('rate'), sellRate: n('sellRate'), purchaseAmount: r.amt, salesAmount: r.samt, driverMobile: v('dmobile').trim(), godownId: null });
        vals.gross = r.net; vals.tare = 0;
      } else {
        if (!v('party').trim()) return showErr('Enter the ' + (type === 'INWARD' ? 'seller' : 'buyer') + ' name.');
        if (!v('godown')) return showErr('Choose a godown. Add one from the Godowns page if the list is empty.');
        if (n('gross') <= 0) return showErr('Enter the gross weight in kg.');
        if (n('tare') < 0 || n('deduct') < 0) return showErr('Tare and deduction cannot be negative.');
        if (n('tare') + n('deduct') >= n('gross')) return showErr('Tare plus deduction must be less than the gross weight.');
        if (n('rate') <= 0) return showErr('Enter the rate per kg.');
        Object.assign(vals, { godownId: v('godown'), gross: n('gross'), tare: n('tare'), deduct: n('deduct'), net: r.net, rate: n('rate'), amount: r.amt, unloading: type === 'INWARD' ? n('unloading') : 0 });
      }
      const base = editing ? Object.assign({}, editing) : { createdAt: Date.now() };
      const txn = Object.assign(base, vals, { updatedAt: Date.now() });
      const info = editing ? null : GL.ids.peek(type, txn.date);
      if (info) txn.id = info.id;

      // stock check against the full ledger (also catches back-dated entries)
      const ledger = db.get('ledger').filter((e) => e.ref !== txn.id);
      if (type !== 'DIRECT') INV.entriesForTxn(txn).forEach((e) => ledger.push(e));
      const val = INV.validate(ledger);
      if (!val.ok) return showErr(val.error);

      // party & truck records
      const before = editing ? U.clone(editing) : null;
      const newParties = [];
      const ensure = (name, role) => { const had = !!GL.parties.find(name); const p = GL.parties.ensure(name, role); if (!had) newParties.push(p.name); return p; };
      if (type === 'DIRECT') { txn.sellerId = ensure(v('seller'), 'Supplier').id; txn.buyerId = ensure(v('buyer'), 'Buyer').id; }
      else txn.partyId = ensure(v('party'), c.role).id;
      if (txn.truckNo) GL.trucks.ensure(txn.truckNo, txn.driver, txn.driverMobile);

      const txns = db.get('transactions');
      if (editing) txns[txns.findIndex((x) => x.id === editing.id)] = txn; else { txns.push(txn); GL.ids.counted(info); }
      db.set('ledger', ledger);
      logHistory(editing ? 'EDIT' : 'CREATE', txn, before);
      if (!db.commit(['transactions', 'ledger', 'parties', 'trucks', 'counters', 'history', 'meta'])) return showErr('Could not save: the browser storage is full or blocked. Download a backup from Company Settings and free some space.');
      const failed = await persistFiles(txn.id, att);
      if (failed) ui.toast('Saved, but ' + failed + ' attachment(s) could not be stored in this browser.', 'err');
      else ui.toast(txn.id + (editing ? ' updated' : ' saved') + (newParties.length ? ' · new ledger created: ' + newParties.join(', ') : ''));
      T.last[type] = { date: txn.date, godownId: txn.godownId, grainId: txn.grainId, quality: txn.quality };
      if (mode === 'bill') GL.billing.open(txn.id);
      if (!editing && mode === 'again') { renderForm(el, type, { new: '1' }); window.scrollTo(0, 0); return; }
      location.hash = '#/' + T.pageOf[type];
    }
    form.addEventListener('submit', (e) => { e.preventDefault(); save('list'); });
    const sb = form.querySelector('#btnSaveBill'), sa = form.querySelector('#btnSaveAgain');
    if (sb) sb.onclick = () => save('bill');
    if (sa) sa.onclick = () => save('again');

    /* live party ledger hint: shows whether the name has a ledger already or a new one will be created */
    const hintFor = (fid, role) => {
      const inp = $(fid), box = form.querySelector('#ph_' + fid);
      if (!inp || !box) return;
      const upd = () => {
        const name = inp.value.trim();
        if (!name) { box.innerHTML = 'Pick an existing party or type a new name.'; return; }
        const p = GL.parties.find(name);
        if (p) { const tt = GL.parties.totals(p.id); box.innerHTML = '<span class="ph ok">Ledger found</span> ' + tt.count + ' entries · bought ' + U.money(tt.buy) + ' · sold ' + U.money(tt.sell) + ' · <a href="#/ledger?party=' + esc(p.id) + '">Open ledger</a>'; }
        else box.innerHTML = '<span class="ph new">New party</span> A ledger for “' + esc(name) + '” is created when you save.';
      };
      inp.addEventListener('input', upd); inp.addEventListener('change', upd); upd();
    };
    if (type === 'DIRECT') { hintFor('seller'); hintFor('buyer'); } else hintFor('party');
  }
  const CAT = {
    INWARD: { key: 'INWARD', page: 'inward', noun: 'purchase', btn: 'New Inward', blurb: 'Grain bought and received into a godown.' },
    OUTWARD: { key: 'OUTWARD', page: 'outward', noun: 'sale', btn: 'New Outward', blurb: 'Grain sold out of a godown.' },
    DIRECT: { key: 'DIRECT', page: 'direct', noun: 'trade', btn: 'New Direct Trade', blurb: 'Bought and sold on the same truck. No godown stock.' }
  };
  /** Category page: a list with one button. The entry form opens only when the button is tapped. */
  function renderCategory(el, type) {
    const c = CAT[type];
    const all = db.get('transactions').filter((t) => t.type === type);
    const today = U.today(), month = today.slice(0, 7);
    const sum = (arr) => ({ n: arr.length, kg: arr.reduce((a, t) => a + U.num(t.net), 0), amt: arr.reduce((a, t) => a + T.amountOf(t), 0) });
    const td = sum(all.filter((t) => t.date === today)), mo = sum(all.filter((t) => t.date.slice(0, 7) === month));
    const card = (l, v, s) => '<div class="stat"><div class="stat-l">' + l + '</div><div class="stat-v">' + v + '</div><div class="stat-s">' + s + '</div></div>';
    el.innerHTML = '<div class="page-head"><div><h1>' + T.label[type] + '</h1><p class="muted">' + c.blurb + '</p></div><div class="head-actions"><a class="btn btn-primary btn-lg" id="btnNew" href="#/' + c.page + '?new=1">+ ' + c.btn + '</a></div></div>' +
      '<div class="stats three mini">' + card('Today', td.n + ' ' + (td.n === 1 ? 'entry' : 'entries'), U.n(td.kg) + ' kg · ' + U.money(td.amt)) + card('This month', mo.n + ' entries', U.n(mo.kg) + ' kg · ' + U.money(mo.amt)) + card('All time', all.length + ' entries', U.money(all.reduce((a, t) => a + T.amountOf(t), 0))) + '</div>' +
      '<div id="catList"></div>' +
      '<a class="fab" href="#/' + c.page + '?new=1" aria-label="' + c.btn + '">+</a>';
    T.renderCards(el.querySelector('#catList'), { type });
  }
  const pageFor = (type) => (el, p) => ((p.new || p.edit) ? renderForm(el, type, p) : renderCategory(el, type));
  GL.pages.inward = pageFor('INWARD');
  GL.pages.outward = pageFor('OUTWARD');
  GL.pages.direct = pageFor('DIRECT');

  /* ---------------- list / table ---------------- */
  const SORT = {
    id: (t) => t.id, date: (t) => t.date + t.id, type: (t) => t.type, grain: (t) => GL.name.grain(t.grainId).toLowerCase(),
    party: (t) => T.partyText(t).toLowerCase(), bags: (t) => U.num(t.bags), kg: (t) => U.num(t.net), rate: (t) => U.num(t.rate), amount: (t) => T.amountOf(t)
  };
  T.renderList = (el, o) => {
    o = o || {};
    const st = { q: o.q || '', type: o.type || o.initType || '', grain: '', party: o.party || '', godown: '', truck: o.truck || '', from: '', to: '', sort: 'date', dir: -1, page: 1, size: o.pageSize || db.get('settings').pageSize || 25 };
    const full = !o.compact;
    let counts = {};
    const grains = db.get('grains'), godowns = db.get('godowns'), parties = db.get('parties'), trucks = db.get('trucks');
    let f = '<div class="filters">' + ui.fld('lq', 'Search', '<input id="lq" type="search" placeholder="ID, party, grain, truck…" value="' + esc(st.q) + '">');
    if (full) {
      if (!o.type) f += ui.fld('lt', 'Category', '<select id="lt">' + ui.opts([['INWARD', 'Inward'], ['OUTWARD', 'Outward'], ['DIRECT', 'Direct Trade']], st.type, 'All categories') + '</select>');
      f += ui.fld('lg', 'Grain', '<select id="lg">' + ui.opts(grains.map((g) => [g.id, g.name]), '', 'All grains') + '</select>') +
        ui.fld('lp', 'Party', '<select id="lp">' + ui.opts(parties.slice().sort((a, b) => a.name.localeCompare(b.name)).map((p) => [p.id, p.name]), st.party, 'All parties') + '</select>') +
        ui.fld('ld', 'Godown', '<select id="ld">' + ui.opts(godowns.map((g) => [g.id, g.name]), '', 'All godowns') + '</select>') +
        ui.fld('lk', 'Truck', '<select id="lk">' + ui.opts(trucks.map((x) => [x.number, x.number]), st.truck, 'All trucks') + '</select>') +
        ui.fld('lf', 'From date', '<input id="lf" type="date">') + ui.fld('ltt', 'To date', '<input id="ltt" type="date">') +
        '<div class="field filter-clear"><button type="button" class="btn btn-ghost" id="lclear">Clear filters</button></div>';
    }
    f += '</div>';
    el.innerHTML = (o.simple ? '' : f) + '<div class="table-wrap"><table class="t cards-m tx-table"></table></div><div class="pager-wrap"></div>';
    const tbl = el.querySelector('table'), pg = el.querySelector('.pager-wrap');

    function draw() {
      let rows = T.query(st);
      const kf = SORT[st.sort] || SORT.date;
      rows = rows.slice().sort((a, b) => { const x = kf(a), y = kf(b); return (x < y ? -1 : x > y ? 1 : 0) * st.dir || (a.createdAt - b.createdAt) * st.dir; });
      const pages = Math.max(1, Math.ceil(rows.length / st.size));
      if (st.page > pages) st.page = pages;
      const slice = rows.slice((st.page - 1) * st.size, st.page * st.size);
      const th = (k, l, cls) => '<th class="' + (cls || '') + ' sortable" data-sort="' + k + '">' + l + (st.sort === k ? (st.dir > 0 ? ' ▲' : ' ▼') : '') + '</th>';
      tbl.innerHTML = '<thead><tr>' + th('id', 'Transaction ID') + th('date', 'Date') + th('type', 'Category') + th('grain', 'Grain') + th('party', 'Party') + th('bags', 'Bags', 'num') + th('kg', 'Weight (kg)', 'num') + th('rate', 'Rate / kg', 'num') + th('amount', 'Total amount', 'num') + '' + (o.noActions ? '' : '<th>Actions</th>') + '</tr></thead><tbody>' +
        (slice.length ? slice.map((t) => '<tr><td data-label="ID"><a class="link" data-view="' + esc(t.id) + '" href="javascript:void(0)"><strong>' + esc(t.id) + '</strong></a></td><td data-label="Date">' + U.fmtDate(t.date) + '</td><td data-label="Category"><span class="badge tx-' + t.type.toLowerCase() + '">' + T.label[t.type] + '</span></td><td data-label="Grain">' + esc(GL.name.grain(t.grainId)) + '<div class="muted small">' + esc(t.quality || '') + '</div></td><td data-label="Party">' + T.partyHTML(t) + '</td><td class="num" data-label="Bags">' + U.n(t.bags) + '</td><td class="num" data-label="Weight">' + U.n(t.net) + '</td><td class="num" data-label="Rate">' + esc(T.rateText(t)) + '</td><td class="num" data-label="Amount"><strong>' + U.money(T.amountOf(t)) + '</strong></td>' + (o.noActions ? '' : '<td class="row-actions" data-label="Actions"><button class="btn btn-sm btn-ghost" data-view="' + esc(t.id) + '">View</button><button class="btn btn-sm btn-ghost" data-edit="' + esc(t.id) + '">Edit</button><button class="btn btn-sm btn-ghost" data-bill="' + esc(t.id) + '">Print</button>' + (counts[t.id] ? '<button class="btn btn-sm btn-ghost" data-files="' + esc(t.id) + '">Files (' + counts[t.id] + ')</button>' : '') + '<button class="btn btn-sm btn-ghost danger" data-del="' + esc(t.id) + '">Delete</button></td>') + '</tr>').join('')
          : '<tr><td colspan="' + (o.noActions ? 9 : 10) + '" class="empty">No transactions found.</td></tr>') + '</tbody>';
      ui.pager(pg, rows.length, st.page, st.size, (p) => { st.page = p; draw(); }, o.simple ? null : (s) => { st.size = s; st.page = 1; draw(); });
      if (o.simple) pg.innerHTML = '';
    }
    draw();
    F.counts().then((c) => { counts = c; draw(); });

    const map = { lq: 'q', lt: 'type', lg: 'grain', lp: 'party', ld: 'godown', lk: 'truck', lf: 'from', ltt: 'to' };
    Object.keys(map).forEach((id) => {
      const x = el.querySelector('#' + id);
      if (!x) return;
      x.addEventListener(x.tagName === 'SELECT' || x.type === 'date' ? 'change' : 'input', () => { st[map[id]] = x.value; st.page = 1; draw(); });
    });
    const clr = el.querySelector('#lclear');
    if (clr) clr.onclick = () => { Object.keys(map).forEach((id) => { const x = el.querySelector('#' + id); if (x && !(o.type && id === 'lt')) x.value = ''; }); Object.assign(st, { q: '', type: o.type || '', grain: '', party: '', godown: '', truck: '', from: '', to: '', page: 1 }); draw(); };
    el.addEventListener('click', async (e) => {
      const s = e.target.closest('[data-sort]');
      if (s) { if (st.sort === s.dataset.sort) st.dir = -st.dir; else { st.sort = s.dataset.sort; st.dir = 1; } draw(); return; }
      const vw = e.target.closest('[data-view]'), ed = e.target.closest('[data-edit]'), bl = e.target.closest('[data-bill]'), fl = e.target.closest('[data-files]'), dl = e.target.closest('[data-del]');
      if (vw) T.view(vw.dataset.view, draw);
      if (ed) { const t = GL.by('transactions', ed.dataset.edit); closeModals(); location.hash = '#/' + T.pageOf[t.type] + '?edit=' + t.id; }
      if (bl) GL.billing.open(bl.dataset.bill);
      if (fl) ui.downloadAllFiles(fl.dataset.files);
      if (dl) { if (await T.remove(dl.dataset.del)) { F.counts().then((c) => { counts = c; draw(); }); draw(); document.dispatchEvent(new CustomEvent('gl:changed')); } }
    });
    el._redraw = draw;
  };

  /* ---------------- compact entry cards (used on Inward / Outward / Direct pages) ---------------- */
  T.renderCards = (el, o) => {
    const type = o.type;
    const st = { q: '', grain: '', party: '', godown: '', truck: '', from: '', to: '', sort: 'new', limit: 24 };
    const grains = db.get('grains'), godowns = db.get('godowns'), parties = db.get('parties').slice().sort((a, b) => a.name.localeCompare(b.name)), trucks = db.get('trucks');
    let counts = {};
    el.innerHTML =
      '<div class="cards-bar"><button type="button" class="btn btn-ghost" id="fToggle" aria-expanded="false" aria-controls="fPanel"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg> Search &amp; filter <span class="badge-n" id="fCount" hidden></span></button><span class="muted small" id="fSummary"></span></div>' +
      '<div class="filter-panel" id="fPanel" hidden><div class="filters">' +
      ui.fld('cq', 'Search', '<input id="cq" type="search" placeholder="ID, party, grain, truck…">') +
      ui.fld('cg', 'Grain', '<select id="cg">' + ui.opts(grains.map((g) => [g.id, g.name]), '', 'All grains') + '</select>') +
      ui.fld('cp', 'Party', '<select id="cp">' + ui.opts(parties.map((p) => [p.id, p.name]), '', 'All parties') + '</select>') +
      (type === 'DIRECT' ? '' : ui.fld('cd', 'Godown', '<select id="cd">' + ui.opts(godowns.map((g) => [g.id, g.name]), '', 'All godowns') + '</select>')) +
      ui.fld('ck', 'Truck', '<select id="ck">' + ui.opts(trucks.map((x) => [x.number, x.number]), '', 'All trucks') + '</select>') +
      ui.fld('cf', 'From date', '<input id="cf" type="date">') + ui.fld('ct', 'To date', '<input id="ct" type="date">') +
      ui.fld('cs', 'Sort by', '<select id="cs">' + ui.opts([['new', 'Newest first'], ['old', 'Oldest first'], ['hi', 'Amount: high to low'], ['lo', 'Amount: low to high']], 'new') + '</select>') +
      '<div class="field filter-clear"><button type="button" class="btn btn-ghost" id="cclear">Clear</button></div></div></div>' +
      '<div class="ecards" id="ecards"></div><div class="center more-wrap" id="eMore"></div>';
    const $ = (id) => el.querySelector('#' + id);
    const map = { cq: 'q', cg: 'grain', cp: 'party', cd: 'godown', ck: 'truck', cf: 'from', ct: 'to', cs: 'sort' };
    function active() { return ['q', 'grain', 'party', 'godown', 'truck', 'from', 'to'].filter((k) => st[k]).length; }
    function draw() {
      let rows = T.query(Object.assign({ type }, st));
      const cmp = { new: (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt), old: (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt), hi: (a, b) => T.amountOf(b) - T.amountOf(a), lo: (a, b) => T.amountOf(a) - T.amountOf(b) }[st.sort];
      rows = rows.slice().sort(cmp);
      const total = rows.reduce((a, t) => a + T.amountOf(t), 0);
      $('fSummary').textContent = rows.length + (rows.length === 1 ? ' entry' : ' entries') + ' · ' + U.money(total);
      const n = active(), badge = $('fCount'); badge.hidden = !n; badge.textContent = n;
      const shown = rows.slice(0, st.limit);
      $('ecards').innerHTML = shown.length ? shown.map((t) => {
        const p = T.profit(t);
        const rate = t.type === 'DIRECT' ? U.moneyPlain(t.rate) + ' → ' + U.moneyPlain(t.sellRate) : U.moneyPlain(t.rate);
        return '<article class="ecard e-' + t.type.toLowerCase() + '"><div class="ec-top"><a class="link ec-id" href="javascript:void(0)" data-view="' + esc(t.id) + '">' + esc(t.id) + '</a><span class="muted small">' + U.fmtDate(t.date) + '</span></div>' +
          '<div class="ec-party">' + T.partyHTML(t) + '</div>' +
          '<div class="ec-grain">' + esc(GL.name.grain(t.grainId)) + (t.quality ? ' · ' + esc(t.quality) : '') + (t.godownId ? ' · ' + esc(GL.name.godown(t.godownId)) : '') + (t.truckNo ? ' · ' + esc(t.truckNo) : '') + '</div>' +
          '<div class="ec-nums"><span><b>' + U.n(t.bags) + '</b> bags</span><span><b>' + U.n(t.net) + '</b> kg</span><span>₹<b>' + rate + '</b>/kg</span></div>' +
          '<div class="ec-foot"><div class="ec-amt">' + U.money(T.amountOf(t)) + (p ? '<small class="' + (p.net < 0 ? 'neg' : 'pos') + '">Profit ' + U.money(p.net) + '</small>' : '') + '</div>' +
          '<div class="ec-actions"><button class="btn btn-xs btn-ghost" data-view="' + esc(t.id) + '">View</button><button class="btn btn-xs btn-ghost" data-edit="' + esc(t.id) + '">Edit</button><button class="btn btn-xs btn-ghost" data-bill="' + esc(t.id) + '">Print</button>' + (counts[t.id] ? '<button class="btn btn-xs btn-ghost" data-files="' + esc(t.id) + '">Files ' + counts[t.id] + '</button>' : '') + '<button class="btn btn-xs btn-ghost danger" data-del="' + esc(t.id) + '">Delete</button></div></div></article>';
      }).join('') : '<div class="empty ecards-empty">' + (db.get('transactions').some((t) => t.type === type) ? 'No entries match your search.' : 'No entries yet. Tap the + button to add the first one.') + '</div>';
      $('eMore').innerHTML = rows.length > st.limit ? '<button class="btn btn-ghost" id="eMoreBtn">Show ' + Math.min(24, rows.length - st.limit) + ' more (' + (rows.length - st.limit) + ' older)</button>' : '';
      const mb = $('eMoreBtn'); if (mb) mb.onclick = () => { st.limit += 24; draw(); };
    }
    draw();
    F.counts().then((c) => { counts = c; draw(); });
    $('fToggle').onclick = () => { const p = $('fPanel'); p.hidden = !p.hidden; $('fToggle').setAttribute('aria-expanded', String(!p.hidden)); if (!p.hidden) $('cq').focus(); };
    Object.keys(map).forEach((id) => { const x = $(id); if (!x) return; x.addEventListener(x.tagName === 'SELECT' || x.type === 'date' ? 'change' : 'input', () => { st[map[id]] = x.value; st.limit = 24; draw(); }); });
    $('cclear').onclick = () => { Object.keys(map).forEach((id) => { const x = $(id); if (x) x.value = id === 'cs' ? 'new' : ''; }); Object.assign(st, { q: '', grain: '', party: '', godown: '', truck: '', from: '', to: '', sort: 'new', limit: 24 }); draw(); };
    el.addEventListener('click', async (e) => {
      const vw = e.target.closest('[data-view]'), ed = e.target.closest('[data-edit]'), bl = e.target.closest('[data-bill]'), fl = e.target.closest('[data-files]'), dl = e.target.closest('[data-del]');
      if (vw) T.view(vw.dataset.view, draw);
      if (ed) { const t = GL.by('transactions', ed.dataset.edit); closeModals(); location.hash = '#/' + T.pageOf[t.type] + '?edit=' + t.id; }
      if (bl) GL.billing.open(bl.dataset.bill);
      if (fl) ui.downloadAllFiles(fl.dataset.files);
      if (dl && (await T.remove(dl.dataset.del))) { F.counts().then((c) => { counts = c; draw(); }); draw(); }
    });
  };

  /* ---------------- detail view ---------------- */
  T.view = (id, onChange) => {
    const t = GL.by('transactions', id);
    if (!t) return;
    const kv = (l, v) => '<div class="kv"><span>' + l + '</span><strong>' + v + '</strong></div>';
    const p = T.profit(t);
    let h = '<div class="detail-grid">' + kv('Transaction ID', esc(t.id)) + kv('Date', U.fmtDate(t.date)) + kv('Category', T.label[t.type]) + kv('Grain', esc(GL.name.grain(t.grainId)) + ' · ' + esc(t.quality || '')) +
      (t.type === 'DIRECT' ? kv('Seller', esc(GL.name.party(t.sellerId))) + kv('Buyer', esc(GL.name.party(t.buyerId))) : kv(t.type === 'INWARD' ? 'Seller / supplier' : 'Buyer / customer', esc(GL.name.party(t.partyId))) + kv(t.type === 'INWARD' ? 'Destination godown' : 'Source godown', esc(GL.name.godown(t.godownId)))) +
      kv('Bags', U.n(t.bags)) + (t.type === 'DIRECT' ? '' : kv('Gross / tare / deduction (kg)', U.n(t.gross) + ' / ' + U.n(t.tare) + ' / ' + U.n(t.deduct))) + kv('Net weight', U.n(t.net) + ' kg') +
      (t.type === 'DIRECT' ? kv('Purchase rate', U.money(t.rate) + ' / kg') + kv('Selling rate', U.money(t.sellRate) + ' / kg') + kv('Purchase amount', U.money(t.purchaseAmount)) + kv('Sales amount', U.money(t.salesAmount)) : kv('Rate', U.money(t.rate) + ' / kg') + kv(t.type === 'INWARD' ? 'Purchase amount' : 'Sales amount', U.money(t.amount))) +
      kv('Truck', esc(t.truckNo || '—')) + kv('Driver', esc((t.driver || '—') + (t.driverMobile ? ' · ' + t.driverMobile : ''))) +
      kv('Freight', U.money(t.freight)) + kv('Loading', U.money(t.loading)) + (t.type === 'INWARD' ? kv('Unloading', U.money(t.unloading)) : '') + kv('Mandi fee / tax', U.money(t.mandi)) + kv('Commission', U.money(t.commission)) + kv('Other expenses', U.money(t.other)) + kv('Total expenses', U.money(T.expenses(t))) + '</div>';
    if (t.type === 'INWARD') h += '<div class="note-box">Landed cost: <strong>' + U.money(U.num(t.amount) + T.expenses(t)) + '</strong> (purchase amount + expenses). This cost goes into the godown\'s average cost.</div>';
    if (p) h += '<div class="note-box ' + (p.net < 0 ? 'loss' : 'gain') + '">' + (t.type === 'OUTWARD' ? 'Revenue ' + U.money(p.revenue) + ' − cost of grain (weighted average) ' + U.money(p.cost) + ' − expenses ' + U.money(p.exp) : 'Sales ' + U.money(p.revenue) + ' − purchase ' + U.money(p.cost) + ' = gross margin ' + U.money(p.gross) + ', less expenses ' + U.money(p.exp)) + ' = <strong>net profit ' + U.money(p.net) + '</strong></div>';
    if (t.remarks) h += '<p><span class="muted">Remarks:</span> ' + esc(t.remarks) + '</p>';
    h += '<h3 class="sect">Attachments</h3><div id="vAtt"></div><p class="muted small">Created ' + U.fmtTs(t.createdAt) + (t.updatedAt && t.updatedAt !== t.createdAt ? ' · Last edited ' + U.fmtTs(t.updatedAt) : '') + '</p>';
    const hm = ui.modal({
      title: T.label[t.type] + ' · ' + t.id, size: 'lg', body: h,
      buttons: [
        { label: 'Edit history', cls: 'btn-ghost', close: false, onClick: () => T.showHistory(t.id) },
        { label: 'Print / PDF', cls: 'btn-ghost', close: false, onClick: () => GL.billing.open(t.id) },
        { label: 'Edit', cls: 'btn-ghost', onClick: () => { closeModals(); location.hash = '#/' + T.pageOf[t.type] + '?edit=' + t.id; return false; } },
        { label: 'Delete', cls: 'btn-danger', close: false, onClick: async (m) => { if (await T.remove(t.id)) { m.close(); if (onChange) onChange(); document.dispatchEvent(new CustomEvent('gl:changed')); } } },
        { label: 'Close', cls: 'btn-primary' }
      ]
    });
    ui.attachmentList(t.id, hm.body.querySelector('#vAtt'));
  };

  /* ---------------- All Transactions page ---------------- */
  GL.pages.transactions = (el, params) => {
    el.innerHTML = '<div class="page-head"><div><h1>All Transactions</h1><p class="muted">Every inward, outward and direct trade entry. Click a column heading to sort.</p></div><div class="head-actions"><button class="btn btn-ghost" id="btnHist">Edit history</button></div></div><div class="card" id="txList"></div>';
    T.renderList(el.querySelector('#txList'), { q: params.q || '', initType: params.type || '', party: params.party || '', truck: params.truck || '' });
    el.querySelector('#btnHist').onclick = () => T.showHistory();
  };
})();
