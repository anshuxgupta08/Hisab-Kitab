/* GrainLedger - accounts.js : payments, party balances, cash and bank book, expenses */
(function () {
  'use strict';
  const GL = window.GL, U = GL.util, db = GL.db, esc = U.esc, ui = GL.ui;
  const A = (GL.acc = {});

  A.TYPE = { PAY_IN: 'Money received', PAY_OUT: 'Money paid', EXPENSE: 'Expense', TRANSFER: 'Transfer', IN_OTHER: 'Other money in', OUT_OTHER: 'Other money out' };
  A.PREFIX = { PAY_IN: 'VR', PAY_OUT: 'VP', EXPENSE: 'EX', TRANSFER: 'TF', IN_OTHER: 'VI', OUT_OTHER: 'VO' };
  A.IN_CATS = ['Capital introduced', 'Loan taken', 'Other income'];
  A.OUT_CATS = ['Drawings', 'Loan repaid', 'Other payment'];
  A.MODES = ['Cash', 'UPI', 'Bank transfer', 'Cheque', 'Other'];
  const isIn = (v) => v.type === 'PAY_IN' || v.type === 'IN_OTHER';

  A.accName = (id) => { const a = GL.by('accounts', id); return a ? a.name : '(deleted account)'; };

  /** Signed effect of a voucher on each account. */
  A.effects = (v) => {
    const a = U.num(v.amount);
    if (v.type === 'PAY_IN' || v.type === 'IN_OTHER') return [[v.accountId, a]];
    if (v.type === 'PAY_OUT' || v.type === 'EXPENSE' || v.type === 'OUT_OTHER') return [[v.accountId, -a]];
    if (v.type === 'TRANSFER') return [[v.accountId, -a], [v.toAccountId, a]];
    return [];
  };
  A.balance = (accId, toDate) => {
    const acc = GL.by('accounts', accId);
    let b = U.num(acc && acc.opening);
    db.get('vouchers').forEach((v) => { if (toDate && v.date > toDate) return; A.effects(v).forEach(([id, x]) => { if (id === accId) b += x; }); });
    return U.r2(b);
  };
  A.totalCash = () => U.r2(db.get('accounts').reduce((a, x) => a + A.balance(x.id), 0));

  /* ---------- party balances ---------- */
  let pm = { key: '', v: null };
  /** Balance per party. net > 0: party owes us ("to receive"). net < 0: we owe the party ("to pay"). */
  A.partyBalances = () => {
    const key = ['transactions', 'vouchers', 'returns', 'parties'].map((k) => db.rev(k)).join('.');
    if (pm.key === key && pm.v) return pm.v;
    const m = {};
    const g = (id) => (id ? (m[id] || (m[id] = { sold: 0, bought: 0, recv: 0, paid: 0, opening: 0, count: 0 })) : { sold: 0, bought: 0, recv: 0, paid: 0, opening: 0, count: 0 });
    db.get('parties').forEach((p) => { g(p.id).opening = (p.openType === 'PAY' ? -1 : 1) * U.num(p.opening); });
    db.get('transactions').forEach((t) => {
      if (t.type === 'INWARD') { const x = g(t.partyId); x.bought += t.amount; x.count++; }
      else if (t.type === 'OUTWARD') { const x = g(t.partyId); x.sold += t.amount; x.count++; }
      else { const a = g(t.sellerId), b = g(t.buyerId); a.bought += t.purchaseAmount; a.count++; b.sold += t.salesAmount; b.count++; }
    });
    db.get('returns').forEach((r) => { const x = g(r.partyId); if (r.kind === 'SALE_RETURN') x.sold -= r.amount; else x.bought -= r.amount; x.count++; });
    db.get('vouchers').forEach((v) => { if (!v.partyId) return; const x = g(v.partyId); if (v.type === 'PAY_IN') x.recv += U.num(v.amount); else if (v.type === 'PAY_OUT') x.paid += U.num(v.amount); });
    Object.keys(m).forEach((id) => { const x = m[id]; x.net = U.r2(x.sold - x.bought - x.recv + x.paid + x.opening); });
    pm = { key, v: m };
    return m;
  };
  A.bal = (id) => A.partyBalances()[id] || { sold: 0, bought: 0, recv: 0, paid: 0, opening: 0, net: 0, count: 0 };
  A.balText = (net) => (Math.abs(net) < 0.005 ? '<span class="bal zero">Settled</span>' : net > 0 ? '<span class="bal recv">' + U.money(net) + ' to receive</span>' : '<span class="bal pay">' + U.money(-net) + ' to pay</span>');
  A.totals = () => { const m = A.partyBalances(); let recv = 0, pay = 0; Object.keys(m).forEach((id) => { if (m[id].net > 0) recv += m[id].net; else pay -= m[id].net; }); return { recv: U.r2(recv), pay: U.r2(pay) }; };

  /* ---------- saving ---------- */
  A.remove = async (id) => {
    const v = GL.by('vouchers', id);
    if (!v) return false;
    if (!(await ui.confirm({ title: 'Delete entry', html: 'Delete <strong>' + esc(id) + '</strong> (' + esc(A.TYPE[v.type]) + ' · ' + U.money(v.amount) + ')? Account and party balances will be recalculated.', okText: 'Delete', danger: true }))) return false;
    db.set('vouchers', db.get('vouchers').filter((x) => x.id !== id));
    if (!db.commit(['vouchers'])) { ui.toast('Could not save: browser storage is full or blocked.', 'err'); return false; }
    ui.toast(id + ' deleted'); document.dispatchEvent(new CustomEvent('gl:changed'));
    return true;
  };
  A.particulars = (v, accId) => {
    if (v.type === 'PAY_IN' || v.type === 'PAY_OUT') return GL.name.party(v.partyId) + (v.ref ? ' · ' + v.ref : '');
    if (v.type === 'EXPENSE') return (v.category || 'Expense') + (v.payee ? ' · ' + v.payee : '');
    if (v.type === 'TRANSFER') return accId === v.accountId ? 'Transfer to ' + A.accName(v.toAccountId) : 'Transfer from ' + A.accName(v.accountId);
    return v.category || A.TYPE[v.type];
  };

  /** One dialog for every kind of money entry. opts: { type, id, partyId, amount, onSaved } */
  A.voucherDialog = (opts) => {
    const editing = opts.id ? GL.by('vouchers', opts.id) : null;
    const v = editing || { type: opts.type, date: U.today(), accountId: (A.lastAccount || db.get('accounts')[0].id), amount: opts.amount || '', mode: 'Cash', partyId: opts.partyId || '', category: '', ref: '', note: '', payee: '' };
    const type = v.type;
    const accounts = db.get('accounts');
    const accSel = (id, sel, label) => ui.fld(id, label, '<select id="' + id + '">' + ui.opts(accounts.map((a) => [a.id, a.name + ' (' + U.moneyPlain(A.balance(a.id)) + ')']), sel) + '</select>', { req: 1 });
    const isParty = type === 'PAY_IN' || type === 'PAY_OUT';
    const cats = type === 'EXPENSE' ? db.get('settings').expenseCategories : type === 'IN_OTHER' ? A.IN_CATS : A.OUT_CATS;
    let f = ui.fld('v_date', 'Date', '<input id="v_date" type="date" value="' + esc(v.date) + '">', { req: 1 });
    if (isParty) {
      f += ui.fld('v_party', type === 'PAY_IN' ? 'Received from (party)' : 'Paid to (party)', '<input id="v_party" list="dlVP" autocomplete="off" value="' + esc(v.partyId ? GL.name.party(v.partyId) : '') + '" placeholder="Type a name or pick from the list"><datalist id="dlVP">' + db.get('parties').map((p) => '<option value="' + esc(p.name) + '">').join('') + '</datalist>', { req: 1, cls: 'span2', hint: '<span id="v_bal"></span>' });
    }
    if (type === 'EXPENSE') f += ui.fld('v_cat', 'Expense type', '<input id="v_cat" list="dlVC" autocomplete="off" value="' + esc(v.category) + '"><datalist id="dlVC">' + cats.map((c) => '<option value="' + esc(c) + '">').join('') + '</datalist>', { req: 1 });
    if (type === 'IN_OTHER' || type === 'OUT_OTHER') f += ui.fld('v_cat', 'Type', '<select id="v_cat">' + ui.opts(cats, v.category || cats[0]) + '</select>', { req: 1 });
    f += ui.fld('v_amt', 'Amount (₹)', '<input id="v_amt" type="number" min="0" step="any" inputmode="decimal" value="' + esc(v.amount) + '">', { req: 1 });
    if (type === 'TRANSFER') {
      f += accSel('v_acc', v.accountId, 'From account') + accSel('v_to', v.toAccountId || (accounts.find((a) => a.id !== v.accountId) || accounts[0]).id, 'To account');
    } else {
      f += accSel('v_acc', v.accountId, type === 'PAY_IN' || type === 'IN_OTHER' ? 'Received into' : 'Paid from');
      f += ui.fld('v_mode', 'Mode', '<select id="v_mode">' + ui.opts(A.MODES, v.mode || 'Cash') + '</select>');
    }
    if (isParty) f += ui.fld('v_ref', 'Reference (bill, cheque or UPI no.)', '<input id="v_ref" value="' + esc(v.ref) + '">', { cls: 'span2' });
    if (type === 'EXPENSE') f += ui.fld('v_payee', 'Paid to (optional)', '<input id="v_payee" value="' + esc(v.payee) + '">', { cls: 'span2' });
    f += ui.fld('v_note', 'Note', '<input id="v_note" value="' + esc(v.note) + '">', { cls: 'span2' });
    const titles = { PAY_IN: 'Receive money from a party', PAY_OUT: 'Pay money to a party', EXPENSE: 'Add expense', TRANSFER: 'Transfer between accounts', IN_OTHER: 'Other money in', OUT_OTHER: 'Other money out' };
    const h = ui.modal({
      title: (editing ? 'Edit · ' + editing.id : titles[type]), body: '<form class="form-grid" novalidate>' + f + '<div class="form-error span2" id="v_err"></div></form>',
      buttons: [{ label: 'Cancel', cls: 'btn-ghost' }, {
        label: editing ? 'Save changes' : 'Save', cls: 'btn-primary', onClick: () => {
          const g = (id) => { const e = h.body.querySelector('#' + id); return e ? e.value.trim() : ''; };
          const err = (m) => { h.body.querySelector('#v_err').textContent = m; return false; };
          const amount = U.num(g('v_amt'));
          if (!g('v_date')) return err('Choose the date.');
          if (amount <= 0) return err('Enter the amount.');
          const rec = Object.assign({}, v, { type, date: g('v_date'), amount: U.r2(amount), accountId: g('v_acc'), note: g('v_note') });
          if (!GL.by('accounts', rec.accountId)) return err('Choose an account.');
          const newParties = [];
          if (isParty) {
            const name = g('v_party');
            if (!name) return err('Enter the party name.');
            const had = !!GL.parties.find(name);
            const p = GL.parties.ensure(name, type === 'PAY_IN' ? 'Buyer' : 'Supplier');
            if (!had) newParties.push(p.name);
            Object.assign(rec, { partyId: p.id, mode: g('v_mode'), ref: g('v_ref') });
          } else if (type === 'TRANSFER') {
            rec.toAccountId = g('v_to');
            if (rec.toAccountId === rec.accountId) return err('Choose two different accounts.');
          } else {
            Object.assign(rec, { mode: g('v_mode'), category: g('v_cat') });
            if (type === 'EXPENSE') { if (!rec.category) return err('Enter the expense type.'); rec.payee = g('v_payee'); }
          }
          if (editing) db.set('vouchers', db.get('vouchers').map((x) => (x.id === editing.id ? rec : x)));
          else { const info = GL.ids.gen(A.PREFIX[type], rec.date, db.get('vouchers')); rec.id = info.id; rec.createdAt = Date.now(); db.get('vouchers').push(rec); db.get('counters')[info.ck] = info.n; }
          if (type === 'EXPENSE' && rec.category && !db.get('settings').expenseCategories.some((c) => U.norm(c) === U.norm(rec.category))) db.get('settings').expenseCategories.push(rec.category);
          if (!db.commit(['vouchers', 'counters', 'parties', 'settings'])) return err('Could not save: browser storage is full or blocked.');
          A.lastAccount = rec.accountId;
          ui.toast(rec.id + ' saved' + (newParties.length ? ' · new party ledger: ' + newParties.join(', ') : ''));
          document.dispatchEvent(new CustomEvent('gl:changed'));
          if (opts.onSaved) opts.onSaved(rec);
        }
      }]
    });
    if (isParty) {
      const inp = h.body.querySelector('#v_party'), box = h.body.querySelector('#v_bal');
      const upd = () => {
        const p = GL.parties.find(inp.value);
        if (!p) { box.innerHTML = inp.value.trim() ? '<span class="ph new">New party</span> A ledger is created when you save.' : ''; return; }
        const b = A.bal(p.id);
        box.innerHTML = 'Balance now: ' + A.balText(b.net) + (Math.abs(b.net) > 0.005 ? ' <button type="button" class="link" id="v_full">Use ' + U.money(Math.abs(b.net)) + '</button>' : '');
        const fb = box.querySelector('#v_full'); if (fb) fb.onclick = () => { h.body.querySelector('#v_amt').value = Math.abs(b.net); };
      };
      inp.addEventListener('input', upd); inp.addEventListener('change', upd); upd();
    }
    return h;
  };

  A.accountDialog = (id, done) => {
    const a = id ? GL.by('accounts', id) : { name: '', type: 'bank', opening: 0 };
    const h = ui.modal({
      title: id ? 'Edit account' : 'Add account', size: 'sm',
      body: '<form class="form-grid one" novalidate>' + ui.fld('ac_name', 'Account name', '<input id="ac_name" value="' + esc(a.name) + '" placeholder="e.g. SBI current account">', { req: 1 }) +
        ui.fld('ac_type', 'Type', '<select id="ac_type">' + ui.opts([['cash', 'Cash'], ['bank', 'Bank']], a.type) + '</select>') +
        ui.fld('ac_open', 'Opening balance (₹)', '<input id="ac_open" type="number" step="any" inputmode="decimal" value="' + esc(a.opening) + '">', { hint: 'Balance before your first entry in GrainLedger.' }) + '<div class="form-error" id="ac_err"></div></form>',
      buttons: [{ label: 'Cancel', cls: 'btn-ghost' }, {
        label: 'Save', cls: 'btn-primary', onClick: () => {
          const g = (k) => h.body.querySelector('#' + k).value.trim();
          const err = (m) => { h.body.querySelector('#ac_err').textContent = m; return false; };
          if (!g('ac_name')) return err('Enter the account name.');
          if (db.get('accounts').some((x) => x.id !== id && U.norm(x.name) === U.norm(g('ac_name')))) return err('An account with this name exists.');
          const data = { name: g('ac_name'), type: g('ac_type'), opening: U.num(g('ac_open')) };
          if (id) Object.assign(a, data); else db.get('accounts').push(Object.assign({ id: U.uid('AC') }, data));
          if (!db.commit(['accounts'])) return err('Could not save: browser storage is full or blocked.');
          ui.toast('Account saved'); if (done) done();
        }
      }]
    });
  };

  /* ---------- cards for payments and expenses ---------- */
  function voucherCard(v) {
    const inflow = isIn(v), tr = v.type === 'TRANSFER';
    const who = v.partyId ? '<a class="plink" href="#/ledger?party=' + esc(v.partyId) + '">' + esc(GL.name.party(v.partyId)) + '</a>' : esc(A.particulars(v, v.accountId));
    const sub = [A.TYPE[v.type], v.type === 'EXPENSE' && v.payee ? v.payee : '', tr ? A.accName(v.accountId) + ' → ' + A.accName(v.toAccountId) : A.accName(v.accountId), v.mode, v.ref].filter(Boolean).join(' · ');
    return '<article class="ecard vcard ' + (tr ? 'v-tr' : inflow ? 'v-in' : 'v-out') + '"><div class="ec-top"><span class="ec-id">' + esc(v.id) + '</span><span class="muted small">' + U.fmtDate(v.date) + '</span></div>' +
      '<div class="ec-party">' + who + '</div><div class="ec-grain">' + esc(sub) + (v.note ? ' · ' + esc(v.note) : '') + '</div>' +
      '<div class="ec-foot"><div class="ec-amt ' + (tr ? '' : inflow ? 'pos' : 'neg') + '">' + (tr ? '' : inflow ? '+ ' : '− ') + U.money(v.amount) + '</div><div class="ec-actions"><button class="btn btn-xs btn-ghost" data-vedit="' + esc(v.id) + '">Edit</button><button class="btn btn-xs btn-ghost danger" data-vdel="' + esc(v.id) + '">Delete</button></div></div></article>';
  }
  function voucherList(el, types, extra) {
    const parties = db.get('parties').slice().sort((a, b) => a.name.localeCompare(b.name));
    const cmp = { new: (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt), old: (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt), hi: (a, b) => b.amount - a.amount, lo: (a, b) => a.amount - b.amount };
    const fields = [{ k: 'q', label: 'Search', kind: 'search', placeholder: 'ID, name, note…' }];
    if (types.some((t) => t === 'PAY_IN' || t === 'PAY_OUT')) fields.push({ k: 'party', label: 'Party', kind: 'select', opts: parties.map((p) => [p.id, p.name]), all: 'All parties' });
    if (types.includes('EXPENSE')) fields.push({ k: 'cat', label: 'Expense type', kind: 'select', opts: db.get('settings').expenseCategories.map((c) => [c, c]), all: 'All types' });
    fields.push({ k: 'acc', label: 'Account', kind: 'select', opts: db.get('accounts').map((a) => [a.id, a.name]), all: 'All accounts' }, { k: 'from', label: 'From date', kind: 'date' }, { k: 'to', label: 'To date', kind: 'date' });
    return ui.filterCards(el, {
      fields, sorts: [['new', 'Newest first', cmp.new], ['old', 'Oldest first', cmp.old], ['hi', 'Amount: high to low', cmp.hi], ['lo', 'Amount: low to high', cmp.lo]],
      items: (s) => { const q = U.norm(s.q); return db.get('vouchers').filter((v) => types.includes(v.type) && (!s.party || v.partyId === s.party) && (!s.cat || v.category === s.cat) && (!s.acc || v.accountId === s.acc || v.toAccountId === s.acc) && (!s.from || v.date >= s.from) && (!s.to || v.date <= s.to) && (!q || U.norm([v.id, GL.name.party(v.partyId), v.category, v.payee, v.note, v.ref].join(' ')).includes(q))); },
      card: voucherCard,
      summary: (items) => items.length + (items.length === 1 ? ' entry' : ' entries') + ' · ' + U.money(items.reduce((a, v) => a + U.num(v.amount), 0)),
      empty: (f) => (f ? 'No entries match your search.' : (extra && extra.empty) || 'No entries yet.'),
      onClick: async (e, redraw) => {
        const ed = e.target.closest('[data-vedit]'), del = e.target.closest('[data-vdel]');
        if (ed) A.voucherDialog({ id: ed.dataset.vedit, onSaved: () => { closeTop(); redraw(); if (extra && extra.after) extra.after(); } });
        if (del && (await A.remove(del.dataset.vdel))) { redraw(); if (extra && extra.after) extra.after(); }
      }
    });
  }
  function closeTop() { const b = document.querySelectorAll('.modal-backdrop'); if (b.length) b[b.length - 1].querySelector('[data-close]').click(); }
  A.closeTop = closeTop;

  /* ================= Payments & Balances page ================= */
  GL.pages.payments = (el, params) => {
    const st = { tab: params.tab === 'entries' ? 'entries' : 'balances', q: '', only: true };
    function shell() {
      const t = A.totals();
      el.innerHTML = '<div class="page-head"><div><h1>Payments &amp; Balances</h1><p class="muted">Money received from and paid to parties. Balances update automatically from bills, returns and payments.</p></div>' +
        '<div class="head-actions"><button class="btn btn-primary btn-lg" id="payIn">+ Receive money</button><button class="btn btn-ghost btn-lg" id="payOut">+ Pay money</button></div></div>' +
        '<div class="stats three mini"><div class="stat"><div class="stat-l">To receive</div><div class="stat-v pos">' + U.money(t.recv) + '</div><div class="stat-s">from buyers</div></div><div class="stat"><div class="stat-l">To pay</div><div class="stat-v neg">' + U.money(t.pay) + '</div><div class="stat-s">to suppliers</div></div><div class="stat"><div class="stat-l">Net</div><div class="stat-v">' + U.money(t.recv - t.pay) + '</div><div class="stat-s">receive − pay</div></div></div>' +
        '<div class="tabs"><button class="tab" data-tab="balances">Party balances</button><button class="tab" data-tab="entries">Payment entries</button></div><div id="pBody"></div>';
      el.querySelector('#payIn').onclick = () => A.voucherDialog({ type: 'PAY_IN', onSaved: () => { closeTop(); shell(); draw(); } });
      el.querySelector('#payOut').onclick = () => A.voucherDialog({ type: 'PAY_OUT', onSaved: () => { closeTop(); shell(); draw(); } });
      el.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { st.tab = b.dataset.tab; draw(); } };
    }
    function draw() {
      el.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === st.tab));
      const body = el.querySelector('#pBody');
      if (st.tab === 'entries') { body.innerHTML = ''; voucherList(body, ['PAY_IN', 'PAY_OUT'], { empty: 'No payments yet. Tap Receive money or Pay money to add one.', after: () => { shell(); draw(); } }); return; }
      body.innerHTML = '<div class="card"><div class="filters">' + ui.fld('pbq', 'Search party', '<input id="pbq" type="search" placeholder="Party name">', {}) + '<label class="check bo-check"><input type="checkbox" id="pbOnly"' + (st.only ? ' checked' : '') + '> Only parties with a balance</label></div><div class="table-wrap"><table class="t cards-m" id="pbT"></table></div></div>';
      const render = () => {
        const q = U.norm(st.q), m = A.partyBalances();
        const list = db.get('parties').filter((p) => (!q || U.norm(p.name).includes(q)) && (!st.only || Math.abs(A.bal(p.id).net) > 0.004)).sort((a, b) => Math.abs(A.bal(b.id).net) - Math.abs(A.bal(a.id).net) || a.name.localeCompare(b.name));
        body.querySelector('#pbT').innerHTML = '<thead><tr><th>Party</th><th class="num">Sold</th><th class="num">Bought</th><th class="num">Received</th><th class="num">Paid</th><th class="num">Opening</th><th>Balance</th><th></th></tr></thead><tbody>' +
          (list.length ? list.map((p) => { const b = m[p.id] || A.bal(p.id); return '<tr><td data-label="Party"><a class="plink" href="#/ledger?party=' + esc(p.id) + '"><strong>' + esc(p.name) + '</strong></a><div class="muted small">' + esc((p.roles || []).join(', ')) + '</div></td><td class="num" data-label="Sold">' + U.moneyPlain(b.sold) + '</td><td class="num" data-label="Bought">' + U.moneyPlain(b.bought) + '</td><td class="num" data-label="Received">' + U.moneyPlain(b.recv) + '</td><td class="num" data-label="Paid">' + U.moneyPlain(b.paid) + '</td><td class="num" data-label="Opening">' + U.moneyPlain(b.opening) + '</td><td data-label="Balance">' + A.balText(b.net) + '</td><td class="row-actions"><button class="btn btn-sm btn-primary" data-rc="' + esc(p.id) + '">Receive</button><button class="btn btn-sm btn-ghost" data-pay="' + esc(p.id) + '">Pay</button><a class="btn btn-sm btn-ghost" href="#/ledger?party=' + esc(p.id) + '">Ledger</a></td></tr>'; }).join('') : '<tr><td colspan="8" class="empty">' + (db.get('parties').length ? 'No party has a balance. Untick the box to see all parties.' : 'No parties yet. Parties are created when you enter a bill or payment.') + '</td></tr>') + '</tbody>';
      };
      render();
      body.querySelector('#pbq').addEventListener('input', (e) => { st.q = e.target.value; render(); });
      body.querySelector('#pbOnly').addEventListener('change', (e) => { st.only = e.target.checked; render(); });
      body.onclick = (e) => {
        const rc = e.target.closest('[data-rc]'), pay = e.target.closest('[data-pay]');
        const after = () => { closeTop(); shell(); draw(); };
        if (rc) { const b = A.bal(rc.dataset.rc); A.voucherDialog({ type: 'PAY_IN', partyId: rc.dataset.rc, amount: b.net > 0 ? b.net : '', onSaved: after }); }
        if (pay) { const b = A.bal(pay.dataset.pay); A.voucherDialog({ type: 'PAY_OUT', partyId: pay.dataset.pay, amount: b.net < 0 ? -b.net : '', onSaved: after }); }
      };
    }
    shell(); draw();
  };

  /* ================= Cash & Bank page ================= */
  GL.pages.cashbook = (el) => {
    const m = U.range('month');
    const st = { acc: db.get('accounts')[0].id, from: m.from, to: m.to };
    function shell() {
      const accounts = db.get('accounts');
      el.innerHTML = '<div class="page-head"><div><h1>Cash &amp; Bank</h1><p class="muted">Every rupee in and out, by account. Payments, expenses and transfers all appear here.</p></div>' +
        '<div class="head-actions"><button class="btn btn-ghost" id="cbTr">Transfer</button><button class="btn btn-ghost" id="cbIn">Other money in</button><button class="btn btn-ghost" id="cbOut">Other money out</button><button class="btn btn-primary" id="cbAdd">+ Add account</button></div></div>' +
        '<div class="acc-cards">' + accounts.map((a) => '<div class="acc-card' + (a.id === st.acc ? ' on' : '') + '" data-acc="' + esc(a.id) + '" tabindex="0" role="button"><div class="acc-top"><span class="chip">' + (a.type === 'cash' ? 'Cash' : 'Bank') + '</span><button class="link" data-aedit="' + esc(a.id) + '">Edit</button></div><div class="acc-name">' + esc(a.name) + '</div><div class="acc-bal ' + (A.balance(a.id) < 0 ? 'neg' : '') + '">' + U.money(A.balance(a.id)) + '</div></div>').join('') +
        '<div class="acc-card total"><div class="acc-top"><span class="chip">Total</span></div><div class="acc-name">Cash and bank together</div><div class="acc-bal">' + U.money(A.totalCash()) + '</div></div></div>' +
        '<div class="card"><div class="filters">' + ui.fld('cbA', 'Account', '<select id="cbA">' + ui.opts(accounts.map((a) => [a.id, a.name]), st.acc) + '</select>') + ui.fld('cbF', 'From date', '<input id="cbF" type="date" value="' + st.from + '">') + ui.fld('cbT', 'To date', '<input id="cbT" type="date" value="' + st.to + '">') + '</div>' +
        '<div class="quick-ranges"><span class="muted small">Quick range:</span>' + [['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['all', 'All dates']].map((x) => '<button class="chip btn-chip" data-qr="' + x[0] + '">' + x[1] + '</button>').join('') + '</div>' +
        '<div class="table-wrap"><table class="t cards-m" id="cbBook"></table></div></div>';
      const after = () => { closeTop(); shell(); };
      el.querySelector('#cbTr').onclick = () => (accounts.length < 2 ? ui.alert('Add another account', 'A transfer needs two accounts, for example Cash and Bank.') : A.voucherDialog({ type: 'TRANSFER', onSaved: after }));
      el.querySelector('#cbIn').onclick = () => A.voucherDialog({ type: 'IN_OTHER', onSaved: after });
      el.querySelector('#cbOut').onclick = () => A.voucherDialog({ type: 'OUT_OTHER', onSaved: after });
      el.querySelector('#cbAdd').onclick = () => A.accountDialog(null, after);
      el.querySelector('.acc-cards').onclick = async (e) => {
        const ed = e.target.closest('[data-aedit]');
        if (ed) { e.stopPropagation(); A.accountDialog(ed.dataset.aedit, after); return; }
        const c = e.target.closest('[data-acc]'); if (c) { st.acc = c.dataset.acc; shell(); }
      };
      ['cbA', 'cbF', 'cbT'].forEach((id) => el.querySelector('#' + id).addEventListener('change', (e) => { st[{ cbA: 'acc', cbF: 'from', cbT: 'to' }[id]] = e.target.value; shell(); }));
      el.querySelectorAll('[data-qr]').forEach((b) => b.onclick = () => { const r = U.range(b.dataset.qr); st.from = r.from; st.to = r.to; shell(); });
      book();
    }
    function book() {
      const acc = GL.by('accounts', st.acc);
      const open = st.from ? A.balance(st.acc, U.addDays(st.from, -1)) : U.num(acc.opening);
      const rows = [];
      db.get('vouchers').forEach((v) => { if ((st.from && v.date < st.from) || (st.to && v.date > st.to)) return; A.effects(v).forEach(([id, x]) => { if (id === st.acc) rows.push({ v, x }); }); });
      rows.sort((a, b) => (a.v.date < b.v.date ? -1 : a.v.date > b.v.date ? 1 : a.v.createdAt - b.v.createdAt));
      let bal = open, rin = 0, rout = 0;
      const html = rows.map((r) => { bal += r.x; if (r.x > 0) rin += r.x; else rout -= r.x; return '<tr><td data-label="Date">' + U.fmtDate(r.v.date) + '</td><td data-label="Entry">' + esc(r.v.id) + '</td><td data-label="Particulars">' + esc(A.particulars(r.v, st.acc)) + '<div class="muted small">' + esc([A.TYPE[r.v.type], r.v.mode, r.v.note].filter(Boolean).join(' · ')) + '</div></td><td class="num pos" data-label="Money in">' + (r.x > 0 ? U.moneyPlain(r.x) : '') + '</td><td class="num neg" data-label="Money out">' + (r.x < 0 ? U.moneyPlain(-r.x) : '') + '</td><td class="num" data-label="Balance">' + U.moneyPlain(bal) + '</td><td class="row-actions"><button class="btn btn-xs btn-ghost" data-vedit="' + esc(r.v.id) + '">Edit</button><button class="btn btn-xs btn-ghost danger" data-vdel="' + esc(r.v.id) + '">Delete</button></td></tr>'; }).join('');
      el.querySelector('#cbBook').innerHTML = '<thead><tr><th>Date</th><th>Entry</th><th>Particulars</th><th class="num">Money in</th><th class="num">Money out</th><th class="num">Balance</th><th></th></tr></thead><tbody><tr class="row-open"><td colspan="5" data-label="Opening balance">Opening balance' + (st.from ? ' on ' + U.fmtDate(st.from) : '') + '</td><td class="num" data-label="Balance">' + U.moneyPlain(open) + '</td><td></td></tr>' +
        (rows.length ? html : '<tr><td colspan="7" class="empty">No money movement in this period.</td></tr>') + '</tbody><tfoot><tr><td colspan="3">Total / closing balance</td><td class="num">' + U.moneyPlain(rin) + '</td><td class="num">' + U.moneyPlain(rout) + '</td><td class="num">' + U.moneyPlain(bal) + '</td><td></td></tr></tfoot>';
      el.querySelector('#cbBook').onclick = async (e) => {
        const ed = e.target.closest('[data-vedit]'), del = e.target.closest('[data-vdel]');
        if (ed) A.voucherDialog({ id: ed.dataset.vedit, onSaved: () => { closeTop(); shell(); } });
        if (del && (await A.remove(del.dataset.vdel))) shell();
      };
    }
    shell();
  };

  /* ================= Expenses page ================= */
  GL.pages.expenses = (el) => {
    const st = { range: 'month' };
    function shell() {
      const r = st.range === 'all' ? { from: '', to: '' } : st.range === 'year' ? (() => { const y = U.today().slice(0, 4); const fyStart = U.today().slice(5, 7) >= '04' ? y + '-04-01' : (parseInt(y, 10) - 1) + '-04-01'; return { from: fyStart, to: U.today() }; })() : U.range('month');
      const list = db.get('vouchers').filter((v) => v.type === 'EXPENSE' && (!r.from || v.date >= r.from) && (!r.to || v.date <= r.to));
      const by = {}; list.forEach((v) => { by[v.category] = (by[v.category] || 0) + U.num(v.amount); });
      const total = list.reduce((a, v) => a + U.num(v.amount), 0);
      el.innerHTML = '<div class="page-head"><div><h1>Expenses</h1><p class="muted">Godown rent, salary, electricity and other business costs. These reduce your net profit.</p></div><div class="head-actions"><button class="btn btn-primary btn-lg" id="exNew">+ New expense</button></div></div>' +
        '<div class="card"><div class="range-bar"><div class="seg" id="exSeg">' + [['month', 'This month'], ['year', 'This financial year'], ['all', 'All time']].map((x) => '<button type="button" class="' + (st.range === x[0] ? 'on' : '') + '" data-k="' + x[0] + '">' + x[1] + '</button>').join('') + '</div><strong class="ex-total">' + U.money(total) + '</strong></div>' +
        '<div class="cat-chips">' + (Object.keys(by).length ? Object.keys(by).sort((a, b) => by[b] - by[a]).map((c) => '<span class="cat-chip"><span>' + esc(c) + '</span><strong>' + U.money(by[c]) + '</strong></span>').join('') : '<span class="muted small">No expenses in this period.</span>') + '</div></div><div id="exList"></div>';
      el.querySelector('#exNew').onclick = () => A.voucherDialog({ type: 'EXPENSE', onSaved: () => { closeTop(); shell(); } });
      el.querySelector('#exSeg').onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) { st.range = b.dataset.k; shell(); } };
      voucherList(el.querySelector('#exList'), ['EXPENSE'], { empty: 'No expenses yet. Tap + New expense to add rent, salary or any other cost.', after: shell });
    }
    shell();
  };
})();
