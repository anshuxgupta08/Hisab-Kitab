/* GrainLedger - billing.js : invoices, slips, statements, receipts (print + PDF) */
(function () {
  'use strict';
  const GL = window.GL, U = GL.util, db = GL.db, esc = U.esc, ui = GL.ui;
  const B = (GL.billing = {});

  const DOC = {
    PURCHASE: { prefix: 'PI', title: 'Purchase Invoice / Inward Slip', short: 'Purchase invoice' },
    SALES: { prefix: 'SI', title: 'Sales Invoice', short: 'Sales invoice' },
    DIRECT: { prefix: 'DS', title: 'Direct Trade Statement - Internal Use Only', short: 'Internal statement with profit (not for parties)' },
    RECEIPT: { prefix: 'RC', title: 'Transaction Receipt', short: 'Transaction receipt' }
  };
  B.DOC = DOC;
  const BOTH = 'BOTH';
  const BOTH_LABEL = 'Both bills: supplier bill + buyer bill';
  const typesFor = (txType) => (txType === 'INWARD' ? ['PURCHASE', 'RECEIPT'] : txType === 'OUTWARD' ? ['SALES', 'RECEIPT'] : [BOTH, 'PURCHASE', 'SALES', 'DIRECT']);
  const docLabel = (x) => (x === BOTH ? BOTH_LABEL : DOC[x].short);

  /* ---------- number to words (Indian system) ---------- */
  const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : ''));
  const three = (n) => (n >= 100 ? ONES[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + two(n % 100) : '') : two(n));
  B.words = (amount) => {
    const total = Math.round(Math.abs(amount) * 100);
    let rupees = Math.floor(total / 100);
    const paise = total % 100;
    if (!rupees && !paise) return 'Zero Rupees Only';
    const parts = [];
    const crore = Math.floor(rupees / 10000000); rupees %= 10000000;
    const lakh = Math.floor(rupees / 100000); rupees %= 100000;
    const th = Math.floor(rupees / 1000); rupees %= 1000;
    if (crore) parts.push(three(crore) + ' Crore');
    if (lakh) parts.push(two(lakh) + ' Lakh');
    if (th) parts.push(two(th) + ' Thousand');
    if (rupees) parts.push(three(rupees));
    let s = parts.join(' ');
    s = (s ? s + ' Rupees' : '') + (paise ? (s ? ' and ' : '') + two(paise) + ' Paise' : '');
    return (amount < 0 ? 'Minus ' : '') + s + ' Only';
  };

  /* ---------- document numbers ---------- */
  function peekNo(docType, date) {
    const year = String(date).slice(0, 4);
    const k = 'DOC-' + DOC[docType].prefix + '-' + year;
    const used = new Set(db.get('documents').map((d) => d.no));
    let n = (db.get('counters')[k] || 0) + 1, no;
    do { no = DOC[docType].prefix + '-' + year + '-' + String(n).padStart(4, '0'); n++; } while (used.has(no));
    return { no, n: n - 1, k };
  }
  B.find = (txnId, docType) => db.get('documents').find((d) => d.txnId === txnId && d.docType === docType);

  /* ---------- GST ---------- */
  B.gstDefaults = (t, docType) => {
    const g = GL.by('grains', t.grainId) || {};
    const s = db.get('settings');
    return { applyGst: !!(s.gstEnabled && docType === 'SALES' && U.num(g.gstRate) > 0), gstRate: U.num(g.gstRate), includeCharges: false, note: '' };
  };
  function intraState(a, b) {
    const x = String(a || '').slice(0, 2), y = String(b || '').slice(0, 2);
    return !(/^\d\d$/.test(x) && /^\d\d$/.test(y) && x !== y);
  }

  /* ---------- model ---------- */
  function partyBlock(id, label) {
    const p = GL.parties.byId(id) || {};
    return { label, name: p.name || '—', address: p.address || '', mobile: p.mobile || '', gstin: p.gstin || '' };
  }
  function companyBlock(label) {
    const c = db.get('company') || {};
    return { label, name: c.name || 'Your company', address: c.address || '', mobile: c.mobile || '', gstin: c.gstin || '', isCompany: true };
  }
  B.buildModel = (t, docType, opts, no) => {
    const c = db.get('company') || {};
    const grain = GL.name.grain(t.grainId);
    const exp = [['Freight', t.freight], ['Loading', t.loading], ['Unloading', t.unloading], ['Mandi fee / tax', t.mandi], ['Commission', t.commission], ['Other expenses', t.other]].filter((x) => U.num(x[1]) > 0).map((x) => ({ label: x[0], amount: U.num(x[1]) }));
    const m = {
      docType, title: (t.type === 'DIRECT' && docType === 'PURCHASE') ? 'Purchase Bill' : (t.type === 'DIRECT' && docType === 'SALES') ? 'Sales Invoice' : DOC[docType].title, no, date: t.date, txnId: t.id, txnType: t.type,
      company: { name: c.name || '', owner: c.owner || '', address: c.address || '', mobile: c.mobile || '', email: c.email || '', gstin: c.gstin || '', state: c.state || '', bank: c.bank || '' },
      truck: t.truckNo || '', driver: [t.driver, t.driverMobile].filter(Boolean).join(' · '), remarks: t.remarks || '', note: opts.note || '', charges: [], chargesIncluded: false,
      gst: { applied: false, rate: 0, mode: 'NONE', cgst: 0, sgst: 0, igst: 0, total: 0 }, lines: [], extra: null
    };
    const line = (desc, rate, amount) => ({ desc, quality: t.quality || '', bags: U.num(t.bags), kg: U.num(t.net), rate: U.num(rate), amount: U.num(amount) });
    let taxable = 0, otherParty = '';
    if (t.type === 'INWARD') {
      m.from = partyBlock(t.partyId, 'Seller / supplier'); m.to = companyBlock('Buyer (received at ' + GL.name.godown(t.godownId) + ')');
      m.lines.push(line(grain, t.rate, t.amount)); taxable = U.num(t.amount); otherParty = m.from.gstin; m.charges = exp;
    } else if (t.type === 'OUTWARD') {
      m.from = companyBlock('Seller (dispatched from ' + GL.name.godown(t.godownId) + ')'); m.to = partyBlock(t.partyId, 'Buyer / customer');
      m.lines.push(line(grain, t.rate, t.amount)); taxable = U.num(t.amount); otherParty = m.to.gstin; m.charges = exp;
    } else if (docType === 'PURCHASE') {
      // Direct Trade, supplier side: only the purchase price is shown. Margin and expenses stay private.
      m.from = partyBlock(t.sellerId, 'Seller / supplier'); m.to = companyBlock('Buyer');
      m.lines.push(line(grain, t.rate, t.purchaseAmount)); taxable = U.num(t.purchaseAmount); otherParty = m.from.gstin; m.remarks = '';
    } else if (docType === 'SALES') {
      // Direct Trade, buyer side: only the selling price is shown.
      m.from = companyBlock('Seller'); m.to = partyBlock(t.buyerId, 'Buyer / customer');
      m.lines.push(line(grain, t.sellRate, t.salesAmount)); taxable = U.num(t.salesAmount); otherParty = m.to.gstin; m.remarks = '';
    } else {
      m.from = partyBlock(t.sellerId, 'Seller'); m.to = partyBlock(t.buyerId, 'Buyer');
      m.lines.push(line(grain + ' - purchased from ' + m.from.name, t.rate, t.purchaseAmount));
      m.lines.push(line(grain + ' - sold to ' + m.to.name, t.sellRate, t.salesAmount));
      taxable = U.num(t.salesAmount); otherParty = m.to.gstin; m.charges = exp;
      const expTotal = exp.reduce((a, x) => a + x.amount, 0);
      m.extra = { purchase: U.num(t.purchaseAmount), sales: U.num(t.salesAmount), gross: U.r2(t.salesAmount - t.purchaseAmount), exp: expTotal, net: U.r2(t.salesAmount - t.purchaseAmount - expTotal) };
    }
    if (docType === 'RECEIPT') taxable = t.type === 'DIRECT' ? U.num(t.salesAmount) : U.num(t.amount);
    m.taxable = U.r2(taxable);
    const isDoc = docType !== 'RECEIPT';
    if (isDoc && opts.applyGst && U.num(opts.gstRate) > 0) {
      const g = U.r2(m.taxable * U.num(opts.gstRate) / 100);
      const intra = intraState(c.gstin, otherParty);
      m.gst = intra ? { applied: true, rate: U.num(opts.gstRate), mode: 'CGST_SGST', cgst: U.r2(g / 2), sgst: U.r2(g - U.r2(g / 2)), igst: 0, total: g } : { applied: true, rate: U.num(opts.gstRate), mode: 'IGST', cgst: 0, sgst: 0, igst: g, total: g };
    }
    m.chargesIncluded = !!opts.includeCharges && (docType === 'PURCHASE' || docType === 'SALES');
    const chargeTotal = m.charges.reduce((a, x) => a + x.amount, 0);
    m.grand = U.r2(m.taxable + m.gst.total + (m.chargesIncluded ? chargeTotal : 0));
    m.words = B.words(m.grand);
    return m;
  };

  /* ---------- HTML rendering ---------- */
  function partyHTML(p) {
    return '<div class="dp"><div class="dp-label">' + esc(p.label) + '</div><div class="dp-name">' + esc(p.name) + '</div>' + (p.address ? '<div>' + esc(p.address).replace(/\n/g, '<br>') + '</div>' : '') + (p.mobile ? '<div>Mobile: ' + esc(p.mobile) + '</div>' : '') + (p.gstin ? '<div>GSTIN: ' + esc(p.gstin) + '</div>' : '') + '</div>';
  }
  B.html = (m) => {
    const c = m.company, logo = (db.get('company') || {}).logo;
    const tr = (l, v, cls) => '<tr class="' + (cls || '') + '"><td>' + l + '</td><td class="num">' + v + '</td></tr>';
    let tot = '';
    if (m.docType === 'DIRECT') tot += tr('Purchase amount', U.money(m.extra.purchase)) + tr('Sales amount', U.money(m.extra.sales));
    else tot += tr('Taxable amount', U.money(m.taxable));
    if (m.gst.applied) tot += m.gst.mode === 'IGST' ? tr('IGST @ ' + m.gst.rate + '%', U.money(m.gst.igst)) : tr('CGST @ ' + m.gst.rate / 2 + '%', U.money(m.gst.cgst)) + tr('SGST @ ' + m.gst.rate / 2 + '%', U.money(m.gst.sgst));
    if (m.chargesIncluded) m.charges.forEach((x) => { tot += tr(esc(x.label), U.money(x.amount)); });
    tot += tr(m.docType === 'RECEIPT' ? 'Amount' : 'Grand total', U.money(m.grand), 'grand');
    const chargeNote = !m.chargesIncluded && m.charges.length ? '<div class="doc-charges"><strong>' + (m.docType === 'DIRECT' ? 'Expenses' : 'Freight and other expenses (recorded, not added to total)') + ':</strong> ' + m.charges.map((x) => esc(x.label) + ' ' + U.money(x.amount)).join(' · ') + '</div>' : '';
    const direct = m.extra ? '<table class="doc-sum"><tbody>' + tr('Gross margin (sales − purchase)', U.money(m.extra.gross)) + tr('Less: freight, loading, other expenses', U.money(m.extra.exp)) + tr('Net profit', U.money(m.extra.net), 'grand') + '</tbody></table>' : '';
    return '<div class="doc-sheet"><div class="doc-head"><div class="doc-brand">' + (logo ? '<img class="doc-logo" src="' + esc(logo) + '" alt="">' : '') + '<div><div class="doc-co">' + esc(c.name) + '</div><div class="doc-small">' + esc(c.address).replace(/\n/g, '<br>') + '</div><div class="doc-small">' + [c.mobile ? 'Mobile: ' + esc(c.mobile) : '', c.email ? esc(c.email) : ''].filter(Boolean).join(' · ') + '</div><div class="doc-small">' + [c.gstin ? 'GSTIN: ' + esc(c.gstin) : '', c.state ? esc(c.state) : ''].filter(Boolean).join(' · ') + '</div></div></div>' +
      '<div class="doc-meta"><div class="doc-title">' + esc(m.title) + '</div><div>No: <strong>' + esc(m.no) + '</strong></div><div>Date: <strong>' + U.fmtDate(m.date) + '</strong></div><div class="doc-small">Ref: ' + esc(m.txnId) + '</div></div></div>' +
      '<div class="doc-parties">' + partyHTML(m.from) + partyHTML(m.to) + '</div>' +
      '<div class="table-wrap doc-tw"><table class="doc-table"><thead><tr><th>Description</th><th>Quality</th><th class="num">Bags</th><th class="num">Net wt (kg)</th><th class="num">Rate / kg</th><th class="num">Amount</th></tr></thead><tbody>' +
      m.lines.map((l) => '<tr><td>' + esc(l.desc) + '</td><td>' + esc(l.quality) + '</td><td class="num">' + U.n(l.bags) + '</td><td class="num">' + U.n(l.kg) + '</td><td class="num">' + U.moneyPlain(l.rate) + '</td><td class="num">' + U.moneyPlain(l.amount) + '</td></tr>').join('') + '</tbody></table></div>' +
      (m.truck || m.driver ? '<div class="doc-small doc-trans">Truck: <strong>' + esc(m.truck || '—') + '</strong>' + (m.driver ? ' · Driver: ' + esc(m.driver) : '') + '</div>' : '') +
      '<div class="doc-bottom"><div class="doc-left">' + chargeNote + (m.remarks ? '<div class="doc-small"><strong>Remarks:</strong> ' + esc(m.remarks) + '</div>' : '') + (m.note ? '<div class="doc-small">' + esc(m.note) + '</div>' : '') + direct + '</div>' +
      '<table class="doc-sum"><tbody>' + tot + '</tbody></table></div>' +
      '<div class="doc-words"><strong>Amount in words:</strong> ' + esc(m.words) + '</div>' +
      (c.bank && m.docType === 'SALES' ? '<div class="doc-small doc-bank"><strong>Bank details:</strong><br>' + esc(c.bank).replace(/\n/g, '<br>') + '</div>' : '') +
      '<div class="doc-sign"><div class="doc-small">' + esc(db.get('settings').invoiceNote || '') + '</div><div class="sig"><div class="sig-for">For ' + esc(c.name) + '</div><div class="sig-line">Authorized signature</div></div></div></div>';
  };

  /* ---------- PDF (jsPDF) ---------- */
  const rs = (n) => 'Rs. ' + U.moneyPlain(n);
  B.pdf = (m) => {
    if (!window.jspdf) throw new Error('The PDF library did not load. Check that lib/jspdf.umd.min.js exists.');
    const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
    const W = 210, M = 14, R = W - M;
    const co = db.get('company') || {};
    let y = 14;
    let tx = M;
    if (co.logo) {
      try {
        const fmt = co.logo.indexOf('data:image/png') === 0 ? 'PNG' : 'JPEG';
        const h = 16, w = Math.min(36, h * ((co.logoW || 1) / (co.logoH || 1)));
        doc.addImage(co.logo, fmt, M, y - 2, w, h); tx = M + w + 4;
      } catch (e) { /* ignore broken logo */ }
    }
    const green = [31, 77, 46];
    doc.setTextColor(green[0], green[1], green[2]); doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
    doc.text(m.company.name || '', tx, y + 3);
    doc.setTextColor(60, 60, 60); doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
    let ly = y + 8;
    [m.company.address, [m.company.mobile && 'Mobile: ' + m.company.mobile, m.company.email].filter(Boolean).join('  |  '), [m.company.gstin && 'GSTIN: ' + m.company.gstin, m.company.state].filter(Boolean).join('  |  ')].forEach((s) => {
      if (!s) return;
      doc.splitTextToSize(s, 105 - (tx - M)).forEach((ln) => { doc.text(ln, tx, ly); ly += 4; });
    });
    doc.setTextColor(green[0], green[1], green[2]); doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
    doc.text(m.title, R, y + 3, { align: 'right' });
    doc.setTextColor(40, 40, 40); doc.setFontSize(9); doc.setFont('helvetica', 'normal');
    doc.text('No: ' + m.no, R, y + 9, { align: 'right' });
    doc.text('Date: ' + U.fmtDate(m.date), R, y + 14, { align: 'right' });
    doc.setFontSize(8); doc.setTextColor(110, 110, 110); doc.text('Ref: ' + m.txnId, R, y + 19, { align: 'right' });
    y = Math.max(ly, y + 22) + 2;
    doc.setDrawColor(green[0], green[1], green[2]); doc.setLineWidth(0.6); doc.line(M, y, R, y); y += 5;

    // parties
    const colW = (W - 2 * M - 6) / 2;
    const drawParty = (p, x) => {
      let py = y;
      doc.setFontSize(7.5); doc.setTextColor(110, 110, 110); doc.setFont('helvetica', 'bold'); doc.text(p.label.toUpperCase(), x, py); py += 4.5;
      doc.setFontSize(10.5); doc.setTextColor(30, 30, 30); doc.text(p.name, x, py, { maxWidth: colW }); py += 5;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(60, 60, 60);
      [p.address, p.mobile && 'Mobile: ' + p.mobile, p.gstin && 'GSTIN: ' + p.gstin].filter(Boolean).forEach((s) => doc.splitTextToSize(s, colW).forEach((ln) => { doc.text(ln, x, py); py += 4; }));
      return py;
    };
    const y1 = drawParty(m.from, M), y2 = drawParty(m.to, M + colW + 6);
    y = Math.max(y1, y2) + 3;

    // table
    const cols = [['Description', 56, 'l'], ['Quality', 26, 'l'], ['Bags', 16, 'r'], ['Net wt (kg)', 28, 'r'], ['Rate / kg', 24, 'r'], ['Amount', 30, 'r']];
    const xs = []; let acc = M; cols.forEach((c2) => { xs.push(acc); acc += c2[1]; });
    doc.setFillColor(230, 239, 232); doc.rect(M, y, R - M, 7, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(green[0], green[1], green[2]);
    cols.forEach((c2, i) => { if (c2[2] === 'r') doc.text(c2[0], xs[i] + c2[1] - 1.5, y + 4.7, { align: 'right' }); else doc.text(c2[0], xs[i] + 1.5, y + 4.7); });
    y += 7;
    doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 30, 30);
    m.lines.forEach((l) => {
      const vals = [l.desc, l.quality, U.n(l.bags), U.n(l.kg), U.moneyPlain(l.rate), U.moneyPlain(l.amount)];
      const descLines = doc.splitTextToSize(vals[0], cols[0][1] - 3);
      const rh = Math.max(descLines.length * 4.2, 4.2) + 3;
      if (y + rh > 265) { doc.addPage(); y = 16; }
      cols.forEach((c2, i) => {
        if (i === 0) descLines.forEach((ln, k) => doc.text(ln, xs[0] + 1.5, y + 4.5 + k * 4.2));
        else if (c2[2] === 'r') doc.text(vals[i], xs[i] + c2[1] - 1.5, y + 4.5, { align: 'right' });
        else doc.text(doc.splitTextToSize(vals[i], c2[1] - 3)[0] || '', xs[i] + 1.5, y + 4.5);
      });
      y += rh; doc.setDrawColor(220, 220, 215); doc.setLineWidth(0.2); doc.line(M, y, R, y);
    });
    y += 4;
    doc.setFontSize(8.5); doc.setTextColor(60, 60, 60);
    if (m.truck || m.driver) { doc.text('Truck: ' + (m.truck || '-') + (m.driver ? '   Driver: ' + m.driver : ''), M, y); y += 5; }

    // left notes & right totals
    const startY = y;
    let ny = y;
    if (!m.chargesIncluded && m.charges.length) {
      const s = (m.docType === 'DIRECT' ? 'Expenses: ' : 'Freight and other expenses (recorded, not added to total): ') + m.charges.map((x) => x.label + ' ' + rs(x.amount)).join('; ');
      doc.splitTextToSize(s, 100).forEach((ln) => { doc.text(ln, M, ny); ny += 4; });
    }
    if (m.remarks) doc.splitTextToSize('Remarks: ' + m.remarks, 100).forEach((ln) => { doc.text(ln, M, ny); ny += 4; });
    if (m.note) doc.splitTextToSize(m.note, 100).forEach((ln) => { doc.text(ln, M, ny); ny += 4; });
    if (m.extra) {
      ny += 2; doc.setFont('helvetica', 'bold'); doc.text('Gross margin: ' + rs(m.extra.gross), M, ny); ny += 4.5;
      doc.setFont('helvetica', 'normal'); doc.text('Less expenses: ' + rs(m.extra.exp), M, ny); ny += 4.5;
      doc.setFont('helvetica', 'bold'); doc.text('Net profit: ' + rs(m.extra.net), M, ny); ny += 4.5;
    }
    const tl = [];
    if (m.docType === 'DIRECT') { tl.push(['Purchase amount', rs(m.extra.purchase)], ['Sales amount', rs(m.extra.sales)]); } else tl.push(['Taxable amount', rs(m.taxable)]);
    if (m.gst.applied) { if (m.gst.mode === 'IGST') tl.push(['IGST @ ' + m.gst.rate + '%', rs(m.gst.igst)]); else tl.push(['CGST @ ' + m.gst.rate / 2 + '%', rs(m.gst.cgst)], ['SGST @ ' + m.gst.rate / 2 + '%', rs(m.gst.sgst)]); }
    if (m.chargesIncluded) m.charges.forEach((x) => tl.push([x.label, rs(x.amount)]));
    let ty = startY;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(40, 40, 40);
    tl.forEach((r) => { doc.text(r[0], 125, ty); doc.text(r[1], R, ty, { align: 'right' }); ty += 5; });
    doc.setFillColor(230, 239, 232); doc.rect(122, ty - 3.6, R - 122 + 1, 7, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(green[0], green[1], green[2]);
    doc.text(m.docType === 'RECEIPT' ? 'Amount' : 'Grand total', 125, ty + 1); doc.text(rs(m.grand), R, ty + 1, { align: 'right' });
    y = Math.max(ny, ty + 8) + 3;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(40, 40, 40);
    doc.splitTextToSize('Amount in words: ' + m.words, R - M).forEach((ln) => { doc.text(ln, M, y); y += 4.2; });
    if (m.company.bank && m.docType === 'SALES') { y += 2; doc.setFont('helvetica', 'bold'); doc.text('Bank details:', M, y); y += 4; doc.setFont('helvetica', 'normal'); m.company.bank.split('\n').forEach((ln) => { doc.text(ln, M, y); y += 4; }); }
    y = Math.max(y + 14, 250);
    if (y > 275) { doc.addPage(); y = 40; }
    doc.setFontSize(8); doc.setTextColor(110, 110, 110);
    const note = db.get('settings').invoiceNote || '';
    if (note) doc.splitTextToSize(note, 100).forEach((ln, i) => doc.text(ln, M, y + i * 4));
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(40, 40, 40);
    doc.text('For ' + (m.company.name || ''), R, y, { align: 'right' });
    doc.setDrawColor(90, 90, 90); doc.setLineWidth(0.3); doc.line(R - 55, y + 16, R, y + 16);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.text('Authorized signature', R, y + 20, { align: 'right' });
    return doc;
  };

  /* ---------- register of issued documents ---------- */
  function issue(t, docType, opts) {
    const docs = db.get('documents');
    let rec = B.find(t.id, docType);
    const info = rec ? null : peekNo(docType, t.date);
    const no = rec ? rec.no : info.no;
    const model = B.buildModel(t, docType, opts, no);
    if (rec) { rec.model = model; rec.opts = opts; rec.updatedAt = Date.now(); }
    else { rec = { no, txnId: t.id, docType, date: t.date, issuedAt: Date.now(), opts, model }; docs.push(rec); db.get('counters')[info.k] = info.n; }
    if (!db.commit(['documents', 'counters'])) throw new Error('Could not save the document record: browser storage is full or blocked.');
    return rec;
  }
  function printHTML(back) {
    back.classList.add('print-target');
    document.body.classList.add('print-doc');
    const done = () => { document.body.classList.remove('print-doc'); back.classList.remove('print-target'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 50);
    setTimeout(done, 60000);
  }
  const pdfName = (m) => m.no + '.pdf';

  /** Shows an already-issued document (reprint). */
  B.showIssued = (rec) => {
    const m = rec.model;
    const h = ui.modal({
      title: m.title + ' · ' + m.no, size: 'xl', body: B.html(m),
      buttons: [{ label: 'Close', cls: 'btn-ghost' }, { label: 'Download PDF', cls: 'btn-ghost', close: false, onClick: () => { try { B.pdf(m).save(pdfName(m)); } catch (e) { ui.toast(e.message, 'err'); } } }, { label: 'Print', cls: 'btn-primary', close: false, onClick: () => printHTML(h.el) }]
    });
  };

  /** Generate dialog for a transaction. Direct Trade makes two separate bills: one for the supplier, one for the buyer. */
  B.open = (txnId, preferred) => {
    const t = GL.by('transactions', txnId);
    if (!t) return;
    if (!db.get('company')) { ui.alert('Company details missing', 'Add your company details in Company Settings first.'); return; }
    const types = typesFor(t.type);
    let docType = preferred && types.includes(preferred) ? preferred : types[0];
    const optsMap = {};
    const getO = (dt) => {
      if (!optsMap[dt]) { const ex = B.find(t.id, dt); optsMap[dt] = ex ? Object.assign(B.gstDefaults(t, dt), ex.opts) : B.gstDefaults(t, dt); }
      return optsMap[dt];
    };
    const list = () => (docType === BOTH ? ['PURCHASE', 'SALES'] : [docType]);
    const lead = () => getO(docType === BOTH ? 'SALES' : docType); // options shown in the form
    const issueAll = () => list().map((dt) => issue(t, dt, getO(dt)));
    const body = document.createElement('div');
    const h = ui.modal({
      title: 'Bills · ' + t.id, size: 'xl', body,
      buttons: [{ label: 'Close', cls: 'btn-ghost' },
        { label: docType === BOTH ? 'Download both PDFs' : 'Download PDF', cls: 'btn-ghost', close: false, id: 'dl', onClick: () => {
          try { const recs = issueAll(); recs.forEach((rec, i) => setTimeout(() => { try { B.pdf(rec.model).save(pdfName(rec.model)); } catch (e) { ui.toast(e.message, 'err'); } }, i * 700)); ui.toast(recs.map((r) => r.no).join(' and ') + ' saved to the document register'); refresh(true); } catch (e) { ui.toast(e.message, 'err'); }
        } },
        { label: 'Print', cls: 'btn-primary', close: false, onClick: () => { try { issueAll(); refresh(true); printHTML(h.el); } catch (e) { ui.toast(e.message, 'err'); } } }]
    });
    function refresh(keepOptions) {
      const o = lead();
      const models = list().map((dt) => { const ex = B.find(t.id, dt); return { ex, m: B.buildModel(t, dt, getO(dt), ex ? ex.no : peekNo(dt, t.date).no) }; });
      const single = docType !== BOTH ? docType : 'SALES';
      const canCharge = t.type !== 'DIRECT' && (docType === 'PURCHASE' || docType === 'SALES');
      const canGst = docType !== 'RECEIPT' && docType !== 'DIRECT';
      const issued = models.filter((x) => x.ex).map((x) => x.ex.no);
      const gstLabel = docType === BOTH ? 'Add GST on buyer bill' : 'Add GST';
      const optsHtml = '<div class="bill-opts">' +
        ui.fld('bDoc', 'Document', '<select id="bDoc">' + ui.opts(types.map((x) => [x, docLabel(x)]), docType) + '</select>', { cls: 'wide' }) +
        (canGst ? '<label class="check bo-check"><input type="checkbox" id="bGst"' + (o.applyGst ? ' checked' : '') + '> ' + gstLabel + '</label>' + ui.fld('bRate', 'GST rate %', '<input id="bRate" type="number" min="0" step="any" value="' + esc(o.gstRate) + '"' + (o.applyGst ? '' : ' disabled') + '>') : '') +
        (canCharge ? '<label class="check bo-check"><input type="checkbox" id="bChg"' + (o.includeCharges ? ' checked' : '') + '> Add freight and other charges to total</label>' : '') +
        (docType !== 'DIRECT' ? ui.fld('bNote', 'Note on document', '<input id="bNote" value="' + esc(o.note) + '" placeholder="Optional">') : '') + '</div>' +
        (docType === BOTH ? '<div class="banner info">Two separate bills are made. The supplier bill shows only the purchase rate and amount. The buyer bill shows only the selling rate and amount. Neither shows the margin or profit.</div>' : '') +
        (docType === 'DIRECT' ? '<div class="banner warn">This statement shows purchase, sales and profit. Keep it for your own records and do not give it to the supplier or buyer.</div>' : '') +
        '<p class="muted small">' + (issued.length ? 'Already issued: ' + esc(issued.join(', ')) + '. Printing again updates the document with the current data and keeps the same number.' : 'Document numbers are saved when you print or download.') + ' GST rates are set per grain in Company Settings; please confirm the applicable rate for your goods.</p>';
      const keepFocus = document.activeElement && document.activeElement.id;
      const sheets = () => models.map((x) => B.html(x.m)).join('');
      body.innerHTML = optsHtml + '<div class="doc-preview">' + sheets() + '</div>';
      const redraw = () => {
        const ms = list().map((dt) => { const ex = B.find(t.id, dt); return B.buildModel(t, dt, getO(dt), ex ? ex.no : peekNo(dt, t.date).no); });
        body.querySelector('.doc-preview').innerHTML = ms.map((m) => B.html(m)).join('');
      };
      const q = (id) => body.querySelector('#' + id);
      q('bDoc').onchange = () => { docType = q('bDoc').value; const dl = h.foot.querySelector('button:nth-child(2)'); if (dl) dl.textContent = docType === BOTH ? 'Download both PDFs' : 'Download PDF'; refresh(); };
      if (q('bGst')) q('bGst').onchange = () => { o.applyGst = q('bGst').checked; if (o.applyGst && !U.num(o.gstRate)) o.gstRate = U.num((GL.by('grains', t.grainId) || {}).gstRate) || 5; refresh(); };
      if (q('bRate')) q('bRate').oninput = () => { o.gstRate = U.num(q('bRate').value); redraw(); };
      if (q('bChg')) q('bChg').onchange = () => { o.includeCharges = q('bChg').checked; refresh(); };
      if (q('bNote')) q('bNote').oninput = () => { list().forEach((dt) => { getO(dt).note = q('bNote').value; }); redraw(); };
      if (keepFocus && !keepOptions && q(keepFocus) && q(keepFocus).tagName !== 'INPUT') q(keepFocus).focus();
    }
    const dlBtn = h.foot.querySelectorAll('button')[1];
    refresh();
    if (dlBtn) dlBtn.textContent = docType === BOTH ? 'Download both PDFs' : 'Download PDF';
  };

  /* ---------- documents register (used on Bills & Reports page) ---------- */
  B.renderRegister = (el) => {
    const st = { q: '', type: '' };
    el.innerHTML = '<div class="card"><div class="card-head"><h2>Issued documents</h2></div><p class="muted">Every invoice, slip, statement and receipt you print or download is saved here for reprinting. To make a new document, open <a href="#/transactions">All Transactions</a> and press Print on a row.</p>' +
      '<div class="filters">' + ui.fld('dq', 'Search', '<input id="dq" type="search" placeholder="Document no., transaction or party">') + ui.fld('dt', 'Document type', '<select id="dt">' + ui.opts(Object.keys(DOC).map((k) => [k, DOC[k].short]), '', 'All types') + '</select>') + '</div>' +
      '<div class="table-wrap"><table class="t cards-m" id="docT"></table></div></div>';
    const draw = () => {
      const q = U.norm(st.q);
      const list = db.get('documents').filter((d) => (!st.type || d.docType === st.type) && (!q || U.norm([d.no, d.txnId, d.model.from.name, d.model.to.name].join(' ')).includes(q))).slice().sort((a, b) => b.issuedAt - a.issuedAt);
      el.querySelector('#docT').innerHTML = '<thead><tr><th>Document no.</th><th>Type</th><th>Date</th><th>Transaction</th><th>From</th><th>To</th><th class="num">Amount</th><th></th></tr></thead><tbody>' +
        (list.length ? list.map((d) => '<tr><td data-label="Document"><strong>' + esc(d.no) + '</strong></td><td data-label="Type">' + esc(DOC[d.docType].short) + '</td><td data-label="Date">' + U.fmtDate(d.date) + '</td><td data-label="Transaction">' + esc(d.txnId) + '</td><td data-label="From">' + esc(d.model.from.name) + '</td><td data-label="To">' + esc(d.model.to.name) + '</td><td class="num" data-label="Amount">' + U.money(d.model.grand) + '</td><td class="row-actions"><button class="btn btn-sm btn-ghost" data-show="' + esc(d.no) + '">View / Print</button><button class="btn btn-sm btn-ghost" data-pdf="' + esc(d.no) + '">PDF</button></td></tr>').join('') : '<tr><td colspan="8" class="empty">No documents issued yet.</td></tr>') + '</tbody>';
    };
    draw();
    el.querySelector('#dq').addEventListener('input', (e) => { st.q = e.target.value; draw(); });
    el.querySelector('#dt').addEventListener('change', (e) => { st.type = e.target.value; draw(); });
    el.addEventListener('click', (e) => {
      const s = e.target.closest('[data-show]'), p = e.target.closest('[data-pdf]');
      const no = s ? s.dataset.show : p ? p.dataset.pdf : null;
      if (!no) return;
      const rec = db.get('documents').find((d) => d.no === no);
      if (!rec) return;
      if (s) B.showIssued(rec); else { try { B.pdf(rec.model).save(pdfName(rec.model)); } catch (err) { ui.toast(err.message, 'err'); } }
    });
  };
})();
