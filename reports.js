/* GrainLedger - reports.js : report builders, preview and Excel export (ExcelJS) */
(function () {
  'use strict';
  const GL = window.GL, U = GL.util, db = GL.db, esc = U.esc, ui = GL.ui, T = GL.tx, INV = GL.inv;
  const R = (GL.reports = {});

  /** Totals used by the dashboard and the profit report. Profit = outward profit (weighted average cost) + direct trade profit. */
  R.summary = (txns) => {
    const s = { purchase: 0, sales: 0, expenses: 0, profit: 0, inwardAmt: 0, outwardAmt: 0, directPurchase: 0, directSales: 0, inwardCount: 0, outwardCount: 0, directCount: 0, kgIn: 0, kgOut: 0, kgDirect: 0 };
    txns.forEach((t) => {
      s.expenses += T.expenses(t);
      if (t.type === 'INWARD') { s.inwardAmt += t.amount; s.inwardCount++; s.kgIn += t.net; }
      else if (t.type === 'OUTWARD') { s.outwardAmt += t.amount; s.outwardCount++; s.kgOut += t.net; s.profit += T.profit(t).net; }
      else { s.directPurchase += t.purchaseAmount; s.directSales += t.salesAmount; s.directCount++; s.kgDirect += t.net; s.profit += T.profit(t).net; }
    });
    s.purchase = s.inwardAmt + s.directPurchase;
    s.sales = s.outwardAmt + s.directSales;
    ['purchase', 'sales', 'expenses', 'profit'].forEach((k) => { s[k] = U.r2(s[k]); });
    return s;
  };

  const C = (k, h, t, sum) => ({ k, h, t: t || 'text', s: !!sum });
  const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1);
  const filt = (f) => T.query({ type: f.type, grain: f.grain, party: f.party, godown: f.godown, truck: f.truck, from: f.from, to: f.to });
  const txs = (f, types) => filt(f).filter((t) => types.includes(t.type)).sort(byDate);
  const gn = (id) => GL.name.grain(id);

  /* ---------- report definitions ---------- */
  const DEFS = {};
  DEFS.inward = {
    label: 'Daily inward report', sheet: 'Inward',
    build: (f) => ({
      cols: [C('id', 'Transaction ID'), C('date', 'Date', 'date'), C('grain', 'Grain'), C('quality', 'Quality'), C('party', 'Seller / supplier'), C('godown', 'Godown'), C('bags', 'Bags', 'num', 1), C('kg', 'Net weight (kg)', 'num', 1), C('rate', 'Rate / kg', 'money'), C('amount', 'Purchase amount', 'money', 1), C('freight', 'Freight', 'money', 1), C('loading', 'Loading', 'money', 1), C('unloading', 'Unloading', 'money', 1), C('mandi', 'Mandi fee', 'money', 1), C('commission', 'Commission', 'money', 1), C('other', 'Other', 'money', 1), C('deduct', 'Extra deduction (kg)', 'num', 1), C('landed', 'Landed cost', 'money', 1), C('truck', 'Truck'), C('remarks', 'Remarks')],
      rows: txs(f, ['INWARD']).map((t) => ({ id: t.id, date: t.date, grain: gn(t.grainId), quality: t.quality, party: GL.name.party(t.partyId), godown: GL.name.godown(t.godownId), bags: t.bags, kg: t.net, rate: t.rate, amount: t.amount, freight: U.num(t.freight), loading: U.num(t.loading), unloading: U.num(t.unloading), mandi: U.num(t.mandi), commission: U.num(t.commission), other: U.num(t.other), deduct: U.num(t.deduct), landed: U.r2(t.amount + T.expenses(t)), truck: t.truckNo, remarks: t.remarks }))
    })
  };
  DEFS.outward = {
    label: 'Daily outward report', sheet: 'Outward',
    build: (f) => ({
      cols: [C('id', 'Transaction ID'), C('date', 'Date', 'date'), C('grain', 'Grain'), C('quality', 'Quality'), C('party', 'Buyer / customer'), C('godown', 'Godown'), C('bags', 'Bags', 'num', 1), C('kg', 'Net weight (kg)', 'num', 1), C('rate', 'Rate / kg', 'money'), C('amount', 'Sales amount', 'money', 1), C('cost', 'Cost of grain (avg)', 'money', 1), C('freight', 'Freight', 'money', 1), C('loading', 'Loading', 'money', 1), C('mandi', 'Mandi fee', 'money', 1), C('commission', 'Commission', 'money', 1), C('other', 'Other', 'money', 1), C('net', 'Net profit', 'money', 1), C('truck', 'Truck'), C('remarks', 'Remarks')],
      rows: txs(f, ['OUTWARD']).map((t) => { const p = T.profit(t); return { id: t.id, date: t.date, grain: gn(t.grainId), quality: t.quality, party: GL.name.party(t.partyId), godown: GL.name.godown(t.godownId), bags: t.bags, kg: t.net, rate: t.rate, amount: t.amount, cost: U.r2(p.cost), freight: U.num(t.freight), loading: U.num(t.loading), mandi: U.num(t.mandi), commission: U.num(t.commission), other: U.num(t.other), net: p.net, truck: t.truckNo, remarks: t.remarks }; })
    })
  };
  DEFS.direct = {
    label: 'Direct Trade report', sheet: 'Direct Trade',
    build: (f) => ({
      cols: [C('id', 'Transaction ID'), C('date', 'Date', 'date'), C('grain', 'Grain'), C('quality', 'Quality'), C('seller', 'Seller'), C('buyer', 'Buyer'), C('bags', 'Bags', 'num', 1), C('kg', 'Net weight (kg)', 'num', 1), C('prate', 'Purchase rate', 'money'), C('srate', 'Selling rate', 'money'), C('pamt', 'Purchase amount', 'money', 1), C('samt', 'Sales amount', 'money', 1), C('gross', 'Gross margin', 'money', 1), C('freight', 'Freight', 'money', 1), C('loading', 'Loading', 'money', 1), C('mandi', 'Mandi fee', 'money', 1), C('commission', 'Commission', 'money', 1), C('other', 'Other', 'money', 1), C('net', 'Net profit', 'money', 1), C('truck', 'Truck'), C('remarks', 'Remarks')],
      rows: txs(f, ['DIRECT']).map((t) => { const p = T.profit(t); return { id: t.id, date: t.date, grain: gn(t.grainId), quality: t.quality, seller: GL.name.party(t.sellerId), buyer: GL.name.party(t.buyerId), bags: t.bags, kg: t.net, prate: t.rate, srate: t.sellRate, pamt: t.purchaseAmount, samt: t.salesAmount, gross: p.gross, freight: U.num(t.freight), loading: U.num(t.loading), mandi: U.num(t.mandi), commission: U.num(t.commission), other: U.num(t.other), net: p.net, truck: t.truckNo, remarks: t.remarks }; })
    })
  };
  function periodReport(len) {
    return (f) => {
      const g = {};
      txs(f, ['INWARD', 'OUTWARD', 'DIRECT']).forEach((t) => {
        const k = t.date.slice(0, len);
        const x = g[k] || (g[k] = { period: k, ic: 0, ik: 0, ia: 0, oc: 0, ok: 0, oa: 0, dc: 0, dk: 0, dp: 0, ds: 0, exp: 0, profit: 0 });
        x.exp += T.expenses(t);
        if (t.type === 'INWARD') { x.ic++; x.ik += t.net; x.ia += t.amount; }
        else if (t.type === 'OUTWARD') { x.oc++; x.ok += t.net; x.oa += t.amount; x.profit += T.profit(t).net; }
        else { x.dc++; x.dk += t.net; x.dp += t.purchaseAmount; x.ds += t.salesAmount; x.profit += T.profit(t).net; }
      });
      return {
        cols: [C('period', len === 7 ? 'Month' : 'Year'), C('ic', 'Inward entries', 'int', 1), C('ik', 'Inward kg', 'num', 1), C('ia', 'Purchase value', 'money', 1), C('oc', 'Outward entries', 'int', 1), C('ok', 'Outward kg', 'num', 1), C('oa', 'Sales value', 'money', 1), C('dc', 'Direct trades', 'int', 1), C('dk', 'Direct kg', 'num', 1), C('dp', 'Direct purchase', 'money', 1), C('ds', 'Direct sales', 'money', 1), C('exp', 'Expenses', 'money', 1), C('profit', 'Net profit', 'money', 1)],
        rows: Object.keys(g).sort().map((k) => g[k])
      };
    };
  }
  DEFS.monthly = { label: 'Monthly transaction report', sheet: 'Monthly', build: periodReport(7) };
  DEFS.yearly = { label: 'Yearly transaction report', sheet: 'Yearly', build: periodReport(4) };
  DEFS.grain = {
    label: 'Grain-wise report', sheet: 'Grain-wise',
    build: (f) => {
      const g = {};
      txs(f, ['INWARD', 'OUTWARD', 'DIRECT']).forEach((t) => {
        const x = g[t.grainId] || (g[t.grainId] = { grain: gn(t.grainId), ik: 0, ia: 0, ok: 0, oa: 0, dk: 0, ds: 0, profit: 0, stock: 0 });
        if (t.type === 'INWARD') { x.ik += t.net; x.ia += t.amount; }
        else if (t.type === 'OUTWARD') { x.ok += t.net; x.oa += t.amount; x.profit += T.profit(t).net; }
        else { x.dk += t.net; x.ds += t.salesAmount; x.profit += T.profit(t).net; }
      });
      INV.rows({ godownId: f.godown, grainId: f.grain }).forEach((r) => { if (g[r.grainId]) g[r.grainId].stock += r.kg; });
      return {
        cols: [C('grain', 'Grain'), C('ik', 'Purchased kg (inward)', 'num', 1), C('ia', 'Purchase value', 'money', 1), C('ok', 'Sold kg (outward)', 'num', 1), C('oa', 'Sales value', 'money', 1), C('dk', 'Direct trade kg', 'num', 1), C('ds', 'Direct sales', 'money', 1), C('profit', 'Net profit', 'money', 1), C('stock', 'Current stock kg', 'num', 1)],
        rows: Object.values(g).sort((a, b) => a.grain.localeCompare(b.grain))
      };
    }
  };
  function partyRows(f) {
    const g = {};
    const get = (id) => g[id] || (g[id] = { id, name: GL.name.party(id), buyQ: 0, buy: 0, sellQ: 0, sell: 0, n: 0 });
    txs(f, ['INWARD', 'OUTWARD', 'DIRECT']).forEach((t) => {
      if (t.type === 'INWARD') { const x = get(t.partyId); x.buy += t.amount; x.buyQ += t.net; x.n++; }
      else if (t.type === 'OUTWARD') { const x = get(t.partyId); x.sell += t.amount; x.sellQ += t.net; x.n++; }
      else { const a = get(t.sellerId); a.buy += t.purchaseAmount; a.buyQ += t.net; a.n++; const b = get(t.buyerId); b.sell += t.salesAmount; b.sellQ += t.net; b.n++; }
    });
    return Object.values(g).filter((x) => !f.party || x.id === f.party).sort((a, b) => a.name.localeCompare(b.name));
  }
  DEFS.party = {
    label: 'Party-wise report', sheet: 'Party-wise',
    build: (f) => ({
      cols: [C('name', 'Party'), C('roles', 'Category'), C('mobile', 'Mobile'), C('n', 'Transactions', 'int', 1), C('buyQ', 'Kg bought', 'num', 1), C('buy', 'Total purchase value', 'money', 1), C('sellQ', 'Kg sold', 'num', 1), C('sell', 'Total sales value', 'money', 1)],
      rows: partyRows(f).map((x) => { const p = GL.parties.byId(x.id) || {}; return Object.assign({ roles: (p.roles || []).join(', '), mobile: p.mobile || '' }, x); })
    })
  };
  DEFS.stock = {
    label: 'Godown stock report', sheet: 'Current Stock',
    build: (f) => ({
      cols: [C('godown', 'Godown'), C('grain', 'Grain'), C('quality', 'Quality'), C('bags', 'Bags', 'num', 1), C('kg', 'Net weight (kg)', 'num', 1), C('avg', 'Avg cost / kg', 'money'), C('value', 'Stock valuation', 'money', 1)],
      rows: INV.rows({ godownId: f.godown, grainId: f.grain }).map((r) => ({ godown: GL.name.godown(r.godownId), grain: gn(r.grainId), quality: r.quality, bags: r.bags, kg: r.kg, avg: U.r2(r.avg), value: U.r2(r.value) })),
      note: 'Stock is the current position as of today. Date filters do not apply to this report.'
    })
  };
  function truckRows(f) {
    const g = {};
    txs(f, ['INWARD', 'OUTWARD', 'DIRECT']).filter((t) => t.truckNo).forEach((t) => {
      const k = U.normTruck(t.truckNo);
      const x = g[k] || (g[k] = { truck: t.truckNo, trips: 0, kg: 0, freight: 0, load: 0 });
      x.trips++; x.kg += t.net; x.freight += U.num(t.freight); x.load += U.num(t.loading) + U.num(t.unloading);
    });
    return g;
  }
  DEFS.transport = {
    label: 'Transport and freight report', sheet: 'Transport',
    build: (f) => {
      const g = truckRows(f);
      return {
        cols: [C('truck', 'Truck'), C('driver', 'Driver'), C('mobile', 'Driver mobile'), C('owner', 'Owner'), C('trips', 'Trips', 'int', 1), C('kg', 'Quantity carried (kg)', 'num', 1), C('freight', 'Total freight', 'money', 1), C('load', 'Loading / unloading', 'money', 1)],
        rows: Object.keys(g).map((k) => { const tk = GL.trucks.find(g[k].truck) || {}; return Object.assign({ driver: tk.driver || '', mobile: tk.mobile || '', owner: tk.owner || '' }, g[k]); }).sort((a, b) => a.truck.localeCompare(b.truck))
      };
    }
  };
  DEFS.profit = {
    label: 'Profit report', sheet: 'Profit',
    build: (f) => ({
      cols: [C('id', 'Transaction ID'), C('date', 'Date', 'date'), C('type', 'Category'), C('grain', 'Grain'), C('party', 'Party'), C('kg', 'Net weight (kg)', 'num', 1), C('revenue', 'Sales revenue', 'money', 1), C('cost', 'Cost of grain', 'money', 1), C('exp', 'Expenses', 'money', 1), C('net', 'Net profit', 'money', 1)],
      rows: txs(f, ['OUTWARD', 'DIRECT']).map((t) => { const p = T.profit(t); return { id: t.id, date: t.date, type: T.label[t.type], grain: gn(t.grainId), party: T.partyText(t), kg: t.net, revenue: p.revenue, cost: U.r2(p.cost), exp: p.exp, net: p.net }; }),
      note: 'Outward profit = sales − cost of grain at weighted average cost − freight, loading and other expenses. Purchase expenses are part of the grain cost. Direct Trade profit = sales − purchase − expenses.'
    })
  };
  R.DEFS = DEFS;

  /* ---------- table preview ---------- */
  const fmtCell = (v, t) => (t === 'date' ? U.fmtDate(v) : t === 'money' ? U.moneyPlain(v) : t === 'num' ? U.n(v) : t === 'int' ? String(Math.round(U.num(v))) : esc(v == null ? '' : v));
  function preview(rep, cap) {
    const rows = rep.rows.slice(0, cap);
    const head = '<thead><tr>' + rep.cols.map((c) => '<th class="' + (c.t === 'text' || c.t === 'date' ? '' : 'num') + '">' + esc(c.h) + '</th>').join('') + '</tr></thead>';
    const body = '<tbody>' + (rows.length ? rows.map((r) => '<tr>' + rep.cols.map((c) => '<td class="' + (c.t === 'text' || c.t === 'date' ? '' : 'num') + '" data-label="' + esc(c.h) + '">' + fmtCell(r[c.k], c.t) + '</td>').join('') + '</tr>').join('') : '<tr><td colspan="' + rep.cols.length + '" class="empty">No records match these filters.</td></tr>') + '</tbody>';
    const hasSum = rep.cols.some((c) => c.s) && rep.rows.length;
    const foot = hasSum ? '<tfoot><tr>' + rep.cols.map((c, i) => '<td class="' + (c.t === 'text' || c.t === 'date' ? '' : 'num') + '">' + (c.s ? fmtCell(rep.rows.reduce((a, r) => a + U.num(r[c.k]), 0), c.t) : i === 0 ? 'Total' : '') + '</td>').join('') + '</tr></tfoot>' : '';
    return head + body + foot;
  }

  /* ---------- Excel ---------- */
  const GREEN = 'FF1F4D2E', LIGHT = 'FFE6EFE8';
  const FMT = { money: '#,##0.00', num: '#,##0.00', int: '#,##0', date: 'dd-mmm-yyyy' };
  function colLetter(n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - m) / 26); } return s; }
  function filterText(f) {
    const parts = [];
    if (f.from || f.to) parts.push('Dates: ' + (f.from ? U.fmtDate(f.from) : 'start') + ' to ' + (f.to ? U.fmtDate(f.to) : 'today'));
    if (f.grain) parts.push('Grain: ' + gn(f.grain));
    if (f.party) parts.push('Party: ' + GL.name.party(f.party));
    if (f.type) parts.push('Category: ' + T.label[f.type]);
    if (f.godown) parts.push('Godown: ' + GL.name.godown(f.godown));
    if (f.truck) parts.push('Truck: ' + f.truck);
    return parts.length ? parts.join('  |  ') : 'All records';
  }
  function titleBlock(ws, title, f, ncols) {
    const co = db.get('company') || {};
    ws.getCell('A1').value = co.name || 'GrainLedger'; ws.getCell('A1').font = { bold: true, size: 14, color: { argb: GREEN } };
    ws.getCell('A2').value = title; ws.getCell('A2').font = { bold: true, size: 12 };
    ws.getCell('A3').value = filterText(f) + '  |  Generated ' + U.fmtTs(Date.now()); ws.getCell('A3').font = { italic: true, color: { argb: 'FF666666' }, size: 9 };
    return 5;
  }
  function addTable(ws, rep, startRow) {
    const hr = ws.getRow(startRow);
    rep.cols.forEach((c, i) => {
      const cell = hr.getCell(i + 1);
      cell.value = c.h; cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } };
      cell.alignment = { vertical: 'middle', horizontal: c.t === 'text' || c.t === 'date' ? 'left' : 'right', wrapText: true };
      ws.getColumn(i + 1).width = Math.max(11, Math.min(34, c.h.length + 4));
    });
    hr.height = 30;
    rep.rows.forEach((r, ri) => {
      const row = ws.getRow(startRow + 1 + ri);
      rep.cols.forEach((c, i) => {
        const cell = row.getCell(i + 1);
        let v = r[c.k];
        if (c.t === 'date') { const p = String(v).split('-').map(Number); v = new Date(Date.UTC(p[0], p[1] - 1, p[2])); }
        else if (c.t === 'text') v = v == null ? '' : String(v);
        else v = U.num(v);
        cell.value = v;
        if (FMT[c.t]) cell.numFmt = FMT[c.t];
        if (c.t === 'text' && String(v).length + 2 > ws.getColumn(i + 1).width) ws.getColumn(i + 1).width = Math.min(40, String(v).length + 2);
      });
    });
    if (rep.rows.some(() => true) && rep.cols.some((c) => c.s)) {
      const tr = ws.getRow(startRow + 1 + rep.rows.length);
      rep.cols.forEach((c, i) => {
        const cell = tr.getCell(i + 1);
        if (i === 0) cell.value = 'Total';
        if (c.s) { const L = colLetter(i + 1); cell.value = { formula: 'SUM(' + L + (startRow + 1) + ':' + L + (startRow + rep.rows.length) + ')', result: rep.rows.reduce((a, r) => a + U.num(r[c.k]), 0) }; cell.numFmt = FMT[c.t]; }
        cell.font = { bold: true }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LIGHT } };
        cell.border = { top: { style: 'thin', color: { argb: GREEN } } };
      });
    }
    ws.views = [{ state: 'frozen', ySplit: startRow }];
    ws.autoFilter = { from: { row: startRow, column: 1 }, to: { row: startRow, column: rep.cols.length } };
  }
  function sheetFor(wb, name, title, rep, f) {
    const ws = wb.addWorksheet(name);
    const start = titleBlock(ws, title, f, rep.cols.length);
    addTable(ws, rep, start);
    if (rep.note) { ws.getCell('A4').value = rep.note; ws.getCell('A4').font = { size: 9, color: { argb: 'FF666666' } }; }
    return ws;
  }
  function partiesSheetRep(f) {
    const tot = {};
    partyRows(f).forEach((x) => { tot[x.id] = x; });
    const list = db.get('parties').filter((p) => !f.party || p.id === f.party).slice().sort((a, b) => a.name.localeCompare(b.name));
    return {
      cols: [C('name', 'Party'), C('roles', 'Category'), C('mobile', 'Mobile'), C('gstin', 'GSTIN'), C('address', 'Address'), C('n', 'Transactions', 'int', 1), C('buy', 'Total purchase value', 'money', 1), C('sell', 'Total sales value', 'money', 1), C('remarks', 'Remarks')],
      rows: list.map((p) => { const x = tot[p.id] || { n: 0, buy: 0, sell: 0 }; return { name: p.name, roles: (p.roles || []).join(', '), mobile: p.mobile, gstin: p.gstin, address: p.address, n: x.n, buy: x.buy, sell: x.sell, remarks: p.remarks }; })
    };
  }
  function transportSheetRep(f) {
    const g = truckRows(f);
    const rows = db.get('trucks').slice().sort((a, b) => a.number.localeCompare(b.number)).map((t) => { const x = g[U.normTruck(t.number)] || { trips: 0, kg: 0, freight: 0 }; return { truck: t.number, driver: t.driver, mobile: t.mobile, owner: t.owner, trips: x.trips, kg: x.kg, freight: x.freight, remarks: t.remarks }; });
    return { cols: [C('truck', 'Truck'), C('driver', 'Driver'), C('mobile', 'Driver mobile'), C('owner', 'Owner'), C('trips', 'Trips', 'int', 1), C('kg', 'Quantity carried (kg)', 'num', 1), C('freight', 'Total freight', 'money', 1), C('remarks', 'Remarks')], rows };
  }

  /* ---------- accounts reports ---------- */
  const inR = (d, f) => (!f.from || d >= f.from) && (!f.to || d <= f.to);
  const vch = (f, types) => db.get('vouchers').filter((v) => types.includes(v.type) && inR(v.date, f) && (!f.party || v.partyId === f.party)).slice().sort(byDate);
  DEFS.payments = {
    label: 'Payments received and paid', sheet: 'Payments',
    build: (f) => ({
      cols: [C('id', 'Voucher'), C('date', 'Date', 'date'), C('type', 'Type'), C('party', 'Party'), C('account', 'Cash / bank account'), C('mode', 'Mode'), C('ref', 'Reference'), C('in', 'Received', 'money', 1), C('out', 'Paid', 'money', 1), C('note', 'Note')],
      rows: vch(f, ['PAY_IN', 'PAY_OUT']).map((v) => ({ id: v.id, date: v.date, type: GL.acc.TYPE[v.type], party: GL.name.party(v.partyId), account: GL.acc.accName(v.accountId), mode: v.mode, ref: v.ref, in: v.type === 'PAY_IN' ? U.num(v.amount) : 0, out: v.type === 'PAY_OUT' ? U.num(v.amount) : 0, note: v.note }))
    })
  };
  DEFS.expenses = {
    label: 'General expenses', sheet: 'Expenses',
    build: (f) => ({
      cols: [C('id', 'Voucher'), C('date', 'Date', 'date'), C('cat', 'Expense type'), C('payee', 'Paid to'), C('account', 'Paid from'), C('mode', 'Mode'), C('amount', 'Amount', 'money', 1), C('note', 'Note')],
      rows: vch(Object.assign({}, f, { party: '' }), ['EXPENSE']).map((v) => ({ id: v.id, date: v.date, cat: v.category, payee: v.payee, account: GL.acc.accName(v.accountId), mode: v.mode, amount: U.num(v.amount), note: v.note }))
    })
  };
  DEFS.outstanding = {
    label: 'Party balances (to receive / to pay)', sheet: 'Party Balances',
    build: (f) => {
      const m = GL.acc.partyBalances();
      const rows = db.get('parties').filter((p) => !f.party || p.id === f.party).map((p) => { const b = m[p.id] || { sold: 0, bought: 0, recv: 0, paid: 0, opening: 0, net: 0 }; return { party: p.name, mobile: p.mobile, opening: b.opening, sold: b.sold, bought: b.bought, recv: b.recv, paid: b.paid, recvable: b.net > 0 ? b.net : 0, payable: b.net < 0 ? -b.net : 0 }; }).filter((r) => r.recvable || r.payable || r.sold || r.bought).sort((a, b) => a.party.localeCompare(b.party));
      return { note: 'All dates up to today. Dates and category filters do not apply.', cols: [C('party', 'Party'), C('mobile', 'Mobile'), C('opening', 'Opening balance (+ owes us)', 'money', 1), C('sold', 'Sold to party', 'money', 1), C('bought', 'Bought from party', 'money', 1), C('recv', 'Received', 'money', 1), C('paid', 'Paid', 'money', 1), C('recvable', 'To receive', 'money', 1), C('payable', 'To pay', 'money', 1)], rows };
    }
  };
  DEFS.returns = {
    label: 'Sales and purchase returns', sheet: 'Returns',
    build: (f) => ({
      cols: [C('id', 'Return'), C('date', 'Date', 'date'), C('kind', 'Type'), C('party', 'Party'), C('grain', 'Grain'), C('godown', 'Godown'), C('bills', 'Against bill'), C('kg', 'Net weight (kg)', 'num', 1), C('rate', 'Rate / kg', 'money'), C('amount', 'Amount', 'money', 1), C('note', 'Reason')],
      rows: db.get('returns').filter((r) => inR(r.date, f) && (!f.party || r.partyId === f.party) && (!f.grain || r.grainId === f.grain)).slice().sort(byDate).map((r) => ({ id: r.id, date: r.date, kind: GL.returns.label[r.kind], party: GL.name.party(r.partyId), grain: gn(r.grainId), godown: GL.name.godown(r.godownId), bills: r.refTxnId, kg: r.kg, rate: r.rate, amount: r.amount, note: r.note }))
    })
  };
  DEFS.gst = {
    label: 'GST summary (from issued bills)', sheet: 'GST',
    build: (f) => ({
      cols: [C('no', 'Document no.'), C('date', 'Date', 'date'), C('type', 'Type'), C('party', 'Party'), C('gstin', 'GSTIN'), C('taxable', 'Taxable value', 'money', 1), C('cgst', 'CGST', 'money', 1), C('sgst', 'SGST', 'money', 1), C('igst', 'IGST', 'money', 1), C('tax', 'Total tax', 'money', 1)],
      rows: GL.finance.gstRows(f.from, f.to).filter((r) => !f.party || db.get('parties').some((p) => p.id === f.party && p.name === r.party)).map((r) => Object.assign({}, r, { type: r.type === 'SALES' ? 'Sales (output)' : 'Purchase (input)' }))
    })
  };
  DEFS.cashbook = {
    label: 'Cash and bank book', sheet: 'Cash and Bank',
    build: (f) => {
      const rows = [];
      db.get('vouchers').filter((v) => inR(v.date, f)).slice().sort(byDate).forEach((v) => GL.acc.effects(v).forEach(([acc, x]) => rows.push({ date: v.date, id: v.id, account: GL.acc.accName(acc), particulars: GL.acc.particulars ? GL.acc.particulars(v) : (v.category || GL.acc.TYPE[v.type]), in: x > 0 ? x : 0, out: x < 0 ? -x : 0 })));
      const bal = db.get('accounts').map((a) => ({ date: '', id: '', account: a.name, particulars: 'Closing balance', in: GL.acc.balance(a.id), out: 0 }));
      return { note: 'Closing balances at the end of the table are as of today.', cols: [C('date', 'Date', 'date'), C('id', 'Voucher'), C('account', 'Account'), C('particulars', 'Particulars'), C('in', 'Money in', 'money', 1), C('out', 'Money out', 'money', 1)], rows: rows.concat(bal) };
    }
  };
  function profitSummarySheet(wb, f) {
    const ws = wb.addWorksheet('Profit Summary');
    let r = titleBlock(ws, 'Profit summary', f, 4);
    const s = R.fullSummary(f.from, f.to);
    ws.getColumn(1).width = 38; ws.getColumn(2).width = 20;
    const put = (label, val, bold) => { const row = ws.getRow(r++); row.getCell(1).value = label; const c = row.getCell(2); c.value = val; c.numFmt = '#,##0.00'; if (bold) { row.font = { bold: true }; row.getCell(1).fill = c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LIGHT } }; } };
    put('Purchase value (inward + direct trade)', s.purchase); put('Less: purchase returns', -s.purchaseReturn); put('Sales value (outward + direct trade)', s.sales); put('Less: sales returns', -s.saleReturn);
    put('Trading profit (after returns)', s.tradingProfit, true);
    Object.keys(s.generalExpenses).sort().forEach((c) => put('Expense: ' + c, -s.generalExpenses[c]));
    put('Other income', s.otherIncome);
    put('Net profit after overheads', s.net, true);
    ws.getRow(r++).getCell(1).value = 'Profit is counted on grain actually sold at weighted average cost. Unsold stock is not counted as profit. Party filters do not apply to this sheet.';
    ws.getRow(r - 1).font = { italic: true, size: 9, color: { argb: 'FF666666' } };
    r++;
    const sections = [['By month', DEFS.monthly.build(f)], ['By grain', DEFS.grain.build(f)]];
    sections.forEach(([t, rep]) => {
      ws.getRow(r).getCell(1).value = t; ws.getRow(r).getCell(1).font = { bold: true, size: 12, color: { argb: GREEN } }; r += 1;
      const keep = ws.getColumn(1).width;
      addTable(ws, rep, r); ws.views = []; ws.autoFilter = undefined;
      ws.getColumn(1).width = Math.max(keep, 20);
      r += rep.rows.length + 4;
    });
    return ws;
  }

  R.buildWorkbook = (f) => {
    if (!window.ExcelJS) throw new Error('The Excel library did not load. Check that lib/exceljs.min.js exists.');
    const wb = new window.ExcelJS.Workbook();
    wb.creator = (db.get('company') || {}).name || 'GrainLedger'; wb.created = new Date();
    sheetFor(wb, 'Inward', 'Inward purchases', DEFS.inward.build(f), f);
    sheetFor(wb, 'Outward', 'Outward sales', DEFS.outward.build(f), f);
    sheetFor(wb, 'Direct Trade', 'Direct Trade', DEFS.direct.build(f), f);
    sheetFor(wb, 'Current Stock', 'Current stock by godown', DEFS.stock.build(f), f);
    sheetFor(wb, 'Parties', 'Parties', partiesSheetRep(f), f);
    sheetFor(wb, 'Transport', 'Transport and freight', transportSheetRep(f), f);
    ['payments', 'expenses', 'returns', 'outstanding', 'gst', 'cashbook'].forEach((k) => sheetFor(wb, DEFS[k].sheet, DEFS[k].label, DEFS[k].build(f), f));
    profitSummarySheet(wb, f);
    return wb;
  };
  R.buildSingle = (key, f) => {
    if (!window.ExcelJS) throw new Error('The Excel library did not load. Check that lib/exceljs.min.js exists.');
    const wb = new window.ExcelJS.Workbook();
    wb.creator = (db.get('company') || {}).name || 'GrainLedger'; wb.created = new Date();
    sheetFor(wb, DEFS[key].sheet, DEFS[key].label, DEFS[key].build(f), f);
    return wb;
  };
  R.save = async (wb, name) => {
    const buf = await wb.xlsx.writeBuffer();
    ui.saveBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name);
  };

  /* ---------- Bills & Reports page ---------- */
  GL.pages.reports = (el, params) => {
    const rng = U.range('month');
    const st = { report: 'inward', from: rng.from, to: rng.to, grain: '', party: '', type: '', godown: '', truck: '', tab: params.tab === 'bills' ? 'bills' : 'reports' };
    const grains = db.get('grains'), godowns = db.get('godowns'), parties = db.get('parties').slice().sort((a, b) => a.name.localeCompare(b.name)), trucks = db.get('trucks');
    el.innerHTML = '<div class="page-head"><div><h1>Bills &amp; Reports</h1><p class="muted">Reprint documents and export Excel reports.</p></div></div><div class="tabs"><button class="tab" data-tab="reports">Reports and Excel export</button><button class="tab" data-tab="bills">Issued bills and receipts</button></div><div id="rBody"></div>';
    const body = el.querySelector('#rBody');
    function draw() {
      el.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === st.tab));
      if (st.tab === 'bills') { body.innerHTML = ''; GL.billing.renderRegister(body); return; }
      body.innerHTML = '<div class="card"><div class="filters">' +
        ui.fld('rpt', 'Report', '<select id="rpt">' + ui.opts(Object.keys(DEFS).map((k) => [k, DEFS[k].label]), st.report) + '</select>', { cls: 'wide' }) +
        ui.fld('rf', 'From date', '<input id="rf" type="date" value="' + st.from + '">') + ui.fld('rt', 'To date', '<input id="rt" type="date" value="' + st.to + '">') +
        ui.fld('rg', 'Grain', '<select id="rg">' + ui.opts(grains.map((g) => [g.id, g.name]), st.grain, 'All grains') + '</select>') +
        ui.fld('rp', 'Party', '<select id="rp">' + ui.opts(parties.map((p) => [p.id, p.name]), st.party, 'All parties') + '</select>') +
        ui.fld('rc', 'Category', '<select id="rc">' + ui.opts([['INWARD', 'Inward'], ['OUTWARD', 'Outward'], ['DIRECT', 'Direct Trade']], st.type, 'All categories') + '</select>') +
        ui.fld('rd', 'Godown', '<select id="rd">' + ui.opts(godowns.map((g) => [g.id, g.name]), st.godown, 'All godowns') + '</select>') +
        ui.fld('rk', 'Truck', '<select id="rk">' + ui.opts(trucks.map((x) => [x.number, x.number]), st.truck, 'All trucks') + '</select>') + '</div>' +
        '<div class="quick-ranges"><span class="muted small">Quick range:</span>' + [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['month', 'This month'], ['all', 'All dates']].map((x) => '<button class="chip btn-chip" data-qr="' + x[0] + '">' + x[1] + '</button>').join('') + '</div>' +
        '<div class="export-bar"><button class="btn btn-primary" id="xOne">Export this report</button><button class="btn btn-ghost" id="xFilt">Export workbook (filtered)</button><button class="btn btn-ghost" id="xAll">Export workbook (all records)</button></div>' +
        '<p class="muted small">The workbook has 13 sheets: Inward, Outward, Direct Trade, Current Stock, Parties, Transport, Payments, Expenses, Returns, Party Balances, GST, Cash and Bank, and Profit Summary.</p></div>' +
        '<div class="card"><div class="card-head"><h2 id="rTitle"></h2><span class="muted small" id="rCount"></span></div><p class="muted small" id="rNote"></p><div class="table-wrap"><table class="t report-t" id="rT"></table></div></div>';
      render();
      const map = { rpt: 'report', rf: 'from', rt: 'to', rg: 'grain', rp: 'party', rc: 'type', rd: 'godown', rk: 'truck' };
      Object.keys(map).forEach((id) => body.querySelector('#' + id).addEventListener('change', (e) => { st[map[id]] = e.target.value; render(); }));
      body.querySelectorAll('[data-qr]').forEach((b) => b.onclick = () => { const r2 = U.range(b.dataset.qr); st.from = r2.from; st.to = r2.to; body.querySelector('#rf').value = st.from; body.querySelector('#rt').value = st.to; render(); });
      const fil = () => ({ from: st.from, to: st.to, grain: st.grain, party: st.party, type: st.type, godown: st.godown, truck: st.truck });
      const stamp = () => U.today();
      const go = async (fn, name) => { try { await R.save(fn(), name); ui.toast('Excel file downloaded'); } catch (e) { console.error(e); ui.toast(e.message || 'Could not create the Excel file', 'err'); } };
      body.querySelector('#xOne').onclick = () => go(() => R.buildSingle(st.report, fil()), 'GrainLedger_' + DEFS[st.report].sheet.replace(/\s+/g, '') + '_' + stamp() + '.xlsx');
      body.querySelector('#xFilt').onclick = () => go(() => R.buildWorkbook(fil()), 'GrainLedger_Workbook_filtered_' + stamp() + '.xlsx');
      body.querySelector('#xAll').onclick = () => go(() => R.buildWorkbook({}), 'GrainLedger_Workbook_complete_' + stamp() + '.xlsx');
    }
    function render() {
      const f = { from: st.from, to: st.to, grain: st.grain, party: st.party, type: st.type, godown: st.godown, truck: st.truck };
      const rep = DEFS[st.report].build(f);
      body.querySelector('#rTitle').textContent = DEFS[st.report].label;
      body.querySelector('#rCount').textContent = rep.rows.length + ' rows' + (rep.rows.length > 300 ? ' (showing first 300; the Excel file has all)' : '');
      body.querySelector('#rNote').textContent = (rep.note ? rep.note + ' ' : '') + (st.godown ? 'Direct Trade has no godown, so it is left out while a godown is selected.' : '');
      body.querySelector('#rT').innerHTML = preview(rep, 300);
    }
    el.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { st.tab = b.dataset.tab; draw(); } };
    draw();
  };
})();
