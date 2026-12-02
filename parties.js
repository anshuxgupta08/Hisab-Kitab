/* GrainLedger - parties.js : suppliers, buyers, millers, stockists and brokers */
(function () {
  'use strict';
  const GL = window.GL, U = GL.util, db = GL.db, esc = U.esc, ui = GL.ui;
  const P = (GL.parties = {});
  P.ROLES = ['Supplier', 'Buyer', 'Miller', 'Stockist', 'Broker', 'Other'];

  P.byId = (id) => GL.by('parties', id);
  P.find = (name) => { const n = U.norm(name); return db.get('parties').find((p) => U.norm(p.name) === n); };
  /** Finds a party by name or creates it (not saved until the caller commits 'parties'). */
  P.ensure = (name, role) => {
    name = String(name || '').trim().replace(/\s+/g, ' ');
    if (!name) return null;
    let p = P.find(name);
    if (!p) {
      p = { id: U.uid('P'), name, mobile: '', address: '', gstin: '', roles: role ? [role] : [], remarks: '', createdAt: Date.now() };
      db.get('parties').push(p);
    } else if (role && !(p.roles || []).includes(role)) {
      p.roles = (p.roles || []).concat(role);
    }
    return p;
  };
  P.totals = (id) => {
    const r = { buy: 0, sell: 0, buyKg: 0, sellKg: 0, count: 0 };
    db.get('transactions').forEach((t) => {
      if (t.type === 'INWARD' && t.partyId === id) { r.buy += t.amount; r.buyKg += t.net; r.count++; }
      else if (t.type === 'OUTWARD' && t.partyId === id) { r.sell += t.amount; r.sellKg += t.net; r.count++; }
      else if (t.type === 'DIRECT') {
        if (t.sellerId === id) { r.buy += t.purchaseAmount; r.buyKg += t.net; r.count++; }
        if (t.buyerId === id) { r.sell += t.salesAmount; r.sellKg += t.net; r.count++; }
      }
    });
    return r;
  };

  P.editor = (id, onSaved) => {
    const p = id ? P.byId(id) : { name: '', mobile: '', address: '', gstin: '', roles: [], remarks: '' };
    const roles = P.ROLES.map((r) => '<label class="check"><input type="checkbox" name="roles" value="' + r + '"' + ((p.roles || []).includes(r) ? ' checked' : '') + '> ' + r + '</label>').join('');
    const h = ui.modal({
      title: id ? 'Edit party' : 'Add party',
      body: '<form class="form-grid" novalidate>' +
        ui.fld('pName', 'Party name', '<input id="pName" value="' + esc(p.name) + '" autocomplete="off">', { req: 1, cls: 'span2' }) +
        ui.fld('pMobile', 'Mobile number', '<input id="pMobile" type="tel" inputmode="tel" value="' + esc(p.mobile) + '">') +
        ui.fld('pGstin', 'GSTIN', '<input id="pGstin" value="' + esc(p.gstin) + '" maxlength="15" style="text-transform:uppercase">') +
        ui.fld('pAddr', 'Address', '<textarea id="pAddr" rows="2">' + esc(p.address) + '</textarea>', { cls: 'span2' }) +
        ui.fld('pOpen', 'Opening balance (₹)', '<input id="pOpen" type="number" min="0" step="any" inputmode="decimal" value="' + esc(p.opening || '') + '">', { hint: 'Old dues from before you started using GrainLedger.' }) +
        ui.fld('pOpenT', 'Opening balance is', '<select id="pOpenT">' + ui.opts([['RECEIVE', 'To receive from party'], ['PAY', 'To pay to party']], p.openType || 'RECEIVE') + '</select>') +
        '<div class="field span2"><label>Party category (a party can have more than one)</label><div class="checks">' + roles + '</div></div>' +
        ui.fld('pRem', 'Remarks', '<input id="pRem" value="' + esc(p.remarks || '') + '">', { cls: 'span2' }) +
        '<div class="form-error span2" id="pErr"></div></form>',
      buttons: [{ label: 'Cancel', cls: 'btn-ghost' }, {
        label: 'Save party', cls: 'btn-primary', onClick: () => {
          const v = (k) => h.body.querySelector('#' + k).value.trim();
          const err = (m) => { h.body.querySelector('#pErr').textContent = m; return false; };
          if (!v('pName')) return err('Enter the party name.');
          if (db.get('parties').some((x) => x.id !== id && U.norm(x.name) === U.norm(v('pName')))) return err('A party with this name already exists.');
          if (v('pMobile') && !U.isMobile(v('pMobile'))) return err('Enter a valid mobile number.');
          if (v('pGstin') && !U.isGstin(v('pGstin'))) return err('GSTIN looks incorrect. It has 15 characters, for example 09ABCDE1234F1Z5.');
          const sel = Array.from(h.body.querySelectorAll('input[name=roles]:checked')).map((x) => x.value);
          if (U.num(v('pOpen')) < 0) return err('Opening balance cannot be negative.');
          const data = { name: v('pName'), mobile: v('pMobile'), gstin: v('pGstin').toUpperCase(), address: v('pAddr'), roles: sel, remarks: v('pRem'), opening: U.num(v('pOpen')), openType: v('pOpenT') };
          if (id) Object.assign(p, data); else db.get('parties').push(Object.assign({ id: U.uid('P'), createdAt: Date.now() }, data));
          if (!db.commit(['parties'])) return err('Could not save: browser storage is full or blocked.');
          ui.toast('Party saved');
          if (onSaved) onSaved();
        }
      }]
    });
  };

  /** Full accounting ledger of one party: goods, returns and payments in date order with a running balance.
   *  Debit = party owes us more (we sold, or we paid). Credit = we owe the party more (we bought, or they paid). */
  P.ledgerEntries = (id) => {
    const p = P.byId(id), ev = [];
    const goods = (t, side, amount, rate) => ev.push({ kind: 'GOODS', date: t.date, at: t.createdAt || 0, id: t.id, link: '#/transactions?q=' + t.id, label: (side === 'SOLD' ? 'Sold ' : 'Bought ') + GL.name.grain(t.grainId) + (t.quality ? ' (' + t.quality + ')' : ''), kg: U.num(t.net), bags: U.num(t.bags), rate: U.num(rate), dr: side === 'SOLD' ? amount : 0, cr: side === 'BOUGHT' ? amount : 0, tag: t.type });
    db.get('transactions').forEach((t) => {
      if (t.type === 'INWARD' && t.partyId === id) goods(t, 'BOUGHT', t.amount, t.rate);
      else if (t.type === 'OUTWARD' && t.partyId === id) goods(t, 'SOLD', t.amount, t.rate);
      else if (t.type === 'DIRECT') { if (t.sellerId === id) goods(t, 'BOUGHT', t.purchaseAmount, t.rate); if (t.buyerId === id) goods(t, 'SOLD', t.salesAmount, t.sellRate); }
    });
    db.get('returns').forEach((r) => { if (r.partyId !== id) return; const sale = r.kind === 'SALE_RETURN'; ev.push({ kind: 'RETURN', date: r.date, at: r.createdAt || 0, id: r.id, link: '#/returns', label: (sale ? 'Sales return ' : 'Purchase return ') + GL.name.grain(r.grainId), kg: U.num(r.kg), bags: U.num(r.bags), rate: U.num(r.rate), dr: sale ? 0 : r.amount, cr: sale ? r.amount : 0, tag: r.kind }); });
    db.get('vouchers').forEach((v) => { if (v.partyId !== id) return; const rec = v.type === 'PAY_IN'; ev.push({ kind: 'PAYMENT', date: v.date, at: v.createdAt || 0, id: v.id, link: '#/payments?tab=entries', label: (rec ? 'Received' : 'Paid') + ' · ' + [v.mode, GL.acc.accName(v.accountId), v.ref].filter(Boolean).join(' · '), kg: 0, bags: 0, rate: 0, dr: rec ? 0 : v.amount, cr: rec ? v.amount : 0, tag: v.type }); });
    ev.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.at - b.at));
    const opening = (p && p.openType === 'PAY' ? -1 : 1) * U.num(p && p.opening);
    let bal = opening;
    ev.forEach((e) => { bal += U.num(e.dr) - U.num(e.cr); e.bal = U.r2(bal); });
    return { opening: U.r2(opening), rows: ev, closing: U.r2(bal) };
  };
  const balCell = (b) => (Math.abs(b) < 0.005 ? '0.00' : U.moneyPlain(Math.abs(b)) + (b > 0 ? ' Dr' : ' Cr'));

  GL.pages.ledger = (el, params) => {
    const p = P.byId(params.party);
    if (!p) { el.innerHTML = '<div class="card empty">This party was not found. <a href="#/parties">Back to parties</a></div>'; return; }
    const st = { from: '', to: '', kind: '' };
    el.innerHTML = '<div class="page-head"><div><h1>' + esc(p.name) + ' <span class="muted ledger-tag">Ledger</span></h1><p class="muted">' + (p.roles || []).map((r) => '<span class="chip">' + esc(r) + '</span>').join(' ') + ' ' + esc([p.mobile, p.gstin, p.address].filter(Boolean).join(' · ')) + '</p></div>' +
      '<div class="head-actions"><a class="btn btn-ghost" href="#/parties">← Parties</a><button class="btn btn-primary" id="lgRc">Receive money</button><button class="btn btn-ghost" id="lgPay">Pay money</button><button class="btn btn-ghost" id="lgEdit">Edit party</button><button class="btn btn-ghost" id="lgXls">Excel</button><button class="btn btn-ghost" id="lgPrint">Print</button></div></div>' +
      '<div class="stats" id="lgStats"></div>' +
      '<div class="card"><div class="filters no-print">' + ui.fld('lgF', 'From date', '<input id="lgF" type="date">') + ui.fld('lgT', 'To date', '<input id="lgT" type="date">') +
      ui.fld('lgK', 'Show', '<select id="lgK">' + ui.opts([['GOODS', 'Goods (bills)'], ['PAYMENT', 'Payments'], ['RETURN', 'Returns']], '', 'Everything') + '</select>') + '</div>' +
      '<div class="table-wrap"><table class="t cards-m" id="lgT2"></table></div><p class="muted small">Dr: party owes you more (you sold, or you paid). Cr: you owe the party more (you bought, or they paid). Balance Dr means to receive, Cr means to pay.</p></div>';
    let cur = null, view = [];
    function draw() {
      const L = P.ledgerEntries(p.id), b = GL.acc.bal(p.id);
      let bf = L.opening; const rows = [];
      L.rows.forEach((e) => { if (st.from && e.date < st.from) { bf = e.bal; return; } if (st.to && e.date > st.to) return; if (st.kind && e.kind !== st.kind) return; rows.push(e); });
      cur = L; view = rows;
      el.querySelector('#lgStats').innerHTML =
        '<div class="stat ' + (b.net > 0.005 ? 'gain' : b.net < -0.005 ? 'loss' : '') + '"><div class="stat-l">Balance</div><div class="stat-v">' + (Math.abs(b.net) < 0.005 ? 'Settled' : U.money(Math.abs(b.net))) + '</div><div class="stat-s">' + (b.net > 0.005 ? 'To receive from party' : b.net < -0.005 ? 'To pay to party' : 'Nothing due') + '</div></div>' +
        '<div class="stat"><div class="stat-l">Sold to party</div><div class="stat-v">' + U.money(b.sold) + '</div><div class="stat-s">after sales returns</div></div>' +
        '<div class="stat"><div class="stat-l">Bought from party</div><div class="stat-v">' + U.money(b.bought) + '</div><div class="stat-s">after purchase returns</div></div>' +
        '<div class="stat"><div class="stat-l">Received / Paid</div><div class="stat-v">' + U.money(b.recv) + '</div><div class="stat-s">paid ' + U.money(b.paid) + '</div></div>';
      const showBf = (st.from && !st.kind) || Math.abs(L.opening) > 0.004;
      el.querySelector('#lgT2').innerHTML = '<thead><tr><th>Date</th><th>Entry</th><th>Particulars</th><th class="num">Qty (kg)</th><th class="num">Rate / kg</th><th class="num">Debit (Dr)</th><th class="num">Credit (Cr)</th><th class="num">Balance</th></tr></thead><tbody>' +
        (showBf && !st.kind ? '<tr class="row-open"><td colspan="7" data-label="">' + (st.from ? 'Brought forward on ' + U.fmtDate(st.from) : 'Opening balance') + '</td><td class="num" data-label="Balance">' + balCell(st.from ? bf : L.opening) + '</td></tr>' : '') +
        (rows.length ? rows.map((e) => '<tr><td data-label="Date">' + U.fmtDate(e.date) + '</td><td data-label="Entry"><a class="link" href="' + esc(e.link) + '">' + esc(e.id) + '</a></td><td data-label="Particulars">' + esc(e.label) + '</td><td class="num" data-label="Qty">' + (e.kg ? U.n(e.kg) : '') + '</td><td class="num" data-label="Rate">' + (e.rate ? U.moneyPlain(e.rate) : '') + '</td><td class="num" data-label="Debit">' + (e.dr ? U.moneyPlain(e.dr) : '') + '</td><td class="num" data-label="Credit">' + (e.cr ? U.moneyPlain(e.cr) : '') + '</td><td class="num" data-label="Balance">' + balCell(e.bal) + '</td></tr>').join('') : '<tr><td colspan="8" class="empty">No entries. Pick this name in a bill, payment or return and it appears here.</td></tr>') +
        '</tbody>' + (rows.length ? '<tfoot><tr><td colspan="5">Total</td><td class="num">' + U.moneyPlain(rows.reduce((a, e) => a + U.num(e.dr), 0)) + '</td><td class="num">' + U.moneyPlain(rows.reduce((a, e) => a + U.num(e.cr), 0)) + '</td><td class="num">' + balCell(L.closing) + '</td></tr></tfoot>' : '');
    }
    draw();
    [['lgF', 'from'], ['lgT', 'to'], ['lgK', 'kind']].forEach(([id, k]) => el.querySelector('#' + id).addEventListener('change', (e) => { st[k] = e.target.value; draw(); }));
    const reopen = () => { GL.acc.closeTop(); GL.pages.ledger(el, params); };
    el.querySelector('#lgRc').onclick = () => { const b = GL.acc.bal(p.id); GL.acc.voucherDialog({ type: 'PAY_IN', partyId: p.id, amount: b.net > 0 ? b.net : '', onSaved: reopen }); };
    el.querySelector('#lgPay').onclick = () => { const b = GL.acc.bal(p.id); GL.acc.voucherDialog({ type: 'PAY_OUT', partyId: p.id, amount: b.net < 0 ? -b.net : '', onSaved: reopen }); };
    el.querySelector('#lgEdit').onclick = () => P.editor(p.id, reopen);
    el.querySelector('#lgPrint').onclick = () => {
      document.body.classList.add('print-ledger');
      const done = () => { document.body.classList.remove('print-ledger'); window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done); setTimeout(() => window.print(), 50); setTimeout(done, 60000);
    };
    el.querySelector('#lgXls').onclick = async () => {
      try {
        if (!window.ExcelJS) throw new Error('The Excel library did not load.');
        const wb = new window.ExcelJS.Workbook(); const ws = wb.addWorksheet('Ledger');
        const co = db.get('company') || {};
        ws.getCell('A1').value = co.name || 'GrainLedger'; ws.getCell('A1').font = { bold: true, size: 14 };
        ws.getCell('A2').value = 'Party ledger: ' + p.name; ws.getCell('A2').font = { bold: true };
        ws.getCell('A3').value = [p.mobile, p.gstin, p.address].filter(Boolean).join(' | ');
        const head = ['Date', 'Entry', 'Particulars', 'Qty (kg)', 'Rate / kg', 'Debit (Dr)', 'Credit (Cr)', 'Balance (+ Dr / - Cr)'];
        const hr = ws.getRow(5); head.forEach((h, i) => { const c = hr.getCell(i + 1); c.value = h; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4D2E' } }; });
        let r0 = 6;
        const op = ws.getRow(r0++); op.getCell(1).value = 'Opening balance'; op.getCell(8).value = cur.opening; op.getCell(8).numFmt = '#,##0.00'; op.font = { italic: true };
        view.forEach((e) => {
          const row = ws.getRow(r0++), dp = e.date.split('-').map(Number);
          [new Date(Date.UTC(dp[0], dp[1] - 1, dp[2])), e.id, e.label, e.kg || null, e.rate || null, e.dr || null, e.cr || null, e.bal].forEach((v, k) => { const c = row.getCell(k + 1); c.value = v; if (k === 0) c.numFmt = 'dd-mmm-yyyy'; else if (k >= 3 && typeof v === 'number') c.numFmt = '#,##0.00'; });
        });
        const tr = ws.getRow(r0); tr.getCell(1).value = 'Total'; tr.getCell(6).value = view.reduce((a, e) => a + U.num(e.dr), 0); tr.getCell(7).value = view.reduce((a, e) => a + U.num(e.cr), 0); tr.getCell(8).value = cur.closing; tr.font = { bold: true }; [6, 7, 8].forEach((k) => { tr.getCell(k).numFmt = '#,##0.00'; });
        [12, 16, 40, 12, 12, 14, 14, 18].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
        const buf = await wb.xlsx.writeBuffer();
        ui.saveBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'Ledger_' + p.name.replace(/[^A-Za-z0-9]+/g, '_') + '_' + U.today() + '.xlsx');
      } catch (e) { ui.toast(e.message, 'err'); }
    };
  };

  GL.pages.parties = (el) => {
    const st = { q: '', role: '' };
    el.innerHTML = '<div class="page-head"><div><h1>Parties</h1><p class="muted">Suppliers, buyers, millers, stockists and brokers. Parties are added automatically when you enter a new name in a transaction.</p></div><div class="head-actions"><button class="btn btn-primary" id="pAdd">Add party</button></div></div>' +
      '<div class="card"><div class="filters">' + ui.fld('pq', 'Search', '<input id="pq" type="search" placeholder="Name, mobile, GSTIN or address">') +
      ui.fld('pr', 'Category', '<select id="pr">' + ui.opts(P.ROLES, '', 'All categories') + '</select>') + '</div>' +
      '<div class="table-wrap"><table class="t cards-m" id="pT"></table></div></div>';
    function draw() {
      const q = U.norm(st.q);
      const list = db.get('parties').filter((p) => (!st.role || (p.roles || []).includes(st.role)) &&
        (!q || U.norm([p.name, p.mobile, p.gstin, p.address].join(' ')).includes(q))).sort((a, b) => a.name.localeCompare(b.name));
      el.querySelector('#pT').innerHTML = '<thead><tr><th>Party</th><th>Category</th><th>Mobile</th><th class="num">Entries</th><th>Balance</th><th></th></tr></thead><tbody>' +
        (list.length ? list.map((p) => {
          const t = P.totals(p.id);
          return '<tr><td data-label="Party"><a class="plink" href="#/ledger?party=' + esc(p.id) + '"><strong>' + esc(p.name) + '</strong></a><div class="muted small">' + esc(p.gstin || '') + '</div></td><td data-label="Category">' + ((p.roles || []).map((r) => '<span class="chip">' + esc(r) + '</span>').join(' ') || '<span class="muted">—</span>') + '</td><td data-label="Mobile">' + esc(p.mobile || '—') + '</td><td class="num" data-label="Entries">' + GL.acc.bal(p.id).count + '</td><td data-label="Balance">' + GL.acc.balText(GL.acc.bal(p.id).net) + '</td><td class="row-actions"><a class="btn btn-sm btn-primary" href="#/ledger?party=' + esc(p.id) + '">Ledger</a><button class="btn btn-sm btn-ghost" data-edit="' + esc(p.id) + '">Edit</button><button class="btn btn-sm btn-ghost" data-del="' + esc(p.id) + '">Delete</button></td></tr>';
        }).join('') : '<tr><td colspan="6" class="empty">No parties found.</td></tr>') + '</tbody>';
    }
    draw();
    el.querySelector('#pq').addEventListener('input', (e) => { st.q = e.target.value; draw(); });
    el.querySelector('#pr').addEventListener('change', (e) => { st.role = e.target.value; draw(); });
    el.querySelector('#pAdd').onclick = () => P.editor(null, () => { GL.$('.modal-backdrop:last-of-type [data-close]') && 0; closeTop(); draw(); });
    function closeTop() { const b = document.querySelectorAll('.modal-backdrop'); if (b.length) b[b.length - 1].querySelector('[data-close]').click(); }
    el.addEventListener('click', async (e) => {
      const ed = e.target.closest('[data-edit]'), del = e.target.closest('[data-del]');
      if (ed) P.editor(ed.dataset.edit, () => { closeTop(); draw(); });
      if (del) {
        const id = del.dataset.del;
        if (P.totals(id).count || GL.acc.bal(id).count || db.get('vouchers').some((x) => x.partyId === id)) { ui.alert('Cannot delete', 'This party has bills, payments or returns. Parties with records cannot be deleted.'); return; }
        if (!(await ui.confirm({ title: 'Delete party', message: 'Delete ' + GL.name.party(id) + '?', okText: 'Delete', danger: true }))) return;
        db.set('parties', db.get('parties').filter((x) => x.id !== id));
        db.commit(['parties']); ui.toast('Party deleted'); draw();
      }
    });
  };
})();
