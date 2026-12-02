/* GrainLedger - finance.js : Profit & Loss, financial position, GST summary */
(function () {
  'use strict';
  const GL = window.GL, U = GL.util, db = GL.db, esc = U.esc, ui = GL.ui, T = GL.tx, INV = GL.inv, R = GL.reports, A = GL.acc;
  const F = (GL.finance = {});
  const inRange = (d, from, to) => (!from || d >= from) && (!to || d <= to);

  /** Full profit and loss for a period. Net profit = trading profit - general expenses + other income. */
  R.fullSummary = (from, to) => {
    const txns = T.query({ from: from || '', to: to || '' });
    const s = R.summary(txns);
    const cogs = INV.state().cogs || {};
    let saleRet = 0, saleRetLoss = 0, purRet = 0, purRetGain = 0;
    db.get('returns').forEach((r) => {
      if (!inRange(r.date, from, to)) return;
      if (r.kind === 'SALE_RETURN') { saleRet += U.num(r.amount); saleRetLoss += U.num(r.amount) - U.num(r.cost); }
      else { purRet += U.num(r.amount); purRetGain += U.num(r.amount) - U.num(cogs[r.id]); }
    });
    const exp = {}; let totalExp = 0, otherInc = 0;
    db.get('vouchers').forEach((v) => {
      if (!inRange(v.date, from, to)) return;
      if (v.type === 'EXPENSE') { const c = v.category || 'Other'; exp[c] = U.r2((exp[c] || 0) + U.num(v.amount)); totalExp += U.num(v.amount); }
      else if (v.type === 'IN_OTHER' && v.category === 'Other income') otherInc += U.num(v.amount);
    });
    const trading = U.r2(s.profit - saleRetLoss + purRetGain);
    return Object.assign({}, s, {
      saleReturn: U.r2(saleRet), purchaseReturn: U.r2(purRet), saleReturnLoss: U.r2(saleRetLoss), purchaseReturnGain: U.r2(purRetGain),
      netSales: U.r2(s.sales - saleRet), netPurchase: U.r2(s.purchase - purRet), tradingProfit: trading,
      generalExpenses: exp, totalExpenses: U.r2(totalExp), otherIncome: U.r2(otherInc), net: U.r2(trading - totalExp + otherInc), txnCount: txns.length
    });
  };

  /** Assets and liabilities as of today. */
  F.position = () => {
    const accounts = db.get('accounts').map((a) => ({ name: a.name, type: a.type, bal: A.balance(a.id) }));
    const cash = U.r2(accounts.reduce((x, a) => x + a.bal, 0));
    const stock = U.r2(INV.totals({}).value);
    const t = A.totals();
    let loanIn = 0, loanOut = 0, cap = 0, draw = 0;
    db.get('vouchers').forEach((v) => {
      if (v.type === 'IN_OTHER' && v.category === 'Loan taken') loanIn += U.num(v.amount);
      if (v.type === 'OUT_OTHER' && v.category === 'Loan repaid') loanOut += U.num(v.amount);
      if (v.type === 'IN_OTHER' && v.category === 'Capital introduced') cap += U.num(v.amount);
      if (v.type === 'OUT_OTHER' && v.category === 'Drawings') draw += U.num(v.amount);
    });
    const loans = U.r2(loanIn - loanOut);
    const assets = U.r2(cash + stock + t.recv), liabilities = U.r2(t.pay + Math.max(0, loans));
    return { accounts, cash, stock, recv: t.recv, pay: t.pay, loans, capital: U.r2(cap), drawings: U.r2(draw), assets, liabilities, equity: U.r2(assets - liabilities), lifetimeProfit: R.fullSummary('', '').net };
  };

  /** Issued documents that carry GST. */
  F.gstRows = (from, to) => db.get('documents').filter((d) => (d.docType === 'SALES' || d.docType === 'PURCHASE') && inRange(d.date, from, to)).map((d) => {
    const m = d.model, g = m.gst || {};
    const party = d.docType === 'SALES' ? m.to : m.from;
    return { no: d.no, date: d.date, type: d.docType, party: party.name, gstin: party.gstin || '', taxable: U.num(m.taxable), cgst: U.num(g.cgst), sgst: U.num(g.sgst), igst: U.num(g.igst), tax: U.num(g.total) };
  }).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.no < b.no ? -1 : 1));

  const row = (l, v, cls) => '<tr class="' + (cls || '') + '"><td>' + l + '</td><td class="num">' + (typeof v === 'number' ? U.money(v) : v) + '</td></tr>';
  const fy = () => { const d = new Date(), y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; return { from: y + '-04-01', to: (y + 1) + '-03-31' }; };

  function plHTML(p) {
    let h = '<table class="t fin-t"><tbody>' + row('<strong>Trading</strong>', '', 'sec') +
      row('Sales (outward + direct trade)', p.sales) + (p.saleReturn ? row('Less: sales returns', -p.saleReturn) : '') + row('Net sales', p.netSales, 'sub') +
      row('Purchases (inward + direct trade)', p.purchase) + (p.purchaseReturn ? row('Less: purchase returns', -p.purchaseReturn) : '') + row('Net purchases', p.netPurchase, 'sub') +
      row('Profit on outward and direct sales', p.profit) + (p.saleReturnLoss ? row('Less: margin lost on sales returns', -p.saleReturnLoss) : '') + (p.purchaseReturnGain ? row('Add: gain on purchase returns', p.purchaseReturnGain) : '') +
      row('Trading profit', p.tradingProfit, 'sub') + row('<strong>Overheads</strong>', '', 'sec');
    const cats = Object.keys(p.generalExpenses).sort();
    h += cats.length ? cats.map((c) => row(esc(c), -p.generalExpenses[c])).join('') : row('<span class="muted">No general expenses in this period</span>', '');
    h += row('Total general expenses', -p.totalExpenses, 'sub') + row('Other income', p.otherIncome) + row('Net profit after overheads', p.net, 'grand ' + (p.net < 0 ? 'neg' : 'pos')) + '</tbody></table>' +
      '<p class="muted small">Profit is counted only on grain actually sold, at weighted average cost. Freight, loading, mandi fee and commission on inward are part of the stock cost; on sales they reduce profit. Unsold stock is not profit.</p>';
    return h;
  }
  function posHTML(x) {
    return '<div class="two-col"><div><table class="t fin-t"><thead><tr><th>Assets</th><th class="num">Amount</th></tr></thead><tbody>' +
      x.accounts.map((a) => row(esc(a.name) + ' <span class="muted small">(' + esc(a.type) + ')</span>', a.bal)).join('') + row('Cash and bank', x.cash, 'sub') +
      row('Stock in godowns (at cost)', x.stock) + row('Receivable from parties', x.recv) + row('Total assets', x.assets, 'grand') + '</tbody></table></div>' +
      '<div><table class="t fin-t"><thead><tr><th>Liabilities and owner</th><th class="num">Amount</th></tr></thead><tbody>' +
      row('Payable to parties', x.pay) + row('Loans outstanding', Math.max(0, x.loans)) + row('Total liabilities', x.liabilities, 'sub') +
      row('Owner\'s equity (assets - liabilities)', x.equity, 'grand') +
      row('<span class="muted small">of which capital introduced</span>', x.capital) + row('<span class="muted small">less drawings</span>', -x.drawings) + row('<span class="muted small">lifetime net profit</span>', x.lifetimeProfit) + '</tbody></table></div></div>' +
      '<p class="muted small">Equity also includes opening balances you entered, so it will not always equal capital + profit - drawings.</p>';
  }
  function gstHTML(rows) {
    const sum = (t, k) => U.r2(rows.filter((r) => r.type === t).reduce((a, r) => a + r[k], 0));
    const out = sum('SALES', 'tax'), inn = sum('PURCHASE', 'tax');
    return '<div class="stats three mini"><div class="stat"><div class="stat-l">Output tax (sales)</div><div class="stat-v">' + U.money(out) + '</div></div><div class="stat"><div class="stat-l">Input tax (purchases)</div><div class="stat-v">' + U.money(inn) + '</div></div><div class="stat"><div class="stat-l">' + (out - inn >= 0 ? 'Net GST payable' : 'Net GST credit') + '</div><div class="stat-v">' + U.money(Math.abs(out - inn)) + '</div></div></div>' +
      '<div class="table-wrap"><table class="t cards-m"><thead><tr><th>Doc no.</th><th>Date</th><th>Party</th><th>GSTIN</th><th class="num">Taxable</th><th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th><th class="num">Total tax</th></tr></thead><tbody>' +
      (rows.length ? rows.map((r) => '<tr><td data-l="Doc no.">' + esc(r.no) + '</td><td data-l="Date">' + U.fmtDate(r.date) + '</td><td data-l="Party">' + esc(r.party) + '</td><td data-l="GSTIN">' + esc(r.gstin || '—') + '</td><td class="num" data-l="Taxable">' + U.money(r.taxable) + '</td><td class="num" data-l="CGST">' + U.money(r.cgst) + '</td><td class="num" data-l="SGST">' + U.money(r.sgst) + '</td><td class="num" data-l="IGST">' + U.money(r.igst) + '</td><td class="num" data-l="Total tax">' + U.money(r.tax) + '</td></tr>').join('') : '<tr><td colspan="9" class="empty">No sales or purchase bills issued in this period.</td></tr>') +
      '</tbody></table></div><p class="muted small">Built from the bills you issued (Print on All Transactions). GST is shown only where you switched it on for the bill. Please confirm filing figures with your accountant.</p>';
  }

  F.workbook = (from, to) => {
    if (!window.ExcelJS) throw new Error('The Excel library did not load. Check that lib/exceljs.min.js exists.');
    const wb = new window.ExcelJS.Workbook();
    wb.creator = (db.get('company') || {}).name || 'GrainLedger'; wb.created = new Date();
    const head = (ws, t) => { ws.getRow(1).getCell(1).value = t; ws.getRow(1).getCell(1).font = { bold: true, size: 14, color: { argb: 'FF1F5F3A' } }; ws.getRow(2).getCell(1).value = (from || to) ? 'Period: ' + (from || '…') + ' to ' + (to || '…') : 'All dates'; };
    const money = (c) => { c.numFmt = '#,##0.00'; };
    const p = R.fullSummary(from, to);
    let ws = wb.addWorksheet('Profit and Loss'); head(ws, 'Profit and Loss'); ws.getColumn(1).width = 44; ws.getColumn(2).width = 18;
    let r = 4;
    const put = (l, v, b) => { const x = ws.getRow(r++); x.getCell(1).value = l; if (v !== undefined) { x.getCell(2).value = v; money(x.getCell(2)); } if (b) x.font = { bold: true }; };
    put('Sales', p.sales); put('Less: sales returns', -p.saleReturn); put('Net sales', p.netSales, 1);
    put('Purchases', p.purchase); put('Less: purchase returns', -p.purchaseReturn); put('Net purchases', p.netPurchase, 1);
    put('Profit on outward and direct sales', p.profit); put('Margin lost on sales returns', -p.saleReturnLoss); put('Gain on purchase returns', p.purchaseReturnGain); put('Trading profit', p.tradingProfit, 1);
    put('General expenses', undefined, 1); Object.keys(p.generalExpenses).sort().forEach((c) => put('   ' + c, -p.generalExpenses[c]));
    put('Total general expenses', -p.totalExpenses, 1); put('Other income', p.otherIncome); put('Net profit after overheads', p.net, 1);
    const x = F.position();
    ws = wb.addWorksheet('Financial Position'); head(ws, 'Financial position (as of today)'); ws.getColumn(1).width = 44; ws.getColumn(2).width = 18; r = 4;
    x.accounts.forEach((a) => put(a.name, a.bal)); put('Cash and bank', x.cash, 1); put('Stock at cost', x.stock); put('Receivable from parties', x.recv); put('Total assets', x.assets, 1);
    put('Payable to parties', x.pay); put('Loans outstanding', Math.max(0, x.loans)); put('Total liabilities', x.liabilities, 1); put('Owner\'s equity', x.equity, 1);
    const g = F.gstRows(from, to);
    ws = wb.addWorksheet('GST Summary'); head(ws, 'GST summary');
    const cols = [['Doc no.', 'no', 16], ['Date', 'date', 12], ['Type', 'type', 11], ['Party', 'party', 28], ['GSTIN', 'gstin', 18], ['Taxable', 'taxable', 14], ['CGST', 'cgst', 12], ['SGST', 'sgst', 12], ['IGST', 'igst', 12], ['Total tax', 'tax', 14]];
    cols.forEach((c, i) => { ws.getColumn(i + 1).width = c[2]; const h = ws.getRow(4).getCell(i + 1); h.value = c[0]; h.font = { bold: true }; });
    g.forEach((d, n) => cols.forEach((c, i) => { const cell = ws.getRow(5 + n).getCell(i + 1); cell.value = d[c[1]]; if (i >= 5) money(cell); }));
    return wb;
  };

  GL.pages.finance = (el, params) => {
    const y = fy();
    const st = { tab: ['pl', 'pos', 'gst'].includes(params.tab) ? params.tab : 'pl', from: y.from, to: y.to };
    el.innerHTML = '<div class="page-head"><div><h1>Profit &amp; Loss</h1><p class="muted">Real profit after all expenses, your financial position and GST.</p></div><div class="head-actions"><button class="btn btn-ghost" id="fX">Excel</button></div></div>' +
      '<div class="tabs"><button class="tab" data-tab="pl">Profit &amp; Loss</button><button class="tab" data-tab="pos">Position</button><button class="tab" data-tab="gst">GST</button></div>' +
      '<div class="card" id="fPer"><div class="filters">' + ui.fld('ff', 'From date', '<input id="ff" type="date" value="' + st.from + '">') + ui.fld('ft', 'To date', '<input id="ft" type="date" value="' + st.to + '">') + '</div>' +
      '<div class="quick-ranges"><span class="muted small">Quick range:</span>' + [['month', 'This month'], ['fy', 'This financial year'], ['all', 'All dates']].map((x) => '<button class="chip btn-chip" data-qr="' + x[0] + '">' + x[1] + '</button>').join('') + '</div></div><div class="card" id="fBody"></div>';
    const body = el.querySelector('#fBody');
    function draw() {
      el.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === st.tab));
      el.querySelector('#fPer').hidden = st.tab === 'pos';
      if (st.tab === 'pl') {
        const p = R.fullSummary(st.from, st.to);
        body.innerHTML = '<div class="stats three mini"><div class="stat"><div class="stat-l">Net sales</div><div class="stat-v">' + U.money(p.netSales) + '</div></div><div class="stat"><div class="stat-l">Trading profit</div><div class="stat-v">' + U.money(p.tradingProfit) + '</div></div><div class="stat"><div class="stat-l">Net profit after overheads</div><div class="stat-v ' + (p.net < 0 ? 'neg' : 'pos') + '">' + U.money(p.net) + '</div></div></div>' + plHTML(p);
      } else if (st.tab === 'pos') body.innerHTML = posHTML(F.position());
      else body.innerHTML = gstHTML(F.gstRows(st.from, st.to));
    }
    el.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { st.tab = b.dataset.tab; draw(); } };
    ['ff', 'ft'].forEach((id) => el.querySelector('#' + id).addEventListener('change', (e) => { st[id === 'ff' ? 'from' : 'to'] = e.target.value; draw(); }));
    el.querySelectorAll('[data-qr]').forEach((b) => b.onclick = () => {
      const k = b.dataset.qr; if (k === 'fy') Object.assign(st, fy()); else if (k === 'all') { st.from = ''; st.to = ''; } else { const r2 = U.range('month'); st.from = r2.from; st.to = r2.to; }
      el.querySelector('#ff').value = st.from; el.querySelector('#ft').value = st.to; draw();
    });
    el.querySelector('#fX').onclick = async () => { try { await R.save(F.workbook(st.from, st.to), 'GrainLedger_Finance_' + U.today() + '.xlsx'); ui.toast('Excel file downloaded'); } catch (e) { console.error(e); ui.toast(e.message || 'Could not create the Excel file', 'err'); } };
    draw();
  };
})();
